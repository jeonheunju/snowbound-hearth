/**
 * SNOWBOUND HEARTH — v58 Stratum Fossil Mound System (~190 Procedural Mounds + 6 Fossil Species + Sonar Beacons)
 *
 * - 3단계 상태 머신: SNOW_COVERED -> EXPOSED (주변 눈 75% 이상 해빙) -> EXCAVATED (자동 삽·곡괭이·드릴 타격으로 발굴)
 * - 6종 고대 화석 다중 파츠 3D 모델 (발톱/송곳니, 암모나이트, 거대 척추뼈, 매머드 상아, 거대 갈비뼈, 포식자 두개골)
 * - 플레이어 반경 95m 이내만 동적 가시화 컬링하여 60FPS 유지
 */

import {
  BALANCE,
  FOSSIL_TIERS,
  getFossilRequiredHits,
  getFossilReward,
  getInitialSnowDepthAt,
  getTerrainSurfaceOffset,
  getZoneAtPosition,
} from '../data/balance.js?v=72';
import { WORLD, getGroundElevation } from '../config.js?v=72';
import { findBlockingLandmark } from '../data/worldColliders.js?v=72';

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

function generateFossilLayout() {
  const rng = mulberry32(20260580);
  const f = BALANCE.fossils;
  const list = [];
  const minSpacing = 6.2;

  const isValidSpot = (x, z) => {
    if (Math.hypot(x - WORLD.hearthPos.x, z - WORLD.hearthPos.z) < 9.2) return false;
    if (findBlockingLandmark(x, z, 2.2)) return false;
    for (let i = 0; i < list.length; i++) {
      if (Math.hypot(x - list[i].x, z - list[i].z) < minSpacing) return false;
    }
    return true;
  };

  const addZoneMounds = (zoneId, minR, maxR, count, nearGuaranteed = 0) => {
    const zoneTiers = FOSSIL_TIERS.filter((t) => t.zone === zoneId);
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
        id: `fossil_z${zoneId}_${placed}`,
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
        id: `fossil_z${zoneId}_${placed}`,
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

export const FOSSIL_LAYOUT = generateFossilLayout();

export class FossilMoundManager {
  constructor() {
    this.mounds = [];
    this._checkAccum = 0;
    this._activeCursor = 0;
    this.reset();
  }

  reset() {
    this.mounds = FOSSIL_LAYOUT.map((def) => {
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

  getRemainingHits(mound, toolLevel = 0) {
    const req = getFossilRequiredHits(mound.baseHits, toolLevel);
    return Math.max(1, req - mound.hitsTaken);
  }

  /** 시선 레이 기준 3.8m 이내 가장 가까운 EXPOSED 화석 흙무덤 탐색 */
  getExposedTarget(px, py, pz, dx, dy, dz, maxRange = BALANCE.fossils.interactRangeM) {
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

  /** 반경 내 미발견(SNOW_COVERED) 화석 최대 6곳에 음파 비콘 활성화 */
  triggerRadarPing(ox, oz, radius, maxBeacons = BALANCE.fossils.radarMaxBeacons) {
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
    const dur = BALANCE.fossils.radarBeaconDurationSec;
    for (let i = 0; i < chosen.length; i++) {
      chosen[i].mound.beaconTimer = dur;
    }
    return chosen.map((c) => c.mound);
  }

  /** 화석 흙무덤 타격 (자동 삽·곡괭이·드릴) */
  hitMound(moundId, sim) {
    const m = this.getById(moundId);
    if (!m || m.state !== MOUND_STATES.EXPOSED) return null;

    const toolLevel = sim.state.upgrades.excavationTool || 0;
    const reqHits = getFossilRequiredHits(m.baseHits, toolLevel);
    m.requiredHits = reqHits;
    m.hitsTaken += 1;
    m.hitShakeTimer = 0.22;

    if (m.hitsTaken < reqHits) {
      const remaining = reqHits - m.hitsTaken;
      sim.events.push({
        type: 'fossil_hit',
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

    const fossilGain = getFossilReward(m.tierIndex, m.zone, toolLevel);
    const bonusCash = Math.round(BALANCE.fossils.bonusCashPerFossil * (1 + m.tierIndex * 0.45));
    sim._awardFossil(fossilGain, m.tierId, m.tierName, { x: m.x, y: m.y + 0.7, z: m.z });
    sim._awardCash(bonusCash, { x: m.x, y: m.y + 0.9, z: m.z });
    sim.state.stats.excavatedFossils = this.getExcavatedCount();

    sim.events.push({
      type: 'fossil_excavated',
      id: m.id,
      tierId: m.tierId,
      tierIndex: m.tierIndex,
      tierName: m.tierName,
      toolLevel,
      zone: m.zone,
      x: m.x,
      y: m.y + 0.6,
      z: m.z,
      fossilGain,
      bonusCash,
    });

    return { excavated: true, fossilGain, bonusCash, mound: m };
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

    // 매 0.16초마다 플레이어 반경 65m 내 화석 적설 해빙 비율 점검 (프레임 분산)
    this._checkAccum += dt;
    if (this._checkAccum < 0.16) return;
    this._checkAccum = 0;

    const r = BALANCE.fossils.sampleRadiusM;
    const exposeRatio = BALANCE.fossils.exposeMeltRatio;

    for (let i = 0; i < this.mounds.length; i++) {
      const m = this.mounds[i];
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
          type: 'fossil_exposed',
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

// ── 6종 고대 화석 다중 파츠 3D 모델 빌더 & 동적 뷰 ──────────────────────────

function buildFossilSpecimenMesh(THREE, tierId, boneMat, darkBoneMat) {
  const g = new THREE.Group();
  if (tierId === 'claw_tooth') {
    for (let i = 0; i < 3; i++) {
      const claw = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.34 - i * 0.04, 7), boneMat);
      claw.position.set((i - 1) * 0.13, 0.16, 0);
      claw.rotation.set(0.32, 0, (i - 1) * -0.22);
      g.add(claw);
    }
  } else if (tierId === 'ammonite') {
    const spiral = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.068, 8, 18, Math.PI * 1.75), boneMat);
    spiral.rotation.x = Math.PI * 0.38;
    spiral.position.y = 0.22;
    const inner = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.042, 6, 12), darkBoneMat);
    inner.rotation.x = Math.PI * 0.38;
    inner.position.y = 0.22;
    g.add(spiral, inner);
  } else if (tierId === 'vertebrae') {
    for (let i = 0; i < 4; i++) {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.08, 8), boneMat);
      disc.rotation.z = Math.PI * 0.5;
      disc.position.set((i - 1.5) * 0.11, 0.18 + Math.sin(i * 0.8) * 0.03, 0);
      const spine = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.15, 0.03), darkBoneMat);
      spine.position.set(disc.position.x, disc.position.y + 0.09, 0);
      g.add(disc, spine);
    }
  } else if (tierId === 'mammoth_tusk') {
    for (const side of [-1, 1]) {
      const tusk = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.045, 7, 14, Math.PI * 0.95), boneMat);
      tusk.position.set(side * 0.12, 0.2, 0);
      tusk.rotation.set(0.2, side * 0.35, side * 0.5);
      g.add(tusk);
    }
  } else if (tierId === 'giant_ribs') {
    const spine = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.07, 0.07), darkBoneMat);
    spine.position.y = 0.26;
    g.add(spine);
    for (let i = 0; i < 4; i++) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.028, 6, 12, Math.PI), boneMat);
      rib.position.set((i - 1.5) * 0.12, 0.2, 0);
      rib.rotation.y = Math.PI * 0.5;
      g.add(rib);
    }
  } else {
    // apex_skull
    const cranium = new THREE.Mesh(new THREE.DodecahedronGeometry(0.19, 0), boneMat);
    cranium.scale.set(1.0, 0.82, 1.35);
    cranium.position.set(0, 0.24, -0.04);
    const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.28), darkBoneMat);
    jaw.position.set(0, 0.14, 0.11);
    const hornL = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.2, 6), boneMat);
    hornL.position.set(-0.12, 0.34, -0.1);
    hornL.rotation.set(-0.4, 0, 0.35);
    const hornR = hornL.clone();
    hornR.position.x = 0.12;
    hornR.rotation.z = -0.35;
    g.add(cranium, jaw, hornL, hornR);
  }
  return g;
}

export class FossilMoundView {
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
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x565a60,
      roughness: 0.88,
      metalness: 0.08,
    });
    const boneMat = new THREE.MeshStandardMaterial({
      color: 0xede2cb,
      emissive: new THREE.Color(0x3a2c16),
      emissiveIntensity: 0.22,
      roughness: 0.56,
      metalness: 0.06,
    });
    const darkBoneMat = new THREE.MeshStandardMaterial({
      color: 0xcabaa0,
      roughness: 0.65,
      metalness: 0.06,
    });
    const beaconMat = new THREE.MeshBasicMaterial({
      color: 0xffb347,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const moundGeom = new THREE.DodecahedronGeometry(0.72, 1);
    const rockGeom = new THREE.DodecahedronGeometry(0.26, 0);
    const beaconGeom = new THREE.CylinderGeometry(0.14, 0.42, 4.6, 10, 1, true);

    for (const m of sim.fossils.mounds) {
      const root = new THREE.Group();
      root.visible = false;

      // 굳은 흙무덤 & 암석 덩어리
      const moundGroup = new THREE.Group();
      const mainMound = new THREE.Mesh(moundGeom, dirtMat);
      mainMound.scale.set(1.15, 0.58, 1.05);
      mainMound.position.y = 0.14;
      mainMound.castShadow = true;
      mainMound.receiveShadow = true;
      moundGroup.add(mainMound);

      for (let r = 0; r < 3; r++) {
        const ang = (r / 3) * Math.PI * 2 + m.yaw;
        const rk = new THREE.Mesh(rockGeom, rockMat);
        rk.position.set(Math.cos(ang) * 0.46, 0.12, Math.sin(ang) * 0.46);
        rk.rotation.set(r * 0.7, ang, r * 0.5);
        moundGroup.add(rk);
      }

      // 흙무덤 사이로 삐져나온 화석 표본 (발굴 시 공중으로 솟구침)
      const specimen = buildFossilSpecimenMesh(THREE, m.tierId, boneMat, darkBoneMat);
      specimen.position.y = 0.16;
      specimen.rotation.y = m.yaw;

      // 음파 탐지 호박색 빛기둥 비콘
      const beacon = new THREE.Mesh(beaconGeom, beaconMat);
      beacon.position.y = 2.3;
      beacon.visible = false;

      root.add(moundGroup, specimen, beacon);
      this.scene.add(root);
      this.entries.set(m.id, { root, moundGroup, specimen, beacon });
    }
  }

  update(dt, elapsedSec) {
    const p = this.sim.state.player;
    const maxDistSq = 95 * 95;
    const outlineRatio = BALANCE.fossils.outlineMeltRatio;

    for (const m of this.sim.fossils.mounds) {
      const entry = this.entries.get(m.id);
      if (!entry) continue;

      const d2 = (m.x - p.x) * (m.x - p.x) + (m.z - p.z) * (m.z - p.z);
      if (d2 > maxDistSq) {
        entry.root.visible = false;
        continue;
      }

      const { root, moundGroup, specimen, beacon } = entry;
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
        const s = 1.25 * (1 - Math.max(0, (t - 0.65) / 0.35));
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

      // EXPOSED 상태: 흙무덤 + 삐져나온 화석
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

      specimen.position.y = 0.16 + prog * 0.12;
      specimen.rotation.y = m.yaw;
      specimen.scale.setScalar(1.0 + prog * 0.15);
    }
  }
}
