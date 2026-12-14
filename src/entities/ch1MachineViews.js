/**
 * SNOWBOUND HEARTH — Ch.1 소형 기계 3D 모델과 연출
 *
 * - buildMachineModel: 기계 모델 (종류마다 한 번 만들고 복제해 형상을 나눠 쓴다). 정면은 +Z
 * - Ch1MachineView: 설치된 기계 · 썰매 짐과 밧줄 · 지열 바닥 · 증기 배관 · 파동 · 조립 패드 연출
 */

import { OUTPOST, WORLD, getGroundElevation } from '../config.js?v=76';
import { BALANCE, getHeatStakeRadius } from '../data/balance.js?v=76';
import { getSteampunkMaterials } from '../art/steampunkMaterials.js?v=76';
import { PartBatch } from '../art/partBatch.js?v=76';

const HALF_PI = Math.PI * 0.5;
const VIEW_DIST_M = 95;

/** 투석 발판 판의 기울기 (앞쪽이 들린다) */
const KICKER_REST_RAD = -0.3;
const KICKER_POP_RAD = -1.05;
const KICKER_PLATE_M = 1.5;

const PIPE_RADIUS_M = 0.085;
const PIPE_STEP_M = 0.9;      // 배관이 땅을 따라 휘는 간격
const PIPE_RECHECK_SEC = 0.7; // 눈이 녹아 바닥이 낮아졌는지 다시 보는 주기

/** 썰매 짐칸 자리 [x, y, z]. 아래층 4개 위에 3개를 얹는다 */
const CARGO_SLOTS = [
  [-0.24, 0.4, 0.42], [0.24, 0.4, 0.42], [-0.24, 0.4, -0.3], [0.24, 0.4, -0.3],
  [0, 0.86, 0.34], [0.02, 0.86, -0.26], [0, 1.3, 0.04],
];
const CARGO_SCALE = 0.92;

function liveGroup(THREE, parent, name, pos, fill) {
  const g = new THREE.Group();
  g.name = name;
  g.position.set(...pos);
  const b = new PartBatch(THREE);
  fill(b);
  b.build(g);
  parent.add(g);
  return g;
}

/** 열기 말뚝: 주철 쐐기 기둥 + 구리 방열핀 + 불붙은 석탄 케이지 */
function buildStake(THREE, m, coalMat) {
  const root = new THREE.Group();
  const b = new PartBatch(THREE);
  b.cyl(m.castIron, 0.1, 0.03, 0.75, [0, 0.12, 0], undefined, 4);   // 눈에 박히는 쐐기
  b.cyl(m.darkIron, 0.085, 0.1, 0.5, [0, 0.55, 0], undefined, 8);
  b.cyl(m.agedBrass, 0.2, 0.22, 0.05, [0, 0.16, 0], undefined, 12);
  for (let i = 0; i < 5; i++) b.cyl(m.copper, 0.21 - i * 0.012, 0.21 - i * 0.012, 0.022, [0, 0.3 + i * 0.085, 0], undefined, 20);
  for (let i = 0; i < 3; i++) {                                     // 버팀 다리
    const a = (i / 3) * Math.PI * 2;
    b.box(m.castIron, 0.045, 0.045, 0.36, [Math.sin(a) * 0.24, 0.1, Math.cos(a) * 0.24], [0.42, a, 0], 1);
  }
  b.cyl(m.agedBrass, 0.19, 0.12, 0.08, [0, 0.82, 0], undefined, 14);
  for (let i = 0; i < 8; i++) {                                     // 석탄 케이지 창살
    const a = (i / 8) * Math.PI * 2;
    b.cyl(m.darkIron, 0.013, 0.013, 0.32, [Math.cos(a) * 0.175, 1.0, Math.sin(a) * 0.175], undefined, 6);
  }
  b.torus(m.darkIron, 0.175, 0.016, [0, 1.0, 0], [HALF_PI, 0, 0]);
  b.cyl(m.agedBrass, 0.05, 0.215, 0.12, [0, 1.21, 0], undefined, 14);
  b.cyl(m.copper, 0.035, 0.035, 0.12, [0, 1.31, 0], undefined, 8);
  b.build(root);
  liveGroup(THREE, root, 'coal', [0, 0.97, 0], (c) => {
    for (const [x, y, z, r] of [[0, -0.02, 0, 0.11], [0.07, 0.07, 0.03, 0.07], [-0.06, 0.06, -0.05, 0.075], [0.01, 0.11, -0.03, 0.06]]) {
      c.add(new THREE.DodecahedronGeometry(r, 0), coalMat, [x, y, z]);
    }
    c.torus(coalMat, 0.108, 0.012, [0, -0.26, 0], [HALF_PI, 0, 0]); // 달아오른 열선
    c.torus(coalMat, 0.112, 0.012, [0, -0.45, 0], [HALF_PI, 0, 0]);
  });
  return root;
}

/** 화물 썰매: 목재 프레임 + 휘어진 강철 썰매날 */
function buildSled(THREE, m) {
  const root = new THREE.Group();
  const b = new PartBatch(THREE);
  for (let i = 0; i < 5; i++) b.box(m.wood, 0.2, 0.045, 1.62, [(i - 2) * 0.215, 0.34, 0.02], undefined, 1);
  for (const z of [-0.66, 0, 0.66]) b.box(m.wood, 1.08, 0.07, 0.1, [0, 0.285, z], undefined, 1);
  for (const x of [-0.46, 0.46]) {
    b.box(m.darkIron, 0.05, 0.045, 1.5, [x, 0.04, -0.1], undefined, 1);           // 썰매날
    b.torus(m.darkIron, 0.26, 0.026, [x, 0.3, 0.65], [0, HALF_PI, 0], HALF_PI * 1.25, 14);
    for (const z of [-0.66, 0, 0.6]) b.cyl(m.castIron, 0.022, 0.026, 0.24, [x, 0.16, z], undefined, 8);
    b.box(m.wood, 0.06, 0.13, 1.5, [x * 1.14, 0.43, 0], undefined, 1);            // 옆 난간
    for (const z of [-0.55, 0.55]) b.box(m.agedBrass, 0.075, 0.16, 0.07, [x * 1.14, 0.43, z], undefined, 1);
  }
  b.box(m.wood, 1.06, 0.2, 0.06, [0, 0.46, -0.78], undefined, 1);
  b.cyl(m.agedBrass, 0.03, 0.03, 1.0, [0, 0.44, 0.84], [0, 0, HALF_PI], 10);      // 밧줄을 묶는 앞대
  b.build(root);
  liveGroup(THREE, root, 'cargo', [0, 0, 0], () => {});
  return root;
}

/** 탐지 핀: 삼각 철제 지지대 + 도는 황동 안테나 + 옆면 태엽 열쇠 */
function buildPinger(THREE, m, coalMat) {
  const root = new THREE.Group();
  const b = new PartBatch(THREE);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    b.cyl(m.castIron, 0.026, 0.036, 0.78, [Math.sin(a) * 0.26, 0.31, Math.cos(a) * 0.26], [-Math.cos(a) * 0.6, 0, Math.sin(a) * 0.6], 8);
    b.cyl(m.darkIron, 0.075, 0.085, 0.03, [Math.sin(a) * 0.47, 0.02, Math.cos(a) * 0.47], undefined, 10);
  }
  b.cyl(m.agedBrass, 0.21, 0.21, 0.3, [0, 0.74, 0], undefined, 20);
  for (const y of [0.6, 0.88]) b.cyl(m.darkIron, 0.23, 0.23, 0.035, [0, y, 0], undefined, 20);
  b.cyl(m.copper, 0.035, 0.05, 0.2, [0, 0.98, 0], undefined, 10);
  b.cyl(coalMat, 0.05, 0.05, 0.03, [0, 0.75, 0.215], [HALF_PI, 0, 0], 12);          // 작동 표시창
  b.build(root);
  liveGroup(THREE, root, 'antenna', [0, 1.1, 0], (c) => {
    c.torus(m.agedBrass, 0.22, 0.022, [0, 0.16, 0]);
    c.torus(m.copper, 0.13, 0.016, [0, 0.16, 0]);
    c.cyl(m.agedBrass, 0.014, 0.014, 0.44, [0, 0.16, 0], [0, 0, HALF_PI], 8);
    c.cyl(m.agedBrass, 0.014, 0.014, 0.5, [0, 0.16, 0], undefined, 8);
    c.ball(m.copper, 0.045, [0, 0.43, 0]);
  });
  liveGroup(THREE, root, 'key', [0.21, 0.74, 0], (c) => {
    c.cyl(m.darkIron, 0.022, 0.022, 0.17, [0.08, 0, 0], [0, 0, HALF_PI], 8);
    for (const s of [-1, 1]) c.torus(m.agedBrass, 0.085, 0.022, [0.17, s * 0.1, 0], [0, HALF_PI, 0]);
  });
  return root;
}

/** 고철 수거기: 구리 코일을 감은 말굽 전자석 + 도는 수집 디스크 + 황동 바구니 */
function buildSweeper(THREE, m, coalMat) {
  const root = new THREE.Group();
  const b = new PartBatch(THREE);
  b.cyl(m.castIron, 0.5, 0.58, 0.1, [0, 0.05, 0], undefined, 20);
  for (const s of [-1, 1]) {
    b.cyl(m.darkIron, 0.12, 0.13, 0.75, [s * 0.36, 0.62, 0], undefined, 14);
    for (let i = 0; i < 6; i++) b.torus(m.copper, 0.15, 0.035, [s * 0.36, 0.42 + i * 0.085, 0], [HALF_PI, 0, 0], Math.PI * 2, 18);
    b.cyl(m.agedBrass, 0.19, 0.19, 0.06, [s * 0.36, 0.28, 0], undefined, 16);
  }
  b.torus(m.darkIron, 0.36, 0.125, [0, 0.98, 0], undefined, Math.PI, 24);            // 말굽 위쪽
  for (let i = 0; i < 7; i++) {                                                      // 아치에 감은 코일
    const a = 0.42 + (i / 6) * (Math.PI - 0.84);
    b.torus(m.copper, 0.148, 0.032, [Math.cos(a) * 0.36, 0.98 + Math.sin(a) * 0.36, 0], [HALF_PI, a, 0], Math.PI * 2, 16);
  }
  b.ball(coalMat, 0.07, [0, 1.52, 0]);
  b.cyl(m.agedBrass, 0.05, 0.09, 0.1, [0, 1.45, 0], undefined, 12);
  for (const [y, r] of [[0.2, 0.6], [0.36, 0.66]]) b.torus(m.agedBrass, r, 0.022, [0, y, 0], [HALF_PI, 0, 0], Math.PI * 2, 30); // 바구니 테
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    b.cyl(m.agedBrass, 0.012, 0.012, 0.3, [Math.cos(a) * 0.63, 0.23, Math.sin(a) * 0.63], undefined, 6);
  }
  b.build(root);
  liveGroup(THREE, root, 'disc', [0, 0.17, 0], (c) => {
    c.cyl(m.castIron, 0.5, 0.5, 0.035, [0, 0, 0], undefined, 28);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      c.box(m.copper, 0.05, 0.07, 0.38, [Math.sin(a) * 0.28, 0.05, Math.cos(a) * 0.28], [0, a + 0.5, 0], 1);
    }
    c.cyl(m.agedBrass, 0.1, 0.12, 0.12, [0, 0.05, 0], undefined, 14);
  });
  return root;
}

/** 투석 발판: 굵은 코일 스프링 2개가 받치는 경사 철판 + 옆면 황동 화살표. 앞(+Z)으로 쏜다 */
function buildKicker(THREE, m, coalMat) {
  const root = new THREE.Group();
  const b = new PartBatch(THREE);
  b.box(m.castIron, 1.5, 0.09, 1.7, [0, 0.045, 0], undefined, 1);
  b.cyl(m.agedBrass, 0.06, 0.06, 1.5, [0, 0.14, -0.75], [0, 0, HALF_PI], 14);          // 경첩
  for (const s of [-1, 1]) {
    b.box(m.darkIron, 0.07, 0.16, 1.7, [s * 0.75, 0.12, 0], undefined, 1);
    b.box(m.agedBrass, 0.045, 0.07, 0.8, [s * 0.82, 0.2, -0.1], undefined, 1);         // 방향 화살표
    b.add(new THREE.ConeGeometry(0.15, 0.32, 4), m.agedBrass, [s * 0.82, 0.2, 0.45], [HALF_PI, 0, 0], [0.4, 1, 1]);
  }
  b.build(root);
  liveGroup(THREE, root, 'springs', [0, 0.09, 0.42], (c) => {                          // 높이 1m 기준. 판 높이에 맞춰 늘인다
    for (const s of [-1, 1]) {
      const turns = 6;
      const pts = Array.from({ length: turns * 12 + 1 }, (_, i) => {
        const a = (i / 12) * Math.PI * 2;
        return new THREE.Vector3(s * 0.4 + Math.cos(a) * 0.17, i / (turns * 12), Math.sin(a) * 0.17);
      });
      c.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), turns * 14, 0.038, 7), m.darkIron);
    }
  });
  const plate = liveGroup(THREE, root, 'plate', [0, 0.16, -0.75], (c) => {
    c.box(m.darkIron, 1.34, 0.07, KICKER_PLATE_M, [0, 0.02, KICKER_PLATE_M / 2], undefined, 1);
    for (let i = 0; i < 4; i++) c.box(m.castIron, 1.2, 0.03, 0.06, [0, 0.07, 0.25 + i * 0.33], undefined, 1);
    for (const s of [-1, 1]) c.box(m.agedBrass, 0.06, 0.11, KICKER_PLATE_M, [s * 0.66, 0.04, KICKER_PLATE_M / 2], undefined, 1);
  });
  plate.rotation.x = KICKER_REST_RAD;
  liveGroup(THREE, plate, 'hotplate', [0, 0.066, 0], (c) => {                          // 예열 발사판의 열선
    for (let i = 0; i < 5; i++) c.box(coalMat, 0.05, 0.025, KICKER_PLATE_M * 0.82, [(i - 2) * 0.24, 0, KICKER_PLATE_M / 2], undefined, 1);
  });
  liveGroup(THREE, plate, 'blades', [0, 0.05, KICKER_PLATE_M], (c) => {                 // 분열 갈퀴의 달궈진 날
    for (let i = 0; i < 3; i++) c.add(new THREE.ConeGeometry(0.1, 0.42, 4), coalMat, [(i - 1) * 0.38, 0.14, 0], [0.5, 0, 0], [0.35, 1, 1]);
  });
  return root;
}

/** 증기 말뚝: 황동 밸브 휠 + 압력 게이지 + 꼭대기 연결 램프 */
function buildRelay(THREE, m) {
  const root = new THREE.Group();
  const b = new PartBatch(THREE);
  b.cyl(m.castIron, 0.24, 0.3, 0.12, [0, 0.06, 0], undefined, 16);
  b.cyl(m.copper, 0.1, 0.12, 0.95, [0, 0.55, 0], undefined, 16);
  for (const y of [0.2, 0.62, 1.0]) b.cyl(m.agedBrass, 0.15, 0.15, 0.07, [0, y, 0], undefined, 12);
  b.cyl(m.agedBrass, 0.055, 0.055, 0.26, [0, 0.82, 0.18], [HALF_PI, 0, 0], 10);        // 휠 축
  b.cyl(m.agedBrass, 0.14, 0.14, 0.08, [0.2, 0.56, 0], [0, 0, HALF_PI], 18);           // 게이지 몸통
  b.cyl(m.gaugeFace, 0.115, 0.115, 0.012, [0.246, 0.56, 0], [0, 0, HALF_PI], 18);
  b.box(m.darkIron, 0.01, 0.1, 0.016, [0.257, 0.59, 0.02], [0.6, 0, 0], 1);
  b.cyl(m.darkIron, 0.09, 0.12, 0.08, [0, 1.09, 0], undefined, 12);
  b.build(root);
  liveGroup(THREE, root, 'wheel', [0, 0.82, 0.3], (c) => {
    c.torus(m.agedBrass, 0.2, 0.026, [0, 0, 0]);
    for (let i = 0; i < 2; i++) c.box(m.agedBrass, 0.38, 0.032, 0.026, [0, 0, 0], [0, 0, i * HALF_PI], 1);
    c.cyl(m.darkIron, 0.045, 0.045, 0.06, [0, 0, 0], [HALF_PI, 0, 0], 10);
  });
  liveGroup(THREE, root, 'lamp', [0, 1.2, 0], (c) => c.ball(m.agedBrass, 0.085, [0, 0, 0]));
  return root;
}

const BUILDERS = {
  heat_stake: buildStake, hand_sled: buildSled, clockwork_pinger: buildPinger,
  scrap_sweeper: buildSweeper, spring_kicker: buildKicker, relay_valve: buildRelay,
};
const protoCache = new WeakMap();

/** { root, coalMat }: root는 형상과 재질을 나눠 쓰는 복제본 */
export function buildMachineModel(THREE, type) {
  let cache = protoCache.get(THREE);
  if (!cache) {
    cache = { coalMat: new THREE.MeshStandardMaterial({ color: 0x5a1c08, emissive: 0xff5a14, emissiveIntensity: 2, roughness: 0.8 }), protos: {} };
    protoCache.set(THREE, cache);
  }
  cache.protos[type] ??= BUILDERS[type](THREE, getSteampunkMaterials(THREE), cache.coalMat);
  return { root: cache.protos[type].clone(), coalMat: cache.coalMat };
}

/** 다져진 황토·자갈 바닥과 황동 테두리 */
function warmGroundTexture(THREE) {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const R = size / 2;
  const g = ctx.createRadialGradient(R, R, 0, R, R, R);
  g.addColorStop(0, '#b5683c');
  g.addColorStop(0.7, '#9a5732');
  g.addColorStop(1, '#7d452a');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(R, R, R * 0.97, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-atop';
  const tones = ['#c98955', '#8a5a3c', '#6b4330', '#d6a373', '#9c7b62'];
  for (let i = 0; i < 1500; i++) {
    const r = 1.2 + Math.random() * Math.random() * 8;
    ctx.globalAlpha = 0.35 + Math.random() * 0.5;
    ctx.fillStyle = tones[i % tones.length];
    ctx.beginPath();
    ctx.ellipse(Math.random() * size, Math.random() * size, r, r * (0.6 + Math.random() * 0.4), Math.random() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.lineWidth = 9;
  ctx.strokeStyle = '#d9a24c';
  ctx.beginPath();
  ctx.arc(R, R, R * 0.955, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#6e4517';
  ctx.beginPath();
  ctx.arc(R, R, R * 0.925, 0, Math.PI * 2);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export class Ch1MachineView {
  constructor(THREE, scene, sim, createChunkMesh) {
    this.THREE = THREE;
    this.scene = scene;
    this.sim = sim;
    this.createChunkMesh = createChunkMesh;
    this.entries = new Map();

    this.warmMat = new THREE.MeshStandardMaterial({
      map: warmGroundTexture(THREE), color: 0xb9a596, emissive: 0xff6a22, emissiveIntensity: 0.04, roughness: 0.95,
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
    });
    this.ropeMat = new THREE.MeshStandardMaterial({ color: 0x8d6b42, roughness: 0.95 });
    this.ropeGeom = new THREE.CylinderGeometry(0.018, 0.018, 1, 6);
    this.ropeGeom.rotateX(HALF_PI); // 길이 방향이 +Z
    this._a = new THREE.Vector3();
    this._b = new THREE.Vector3();

    this.pipeMat = getSteampunkMaterials(THREE).copper;
    this.lampMats = [[0x3d0d08, 0xff1206], [0x0c3a18, 0x14e050]].map(([color, emissive]) => // [끊김, 이어짐]
      new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: 1.1, roughness: 0.4 }));

    // 파동 링 (땅을 훑고 퍼진다)
    this.waves = Array.from({ length: 4 }, () => {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(new THREE.RingGeometry(0.965, 1, 96), mat);
      mesh.rotation.x = -HALF_PI;
      mesh.visible = false;
      scene.add(mesh);
      return { mesh, mat, t: 1, radius: 1 };
    });
    this._waveCursor = 0;

    // 조립 패드: 반투명 설계 형상이 차오른 뒤 완성품이 잠깐 선다
    this.assemblyMat = new THREE.MeshBasicMaterial({ color: 0xffb04a, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending });
    this.pad = new THREE.Group();
    this.pad.position.set(OUTPOST.pad.x, getGroundElevation(OUTPOST.pad.x, OUTPOST.pad.z) + 0.12, OUTPOST.pad.z);
    scene.add(this.pad);
    this._assembly = null;
  }

  // ── 조립 패드 연출 ─────────────────────────────────────────────────────

  startAssembly(type) {
    this.pad.clear();
    const ghost = buildMachineModel(this.THREE, type).root;
    ghost.traverse((o) => {
      if (!o.isMesh) return;
      o.material = this.assemblyMat;
      o.castShadow = false;
    });
    const solid = buildMachineModel(this.THREE, type).root;
    solid.visible = false;
    this.pad.add(ghost, solid);
    this._assembly = { ghost, solid, t: 0 };
  }

  /** hold: 작업대 화면이 열려 있는 동안에는 완성 직전에서 기다린다 (화면을 닫고 돌아보면 완성된다) */
  _updateAssembly(dt, elapsedSec, hold, spawnParticle) {
    const a = this._assembly;
    if (!a) return;
    const sec = BALANCE.machines.assemblySec;
    const before = a.t;
    a.t = Math.min(a.t + dt, hold ? sec * 0.8 : Infinity);
    const u = a.t / sec;
    if (u < 1) {
      a.ghost.scale.set(1, Math.min(1, 0.05 + u * 1.25), 1);
      a.ghost.rotation.y = a.t * 2.2;
      this.assemblyMat.opacity = 0.34 + 0.16 * Math.sin(elapsedSec * 16);
      if (Math.random() < dt * 26) {
        const ang = Math.random() * Math.PI * 2;
        spawnParticle({
          x: this.pad.position.x + Math.cos(ang) * 0.6, y: this.pad.position.y + 0.1 + u, z: this.pad.position.z + Math.sin(ang) * 0.6,
          vx: Math.cos(ang) * 1.2, vy: 1.6, vz: Math.sin(ang) * 1.2, gravity: -6, scale: 0.2, maxLife: 0.45, color: 0xffc35a,
        });
      }
      return;
    }
    if (before < sec) {
      a.ghost.visible = false;
      a.solid.visible = true;
      for (let i = 0; i < 18; i++) {
        const ang = (i / 18) * Math.PI * 2;
        spawnParticle({
          x: this.pad.position.x, y: this.pad.position.y + 0.5, z: this.pad.position.z,
          vx: Math.cos(ang) * 2.6, vy: 2.2, vz: Math.sin(ang) * 2.6, gravity: -7, scale: 0.3, maxLife: 0.6, color: 0xffd27a,
        });
      }
    }
    const done = a.t - sec;
    const pop = 1 + 0.22 * Math.exp(-done * 7) * Math.cos(done * 22);
    const out = Math.max(0, 1 - Math.max(0, done - 1.6) / 0.35);
    a.solid.scale.setScalar(Math.max(0.001, pop * out));
    if (out <= 0) {
      this.pad.clear();
      this._assembly = null;
    }
  }

  // ── 탐지 파동 ──────────────────────────────────────────────────────────

  spawnWave(x, y, z, radius, color = 0xffb347) {
    const w = this.waves[this._waveCursor];
    this._waveCursor = (this._waveCursor + 1) % this.waves.length;
    Object.assign(w, { t: 0, radius });
    w.mat.color.setHex(color);
    w.mesh.position.set(x, y + 0.5, z);
    w.mesh.visible = true;
  }

  _updateWaves(dt) {
    for (const w of this.waves) {
      if (!w.mesh.visible) continue;
      w.t += dt / 1.3;
      if (w.t >= 1) {
        w.mesh.visible = false;
        continue;
      }
      w.mesh.scale.setScalar(Math.max(0.1, w.radius * (1 - (1 - w.t) ** 2)));
      w.mat.opacity = 0.75 * (1 - w.t);
    }
  }

  // ── 설치된 기계 ────────────────────────────────────────────────────────

  _createEntry(item) {
    const { root, coalMat } = buildMachineModel(this.THREE, item.type);
    this.coalMat = coalMat;
    root.rotation.order = 'YXZ';
    this.scene.add(root);
    const e = { root, steamSec: Math.random() };
    for (const name of ['coal', 'cargo', 'antenna', 'key', 'disc', 'springs', 'plate', 'hotplate', 'blades', 'wheel', 'lamp']) e[name] = root.getObjectByName(name);
    if (item.type === 'hand_sled') {
      e.cargoKey = '';
      e.rope = new this.THREE.Mesh(this.ropeGeom, this.ropeMat);
      e.rope2 = e.rope.clone();
      this.scene.add(e.rope, e.rope2);
    }
    this.entries.set(item.id, e);
    return e;
  }

  _removeEntry(id, e) {
    this.scene.remove(e.root);
    if (e.rope) this.scene.remove(e.rope, e.rope2);
    this._removeWarmDisc(e);
    this._removePipe(e);
    this.entries.delete(id);
  }

  _removePipe(e) {
    if (!e.pipe) return;
    this.scene.remove(e.pipe);
    e.pipe.geometry.dispose();
    e.pipe = null;
  }

  /** 말뚝에서 앞쪽 연결점까지 바닥(눈 표면)을 따라가는 점들. 가운데가 살짝 휜다 */
  _getPipePoints(item) {
    const { x: hx, z: hz } = WORLD.hearthPos;
    let { x: bx, z: bz } = item.link;
    if (item.link.id === 0) { // 보일러 몸통 겉면에서 끝난다
      const cut = BALANCE.hearth.colliderRadiusM / (Math.hypot(bx - item.x, bz - item.z) || 1);
      bx = hx + (item.x - hx) * cut;
      bz = hz + (item.z - hz) * cut;
    }
    const dx = bx - item.x;
    const dz = bz - item.z;
    const len = Math.hypot(dx, dz) || 1;
    const n = Math.max(3, Math.round(len / PIPE_STEP_M));
    const sway = Math.min(0.5, len * 0.03);
    return Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n;
      const off = Math.sin(t * Math.PI * 2) * sway;
      const x = item.x + dx * t - (dz / len) * off;
      const z = item.z + dz * t + (dx / len) * off;
      return new this.THREE.Vector3(x, this.sim.getSnowSurfaceY(x, z) + 0.14, z);
    });
  }

  _updatePipe(item, e, linked) {
    const key = linked ? `${item.link.id}:${item.link.x}:${item.link.z}` : '';
    const pts = linked ? this._getPipePoints(item) : [];
    if (key === e.pipeKey && !pts.some((p, i) => Math.abs(p.y - e.pipePts[i].y) > 0.03)) return;
    this._removePipe(e);
    e.pipeKey = key;
    e.pipePts = pts;
    if (!linked) return;
    const { THREE } = this;
    e.pipe = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 2, PIPE_RADIUS_M, 8), this.pipeMat);
    e.pipe.castShadow = true;
    e.pipe.receiveShadow = true;
    this.scene.add(e.pipe);
  }

  _updateRelay(item, e, dt, elapsedSec, spawnSteam) {
    const on = this.sim.machines.isRelayLinked(item, this.sim.state.upgrades);
    e.lamp.children[0].material = this.lampMats[on ? 1 : 0];
    e.lamp.scale.setScalar(on ? 1 : 1 + 0.18 * Math.sin(elapsedSec * 7));
    e.spinSec = Math.max(0, (e.spinSec || 0) - dt);
    if (e.spinSec > 0) e.wheel.rotation.z += dt * 9 * e.spinSec;
    e.steamSec -= dt;
    if (!on || e.steamSec > 0) return;
    e.steamSec = 0.8 + Math.random() * 0.6;
    spawnSteam(item.x, item.y + 1.35, item.z, 0.35).peakOpacity = 0.2;
    if ((this.sim.state.upgrades.relay_warmLine || 0) >= 1) {
      const p = e.pipePts[Math.floor(Math.random() * e.pipePts.length)];
      spawnSteam(p.x, p.y + 0.1, p.z, 0.45).peakOpacity = 0.16;
    }
  }

  /** 배출한 증기가 지나갈 배관 점들 (그 말뚝에서 보일러까지) */
  startRelayFlow(id) {
    const out = [];
    for (let item = this.sim.machines.getById(id); item; item = this.sim.machines.getById(item.link?.id)) {
      const e = this.entries.get(item.id);
      if (!e?.pipePts) break;
      e.spinSec = 1.1;
      out.push(...e.pipePts);
    }
    return out;
  }

  _updateSweeper(item, e, dt, spawnParticle) {
    const charged = (this.sim.state.upgrades.sweeper_pulse || 0) >= 1 && item.cooldownSec <= 0;
    e.disc.rotation.y += dt * (item.rushSec > 0 ? 14 : item.pullCount > 0 ? 6 : 1.6);
    e.hitSec = Math.max(0, (e.hitSec || 0) - dt);
    e.root.rotation.z = 0.12 * e.hitSec * Math.sin(e.hitSec * 60);
    const pulling = item.pullCount > 0;
    if ((!pulling && !charged) || Math.random() >= dt * (pulling ? 22 : 5)) return;
    const a = Math.random() * Math.PI * 2;
    const r = pulling ? 1.6 : 0.45;
    spawnParticle({
      x: item.x + Math.cos(a) * r, y: item.y + (pulling ? 0.4 : 1.1), z: item.z + Math.sin(a) * r,
      vx: -Math.cos(a) * r * 1.6, vy: 0.7, vz: -Math.sin(a) * r * 1.6,
      gravity: 0, scale: 0.16, maxLife: 0.5, color: Math.random() < 0.5 ? 0x7ad8ff : 0xffa24a,
    });
  }

  /** 맞은 수거기가 부르르 떤다 */
  shakeSweeper(id) {
    const e = this.entries.get(id);
    if (e) e.hitSec = 0.5;
  }

  _updateKicker(item, e) {
    const { kickSec } = BALANCE.machines.spring_kicker;
    const up = this.sim.state.upgrades;
    const t = 1 - item.kickSec / kickSec;
    const pop = item.kickSec > 0 ? Math.exp(-t * 4.5) * Math.cos(t * 13) : 0; // 튀어 오른 뒤 출렁이며 돌아온다
    e.plate.rotation.x = KICKER_REST_RAD + (KICKER_POP_RAD - KICKER_REST_RAD) * Math.max(-0.25, pop);
    e.springs.scale.y = 0.07 - Math.tan(e.plate.rotation.x) * (e.springs.position.z - e.plate.position.z);
    e.hotplate.visible = (up.kicker_preheat || 0) >= 1;
    e.blades.visible = (up.kicker_splitter || 0) >= 1;
  }

  _removeWarmDisc(e) {
    if (!e.disc) return;
    this.scene.remove(e.disc);
    e.disc.geometry.dispose();
    e.disc = null;
  }

  /** 땅의 굴곡을 따라 덮는 원판 */
  _buildWarmDisc(x, z, radius) {
    const { THREE } = this;
    const g = new THREE.RingGeometry(0.05, radius, 48, 10);
    const pos = g.attributes.position;
    const y0 = getGroundElevation(x, z);
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i);
      const pz = pos.getY(i);
      pos.setXYZ(i, px, getGroundElevation(x + px, z + pz) - y0, pz);
    }
    // RingGeometry는 XY 평면이라 Y를 Z로 옮기면 앞뒤가 뒤집힌다. 면 방향을 되돌린다
    const idx = g.index.array;
    for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]];
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, this.warmMat);
    mesh.position.set(x, y0 + 0.07, z);
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    this.scene.add(mesh);
    return mesh;
  }

  _updateStake(item, e, dt, elapsedSec, spawnSteam) {
    const radius = getHeatStakeRadius(this.sim.state.upgrades.heatStake_radius || 0);
    if (item.warmth > 0 && e.discRadius !== radius) this._removeWarmDisc(e);
    if (item.warmth > 0 && !e.disc) {
      e.disc = this._buildWarmDisc(item.x, item.z, radius);
      e.discRadius = radius;
    } else if (item.warmth <= 0) this._removeWarmDisc(e);
    if (e.disc) {
      const s = 0.15 + 0.85 * item.warmth; // 말뚝에서부터 데워지며 번진다
      e.disc.scale.set(s, 1, s);
    }
    e.coal.scale.setScalar(1 + 0.04 * Math.sin(elapsedSec * 9 + item.x));
    e.steamSec -= dt;
    if (e.steamSec <= 0) {
      e.steamSec = 0.55 + Math.random() * 0.5;
      spawnSteam(item.x, item.y + 1.4, item.z, 0.45).peakOpacity = 0.24;
      const a = Math.random() * Math.PI * 2;
      const r = radius * Math.sqrt(Math.random()) * 0.9;
      spawnSteam(item.x + Math.cos(a) * r, item.y + 0.25, item.z + Math.sin(a) * r, 0.5).peakOpacity = item.warmth >= 1 ? 0.2 : 0.12;
    }
  }

  _stretchRope(mesh, ax, ay, az, bx, by, bz) {
    this._a.set(ax, ay, az);
    this._b.set(bx, by, bz);
    mesh.position.copy(this._a).lerp(this._b, 0.5);
    mesh.scale.z = this._a.distanceTo(this._b);
    mesh.lookAt(this._b);
  }

  _updateSled(item, e, dt, spawnParticle) {
    const { sim } = this;
    const key = item.chunks.map((c) => c.id).join();
    if (key !== e.cargoKey) {
      e.cargoKey = key;
      e.cargo.clear();
      item.chunks.forEach((c, i) => {
        const mesh = this.createChunkMesh(c.tierId);
        mesh.position.set(...CARGO_SLOTS[i]);
        mesh.rotation.y = i * 1.7;
        mesh.scale.setScalar(CARGO_SCALE);
        e.cargo.add(mesh);
      });
    }
    const fx = Math.sin(item.yaw);
    const fz = Math.cos(item.yaw);
    const front = sim.getSnowSurfaceY(item.x + fx * 0.7, item.z + fz * 0.7);
    const back = sim.getSnowSurfaceY(item.x - fx * 0.7, item.z - fz * 0.7);
    const k = Math.min(1, dt * 8);
    e.root.rotation.x += (Math.atan2(back - front, 1.4) - e.root.rotation.x) * k;

    // 밧줄: 끌 때는 사람 손까지 팽팽하게, 놓으면 앞쪽 바닥에 늘어진다
    const pulled = sim.machines.pullingId === item.id;
    const p = sim.state.player;
    const ex = pulled ? p.x - Math.sin(p.yaw) * 0.1 : item.x + fx * 1.35;
    const ez = pulled ? p.z - Math.cos(p.yaw) * 0.1 : item.z + fz * 1.35;
    const ey = pulled ? p.y + 0.85 : item.y + 0.06;
    for (const [mesh, side] of [[e.rope, -0.46], [e.rope2, 0.46]]) {
      mesh.visible = e.root.visible;
      this._stretchRope(mesh, item.x + fx * 0.84 + fz * side, item.y + 0.44, item.z + fz * 0.84 - fx * side, ex, ey, ez);
    }
    if (item.speed > 0.6 && Math.random() < dt * 14) {
      const side = Math.random() < 0.5 ? -0.46 : 0.46;
      const hot = (sim.state.upgrades.sled_heatedSkids || 0) >= 1;
      spawnParticle({
        x: item.x - fx * 0.7 + fz * side, y: item.y + 0.08, z: item.z - fz * 0.7 - fx * side,
        vx: -fx * 0.8, vy: 0.9, vz: -fz * 0.8, gravity: hot ? -1 : -6, scale: 0.26, maxLife: 0.4, color: hot ? 0xffa04a : 0xe8f2fb,
      });
    }
  }

  _updatePinger(item, e, dt, onPingerTick) {
    const s = BALANCE.machines.clockwork_pinger;
    const winding = item.windAnimSec > 0;
    const running = item.springSec > 0 && !winding;
    // 감을 때는 딸깍딸깍 끊어 돌고, 풀릴 때는 반대로 천천히 돈다
    if (winding) e.key.rotation.x = -Math.floor((1 - item.windAnimSec / s.windSec) * 8) * HALF_PI;
    else if (running) e.key.rotation.x += dt * 2.4;
    if (running) {
      e.antenna.rotation.y += dt * 3.2;
      e.tickSec = (e.tickSec || 0) - dt;
      if (e.tickSec <= 0) {
        e.tickSec = 0.5;
        onPingerTick(Math.hypot(item.x - this.sim.state.player.x, item.z - this.sim.state.player.z));
      }
    }
    e.antenna.position.y = 1.1 + (winding ? 0.015 * Math.sin(item.windAnimSec * 60) : 0);
  }

  update(dt, elapsedSec, { spawnParticle, spawnSteam, onPingerTick, holdAssembly = false }) {
    const { sim } = this;
    const p = sim.state.player;
    for (const [id, e] of this.entries) if (!sim.machines.getById(id)) this._removeEntry(id, e);
    for (const item of sim.machines.items) {
      const e = this.entries.get(item.id) || this._createEntry(item);
      e.root.visible = Math.hypot(item.x - p.x, item.z - p.z) < VIEW_DIST_M;
      if (e.rope) e.rope.visible = e.rope2.visible = e.root.visible;
      if (item.type === 'relay_valve') { // 배관은 길어서 말뚝이 멀어도 살핀다
        e.pipeCheckSec = (e.pipeCheckSec || 0) - dt;
        const linked = sim.machines.isRelayLinked(item, sim.state.upgrades);
        if (e.pipeCheckSec <= 0 || linked !== Boolean(e.pipe)) {
          e.pipeCheckSec = PIPE_RECHECK_SEC;
          this._updatePipe(item, e, linked);
        }
      }
      if (!e.root.visible) continue;
      e.root.position.set(item.x, item.y, item.z);
      e.root.rotation.y = item.yaw;
      if (item.type === 'heat_stake') this._updateStake(item, e, dt, elapsedSec, spawnSteam);
      else if (item.type === 'hand_sled') this._updateSled(item, e, dt, spawnParticle);
      else if (item.type === 'clockwork_pinger') this._updatePinger(item, e, dt, onPingerTick);
      else if (item.type === 'scrap_sweeper') this._updateSweeper(item, e, dt, spawnParticle);
      else if (item.type === 'spring_kicker') this._updateKicker(item, e);
      else this._updateRelay(item, e, dt, elapsedSec, spawnSteam);
    }
    if (this.coalMat) this.coalMat.emissiveIntensity = 2 + 0.5 * Math.sin(elapsedSec * 3.1) + 0.3 * Math.sin(elapsedSec * 11.3);
    this.warmMat.emissiveIntensity = 0.04 + 0.025 * Math.sin(elapsedSec * 1.7);
    this._updateWaves(dt);
    this._updateAssembly(dt, elapsedSec, holdAssembly, spawnParticle);
  }
}
