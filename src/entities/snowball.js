/**
 * SNOWBOUND HEARTH — Phase 1 Thermal Snowball System (Object Pool + Physics + Three.js View)
 *
 * - Headless Node.js QA(test/qa.mjs)와 브라우저 Three.js(src/game.js) 양쪽에서 동작하도록
 *   최상위 'three' import 없이 Three.js 호환 Vec3/Quat 및 SnowballPool을 제공하고,
 *   렌더용 SnowballView는 외부에서 THREE 네임스페이스를 주입받아 CanvasTexture/Shader 메쉬 풀을 구성한다.
 */

import {
  BALANCE,
  R_MIN,
  getSnowballMaxActive,
  getSnowballMaxHeat,
  getSnowballMaxRadius,
} from '../data/balance.js?v=54';
import { createToonMaterial, addInkOutline } from '../art/toonStyle.js?v=54';

export const SNOWBALL_STATES = Object.freeze({
  HELD_ROLLING: 'HELD_ROLLING',
  FREE_ROLLING: 'FREE_ROLLING',
  AIRBORNE: 'AIRBORNE',
  EXPLODING: 'EXPLODING',
  REHEATING: 'REHEATING',
});

/** Three.js Vector3 호환 경량 3D 벡터 (x, y, z) */
export class Vec3 {
  constructor(x = 0, y = 0, z = 0) {
    this.x = x;
    this.y = y;
    this.z = z;
  }

  set(x, y, z) {
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }

  copy(v) {
    this.x = v.x;
    this.y = v.y;
    this.z = v.z;
    return this;
  }

  clone() {
    return new Vec3(this.x, this.y, this.z);
  }

  length() {
    return Math.hypot(this.x, this.y, this.z);
  }

  lengthSq() {
    return this.x * this.x + this.y * this.y + this.z * this.z;
  }

  distanceTo(v) {
    return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z);
  }

  toJSON() {
    return { x: this.x, y: this.y, z: this.z };
  }
}

/** Three.js Quaternion 호환 경량 쿼터니언 (x, y, z, w) */
export class Quat {
  constructor(x = 0, y = 0, z = 0, w = 1) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.w = w;
  }

  identity() {
    this.x = 0;
    this.y = 0;
    this.z = 0;
    this.w = 1;
    return this;
  }

  set(x, y, z, w) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.w = w;
    return this;
  }

  copy(q) {
    this.x = q.x;
    this.y = q.y;
    this.z = q.z;
    this.w = q.w;
    return this;
  }

  setFromAxisAngle(ax, ay, az, angleRad) {
    const half = angleRad * 0.5;
    const s = Math.sin(half);
    this.x = ax * s;
    this.y = ay * s;
    this.z = az * s;
    this.w = Math.cos(half);
    return this;
  }

  /** this = q * this (월드 축 기준 누적 회전) */
  premultiply(q) {
    const qax = q.x, qay = q.y, qaz = q.z, qaw = q.w;
    const qbx = this.x, qby = this.y, qbz = this.z, qbw = this.w;
    this.x = qax * qbw + qaw * qbx + qay * qbz - qaz * qby;
    this.y = qay * qbw + qaw * qby + qaz * qbx - qax * qbz;
    this.z = qaz * qbw + qaw * qbz + qax * qby - qay * qbx;
    this.w = qaw * qbw - qax * qbx - qay * qby - qaz * qbz;
    return this;
  }

  normalize() {
    const len = Math.hypot(this.x, this.y, this.z, this.w);
    if (len < 1e-8) return this.identity();
    const inv = 1 / len;
    this.x *= inv;
    this.y *= inv;
    this.z *= inv;
    this.w *= inv;
    return this;
  }

  toJSON() {
    return { x: this.x, y: this.y, z: this.z, w: this.w };
  }
}

const _rollTmpQuat = new Quat();

/**
 * 이동 벡터 (dx, 0, dz)와 수직인 월드 회전축 up × dir = (dz/ds, 0, -dx/ds)로
 * 실제 구름 회전(theta = ds / radius)을 쿼터니언에 누적한다.
 */
export function applyRollingQuaternion(ball, dx, dz, spinScale = 1.0) {
  const ds = Math.hypot(dx, dz);
  if (ds < 1e-6 || ball.radius <= 1e-4) return;
  const ax = dz / ds;
  const az = -dx / ds;
  const angle = (ds / ball.radius) * spinScale;
  _rollTmpQuat.setFromAxisAngle(ax, 0, az, angle);
  ball.quaternion.premultiply(_rollTmpQuat).normalize();
}

/** 단일 열기 눈덩이 풀 슬롯 */
export class ThermalSnowball {
  constructor(slotIndex) {
    this.slotIndex = slotIndex;
    this.id = 0;
    this.active = false;
    this.position = new Vec3();
    this.velocity = new Vec3();
    this.quaternion = new Quat();
    this.radius = R_MIN;
    this.heat = 0;
    this.maxHeat = BALANCE.snowball.maxHeatBase;
    this.hitCount = 0;
    this.generation = 0;
    this.state = SNOWBALL_STATES.FREE_ROLLING;
    this.launchedByHammer = false;
    this.age = 0;
    this.idleSec = 0;
    this.explodeTimer = 0;
    this.explodeRadius = 0;
    this.totalMeltedM2 = 0;
    // Phase 2: 점프 램프 체공/착탄, 코스 장치 쿨다운, 재점화 화로, 리바운드 오버차지
    this.airTime = 0;
    this.rampLaunched = false;
    this.overchargeTimer = 0;
    this.gateCooldown = 0;
    this.rampCooldown = 0;
    this.collectorCooldown = 0;
    this.collectorId = null;
    this.reheatTimer = 0;
    this.fromCourse = false;
  }

  reset(opts = {}) {
    this.id = opts.id ?? 0;
    this.active = true;
    this.position.set(opts.x ?? 0, opts.y ?? R_MIN, opts.z ?? 0);
    this.velocity.set(opts.vx ?? 0, opts.vy ?? 0, opts.vz ?? 0);
    this.quaternion.identity();
    if (opts.quat) this.quaternion.copy(opts.quat);
    this.radius = opts.radius ?? R_MIN;
    this.maxHeat = opts.maxHeat ?? BALANCE.snowball.maxHeatBase;
    this.heat = Math.min(this.maxHeat, Math.max(0, opts.heat ?? 0));
    this.hitCount = Math.max(0, Math.floor(opts.hitCount ?? 0));
    this.generation = Math.max(0, Math.floor(opts.generation ?? 0));
    this.state = opts.state ?? SNOWBALL_STATES.FREE_ROLLING;
    this.launchedByHammer = Boolean(opts.launchedByHammer);
    this.age = 0;
    this.idleSec = 0;
    this.explodeTimer = 0;
    this.explodeRadius = 0;
    this.totalMeltedM2 = 0;
    this.airTime = Number(opts.airTime) || 0;
    this.rampLaunched = Boolean(opts.rampLaunched);
    this.overchargeTimer = Math.max(0, Number(opts.overchargeTimer) || 0);
    this.gateCooldown = Math.max(0, Number(opts.gateCooldown) || 0);
    this.rampCooldown = Math.max(0, Number(opts.rampCooldown) || 0);
    this.collectorCooldown = Math.max(0, Number(opts.collectorCooldown) || 0);
    this.collectorId = opts.collectorId ?? null;
    this.reheatTimer = Math.max(0, Number(opts.reheatTimer) || 0);
    this.fromCourse = Boolean(opts.fromCourse);
    return this;
  }

  deactivate() {
    this.active = false;
    this.id = 0;
    this.velocity.set(0, 0, 0);
    this.state = SNOWBALL_STATES.FREE_ROLLING;
    this.launchedByHammer = false;
    this.explodeTimer = 0;
    this.airTime = 0;
    this.rampLaunched = false;
    this.overchargeTimer = 0;
    this.gateCooldown = 0;
    this.rampCooldown = 0;
    this.collectorCooldown = 0;
    this.collectorId = null;
    this.reheatTimer = 0;
    this.fromCourse = false;
  }

  isOvercharged() {
    return this.overchargeTimer > 0;
  }

  getHeatRatio() {
    return this.maxHeat > 0 ? Math.min(1, Math.max(0, this.heat / this.maxHeat)) : 0;
  }

  /** 발광 강도 정규화 지표 (0 = 주황, 0.5 = 황금, 1.0+ = 백열색, 오버차지 = 최대 황금 백열) */
  getGlowLevel() {
    if (this.overchargeTimer > 0) return 1.35;
    const hr = this.getHeatRatio();
    const comboBoost = Math.min(0.65, this.hitCount * 0.16);
    const genBoost = this.generation > 0 ? 0.22 : 0;
    return Math.min(1.35, hr * 0.78 + comboBoost + genBoost);
  }
}

/**
 * 열기 눈덩이 오브젝트 풀 (최대 40개 사전 할당, 초기 활성 한도 12개)
 */
export class SnowballPool {
  constructor() {
    this.capacity = BALANCE.snowball.maxActiveBallsCap;
    this.slots = Array.from({ length: this.capacity }, (_, i) => new ThermalSnowball(i));
    this.activeList = [];
    this.nextId = 1;
  }

  getMaxActive(capLevel = 0) {
    return getSnowballMaxActive(capLevel);
  }

  getActiveCount() {
    return this.activeList.length;
  }

  getById(id) {
    if (!id) return null;
    for (let i = 0; i < this.activeList.length; i++) {
      if (this.activeList[i].id === id) return this.activeList[i];
    }
    return null;
  }

  _rebuildActiveList() {
    this.activeList.length = 0;
    for (let i = 0; i < this.slots.length; i++) {
      if (this.slots[i].active) this.activeList.push(this.slots[i]);
    }
  }

  /**
   * 풀에서 비활성 슬롯을 획득. 한도 초과 시 가장 오래된 비-HELD 구체(분열 세대 우선)를 재활용.
   */
  acquire(opts = {}, capLevel = 0) {
    const limit = this.getMaxActive(capLevel);
    if (this.activeList.length >= limit) {
      let victim = null;
      // 1순위: 가장 오래된 분열 세대 구체(generation >= 1) 중 HELD가 아닌 것
      for (let i = 0; i < this.activeList.length; i++) {
        const b = this.activeList[i];
        if (b.state === SNOWBALL_STATES.HELD_ROLLING || b.state === SNOWBALL_STATES.REHEATING) continue;
        if (!victim) {
          victim = b;
          continue;
        }
        const bPriority = (b.generation > 0 ? 1000 : 0) + b.age;
        const vPriority = (victim.generation > 0 ? 1000 : 0) + victim.age;
        if (bPriority > vPriority) victim = b;
      }
      if (!victim) return null;
      this.release(victim);
    }

    let slot = null;
    for (let i = 0; i < this.slots.length; i++) {
      if (!this.slots[i].active) {
        slot = this.slots[i];
        break;
      }
    }
    if (!slot) return null;

    const id = opts.id ?? this.nextId++;
    if (id >= this.nextId) this.nextId = id + 1;
    slot.reset({ ...opts, id });
    this.activeList.push(slot);
    return slot;
  }

  release(ball) {
    if (!ball || !ball.active) return;
    ball.deactivate();
    const idx = this.activeList.indexOf(ball);
    if (idx >= 0) this.activeList.splice(idx, 1);
  }

  clear() {
    for (let i = 0; i < this.slots.length; i++) {
      this.slots[i].deactivate();
    }
    this.activeList.length = 0;
    this.nextId = 1;
  }

  serialize() {
    return this.activeList
      .filter((b) => b.state !== SNOWBALL_STATES.EXPLODING && b.state !== SNOWBALL_STATES.REHEATING)
      .map((b) => ({
        id: b.id,
        position: b.position.toJSON(),
        velocity: b.velocity.toJSON(),
        quaternion: b.quaternion.toJSON(),
        radius: b.radius,
        heat: b.heat,
        maxHeat: b.maxHeat,
        hitCount: b.hitCount,
        generation: b.generation,
        state: b.state === SNOWBALL_STATES.HELD_ROLLING ? SNOWBALL_STATES.FREE_ROLLING : b.state,
        launchedByHammer: b.launchedByHammer,
        overchargeTimer: b.overchargeTimer,
        fromCourse: b.fromCourse,
      }));
  }

  deserialize(list, upgrades = {}) {
    this.clear();
    if (!Array.isArray(list)) return;
    const capLevel = upgrades.maxActiveBalls ?? upgrades.snowballCap ?? 0;
    const maxRadius = getSnowballMaxRadius(upgrades.maxSnowballSize ?? upgrades.snowballSize ?? 0);
    const maxHeat = getSnowballMaxHeat(upgrades.lavaCoreHeat ?? upgrades.snowballHeat ?? 0);
    for (const item of list) {
      if (!item || !item.position) continue;
      this.acquire(
        {
          id: Number(item.id) || undefined,
          x: Number(item.position.x) || 0,
          y: Number(item.position.y) || R_MIN,
          z: Number(item.position.z) || 0,
          vx: Number(item.velocity?.x) || 0,
          vy: Number(item.velocity?.y) || 0,
          vz: Number(item.velocity?.z) || 0,
          quat: item.quaternion,
          radius: Math.min(maxRadius, Math.max(BALANCE.snowball.splitChildMinRadius, Number(item.radius) || R_MIN)),
          heat: Number(item.heat) || 0,
          maxHeat,
          hitCount: Number(item.hitCount) || 0,
          generation: Number(item.generation) || 0,
          state: item.state === SNOWBALL_STATES.AIRBORNE ? SNOWBALL_STATES.AIRBORNE : SNOWBALL_STATES.FREE_ROLLING,
          launchedByHammer: Boolean(item.launchedByHammer),
          overchargeTimer: Number(item.overchargeTimer) || 0,
          fromCourse: Boolean(item.fromCourse),
        },
        capLevel
      );
    }
    this._rebuildActiveList();
  }
}

// ── 브라우저 Three.js 열기 눈덩이 렌더러 (CanvasTexture 균열 + 용암 발광 셰이더 톤) ──

/** 결정론적 시드 난수 */
function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * 겉면은 흰 눈, 갈라진 보로노이 균열 틈새로 속의 주황~황금~백열 용암 코어가 빛나는
 * 심리스 512x256 CanvasTexture 3종 (albedo / emissive / bump) 생성
 */
function createThermalSnowballTextures(THREE) {
  const W = 512;
  const H = 256;
  const rand = seededRand(20261212);

  // 보로노이 세포 시드 (가로 u 주기적 심리스 래핑)
  const cellCount = 30;
  const seeds = [];
  for (let i = 0; i < cellCount; i++) {
    seeds.push({
      u: rand(),
      v: 0.08 + rand() * 0.84,
      jitter: rand() * Math.PI * 2,
    });
  }

  const albedoCanvas = document.createElement('canvas');
  const emissiveCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  albedoCanvas.width = emissiveCanvas.width = bumpCanvas.width = W;
  albedoCanvas.height = emissiveCanvas.height = bumpCanvas.height = H;

  const aCtx = albedoCanvas.getContext('2d');
  const eCtx = emissiveCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const aImg = aCtx.createImageData(W, H);
  const eImg = eCtx.createImageData(W, H);
  const bImg = bCtx.createImageData(W, H);
  const aData = aImg.data;
  const eData = eImg.data;
  const bData = bImg.data;

  for (let py = 0; py < H; py++) {
    const v0 = py / H;
    const poleFade = Math.sin(Math.max(0.06, Math.min(0.94, v0)) * Math.PI);
    for (let px = 0; px < W; px++) {
      const u0 = px / W;
      // 유기적 균열을 위한 도메인 워프 (주기적 sin/cos로 u 경계 심리스 유지)
      const angle = u0 * Math.PI * 2;
      const warpU = 0.014 * Math.sin(angle * 3 + v0 * 14.0) + 0.007 * Math.cos(angle * 7 - v0 * 21.0);
      const warpV = 0.016 * Math.cos(angle * 4 + v0 * 11.0) + 0.008 * Math.sin(angle * 6 + v0 * 19.0);
      const u = (u0 + warpU + 1) % 1;
      const v = Math.max(0.01, Math.min(0.99, v0 + warpV));

      let d1 = 99;
      let d2 = 99;
      for (let i = 0; i < cellCount; i++) {
        const s = seeds[i];
        let du = Math.abs(u - s.u);
        if (du > 0.5) du = 1.0 - du;
        // 적도/극 비율 보정으로 균열이 찌그러지지 않게 함
        const scaledDu = du * (1.2 + 0.8 * poleFade);
        const dv = v - s.v;
        const d = Math.hypot(scaledDu, dv);
        if (d < d1) {
          d2 = d1;
          d1 = d;
        } else if (d < d2) {
          d2 = d;
        }
      }

      const edge = d2 - d1;
      // 미세 눈 결정 질감 노이즈
      const grain =
        0.5
        + 0.25 * Math.sin(angle * 23 + v0 * 67)
        + 0.15 * Math.cos(angle * 41 - v0 * 53)
        + 0.10 * Math.sin(angle * 13 + v0 * 31);

      const crackCore = Math.max(0, 1 - edge / 0.022) * Math.min(1, poleFade * 2.4);
      const crackGlow = Math.max(0, 1 - edge / 0.068) * Math.min(1, poleFade * 1.9);
      const fissure = crackCore * crackCore;
      const halo = crackGlow * crackGlow * 0.55;

      const idx = (py * W + px) * 4;

      // Albedo: 눈 껍질(차갑고 밝은 흰 눈) -> 균열 경계(약간 그을린 청회/갈색) -> 속 용암 코어
      const snowR = 232 + grain * 21;
      const snowG = 240 + grain * 15;
      const snowB = 250 + grain * 5;
      const rimMask = Math.max(0, Math.min(1, (crackGlow - crackCore) * 1.45));
      const baseR = snowR * (1 - rimMask * 0.22) + 255 * fissure * 0.25;
      const baseG = snowG * (1 - rimMask * 0.34) + 165 * fissure * 0.18;
      const baseB = snowB * (1 - rimMask * 0.44) * (1 - fissure * 0.82);

      aData[idx] = Math.min(255, Math.max(0, Math.round(baseR)));
      aData[idx + 1] = Math.min(255, Math.max(0, Math.round(baseG)));
      aData[idx + 2] = Math.min(255, Math.max(0, Math.round(baseB)));
      aData[idx + 3] = 255;

      // Emissive: 균열 속은 순백-황금 강도(1.0), 주변 눈 표면은 은은한 내부 산란 광(halo)
      const emIntensity = Math.min(1, fissure * 1.15 + halo * 0.65);
      eData[idx] = Math.round(255 * emIntensity);
      eData[idx + 1] = Math.round(255 * Math.min(1, fissure * 0.92 + halo * 0.42));
      eData[idx + 2] = Math.round(255 * Math.min(1, fissure * fissure * 0.72 + halo * 0.10));
      eData[idx + 3] = 255;

      // Bump: 눈 표면은 도톰하게 밝고, 균열 틈새는 깊게 파임
      const bump = Math.round(Math.max(0, Math.min(255, (0.72 + grain * 0.26) * 255 * (1 - crackCore * 0.88))));
      bData[idx] = bump;
      bData[idx + 1] = bump;
      bData[idx + 2] = bump;
      bData[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  eCtx.putImageData(eImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  const albedoMap = new THREE.CanvasTexture(albedoCanvas);
  albedoMap.colorSpace = THREE.SRGBColorSpace;
  albedoMap.wrapS = THREE.RepeatWrapping;
  albedoMap.wrapT = THREE.ClampToEdgeWrapping;

  const emissiveMap = new THREE.CanvasTexture(emissiveCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.ClampToEdgeWrapping;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;

  return { albedoMap, emissiveMap, bumpMap };
}

/** 열기 아우라용 소프트 방사형 글로우 스프라이트 텍스처 */
function createGlowHaloTexture(THREE) {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(255, 252, 232, 0.95)');
  g.addColorStop(0.32, 'rgba(255, 176, 56, 0.55)');
  g.addColorStop(0.68, 'rgba(255, 86, 16, 0.18)');
  g.addColorStop(1.0, 'rgba(255, 48, 0, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Three.js 열기 눈덩이 메쉬 풀 & 폭발 증기-용암 충격파 링 뷰
 */
export class SnowballView {
  constructor(THREE, scene, game) {
    this.THREE = THREE;
    this.scene = scene;
    this.game = game;

    this.textures = createThermalSnowballTextures(THREE);
    this.haloTex = createGlowHaloTexture(THREE);
    this.sphereGeom = new THREE.SphereGeometry(1, 20, 14);
    this.ringGeom = new THREE.RingGeometry(0.84, 1.0, 32);

    this.colOrange = new THREE.Color(0xff5210);
    this.colGold = new THREE.Color(0xffbe2e);
    this.colWhiteHot = new THREE.Color(0xfff8dc);
    this._tmpCol = new THREE.Color();

    // 오브젝트 풀과 동일한 최대 40슬롯 메쉬 사전 할당 (Style 3: MeshToonMaterial + Inverted Hull 검정 외곽선)
    const cap = BALANCE.snowball.maxActiveBallsCap;
    this.meshSlots = [];
    for (let i = 0; i < cap; i++) {
      const mat = createToonMaterial(THREE, 0xffffff, {
        map: this.textures.albedoMap,
        emissiveMap: this.textures.emissiveMap,
        bumpMap: this.textures.bumpMap,
        bumpScale: 0.045,
        emissive: new THREE.Color(0xff5a10),
        emissiveIntensity: 1.25,
      });
      const mesh = new THREE.Mesh(this.sphereGeom, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.visible = false;
      addInkOutline(THREE, mesh, 1.068);

      const haloMat = new THREE.SpriteMaterial({
        map: this.haloTex,
        color: new THREE.Color(0xff841a),
        transparent: true,
        opacity: 0.48,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const halo = new THREE.Sprite(haloMat);
      halo.visible = false;

      this.scene.add(mesh);
      this.scene.add(halo);
      this.meshSlots.push({ mesh, mat, halo, haloMat });
    }

    // 잡거나 조준 중인 구체 바닥 가이드 링
    this.aimRingMat = new THREE.MeshBasicMaterial({
      color: 0xffb84d,
      transparent: true,
      opacity: 0.52,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.aimRing = new THREE.Mesh(this.ringGeom, this.aimRingMat);
    this.aimRing.rotation.x = -Math.PI * 0.5;
    this.aimRing.visible = false;
    this.scene.add(this.aimRing);

    // 폭발 증기/용암 팽창 링 풀 (다중 연쇄 폭발 지원)
    this.blastRings = [];
    const blastGeom = new THREE.RingGeometry(0.62, 1.0, 40);
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xff8a24,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(blastGeom, mat);
      mesh.rotation.x = -Math.PI * 0.5;
      mesh.visible = false;
      this.scene.add(mesh);
      this.blastRings.push({ mesh, mat, active: false, t: 0, duration: 0.55, maxRadius: 4, isSteam: false });
    }
    this.blastCursor = 0;

    // 운석 착탄 / 내려찍기 폭발 시 솟구치는 증기 기둥(Steam Column) 풀
    this.steamColumns = [];
    const colGeom = new THREE.CylinderGeometry(0.45, 0.95, 1.0, 12, 1, true);
    colGeom.translate(0, 0.5, 0);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xeaf9ff,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(colGeom, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.steamColumns.push({ mesh, mat, active: false, t: 0, duration: 0.72, baseR: 1.5, maxH: 6.5 });
    }
    this.steamColCursor = 0;
  }

  spawnSteamColumn(x, y, z, radius = 2.5) {
    const slot = this.steamColumns[this.steamColCursor];
    this.steamColCursor = (this.steamColCursor + 1) % this.steamColumns.length;
    slot.active = true;
    slot.t = 0;
    slot.duration = 0.78;
    slot.baseR = Math.max(0.9, radius * 0.42);
    slot.maxH = Math.min(11.0, 3.8 + radius * 1.1);
    slot.mesh.position.set(x, y, z);
    slot.mesh.scale.set(slot.baseR * 0.5, 0.3, slot.baseR * 0.5);
    slot.mat.opacity = 0.65;
    slot.mesh.visible = true;
  }

  spawnBlastRing(x, y, z, radius, isSteam = false) {
    const slot = this.blastRings[this.blastCursor];
    this.blastCursor = (this.blastCursor + 1) % this.blastRings.length;
    slot.active = true;
    slot.t = 0;
    slot.duration = isSteam ? 0.62 : 0.46;
    slot.maxRadius = Math.max(1.2, radius);
    slot.isSteam = isSteam;
    slot.mesh.position.set(x, y + (isSteam ? 0.34 : 0.16), z);
    slot.mesh.scale.setScalar(0.35);
    slot.mat.color.setHex(isSteam ? 0xe6f2ff : 0xff7e1a);
    slot.mat.opacity = isSteam ? 0.62 : 0.85;
    slot.mesh.visible = true;
  }

  update(dt, elapsedSec = 0) {
    const pool = this.game.snowballPool;
    if (!pool) return;

    const heldId = this.game.state.player.heldSnowballId;
    const targetInfo = this.game.state.player.targetInfo;
    const aimedId = targetInfo?.kind === 'snowball' ? targetInfo.id : null;
    let ringBall = null;
    let shadowCount = 0;
    let haloCount = 0;

    for (let i = 0; i < pool.slots.length; i++) {
      const ball = pool.slots[i];
      const view = this.meshSlots[i];
      if (!ball.active || ball.state === SNOWBALL_STATES.REHEATING) {
        view.mesh.visible = false;
        view.halo.visible = false;
        continue;
      }

      view.mesh.visible = true;
      // 대규모(30~40개) 동시 비행 시 60FPS 유지를 위해 주요 눈덩이 10개만 그림자 캐스트
      const allowShadow = shadowCount < 10 && (ball.generation === 0 || ball.radius >= 0.7);
      view.mesh.castShadow = allowShadow;
      if (allowShadow) shadowCount++;

      view.mesh.position.copy(ball.position);
      view.mesh.quaternion.copy(ball.quaternion);

      const isOvercharged = ball.isOvercharged();
      const glow = ball.getGlowLevel();
      const pulse = 1 + (isOvercharged ? 0.14 : 0.08) * Math.sin(elapsedSec * (6 + glow * 8) + i * 1.7);

      // 폭발 연출 중 순간 팽창 + 백열 섬광
      if (ball.state === SNOWBALL_STATES.EXPLODING) {
        const prog = 1 - Math.max(0, ball.explodeTimer / Math.max(0.01, BALANCE.snowball.explodeAnimSec));
        const swell = ball.radius * (1 + prog * 1.45);
        view.mesh.scale.setScalar(swell);
        view.mat.emissive.copy(this.colWhiteHot);
        view.mat.emissiveIntensity = 5.5 * (1 - prog * 0.4);
        view.halo.visible = true;
        view.halo.position.copy(ball.position);
        view.halo.scale.setScalar(swell * 4.2);
        view.haloMat.color.copy(this.colWhiteHot);
        view.haloMat.opacity = Math.max(0, (1 - prog) * 0.95);
        continue;
      }

      view.mesh.scale.setScalar(ball.radius);

      // 주황 -> 황금 -> 백열색 발광 상승 곡선 (오버차지 시 찬란한 황금 백열)
      if (isOvercharged) {
        this._tmpCol.copy(this.colWhiteHot).lerp(this.colGold, 0.22 + 0.15 * Math.sin(elapsedSec * 16 + i));
        view.mat.emissive.copy(this._tmpCol);
        view.mat.emissiveIntensity = 5.8 * pulse;
      } else if (glow < 0.45) {
        const t = glow / 0.45;
        this._tmpCol.copy(this.colOrange).lerp(this.colGold, t);
        view.mat.emissive.copy(this._tmpCol);
        view.mat.emissiveIntensity = (0.95 + t * 1.45) * pulse;
      } else if (glow < 0.88) {
        const t = (glow - 0.45) / 0.43;
        this._tmpCol.copy(this.colGold).lerp(this.colWhiteHot, t);
        view.mat.emissive.copy(this._tmpCol);
        view.mat.emissiveIntensity = (2.4 + t * 1.6) * pulse;
      } else {
        const t = Math.min(1, (glow - 0.88) / 0.45);
        this._tmpCol.copy(this.colWhiteHot);
        view.mat.emissive.copy(this._tmpCol);
        view.mat.emissiveIntensity = (4.0 + t * 1.6) * pulse;
      }

      const showHalo = isOvercharged || (haloCount < 16 && glow > 0.18);
      view.halo.visible = showHalo;
      if (showHalo) {
        haloCount++;
        view.halo.position.copy(ball.position);
        const haloScale = ball.radius * (isOvercharged ? 4.35 : (2.35 + glow * 1.25)) * (0.96 + 0.04 * pulse);
        view.halo.scale.setScalar(haloScale);
        view.haloMat.color.copy(view.mat.emissive);
        view.haloMat.opacity = isOvercharged ? 0.92 : Math.min(0.82, 0.24 + glow * 0.42);
      }

      if (ball.id === heldId || (!ringBall && ball.id === aimedId)) {
        ringBall = ball;
      }
    }

    if (ringBall && ringBall.active && ringBall.state !== SNOWBALL_STATES.EXPLODING) {
      const isHeld = ringBall.id === heldId;
      this.aimRing.visible = true;
      this.aimRing.position.set(ringBall.position.x, ringBall.position.y - ringBall.radius * 0.82 + 0.06, ringBall.position.z);
      const ringScale = ringBall.radius * (1.15 + 0.35 * ringBall.getHeatRatio());
      this.aimRing.scale.setScalar(ringScale);
      this.aimRingMat.color.setHex(isHeld ? 0xffd066 : 0xff9238);
      this.aimRingMat.opacity = isHeld ? 0.62 : 0.42;
    } else {
      this.aimRing.visible = false;
    }

    // 폭발 충격파/증기 링 애니메이션 갱신
    for (let i = 0; i < this.blastRings.length; i++) {
      const r = this.blastRings[i];
      if (!r.active) continue;
      r.t += dt;
      if (r.t >= r.duration) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const u = r.t / r.duration;
      const easeOut = 1 - Math.pow(1 - u, 2.6);
      r.mesh.scale.setScalar(0.35 + easeOut * r.maxRadius);
      if (r.isSteam) r.mesh.position.y += dt * 1.2;
      r.mat.opacity = (1 - u) * (r.isSteam ? 0.58 : 0.85);
    }

    // 운석 착탄 증기 기둥 애니메이션 갱신
    for (let i = 0; i < this.steamColumns.length; i++) {
      const sc = this.steamColumns[i];
      if (!sc.active) continue;
      sc.t += dt;
      if (sc.t >= sc.duration) {
        sc.active = false;
        sc.mesh.visible = false;
        continue;
      }
      const u = sc.t / sc.duration;
      const rise = 1 - Math.pow(1 - u, 2.2);
      const rad = sc.baseR * (0.55 + u * 0.95);
      sc.mesh.scale.set(rad, 0.35 + rise * sc.maxH, rad);
      sc.mesh.rotation.y += dt * 1.8;
      sc.mat.opacity = Math.max(0, (1 - u) * 0.58);
    }
  }
}
