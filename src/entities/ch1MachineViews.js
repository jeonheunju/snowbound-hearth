/**
 * SNOWBOUND HEARTH — Ch.1 소형 기계 3D 모델과 연출
 *
 * - buildMachineModel: 기계 모델 (종류마다 한 번 만들고 복제해 형상을 나눠 쓴다). 정면은 +Z
 * - Ch1MachineView: 설치된 기계 · 썰매 짐과 밧줄 · 지열 바닥 · 탐지 파동 · 조립 패드 연출
 */

import { OUTPOST, getGroundElevation } from '../config.js?v=75';
import { BALANCE, getHeatStakeRadius } from '../data/balance.js?v=75';
import { getSteampunkMaterials } from '../art/steampunkMaterials.js?v=75';
import { PartBatch } from '../art/partBatch.js?v=75';

const HALF_PI = Math.PI * 0.5;
const VIEW_DIST_M = 95;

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

const BUILDERS = { heat_stake: buildStake, hand_sled: buildSled, clockwork_pinger: buildPinger };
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

    // 탐지 파동 링 (땅을 훑고 퍼진다)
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

  spawnWave(x, y, z, radius) {
    const w = this.waves[this._waveCursor];
    this._waveCursor = (this._waveCursor + 1) % this.waves.length;
    Object.assign(w, { t: 0, radius });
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
    for (const name of ['coal', 'cargo', 'antenna', 'key']) e[name] = root.getObjectByName(name);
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
    this.entries.delete(id);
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
      if (!e.root.visible) continue;
      e.root.position.set(item.x, item.y, item.z);
      e.root.rotation.y = item.yaw;
      if (item.type === 'heat_stake') this._updateStake(item, e, dt, elapsedSec, spawnSteam);
      else if (item.type === 'hand_sled') this._updateSled(item, e, dt, spawnParticle);
      else this._updatePinger(item, e, dt, onPingerTick);
    }
    if (this.coalMat) this.coalMat.emissiveIntensity = 2 + 0.5 * Math.sin(elapsedSec * 3.1) + 0.3 * Math.sin(elapsedSec * 11.3);
    this.warmMat.emissiveIntensity = 0.04 + 0.025 * Math.sin(elapsedSec * 1.7);
    this._updateWaves(dt);
    this._updateAssembly(dt, elapsedSec, holdAssembly, spawnParticle);
  }
}
