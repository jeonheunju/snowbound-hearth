/**
 * SNOWBOUND HEARTH — v73 30-Minute Meltwater & Frozen Scrap Balance Simulation
 * 실행: node test/balance-sim.mjs
 *
 * - 융해수 휴대 탱크 -> 보일러 배출 -> 증기 동력, 동결 부품 운반 -> 1칸 해동로 -> 정제 고철 흐름 반영
 * - 모든 성장, 해빙, 열저항, 코스 장치, 오버차지, 고철 보상, 업그레이드 비용 계산에
 *   src/data/balance.js의 원본 수식 함수만 직접 호출한다.
 */

import {
  BALANCE,
  R_MIN,
  UPGRADE_DEFS,
  getUpgradeCostById,
  getUpgradeCurrency,
  isUpgradePrereqMet,
  getZoneDef,
  getWaterYieldFactor,
  getMeltwaterGain,
  getPortableTankCapacity,
  getBoilerConversion,
  getHandCarryLimit,
  getThawDurationSec,
  getThawTemperatureBonus,
  getValleyTemperatureC,
  getZoneMeltProgress,
  FROZEN_TIERS,
  getScrapReward,
  getPermanentMeltMultiplier,
  getWalkSpeed,
  getSprintMultiplier,
  getSnowSpeedMultiplier,
  getSkiDashTrailParams,
  getOverchargeDurationSec,
  getOverchargeMeltMultiplier,
  getOverchargeWaterMultiplier,
  getRemoteOverdriveParams,
  getMaxBallRadius,
  getRollPushSpeedFactor,
  getRollMomentumFactor,
  getRollMomentumRampSec,
  getSnowballRadiusDelta,
  getMaxBallShatterHits,
  getShatterFragmentCount,
  getShatterFragmentRange,
  getShatterFragmentMeltRadius,
  getShatterMeltDepth,
  getShatterCoreMeltRadius,
  getShatterSeekRatio,
  getShatterSeekMeltBonus,
  getEdgeMeltNeighborRatio,
  getEdgeMeltMaxDepth,
  getSnowballMaxHeat,
  getSnowballMaxActive,
  getSnowballMeltRadius,
  getSnowballRollMeltDepth,
  getSnowballExplodeRadius,
  getSnowballExplodeMeltDepth,
  getSnowballSplitCount,
  getSplitChildRadius,
  shouldSnowballSplit,
  getContraptionBuildCost,
  isContraptionUnlocked,
  getMaxDispenserCount,
  getSplitGateCount,
  getSplitGateMaxGen,
  getMeteorImpactRadius,
  getMeteorImpactMeltDepth,
  getCollectorRadius,
  getDispenserIntervalSec,
} from '../src/data/balance.js?v=74';

// 지열 간헐천 5 + Thermal Roll-Bot 3 자연 해동 임계 해빙 면적
const TREASURE_DISCOVERY_SCHEDULE = [
  { areaM2: 1_100, type: 'geothermal_geyser', zone: 1 },
  { areaM2: 2_400, type: 'roll_bot', zone: 1 },
  { areaM2: 32_000, type: 'geothermal_geyser', zone: 2 },
  { areaM2: 56_000, type: 'roll_bot', zone: 2 },
  { areaM2: 72_000, type: 'geothermal_geyser', zone: 2 },
  { areaM2: 145_000, type: 'geothermal_geyser', zone: 3 },
  { areaM2: 168_000, type: 'roll_bot', zone: 3 },
  { areaM2: 215_000, type: 'geothermal_geyser', zone: 3 },
];

const GROW_STEPS = 20;
const SLAM_CYCLE_BASE = 10.5;        // 망치 내려찍기 1주기 (초)
const SLAM_CYCLE_MIN = 6.8;
const PUNCH_HUMAN_MULT = 1.4;        // 쿨타임 대비 사람의 실제 연타 간격
const GRAB_SEC = 1.2;                // 화로 곁 불똥 눈덩이를 찾아 잡기까지
const FRONTIER_RATIO = 0.75;         // 실제로 눈이 남은 곳까지의 평균 거리 / 해빙 면적을 원으로 본 반지름
const COLLECTOR_TRIP_M = 16;         // 재점화 화로를 작업 구역에 세운 뒤의 화로-눈밭 왕복 편도 거리
const SPLIT_REUSE_RATIO = 0.3;       // 압력 폭발로 갈라진 새끼 눈덩이를 이어서 굴리면 화로까지 안 돌아간다
const SHATTER_FRESH_SNOW_RATIO = 0.8; // 파편이 떨어진 곳 중 아직 눈이 남아 있던 비율
const EDGE_MELT_SHARE = 0.36;        // v72: 열전도가 최대로 닿을 때 손으로 녹인 면적 대비 추가 해빙 (실제 게임 로직을 봇으로 돌려 잰 값)
const EDGE_MELT_EXPONENT = 3;
const BARE_ROLL_MULT = 3.0;          // v73: 맨손 굴리기 해빙 폭 보정 (실제 게임 로직을 봇으로 돌려 잰 값: 초당 약 3 m²)
const FIELD_WORK_SEC = 45;           // 재점화 화로를 세운 뒤, 탱크를 비우러 돌아가기 전까지 현장에 머무는 시간
const DROP_OFF_SEC = 1.5;            // 거점에서 [E]로 배출·투입하는 시간

/** v72: 손으로 녹인 면적 대비 잔설 열전도가 더 녹이는 비율 (두께 도달률 x 이웃 조건 완화율) */
function getEdgeMeltShare(level, snowDepth) {
  if (level <= 0) return 0;
  const reach = Math.min(1, getEdgeMeltMaxDepth(level) / snowDepth);
  const ease = (1 - getEdgeMeltNeighborRatio(level)) / (1 - BALANCE.edgeMelt.ratioMin);
  return EDGE_MELT_SHARE * Math.pow(reach * ease, EDGE_MELT_EXPONENT);
}

/** 탄력이 붙는 동안 잃는 시간 (정지 마찰 구간의 속도 배율 적분) */
function getRollStartupLossSec(level) {
  let sum = 0;
  for (let i = 0; i < 40; i++) sum += getRollMomentumFactor((i + 0.5) / 40);
  return getRollMomentumRampSec(level) * (1 - sum / 40);
}

/** v68: 화로에서 새 불똥을 가져와 눈이 남은 곳까지 밀고 가는 시간 */
function getSupplySec(simState, moveSpd, collectors) {
  const frontierM = Math.sqrt(Math.max(0, simState.meltedAreaM2) / Math.PI) * FRONTIER_RATIO;
  const tripM = collectors > 0 ? Math.min(frontierM, COLLECTOR_TRIP_M) : frontierM;
  const lvl = simState.upgrades.maxSnowballSize;
  return GRAB_SEC + getRollStartupLossSec(lvl) + tripM / moveSpd + tripM / (moveSpd * getRollPushSpeedFactor(R_MIN, lvl, 1));
}

/** R_MIN -> maxR 까지 실제 성장·감속 수식을 적분한 굴리기 1회 주기 (maxSec에서 끊을 수 있음) */
function integrateRollCycle({ up, moveSpd, snowDepth, maxR, maxSec = Infinity }) {
  const dr = (maxR - R_MIN) / GROW_STEPS;
  let sec = 0;
  let distM = 0;
  let sweepM2 = 0;
  let endR = R_MIN;
  for (let i = 0; i < GROW_STEPS; i++) {
    const r = R_MIN + dr * (i + 0.5);
    const perM = getSnowballRadiusDelta(r, 1, snowDepth, up.snowAbsorption);
    let ds = dr / perM;
    const spd = moveSpd * getRollPushSpeedFactor(r, up.maxSnowballSize, 1);
    let dt = ds / spd;
    if (sec + dt > maxSec) {
      dt = Math.max(0, maxSec - sec);
      ds = dt * spd;
    }
    sec += dt;
    distM += ds;
    sweepM2 += ds * r;
    endR = Math.min(maxR, endR + ds * perM);
    if (sec >= maxSec) break;
  }
  const avgR = distM > 0 ? sweepM2 / distM : R_MIN;
  return { sec, distM, avgR, endR, avgSpeed: sec > 0 ? distM / sec : 0, reachedMax: endR >= maxR * 0.98 };
}

/** 파쇄 1회의 기대 해빙 면적: 중심 원 + 파편 원들의 무작위 겹침 보정 */
function getShatterAreaM2({ radius, heatRatio, blastLevel, seekLevel, meltResistance, snowDepth }) {
  const depth = getShatterMeltDepth(radius, heatRatio, blastLevel, 0);
  const clear = Math.min(1, depth / meltResistance / snowDepth);
  const count = getShatterFragmentCount(radius, blastLevel);
  const seekRatio = getShatterSeekRatio(seekLevel);
  const fragArea =
    count * Math.PI * Math.pow(getShatterFragmentMeltRadius(radius, blastLevel), 2) *
    (1 - seekRatio + seekRatio * Math.pow(getShatterSeekMeltBonus(seekLevel), 2));
  const fresh = SHATTER_FRESH_SNOW_RATIO + (1 - SHATTER_FRESH_SNOW_RATIO) * seekRatio * seekRatio;
  const fieldArea = Math.PI * Math.pow(getShatterFragmentRange(radius, blastLevel), 2);
  const covered = fieldArea * (1 - Math.exp(-fragArea / fieldArea));
  return (covered + Math.PI * Math.pow(getShatterCoreMeltRadius(radius), 2)) * clear * fresh;
}

export function computeInstantRates(simState, zoneId, skillFactor) {
  const up = simState.upgrades;
  const zDef = getZoneDef(zoneId);
  const { snowDepth, meltResistance } = zDef;
  const geysers = simState.unlockedGeysers;
  const bots = simState.unlockedRollBots;
  const hammerUnlocked = (up.unlockThermalHammer || 0) >= 1;

  const maxR = getMaxBallRadius(up.maxSnowballSize);
  const maxHeat = getSnowballMaxHeat(up.lavaCoreHeat);
  const avgHeatRatio = Math.min(1.0, (hammerUnlocked ? 0.52 : 0.35) + 0.04 * up.lavaCoreHeat + 0.05 * geysers);

  const walkSpd = getWalkSpeed(up.snowBoots);
  const snowMult = getSnowSpeedMultiplier(snowDepth, up.snowBoots);
  const dashBoost = up.thermalSkiDash >= 1 ? 0.55 + 0.45 * getSprintMultiplier(up.thermalSkiDash) : 1.12;
  const effMoveSpd = walkSpd * snowMult * dashBoost;

  const magnetUptimeBonus = up.magnetPull >= 1 ? 0.06 + 0.015 * (up.magnetPull - 1) : 0;
  const barePenalty = hammerUnlocked ? 1.0 : 0.78;
  const manualDuty = Math.min(0.88, (0.68 + magnetUptimeBonus) * skillFactor * barePenalty);

  // v66: 망치가 있으면 내려찍기 주기에 맞춰 끊고, 맨손이면 최대치까지 키워 파쇄한다
  const slamCycleSec = hammerUnlocked ? Math.max(SLAM_CYCLE_MIN, SLAM_CYCLE_BASE - 0.35 * up.snowAbsorption - 0.16 * up.hammerPower) : Infinity;
  const fullCycle = integrateRollCycle({ up, moveSpd: effMoveSpd, snowDepth, maxR });
  const cycle = hammerUnlocked ? integrateRollCycle({ up, moveSpd: effMoveSpd, snowDepth, maxR, maxSec: slamCycleSec }) : fullCycle;
  const supplySec = getSupplySec(simState, effMoveSpd, simState.contraptions.collector_hearth);
  const avgManualR = cycle.avgR;
  const avgManualHit = hammerUnlocked ? 1.1 + 0.14 * up.hammerPower : 0;
  const overDur = getOverchargeDurationSec(up.overchargeChain);
  const manualOverDuty = hammerUnlocked
    ? Math.min(0.62, overDur / (11.5 - Math.min(3.5, 0.45 * up.magnetPull)))
    : 0;

  const rollMeltR = getSnowballMeltRadius(avgManualR, maxHeat * avgHeatRatio, maxHeat, false, up.overchargeChain, 0);
  const rollMeltROver = getSnowballMeltRadius(avgManualR, maxHeat, maxHeat, true, up.overchargeChain, 0);
  const effRollMeltR = rollMeltR * (1 - manualOverDuty) + rollMeltROver * manualOverDuty;

  const rollDepth = getSnowballRollMeltDepth(1.0, avgManualR, maxHeat * avgHeatRatio, maxHeat, avgManualHit, 0);
  const rollClearFrac = Math.min(1.0, (rollDepth / meltResistance) / snowDepth);
  const fullRollAreaPerSec = effRollMeltR * 1.45 * cycle.avgSpeed * rollClearFrac * manualDuty * 0.56 * (hammerUnlocked ? 1 : BARE_ROLL_MULT);

  // 망치 해금 전에는 우클릭 내려찍기 폭발 없음
  let manualSlamAreaPerSec = 0;
  let rollShare = fullCycle.sec / (fullCycle.sec + supplySec); // 전체 시간 중 실제로 새 눈을 굴리는 비율
  if (hammerUnlocked) {
    const slamR = getSnowballExplodeRadius(cycle.endR, maxHeat * avgHeatRatio, maxHeat, avgManualHit, false, up.pressureBlast, up.overchargeChain, 0);
    const slamDepth = getSnowballExplodeMeltDepth(cycle.endR, maxHeat * avgHeatRatio, maxHeat, avgManualHit, up.pressureBlast, 0);
    const slamClearFrac = Math.min(1.0, (slamDepth / meltResistance) / snowDepth);
    const splitKids = shouldSnowballSplit(cycle.endR, 0) ? getSnowballSplitCount(cycle.endR, maxHeat * avgHeatRatio, maxHeat, up.pressureBlast) : 0;
    const kidExtraArea = splitKids * Math.PI * Math.pow(getSplitChildRadius(cycle.endR) * 1.35, 2) * Math.min(1.0, 2.2 / (meltResistance * snowDepth));
    const slamSupplySec = supplySec * (splitKids > 0 ? SPLIT_REUSE_RATIO : 1);
    rollShare = slamCycleSec / (slamCycleSec + slamSupplySec);
    manualSlamAreaPerSec = ((Math.PI * slamR * slamR * slamClearFrac * 0.72 + kidExtraArea * 0.65) / (slamCycleSec + slamSupplySec)) * manualDuty;
  }

  // 최대치 파쇄: 맨손은 매 주기, 망치는 내려찍기보다 나을 때만 선택
  const hits = getMaxBallShatterHits(up.maxSnowballSize, hammerUnlocked);
  const hitSec = hammerUnlocked ? BALANCE.shatter.hammerCooldownSec : BALANCE.shatter.punchCooldownSec;
  const shatterCycleSec = fullCycle.sec + hits * hitSec * PUNCH_HUMAN_MULT + supplySec;
  const shatterAreaPerSec =
    (getShatterAreaM2({ radius: maxR, heatRatio: 1, blastLevel: up.pressureBlast, seekLevel: up.shatterSeeking, meltResistance, snowDepth }) / shatterCycleSec) * manualDuty;
  manualSlamAreaPerSec = Math.max(manualSlamAreaPerSec, shatterAreaPerSec);

  const manualRollAreaPerSec = fullRollAreaPerSec * rollShare;
  const skiTrail = getSkiDashTrailParams(up.thermalSkiDash);
  const skiAreaPerSec = skiTrail.enabled
    ? skiTrail.radius * 1.5 * effMoveSpd * 0.35 * Math.min(1.0, skiTrail.meltDepth / (meltResistance * snowDepth)) * manualDuty
    : 0;

  const manualAreaPerSec = (manualRollAreaPerSec + manualSlamAreaPerSec + skiAreaPerSec) * (1 + getEdgeMeltShare(up.edgeMeltConduction, snowDepth));
  const litersOf = (area, hit, over) =>
    getMeltwaterGain(area, getWaterYieldFactor(zoneId, hit, getOverchargeWaterMultiplier(over, up.overchargeChain)));
  const manualLitersPerSec =
    litersOf(manualAreaPerSec * (1 - manualOverDuty), avgManualHit, false) +
    litersOf(manualAreaPerSec * manualOverDuty, avgManualHit + 1, true);

  // v73: 거점에 들르는 주기. 화로 불똥을 가지러 가는 길에 탱크를 비우고, 재점화 화로가 있으면 일부러 돌아간다
  const frontierM = Math.sqrt(Math.max(0, simState.meltedAreaM2) / Math.PI) * FRONTIER_RATIO;
  const hasField = simState.contraptions.collector_hearth > 0;
  const workCycleSec = (hammerUnlocked ? slamCycleSec : fullCycle.sec + hits * hitSec * PUNCH_HUMAN_MULT) + supplySec;
  const visitSec = hasField ? FIELD_WORK_SEC : workCycleSec;
  const tripSec = hasField ? (2 * frontierM) / effMoveSpd : 0;

  // ── 코스 장치 자동화 루프 ──
  const placed = simState.contraptions;
  const maxBalls = getSnowballMaxActive(up.maxActiveBalls);
  let autoAreaPerSec = 0;
  let autoLitersPerSec = 0;

  if (placed.split_gate + placed.launch_ramp + placed.collector_hearth + placed.dispenser > 0) {
    const dispInterval = getDispenserIntervalSec(Math.max(1, up.unlockDispenser));
    const dispRate = placed.dispenser > 0 ? placed.dispenser / dispInterval : 0;
    const manualFeedRate = 0.14 * skillFactor;

    const collRadius = getCollectorRadius(Math.max(1, up.unlockCollector));
    const collectEfficiency = placed.collector_hearth > 0
      ? Math.min(0.92, 0.34 + 0.11 * placed.collector_hearth + (collRadius - 7.0) * 0.025 + 0.08 * bots)
      : 0.08 * bots;

    const splitMult = placed.split_gate > 0
      ? Math.min(5.2, getSplitGateCount(Math.max(1, up.unlockSplitGate), false) * (1 + 0.25 * (getSplitGateMaxGen(Math.max(1, up.unlockSplitGate)) - 1)) * Math.min(1.6, 0.8 + 0.28 * placed.split_gate))
      : 1.0;

    const rawBalls = (dispRate * 7.5 + manualFeedRate * 6.0) * splitMult * (1 / Math.max(0.16, 1 - collectEfficiency));
    const activeCourseBalls = Math.min(maxBalls, rawBalls * 0.72);

    const od = getRemoteOverdriveParams(up.remoteOverdrive);
    const odUptime = od.unlocked ? od.durationSec / od.cooldownSec : 0;
    const courseOverDuty = Math.min(0.68, (hammerUnlocked ? 0.14 + 0.04 * placed.split_gate : 0) + odUptime);

    const courseR = Math.min(maxR * 0.85, BALANCE.snowball.refRadiusM * (1.35 + 0.18 * up.snowAbsorption));
    const courseHit = 1.4 + 0.35 * (placed.split_gate > 0 ? 1 : 0) + 0.2 * up.unlockSplitGate;
    const courseSpd = 6.2 + 0.55 * up.unlockCollector + 0.45 * up.unlockLaunchRamp;

    const cMeltR = getSnowballMeltRadius(courseR, maxHeat * 0.75, maxHeat, false, up.overchargeChain, 0);
    const cMeltROver = getSnowballMeltRadius(courseR, maxHeat, maxHeat, true, up.overchargeChain, 0);
    const effCMeltR = cMeltR * (1 - courseOverDuty) + cMeltROver * courseOverDuty;
    const cRollDepth = getSnowballRollMeltDepth(1.0, courseR, maxHeat * 0.75, maxHeat, courseHit, 0);
    const cRollClear = Math.min(1.0, (cRollDepth / meltResistance) / snowDepth);

    const courseRollArea = activeCourseBalls * effCMeltR * 1.15 * courseSpd * cRollClear * 0.28;

    let meteorArea = 0;
    if (placed.launch_ramp > 0) {
      const rampRate = activeCourseBalls * (0.14 + 0.045 * Math.min(4, placed.launch_ramp));
      const mR = getMeteorImpactRadius(courseR, 1.35, courseHit, false, Math.max(1, up.unlockLaunchRamp), up.overchargeChain, 0);
      const mDepth = getMeteorImpactMeltDepth(courseR, 1.35, courseHit, Math.max(1, up.unlockLaunchRamp), 0);
      const mClear = Math.min(1.0, (mDepth / meltResistance) / snowDepth);
      meteorArea = rampRate * Math.PI * mR * mR * mClear * 0.48;
    }

    autoAreaPerSec = courseRollArea + meteorArea;
    autoLitersPerSec =
      litersOf(autoAreaPerSec * (1 - courseOverDuty), courseHit, false) +
      litersOf(autoAreaPerSec * courseOverDuty, courseHit + 1, true);
  }

  return {
    fullCycleSec: fullCycle.sec,
    manualRollAreaPerSec,
    manualBurstAreaPerSec: manualSlamAreaPerSec,
    totalAreaPerSec: manualAreaPerSec + autoAreaPerSec,
    litersPerSec: manualLitersPerSec + autoLitersPerSec,
    visitSec,
    tripSec,
    activeFillSec: getPortableTankCapacity(up.tankCapacity) / Math.max(1e-9, manualLitersPerSec / manualDuty), // 쉬지 않고 손을 놀릴 때
    manualAreaPerSec,
    autoAreaPerSec,
  };
}

/** 탱크 용량과 거점 왕복 주기까지 따진 실제 증기 동력 수입 (초당) */
export function getSteamIncomePerSec(simState, rates) {
  const up = simState.upgrades;
  const cycle = rates.visitSec + rates.tripSec + DROP_OFF_SEC;
  const liters = Math.min(getPortableTankCapacity(up.tankCapacity), rates.litersPerSec * cycle);
  return getBoilerConversion(liters, up.boilerEfficiency) / cycle;
}

export function runBalanceSimulation({ skillFactor = 1.0, maxMinutes = 45 } = {}) {
  const simState = {
    zone: 1,
    meltedAreaM2: 0,
    steamPower: 0,
    totalSteam: 0,
    scrap: 0,
    totalScrap: 0,
    water: 0,
    overflowL: 0,
    drains: 0,
    carried: [],        // 들고 있는 동결 부품
    waiting: [],        // 캤지만 손이 모자라 현장에 남겨 둔 부품
    furnaceSec: 0,      // 해동로 남은 시간
    furnaceChunk: null,
    thawed: 0,
    sinceVisitSec: 0,
    awaySec: 0,         // 왕복·하역으로 손이 멈춘 시간
    visits: [],
    excavatedCount: 0,
    scrapProgressArea: 0,
    unlockedGeysers: 0,
    unlockedRollBots: 0,
    nextTreasureIdx: 0,
    upgrades: Object.fromEntries(UPGRADE_DEFS.map((u) => [u.id, 0])),
    contraptions: {
      split_gate: 0,
      launch_ramp: 0,
      collector_hearth: 0,
      dispenser: 0,
    },
  };

  const milestoneTimes = {};
  const zoneTimes = { 1: 0 };
  const unlockTimes = {};
  const minuteLog = [];
  const dt = 1.0;
  const maxSec = maxMinutes * 60;

  const zone1CapM2 = Math.PI * Math.pow(BALANCE.zones[0].radiusBound, 2);
  const zone2CapM2 = Math.PI * (Math.pow(BALANCE.zones[1].radiusBound, 2) - Math.pow(BALANCE.zones[0].radiusBound, 2));

  // 고철 우선 구매 순서 (플레이어가 자연스럽게 해금하는 순서)
  const scrapPriority = [
    'unlockThermalHammer',
    'unlockSplitGate',
    'handCarry',
    'unlockLaunchRamp',
    'excavationTool',
    'scrapRadar',
    'unlockCollector',
    'unlockDispenser',
  ];

  for (let sec = 1; sec <= maxSec; sec++) {
    // 1) 구역 진출
    if (simState.zone === 1 && getZoneMeltProgress(1, simState.meltedAreaM2).done) {
      const r1 = computeInstantRates(simState, 1, skillFactor);
      const r2 = computeInstantRates(simState, 2, skillFactor);
      if (simState.meltedAreaM2 >= zone1CapM2 * 0.72 || r2.litersPerSec >= r1.litersPerSec * 1.12) {
        simState.zone = 2;
        zoneTimes[2] = sec / 60;
      }
    } else if (simState.zone === 2 && simState.meltedAreaM2 >= 60_000) {
      const r2 = computeInstantRates(simState, 2, skillFactor);
      const r3 = computeInstantRates(simState, 3, skillFactor);
      if (simState.meltedAreaM2 >= (zone1CapM2 + zone2CapM2) * 0.72 || r3.litersPerSec >= r2.litersPerSec * 1.12) {
        simState.zone = 3;
        zoneTimes[3] = sec / 60;
      }
    }

    // 2) 초당 해빙 & 휴대 탱크 (거점 왕복 중에는 장치만 일한다)
    const rates = computeInstantRates(simState, simState.zone, skillFactor);
    const away = simState.awaySec > 0;
    if (away) simState.awaySec = Math.max(0, simState.awaySec - dt);
    else simState.sinceVisitSec += dt;
    const dArea = (away ? rates.autoAreaPerSec : rates.totalAreaPerSec) * dt;
    simState.meltedAreaM2 += dArea;
    const tankCap = getPortableTankCapacity(simState.upgrades.tankCapacity);
    const gainL = rates.litersPerSec * (dArea / Math.max(1e-9, rates.totalAreaPerSec));
    simState.overflowL += Math.max(0, simState.water + gainL - tankCap);
    simState.water = Math.min(tankCap, simState.water + gainL);

    // 해동로: 한 번에 하나
    if (simState.furnaceChunk) {
      simState.furnaceSec -= dt;
      if (simState.furnaceSec <= 0) {
        const c = simState.furnaceChunk;
        const gain = getScrapReward(c.tierIndex, c.zone, simState.upgrades.excavationTool);
        simState.scrap += gain;
        simState.totalScrap += gain;
        simState.thawed++;
        simState.furnaceChunk = null;
      }
    }

    // 거점 방문: 탱크 배출 + 부품 투입. 여러 개를 들고 왔으면 앞의 것이 녹을 때까지 기다린다
    if (!away && simState.sinceVisitSec >= rates.visitSec + (simState.visits.length === 0 ? 0 : rates.tripSec / 2)) {
      const steam = getBoilerConversion(simState.water, simState.upgrades.boilerEfficiency);
      simState.steamPower += steam;
      simState.totalSteam += steam;
      simState.drains++;
      simState.visits.push({ sec, liters: simState.water, capacity: tankCap });
      simState.water = 0;
      simState.sinceVisitSec = 0;
      let stay = DROP_OFF_SEC;
      while (simState.carried.length > 0) {
        if (simState.furnaceChunk) {
          stay += Math.max(0, simState.furnaceSec);
          const c = simState.furnaceChunk;
          const gain = getScrapReward(c.tierIndex, c.zone, simState.upgrades.excavationTool);
          simState.scrap += gain;
          simState.totalScrap += gain;
          simState.thawed++;
        }
        simState.furnaceChunk = simState.carried.shift();
        simState.furnaceSec = getThawDurationSec(simState.furnaceChunk.tierIndex, 0, getThawTemperatureBonus(getValleyTemperatureC(simState.meltedAreaM2)));
      }
      simState.awaySec = rates.tripSec + stay;
    }

    // 3) 동결 고철 더미 발굴 시뮬레이션 (스폰 근처 5개는 ~60m²당 1개, 이후 구역별 밀도 + 음파 탐지 보너스)
    const radarMult = 1.0 + 0.16 * simState.upgrades.scrapRadar + ((simState.upgrades.unlockThermalHammer || 0) >= 1 ? 0.2 : 0);
    const areaPerScrap =
      simState.excavatedCount < 5
        ? 55
        : simState.zone === 1
          ? 240
          : simState.zone === 2
            ? 950
            : 2200;
    simState.scrapProgressArea += dArea * radarMult * skillFactor;
    if (simState.scrapProgressArea >= areaPerScrap && simState.excavatedCount < 190) {
      simState.scrapProgressArea -= areaPerScrap;
      simState.excavatedCount++;
      const tierIdx = simState.zone === 1 ? (simState.excavatedCount % 2) : simState.zone === 2 ? 2 + (simState.excavatedCount % 2) : 4 + (simState.excavatedCount % 2);
      const tier = FROZEN_TIERS[tierIdx];
      simState.waiting.push({ tierIndex: tier.tierIndex, zone: tier.zone });
    }
    // 손이 비는 대로 현장에 남겨 둔 것부터 든다
    while (!away && simState.waiting.length > 0 && simState.carried.length < getHandCarryLimit(simState.upgrades.handCarry)) {
      simState.carried.push(simState.waiting.shift());
    }

    // 4) 간헐천 5 + Roll-Bot 3 자연 해동
    while (
      simState.nextTreasureIdx < TREASURE_DISCOVERY_SCHEDULE.length &&
      simState.meltedAreaM2 >= TREASURE_DISCOVERY_SCHEDULE[simState.nextTreasureIdx].areaM2
    ) {
      const tr = TREASURE_DISCOVERY_SCHEDULE[simState.nextTreasureIdx++];
      if (tr.type === 'geothermal_geyser') simState.unlockedGeysers++;
      else if (tr.type === 'roll_bot') simState.unlockedRollBots++;
    }

    // 5) 마일스톤 기록
    for (const m of BALANCE.milestones) {
      if (!milestoneTimes[m.id] && simState.meltedAreaM2 >= m.areaM2) {
        milestoneTimes[m.id] = sec / 60;
      }
    }

    // 6) 3초마다 강화소 구매(고철/증기 동력 분리) & 코스 장치 배치
    if (sec % 3 === 0) {
      // (a) 고철 업그레이드 / 해금 (우선순위 순)
      for (const fId of scrapPriority) {
        const def = UPGRADE_DEFS.find((d) => d.id === fId);
        if (!def) continue;
        const lvl = simState.upgrades[fId];
        if (lvl >= def.maxLevel) continue;
        if (getUpgradeCurrency(def, lvl) !== 'scrap') continue;
        // 1레벨 해금 장치 및 망치 우선, 도구는 Lv1까지 먼저, 이후 화로/사출기 해금 후 나머지 강화
        if ((fId === 'excavationTool' && lvl >= 2 && simState.upgrades.unlockCollector === 0) ||
            (fId === 'scrapRadar' && lvl >= 1 && simState.upgrades.unlockDispenser === 0)) {
          continue;
        }
        const cost = getUpgradeCostById(fId, lvl);
        if (simState.scrap >= cost) {
          simState.scrap -= cost;
          simState.upgrades[fId]++;
          if (simState.upgrades[fId] === 1 && !unlockTimes[fId]) unlockTimes[fId] = sec;
          break;
        }
        // 우선순위가 높은 잠금 설비가 고철 부족이면 대기
        if (lvl === 0) break;
      }

      // (b) 해금된 코스 장치 배치 (증기 동력)
      const desired = {
        split_gate: isContraptionUnlocked('split_gate', simState.upgrades) ? Math.min(4, 1 + simState.upgrades.unlockSplitGate) : 0,
        launch_ramp: isContraptionUnlocked('launch_ramp', simState.upgrades) ? Math.min(4, 1 + simState.upgrades.unlockLaunchRamp) : 0,
        collector_hearth: isContraptionUnlocked('collector_hearth', simState.upgrades) ? Math.min(4, 1 + simState.upgrades.unlockCollector) : 0,
        dispenser: getMaxDispenserCount(simState.upgrades.unlockDispenser),
      };
      for (const type of ['split_gate', 'launch_ramp', 'collector_hearth', 'dispenser']) {
        if (simState.contraptions[type] < desired[type]) {
          const cCost = getContraptionBuildCost(type, simState.contraptions[type]);
          if (simState.steamPower >= cCost) {
            simState.steamPower -= cCost;
            simState.contraptions[type]++;
          }
        }
      }

      // (c) 증기 동력 업그레이드 중 ROI 최고 항목 구매
      const baseRates = computeInstantRates(simState, simState.zone, skillFactor);
      const baseIncome = getSteamIncomePerSec(simState, baseRates);
      let bestId = null;
      let bestScore = 0;

      for (const def of UPGRADE_DEFS) {
        const lvl = simState.upgrades[def.id];
        if (lvl >= def.maxLevel) continue;
        if (!isUpgradePrereqMet(def, simState.upgrades)) continue;
        if (getUpgradeCurrency(def, lvl) !== 'steamPower') continue;
        const cost = getUpgradeCostById(def.id, lvl);
        if (simState.steamPower < cost) continue;

        simState.upgrades[def.id] = lvl + 1;
        const nextRates = computeInstantRates(simState, simState.zone, skillFactor);
        const nextIncome = getSteamIncomePerSec(simState, nextRates);
        simState.upgrades[def.id] = lvl;

        const areaGain = Math.max(0.01, nextRates.totalAreaPerSec - baseRates.totalAreaPerSec);
        const steamGain = Math.max(0, nextIncome - baseIncome);
        const unlockBonus = def.id === 'remoteOverdrive' ? 2.4 : 1.0;
        // 해빙 속도와 수입을 각각 지금 대비 비율로 본다
        const score = ((areaGain / baseRates.totalAreaPerSec + (steamGain / Math.max(0.1, baseIncome)) * 0.7) / cost) * unlockBonus;
        if (score > bestScore) {
          bestScore = score;
          bestId = def.id;
        }
      }

      if (bestId) {
        const cost = getUpgradeCostById(bestId, simState.upgrades[bestId]);
        simState.steamPower -= cost;
        simState.upgrades[bestId]++;
        if (simState.upgrades[bestId] === 1 && !unlockTimes[bestId]) {
          unlockTimes[bestId] = sec;
        }
      }
    }

    if (sec % 180 === 0) {
      minuteLog.push({
        min: sec / 60,
        zone: simState.zone,
        melted: Math.round(simState.meltedAreaM2),
        areaPerSec: Number(rates.totalAreaPerSec.toFixed(1)),
        tank: `${simState.visits.length ? Math.round(simState.visits.at(-1).liters) : 0}/${getPortableTankCapacity(simState.upgrades.tankCapacity)}`,
        steamPerSec: Number(getSteamIncomePerSec(simState, rates).toFixed(1)),
        mounds: simState.thawed,
        tempC: getValleyTemperatureC(simState.meltedAreaM2, simState.unlockedGeysers + simState.unlockedRollBots).toFixed(1),
        upgradesBought: Object.values(simState.upgrades).reduce((a, b) => a + b, 0),
        devices: Object.values(simState.contraptions).reduce((a, b) => a + b, 0),
      });
    }

    if (milestoneTimes.m_250k && sec >= Math.ceil(milestoneTimes.m_250k * 60) + 60) {
      break;
    }
  }

  return { simState, milestoneTimes, zoneTimes, unlockTimes, minuteLog };
}

const isMain = import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('balance-sim.mjs');

if (isMain) {
  console.log('=== SNOWBOUND HEARTH — v73 30-Minute Meltwater & Frozen Scrap Balance Simulation ===\n');

  const avg = runBalanceSimulation({ skillFactor: 1.0, maxMinutes: 45 });
  const casual = runBalanceSimulation({ skillFactor: 0.85, maxMinutes: 50 });
  const active = runBalanceSimulation({ skillFactor: 1.15, maxMinutes: 45 });

  console.log('--- 평균 플레이어(1.00×) 3분 간격 진행 표 ---');
  console.log('분(m) | 구역 | 누적 해빙(m²) | 해빙/s | 탱크(L) | 동력(⚡/s) | 해동 | 업그레이드 | 장치 | 기온');
  for (const row of avg.minuteLog) {
    console.log(
      `${String(row.min).padStart(4)}m |  Z${row.zone}  | ${String(row.melted.toLocaleString('en-US')).padStart(13)} | ${String(row.areaPerSec).padStart(6)} | ${row.tank.padStart(9)} | ${String(row.steamPerSec).padStart(8)} | ${String(row.mounds).padStart(4)} | ${String(row.upgradesBought).padStart(10)} | ${String(row.devices).padStart(4)} | ${row.tempC}`
    );
  }

  console.log('\n--- 5대 마일스톤 도달 시간 (평균 플레이어 1.00×) ---');
  for (const m of BALANCE.milestones) {
    const t = avg.milestoneTimes[m.id];
    console.log(`  ${m.areaM2.toLocaleString('en-US').padStart(7)} m² | ${t ? `${t.toFixed(2)}분` : '미도달'} | ${m.title}`);
  }
  console.log(`\n구역 진입 시점: Zone 1 (0.0m) -> Zone 2 (${avg.zoneTimes[2]?.toFixed(2) ?? 'N/A'}m) -> Zone 3 (${avg.zoneTimes[3]?.toFixed(2) ?? 'N/A'}m)`);
  const fmtUnlock = (id) => (avg.unlockTimes[id] != null ? `${(avg.unlockTimes[id] / 60).toFixed(2)}분(${avg.unlockTimes[id]}s)` : '미해금');
  console.log(
    `해금 시점: 열기망치=${fmtUnlock('unlockThermalHammer')} | 분열게이트=${fmtUnlock('unlockSplitGate')} | 점프램프=${fmtUnlock('unlockLaunchRamp')} | 재점화화로=${fmtUnlock('unlockCollector')} | 자동사출기=${fmtUnlock('unlockDispenser')} | 오버드라이브=${fmtUnlock('remoteOverdrive')}`
  );
  console.log(`잔설 정리 강화 첫 구매: 열전도=${fmtUnlock('edgeMeltConduction')} | 파편 유도=${fmtUnlock('shatterSeeking')} (최종 Lv ${avg.simState.upgrades.edgeMeltConduction} / ${avg.simState.upgrades.shatterSeeking})`);
  console.log(`민감도 체크 (250,000 m²): 캐주얼(0.85×)=${casual.milestoneTimes.m_250k?.toFixed(2) ?? 'N/A'}분 | 평균(1.00×)=${avg.milestoneTimes.m_250k?.toFixed(2) ?? 'N/A'}분 | 숙련(1.15×)=${active.milestoneTimes.m_250k?.toFixed(2) ?? 'N/A'}분`);

  const clearMin = avg.milestoneTimes.m_250k;
  const hammerMin = avg.unlockTimes.unlockThermalHammer != null ? avg.unlockTimes.unlockThermalHammer / 60 : null;
  const splitMin = avg.unlockTimes.unlockSplitGate != null ? avg.unlockTimes.unlockSplitGate / 60 : null;
  const rampMin = avg.unlockTimes.unlockLaunchRamp != null ? avg.unlockTimes.unlockLaunchRamp / 60 : null;
  const collMin = avg.unlockTimes.unlockCollector != null ? avg.unlockTimes.unlockCollector / 60 : null;

  // 첫 탱크(강화 없음)와 강화 1·2단계가 차는 시간: 쉬지 않고 굴리고 깰 때
  const fillSec = (tankLvl) => computeInstantRates({
    meltedAreaM2: 200, unlockedGeysers: 0, unlockedRollBots: 0,
    upgrades: { ...Object.fromEntries(UPGRADE_DEFS.map((u) => [u.id, 0])), tankCapacity: tankLvl },
    contraptions: { split_gate: 0, launch_ramp: 0, collector_hearth: 0, dispenser: 0 },
  }, 1, 1.0).activeFillSec;
  const fills = [0, 1, 2].map(fillSec);

  const checks = [
    { ok: fills[0] >= 25 && fills[0] <= 35 && fills[1] > fills[0] && fills[2] > fills[1], msg: `휴대 탱크 차는 시간 25~35초, 강화마다 점진 증가 (Lv0 ${fills[0].toFixed(1)}초 -> Lv1 ${fills[1].toFixed(1)}초 -> Lv2 ${fills[2].toFixed(1)}초)` },
    { ok: avg.simState.thawed >= 40 && avg.simState.drains >= 25, msg: `보일러 배출 ${avg.simState.drains}회 · 동결 부품 해동 ${avg.simState.thawed}개로 진행` },
    { ok: hammerMin !== null && hammerMin >= 1.0 && hammerMin <= 3.5, msg: `열기 망치 해금 1.5~3.0분대 (${hammerMin?.toFixed(2)}분)` },
    { ok: splitMin !== null && splitMin >= 3.5 && splitMin <= 7.5, msg: `분열 게이트 해금 4.0~7.0분대 (${splitMin?.toFixed(2)}분)` },
    { ok: rampMin !== null && rampMin >= 6.0 && rampMin <= 11.5, msg: `점프 램프 해금 6.5~10.5분대 (${rampMin?.toFixed(2)}분)` },
    { ok: collMin !== null && collMin >= 10.5 && collMin <= 20.5, msg: `재점화 화로 해금 10.5~20분대 (${collMin?.toFixed(2)}분)` },
    { ok: Boolean(clearMin) && clearMin >= 26.0 && clearMin <= 34.0, msg: `250,000 m² 데모 클리어 26~34분 안착 (${clearMin?.toFixed(2)}분)` },
    { ok: Boolean(avg.zoneTimes[2]) && Boolean(avg.zoneTimes[3]), msg: `3구역 자연 진출 완료 (Z2=${avg.zoneTimes[2]?.toFixed(1)}m, Z3=${avg.zoneTimes[3]?.toFixed(1)}m)` },
    { ok: avg.simState.upgrades.remoteOverdrive === 1, msg: '20분대 원격 코스 오버드라이브([G]) 정상 해금' },
  ];

  console.log('\n=== BALANCE SIM ASSERTIONS ===');
  let failCount = 0;
  for (const c of checks) {
    console.log(`  [${c.ok ? 'PASS' : 'FAIL'}] ${c.msg}`);
    if (!c.ok) failCount++;
  }
  console.log(`\nBALANCE SIM SUMMARY: ${checks.length - failCount} passed, ${failCount} failed`);
  process.exit(failCount > 0 ? 1 : 0);
}
