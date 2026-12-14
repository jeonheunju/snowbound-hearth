/**
 * SNOWBOUND HEARTH — Outpost 01 「제1 지열 대피소 & 정비 격납고」 3D 뷰
 *
 * - 1슬롯 해동로(녹는 얼음 · 진행 링 · 모래시계) · 3단 자재 랙 · 라디오 램프 · 크레인처럼 움직이는 것들을 맡는다.
 * - 움직이지 않는 구조물은 outpostStructures.js가 재질별 메시 하나로 합쳐 만든다.
 * - 배치는 balance.js outpost.layout 하나에서 읽는다 (충돌 worldColliders.js와 같은 값).
 */

import { BALANCE, FROZEN_TIERS, PART_DEFS, getIceShellState, getRackDisplayCounts } from '../data/balance.js?v=76';
import { OUTPOST, getGroundElevation } from '../config.js?v=76';
import { PartBatch } from '../art/partBatch.js?v=76';
import { createDialTexture, createLiveGauge } from './hearth.js?v=76';
import { BASKET_Y, SHELF_Y, buildOutpostStructures } from './outpostStructures.js?v=76';

const HALF_PI = Math.PI * 0.5;
const CHUNK_SCALE = 1.45;       // 바스켓에 얹힌 덩어리 크기

/** 랙에 쌓이는 종류별 한 묶음 모형 (재질 하나로 합친 지오메트리) */
function createStockShape(THREE, id) {
  const b = new PartBatch(THREE);
  const mat = {};
  if (id === 'scrap') {
    for (let i = 0; i < 3; i++) b.box(mat, 0.44, 0.024, 0.3, [0.01 * i, 0.016 + i * 0.028, -0.008 * i], [0, i * 0.05, 0], 1);
    b.box(mat, 0.05, 0.088, 0.31, [0.1, 0.045, 0], undefined, 1);
  } else if (id === 'gear') {
    b.cyl(mat, 0.125, 0.125, 0.05, [0, 0.03, 0], undefined, 16);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      b.box(mat, 0.05, 0.05, 0.05, [Math.cos(a) * 0.14, 0.03, Math.sin(a) * 0.14], [0, -a, 0], 1);
    }
    b.cyl(mat, 0.045, 0.045, 0.09, [0, 0.045, 0], undefined, 10);
  } else if (id === 'bolt') {
    for (const [x, z] of [[-0.05, 0], [0.05, 0.05], [0.04, -0.06]]) {
      b.cyl(mat, 0.045, 0.045, 0.04, [x, 0.02, z], undefined, 6);
      b.cyl(mat, 0.022, 0.022, 0.16, [x, 0.12, z], undefined, 8);
    }
  } else if (id === 'pipe') {
    b.cyl(mat, 0.05, 0.05, 0.6, [0, 0.055, 0], [HALF_PI, 0, 0], 12);
    for (const z of [-0.28, 0.28]) b.cyl(mat, 0.066, 0.066, 0.05, [0, 0.06, z], [HALF_PI, 0, 0], 12);
  } else if (id === 'valve') {
    b.cyl(mat, 0.06, 0.08, 0.16, [0, 0.08, 0], undefined, 10);
    b.cyl(mat, 0.035, 0.035, 0.3, [0, 0.08, 0], [0, 0, HALF_PI], 10);
    b.torus(mat, 0.1, 0.018, [0, 0.24, 0], [HALF_PI, 0, 0], undefined, 16);
    b.cyl(mat, 0.015, 0.015, 0.1, [0, 0.2, 0], undefined, 6);
  } else if (id === 'coil') {
    b.cyl(mat, 0.04, 0.04, 0.32, [0, 0.16, 0], undefined, 10);
    for (let i = 0; i < 5; i++) b.torus(mat, 0.075, 0.018, [0, 0.05 + i * 0.055, 0], [HALF_PI, 0, 0], undefined, 14);
  } else {
    b.ball(mat, 0.1, [0, 0.14, 0]);
    for (let i = 0; i < 3; i++) b.torus(mat, 0.125, 0.018, [0, 0.14, 0], [i * 1.05, i * 0.7, 0], undefined, 16);
    b.cyl(mat, 0.07, 0.08, 0.05, [0, 0.025, 0], undefined, 10);
  }
  return b.mergeFor(mat);
}

const SHELF_OF = { bolt: [0, -1], gear: [0, 1], pipe: [1, -1], valve: [1, 1], coil: [2, -1], core: [2, 1] };

/** i번째 묶음 자리 [x, y, z, yaw] (랙 중심 기준). 고철은 팔레트, 부품은 선반 반 칸씩 */
function getStockSlot(id, i) {
  if (id === 'scrap') return [-0.84 + (i % 4) * 0.56, 0.175 + Math.floor(i / 4) * 0.094, 0.02, ((i % 3) - 1) * 0.06];
  const [shelf, side] = SHELF_OF[id];
  const y = SHELF_Y[shelf];
  const cx = side * 0.56;
  if (id === 'pipe') {
    const row = i < 3 ? 0 : i < 5 ? 1 : 2;       // 3 · 2 · 1 피라미드
    const n = i - [0, 3, 5][row];
    return [cx + (n - (2 - row) * 0.5) * 0.15, y + row * 0.11, 0, 0];
  }
  if (id === 'gear') return [cx + (i % 2 ? 0.2 : -0.2), y + Math.floor(i / 2) * 0.1, 0.05, i * 0.35];
  return [cx + ((i % 3) - 1) * 0.3, y, i < 3 ? 0.16 : -0.16, i * 0.9];
}

const RUST = 0x7a3f22;
const POLISHED = 0xc2923f;

const isIcePart = (o) => o.name === 'ice' || o.name === 'frost';

export class OutpostView {
  /** createChunkMesh(tierId): 고철 더미와 같은 얼음 덩어리 모델 공장 */
  constructor(THREE, scene, sim, createChunkMesh) {
    this.THREE = THREE;
    this.sim = sim;
    this.createChunkMesh = createChunkMesh;
    this.group = new THREE.Group();

    const { mats, craneArm } = buildOutpostStructures(THREE, this.group);
    this.mats = mats;
    this.craneArm = craneArm;

    this._buildFurnaceLive(THREE);
    this._buildStock(THREE);

    // 무전기 주파수 램프 (혼자 깜박인다)
    const r = OUTPOST.radio;
    this.radioLampMat = new THREE.MeshStandardMaterial({ color: 0x6a2c0a, emissive: 0xff7a18, emissiveIntensity: 1 });
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), this.radioLampMat);
    lamp.position.set(r.x + 0.34, getGroundElevation(r.x, r.z) + 1.2, r.z + r.d * 0.5 - 0.06);
    this.group.add(lamp);
    this._radioBurstSec = 0;

    // 격납고 안쪽 작업등
    const h = OUTPOST.hangar;
    const work = new THREE.PointLight(0xffb565, 9, 17, 1.5);
    work.position.set(h.x, getGroundElevation(h.x, h.z) + 2.9, h.z - 0.2);
    this.group.add(work);

    scene.add(this.group);
  }

  _buildFurnaceLive(THREE) {
    const s = OUTPOST.furnace;
    this.furnaceY = getGroundElevation(s.x, s.z);
    const root = new THREE.Group();
    root.position.set(s.x, this.furnaceY, s.z);
    this.group.add(root);

    this.chunkHost = new THREE.Group();
    this.chunkHost.position.set(0, BASKET_Y - 0.02, 0);
    this.chunkHost.scale.setScalar(CHUNK_SCALE);
    root.add(this.chunkHost);
    this.chunkId = null;
    this.iceParts = [];

    // 덩어리마다 녹는 정도가 달라야 하므로 얼음 재질은 해동로 전용으로 둔다
    this.iceMat = new THREE.MeshStandardMaterial({ color: 0xa9dcf4, roughness: 0.12, metalness: 0.05, transparent: true, depthWrite: false, flatShading: true });
    this.frostMat = new THREE.MeshStandardMaterial({ color: 0xe3f1fa, roughness: 0.5, transparent: true, flatShading: true });

    // 녹이 슬어 있던 부품은 녹으면서 황동빛을 되찾는다
    this.rustColor = new THREE.Color(RUST);
    this.polishedColor = new THREE.Color(POLISHED);
    this.partMat = new THREE.MeshStandardMaterial({ color: RUST, roughness: 0.5, metalness: 0.7 });
    this.polishedMat = new THREE.MeshStandardMaterial({ color: POLISHED, roughness: 0.38, metalness: 0.8 });

    this.dial = createLiveGauge(THREE, 0.2, createDialTexture(THREE));
    this.dial.group.position.set(s.w * 0.5 - 0.16, 2.12, s.d * 0.5 - 0.16);
    root.add(this.dial.group);

    this._buildHourglass(THREE, root);

    // 화덕 위 진행 링 (플레이어를 바라본다)
    this.ring = new THREE.Group();
    this.ring.position.set(0, 2.0, 0);
    const ringMat = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false, fog: false });
    const track = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.36, 48), ringMat(0x1d1712, 0.62));
    this.ringSegs = 64;
    this.ringFill = new THREE.Mesh(new THREE.RingGeometry(0.262, 0.338, this.ringSegs, 1, HALF_PI, -Math.PI * 2), ringMat(0xffa033, 1));
    this.ringFill.position.z = 0.004;
    this.ringFill.renderOrder = 1;
    this.ring.add(track, this.ringFill);
    this.ring.visible = false;
    root.add(this.ring);

    this.furnaceLight = new THREE.PointLight(0xff6a1c, 3.2, 8, 1.7);
    this.furnaceLight.position.set(0, 0.75, s.d * 0.5 + 0.25);
    root.add(this.furnaceLight);
    this._dripAccum = 0;
    this._steamAccum = 0;
    this._flashSec = 0;
  }

  _buildHourglass(THREE, root) {
    const s = OUTPOST.furnace;
    const glassMat = new THREE.MeshStandardMaterial({ color: 0xdff1f5, transparent: true, opacity: 0.3, roughness: 0.08, depthWrite: false });
    const sandMat = new THREE.MeshStandardMaterial({ color: 0xe0a94a, roughness: 0.9 });
    const hg = new THREE.Group();
    hg.position.set(-s.w * 0.5 + 0.24, 1.26, s.d * 0.5 - 0.2);
    const frame = new PartBatch(THREE);
    for (const y of [-0.23, 0.23]) frame.cyl(this.mats.brass, 0.13, 0.13, 0.03, [0, y, 0], undefined, 16);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      frame.cyl(this.mats.brass, 0.012, 0.012, 0.46, [Math.cos(a) * 0.11, 0, Math.sin(a) * 0.11], undefined, 6);
    }
    frame.build(hg);
    const cone = new THREE.ConeGeometry(0.085, 0.2, 14);
    const upGlass = new THREE.Mesh(cone, glassMat);
    upGlass.rotation.x = Math.PI;
    upGlass.position.y = 0.11;
    const downGlass = new THREE.Mesh(cone, glassMat);
    downGlass.position.y = -0.11;
    // 위 모래는 꼭짓점, 아래 모래는 바닥이 원점이라 크기만 바꾸면 줄고 쌓인다
    const topGeom = new THREE.ConeGeometry(0.076, 0.18, 14);
    const bottomGeom = topGeom.clone();
    topGeom.rotateX(Math.PI);
    topGeom.translate(0, 0.09, 0);
    bottomGeom.translate(0, 0.09, 0);
    this.sandTop = new THREE.Mesh(topGeom, sandMat);
    this.sandTop.position.y = 0.012;
    this.sandBottom = new THREE.Mesh(bottomGeom, sandMat);
    this.sandBottom.position.y = -0.205;
    hg.add(upGlass, downGlass, this.sandTop, this.sandBottom);
    root.add(hg);
  }

  _buildStock(THREE) {
    const m = this.mats;
    const s = OUTPOST.rack;
    const coreMat = new THREE.MeshStandardMaterial({ color: 0xa8641f, emissive: 0xff6a14, emissiveIntensity: 0.35, roughness: 0.4, metalness: 0.6 });
    const matOf = { scrap: m.iron, bolt: m.dark, gear: m.brass, pipe: m.copper, valve: m.brass, coil: m.copper, core: coreMat };
    this.stock = {};
    this._stockKey = '';
    this._deliveries = [];
    const root = new THREE.Group();
    root.position.set(s.x, getGroundElevation(s.x, s.z), s.z);
    this.group.add(root);
    const dummy = new THREE.Object3D();
    for (const id of ['scrap', ...PART_DEFS.map((p) => p.id)]) {
      const cap = (id === 'scrap' ? BALANCE.rackDisplay.scrap : BALANCE.rackDisplay.part).cap;
      const mesh = new THREE.InstancedMesh(createStockShape(THREE, id), matOf[id], cap);
      for (let i = 0; i < cap; i++) {
        const [x, y, z, yaw] = getStockSlot(id, i);
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, yaw, 0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.computeBoundingSphere(); // 가득 찼을 때 기준으로 잡아 둔다
      mesh.count = 0;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      root.add(mesh);
      this.stock[id] = mesh;
    }
  }

  _setChunk(chunk) {
    this.chunkHost.clear();
    this.chunkId = chunk ? chunk.id : null;
    this.iceParts = [];
    if (!chunk) return;
    const model = this.createChunkMesh(chunk.tierId);
    model.traverse((o) => {
      if (o.material?.name === 'rust') o.material = this.partMat;
      if (!isIcePart(o)) return;
      o.material = o.name === 'ice' ? this.iceMat : this.frostMat;
      this.iceParts.push({ mesh: o, scale: o.scale.clone() });
    });
    this.chunkHost.add(model);
  }

  /** 해동 완료: 얼음이 벗겨진 부품이 랙으로 날아간다. 도착할 때까지 랙 표시는 그대로 둔다 */
  deliver(tierId) {
    const model = this.createChunkMesh(tierId);
    model.traverse((o) => {
      if (isIcePart(o)) o.visible = false;
      else if (o.material?.name === 'rust') o.material = this.polishedMat;
    });
    this.group.add(model);
    const tier = FROZEN_TIERS.find((t) => t.id === tierId);
    this._deliveries.push({ model, t: 0, slot: getStockSlot(tier.partId, 1) });
    this._flashSec = 0.6;
  }

  /** 무전기가 말하는 동안 램프가 빠르게 깜박인다 */
  blinkRadio(sec) {
    this._radioBurstSec = Math.max(this._radioBurstSec, sec);
  }

  update(dt, elapsedSec, spawnParticle, spawnSteam) {
    const { state } = this.sim;
    const p = state.player;
    const f = state.furnaceState;
    const s = OUTPOST.furnace;
    const thawing = f.status === 'THAWING';
    if ((thawing ? f.chunk.id : null) !== this.chunkId) this._setChunk(thawing ? f.chunk : null);

    const left = thawing ? f.remainingSec / f.totalSec : 0;
    const pulse = 1 + 0.14 * Math.sin(elapsedSec * 10.3) + 0.08 * Math.sin(elapsedSec * 17.9);
    this._flashSec = Math.max(0, this._flashSec - dt);
    this.furnaceLight.intensity = ((thawing ? 6.5 : 3.2) + this._flashSec * 14) * pulse;
    this.mats.coal.emissiveIntensity = (thawing ? 2.6 : 1.7) * pulse;
    this.dial.set(thawing ? 1 - left : 0);
    this.sandTop.scale.setScalar(Math.max(0.001, Math.cbrt(thawing ? left : 1)));
    this.sandBottom.scale.set(1, Math.max(0.001, thawing ? 1 - left : 0), 1);

    this.ring.visible = thawing;
    if (thawing) {
      this.ring.rotation.y = Math.atan2(p.x - s.x, p.z - s.z);
      this.ringFill.geometry.setDrawRange(0, 6 * Math.round(this.ringSegs * (1 - left)));
      const ice = getIceShellState(left);
      this.iceMat.opacity = ice.opacity;
      this.partMat.color.lerpColors(this.rustColor, this.polishedColor, 1 - left);
      this.frostMat.opacity = Math.min(1, left * 1.4);
      for (const part of this.iceParts) part.mesh.scale.copy(part.scale).multiplyScalar(ice.scale);
      this._emitThawFx(dt, left, spawnParticle, spawnSteam);
    }

    this._updateDeliveries(dt);

    // 무전기 램프 · 크레인
    this._radioBurstSec = Math.max(0, this._radioBurstSec - dt);
    this.radioLampMat.emissiveIntensity = this._radioBurstSec > 0
      ? (Math.sin(elapsedSec * 31) + Math.sin(elapsedSec * 47) > 0 ? 3.4 : 0.5)
      : (elapsedSec % 1.7 < 0.16 || (elapsedSec + 1.36) % 1.7 < 0.1 ? 2.8 : 0.35);
    this.craneArm.rotation.y = 0.3 * Math.sin(elapsedSec * 0.22);
  }

  _updateDeliveries(dt) {
    const s = OUTPOST.furnace;
    const r = OUTPOST.rack;
    for (let i = this._deliveries.length - 1; i >= 0; i--) {
      const d = this._deliveries[i];
      d.t += dt / BALANCE.frozenChunk.deliverSec;
      if (d.t >= 1) {
        this.group.remove(d.model);
        this._deliveries.splice(i, 1);
        continue;
      }
      const u = d.t * d.t * (3 - 2 * d.t);
      d.model.position.set(
        s.x + (r.x + d.slot[0] - s.x) * u,
        this.furnaceY + BASKET_Y + (d.slot[1] - BASKET_Y) * u + Math.sin(u * Math.PI),
        s.z + (r.z + d.slot[2] - s.z) * u
      );
      d.model.rotation.y = u * 5;
      d.model.scale.setScalar(CHUNK_SCALE * (1 - 0.55 * u));
    }
    if (this._deliveries.length > 0) return;
    const counts = getRackDisplayCounts(this.sim.state.resources);
    const key = Object.values(counts).join();
    if (key === this._stockKey) return;
    this._stockKey = key;
    for (const id of Object.keys(counts)) this.stock[id].count = counts[id];
  }

  _emitThawFx(dt, left, spawnParticle, spawnSteam) {
    const s = OUTPOST.furnace;
    const y = this.furnaceY + BASKET_Y;
    this._dripAccum += dt;
    if (this._dripAccum > 0.11) {
      this._dripAccum = 0;
      const a = Math.random() * Math.PI * 2;
      const r = 0.2 + Math.random() * 0.25;
      spawnParticle({
        x: s.x + Math.cos(a) * r, y: y + 0.12, z: s.z + Math.sin(a) * r,
        vx: Math.cos(a) * 0.3, vy: 0.1, vz: Math.sin(a) * 0.3,
        gravity: -7, scale: 0.16 + Math.random() * 0.12, maxLife: 0.45, color: 0x9fdcf4,
      });
    }
    this._steamAccum += dt;
    if (this._steamAccum > 0.24 + left * 0.2) {
      this._steamAccum = 0;
      spawnSteam(s.x + (Math.random() - 0.5) * 0.5, y + 0.5, s.z + (Math.random() - 0.5) * 0.4, 0.5).peakOpacity = 0.3;
    }
  }
}
