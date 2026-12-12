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
} from '../data/balance.js?v=59';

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
 * 3층 구조 용암 눈덩이(Thermal Snowball) 512x512 고해상도 절차적 Voronoi 균열 PBR 텍스처 세트:
 * 1) 겉껍질: 울퉁불퉁하게 뭉쳐진 흰 눈 덩어리 (Bloom 임계값 이하 명도, roughness 0.90)
 * 2) 중간층: 눈이 녹아 드러난 어둡고 거친 화산암/숯 껍질 (#2A1E1B)
 * 3) 균열 코어: Voronoi 셀 경계를 따라 깊게 갈라진 틈새의 고휘도 용암 발광 (Bloom 반응)
 */
function createThermalSnowballTextures(THREE) {
  const W = 512;
  const H = 512;
  const rand = seededRand(20261212);

  const cellCount = 34;
  const seeds = [];
  for (let i = 0; i < cellCount; i++) {
    seeds.push({
      u: rand(),
      v: 0.08 + rand() * 0.84,
    });
  }

  const mkC = () => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    return c;
  };
  const albedoCanvas = mkC();
  const emissiveCanvas = mkC();
  const bumpCanvas = mkC();
  const roughCanvas = mkC();

  const aCtx = albedoCanvas.getContext('2d');
  const eCtx = emissiveCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');

  const aImg = aCtx.createImageData(W, H);
  const eImg = eCtx.createImageData(W, H);
  const bImg = bCtx.createImageData(W, H);
  const rImg = rCtx.createImageData(W, H);

  const aData = aImg.data;
  const eData = eImg.data;
  const bData = bImg.data;
  const rData = rImg.data;

  for (let py = 0; py < H; py++) {
    const v0 = py / H;
    const poleFade = Math.sin(Math.max(0.06, Math.min(0.94, v0)) * Math.PI);
    for (let px = 0; px < W; px++) {
      const u0 = px / W;
      const angle = u0 * Math.PI * 2;

      // 유기적 균열용 도메인 워프 (u 경계 심리스 래핑)
      const warpU = 0.015 * Math.sin(angle * 3 + v0 * 14.0) + 0.008 * Math.cos(angle * 7 - v0 * 21.0);
      const warpV = 0.016 * Math.cos(angle * 4 + v0 * 11.0) + 0.008 * Math.sin(angle * 6 + v0 * 19.0);
      const u = (u0 + warpU + 1) % 1;
      const v = Math.max(0.01, Math.min(0.99, v0 + warpV));

      let d1 = 99;
      let d2 = 99;
      for (let i = 0; i < cellCount; i++) {
        const s = seeds[i];
        let du = Math.abs(u - s.u);
        if (du > 0.5) du = 1.0 - du;
        const scaledDu = du * (1.15 + 0.85 * poleFade);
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
      const lump =
        0.5 +
        0.24 * Math.sin(angle * 11 + v0 * 29) * Math.cos(angle * 7 - v0 * 19) +
        0.16 * Math.sin(angle * 23 + v0 * 61) +
        0.10 * Math.cos(angle * 41 - v0 * 53);

      const poleWeight = Math.min(1, poleFade * 2.3);
      // 3층 마스크: 용암 균열(lavaCore) -> 화산암 숯 껍질(charCrust) -> 눈 껍질(snow)
      const lavaMask = Math.max(0, 1 - edge / 0.025) * poleWeight;
      const lavaCore = lavaMask * lavaMask;
      const charOuter = Math.max(0, 1 - edge / 0.074) * poleWeight;
      const charCrust = Math.max(0, Math.min(1, (charOuter - lavaMask * 0.72) * 1.65));

      const idx = (py * W + px) * 4;

      // 1) 눈 껍질: HDR Bloom(1.15) 하에서 번짐 0%를 유지하는 깨끗하고 화사한 흰 눈 덩어리
      const snowR = 208 + lump * 32;
      const snowG = 218 + lump * 28;
      const snowB = 230 + lump * 22;

      // 2) 중간층: 어둡고 거친 화산암/숯 껍질 (#2A1E1B)
      const charR = 42 + lump * 20;
      const charG = 30 + lump * 14;
      const charB = 27 + lump * 12;

      let baseR = snowR * (1 - charCrust) + charR * charCrust;
      let baseG = snowG * (1 - charCrust) + charG * charCrust;
      let baseB = snowB * (1 - charCrust) + charB * charCrust;

      // 3) 균열 내부: 짙은 주황/황금 베이스
      baseR = baseR * (1 - lavaCore) + 255 * lavaCore;
      baseG = baseG * (1 - lavaCore) + 148 * lavaCore;
      baseB = baseB * (1 - lavaCore) + 32 * lavaCore;

      aData[idx] = Math.min(255, Math.max(0, Math.round(baseR)));
      aData[idx + 1] = Math.min(255, Math.max(0, Math.round(baseG)));
      aData[idx + 2] = Math.min(255, Math.max(0, Math.round(baseB)));
      aData[idx + 3] = 255;

      // Emissive: Voronoi 균열 틈새와 숯 안쪽 가장자리만 강렬하게 발광
      const rimEm = Math.max(0, 1 - edge / 0.045) * poleWeight * 0.36;
      const em = Math.min(1, lavaCore * 1.25 + rimEm);
      eData[idx] = Math.round(255 * em);
      eData[idx + 1] = Math.round(255 * Math.min(1, lavaCore * 0.92 + rimEm * 0.45));
      eData[idx + 2] = Math.round(255 * Math.min(1, lavaCore * lavaCore * 0.65));
      eData[idx + 3] = 255;

      // Bump: 눈 표면은 도톰하고 울퉁불퉁, 숯 껍질은 거칠게 패이고, 용암 균열은 깊게 꺼짐
      const snowHeight = 0.72 + lump * 0.28;
      const hVal = Math.max(0, Math.min(1, snowHeight * (1 - charCrust * 0.42) * (1 - lavaMask * 0.92)));
      const bByte = Math.round(hVal * 255);
      bData[idx] = bData[idx + 1] = bData[idx + 2] = bByte;
      bData[idx + 3] = 255;

      // Roughness: 눈 0.90, 화산암 숯 0.82, 용암 0.28
      const rVal = 0.90 * (1 - charCrust) + 0.82 * charCrust;
      const rFinal = rVal * (1 - lavaCore) + 0.28 * lavaCore;
      const rByte = Math.round(Math.max(0, Math.min(1, rFinal)) * 255);
      rData[idx] = rData[idx + 1] = rData[idx + 2] = rByte;
      rData[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  eCtx.putImageData(eImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const mkTex = (canvas, isColor) => {
    const t = new THREE.CanvasTexture(canvas);
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.anisotropy = 4;
    return t;
  };

  return {
    albedoMap: mkTex(albedoCanvas, true),
    emissiveMap: mkTex(emissiveCanvas, true),
    bumpMap: mkTex(bumpCanvas, false),
    roughnessMap: mkTex(roughCanvas, false),
  };
}

/** 울퉁불퉁하게 손으로 뭉친 눈덩이 지오메트리 */
function createPackedSnowballGeometry(THREE) {
  const geom = new THREE.SphereGeometry(1, 24, 18);
  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const lump =
      1.0 +
      0.048 * Math.sin(x * 5.2 + y * 4.1) * Math.cos(z * 4.7 - x * 3.2) +
      0.025 * Math.cos(y * 7.8 + z * 6.4);
    pos.setXYZ(i, x * lump, y * lump, z * lump);
  }
  geom.computeVertexNormals();
  return geom;
}

/** 부드러운 바닥 접촉 그림자(Contact Shadow) 원형 텍스처 */
function createContactShadowTexture(THREE) {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(18, 28, 42, 0.62)');
  g.addColorStop(0.48, 'rgba(22, 34, 50, 0.32)');
  g.addColorStop(1.0, 'rgba(22, 34, 50, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(c);
}

/** 바닥에서 피어오르는 하얀 반투명 수증기(Steam Billboard) 구름 텍스처 */
function createSteamPuffTexture(THREE) {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const puffs = [
    [64, 64, 46, 0.42],
    [48, 56, 30, 0.34],
    [80, 58, 28, 0.30],
    [60, 76, 32, 0.28],
  ];
  for (const [x, y, r, a] of puffs) {
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    g.addColorStop(0, `rgba(236, 244, 250, ${a})`);
    g.addColorStop(0.55, `rgba(218, 232, 244, ${a * 0.45})`);
    g.addColorStop(1, 'rgba(218, 232, 244, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Three.js 3층 PBR 용암 눈덩이 메쉬 풀 + 접촉 그림자 + 수증기 빌보드 + 동적 웜라이트 + 충격파/증기 기둥 뷰
 */
export class SnowballView {
  constructor(THREE, scene, game) {
    this.THREE = THREE;
    this.scene = scene;
    this.game = game;

    this.textures = createThermalSnowballTextures(THREE);
    this.contactShadowTex = createContactShadowTexture(THREE);
    this.steamPuffTex = createSteamPuffTexture(THREE);

    this.sphereGeom = createPackedSnowballGeometry(THREE);
    this.ringGeom = new THREE.RingGeometry(0.84, 1.0, 32);
    this.shadowGeom = new THREE.PlaneGeometry(2.35, 2.35);

    this.colOrange = new THREE.Color(0xff4500);
    this.colGold = new THREE.Color(0xffb800);
    this.colWhiteHot = new THREE.Color(0xfff2a6);
    this._tmpCol = new THREE.Color();

    // 최대 40슬롯 PBR 용암 눈덩이 + 바닥 접촉 그림자 사전 할당
    const cap = BALANCE.snowball.maxActiveBallsCap;
    this.meshSlots = [];
    for (let i = 0; i < cap; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.textures.albedoMap,
        emissiveMap: this.textures.emissiveMap,
        bumpMap: this.textures.bumpMap,
        bumpScale: 0.085,
        roughnessMap: this.textures.roughnessMap,
        roughness: 1.0,
        metalness: 0.04,
        emissive: new THREE.Color(0xff4500),
        emissiveIntensity: 2.3,
      });
      const mesh = new THREE.Mesh(this.sphereGeom, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.visible = false;

      const shadowMat = new THREE.MeshBasicMaterial({
        map: this.contactShadowTex,
        transparent: true,
        opacity: 0.6,
        depthWrite: false,
      });
      const contactShadow = new THREE.Mesh(this.shadowGeom, shadowMat);
      contactShadow.rotation.x = -Math.PI * 0.5;
      contactShadow.visible = false;

      this.scene.add(mesh, contactShadow);
      this.meshSlots.push({ mesh, mat, contactShadow, shadowMat });
    }

    // 대형 활성 구체 주변 하얀 설원을 주황빛으로 물들이는 동적 웜라이트 풀 (3개 상시 활성 -> 셰이더 재컴파일 0회)
    this.warmLights = [];
    for (let i = 0; i < 3; i++) {
      const light = new THREE.PointLight(0xff7b22, 0, 7.5, 1.7);
      light.visible = true;
      this.scene.add(light);
      this.warmLights.push(light);
    }

    // 구르는 동안 바닥에서 피어오르는 하얀 반투명 수증기 빌보드 풀 (28개 재사용)
    this.steamBillboards = [];
    for (let i = 0; i < 28; i++) {
      const sMat = new THREE.SpriteMaterial({
        map: this.steamPuffTex,
        color: 0xeaf2f8,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(sMat);
      sprite.visible = false;
      this.scene.add(sprite);
      this.steamBillboards.push({
        sprite,
        mat: sMat,
        active: false,
        vx: 0,
        vy: 0,
        vz: 0,
        t: 0,
        dur: 1.0,
        baseScale: 0.5,
      });
    }
    this._steamBillboardCursor = 0;
    this._steamAccum = 0;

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

    // 폭발 증기/용암 팽창 링 풀
    this.blastRings = [];
    const blastGeom = new THREE.RingGeometry(0.62, 1.0, 40);
    for (let i = 0; i < 12; i++) {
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
    const colGeom = new THREE.CylinderGeometry(0.45, 0.95, 1.0, 14, 1, true);
    colGeom.translate(0, 0.5, 0);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xe2eef6,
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

  spawnSteamBillboard(x, y, z, radius = 0.6) {
    const sb = this.steamBillboards[this._steamBillboardCursor];
    this._steamBillboardCursor = (this._steamBillboardCursor + 1) % this.steamBillboards.length;
    sb.active = true;
    sb.t = 0;
    sb.dur = 0.72 + Math.random() * 0.45;
    sb.baseScale = Math.max(0.45, radius * (0.95 + Math.random() * 0.55));
    sb.vx = (Math.random() - 0.5) * 0.7;
    sb.vy = 0.95 + Math.random() * 0.85;
    sb.vz = (Math.random() - 0.5) * 0.7;
    sb.sprite.position.set(x, y, z);
    sb.sprite.scale.setScalar(sb.baseScale * 0.55);
    sb.mat.opacity = 0.46;
    sb.sprite.visible = true;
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
    slot.mat.opacity = 0.58;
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
    slot.mat.color.setHex(isSteam ? 0xddeaf4 : 0xff7e1a);
    slot.mat.blending = isSteam ? this.THREE.NormalBlending : this.THREE.AdditiveBlending;
    slot.mat.opacity = isSteam ? 0.55 : 0.85;
    slot.mesh.visible = true;
  }

  update(dt, elapsedSec = 0, spawnParticle = null) {
    const pool = this.game.snowballPool;
    if (!pool) return;

    const player = this.game.state.player;
    const heldId = player.heldSnowballId;
    const targetInfo = player.targetInfo;
    const aimedId = targetInfo?.kind === 'snowball' ? targetInfo.id : null;
    let ringBall = null;
    let shadowCount = 0;

    const lightCandidates = [];
    this._steamAccum += dt;
    const emitSteamThisFrame = this._steamAccum >= 0.075;
    if (emitSteamThisFrame) this._steamAccum = 0;

    for (let i = 0; i < pool.slots.length; i++) {
      const ball = pool.slots[i];
      const view = this.meshSlots[i];
      if (!ball.active || ball.state === SNOWBALL_STATES.REHEATING) {
        view.mesh.visible = false;
        view.contactShadow.visible = false;
        continue;
      }

      view.mesh.visible = true;
      const allowShadow = shadowCount < 10 && (ball.generation === 0 || ball.radius >= 0.7);
      view.mesh.castShadow = allowShadow;
      if (allowShadow) shadowCount++;

      view.mesh.position.copy(ball.position);
      view.mesh.quaternion.copy(ball.quaternion);

      const isOvercharged = ball.isOvercharged();
      const glow = ball.getGlowLevel();
      // Voronoi 용암 균열 sin 시간 맥동
      const pulse = 1 + (isOvercharged ? 0.16 : 0.12) * Math.sin(elapsedSec * (5.2 + glow * 6.5) + i * 1.9);

      // 바닥 접촉 그림자(Contact Shadow)
      const surfY = this.game.getSnowSurfaceY(ball.position.x, ball.position.z);
      const clearance = Math.max(0, ball.position.y - ball.radius * 0.88 - surfY);
      const shadowFade = Math.max(0, 1 - clearance / 5.5);
      if (shadowFade > 0.04 && ball.state !== SNOWBALL_STATES.EXPLODING) {
        view.contactShadow.visible = true;
        view.contactShadow.position.set(ball.position.x, surfY + 0.045, ball.position.z);
        view.contactShadow.scale.setScalar(ball.radius * (1.06 + clearance * 0.12));
        view.shadowMat.opacity = 0.56 * shadowFade;
      } else {
        view.contactShadow.visible = false;
      }

      if (ball.state === SNOWBALL_STATES.EXPLODING) {
        const prog = 1 - Math.max(0, ball.explodeTimer / Math.max(0.01, BALANCE.snowball.explodeAnimSec));
        const swell = ball.radius * (1 + prog * 1.45);
        view.mesh.scale.setScalar(swell);
        view.mat.emissive.copy(this.colWhiteHot);
        view.mat.emissiveIntensity = 5.0 * (1 - prog * 0.35);
        continue;
      }

      view.mesh.scale.setScalar(ball.radius);

      // 균열 용암 발광 (HDR Bloom threshold 1.15 대응: 2.6 ~ 4.4 강도): #FF4500 -> #FFB800 -> 오버차지 #FFF2A6
      if (isOvercharged) {
        this._tmpCol.copy(this.colWhiteHot).lerp(this.colGold, 0.2 + 0.15 * Math.sin(elapsedSec * 14 + i));
        view.mat.emissive.copy(this._tmpCol);
        view.mat.emissiveIntensity = 4.4 * pulse;
      } else if (glow < 0.5) {
        const t = glow / 0.5;
        this._tmpCol.copy(this.colOrange).lerp(this.colGold, t);
        view.mat.emissive.copy(this._tmpCol);
        view.mat.emissiveIntensity = (2.6 + t * 0.85) * pulse;
      } else {
        const t = Math.min(1, (glow - 0.5) / 0.65);
        this._tmpCol.copy(this.colGold).lerp(this.colWhiteHot, t * 0.72);
        view.mat.emissive.copy(this._tmpCol);
        view.mat.emissiveIntensity = (3.45 + t * 0.95) * pulse;
      }

      // 구르는 동안 바닥에서 피어오르는 하얀 수증기 빌보드 & 주황 불티 파티클
      const hSpd = Math.hypot(ball.velocity.x, ball.velocity.z);
      if (emitSteamThisFrame && (hSpd > 0.8 || ball.id === heldId || isOvercharged)) {
        if (Math.random() < (ball.id === heldId ? 0.85 : 0.42)) {
          this.spawnSteamBillboard(
            ball.position.x + (Math.random() - 0.5) * ball.radius * 0.8,
            surfY + 0.14,
            ball.position.z + (Math.random() - 0.5) * ball.radius * 0.8,
            ball.radius
          );
        }
        if (spawnParticle && Math.random() < (isOvercharged ? 0.72 : 0.35)) {
          spawnParticle({
            x: ball.position.x + (Math.random() - 0.5) * ball.radius * 0.9,
            y: ball.position.y - ball.radius * 0.3,
            z: ball.position.z + (Math.random() - 0.5) * ball.radius * 0.9,
            vx: -ball.velocity.x * 0.15 + (Math.random() - 0.5) * 1.4,
            vy: 1.2 + Math.random() * 1.6,
            vz: -ball.velocity.z * 0.15 + (Math.random() - 0.5) * 1.4,
            gravity: -1.8,
            scale: 0.30 + Math.random() * 0.24,
            maxLife: 0.48,
            color: isOvercharged ? 0xfff2a6 : 0xff8424,
          });
        }
      }

      const distP = Math.hypot(ball.position.x - player.x, ball.position.z - player.z);
      const score = ball.radius * 2.4 + (isOvercharged ? 2.5 : 0) + (ball.id === heldId ? 3.5 : 0) - distP * 0.08;
      lightCandidates.push({ ball, score, isOvercharged, glow });

      if (ball.id === heldId || (!ringBall && ball.id === aimedId)) {
        ringBall = ball;
      }
    }

    // 상위 3개 대형/근접 눈덩이 주변 설원에 주황 동적 웜라이트(#FF7B22, 거리 6~9m) 반영
    lightCandidates.sort((a, b) => b.score - a.score);
    for (let li = 0; li < this.warmLights.length; li++) {
      const light = this.warmLights[li];
      const cand = lightCandidates[li];
      if (cand) {
        const b = cand.ball;
        light.position.set(b.position.x, b.position.y + b.radius * 0.25, b.position.z);
        light.color.setHex(cand.isOvercharged ? 0xffd978 : 0xff7b22);
        light.distance = 6.0 + Math.min(3.5, b.radius * 2.0);
        light.intensity = (2.6 + b.radius * 1.8 + cand.glow * 1.2) * (cand.isOvercharged ? 1.35 : 1.0);
      } else {
        light.intensity = 0;
      }
    }

    // 수증기 빌보드 애니메이션 갱신
    for (let i = 0; i < this.steamBillboards.length; i++) {
      const sb = this.steamBillboards[i];
      if (!sb.active) continue;
      sb.t += dt;
      if (sb.t >= sb.dur) {
        sb.active = false;
        sb.sprite.visible = false;
        continue;
      }
      const u = sb.t / sb.dur;
      sb.sprite.position.x += sb.vx * dt;
      sb.sprite.position.y += sb.vy * dt;
      sb.sprite.position.z += sb.vz * dt;
      sb.sprite.scale.setScalar(sb.baseScale * (0.55 + u * 1.45));
      sb.mat.opacity = 0.44 * Math.sin(Math.min(1, u) * Math.PI);
    }

    if (ringBall && ringBall.active && ringBall.state !== SNOWBALL_STATES.EXPLODING) {
      const isHeld = ringBall.id === heldId;
      this.aimRing.visible = true;
      this.aimRing.position.set(ringBall.position.x, ringBall.position.y - ringBall.radius * 0.82 + 0.06, ringBall.position.z);
      const ringScale = ringBall.radius * (1.15 + 0.35 * ringBall.getHeatRatio());
      this.aimRing.scale.setScalar(ringScale);
      this.aimRingMat.color.setHex(isHeld ? 0xffd066 : 0xff9238);
      this.aimRingMat.opacity = isHeld ? 0.56 : 0.38;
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
      r.mat.opacity = (1 - u) * (r.isSteam ? 0.55 : 0.85);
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
      sc.mat.opacity = Math.max(0, (1 - u) * 0.55);
    }
  }
}
