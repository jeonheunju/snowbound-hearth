/**
 * SNOWBOUND HEARTH — Outpost 01의 움직이지 않는 구조물 조립
 *
 * 벙커 해치 · 해동로 화덕 · 자재 랙 · 아치 격납고 · 작업대 2동 · 조립 패드 · 크레인 · 라디오 콘솔을 쌓아
 * 재질별 메시 하나씩으로 합친다 (주철 · 황동 · 구리 · 붉은 벽돌 · 리벳 철판 · 눈).
 * 좌표는 outpost.layout의 중심 기준이며 정면은 +Z(스폰 쪽), 벙커 해치만 -Z(보일러 쪽)를 본다.
 */

import { OUTPOST, getGroundElevation } from '../config.js?v=78';
import { getSteampunkMaterials, buildPressureGauge, buildSnowDriftCap } from '../art/steampunkMaterials.js?v=78';
import { PartBatch } from '../art/partBatch.js?v=78';
import { loadDecal } from '../art/textureLibrary.js?v=78';

export const BASKET_Y = 1.08;                  // 해동로 바스켓 바닥 높이
export const SHELF_Y = [0.66, 1.2, 1.74];      // 자재 랙 선반 윗면 높이

const HALF_PI = Math.PI * 0.5;
const EAVE_Y = 3.3;                            // 격납고 처마 높이
const ARCH_RISE = 2.2;                         // 아치 지붕이 처마 위로 솟는 높이

function canvasTexture(THREE, w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** 황동 바탕에 찍어 낸 스텐실 글씨 명판 */
function createPlate(THREE, w, h, text, sub) {
  const map = canvasTexture(THREE, 512, 128, (ctx, cw, ch) => {
    const g = ctx.createLinearGradient(0, 0, 0, ch);
    g.addColorStop(0, '#c99a50');
    g.addColorStop(1, '#8a6229');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, cw, ch);
    ctx.strokeStyle = '#3a2610';
    ctx.lineWidth = 6;
    ctx.strokeRect(10, 10, cw - 20, ch - 20);
    ctx.fillStyle = '#3a2610';
    for (const [x, y] of [[26, 26], [cw - 26, 26], [26, ch - 26], [cw - 26, ch - 26]]) {
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#24170a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 62px "Arial Narrow", Arial, sans-serif';
    ctx.fillText(text, cw / 2, ch * 0.42);
    ctx.font = '600 24px "Malgun Gothic", sans-serif';
    ctx.fillText(sub, cw / 2, ch * 0.76);
    ctx.fillStyle = '#a97c3c'; // 스텐실 끊김
    for (let i = 0; i < 9; i++) ctx.fillRect(cw * 0.2 + i * cw * 0.075, ch * 0.18, 3, ch * 0.46);
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map, metalness: 0.5, roughness: 0.45 }));
}

/** 다른 면 바로 앞에 붙는 판 재질. 겹친 면이 깜박이지 않게 살짝 앞으로 당겨 그린다 */
function decalMaterial(THREE, map, opts) {
  return new THREE.MeshStandardMaterial({ map, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...opts });
}

function blueprintTexture(THREE) {
  return canvasTexture(THREE, 256, 192, (ctx, w, h) => {
    ctx.fillStyle = '#1d4468';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(190, 220, 240, 0.22)';
    for (let x = 0; x < w; x += 16) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    for (let y = 0; y < h; y += 16) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    ctx.strokeStyle = '#d8ecf8';
    ctx.lineWidth = 3;
    ctx.strokeRect(54, 70, 100, 62);
    for (const [x, y, r] of [[78, 146, 18], [130, 146, 18], [104, 100, 22], [196, 62, 30]]) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(154, 84);
    ctx.lineTo(196, 62);
    ctx.moveTo(84, 70);
    ctx.lineTo(84, 34);
    ctx.lineTo(112, 34);
    ctx.stroke();
  });
}

/** 노란 안전선이 둘러진 조립 패드 철판 */
function padTexture(THREE) {
  return canvasTexture(THREE, 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#d8a520';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#1d1c1b';
    ctx.lineWidth = 15;
    for (let i = -w; i < w * 2; i += 42) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + h, h);
      ctx.stroke();
    }
    ctx.fillStyle = '#50565d';
    ctx.fillRect(26, 26, w - 52, h - 52);
    ctx.fillStyle = '#5d646c';
    for (let y = 36; y < h - 36; y += 16) {
      for (let x = 36 + ((y / 16) % 2) * 8; x < w - 36; x += 16) ctx.fillRect(x, y, 8, 3);
    }
    ctx.strokeStyle = '#d8a520';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 58, 0, Math.PI * 2);
    ctx.moveTo(w / 2 - 74, h / 2);
    ctx.lineTo(w / 2 + 74, h / 2);
    ctx.moveTo(w / 2, h / 2 - 74);
    ctx.lineTo(w / 2, h / 2 + 74);
    ctx.stroke();
  });
}

function createMaterials(THREE) {
  const lib = getSteampunkMaterials(THREE);
  const own = (o) => new THREE.MeshStandardMaterial(o);
  const tinted = (base, hex, extra = {}) => {
    const m = base.clone();
    m.color.setHex(hex);
    return Object.assign(m, extra);
  };
  const lit = (color, emissive, intensity) => {
    const m = own({ color, emissive, emissiveIntensity: intensity, roughness: 0.5 });
    m.userData.noShadow = true;
    return m;
  };
  return {
    iron: lib.castIron,
    dark: lib.darkIron,
    brass: lib.agedBrass,
    copper: lib.copper,
    wood: lib.wood,
    leather: lib.leather,
    snow: lib.snowCap,
    brick: lib.brick,
    slab: tinted(lib.stone, 0x8d8f90),
    plate: tinted(lib.castIron, 0xa7b0b8, { metalness: 0.5, roughness: 0.62, side: THREE.DoubleSide }),
    redPaint: own({ color: 0x9c3320, roughness: 0.55, metalness: 0.4 }),
    yellowPaint: own({ color: 0xd0991f, roughness: 0.6, metalness: 0.3 }),
    cloth: own({ color: 0x35506a, roughness: 0.92 }),
    lamp: lit(0xffd08a, 0xffa436, 2.1),
    coal: lit(0x2d140c, 0xff5a14, 2.0),
    tube: lit(0x8a4a1c, 0xff8a30, 1.6),
  };
}

function buildHatch(THREE, b, m, root) {
  const s = OUTPOST.hatch;
  const gy = getGroundElevation(s.x, s.z);
  b.at(s.x, gy, s.z);
  const front = -s.d * 0.5;   // 보일러 쪽
  const hw = s.w * 0.5;
  // 벽돌 옹벽 (뒤로 갈수록 눈에 묻힌다)
  for (const side of [-1, 1]) {
    b.box(m.brick, 0.6, 1.5, s.d, [side * (hw - 0.3), 0.6, 0]);
    b.box(m.slab, 0.72, 0.16, s.d + 0.1, [side * (hw - 0.3), 1.42, 0]);
  }
  b.box(m.brick, s.w, 2.2, 0.7, [0, 0.9, s.d * 0.5 - 0.35]);
  b.box(m.slab, s.w + 0.1, 0.18, 0.86, [0, 2.06, s.d * 0.5 - 0.35]);
  b.box(m.slab, s.w - 1.2, 0.5, 0.3, [0, 0.16, front + 0.15]);

  // 경사 철문 두 짝: 앞이 낮고 뒤가 높다. (along, lift)는 문 면을 따라 잰 위치
  const run = s.d - 0.9;
  const slope = Math.atan2(1.05, run);
  const len = Math.hypot(1.05, run);
  const cz = front + 0.2 + run * 0.5;
  const onDoor = (x, along, lift) => [x, 0.88 + Math.sin(slope) * along + Math.cos(slope) * lift, cz + Math.cos(slope) * along - Math.sin(slope) * lift];
  const tilt = [-slope, 0, 0];
  for (const side of [-1, 1]) {
    const x = side * 0.74;
    b.box(m.iron, 1.42, 0.12, len, onDoor(x, 0, 0), tilt);
    for (const along of [-0.8, 0, 0.8]) {
      b.box(m.dark, 1.42, 0.06, 0.14, onDoor(x, along, 0.08), tilt);
      for (const dx of [-0.56, -0.2, 0.2, 0.56]) b.ball(m.brass, 0.04, onDoor(x + dx, along, 0.12));
    }
    const wheelX = x - side * 0.4;
    b.torus(m.brass, 0.2, 0.03, onDoor(wheelX, -0.4, 0.2), [HALF_PI - slope, 0, 0], undefined, 20);
    b.box(m.brass, 0.38, 0.03, 0.03, onDoor(wheelX, -0.4, 0.2), tilt);
    b.cyl(m.brass, 0.035, 0.035, 0.2, onDoor(wheelX, -0.4, 0.11), tilt, 8);
  }
  b.box(m.lamp, 0.05, 0.05, len * 0.94, onDoor(0, 0, 0.05), tilt);   // 문틈으로 새는 등불

  // 철망 씌운 벙커등 두 개
  for (const side of [-1, 1]) {
    const x = side * (hw - 0.3);
    b.box(m.dark, 0.1, 0.5, 0.1, [x, 1.72, front + 0.3]);
    b.ball(m.lamp, 0.13, [x, 2.06, front + 0.3], [1, 1.2, 1]);
    b.cyl(m.dark, 0.17, 0.2, 0.07, [x, 2.25, front + 0.3], undefined, 12);
    for (const a of [0, HALF_PI]) b.torus(m.dark, 0.16, 0.012, [x, 2.06, front + 0.3], [0, a, 0], undefined, 16);
  }
  // 증기 배기구
  b.cyl(m.copper, 0.16, 0.18, 1.9, [1.35, 2.4, 1.1], undefined, 14);
  b.torus(m.copper, 0.24, 0.16, [1.11, 3.35, 1.1], undefined, HALF_PI, 10);
  b.cyl(m.dark, 0.2, 0.2, 0.14, [1.11, 3.59, 1.1], [0, 0, HALF_PI], 14);
  for (const y of [2.3, 3.1]) b.torus(m.brass, 0.18, 0.03, [1.35, y, 1.1], [HALF_PI, 0, 0], undefined, 16);

  const plate = createPlate(THREE, 2.0, 0.5, 'OUTPOST 01', '제1 지열 대피소');
  plate.position.set(s.x - 0.1, gy + 1.72, s.z + s.d * 0.5 - 0.72);
  plate.rotation.y = Math.PI;
  root.add(plate);
  // 녹슨 철판 그림이 있으면 황동 명판 대신 단다. 정사각형 그림에서 글자가 있는 가운데 띠만 잘라 쓴다
  loadDecal(THREE, 'outpost01_sign', (map) => {
    const { width, height } = plate.geometry.parameters;
    const band = (height / width) * (map.image.width / map.image.height);
    map.repeat.set(1, band);
    map.offset.set(0, (1 - band) * 0.5);
    plate.material.map.dispose();
    plate.material.dispose();
    plate.material = decalMaterial(THREE, map, { metalness: 0.35, roughness: 0.6 });
  });

  for (const [x, y, z, w, h, d, seed] of [
    [-0.3, 2.1, 1.2, 3.4, 0.7, 1.3, 1], [-2.5, 0, 0.5, 1.7, 2.6, 3.4, 2], [2.5, 0, 0.6, 1.7, 2.5, 3.2, 3], [0, 0, 2.2, 6.2, 3.4, 2.4, 4],
  ]) {
    const cap = buildSnowDriftCap(THREE, w, h, d, seed);
    cap.position.set(s.x + x, gy + y, s.z + z);
    root.add(cap);
  }
}

function buildFurnace(THREE, b, m) {
  const s = OUTPOST.furnace;
  b.at(s.x, getGroundElevation(s.x, s.z), s.z);
  const hw = s.w * 0.5;
  const hd = s.d * 0.5;
  // 벽돌 화덕: 앞쪽 아궁이가 열려 있다
  b.box(m.slab, s.w, 0.14, s.d, [0, 0.07, 0]);
  for (const side of [-1, 1]) b.box(m.brick, 0.46, 0.86, s.d - 0.1, [side * (hw - 0.25), 0.53, 0]);
  b.box(m.brick, s.w - 0.9, 0.86, 0.4, [0, 0.53, -hd + 0.25]);
  b.box(m.iron, s.w - 0.04, 0.12, 0.3, [0, 0.9, hd - 0.2]);
  b.box(m.coal, s.w - 0.94, 0.16, s.d - 0.6, [0, 0.22, 0.08]);
  for (let i = 0; i < 4; i++) b.ball(m.coal, 0.12, [-0.33 + i * 0.22, 0.33, 0.12 + (i % 2) * 0.14], [1.2, 0.8, 1]);
  for (const x of [-0.3, -0.1, 0.1, 0.3]) b.cyl(m.dark, 0.022, 0.022, 0.66, [x, 0.52, hd - 0.16], undefined, 8);
  // 상단 철제 바스켓
  b.torus(m.dark, 0.6, 0.04, [0, BASKET_Y - 0.06, 0], [HALF_PI, 0, 0], undefined, 24);
  b.torus(m.brass, 0.68, 0.045, [0, BASKET_Y + 0.3, 0], [HALF_PI, 0, 0], undefined, 28);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    b.cyl(m.dark, 0.02, 0.02, 0.4, [Math.cos(a) * 0.64, BASKET_Y + 0.12, Math.sin(a) * 0.64], [Math.sin(a) * 0.2, 0, -Math.cos(a) * 0.2], 6);
  }
  for (let i = -2; i <= 2; i++) b.box(m.dark, 0.05, 0.05, 1.16 - Math.abs(i) * 0.16, [i * 0.2, BASKET_Y - 0.06, 0]);
  // 보일러에서 오는 열기 배관
  const px = OUTPOST.pipe.x - s.x;
  b.cyl(m.copper, 0.13, 0.13, 1.5, [px, 0.62, 0], [0, 0, HALF_PI], 14);
  for (const dx of [-0.45, 0.05, 0.4]) b.torus(m.brass, 0.14, 0.035, [px + dx, 0.62, 0], [0, HALF_PI, 0], undefined, 16);
  b.cyl(m.dark, 0.04, 0.05, 0.56, [px, 0.28, 0], undefined, 8);
  // 압력 타이머 기둥과 모래시계 받침
  b.cyl(m.dark, 0.05, 0.06, 1.2, [hw - 0.16, 1.4, hd - 0.2], undefined, 10);
  b.box(m.brass, 0.34, 0.05, 0.3, [-hw + 0.24, 0.99, hd - 0.2]);
}

function buildRack(THREE, b, m) {
  const s = OUTPOST.rack;
  b.at(s.x, getGroundElevation(s.x, s.z), s.z);
  const hw = s.w * 0.5;
  const hd = s.d * 0.5;
  for (const x of [-hw + 0.05, hw - 0.05]) {
    for (const z of [-hd + 0.05, hd - 0.05]) b.box(m.dark, 0.08, 2.3, 0.08, [x, 1.15, z]);
    b.box(m.dark, 0.04, 0.05, 2.1, [x, 1.2, 0], [1.16, 0, 0]);
  }
  for (const y of SHELF_Y) {
    b.box(m.iron, s.w, 0.05, s.d, [0, y - 0.03, 0]);
    b.box(m.brass, s.w, 0.07, 0.03, [0, y - 0.03, hd]);
  }
  b.box(m.plate, s.w + 0.16, 0.05, s.d + 0.2, [0, 2.34, 0], [0.06, 0, 0]);
  // 맨 아래 나무 팔레트
  for (const z of [-0.32, 0, 0.32]) b.box(m.wood, s.w - 0.24, 0.05, 0.2, [0, 0.14, z]);
  for (const x of [-0.95, 0, 0.95]) b.box(m.wood, 0.12, 0.11, s.d - 0.1, [x, 0.06, 0]);
}

/** 아치 지붕 면: 폭 w, 깊이 d, 처마에서 rise만큼 솟는다 */
function archGeometry(THREE, w, d, rise, lift = 0) {
  const g = new THREE.PlaneGeometry(w, d, 28, 1);
  g.rotateX(-HALF_PI);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getX(i) / (w * 0.5);
    pos.setY(i, rise * Math.sqrt(Math.max(0, 1 - t * t * 0.96)) + lift);
  }
  g.computeVertexNormals();
  return g;
}

function buildHangar(THREE, b, m, root) {
  const s = OUTPOST.hangar;
  const gy = getGroundElevation(s.x, s.z);
  b.at(s.x, gy, s.z);
  const hw = s.w * 0.5;
  const hd = s.d * 0.5;
  b.box(m.slab, s.w - 0.1, 0.1, s.d, [0, 0, 0], undefined, 5);
  for (const side of [-1, 1]) {
    // 벽: 붉은 벽돌 하단 + 골판 철판 상단
    b.box(m.brick, s.wallThickM, 1.1, s.d, [side * hw, 0.55, 0]);
    b.box(m.plate, s.wallThickM * 0.4, EAVE_Y - 1.1, s.d, [side * hw, (EAVE_Y + 1.1) * 0.5, 0]);
    for (let z = -hd + 0.3; z < hd; z += 0.42) b.box(m.iron, s.wallThickM * 0.55, EAVE_Y - 1.15, 0.07, [side * hw, (EAVE_Y + 1.1) * 0.5, z]);
    for (const end of [-1, 1]) {
      b.box(m.dark, s.postM * 0.62, EAVE_Y, s.postM * 0.62, [side * hw, EAVE_Y * 0.5, end * hd]);
      b.box(m.iron, s.postM, 0.4, s.postM, [side * hw, 0.2, end * hd]);
      b.box(m.brass, s.postM * 0.8, 0.1, s.postM * 0.8, [side * hw, EAVE_Y - 0.2, end * hd]);
    }
    b.box(m.iron, 0.3, 0.22, s.d + 0.3, [side * hw, EAVE_Y, 0]);
  }

  // 철골 아치 세 줄 + 리벳 + 트러스, 앞뒤 처마에 두툼한 눈
  const segs = 16;
  const archY = (x) => EAVE_Y + ARCH_RISE * Math.sqrt(Math.max(0, 1 - (x / hw) ** 2 * 0.96));
  for (let i = 0; i < segs; i++) {
    const x0 = -hw + (i / segs) * s.w;
    const x1 = x0 + s.w / segs;
    const y0 = archY(x0);
    const y1 = archY(x1);
    const mid = [(x0 + x1) * 0.5, (y0 + y1) * 0.5];
    const span = Math.hypot(x1 - x0, y1 - y0);
    const lean = [0, 0, Math.atan2(y1 - y0, x1 - x0)];
    for (const end of [-1, 0, 1]) {
      b.box(m.dark, span + 0.05, 0.26, 0.2, [mid[0], mid[1] - 0.16, end * hd], lean, 1);
      if (end === 0) continue;
      b.ball(m.brass, 0.045, [x0, y0 - 0.16, end * (hd + 0.11)]);
      b.add(new THREE.SphereGeometry(0.5, 10, 8), m.snow, [mid[0], mid[1] + 0.16, end * (hd + 0.28)], lean, [span * 1.35, 0.4 + 0.08 * Math.sin(i * 2.3), 0.3]);
    }
  }
  for (const z of [-hd, 0, hd]) {
    b.box(m.iron, s.w, 0.12, 0.12, [0, EAVE_Y, z]);
    for (const x of [-4.4, -1.6, 1.6, 4.4]) b.box(m.iron, 0.07, archY(x) - EAVE_Y - 0.1, 0.07, [x, (archY(x) + EAVE_Y) * 0.5 - 0.1, z]);
  }
  b.add(archGeometry(THREE, s.w + 0.3, s.d + 0.5, ARCH_RISE), m.plate, [0, EAVE_Y, 0], undefined, undefined, 5);
  b.add(archGeometry(THREE, s.w + 0.36, s.d + 0.62, ARCH_RISE, 0.28), m.snow, [0, EAVE_Y, 0], undefined, undefined, 4);

  // 매달린 작업등
  for (const x of [-4.4, 4.4]) {
    b.cyl(m.dark, 0.012, 0.012, 0.8, [x, EAVE_Y - 0.4, -0.6], undefined, 6);
    b.cyl(m.redPaint, 0.08, 0.34, 0.2, [x, EAVE_Y - 0.86, -0.6], undefined, 18);
    b.ball(m.lamp, 0.12, [x, EAVE_Y - 0.98, -0.6]);
  }

  const sign = createPlate(THREE, 3.6, 0.9, 'OUTPOST 01', '정비 격납고');
  sign.position.set(s.x - 3.6, gy + EAVE_Y + 0.72, s.z + hd + 0.16); // 보일러 굴뚝에 가리지 않는 왼쪽
  root.add(sign);
  for (const side of [-1, 1]) {
    const drift = buildSnowDriftCap(THREE, 2.2, 2.4, s.d * 1.2, 5 + side);
    drift.position.set(s.x + side * (hw + 1.25), gy, s.z);
    root.add(drift);
  }
}

function buildBenchTop(b, m, s) {
  const hw = s.w * 0.5;
  const hd = s.d * 0.5;
  b.box(m.wood, s.w, 0.1, s.d, [0, 0.92, 0]);
  b.box(m.brass, s.w + 0.02, 0.05, 0.04, [0, 0.92, hd]);
  for (const x of [-hw + 0.1, hw - 0.1]) {
    for (const z of [-hd + 0.1, hd - 0.1]) b.box(m.dark, 0.1, 0.88, 0.1, [x, 0.44, z]);
  }
  b.box(m.dark, s.w - 0.2, 0.06, s.d - 0.2, [0, 0.28, 0]);
}

function buildSurvivorBench(THREE, b, m, root) {
  const s = OUTPOST.survivor;
  const gy = getGroundElevation(s.x, s.z);
  b.at(s.x, gy, s.z);
  buildBenchTop(b, m, s);
  const back = -s.d * 0.5 + 0.06;
  const z = back + 0.09;
  // 공구 걸이판
  b.box(m.dark, s.w, 1.3, 0.06, [0, 1.7, back]);
  b.box(m.brass, s.w + 0.04, 0.07, 0.09, [0, 2.36, back]);
  for (const [x, len] of [[-1.08, 0.62], [-0.9, 0.5], [-0.72, 0.4]]) {   // 렌치 세 개
    b.box(m.iron, 0.05, len, 0.03, [x, 1.75, z]);
    b.torus(m.iron, 0.065, 0.025, [x, 1.75 + len * 0.5 + 0.04, z], undefined, Math.PI * 1.5, 12);
  }
  b.cyl(m.wood, 0.03, 0.035, 0.95, [0.02, 1.62, z + 0.03], undefined, 8);  // 해빙 해머
  b.box(m.iron, 0.46, 0.2, 0.2, [0.02, 2.12, z + 0.07]);
  b.torus(m.copper, 0.13, 0.025, [0.02, 2.12, z + 0.07], [0, HALF_PI, 0], undefined, 14);
  for (const side of [-1, 1]) {   // 방한 장갑 한 켤레
    const x = 0.62 + side * 0.15;
    b.box(m.leather, 0.17, 0.26, 0.1, [x, 1.72, z + 0.03]);
    b.box(m.cloth, 0.19, 0.12, 0.12, [x, 1.9, z + 0.03]);
    b.cyl(m.leather, 0.03, 0.03, 0.14, [x + side * 0.1, 1.7, z + 0.03], [0, 0, side * 0.7], 8);
  }
  // 작업대 위: 공구함 · 바이스 · 기름통
  b.box(m.redPaint, 0.56, 0.24, 0.3, [-0.82, 1.09, 0.08]);
  b.cyl(m.brass, 0.02, 0.02, 0.4, [-0.82, 1.26, 0.08], [0, 0, HALF_PI], 8);
  b.box(m.iron, 0.2, 0.2, 0.28, [0.1, 1.07, 0.2]);
  b.cyl(m.brass, 0.018, 0.018, 0.34, [0.1, 1.07, 0.42], [0, 0, HALF_PI], 8);
  b.cyl(m.copper, 0.1, 0.12, 0.28, [0.92, 1.11, 0.1], undefined, 12);
  const gauge = buildPressureGauge(THREE, 0.17);
  gauge.position.set(s.x + 1.05, gy + 1.95, s.z + z + 0.06);
  root.add(gauge);
}

function buildWorkshop(THREE, b, m, root) {
  const s = OUTPOST.workshop;
  const gy = getGroundElevation(s.x, s.z);
  b.at(s.x, gy, s.z);
  buildBenchTop(b, m, s);
  // 기울어진 청사진 도면판
  b.box(m.wood, 1.5, 1.12, 0.05, [-0.4, 1.62, -0.2], [-0.2, 0, 0]);
  for (const x of [-0.95, 0.15]) b.box(m.dark, 0.06, 1.0, 0.06, [x, 1.42, -0.36]);
  const print = new THREE.Mesh(new THREE.PlaneGeometry(1.32, 0.96), new THREE.MeshStandardMaterial({ map: blueprintTexture(THREE), roughness: 0.85 }));
  print.position.set(s.x - 0.4, gy + 1.63, s.z - 0.165);
  print.rotation.x = -0.2;
  root.add(print);
  // 상판 위에 비스듬히 펼쳐 둔 도면 (그림이 있을 때만)
  loadDecal(THREE, 'blueprint_sheet', (map) => {
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.66 * map.image.height / map.image.width), decalMaterial(THREE, map, { roughness: 0.9 }));
    sheet.geometry.rotateX(-HALF_PI);
    sheet.rotation.y = 0.08;
    sheet.position.set(s.x - 0.32, gy + 0.975, s.z + 0.13);
    sheet.receiveShadow = true;
    root.add(sheet);
  });
  // 작업등 · 구동축에 끼운 기어
  b.cyl(m.brass, 0.02, 0.02, 0.9, [0.62, 1.4, -0.3], [0, 0, -0.25], 8);
  b.cyl(m.brass, 0.05, 0.16, 0.16, [0.72, 1.86, -0.24], [0.5, 0, 0.3], 14);
  b.ball(m.lamp, 0.06, [0.74, 1.78, -0.2]);
  b.cyl(m.iron, 0.05, 0.05, 0.8, [0.75, 1.17, 0.14], [0, 0, HALF_PI], 10);
  for (const [x, r, mat] of [[0.5, 0.16, m.copper], [0.78, 0.12, m.copper], [1.02, 0.19, m.brass]]) b.cyl(mat, r, r, 0.07, [x, 1.17, 0.14], [0, 0, HALF_PI], 14);
  b.box(m.iron, 0.3, 0.14, 0.24, [-1.02, 1.04, 0.22]);

  const p = OUTPOST.pad;
  const pad = new THREE.Mesh(new THREE.BoxGeometry(p.w, 0.08, p.d), new THREE.MeshStandardMaterial({ map: padTexture(THREE), metalness: 0.35, roughness: 0.6 }));
  pad.position.set(p.x, getGroundElevation(p.x, p.z) + 0.07, p.z);
  pad.receiveShadow = true;
  root.add(pad);
}

/** 크레인 기둥은 정적 묶음에 넣고, 돌아가는 팔은 따로 돌려준다 */
function buildCrane(THREE, b, m) {
  const s = OUTPOST.crane;
  const gy = getGroundElevation(s.x, s.z);
  b.at(s.x, gy, s.z);
  b.box(m.iron, s.w, 0.2, s.d, [0, 0.1, 0]);
  b.cyl(m.yellowPaint, 0.13, 0.17, 2.5, [0, 1.35, 0], undefined, 14);
  b.torus(m.dark, 0.16, 0.05, [0, 2.5, 0], [HALF_PI, 0, 0], undefined, 16);

  const arm = new THREE.Group();
  arm.position.set(s.x, gy + 2.62, s.z);
  const a = new PartBatch(THREE);
  a.cyl(m.dark, 0.17, 0.17, 0.2, [0, 0, 0], undefined, 14);
  a.box(m.yellowPaint, 2.8, 0.16, 0.16, [-1.2, 0.12, 0]);
  a.box(m.dark, 0.36, 0.3, 0.3, [0.34, 0.12, 0]);
  a.cyl(m.dark, 0.015, 0.015, 1.0, [-2.35, -0.42, 0], undefined, 6);
  a.box(m.dark, 0.16, 0.16, 0.12, [-2.35, -0.86, 0]);
  a.torus(m.brass, 0.1, 0.028, [-2.35, -1.0, 0], undefined, Math.PI * 1.5, 14);
  a.build(arm);
  return arm;
}

function buildRadio(THREE, b, m) {
  const s = OUTPOST.radio;
  b.at(s.x, getGroundElevation(s.x, s.z), s.z);
  const fz = s.d * 0.5;
  b.box(m.dark, s.w, 0.86, s.d, [0, 0.45, 0]);
  b.box(m.iron, s.w - 0.06, 0.56, s.d - 0.16, [0, 1.16, -0.05], [-0.16, 0, 0]);
  b.box(m.brass, s.w + 0.04, 0.05, s.d + 0.04, [0, 0.89, 0]);
  // 스피커 그릴 · 손잡이 · 주파수판
  b.cyl(m.brass, 0.17, 0.17, 0.04, [-0.22, 0.5, fz + 0.01], [HALF_PI, 0, 0], 20);
  for (let i = -2; i <= 2; i++) b.box(m.dark, 0.3, 0.018, 0.02, [-0.22, 0.5 + i * 0.055, fz + 0.04]);
  for (const y of [0.42, 0.6]) b.cyl(m.brass, 0.055, 0.06, 0.07, [0.24, y, fz + 0.03], [HALF_PI, 0, 0], 14);
  b.box(m.tube, 0.5, 0.1, 0.03, [-0.08, 1.22, fz - 0.1], [-0.16, 0, 0]);
  for (const x of [-0.28, -0.12, 0.04, 0.2]) b.cyl(m.brass, 0.032, 0.036, 0.06, [x, 1.04, fz - 0.07], [HALF_PI, 0, 0], 10);
  // 진공관 네 개 + 안테나
  for (let i = 0; i < 4; i++) {
    const x = -0.32 + i * 0.16;
    b.cyl(m.brass, 0.045, 0.05, 0.05, [x, 1.45, -0.12], undefined, 10);
    b.ball(m.tube, 0.05, [x, 1.55, -0.12], [1, 1.7, 1]);
  }
  b.cyl(m.brass, 0.01, 0.022, 1.7, [0.36, 2.2, -0.16], [0, 0, -0.06], 8);
  for (const y of [1.9, 2.3, 2.7]) b.torus(m.copper, 0.16 - (y - 1.9) * 0.1, 0.012, [0.36 + (y - 2.2) * 0.06, y, -0.16], [HALF_PI, 0, 0], undefined, 16);
}

/** 거점 구조물을 모두 세운다. 움직여야 하는 크레인 팔과 빛나는 재질은 호출한 쪽이 다룬다 */
export function buildOutpostStructures(THREE, root) {
  const mats = createMaterials(THREE);
  const b = new PartBatch(THREE);
  buildHatch(THREE, b, mats, root);
  buildFurnace(THREE, b, mats);
  buildRack(THREE, b, mats);
  buildHangar(THREE, b, mats, root);
  buildSurvivorBench(THREE, b, mats, root);
  buildWorkshop(THREE, b, mats, root);
  const craneArm = buildCrane(THREE, b, mats);
  buildRadio(THREE, b, mats);
  b.build(root);
  root.add(craneArm);
  return { mats, craneArm };
}
