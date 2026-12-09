/**
 * SNOWBOUND HEARTH v2 — First-Person WASD Core State, Physics, Entities & SnowGrid
 * Reference: docs/04_ARCHITECTURE_AND_QA_SPEC.md, docs/02_BALANCE_AND_FORMULAS.md
 */

import {
  BALANCE,
  SNOW_SHALLOW_DEPTH,
  SNOW_BARRIER_DEPTH,
  getWalkSpeed,
  getSprintMultiplier,
  getTrunkCarrySpeedFactor,
  getSnowSpeedMultiplier,
  getMaxCarryTrunks,
  getMaxCarryFirewood,
  getPickupRadius,
  getTreeSpeciesSpec,
  getTreeRareDrop,
  getKindlingModifiers,
  getTrunkCutMotion,
  getTreeMaxHp,
  getRoundsPerTrunk,
  getTrunkMaxHp,
  getTrunkCuts,
  getFellingNotchY,
  getTreeNotchY,
  getTreeHardness,
  getAxeStickChance,
  getAxeStickReleaseSec,
  isTreeCreaking,
  TRUNK_LENGTH,
  getRoundMaxHp,
  getStumpMaxHp,
  getStumpBonusDrop,
  getSafeWoodLaunchAngle,
  getSplitPieces,
  getEffectiveSplitPieces,
  getAxeSwingProfile,
  getScrapVeinAmount,
  getTrunkDropSlot,
  getRoundDropSlot,
  getFellingSwingProfile,
  getDominoImpactDamage,
  getAxePower,
  getChargeProgress,
  getChargeGrade,
  getPerfectComboMult,
  getBlockStrikePieces,
  getBlockStrikeDamage,
  getBlockRhythm,
  isManualSplitForced,
  getFuelPerPiece,
  getResinDrop,
  getHearthStageSpec,
  getTotalHeatRadius,
  getSnowMeltRateAtDistance,
  getBellowsMeltMultiplier,
  getCombustionModifiers,
  getHearthHeat,
  getLogBurnSec,
  getLogIgniteSec,
  getOxygenDevice,
  getPinePopIntervalSec,
  getPinePopWaveGain,
  getMaterialCounts,
  getSmolderingLogs,
  getTargetHeat,
  stepCurrentHeat,
  getMergedRiseSec,
  getBellowsPullRatio,
  isFireRising,
  getWoodTraits,
  getFuelBurnRate,
  getOverdriveGainPerPiece,
  getBeaconRadius,
  getAutoWedgePeriod,
  getRelicModifiers,
  getSmeltRecipe,
  getInitialSnowDepthAt,
} from './data/balance.js?v=48';
import { UPGRADES, HEARTH_REBUILDS, RELICS, getUpgradeCost, getUpgradeLevel, isUpgradeLocked } from './data/upgrades.js?v=48';
import { PLAYER, WORLD, getGroundElevation } from './config.js?v=48';
import { createBeaverState, normalizeBeaverState, migrateBeaverSave, migrateBeaverSaveV5, syncBeaverCount, updateBeavers, getBeaverInteraction, interactBeaver } from './beavers.js?v=48';

const SAVE_KEY = 'snowbound_hearth_save_v2';
const SAVE_BACKUP_KEY = 'snowbound_hearth_save_v2_bak';
const CURRENT_SAVE_VERSION = 5;

/** 들고 있던 장작을 수종별로 번갈아 섞음 (수종 안에서는 원래 순서 유지) */
function mixFirewoodBySpecies(pieces) {
  const groups = new Map();
  for (const piece of pieces) {
    const key = piece.species || 'pine';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(piece);
  }
  const mixed = [];
  for (let i = 0; mixed.length < pieces.length; i++) {
    for (const group of groups.values()) if (i < group.length) mixed.push(group[i]);
  }
  return mixed;
}

const SAVE_MIGRATIONS = Object.freeze({
  1: (payload) => {
    const fresh = createInitialState();
    const s = payload.state || {};
    const migratedPlayer = {
      ...fresh.player,
      ...(s.player || {}),
      pendingSwing: null,
      targetInfo: null,
      flameAxeFeverTimer: Number(s.player?.flameAxeFeverTimer) || 0,
    };
    const migratedHearth = {
      ...fresh.hearth,
      ...(s.hearth || {}),
      fireboxDoorTimer: Number(s.hearth?.fireboxDoorTimer) || 0,
      fireboxWasOpen: Boolean(s.hearth?.fireboxWasOpen),
    };
    const trunks = Array.isArray(s.entities?.trunks)
      ? s.entities.trunks.map((tk) => {
          const copy = { ...tk };
          delete copy.onBlock;
          return copy;
        })
      : [];
    return {
      ...payload,
      saveVersion: 2,
      state: {
        ...fresh,
        ...s,
        player: migratedPlayer,
        hearth: migratedHearth,
        entities: {
          ...fresh.entities,
          ...(s.entities || {}),
          trunks,
          mineralShards: Array.isArray(s.entities?.mineralShards) ? s.entities.mineralShards : [],
        },
        blockWork: { ...fresh.blockWork },
      },
    };
  },
  2: (payload) => {
    const s = payload.state || {};
    const unlockedZone = s.world?.unlockedZone || 1;
    const templateTrees = createInitialEntities(unlockedZone).trees;
    const fallbackPool = ['pine', 'birch', 'oak', 'deadwood'];
    const trees = Array.isArray(s.entities?.trees)
      ? s.entities.trees.map((tree, idx) => {
          const matched = templateTrees.find((tpl) => Math.hypot(tpl.x - tree.x, tpl.z - tree.z) <= 0.6);
          const species = matched
            ? matched.species
            : (tree.isGoldenGiant ? 'pine' : fallbackPool[idx % fallbackPool.length]);
          const maxStumpHp = getStumpMaxHp(tree.tier, Boolean(tree.isGoldenGiant), species);
          const copy = {
            ...tree,
            species,
            maxStumpHp: tree.maxStumpHp ?? maxStumpHp,
            stumpHp: tree.stumpHp ?? (tree.state === 'cleared' ? 0 : maxStumpHp),
          };
          if (copy.state === 'standing' && copy.hp >= copy.maxHp) {
            const newMaxHp = getTreeMaxHp(copy.tier, Boolean(copy.isGoldenGiant), unlockedZone, species);
            copy.maxHp = newMaxHp;
            copy.hp = newMaxHp;
          }
          return copy;
        })
      : templateTrees;
    return {
      ...payload,
      saveVersion: 3,
      state: {
        ...s,
        entities: {
          ...(s.entities || {}),
          trees,
        },
      },
    };
  },
  // v4: 비버 일꾼단 상태 추가 (기존 진행은 그대로)
  3: (payload) => ({
    ...payload,
    saveVersion: 4,
    state: migrateBeaverSave(payload.state || {}),
  }),
  // v5: 비버 최대 3마리(넘친 동료 영입 Lv은 값 환불) · 운반 폐지(지고 있던 원목은 내려놓음)
  4: (payload) => ({
    ...payload,
    saveVersion: 5,
    state: migrateBeaverSaveV5(payload.state || {}, (lv) => getUpgradeCost(UPGRADES.find((u) => u.id === 'beaver_crew'), lv)),
  }),
});

export function createInitialState() {
  return {
    version: '0.2.0-fps',
    elapsedSec: 0,
    resources: {
      firewood: 0,
      resin: 0,
      scrap: 0,
      steel: 0,
    },
    rareItems: Object.fromEntries(Object.keys(BALANCE.rareItems).map((id) => [id, 0])),

    // 1인칭 플레이어 상태
    player: {
      x: PLAYER.spawnX,
      y: 0,
      z: PLAYER.spawnZ,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: PLAYER.spawnYaw,
      pitch: PLAYER.spawnPitch,
      onGround: true,
      carryTrunks: [],       // [{ tier }]
      carryRounds: [],       // [{ tier, isGoldenGiant, hp, maxHp, grainAngle }]
      carryFirewood: [],     // [{ tier, fuel, isCrit, isGolden }]
      swingCooldown: 0,
      pendingSwing: null,    // { timer, duration, mode, targetKind, targetId, yaw }
      axeStuck: null,        // 벌목 중 도끼 박힘 { treeId, elapsed, releaseSec, tugs, idle }
      stickCooldownHits: 0,
      viewmodelState: 'axe', // 'axe' | 'carry_log' | 'carry_wood'
      flameAxeFeverTimer: 0,
      targetInfo: null,      // 크로스헤어가 조준 중인 대상 정보
      snowBlockedTimer: 0,
      walkCycleDist: 0,
    },

    // 열원 5단계 상태
    hearth: {
      stage: 1,
      currentFuel: BALANCE.hearth.startFuel,
      currentHeat: BALANCE.hearth.startFuel / BALANCE.hearthStages[1].maxFuel, // 실제 화력 0~1
      targetHeat: BALANCE.hearth.startFuel / BALANCE.hearthStages[1].maxFuel,     // 넣은 장작으로 도달할 예고 화력 0~1 (= 연료 비율)
      residualDecaySec: 0,   // 연료가 0이 된 뒤 흐른 초 (잔열 감쇠)
      heatRiseTimer: 0,      // currentHeat가 targetHeat에 닿을 때까지 남은 초
      overdriveGauge: 0,
      heatWaveTimer: 0,
      heatWaveDirAngle: -Math.PI * 0.5,
      stokePulseTimer: 0,
      fireboxDoorTimer: 0,
      fireboxWasOpen: false,
      bellowsPumps: 0,
      bellowsTimer: 0,
      bellowsCooldown: 0,
      bellowsAnimTimer: 0,
      bellowsHoldTimer: 0,
      bellowsQueued: false,
      igniteTimer: 0,        // 자작나무 껍질 점화 부스트
      tinderTimer: 0,        // 마른 불쏘시개 연소 효율 부스트
      logs: [],              // 화구 속 장작 { id, species, ignite, igniteSec, burn, age }, 배열 순서 = 적재 슬롯
      speciesQueue: [],      // 자리가 나면 올라갈 장작의 수종
      pinePopCharge: 0,
      resinSurgeTimer: 0,
      oakAfterglowTimer: 0,
      yardStonesCollected: 0,
      radiusClearedRatio: 0,
      beacons: [],
    },

    // 모탕 스탠딩 작업 모드 (홀드 게이지 강타)
    blockWork: {
      active: false,
      yaw: 0,                // 진입할 때 모탕을 바라본 방향 (카메라·도끼·조각이 모두 이 방향 기준)
      lookYaw: 0,            // 마우스 시선 이동 (±6도)
      lookPitch: 0,
      held: false,           // 좌클릭을 누르고 있는지
      charge: null,          // { t, p, overSec }
      tapBufferSec: 0,
      combo: 0,
      refillTimer: 0,
      refillFrom: null,      // 다음 토막이 날아오르기 시작한 위치
      exitTimer: 0,          // 마지막 토막 분할 후 시점 유지 시간
      pendingStrike: null,   // { grade, p, timer }
    },

    // 월드 실물 엔티티
    entities: {
      trees: [],         // { id, x, z, tier, isGoldenGiant, hp, maxHp, state: 'standing'|'falling'|'stump', fallProgress, fallDir, regrowTimer, hitFlash, hitDir }
      trunks: [],        // { id, x, z, rotY, tier, isGoldenGiant, roundsLeft, length, cutDamage[], cutHits[], maxHp }
      rounds: [],        // { id, x, z, tier, isGoldenGiant, hp, maxHp, grainAngle, onBlock }
      woodPieces: [],    // { id, x, y, z, vx, vy, vz, rotX, rotY, rotZ, pieceCount, tier, fuel, isCrit, isGolden, age, state: 'ground'|'tossed', tossStart, tossT }
      mineralShards: [], // { id, propType: 'stone'|'scrap'|'rare', itemId, x, y, z, vx, vy, vz, rotX, rotY, amount, age, state: 'ground'|'pulling', pullT, pullStartX, pullStartY, pullStartZ }
      props: [],         // { id, type: 'stone'|'scrap'|'canister'|'crate', x, z, hp, maxHp, amount, revealDepth, revealed, collected, hitFlash }
    },

    world: {
      unlockedZone: 1,
      thawRatio: 0,
      remainingSnowAreaM2: 0,
      totalSnowAreaM2: 0,
      gateIceRatio: 1.0,
      escaped: false,
      blizzardTimer: 240,
      blizzardActive: false,
      dozerTargetZone: 3,
    },

    upgrades: {
      axe_power: 0,
      split_tier: 0,
      haul_capacity: 0,
      boot_speed: 0,
      charge_mastery: 0,
      heat_output: 0,
      heat_radius: 0,
      overdrive_charge: 0,
      beacon_cap: 0,
      tree_regrow: 0,
      auto_wedge: 0,
      auto_cart: 0,
      dozer_power: 0,
    },

    relics: [],
    pendingRelicChoices: [],
    automation: {
      wedgeTimer: 0,
      cartTimer: 0,
      ...BALANCE.chop.blockWork.unlocks,
    },
    stats: {
      totalFirewoodEarned: 0,
      totalLogsSplit: 0,
      totalTreesFelled: 0,
      totalCrits: 0,
      totalSteelSmelted: 0,
      cratesOpened: 0,
      foundMaterials: [], // 한 번이라도 얻은 재료 (HUD 칸은 얻은 뒤부터 표시)
    },
    beavers: createBeaverState(),
    prototypeSplitOverride: null,
  };
}

/**
 * 96 x 96 SnowGrid 런타임 모델
 */
export class SnowGridModel {
  constructor() {
    this.cols = WORLD.gridSegments + 1;
    this.rows = WORLD.gridSegments + 1;
    this.count = this.cols * this.rows;
    this.halfSize = WORLD.fieldSize * 0.5;
    this.cellSize = WORLD.fieldSize / WORLD.gridSegments;
    this.cellAreaM2 = this.cellSize * this.cellSize;

    this.depth = new Float32Array(this.count);
    this.initialDepth = new Float32Array(this.count);
    this.worldX = new Float32Array(this.count);
    this.worldZ = new Float32Array(this.count);
    this.dirtyIndices = [];
    this.playableIndices = [];
    this.anyDirty = true;

    this.reset();
  }

  reset() {
    this.playableIndices = [];
    let idx = 0;
    for (let r = 0; r < this.rows; r++) {
      const z = -this.halfSize + r * this.cellSize;
      for (let c = 0; c < this.cols; c++) {
        const x = -this.halfSize + c * this.cellSize;
        this.worldX[idx] = x;
        this.worldZ[idx] = z;
        const d0 = getInitialSnowDepthAt(x, z, WORLD.hearthPos.x, WORLD.hearthPos.z);
        this.initialDepth[idx] = d0;
        this.depth[idx] = d0;

        const distHearth = Math.hypot(x - WORLD.hearthPos.x, z - WORLD.hearthPos.z);
        if (distHearth <= 38.0) {
          this.playableIndices.push(idx);
        }
        idx++;
      }
    }
    this.anyDirty = true;
  }

  /**
   * 4점 바이리니어 보간 적설 깊이 조회 (물리 이동 및 발소리 판정용)
   */
  getDepthAtWorld(x, z) {
    const fx = (x + this.halfSize) / this.cellSize;
    const fz = (z + this.halfSize) / this.cellSize;
    const c0 = Math.max(0, Math.min(this.cols - 2, Math.floor(fx)));
    const r0 = Math.max(0, Math.min(this.rows - 2, Math.floor(fz)));
    const tx = Math.max(0, Math.min(1, fx - c0));
    const tz = Math.max(0, Math.min(1, fz - r0));

    const d00 = this.depth[r0 * this.cols + c0];
    const d10 = this.depth[r0 * this.cols + (c0 + 1)];
    const d01 = this.depth[(r0 + 1) * this.cols + c0];
    const d11 = this.depth[(r0 + 1) * this.cols + (c0 + 1)];

    const dx0 = d00 + (d10 - d00) * tx;
    const dx1 = d01 + (d11 - d01) * tx;
    return dx0 + (dx1 - dx0) * tz;
  }

  /**
   * 해빙 경계 눈벽을 부드럽게 둥글리기 위한 1-pass 3x3 가중 평균 스무딩 깊이 조회
   */
  getSmoothedDepthAtIndex(idx) {
    const c = idx % this.cols;
    const r = Math.floor(idx / this.cols);
    const maxC = this.cols - 1;
    const maxR = this.rows - 1;

    const at = (rr, cc) => {
      const cr = rr < 0 ? 0 : (rr > maxR ? maxR : rr);
      const ccClamped = cc < 0 ? 0 : (cc > maxC ? maxC : cc);
      return this.depth[cr * this.cols + ccClamped];
    };

    const center = this.depth[idx];
    const cardinal = at(r - 1, c) + at(r + 1, c) + at(r, c - 1) + at(r, c + 1);
    const diag = at(r - 1, c - 1) + at(r - 1, c + 1) + at(r + 1, c - 1) + at(r + 1, c + 1);
    return center * 0.44 + cardinal * 0.1 + diag * 0.04;
  }

  /** 열원에서 angle 방향으로 나가며 처음 만나는 '녹고 있는' 눈 (없으면 null) */
  findMeltEdge(centerX, centerZ, radius, angle) {
    const { minDepth, maxDepthRatio } = BALANCE.heatFx.steam;
    const dirX = Math.cos(angle);
    const dirZ = Math.sin(angle);
    for (let d = this.cellSize; d < radius; d += this.cellSize * 0.5) {
      const x = centerX + dirX * d;
      const z = centerZ + dirZ * d;
      const c = Math.round((x + this.halfSize) / this.cellSize);
      const r = Math.round((z + this.halfSize) / this.cellSize);
      if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return null;
      const idx = r * this.cols + c;
      const depth = this.depth[idx];
      if (depth > minDepth && depth < this.initialDepth[idx] * maxDepthRatio) return { x, z, depth };
    }
    return null;
  }

  /** (x, z)에서 가장 가까운 해빙 경계까지의 거리. 열원에서 본 그 방향 주변만 살핌 */
  getMeltEdgeDistance(x, z, centerX, centerZ, radius) {
    const base = Math.atan2(z - centerZ, x - centerX);
    let best = Infinity;
    for (const offset of [-0.35, 0, 0.35]) {
      const edge = this.findMeltEdge(centerX, centerZ, radius, base + offset);
      if (edge) best = Math.min(best, Math.hypot(edge.x - x, edge.z - z));
    }
    return best;
  }

  applyHeatMelt(dt, centerX, centerZ, pTotal, rTotal, waveMult = 1.0, waveDirAngle = null, bellowsMult = 1.0) {
    if (rTotal <= 0 || dt <= 0) return 0;

    const minC = Math.max(0, Math.floor((centerX - rTotal + this.halfSize) / this.cellSize));
    const maxC = Math.min(this.cols - 1, Math.ceil((centerX + rTotal + this.halfSize) / this.cellSize));
    const minR = Math.max(0, Math.floor((centerZ - rTotal + this.halfSize) / this.cellSize));
    const maxR = Math.min(this.rows - 1, Math.ceil((centerZ + rTotal + this.halfSize) / this.cellSize));

    let meltedVolume = 0;

    for (let r = minR; r <= maxR; r++) {
      const rowOffset = r * this.cols;
      for (let c = minC; c <= maxC; c++) {
        const idx = rowOffset + c;
        const cur = this.depth[idx];
        if (cur <= 0) continue;

        const dx = this.worldX[idx] - centerX;
        const dz = this.worldZ[idx] - centerZ;
        const dist = Math.hypot(dx, dz);
        if (dist >= rTotal) continue;

        let directionalBoost = 1.0;
        if (waveDirAngle !== null && dist > 0.8) {
          const cellAngle = Math.atan2(dz, dx);
          const diff = Math.abs(Math.atan2(Math.sin(cellAngle - waveDirAngle), Math.cos(cellAngle - waveDirAngle)));
          directionalBoost = diff <= 0.85 ? 1.55 : 0.85;
        }

        const rate = getSnowMeltRateAtDistance(dist, pTotal, rTotal, waveMult * directionalBoost, 1.0, bellowsMult);
        if (rate <= 0) continue;

        const delta = Math.min(cur, rate * dt);
        if (delta > 0.00001) {
          this.depth[idx] = cur - delta;
          meltedVolume += delta;
          this.dirtyIndices.push(idx);
        }
      }
    }

    if (meltedVolume > 0) {
      this.anyDirty = true;
    }
    return meltedVolume;
  }

  applyDirectionalPulse(originX, originZ, dirAngle, maxDist, strength) {
    const steps = 8;
    for (let i = 1; i <= steps; i++) {
      const dist = (maxDist * i) / steps;
      const px = originX + Math.cos(dirAngle) * dist;
      const pz = originZ + Math.sin(dirAngle) * dist;
      const coneRadius = 1.9 + i * 0.45;
      this.applyHeatMelt(1.0, px, pz, strength, coneRadius, 1.0, null);
    }
  }

  applyExplosionBlast(cx, cz, radius = 6.0, strength = 24.0) {
    this.applyHeatMelt(1.0, cx, cz, strength, radius, 1.0, null);
  }

  getThawRatio() {
    if (!this.playableIndices || this.playableIndices.length === 0) return 0;
    let thawedSum = 0;
    for (let k = 0; k < this.playableIndices.length; k++) {
      const idx = this.playableIndices[k];
      const initD = this.initialDepth[idx];
      if (initD <= 0.001) {
        thawedSum += 1;
      } else {
        thawedSum += 1 - Math.min(1, this.depth[idx] / initD);
      }
    }
    return Math.min(1, Math.max(0, thawedSum / this.playableIndices.length));
  }

  /**
   * 전체 설원 면적(m2) 대비 남아있는 눈 면적(m2) 계산
   */
  getSnowAreaStats() {
    if (!this.playableIndices || this.playableIndices.length === 0) {
      return { remainingAreaM2: 0, totalAreaM2: 0 };
    }
    const totalAreaM2 = this.playableIndices.length * this.cellAreaM2;
    let remainingSum = 0;
    for (let k = 0; k < this.playableIndices.length; k++) {
      const idx = this.playableIndices[k];
      const initD = this.initialDepth[idx];
      if (initD > 0.001) {
        remainingSum += Math.min(1, this.depth[idx] / initD);
      }
    }
    return {
      remainingAreaM2: remainingSum * this.cellAreaM2,
      totalAreaM2,
    };
  }

  /**
   * 특정 반경 내 눈 해빙 완료율 (0..1) — 해빙 정체 감지용
   */
  getRadiusClearedRatio(centerX, centerZ, radius) {
    if (radius <= 0) return 0;
    const minC = Math.max(0, Math.floor((centerX - radius + this.halfSize) / this.cellSize));
    const maxC = Math.min(this.cols - 1, Math.ceil((centerX + radius + this.halfSize) / this.cellSize));
    const minR = Math.max(0, Math.floor((centerZ - radius + this.halfSize) / this.cellSize));
    const maxR = Math.min(this.rows - 1, Math.ceil((centerZ + radius + this.halfSize) / this.cellSize));

    let initSum = 0;
    let curSum = 0;
    for (let r = minR; r <= maxR; r++) {
      const rowOffset = r * this.cols;
      for (let c = minC; c <= maxC; c++) {
        const idx = rowOffset + c;
        const dist = Math.hypot(this.worldX[idx] - centerX, this.worldZ[idx] - centerZ);
        if (dist > radius) continue;
        initSum += this.initialDepth[idx];
        curSum += this.depth[idx];
      }
    }
    if (initSum <= 0.05) return 1.0;
    return Math.min(1, Math.max(0, 1 - curSum / initSum));
  }
}

/**
 * 레이-구 교차 거리 반환 (미교차 시 Infinity)
 */
function raySphereHit(ox, oy, oz, dx, dy, dz, sx, sy, sz, radius, maxRange) {
  const lx = ox - sx;
  const ly = oy - sy;
  const lz = oz - sz;
  const b = lx * dx + ly * dy + lz * dz;
  const c = lx * lx + ly * ly + lz * lz - radius * radius;
  if (c <= 0) return 0.1; // 이미 반경 내부
  if (b > 0) return Infinity;
  const disc = b * b - c;
  if (disc < 0) return Infinity;
  const t = -b - Math.sqrt(disc);
  return t >= 0 && t <= maxRange ? t : Infinity;
}

/**
 * 레이-원통(수직 기둥) 근사 교차 검사
 */
function rayVerticalCylinderHit(ox, oy, oz, dx, dy, dz, cx, baseY, cz, radius, height, maxRange) {
  let bestT = Infinity;
  const samples = 4;
  for (let i = 0; i < samples; i++) {
    const sy = baseY + (height * (i + 0.4)) / samples;
    const t = raySphereHit(ox, oy, oz, dx, dy, dz, cx, sy, cz, radius, maxRange);
    if (t < bestT) bestT = t;
  }
  return bestT;
}

function isSafeTreeSpawnPosition(x, z) {
  const distFromHearth = Math.hypot(x - WORLD.hearthPos.x, z - WORLD.hearthPos.z);
  if (distFromHearth < WORLD.yardSafeRadius) return false;

  const minClear = WORLD.minFacilityClearance || 3.5;
  if (distFromHearth < minClear) return false;
  if (Math.hypot(x - WORLD.blockPos.x, z - WORLD.blockPos.z) < minClear) return false;
  if (Math.hypot(x - WORLD.anvilPos.x, z - WORLD.anvilPos.z) < minClear) return false;
  if (Math.hypot(x - WORLD.cabinPos.x, z - WORLD.cabinPos.z) < minClear) return false;
  return true;
}

function createInitialEntities(unlockedZone = 1) {
  let nextId = 1;

  // Zone 1 ~ Zone 4 일반 4종(pine / birch / oak / deadwood) + 희귀 2종(charred / ironwood) 배치:
  // - 앞마당 안전 반경(R = 9.5m) 밖 및 주요 시설(열원/모탕/강화소/산장) 3.5m 이격
  // - 모든 나무 간 최소 간격 >= 4.0m 확보
  const candidateTrees = [
    // Zone 1 앞마당 외곽 초기 도달 가능 나무 5그루 (T=1, 4종 수종 모두 체험 가능)
    { x: 9.8, z: 1.0, tier: 1, species: 'pine' },
    { x: -9.8, z: 1.2, tier: 1, species: 'birch' },
    { x: 5.4, z: 8.6, tier: 1, species: 'oak' },
    { x: -5.4, z: 8.6, tier: 1, species: 'deadwood' },
    { x: 9.6, z: -3.2, tier: 1, species: 'pine' },
    // Zone 1 눈벽 너머 나무 7그루 (총 12그루)
    { x: -9.6, z: -3.4, tier: 1, species: 'birch' },
    { x: -5.2, z: -8.6, tier: 1, species: 'oak' },
    { x: 5.2, z: -8.6, tier: 1, species: 'deadwood' },
    { x: 0.0, z: -10.2, tier: 1, species: 'pine' },
    { x: 11.4, z: 6.2, tier: 1, species: 'birch' },
    { x: -11.4, z: 6.2, tier: 1, species: 'oak' },
    { x: 0.2, z: 12.6, tier: 1, species: 'deadwood' },
    // Zone 2 벌목 비탈 (T=2 10그루 + T=4 황금 고목 1그루)
    { x: -13.8, z: -6.8, tier: 2, species: 'pine' },
    { x: 13.8, z: -6.8, tier: 2, species: 'birch' },
    { x: -14.2, z: -1.0, tier: 2, species: 'oak' },
    { x: 14.2, z: -1.0, tier: 2, species: 'deadwood' },
    { x: -9.2, z: -12.6, tier: 2, species: 'pine' },
    { x: 9.2, z: -12.6, tier: 2, species: 'birch' },
    { x: -4.2, z: -14.4, tier: 2, species: 'oak' },
    { x: 4.4, z: -14.4, tier: 2, species: 'deadwood' },
    { x: -14.0, z: -12.5, tier: 2, species: 'pine' },
    { x: 14.0, z: -12.5, tier: 2, species: 'oak' },
    { x: 0.2, z: -16.8, tier: 4, species: 'pine', golden: true },
    // Zone 3 옛 폐광 입구 & 관리소 (T=3 11그루 + T=4 황금 고목 1그루)
    { x: -6.5, z: -19.2, tier: 3, species: 'pine' },
    { x: 6.5, z: -19.2, tier: 3, species: 'birch' },
    { x: -12.4, z: -18.8, tier: 3, species: 'oak' },
    { x: 12.4, z: -18.8, tier: 3, species: 'deadwood' },
    { x: -4.2, z: -24.0, tier: 3, species: 'pine' },
    { x: 4.2, z: -24.0, tier: 3, species: 'birch' },
    { x: -14.6, z: -24.6, tier: 3, species: 'oak' },
    { x: 14.6, z: -24.6, tier: 3, species: 'deadwood' },
    { x: -9.2, z: -26.8, tier: 3, species: 'pine' },
    { x: 9.2, z: -26.8, tier: 3, species: 'oak' },
    { x: 0.0, z: -26.5, tier: 3, species: 'deadwood' },
    { x: 0.4, z: -21.8, tier: 4, species: 'pine', golden: true },
    // Zone 4 산문 협곡 앞 최후의 거목 (T=4 황금 고목 1그루)
    { x: -5.6, z: -30.5, tier: 4, species: 'pine', golden: true },
    // [희귀] 외곽 능선의 벼락 맞은 탄화목 3그루 & 가장 깊은 눈 구역의 서리 철목 1그루
    { x: 18.6, z: -9.8, tier: 2, species: 'charred' },
    { x: -18.8, z: -15.6, tier: 2, species: 'charred' },
    { x: 18.8, z: -29.0, tier: 3, species: 'charred' },
    { x: -17.8, z: -29.8, tier: 3, species: 'ironwood' },
  ];

  const treeDefs = [];
  for (const d of candidateTrees) {
    if (!isSafeTreeSpawnPosition(d.x, d.z)) continue;
    const tooClose = treeDefs.some((prev) => Math.hypot(prev.x - d.x, prev.z - d.z) < WORLD.minTreeSpacing);
    if (tooClose) continue;
    treeDefs.push(d);
  }

  const trees = treeDefs.map((d) => {
    const species = d.species || 'pine';
    const isGoldenGiant = Boolean(d.golden);
    const maxHp = getTreeMaxHp(d.tier, isGoldenGiant, unlockedZone, species);
    const maxStumpHp = getStumpMaxHp(d.tier, isGoldenGiant, species);
    return {
      id: nextId++,
      x: d.x,
      z: d.z,
      tier: d.tier,
      species,
      isGoldenGiant,
      hp: maxHp,
      maxHp,
      stumpHp: maxStumpHp,
      maxStumpHp,
      state: 'standing',
      fallProgress: 0,
      fallDir: 0,
      regrowTimer: 0,
      regrowProgress: 0,
      hitFlash: 0,
      hitDir: 0,
    };
  });

  // Zone 1~4 돌(3) · 고철 광맥(24개: Zone 1~3에만 22개 이상) · 매몰 가스통(7) · 생존 보급상자(5)
  const propDefs = [
    // Zone 1 앞마당 돌 3개 (Stage 2 조건)
    { type: 'stone', x: -2.4, z: -1.8, amount: 1, hp: 1, revealDepth: 0.56 },
    { type: 'stone', x: 3.4, z: -0.6, amount: 1, hp: 1, revealDepth: 0.56 },
    { type: 'stone', x: -2.6, z: 3.8, amount: 1, hp: 1, revealDepth: 0.56 },

    // Zone 1 고철 광맥 7개 + 가스통 + 첫 보급상자
    { type: 'scrap', variant: 'rebar', x: -6.8, z: -2.6, amount: 22, hp: 24, revealDepth: 0.52 },
    { type: 'scrap', variant: 'drum', x: 6.8, z: -2.6, amount: 24, hp: 24, revealDepth: 0.52 },
    { type: 'scrap', variant: 'debris', x: 0.4, z: -4.6, amount: 26, hp: 26, revealDepth: 0.52 },
    { type: 'scrap', variant: 'minecart', x: -3.6, z: -6.2, amount: 30, hp: 28, revealDepth: 0.52 },
    { type: 'scrap', variant: 'rebar', x: 3.8, z: -6.0, amount: 28, hp: 28, revealDepth: 0.52 },
    { type: 'scrap', variant: 'drum', x: -7.8, z: 4.4, amount: 24, hp: 24, revealDepth: 0.52 },
    { type: 'scrap', variant: 'debris', x: 7.4, z: 2.8, amount: 24, hp: 24, revealDepth: 0.52 },
    { type: 'canister', x: 2.2, z: -5.4, amount: 1, hp: 10, revealDepth: 0.65 },
    { type: 'crate', x: 3.5, z: -3.6, amount: 1, hp: 1, revealDepth: 0.54 },

    // Zone 2 비탈 고철 광맥 8개 + 가스통 + 보급상자
    { type: 'scrap', variant: 'minecart', x: -6.8, z: -10.8, amount: 44, hp: 40, revealDepth: 0.52 },
    { type: 'scrap', variant: 'drum', x: 6.8, z: -10.6, amount: 46, hp: 40, revealDepth: 0.52 },
    { type: 'scrap', variant: 'rebar', x: -2.2, z: -12.6, amount: 48, hp: 44, revealDepth: 0.52 },
    { type: 'scrap', variant: 'debris', x: 2.4, z: -12.8, amount: 50, hp: 44, revealDepth: 0.52 },
    { type: 'scrap', variant: 'minecart', x: -11.2, z: -9.5, amount: 54, hp: 46, revealDepth: 0.52 },
    { type: 'scrap', variant: 'rebar', x: 11.4, z: -9.2, amount: 54, hp: 46, revealDepth: 0.52 },
    { type: 'scrap', variant: 'drum', x: -7.4, z: -15.6, amount: 58, hp: 48, revealDepth: 0.52 },
    { type: 'scrap', variant: 'debris', x: 7.4, z: -15.4, amount: 58, hp: 48, revealDepth: 0.52 },
    { type: 'canister', x: -1.8, z: -10.5, amount: 1, hp: 10, revealDepth: 0.65 },
    { type: 'canister', x: 2.4, z: -12.4, amount: 1, hp: 10, revealDepth: 0.65 },
    { type: 'crate', x: -4.8, z: -9.8, amount: 1, hp: 1, revealDepth: 0.55 },
    { type: 'crate', x: 5.2, z: -11.5, amount: 1, hp: 1, revealDepth: 0.55 },

    // Zone 3 폐광 & 관리소 고철 광맥 7개 + 가스통 + 보급상자
    { type: 'scrap', variant: 'minecart', x: -9.4, z: -19.2, amount: 78, hp: 62, revealDepth: 0.54 },
    { type: 'scrap', variant: 'rebar', x: -11.2, z: -21.6, amount: 90, hp: 68, revealDepth: 0.54 },
    { type: 'scrap', variant: 'minecart', x: 9.4, z: -19.2, amount: 80, hp: 64, revealDepth: 0.54 },
    { type: 'scrap', variant: 'drum', x: 11.0, z: -22.2, amount: 96, hp: 72, revealDepth: 0.54 },
    { type: 'scrap', variant: 'debris', x: -2.2, z: -21.8, amount: 108, hp: 76, revealDepth: 0.54 },
    { type: 'scrap', variant: 'rebar', x: 2.8, z: -22.4, amount: 108, hp: 76, revealDepth: 0.54 },
    { type: 'scrap', variant: 'drum', x: -6.4, z: -23.6, amount: 115, hp: 80, revealDepth: 0.54 },
    { type: 'canister', x: -6.2, z: -20.0, amount: 1, hp: 10, revealDepth: 0.68 },
    { type: 'canister', x: 6.0, z: -20.4, amount: 1, hp: 10, revealDepth: 0.68 },
    { type: 'crate', x: -9.2, z: -20.5, amount: 1, hp: 1, revealDepth: 0.58 },
    { type: 'crate', x: 8.8, z: -19.8, amount: 1, hp: 1, revealDepth: 0.58 },

    // Zone 4 산문 협곡 빙벽 앞 고철 + 연쇄 폭파용 페어 가스통
    { type: 'scrap', variant: 'minecart', x: -4.2, z: -27.5, amount: 130, hp: 88, revealDepth: 0.54 },
    { type: 'scrap', variant: 'rebar', x: 4.5, z: -27.8, amount: 130, hp: 88, revealDepth: 0.54 },
    { type: 'canister', x: -2.2, z: -29.5, amount: 1, hp: 10, revealDepth: 0.72 },
    { type: 'canister', x: 2.2, z: -30.5, amount: 1, hp: 10, revealDepth: 0.72 },
  ].map((p) => {
    const nodeHp = p.type === 'stone' ? BALANCE.chop.stoneNodeHp : p.hp;
    return {
      id: nextId++,
      type: p.type,
      variant: p.variant || null,
      x: p.x,
      z: p.z,
      amount: p.amount,
      hp: nodeHp,
      maxHp: nodeHp,
      revealDepth: p.revealDepth,
      revealed: false,
      collected: false,
      hitFlash: 0,
    };
  });

  return { trees, props: propDefs, nextId };
}

export class GameController {
  constructor() {
    this.state = createInitialState();
    this.snowGrid = new SnowGridModel();
    this.nextEntityId = 1;
    this.events = [];

    this._seedInitialWorld();
  }

  _seedInitialWorld() {
    const seeded = createInitialEntities(this.state.world.unlockedZone);
    this.state.entities.trees = seeded.trees;
    this.state.entities.props = seeded.props;
    this.nextEntityId = seeded.nextId;
    this._syncWorldSnowStats();
  }

  isSafeTreeSpawnPosition(x, z) {
    return isSafeTreeSpawnPosition(x, z);
  }

  _syncWorldSnowStats() {
    const thawRatio = this.snowGrid.getThawRatio();
    const { remainingAreaM2, totalAreaM2 } = this.snowGrid.getSnowAreaStats();
    this.state.world.thawRatio = thawRatio;
    this.state.world.remainingSnowAreaM2 = remainingAreaM2;
    this.state.world.totalSnowAreaM2 = totalAreaM2;
    return thawRatio;
  }

  consumeEvents() {
    if (this.events.length === 0) return [];
    const out = this.events.slice();
    this.events.length = 0;
    return out;
  }

  getActiveSplitLevel() {
    if (this.state.prototypeSplitOverride !== null) {
      return this.state.prototypeSplitOverride;
    }
    return this.state.upgrades.split_tier;
  }

  setPrototypeSplitOverride(levelOrNull) {
    this.state.prototypeSplitOverride = levelOrNull;
  }

  /**
   * 마우스 delta 기반 1인칭 시점 회전
   */
  rotateLook(deltaYaw, deltaPitch) {
    const p = this.state.player;
    const work = this.state.blockWork;
    if (work.active) {
      const max = (BALANCE.chop.blockWork.camera.parallaxDeg * Math.PI) / 180;
      work.lookYaw = Math.max(-max, Math.min(max, work.lookYaw + deltaYaw * 0.5));
      work.lookPitch = Math.max(-max, Math.min(max, work.lookPitch + deltaPitch * 0.5));
      return;
    }
    p.yaw += deltaYaw;
    p.pitch = Math.max(-1.42, Math.min(1.42, p.pitch + deltaPitch));
  }

  /**
   * 3D 크로스헤어 시선 벡터
   */
  getLookDirection() {
    const { yaw, pitch } = this.state.player;
    const cosP = Math.cos(pitch);
    return {
      dx: Math.sin(yaw) * cosP,
      dy: Math.sin(pitch),
      dz: Math.cos(yaw) * cosP,
    };
  }

  _getClosestPointOnTrunk(px, pz, trunk) {
    const c = Math.cos(trunk.rotY);
    const s = Math.sin(trunk.rotY);
    const halfLen = Math.max(0.1, (trunk.length || TRUNK_LENGTH) * 0.5 - 0.125);
    const ax = trunk.x - c * halfLen;
    const az = trunk.z - s * halfLen;
    const bx = trunk.x + c * halfLen;
    const bz = trunk.z + s * halfLen;
    const abx = bx - ax;
    const abz = bz - az;
    const lenSq = abx * abx + abz * abz || 1;
    const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
    const cx = ax + abx * t;
    const cz = az + abz * t;
    return { cx, cz, dist: Math.hypot(px - cx, pz - cz) };
  }

  _getTrunkSurfaceY(trunk) {
    const snow = Math.max(0, this.snowGrid.getDepthAtWorld(trunk.x, trunk.z));
    return getGroundElevation(trunk.x, trunk.z) + snow * (snow >= SNOW_BARRIER_DEPTH ? 1.42 : 1.0);
  }

  /** 시선이 원목에 닿는 지점에서 가장 가까운 절단선 번호 */
  _getAimedCutIndex(trunk) {
    const p = this.state.player;
    const { dx, dy, dz } = this.getLookDirection();
    const eyeY = p.y + PLAYER.eyeHeight;
    const t = dy < -0.05 ? (this._getTrunkSurfaceY(trunk) + 0.4 - eyeY) / dy : -1;
    const closest = this._getClosestPointOnTrunk(p.x, p.z, trunk);
    const useRay = t > 0 && t <= PLAYER.reach + 1.0;
    const ax = useRay ? p.x + dx * t : closest.cx;
    const az = useRay ? p.z + dz * t : closest.cz;
    const along = (ax - trunk.x) * Math.cos(trunk.rotY) + (az - trunk.z) * Math.sin(trunk.rotY);
    const { offsets } = getTrunkCuts(trunk);
    let best = 0;
    for (let i = 1; i < offsets.length; i++) {
      if (Math.abs(offsets[i] - along) < Math.abs(offsets[best] - along)) best = i;
    }
    return best;
  }

  _getTreeMinSep(tree) {
    if (tree.isGoldenGiant) return 1.1;
    return Math.max(0.88, 0.86 + (tree.tier - 1) * 0.08);
  }

  /**
   * 플레이어 위치가 구조물/서있는 나무/원목과 충돌하는지 검사
   */
  _collidesWithSolid(nx, nz, curX = nx, curZ = nz) {
    const r = PLAYER.radius;

    // 산장(Cabin) 박스 영역
    if (
      nx > WORLD.cabinPos.x - 2.35 &&
      nx < WORLD.cabinPos.x + 2.35 &&
      nz > WORLD.cabinPos.z - 2.1 &&
      nz < WORLD.cabinPos.z + 2.1
    ) {
      return true;
    }

    // 열원(Hearth) 반경
    const hearthR = this.state.hearth.stage >= 3 ? 1.12 : 0.65;
    const hMin = r + hearthR;
    if (Math.hypot(nx - WORLD.hearthPos.x, nz - WORLD.hearthPos.z) < hMin &&
        Math.hypot(nx - WORLD.hearthPos.x, nz - WORLD.hearthPos.z) <= Math.hypot(curX - WORLD.hearthPos.x, curZ - WORLD.hearthPos.z)) {
      return true;
    }

    // 모탕(Chopping Block) 반경 (최소 이격 1.05m)
    const bDist = Math.hypot(nx - WORLD.blockPos.x, nz - WORLD.blockPos.z);
    if (bDist < 1.05 && bDist <= Math.hypot(curX - WORLD.blockPos.x, curZ - WORLD.blockPos.z)) {
      return true;
    }

    // 앞마당 3D 강화소(모루/작업대) 반경 — 전 단계 상시 충돌
    const aDist = Math.hypot(nx - WORLD.anvilPos.x, nz - WORLD.anvilPos.z);
    if (aDist < 1.05 && aDist <= Math.hypot(curX - WORLD.anvilPos.x, curZ - WORLD.anvilPos.z)) {
      return true;
    }

    // Zone 4 산문 만년설 빙벽 (해빙 전까지 산문 통과 차단)
    if (this.state.world.gateIceRatio > 0.12 && nz < -33.2 && Math.abs(nx) < 5.5) {
      return true;
    }

    // 서 있는 나무 줄기 / 거대 고목 (0.88m ~ 1.10m)
    for (const tree of this.state.entities.trees) {
      if (tree.state !== 'standing') continue;
      const minSep = this._getTreeMinSep(tree);
      const nextDist = Math.hypot(nx - tree.x, nz - tree.z);
      if (nextDist < minSep && nextDist <= Math.hypot(curX - tree.x, curZ - tree.z)) {
        return true;
      }
    }

    // 쓰러진 원목 (0.85m 최소 이격)
    for (const trunk of this.state.entities.trunks) {
      const nextSeg = this._getClosestPointOnTrunk(nx, nz, trunk);
      if (nextSeg.dist < 0.85) {
        const curSeg = this._getClosestPointOnTrunk(curX, curZ, trunk);
        if (nextSeg.dist <= curSeg.dist) {
          return true;
        }
      }
    }

    return false;
  }

  _resolveHorizontalPushOut(p) {
    const pushAway = (cx, cz, minDist) => {
      const dx = p.x - cx;
      const dz = p.z - cz;
      const dist = Math.hypot(dx, dz);
      if (dist >= minDist) return;
      const ux = dist > 0.0001 ? dx / dist : 0;
      const uz = dist > 0.0001 ? dz / dist : 1;
      const nx = Math.max(-PLAYER.worldBound, Math.min(PLAYER.worldBound, cx + ux * minDist));
      const nz = Math.max(-PLAYER.worldBound, Math.min(PLAYER.worldBound, cz + uz * minDist));
      if (!this._isBlockedByDeepSnow(nx, nz)) {
        p.x = nx;
        p.z = nz;
      }
    };

    const hearthR = (this.state.hearth.stage >= 3 ? 1.12 : 0.65) + PLAYER.radius;
    pushAway(WORLD.hearthPos.x, WORLD.hearthPos.z, hearthR);
    pushAway(WORLD.blockPos.x, WORLD.blockPos.z, 1.05);
    pushAway(WORLD.anvilPos.x, WORLD.anvilPos.z, 1.05);

    for (const tree of this.state.entities.trees) {
      if (tree.state !== 'standing') continue;
      pushAway(tree.x, tree.z, this._getTreeMinSep(tree));
    }

    for (const trunk of this.state.entities.trunks) {
      if (trunk.onBlock) continue;
      const seg = this._getClosestPointOnTrunk(p.x, p.z, trunk);
      if (seg.dist < 0.85) {
        pushAway(seg.cx, seg.cz, 0.85);
      }
    }
  }

  /**
   * 특정 좌표가 깊은 눈벽(>= 0.72m)인지 검사
   */
  _isBlockedByDeepSnow(nx, nz) {
    const dCenter = this.snowGrid.getDepthAtWorld(nx, nz);
    return dCenter >= SNOW_BARRIER_DEPTH;
  }

  _syncViewmodelState() {
    const p = this.state.player;
    if (p.carryTrunks.length > 0 || (p.carryRounds && p.carryRounds.length > 0)) {
      p.viewmodelState = 'carry_log';
      p.pendingSwing = null; // 휘두르던 중에 짊어지면 그 스윙은 취소
    } else if (p.carryFirewood.length > 0) {
      p.viewmodelState = 'carry_wood';
    } else {
      p.viewmodelState = 'axe';
    }
    return p.viewmodelState;
  }

  /**
   * 1인칭 PlayerController 이동 & 물리 업데이트
   */
  updatePlayer(dt, input) {
    const p = this.state.player;
    const up = this.state.upgrades;

    if (p.swingCooldown > 0) {
      p.swingCooldown = Math.max(0, p.swingCooldown - dt);
    }
    if (p.snowBlockedTimer > 0) {
      p.snowBlockedTimer = Math.max(0, p.snowBlockedTimer - dt);
    }
    if (this.state.blockWork.active) {
      p.vx = 0;
      p.vz = 0;
      this._syncViewmodelState();
      return;
    }

    // 입력 방향 계산 (yaw 기준)
    const fx = Math.sin(p.yaw);
    const fz = Math.cos(p.yaw);
    const rx = -Math.cos(p.yaw);
    const rz = Math.sin(p.yaw);

    let moveForward = (input.forward ? 1 : 0) - (input.backward ? 1 : 0);
    let moveRight = (input.right ? 1 : 0) - (input.left ? 1 : 0);

    let wishX = fx * moveForward + rx * moveRight;
    let wishZ = fz * moveForward + rz * moveRight;
    const wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 0.001) {
      wishX /= wishLen;
      wishZ /= wishLen;
    }

    const relics = this.state.relics;
    const mods = getRelicModifiers(relics);
    const curSnow = this.snowGrid.getDepthAtWorld(p.x, p.z);
    const snowSpeedMult = Math.max(0.28, getSnowSpeedMultiplier(curSnow, relics));
    const canSprint = input.sprint && (p.carryTrunks.length === 0 || mods.allowTrunkSprint);
    const sprintMult = canSprint ? getSprintMultiplier() : 1.0;
    const carryMult = getTrunkCarrySpeedFactor(p.carryTrunks.length > 0, up.haul_capacity);
    const speed = getWalkSpeed(up.boot_speed, relics) * sprintMult * carryMult * snowSpeedMult;

    p.vx = wishX * speed;
    p.vz = wishZ * speed;

    // X/Z 축 분리 슬라이딩 충돌 (깊은 눈벽 >= 0.72m 및 고체 충돌 차단)
    let hitDeepSnow = false;
    const stepX = p.vx * dt;
    if (Math.abs(stepX) > 0.00001) {
      const nx = Math.max(-PLAYER.worldBound, Math.min(PLAYER.worldBound, p.x + stepX));
      const edgeX = nx + Math.sign(stepX) * PLAYER.radius;
      if (this._isBlockedByDeepSnow(edgeX, p.z) || this._isBlockedByDeepSnow(nx, p.z)) {
        hitDeepSnow = true;
      } else if (!this._collidesWithSolid(nx, p.z, p.x, p.z)) {
        p.x = nx;
      }
    }

    const stepZ = p.vz * dt;
    if (Math.abs(stepZ) > 0.00001) {
      const nz = Math.max(-PLAYER.worldBound, Math.min(PLAYER.worldBound, p.z + stepZ));
      const edgeZ = nz + Math.sign(stepZ) * PLAYER.radius;
      if (this._isBlockedByDeepSnow(p.x, edgeZ) || this._isBlockedByDeepSnow(p.x, nz)) {
        hitDeepSnow = true;
      } else if (!this._collidesWithSolid(p.x, nz, p.x, p.z)) {
        p.z = nz;
      }
    }

    this._resolveHorizontalPushOut(p);

    if (hitDeepSnow) {
      p.snowBlockedTimer = 1.0;
    }

    // 점프 & 지형/적설 높이 추적
    const afterSnow = this.snowGrid.getDepthAtWorld(p.x, p.z);
    const floorY = getGroundElevation(p.x, p.z) + Math.min(afterSnow, 0.35);

    if (input.jump && p.onGround) {
      p.vy = PLAYER.jumpSpeed;
      p.onGround = false;
    }

    if (!p.onGround) {
      p.vy -= PLAYER.gravity * dt;
      p.y += p.vy * dt;
      if (p.y <= floorY) {
        p.y = floorY;
        p.vy = 0;
        p.onGround = true;
      }
    } else {
      // 경사면 부드러운 추종
      p.y = p.y + (floorY - p.y) * Math.min(1, dt * 14);
    }

    // 발소리 거리 누적 (눈 vs 젖은 흙)
    const movedHoriz = Math.hypot(p.vx * dt, p.vz * dt);
    if (p.onGround && movedHoriz > 0.002 && !hitDeepSnow) {
      p.walkCycleDist += movedHoriz;
      if (p.walkCycleDist >= 1.95) {
        p.walkCycleDist = 0;
        const surface = afterSnow > SNOW_SHALLOW_DEPTH ? 'snow' : 'soil';
        this.events.push({ type: 'footstep', surface });
      }
    }

    this._syncViewmodelState();
  }

  /**
   * 정중앙 크로스헤어 3D 레이캐스트 (reach = 3.4m)
   * 우선순위: 열원(땔감 투입/개축) > 모탕 > 원목/토막/땔감 > 서있는 나무 > 노출 프롭
   */
  /** 조준선에 걸린 비버 중 [E]로 할 일이 있는 가장 가까운 비버 */
  _rayPickBeaver(ox, oy, oz, dx, dy, dz, reach) {
    const b = this.state.beavers;
    if (!b?.rescued) return null;
    let best = null;
    for (const u of b.units) {
      const info = getBeaverInteraction(this, u);
      if (!info.action) continue;
      const lying = u.state === 'SLEEP';
      const t = raySphereHit(ox, oy, oz, dx, dy, dz, u.x, getGroundElevation(u.x, u.z) + (lying ? 0.2 : 0.32), u.z, lying ? 0.4 : 0.36, reach);
      if (t < Infinity && (!best || t < best.dist)) {
        best = { kind: 'beaver', id: u.id, dist: t, prompt: info.prompt, critReady: info.can };
      }
    }
    return best;
  }

  updateTargetRaycast() {
    const p = this.state.player;
    const { dx, dy, dz } = this.getLookDirection();
    const ox = p.x;
    const oy = p.y + PLAYER.eyeHeight;
    const oz = p.z;
    const reach = PLAYER.reach;

    let bestTarget = null;
    let bestScore = Infinity;

    // 1. 열원 / Stage 2+ 풀무(Bellows) / Stage 4+ 모루(강철 제련) 체크
    const hGy = getGroundElevation(WORLD.hearthPos.x, WORLD.hearthPos.z);
    const hRadius = this.state.hearth.stage >= 3 ? 1.55 : 1.35;
    const tHearth = rayVerticalCylinderHit(
      ox, oy, oz, dx, dy, dz,
      WORLD.hearthPos.x, hGy, WORLD.hearthPos.z,
      hRadius, 1.9, reach
    );
    const bellowsPos = this.getBellowsWorldPos();
    const tBellows = raySphereHit(ox, oy, oz, dx, dy, dz, bellowsPos.x, bellowsPos.y + 0.58, bellowsPos.z, 0.65, reach);

    // 0. 비버 (자는 비버 깨우기 / 배고픈 비버 먹이 주기): 화로·장치보다 가까우면 우선
    const beaverTarget = this._rayPickBeaver(ox, oy, oz, dx, dy, dz, Math.max(reach, BALANCE.beaver.wake.reachM));
    if (beaverTarget && beaverTarget.dist < Math.min(tHearth, tBellows)) {
      p.targetInfo = beaverTarget;
      this.aimedCut = null;
      return beaverTarget;
    }

    const rebuildCheck = this.canRebuildHearth();
    const stageSpec = getHearthStageSpec(this.state.hearth.stage);

    const h = this.state.hearth;
    const canBlast = h.bellowsTimer <= 0 && h.bellowsCooldown <= 0 && isFireRising(h);
    const aimsAtDevice = tBellows < Infinity
      && (tBellows <= tHearth || (p.carryFirewood.length === 0 && !rebuildCheck.can && h.stage < 4));
    // 장작을 넣은 직후에는 화구를 보던 그대로 [E]를 눌러도 장치가 작동함.
    // 연타하던 [E]가 이어서 제련·개축으로 넘어가지 않게 발동 직후 1초도 장치로 침
    const justBlasted = h.bellowsTimer > BALANCE.hearth.bellowsDurationSec - 1;
    const hasHearthJob = rebuildCheck.can || (h.stage >= 4 && this.canSmeltSteel().can);
    const blastFromHearth = tHearth < Infinity && p.carryFirewood.length === 0
      && (justBlasted || (canBlast && (h.bellowsPumps > 0 || !hasHearthJob)));
    if (aimsAtDevice || blastFromHearth) {
      const device = getOxygenDevice(h.stage);
      const fuelRatio = stageSpec.maxFuel > 0 ? h.currentFuel / stageSpec.maxFuel : 0;
      const hasFuel = fuelRatio >= BALANCE.hearth.bellowsMinFuelRatio;
      let prompt = `[E] ${device.name}`;
      if (h.bellowsTimer > 0) {
        prompt = `백열 ${Math.ceil(h.bellowsTimer)}s`;
      } else if (h.bellowsCooldown > 0) {
        prompt = `${device.name} ${Math.ceil(h.bellowsCooldown)}s`;
      } else if (!hasFuel && !canBlast) {
        prompt = '연료 부족';
      }
      bestTarget = {
        kind: 'bellows',
        id: 'bellows',
        dist: Math.min(tBellows, tHearth),
        critReady: canBlast || h.bellowsTimer > 0 || (h.bellowsCooldown <= 0 && hasFuel),
        prompt,
      };
      p.targetInfo = bestTarget;
      return bestTarget;
    }

    if (tHearth < Infinity) {
      if (p.carryFirewood.length > 0) {
        bestTarget = {
          kind: 'hearth',
          id: 'hearth',
          dist: tHearth,
          prompt: '[E] 화로',
        };
      } else if (rebuildCheck.can) {
        bestTarget = {
          kind: 'hearth_rebuild',
          id: 'hearth',
          dist: tHearth,
          prompt: '[E] 개축',
        };
      } else if (this.state.hearth.stage >= 4 && this.canSmeltSteel().can) {
        bestTarget = {
          kind: 'smelt',
          id: 'hearth',
          dist: tHearth,
          prompt: '[E] 제련',
        };
      } else {
        bestTarget = { kind: 'hearth', id: 'hearth', dist: tHearth, prompt: '[E] 화로 (장작 필요)' };
      }
      p.targetInfo = bestTarget;
      return bestTarget;
    }

    // 1-1. 앞마당 3D 강화소(모루/작업대) — 전 단계 상시 [E] 상호작용
    const aGy = getGroundElevation(WORLD.anvilPos.x, WORLD.anvilPos.z);
    const tForge = raySphereHit(
      ox, oy, oz, dx, dy, dz,
      WORLD.anvilPos.x, aGy + 0.95, WORLD.anvilPos.z,
      1.25, reach
    );
    if (tForge < bestScore) {
      bestScore = tForge;
      bestTarget = {
        kind: 'forge_station',
        id: 'forge_station',
        dist: tForge,
        prompt: '[E] 강화소',
      };
    }

    // 2. 모탕 위 토막 / 빈 모탕 배치 (원목은 모탕에 올릴 수 없고 토막만 올림)
    const bGy = getGroundElevation(WORLD.blockPos.x, WORLD.blockPos.z);
    const roundOnBlock = this.state.entities.rounds.find((r) => r.onBlock);

    if (p.carryRounds && p.carryRounds.length > 0) {
      const tBlock = raySphereHit(
        ox, oy, oz, dx, dy, dz,
        WORLD.blockPos.x, bGy + 0.55, WORLD.blockPos.z,
        1.25, reach
      );
      if (tBlock < bestScore) {
        bestScore = tBlock;
        bestTarget = roundOnBlock
          ? {
              kind: 'block_queue',
              id: 'block',
              dist: tBlock,
              prompt: '[E] 모탕',
            }
          : {
              kind: 'block',
              id: 'block',
              dist: tBlock,
              prompt: '[E] 모탕',
            };
      }
    } else if (roundOnBlock) {
      const tRound = raySphereHit(
        ox, oy, oz, dx, dy, dz,
        WORLD.blockPos.x, bGy + 0.85, WORLD.blockPos.z,
        0.74, reach
      );
      if (tRound < bestScore) {
        bestScore = tRound;
        bestTarget = {
          kind: 'round',
          id: roundOnBlock.id,
          onBlock: true,
          dist: tRound,
          prompt: p.carryTrunks.length > 0 ? '[G] 내려놓기' : '[E] 모탕',
        };
      }
    } else if (p.carryTrunks.length > 0) {
      const tBlock = raySphereHit(
        ox, oy, oz, dx, dy, dz,
        WORLD.blockPos.x, bGy + 0.55, WORLD.blockPos.z,
        1.25, reach
      );
      if (tBlock < bestScore) {
        bestScore = tBlock;
        bestTarget = {
          kind: 'block_reject',
          id: 'block',
          dist: tBlock,
          prompt: '토막만 가능',
        };
      }
    } else if (this._findQueuedBlockRound()) {
      const tBlock = raySphereHit(
        ox, oy, oz, dx, dy, dz,
        WORLD.blockPos.x, bGy + 0.55, WORLD.blockPos.z,
        0.74, reach
      );
      if (tBlock < bestScore) {
        bestScore = tBlock;
        bestTarget = {
          kind: 'block_work',
          id: 'block',
          dist: tBlock,
          prompt: '[E] 모탕',
        };
      }
    }

    // 3. 바닥 토막(rounds) / 쓰러진 원목(trunks) — woodPieces 레이캐스트는 제거해 바닥 응시 해소
    const blockOccupied = Boolean(roundOnBlock);
    for (const r of this.state.entities.rounds) {
      if (r.onBlock || r.vy) continue; // 튕겨 나가는 중인 토막은 조준 대상에서 제외
      const rGy = getGroundElevation(r.x, r.z);
      const rSnow = Math.max(0, this.snowGrid.getDepthAtWorld(r.x, r.z));
      const rWall = rSnow >= SNOW_BARRIER_DEPTH ? 1.42 : 1.0;
      const t = raySphereHit(ox, oy, oz, dx, dy, dz, r.x, rGy + rSnow * rWall + 0.28, r.z, 0.58, reach);
      if (t < bestScore) {
        bestScore = t;
        bestTarget = {
          kind: 'round',
          id: r.id,
          onBlock: false,
          dist: t,
          prompt: '[E] 토막',
        };
      }
    }

    for (const tr of this.state.entities.trunks) {
      const trSurfY = this._getTrunkSurfaceY(tr);
      const c = Math.cos(tr.rotY);
      const s = Math.sin(tr.rotY);
      let minTrT = Infinity;
      const aimSpan = (tr.length || TRUNK_LENGTH) * 0.32;
      for (const off of [-aimSpan, 0, aimSpan]) {
        const t = raySphereHit(
          ox, oy, oz, dx, dy, dz,
          tr.x + c * off, trSurfY + 0.3, tr.z + s * off,
          0.56, reach
        );
        if (t < minTrT) minTrT = t;
      }
      if (minTrT < bestScore) {
        bestScore = minTrT;
        const cutIndex = this._getAimedCutIndex(tr);
        bestTarget = {
          kind: 'trunk',
          id: tr.id,
          cutIndex,
          onBlock: false,
          dist: minTrT,
          prompt: '[좌클릭] 절단 [E] 운반',
        };
      }
    }

    // 4. 서 있는 나무 (trees) & 그루터기 (stump)
    for (const tree of this.state.entities.trees) {
      if (tree.state === 'standing') {
        const tGy = getGroundElevation(tree.x, tree.z);
        const cylR = 0.58 + (tree.tier - 1) * 0.12;
        const t = rayVerticalCylinderHit(ox, oy, oz, dx, dy, dz, tree.x, tGy, tree.z, cylR, 3.6, reach);
        if (t < bestScore) {
          bestScore = t;
          const spec = getTreeSpeciesSpec(tree.species || 'pine');
          const label = tree.isGoldenGiant ? '황금 고목' : (tree.tier >= 2 && spec.tier2Name) || spec.name;
          bestTarget = {
            kind: 'tree',
            id: tree.id,
            dist: t,
            prompt: `[좌클릭] ${label}`,
          };
        }
      } else if (tree.state === 'stump') {
        const tGy = getGroundElevation(tree.x, tree.z);
        const t = raySphereHit(ox, oy, oz, dx, dy, dz, tree.x, tGy + getTreeNotchY(tree) * 0.5, tree.z, 0.46, reach);
        if (t < bestScore) {
          bestScore = t;
          bestTarget = {
            kind: 'stump',
            id: tree.id,
            dist: t,
            prompt: '[좌클릭] 그루터기',
          };
        }
      }
    }

    // 5. 노출된 월드 오브젝트 (돌 / 고철 / 가스통 / 생존 보급상자)
    const mods = getRelicModifiers(this.state.relics);
    for (const prop of this.state.entities.props) {
      if (prop.collected || !prop.revealed) continue;
      const prGy = getGroundElevation(prop.x, prop.z);
      const t = raySphereHit(ox, oy, oz, dx, dy, dz, prop.x, prGy + 0.3, prop.z, 0.72, reach);
      if (t < bestScore) {
        bestScore = t;
        const prompt = { stone: '[좌클릭] 돌', scrap: '[좌클릭] 고철', crate: '[E] 보급상자' }[prop.type] || '[좌클릭] 가스통';
        bestTarget = {
          kind: 'prop',
          propType: prop.type,
          id: prop.id,
          dist: t,
          prompt,
        };
      }
    }

    // 원목/토막을 들고 있을 때 모탕 근처 또는 빈 지면 내려놓기 안내
    if (!bestTarget && (p.carryTrunks.length > 0 || (p.carryRounds && p.carryRounds.length > 0))) {
      const nearBlock = Math.hypot(p.x - WORLD.blockPos.x, p.z - WORLD.blockPos.z) <= 2.75;
      if (nearBlock && !blockOccupied && p.carryRounds && p.carryRounds.length > 0 && p.carryTrunks.length === 0) {
        bestTarget = {
          kind: 'block',
          id: 'block',
          dist: 0,
          prompt: '[E] 모탕',
        };
      } else {
        bestTarget = {
          kind: 'drop_hint',
          id: null,
          dist: 0,
          prompt: '[E] 내려놓기',
        };
      }
    }

    p.targetInfo = bestTarget;
    // 렌더러가 조준 중인 절단선을 강조 표시하는 데 사용
    this.aimedCut = bestTarget?.kind === 'trunk' ? { trunkId: bestTarget.id, cutIndex: bestTarget.cutIndex } : null;
    return bestTarget;
  }

  /**
   * [좌클릭] 도끼 휘두르기 시작 (벌목=횡베기, 바닥 원목/모탕/채굴=내려찍기)
   * 스윙 시작 후 impactDelaySec 시점에 실제 데미지·파편·쓰러짐·히트스톱이 동기화됨
   */
  performPrimarySwing(opts = {}) {
    const p = this.state.player;
    if (this.state.blockWork.active) return null; // 작업 자세에서는 pressBlockWork / releaseBlockWork 사용
    if (p.carryTrunks.length > 0 || (p.carryRounds && p.carryRounds.length > 0)) {
      this.events.push({
        type: 'axe_bounce',
        kind: 'carry',
        reason: 'carrying_log',
        message: '[G]로 먼저 내려놓으세요',
        x: p.x,
        y: p.y + 1.1,
        z: p.z,
      });
      return { hit: false, blocked: true, reason: 'carrying_log' };
    }
    if (p.axeStuck) return this._tugStuckAxe(opts);
    if (p.swingCooldown > 0 || p.pendingSwing) return null;

    const target = this.updateTargetRaycast();
    if (isManualSplitForced(this.state.automation) && ((target?.kind === 'round' && target.onBlock) || target?.kind === 'block_work')) {
      // 모탕은 홀드 강타로만: 새로 누른 클릭이면 작업 자세로 들어가 바로 충전
      if (opts.auto || !this.enterBlockWork()) return null;
      this.pressBlockWork();
      return { enteredBlockWork: true };
    }
    const mode = target && target.kind === 'tree' ? 'horizontal_chop' : 'overhead_strike';
    const profile = (mode === 'horizontal_chop' ? getFellingSwingProfile : getAxeSwingProfile)(this.state.upgrades.axe_power);
    p.swingCooldown = profile.totalDuration;
    const impactDelay = opts.immediate ? 0 : profile.impactDelaySec;
    const aimedTree = mode === 'horizontal_chop' ? this.state.entities.trees.find((t) => t.id === target.id) : null;
    const cut = target?.kind === 'trunk' ? this._planTrunkCut(target) : null;

    const swingData = {
      timer: impactDelay,
      duration: profile.totalDuration,
      mode,
      profile,
      targetKind: target ? target.kind : null,
      targetId: target ? target.id : null,
      cut,
      yaw: p.yaw,
    };

    this.events.push({
      type: 'axe_swing_start',
      mode,
      duration: profile.totalDuration,
      impactDelay,
      profile,
      treeId: aimedTree?.id ?? null,
      cut,
    });

    if (impactDelay <= 0) {
      return this._resolveSwingImpact(swingData);
    }

    p.pendingSwing = swingData;
    return { started: true, pending: true, mode, impactDelay };
  }

  _getAxeDamage() {
    const steelTier = this.state.hearth.stage >= 4 ? 1 : 0;
    const isFever = this.state.player.flameAxeFeverTimer > 0;
    return getAxePower(this.state.upgrades.axe_power, steelTier, this.state.relics)
      * (isFever ? BALANCE.hearth.feverAxePowerMult : 1.0);
  }

  /** 스윙 직전에 조준한 절단선과 모션을 정해, 휘두르는 중 시선이 흔들려도 같은 곳을 치게 함 */
  _planTrunkCut({ id, cutIndex }) {
    const trunk = this.state.entities.trunks.find((t) => t.id === id);
    const { offsets, cutHp } = getTrunkCuts(trunk);
    const axisX = Math.cos(trunk.rotY);
    const axisZ = Math.sin(trunk.rotY);
    const { yaw } = this.state.player;
    const done = trunk.cutDamage?.[cutIndex] || 0;
    return {
      ...getTrunkCutMotion({
        damage: this._getAxeDamage(),
        remainingHp: cutHp - done,
        absDot: Math.abs(Math.sin(yaw) * axisX + Math.cos(yaw) * axisZ),
        cutHitIndex: trunk.cutHits?.[cutIndex] || 0,
      }),
      cutIndex,
      trunkId: id,
      logYaw: trunk.rotY,
      damageRatio: done / cutHp,
      x: trunk.x + axisX * offsets[cutIndex],
      y: this._getTrunkSurfaceY(trunk) + 0.5,
      z: trunk.z + axisZ * offsets[cutIndex],
    };
  }

  /** 나무 HP를 깎고, 이번 피해로 전조 구간에 들어서면 tree_creak 이벤트 발생 */
  _damageStandingTree(tree, damage) {
    const wasCreaking = isTreeCreaking(tree);
    tree.hp = Math.max(0, tree.hp - damage);
    if (!wasCreaking && isTreeCreaking(tree)) {
      this.events.push({ type: 'tree_creak', id: tree.id, x: tree.x, z: tree.z });
    }
  }

  /** [좌클릭 연타] 박힌 도끼를 한 번 잡아당김. tugsToFree번째에 비틀어 뽑힘 (홀드·선입력 자동 스윙은 세지 않음) */
  _tugStuckAxe(opts = {}) {
    const p = this.state.player;
    const stuck = p.axeStuck;
    const stick = BALANCE.chop.felling.stick;
    if (opts.auto || stuck.elapsed < stick.inputGraceSec) return null;
    stuck.tugs += 1; // 내부 쿨타임 없이 누를 때마다 셈
    stuck.idle = 0;
    if (stuck.tugs >= stick.tugsToFree) return this._releaseStuckAxe(true);
    const tree = this.state.entities.trees.find((t) => t.id === stuck.treeId);
    this.events.push({
      type: 'axe_tug',
      count: stuck.tugs,
      need: stick.tugsToFree,
      hitDir: tree?.hitDir || 0,
      x: tree?.x || p.x,
      y: tree ? getGroundElevation(tree.x, tree.z) + getTreeNotchY(tree) : p.y + 1,
      z: tree?.z || p.z,
    });
    return { tugged: true, count: stuck.tugs };
  }

  /** 박힌 도끼를 뽑음. twisted=true면 비틀어 뽑기(추가 피해), false면 힘없이 빠짐 */
  _releaseStuckAxe(twisted) {
    const p = this.state.player;
    const stick = BALANCE.chop.felling.stick;
    const tree = this.state.entities.trees.find((t) => t.id === p.axeStuck.treeId);
    p.axeStuck = null;
    p.swingCooldown = twisted ? stick.pullSec : stick.slowReleaseSec;
    if (!twisted || tree?.state !== 'standing') {
      this.events.push({ type: 'axe_released' });
      return { released: true };
    }
    const steelTier = this.state.hearth.stage >= 4 ? 1 : 0;
    const damage = getAxePower(this.state.upgrades.axe_power, steelTier, this.state.relics) * stick.pullDamageMult;
    // 쓰러뜨리는 건 항상 다음 도끼질의 몫으로 남김
    this._damageStandingTree(tree, Math.min(damage, Math.max(0, tree.hp - 1)));
    tree.hitFlash = 0.24;
    this.events.push({
      type: 'axe_pulled',
      hitDir: tree.hitDir,
      x: tree.x,
      y: getGroundElevation(tree.x, tree.z) + getTreeNotchY(tree),
      z: tree.z,
    });
    return { pulled: true };
  }

  /**
   * 스윙 임팩트 프레임 실제 판정 & 데미지 적용
   */
  _resolveSwingImpact(swing) {
    const p = this.state.player;
    const currentTarget = this.updateTargetRaycast();
    let target = currentTarget;

    // 스윙 시작 시 조준했던 대상이 여전히 사거리 내에 있으면 우선 유지
    if (swing && swing.targetKind && swing.targetId != null) {
      const reachPad = PLAYER.reach + 0.65;
      if (swing.targetKind === 'tree') {
        const tr = this.state.entities.trees.find((t) => t.id === swing.targetId && t.state === 'standing');
        if (tr && Math.hypot(tr.x - p.x, tr.z - p.z) <= reachPad) {
          target = { kind: 'tree', id: tr.id };
        }
      } else if (swing.targetKind === 'stump') {
        const tr = this.state.entities.trees.find((t) => t.id === swing.targetId && t.state === 'stump');
        if (tr && Math.hypot(tr.x - p.x, tr.z - p.z) <= reachPad) {
          target = { kind: 'stump', id: tr.id };
        }
      } else if (swing.targetKind === 'trunk') {
        const tk = this.state.entities.trunks.find((t) => t.id === swing.targetId);
        if (tk && this._getClosestPointOnTrunk(p.x, p.z, tk).dist <= reachPad) {
          target = { kind: 'trunk', id: tk.id };
        }
      } else if (swing.targetKind === 'round') {
        const rd = this.state.entities.rounds.find((r) => r.id === swing.targetId);
        if (rd && Math.hypot(rd.x - p.x, rd.z - p.z) <= reachPad) {
          target = { kind: 'round', id: rd.id, onBlock: rd.onBlock };
        }
      } else if (swing.targetKind === 'prop') {
        const pr = this.state.entities.props.find((x) => x.id === swing.targetId && !x.collected && x.revealed);
        if (pr && Math.hypot(pr.x - p.x, pr.z - p.z) <= reachPad) {
          target = { kind: 'prop', id: pr.id, propType: pr.type };
        }
      }
    }

    const isFever = p.flameAxeFeverTimer > 0;
    const profile = swing?.profile || getAxeSwingProfile(this.state.upgrades.axe_power);
    const tierMeta = {
      axeTier: profile.tier,
      shockwaveRadius: profile.tierSpec.shockwaveRadius,
      fireSparks: Boolean(profile.tierSpec.fireSparks || isFever),
      cameraTraumaMult: profile.tierSpec.cameraTraumaMult,
      hitstopSec: profile.hitstopSec,
      glanceHitstopSec: profile.glanceHitstopSec,
    };
    const damage = this._getAxeDamage();

    if (!target || target.kind === 'hearth' || target.kind === 'hearth_rebuild' || target.kind === 'forge_station' || target.kind === 'smelt' || target.kind === 'block' || target.kind === 'block_work' || target.kind === 'block_reject' || target.kind === 'woodPiece' || target.kind === 'drop_hint') {
      this.events.push({ type: 'axe_whiff', ...tierMeta });
      return { hit: false };
    }

    if (target.kind === 'tree') {
      const tree = this.state.entities.trees.find((t) => t.id === target.id && t.state === 'standing');
      if (!tree) return { hit: false };
      const treeGy = getGroundElevation(tree.x, tree.z);
      if (tree.notchY == null) {
        const aimY = PLAYER.eyeHeight + Math.tan(p.pitch) * Math.hypot(tree.x - p.x, tree.z - p.z);
        tree.notchY = getFellingNotchY(aimY, p.y - treeGy);
      }
      const wasCreaking = isTreeCreaking(tree);
      this._damageStandingTree(tree, damage);
      tree.hitFlash = 0.36;
      tree.hitDir = Math.atan2(tree.z - p.z, tree.x - p.x);

      if (tree.hp > 0) {
        let stuck = false;
        if (p.stickCooldownHits > 0) {
          p.stickCooldownHits -= 1;
        } else {
          const hardness = getTreeHardness(tree.species || 'pine', tree.isGoldenGiant);
          stuck = Math.random() < getAxeStickChance(profile.tier, hardness);
        }
        if (stuck) {
          p.stickCooldownHits = BALANCE.chop.felling.stick.cooldownHits;
          p.axeStuck = {
            treeId: tree.id,
            elapsed: 0,
            releaseSec: getAxeStickReleaseSec(profile.tier),
            tugs: 0,              // 좌클릭 연타 횟수
            idle: 0,              // 마지막 연타 뒤 흐른 시간
          };
        }
        this.events.push({
          type: 'axe_hit',
          kind: 'tree',
          species: tree.species,
          hitDir: tree.hitDir,
          stuck,
          damageRatio: 1 - tree.hp / Math.max(1, tree.maxHp),
          x: tree.x,
          y: treeGy + getTreeNotchY(tree),
          z: tree.z,
          isCrit: false,
          ...tierMeta,
        });
        return { hit: true, felled: false };
      }

      // 나무 벌목 완료 -> 쓰러지는 연출 시작
      tree.state = 'falling';
      tree.fallProgress = 0;
      tree.fallHoldSec = BALANCE.chop.treeFallHoldSec;
      tree.fallDir = tree.hitDir;
      this.state.stats.totalTreesFelled += 1;
      this.events.push({
        type: 'tree_falling',
        id: tree.id,
        species: tree.species,
        hitDir: tree.hitDir,
        x: tree.x,
        y: treeGy + getTreeNotchY(tree),
        fibersSnapped: wasCreaking,
        z: tree.z,
        isGolden: tree.isGoldenGiant,
        ...tierMeta,
      });
      return { hit: true, felled: true };
    }

    if (target.kind === 'stump') {
      const tree = this.state.entities.trees.find((t) => t.id === target.id && t.state === 'stump');
      if (!tree) return { hit: false };
      const species = tree.species || 'pine';
      const maxStumpHp = tree.maxStumpHp || getStumpMaxHp(tree.tier, tree.isGoldenGiant, species);
      tree.maxStumpHp = maxStumpHp;
      tree.stumpHp = Math.max(0, (tree.stumpHp ?? maxStumpHp) - damage);
      tree.hitFlash = 0.24;
      const tGy = getGroundElevation(tree.x, tree.z);

      if (tree.stumpHp > 0) {
        this.events.push({
          type: 'axe_hit',
          kind: 'stump',
          species,
          damageRatio: 1 - tree.stumpHp / Math.max(1, maxStumpHp),
          x: tree.x,
          y: tGy + getTreeNotchY(tree),
          z: tree.z,
          isCrit: false,
          ...tierMeta,
        });
        return { hit: true, stumpCleared: false };
      }

      // 그루터기 완전 제거 -> 숨겨진 황금 송진 1개 또는 잔가지 소량 땔감 드롭
      tree.state = 'cleared';
      tree.stumpHp = 0;
      tree.regrowProgress = 0;
      const drop = getStumpBonusDrop(tree.tier, tree.isGoldenGiant, species);
      if (drop.type === 'resin') {
        this.state.resources.resin += drop.amount;
      } else {
        for (let i = 0; i < drop.count; i++) {
          if (this.state.entities.woodPieces.length >= WORLD.pools.maxWoodPieces) {
            this.state.entities.woodPieces.shift();
          }
          const launchAngle = getSafeWoodLaunchAngle(
            tree.x,
            tree.z,
            p.x,
            p.z,
            i,
            drop.count,
            p.yaw,
            (Math.random() - 0.5) * 0.14
          );
          const speed = 1.85 + Math.random() * 0.75;
          this.state.entities.woodPieces.push({
            id: this.nextEntityId++,
            x: tree.x + Math.cos(launchAngle) * 0.18,
            y: tGy + 0.42,
            z: tree.z + Math.sin(launchAngle) * 0.18,
            vx: Math.cos(launchAngle) * speed,
            vy: 2.6 + Math.random() * 0.85,
            vz: Math.sin(launchAngle) * speed,
            rotX: 0,
            rotY: launchAngle,
            rotZ: 0,
            pieceCount: 8,
            tier: tree.tier,
            species,
            fuel: drop.fuelPerPiece,
            isCrit: false,
            isGolden: tree.isGoldenGiant,
            isCharcoal: false,
            age: 0,
            state: 'ground',
          });
        }
      }

      this.events.push({
        type: 'stump_cleared',
        id: tree.id,
        species,
        dropType: drop.type,
        amount: drop.type === 'resin' ? drop.amount : drop.count,
        x: tree.x,
        y: tGy + 0.3,
        z: tree.z,
        ...tierMeta,
      });
      return { hit: true, stumpCleared: true, dropType: drop.type, amount: drop.type === 'resin' ? drop.amount : drop.count };
    }

    if (target.kind === 'trunk') {
      const trunk = this.state.entities.trunks.find((t) => t.id === target.id);
      if (!trunk) return { hit: false };
      const { segments, length, offsets, cutHp } = getTrunkCuts(trunk);
      const cut = swing?.cut?.trunkId === trunk.id
        ? swing.cut
        : this._planTrunkCut({ id: trunk.id, cutIndex: this._getAimedCutIndex(trunk) });
      const { cutIndex } = cut;
      const cutDamage = offsets.map((_, i) => trunk.cutDamage?.[i] || 0);
      const cutHits = offsets.map((_, i) => trunk.cutHits?.[i] || 0);
      cutDamage[cutIndex] += damage;
      cutHits[cutIndex] += 1;
      trunk.cutDamage = cutDamage;
      trunk.cutHits = cutHits;
      trunk.hitFlash = 0.24;
      const c = Math.cos(trunk.rotY);
      const s = Math.sin(trunk.rotY);
      const impact = { x: cut.x, y: cut.y, z: cut.z, cut, species: trunk.species || 'pine' };
      if (cutDamage[cutIndex] < cutHp) {
        this.events.push({
          type: 'axe_hit',
          kind: 'trunk',
          onBlock: false,
          damageRatio: cutDamage[cutIndex] / cutHp,
          ...impact,
          isCrit: false,
          ...tierMeta,
        });
        return { hit: true, bucked: false };
      }

      // 절단선 하나가 끊어짐 -> 1토막 길이는 LogRound로 튕겨 나가고, 더 긴 쪽은 짧아진 원목으로 남음
      this.state.entities.trunks.splice(this.state.entities.trunks.indexOf(trunk), 1);
      const segLen = length / segments;
      const parts = segments === 1
        ? [{ start: 0, count: 1, dir: 0 }]
        : [
            { start: 0, count: cutIndex + 1, dir: -1 },
            { start: cutIndex + 1, count: segments - cutIndex - 1, dir: 1 },
          ];
      // 양쪽 다 원목으로 남으면 잘린 틈이 보이도록 벌림
      const gap = parts.every((part) => part.count > 1) ? 0.13 : 0;
      let count = 0;
      for (const part of parts) {
        const offset = -length * 0.5 + (part.start + part.count * 0.5) * segLen + part.dir * gap;
        const px = trunk.x + c * offset;
        const pz = trunk.z + s * offset;
        if (part.count === 1) {
          count += 1;
          this._launchLogRound(trunk, px, pz, part.dir);
          continue;
        }
        this.state.entities.trunks.push({
          ...trunk,
          id: this.nextEntityId++,
          x: px,
          z: pz,
          roundsLeft: part.count,
          length: segLen * part.count,
          maxHp: cutHp * (part.count - 1),
          cutDamage: cutDamage.slice(part.start, part.start + part.count - 1),
          cutHits: cutHits.slice(part.start, part.start + part.count - 1),
        });
      }
      this.events.push({ type: 'trunk_bucked', count, remaining: segments - count, ...impact, onBlock: false, ...tierMeta });
      return { hit: true, bucked: true, count };
    }

    if (target.kind === 'round') {
      const round = this.state.entities.rounds.find((r) => r.id === target.id);
      if (!round) return null;

      // 현장 절단 금지: 반드시 모탕 위(onBlock === true)에서만 분할 가능
      const onBlock = Boolean(round.onBlock);
      if (!onBlock) {
        const rGy = getGroundElevation(round.x, round.z);
        this.events.push({
          type: 'axe_bounce',
          kind: 'round',
          reason: 'must_use_block',
          message: '[E]로 들어 모탕으로 옮기세요',
          x: round.x,
          y: rGy + 0.35,
          z: round.z,
          ...tierMeta,
        });
        return { hit: false, blocked: true, reason: 'must_use_block' };
      }

      if (isManualSplitForced(this.state.automation)) {
        // 다른 곳을 향해 휘두르던 도끼가 모탕 위 토막에 닿아도 쪼개지지 않음
        this.events.push({ type: 'axe_whiff', ...tierMeta });
        return { hit: false };
      }

      const result = this._strikeBlockRound(round, 'light', { yaw: p.yaw });
      if (result.split) {
        // 모탕 옆 대기 중이던 다음 토막이 있으면 자동으로 모탕 위로 슬라이드 안착
        this._advanceBlockQueue();
        // popAnim이 1을 넘는 동안(약 0.25초)은 숨겨 날아가는 조각과 겹치지 않게 함
        const nextRound = this.state.entities.rounds.find((r) => r.onBlock);
        if (nextRound) nextRound.popAnim = 1.95;
      }
      return result;
    }

    if (target.kind === 'prop') {
      const prop = this.state.entities.props.find((pr) => pr.id === target.id && !pr.collected);
      if (!prop) return null;

      if (prop.type === 'stone' || prop.type === 'scrap') {
        prop.hp = Math.max(0, prop.hp - damage);
        prop.hitFlash = 0.22;
        const pGy = getGroundElevation(prop.x, prop.z);
        if (prop.hp > 0) {
          this.events.push({
            type: 'axe_hit',
            kind: prop.type,
            damageRatio: 1 - prop.hp / Math.max(1, prop.maxHp),
            x: prop.x,
            y: pGy + 0.3,
            z: prop.z,
            isCrit: false,
            ...tierMeta,
          });
          return { hit: true, collected: false };
        }
        prop.collected = true;
        prop.respawnSec = BALANCE.scrapVein.respawnSec;
        const shardCount = 3;
        const baseAmt = Math.floor(prop.amount / shardCount);
        const remAmt = prop.amount - baseAmt * shardCount;
        for (let i = 0; i < shardCount; i++) {
          const ang = (i / shardCount) * Math.PI * 2 + Math.random() * 0.5;
          const spd = 1.6 + Math.random() * 0.9;
          this.state.entities.mineralShards.push({
            id: this.nextEntityId++,
            propType: prop.type,
            amount: baseAmt + (i === 0 ? remAmt : 0),
            x: prop.x + Math.cos(ang) * 0.12,
            y: pGy + 0.32,
            z: prop.z + Math.sin(ang) * 0.12,
            vx: Math.cos(ang) * spd,
            vy: 2.8 + Math.random() * 1.1,
            vz: Math.sin(ang) * spd,
            rotX: Math.random() * 3,
            rotY: Math.random() * 3,
            age: 0,
            state: 'ground',
            pullT: 0,
            pullStartX: 0,
            pullStartY: 0,
            pullStartZ: 0,
          });
        }
        this.events.push({ type: 'prop_broken', propType: prop.type, amount: prop.amount, x: prop.x, y: pGy + 0.3, z: prop.z, ...tierMeta });
        return { hit: true, broken: true, collected: true };
      }

      if (prop.type === 'canister') {
        this._detonateCanister(prop);
        return { hit: true, exploded: true };
      }
    }

    this.events.push({ type: 'axe_whiff', ...tierMeta });
    return { hit: false };
  }

  _getQueuedSlotPosition(slotIdx) {
    const baseAngle = Math.PI * 0.62;
    const angle = baseAngle + slotIdx * 0.56;
    const radius = 1.28;
    return {
      x: WORLD.blockPos.x + Math.cos(angle) * radius,
      z: WORLD.blockPos.z + Math.sin(angle) * radius,
    };
  }

  _relayoutBlockQueue() {
    const queued = this.state.entities.rounds.filter((r) => !r.onBlock && r.onBlockQueue);
    for (let i = 0; i < queued.length; i++) {
      const pos = this._getQueuedSlotPosition(i);
      queued[i].x = pos.x;
      queued[i].z = pos.z;
    }
  }

  /** 모탕 다음 차례 토막: 대기열에 쌓아 둔 것 우선, 없으면 반경 안에서 가장 가까운 토막 */
  _findQueuedBlockRound() {
    let best = null;
    let bestDist = BALANCE.chop.blockWork.queueRadiusM;
    for (const r of this.state.entities.rounds) {
      if (r.onBlock) continue;
      if (r.onBlockQueue) return r;
      const d = Math.hypot(r.x - WORLD.blockPos.x, r.z - WORLD.blockPos.z);
      if (d <= bestDist) {
        bestDist = d;
        best = r;
      }
    }
    return best;
  }

  _advanceBlockQueue() {
    if (this.state.entities.rounds.some((r) => r.onBlock)) return;

    const queued = this._findQueuedBlockRound();
    if (queued) {
      queued.onBlock = true;
      queued.onBlockQueue = false;
      queued.x = WORLD.blockPos.x;
      queued.z = WORLD.blockPos.z;
      queued.popAnim = 1.0;
      this._relayoutBlockQueue();
    }
  }

  /** 빛나는 전용 전리품이 그루터기에서 쓰러진 반대쪽으로 튀어나옴 */
  _dropRareLoot(tree, itemId) {
    const ang = tree.fallDir + Math.PI + (Math.random() - 0.5) * 1.6;
    const y = this._getTrunkSurfaceY(tree) + getTreeNotchY(tree);
    this.state.entities.mineralShards.push({
      id: this.nextEntityId++,
      propType: 'rare',
      itemId,
      amount: 1,
      x: tree.x,
      y,
      z: tree.z,
      vx: Math.cos(ang) * 1.5,
      vy: 4.2,
      vz: Math.sin(ang) * 1.5,
      rotX: 0,
      rotY: 0,
      age: 0,
      state: 'ground',
      pullT: 0,
      pullStartX: 0,
      pullStartY: 0,
      pullStartZ: 0,
    });
    this.events.push({ type: 'rare_dropped', itemId, x: tree.x, y, z: tree.z });
  }

  /** 원목에서 끊어진 토막 하나를 절단면 바깥쪽으로 튕겨냄 (누운 채 튀어 올라 빙글 돌며 세워져 착지) */
  _launchLogRound(trunk, x, z, dir) {
    const species = trunk.species || 'pine';
    const c = Math.cos(trunk.rotY);
    const s = Math.sin(trunk.rotY);
    // 플레이어 반대편으로 튕겨 다음 절단선을 가리지 않게 함
    const p = this.state.player;
    const side = (p.x - trunk.x) * -s + (p.z - trunk.z) * c > 0 ? -1 : 1;
    const { roundBuckSpeedMin, roundBuckSpeedMax, roundBuckUpVelMin, roundBuckUpVelMax } = BALANCE.chop;
    const lateral = side * (roundBuckSpeedMin + Math.random() * (roundBuckSpeedMax - roundBuckSpeedMin));
    const axial = dir * BALANCE.chop.roundBuckAxialSpeed;
    const roundHp = getRoundMaxHp(trunk.tier, trunk.isGoldenGiant, this.state.world.unlockedZone, species);
    this.state.entities.rounds.push({
      id: this.nextEntityId++,
      x,
      y: getGroundElevation(x, z) + 0.28,
      z,
      vx: -s * lateral + c * axial,
      vy: roundBuckUpVelMin + Math.random() * (roundBuckUpVelMax - roundBuckUpVelMin),
      vz: c * lateral + s * axial,
      layYaw: trunk.rotY + (dir < 0 ? Math.PI : 0), // 날아가는 쪽으로 구르도록
      rollAngle: BALANCE.chop.bucking.roundSpinRad,
      rollSpeed: 0,
      tier: trunk.tier,
      species,
      isGoldenGiant: trunk.isGoldenGiant,
      hp: roundHp,
      maxHp: roundHp,
      grainAngle: (Math.random() * Math.PI) - Math.PI * 0.5,
      onBlock: false,
      onBlockQueue: false,
      popAnim: 1.0,
    });
  }

  /**
   * 토막을 결(grainAngle) 방향으로 갈라 조각을 원래 자리에 맞춰 배치하고 결의 양옆으로 튕겨냄.
   * Perfect(isCrit)는 카메라 반대쪽과 좌우로 펼쳐지는 부채꼴로 더 높이 튕김.
   * 조각은 splitOpenSec 동안 대기하고, 그동안 렌더러가 토막이 벌어지는 모습을 보여줌
   */
  _spawnSplitPieces(round, { pieceCount, fuel, isCrit, isCharcoal }) {
    const p = this.state.player;
    const pieces = this.state.entities.woodPieces;
    const originX = WORLD.blockPos.x;
    const originZ = WORLD.blockPos.z;
    const originY = getGroundElevation(originX, originZ) + 0.88;
    const wedge = (Math.PI * 2) / pieceCount;
    // 결 방향은 (sin, cos) 기준, 조각 배치 각도는 (cos, sin) 기준
    const cutAngle = Math.PI * 0.5 - round.grainAngle;
    const normalX = -Math.sin(cutAngle);
    const normalZ = Math.cos(cutAngle);
    const awayLen = Math.hypot(originX - p.x, originZ - p.z) || 1;
    const awayX = (originX - p.x) / awayLen;
    const awayZ = (originZ - p.z) / awayLen;

    for (let i = 0; i < pieceCount; i++) {
      if (pieces.length >= WORLD.pools.maxWoodPieces) pieces.shift();
      const startAngle = cutAngle + i * wedge;
      const midAngle = startAngle + wedge * 0.5;
      const side = i < pieceCount / 2 ? 1 : -1;
      const speed = 1.5 + Math.random() * 0.6;
      const along = Math.cos(midAngle - cutAngle) * speed * 0.5 + (Math.random() - 0.5) * 0.3;
      let vx = normalX * side * speed + Math.cos(cutAngle) * along;
      let vz = normalZ * side * speed + Math.sin(cutAngle) * along;
      if (isCrit) {
        const off = Math.atan2(Math.sin(midAngle - cutAngle), Math.cos(midAngle - cutAngle));
        const fanAngle = cutAngle + off * 0.46;
        const fanSpeed = 1.9 + Math.random() * 0.6;
        vx = Math.cos(fanAngle) * fanSpeed;
        vz = Math.sin(fanAngle) * fanSpeed;
      }
      // 조각이 카메라로 날아오지 않도록 플레이어 쪽 속도 성분만 제거
      const push = Math.max(0, 0.25 - (vx * awayX + vz * awayZ));
      vx += awayX * push;
      vz += awayZ * push;
      pieces.push({
        id: this.nextEntityId++,
        x: originX + Math.cos(midAngle) * 0.16 + normalX * side * 0.07,
        y: originY,
        z: originZ + Math.sin(midAngle) * 0.16 + normalZ * side * 0.07,
        vx,
        vy: (isCrit ? 3.1 : 2.6) + Math.random() * 0.9,
        vz,
        rotX: 0,
        rotY: -startAngle,
        rotZ: 0,
        rotSpeedX: side * (6.0 + Math.random() * 4.5),
        rotSpeedZ: -side * (4.5 + Math.random() * 4.0),
        holdSec: BALANCE.chop.splitOpenSec,
        pieceCount,
        tier: round.tier,
        species: round.species || 'pine',
        fuel,
        isCrit,
        isGolden: round.isGoldenGiant,
        isCharcoal,
        age: 0,
        state: 'ground',
      });
    }
    // 타격 파편은 토막 속이 아니라 윗면에서 튀도록 윗면 높이를 반환
    return { originX, originY: originY + 0.28, originZ };
  }

  _autoSplitOneBlockRound() {
    if (this.state.blockWork.active) return false; // 손으로 작업 중인 토막은 건드리지 않음
    let targetRound = this.state.entities.rounds.find((r) => r.onBlock && !r.isGoldenGiant);
    if (!targetRound) {
      targetRound = this.state.entities.rounds.find((r) => r.onBlockQueue && !r.isGoldenGiant);
    }
    if (!targetRound) return false;

    const idx = this.state.entities.rounds.indexOf(targetRound);
    if (idx >= 0) this.state.entities.rounds.splice(idx, 1);

    const pieceCount = getEffectiveSplitPieces(this.getActiveSplitLevel(), this.state.upgrades.axe_power);
    const species = targetRound.species || 'pine';
    const fuelPerPiece = getFuelPerPiece(targetRound.tier, false, true, this.state.relics, species);
    this.state.stats.totalLogsSplit += 1;

    const p = this.state.player;
    const originX = WORLD.blockPos.x;
    const originZ = WORLD.blockPos.z;
    const originY = getGroundElevation(originX, originZ) + 0.92;

    for (let i = 0; i < pieceCount; i++) {
      if (this.state.entities.woodPieces.length >= WORLD.pools.maxWoodPieces) {
        this.state.entities.woodPieces.shift();
      }
      const midAngle = getSafeWoodLaunchAngle(
        originX,
        originZ,
        p.x,
        p.z,
        i,
        pieceCount,
        p.yaw,
        (Math.random() - 0.5) * 0.12
      );
      const speed = 1.15 + Math.random() * 0.55;
      this.state.entities.woodPieces.push({
        id: this.nextEntityId++,
        x: originX + Math.cos(midAngle) * 0.14,
        y: originY,
        z: originZ + Math.sin(midAngle) * 0.14,
        vx: Math.cos(midAngle) * speed,
        vy: 2.2 + Math.random() * 0.8,
        vz: Math.sin(midAngle) * speed,
        rotX: 0,
        rotY: midAngle,
        rotZ: 0,
        pieceCount,
        tier: targetRound.tier,
        species,
        fuel: fuelPerPiece,
        isCrit: false,
        isGolden: false,
        age: 0,
        state: 'ground',
      });
    }

    this._advanceBlockQueue();
    this.events.push({
      type: 'round_split',
      pieceCount,
      isCrit: false,
      isGolden: false,
      onBlock: true,
      resinDrop: 0,
      x: originX,
      y: originY,
      z: originZ,
    });
    return true;
  }

  _detonateCanister(rootProp) {
    if (!rootProp || rootProp.collected) return;
    const mods = getRelicModifiers(this.state.relics);
    const blastRadius = 6.0 + mods.canisterRadiusBonus;
    const queue = [rootProp];

    while (queue.length > 0) {
      const prop = queue.shift();
      if (!prop || prop.collected) continue;
      prop.collected = true;
      this.snowGrid.applyExplosionBlast(prop.x, prop.z, blastRadius, 28.0);
      this.events.push({ type: 'canister_exploded', x: prop.x, z: prop.z, radius: blastRadius });

      // 반경 내 다른 가스통이 있으면 연쇄 기폭
      for (const other of this.state.entities.props) {
        if (other.collected || other.type !== 'canister') continue;
        const d = Math.hypot(other.x - prop.x, other.z - prop.z);
        if (d <= blastRadius + 1.2 && this.snowGrid.getDepthAtWorld(other.x, other.z) < 2.2) {
          queue.push(other);
        }
      }
    }
  }

  /**
   * Stage 4+ 강철 주괴 제련
   */
  canSmeltSteel(count = 1) {
    const hearth = this.state.hearth;
    if (hearth.stage < 4) return { can: false, maxCount: 0, recipe: getSmeltRecipe(4, this.state.relics) };
    const recipe = getSmeltRecipe(hearth.stage, this.state.relics);
    const maxByScrap = Math.floor(this.state.resources.scrap / recipe.scrapCost);
    const maxByFuel = Math.floor(hearth.currentFuel / recipe.fuelCost);
    const maxCount = Math.min(maxByScrap, maxByFuel);
    return { can: maxCount >= count && count > 0, maxCount, recipe };
  }

  smeltSteel(count = 1) {
    const check = this.canSmeltSteel(1);
    if (!check.can) return 0;
    const actual = Math.min(Math.max(1, Math.floor(count)), check.maxCount);
    if (actual <= 0) return 0;

    this.state.resources.scrap -= check.recipe.scrapCost * actual;
    this.state.hearth.currentFuel -= check.recipe.fuelCost * actual;
    this.state.resources.steel += actual;
    this.state.stats.totalSteelSmelted += actual;

    this.events.push({ type: 'steel_smelted', count: actual });
    return actual;
  }

  /**
   * 생존 보급상자 개봉 -> 미보유 유물 3택 제공
   */
  openSupplyCrate(prop) {
    if (!prop || prop.collected || prop.type !== 'crate') return [];
    prop.collected = true;
    this.state.stats.cratesOpened += 1;

    const pool = RELICS.filter((r) => !this.state.relics.includes(r.id));
    const shuffled = pool.slice().sort(() => Math.random() - 0.5);
    const choices = shuffled.slice(0, 3).map((r) => r.id);

    if (choices.length > 0) {
      this.state.pendingRelicChoices = choices;
      this.events.push({ type: 'crate_opened', choices, x: prop.x, z: prop.z });
    } else {
      // 모든 유물을 이미 수집한 경우 송진 & 강철 보너스 지급
      this.state.resources.resin += 25;
      this.state.resources.steel += 10;
      this.events.push({ type: 'prop_collected', propType: 'crate_bonus', amount: 25, x: prop.x, z: prop.z });
    }
    return choices;
  }

  chooseRelic(relicId) {
    if (!this.state.pendingRelicChoices.includes(relicId)) return false;
    if (!this.state.relics.includes(relicId)) {
      this.state.relics.push(relicId);
    }
    this.state.pendingRelicChoices = [];
    this.events.push({ type: 'relic_chosen', relicId });
    return true;
  }

  /**
   * 모탕 스탠딩 작업 모드: [E]로 진입해 좌클릭을 눌러 충전하고 떼는 순간 강타.
   * 반경 안에 대기 토막이 있는 한 시점을 유지하며 이어서 쪼갬
   */
  enterBlockWork() {
    const p = this.state.player;
    const seated = this.state.entities.rounds.some((r) => r.onBlock);
    if (p.carryTrunks.length > 0 || (!seated && !this._findQueuedBlockRound())) return false;
    this.state.blockWork = {
      ...createInitialState().blockWork,
      active: true,
      yaw: Math.atan2(WORLD.blockPos.x - p.x, WORLD.blockPos.z - p.z),
      refillTimer: seated ? 0 : this._getBlockRefillSec(),
    };
    p.pendingSwing = null;
    this.events.push({ type: 'block_work_enter' });
    return true;
  }

  exitBlockWork() {
    if (!this.state.blockWork.active) return false;
    this.state.blockWork = createInitialState().blockWork;
    this.events.push({ type: 'block_work_exit' });
    return true;
  }

  _getBlockRefillSec() {
    return getBlockRhythm('good', this.state.upgrades.axe_power).refillSec;
  }

  _isBlockWorkReady() {
    const work = this.state.blockWork;
    return work.active && !work.pendingStrike && work.refillTimer <= 0 && work.exitTimer <= 0
      && this.state.player.swingCooldown <= 0
      && this.state.entities.rounds.some((r) => r.onBlock);
  }

  /** 좌클릭 누름. 아직 준비 중이면 누른 채 기다렸다가 준비되는 즉시 충전 시작 */
  pressBlockWork() {
    const work = this.state.blockWork;
    if (!work.active || work.held) return false;
    work.held = true;
    if (this._isBlockWorkReady()) work.charge = { t: 0, p: 0, overSec: 0 };
    return true;
  }

  /** 좌클릭 뗌. 지금까지 누른 시간으로 판정해 내려침 (최소 충전 미달이면 도끼만 들썩이고 취소) */
  releaseBlockWork() {
    const work = this.state.blockWork;
    if (!work.held) return null;
    work.held = false;
    const isForced = isManualSplitForced(this.state.automation);
    if (!work.charge) {
      if (!isForced) work.tapBufferSec = BALANCE.chop.blockWork.tapBufferSec;
      return null;
    }
    const grade = getChargeGrade(work.charge.t, this.state.upgrades.charge_mastery);
    if (grade === 'light' && isForced) {
      work.charge = null;
      this.events.push({ type: 'block_charge_abort' });
      return { aborted: true };
    }
    return this._startBlockStrike(grade);
  }

  /** 창 전환 등으로 입력이 끊기면 내려치지 않고 충전만 취소 */
  cancelBlockCharge() {
    this.state.blockWork.held = false;
    this.state.blockWork.charge = null;
    this.state.blockWork.tapBufferSec = 0;
  }

  _startBlockStrike(grade) {
    const work = this.state.blockWork;
    const spec = BALANCE.chop.blockWork.grades[grade];
    const power = work.charge?.p || 0;
    const impactDelay = spec.raiseSec + spec.strikeSec;
    const { recoverSec } = getBlockRhythm(grade, this.state.upgrades.axe_power);
    work.held = false; // 과충전으로 저절로 내려친 뒤에는 다시 눌러야 충전
    work.charge = null;
    work.tapBufferSec = 0;
    work.pendingStrike = { grade, timer: impactDelay };
    this.state.player.swingCooldown = impactDelay + recoverSec;
    this.events.push({ type: 'block_strike_start', grade, power, impactDelay, recoverSec });
    return { started: true, grade, power, impactDelay };
  }

  _resolveBlockStrike(grade) {
    const work = this.state.blockWork;
    const round = this.state.entities.rounds.find((r) => r.onBlock);
    if (!round) return null;
    work.combo = grade === 'perfect' ? work.combo + 1 : 0;
    const result = this._strikeBlockRound(round, grade, { yaw: work.yaw, combo: work.combo, strikeGrade: grade });
    if (result.split) {
      if (this._findQueuedBlockRound()) work.refillTimer = this._getBlockRefillSec();
      else work.exitTimer = BALANCE.chop.blockWork.exitDelaySec;
    }
    return result;
  }

  /** 모탕 위 토막 타격 공통 처리 (쐐기 해금 후 가벼운 스윙 + 작업 모드 강타). Good·Perfect는 HP와 상관없이 한 방에 분할 */
  _strikeBlockRound(round, grade, { yaw, combo = 0, strikeGrade = null }) {
    const isFever = this.state.player.flameAxeFeverTimer > 0;
    const isPerfect = grade === 'perfect';
    const profile = getAxeSwingProfile(this.state.upgrades.axe_power);
    const meta = {
      strikeGrade,
      combo,
      species: round.species || 'pine',
      axeTier: profile.tier,
      shockwaveRadius: profile.tierSpec.shockwaveRadius,
      fireSparks: Boolean(profile.tierSpec.fireSparks || isFever),
      cameraTraumaMult: profile.tierSpec.cameraTraumaMult,
      hitstopSec: profile.hitstopSec,
      glanceHitstopSec: profile.glanceHitstopSec,
    };
    round.grainAngle = yaw; // 도끼가 들어온 방향으로 갈라짐
    round.hp = Math.max(0, round.hp - getBlockStrikeDamage(grade, this._getAxeDamage(), round.maxHp));

    if (round.hp > 0) {
      this.events.push({
        type: 'axe_hit',
        kind: 'round',
        onBlock: true,
        damageRatio: 1 - round.hp / Math.max(1, round.maxHp),
        x: round.x,
        y: getGroundElevation(round.x, round.z) + 1.14,
        z: round.z,
        ...meta,
      });
      return { hit: true, split: false, grade, combo };
    }

    this.state.entities.rounds.splice(this.state.entities.rounds.indexOf(round), 1);
    const pieceCount = getBlockStrikePieces(grade, this.getActiveSplitLevel(), this.state.upgrades.axe_power);
    const comboMult = getPerfectComboMult(combo);
    const fuel = getFuelPerPiece(round.tier, isPerfect, true, this.state.relics, meta.species)
      * comboMult * (isFever ? BALANCE.hearth.feverCharcoalFuelMult : 1.0);
    const resinDrop = getResinDrop(round.tier, isPerfect, round.isGoldenGiant, this.state.world.unlockedZone, this.state.relics);
    this.state.resources.resin += resinDrop;
    this.state.stats.totalLogsSplit += 1;
    if (isPerfect) this.state.stats.totalCrits += 1;

    const { originX, originY, originZ } = this._spawnSplitPieces(round, {
      pieceCount,
      fuel,
      isCrit: isPerfect,
      isCharcoal: isFever,
    });
    this.events.push({
      type: 'round_split',
      roundId: round.id,
      pieceCount,
      isCrit: isPerfect,
      isCharcoal: isFever,
      isGolden: round.isGoldenGiant,
      onBlock: true,
      comboMult,
      resinDrop,
      x: originX,
      y: originY,
      z: originZ,
      ...meta,
    });
    return { hit: true, split: true, grade, combo, comboMult, pieceCount, resinDrop, isCrit: isPerfect, isCharcoal: isFever, onBlock: true };
  }

  _updateBlockWork(dt) {
    const work = this.state.blockWork;
    if (!work.active) return;
    const spec = BALANCE.chop.blockWork;
    work.tapBufferSec = Math.max(0, work.tapBufferSec - dt);

    if (work.pendingStrike) {
      work.pendingStrike.timer -= dt;
      if (work.pendingStrike.timer <= 0) {
        const { grade } = work.pendingStrike;
        work.pendingStrike = null;
        this._resolveBlockStrike(grade);
      }
      return;
    }
    if (work.exitTimer > 0) {
      work.exitTimer -= dt;
      if (work.exitTimer <= 0) this.exitBlockWork();
      return;
    }
    if (work.refillTimer > 0) {
      work.refillTimer = Math.max(0, work.refillTimer - dt);
      // 안착 직전에 토막을 모탕으로 옮기고, 남은 시간 동안 렌더러가 날아오르는 궤적을 그림
      if (work.refillTimer <= spec.refillHopSec && !work.refillFrom) {
        const next = this._findQueuedBlockRound();
        if (next) work.refillFrom = { x: next.x, z: next.z };
        this._advanceBlockQueue();
        if (next) next.popAnim = 0;
      }
      if (work.refillTimer <= 0) {
        work.refillFrom = null;
        const seated = this.state.entities.rounds.find((r) => r.onBlock);
        if (seated) this.events.push({ type: 'block_round_refilled', roundId: seated.id, x: seated.x, z: seated.z });
      }
      return;
    }
    if (!this.state.entities.rounds.some((r) => r.onBlock)) {
      work.charge = null;
      if (this._findQueuedBlockRound()) work.refillTimer = this._getBlockRefillSec();
      else this.exitBlockWork();
      return;
    }

    if (work.charge) {
      const { charge } = work;
      const level = this.state.upgrades.charge_mastery;
      const wasFull = charge.p >= 1;
      charge.t += dt;
      charge.p = getChargeProgress(charge.t, level);
      if (wasFull) charge.overSec += dt;
      if (charge.overSec > spec.charge.overSec) this._startBlockStrike('over');
    } else if (this._isBlockWorkReady()) {
      // 준비 전에 미리 누르고 있었으면 충전 시작, 짧게 눌렀다 뗐으면(쐐기 해금 후) 가벼운 스윙
      if (work.tapBufferSec > 0) this._startBlockStrike('light');
      else if (work.held) work.charge = { t: 0, p: 0, overSec: 0 };
    }
  }

  getHearthFeedTarget(stage = this.state.hearth.stage) {
    const hGy = getGroundElevation(WORLD.hearthPos.x, WORLD.hearthPos.z);
    if (stage === 3) return { x: WORLD.hearthPos.x, y: hGy + 1.0, z: WORLD.hearthPos.z + 0.5, arc: 0.3 };
    if (stage === 4) return { x: WORLD.hearthPos.x, y: hGy + 1.4, z: WORLD.hearthPos.z + 0.1, arc: 0.6 };
    if (stage >= 5) {
      const s = BALANCE.hearth.boilerScale;
      return { x: WORLD.hearthPos.x, y: hGy + 0.85 * s, z: WORLD.hearthPos.z + 0.95 * s, arc: 0.4 };
    }
    return { x: WORLD.hearthPos.x, y: hGy + 0.36, z: WORLD.hearthPos.z, arc: 1.22 };
  }

  _openFirebox(throwSec) {
    const { hearth } = this.state;
    hearth.fireboxDoorTimer = Math.max(
      hearth.fireboxDoorTimer || 0,
      BALANCE.hearth.fireboxDoorOpenMinSec,
      throwSec + BALANCE.hearth.fireboxDoorHoldSec
    );
    hearth.fireboxWasOpen = true;
  }

  /**
   * [E] / [우클릭] 컨텍스트 상호작용 (집기 / 모탕 올리기 / 모탕 작업 모드 / 내려놓기 / 열원 투입 / 개축)
   */
  performInteract() {
    if (this.state.blockWork.active) {
      this.exitBlockWork();
      return { action: 'exit_block_work' };
    }

    const p = this.state.player;
    if (p.axeStuck) this._releaseStuckAxe(false);
    const target = this.updateTargetRaycast();

    // 비버: 낮잠 깨우기(열일 모드) / 먹이 주기(파업 해제)
    if (target && target.kind === 'beaver') {
      return interactBeaver(this, target.id) || { action: 'none' };
    }

    // 0. 모탕 위 토막이나 대기 토막이 있는 모탕 앞에서 [E] -> 스탠딩 작업 모드 진입
    const aimsAtWork = target && ((target.kind === 'round' && target.onBlock) || target.kind === 'block_work');
    if (aimsAtWork && (!p.carryRounds || p.carryRounds.length === 0) && this.enterBlockWork()) {
      return { action: 'enter_block_work' };
    }

    // 1. 열원에 들고 있는 땔감 던져 넣기 (화구 문 열림 + 화구 정중앙 포물선 연속 투척)
    if (target && target.kind === 'hearth' && p.carryFirewood.length > 0) {
      const batch = mixFirewoodBySpecies(p.carryFirewood.splice(0, p.carryFirewood.length));
      const feedTarget = this.getHearthFeedTarget(this.state.hearth.stage);
      this._openFirebox(batch.length * BALANCE.hearth.tossIntervalSec + 0.28);
      this._useKindling();

      batch.forEach((piece, idx) => {
        const delayFactor = (idx * BALANCE.hearth.tossIntervalSec) / 0.28;
        this.state.entities.woodPieces.push({
          id: this.nextEntityId++,
          x: p.x + Math.sin(p.yaw) * 0.45 + (Math.random() - 0.5) * 0.22,
          y: p.y + 0.92,
          z: p.z + Math.cos(p.yaw) * 0.45 + (Math.random() - 0.5) * 0.22,
          vx: 0,
          vy: 0,
          vz: 0,
          rotX: 0,
          rotY: p.yaw,
          rotZ: 0,
          pieceCount: 4,
          tier: piece.tier,
          species: piece.species,
          fuel: piece.fuel,
          isCrit: piece.isCrit,
          isGolden: piece.isGolden,
          isCharcoal: Boolean(piece.isCharcoal),
          age: 0,
          state: 'tossed',
          tossT: -delayFactor,
          tossStartX: p.x + Math.sin(p.yaw) * 0.45,
          tossStartY: p.y + 0.92,
          tossStartZ: p.z + Math.cos(p.yaw) * 0.45,
          targetX: feedTarget.x,
          targetY: feedTarget.y,
          targetZ: feedTarget.z,
          arcHeight: feedTarget.arc,
        });
      });
      this._syncViewmodelState();
      this.events.push({ type: 'firewood_tossed', count: batch.length, stage: this.state.hearth.stage });
      return { action: 'feed_hearth', count: batch.length };
    }

    // 1-0. 산소 공급 장치 (착화 대기 중이면 즉시, 아니면 3회 조작 -> 10초 백열 연소, 해빙 2.0x)
    if (target && target.kind === 'bellows') {
      return this.pumpBellows();
    }

    // 1-1. 앞마당 3D 강화소(모루/작업대) 열기
    if (target && target.kind === 'forge_station') {
      this.events.push({ type: 'open_forge_modal' });
      return { action: 'open_forge_modal' };
    }

    // 2. 열원 개축 실행
    if (target && target.kind === 'hearth_rebuild') {
      if (this.rebuildHearth()) {
        return { action: 'rebuild_hearth' };
      }
    }

    // 2-1. Stage 4+ 모루/용광로 강철 주괴 제련
    if (target && target.kind === 'smelt') {
      const smelted = this.smeltSteel(1);
      if (smelted > 0) {
        return { action: 'smelt_steel', count: smelted };
      }
    }

    // 3. 생존 보급상자 열기 (돌 & 고철은 도끼 타격 채굴로 통합)
    if (target && target.kind === 'prop') {
      const prop = this.state.entities.props.find((pr) => pr.id === target.id && !pr.collected);
      if (prop && prop.type === 'crate') {
        const choices = this.openSupplyCrate(prop);
        return { action: 'open_crate', choices };
      }
    }

    // 4. 쓰러진 원목 어깨에 메기
    if (target && target.kind === 'trunk') {
      const cap = getMaxCarryTrunks(this.state.upgrades.haul_capacity, this.state.relics);
      if (p.carryTrunks.length < cap) {
        const idx = this.state.entities.trunks.findIndex((t) => t.id === target.id);
        if (idx >= 0) {
          const [trunk] = this.state.entities.trunks.splice(idx, 1);
          p.carryTrunks.push({
            tier: trunk.tier,
            species: trunk.species || 'pine',
            isGoldenGiant: trunk.isGoldenGiant,
            roundsLeft: trunk.roundsLeft,
            length: trunk.length,
            cutDamage: trunk.cutDamage,
            maxHp: trunk.maxHp,
          });
          this._syncViewmodelState();
          this.events.push({ type: 'pickup', item: 'trunk' });
          return { action: 'pickup_trunk' };
        }
      }
    }

    // 5. 바닥 토막을 모탕 위로 올리거나 손에 들기 (모탕 점유는 토막만 체크)
    const blockOccupied = this.state.entities.rounds.some((r) => r.onBlock);

    if (target && target.kind === 'round' && !target.onBlock) {
      const roundIdx = this.state.entities.rounds.findIndex((r) => r.id === target.id);
      if (roundIdx >= 0) {
        const round = this.state.entities.rounds[roundIdx];
        const nearBlock = Math.hypot(round.x - WORLD.blockPos.x, round.z - WORLD.blockPos.z) <= 4.2;
        if (!blockOccupied && nearBlock) {
          round.onBlock = true;
          round.onBlockQueue = false;
          round.x = WORLD.blockPos.x;
          round.z = WORLD.blockPos.z;
          round.popAnim = 1.0;
          this.events.push({ type: 'pickup', item: 'round' });
          return { action: 'place_round_on_block' };
        }
        if (p.carryTrunks.length === 0 && (!p.carryRounds || p.carryRounds.length < 1)) {
          this.state.entities.rounds.splice(roundIdx, 1);
          if (!p.carryRounds) p.carryRounds = [];
          p.carryRounds.push({
            tier: round.tier,
            species: round.species || 'pine',
            isGoldenGiant: round.isGoldenGiant,
            hp: round.hp,
            maxHp: round.maxHp,
            grainAngle: round.grainAngle,
          });
          this._syncViewmodelState();
          this.events.push({ type: 'pickup', item: 'round' });
          return { action: 'pickup_round' };
        }
      }
    }

    // 6. 들고 있는 원목(항상 바닥) 또는 토막(모탕/바닥) 일괄 내려놓기
    const dropped = this.dropCarried(target);
    if (dropped) return dropped;

    // 7. 근접 반경 내 땔감 수동 즉시 수거 폴백
    const firewoodCap = getMaxCarryFirewood(this.state.upgrades.haul_capacity, this.state.relics);
    if (p.carryFirewood.length < firewoodCap) {
      const pickupR = getPickupRadius(this.state.upgrades.haul_capacity, this.state.relics);
      let picked = 0;
      for (let i = this.state.entities.woodPieces.length - 1; i >= 0; i--) {
        if (p.carryFirewood.length >= firewoodCap) break;
        const wp = this.state.entities.woodPieces[i];
        if (wp.state !== 'ground' && wp.state !== 'pulling') continue;
        const d = Math.hypot(wp.x - p.x, wp.z - p.z);
        if (d <= pickupR) {
          this.state.entities.woodPieces.splice(i, 1);
          p.carryFirewood.push({
            tier: wp.tier,
            species: wp.species,
            fuel: wp.fuel,
            isCrit: wp.isCrit,
            isGolden: wp.isGolden,
            isCharcoal: Boolean(wp.isCharcoal),
          });
          picked++;
        }
      }
      if (picked > 0) {
        this._syncViewmodelState();
        this.events.push({ type: 'pickup', item: 'firewood', count: picked });
        return { action: 'pickup_firewood', count: picked };
      }
    }

    return null;
  }

  /** 지금 장작을 넣으면 함께 들어갈 특수 아이템 (같은 효과가 이미 타는 중이면 아껴둠) */
  _getReadyKindling() {
    return Object.keys(BALANCE.rareItems).filter((id) => {
      const { kindling } = BALANCE.rareItems[id];
      return kindling && this.state.rareItems[id] > 0 && this.state.hearth[kindling.timer] <= 0;
    });
  }

  _useKindling() {
    const { hearth, rareItems } = this.state;
    const { maxFuel } = getHearthStageSpec(hearth.stage);
    for (const itemId of this._getReadyKindling()) {
      const { kindling } = BALANCE.rareItems[itemId];
      rareItems[itemId] -= 1;
      hearth[kindling.timer] = kindling.durationSec;
      this._addFuel(maxFuel * kindling.fuelRatio, 0);
      this.events.push({ type: 'kindling_used', itemId });
    }
  }

  /** 연료를 넣으면 targetHeat는 바로 오르고, currentHeat는 riseSec에 걸쳐 따라감 (0이면 즉시) */
  _addFuel(amount, riseSec) {
    const { hearth } = this.state;
    const { maxFuel } = getHearthStageSpec(hearth.stage);
    this._stepHeat(0);
    const before = hearth.targetHeat;
    hearth.currentFuel = Math.min(maxFuel, hearth.currentFuel + amount);
    if (amount > 0) hearth.residualDecaySec = 0;
    hearth.targetHeat = getTargetHeat(hearth);
    const gain = hearth.targetHeat - before;
    if (riseSec > 0) {
      hearth.heatRiseTimer = getMergedRiseSec(before - hearth.currentHeat, hearth.heatRiseTimer, gain, riseSec);
    } else {
      hearth.currentHeat += gain;
    }
  }

  _stepHeat(dt) {
    const { hearth } = this.state;
    hearth.targetHeat = getTargetHeat(hearth);
    const riseSec = hearth.bellowsTimer > 0 ? 0 : hearth.heatRiseTimer; // 백열 연소 중에는 넣자마자 최대
    const next = stepCurrentHeat(hearth.currentHeat, hearth.targetHeat, riseSec, dt);
    hearth.currentHeat = next.currentHeat;
    hearth.heatRiseTimer = next.riseSec;
  }

  _stokePieceIntoHearth(piece) {
    // 02_BALANCE_AND_FORMULAS_v2.md 3.2: currentFuel += V_fuel AND resources.firewood += round(V_fuel) 동시 적립
    const fuelGain = piece.fuel;
    const firewoodGain = Math.max(1, Math.round(fuelGain));

    this._addFuel(fuelGain, getLogIgniteSec(piece.species));
    this._stackFirewood(piece.species || 'pine');
    this.state.hearth.stokePulseTimer = BALANCE.hearth.stokePulseDurationSec;
    this.state.resources.firewood += firewoodGain;
    this.state.stats.totalFirewoodEarned += firewoodGain;

    if (this.state.hearth.stage >= 2 && this.state.hearth.heatWaveTimer <= 0) {
      const gain = getOverdriveGainPerPiece(piece.isCrit, this.state.upgrades.overdrive_charge, this.state.relics);
      this.state.hearth.overdriveGauge = Math.min(100, this.state.hearth.overdriveGauge + gain);
    }

    this.events.push({
      type: 'piece_stoked',
      species: piece.species || 'pine',
      isCrit: piece.isCrit,
      firewoodGain,
      fuelAdded: fuelGain,
      x: WORLD.hearthPos.x,
      y: getGroundElevation(WORLD.hearthPos.x, WORLD.hearthPos.z) + 1.25,
      z: WORLD.hearthPos.z,
    });
  }

  /** 화구에 장작 하나를 쌓음. 자리가 없으면 대기열로 */
  _stackFirewood(species) {
    const { logs, speciesQueue } = this.state.hearth;
    if (logs.length < BALANCE.combustion.maxLogs) this._addFireLog(species, false);
    else if (speciesQueue.length < BALANCE.combustion.maxQueue) speciesQueue.push(species);
  }

  _addFireLog(species, onHotBed) {
    const log = {
      id: this.nextEntityId++,
      species,
      ignite: 0,
      igniteSec: getLogIgniteSec(species, onHotBed),
      burn: 0,
      age: 0,
    };
    this.state.hearth.logs.push(log);
    if (this.state.hearth.bellowsTimer > 0) this._igniteLog(log); // 백열 연소 중에는 넣자마자 붙음
  }

  _igniteLog(log) {
    log.ignite = 1;
    log.burn = BALANCE.combustion.phases.smolder;
  }

  /** 장작의 착화·연소·소멸과 수종 특성 */
  _updateFireLogs(dt) {
    const { hearth } = this.state;
    const { maxLogs, phases, traits } = BALANCE.combustion;
    hearth.resinSurgeTimer = Math.max(0, hearth.resinSurgeTimer - dt);
    hearth.oakAfterglowTimer = Math.max(0, hearth.oakAfterglowTimer - dt);

    for (let i = hearth.logs.length - 1; i >= 0; i--) {
      const log = hearth.logs[i];
      log.age += dt;
      if (log.ignite < 1) {
        log.ignite = Math.min(1, log.ignite + dt / log.igniteSec);
        log.burn = phases.smolder * log.ignite;
        continue;
      }
      log.burn += ((1 - phases.smolder) * dt) / getLogBurnSec(log.species);
      if (log.burn < 1) continue;
      hearth.oakAfterglowTimer = Math.max(hearth.oakAfterglowTimer, getWoodTraits(log.species).afterglowSec || 0);
      // 맨 위 장작이 빈자리로 내려앉음
      const top = hearth.logs.pop();
      if (top !== log) hearth.logs[i] = top;
    }
    while (hearth.logs.length < maxLogs && hearth.speciesQueue.length > 0) {
      this._addFireLog(hearth.speciesQueue.shift(), true);
    }

    const burningPine = hearth.logs.filter((l) => l.species === 'pine' && l.ignite >= 1 && l.burn < phases.ember).length;
    if (burningPine === 0) return;
    hearth.pinePopCharge += dt / getPinePopIntervalSec(burningPine);
    if (hearth.pinePopCharge < 1) return;
    hearth.pinePopCharge = (Math.random() - 0.5) * traits.pine.popJitter;
    hearth.resinSurgeTimer = traits.pine.surgeSec;
    const deviceCut = Math.min(hearth.bellowsCooldown, traits.pine.basePopCdReduce);
    hearth.bellowsCooldown -= deviceCut;
    let waveGain = 0;
    if (hearth.stage >= 2 && hearth.heatWaveTimer <= 0) {
      waveGain = Math.min(100 - hearth.overdriveGauge, getPinePopWaveGain());
      hearth.overdriveGauge += waveGain;
    }
    this.events.push({ type: 'resin_pop', deviceCut, waveGain });
  }

  /**
   * 열원 옆 산소 공급 장치의 월드 좌표
   */
  getBellowsWorldPos() {
    const off = WORLD.bellowsOffset || { x: -1.38, z: 0.38 };
    const x = WORLD.hearthPos.x + off.x;
    const z = WORLD.hearthPos.z + off.z;
    return { x, y: getGroundElevation(x, z), z };
  }

  /**
   * [E] 산소 공급 1회: currentHeat와 장작 착화를 남은 격차의 1/(6 - 한 횟수)만큼 바로 당김.
   * 6회째에 targetHeat에 닿으며 10초 백열 연소(해빙 2.0x, 쿨타임 25초)
   */
  pumpBellows() {
    const hearth = this.state.hearth;
    const { bellowsPumpsToFill, bellowsDurationSec, bellowsCooldownSec, bellowsMeltMult, bellowsMinFuelRatio } = BALANCE.hearth;
    if (hearth.bellowsTimer > 0) {
      return { ok: false, action: 'bellows_blocked', reason: 'active', remaining: hearth.bellowsTimer };
    }
    if (hearth.bellowsCooldown > 0) {
      return { ok: false, action: 'bellows_blocked', reason: 'cooldown', remaining: hearth.bellowsCooldown };
    }
    if (hearth.bellowsAnimTimer > 0) {
      hearth.bellowsQueued = true;
      return { ok: false, action: 'bellows_blocked', reason: 'stroke', remaining: hearth.bellowsAnimTimer };
    }
    this._stepHeat(0);
    if (!isFireRising(hearth) && hearth.targetHeat < bellowsMinFuelRatio) {
      this.events.push({ type: 'bellows_blocked', reason: 'low_fuel', minRatio: bellowsMinFuelRatio });
      return { ok: false, action: 'bellows_blocked', reason: 'low_fuel' };
    }

    const pull = getBellowsPullRatio(hearth.bellowsPumps);
    const heatGain = (hearth.targetHeat - hearth.currentHeat) * pull;
    const smoldering = getSmolderingLogs(hearth);
    const pumpCount = hearth.bellowsPumps + 1;
    const triggered = pumpCount >= bellowsPumpsToFill;
    hearth.currentHeat += heatGain;
    for (const log of smoldering) {
      if (triggered) this._igniteLog(log);
      else log.ignite += (1 - log.ignite) * pull;
    }
    hearth.bellowsAnimTimer = BALANCE.hearth.bellowsPumpAnimSec;
    hearth.bellowsHoldTimer = BALANCE.hearth.bellowsPumpHoldSec;
    hearth.bellowsPumps = triggered ? 0 : pumpCount;

    const bPos = this.getBellowsWorldPos();
    this.events.push({
      type: 'bellows_pumped',
      device: getOxygenDevice(hearth.stage).id,
      pumpCount,
      heatGain,
      triggered,
      x: bPos.x,
      y: bPos.y + 0.52,
      z: bPos.z,
    });
    if (triggered) {
      hearth.heatRiseTimer = 0;
      hearth.bellowsTimer = bellowsDurationSec;
      hearth.bellowsCooldown = bellowsCooldownSec;
      this.events.push({
        type: 'bellows_overburn_start',
        ignited: smoldering.length,
        duration: bellowsDurationSec,
        meltMult: bellowsMeltMult,
        cooldown: bellowsCooldownSec,
        x: WORLD.hearthPos.x,
        y: getGroundElevation(WORLD.hearthPos.x, WORLD.hearthPos.z) + 0.85,
        z: WORLD.hearthPos.z,
      });
    }
    return { ok: true, action: triggered ? 'bellows_overburn' : 'bellows_pumped', pumps: pumpCount, triggered };
  }

  /**
   * [Q] 폭염 파동(Heat Wave) 시선 방향으로 수동 발사 (Stage 2 이상)
   */
  triggerHeatWave() {
    const hearth = this.state.hearth;
    if (hearth.stage < 2 || hearth.overdriveGauge < 100 || hearth.heatWaveTimer > 0) {
      return false;
    }

    const spec = getHearthStageSpec(hearth.stage);
    const dirAngle = Math.atan2(Math.cos(this.state.player.yaw), Math.sin(this.state.player.yaw));

    hearth.overdriveGauge = 0;
    hearth.heatWaveTimer = spec.waveDuration;
    hearth.heatWaveDirAngle = dirAngle;
    this.state.player.flameAxeFeverTimer = BALANCE.hearth.feverDurationSec;

    const { power: pTotal, fuel: heatFuel } = getHearthHeat(this.state);
    const rTotal = getTotalHeatRadius(hearth.stage, this.state.upgrades.heat_radius, true, heatFuel);
    this.snowGrid.applyDirectionalPulse(WORLD.hearthPos.x, WORLD.hearthPos.z, dirAngle, rTotal * 1.15, pTotal * 4.2);

    // 폭염 파동 부채꼴 내부 매몰 가스통 자동 기폭
    for (const prop of this.state.entities.props) {
      if (prop.collected || prop.type !== 'canister') continue;
      const dx = prop.x - WORLD.hearthPos.x;
      const dz = prop.z - WORLD.hearthPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= rTotal * 1.15) {
        const ang = Math.atan2(dz, dx);
        const diff = Math.abs(Math.atan2(Math.sin(ang - dirAngle), Math.cos(ang - dirAngle)));
        if (diff <= 0.72) {
          this._detonateCanister(prop);
        }
      }
    }

    this.events.push({
      type: 'heat_wave_triggered',
      dirAngle,
      radius: rTotal * 1.15,
      originX: WORLD.hearthPos.x,
      originZ: WORLD.hearthPos.z,
      playerX: this.state.player.x,
      playerZ: this.state.player.z,
      feverDuration: BALANCE.hearth.feverDurationSec,
    });
    return true;
  }

  /**
   * [B] 간이 화톳불 비콘 현장 설치 (Stage 3 이상)
   */
  placeBeacon() {
    if (this.state.hearth.stage < 3) return false;
    const cap = 1 + this.state.upgrades.beacon_cap;
    if (this.state.hearth.beacons.length >= cap) return false;

    const p = this.state.player;
    const r = getBeaconRadius(this.state.upgrades.beacon_cap);
    const beacon = {
      id: this.nextEntityId++,
      x: p.x,
      z: p.z,
      radius: r,
    };
    this.state.hearth.beacons.push(beacon);
    this.events.push({ type: 'beacon_placed', x: beacon.x, z: beacon.z, radius: r });
    return true;
  }

  canRebuildHearth() {
    const nextStage = this.state.hearth.stage + 1;
    const def = HEARTH_REBUILDS[nextStage];
    if (!def) return { can: false, reason: '최종 단계 달성', def: null };

    if (def.requiresStones && this.state.hearth.yardStonesCollected < def.requiresStones) {
      return { can: false, reason: `앞마당 돌 수집 ${this.state.hearth.yardStonesCollected}/${def.requiresStones}`, def };
    }
    for (const [resKey, amt] of Object.entries(def.costs)) {
      if ((this.state.resources[resKey] || 0) < amt) {
        return { can: false, reason: '자원 부족', def };
      }
    }
    return { can: true, reason: '', def };
  }

  rebuildHearth() {
    const check = this.canRebuildHearth();
    if (!check.can || !check.def) return false;

    for (const [resKey, amt] of Object.entries(check.def.costs)) {
      this.state.resources[resKey] -= amt;
    }
    this.state.hearth.stage = check.def.targetStage;
    const newSpec = getHearthStageSpec(this.state.hearth.stage);
    this.state.hearth.currentFuel = Math.max(this.state.hearth.currentFuel, newSpec.maxFuel * 0.45);
    this.state.hearth.heatRiseTimer = 0;
    this._stepHeat(0);

    this.events.push({
      type: 'hearth_rebuilt',
      stage: this.state.hearth.stage,
      name: newSpec.name,
    });
    return true;
  }

  buyUpgrade(upgradeId) {
    const def = UPGRADES.find((u) => u.id === upgradeId);
    if (!def) return false;
    if (isUpgradeLocked(def, this.state)) return false;

    const curLv = getUpgradeLevel(def, this.state);
    if (curLv >= def.maxLevel) return false;

    const costs = getUpgradeCost(def, curLv);
    for (const [resKey, amt] of Object.entries(costs)) {
      if ((this.state.resources[resKey] || 0) < amt) return false;
    }
    for (const [resKey, amt] of Object.entries(costs)) {
      this.state.resources[resKey] -= amt;
    }

    if (def.beaverKey) {
      this.state.beavers.upgrades[def.beaverKey] = curLv + 1;
      syncBeaverCount(this.state.beavers);
    } else {
      this.state.upgrades[upgradeId] = curLv + 1;
    }
    if (upgradeId === 'split_tier') {
      this.state.prototypeSplitOverride = null;
    }

    this.events.push({
      type: 'upgrade_bought',
      upgradeId,
      level: curLv + 1,
    });
    return true;
  }

  /**
   * 매 프레임 전체 시뮬레이션 업데이트
   */
  update(dt, input = { forward: false, backward: false, left: false, right: false, sprint: false, jump: false }) {
    const clampedDt = Math.min(0.1, Math.max(0, dt));
    if (clampedDt <= 0) return;

    this.state.elapsedSec += clampedDt;

    // 1. 1인칭 플레이어 이동 & 눈벽 충돌
    this.updatePlayer(clampedDt, input);

    // 1-1. 예약된 도끼 스윙 임팩트 프레임 동기화 판정 & 화염 도끼 피버 / 모탕 강타 게이지
    const swingOwner = this.state.player;
    if (swingOwner.flameAxeFeverTimer > 0) {
      swingOwner.flameAxeFeverTimer = Math.max(0, swingOwner.flameAxeFeverTimer - clampedDt);
    }
    if (swingOwner.pendingSwing) {
      swingOwner.pendingSwing.timer -= clampedDt;
      if (swingOwner.pendingSwing.timer <= 0) {
        const pending = swingOwner.pendingSwing;
        swingOwner.pendingSwing = null;
        this._resolveSwingImpact(pending);
      }
    }

    const stuck = swingOwner.axeStuck;
    if (stuck) {
      stuck.elapsed += clampedDt;
      stuck.idle += clampedDt;
      const tree = this.state.entities.trees.find((t) => t.id === stuck.treeId);
      const outOfReach = !tree || Math.hypot(tree.x - swingOwner.x, tree.z - swingOwner.z) > PLAYER.reach + 0.65;
      if (stuck.idle >= stuck.releaseSec || outOfReach || tree.state !== 'standing') this._releaseStuckAxe(false);
    }

    this._updateBlockWork(clampedDt);
    this._updateDropLanding(clampedDt);

    for (const trunk of this.state.entities.trunks) {
      if (trunk.hitFlash > 0) trunk.hitFlash = Math.max(0, trunk.hitFlash - clampedDt);
    }

    // 2. 서 있는 나무 쓰러짐 애니메이션(도미노 연쇄 충격 포함) 및 해빙토 자연 재생 (새싹 성장 포함)
    const mods = getRelicModifiers(this.state.relics);
    const regrowInterval = Math.max(6, 28 / (1 + 0.14 * this.state.upgrades.tree_regrow + mods.treeRegrowSpeedBonus));
    for (const tree of this.state.entities.trees) {
      if (tree.hitFlash > 0) tree.hitFlash = Math.max(0, tree.hitFlash - clampedDt);

      if (tree.state === 'falling') {
        if (tree.fallHoldSec !== 0) {
          // 정적이 끝나는 순간 '끼이익' 소리와 함께 기울기 시작
          tree.fallHoldSec = Math.max(0, (tree.fallHoldSec ?? 0) - clampedDt);
          if (tree.fallHoldSec > 0) continue;
          this.events.push({ type: 'tree_tipping', id: tree.id, x: tree.x, z: tree.z });
        }
        tree.fallProgress += clampedDt / BALANCE.chop.treeFallSec;
        if (tree.fallProgress >= 1) {
          const species = tree.species || 'pine';
          const maxStumpHp = getStumpMaxHp(tree.tier, tree.isGoldenGiant, species);
          tree.state = 'stump';
          tree.maxStumpHp = maxStumpHp;
          tree.stumpHp = maxStumpHp;
          tree.regrowTimer = regrowInterval;
          tree.regrowProgress = 0;

          // 쓰러진 위치에 긴 원목(WholeTrunk) 생성 (그루터기와 겹치지 않도록 거리 1.55m 이상 유지하며 접근 가능한 방향으로 회전 보정)
          const fCos = Math.cos(tree.fallDir);
          const fSin = Math.sin(tree.fallDir);
          const snowAtTree = this.snowGrid.getDepthAtWorld(tree.x, tree.z);
          let chosenAngle = tree.fallDir;
          let tx = tree.x + fCos * 1.65;
          let tz = tree.z + fSin * 1.65;
          if (snowAtTree < SNOW_BARRIER_DEPTH && this.snowGrid.getDepthAtWorld(tx, tz) >= SNOW_BARRIER_DEPTH) {
            for (const angOff of [0.7, -0.7, 1.3, -1.3, 1.8, -1.8, Math.PI]) {
              const candAng = tree.fallDir + angOff;
              const cx = tree.x + Math.cos(candAng) * 1.55;
              const cz = tree.z + Math.sin(candAng) * 1.55;
              if (this.snowGrid.getDepthAtWorld(cx, cz) < SNOW_BARRIER_DEPTH) {
                chosenAngle = candAng;
                tx = cx;
                tz = cz;
                break;
              }
            }
          }
          const tMaxHp = getTrunkMaxHp(tree.tier, tree.isGoldenGiant, this.state.world.unlockedZone, species);
          this.state.entities.trunks.push({
            id: this.nextEntityId++,
            x: tx,
            z: tz,
            rotY: chosenAngle,
            tier: tree.tier,
            species,
            isGoldenGiant: tree.isGoldenGiant,
            roundsLeft: getRoundsPerTrunk(tree.tier, species),
            length: TRUNK_LENGTH,
            cutDamage: [],
            maxHp: tMaxHp,
            hitFlash: 0,
          });
          const byBeaver = tree.beaverFelledId != null;
          delete tree.beaverFelledId;
          delete tree.claimBeaverId;
          this.events.push({ type: 'trunk_spawned', x: tx, z: tz, byBeaver });
          const rareDrop = getTreeRareDrop(tree);
          if (rareDrop) this._dropRareLoot(tree, rareDrop);

          // 나무가 지면에 닿는 순간 도미노 충격 판정 & 착지 눈보라 이벤트
          const impactX = tree.x + fCos * 2.4;
          const impactZ = tree.z + fSin * 2.4;
          const dominoDmg = getDominoImpactDamage(tree.tier, tree.isGoldenGiant);
          let dominoHits = 0;
          for (const other of this.state.entities.trees) {
            if (other.id === tree.id || other.state !== 'standing') continue;
            const dx = other.x - tree.x;
            const dz = other.z - tree.z;
            const proj = dx * fCos + dz * fSin;
            const perp = Math.abs(-dx * fSin + dz * fCos);
            const inFallCorridor = proj >= 0.5 && proj <= BALANCE.chop.dominoReach && perp <= BALANCE.chop.dominoWidth;
            const nearImpact = Math.hypot(other.x - impactX, other.z - impactZ) <= BALANCE.chop.dominoImpactRadius;
            if (!inFallCorridor && !nearImpact) continue;

            dominoHits++;
            this._damageStandingTree(other, dominoDmg);
            other.hitFlash = 0.42;
            other.hitDir = tree.fallDir;
            if (other.hp <= 0) {
              other.state = 'falling';
              other.fallProgress = 0;
              other.fallHoldSec = 0.06; // 도미노는 기세가 끊기지 않게 짧게
              other.fallDir = tree.fallDir + (Math.random() - 0.5) * 0.24;
              this.state.stats.totalTreesFelled += 1;
              this.events.push({
                type: 'tree_falling',
                id: other.id,
                x: other.x,
                z: other.z,
                isGolden: other.isGoldenGiant,
                domino: true,
              });
            } else {
              this.events.push({
                type: 'axe_hit',
                kind: 'tree',
                species: other.species,
                domino: true,
                hitDir: other.hitDir,
                damageRatio: 1 - other.hp / Math.max(1, other.maxHp),
                x: other.x,
                y: getGroundElevation(other.x, other.z) + 1.0,
                z: other.z,
                isCrit: false,
              });
            }
          }
          this.events.push({
            type: 'tree_landed',
            id: tree.id,
            x: impactX,
            z: impactZ,
            fallDir: tree.fallDir,
            tier: tree.tier,
            isGolden: tree.isGoldenGiant,
            dominoHits,
          });
        }
      } else if (tree.state === 'stump' || tree.state === 'cleared') {
        if (!this.isSafeTreeSpawnPosition(tree.x, tree.z)) {
          tree.regrowProgress = 0;
          tree.regrowTimer = regrowInterval;
          continue;
        }
        const snowAtTree = this.snowGrid.getDepthAtWorld(tree.x, tree.z);
        if (snowAtTree < 0.55) {
          const regrowSec = regrowInterval * (getTreeSpeciesSpec(tree.species).regrowTimeMult || 1);
          tree.regrowProgress = Math.min(1, (tree.regrowProgress || 0) + clampedDt / regrowSec);
          tree.regrowTimer = Math.max(0, regrowSec * (1 - tree.regrowProgress));
          if (tree.regrowProgress >= 1) {
            const species = tree.species || 'pine';
            const maxStumpHp = getStumpMaxHp(tree.tier, tree.isGoldenGiant, species);
            tree.state = 'standing';
            tree.maxHp = getTreeMaxHp(tree.tier, tree.isGoldenGiant, this.state.world.unlockedZone, species);
            tree.hp = tree.maxHp;
            tree.notchY = null;
            tree.maxStumpHp = maxStumpHp;
            tree.stumpHp = maxStumpHp;
            tree.fallProgress = 0;
            tree.regrowProgress = 0;
            tree.regrowTimer = 0;
          }
        }
      }
    }

    for (const round of this.state.entities.rounds) {
      if (round.popAnim > 0) {
        round.popAnim = Math.max(0, round.popAnim - clampedDt * 3.8);
      }
      if (!round.onBlock && ((round.vy || 0) !== 0 || Math.hypot(round.vx || 0, round.vz || 0) > 0.04)) {
        const groundY = getGroundElevation(round.x, round.z);
        round.vy = (round.vy || 0) - 13.5 * clampedDt;
        round.x = Math.max(-PLAYER.worldBound, Math.min(PLAYER.worldBound, round.x + (round.vx || 0) * clampedDt));
        round.z = Math.max(-PLAYER.worldBound, Math.min(PLAYER.worldBound, round.z + (round.vz || 0) * clampedDt));
        round.y = (round.y ?? groundY) + round.vy * clampedDt;
        round.rollAngle = round.layYaw != null
          ? Math.max(0, round.rollAngle - clampedDt * BALANCE.chop.bucking.roundSpinRadPerSec)
          : (round.rollAngle || 0) + (round.rollSpeed || 0) * clampedDt;

        const nextGy = getGroundElevation(round.x, round.z);
        if (round.y <= nextGy) {
          round.y = nextGy;
          if (Math.abs(round.vy) > 0.85) {
            this.events.push({ type: 'wood_landed', x: round.x, z: round.z, speed: Math.abs(round.vy), heavy: true });
            round.vy = -round.vy * BALANCE.chop.roundBounceRestitution;
            round.vx = (round.vx || 0) * BALANCE.chop.roundBounceFriction;
            round.vz = (round.vz || 0) * BALANCE.chop.roundBounceFriction;
            round.rollSpeed = (round.rollSpeed || 0) * 0.65;
          } else {
            round.vy = 0;
            round.vx = 0;
            round.vz = 0;
            round.rollSpeed = 0;
            if (round.layYaw != null) round.rollAngle = 0;
          }
        }
      }
    }

    // 3. 바닥 땔감 물리 & 열원 투척 포물선 & pickupRadius 자동 포물선 수거(Auto-Collect)
    const pieces = this.state.entities.woodPieces;
    const p = this.state.player;
    const hearthX = WORLD.hearthPos.x;
    const hearthY = getGroundElevation(hearthX, WORLD.hearthPos.z) + 0.62;
    const hearthZ = WORLD.hearthPos.z;
    const firewoodCap = getMaxCarryFirewood(this.state.upgrades.haul_capacity, this.state.relics);
    const pickupRadius = getPickupRadius(this.state.upgrades.haul_capacity, this.state.relics);

    let pullingCount = 0;
    for (let i = 0; i < pieces.length; i++) {
      if (pieces[i].state === 'pulling') pullingCount++;
    }

    const carryTargetX = p.x - Math.cos(p.yaw) * 0.28 + Math.sin(p.yaw) * 0.32;
    const carryTargetY = p.y + 1.12;
    const carryTargetZ = p.z + Math.sin(p.yaw) * 0.28 + Math.cos(p.yaw) * 0.32;

    for (let i = pieces.length - 1; i >= 0; i--) {
      const wp = pieces[i];
      if (wp.state === 'tossed') {
        wp.tossT += clampedDt / 0.28;
        if (wp.tossT < 0) continue;
        if (wp.tossT >= 1) {
          this._stokePieceIntoHearth(wp);
          pieces.splice(i, 1);
          continue;
        }
        const t = wp.tossT;
        const tx = wp.targetX ?? hearthX;
        const ty = wp.targetY ?? hearthY;
        const tz = wp.targetZ ?? hearthZ;
        const arc = wp.arcHeight ?? 0.95;
        wp.x = wp.tossStartX + (tx - wp.tossStartX) * t;
        wp.z = wp.tossStartZ + (tz - wp.tossStartZ) * t;
        wp.y = wp.tossStartY + (ty - wp.tossStartY) * t + Math.sin(t * Math.PI) * arc;
        wp.rotX += 11 * clampedDt;
        wp.rotZ += 8 * clampedDt;
        continue;
      }

      if (wp.state === 'pulling') {
        wp.pullT += clampedDt / BALANCE.chop.autoCollectPullDurationSec;
        if (wp.pullT >= 1) {
          pieces.splice(i, 1);
          if (p.carryFirewood.length < firewoodCap) {
            p.carryFirewood.push({
              tier: wp.tier,
              species: wp.species,
              fuel: wp.fuel,
              isCrit: wp.isCrit,
              isGolden: wp.isGolden,
              isCharcoal: Boolean(wp.isCharcoal),
            });
            this._syncViewmodelState();
            this.events.push({ type: 'pickup', item: 'firewood', count: 1 });
          }
          continue;
        }
        const t = wp.pullT;
        wp.x = wp.pullStartX + (carryTargetX - wp.pullStartX) * t;
        wp.z = wp.pullStartZ + (carryTargetZ - wp.pullStartZ) * t;
        wp.y = wp.pullStartY + (carryTargetY - wp.pullStartY) * t + Math.sin(t * Math.PI) * 0.45;
        wp.rotX += 8 * clampedDt;
        wp.rotY += 10 * clampedDt;
        continue;
      }

      if (wp.holdSec > 0) {
        wp.holdSec -= clampedDt;
        continue;
      }

      wp.age += clampedDt;
      const groundY = getGroundElevation(wp.x, wp.z) + 0.14;
      if (wp.y > groundY || Math.abs(wp.vy) > 0.05) {
        wp.vy -= 13.5 * clampedDt;
        wp.x += wp.vx * clampedDt;
        wp.y += wp.vy * clampedDt;
        wp.z += wp.vz * clampedDt;
        wp.rotX += (wp.rotSpeedX ?? 5.5) * clampedDt;
        wp.rotZ += (wp.rotSpeedZ ?? 4.5) * clampedDt;

        if (wp.y <= groundY) {
          wp.y = groundY;
          if (Math.abs(wp.vy) > 0.9) {
            this.events.push({ type: 'wood_landed', x: wp.x, z: wp.z, speed: Math.abs(wp.vy), heavy: false });
            wp.vy = -wp.vy * 0.44;
            wp.vx *= 0.62;
            wp.vz *= 0.62;
          } else {
            wp.vy = 0;
            wp.vx = 0;
            wp.vz = 0;
          }
        }
      }

      // 0.7초 수거 유예 시간 후 pickupRadius 이내에서 포물선 자동 수거
      if (wp.age >= BALANCE.chop.pickupDelaySec && (p.carryFirewood.length + pullingCount) < firewoodCap) {
        const dPlayer = Math.hypot(wp.x - p.x, wp.z - p.z);
        if (dPlayer <= pickupRadius) {
          wp.state = 'pulling';
          wp.pullT = 0;
          wp.pullStartX = wp.x;
          wp.pullStartY = wp.y;
          wp.pullStartZ = wp.z;
          pullingCount++;
        }
      }
    }

    // 3-1. 깨진 돌/고철 광물 파편 바운스 & 자연 회수
    const shards = this.state.entities.mineralShards || [];
    const shardPullRadius = Math.max(pickupRadius, 4.2);
    for (let i = shards.length - 1; i >= 0; i--) {
      const sh = shards[i];
      if (sh.state === 'pulling') {
        sh.pullT += clampedDt / BALANCE.chop.autoCollectPullDurationSec;
        if (sh.pullT >= 1) {
          shards.splice(i, 1);
          if (sh.propType === 'rare') {
            this.state.rareItems[sh.itemId] += sh.amount;
            this.events.push({ type: 'rare_collected', itemId: sh.itemId, amount: sh.amount });
          } else if (sh.amount > 0) {
            if (sh.propType === 'stone') {
              this.state.hearth.yardStonesCollected += sh.amount;
            } else if (sh.propType === 'scrap') {
              this.state.resources.scrap += sh.amount;
            }
            this.events.push({ type: 'prop_collected', propType: sh.propType, amount: sh.amount, x: p.x, z: p.z });
            this.events.push({ type: 'pickup', item: sh.propType, count: sh.amount });
          }
          continue;
        }
        const t = sh.pullT;
        sh.x = sh.pullStartX + (carryTargetX - sh.pullStartX) * t;
        sh.z = sh.pullStartZ + (carryTargetZ - sh.pullStartZ) * t;
        sh.y = sh.pullStartY + (carryTargetY - sh.pullStartY) * t + Math.sin(t * Math.PI) * 0.42;
        sh.rotX += 9 * clampedDt;
        sh.rotY += 11 * clampedDt;
        continue;
      }

      sh.age += clampedDt;
      const isRare = sh.propType === 'rare';
      const groundY = isRare ? this._getTrunkSurfaceY(sh) + 0.2 : getGroundElevation(sh.x, sh.z) + 0.12;
      if (sh.y > groundY || Math.abs(sh.vy) > 0.05) {
        sh.vy -= 14.0 * clampedDt;
        sh.x += sh.vx * clampedDt;
        sh.y += sh.vy * clampedDt;
        sh.z += sh.vz * clampedDt;
        sh.rotX += 6 * clampedDt;
        sh.rotY += 5 * clampedDt;
        if (sh.y <= groundY) {
          sh.y = groundY;
          if (Math.abs(sh.vy) > 1.2) {
            sh.vy = -sh.vy * 0.28;
            sh.vx *= 0.5;
            sh.vz *= 0.5;
          } else {
            sh.vy = 0;
            sh.vx = 0;
            sh.vz = 0;
          }
        }
      }

      if (sh.age >= (isRare ? BALANCE.rareLootHoldSec : BALANCE.chop.pickupDelaySec)) {
        const dPlayer = Math.hypot(sh.x - p.x, sh.z - p.z);
        if (dPlayer <= shardPullRadius) {
          sh.state = 'pulling';
          sh.pullT = 0;
          sh.pullStartX = sh.x;
          sh.pullStartY = sh.y;
          sh.pullStartZ = sh.z;
        }
      }
    }

    // 4. 열원 연소 · 화구 문 타이머 · 자동 설비(자동 쐐기/레일 수레) · 비콘 보조 해빙 · SnowGrid 실시간 해빙
    const hearth = this.state.hearth;
    if (hearth.fireboxDoorTimer > 0) {
      hearth.fireboxDoorTimer = Math.max(0, hearth.fireboxDoorTimer - clampedDt);
      if (hearth.fireboxDoorTimer <= 0 && hearth.fireboxWasOpen) {
        hearth.fireboxWasOpen = false;
        this.events.push({ type: 'firebox_closed', stage: hearth.stage });
      }
    }
    const stageSpec = getHearthStageSpec(hearth.stage);
    const kindlingMods = getKindlingModifiers(hearth);
    const igniteMult = getSmolderingLogs(hearth).length > 0 ? BALANCE.hearth.ignitionBurnMult : 1;
    hearth.currentFuel = Math.max(0, hearth.currentFuel - getFuelBurnRate(hearth.stage) * kindlingMods.burnMult * getCombustionModifiers(hearth).decayMult * igniteMult * clampedDt);
    hearth.residualDecaySec = hearth.currentFuel > 0 ? 0 : Math.min(BALANCE.hearth.residualDecayMaxSec, hearth.residualDecaySec + clampedDt);
    this._updateFireLogs(clampedDt);
    this._stepHeat(clampedDt);
    hearth.igniteTimer = Math.max(0, hearth.igniteTimer - clampedDt);
    hearth.tinderTimer = Math.max(0, hearth.tinderTimer - clampedDt);

    const isWaveActive = hearth.heatWaveTimer > 0;
    if (isWaveActive) {
      hearth.heatWaveTimer = Math.max(0, hearth.heatWaveTimer - clampedDt);
    }
    if (hearth.stokePulseTimer > 0) {
      hearth.stokePulseTimer = Math.max(0, hearth.stokePulseTimer - clampedDt);
    }
    if (hearth.bellowsAnimTimer > 0) {
      hearth.bellowsAnimTimer = Math.max(0, hearth.bellowsAnimTimer - clampedDt);
      if (hearth.bellowsAnimTimer <= 0 && hearth.bellowsQueued) {
        hearth.bellowsQueued = false;
        this.pumpBellows();
      }
    }
    if (hearth.bellowsPumps > 0) {
      hearth.bellowsHoldTimer -= clampedDt;
      if (hearth.bellowsHoldTimer <= 0) hearth.bellowsPumps = 0;
    }
    if (hearth.bellowsTimer > 0) {
      hearth.bellowsTimer = Math.max(0, hearth.bellowsTimer - clampedDt);
    }
    if (hearth.bellowsCooldown > 0) {
      hearth.bellowsCooldown = Math.max(0, hearth.bellowsCooldown - clampedDt);
    }

    if (this.state.upgrades.auto_wedge > 0) {
      this.state.automation.wedgeTimer += clampedDt;
      const period = getAutoWedgePeriod(this.state.upgrades.auto_wedge);
      if (this.state.automation.wedgeTimer >= period) {
        this.state.automation.wedgeTimer = 0;
        this._autoSplitOneBlockRound();
      }
    }

    // 비버 일꾼단 (구출 판정 · 벌목/운반 AI · 화로 온기 반응)
    updateBeavers(this, clampedDt);

    if (this.state.upgrades.auto_cart > 0) {
      this.state.automation.cartTimer += clampedDt;
      const cartPeriod = Math.max(0.6, 3.2 - this.state.upgrades.auto_cart * 0.2);
      if (this.state.automation.cartTimer >= cartPeriod) {
        this.state.automation.cartTimer = 0;
        const looseIdx = pieces.findIndex((wp) => wp.state === 'ground' && wp.age > 0.3);
        if (looseIdx >= 0) {
          const wp = pieces[looseIdx];
          wp.state = 'tossed';
          wp.tossT = 0;
          wp.tossStartX = wp.x;
          wp.tossStartY = wp.y;
          wp.tossStartZ = wp.z;
          const feed = this.getHearthFeedTarget();
          Object.assign(wp, { targetX: feed.x, targetY: feed.y, targetZ: feed.z, arcHeight: 0.95 });
          this._openFirebox(0.28);
        }
      }
    }

    const { power: pTotal, radius: rTotal } = getHearthHeat(this.state);
    const waveMult = isWaveActive ? stageSpec.waveMult : 1.0;
    const bellowsMult = getBellowsMeltMultiplier(hearth.bellowsTimer) * kindlingMods.meltMult;

    this.snowGrid.applyHeatMelt(
      clampedDt,
      WORLD.hearthPos.x,
      WORLD.hearthPos.z,
      pTotal,
      rTotal,
      waveMult,
      isWaveActive ? hearth.heatWaveDirAngle : null,
      bellowsMult
    );

    hearth.radiusClearedRatio = this.snowGrid.getRadiusClearedRatio(WORLD.hearthPos.x, WORLD.hearthPos.z, rTotal);

    for (const beacon of hearth.beacons) {
      this.snowGrid.applyHeatMelt(
        clampedDt,
        beacon.x,
        beacon.z,
        pTotal * BALANCE.beacon.heatEfficiency,
        beacon.radius,
        1.0,
        null
      );
    }

    // 5. 노출된 돌 / 고철 / 가스통 / 생존 보급상자 상태 갱신
    for (const prop of this.state.entities.props) {
      if (prop.hitFlash > 0) prop.hitFlash = Math.max(0, prop.hitFlash - clampedDt);
      if (prop.popAnim > 0) prop.popAnim = Math.max(0, prop.popAnim - clampedDt);
      if (prop.collected && prop.type === 'scrap') this._updateScrapRespawn(prop, clampedDt);
      if (prop.collected) continue;
      const snowD = this.snowGrid.getDepthAtWorld(prop.x, prop.z);
      prop.revealed = snowD <= prop.revealDepth;
    }

    // 6. 전체 해빙률 · 남은 눈 면적(m2) · 구역 해금 · Zone 4 산문 만년설 빙벽 해빙 및 탈출 엔딩 판정
    const thawRatio = this._syncWorldSnowStats();
    const gateClearedRatio = this.snowGrid.getRadiusClearedRatio(0, -33.2, 4.5);
    this.state.world.gateIceRatio = Math.max(0, 1 - gateClearedRatio);

    if (!this.state.world.escaped && this.state.world.gateIceRatio <= 0.12 && p.z < -34.8 && Math.abs(p.x) < 4.5) {
      this.state.world.escaped = true;
      this.events.push({ type: 'game_escaped', elapsedSec: this.state.elapsedSec });
    }

    let zone = 1;
    if (thawRatio >= 0.80) zone = 4;
    else if (thawRatio >= 0.48) zone = 3;
    else if (thawRatio >= 0.18) zone = 2;
    if (zone > this.state.world.unlockedZone) {
      this.state.world.unlockedZone = zone;
      for (const tree of this.state.entities.trees) {
        if (tree.isGoldenGiant && tree.state === 'standing' && tree.hp >= tree.maxHp) {
          tree.maxHp = getTreeMaxHp(tree.tier, true, zone);
          tree.hp = tree.maxHp;
        }
      }
      this.events.push({ type: 'zone_unlocked', zone });
    }

    const { foundMaterials } = this.state.stats;
    for (const [id, amount] of Object.entries(getMaterialCounts(this.state))) {
      if (amount > 0 && !foundMaterials.includes(id)) foundMaterials.push(id);
    }

    // 7. 크로스헤어 레이캐스트 업데이트
    this.updateTargetRaycast();
  }

  saveToStorage() {
    try {
      const cleanState = {
        ...this.state,
        player: {
          ...this.state.player,
          pendingSwing: null,
          axeStuck: null,
          targetInfo: null,
        },
        blockWork: null,
      };
      const payload = {
        saveVersion: CURRENT_SAVE_VERSION,
        savedAt: Date.now(),
        state: cleanState,
        snowDepth: Array.from(this.snowGrid.depth, (v) => Math.round(v * 1000) / 1000),
      };
      const serialized = JSON.stringify(payload);

      // 기존 유효 세이브를 백업 슬롯(.bak)으로 회전 후 저장
      const prevRaw = localStorage.getItem(SAVE_KEY);
      if (prevRaw) {
        try {
          const prevParsed = JSON.parse(prevRaw);
          if (prevParsed && prevParsed.state && prevParsed.state.version === '0.2.0-fps') {
            localStorage.setItem(SAVE_BACKUP_KEY, prevRaw);
          }
        } catch {
          // 손상된 기존 데이터는 백업을 덮어쓰지 않음
        }
      }

      localStorage.setItem(SAVE_KEY, serialized);
      return true;
    } catch {
      return false;
    }
  }

  _tryParseSaveRaw(raw) {
    if (!raw) return null;
    try {
      let parsed = JSON.parse(raw);
      if (!parsed || !parsed.state || parsed.state.version !== '0.2.0-fps') return null;

      let v = Number.isInteger(parsed.saveVersion) ? parsed.saveVersion : 1;
      if (v > CURRENT_SAVE_VERSION) {
        // 미래 버전 세이브는 반쪽 로드를 막기 위해 거부
        return { rejectedNewerVersion: v };
      }

      while (v < CURRENT_SAVE_VERSION) {
        const migrateFn = SAVE_MIGRATIONS[v];
        if (!migrateFn) return null;
        parsed = migrateFn(parsed);
        v += 1;
        parsed.saveVersion = v;
      }

      if (!parsed.state.resources || !parsed.state.hearth || !parsed.state.entities) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  loadFromStorage() {
    let parsed = null;
    for (const key of [SAVE_KEY, SAVE_BACKUP_KEY]) {
      let raw = null;
      try {
        raw = localStorage.getItem(key);
      } catch {
        raw = null;
      }
      const res = this._tryParseSaveRaw(raw);
      if (res && res.rejectedNewerVersion) {
        return false;
      }
      if (res) {
        parsed = res;
        break;
      }
    }
    if (!parsed) return false;

    try {
      const fresh = createInitialState();
      this.state = {
        ...fresh,
        ...parsed.state,
        resources: { ...fresh.resources, ...parsed.state.resources },
        rareItems: { ...fresh.rareItems, ...parsed.state.rareItems },
        player: { ...fresh.player, ...parsed.state.player },
        hearth: { ...fresh.hearth, ...parsed.state.hearth },
        entities: { ...fresh.entities, ...parsed.state.entities },
        world: { ...fresh.world, ...parsed.state.world },
        upgrades: { ...fresh.upgrades, ...parsed.state.upgrades },
        stats: { ...fresh.stats, ...(parsed.state.stats || {}) },
        beavers: normalizeBeaverState(parsed.state.beavers),
      };
      // 비버가 노리던 나무·원목 표시는 다시 찾게 비움
      for (const t of [...this.state.entities.trees, ...this.state.entities.trunks]) {
        delete t.claimBeaverId;
        delete t.beaverFelledId;
      }

      if (!Array.isArray(this.state.entities.mineralShards)) {
        this.state.entities.mineralShards = [];
      }
      this.state.player.pendingSwing = null;
      this.state.player.axeStuck = null;
      this.state.blockWork = { ...fresh.blockWork };
      delete this.state.minigame;
      // 예전 '나무결 정밀 감각' 레벨을 '강타 숙련'으로 이어받음
      const { crit_mastery: oldMastery = 0, ...upgrades } = this.state.upgrades;
      const masteryMax = UPGRADES.find((u) => u.id === 'charge_mastery').maxLevel;
      upgrades.charge_mastery = Math.min(masteryMax, Math.max(upgrades.charge_mastery, oldMastery));
      for (const def of UPGRADES) if (!def.beaverKey) upgrades[def.id] = Math.min(def.maxLevel, upgrades[def.id] || 0); // 상한이 낮아진 강화
      this.state.upgrades = upgrades;
      // 앞마당 돌 하나를 화로 오른쪽 앞으로 옮김 (아직 안 캔 돌만)
      const movedStone = this.state.entities.props.find((pr) => pr.type === 'stone' && !pr.collected && pr.x === 2.4 && pr.z === -1.8);
      if (movedStone) Object.assign(movedStone, { x: 3.4, z: -0.6 });
      for (const tk of this.state.entities.trunks) {
        delete tk.onBlock;
      }
      this._syncViewmodelState();
      for (const pr of this.state.entities.props) {
        if (pr.type === 'stone' && !pr.collected && (pr.maxHp || 1) <= 1) {
          pr.hp = BALANCE.chop.stoneNodeHp;
          pr.maxHp = BALANCE.chop.stoneNodeHp;
        }
      }
      // 불러온 엔티티와 새로 생기는 엔티티의 id가 겹치지 않게 함
      const savedIds = [...Object.values(this.state.entities).flat(), ...this.state.hearth.logs].map((e) => e.id || 0);
      this.nextEntityId = Math.max(this.nextEntityId, ...savedIds.map((id) => id + 1));
      const templateTrees = createInitialEntities(this.state.world.unlockedZone).trees;
      // 희귀 수종이 없던 시절의 세이브에는 희귀 나무를 새로 심음
      for (const tpl of templateTrees) {
        if (!getTreeSpeciesSpec(tpl.species).rare) continue;
        if (this.state.entities.trees.some((t) => Math.hypot(t.x - tpl.x, t.z - tpl.z) <= 0.6)) continue;
        this.state.entities.trees.push({ ...tpl, id: this.nextEntityId++ });
      }
      const fallbackSpeciesPool = ['pine', 'birch', 'oak', 'deadwood'];
      this.state.entities.trees.forEach((tree, idx) => {
        if (!tree.species) {
          const matched = templateTrees.find(
            (tpl) => Math.hypot(tpl.x - tree.x, tpl.z - tree.z) <= 0.6
          );
          tree.species = matched
            ? matched.species
            : (tree.isGoldenGiant ? 'pine' : fallbackSpeciesPool[idx % fallbackSpeciesPool.length]);
          if (tree.state === 'standing' && tree.hp >= tree.maxHp) {
            const updatedMax = getTreeMaxHp(tree.tier, Boolean(tree.isGoldenGiant), this.state.world.unlockedZone, tree.species);
            tree.maxHp = updatedMax;
            tree.hp = updatedMax;
          }
        }
        if (tree.maxStumpHp == null) {
          tree.maxStumpHp = getStumpMaxHp(tree.tier, tree.isGoldenGiant, tree.species);
        }
        if (tree.stumpHp == null) {
          tree.stumpHp = tree.state === 'cleared' ? 0 : tree.maxStumpHp;
        }
        if (tree.isGoldenGiant && tree.state === 'standing' && this.state.world.unlockedZone < 4 && tree.maxHp > 260) {
          const newMax = getTreeMaxHp(tree.tier, true, this.state.world.unlockedZone, tree.species);
          if (tree.hp >= tree.maxHp) tree.hp = newMax;
          tree.maxHp = newMax;
        }
      });

      if (Array.isArray(parsed.snowDepth) && parsed.snowDepth.length === this.snowGrid.depth.length) {
        for (let i = 0; i < this.snowGrid.depth.length; i++) {
          this.snowGrid.depth[i] = Math.max(0, Number(parsed.snowDepth[i]) || 0);
        }
        this.snowGrid.anyDirty = true;
      }
      this._syncWorldSnowStats();
      return true;
    } catch {
      return false;
    }
  }

  resetStorage() {
    try {
      localStorage.removeItem(SAVE_KEY);
      localStorage.removeItem(SAVE_BACKUP_KEY);
    } catch {
      // ignore
    }
    this.state = createInitialState();
    this.snowGrid.reset();
    this._seedInitialWorld();
    this.events.length = 0;
    this.events.push({ type: 'game_reset' });
    return true;
  }

  /** 원목을 놓으려는 자리가 시설·나무·다른 원목·깊은 눈벽과 겹치는지 */
  _isTrunkSlotBlocked(slot, radius) {
    if (Math.max(Math.abs(slot.x), Math.abs(slot.z)) > PLAYER.worldBound || this._isBlockedByDeepSnow(slot.x, slot.z)) return true;
    const near = (x, z, r) => this._getClosestPointOnTrunk(x, z, slot).dist < r + radius;
    if (near(WORLD.hearthPos.x, WORLD.hearthPos.z, this.state.hearth.stage >= 3 ? 1.12 : 0.65)) return true;
    if (near(WORLD.blockPos.x, WORLD.blockPos.z, 0.5) || near(WORLD.anvilPos.x, WORLD.anvilPos.z, 0.6)) return true;
    if (this.state.entities.trees.some((t) => t.state === 'standing' && near(t.x, t.z, 0.3))) return true;
    const c = Math.cos(slot.rotY) * slot.length * 0.5;
    const s = Math.sin(slot.rotY) * slot.length * 0.5;
    return [-1, -0.5, 0, 0.5, 1].some((k) => {
      const x = slot.x + c * k;
      const z = slot.z + s * k;
      if (Math.abs(x - WORLD.cabinPos.x) < 2 + radius && Math.abs(z - WORLD.cabinPos.z) < 1.75 + radius) return true;
      if (this.state.world.gateIceRatio > 0.12 && z < -33.2) return true;
      return this.state.entities.trunks.some((t) => this._getClosestPointOnTrunk(x, z, t).dist < radius * 2);
    });
  }

  /** [G] / [E] 짊어진 원목 또는 토막 전부를 한 번에 내려놓음. 들고 있는 짐이 없으면 null */
  dropCarried(target = this.updateTargetRaycast()) {
    const p = this.state.player;
    const { drop } = BALANCE.carry;
    if (p.carryTrunks.length > 0) {
      if (target?.kind === 'block_reject') {
        const bGy = getGroundElevation(WORLD.blockPos.x, WORLD.blockPos.z);
        this.events.push({
          type: 'axe_bounce',
          kind: 'block',
          reason: 'must_buck_on_ground',
          message: '긴 원목은 바닥에서 먼저 도끼로 토막 내세요',
          x: WORLD.blockPos.x,
          y: bGy + 0.65,
          z: WORLD.blockPos.z,
        });
        return { action: 'block_reject', blocked: true };
      }

      const load = p.carryTrunks.splice(0);
      const radius = Math.max(...load.map((t) => drop.trunkRadius * (1 + (t.tier - 1) * drop.trunkRadiusPerTier)));
      const length = Math.max(...load.map((t) => t.length || TRUNK_LENGTH));
      // 앞쪽 가까운 자리부터, 막혔으면 더 멀리, 그래도 모자라면 뒤쪽. 모두 막히면 앞에 그대로 놓음
      const reach = load.length + drop.searchSlots;
      const order = [...Array(reach).keys(), ...Array.from({ length: reach }, (_, i) => -1 - i)];
      const free = order.filter((i) => !this._isTrunkSlotBlocked({ ...getTrunkDropSlot(p, i, radius), length }, radius));
      const picks = [...free, ...order.filter((i) => !free.includes(i))].slice(0, load.length);
      const spots = load.map((data, i) => {
        const species = data.species || 'pine';
        const slot = getTrunkDropSlot(p, picks[i], radius);
        this.state.entities.trunks.push({
          id: this.nextEntityId++,
          ...slot,
          tier: data.tier,
          species,
          isGoldenGiant: Boolean(data.isGoldenGiant),
          roundsLeft: data.roundsLeft || getRoundsPerTrunk(data.tier, species),
          length: data.length || TRUNK_LENGTH,
          cutDamage: data.cutDamage || [],
          maxHp: data.maxHp ?? getTrunkMaxHp(data.tier, Boolean(data.isGoldenGiant), this.state.world.unlockedZone, species),
          dropSec: drop.fallSec,
        });
        return { x: slot.x, z: slot.z, rotY: slot.rotY, length: data.length || TRUNK_LENGTH };
      });
      return this._finishDrop('trunk', spots, 'drop_trunk');
    }

    if (!p.carryRounds?.length) return null;
    const load = p.carryRounds.splice(0);
    const radius = Math.max(...load.map((r) => drop.roundRadius * (1 + (r.tier - 1) * drop.roundRadiusPerTier)));
    const blockOccupied = this.state.entities.rounds.some((r) => r.onBlock);
    const nearBlock = Math.hypot(p.x - WORLD.blockPos.x, p.z - WORLD.blockPos.z) <= 2.75;
    const atBlock = nearBlock || target?.kind === 'block' || target?.kind === 'block_queue';
    // 모탕 앞이면 첫 토막은 빈 모탕 위로, 나머지는 대기열로
    const spots = load.map((data, i) => {
      const species = data.species || 'pine';
      const onBlock = atBlock && !blockOccupied && i === 0;
      const slot = onBlock ? { x: WORLD.blockPos.x, z: WORLD.blockPos.z } : getRoundDropSlot(p, i, load.length, radius);
      const fallbackHp = getRoundMaxHp(data.tier, Boolean(data.isGoldenGiant), this.state.world.unlockedZone, species);
      this.state.entities.rounds.push({
        id: this.nextEntityId++,
        ...slot,
        tier: data.tier,
        species,
        isGoldenGiant: Boolean(data.isGoldenGiant),
        hp: data.hp ?? fallbackHp,
        maxHp: data.maxHp ?? fallbackHp,
        grainAngle: data.grainAngle ?? (Math.random() * Math.PI - Math.PI * 0.5),
        onBlock,
        onBlockQueue: atBlock && !onBlock,
        popAnim: onBlock ? 1.0 : 0,
        dropSec: atBlock ? 0 : drop.fallSec,
      });
      return { ...slot, rotY: 0, length: 0 };
    });
    if (!atBlock) return this._finishDrop('round', spots, 'drop_round');
    this._relayoutBlockQueue();
    this._syncViewmodelState();
    this.events.push({ type: 'drop', item: 'round', onBlock: !blockOccupied });
    return { action: blockOccupied ? 'queue_round_at_block' : 'place_round_on_block' };
  }

  /** 어깨를 비워 바로 도끼를 들게 하고, 짐이 땅에 닿는 순간 load_landed를 한 번 알림 */
  _finishDrop(item, spots, action) {
    this.dropLanding = { timer: BALANCE.carry.drop.fallSec, item, count: spots.length, spots };
    this._syncViewmodelState();
    return { action, count: spots.length };
  }

  _updateDropLanding(dt) {
    for (const log of [...this.state.entities.trunks, ...this.state.entities.rounds]) {
      if (log.dropSec > 0) log.dropSec = Math.max(0, log.dropSec - dt);
    }
    if (!this.dropLanding) return;
    this.dropLanding.timer -= dt;
    if (this.dropLanding.timer > 0) return;
    const { item, count, spots } = this.dropLanding;
    this.dropLanding = null;
    this.events.push({ type: 'load_landed', item, count, spots });
  }

  /** 캐낸 고철 더미를 시간이 지나면 더 많은 매장량으로 되살림 (재생이 없던 세이브도 이어받음) */
  _updateScrapRespawn(prop, dt) {
    const { respawnSec, playerClearM, popSec } = BALANCE.scrapVein;
    const p = this.state.player;
    prop.respawnSec = Math.max(0, (prop.respawnSec ?? respawnSec) - dt);
    if (prop.respawnSec > 0 || Math.hypot(prop.x - p.x, prop.z - p.z) < playerClearM) return;
    prop.baseAmount ??= prop.amount;
    prop.harvests = (prop.harvests || 0) + 1;
    prop.amount = getScrapVeinAmount(prop.baseAmount, prop.harvests);
    prop.hp = prop.maxHp;
    prop.collected = false;
    prop.popAnim = popSec;
  }
}
