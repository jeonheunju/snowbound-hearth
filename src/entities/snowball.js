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
  getSnowballMaxHeat,
  getInitialSnowDepthAt,
  getMaxBallRadius,
  isGroundThawed,
  clampEmissiveIntensity,
  clampLightPool,
  getSteamNearFade,
  getSteamStackScale,
  getShatterSquash,
  getLavaBreatheHz,
  getBoulderDetailDistance,
  getScorchRadius,
  getScorchStrength,
  getWakeNearFade,
} from '../data/balance.js?v=78';
import { paintMagmaRockMaps, displaceBoulderPositions } from '../art/magmaRock.js?v=78';
import { PLAYER } from '../config.js?v=78';
import { ScorchTrailField, ThermalWake } from '../scorchTrail.js?v=78';

export const SNOWBALL_STATES = Object.freeze({
  CORE_THROWN: 'CORE_THROWN',
  CORE_FORMING: 'CORE_FORMING',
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
    this.kicked = false; // 투석 발판이 쏘아 올렸다 (rampLaunched와 함께 켜진다)
    this.overchargeTimer = 0;
    this.gateCooldown = 0;
    this.rampCooldown = 0;
    this.collectorCooldown = 0;
    this.collectorId = null;
    this.reheatTimer = 0;
    this.fromCourse = false;
    // v66: 최대치 도달 & 연타 파쇄
    this.isMaxed = false;
    this.shatterHits = 0;
    this.shatterRequired = 0;
    this.squashTimer = 0;
    this.squashDirX = 0;
    this.squashDirZ = 1;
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
    this.kicked = Boolean(opts.kicked);
    this.overchargeTimer = Math.max(0, Number(opts.overchargeTimer) || 0);
    this.gateCooldown = Math.max(0, Number(opts.gateCooldown) || 0);
    this.rampCooldown = Math.max(0, Number(opts.rampCooldown) || 0);
    this.collectorCooldown = Math.max(0, Number(opts.collectorCooldown) || 0);
    this.collectorId = opts.collectorId ?? null;
    this.reheatTimer = Math.max(0, Number(opts.reheatTimer) || 0);
    this.fromCourse = Boolean(opts.fromCourse);
    this.emberSource = opts.emberSource ?? null; // v68: 아직 아무도 건드리지 않은 불똥이 나온 화로 ('hearth' | 재점화 화로 id)
    this.skipFlightCollision = this.emberSource !== null; // v74: 화구에서 막 나와 날고 있는 동안
    this.formTimer = Math.max(0, Number(opts.formTimer) || 0);
    this.formStartRadius = Number(opts.formStartRadius) || BALANCE.thermalCore.coreRadiusM;
    this.formTargetRadius = Number(opts.formTargetRadius) || R_MIN;
    this.formCarryVx = Number(opts.formCarryVx) || 0;
    this.formCarryVz = Number(opts.formCarryVz) || 0;
    this.isMaxed = false;
    this.shatterHits = 0;
    this.shatterRequired = 0;
    this.squashTimer = 0;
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
    this.emberSource = null;
    this.formTimer = 0;
    this.formCarryVx = 0;
    this.formCarryVz = 0;
  }

  /** 파쇄 진행도 0~1 */
  getShatterProgress() {
    return this.shatterRequired > 0 ? Math.min(1, this.shatterHits / this.shatterRequired) : 0;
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

/** v66: 최대치 눈덩이를 깨뜨렸을 때 흩어지는 뜨거운 눈+용암 파편 */
export class ShatterFragment {
  constructor({ x, y, z, vx, vy, vz, radius, meltRadius, meltDepth, hitCount = 0, isOver = false, volley = null, seed = 0, seekTarget = null }) {
    this.position = new Vec3(x, y, z);
    this.velocity = new Vec3(vx, vy, vz);
    this.radius = radius;
    this.meltRadius = meltRadius;
    this.meltDepth = meltDepth;
    this.hitCount = hitCount;
    this.isOver = isOver;
    this.volley = volley;
    this.seed = seed;
    this.seekTarget = seekTarget; // v72: 겨눈 잔설 좌표 {x, z} (유도 파편만)
    this.age = 0;
    this.landings = 0;
    this.residueTimer = 0;
    this.done = false;
  }
}

/**
 * 열기 눈덩이 오브젝트 풀 (최대 40개 사전 할당, 초기 활성 한도 12개)
 */
export class SnowballPool {
  constructor() {
    this.capacity = BALANCE.snowball.poolCapacity;
    this.slots = Array.from({ length: this.capacity }, (_, i) => new ThermalSnowball(i));
    this.activeList = [];
    this.nextId = 1;
  }

  getActiveCount() {
    return this.activeList.length;
  }

  /** v78: 열탄 한도에 드는 공의 수. 쪼개진 새끼 눈덩이와 이미 터진 공은 세지 않는다 */
  getCoreCount() {
    return this.activeList.filter((b) => b.generation === 0 && b.state !== SNOWBALL_STATES.EXPLODING).length;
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
   * 풀에서 비활성 슬롯을 획득. 풀이 가득 차면 가장 오래된 새끼 눈덩이(없으면 비-HELD 구체)를 재활용.
   * 열탄 개수 한도(getSnowballMaxActive)는 배출대가 지킨다.
   */
  acquire(opts = {}) {
    if (this.activeList.length >= this.capacity) {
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
        emberSource: b.emberSource,
      }));
  }

  deserialize(list, upgrades = {}) {
    this.clear();
    if (!Array.isArray(list)) return;
    const maxRadius = getMaxBallRadius(upgrades.maxBallSize ?? upgrades.snowballSize ?? 0);
    const maxHeat = getSnowballMaxHeat(upgrades.coreHeat ?? upgrades.snowballHeat ?? 0);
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
          radius: Math.min(maxRadius, Math.max(R_MIN, Number(item.radius) || R_MIN)),
          heat: Number(item.heat) || 0,
          maxHeat,
          hitCount: Number(item.hitCount) || 0,
          generation: Number(item.generation) || 0,
          state: item.state === SNOWBALL_STATES.AIRBORNE ? SNOWBALL_STATES.AIRBORNE : SNOWBALL_STATES.FREE_ROLLING,
          launchedByHammer: Boolean(item.launchedByHammer),
          overchargeTimer: Number(item.overchargeTimer) || 0,
          fromCourse: Boolean(item.fromCourse),
          emberSource: item.emberSource === 'hearth' ? 'hearth' : null,
        }
      );
    }
    this._rebuildActiveList();
  }
}

// ── 브라우저 Three.js 열기 눈덩이 렌더러 (현무암 껍질 + 용암 균열 셰이더) ──

/** 마그마 암석 필드를 구워 만든 PBR 텍스처 세트 (껍질 / 용암 마스크 / 요철 / 거칠기) */
function createBoulderTextures(THREE) {
  const W = BALANCE.thermalBoulder.textureWidth;
  const H = BALANCE.thermalBoulder.textureHeight;
  const maps = paintMagmaRockMaps(W, H);
  const mkTex = (bytes, isColor) => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    canvas.getContext('2d').putImageData(new ImageData(bytes, W, H), 0, 0);
    const t = new THREE.CanvasTexture(canvas);
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.anisotropy = 8;
    return t;
  };
  return {
    albedoMap: mkTex(maps.albedo, true),
    lavaMap: mkTex(maps.lava, false),
    bumpMap: mkTex(maps.bump, false),
    roughnessMap: mkTex(maps.rough, false),
  };
}

/** 각진 암석 판과 굳은 마그마 조각이 뭉친 울퉁불퉁한 덩어리 (균열 골짜기는 텍스처와 같은 자리) */
function createBoulderGeometry(THREE, widthSegs, heightSegs) {
  const geom = new THREE.SphereGeometry(1, widthSegs, heightSegs);
  displaceBoulderPositions(geom.attributes.position.array);
  geom.computeVertexNormals();
  // 경도 0°/360° 이음매와 양 극점의 중복 정점은 법선을 합쳐 줄이 보이지 않게 한다
  const nor = geom.attributes.normal;
  const side = widthSegs + 1;
  const merge = (ids) => {
    let x = 0, y = 0, z = 0;
    for (const i of ids) { x += nor.getX(i); y += nor.getY(i); z += nor.getZ(i); }
    const l = Math.hypot(x, y, z) || 1;
    for (const i of ids) nor.setXYZ(i, x / l, y / l, z / l);
  };
  for (let j = 1; j < heightSegs; j++) merge([j * side, j * side + widthSegs]);
  merge(Array.from({ length: side }, (_, i) => i));
  merge(Array.from({ length: side }, (_, i) => heightSegs * side + i));
  return geom;
}

/**
 * 용암 암석 머티리얼: 표준 PBR에 균열 발광만 바꿔 끼운다.
 * emissive = 백열 색조, emissiveIntensity = 상한(clampEmissiveIntensity)을 거친 밝기 -> 블룸 과다를 막는 기존 규칙 유지
 */
function createBoulderMaterial(THREE, textures) {
  const v = BALANCE.thermalBoulder;
  const uniforms = {
    uLavaPhase: { value: 0 },  // 누적 호흡 위상 (rad)
    uLavaHot: { value: 0 },    // 0 = 주황 용암, 1 = 황금빛 용암
    uSkinHeat: { value: 0 },   // 껍질 전체가 속에서부터 달아오른 정도
    uLavaDeep: { value: new THREE.Color(v.lavaDeep) },
    uLavaGold: { value: new THREE.Color(v.lavaHot) },
  };
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.albedoMap,
    emissiveMap: textures.lavaMap,
    bumpMap: textures.bumpMap,
    bumpScale: 5.5,
    roughnessMap: textures.roughnessMap,
    roughness: 1.0,
    metalness: 0.0,
    envMapIntensity: 1.25,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: clampEmissiveIntensity(2.6),
  });
  mat.userData.lava = uniforms;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `
        #include <common>
        uniform float uLavaPhase;
        uniform float uLavaHot;
        uniform float uSkinHeat;
        uniform vec3 uLavaDeep;
        uniform vec3 uLavaGold;
      `)
      .replace('#include <emissivemap_fragment>', /* glsl */ `
        vec4 lavaTex = texture2D( emissiveMap, vEmissiveMapUv );
        // 전체가 함께 숨 쉬고(breath), 틈마다 다른 위상으로 끓어오른다(boil)
        float breath = 0.5 + 0.5 * sin( uLavaPhase );
        float boil = 0.5 + 0.5 * sin( uLavaPhase * 1.7 + lavaTex.b * 31.0 );
        float surge = 0.55 * breath + 0.45 * boil;
        float molten = smoothstep( 0.08, 0.62, lavaTex.r * ( 0.80 + 0.34 * surge ) );
        float goldMix = clamp( lavaTex.r * lavaTex.r * ( 0.45 + 0.5 * surge ) + uLavaHot * 0.55, 0.0, 1.0 );
        vec3 lavaCol = mix( uLavaDeep, uLavaGold, goldMix ) * ( 0.58 + 0.42 * surge );
        // 균열 가장자리: 벌겋게 달아오른 숯 -> 검은 껍질로 식는 그라데이션
        float charGlow = lavaTex.g * lavaTex.g * ( 1.0 - molten ) * ( 0.55 + 0.45 * breath );
        vec3 charCol = vec3( 0.34, 0.022, 0.003 ) * charGlow * ( 0.75 + 0.8 * uLavaHot );
        vec3 skinCol = vec3( 0.26, 0.020, 0.002 ) * uSkinHeat * ( 0.45 + 0.55 * lavaTex.b ) * ( 1.0 - molten );
        totalEmissiveRadiance *= lavaCol * molten + charCol + skinCol;
      `);
  };
  return mat;
}

/** 부드러운 바닥 접촉 그림자(Contact Shadow) 원형 텍스처 */
function createContactShadowTexture(THREE) {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(14, 9, 7, 0.78)');
  g.addColorStop(0.48, 'rgba(24, 15, 11, 0.42)');
  g.addColorStop(1.0, 'rgba(28, 20, 16, 0.0)');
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
    [64, 66, 54, 0.70],
    [42, 56, 32, 0.66],
    [86, 54, 30, 0.64],
    [56, 86, 34, 0.60],
    [80, 80, 28, 0.56],
    [62, 36, 26, 0.56],
  ];
  for (const [x, y, r, a] of puffs) {
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    g.addColorStop(0, `rgba(252, 254, 255, ${a})`);
    g.addColorStop(0.55, `rgba(240, 247, 252, ${a * 0.5})`);
    g.addColorStop(1, 'rgba(236, 244, 250, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // 흰 눈밭 위에서도 덩어리로 읽히도록 아래쪽에 옅은 청회색 그늘을 넣는다
  ctx.globalCompositeOperation = 'source-atop';
  const shade = ctx.createLinearGradient(0, size * 0.3, 0, size * 0.92);
  shade.addColorStop(0, 'rgba(120, 142, 164, 0)');
  shade.addColorStop(1, 'rgba(120, 142, 164, 0.62)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 열기 구체(Thermal Core Boulder) 메쉬 풀 + 접촉 그림자 + 수증기 제트 + 그을음 궤적 + 동적 웜라이트 + 충격파/증기 기둥 뷰
 */
export class SnowballView {
  constructor(THREE, scene, game) {
    this.THREE = THREE;
    this.scene = scene;
    this.game = game;

    this.textures = createBoulderTextures(THREE);
    this.contactShadowTex = createContactShadowTexture(THREE);
    this.steamPuffTex = createSteamPuffTexture(THREE);

    this.nearGeom = createBoulderGeometry(THREE, 112, 72);
    this.farGeom = createBoulderGeometry(THREE, 36, 24);
    // 지나간 자리의 그을음: 지면 셰이더가 읽는 월드 격자 텍스처
    this.scorch = new ScorchTrailField((x, z) => isGroundThawed(game.snowGrid.getDepthAtWorld(x, z), getInitialSnowDepthAt(x, z)));
    this.scorchTex = new THREE.DataTexture(this.scorch.data, this.scorch.size, this.scorch.size, THREE.RGFormat, THREE.UnsignedByteType);
    this.scorchTex.wrapS = this.scorchTex.wrapT = THREE.RepeatWrapping;
    this.scorchTex.magFilter = this.scorchTex.minFilter = THREE.LinearFilter;
    this.scorchTex.needsUpdate = true;
    this.scorchUniforms = {
      uScorchMap: { value: this.scorchTex },
      uScorchWindow: { value: new THREE.Vector3(0, 0, this.scorch.windowM) }, // 중심 x, 중심 z, 창 한 변(m)
      uSizzleTime: { value: 0 },
    };
    this._scorchUploadSec = 0;
    this.wake = new ThermalWake();
    this.coreGeom = new THREE.IcosahedronGeometry(1.0, 1);
    this.coreBaseMat = new THREE.MeshStandardMaterial({
      color: 0xffb347,
      emissive: new THREE.Color(0xff5e14),
      emissiveIntensity: clampEmissiveIntensity(4.2),
      roughness: 0.35,
      metalness: 0.65,
    });
    this.ringGeom = new THREE.RingGeometry(0.84, 1.0, 32);
    this.shadowGeom = new THREE.PlaneGeometry(2.35, 2.35);

    this.colLava = new THREE.Color(0xffffff);
    this.colWhiteHot = new THREE.Color(1.0, 1.0, 1.25);
    this._mA = new THREE.Matrix4();
    this._mB = new THREE.Matrix4();

    // v66: 파쇄 파편 (현무암 껍질 + 용암 속) 인스턴스 풀
    const fragCap = BALANCE.shatter.fragmentPoolCap;
    const shellGeom = new THREE.IcosahedronGeometry(1, 0);
    const sp = shellGeom.attributes.position;
    for (let i = 0; i < sp.count; i++) {
      // 같은 꼭짓점은 같은 값이 되도록 좌표로만 찌그러뜨려 틈이 벌어지지 않게 한다
      const x = sp.getX(i), y = sp.getY(i), z = sp.getZ(i);
      const k = 1 + 0.26 * Math.sin(x * 7.1 + y * 3.3) * Math.cos(z * 5.7 + x * 2.1);
      sp.setXYZ(i, x * k, y * k * 0.82, z * k);
    }
    shellGeom.computeVertexNormals();
    this.fragShell = new THREE.InstancedMesh(
      shellGeom,
      new THREE.MeshStandardMaterial({ color: BALANCE.thermalBoulder.crustLight, roughness: BALANCE.thermalBoulder.crustRoughness, metalness: 0, flatShading: true }),
      fragCap
    );
    this.fragLava = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(1, 0),
      new THREE.MeshStandardMaterial({
        color: 0xffa23c,
        emissive: new THREE.Color(0xff5a12),
        emissiveIntensity: clampEmissiveIntensity(3.0),
        roughness: 0.5,
        flatShading: true,
      }),
      fragCap
    );
    for (const m of [this.fragShell, this.fragLava]) {
      m.frustumCulled = false;
      m.count = 0;
      this.scene.add(m);
    }
    this._fragDummy = new THREE.Object3D();

    // 최대 40슬롯 PBR 용암 눈덩이 + 열탄 코어 + 바닥 접촉 그림자 사전 할당
    const cap = BALANCE.snowball.poolCapacity;
    this.meshSlots = [];
    for (let i = 0; i < cap; i++) {
      const mat = createBoulderMaterial(THREE, this.textures);
      const mesh = new THREE.Mesh(this.nearGeom, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.visible = false;

      const coreMesh = new THREE.Mesh(this.coreGeom, this.coreBaseMat);
      coreMesh.castShadow = true;
      coreMesh.visible = false;

      const shadowMat = new THREE.MeshBasicMaterial({
        map: this.contactShadowTex,
        transparent: true,
        opacity: 0.6,
        depthWrite: false,
      });
      const contactShadow = new THREE.Mesh(this.shadowGeom, shadowMat);
      contactShadow.rotation.x = -Math.PI * 0.5;
      contactShadow.visible = false;

      this.scene.add(mesh, coreMesh, contactShadow);
      this.meshSlots.push({ mesh, coreMesh, mat, lava: mat.userData.lava, contactShadow, shadowMat, trailId: 0, trailX: 0, trailZ: 0, wakeDist: 0, meltSeen: 0 });
    }

    // 대형 활성 구체 주변 하얀 설원을 주황빛으로 물들이는 동적 웜라이트 풀 (3개 상시 활성 -> 셰이더 재컴파일 0회)
    this.warmLights = [];
    for (let i = 0; i < 3; i++) {
      const light = new THREE.PointLight(0xff7b22, 0, 7.5, 1.7);
      light.visible = true;
      this.scene.add(light);
      this.warmLights.push(light);
    }

    // 접촉면에서 뿜어져 나오는 새하얀 수증기 빌보드 풀 (재사용)
    this.steamBillboards = [];
    for (let i = 0; i < 128; i++) {
      const sMat = new THREE.SpriteMaterial({
        map: this.steamPuffTex,
        color: 0xf4f9fd,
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
        peakOpacity: 0.44,
        stretch: 1,
        drag: 0,
        isWisp: false,
        driftX: 0, // 감속하지 않는 흐름 (함께 움직이는 공의 속도)
        driftZ: 0,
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
    sb.peakOpacity = 0.44;
    sb.stretch = 1;
    sb.drag = 0;
    sb.isWisp = false;
    sb.driftX = 0;
    sb.driftZ = 0;
    sb.mat.rotation = (Math.random() - 0.5) * 0.9;
    sb.sprite.visible = true;
    return sb;
  }

  /** 눈이 순간 증발하며 (dirX, dirZ) 쪽으로 낮고 빠르게 뿜어지는 고압 수증기. 처음엔 가늘고 길다가 부풀며 느려진다 */
  spawnSteamJet(x, y, z, size, dirX, dirZ, power = 1) {
    const sb = this.spawnSteamBillboard(x, y, z, size);
    sb.dur = 0.62 + Math.random() * 0.5;
    sb.vx = dirX * (2.6 + Math.random() * 2.2) * power;
    sb.vz = dirZ * (2.6 + Math.random() * 2.2) * power;
    sb.vy = (1.7 + Math.random() * 1.9) * power;
    sb.stretch = 1.9;
    sb.drag = 3.4;
    sb.mat.rotation = (Math.random() - 0.5) * 0.5;
    const eye = this.game.state.player;
    const near = getSteamNearFade(Math.hypot(x - eye.x, z - eye.z) + BALANCE.render.steamNearFadeM * 0.6, size);
    sb.peakOpacity = 0.92 * near;
    sb.mat.opacity = 0;
    return sb;
  }

  /** 식어 가는 궤적에서 가늘게 피어오르는 김. 빈 칸이 있을 때만 써서 제트를 밀어내지 않는다 */
  _emitWake(point, fade, spawnParticle) {
    const w = BALANCE.thermalWake;
    const eye = this.game.state.player;
    if (Math.hypot(point.x - eye.x, point.z - eye.z) > w.rangeM) return;
    const spread = point.radius * 0.55;
    const x = point.x + (Math.random() * 2 - 1) * spread;
    const z = point.z + (Math.random() * 2 - 1) * spread;
    if (Math.max(this.scorch.sample(x, z), this.scorch.sampleHeat(x, z)) < w.minScorch) return;
    const y = this.game.getSnowSurfaceY(x, z);

    if (spawnParticle && Math.random() < w.emberChance * (0.4 + fade)) {
      spawnParticle({
        x, y: y + 0.05, z,
        vx: (Math.random() - 0.5) * 0.5, vy: 0.7 + Math.random() * 0.9, vz: (Math.random() - 0.5) * 0.5,
        gravity: -0.7,
        scale: 0.1 + Math.random() * 0.1,
        maxLife: 0.7 + Math.random() * 0.6,
        color: Math.random() < 0.6 ? 0xff4a0c : 0xff8a1e,
      });
    }

    const size = w.wispSizeBaseM + point.radius * w.wispSizePerRadius;
    this.spawnWisp(x, y, z, size, w.wispOpacity * (0.45 + 0.55 * fade));
  }

  /** 가늘게 피어오르는 김 한 가닥. 수증기 풀에 빈 칸이 있을 때만 쓴다 */
  spawnWisp(x, y, z, size, peakOpacity) {
    const w = BALANCE.thermalWake;
    const n = this.steamBillboards.length;
    const cursor = this._steamBillboardCursor;
    let wisps = 0;
    let free = -1;
    for (let i = 0; i < n; i++) {
      const k = (cursor + i) % n;
      const slot = this.steamBillboards[k];
      if (!slot.active) {
        if (free < 0) free = k;
      } else if (slot.isWisp) {
        wisps++;
      }
    }
    if (free < 0 || wisps >= w.maxWisps) return;
    this._steamBillboardCursor = free;
    const sb = this.spawnSteamBillboard(x, y + 0.08 + size * 0.5, z, size); // 아랫부분이 땅에 잘리지 않게
    if (free !== cursor) this._steamBillboardCursor = cursor;
    sb.isWisp = true;
    sb.baseScale = size * (0.8 + Math.random() * 0.4);
    sb.dur = 1.1 + Math.random() * 0.7;
    sb.vx = (Math.random() - 0.5) * 0.28;
    sb.vz = (Math.random() - 0.5) * 0.28;
    sb.vy = 0.45 + Math.random() * 0.4;
    sb.stretch = 1.45;
    sb.mat.rotation = (Math.random() - 0.5) * 0.4;
    sb.peakOpacity = peakOpacity;
    sb.mat.opacity = 0;
  }

  /** 그을음 궤적을 남긴다 (파편 착탄·파쇄 지점 등 외부 이벤트용) */
  stampScorch(x, z, radius, strength = 1) {
    this.scorch.stampSegment(x, z, x, z, radius, strength);
  }

  /** 새 게임: 남은 그을음을 지운다 */
  resetTrails() {
    this.scorch.clear();
    this.wake.clear();
    for (const v of this.meshSlots) v.trailId = 0;
  }

  _updateScorch(dt) {
    const p = this.game.state.player;
    this.scorch.recenter(p.x, p.z);
    const w = this.scorchUniforms.uScorchWindow.value;
    this._scorchUploadSec += dt;
    this.scorch.cool(dt);
    if (!this.scorch.dirty || this._scorchUploadSec < BALANCE.scorchTrail.uploadMinSec) return;
    this._scorchUploadSec = 0;
    this.scorch.dirty = false;
    w.x = this.scorch.cx * this.scorch.cell;
    w.y = this.scorch.cz * this.scorch.cell;
    this.scorchTex.needsUpdate = true;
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

  /** 타격 방향(월드 수평축)으로 찌그러뜨린 행렬 = T · Ry · S · Ry⁻¹ · R · r */
  _applySquash(mesh, ball, squash) {
    const yaw = Math.atan2(ball.squashDirX, ball.squashDirZ);
    const bulge = 1 + squash * 0.5;
    mesh.matrixAutoUpdate = false;
    mesh.matrix.makeTranslation(ball.position.x, ball.position.y - squash * ball.radius * 0.2, ball.position.z);
    mesh.matrix.multiply(this._mA.makeRotationY(yaw));
    mesh.matrix.multiply(this._mA.makeScale(bulge, bulge, 1 - squash));
    mesh.matrix.multiply(this._mA.makeRotationY(-yaw));
    mesh.matrix.multiply(this._mA.makeRotationFromQuaternion(mesh.quaternion));
    mesh.matrix.multiply(this._mB.makeScale(ball.radius, ball.radius, ball.radius));
    mesh.matrixWorldNeedsUpdate = true;
  }

  _updateFragments(elapsedSec, spawnParticle) {
    const list = this.game.shatterFragments || [];
    const n = Math.min(list.length, BALANCE.shatter.fragmentPoolCap);
    const d = this._fragDummy;
    for (let i = 0; i < n; i++) {
      const f = list[i];
      const flying = f.residueTimer <= 0;
      const fade = flying ? 1 : Math.max(0.001, f.residueTimer / BALANCE.shatter.residueSec);
      const spin = flying ? f.age * (7 + f.seed * 8) : f.seed * 9;
      d.position.set(f.position.x, f.position.y, f.position.z);
      d.rotation.set(spin, spin * 0.7 + f.seed * 6, f.seed * 4);
      d.scale.setScalar(f.radius * fade);
      d.updateMatrix();
      this.fragShell.setMatrixAt(i, d.matrix);
      d.scale.set(f.radius * fade * 1.02, f.radius * fade * 1.12, f.radius * fade * 0.96);
      d.rotation.x += 0.9;
      d.updateMatrix();
      this.fragLava.setMatrixAt(i, d.matrix);

      // v72: 잔설을 찾아가는 파편은 가는 황금빛 불티 꼬리를 남긴다
      if (f.seekTarget && f.landings === 0 && spawnParticle && Math.random() < 0.8) {
        spawnParticle({
          x: f.position.x, y: f.position.y, z: f.position.z,
          vx: f.velocity.x * 0.05, vy: 0.2, vz: f.velocity.z * 0.05,
          gravity: -0.8,
          scale: 0.2 + Math.random() * 0.1,
          maxLife: 0.5,
          color: f.seed < 0.5 ? 0xffc04a : 0xff9a24,
        });
      }
      if (flying && spawnParticle && Math.random() < 0.4) {
        const ember = Math.random() < 0.62;
        spawnParticle({
          x: f.position.x, y: f.position.y, z: f.position.z,
          vx: -f.velocity.x * 0.08 + (Math.random() - 0.5) * 0.7,
          vy: 0.4 + Math.random() * 0.8,
          vz: -f.velocity.z * 0.08 + (Math.random() - 0.5) * 0.7,
          gravity: ember ? -2.4 : 0.6,
          scale: ember ? 0.26 + Math.random() * 0.16 : 0.5 + Math.random() * 0.3,
          maxLife: ember ? 0.36 : 0.5,
          color: ember ? 0xff5a14 : 0x2b211b,
        });
      }
    }
    for (const m of [this.fragShell, this.fragLava]) {
      m.count = n;
      m.instanceMatrix.needsUpdate = true;
    }
  }

  update(dt, elapsedSec = 0, spawnParticle = null) {
    const pool = this.game.snowballPool;
    if (!pool) return;
    this._updateFragments(elapsedSec, spawnParticle);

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
        view.coreMesh.visible = false;
        view.contactShadow.visible = false;
        view.trailId = 0;
        continue;
      }

      if (ball.state === SNOWBALL_STATES.CORE_THROWN) {
        view.trailId = 0;
        view.mesh.visible = false;
        view.coreMesh.visible = true;
        view.coreMesh.position.copy(ball.position);
        view.coreMesh.rotation.set(elapsedSec * 9.0 + i, elapsedSec * 12.0, elapsedSec * 6.0);
        // 화로에서 튀어나온 직후 잠깐 커진다
        view.coreMesh.scale.setScalar(ball.radius * Math.min(1, 0.68 + ball.age * 3));

        const surfYCore = this.game.getSnowSurfaceY(ball.position.x, ball.position.z);
        const clrCore = Math.max(0, ball.position.y - ball.radius - surfYCore);
        const sfCore = Math.max(0, 1 - clrCore / 4.5);
        if (sfCore > 0.05) {
          view.contactShadow.visible = true;
          view.contactShadow.position.set(ball.position.x, surfYCore + 0.04, ball.position.z);
          view.contactShadow.scale.setScalar(ball.radius * 1.4);
          view.shadowMat.opacity = 0.45 * sfCore;
        } else {
          view.contactShadow.visible = false;
        }

        if (spawnParticle && Math.random() < 0.72) {
          spawnParticle({
            x: ball.position.x + (Math.random() - 0.5) * 0.12,
            y: ball.position.y + (Math.random() - 0.5) * 0.12,
            z: ball.position.z + (Math.random() - 0.5) * 0.12,
            vx: -ball.velocity.x * 0.1 + (Math.random() - 0.5) * 0.9,
            vy: 0.6 + Math.random() * 1.1,
            vz: -ball.velocity.z * 0.1 + (Math.random() - 0.5) * 0.9,
            gravity: -2.2,
            scale: 0.24 + Math.random() * 0.16,
            maxLife: 0.34,
            color: 0xff7a1a,
          });
        }

        lightCandidates.push({ ball, score: 4.0, isOvercharged: false, glow: 1.15 });
        continue;
      }

      view.coreMesh.visible = false;
      view.mesh.visible = true;
      const allowShadow = shadowCount < 10 && (ball.generation === 0 || ball.radius >= 0.7);
      view.mesh.castShadow = allowShadow;
      if (allowShadow) shadowCount++;

      view.mesh.matrixAutoUpdate = true;
      view.mesh.position.copy(ball.position);
      view.mesh.quaternion.copy(ball.quaternion);

      const isOvercharged = ball.isOvercharged();
      const glow = ball.getGlowLevel();
      const hSpd = Math.hypot(ball.velocity.x, ball.velocity.z);
      const distP = Math.hypot(ball.position.x - player.x, ball.position.z - player.z);
      view.mesh.geometry = distP < getBoulderDetailDistance(ball.radius) ? this.nearGeom : this.farGeom;

      // 용암 호흡: 빈도가 변해도 튀지 않도록 위상을 누적한다
      const lava = view.lava;
      lava.uLavaPhase.value = (lava.uLavaPhase.value + dt * Math.PI * 2 * getLavaBreatheHz(glow)) % (Math.PI * 20);
      lava.uLavaHot.value = Math.min(1, glow);
      lava.uSkinHeat.value = 0;

      // 지나간 자리를 그을린다 (지면에 닿아 있을 때만, 이전 위치와 이어서)
      const gap = ball.position.y - ball.radius - this.game.getSnowSurfaceY(ball.position.x, ball.position.z);
      if (gap < ball.radius * BALANCE.scorchTrail.contactGapRatio && ball.state !== SNOWBALL_STATES.EXPLODING) {
        const joined = view.trailId === ball.id;
        this.scorch.stampSegment(
          joined ? view.trailX : ball.position.x, joined ? view.trailZ : ball.position.z,
          ball.position.x, ball.position.z,
          getScorchRadius(ball.radius), getScorchStrength(ball.getHeatRatio())
        );
        // 실제로 굴러간 거리마다 김이 피어오를 자리를 남긴다
        view.wakeDist = joined ? view.wakeDist + Math.hypot(ball.position.x - view.trailX, ball.position.z - view.trailZ) : 0;
        if (view.wakeDist >= BALANCE.thermalWake.spacingM) {
          view.wakeDist = 0;
          this.wake.add(ball.position.x, ball.position.z, ball.radius);
        }
        view.trailId = ball.id;
        view.trailX = ball.position.x;
        view.trailZ = ball.position.z;
      } else {
        view.trailId = 0;
      }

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
        view.mat.emissiveIntensity = clampEmissiveIntensity(5.0 * (1 - prog * 0.35));
        lava.uLavaHot.value = 1;
        lava.uSkinHeat.value = 1;
        continue;
      }

      view.mesh.scale.setScalar(ball.radius);
      if (ball.squashTimer > 0) this._applySquash(view.mesh, ball, getShatterSquash(ball.squashTimer));

      // 균열 용암 밝기: 색(주황↔황금)은 셰이더가, 세기는 발광 상한이 정한다
      view.mat.emissive.copy(this.colLava);
      view.mat.emissiveIntensity = clampEmissiveIntensity(2.5 + glow * 0.7);
      if (isOvercharged) {
        view.mat.emissive.copy(this.colWhiteHot);
        view.mat.emissiveIntensity = clampEmissiveIntensity(BALANCE.render.emissiveMax);
        lava.uLavaHot.value = 1;
        lava.uSkinHeat.value = 0.35 + 0.15 * Math.sin(elapsedSec * 9 + i);
      }

      // v66: 최대치 공 — 밝기 상한 안에서 어둡게 가라앉았다 치솟는 강한 맥동 + 타격할수록 백열
      if (ball.isMaxed) {
        const prog = ball.getShatterProgress();
        const beat = Math.pow(0.5 + 0.5 * Math.sin(elapsedSec * (6.5 + prog * 9)), 1.6);
        const low = 0.42 + 0.45 * prog;
        view.mat.emissive.copy(this.colLava).lerp(this.colWhiteHot, prog);
        lava.uLavaHot.value = Math.max(lava.uLavaHot.value, 0.35 + 0.65 * prog);
        view.mat.emissiveIntensity = clampEmissiveIntensity(BALANCE.render.emissiveMax * (low + (1 - low) * beat));
        // 암석 껍질 자체도 속에서부터 벌겋게 달아오른다 (맥동 + 타격 누적)
        lava.uSkinHeat.value = Math.min(1, 0.12 + 0.18 * beat + 0.7 * prog);
        if (emitSteamThisFrame) {
          // 균열에서 바깥으로 뿜어져 나오는 증기: 공 윤곽 밖에서 시작해 옆·위로 분출
          const a = Math.random() * Math.PI * 2;
          const up = 0.15 + Math.random() * 0.8;
          const side = Math.sqrt(Math.max(0, 1 - up * up)) * 1.04;
          const puff = this.spawnSteamBillboard(
            ball.position.x + Math.cos(a) * ball.radius * side,
            ball.position.y + ball.radius * up,
            ball.position.z + Math.sin(a) * ball.radius * side,
            Math.min(1.5, ball.radius * (0.7 + 0.35 * prog))
          );
          puff.vx = Math.cos(a) * (1.1 + prog * 1.2);
          puff.vz = Math.sin(a) * (1.1 + prog * 1.2);
          puff.vy = 1.5 + Math.random() * 1.2;
          puff.peakOpacity = 0.9;
        }
      }

      // 접촉면: 눈이 순간 증발하며 좌우·뒤로 뿜는 수증기 제트 + 붉은 불티
      if (ball.totalMeltedM2 < view.meltSeen) view.meltSeen = 0; // 슬롯이 새 공으로 바뀜
      const isHeldBall = ball.id === heldId;
      const rolling = gap < 0.35 && hSpd > 0.35;
      if (emitSteamThisFrame && (rolling || isOvercharged) && distP < 45) {
        const inv = hSpd > 1e-3 ? 1 / hSpd : 0;
        const fwdX = inv > 0 ? ball.velocity.x * inv : Math.sin(player.yaw);
        const fwdZ = inv > 0 ? ball.velocity.z * inv : Math.cos(player.yaw);
        // 방금 눈을 녹였을 때만 고압으로 뿜는다. 맨땅에서는 불티와 잔김뿐이다
        const onSnow = ball.totalMeltedM2 > view.meltSeen;
        view.meltSeen = ball.totalMeltedM2;
        const jets = onSnow ? (isHeldBall || distP < 22 ? 4 : 1) : (Math.random() < 0.25 ? 1 : 0);
        for (let k = 0; k < jets; k++) {
          const side = (k % 2 === 0 ? 1 : -1) * (Math.random() < 0.5 ? 1 : -1);
          const nx = -fwdZ * side;
          const nz = fwdX * side;
          // 손으로 밀 때는 시야 앞·옆으로, 혼자 구를 때는 옆과 뒤로 뿜는다
          const back = isHeldBall ? -0.15 - Math.random() * 0.45 : (k < 2 ? 0.15 + Math.random() * 0.35 : 0.7 + Math.random() * 0.6);
          const lead = isHeldBall ? 0.7 : 0.25;
          const jet = this.spawnSteamJet(
            ball.position.x + nx * ball.radius * 0.72 + fwdX * ball.radius * lead,
            surfY + 0.1 + ball.radius * 0.08,
            ball.position.z + nz * ball.radius * 0.72 + fwdZ * ball.radius * lead,
            Math.min(2.2, 0.42 + ball.radius * 0.62),
            nx * 0.85 - fwdX * back, nz * 0.85 - fwdZ * back,
            (0.62 + Math.min(0.75, ball.radius * 0.25)) * (onSnow ? 1 : 0.5)
          );
          if (isHeldBall) {
            jet.driftX = ball.velocity.x * 0.8;
            jet.driftZ = ball.velocity.z * 0.8;
          }
        }
        const sparks = spawnParticle ? (isOvercharged || isHeldBall ? 4 : (distP < 26 ? 2 : 1)) : 0;
        for (let k = 0; k < sparks; k++) {
          const side = Math.random() < 0.5 ? 1 : -1;
          const fan = (1.0 + Math.random() * 2.2) * side;
          const tone = Math.random();
          spawnParticle({
            x: ball.position.x - fwdZ * ball.radius * 0.7 * side + (Math.random() - 0.5) * ball.radius * 0.5,
            y: surfY + 0.1,
            z: ball.position.z + fwdX * ball.radius * 0.7 * side + (Math.random() - 0.5) * ball.radius * 0.5,
            vx: -fwdZ * fan - fwdX * hSpd * 0.25 + (Math.random() - 0.5) * 0.8,
            vy: 1.7 + Math.random() * 2.6,
            vz: fwdX * fan - fwdZ * hSpd * 0.25 + (Math.random() - 0.5) * 0.8,
            gravity: -5.2,
            scale: 0.15 + Math.random() * 0.17,
            maxLife: 0.42 + Math.random() * 0.4,
            color: tone < 0.5 ? 0xff3a08 : tone < 0.85 ? 0xff6a10 : 0xffa200,
          });
        }
      }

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
    clampLightPool(this.warmLights.map((l) => l.intensity)).forEach((v, i) => {
      this.warmLights[i].intensity = v;
    });

    this.wake.step(dt, (point, fade) => this._emitWake(point, fade, spawnParticle));

    // 수증기 빌보드 애니메이션 갱신
    const eyeY = player.y + PLAYER.eyeHeight;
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
      const damp = Math.exp(-sb.drag * dt);
      sb.vx *= damp;
      sb.vz *= damp;
      sb.sprite.position.x += (sb.vx + sb.driftX) * dt;
      sb.sprite.position.y += sb.vy * dt;
      sb.sprite.position.z += (sb.vz + sb.driftZ) * dt;
      const puff = sb.baseScale * (0.55 + u * 1.45);
      const tall = 1 + (sb.stretch - 1) * (1 - u);
      sb.sprite.scale.set(puff / Math.sqrt(tall), puff * tall, 1);
      sb.mat.opacity = sb.peakOpacity * (sb.drag > 0
        ? Math.min(1, u * 7) * Math.pow(1 - u, 1.3)   // 제트: 터지듯 나타나 흩어진다
        : Math.sin(Math.min(1, u) * Math.PI));
      if (sb.isWisp) {
        const at = sb.sprite.position;
        sb.mat.opacity *= getWakeNearFade(Math.hypot(at.x - player.x, at.y - eyeY, at.z - player.z));
      }
    }

    this._updateScorch(dt);
    this.scorchUniforms.uSizzleTime.value = elapsedSec % BALANCE.scorchTrail.timeWrapSec;

    if (ringBall && ringBall.active && ringBall.state !== SNOWBALL_STATES.EXPLODING) {
      const isHeld = ringBall.id === heldId;
      this.aimRing.visible = true;
      this.aimRing.position.set(ringBall.position.x, ringBall.position.y - ringBall.radius * 0.82 + 0.06, ringBall.position.z);
      const ringScale = ringBall.radius * (1.15 + 0.35 * ringBall.getHeatRatio());
      this.aimRing.scale.setScalar(ringScale);
      this.aimRingMat.color.setHex(isHeld ? 0xff7a24 : 0xff9238);
      this.aimRingMat.opacity = isHeld ? 0.3 : 0.38;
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
    const steamStack = getSteamStackScale(this.steamColumns.filter((c) => c.active).length);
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
      const eye = this.game.state.player;
      const camDist = Math.hypot(sc.mesh.position.x - eye.x, sc.mesh.position.z - eye.z);
      sc.mat.opacity = Math.max(0, (1 - u) * 0.55) * getSteamNearFade(camDist, rad) * steamStack;
    }
  }
}
