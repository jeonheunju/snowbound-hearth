/**
 * SNOWBOUND HEARTH — 동결 고철 더미 (약 210개 절차적 배치 + 6종 동결 부품 + 음파 비콘)
 *
 * - 3단계 상태 머신: SNOW_COVERED -> EXPOSED (주변 눈 75% 이상 해빙) -> EXCAVATED (자동 삽·곡괭이·드릴 타격으로 발굴)
 * - 캐내면 자원이 바로 들어오지 않고, 얼음에 싸인 덩어리(FrozenChunk)가 손에 들린다. 거점에서 녹여야 고철·부품이 된다.
 * - 플레이어 반경 95m 이내만 동적 가시화 컬링하여 60FPS 유지
 */

import {
  BALANCE,
  FROZEN_TIERS,
  getPingerFractureHits,
  getPingerTierUpChance,
  getSweeperDust,
  getScrapRequiredHits,
  getInitialSnowDepthAt,
  getTerrainSurfaceOffset,
  getZoneAtPosition,
} from '../data/balance.js?v=78';
import { WORLD, getGroundElevation } from '../config.js?v=78';
import { findBlockingLandmark, isOnOutpostFloor } from '../data/worldColliders.js?v=78';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const MOUND_STATES = Object.freeze({
  SNOW_COVERED: 'SNOW_COVERED',
  EXPOSED: 'EXPOSED',
  EXCAVATED: 'EXCAVATED',
});

function generateScrapLayout() {
  const rng = mulberry32(20260580);
  const f = BALANCE.scrapMounds;
  const list = [];
  const minSpacing = 6.2;

  const isValidSpot = (x, z) => {
    if (Math.hypot(x - WORLD.hearthPos.x, z - WORLD.hearthPos.z) < 9.2) return false;
    if (findBlockingLandmark(x, z, 2.2) || isOnOutpostFloor(x, z, 1.5)) return false;
    for (let i = 0; i < list.length; i++) {
      if (Math.hypot(x - list[i].x, z - list[i].z) < minSpacing) return false;
    }
    return true;
  };

  const addZoneMounds = (zoneId, minR, maxR, count, nearGuaranteed = 0) => {
    const zoneTiers = FROZEN_TIERS.filter((t) => t.zone === zoneId);
    let placed = 0;
    let attempts = 0;

    // Zone 1 초반 1분 내 첫 발굴 유도를 위해 스폰 근처 10~24m에 5개 보장 배치
    while (placed < nearGuaranteed && attempts < 200) {
      attempts++;
      const ang = (placed / nearGuaranteed) * Math.PI * 2 + (rng() - 0.5) * 0.6;
      const dist = 10.5 + rng() * 13.0;
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist;
      if (!isValidSpot(x, z)) continue;
      const tier = zoneTiers[placed % zoneTiers.length];
      list.push({
        id: `scrap_z${zoneId}_${placed}`,
        index: list.length,
        zone: zoneId,
        tierId: tier.id,
        tierName: tier.name,
        tierIndex: tier.tierIndex,
        baseHits: tier.baseHits,
        x,
        z,
        yaw: rng() * Math.PI * 2,
      });
      placed++;
    }

    while (placed < count && attempts < count * 25) {
      attempts++;
      const ang = rng() * Math.PI * 2;
      const t = Math.sqrt(rng());
      const dist = minR + (maxR - minR) * t;
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist;
      if (!isValidSpot(x, z)) continue;
      const tier = zoneTiers[Math.floor(rng() * zoneTiers.length)];
      list.push({
        id: `scrap_z${zoneId}_${placed}`,
        index: list.length,
        zone: zoneId,
        tierId: tier.id,
        tierName: tier.name,
        tierIndex: tier.tierIndex,
        baseHits: tier.baseHits,
        x,
        z,
        yaw: rng() * Math.PI * 2,
      });
      placed++;
    }
  };

  addZoneMounds(1, 10, 78, f.spawnCountZ1, 5);
  addZoneMounds(2, 82, 215, f.spawnCountZ2, 0);
  addZoneMounds(3, 222, 405, f.spawnCountZ3, 0);

  return Object.freeze(list);
}

export const SCRAP_LAYOUT = generateScrapLayout();

export class ScrapMoundManager {
  constructor() {
    this.mounds = [];
    this._checkAccum = 0;
    this._activeCursor = 0;
    this.reset();
  }

  reset() {
    this.mounds = SCRAP_LAYOUT.map((def) => {
      const initD = getInitialSnowDepthAt(def.x, def.z);
      const y = getGroundElevation(def.x, def.z) + getTerrainSurfaceOffset(0, initD).lift;
      return {
        ...def,
        y,
        state: MOUND_STATES.SNOW_COVERED,
        meltRatio: 0,
        hitsTaken: 0,
        requiredHits: def.baseHits,
        beaconTimer: 0,
        popupTimer: 0,
        hitShakeTimer: 0,
        fractured: false, // 탐지 핀의 파동으로 금이 간 상태 (표시용)
      };
    });
    this._checkAccum = 0;
    this._activeCursor = 0;
  }

  getById(id) {
    for (let i = 0; i < this.mounds.length; i++) {
      if (this.mounds[i].id === id) return this.mounds[i];
    }
    return null;
  }

  getExcavatedCount() {
    let n = 0;
    for (let i = 0; i < this.mounds.length; i++) {
      if (this.mounds[i].state === MOUND_STATES.EXCAVATED) n++;
    }
    return n;
  }

  /** 이 더미를 캐는 데 필요한 타수 (발굴 도구 · 탐지 핀 균열 반영) */
  getRequiredHits(mound, sim) {
    return getScrapRequiredHits(mound.baseHits, sim.state.upgrades.excavationTool || 0, getPingerFractureHits(sim.getFractureLevelAt(mound.x, mound.z)));
  }

  getRemainingHits(mound, sim) {
    return Math.max(1, this.getRequiredHits(mound, sim) - mound.hitsTaken);
  }

  /** 시선 레이 기준 3.8m 이내 가장 가까운 EXPOSED 동결 고철 더미 탐색 */
  getExposedTarget(px, py, pz, dx, dy, dz, maxRange = BALANCE.scrapMounds.interactRangeM) {
    let best = null;
    let bestScore = Infinity;

    for (let i = 0; i < this.mounds.length; i++) {
      const m = this.mounds[i];
      if (m.state !== MOUND_STATES.EXPOSED) continue;

      const vx = m.x - px;
      const vy = (m.y + 0.35) - py;
      const vz = m.z - pz;
      const dist = Math.hypot(vx, vy, vz);
      if (dist > maxRange || dist < 0.25) continue;

      const proj = vx * dx + vy * dy + vz * dz;
      if (proj < 0) continue;

      const perpSq = dist * dist - proj * proj;
      if (perpSq > 1.15 * 1.15) continue;

      const score = dist + perpSq * 1.4;
      if (score < bestScore) {
        bestScore = score;
        best = m;
      }
    }
    return best;
  }

  /** 반경 내 미발견(SNOW_COVERED) 잔해 최대 6곳에 음파 비콘 활성화 */
  triggerRadarPing(ox, oz, radius, maxBeacons = BALANCE.scrapMounds.radarMaxBeacons, beaconSec = BALANCE.scrapMounds.radarBeaconDurationSec) {
    const r2 = radius * radius;
    const candidates = [];

    for (let i = 0; i < this.mounds.length; i++) {
      const m = this.mounds[i];
      if (m.state !== MOUND_STATES.SNOW_COVERED) continue;
      const d2 = (m.x - ox) * (m.x - ox) + (m.z - oz) * (m.z - oz);
      if (d2 <= r2) {
        candidates.push({ mound: m, d2 });
      }
    }

    candidates.sort((a, b) => a.d2 - b.d2);
    const chosen = candidates.slice(0, maxBeacons);
    for (let i = 0; i < chosen.length; i++) {
      chosen[i].mound.beaconTimer = Math.max(chosen[i].mound.beaconTimer, beaconSec);
    }
    return chosen.map((c) => c.mound);
  }

  /** 동결 고철 더미 타격 (자동 삽·곡괭이·드릴) */
  hitMound(moundId, sim) {
    const m = this.getById(moundId);
    if (!m || m.state !== MOUND_STATES.EXPOSED) return null;

    const toolLevel = sim.state.upgrades.excavationTool || 0;
    const reqHits = this.getRequiredHits(m, sim);
    m.requiredHits = reqHits;
    m.hitsTaken += 1;
    m.hitShakeTimer = 0.22;

    if (m.hitsTaken < reqHits) {
      const remaining = reqHits - m.hitsTaken;
      sim.events.push({
        type: 'scrap_hit',
        id: m.id,
        tierId: m.tierId,
        tierName: m.tierName,
        toolLevel,
        x: m.x,
        y: m.y + 0.35,
        z: m.z,
        hitsTaken: m.hitsTaken,
        requiredHits: reqHits,
        remaining,
      });
      return { excavated: false, remaining, mound: m };
    }

    // 마지막 타격 -> 발굴 완료!
    m.state = MOUND_STATES.EXCAVATED;
    m.popupTimer = 1.15;
    m.beaconTimer = 0;

    // 균열이 간 더미는 가끔 한 단계 좋은 부품이 나온다
    const lucky = Math.random() < getPingerTierUpChance(sim.getFractureLevelAt(m.x, m.z));
    const tier = FROZEN_TIERS[Math.min(FROZEN_TIERS.length - 1, m.tierIndex + (lucky ? 1 : 0))];
    const { chunk, carried } = sim._takeFrozenChunk({ ...m, tierId: tier.id, tierIndex: tier.tierIndex, zone: tier.zone });
    sim.state.stats.excavatedMounds = this.getExcavatedCount();

    sim.events.push({
      type: 'scrap_excavated',
      id: m.id,
      tierId: tier.id,
      tierIndex: tier.tierIndex,
      tierName: tier.name,
      toolLevel,
      zone: m.zone,
      carried,
      x: m.x,
      y: m.y + 0.6,
      z: m.z,
    });

    // 자석 수거기 곁에서 파내면 흙에 섞인 고철 가루가 함께 끌려 나온다
    const sweeper = sim.machines.getSweeperAt(m.x, m.z, sim.state.upgrades);
    if (sweeper) {
      const dust = getSweeperDust(tier.tierIndex, tier.zone, toolLevel, sim.state.upgrades.sweeper_compress || 0);
      sim.state.resources.scrap += dust;
      sim.state.stats.totalScrap += dust;
      sim.events.push({ type: 'scrap_dust', id: sweeper.id, scrap: dust, x: m.x, y: m.y + 0.4, z: m.z, tx: sweeper.x, ty: sweeper.y + 1, tz: sweeper.z });
    }

    return { excavated: true, chunk, carried, mound: m };
  }

  update(dt, sim) {
    const p = sim.state.player;

    // 비콘 및 발굴 연출 타이머 감소
    for (let i = 0; i < this.mounds.length; i++) {
      const m = this.mounds[i];
      if (m.beaconTimer > 0) m.beaconTimer = Math.max(0, m.beaconTimer - dt);
      if (m.hitShakeTimer > 0) m.hitShakeTimer = Math.max(0, m.hitShakeTimer - dt);
      if (m.popupTimer > 0) m.popupTimer = Math.max(0, m.popupTimer - dt);
    }

    // 매 0.16초마다 플레이어 반경 68m 내 고철 더미 적설 해빙 비율 점검 (프레임 분산)
    this._checkAccum += dt;
    if (this._checkAccum < 0.16) return;
    this._checkAccum = 0;

    const r = BALANCE.scrapMounds.sampleRadiusM;
    const exposeRatio = BALANCE.scrapMounds.exposeMeltRatio;

    for (let i = 0; i < this.mounds.length; i++) {
      const m = this.mounds[i];
      if (m.state === MOUND_STATES.EXPOSED) m.fractured = sim.getFractureLevelAt(m.x, m.z) > 0;
      if (m.state !== MOUND_STATES.SNOW_COVERED) continue;
      if (Math.hypot(m.x - p.x, m.z - p.z) > 68) continue;

      const meltRatio = sim.snowGrid.getLocalThawRatio(m.x, m.z, r);
      m.meltRatio = meltRatio;
      if (meltRatio >= exposeRatio) {
        m.state = MOUND_STATES.EXPOSED;
        m.beaconTimer = 0;
        const clearedArea = sim.snowGrid.clearRadius(m.x, m.z, 1.45);
        if (clearedArea > 0) sim._syncSnowStats();
        const initD = getInitialSnowDepthAt(m.x, m.z);
        m.y = getGroundElevation(m.x, m.z) + getTerrainSurfaceOffset(0, initD).lift;
        sim.events.push({
          type: 'scrap_exposed',
          id: m.id,
          tierName: m.tierName,
          x: m.x,
          y: m.y + 0.4,
          z: m.z,
        });
      }
    }
  }
}

// ── 6종 동결 부품 3D 모델 빌더 & 동적 뷰 ──────────────────────────────────

const ICE_SIZE = [0.27, 0.3, 0.31, 0.32, 0.34, 0.37];

/** 톱니바퀴: 원판 + 이빨 + 축 구멍 자리 */
function addGear(THREE, g, radius, teeth, mat, hubMat, pos, rot) {
  const gear = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.07, 18), mat);
  disc.rotation.x = Math.PI * 0.5;
  gear.add(disc);
  const toothGeom = new THREE.BoxGeometry(radius * 0.34, radius * 0.34, 0.07);
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * Math.PI * 2;
    const tooth = new THREE.Mesh(toothGeom, mat);
    tooth.position.set(Math.cos(a) * radius * 1.08, Math.sin(a) * radius * 1.08, 0);
    tooth.rotation.z = a;
    gear.add(tooth);
  }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.36, radius * 0.36, 0.12, 10), hubMat);
  hub.rotation.x = Math.PI * 0.5;
  gear.add(hub);
  gear.position.set(...pos);
  gear.rotation.set(...rot);
  g.add(gear);
}

function addPart(THREE, g, geom, mat, pos, rot = [0, 0, 0]) {
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.set(...pos);
  mesh.rotation.set(...rot);
  g.add(mesh);
  return mesh;
}

/** 얼음 덩어리 속에 갇혀 삐져나온 기계 부품 */
function buildFrozenChunkMesh(THREE, tierId, mats) {
  const { rust, copper, brass, iron, ice, frost, glow } = mats;
  const g = new THREE.Group();
  const tierIndex = Math.max(0, FROZEN_TIERS.findIndex((t) => t.id === tierId));
  if (tierId === 'frozen_bolts') {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const tilt = [0.5 * Math.sin(a), a, 0.6 * Math.cos(a)];
      const x = Math.cos(a) * 0.17;
      const z = Math.sin(a) * 0.17;
      addPart(THREE, g, new THREE.CylinderGeometry(0.032, 0.032, 0.3, 8), i % 2 ? rust : iron, [x, 0.25, z], tilt);
      addPart(THREE, g, new THREE.CylinderGeometry(0.068, 0.068, 0.05, 6), i % 2 ? iron : rust, [x * 1.1, 0.4, z * 1.1], tilt);
    }
  } else if (tierId === 'frozen_gear') {
    addGear(THREE, g, 0.22, 9, rust, iron, [-0.05, 0.3, 0.03], [0.25, 0.4, 0]);
    addGear(THREE, g, 0.13, 8, brass, iron, [0.22, 0.2, 0.1], [1.2, 0.2, 0.3]);
  } else if (tierId === 'frozen_pipe') {
    addPart(THREE, g, new THREE.CylinderGeometry(0.062, 0.062, 0.64, 12), copper, [0, 0.22, 0], [0, 0.3, Math.PI * 0.44]);
    addPart(THREE, g, new THREE.TorusGeometry(0.15, 0.058, 8, 12, Math.PI * 0.55), copper, [0.2, 0.33, 0.05], [0.2, -0.4, 0.2]);
    for (const x of [-0.27, 0.27]) addPart(THREE, g, new THREE.CylinderGeometry(0.1, 0.1, 0.05, 10), rust, [x, 0.22 + x * 0.19, 0], [0, 0.3, Math.PI * 0.44]);
  } else if (tierId === 'frozen_valve') {
    addPart(THREE, g, new THREE.CylinderGeometry(0.1, 0.13, 0.26, 10), brass, [0, 0.2, 0]);
    addPart(THREE, g, new THREE.CylinderGeometry(0.06, 0.06, 0.56, 10), copper, [0, 0.16, 0], [0, 0, Math.PI * 0.5]);
    addPart(THREE, g, new THREE.CylinderGeometry(0.025, 0.025, 0.2, 8), iron, [0, 0.4, 0]);
    addPart(THREE, g, new THREE.TorusGeometry(0.18, 0.03, 8, 20), rust, [0, 0.48, 0], [Math.PI * 0.5, 0, 0]);
    for (let i = 0; i < 2; i++) addPart(THREE, g, new THREE.BoxGeometry(0.34, 0.025, 0.03), rust, [0, 0.48, 0], [0, i * Math.PI * 0.5, 0]);
  } else if (tierId === 'frozen_coil') {
    addPart(THREE, g, new THREE.CylinderGeometry(0.09, 0.09, 0.54, 10), iron, [0, 0.3, 0], [0.15, 0, 0.3]);
    for (let i = 0; i < 6; i++) {
      const t = (i - 2.5) * 0.072;
      addPart(THREE, g, new THREE.TorusGeometry(0.15, 0.03, 8, 18), copper, [-t * 0.3, 0.3 + t * 0.95, t * 0.15], [Math.PI * 0.5 + 0.15, 0.3, 0]);
    }
    addPart(THREE, g, new THREE.SphereGeometry(0.07, 10, 8), glow, [-0.1, 0.6, 0.05]);
  } else {
    addPart(THREE, g, new THREE.SphereGeometry(0.19, 14, 10), glow, [0, 0.32, 0]);
    for (let i = 0; i < 3; i++) addPart(THREE, g, new THREE.TorusGeometry(0.235, 0.035, 8, 20), i === 1 ? iron : brass, [0, 0.32, 0], [i * 1.05, i * 0.7, 0]);
    for (const y of [0.06, 0.58]) addPart(THREE, g, new THREE.CylinderGeometry(0.1, 0.12, 0.07, 10), rust, [0, y, 0]);
  }

  // 부품을 감싼 반투명 얼음 + 군데군데 엉겨 붙은 서리
  const size = ICE_SIZE[tierIndex];
  const shell = addPart(THREE, g, new THREE.IcosahedronGeometry(size, 0), ice, [0, 0.26, 0], [0.3, 0.5, 0.1]);
  shell.name = 'ice';
  shell.scale.set(1.18, 0.98, 1.05);
  for (let i = 0; i < 3; i++) {
    const a = i * 2.1 + tierIndex;
    addPart(THREE, g, new THREE.OctahedronGeometry(size * 0.42, 0), frost, [Math.cos(a) * size * 0.85, 0.08 + i * 0.06, Math.sin(a) * size * 0.8], [a, i, 0.4]).name = 'frost';
  }
  return g;
}

/** 고철 더미와 바닥에 떨어진 덩어리가 같이 쓰는 모델 공장. 종류마다 한 번만 만들고 복제한다 */
export function createFrozenChunkFactory(THREE) {
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const mats = {
    rust: std({ name: 'rust', color: 0x7a3f22, roughness: 0.86, metalness: 0.45 }),
    copper: std({ color: 0xb8683a, roughness: 0.42, metalness: 0.78 }),
    brass: std({ color: 0xc2923f, roughness: 0.38, metalness: 0.8 }),
    iron: std({ color: 0x3c4148, roughness: 0.62, metalness: 0.7 }),
    glow: std({ color: 0x7c3a12, emissive: new THREE.Color(0xff7a1a), emissiveIntensity: 0.9, roughness: 0.5 }),
    ice: std({ color: 0x9fd4ee, roughness: 0.14, metalness: 0.05, transparent: true, opacity: 0.42, depthWrite: false, flatShading: true }),
    frost: std({ color: 0xdcecf7, roughness: 0.55, metalness: 0.0, flatShading: true }),
  };
  const protos = new Map(FROZEN_TIERS.map((t) => [t.id, buildFrozenChunkMesh(THREE, t.id, mats)]));
  return (tierId) => protos.get(tierId).clone();
}

const MOUND_CHUNK_SCALE = 1.9;   // 더미 속 부품은 손에 드는 크기보다 크게 보인다

/** 더미 둘레 땅에 번개 모양으로 갈라진 금 7줄 */
function createCrackGeometry(THREE) {
  const rng = mulberry32(7501);
  const pos = [];
  for (let i = 0; i < 7; i++) {
    let a = (i / 7) * Math.PI * 2 + rng() * 0.4;
    let x = Math.cos(a) * 0.55;
    let z = Math.sin(a) * 0.55;
    let w = 0.055;
    for (let s = 0; s < 4; s++) {
      a += (rng() - 0.5) * 1.1;
      const len = 0.2 + rng() * 0.16;
      const nx = x + Math.cos(a) * len;
      const nz = z + Math.sin(a) * len;
      const ox = -Math.sin(a);
      const oz = Math.cos(a);
      const w2 = w * 0.62;
      const q = [[x + ox * w, z + oz * w], [x - ox * w, z - oz * w], [nx + ox * w2, nz + oz * w2], [nx - ox * w2, nz - oz * w2]];
      for (const k of [0, 1, 2, 2, 1, 3]) pos.push(q[k][0], 0, q[k][1]);
      x = nx;
      z = nz;
      w = w2;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

export class ScrapMoundView {
  constructor(THREE, scene, sim) {
    this.THREE = THREE;
    this.scene = scene;
    this.sim = sim;
    this.entries = new Map();

    const dirtMat = new THREE.MeshStandardMaterial({
      color: 0x3b2c22,
      roughness: 0.94,
      metalness: 0.04,
    });
    const frostMat = new THREE.MeshStandardMaterial({
      color: 0xcfe4f2,
      roughness: 0.5,
      metalness: 0.0,
      flatShading: true,
    });
    this.createChunkMesh = createFrozenChunkFactory(THREE);
    const beaconMat = new THREE.MeshBasicMaterial({
      color: 0xffb347,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    // 탐지 핀 파동이 낸 달아오른 금 (모든 더미가 나눠 쓴다)
    this.crackMat = new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
    const crackGeom = createCrackGeometry(THREE);

    const moundGeom = new THREE.DodecahedronGeometry(0.72, 1);
    const rockGeom = new THREE.DodecahedronGeometry(0.26, 0);
    const beaconGeom = new THREE.CylinderGeometry(0.14, 0.42, 4.6, 10, 1, true);

    for (const m of sim.scrapMounds.mounds) {
      const root = new THREE.Group();
      root.visible = false;

      // 얼음 덩어리 밑동의 얼어붙은 흙 & 서리 조각
      const moundGroup = new THREE.Group();
      const mainMound = new THREE.Mesh(moundGeom, dirtMat);
      mainMound.scale.set(1.25, 0.3, 1.15);
      mainMound.position.y = 0.03;
      mainMound.castShadow = true;
      mainMound.receiveShadow = true;
      moundGroup.add(mainMound);

      for (let r = 0; r < 3; r++) {
        const ang = (r / 3) * Math.PI * 2 + m.yaw;
        const rk = new THREE.Mesh(rockGeom, frostMat);
        rk.position.set(Math.cos(ang) * 0.7, 0.08, Math.sin(ang) * 0.66);
        rk.rotation.set(r * 0.7, ang, r * 0.5);
        moundGroup.add(rk);
      }

      // 얼음에 싸인 동결 부품 (발굴 시 공중으로 솟구침)
      const specimen = this.createChunkMesh(m.tierId);
      specimen.position.y = 0.06;
      specimen.rotation.y = m.yaw;

      // 음파 탐지 호박색 빛기둥 비콘
      const beacon = new THREE.Mesh(beaconGeom, beaconMat);
      beacon.position.y = 2.3;
      beacon.visible = false;

      const cracks = new THREE.Mesh(crackGeom, this.crackMat);
      cracks.position.y = 0.05;
      cracks.rotation.y = m.yaw;
      cracks.visible = false;

      root.add(moundGroup, specimen, beacon, cracks);
      this.scene.add(root);
      this.entries.set(m.id, { root, moundGroup, specimen, beacon, cracks });
    }
  }

  update(dt, elapsedSec) {
    const p = this.sim.state.player;
    const maxDistSq = 95 * 95;
    const outlineRatio = BALANCE.scrapMounds.outlineMeltRatio;
    this.crackMat.opacity = 0.62 + 0.3 * Math.sin(elapsedSec * 4.3);

    for (const m of this.sim.scrapMounds.mounds) {
      const entry = this.entries.get(m.id);
      if (!entry) continue;

      const d2 = (m.x - p.x) * (m.x - p.x) + (m.z - p.z) * (m.z - p.z);
      if (d2 > maxDistSq) {
        entry.root.visible = false;
        continue;
      }

      const { root, moundGroup, specimen, beacon, cracks } = entry;
      cracks.visible = m.fractured && m.state === MOUND_STATES.EXPOSED;
      const showBeacon = m.beaconTimer > 0 && m.state === MOUND_STATES.SNOW_COVERED;

      if (m.state === MOUND_STATES.EXCAVATED) {
        if (m.popupTimer <= 0) {
          root.visible = false;
          continue;
        }
        root.visible = true;
        root.position.set(m.x, m.y, m.z);
        moundGroup.visible = false;
        beacon.visible = false;
        specimen.visible = true;
        const t = 1 - m.popupTimer / 1.15;
        specimen.position.y = 0.25 + Math.sin(t * Math.PI * 0.65) * 1.45;
        specimen.rotation.y = m.yaw + t * Math.PI * 5.0;
        const s = MOUND_CHUNK_SCALE * (1 - Math.max(0, (t - 0.65) / 0.35));
        specimen.scale.setScalar(Math.max(0.01, s));
        continue;
      }

      if (m.state === MOUND_STATES.SNOW_COVERED) {
        if (!showBeacon && m.meltRatio < outlineRatio) {
          root.visible = false;
          continue;
        }
        root.visible = true;
        const surfY = this.sim.getSnowSurfaceY(m.x, m.z);
        root.position.set(m.x, surfY - 0.22, m.z);
        moundGroup.visible = m.meltRatio >= outlineRatio;
        moundGroup.scale.setScalar(0.75);
        specimen.visible = false;
        beacon.visible = showBeacon;
        if (showBeacon) {
          beacon.rotation.y = elapsedSec * 2.2 + m.index;
          const pulse = 0.85 + 0.25 * Math.sin(elapsedSec * 7.5 + m.index);
          beacon.scale.set(pulse, 1, pulse);
        }
        continue;
      }

      // EXPOSED 상태: 흙 밑동 + 얼음에 싸인 동결 부품
      root.visible = true;
      const shakeX = m.hitShakeTimer > 0 ? Math.sin(elapsedSec * 55) * 0.045 : 0;
      const shakeZ = m.hitShakeTimer > 0 ? Math.cos(elapsedSec * 49) * 0.045 : 0;
      root.position.set(m.x + shakeX, m.y, m.z + shakeZ);
      beacon.visible = false;
      moundGroup.visible = true;
      specimen.visible = true;

      // 타격할 때마다 흙무덤 스케일 축소 (1.0 -> 0.72 -> 0.45)
      const prog = m.requiredHits > 0 ? Math.min(1, m.hitsTaken / m.requiredHits) : 0;
      const moundScale = 1.0 - prog * 0.55;
      moundGroup.scale.set(moundScale, Math.max(0.35, moundScale), moundScale);

      specimen.position.y = 0.06 + prog * 0.14;
      specimen.rotation.y = m.yaw;
      specimen.scale.setScalar(MOUND_CHUNK_SCALE * (1.0 - prog * 0.12));
    }
  }
}

/** 손이 꽉 차 바닥에 떨어뜨린 덩어리들 */
export class DroppedChunkView {
  constructor(scene, sim, createChunkMesh) {
    this.scene = scene;
    this.sim = sim;
    this.createChunkMesh = createChunkMesh;
    this.meshes = new Map();
  }

  update(elapsedSec) {
    const list = this.sim.state.droppedChunks;
    const p = this.sim.state.player;
    for (const [id, mesh] of this.meshes) {
      if (list.some((c) => c.id === id)) continue;
      this.scene.remove(mesh);
      this.meshes.delete(id);
    }
    for (const c of list) {
      let mesh = this.meshes.get(c.id);
      if (!mesh) {
        mesh = this.createChunkMesh(c.tierId);
        this.scene.add(mesh);
        this.meshes.set(c.id, mesh);
      }
      mesh.visible = Math.hypot(c.x - p.x, c.z - p.z) < 95;
      if (!mesh.visible) continue;
      mesh.position.set(c.x, this.sim.getSnowSurfaceY(c.x, c.z) + 0.03 + Math.sin(elapsedSec * 2 + c.x) * 0.02, c.z);
      mesh.rotation.y = elapsedSec * 0.4 + c.z;
    }
  }
}
