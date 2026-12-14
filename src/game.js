/**
 * SNOWBOUND HEARTH — New Phase 1 Core Simulation & First-Person Three.js Scene Controller
 *
 * - GameSimulation: 순수 시뮬레이션/물리/오브젝트 풀/희소 청크 해빙/융해수·고철 엔진 (Node.js QA 직접 실행 가능)
 * - bootGame(canvas): 브라우저 Three.js 1인칭 씬, 조명, 파티클, 청크 스트리머, 화로/망치/눈덩이 뷰, 롤러 HUD 루프
 */

import {
  BALANCE,
  R_MIN,
  TOTAL_AREA_M2,
  UPGRADE_MAP,
  getUpgradeCostById,
  getUpgradeCurrency,
  isUpgradePrereqMet,
  isUpgradeAvailable,
  getUpgradeRefund,
  RENAMED_UPGRADES,
  getMachineDef,
  isMachineUnlocked,
  getMachineCraftCost,
  getSledCapacity,
  getSledPullSpeedMult,
  getThawScrap,
  getKickerImpactRadius,
  getKickerWaterRecovery,
  getRelayConversion,
  getRemainingSnowAreaM2,
  getMaxBallRadius,
  getSnowballMaxHeat,
  getSnowballHeatCoolPerSec,
  getHeldRollGrowthDistance,
  getSnowballRadiusDelta,
  getSnowballHeatDelta,
  getSnowballMeltRadius,
  getSnowballRollMeltDepth,
  getHammerLaunchSpeed,
  getGentlePushSpeed,
  getScrapRadarRadius,
  getMagnetPullRange,
  getSnowballExplodeRadius,
  getSnowballExplodeMeltDepth,
  shouldSnowballSplit,
  getSnowballSplitCount,
  getZoneAtPosition,
  getWaterYieldFactor,
  getMeltwaterGain,
  getPortableTankCapacity,
  getBoilerConversion,
  getHandCarryLimit,
  getThawDurationSec,
  getThawTemperatureBonus,
  getStationApproach,
  getStationRangeM,
  getStationAimScore,
  getThawedPartCount,
  getValleyTemperatureC,
  getZoneMeltProgress,
  getZoneDef,
  getContraptionBuildCost,
  convertLegacyCash,
  convertLegacyDigResource,
  FROZEN_TIERS,
  PART_DEFS,
  formatAmount,
  getImpactHitstopSec,
  getOverchargeDurationSec,
  getOverchargeMeltMultiplier,
  getOverchargeWaterMultiplier,
  getRemoteOverdriveParams,
  getMeteorImpactRadius,
  getMeteorImpactMeltDepth,
  getPermanentMeltMultiplier,
  getInitialSnowDepthAt,
  getTerrainSurfaceOffset,
  getPlayerFloorOffset,
  getExplodeDebrisCount,
  getSnowballMaxActive,
  isBallMaxed,
  getFreeRollMassCoef,
  getBallHoldDistance,
  getBallReachRange,
  getSplitChildRadius,
  getMaxBallShatterHits,
  getMaxedBallStandDistance,
  getShatterFragmentCount,
  getEdgeMeltNeighborRatio,
  getEdgeMeltMaxDepth,
  getEdgeMeltRate,
  getShatterFragmentRange,
  getShatterSeekRatio,
  getShatterSeekScanRadius,
  getShatterSeekMeltBonus,
  getShatterSeekSampleCount,
  getShatterSeekWeight,
  getShatterSeekLaunch,
  getShatterFragmentDistance,
  getShatterFragmentMeltRadius,
  getShatterMeltDepth,
  getShatterCoreMeltRadius,
  getBallisticHorizSpeed,
  getEmberLaunch,
  getEmberIntervalSec,
  getEmberWaitingCap,
  getRollPushSpeedFactor,
  getRollStrain,
} from './data/balance.js?v=76';
import { OUTPOST, PALETTE, PLAYER, WORLD, getGroundElevation, getGroundSlope } from './config.js?v=76';
import { findBlockingLandmark, isOnOutpostFloor, resolveCircleAgainstLandmarks } from './data/worldColliders.js?v=76';
import { BLACKBOX_LOGS, BLACKBOX_LOG_IDS, getBlackboxLog, getCompassLabel, getNextBlackboxLog } from './data/blackboxLogs.js?v=76';
import { SparseSnowField } from './snowField.js?v=76';
import { PlayerController, createPlayerState } from './core/player.js?v=76';
import { HearthView, isNearHearth } from './entities/hearth.js?v=76';
import {
  SnowballPool,
  SnowballView,
  ShatterFragment,
  SNOWBALL_STATES,
  applyRollingQuaternion,
} from './entities/snowball.js?v=76';
import { ContraptionManager, ContraptionView } from './entities/contraptions.js?v=76';
import { Ch1MachineManager } from './entities/ch1Machines.js?v=76';
import { Ch1MachineView } from './entities/ch1MachineViews.js?v=76';
import { BuriedTreasureManager, BuriedTreasureView } from './entities/buriedTreasures.js?v=76';
import { ScrapMoundManager, ScrapMoundView, DroppedChunkView, MOUND_STATES } from './entities/scrapMounds.js?v=76';
import { BuildModeController, BuildModeView } from './systems/buildMode.js?v=76';

const SAVE_KEY = 'snowbound_hearth_clean_v3';
const SAVE_VERSION = 5; // v73: 융해수·증기 동력·고철 체계

const RETIRED_LEVEL_CAP = 16; // 옛 강화표의 최고 한도 (망가진 세이브가 끝없이 환급되지 않게)

const TIER_BY_ID = new Map(FROZEN_TIERS.map((t) => [t.id, t]));

function createEmptyParts() {
  return Object.fromEntries(PART_DEFS.map((p) => [p.id, 0]));
}

function createIdleFurnace() {
  return { status: 'IDLE', chunk: null, remainingSec: 0, totalSec: 0 };
}

/** [E]로 만지는 소형 기계 */
const E_MACHINES = new Set(['hand_sled', 'clockwork_pinger', 'relay_valve']);

const PASSIVE_STATIONS = Object.freeze({
  survivor: '[E] 생존자 정비대 (주인공 강화)',
  workshop: '[E] 기계 공학대 (Ch.1 장비 제작·강화)',
  radio: '[E] 라디오 블랙박스',
});

const toAmount = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0);

/** 저장된 덩어리 하나를 검사한다. 알 수 없는 종류면 버린다 */
function readSavedChunk(raw) {
  const tier = TIER_BY_ID.get(raw?.tierId);
  if (!tier) return null;
  const chunk = { id: String(raw.id ?? tier.id), tierId: tier.id, tierIndex: tier.tierIndex, zone: tier.zone };
  if (raw.swept === true) chunk.swept = true;
  if (Number.isFinite(raw.x) && Number.isFinite(raw.z)) return { ...chunk, x: raw.x, z: raw.z };
  return chunk;
}

const readSavedChunks = (list) => (Array.isArray(list) ? list.map(readSavedChunk).filter(Boolean) : []);

export function createInitialState() {
  return {
    version: '4.0.0-v76',
    elapsedSec: 0,
    player: createPlayerState(),
    resources: {
      steamPower: 0,          // 보일러에 저장된 증기 동력
      scrap: 0,               // 정제 고철
      parts: createEmptyParts(),
      portableWater: 0,       // 휴대 응축 탱크 (L)
    },
    carriedFrozenChunks: [],  // 들고 있는 얼음 덩어리
    droppedChunks: [],        // 손이 꽉 차 바닥에 떨어진 덩어리 { ...chunk, x, z }
    furnaceState: createIdleFurnace(),
    blackboxLogs: [],         // 해금한 블랙박스 기록 id (찾은 순서)
    world: {
      currentZone: 1,
      maxZoneReached: 1,
      thawRatio: 0,
      meltedAreaM2: 0,
      remainingSnowAreaM2: TOTAL_AREA_M2,
      totalSnowAreaM2: TOTAL_AREA_M2,
      zoneMeltedM2: BALANCE.zones.map(() => 0),
      zoneGoalsDone: [],
      restoredMachines: 0,    // 다음 개편에서 복구할 챕터 기계 수
    },
    upgrades: Object.fromEntries(Object.keys(UPGRADE_MAP).map((id) => [id, 0])),
    milestones: [],
    stats: {
      totalSteamPower: 0,
      totalWaterL: 0,
      totalOverflowL: 0,
      totalScrap: 0,
      totalThawed: 0,
      excavatedMounds: 0,
      totalSummons: 0,
      totalStrikes: 0,
      totalRebounds: 0,
      totalOvercharges: 0,
      totalExplosions: 0,
      totalMeteorImpacts: 0,
      totalContraptionTriggers: 0,
      totalPlaced: 0,
      totalCrafted: 0,
      totalUpgradesPurchased: 0,
      unlockedGeysers: 0,
      unlockedRollBots: 0,
      maxCombo: 0,
    },
  };
}

function raySphereHit(ox, oy, oz, dx, dy, dz, sx, sy, sz, radius, maxRange) {
  const lx = ox - sx;
  const ly = oy - sy;
  const lz = oz - sz;
  const b = lx * dx + ly * dy + lz * dz;
  const c = lx * lx + ly * ly + lz * lz - radius * radius;
  if (c <= 0) return 0.1;
  if (b > 0) return Infinity;
  const disc = b * b - c;
  if (disc < 0) return Infinity;
  const t = -b - Math.sqrt(disc);
  return t >= 0 && t <= maxRange ? t : Infinity;
}

export class GameSimulation {
  constructor() {
    this.state = createInitialState();
    this.playerCtrl = new PlayerController(this.state.player);
    this.snowGrid = new SparseSnowField();
    this.snowballPool = new SnowballPool();
    this.contraptions = new ContraptionManager(this.snowGrid);
    this.treasures = new BuriedTreasureManager();
    this.scrapMounds = new ScrapMoundManager();
    this.machines = new Ch1MachineManager();
    this.buildMode = new BuildModeController();
    this.events = [];
    this.shatterFragments = []; // v66: 비산 중인 파쇄 파편 (저장하지 않음)
    this._trailAccum = 0;
    this._resetTankNotice();
    this._resetEdgeMelt();
    this._resetEmbers();
    const initSnow = this.snowGrid.getDepthAtWorld(this.state.player.x, this.state.player.z);
    this.state.player.y = getGroundElevation(this.state.player.x, this.state.player.z) + getPlayerFloorOffset(initSnow);
    this._syncSnowStats();
  }

  _syncSnowStats() {
    const thawRatio = this.snowGrid.getThawRatio();
    const { meltedAreaM2, totalAreaM2 } = this.snowGrid.getSnowAreaStats();
    this.state.world.thawRatio = thawRatio;
    this.state.world.meltedAreaM2 = meltedAreaM2;
    this.state.world.remainingSnowAreaM2 = getRemainingSnowAreaM2(meltedAreaM2);
    this.state.world.totalSnowAreaM2 = totalAreaM2;
    const byZone = this.state.world.zoneMeltedM2;
    for (let i = 0; i < byZone.length; i++) byZone[i] = this.snowGrid.zoneMeltedM2[i];
    const p = this.state.player;
    const curZone = getZoneAtPosition(p.x, p.z, WORLD.hearthPos.x, WORLD.hearthPos.z);
    if (curZone !== this.state.world.currentZone) {
      this.state.world.currentZone = curZone;
      if (curZone > (this.state.world.maxZoneReached || 1)) {
        this.state.world.maxZoneReached = curZone;
        this.events.push({ type: 'zone_unlocked', zone: curZone });
      }
    }
  }

  _checkMilestones() {
    const melted = this.state.world.meltedAreaM2;
    const reached = this.state.milestones;
    for (const m of BALANCE.milestones) {
      if (melted >= m.areaM2 && !reached.includes(m.id)) {
        reached.push(m.id);
        this.events.push({
          type: 'milestone_reached',
          id: m.id,
          areaM2: m.areaM2,
          title: m.title,
          subtitle: m.subtitle,
        });
      }
    }
    const done = this.state.world.zoneGoalsDone;
    for (const z of BALANCE.zones) {
      if (!done.includes(z.id) && this.getZoneProgress(z.id).done) {
        done.push(z.id);
        this.events.push({ type: 'zone_goal_reached', zone: z.id, name: z.name, goalM2: z.meltGoalM2 });
      }
    }
  }

  getZoneProgress(zone = this.state.world.currentZone) {
    return getZoneMeltProgress(zone, this.state.world.zoneMeltedM2[getZoneDef(zone).id - 1]);
  }

  /** 복구한 설비 수: 챕터 기계 + 깨어난 지열 간헐천·오토마톤 */
  getRestoredMachineCount() {
    return this.state.world.restoredMachines + this.treasures.getUnlockedCounts().total;
  }

  getValleyTemperature() {
    return getValleyTemperatureC(this.state.world.meltedAreaM2, this.getRestoredMachineCount());
  }

  // ── v73 융해수 탱크 · 보일러 · 동결 부품 · 해동로 ─────────────────────────

  getTankCapacity() {
    return getPortableTankCapacity(this.state.upgrades.tankCapacity || 0);
  }

  getCarryLimit() {
    return getHandCarryLimit(this.state.upgrades.handCarryLimit || 0);
  }

  _resetTankNotice() {
    this._tank = { fullNoticeAt: -Infinity, puffAt: -Infinity };
  }

  /** 녹인 면적만큼 휴대 탱크에 융해수를 담는다. 넘친 물은 증기로 날아간다. 실제로 담긴 양(L)을 돌려준다 */
  _collectMeltwater(areaM2, x, z, { y = null, hitCount = 0, isOver = false, burst = false, yieldMult = 1, boilerShare = 0 } = {}) {
    if (!(areaM2 > 0)) return 0;
    const zone = getZoneAtPosition(x, z, WORLD.hearthPos.x, WORLD.hearthPos.z);
    const overMult = getOverchargeWaterMultiplier(isOver, this.state.upgrades.overchargeChain || 0);
    const gain = getMeltwaterGain(areaM2, getWaterYieldFactor(zone, hitCount, overMult)) * yieldMult;
    const res = this.state.resources;
    const cap = this.getTankCapacity();
    const stored = Math.min(gain, Math.max(0, cap - res.portableWater));
    res.portableWater = gain > stored ? Math.max(cap, res.portableWater) : res.portableWater + stored;
    this.state.stats.totalWaterL += stored;

    // 예열 착탄: 탱크에 못 담은 물의 일부는 증기째 보일러로 간다
    const piped = (gain - stored) * boilerShare;
    if (piped > 0) this._addSteam(getBoilerConversion(piped, this.state.upgrades.boilerEfficiency || 0));
    const spilled = gain - stored - piped;
    if (spilled > 1e-9) {
      this.state.stats.totalOverflowL += spilled;
      const now = this.state.elapsedSec;
      if (now - this._tank.fullNoticeAt >= BALANCE.water.fullNoticeRepeatSec) {
        this._tank.fullNoticeAt = now;
        this.events.push({ type: 'tank_full', capacity: cap });
      }
      if (now - this._tank.puffAt >= BALANCE.water.overflowPuffSec) {
        this._tank.puffAt = now;
        this.events.push({ type: 'tank_overflow', liters: spilled, x: this.state.player.x, y: this.state.player.y, z: this.state.player.z });
      }
    }
    if (burst && stored >= BALANCE.water.burstPopupMinL) {
      this.events.push({ type: 'water_popup', liters: stored, deltaAreaM2: areaM2, x, y: y ?? this.getSnowSurfaceY(x, z), z });
    }
    return stored;
  }

  _addSteam(steam) {
    this.state.resources.steamPower += steam;
    this.state.stats.totalSteamPower += steam;
  }

  /** 휴대 탱크를 비우고 동력으로 정산한다. relay가 있으면 그 중계 말뚝에서 압송한 것 */
  _settleTank(relay = null) {
    const res = this.state.resources;
    const up = this.state.upgrades;
    const liters = res.portableWater;
    if (liters < BALANCE.boiler.minDrainL) return { drained: false, reason: 'empty' };
    const steam = relay
      ? getRelayConversion(liters, up.boilerEfficiency || 0, up.relay_pressure || 0)
      : getBoilerConversion(liters, up.boilerEfficiency || 0);
    res.portableWater = 0;
    this._addSteam(steam);
    this._resetTankNotice();
    const { x, z } = relay || WORLD.hearthPos;
    const y = relay ? relay.y + 0.9 : getGroundElevation(x, z) + 1.1;
    this.events.push({ type: 'boiler_drained', liters, steam, relayId: relay?.id ?? null, x, y, z });
    return { drained: true, liters, steam };
  }

  /** 거점 보일러에 휴대 탱크를 비운다 */
  drainTankToBoiler() {
    const p = this.state.player;
    if (!isNearHearth(p.x, p.z, BALANCE.boiler.rangeM)) return { drained: false, reason: 'too_far' };
    return this._settleTank();
  }

  /** 중계 말뚝에서 탱크를 비운다. 배관이 끊겼으면 막힌다 */
  drainTankAtRelay(relay) {
    if (!this.machines.isRelayLinked(relay, this.state.upgrades)) {
      this.events.push({ type: 'relay_blocked', id: relay.id, x: relay.x, y: relay.y, z: relay.z });
      return { drained: false, reason: 'unlinked' };
    }
    return this._settleTank(relay);
  }

  /** 캐낸 얼음 덩어리를 손에 든다. 손이 꽉 찼으면 그 자리에 떨어뜨린다 */
  _takeFrozenChunk(mound) {
    const chunk = { id: mound.id, tierId: mound.tierId, tierIndex: mound.tierIndex, zone: mound.zone };
    if (this.machines.getSweeperAt(mound.x, mound.z, this.state.upgrades)) chunk.swept = true;
    if (this.state.carriedFrozenChunks.length < this.getCarryLimit()) {
      this.state.carriedFrozenChunks.push(chunk);
      return { chunk, carried: true };
    }
    const a = mound.yaw;
    const d = BALANCE.frozenChunk.dropForwardM;
    this.state.droppedChunks.push({ ...chunk, x: mound.x + Math.sin(a) * d, z: mound.z + Math.cos(a) * d });
    return { chunk, carried: false };
  }

  /** 손이 비어 있고 앞에 떨어진 덩어리가 있으면 그 순번 (없으면 -1) */
  _findDroppedChunk() {
    if (this.state.carriedFrozenChunks.length >= this.getCarryLimit()) return -1;
    const p = this.state.player;
    let best = -1;
    let bestD = BALANCE.frozenChunk.pickupRangeM;
    this.state.droppedChunks.forEach((c, i) => {
      const dx = c.x - p.x;
      const dz = c.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > bestD) return;
      if (d > 1.2 && (dx * Math.sin(p.yaw) + dz * Math.cos(p.yaw)) / d < 0.5) return;
      best = i;
      bestD = d;
    });
    return best;
  }

  pickUpDroppedChunk() {
    const i = this._findDroppedChunk();
    if (i < 0) return null;
    const { x, z, ...chunk } = this.state.droppedChunks.splice(i, 1)[0];
    this.state.carriedFrozenChunks.push(chunk);
    this.events.push({ type: 'chunk_picked', tierId: chunk.tierId, tierName: TIER_BY_ID.get(chunk.tierId).name, x, y: this.getSnowSurfaceY(x, z) + 0.3, z });
    return chunk;
  }

  /** 들고 있는 덩어리 하나를 해동로에 넣는다. 한 번에 하나만 녹일 수 있다 */
  loadFurnace() {
    const p = this.state.player;
    const f = this.state.furnaceState;
    if (getStationApproach(OUTPOST.furnace, p.x, p.z).distM > getStationRangeM(OUTPOST.furnace)) return { loaded: false, reason: 'too_far' };
    if (f.status !== 'IDLE') {
      const { x, z } = OUTPOST.furnace;
      this.events.push({ type: 'furnace_busy', remainingSec: f.remainingSec, x, y: getGroundElevation(x, z) + 1.1, z });
      return { loaded: false, reason: 'busy', remainingSec: f.remainingSec };
    }
    // 손에 든 것부터, 없으면 옆에 세워 둔 썰매 짐칸에서 꺼낸다
    const chunk = this.state.carriedFrozenChunks.shift() || this._getSledAtFurnace()?.chunks.shift();
    if (!chunk) return { loaded: false, reason: 'empty' };
    const totalSec = this.getThawSeconds(chunk.tierIndex);
    this.state.furnaceState = { status: 'THAWING', chunk, remainingSec: totalSec, totalSec };
    const { x, z } = OUTPOST.furnace;
    this.events.push({ type: 'furnace_loaded', tierId: chunk.tierId, tierName: TIER_BY_ID.get(chunk.tierId).name, totalSec, x, y: getGroundElevation(x, z) + 1.1, z });
    return { loaded: true, chunk, totalSec };
  }

  _updateFurnace(dt) {
    const f = this.state.furnaceState;
    if (f.status !== 'THAWING') return;
    f.remainingSec = Math.max(0, f.remainingSec - dt);
    if (f.remainingSec > 1e-9) return;
    const tier = TIER_BY_ID.get(f.chunk.tierId);
    const tool = this.state.upgrades.excavationTool || 0;
    const scrap = getThawScrap(tier.tierIndex, tier.zone, tool, f.chunk.swept, this.state.upgrades.sweeper_compress || 0);
    const partCount = getThawedPartCount(tool);
    const res = this.state.resources;
    res.scrap += scrap;
    res.parts[tier.partId] += partCount;
    this.state.stats.totalScrap += scrap;
    this.state.stats.totalThawed += 1;
    this.state.furnaceState = createIdleFurnace();
    const { x, z } = OUTPOST.furnace;
    this.events.push({ type: 'furnace_done', tierId: tier.id, tierIndex: tier.tierIndex, tierName: tier.name, scrap, partId: tier.partId, partCount, x, y: getGroundElevation(x, z) + 1.3, z });
  }

  /** 지금 이 종류를 넣으면 걸리는 해동 시간 (해동로 강화 · 계곡 기온 반영) */
  getThawSeconds(tierIndex) {
    return getThawDurationSec(tierIndex, this.state.upgrades.furnaceSpeed || 0, getThawTemperatureBonus(this.getValleyTemperature()));
  }

  isNearRack() {
    const p = this.state.player;
    return getStationApproach(OUTPOST.rack, p.x, p.z).distM <= BALANCE.outpost.rackNoticeRangeM;
  }

  /** 보일러·투입구 앞에서 비울 물이 있는지. 물이 조금뿐이면 앞에 있는 눈덩이 굴리기를 먼저 둔다 */
  _canDrainTank() {
    const b = BALANCE.boiler;
    const water = this.state.resources.portableWater;
    if (water < b.minDrainL) return false;
    return water >= this.getTankCapacity() * b.grabFirstTankRatio || !this.findTargetSnowball(BALANCE.snowball.grabRangeM, false);
  }

  /** 바라보는 거점 작업대: { id, action } | null. action은 drain · thaw · busy · open */
  _findStation() {
    const p = this.state.player;
    const fx = Math.sin(p.yaw);
    const fz = Math.cos(p.yaw);
    let best = null;
    let bestScore = -Infinity;
    const consider = (id, action, station, rangeM) => {
      const a = getStationApproach(station, p.x, p.z);
      const score = getStationAimScore(a.distM, rangeM, a.dirX * fx + a.dirZ * fz);
      if (score > bestScore) {
        bestScore = score;
        best = { id, action };
      }
    };
    if (isNearHearth(p.x, p.z, BALANCE.boiler.rangeM) && this._canDrainTank()) consider('boiler', 'drain', WORLD.hearthPos, BALANCE.boiler.rangeM);

    const inHand = this.state.carriedFrozenChunks.length > 0;
    const carrying = inHand || Boolean(this._getSledAtFurnace());
    const thawing = this.state.furnaceState.status === 'THAWING';
    const aimedBall = this.findTargetSnowball(BALANCE.snowball.grabRangeM, false)?.rayHit;
    // 썰매를 끄는 동안에는 기다리며 손잡이를 놓을 수 있게 '해동 중' 안내가 끼어들지 않는다
    const waiting = thawing && this.machines.pullingId !== null && !inHand;
    if (!waiting && (carrying || (thawing && !aimedBall))) consider('furnace', thawing ? 'busy' : 'thaw', OUTPOST.furnace, getStationRangeM(OUTPOST.furnace));
    if (!aimedBall) {
      for (const id of Object.keys(PASSIVE_STATIONS)) consider(id, 'open', OUTPOST[id], getStationRangeM(OUTPOST[id]));
    }
    return best;
  }

  _useStation(station) {
    if (station.action === 'drain') return { action: 'drain_tank', ...this.drainTankToBoiler() };
    if (station.action === 'thaw') return { action: 'load_furnace', ...this.loadFurnace() };
    if (station.action === 'busy') return { action: 'furnace_busy', ...this.loadFurnace() };
    if (station.id === 'radio') return { action: 'read_radio', ...this.readRadio() };
    this.events.push({ type: 'station_opened', station: station.id });
    return { action: 'open_station', station: station.id };
  }

  // ── v74 라디오 블랙박스 ──────────────────────────────────────────────────

  /** 아직 안 풀린 기록 가운데 지금 조건을 채운 것 (번호 순서) */
  _getReadyBlackboxIds() {
    const { stats, upgrades, world, player: p } = this.state;
    const b = BALANCE.blackbox;
    const ready = {
      log_01_wake: this.state.elapsedSec >= b.wakeDelaySec,
      log_02_first_deposit: stats.totalSteamPower > 0,
      log_03_first_thaw: stats.totalThawed > 0,
      log_04_hammer: (upgrades.unlockThermalHammer || 0) >= 1,
      log_05_first_machine: stats.totalCrafted > 0,
      log_06_bridge_clue: this.getZoneProgress(1).ratio >= b.bridgeZoneRatio
        || Math.hypot(p.x - WORLD.bridgePos.x, p.z - WORLD.bridgePos.z) <= b.bridgeRangeM,
      log_07_ch1_cleared: world.zoneGoalsDone.includes(1),
    };
    return BLACKBOX_LOG_IDS.filter((id) => ready[id] && !this.state.blackboxLogs.includes(id));
  }

  _updateBlackbox() {
    for (const id of this._getReadyBlackboxIds()) {
      this.state.blackboxLogs.push(id);
      this.events.push({ type: 'blackbox_unlocked', id });
    }
    // 단말기에서 멀어지면 다음에는 다시 단서부터 들려준다
    const p = this.state.player;
    if (this._radioCursor && getStationApproach(OUTPOST.radio, p.x, p.z).distM > getStationRangeM(OUTPOST.radio) * 2) this._radioCursor = 0;
  }

  /** 다음에 찾을 기록의 짧은 안내. 위치가 있으면 단말기에서 본 방향과 거리를 붙인다 */
  getBlackboxClue() {
    const next = getNextBlackboxLog(this.state.blackboxLogs);
    if (!next) return { text: '이 구역의 기록을 모두 찾았다', direction: null };
    const target = { boiler: WORLD.hearthPos, bridge: WORLD.bridgePos }[next.target] || OUTPOST[next.target];
    if (!target) return { text: next.clue, direction: null };
    const a = getStationApproach(target, OUTPOST.radio.x, OUTPOST.radio.z);
    return { text: next.clue, direction: `${getCompassLabel(a.dirX, a.dirZ)} ${Math.round(a.distM)} m` };
  }

  /** 단말기 [E]: 다음 단서 -> 찾은 기록 1, 2, 3 ... -> 다시 단서 순서로 하나씩 들려준다 */
  readRadio() {
    const found = BLACKBOX_LOG_IDS.filter((id) => this.state.blackboxLogs.includes(id));
    const cursor = (this._radioCursor || 0) % (found.length + 1);
    this._radioCursor = cursor + 1;
    const entry = cursor === 0
      ? { kind: 'clue', ...this.getBlackboxClue() }
      : { kind: 'log', id: found[cursor - 1] };
    this.events.push({ type: 'radio_read', ...entry, index: cursor, foundCount: found.length, totalCount: BLACKBOX_LOGS.length });
    return entry;
  }

  /** 업그레이드 구매 (화면에서는 purchaseAtStation으로만 부른다. 원본 수식 getUpgradeCostById + getUpgradeCurrency + 선행 조건 검사) */
  purchaseUpgrade(id) {
    const def = UPGRADE_MAP[id];
    if (!def) return { purchased: false, reason: 'unknown' };
    if (!isUpgradeAvailable(def)) return { purchased: false, reason: 'unavailable' };
    if (!isUpgradePrereqMet(def, this.state.upgrades)) {
      return { purchased: false, reason: 'prereq_not_met', requires: def.requires };
    }
    const curLvl = this.state.upgrades[id] || 0;
    if (curLvl >= def.maxLevel) return { purchased: false, reason: 'maxed', level: curLvl };
    const cost = getUpgradeCostById(id, curLvl);
    const currency = getUpgradeCurrency(def, curLvl);
    const balance = this.state.resources[currency] || 0;
    if (balance + 1e-6 < cost) {
      return { purchased: false, reason: currency === 'scrap' ? 'insufficient_scrap' : 'insufficient_steam', cost, level: curLvl, currency };
    }
    this.state.resources[currency] = Math.max(0, balance - cost);
    this.state.upgrades[id] = curLvl + 1;
    this.state.stats.totalUpgradesPurchased = (this.state.stats.totalUpgradesPurchased || 0) + 1;
    this.events.push({
      type: 'upgrade_purchased',
      id,
      name: def.name,
      level: curLvl + 1,
      cost,
      currency,
    });
    return { purchased: true, id, level: curLvl + 1, cost, currency };
  }

  // ── v75 거점 작업대 구매 · 기계 제작 ──────────────────────────────────────

  /** 작업대 앞에 서 있는지 */
  isAtStation(stationId) {
    const s = OUTPOST[stationId];
    const p = this.state.player;
    return Boolean(s) && getStationApproach(s, p.x, p.z).distM <= getStationRangeM(s) + PLAYER.radius;
  }

  /** 작업대 화면에서 사는 유일한 길: 그 작업대 앞에서, 그 작업대가 파는 것만 */
  purchaseAtStation(stationId, id) {
    if (!this.isAtStation(stationId)) return { purchased: false, reason: 'too_far' };
    if (UPGRADE_MAP[id]?.station !== stationId) return { purchased: false, reason: 'wrong_station' };
    return this.purchaseUpgrade(id);
  }

  /** 기계 공학대에서 소형 기계 한 대를 만든다 (고철) */
  craftMachine(type) {
    const def = getMachineDef(type);
    if (!def) return { crafted: false, reason: 'unavailable' };
    if (!this.isAtStation('workshop')) return { crafted: false, reason: 'too_far' };
    if (!isMachineUnlocked(type, this.state.upgrades)) return { crafted: false, reason: 'locked' };
    const owned = this.machines.owned[type];
    if (owned >= def.maxOwned) return { crafted: false, reason: 'maxed' };
    const cost = getMachineCraftCost(type, owned);
    const res = this.state.resources;
    if (res.scrap + 1e-6 < cost) return { crafted: false, reason: 'insufficient_scrap', cost };
    res.scrap = Math.max(0, res.scrap - cost);
    this.machines.owned[type] = owned + 1;
    this.state.stats.totalCrafted += 1;
    this.events.push({ type: 'machine_crafted', machineType: type, name: def.name, owned: owned + 1, cost });
    return { crafted: true, owned: owned + 1, cost };
  }

  // ── 소형 기계 조작 ──────────────────────────────────────────

  getSledInfo() {
    const sled = this.machines.getSled();
    return sled ? { count: sled.chunks.length, capacity: getSledCapacity(this.state.upgrades.sled_capacity || 0) } : null;
  }

  /** 해동로 바로 옆에 짐을 싣고 세워 둔 썰매 (없으면 null) */
  _getSledAtFurnace() {
    const sled = this.machines.getSled();
    if (!sled || sled.chunks.length === 0) return null;
    return getStationApproach(OUTPOST.furnace, sled.x, sled.z).distM <= BALANCE.machines.hand_sled.furnaceReachM ? sled : null;
  }

  grabSled() {
    const sled = this.machines.getSled();
    if (!sled || this.machines.pullingId !== null) return null;
    if (this.state.player.heldSnowballId) this.releaseHeldSnowball(true);
    this.machines.pullingId = sled.id;
    this.events.push({ type: 'sled_grabbed', x: sled.x, y: sled.y, z: sled.z });
    return sled;
  }

  releaseSled() {
    const sled = this.machines.getPulledSled();
    if (!sled) return null;
    this.machines.pullingId = null;
    this.events.push({ type: 'sled_released', x: sled.x, y: sled.y, z: sled.z });
    return sled;
  }

  /** [R] 썰매 손잡이 잡기/놓기. 썰매가 없으면 (Ch.2) 자기장 끌어당김 */
  performHandle() {
    if (this.machines.pullingId !== null) return { action: 'release_sled', sled: this.releaseSled() };
    const sled = this.machines.getSled();
    if (sled && this._distToMachine(sled) <= this._machineReach(sled)) return { action: 'grab_sled', sled: this.grabSled() };
    return { action: 'magnet', ...this.performMagnetPull() };
  }

  _distToMachine(m) {
    return Math.hypot(m.x - this.state.player.x, m.z - this.state.player.z);
  }

  _machineReach(m) {
    return BALANCE.machines.interactRangeM + BALANCE.machines[m.type].footprintM;
  }

  /** 썰매 옆 바닥에 떨어진 덩어리의 순번 (없으면 -1) */
  _findChunkBySled(sled) {
    return this.state.droppedChunks.findIndex((c) => Math.hypot(c.x - sled.x, c.z - sled.z) <= BALANCE.frozenChunk.pickupRangeM);
  }

  /** [E]로 할 수 있는 기계 조작: { item, action } | null. action은 wind · drain · blocked · grab · release · load · scoop · unload */
  _findMachineAction() {
    const pulled = this.machines.getPulledSled();
    const p = this.state.player;
    let item = null;
    let bestD = Infinity;
    for (const m of this.machines.items) {
      if (!E_MACHINES.has(m.type)) continue;
      if (m.type === 'relay_valve' && !this._canDrainTank()) continue;
      const d = this._distToMachine(m);
      const dot = ((m.x - p.x) * Math.sin(p.yaw) + (m.z - p.z) * Math.cos(p.yaw)) / (d || 1);
      if (d > this._machineReach(m) || d >= bestD || (dot < 0.4 && d > 1.1)) continue;
      item = m;
      bestD = d;
    }
    const aimedBall = this.findTargetSnowball(BALANCE.snowball.grabRangeM, false)?.rayHit;
    if (item && !aimedBall) {
      if (item.type === 'clockwork_pinger') return { item, action: 'wind' };
      if (item.type === 'relay_valve') return { item, action: this.machines.isRelayLinked(item, this.state.upgrades) ? 'drain' : 'blocked' };
      const hands = this.state.carriedFrozenChunks.length;
      const room = item.chunks.length < getSledCapacity(this.state.upgrades.sled_capacity || 0);
      if (room && hands > 0) return { item, action: 'load' };
      if (room && this._findChunkBySled(item) >= 0) return { item, action: 'scoop' };
      if (item === pulled) return { item, action: 'release' };
      const h = this.machines.getSledHandle(item);
      const atHandle = Math.hypot(h.x - p.x, h.z - p.z) <= BALANCE.machines.hand_sled.handleZoneM;
      return { item, action: atHandle || item.chunks.length === 0 || hands > 0 ? 'grab' : 'unload' };
    }
    return pulled ? { item: pulled, action: 'release' } : null;
  }

  _useMachine({ item, action }) {
    if (action === 'drain' || action === 'blocked') return { action: 'drain_relay', ...this.drainTankAtRelay(item) };
    if (action === 'wind') {
      this.machines.windPinger(item, this.state.upgrades);
      this.events.push({ type: 'pinger_wound', id: item.id, springSec: item.springTotalSec, x: item.x, y: item.y, z: item.z });
      return { action: 'wind_pinger', springSec: item.springTotalSec };
    }
    if (action === 'grab') return { action: 'grab_sled', sled: this.grabSled() };
    if (action === 'release') return { action: 'release_sled', sled: this.releaseSled() };

    const hands = this.state.carriedFrozenChunks;
    let chunk;
    if (action === 'unload') {
      chunk = item.chunks.pop();
      hands.push(chunk);
    } else {
      if (action === 'load') chunk = hands.shift();
      else {
        const { x, z, ...rest } = this.state.droppedChunks.splice(this._findChunkBySled(item), 1)[0];
        chunk = rest;
      }
      item.chunks.push(chunk);
    }
    this.events.push({
      type: action === 'unload' ? 'sled_unloaded' : 'sled_loaded',
      tierName: TIER_BY_ID.get(chunk.tierId).name,
      count: item.chunks.length,
      x: item.x, y: item.y, z: item.z,
    });
    return { action: action === 'unload' ? 'unload_sled' : 'load_sled', chunk, count: item.chunks.length };
  }

  _getMachinePrompt({ item, action }) {
    if (action === 'wind') return item.springSec > 0 ? `[E] 태엽 다시 감기 (남은 시간 ${Math.ceil(item.springSec)}초) · [X] 회수` : '[E] 태엽 감기 · [X] 회수';
    if (action === 'drain') return `[E] 배관으로 융해수 배출 (현재 ${this.state.resources.portableWater.toFixed(1)} L)`;
    if (action === 'blocked') return '배관이 끊겨 배출할 수 없음 · 보일러나 이어진 말뚝에 더 가까이';
    const { count, capacity } = this.getSledInfo();
    const load = `(짐 ${count}/${capacity})`;
    if (action === 'load') return `[E] 썰매에 싣기 ${load}`;
    if (action === 'scoop') return `[E] 바닥의 덩어리 싣기 ${load}`;
    if (action === 'unload') return `[E] 덩어리 내리기 ${load} · [R] 손잡이 잡기`;
    if (action === 'release') return `[E] 손잡이 놓기 ${load}`;
    return `[E] 손잡이 잡고 끌기 ${load}${count === 0 ? ' · [X] 회수' : ''}`;
  }

  /** 조준한 기계에 덧붙이는 한마디 */
  _getAimedMachineNote(item) {
    const up = this.state.upgrades;
    if (item.type === 'scrap_sweeper' && (up.sweeper_pulse || 0) >= 1) {
      return item.cooldownSec > 0 ? ` · 충격파 충전 ${Math.ceil(item.cooldownSec)}초` : ' · [LMB] 때려서 자성 충격파';
    }
    if (item.type === 'relay_valve') return this.machines.isRelayLinked(item, up) ? ' · 배관 연결됨' : ' · 배관 끊김';
    return '';
  }

  getFractureLevelAt(x, z) {
    return this.machines.getFractureLevelAt(x, z, this.state.upgrades);
  }

  /** [R] 자기장 끌어당김: 멀리 있는 눈덩이를 플레이어 앞쪽으로 빠르게 끌어옴 */
  performMagnetPull() {
    const up = this.state.upgrades;
    const p = this.state.player;
    const range = getMagnetPullRange(up.magnetPull || 0);
    if (range <= 0 || p.magnetCooldown > 0) return { pulled: false };

    const { dx, dz } = this.getLookDirection();
    const hLen = Math.hypot(dx, dz) || 1;
    const fx = dx / hLen;
    const fz = dz / hLen;

    let best = null;
    let bestScore = Infinity;
    for (let i = 0; i < this.snowballPool.activeList.length; i++) {
      const b = this.snowballPool.activeList[i];
      if (!b.active || b.state === SNOWBALL_STATES.EXPLODING || b.state === SNOWBALL_STATES.REHEATING || b.state === SNOWBALL_STATES.HELD_ROLLING) continue;
      const bx = b.position.x - p.x;
      const bz = b.position.z - p.z;
      const d = Math.hypot(bx, bz);
      if (d < 2.2 || d > range) continue;
      const dot = (bx * fx + bz * fz) / d;
      const score = d * (1.35 - Math.max(-0.5, dot) * 0.55);
      if (score < bestScore) {
        bestScore = score;
        best = b;
      }
    }

    if (!best) return { pulled: false };

    const tx = p.x + fx * 2.2;
    const tz = p.z + fz * 2.2;
    const pdx = tx - best.position.x;
    const pdz = tz - best.position.z;
    const plen = Math.hypot(pdx, pdz) || 1;
    const pullSpd = BALANCE.hammer.magnetPullSpeed;

    best.velocity.set((pdx / plen) * pullSpd, 2.8, (pdz / plen) * pullSpd);
    best.state = SNOWBALL_STATES.AIRBORNE;
    best.rampLaunched = false;
    best.airTime = 0;
    best.idleSec = 0;
    best.launchedByHammer = true;
    p.magnetCooldown = BALANCE.hammer.magnetCooldownSec;

    this.events.push({
      type: 'magnet_pull',
      ballId: best.id,
      x: best.position.x,
      y: best.position.y,
      z: best.position.z,
      px: p.x,
      pz: p.z,
    });
    return { pulled: true, ball: best, range };
  }

  /** [G] 원격 코스 오버드라이브 (쿨타임 30초): 맵 전체 활성 눈덩이를 5초간 황금 백열 오버차지 폭주 */
  performRemoteOverdrive() {
    const up = this.state.upgrades;
    const p = this.state.player;
    const od = getRemoteOverdriveParams(up.remoteOverdrive || 0);
    if (!od.unlocked || p.overdriveCooldown > 0) return { activated: false };

    let affected = 0;
    for (let i = 0; i < this.snowballPool.activeList.length; i++) {
      const b = this.snowballPool.activeList[i];
      if (!b.active || b.state === SNOWBALL_STATES.EXPLODING) continue;
      b.overchargeTimer = Math.max(b.overchargeTimer, od.durationSec);
      b.heat = b.maxHeat;
      b.idleSec = 0;
      affected++;
    }

    p.overdriveCooldown = od.cooldownSec;
    this.state.stats.totalOvercharges += affected;
    this.events.push({
      type: 'remote_overdrive',
      count: affected,
      durationSec: od.durationSec,
    });
    return { activated: true, count: affected, durationSec: od.durationSec };
  }

  consumeEvents() {
    if (this.events.length === 0) return [];
    const out = this.events.slice();
    this.events.length = 0;
    return out;
  }

  rotateLook(dyaw, dpitch) {
    this.playerCtrl.rotateLook(dyaw, dpitch);
  }

  getLookDirection() {
    return this.playerCtrl.getLookDirection();
  }

  /** SnowChunkStreamer._computeHeightAndMelt와 100% 일치하는 단일 원본 적설 표면 높이 */
  getSnowSurfaceY(x, z) {
    const gy = getGroundElevation(x, z);
    const d = Math.max(0, this.snowGrid.getDepthAtWorld(x, z));
    const initD = getInitialSnowDepthAt(x, z);
    return gy + getTerrainSurfaceOffset(d, initD).lift;
  }

  _resolveBallWorldCollisions(ball, reflect = false) {
    const r = ball.radius;
    const bounce = 0.55;
    const landmarkBounce = 0.62;
    const minH = BALANCE.hearth.colliderRadiusM + r + 0.1;
    const dx = ball.position.x - WORLD.hearthPos.x;
    const dz = ball.position.z - WORLD.hearthPos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < minH) {
      const nx = dist > 1e-4 ? dx / dist : 0;
      const nz = dist > 1e-4 ? dz / dist : 1;
      ball.position.x = WORLD.hearthPos.x + nx * minH;
      ball.position.z = WORLD.hearthPos.z + nz * minH;
      if (reflect) {
        const vn = ball.velocity.x * nx + ball.velocity.z * nz;
        if (vn < 0) {
          ball.velocity.x -= (1 + bounce) * vn * nx;
          ball.velocity.z -= (1 + bounce) * vn * nz;
        }
      }
    }

    // 6대 랜드마크 벽/기둥/빙벽 & 근거리 알프스 바위 충돌 분리 및 탄성 반사(리코셰)
    const lmRes = resolveCircleAgainstLandmarks(ball.position.x, ball.position.z, r);
    if (lmRes.hits.length > 0) {
      ball.position.x = lmRes.x;
      ball.position.z = lmRes.z;
      if (reflect) {
        let maxImpact = 0;
        let hitId = null;
        for (let i = 0; i < lmRes.hits.length; i++) {
          const hit = lmRes.hits[i];
          const vn = ball.velocity.x * hit.nx + ball.velocity.z * hit.nz;
          if (vn < 0) {
            ball.velocity.x -= (1 + landmarkBounce) * vn * hit.nx;
            ball.velocity.z -= (1 + landmarkBounce) * vn * hit.nz;
            const imp = -vn;
            if (imp > maxImpact) {
              maxImpact = imp;
              hitId = hit.collider.id;
            }
          }
        }
        if (maxImpact > 1.8) {
          this.events.push({
            type: 'snowball_bounce',
            id: ball.id,
            x: ball.position.x,
            y: ball.position.y,
            z: ball.position.z,
            speed: maxImpact,
            colliderId: hitId,
          });
        }
      }
    }

    const bound = PLAYER.worldBound - r;
    if (ball.position.x < -bound) {
      ball.position.x = -bound;
      if (reflect && ball.velocity.x < 0) ball.velocity.x = -ball.velocity.x * bounce;
    } else if (ball.position.x > bound) {
      ball.position.x = bound;
      if (reflect && ball.velocity.x > 0) ball.velocity.x = -ball.velocity.x * bounce;
    }
    if (ball.position.z < -bound) {
      ball.position.z = -bound;
      if (reflect && ball.velocity.z < 0) ball.velocity.z = -ball.velocity.z * bounce;
    } else if (ball.position.z > bound) {
      ball.position.z = bound;
      if (reflect && ball.velocity.z > 0) ball.velocity.z = -ball.velocity.z * bounce;
    }
  }

  /** 달궈진 열탄 하나를 CORE_THROWN 상태로 띄운다. 착지하면 급속히 눈덩이로 뭉친다 */
  _spawnCore({ x, y, z, vx, vy, vz, heatRatio, source, emberSource = null }) {
    const up = this.state.upgrades;
    const maxHeat = getSnowballMaxHeat(up.coreHeat || 0);
    const ball = this.snowballPool.acquire(
      {
        x, y, z, vx, vy, vz,
        radius: BALANCE.thermalCore.coreRadiusM,
        heat: maxHeat * heatRatio,
        maxHeat,
        hitCount: 0,
        generation: 0,
        state: SNOWBALL_STATES.CORE_THROWN,
        launchedByHammer: false,
        emberSource,
      },
      up.maxActiveBalls || 0
    );
    if (!ball) return null;
    ball.skipFlightCollision = false;
    this.state.stats.totalSummons += 1;
    this.events.push({ type: 'snowball_summoned', id: ball.id, source, x, y, z, radius: ball.radius });
    return ball;
  }

  /** 중앙 화로 근처 [E]: 플레이어 쪽으로 열탄 하나를 튕겨 낸다 */
  summonSnowball() {
    const p = this.state.player;
    if (!isNearHearth(p.x, p.z, BALANCE.hearth.summonRangeM) || p.hearthSummonCooldown > 0) return null;
    p.hearthSummonCooldown = 0.35;
    const px = p.x - WORLD.hearthPos.x;
    const pz = p.z - WORLD.hearthPos.z;
    const e = BALANCE.ember;
    const { x: hx, z: hz } = WORLD.hearthPos;
    const dist = Math.max(e.landMinM, Math.hypot(px, pz) - e.summonStandoffM);
    // 플레이어 쪽이 구조물로 막혀 있으면 좌우로 조금씩 돌려 빈자리를 찾는다
    const base = Math.atan2(px, pz);
    let ang = base;
    for (let i = 1; i <= e.clearTries && !this._isEmberSpotClear(hx + Math.sin(ang) * dist, hz + Math.cos(ang) * dist); i++) {
      ang = base + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.3;
    }
    return this._launchEmber({ hx, hz, ang, dist, heightM: e.boilerLaunchHeightM, heatRatio: BALANCE.hearth.spawnHeatRatio, source: 'hearth' });
  }

  _isEmberSpotClear(x, z) {
    return !findBlockingLandmark(x, z, BALANCE.ember.landClearanceM) && !isOnOutpostFloor(x, z);
  }

  /** 화구에서 (ang, dist) 지점까지 포물선으로 열탄을 던진다 */
  _launchEmber({ hx, hz, ang, dist, heightM, heatRatio, source, emberSource = null }) {
    const e = BALANCE.ember;
    const dx = Math.sin(ang);
    const dz = Math.cos(ang);
    const bound = PLAYER.worldBound - R_MIN;
    const lx = Math.max(-bound, Math.min(bound, hx + dx * dist));
    const lz = Math.max(-bound, Math.min(bound, hz + dz * dist));
    const sy = getGroundElevation(hx, hz) + heightM;
    const landY = this.getSnowSurfaceY(lx, lz) + BALANCE.thermalCore.coreRadiusM * 0.88;
    const launch = getEmberLaunch(dist - e.launchRadiusM, sy - landY);
    const ball = this._spawnCore({
      x: hx + dx * e.launchRadiusM,
      y: sy,
      z: hz + dz * e.launchRadiusM,
      vx: dx * launch.speed,
      vy: launch.vy,
      vz: dz * launch.speed,
      heatRatio,
      source,
      emberSource,
    });
    if (ball) ball.skipFlightCollision = true; // 화구에서 나오므로 나는 동안에는 화로에 부딪히지 않는다
    return ball;
  }

  /** v68: 화로에서 불똥 하나가 랜덤 방향 눈밭(2.4~5.5m)으로 포물선을 그리며 튀어나온다 */
  _popEmber(hx, hz, emberSource) {
    const e = BALANCE.ember;
    let ang = 0;
    let dist = e.landMinM;
    for (let i = 0; i < e.clearTries; i++) {
      ang = Math.random() * Math.PI * 2;
      dist = e.landMinM + (e.landMaxM - e.landMinM) * Math.random();
      if (this._isEmberSpotClear(hx + Math.sin(ang) * dist, hz + Math.cos(ang) * dist)) break;
    }
    const heightM = emberSource === 'hearth' ? e.boilerLaunchHeightM : e.launchHeightM;
    return this._launchEmber({ hx, hz, ang, dist, heightM, heatRatio: e.heatRatio, source: 'ember', emberSource });
  }

  /** v68: 중앙 화로와 설치된 재점화 화로의 불똥 주기. 활성 눈덩이가 한도 미만일 때만 나온다 */
  _updateEmbers(dt) {
    const e = BALANCE.ember;
    const p = this.state.player;
    const maxActive = getSnowballMaxActive(this.state.upgrades.maxActiveBalls || 0);
    const inRange = (x, z) => Math.hypot(p.x - x, p.z - z) <= e.activeRangeM;
    let sources = inRange(WORLD.hearthPos.x, WORLD.hearthPos.z) ? 1 : 0;
    for (const c of this.contraptions.items) if (c.type === 'collector_hearth' && inRange(c.x, c.z)) sources++;
    const cap = getEmberWaitingCap(maxActive, sources);
    const tick = (src, id, hx, hz, isCollector) => {
      src.emberTimer = (src.emberTimer ?? e.collectorIntervalSec) - dt;
      if (src.emberTimer > 0) return;
      if (!inRange(hx, hz)) return;
      let waiting = 0;
      let total = 0;
      for (const b of this.snowballPool.activeList) {
        if (b.emberSource === null) continue;
        total++;
        if (b.emberSource === id) waiting++;
      }
      if (this.snowballPool.getActiveCount() >= maxActive || total >= cap.total || waiting >= cap.perSource) return;
      if (!this._popEmber(hx, hz, id)) return;
      if (isCollector) src.flashTimer = Math.max(src.flashTimer || 0, 0.25);
      if (src.emberBurst > 1) {
        src.emberBurst -= 1;
        src.emberTimer = e.initialGapSec;
      } else {
        src.emberBurst = 0;
        src.emberTimer = getEmberIntervalSec(isCollector, waiting + 1, Math.random());
      }
    };
    // 곁에 남은 눈덩이가 하나도 없으면 기다리던 시간을 줄여 바로 채운다
    if (this.hearthEmber.emberTimer > e.emptyIntervalSec && !this.snowballPool.activeList.some((b) => b.emberSource === 'hearth')) {
      this.hearthEmber.emberTimer = e.emptyIntervalSec;
    }
    tick(this.hearthEmber, 'hearth', WORLD.hearthPos.x, WORLD.hearthPos.z, false);
    for (const c of this.contraptions.items) {
      if (c.type === 'collector_hearth') tick(c, c.id, c.x, c.z, true);
    }
  }

  /** 시작·초기화·불러오기 직후: 첫 불똥 1~2개가 바로 튀어나온다 */
  _resetEmbers() {
    this.hearthEmber = { emberTimer: BALANCE.ember.initialDelaySec, emberBurst: BALANCE.ember.initialBurst };
  }

  /** 시선/근접 범위(maxRange) 내 열기 눈덩이 탐색 */
  findTargetSnowball(maxRange, preferHeld = true) {
    const p = this.state.player;
    if (preferHeld && p.heldSnowballId) {
      const held = this.snowballPool.getById(p.heldSnowballId);
      if (held && held.active && held.state !== SNOWBALL_STATES.EXPLODING) {
        return { ball: held, dist: Math.hypot(held.position.x - p.x, held.position.z - p.z), rayHit: true };
      }
    }

    const { dx, dy, dz } = this.getLookDirection();
    const ox = p.x;
    const oy = p.y + PLAYER.eyeHeight;
    const oz = p.z;
    const fx = Math.sin(p.yaw);
    const fz = Math.cos(p.yaw);

    let best = null;
    let bestScore = Infinity;

    for (let i = 0; i < this.snowballPool.activeList.length; i++) {
      const ball = this.snowballPool.activeList[i];
      if (!ball.active || ball.state === SNOWBALL_STATES.EXPLODING || ball.state === SNOWBALL_STATES.REHEATING) continue;
      const bx = ball.position.x - p.x;
      const bz = ball.position.z - p.z;
      const horizDist = Math.hypot(bx, bz);
      const reach = getBallReachRange(maxRange, ball.radius);
      if (horizDist > reach) continue;

      const tRay = raySphereHit(
        ox, oy, oz, dx, dy, dz,
        ball.position.x, ball.position.y, ball.position.z,
        ball.radius + 0.58,
        reach + 1.5
      );
      const forwardDot = horizDist > 1e-4 ? (bx * fx + bz * fz) / horizDist : 1;
      if (tRay === Infinity && forwardDot < 0.45) continue;

      const score = tRay < Infinity ? tRay * 0.75 : horizDist + (1 - forwardDot) * 2.4;
      if (score < bestScore) {
        bestScore = score;
        best = { ball, dist: horizDist, rayHit: tRay < Infinity };
      }
    }
    return best;
  }

  /** v61: 3.2m 이내에 잡아서 굴릴 저속 지상 구체(리바운드 강타 대상 아님) 조준 여부 */
  canGrabSlowSnowball() {
    const hit = this.findTargetSnowball(BALANCE.snowball.grabRangeM, false);
    if (!hit) return false;
    const { ball } = hit;
    this._refreshMaxed(ball);
    if (ball.isMaxed) return false; // v66: 최대치 공은 잡히지 않고 즉시 주먹 타격
    return (
      ball.state === SNOWBALL_STATES.FREE_ROLLING &&
      !ball.launchedByHammer &&
      ball.velocity.length() < BALANCE.hammer.reboundMinSpeed &&
      ball.generation === 0
    );
  }

  /** 구체 3.2m 이내 HELD_ROLLING 진입 ([좌클릭 홀드] / [E 토글]) */
  tryGrabSnowball(mode = 'toggle') {
    const p = this.state.player;
    const hit = this.findTargetSnowball(BALANCE.snowball.grabRangeM, false);
    if (!hit) return null;

    if (p.heldSnowballId && p.heldSnowballId !== hit.ball.id) {
      this.releaseHeldSnowball(true);
    }

    const ball = hit.ball;
    this._refreshMaxed(ball);
    if (ball.isMaxed) {
      // v68: 한계 크기는 손으로 밀 수 없다 (속도 0). 망치로 날리거나 깨뜨려야 한다
      if (mode !== 'hold') this.events.push({ type: 'snowball_too_heavy', id: ball.id });
      return null;
    }
    this.releaseSled(); // 두 손이 필요하다
    ball.state = SNOWBALL_STATES.HELD_ROLLING;
    ball.velocity.y = 0;
    ball.idleSec = 0;
    ball.emberSource = null;
    p.heldSnowballId = ball.id;
    p.heldSnowballMode = mode;
    p.rollMomentum = 0; // v68: 새로 잡으면 정지 마찰부터

    this.events.push({ type: 'snowball_grabbed', id: ball.id, mode });
    return ball;
  }

  /** HELD_ROLLING 해제 -> FREE_ROLLING 전환 */
  releaseHeldSnowball(keepMomentum = true) {
    const p = this.state.player;
    if (!p.heldSnowballId) return null;
    const ball = this.snowballPool.getById(p.heldSnowballId);
    p.heldSnowballId = null;
    p.heldSnowballMode = null;

    if (ball && ball.active && ball.state === SNOWBALL_STATES.HELD_ROLLING) {
      ball.state = SNOWBALL_STATES.FREE_ROLLING;
      if (!keepMomentum) {
        ball.velocity.set(0, 0, 0);
      } else {
        ball.velocity.x = ball.velocity.x * 0.65 + p.vx * 0.35;
        ball.velocity.z = ball.velocity.z * 0.65 + p.vz * 0.35;
        ball.velocity.y = 0;
      }
      this.events.push({ type: 'snowball_released', id: ball.id });
      return ball;
    }
    return null;
  }

  /** [V] 잔해 음파 탐지 핑 (쿨타임 4초) */
  performScrapRadar(ox = null, oz = null, ballRadius = R_MIN, heatRatio = 0, ignoreCooldown = false) {
    const p = this.state.player;
    if (!ignoreCooldown) {
      if (p.radarCooldown > 0) return { pinged: false, count: 0 };
      p.radarCooldown = BALANCE.scrapMounds.radarCooldownSec;
    }
    const cx = ox ?? p.x;
    const cz = oz ?? p.z;
    const radius = getScrapRadarRadius(this.state.upgrades.scrapRadar || 0, ballRadius, heatRatio);
    const found = this.scrapMounds.triggerRadarPing(cx, cz, radius);
    this.events.push({
      type: 'scrap_radar_ping',
      x: cx,
      y: p.y + 0.2,
      z: cz,
      radius,
      count: found.length,
    });
    return { pinged: true, radius, count: found.length, mounds: found };
  }

  /** 시선 안에 드러난 동결 고철 더미 발굴 타격 */
  _tryExcavateAimedMound() {
    const p = this.state.player;
    const { dx, dy, dz } = this.getLookDirection();
    const target = this.scrapMounds.getExposedTarget(p.x, p.y + PLAYER.eyeHeight, p.z, dx, dy, dz);
    if (!target) return null;
    p.swingCooldown = 0.26;
    const res = this.scrapMounds.hitMound(target.id, this);
    if (res) {
      this.events.push({
        type: 'scrap_excavate_swing',
        toolLevel: this.state.upgrades.excavationTool || 0,
        excavated: res.excavated,
      });
    }
    return res;
  }

  /** [E] 상호작용: 굴리기 해제 -> 발굴 -> 거점 작업대 -> 소형 기계 -> 떨어진 덩어리 줍기 -> 눈덩이 잡기 -> 화로 소환 */
  performInteract() {
    const p = this.state.player;
    if (p.heldSnowballId) {
      const rel = this.releaseHeldSnowball(true);
      if (rel) return { action: 'release_snowball', id: rel.id };
    }

    const digRes = this._tryExcavateAimedMound();
    if (digRes) return { action: 'excavate_scrap', ...digRes };

    const station = this._findStation();
    if (station) return this._useStation(station);

    const machine = this._findMachineAction();
    if (machine) return this._useMachine(machine);

    const picked = this.pickUpDroppedChunk();
    if (picked) return { action: 'pick_up_chunk', chunk: picked };

    const grabbed = this.tryGrabSnowball('toggle');
    if (grabbed) return { action: 'grab_snowball', id: grabbed.id };

    if (isNearHearth(p.x, p.z, BALANCE.hearth.summonRangeM)) {
      const summoned = this.summonSnowball();
      if (summoned) return { action: 'summon_hearth_snowball', id: summoned.id };
    }
    return null;
  }

  /** [좌클릭 단타] 동결 부품 자동 발굴 -> 맨손 밀기(미해금) / 열기 망치 횡스윙(해금) */
  performHammerSwing() {
    const p = this.state.player;
    if (p.swingCooldown > 0) return null;

    // 1) 3.8m 이내 EXPOSED 동결 고철 더미 조준 시 자동 발굴 도구 전환 타격
    if (!p.heldSnowballId) {
      const digRes = this._tryExcavateAimedMound();
      if (digRes) return { hit: true, action: 'excavate_scrap', ...digRes };
    }

    p.swingCooldown = BALANCE.hammer.swingCooldownSec;

    // 2) 조준한 자석 수거기 때리기 (눈덩이를 조준했으면 눈덩이가 먼저)
    if (!p.heldSnowballId && !this.findTargetSnowball(BALANCE.hammer.swingRangeM, false)?.rayHit) {
      const { dx, dy, dz } = this.getLookDirection();
      const aimed = this.machines.findTargeted(p.x, p.y + PLAYER.eyeHeight, p.z, dx, dy, dz, BALANCE.hammer.swingRangeM);
      if (aimed?.type === 'scrap_sweeper') {
        this.events.push({ type: this.state.upgrades.unlockThermalHammer >= 1 ? 'hammer_swing_start' : 'hammer_push_start', hit: true, isRebound: false });
        return { hit: true, action: 'strike_sweeper', ...this.machines.strikeSweeper(aimed, this) };
      }
    }

    let ball = null;
    let wasHeld = false;
    if (p.heldSnowballId) {
      const held = this.snowballPool.getById(p.heldSnowballId);
      if (held && held.active && held.state === SNOWBALL_STATES.HELD_ROLLING) {
        ball = held;
        wasHeld = true;
        p.heldSnowballId = null;
        p.heldSnowballMode = null;
      }
    }
    if (!ball) {
      const found = this.findTargetSnowball(BALANCE.hammer.swingRangeM, false);
      if (found) ball = found.ball;
    }

    const hammerUnlocked = (this.state.upgrades.unlockThermalHammer || 0) >= 1;

    if (!ball) {
      this.events.push({
        type: hammerUnlocked ? 'hammer_swing_start' : 'hammer_push_start',
        hit: false,
        isRebound: false,
      });
      return { hit: false };
    }

    this._refreshMaxed(ball);
    if (this._canShatter(ball, hammerUnlocked)) return this._performShatterHit(ball, hammerUnlocked);

    // 맨손 모드: 리바운드/오버차지 없이 부드러운 맨손 밀기(Gentle Push)
    if (!hammerUnlocked) {
      const pushSpeed = getGentlePushSpeed(ball.radius, 0);
      const pushPitch = Math.max(0.08, Math.min(0.45, p.pitch + 0.12));
      const cosP = Math.cos(pushPitch);
      ball.velocity.set(
        Math.sin(p.yaw) * cosP * pushSpeed,
        Math.sin(pushPitch) * pushSpeed * 0.55,
        Math.cos(p.yaw) * cosP * pushSpeed
      );
      ball.state = SNOWBALL_STATES.FREE_ROLLING;
      ball.emberSource = null;
      ball.idleSec = 0;
      this.state.stats.totalStrikes += 1;
      this.events.push({ type: 'hammer_push_start', hit: true, isRebound: false });
      this.events.push({
        type: 'snowball_strike',
        id: ball.id,
        hitCount: ball.hitCount,
        launchSpeed: pushSpeed,
        x: ball.position.x,
        y: ball.position.y,
        z: ball.position.z,
        hitstopSec: 0,
        gentlePush: true,
      });
      return { hit: true, isRebound: false, overcharged: false, ball, launchSpeed: pushSpeed, gentlePush: true };
    }

    const curSpeed = ball.velocity.length();
    const isRebound = !wasHeld
      && (ball.state === SNOWBALL_STATES.AIRBORNE || ball.state === SNOWBALL_STATES.FREE_ROLLING)
      && (ball.launchedByHammer || curSpeed >= BALANCE.hammer.reboundMinSpeed || ball.generation > 0);

    if (isRebound) {
      ball.hitCount += 1;
      ball.heat = Math.min(ball.maxHeat, ball.heat + ball.maxHeat * BALANCE.hammer.reboundHeatGainRatio);
      ball.overchargeTimer = getOverchargeDurationSec(this.state.upgrades.overchargeChain || 0);
      this.state.stats.totalRebounds += 1;
      this.state.stats.totalOvercharges += 1;
      if (ball.hitCount > this.state.stats.maxCombo) this.state.stats.maxCombo = ball.hitCount;
    }

    const launchSpeed = getHammerLaunchSpeed(ball.radius, this.state.upgrades.hammerForce || 0, isRebound);
    const pitchBonusRad = (BALANCE.hammer.launchPitchBonusDeg * Math.PI) / 180;
    const launchPitch = Math.max(pitchBonusRad, Math.min(1.15, p.pitch + pitchBonusRad));
    const cosP = Math.cos(launchPitch);

    ball.velocity.set(
      Math.sin(p.yaw) * cosP * launchSpeed,
      Math.sin(launchPitch) * launchSpeed,
      Math.cos(p.yaw) * cosP * launchSpeed
    );
    ball.state = SNOWBALL_STATES.AIRBORNE;
    ball.airTime = 0;
    ball.rampLaunched = false;
    ball.launchedByHammer = true;
    ball.idleSec = 0;

    this.state.stats.totalStrikes += 1;
    this.events.push({ type: 'hammer_swing_start', hit: true, isRebound });

    if (isRebound) {
      const ocLvl = this.state.upgrades.overchargeChain || 0;
      this.events.push({
        type: 'snowball_rebound',
        id: ball.id,
        hitCount: ball.hitCount,
        combo: ball.hitCount,
        launchSpeed,
        heat: ball.heat,
        maxHeat: ball.maxHeat,
        overcharged: true,
        overchargeSec: ball.overchargeTimer,
        overchargeMeltMult: getOverchargeMeltMultiplier(true, ocLvl),
        overchargeWaterMult: getOverchargeWaterMultiplier(true, ocLvl),
        x: ball.position.x,
        y: ball.position.y + ball.radius + 0.35,
        z: ball.position.z,
        hitstopSec: BALANCE.hammer.reboundHitstopSec,
      });
    } else {
      this.events.push({
        type: 'snowball_strike',
        id: ball.id,
        hitCount: ball.hitCount,
        launchSpeed,
        x: ball.position.x,
        y: ball.position.y,
        z: ball.position.z,
        hitstopSec: BALANCE.hammer.normalHitstopSec,
      });
    }

    return { hit: true, isRebound, overcharged: isRebound, ball, launchSpeed, hitCount: ball.hitCount };
  }

  /** 최대치 판정 갱신. 방금 최대치가 됐으면 true */
  _refreshMaxed(ball) {
    const sizeLvl = this.state.upgrades.maxBallSize || 0;
    const was = ball.isMaxed;
    ball.isMaxed = isBallMaxed(ball.radius, sizeLvl);
    if (!ball.isMaxed) ball.shatterHits = 0; // 강화로 한계가 늘면 다시 키울 수 있다
    ball.shatterRequired = ball.isMaxed
      ? getMaxBallShatterHits(sizeLvl, (this.state.upgrades.unlockThermalHammer || 0) >= 1)
      : 0;
    return ball.isMaxed && !was;
  }

  /** 망치로 날려 움직이는 공은 리바운드를 유지하고, 그 밖의 최대치 공은 파쇄 대상 */
  _canShatter(ball, hammerUnlocked) {
    if (!ball.isMaxed) return false;
    if (!hammerUnlocked || ball.shatterHits > 0) return true;
    return !(ball.launchedByHammer && ball.velocity.length() >= BALANCE.hammer.reboundMinSpeed);
  }

  /** 멈춰 선 최대치 공 속으로 걸어 들어가 시야가 파묻히지 않게 막는다 (옆으로는 미끄러져 지나감) */
  _blockByMaxedBalls() {
    const p = this.state.player;
    for (const ball of this.snowballPool.activeList) {
      if (!ball.isMaxed || ball.state !== SNOWBALL_STATES.FREE_ROLLING) continue;
      if (ball.velocity.length() >= BALANCE.hammer.reboundMinSpeed) continue;
      const dx = p.x - ball.position.x;
      const dz = p.z - ball.position.z;
      const d = Math.hypot(dx, dz);
      const min = getMaxedBallStandDistance(ball.radius);
      if (d >= min || d < 1e-4) continue;
      const res = resolveCircleAgainstLandmarks(ball.position.x + (dx / d) * min, ball.position.z + (dz / d) * min, PLAYER.radius);
      if (res.hits.length > 0) continue; // 벽에 낄 상황이면 막지 않는다
      p.x = res.x;
      p.z = res.z;
    }
  }

  _performShatterHit(ball, hammerUnlocked) {
    const p = this.state.player;
    const h = BALANCE.shatter;
    p.swingCooldown = hammerUnlocked ? h.hammerCooldownSec : h.punchCooldownSec;
    const dx = ball.position.x - p.x;
    const dz = ball.position.z - p.z;
    const len = Math.hypot(dx, dz) || 1;

    ball.state = SNOWBALL_STATES.FREE_ROLLING;
    ball.velocity.set(0, 0, 0);
    ball.idleSec = 0;
    ball.shatterHits += 1;
    ball.squashTimer = h.squashSec;
    ball.squashDirX = dx / len;
    ball.squashDirZ = dz / len;
    this.state.stats.totalStrikes += 1;

    const progress = ball.getShatterProgress();
    const isFinal = ball.shatterHits >= ball.shatterRequired;
    this.events.push({
      type: 'shatter_hit',
      id: ball.id,
      hits: ball.shatterHits,
      required: ball.shatterRequired,
      progress,
      isFinal,
      isHammer: hammerUnlocked,
      side: ball.shatterHits % 2 === 1 ? 'left' : 'right',
      x: ball.position.x - (dx / len) * ball.radius * 0.9,
      y: ball.position.y + ball.radius * 0.15,
      z: ball.position.z - (dz / len) * ball.radius * 0.9,
      dirX: dx / len,
      dirZ: dz / len,
    });
    const burst = isFinal ? this._shatterSnowball(ball, dx / len, dz / len) : null;
    return { hit: true, action: 'shatter', isRebound: false, shattered: isFinal, progress, ball, burst };
  }

  /** 원형 해빙 + 융해수 회수 공통 처리 */
  _meltAndCollect(x, z, radius, depth, hitCount = 0, isOver = false) {
    const area = this.snowGrid.meltCircle(x, z, radius, depth);
    return { area, liters: this._collectMeltwater(area, x, z, { hitCount, isOver }) };
  }

  _resetEdgeMelt() {
    this._edge = { accumSec: 0, queue: [], cell: 0, scan: null, wisps: 0, liters: 0, area: 0, settleSec: 0, x: 0, z: 0 };
  }

  /** v72: 잔설 열전도 — passSec마다 주변의 덜 녹은 청크를 모아, 프레임당 정해진 셀 수만큼만 훑는다 */
  _updateEdgeMelt(dt) {
    const level = this.state.upgrades.edgeMeltConduction || 0;
    if (level < 1) return;
    const e = BALANCE.edgeMelt;
    const s = this._edge;
    const p = this.state.player;
    s.accumSec += dt;
    if (s.queue.length === 0 && s.accumSec >= e.passSec) {
      s.queue = this.snowGrid.collectThawingChunks(p.x, p.z, e.rangeM);
      s.cell = 0;
      s.wisps = 0;
      s.scan = {
        worldX: p.x,
        worldZ: p.z,
        rangeM: e.rangeM,
        neighborRatio: getEdgeMeltNeighborRatio(level),
        maxDepthM: getEdgeMeltMaxDepth(level),
        meltM: getEdgeMeltRate(level) * Math.min(e.maxStepSec, s.accumSec),
      };
      s.accumSec = 0;
    }

    const cells = this.snowGrid.n * this.snowGrid.n;
    const onMelt = (x, z, area, gone) => {
      s.liters += this._collectMeltwater(area, x, z);
      s.area += area;
      s.x = x;
      s.z = z;
      if (gone && s.wisps < e.wispsPerPass && Math.hypot(x - p.x, z - p.z) < e.wispRangeM && Math.random() < e.wispChance) {
        s.wisps++;
        this.events.push({ type: 'edge_melt_wisp', x, y: this.getSnowSurfaceY(x, z), z });
      }
    };
    let budget = e.cellsPerFrame;
    while (budget > 0 && s.queue.length > 0) {
      const count = Math.min(budget, cells - s.cell);
      this.snowGrid.conductChunk(s.queue[s.queue.length - 1], s.cell, count, s.scan, onMelt);
      budget -= count;
      s.cell += count;
      if (s.cell >= cells) {
        s.queue.pop();
        s.cell = 0;
      }
    }

    // 융해수는 바로 담기고, 팝업만 모아서 한 번 띄운다
    s.settleSec += dt;
    if (s.settleSec >= e.settleSec && s.liters >= e.popupMinLiters) {
      this.events.push({
        type: 'water_popup', quiet: true, liters: s.liters, deltaAreaM2: s.area,
        x: s.x, y: this.getSnowSurfaceY(s.x, s.z) + 0.4, z: s.z,
      });
      s.settleSec = 0;
      s.liters = 0;
      s.area = 0;
    }
  }

  /** v72: 파쇄 지점 둘레에서 남은 눈을 찾아 count개의 목표로 나눈다 (고립·얇은 잔설 먼저, 서로 겹치지 않게) */
  _pickSeekTargets(x, z, scanRadius, count, level, spacingM) {
    const samples = getShatterSeekSampleCount(level);
    if (count <= 0 || samples <= 0) return [];
    const grid = this.snowGrid;
    const cs = grid.cellSize;
    const bound = PLAYER.worldBound - 0.5;
    const spin = Math.random() * Math.PI * 2;
    const found = new Map();
    for (let i = 0; i < samples; i++) {
      // 황금각 나선으로 고르게 뿌리고, 표본마다 3x3칸에서 가장 급한 잔설을 고른다
      const r = scanRadius * Math.sqrt((i + 0.5) / samples);
      const a = spin + i * Math.PI * (3 - Math.sqrt(5));
      const cix = Math.round((x + Math.cos(a) * r) / cs);
      const ciz = Math.round((z + Math.sin(a) * r) / cs);
      let best = null;
      for (let iz = ciz - 1; iz <= ciz + 1; iz++) {
        for (let ix = cix - 1; ix <= cix + 1; ix++) {
          const depth = grid.depthAt(ix, iz);
          if (depth <= BALANCE.shatterSeek.minDepthM) continue;
          if (Math.abs(ix * cs) > bound || Math.abs(iz * cs) > bound) continue;
          const score = getShatterSeekWeight(depth, grid.getMeltedNeighborRatio(ix, iz));
          if (!best || score > best.score) best = { x: ix * cs, z: iz * cs, score };
        }
      }
      if (best) found.set(`${best.x},${best.z}`, best);
    }
    const pool = [...found.values()];
    const picked = [];
    while (pool.length > 0 && picked.length < count) {
      let top = pool[0];
      for (const t of pool) if (t.score > top.score) top = t;
      picked.push({ x: top.x, z: top.z });
      for (const t of pool) {
        if (Math.hypot(t.x - top.x, t.z - top.z) < spacingM) t.score *= BALANCE.shatterSeek.crowdPenalty;
      }
    }
    return picked;
  }

  /** 최종 타격: 본체 제거 + 중심 해빙 + 뜨거운 파편 N개 비산 */
  _shatterSnowball(ball, dirX, dirZ) {
    const h = BALANCE.shatter;
    const blastLvl = this.state.upgrades.pressureBlast || 0;
    const { radius, hitCount } = ball;
    const bx = ball.position.x;
    const by = ball.position.y;
    const bz = ball.position.z;
    const isOver = ball.isOvercharged();
    const meltDepth = getShatterMeltDepth(radius, ball.getHeatRatio(), blastLvl, this.treasures.getUnlockedCoreCount());
    const coreRadius = getShatterCoreMeltRadius(radius);
    const core = this._meltAndCollect(bx, bz, coreRadius, meltDepth, hitCount, isOver);

    const count = Math.min(getShatterFragmentCount(radius, blastLvl), h.fragmentPoolCap - this.shatterFragments.length);
    const meltRadius = getShatterFragmentMeltRadius(radius, blastLvl);
    const volley = { remaining: count, area: core.area, liters: core.liters, x: bx, y: by, z: bz };
    const fwd = Math.atan2(dirZ, dirX);
    const bound = PLAYER.worldBound - 0.5;

    // v72: 일부 파편은 남은 눈을 겨눈다
    const seekLvl = this.state.upgrades.shatterSeeking || 0;
    const scanRadius = getShatterSeekScanRadius(seekLvl, getShatterFragmentRange(radius, blastLvl));
    const seekMeltRadius = meltRadius * getShatterSeekMeltBonus(seekLvl);
    const targets = this._pickSeekTargets(bx, bz, scanRadius, Math.round(count * getShatterSeekRatio(seekLvl)), seekLvl, seekMeltRadius * 1.5);
    const makeRadius = () => h.fragmentRadiusMinM + Math.random() * (h.fragmentRadiusMaxM - h.fragmentRadiusMinM);
    for (const t of targets) {
      const len = Math.hypot(t.x - bx, t.z - bz) || 1;
      const off = Math.min(radius * 0.5, len);
      const sx = bx + ((t.x - bx) / len) * off;
      const sy = by + radius * 0.3;
      const sz = bz + ((t.z - bz) / len) * off;
      const fragRadius = makeRadius();
      const launch = getShatterSeekLaunch(t.x - sx, this.getSnowSurfaceY(t.x, t.z) + fragRadius * 0.6 - sy, t.z - sz, scanRadius);
      this.shatterFragments.push(new ShatterFragment({
        x: sx, y: sy, z: sz,
        vx: launch.vx, vy: launch.vy, vz: launch.vz,
        radius: fragRadius,
        meltRadius: seekMeltRadius, meltDepth, hitCount, isOver, volley, seed: Math.random(), seekTarget: t,
      }));
    }

    const loose = count - targets.length;
    for (let i = 0; i < loose; i++) {
      const ang = fwd + ((i + Math.random()) / loose) * Math.PI * 2;
      const cx = Math.cos(ang);
      const cz = Math.sin(ang);
      // 황금비 수열로 거리를 고르게 섞어 한쪽에 몰리지 않게 한다
      const u = (i * 0.618034 + Math.random() * 0.2) % 1;
      const dist = getShatterFragmentDistance(u, cx * dirX + cz * dirZ, radius, blastLvl);
      const tx = Math.max(-bound, Math.min(bound, bx + cx * dist));
      const tz = Math.max(-bound, Math.min(bound, bz + cz * dist));
      const sx = bx + cx * radius * 0.5;
      const sy = by + radius * 0.3;
      const sz = bz + cz * radius * 0.5;
      const vy = h.launchUpMin + Math.random() * (h.launchUpMax - h.launchUpMin);
      const flyX = tx - sx;
      const flyZ = tz - sz;
      const fly = Math.hypot(flyX, flyZ) || 1;
      const spd = getBallisticHorizSpeed(fly, vy, sy - this.getSnowSurfaceY(tx, tz));
      this.shatterFragments.push(new ShatterFragment({
        x: sx, y: sy, z: sz,
        vx: (flyX / fly) * spd, vy, vz: (flyZ / fly) * spd,
        radius: makeRadius(),
        meltRadius, meltDepth, hitCount, isOver, volley, seed: Math.random(),
      }));
    }

    this.state.stats.totalShatters = (this.state.stats.totalShatters || 0) + 1;
    this.events.push({ type: 'snowball_shatter', id: ball.id, x: bx, y: by, z: bz, radius, coreRadius, count, deltaAreaM2: core.area });
    if (this.state.player.heldSnowballId === ball.id) {
      this.state.player.heldSnowballId = null;
      this.state.player.heldSnowballMode = null;
    }
    this.snowballPool.release(ball);
    this._syncSnowStats();
    return { count, coreRadius, meltRadius, deltaAreaM2: core.area };
  }

  _updateShatterFragments(dt) {
    const list = this.shatterFragments;
    if (list.length === 0) return;
    const h = BALANCE.shatter;
    for (const f of list) {
      f.age += dt;
      if (f.residueTimer > 0) {
        f.residueTimer -= dt;
        if (f.residueTimer <= 0) f.done = true;
        continue;
      }
      f.velocity.y -= BALANCE.snowball.gravity * dt;
      f.position.x += f.velocity.x * dt;
      f.position.y += f.velocity.y * dt;
      f.position.z += f.velocity.z * dt;
      const floorY = this.getSnowSurfaceY(f.position.x, f.position.z) + f.radius * 0.6;
      if (f.position.y > floorY && f.age < h.maxFlightSec) continue;

      f.position.y = floorY;
      f.landings += 1;
      const first = f.landings === 1;
      const meltR = first ? f.meltRadius : f.meltRadius * h.bounceRetention;
      const res = this._meltAndCollect(f.position.x, f.position.z, meltR, f.meltDepth, f.hitCount, f.isOver);
      f.position.y = this.getSnowSurfaceY(f.position.x, f.position.z) + f.radius * 0.6;
      const v = f.volley;
      v.area += res.area;
      v.liters += res.liters;
      if (first) {
        this.events.push({ type: 'fragment_land', x: f.position.x, y: f.position.y, z: f.position.z, meltRadius: meltR, deltaAreaM2: res.area, seek: Boolean(f.seekTarget) });
        f.velocity.x *= h.bounceRetention;
        f.velocity.z *= h.bounceRetention;
        f.velocity.y = h.bounceUpSpeed;
      } else {
        f.velocity.set(0, 0, 0);
        f.residueTimer = h.residueSec;
        v.remaining -= 1;
        if (v.remaining === 0 && v.liters >= BALANCE.water.burstPopupMinL) {
          this.events.push({ type: 'water_popup', liters: v.liters, deltaAreaM2: v.area, x: v.x, y: v.y, z: v.z });
        }
      }
    }
    this.shatterFragments = list.filter((f) => !f.done);
  }

  /** [우클릭] 망치 내려찍기 — 해금 시 압력 폭발 & 잔해 음파 탐지 */
  performHammerSlam() {
    const p = this.state.player;
    if ((this.state.upgrades.unlockThermalHammer || 0) < 1) {
      this.events.push({ type: 'hammer_locked_notice' });
      return { hit: false, exploded: false, locked: true };
    }
    if (p.swingCooldown > 0) return null;
    p.swingCooldown = BALANCE.hammer.slamCooldownSec;

    let ball = null;
    if (p.heldSnowballId) {
      const held = this.snowballPool.getById(p.heldSnowballId);
      if (held && held.active && held.state === SNOWBALL_STATES.HELD_ROLLING) ball = held;
    }
    if (!ball) {
      const found = this.findTargetSnowball(BALANCE.hammer.slamRangeM, false);
      if (found) ball = found.ball;
    }

    this.events.push({ type: 'hammer_slam_start', hit: Boolean(ball) });
    if (!ball) return { hit: false, exploded: false };

    const res = this._explodeSnowball(ball, true);
    if (res && res.exploded) {
      this.performScrapRadar(ball.position.x, ball.position.z, ball.radius, ball.getHeatRatio(), true);
    }
    return res;
  }

  _explodeSnowball(ball, byPlayer = true) {
    const p = this.state.player;
    if (p.heldSnowballId === ball.id) {
      p.heldSnowballId = null;
      p.heldSnowballMode = null;
    }

    const bx = ball.position.x;
    const by = ball.position.y;
    const bz = ball.position.z;
    const { radius, heat, maxHeat, hitCount, generation } = ball;
    const up = this.state.upgrades;
    const isOver = ball.isOvercharged();
    const unlockedCores = this.treasures.getUnlockedCoreCount();

    const explodeRadius = getSnowballExplodeRadius(
      radius, heat, maxHeat, hitCount, isOver, up.pressureBlast || 0, up.overchargeChain || 0, unlockedCores
    );
    const meltDepth = getSnowballExplodeMeltDepth(
      radius, heat, maxHeat, hitCount, up.pressureBlast || 0, unlockedCores
    );
    const deltaAreaM2 = this.snowGrid.meltCircle(bx, bz, explodeRadius, meltDepth);

    const waterGainL = this._collectMeltwater(deltaAreaM2, bx, bz, { y: by, hitCount, isOver, burst: true });

    // 폭발 당시 radius >= 기준 체급 * 2.2이면 잔열로 소형 불구슬(generation + 1) 분열
    let childCount = 0;
    if (shouldSnowballSplit(radius, generation)) {
      const s = BALANCE.snowball;
      const nSpawn = getSnowballSplitCount(radius, heat, maxHeat, up.pressureBlast || 0);
      const childR = getSplitChildRadius(radius);
      const childMaxHeat = getSnowballMaxHeat(up.coreHeat || 0);
      const baseAngle = Math.random() * Math.PI * 2;
      for (let i = 0; i < nSpawn; i++) {
        const ang = baseAngle + (i / nSpawn) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
        const spd = s.splitChildSpeedMin + Math.random() * (s.splitChildSpeedMax - s.splitChildSpeedMin);
        const cx = Math.max(-PLAYER.worldBound + childR, Math.min(PLAYER.worldBound - childR, bx + Math.cos(ang) * (radius * 0.55 + 0.25)));
        const cz = Math.max(-PLAYER.worldBound + childR, Math.min(PLAYER.worldBound - childR, bz + Math.sin(ang) * (radius * 0.55 + 0.25)));
        const cy = this.getSnowSurfaceY(cx, cz) + childR + 0.2;
        const child = this.snowballPool.acquire(
          {
            x: cx,
            y: cy,
            z: cz,
            vx: Math.cos(ang) * spd,
            vy: s.splitChildUpSpeed + Math.random() * 1.3,
            vz: Math.sin(ang) * spd,
            radius: childR,
            heat: childMaxHeat * s.splitChildHeatRatio,
            maxHeat: childMaxHeat,
            hitCount,
            generation: generation + 1,
            state: SNOWBALL_STATES.AIRBORNE,
            launchedByHammer: true,
          },
          up.maxActiveBalls || 0
        );
        if (child) childCount++;
      }
    }

    ball.state = SNOWBALL_STATES.EXPLODING;
    ball.explodeTimer = BALANCE.snowball.explodeAnimSec;
    ball.explodeRadius = explodeRadius;
    ball.velocity.set(0, 0, 0);

    this.state.stats.totalExplosions += 1;
    this._syncSnowStats();

    this.events.push({
      type: 'snowball_explode',
      id: ball.id,
      byPlayer,
      x: bx,
      y: by,
      z: bz,
      radius,
      explodeRadius,
      deltaAreaM2,
      waterGainL,
      hitCount,
      generation,
      childCount,
      hitstopSec: byPlayer ? BALANCE.hammer.slamHitstopSec : 0,
    });

    return { hit: true, exploded: true, explodeRadius, deltaAreaM2, waterGainL, childCount };
  }

  _applyRollGrowthAndMelt(ball, ds, dt, growthDs = ds) {
    if (ds <= 1e-4) return 0;
    const up = this.state.upgrades;
    const unlockedCores = this.treasures.getUnlockedCoreCount();
    const maxR = getMaxBallRadius(up.maxBallSize || 0);
    ball.maxHeat = getSnowballMaxHeat(up.coreHeat || 0);

    const isOver = ball.isOvercharged();
    const snowBefore = this.snowGrid.getDepthAtWorld(ball.position.x, ball.position.z);
    const meltR = getSnowballMeltRadius(ball.radius, ball.heat, ball.maxHeat, isOver, up.overchargeChain || 0, unlockedCores);
    const meltD = getSnowballRollMeltDepth(ds, ball.radius, ball.heat, ball.maxHeat, ball.hitCount, unlockedCores);
    const deltaAreaM2 = this.snowGrid.meltCircle(ball.position.x, ball.position.z, meltR, meltD);

    if ((snowBefore > 0.02 || deltaAreaM2 > 0) && growthDs > 1e-5) {
      ball.radius = Math.min(maxR, ball.radius + getSnowballRadiusDelta(ball.radius, growthDs, snowBefore, up.snowAbsorption || 0));
      ball.heat = Math.min(ball.maxHeat, ball.heat + getSnowballHeatDelta(growthDs, ball.hitCount, up.coreHeat || 0));
    }

    if (deltaAreaM2 > 0) {
      ball.totalMeltedM2 += deltaAreaM2;
      this._collectMeltwater(deltaAreaM2, ball.position.x, ball.position.z, { hitCount: ball.hitCount, isOver });

      this._trailAccum += dt;
      if (this._trailAccum >= 0.045) {
        this._trailAccum = 0;
        this.events.push({
          type: 'snowball_melt_trail',
          x: ball.position.x,
          y: ball.position.y - ball.radius * 0.55,
          z: ball.position.z,
          radius: ball.radius,
          heatRatio: ball.getHeatRatio(),
          hitCount: ball.hitCount,
        });
      }
    }
    return deltaAreaM2;
  }

  /** 투석 발판이 쏘아 올린 눈덩이의 착탄: 넓은 원형 해빙 충격파를 내고 남은 힘으로 구른다 */
  _landKickedBall(ball) {
    const up = this.state.upgrades;
    const cores = this.treasures.getUnlockedCoreCount();
    const isOver = ball.isOvercharged();
    const overMult = getOverchargeMeltMultiplier(isOver, up.overchargeChain || 0);
    const { x, z } = ball.position;
    const impactRadius = getKickerImpactRadius(ball.radius, ball.airTime, up.kicker_tension || 0, overMult);
    const area = this.snowGrid.meltCircle(x, z, impactRadius, getMeteorImpactMeltDepth(ball.radius, ball.airTime, ball.hitCount, 1, cores));
    ball.totalMeltedM2 += area;
    const waterGainL = this._collectMeltwater(area, x, z, {
      y: ball.position.y, hitCount: ball.hitCount, isOver, burst: true, ...getKickerWaterRecovery(up.kicker_preheat || 0),
    });
    const keep = BALANCE.machines.spring_kicker.rollRetention;
    const airTime = ball.airTime;
    ball.velocity.set(ball.velocity.x * keep, 0, ball.velocity.z * keep);
    ball.state = SNOWBALL_STATES.FREE_ROLLING;
    ball.rampLaunched = false;
    ball.kicked = false;
    ball.airTime = 0;
    ball.idleSec = 0;
    ball.position.y = this.getSnowSurfaceY(x, z) + ball.radius * 0.88;
    this.state.stats.totalMeteorImpacts += 1;
    this.events.push({
      type: 'meteor_impact', id: ball.id, kicked: true, x, y: ball.position.y, z,
      impactRadius, airTime, deltaAreaM2: area, waterGainL, isOvercharged: isOver,
    });
  }

  _updateSnowballs(dt) {
    const p = this.state.player;
    const s = BALANCE.snowball;
    const up = this.state.upgrades;
    const unlockedCores = this.treasures.getUnlockedCoreCount();
    const active = this.snowballPool.activeList;
    const maxHeat = getSnowballMaxHeat(up.coreHeat || 0);
    const heatCoolPerSec = getSnowballHeatCoolPerSec(up.coreHeat || 0);

    for (let i = active.length - 1; i >= 0; i--) {
      const ball = active[i];
      if (!ball.active) continue;
      ball.maxHeat = maxHeat;
      ball.age += dt;
      if (ball.launchedByHammer) ball.emberSource = null; // 망치·자석·장치가 움직인 공은 더 이상 대기 중인 불똥이 아니다
      if (ball.squashTimer > 0) ball.squashTimer = Math.max(0, ball.squashTimer - dt);
      if (ball.state !== SNOWBALL_STATES.EXPLODING && ball.state !== SNOWBALL_STATES.REHEATING && this._refreshMaxed(ball)) {
        const wasHeld = p.heldSnowballId === ball.id;
        ball.radius = Math.max(ball.radius, getMaxBallRadius(up.maxBallSize || 0)); // 한계 반지름 = 미는 속도 0 지점
        if (wasHeld) {
          this.releaseHeldSnowball(false); // 한계에 닿으면 손에서 놓여 바로 때릴 수 있다
        }
        this.events.push({ type: 'snowball_maxed', id: ball.id, wasHeld, x: ball.position.x, y: ball.position.y, z: ball.position.z, radius: ball.radius });
      }
      if (ball.overchargeTimer > 0) ball.overchargeTimer = Math.max(0, ball.overchargeTimer - dt);
      if (ball.gateCooldown > 0) ball.gateCooldown = Math.max(0, ball.gateCooldown - dt);
      if (ball.rampCooldown > 0) ball.rampCooldown = Math.max(0, ball.rampCooldown - dt);
      if (ball.collectorCooldown > 0) ball.collectorCooldown = Math.max(0, ball.collectorCooldown - dt);

      if (ball.state === SNOWBALL_STATES.EXPLODING) {
        ball.explodeTimer -= dt;
        if (ball.explodeTimer <= 0) this.snowballPool.release(ball);
        continue;
      }

      if (ball.state === SNOWBALL_STATES.REHEATING) {
        // 재점화 회수 화로 내부에서 0.8초 재가열 중 (ContraptionManager.update에서 관리)
        continue;
      }

      if (ball.state === SNOWBALL_STATES.CORE_FORMING) {
        const tc = BALANCE.thermalCore;
        ball.formTimer -= dt;
        const progress = Math.min(1, 1 - Math.max(0, ball.formTimer) / Math.max(0.01, tc.formDurationSec));
        // easeOutBack
        const c1 = 1.70158;
        const c3 = c1 + 1;
        const u = progress - 1;
        const eased = 1 + c3 * u * u * u + c1 * u * u;
        ball.radius = Math.max(tc.coreRadiusM, ball.formStartRadius + (ball.formTargetRadius - ball.formStartRadius) * eased);
        ball.position.y = this.getSnowSurfaceY(ball.position.x, ball.position.z) + ball.radius * 0.88;
        if (ball.formTimer <= 0) {
          ball.radius = ball.formTargetRadius;
          ball.state = SNOWBALL_STATES.FREE_ROLLING;
          ball.velocity.set(ball.formCarryVx || 0, 0, ball.formCarryVz || 0);
          ball.idleSec = 0;
        }
        continue;
      }

      if (ball.state === SNOWBALL_STATES.CORE_THROWN) {
        ball.velocity.y -= s.gravity * dt;
        const drag = Math.max(0, 1 - s.airDrag * dt);
        ball.velocity.x *= drag;
        ball.velocity.z *= drag;
        ball.position.x += ball.velocity.x * dt;
        ball.position.y += ball.velocity.y * dt;
        ball.position.z += ball.velocity.z * dt;
        if (!ball.skipFlightCollision) this._resolveBallWorldCollisions(ball, true);

        const surfY = this.getSnowSurfaceY(ball.position.x, ball.position.z);
        const floorY = surfY + ball.radius * 0.88;
        if (ball.position.y <= floorY) {
          ball.position.y = floorY;
          const tc = BALANCE.thermalCore;
          const snowDepth = this.snowGrid.getDepthAtWorld(ball.position.x, ball.position.z);

          // 눈밭이면 증기와 함께 눈을 녹이고, 이미 녹은 땅이어도 남은 물기를 끌어모아 같은 크기로 뭉친다
          const onSnow = snowDepth >= 0.05;
          if (onSnow) {
            const dArea = this.snowGrid.meltCircle(ball.position.x, ball.position.z, tc.impactMeltRadiusM, tc.impactMeltDepthM);
            this._collectMeltwater(dArea, ball.position.x, ball.position.z);
          }
          ball.state = SNOWBALL_STATES.CORE_FORMING;
          ball.formTimer = tc.formDurationSec;
          ball.formStartRadius = tc.coreRadiusM;
          ball.formTargetRadius = R_MIN;
          ball.formCarryVx = ball.velocity.x * tc.formCarrySpeedRatio;
          ball.formCarryVz = ball.velocity.z * tc.formCarrySpeedRatio;
          ball.velocity.set(0, 0, 0);
          this._resolveBallWorldCollisions(ball, false);
          this.events.push({
            type: 'core_sizzle',
            id: ball.id,
            x: ball.position.x,
            y: surfY + 0.2,
            z: ball.position.z,
            radius: tc.impactMeltRadiusM * (onSnow ? 1 : 0.55),
            bareGround: !onSnow,
          });
        }
        continue;
      }

      if (ball.state === SNOWBALL_STATES.HELD_ROLLING) {
        if (p.heldSnowballId !== ball.id) {
          ball.state = SNOWBALL_STATES.FREE_ROLLING;
        } else {
          const prevX = ball.position.x;
          const prevZ = ball.position.z;
          const moveSpeed = Math.hypot(p.vx, p.vz);
          const bobScale = Math.min(1, ball.radius / s.refRadiusM);
          const pushBob = Math.sin(this.state.elapsedSec * 8.5) * bobScale * Math.min(s.holdBobAmpM, (moveSpeed / BALANCE.movement.baseWalkSpeed) * 0.06);
          const holdDist = getBallHoldDistance(ball.radius) + pushBob;
          const tx = Math.max(-PLAYER.worldBound + ball.radius, Math.min(PLAYER.worldBound - ball.radius, p.x + Math.sin(p.yaw) * holdDist));
          const tz = Math.max(-PLAYER.worldBound + ball.radius, Math.min(PLAYER.worldBound - ball.radius, p.z + Math.cos(p.yaw) * holdDist));
          const follow = 1 - Math.exp(-s.holdSpringRate * dt);
          // v67: 실제로 걸은 만큼 공도 함께 옮긴 뒤 스프링으로 맞춰, 걸을 때 공이 발밑으로 밀려들지 않는다
          const carriedX = prevX + (this._walkDx || 0) * s.holdMoveCarry;
          const carriedZ = prevZ + (this._walkDz || 0) * s.holdMoveCarry;
          ball.position.x = carriedX + (tx - carriedX) * follow;
          ball.position.z = carriedZ + (tz - carriedZ) * follow;
          this._resolveBallWorldCollisions(ball, false);

          const dx = ball.position.x - prevX;
          const dz = ball.position.z - prevZ;
          const ds = Math.hypot(dx, dz);
          const playerMoveDs = Math.hypot(p.vx * dt, p.vz * dt);
          const growthDs = getHeldRollGrowthDistance(ds, playerMoveDs, dt);
          ball.velocity.set(dx / dt, 0, dz / dt);
          ball.idleSec = 0;

          applyRollingQuaternion(ball, dx, dz, 1.0);
          this._applyRollGrowthAndMelt(ball, ds, dt, growthDs);
          ball.position.y = this.getSnowSurfaceY(ball.position.x, ball.position.z) + ball.radius * 0.88 + pushBob * 0.5;
        }
      } else {
        const prevX = ball.position.x;
        const prevZ = ball.position.z;

        if (ball.state === SNOWBALL_STATES.AIRBORNE) {
          ball.airTime += dt;
          ball.velocity.y -= s.gravity * dt;
          const drag = Math.max(0, 1 - s.airDrag * dt);
          ball.velocity.x *= drag;
          ball.velocity.z *= drag;
        }

        ball.position.x += ball.velocity.x * dt;
        ball.position.y += ball.velocity.y * dt;
        ball.position.z += ball.velocity.z * dt;
        this._resolveBallWorldCollisions(ball, true);

        const floorY = this.getSnowSurfaceY(ball.position.x, ball.position.z) + ball.radius * 0.88;
        const dx = ball.position.x - prevX;
        const dz = ball.position.z - prevZ;
        const ds = Math.hypot(dx, dz);

        if (ball.position.y <= floorY) {
          ball.position.y = floorY;
          const rDef = BALANCE.contraptions.launch_ramp;
          const wasKicked = ball.state === SNOWBALL_STATES.AIRBORNE && ball.rampLaunched && ball.kicked;
          const isMeteorLanding =
            ball.state === SNOWBALL_STATES.AIRBORNE &&
            ball.rampLaunched &&
            !ball.kicked &&
            ball.airTime >= rDef.impactMinAirTimeSec;

          if (wasKicked) {
            this._landKickedBall(ball);
          } else if (isMeteorLanding) {
            // 점프 램프 착탄 효과: 체공 시간에 비례한 운석 착탄 해빙(Impact Crater) + 수평 속도 65% 유지하며 계속 구름
            const isOver = ball.isOvercharged();
            const airTimeSec = ball.airTime;
            const rampLvl = Math.max(1, up.unlockLaunchRamp || 0);
            const impactRadius = getMeteorImpactRadius(
              ball.radius, airTimeSec, ball.hitCount, isOver, rampLvl, up.overchargeChain || 0, unlockedCores
            );
            const impactDepth = getMeteorImpactMeltDepth(ball.radius, airTimeSec, ball.hitCount, rampLvl, unlockedCores);
            const deltaAreaM2 = this.snowGrid.meltCircle(ball.position.x, ball.position.z, impactRadius, impactDepth);

            let waterGainL = 0;
            if (deltaAreaM2 > 0) {
              ball.totalMeltedM2 += deltaAreaM2;
              waterGainL = this._collectMeltwater(deltaAreaM2, ball.position.x, ball.position.z, {
                y: ball.position.y, hitCount: ball.hitCount, isOver, burst: deltaAreaM2 >= 6,
              });
            }

            ball.velocity.x *= rDef.impactRollRetention;
            ball.velocity.z *= rDef.impactRollRetention;
            ball.velocity.y = 0;
            ball.state = SNOWBALL_STATES.FREE_ROLLING;
            ball.rampLaunched = false;
            ball.airTime = 0;
            ball.idleSec = 0;
            ball.position.y = this.getSnowSurfaceY(ball.position.x, ball.position.z) + ball.radius * 0.88;

            this.state.stats.totalMeteorImpacts = (this.state.stats.totalMeteorImpacts || 0) + 1;
            this.events.push({
              type: 'meteor_impact',
              id: ball.id,
              x: ball.position.x,
              y: ball.position.y,
              z: ball.position.z,
              impactRadius,
              airTime: airTimeSec,
              deltaAreaM2,
              waterGainL,
              isOvercharged: isOver,
            });
          } else if (ball.state === SNOWBALL_STATES.AIRBORNE && Math.abs(ball.velocity.y) > 1.8) {
            const impactSpd = Math.abs(ball.velocity.y);
            const isOver = ball.isOvercharged();
            ball.velocity.y = impactSpd * s.groundBounce;
            ball.velocity.x *= 0.84;
            ball.velocity.z *= 0.84;
            ball.airTime = 0;
            ball.rampLaunched = false;
            const splashR = getSnowballMeltRadius(ball.radius, ball.heat, ball.maxHeat, isOver, up.overchargeChain || 0, unlockedCores) * 1.25;
            const splashArea = this.snowGrid.meltCircle(
              ball.position.x,
              ball.position.z,
              splashR,
              getSnowballRollMeltDepth(Math.max(1.0, impactSpd * 0.22), ball.radius, ball.heat, ball.maxHeat, ball.hitCount, unlockedCores)
            );
            this._collectMeltwater(splashArea, ball.position.x, ball.position.z, { hitCount: ball.hitCount, isOver });
            this.events.push({
              type: 'snowball_bounce',
              id: ball.id,
              x: ball.position.x,
              y: ball.position.y - ball.radius * 0.7,
              z: ball.position.z,
              speed: impactSpd,
            });
          } else {
            ball.velocity.y = 0;
            ball.airTime = 0;
            ball.rampLaunched = false;
            ball.state = SNOWBALL_STATES.FREE_ROLLING;
          }
        } else if (ball.state === SNOWBALL_STATES.FREE_ROLLING && ball.position.y > floorY + 0.35) {
          ball.state = SNOWBALL_STATES.AIRBORNE;
        }

        if (ball.state === SNOWBALL_STATES.FREE_ROLLING) {
          applyRollingQuaternion(ball, dx, dz, 1.0);
          this._applyRollGrowthAndMelt(ball, ds, dt);
          ball.position.y = this.getSnowSurfaceY(ball.position.x, ball.position.z) + ball.radius * 0.88;

          // Zone 2 빙하 경사로 등 자연 내리막 경사 구름 가속
          const massCoef = getFreeRollMassCoef(ball.radius); // v66: 클수록 늦게 붙고 늦게 멈춘다
          const { dhdx, dhdz } = getGroundSlope(ball.position.x, ball.position.z);
          if (Math.abs(dhdx) > 0.025 || Math.abs(dhdz) > 0.025) {
            ball.velocity.x -= (dhdx * s.slopeAccelScale * dt) / massCoef;
            ball.velocity.z -= (dhdz * s.slopeAccelScale * dt) / massCoef;
          }

          const snowD = this.snowGrid.getDepthAtWorld(ball.position.x, ball.position.z);
          const damp = Math.exp(-(snowD > 0.05 ? s.snowFriction : s.groundFriction) * dt / massCoef);
          ball.velocity.x *= damp;
          ball.velocity.z *= damp;

          if (Math.hypot(ball.velocity.x, ball.velocity.z) < s.stopSpeed) {
            ball.velocity.x = 0;
            ball.velocity.z = 0;
            ball.idleSec += dt;
            if (ball.generation === 0) ball.heat = Math.max(0, ball.heat - heatCoolPerSec * dt);
          } else {
            ball.idleSec = 0;
          }
        } else {
          applyRollingQuaternion(ball, dx, dz, 0.45);
        }

        // 분열 소형 불구슬(generation >= 1) 수명/정지 종료 시 2차 해빙 후 풀 반환 (누수/무한 증식 방지)
        const childMaxAge = ball.fromCourse ? s.childLifetimeSec + 2.5 : s.childLifetimeSec;
        if (ball.generation >= 1 && (ball.age >= childMaxAge || (ball.idleSec >= 0.9 && ball.age >= 0.7))) {
          const isOver = ball.isOvercharged();
          const popR = getSnowballMeltRadius(ball.radius, ball.heat, ball.maxHeat, isOver, up.overchargeChain || 0, unlockedCores) * 1.4;
          const popArea = this.snowGrid.meltCircle(ball.position.x, ball.position.z, popR, 1.8 * getPermanentMeltMultiplier(unlockedCores));
          this._collectMeltwater(popArea, ball.position.x, ball.position.z, { hitCount: ball.hitCount, isOver });
          this.snowballPool.release(ball);
          continue;
        }

        if (ball.generation === 0 && ball.idleSec >= s.idleDespawnSec) {
          this.snowballPool.release(ball);
          continue;
        }
      }

      // 중앙 화로 3.8m 이내 열기 충전
      if (isNearHearth(ball.position.x, ball.position.z, BALANCE.hearth.warmRadiusM) && ball.heat < ball.maxHeat) {
        ball.heat = Math.min(ball.maxHeat, ball.heat + BALANCE.hearth.warmHeatPerSec * dt);
      }
    }

    // 구체 간 탄성 충돌 분리
    for (let i = 0; i < active.length; i++) {
      const a = active[i];
      if (!a.active || a.state === SNOWBALL_STATES.EXPLODING || a.state === SNOWBALL_STATES.REHEATING) continue;
      for (let j = i + 1; j < active.length; j++) {
        const b = active[j];
        if (!b.active || b.state === SNOWBALL_STATES.EXPLODING || b.state === SNOWBALL_STATES.REHEATING) continue;
        const dx = b.position.x - a.position.x;
        const dz = b.position.z - a.position.z;
        const minDist = a.radius + b.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 <= 1e-6 || d2 >= minDist * minDist) continue;
        const d = Math.sqrt(d2);
        const nx = dx / d;
        const nz = dz / d;
        const overlap = minDist - d;
        const aHeld = a.state === SNOWBALL_STATES.HELD_ROLLING;
        const bHeld = b.state === SNOWBALL_STATES.HELD_ROLLING;
        if (!aHeld && !bHeld) {
          a.position.x -= nx * overlap * 0.5;
          a.position.z -= nz * overlap * 0.5;
          b.position.x += nx * overlap * 0.5;
          b.position.z += nz * overlap * 0.5;
        } else if (aHeld && !bHeld) {
          b.position.x += nx * overlap;
          b.position.z += nz * overlap;
        } else if (!aHeld && bHeld) {
          a.position.x -= nx * overlap;
          a.position.z -= nz * overlap;
        }
        const rel = (b.velocity.x - a.velocity.x) * nx + (b.velocity.z - a.velocity.z) * nz;
        if (rel < 0) {
          const imp = -0.82 * rel;
          if (!aHeld) { a.velocity.x -= imp * nx * 0.5; a.velocity.z -= imp * nz * 0.5; }
          if (!bHeld) { b.velocity.x += imp * nx * 0.5; b.velocity.z += imp * nz * 0.5; }
        }
      }
    }
  }

  _updateTargetPrompt() {
    const p = this.state.player;
    const { dx, dy, dz } = this.getLookDirection();

    if (this.buildMode.active) {
      p.targetInfo = null;
      return;
    }

    if (p.heldSnowballId) {
      const held = this.snowballPool.getById(p.heldSnowballId);
      if (held && held.active && held.state === SNOWBALL_STATES.HELD_ROLLING) {
        const pct = Math.round(held.getHeatRatio() * 100);
        const split = shouldSnowballSplit(held.radius, held.generation) ? ' · 분열 가능!' : '';
        const over = held.isOvercharged() ? ` · ⚡오버차지 ${held.overchargeTimer.toFixed(1)}s` : '';
        p.targetInfo = {
          kind: 'snowball',
          id: held.id,
          critReady: held.isOvercharged() || held.getHeatRatio() >= 0.7 || shouldSnowballSplit(held.radius, held.generation),
          prompt: `열기 눈덩이 ${held.radius.toFixed(2)}m · 열기 ${pct}%${over}${split} · [좌클릭] 날리기 · [우클릭] 폭발 · [E] 놓기`,
        };
        return;
      }
      p.heldSnowballId = null;
      p.heldSnowballMode = null;
    }

    // 드러난 동결 고철 더미 조준 시 발굴 안내
    const scrapTarget = this.scrapMounds.getExposedTarget(p.x, p.y + PLAYER.eyeHeight, p.z, dx, dy, dz);
    if (scrapTarget) {
      const rem = this.scrapMounds.getRemainingHits(scrapTarget, this);
      p.targetInfo = {
        kind: 'scrap',
        id: scrapTarget.id,
        critReady: true,
        prompt: `${scrapTarget.tierName} · [LMB / E] 파내기 (남은 타수 ${rem})`,
      };
      return;
    }

    const station = this._findStation();
    if (station) {
      p.targetInfo = { kind: station.id, critReady: station.action !== 'busy', prompt: this._getStationPrompt(station) };
      return;
    }
    const machine = this._findMachineAction();
    if (machine) {
      p.targetInfo = { kind: 'machine', id: machine.item.id, critReady: machine.action !== 'release', prompt: this._getMachinePrompt(machine) };
      return;
    }
    const dropped = this._findDroppedChunk();
    if (dropped >= 0) {
      p.targetInfo = { kind: 'chunk', critReady: true, prompt: `[E] ${TIER_BY_ID.get(this.state.droppedChunks[dropped].tierId).name} 줍기` };
      return;
    }

    const hit = this.findTargetSnowball(BALANCE.hammer.swingRangeM, false);
    const aimed = hit?.rayHit ? null : this.machines.findTargeted(p.x, p.y + PLAYER.eyeHeight, p.z, dx, dy, dz);
    if (aimed) {
      const loaded = aimed.chunks?.length > 0;
      p.targetInfo = { kind: 'machine', id: aimed.id, critReady: false, prompt: `${getMachineDef(aimed.type).name}${loaded ? ' · 짐을 내려야 회수할 수 있음' : `${this._getAimedMachineNote(aimed)} · [X / RMB] 회수`}` };
      return;
    }
    if (hit) {
      const { ball, dist } = hit;
      const pct = Math.round(ball.getHeatRatio() * 100);
      const hammerUnlocked = (this.state.upgrades.unlockThermalHammer || 0) >= 1;
      const reboundReady = hammerUnlocked
        && (ball.state === SNOWBALL_STATES.AIRBORNE || ball.state === SNOWBALL_STATES.FREE_ROLLING)
        && (ball.launchedByHammer || ball.velocity.length() >= BALANCE.hammer.reboundMinSpeed || ball.generation > 0);
      if (this._canShatter(ball, hammerUnlocked)) {
        const rem = Math.max(1, ball.shatterRequired - ball.shatterHits);
        p.targetInfo = {
          kind: 'snowball',
          id: ball.id,
          critReady: true,
          prompt: `[LMB 연타] ${hammerUnlocked ? '망치로' : '주먹으로'} 깨뜨리기 (남은 타수 ${rem})`,
        };
        return;
      }
      const cmds = [];
      if (dist <= getBallReachRange(BALANCE.snowball.grabRangeM, ball.radius)) cmds.push(reboundReady ? '[E] 굴리기' : '[E/좌홀드] 굴리기');
      cmds.push(hammerUnlocked ? (reboundReady ? '[좌클릭] 리바운드(오버차지!)' : '[좌클릭] 날리기') : '[좌클릭] 밀기');
      if (hammerUnlocked && dist <= getBallReachRange(BALANCE.hammer.slamRangeM, ball.radius)) cmds.push('[우클릭] 압력 폭발');
      p.targetInfo = {
        kind: 'snowball',
        id: ball.id,
        critReady: reboundReady || ball.isOvercharged() || shouldSnowballSplit(ball.radius, ball.generation),
        prompt: `${ball.radius.toFixed(2)}m (${pct}%) · ${cmds.join(' · ')}`,
      };
      return;
    }

    if (isNearHearth(p.x, p.z, BALANCE.hearth.summonRangeM)) {
      const gy = getGroundElevation(WORLD.hearthPos.x, WORLD.hearthPos.z);
      const tH = raySphereHit(p.x, p.y + PLAYER.eyeHeight, p.z, dx, dy, dz, WORLD.hearthPos.x, gy + 1.0, WORLD.hearthPos.z, 1.6, BALANCE.hearth.summonRangeM);
      if (tH < Infinity) {
        p.targetInfo = { kind: 'hearth', critReady: true, prompt: '[E] 보일러에서 불똥 꺼내기' };
        return;
      }
    }

    if (this.snowballPool.getActiveCount() === 0 && this.contraptions.items.length === 0) {
      p.targetInfo = { kind: 'hint', critReady: false, prompt: '보일러에서 튄 불똥 눈덩이를 [E/좌홀드]로 굴리기 · [V] 잔해 탐지' };
      return;
    }
    p.targetInfo = null;
  }

  _getStationPrompt({ id, action }) {
    if (action === 'drain') return `[E] 융해수 배출 (현재 ${this.state.resources.portableWater.toFixed(1)} L)`;
    if (action === 'busy') return `해동 진행 중 (남은 시간 ${this.state.furnaceState.remainingSec.toFixed(1)}초)`;
    if (action === 'thaw') {
      const tier = TIER_BY_ID.get((this.state.carriedFrozenChunks[0] || this._getSledAtFurnace().chunks[0]).tierId);
      return `[E] ${tier.name} 해동하기 (${this.getThawSeconds(tier.tierIndex).toFixed(1)}초)`;
    }
    const count = id === 'radio' ? ` (기록 ${this.state.blackboxLogs.length}/${BLACKBOX_LOGS.length})` : '';
    return PASSIVE_STATIONS[id] + count;
  }

  update(dt, inputOverride = null) {
    const clampedDt = Math.min(0.1, Math.max(0, dt));
    if (clampedDt <= 0) return;

    this.state.elapsedSec += clampedDt;
    const up = this.state.upgrades;
    const unlockedCores = this.treasures.getUnlockedCoreCount();
    const heldBall = this.snowballPool.getById(this.state.player.heldSnowballId);
    // v68: 최고 속도 상한 x 탄력(정지 마찰 -> 가속) x 크기 감속(한계 반지름에서 0)
    const sled = this.machines.getPulledSled();
    const pushFactor = heldBall
      ? getRollPushSpeedFactor(heldBall.radius, up.maxBallSize || 0, this.state.player.rollMomentum)
      : sled ? getSledPullSpeedMult(sled.chunks.length, up.sled_runners || 0) : 1;
    const walkFromX = this.state.player.x;
    const walkFromZ = this.state.player.z;
    this.playerCtrl.update(clampedDt, inputOverride, this.snowGrid, this.events, up, (x, z, r, depth) => {
      const dArea = this.snowGrid.meltCircle(x, z, r, depth * getPermanentMeltMultiplier(unlockedCores));
      this._collectMeltwater(dArea, x, z);
    }, pushFactor, this.machines.getWarmGroundAt(walkFromX, walkFromZ, up, this.snowGrid));
    this._blockByMaxedBalls();
    this._walkDx = this.state.player.x - walkFromX;
    this._walkDz = this.state.player.z - walkFromZ;
    this._updateEmbers(clampedDt);
    this._updateSnowballs(clampedDt);
    this._updateShatterFragments(clampedDt);
    this._updateEdgeMelt(clampedDt);
    this._updateFurnace(clampedDt);
    this.contraptions.update(clampedDt, this);
    this.machines.update(clampedDt, this);
    this.treasures.update(clampedDt, this);
    this.scrapMounds.update(clampedDt, this);
    if (this.buildMode.active) this.buildMode.updatePreview(this);
    this._syncSnowStats();
    this._checkMilestones();
    this._updateBlackbox();
    this._updateTargetPrompt();
  }

  saveToStorage() {
    try {
      const excavatedMoundIds = [];
      for (let i = 0; i < this.scrapMounds.mounds.length; i++) {
        if (this.scrapMounds.mounds[i].state === MOUND_STATES.EXCAVATED) {
          excavatedMoundIds.push(this.scrapMounds.mounds[i].id);
        }
      }
      const payload = {
        v: SAVE_VERSION,
        state: {
          ...this.state,
          player: { ...this.state.player, heldSnowballId: null, heldSnowballMode: null, targetInfo: null, rollMomentum: 0 },
        },
        snowChunks: this.snowGrid.serialize(),
        snowballs: this.snowballPool.serialize(),
        machines: this.machines.serialize(),
        treasures: this.treasures.serialize(),
        excavatedMoundIds,
      };
      localStorage.setItem(SAVE_KEY, JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  loadFromStorage() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (!parsed || !(parsed.v >= 3 && parsed.v <= SAVE_VERSION) || !parsed.state) return false;
      const fresh = createInitialState();
      const oldRes = parsed.state.resources || {};
      const oldUp = parsed.state.upgrades || {};
      const oldStats = parsed.state.stats || {};

      // v73: 옛 세이브(현금·발굴물·결정)는 새 자원으로 환산한다. 얼음 덩어리·해동로·탱크는 빈 상태로 시작
      const isLegacy = parsed.v < SAVE_VERSION;
      const resources = isLegacy
        ? {
            ...fresh.resources,
            steamPower: convertLegacyCash(oldRes.cash ?? oldRes.steamCrystal ?? oldRes.crystals),
            scrap: convertLegacyDigResource(oldRes.fossils),
          }
        : {
            steamPower: toAmount(oldRes.steamPower),
            scrap: toAmount(oldRes.scrap),
            portableWater: toAmount(oldRes.portableWater),
            parts: Object.fromEntries(PART_DEFS.map((d) => [d.id, toAmount(oldRes.parts?.[d.id])])),
          };
      const migratedUpgrades = { ...fresh.upgrades };
      for (const [from, to] of Object.entries(RENAMED_UPGRADES)) oldUp[to] ??= oldUp[from];
      if (isLegacy) {
        oldUp.boilerEfficiency = oldUp.payoutMagnet ?? oldUp.crystalMagnet;
        oldUp.scrapRadar = oldUp.fossilRadar;
      }
      // v75: 지금 챕터에서 쓰지 않는 강화와 줄어든 한도를 넘는 레벨은 값을 돌려준다
      const retired = { steamPower: 0, scrap: 0 };
      for (const id of Object.keys(migratedUpgrades)) {
        const level = Math.floor(toAmount(oldUp[id]));
        migratedUpgrades[id] = isUpgradeAvailable(id) ? Math.min(UPGRADE_MAP[id].maxLevel, level) : 0;
        const refund = getUpgradeRefund(id, Math.min(level, RETIRED_LEVEL_CAP), migratedUpgrades[id]);
        retired.steamPower += refund.steamPower;
        retired.scrap += refund.scrap;
      }
      const savedFurnace = parsed.state.furnaceState;
      const furnaceChunk = savedFurnace?.status === 'THAWING' ? readSavedChunk(savedFurnace.chunk) : null;
      const furnaceTotal = furnaceChunk ? Math.min(getThawDurationSec(furnaceChunk.tierIndex), toAmount(savedFurnace.totalSec) || Infinity) : 0;
      const savedPlayer = { ...fresh.player };
      for (const k of Object.keys(savedPlayer)) savedPlayer[k] = parsed.state.player?.[k] ?? savedPlayer[k];

      this.state = {
        ...fresh,
        elapsedSec: toAmount(parsed.state.elapsedSec),
        player: { ...savedPlayer, heldSnowballId: null, heldSnowballMode: null, targetInfo: null, rollMomentum: 0 },
        resources,
        carriedFrozenChunks: readSavedChunks(parsed.state.carriedFrozenChunks),
        droppedChunks: readSavedChunks(parsed.state.droppedChunks).filter((c) => c.x !== undefined),
        furnaceState: furnaceChunk
          ? { status: 'THAWING', chunk: furnaceChunk, remainingSec: Math.min(furnaceTotal, toAmount(savedFurnace.remainingSec)), totalSec: furnaceTotal }
          : createIdleFurnace(),
        blackboxLogs: Array.isArray(parsed.state.blackboxLogs)
          ? [...new Set(parsed.state.blackboxLogs)].filter((id) => getBlackboxLog(id))
          : [],
        world: {
          ...fresh.world,
          ...(parsed.state.world || {}),
          zoneMeltedM2: fresh.world.zoneMeltedM2,
          zoneGoalsDone: Array.isArray(parsed.state.world?.zoneGoalsDone) ? parsed.state.world.zoneGoalsDone.slice() : [],
        },
        upgrades: migratedUpgrades,
        milestones: Array.isArray(parsed.state.milestones) ? parsed.state.milestones.slice() : [],
        stats: Object.fromEntries(Object.entries(fresh.stats).map(([k, v]) => [k, Number.isFinite(oldStats[k]) ? oldStats[k] : v])),
      };
      this.playerCtrl.state = this.state.player;
      if (parsed.snowChunks) this.snowGrid.deserialize(parsed.snowChunks);
      this.shatterFragments.length = 0;
      this.snowballPool.deserialize(parsed.snowballs || [], this.state.upgrades);
      // v75: 큰 코스 장치는 Ch.2로 미뤘다. 설치돼 있던 것은 값을 돌려주고 치운다 (옛 현금 세이브는 새 가격표로)
      this.contraptions.clear();
      const seen = {};
      for (const item of Array.isArray(parsed.contraptions) ? parsed.contraptions : []) {
        const n = seen[item.type] = (seen[item.type] || 0) + 1;
        const paid = isLegacy ? getContraptionBuildCost(item.type, n - 1) : toAmount(item.paidCost);
        if (Number.isFinite(paid)) retired.steamPower += paid;
      }
      this.state.resources.steamPower += retired.steamPower;
      this.state.resources.scrap += retired.scrap;
      if (retired.steamPower > 0 || retired.scrap > 0) this.events.push({ type: 'retired_refund', ...retired });
      this.machines.deserialize(parsed.machines, this, readSavedChunks);
      this.treasures.deserialize(parsed.treasures || []);
      this.scrapMounds.reset();
      if (Array.isArray(parsed.excavatedMoundIds)) {
        const set = new Set(parsed.excavatedMoundIds.map((id) => String(id).replace(/^fossil_/, 'scrap_')));
        for (const m of this.scrapMounds.mounds) {
          if (set.has(m.id)) m.state = MOUND_STATES.EXCAVATED;
        }
      }
      this.buildMode.cancel();
      this._resetEdgeMelt();
      this._resetEmbers();
      this._resetTankNotice();
      this.state.stats.excavatedMounds = this.scrapMounds.getExcavatedCount();
      this._syncSnowStats();
      this._radioCursor = 0;
      // 블랙박스가 없던 세이브: 이미 지나온 일의 기록은 자막 없이 채워 둔다
      if (!Array.isArray(parsed.state.blackboxLogs)) this.state.blackboxLogs = this._getReadyBlackboxIds();
      return true;
    } catch {
      return false;
    }
  }

  resetStorage() {
    try { localStorage.removeItem(SAVE_KEY); } catch { /* ignore */ }
    this.state = createInitialState();
    this.playerCtrl.state = this.state.player;
    this.snowGrid.reset();
    this.snowballPool.clear();
    this._resetEdgeMelt();
    this._resetEmbers();
    this._resetTankNotice();
    this.shatterFragments.length = 0;
    this._radioCursor = 0;
    this.contraptions.clear();
    this.machines.clear();
    this.treasures.reset();
    this.scrapMounds.reset();
    this.buildMode.cancel();
    const resetSnow = this.snowGrid.getDepthAtWorld(this.state.player.x, this.state.player.z);
    this.state.player.y = getGroundElevation(this.state.player.x, this.state.player.z) + getPlayerFloorOffset(resetSnow);
    this._syncSnowStats();
    this.events.length = 0;
    this.events.push({ type: 'game_reset' });
    return true;
  }
}

// ── 브라우저 Three.js 1인칭 씬 & 메인 게임 루프 (Style 1: 손그림 스팀펑크) ───

export async function bootGame(canvas) {
  const [
    THREE,
    { createSteampunkRenderer },
    { SnowChunkStreamer, createSteampunkSnowMaterial },
    { ValleyEnvironmentView },
    { ThermalHammerView },
    { ThawFoliageView },
    { TopHud },
    { PlayerStationUI },
    { MachineStationUI },
    { GameMenuUI },
    { RadioLogUI },
    { OutpostView },
    { sfx },
  ] = await Promise.all([
    import('three'),
    import('./core/renderer.js?v=76'),
    import('./snowChunks.js?v=76'),
    import('./entities/environment.js?v=76'),
    import('./entities/viewmodel.js?v=76'),
    import('./entities/thawFoliage.js?v=76'),
    import('./ui/topHud.js?v=76'),
    import('./ui/playerStationUi.js?v=76'),
    import('./ui/machineStationUi.js?v=76'),
    import('./ui/menu.js?v=76'),
    import('./ui/radioLog.js?v=76'),
    import('./entities/baseStations.js?v=76'),
    import('./audio/sfx.js?v=76'),
  ]);

  const sim = new GameSimulation();
  sim.loadFromStorage();

  // c2b325c 원작 황혼-겨울 분위기 복원 렌더러 + IBL + 제어된 Bloom + GLSL 스카이돔
  const gfx = createSteampunkRenderer(THREE, canvas);
  const { renderer, scene, camera } = gfx;

  // 보존 모듈: 10,000,000 m² 희소 청크 스트리머 + 복원 설원/해빙토 4단계 지면 셰이더
  const snowMaterial = createSteampunkSnowMaterial(THREE);
  const snowChunks = new SnowChunkStreamer(scene, sim.snowGrid, snowMaterial);

  // c2b325c 복원 배경(다수종 숲 + 6대 설산 랜드마크 + Top-Snow 바위 + 눈가루) 및 거점 지열 보일러
  const valleyEnv = new ValleyEnvironmentView(THREE, scene);
  const hearthView = new HearthView(THREE, scene);
  const snowballView = new SnowballView(THREE, scene, sim);
  Object.assign(snowMaterial.userData.scorch, snowballView.scorchUniforms); // 첫 렌더(셰이더 컴파일) 전에 연결
  const contraptionView = new ContraptionView(THREE, scene, sim.contraptions);
  const treasureView = new BuriedTreasureView(THREE, scene, sim);
  const scrapView = new ScrapMoundView(THREE, scene, sim);
  const machineView = new Ch1MachineView(THREE, scene, sim, scrapView.createChunkMesh);
  const droppedChunkView = new DroppedChunkView(scene, sim, scrapView.createChunkMesh);
  const outpostView = new OutpostView(THREE, scene, sim, scrapView.createChunkMesh);
  const spawnSteam = (x, y, z, r) => snowballView.spawnSteamBillboard(x, y, z, r);
  const radioLog = new RadioLogUI((sec) => {
    sfx.playRadioStatic();
    outpostView.blinkRadio(sec);
  });
  const foliageView = new ThawFoliageView(THREE, scene, sim);
  const buildModeView = new BuildModeView(THREE, scene, sim);
  const hammerView = new ThermalHammerView(THREE, camera);
  hammerView.setHammerUnlocked((sim.state.upgrades.unlockThermalHammer || 0) >= 1);
  const hud = new TopHud();
  hud.onCounterTick = (intensity) => sfx.playCounterTick(intensity);

  // v75: 거점 강화소 2곳. 작업대 앞에서 [E]로만 열린다
  const onPurchased = () => {
    sfx.playBuildAssemble();
    const unlocked = (sim.state.upgrades.unlockThermalHammer || 0) >= 1;
    hammerView.setHammerUnlocked(unlocked);
    menu.setHammerUnlocked(unlocked);
    hud.update(sim, 1 / 60);
  };
  const stationUis = { survivor: new PlayerStationUI(sim, onPurchased), workshop: new MachineStationUI(sim, onPurchased) };
  const getOpenStation = () => Object.values(stationUis).find((ui) => ui.isOpen) || null;
  const closeStation = () => {
    getOpenStation()?.close();
    inputApi.requestLock();
  };
  for (const ui of Object.values(stationUis)) ui.onClose = closeStation;
  hud.bindHotbarClick((slot) => sim.buildMode.selectSlot(slot, sim));

  // InstancedMesh 경량 파티클 풀 (품질 하/중/상 연동)
  const maxP = WORLD.maxParticles;
  let particleQualityMult = 1.0;
  const particleMesh = new THREE.InstancedMesh(
    new THREE.DodecahedronGeometry(0.088, 0),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    maxP
  );
  particleMesh.frustumCulled = false;
  particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const pDummy = new THREE.Object3D();
  pDummy.scale.setScalar(0);
  pDummy.updateMatrix();
  const particles = Array.from({ length: maxP }, (_, i) => {
    particleMesh.setMatrixAt(i, pDummy.matrix);
    particleMesh.setColorAt(i, new THREE.Color(0xffffff));
    return { active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, gravity: 0, scale: 0.1, life: 0, maxLife: 1, color: new THREE.Color(0xffffff) };
  });
  let pCursor = 0;
  scene.add(particleMesh);

  function spawnParticle(opts) {
    const pt = particles[pCursor];
    pCursor = (pCursor + 1) % maxP;
    pt.active = true;
    pt.x = opts.x;
    pt.y = opts.y;
    pt.z = opts.z;
    pt.vx = opts.vx ?? 0;
    pt.vy = opts.vy ?? 1;
    pt.vz = opts.vz ?? 0;
    pt.gravity = opts.gravity ?? -9.5;
    pt.scale = opts.scale ?? 0.6;
    pt.life = 0;
    pt.maxLife = opts.maxLife ?? 0.65;
    pt.color.setHex(opts.color ?? 0xffffff);
  }

  function scaledCount(base) {
    return Math.max(1, Math.round(base * particleQualityMult));
  }

  // 3D 월드 플로팅 텍스트 (+N COMBO!, SPLIT xN!)
  const floatLayer = document.getElementById('world-float-layer');
  const floaters = [];
  const projVec = new THREE.Vector3();

  function spawnWorldFloat(x, y, z, text, extraClass = '') {
    if (!floatLayer) return;
    if (floaters.length >= 10) floaters.shift().el.remove();
    const el = document.createElement('div');
    el.className = extraClass ? `world-float-text ${extraClass}` : 'world-float-text';
    el.textContent = text;
    floatLayer.appendChild(el);
    floaters.push({ el, x, y, z, life: 0, maxLife: 1.1 });
  }

  // Phase 4: [ESC] 설정/저장 메뉴 & 좌측 하단 클린 온보딩 컨트롤러
  let paused = false;
  let inputApi = null;

  const menu = new GameMenuUI({
    sim,
    sfx,
    onApplySettings: (s) => {
      sim.playerCtrl.setSensitivityScale(s.mouseSensitivity);
      particleQualityMult = s.particleQuality === 'low' ? 0.35 : s.particleQuality === 'medium' ? 0.68 : 1.0;
      foliageView.setQuality(s.particleQuality);
      valleyEnv.setQuality(s.particleQuality);
    },
    onResume: () => {
      paused = false;
      inputApi?.requestLock();
    },
    onManualSave: () => {
      sim.saveToStorage();
    },
    onReset: () => {
      sim.resetStorage();
      foliageView.reset();
      snowChunks.markAllDirty();
      paused = false;
    },
  });

  function setPaused(next) {
    paused = Boolean(next);
    if (paused) {
      menu.open();
      sim.playerCtrl.clearInput();
      sfx.updateRollingLoop(0, 0.45, 0, false);
      if (document.pointerLockElement) document.exitPointerLock();
    } else {
      menu.close();
    }
  }

  inputApi = sim.playerCtrl.bindBrowserInput(canvas, {
    isPaused: () => paused,
    isShopOpen: () => Boolean(getOpenStation()),
    isBuildMode: () => sim.buildMode.active,
    onUserGesture: () => sfx.unlock(),
    onTogglePause: () => setPaused(!paused),
    onTab: () => {
      if (getOpenStation()) closeStation();
      else hud.showFieldSummary(sim);
    },
    onCloseShop: closeStation,
    onSelectBuildSlot: (slot) => sim.buildMode.selectSlot(slot, sim),
    onBuildRotate: (dir) => sim.buildMode.rotateStep(dir, sim),
    onBuildPlace: () => sim.buildMode.tryPlace(sim),
    onBuildCancel: () => sim.buildMode.cancel(),
    onRecall: () => sim.buildMode.tryRecall(sim),
    // [우클릭]: 기계를 조준했으면 회수, 아니면 내려찍기
    onRecallAimed: () => {
      const t = sim.state.player.targetInfo;
      if (t?.kind !== 'machine' || t.id === sim.machines.pullingId) return false;
      sim.buildMode.tryRecall(sim);
      return true;
    },
    onScrapRadar: () => sim.performScrapRadar(),
    onInteract: () => sim.performInteract(),
    canGrabSlowSnowball: () => sim.canGrabSlowSnowball(),
    onGrabHold: () => sim.tryGrabSnowball('hold'),
    onReleaseHold: () => sim.releaseHeldSnowball(true),
    onHammerSwing: () => sim.performHammerSwing(),
    onHammerSlam: () => sim.performHammerSlam(),
    onHandle: () => (sim.buildMode.active ? sim.buildMode.rotateStep(1, sim) : sim.performHandle()),
    onRemoteOverdrive: () => sim.performRemoteOverdrive(),
  });

  window.addEventListener('resize', () => {
    gfx.resize(window.innerWidth, window.innerHeight);
  });
  window.addEventListener('beforeunload', () => sim.saveToStorage());

  function handleVisualEvent(ev) {
    if (ev.type === 'footstep') {
      sfx.playFootstep(ev.surface);
    } else if (ev.type === 'snowball_summoned') {
      const emberDist = Math.hypot(ev.x - sim.state.player.x, ev.z - sim.state.player.z);
      if (ev.source === 'ember') sfx.playEmberPop(emberDist);
      else sfx.playSnowballSummon(true);
      const n = scaledCount(ev.source === 'ember' ? 14 : 10);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + Math.random() * 0.3;
        const spd = 1.0 + Math.random() * 1.6;
        spawnParticle({
          x: ev.x + Math.cos(a) * 0.14,
          y: ev.y,
          z: ev.z + Math.sin(a) * 0.14,
          vx: Math.cos(a) * spd,
          vy: 0.8 + Math.random() * 1.2,
          vz: Math.sin(a) * spd,
          gravity: -6.5,
          scale: 0.28 + Math.random() * 0.2,
          maxLife: 0.36,
          color: PALETTE.fireMid,
        });
      }
    } else if (ev.type === 'snowball_too_heavy') {
      hud.showFeedback('너무 무거워 밀 수 없음 · 깨뜨리거나 [밀기 힘] 강화', 1400);
    } else if (ev.type === 'snowball_maxed') {
      const near = Math.hypot(ev.x - sim.state.player.x, ev.z - sim.state.player.z) < 14;
      if (ev.wasHeld || near) sfx.playBallMaxed();
      if (ev.wasHeld) {
        sim.playerCtrl.addTrauma(0.12);
        hud.showFeedback('최대 크기 도달!', 1200);
      }
    } else if (ev.type === 'shatter_hit') {
      if (ev.isHammer) {
        if (ev.side === 'left') hammerView.triggerSlam();
        else hammerView.triggerSwing(false);
      } else {
        hammerView.triggerPunch(ev.side);
      }
      sfx.playFistPunch(ev.progress, ev.isHammer);
      menu.completeOnboarding('strike');
      sim.playerCtrl.addTrauma(0.13 + ev.progress * 0.14);
      sim.playerCtrl.addKick(-0.016 - ev.progress * 0.016, ev.side === 'left' ? 0.014 : -0.014, 1.4 + ev.progress * 1.6);
      const n = scaledCount(8 + ev.progress * 12);
      for (let i = 0; i < n; i++) {
        const spread = (Math.random() - 0.5) * 2.4;
        const back = 1.2 + Math.random() * 2.4;
        const ember = i % 5 < 1 + ev.progress * 3;
        spawnParticle({
          x: ev.x, y: ev.y + (Math.random() - 0.5) * 0.3, z: ev.z,
          vx: -ev.dirX * back - ev.dirZ * spread,
          vy: 1.0 + Math.random() * 2.6,
          vz: -ev.dirZ * back + ev.dirX * spread,
          gravity: -9.5, scale: 0.3 + Math.random() * 0.3, maxLife: 0.42,
          color: ember ? (i % 2 ? PALETTE.goldEmber : PALETTE.fireMid) : PALETTE.basaltChip,
        });
      }
    } else if (ev.type === 'snowball_shatter') {
      sfx.playShatterBurst(ev.radius);
      sim.playerCtrl.addTrauma(Math.min(0.7, 0.42 + ev.radius * 0.06));
      sim.playerCtrl.addKick(-0.055, 0.02, 4.6);
      hud.flashHeatPulse(true);
      const gy = sim.getSnowSurfaceY(ev.x, ev.z);
      snowballView.stampScorch(ev.x, ev.z, ev.coreRadius);
      snowballView.spawnBlastRing(ev.x, gy + 0.1, ev.z, ev.coreRadius * 1.5, false);
      snowballView.spawnBlastRing(ev.x, gy + 0.2, ev.z, ev.coreRadius * 2.1, true);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        snowballView.spawnSteamBillboard(ev.x + Math.cos(a) * ev.radius * 0.7, ev.y, ev.z + Math.sin(a) * ev.radius * 0.7, Math.min(1.1, ev.radius * 0.6));
      }
      const n = scaledCount(getExplodeDebrisCount(ev.coreRadius));
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 2.2 + Math.random() * 5.6;
        const off = ev.radius * Math.random() * 0.8;
        spawnParticle({
          x: ev.x + Math.cos(a) * off, y: ev.y + (Math.random() - 0.3) * ev.radius, z: ev.z + Math.sin(a) * off,
          vx: Math.cos(a) * spd, vy: 1.8 + Math.random() * 5.0, vz: Math.sin(a) * spd,
          gravity: -10.5, scale: 0.4 + Math.random() * 0.55, maxLife: 0.6 + Math.random() * 0.3,
          color: i % 3 === 0 ? PALETTE.basaltChip : (i % 3 === 1 ? PALETTE.goldEmber : PALETTE.fireOuter),
        });
      }
    } else if (ev.type === 'fragment_land') {
      sfx.playFragmentLand();
      snowballView.stampScorch(ev.x, ev.z, ev.meltRadius * 0.6);
      snowballView.spawnSteamBillboard(ev.x, ev.y + 0.15, ev.z, Math.min(0.9, ev.meltRadius * 0.5));
      const n = scaledCount(6);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 0.9 + Math.random() * 2.2;
        spawnParticle({
          x: ev.x, y: ev.y, z: ev.z,
          vx: Math.cos(a) * spd, vy: 1.4 + Math.random() * 2.0, vz: Math.sin(a) * spd,
          gravity: -8.5, scale: 0.2 + Math.random() * 0.2, maxLife: 0.42,
          color: i % 3 === 0 || (ev.seek && i % 3 === 2) ? PALETTE.goldEmber : (i % 3 === 1 ? PALETTE.fireOuter : PALETTE.basaltChip),
        });
      }
    } else if (ev.type === 'core_sizzle') {
      sfx.playCoreSizzle(Math.hypot(ev.x - sim.state.player.x, ev.z - sim.state.player.z));
      snowballView.spawnBlastRing(ev.x, ev.y, ev.z, ev.radius * 1.15, true);
      for (let s = 0; s < 5; s++) {
        snowballView.spawnSteamBillboard(ev.x + (Math.random() - 0.5) * 0.6, ev.y + 0.12, ev.z + (Math.random() - 0.5) * 0.6, 0.75);
      }
      const n = scaledCount(22);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 1.8 + Math.random() * 3.4;
        spawnParticle({
          x: ev.x,
          y: ev.y + 0.08,
          z: ev.z,
          vx: Math.cos(a) * spd,
          vy: 1.8 + Math.random() * 2.6,
          vz: Math.sin(a) * spd,
          gravity: -7.5,
          scale: 0.42 + Math.random() * 0.34,
          maxLife: 0.5,
          color: i % 3 === 0 ? PALETTE.goldEmber : (i % 3 === 1 ? PALETTE.fireMid : PALETTE.fireOuter),
        });
      }
    } else if (ev.type === 'snowball_grabbed') {
      menu.completeOnboarding('roll');
    } else if (ev.type === 'hammer_swing_start') {
      hammerView.triggerSwing(ev.isRebound);
      if (!ev.hit) sfx.playHammerSwing(false, false, 0);
    } else if (ev.type === 'hammer_push_start') {
      hammerView.triggerPushSwing();
      if (!ev.hit) sfx.playFootstep('snow');
    } else if (ev.type === 'hammer_slam_start') {
      hammerView.triggerSlam();
    } else if (ev.type === 'scrap_excavate_swing') {
      hammerView.triggerExcavate(ev.toolLevel || 0);
    } else if (ev.type === 'edge_melt_wisp') {
      const e = BALANCE.edgeMelt;
      snowballView.spawnWisp(ev.x, ev.y, ev.z, e.wispSizeM, e.wispOpacity);
    } else if (ev.type === 'water_popup') {
      if (!ev.quiet) sfx.playWaterGain(ev.liters || 0);
    } else if (ev.type === 'tank_full') {
      sfx.playTankFull();
    } else if (ev.type === 'tank_overflow') {
      // 넘친 융해수가 등 뒤 탱크 밸브에서 하얀 증기로 빠져나간다
      const yaw = sim.state.player.yaw;
      for (const side of [-1, 1]) {
        snowballView.spawnSteamBillboard(
          ev.x - Math.sin(yaw) * 0.2 + Math.cos(yaw) * side * 1.1,
          ev.y + 0.5,
          ev.z - Math.cos(yaw) * 0.2 - Math.sin(yaw) * side * 1.1,
          0.5
        );
      }
    } else if (ev.type === 'boiler_drained') {
      sfx.playTankDeposit(ev.liters);
      menu.completeOnboarding('drain');
      hearthView.vent();
      const atRelay = ev.relayId !== null;
      const src = atRelay ? ev : OUTPOST.hopper; // 중계 말뚝에서 비우면 그 자리에서 터지고 배관을 따라 흐른다
      if (atRelay) {
        sim.playerCtrl.addTrauma(0.16);
        snowballView.spawnBlastRing(ev.x, ev.y - 0.7, ev.z, 2.2, true);
        for (const pt of machineView.startRelayFlow(ev.relayId)) {
          spawnParticle({ x: pt.x, y: pt.y + 0.1, z: pt.z, vy: 0.9 + Math.random() * 0.8, gravity: 0.4, scale: 0.4, maxLife: 0.5 + Math.random() * 0.4, color: 0xeaf9ff });
        }
      }
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        spawnSteam(src.x + Math.cos(a) * 0.4, ev.y + 0.1, src.z + Math.sin(a) * 0.4, 0.6);
      }
      const n = scaledCount(22);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 0.6 + Math.random() * 1.8;
        spawnParticle({
          x: src.x + Math.cos(a) * 0.3, y: ev.y, z: src.z + Math.sin(a) * 0.3,
          vx: Math.cos(a) * spd, vy: 2.6 + Math.random() * 2.6, vz: Math.sin(a) * spd,
          gravity: 0.6, scale: 0.6 + Math.random() * 0.5, maxLife: 0.8,
          color: i % 4 === 0 ? PALETTE.goldEmber : 0xeaf9ff,
        });
      }
    } else if (ev.type === 'furnace_loaded') {
      sfx.playFurnaceLoad();
      snowballView.spawnSteamBillboard(ev.x, ev.y + 0.2, ev.z, 0.8);
    } else if (ev.type === 'furnace_busy') {
      sfx.playFurnaceBusy();
    } else if (ev.type === 'furnace_done') {
      if (Math.hypot(ev.x - sim.state.player.x, ev.z - sim.state.player.z) < BALANCE.frozenChunk.bellRangeM) sfx.playFurnaceComplete();
      outpostView.deliver(ev.tierId);
      spawnWorldFloat(ev.x, ev.y + 0.5, ev.z, `+${formatAmount(ev.scrap)} ⚙️`, 'is-treasure');
      const n = scaledCount(24);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 0.8 + Math.random() * 2.2;
        spawnParticle({
          x: ev.x, y: ev.y + 0.1, z: ev.z,
          vx: Math.cos(a) * spd, vy: 2.2 + Math.random() * 2.6, vz: Math.sin(a) * spd,
          gravity: -7.5, scale: 0.2 + Math.random() * 0.22, maxLife: 0.6,
          color: i % 3 === 0 ? PALETTE.fireCore : PALETTE.goldEmber,
        });
      }
    } else if (ev.type === 'station_opened') {
      stationUis[ev.station].open();
      menu.completeOnboarding('shop');
    } else if (ev.type === 'machine_crafted') {
      sfx.playBuildAssemble();
      machineView.startAssembly(ev.machineType);
    } else if (ev.type === 'machine_placed') {
      sfx.playContraptionPlace();
      menu.completeOnboarding('build');
      snowballView.spawnSteamBillboard(ev.x, ev.y + 0.3, ev.z, 0.8);
    } else if (ev.type === 'machine_recalled') {
      sfx.playContraptionDemolish();
      snowballView.spawnSteamBillboard(ev.x, ev.y + 0.3, ev.z, 0.7);
    } else if (ev.type === 'sled_loaded' || ev.type === 'sled_unloaded') {
      sfx.playSledLoad();
    } else if (ev.type === 'sled_grabbed' || ev.type === 'sled_released' || ev.type === 'sled_snagged') {
      sfx.playRope();
    } else if (ev.type === 'pinger_wound') {
      sfx.playClockworkWind();
    } else if (ev.type === 'pinger_stopped') {
      sfx.playPingerStop();
    } else if (ev.type === 'pinger_pulse') {
      if (Math.hypot(ev.x - sim.state.player.x, ev.z - sim.state.player.z) < ev.radius) sfx.playSonarPing(ev.count);
      machineView.spawnWave(ev.x, ev.y, ev.z, ev.radius);
    } else if (ev.type === 'relay_blocked') {
      sfx.playFurnaceBusy();
    } else if (ev.type === 'sweeper_clang') {
      sfx.playMetalClang();
      machineView.shakeSweeper(ev.id);
    } else if (ev.type === 'sweeper_pulse') {
      sfx.playMagnetPulse();
      machineView.shakeSweeper(ev.id);
      machineView.spawnWave(ev.x, ev.y, ev.z, ev.radius, 0xff8a2a);
      machineView.spawnWave(ev.x, ev.y + 0.25, ev.z, ev.radius * 0.8, 0x4ac8ff);
      sim.playerCtrl.addTrauma(0.34);
      sim.playerCtrl.addKick(-0.03, 0, 3.2);
      const n = scaledCount(44);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const spd = ev.radius * (0.7 + Math.random() * 0.7);
        spawnParticle({
          x: ev.x + Math.cos(a) * 0.5, y: ev.y + 0.5 + Math.random() * 0.8, z: ev.z + Math.sin(a) * 0.5,
          vx: Math.cos(a) * spd, vy: 1 + Math.random() * 2, vz: Math.sin(a) * spd,
          gravity: -4, scale: 0.3 + Math.random() * 0.3, maxLife: 0.75,
          color: i % 2 ? 0x7ad8ff : 0xffa24a,
        });
      }
    } else if (ev.type === 'scrap_dust') {
      sfx.playScrapDust();
      spawnWorldFloat(ev.tx, ev.ty + 0.7, ev.tz, `+${formatAmount(ev.scrap)} ⚙️`, 'is-treasure');
      const n = scaledCount(16);
      for (let i = 0; i < n; i++) {
        const life = 0.4 + Math.random() * 0.35; // 흙무덤에서 수거기까지 날아가는 시간
        spawnParticle({
          x: ev.x + (Math.random() - 0.5) * 0.6, y: ev.y, z: ev.z + (Math.random() - 0.5) * 0.6,
          vx: (ev.tx - ev.x) / life, vy: (ev.ty - ev.y) / life + 4 * life, vz: (ev.tz - ev.z) / life,
          gravity: -8, scale: 0.24, maxLife: life, color: i % 3 ? 0xb9c2cc : 0xffc35a,
        });
      }
    } else if (ev.type === 'kicker_launched') {
      const distP = Math.hypot(ev.x - sim.state.player.x, ev.z - sim.state.player.z);
      if (distP < 30) sfx.playSpringKick(ev.splitCount);
      if (distP < 10) sim.playerCtrl.addTrauma(0.06 + 0.26 * (1 - distP / 10));
      if (ev.splitCount > 1) spawnWorldFloat(ev.x, ev.y + 1.2, ev.z, `×${ev.splitCount}`, 'is-split');
      const n = scaledCount(20);
      for (let i = 0; i < n; i++) {
        const a = ev.yaw + (Math.random() - 0.5) * 1.5;
        const spd = 2 + Math.random() * 5;
        spawnParticle({
          x: ev.x, y: ev.y, z: ev.z,
          vx: Math.sin(a) * spd, vy: 2.5 + Math.random() * 4, vz: Math.cos(a) * spd,
          gravity: -9, scale: 0.36 + Math.random() * 0.3, maxLife: 0.55,
          color: i % 3 === 0 ? PALETTE.goldEmber : PALETTE.snowSun,
        });
      }
    } else if (ev.type === 'chunk_picked') {
      sfx.playChunkPickup();
      spawnWorldFloat(ev.x, ev.y + 0.4, ev.z, `🧊 ${ev.tierName}`);
    } else if (ev.type === 'scrap_hit') {
      sfx.playDigHit(ev.toolLevel || 0, false);
      menu.completeOnboarding('dig');
      sim.playerCtrl.addTrauma(0.14);
      const n = scaledCount(14);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 1.6 + Math.random() * 2.8;
        spawnParticle({
          x: ev.x, y: ev.y, z: ev.z,
          vx: Math.cos(a) * spd, vy: 1.8 + Math.random() * 2.2, vz: Math.sin(a) * spd,
          gravity: -10.5, scale: 0.32 + Math.random() * 0.24, maxLife: 0.44,
          color: i % 2 === 0 ? 0x4d3a2c : 0x7b7e84,
        });
      }
    } else if (ev.type === 'scrap_excavated') {
      sfx.playDigHit(ev.toolLevel || 0, true);
      sfx.playScrapFound(ev.tierIndex || 0);
      menu.completeOnboarding('dig');
      sim.playerCtrl.addTrauma(0.28);
      spawnWorldFloat(ev.x, ev.y + 0.5, ev.z, ev.carried ? `🧊 ${ev.tierName}` : '손이 꽉 참 — 바닥에 떨어짐', ev.carried ? 'is-treasure' : '');
      const n = scaledCount(26);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 2.0 + Math.random() * 3.8;
        spawnParticle({
          x: ev.x, y: ev.y, z: ev.z,
          vx: Math.cos(a) * spd, vy: 2.2 + Math.random() * 3.0, vz: Math.sin(a) * spd,
          gravity: -8.5, scale: 0.42 + Math.random() * 0.3, maxLife: 0.56,
          color: i % 3 === 0 ? 0xbfe6fa : (i % 3 === 1 ? 0x8a4a28 : 0x5c4433),
        });
      }
    } else if (ev.type === 'scrap_radar_ping') {
      sfx.playSonarPing(ev.count || 0);
      menu.completeOnboarding('radar');
      snowballView.spawnBlastRing(ev.x, ev.y, ev.z, Math.min(28, ev.radius * 0.65), true);
    } else if (ev.type === 'hammer_locked_notice') {
      hud.showNotice('거점 생존자 정비대에서 열기 망치를 해금하세요');
    } else if (ev.type === 'snowball_strike') {
      sfx.playHammerSwing(true, false, ev.hitCount || 0);
      menu.completeOnboarding('strike');
      sim.playerCtrl.addTrauma(0.2);
      sim.playerCtrl.addKick(-0.036, -0.025, 4.0); // +4° FOV 펀치
      hud.flashHeatPulse(false);
      const n = scaledCount(18);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 2.4 + Math.random() * 3.8;
        spawnParticle({
          x: ev.x, y: ev.y, z: ev.z,
          vx: Math.cos(a) * spd, vy: 1.6 + Math.random() * 2.6, vz: Math.sin(a) * spd,
          gravity: -9.5, scale: 0.46 + Math.random() * 0.32, maxLife: 0.46,
          color: i % 2 === 0 ? PALETTE.goldEmber : PALETTE.fireMid,
        });
      }
    } else if (ev.type === 'snowball_rebound') {
      sfx.playHammerSwing(true, true, ev.combo || 1);
      if (ev.overcharged) sfx.playOvercharge();
      menu.completeOnboarding('strike');
      sim.playerCtrl.addTrauma(0.36);
      sim.playerCtrl.addKick(-0.052, 0.032, 4.5); // +4.5° FOV 펀치
      hud.flashHeatPulse(true); // 따뜻한 열기 비네트 펄스
      spawnWorldFloat(ev.x, ev.y + 0.3, ev.z, ev.overcharged ? `+${ev.combo} OVERCHARGE!` : `+${ev.combo} COMBO!`, ev.overcharged ? 'is-overcharge' : '');
      const n = scaledCount(34);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 3.0 + Math.random() * 5.4;
        spawnParticle({
          x: ev.x, y: ev.y - 0.15, z: ev.z,
          vx: Math.cos(a) * spd, vy: 2.2 + Math.random() * 4.0, vz: Math.sin(a) * spd,
          gravity: -9.0, scale: 0.56 + Math.random() * 0.44, maxLife: 0.58,
          color: i % 3 === 0 ? PALETTE.fireCore : (i % 3 === 1 ? PALETTE.goldEmber : PALETTE.fireOuter),
        });
      }
    } else if (ev.type === 'contraption_split') {
      sfx.playSplitGate(ev.splitCount || 2);
      // 분열 게이트 통과 짧은 광원 섬광(PointLight 펄스) + 코믹 주황-노랑 스파크
      contraptionView.spawnFlashLight(ev.x, ev.y, ev.z, ev.isOvercharged ? 0xfff599 : 0xff7b14, 15, 0.24);
      spawnWorldFloat(ev.x, ev.y + 0.3, ev.z, `SPLIT x${ev.splitCount}!`, ev.isOvercharged ? 'is-overcharge' : 'is-split');
      const n = scaledCount(26);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 2.6 + Math.random() * 4.8;
        spawnParticle({
          x: ev.x + (Math.random() - 0.5) * 1.8, y: ev.y - 0.6 + Math.random() * 1.4, z: ev.z,
          vx: Math.cos(a) * spd, vy: 1.6 + Math.random() * 3.2, vz: Math.sin(a) * spd,
          gravity: -9.0, scale: 0.48 + Math.random() * 0.36, maxLife: 0.48,
          color: ev.isOvercharged ? PALETTE.fireCore : (i % 2 === 0 ? PALETTE.fireOuter : PALETTE.goldEmber),
        });
      }
    } else if (ev.type === 'contraption_ramp_launch') {
      sfx.playRampLaunch();
      const n = scaledCount(18);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        spawnParticle({
          x: ev.x + Math.cos(a) * 0.4, y: ev.y, z: ev.z + Math.sin(a) * 0.4,
          vx: Math.cos(a) * 2.2, vy: 2.6 + Math.random() * 3.2, vz: Math.sin(a) * 2.2,
          gravity: -6.0, scale: 0.5 + Math.random() * 0.35, maxLife: 0.5,
          color: i % 2 === 0 ? PALETTE.fireMid : PALETTE.fireCore,
        });
      }
    } else if (ev.type === 'meteor_impact') {
      sfx.playMeteorImpact(ev.impactRadius || 2.5);
      const distP = Math.hypot(ev.x - sim.state.player.x, ev.z - sim.state.player.z);
      if (distP < 26) {
        const falloff = Math.max(0.18, 1 - distP / 26);
        sim.playerCtrl.addTrauma(Math.min(0.65, 0.38 * falloff));
        if (distP < 16) hud.flashHeatPulse(false);
      }
      const gy = getGroundElevation(ev.x, ev.z);
      // 확장 충격파 링 메시 + 솟구치는 증기 기둥
      snowballView.spawnBlastRing(ev.x, gy + 0.14, ev.z, ev.impactRadius, false);
      snowballView.spawnBlastRing(ev.x, gy + 0.28, ev.z, ev.impactRadius * 1.24, true);
      snowballView.spawnSteamColumn(ev.x, gy, ev.z, ev.impactRadius);
      const cnt = scaledCount(Math.min(56, Math.round(22 + (ev.impactRadius || 2) * 5.5)));
      for (let i = 0; i < cnt; i++) {
        const a = (i / cnt) * Math.PI * 2 + (Math.random() - 0.5) * 0.3;
        const isSteam = i % 2 === 0;
        const spd = (isSteam ? 2.2 : 3.8) + Math.random() * (ev.impactRadius || 2.5) * 1.2;
        spawnParticle({
          x: ev.x + Math.cos(a) * 0.3, y: ev.y + 0.15, z: ev.z + Math.sin(a) * 0.3,
          vx: Math.cos(a) * spd, vy: isSteam ? 3.2 + Math.random() * 3.4 : 3.0 + Math.random() * 4.5, vz: Math.sin(a) * spd,
          gravity: isSteam ? 0.9 : -11.5, scale: isSteam ? 1.1 + Math.random() * 0.8 : 0.5 + Math.random() * 0.42,
          maxLife: isSteam ? 0.82 + Math.random() * 0.35 : 0.55 + Math.random() * 0.3,
          color: isSteam ? 0xeaf9ff : (ev.isOvercharged ? PALETTE.fireCore : PALETTE.goldEmber),
        });
      }
    } else if (ev.type === 'contraption_relaunch') {
      sfx.playCollectorRelaunch();
      contraptionView.spawnFlashLight(ev.x, ev.y + 0.4, ev.z, 0xffaa24, 10, 0.2);
      const n = scaledCount(18);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        spawnParticle({
          x: ev.x, y: ev.y, z: ev.z,
          vx: Math.cos(a) * 2.4 + (ev.vx || 0) * 0.12, vy: 1.6 + Math.random() * 2.4, vz: Math.sin(a) * 2.4 + (ev.vz || 0) * 0.12,
          gravity: -7.5, scale: 0.48 + Math.random() * 0.35, maxLife: 0.48,
          color: i % 2 === 0 ? PALETTE.fireCore : PALETTE.fireMid,
        });
      }
    } else if (ev.type === 'contraption_dispense') {
      sfx.playDispenserFire();
      const n = scaledCount(10);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        spawnParticle({
          x: ev.x, y: ev.y, z: ev.z,
          vx: Math.cos(a) * 1.8, vy: 1.2 + Math.random() * 1.4, vz: Math.sin(a) * 1.8,
          gravity: -7.5, scale: 0.42, maxLife: 0.42, color: i % 3 === 0 ? PALETTE.fireMid : PALETTE.snowSun,
        });
      }
    } else if (ev.type === 'treasure_unlocked') {
      sfx.playTreasureUnlock(ev.treasureType);
      sim.playerCtrl.addTrauma(0.28);
      hud.flashHeatPulse(false);
      const n = scaledCount(30);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const spd = 2.5 + Math.random() * 4.2;
        spawnParticle({
          x: ev.x, y: ev.y, z: ev.z,
          vx: Math.cos(a) * spd, vy: 2.2 + Math.random() * 3.8, vz: Math.sin(a) * spd,
          gravity: -7.0, scale: 0.52 + Math.random() * 0.36, maxLife: 0.68,
          color: i % 3 === 0 ? 0x7ef7ff : PALETTE.goldEmber,
        });
      }
    } else if (ev.type === 'geyser_eruption' || ev.type === 'geyser_recharge') {
      const cnt = scaledCount(ev.type === 'geyser_recharge' ? 14 : 10);
      for (let i = 0; i < cnt; i++) {
        const a = Math.random() * Math.PI * 2;
        spawnParticle({
          x: ev.x + Math.cos(a) * 0.45, y: ev.y, z: ev.z + Math.sin(a) * 0.45,
          vx: Math.cos(a) * 0.9, vy: 3.4 + Math.random() * 2.8, vz: Math.sin(a) * 0.9,
          gravity: 0.5, scale: 0.85 + Math.random() * 0.45, maxLife: 0.78,
          color: ev.type === 'geyser_recharge' && i % 2 === 0 ? PALETTE.goldEmber : 0xeaf9ff,
        });
      }
    } else if (ev.type === 'rollbot_nudge') {
      sfx.playRollBotNudge();
      const n = scaledCount(8);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        spawnParticle({
          x: ev.x, y: ev.y, z: ev.z,
          vx: Math.cos(a) * 1.6, vy: 1.4 + Math.random() * 1.4, vz: Math.sin(a) * 1.6,
          gravity: -6.0, scale: 0.38, maxLife: 0.38, color: 0x7ef7ff,
        });
      }
    } else if (ev.type === 'magnet_pull') {
      sfx.playMagnetPull();
      const n = scaledCount(14);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        spawnParticle({
          x: ev.x + Math.cos(a) * 0.6, y: ev.y, z: ev.z + Math.sin(a) * 0.6,
          vx: (ev.px - ev.x) * 0.12, vy: 1.2 + Math.random() * 1.2, vz: (ev.pz - ev.z) * 0.12,
          gravity: -2.0, scale: 0.4, maxLife: 0.42, color: 0x80e4ff,
        });
      }
    } else if (ev.type === 'remote_overdrive') {
      sfx.playRemoteOverdrive();
      sim.playerCtrl.addTrauma(0.45);
      sim.playerCtrl.addKick(-0.04, 0, 4.2);
      hud.flashHeatPulse(true);
    } else if (ev.type === 'milestone_reached') {
      sfx.playMilestone();
    } else if (ev.type === 'snowball_explode') {
      sfx.playSteamExplosion(ev.explodeRadius || 2.5);
      menu.completeOnboarding('slam');
      sim.playerCtrl.addTrauma(Math.min(0.75, 0.38 + (ev.explodeRadius || 2) * 0.05));
      sim.playerCtrl.addKick(-0.068, 0, 4.8); // +4.8° FOV 펀치
      hud.flashHeatPulse(true);
      const gy = getGroundElevation(ev.x, ev.z);
      snowballView.spawnBlastRing(ev.x, gy + 0.14, ev.z, ev.explodeRadius, false);
      snowballView.spawnBlastRing(ev.x, gy + 0.28, ev.z, ev.explodeRadius * 1.2, true);
      snowballView.spawnSteamColumn(ev.x, gy, ev.z, ev.explodeRadius);
      const count = scaledCount(getExplodeDebrisCount(ev.explodeRadius || 2));
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
        const isSteam = i % 2 === 0;
        const spd = (isSteam ? 2.4 : 4.2) + Math.random() * (ev.explodeRadius || 2.5) * 1.45;
        spawnParticle({
          x: ev.x + Math.cos(a) * 0.3,
          y: ev.y + Math.random() * 0.35,
          z: ev.z + Math.sin(a) * 0.3,
          vx: Math.cos(a) * spd,
          vy: isSteam ? 2.8 + Math.random() * 3.4 : 3.2 + Math.random() * 5.2,
          vz: Math.sin(a) * spd,
          gravity: isSteam ? 0.85 : -11.5,
          scale: isSteam ? 1.15 + Math.random() * 0.9 : 0.54 + Math.random() * 0.5,
          maxLife: isSteam ? 0.88 + Math.random() * 0.4 : 0.62 + Math.random() * 0.32,
          color: isSteam ? 0xeaf9ff : (i % 6 === 1 ? PALETTE.fireCore : (i % 6 === 3 ? PALETTE.goldEmber : PALETTE.fireOuter)),
        });
      }
      // v65: 직접 내려찍기는 크레이터 가장자리에서 눈 덩어리가 튀어 오른다
      const chunks = ev.byPlayer ? scaledCount(BALANCE.snowball.explodeSnowChunkCount) : 0;
      for (let i = 0; i < chunks; i++) {
        const a = (i / chunks) * Math.PI * 2;
        const rim = (ev.explodeRadius || 2.5) * (0.35 + Math.random() * 0.35);
        spawnParticle({
          x: ev.x + Math.cos(a) * rim,
          y: gy + 0.2,
          z: ev.z + Math.sin(a) * rim,
          vx: Math.cos(a) * (1.2 + Math.random() * 2.0),
          vy: 3.6 + Math.random() * 3.0,
          vz: Math.sin(a) * (1.2 + Math.random() * 2.0),
          gravity: -11.5,
          scale: 0.9 + Math.random() * 0.8,
          maxLife: 0.72 + Math.random() * 0.28,
          color: PALETTE.snowSun,
        });
      }
    } else if (ev.type === 'snowball_melt_trail') {
      // 접촉면 전체에서 솟는 붉은 불티 (수증기 제트는 SnowballView가 담당)
      const n = scaledCount(ev.heatRatio > 0.5 ? 2 : 1);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const off = ev.radius * (0.35 + Math.random() * 0.5);
        spawnParticle({
          x: ev.x + Math.cos(a) * off,
          y: ev.y + 0.1,
          z: ev.z + Math.sin(a) * off,
          vx: Math.cos(a) * (0.5 + Math.random() * 1.2),
          vy: 1.4 + Math.random() * 2.2,
          vz: Math.sin(a) * (0.5 + Math.random() * 1.2),
          gravity: -3.2,
          scale: 0.14 + Math.random() * 0.14,
          maxLife: 0.5 + Math.random() * 0.35,
          color: Math.random() < 0.6 ? PALETTE.fireOuter : PALETTE.fireMid,
        });
      }
    } else if (ev.type === 'snowball_bounce') {
      sfx.playSnowballBounce(ev.speed || 3);
      const n = scaledCount(8);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 1.2 + Math.random() * 2.2;
        spawnParticle({
          x: ev.x, y: ev.y, z: ev.z,
          vx: Math.cos(a) * spd, vy: 1.0 + Math.random() * 1.6, vz: Math.sin(a) * spd,
          gravity: -8.0, scale: 0.42 + Math.random() * 0.3, maxLife: 0.4,
          color: i % 3 === 0 ? PALETTE.goldEmber : (i % 3 === 1 ? PALETTE.fireOuter : PALETTE.basaltChip),
        });
      }
    } else if (ev.type === 'game_reset') {
      snowballView.resetTrails();
      foliageView.reset();
      snowChunks.markAllDirty();
      hammerView.setHammerUnlocked(false);
      hud.syncImmediate(sim);
    }
    hud.handleEvent(ev);
    radioLog.handleEvent(ev);
  }

  let hitstopSec = 0;
  let lastNow = null;
  let saveAccum = 0;
  let fpsSmooth = 60;
  let sizzleBallId = null;
  let sizzleSeenM2 = 0;
  let meltRate = 0; // 소리 기준 구체가 새로 녹이는 면적 (m²/s, 평활)


  function stepRender(dt, worldDt) {
    const p = sim.state.player;
    gfx.updateSkyAndSun(p.x, p.z, sim.state.elapsedSec);

    snowChunks.update(p.x, p.z);
    valleyEnv.update(Math.max(0, worldDt), sim.state.elapsedSec, p.x, p.y, p.z);
    hearthView.update(Math.max(0, worldDt), sim.state.elapsedSec, sim.state.resources.steamPower, spawnParticle, spawnSteam);
    outpostView.update(Math.max(0, worldDt), sim.state.elapsedSec, spawnParticle, spawnSteam);
    if (!getOpenStation()) radioLog.update(Math.max(0, worldDt));
    snowballView.update(Math.max(0, worldDt), sim.state.elapsedSec, spawnParticle);
    contraptionView.update(Math.max(0, worldDt), sim.state.elapsedSec, sim.state.upgrades);
    machineView.update(Math.max(0, worldDt), sim.state.elapsedSec, {
      spawnParticle, spawnSteam, holdAssembly: Boolean(getOpenStation()), onPingerTick: (distM) => sfx.playClockworkTick(distM),
    });
    treasureView.update(Math.max(0, worldDt), sim.state.elapsedSec, spawnParticle);
    scrapView.update(Math.max(0, worldDt), sim.state.elapsedSec);
    droppedChunkView.update(sim.state.elapsedSec);
    foliageView.update(Math.max(0, worldDt), sim.state.elapsedSec);
    buildModeView.update(sim.state.elapsedSec);

    // 눈덩이 굴리기 연속 사운드 변조 (잡고 있는 구체 또는 가장 가까운 구르는 구체 기준)
    let rollBall = p.heldSnowballId ? sim.snowballPool.getById(p.heldSnowballId) : null;
    if (!rollBall) {
      let bestD = 12.0;
      for (let i = 0; i < sim.snowballPool.activeList.length; i++) {
        const b = sim.snowballPool.activeList[i];
        if (!b.active || b.state !== SNOWBALL_STATES.FREE_ROLLING) continue;
        const d = Math.hypot(b.position.x - p.x, b.position.z - p.z);
        if (d < bestD) {
          bestD = d;
          rollBall = b;
        }
      }
    }
    if (rollBall && rollBall.active && !paused) {
      const spd = Math.hypot(rollBall.velocity.x, rollBall.velocity.z);
      if (sizzleBallId !== rollBall.id || rollBall.totalMeltedM2 < sizzleSeenM2) {
        sizzleBallId = rollBall.id;
        sizzleSeenM2 = rollBall.totalMeltedM2;
        meltRate = 0;
      }
      if (worldDt > 1e-4) {
        const meltDelta = rollBall.totalMeltedM2 - sizzleSeenM2;
        sizzleSeenM2 = rollBall.totalMeltedM2;
        meltRate += (meltDelta / worldDt - meltRate) * (1 - Math.exp(-BALANCE.rollSound.meltFollowPerSec * worldDt));
      }
      sfx.updateRollingLoop(spd, rollBall.radius, rollBall.getHeatRatio(), true, meltRate);
    } else {
      sfx.updateRollingLoop(0, 0.45, 0, false);
    }

    const heldBall = p.heldSnowballId ? sim.snowballPool.getById(p.heldSnowballId) : null;
    const moveSpd = Math.hypot(p.vx || 0, p.vz || 0);
    const ballSpd = heldBall ? Math.hypot(heldBall.velocity.x, heldBall.velocity.z) : 0;
    const strain = heldBall ? getRollStrain(heldBall.radius, sim.state.upgrades.maxBallSize || 0) : 0;
    sim.playerCtrl.syncCamera(camera, dt, (x, z) => sim.getSnowSurfaceY(x, z), heldBall ? heldBall.radius : 0, ballSpd, strain);
    hammerView.update(dt, sim.state.elapsedSec, moveSpd, heldBall, p.yaw, p.pitch, ballSpd, p.rollMomentum, sim.playerCtrl.rollFeel);

    // 파티클 업데이트
    const pDt = Math.min(dt, Math.max(0, worldDt) + (dt - Math.min(dt, worldDt)) * 0.2);
    let anyP = false;
    for (let i = 0; i < maxP; i++) {
      const pt = particles[i];
      if (!pt.active) continue;
      anyP = true;
      pt.life += pDt;
      if (pt.life >= pt.maxLife) {
        pt.active = false;
        pDummy.scale.setScalar(0);
        pDummy.updateMatrix();
        particleMesh.setMatrixAt(i, pDummy.matrix);
        continue;
      }
      pt.vy += pt.gravity * pDt;
      pt.x += pt.vx * pDt;
      pt.y += pt.vy * pDt;
      pt.z += pt.vz * pDt;
      const ratio = 1 - pt.life / pt.maxLife;
      pDummy.position.set(pt.x, pt.y, pt.z);
      pDummy.rotation.set(pt.life * 6, pt.life * 4, 0);
      pDummy.scale.setScalar(pt.scale * ratio);
      pDummy.updateMatrix();
      particleMesh.setMatrixAt(i, pDummy.matrix);
      particleMesh.setColorAt(i, pt.color);
    }
    if (anyP) {
      particleMesh.instanceMatrix.needsUpdate = true;
      if (particleMesh.instanceColor) particleMesh.instanceColor.needsUpdate = true;
    }

    // 3D 월드 플로팅 텍스트 투영
    if (floaters.length > 0) {
      camera.updateMatrixWorld();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      for (let i = floaters.length - 1; i >= 0; i--) {
        const f = floaters[i];
        f.life += dt;
        if (f.life >= f.maxLife) {
          f.el.remove();
          floaters.splice(i, 1);
          continue;
        }
        f.y += dt * 0.9;
        projVec.set(f.x, f.y, f.z).project(camera);
        if (projVec.z > 1) {
          f.el.style.display = 'none';
          continue;
        }
        const sx = (projVec.x * 0.5 + 0.5) * vw;
        const sy = (-projVec.y * 0.5 + 0.5) * vh;
        f.el.style.display = 'block';
        f.el.style.opacity = (1 - Math.pow(f.life / f.maxLife, 1.8)).toFixed(3);
        f.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
      }
    }

    gfx.render();
    hud.update(sim, dt);
    getOpenStation()?.render();
  }

  function animate(now) {
    const dt = lastNow === null ? 1 / 60 : Math.max(0, Math.min(0.1, (now - lastNow) / 1000));
    lastNow = now;
    if (dt > 0.0005) fpsSmooth = fpsSmooth * 0.9 + Math.min(240, 1 / dt) * 0.1;

    if (!paused) {
      if (!getOpenStation()) {
        sim.playerCtrl.pollHoldInput(performance.now(), paused, {
          onGrabHold: () => sim.tryGrabSnowball('hold'),
          onHammerSwing: () => sim.performHammerSwing(),
        });
      }

      const frozen = Math.max(0, Math.min(hitstopSec, dt));
      hitstopSec = Math.max(0, hitstopSec - frozen);
      const worldDt = Math.max(0, dt - frozen);

      sim.update(worldDt);
      const evs = sim.consumeEvents();
      for (const ev of evs) {
        const hs = getImpactHitstopSec(ev);
        if (hs > 0) hitstopSec = Math.max(hitstopSec, hs - dt * 0.25);
        handleVisualEvent(ev);
      }
      stepRender(dt, worldDt);

      // Phase 4: 30초 주기 localStorage 자동 저장
      saveAccum += dt;
      if (saveAccum >= 30) {
        saveAccum = 0;
        sim.saveToStorage();
        menu.setSaveTimestamp('자동 저장');
      }
    } else {
      gfx.render();
    }

    requestAnimationFrame(animate);
  }

  // 초기 청크 빌드 + 셰이더 사전 컴파일(첫 타격/분열 히치 0) + 세이브 로드 즉시 카운터 동기화
  snowChunks.update(sim.state.player.x, sim.state.player.z, Infinity);
  renderer.compile(scene, camera);
  hud.syncImmediate(sim);
  hud.update(sim, 1 / 60);

  const api = {
    sim,
    gfx,
    hud,
    stationUis,
    menu,
    sfx,
    snowChunks,
    valleyEnv,
    contraptionView,
    machineView,
    treasureView,
    scrapView,
    foliageView,
    buildModeView,
    hammerView,
    handleVisualEvent,
    stepRender,
    getDiagnostics: () => ({
      fps: Math.round(fpsSmooth),
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      activeSnowballs: sim.snowballPool.getActiveCount(),
      machines: sim.machines.items.length,
      unlockedTreasures: sim.treasures.getUnlockedCounts().total,
      activeChunks: snowChunks.stats.active,
      hasIBL: Boolean(scene.environment),
      hasBloom: Boolean(gfx.bloomPass),
    }),
  };
  window.__SNOWBOUND__ = api;
  window.__THREE_GAME_DIAGNOSTICS__ = api.getDiagnostics;

  requestAnimationFrame(animate);
  return api;
}

if (typeof document !== 'undefined') {
  const canvas = document.getElementById('game-canvas');
  if (canvas) {
    bootGame(canvas);
  }
}
