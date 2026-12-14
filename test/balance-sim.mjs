/**
 * SNOWBOUND HEARTH — v78 Ch.1 전체 성장 흐름 밸런스 시뮬레이션
 * 실행: node test/balance-sim.mjs
 *
 * 처음 눈을 굴릴 때부터 Ch.1 완주(정비 구역 8,000 m² + 소형 기계 6종 + 기계별 핵심 강화)까지를 1초 단위로 돌린다.
 * - 융해수 탱크 -> 보일러/중계 말뚝 정산 -> 증기 동력, 흙무덤 -> 운반 -> 1칸 해동로 -> 고철
 * - 1구역에서 캘 수 있는 흙무덤은 실제 배치 개수를 넘지 않는다.
 * - 성장·해빙·비용·기계 수치는 src/data/balance.js의 원본 수식 함수만 호출한다.
 * - 아래 대문자 상수는 게임 수치가 아니라 사람의 손놀림·동선에 대한 가정이다.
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
  getPermanentMeltMultiplier,
  getWalkSpeed,
  getSprintMultiplier,
  getSnowSpeedMultiplier,
  getSkiDashTrailParams,
  getOverchargeDurationSec,
  getOverchargeMeltMultiplier,
  getOverchargeWaterMultiplier,
  getMaxBallRadius,
  getRollPushSpeedFactor,
  getRollMomentumFactor,
  getRollMomentumRampSec,
  getSnowballRadiusDelta,
  getBallShatterHits,
  getBallSpawnIntervalSec,
  getOverpressureSpeedMult,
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
  getSnowballMeltRadius,
  getSnowballRollMeltDepth,
  getSnowballExplodeRadius,
  getSnowballExplodeMeltDepth,
  getSnowballSplitCount,
  getSplitChildRadius,
  shouldSnowballSplit,
  CH1_MACHINES,
  isMachineUnlocked,
  isUpgradeAvailable,
  getMachineCraftCost,
  getHeatStakeRadius,
  getHeatStakeMeltRate,
  getHeatStakeGroundSpeedMult,
  getSledCapacity,
  getSledPullSpeedMult,
  getSledSkidTrail,
  getPingerRadius,
  getPingerSpringSec,
  getPingerFractureHits,
  getPingerTierUpChance,
  getThawScrap,
  getSweeperRadius,
  getSweeperDust,
  getSweeperPulseThinDepth,
  getKickerArcPoint,
  getKickerImpactRadius,
  getKickerPreheatRatio,
  getKickerWaterRecovery,
  getKickerSplitCount,
  getKickerSplitRadius,
  getMeteorImpactMeltDepth,
  getRelayLinkRange,
  getRelayPressureMult,
  getRelayWarmLineSpeedMult,
  getScrapRequiredHits,
} from '../src/data/balance.js?v=78';
import { SCRAP_LAYOUT } from '../src/entities/scrapMounds.js?v=78';

// 지열 간헐천 5 + Thermal Roll-Bot 3 중 1·2구역 앞부분의 자연 해동 임계 해빙 면적
const TREASURE_DISCOVERY_SCHEDULE = [
  { areaM2: 1_100, type: 'geothermal_geyser', zone: 1 },
  { areaM2: 2_400, type: 'roll_bot', zone: 1 },
  { areaM2: 32_000, type: 'geothermal_geyser', zone: 2 },
];

const GROW_STEPS = 20;
const SLAM_CYCLE_BASE = 10.5;        // 망치 내려찍기 1주기 (초)
const SLAM_CYCLE_MIN = 6.8;
const PUNCH_HUMAN_MULT = 1.4;        // 쿨타임 대비 사람의 실제 연타 간격
const GRAB_SEC = 1.2;                // 화로 곁 불똥 눈덩이를 찾아 잡기까지
const FRONTIER_RATIO = 0.75;         // 실제로 눈이 남은 곳까지의 평균 거리 / 해빙 면적을 원으로 본 반지름
const STAKE_MOVE_VISITS = 2;         // 말뚝은 거점을 이만큼 오갈 때마다 새 자리로 옮긴다
const CORRIDOR_SHARE = 0.5;          // 말뚝 가운데 거점 길목에 박아 두는 비율 (나머지는 작업 구역)
const DIG_HIT_SEC = 0.6;             // 발굴 한 번 치는 시간 (조준 포함)
const PINGER_FIND_BONUS = 0.5;       // 탐지 핀이 주변을 다 훑을 때 흙무덤을 더 빨리 찾는 비율
const SPLIT_REUSE_RATIO = 0.3;       // 압력 폭발로 갈라진 새끼 눈덩이를 이어서 굴리면 화로까지 안 돌아간다
const SHATTER_FRESH_SNOW_RATIO = 0.8; // 파편이 떨어진 곳 중 아직 눈이 남아 있던 비율
const EDGE_MELT_SHARE = 0.36;        // v72: 열전도가 최대로 닿을 때 손으로 녹인 면적 대비 추가 해빙 (실제 게임 로직을 봇으로 돌려 잰 값)
const EDGE_MELT_EXPONENT = 3;
const BARE_ROLL_MULT = 3.0;          // v73: 맨손 굴리기 해빙 폭 보정 (실제 게임 로직을 봇으로 돌려 잰 값: 초당 약 3 m²)
const SEEK_RATIO = 1.6;              // 흙무덤을 골라 다니면 무작위로 녹일 때보다 이만큼 자주 만난다 (망치·탐지 핀 보너스는 따로)
const PILE_LIMIT = 3;                // 해동로 옆에 이보다 많이 쌓이면 그때만 기다렸다가 이어 넣는다
const NEAR_MOUNDS = 5;               // 거점 둘레에 보장된 흙무덤 수와 하나당 해빙 면적
const NEAR_MOUND_AREA = 55;
const WORK_RADIUS_M = 16;            // 한자리에서 일하는 범위 (수거기가 이만큼 덮으면 모든 발굴에 보너스)
const PULSE_THIN_SHARE = 0.15;       // 손으로 녹인 자리 둘레에 남은 얇은 눈의 비율 (1 m 두께까지 털 때)
const KICK_USE_RATIO = 0.6;          // 굴린 눈덩이를 발판으로 보내는 비율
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

function getFrontierM(simState) {
  return Math.sqrt(Math.max(0, simState.meltedAreaM2) / Math.PI) * FRONTIER_RATIO;
}

/** 배관이 거점부터 작업 구역까지를 덮는 비율 */
function getRelayCover(simState) {
  const reachM = simState.machines.relay_valve * getRelayLinkRange(simState.upgrades.relay_range);
  return Math.min(1, reachM / Math.max(1, getFrontierM(simState)));
}

/** 거점과 작업 구역 사이를 걷는 속도. 방열 배관이 깔린 구간과 길목 말뚝의 지열 바닥 구간만큼 빨라진다 */
function getTravelSpeed(simState, walkSpd, fieldSpd) {
  const up = simState.upgrades;
  const pipe = up.relay_warmLine >= 1 ? getRelayCover(simState) : 0;
  const warmM = up.heatStake_warmGround >= 1 ? simState.machines.heat_stake * CORRIDOR_SHARE * 2 * getHeatStakeRadius(up.heatStake_radius) : 0;
  const warm = Math.min(1 - pipe, warmM / Math.max(1, getFrontierM(simState)));
  const pipeSpd = Math.max(fieldSpd, walkSpd * getRelayWarmLineSpeedMult(up.relay_warmLine));
  const warmSpd = Math.max(fieldSpd, walkSpd * getHeatStakeGroundSpeedMult(up.heatStake_warmGround));
  return 1 / (pipe / pipeSpd + warm / warmSpd + (1 - pipe - warm) / fieldSpd);
}

/** 투석 발판 한 번에 녹는 면적: 갈래마다 착탄 원 하나 */
function getKickAreaM2(up, radius, heatRatio, snowDepth, meltResistance) {
  const count = getKickerSplitCount(up.kicker_splitter);
  const r = getKickerSplitRadius(radius, count);
  let airSec = 0;
  while (getKickerArcPoint(up.kicker_tension, airSec).height > r) airSec += 0.05;
  const clear = Math.min(1, getMeteorImpactMeltDepth(r, airSec, 0, 1, 0) / (meltResistance * snowDepth));
  const heat = Math.min(1, heatRatio + getKickerPreheatRatio(up.kicker_preheat));
  return count * Math.PI * Math.pow(getKickerImpactRadius(r, airSec, up.kicker_tension), 2) * clear * SHATTER_FRESH_SNOW_RATIO * (0.8 + 0.2 * heat);
}

/** 한 번에 나를 수 있는 동결 부품 수 (손 + 썰매) */
function getHaulLimit(simState) {
  const up = simState.upgrades;
  return getHandCarryLimit(up.handCarryLimit) + (simState.machines.hand_sled > 0 ? getSledCapacity(up.sled_capacity) : 0);
}

/** v68: 화로에서 새 불똥을 가져와 눈이 남은 곳까지 밀고 가는 시간 */
function getSupplySec(simState, moveSpd) {
  const tripM = getFrontierM(simState);
  const lvl = simState.upgrades.maxBallSize;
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
    const spd = moveSpd * getRollPushSpeedFactor(r, up.maxBallSize, 1);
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
function getShatterAreaM2({ radius, heatRatio, blastLevel, hammerLevel, seekLevel, meltResistance, snowDepth }) {
  const depth = getShatterMeltDepth(radius, heatRatio, blastLevel, 0);
  const clear = Math.min(1, depth / meltResistance / snowDepth);
  const count = getShatterFragmentCount(radius, blastLevel);
  const seekRatio = getShatterSeekRatio(seekLevel);
  const fragArea =
    count * Math.PI * Math.pow(getShatterFragmentMeltRadius(radius, blastLevel), 2) *
    (1 - seekRatio + seekRatio * Math.pow(getShatterSeekMeltBonus(seekLevel), 2));
  const fresh = SHATTER_FRESH_SNOW_RATIO + (1 - SHATTER_FRESH_SNOW_RATIO) * seekRatio * seekRatio;
  const fieldArea = Math.PI * Math.pow(getShatterFragmentRange(radius, blastLevel, hammerLevel), 2);
  const covered = fieldArea * (1 - Math.exp(-fragArea / fieldArea));
  return (covered + Math.PI * Math.pow(getShatterCoreMeltRadius(radius, blastLevel, hammerLevel), 2)) * clear * fresh;
}

export function computeInstantRates(simState, zoneId, skillFactor) {
  const up = simState.upgrades;
  const zDef = getZoneDef(zoneId);
  const { snowDepth, meltResistance } = zDef;
  const geysers = simState.unlockedGeysers;
  const bots = simState.unlockedRollBots;
  const hammerUnlocked = (up.unlockThermalHammer || 0) >= 1;

  const maxR = getMaxBallRadius(up.maxBallSize);
  const maxHeat = getSnowballMaxHeat(up.coreHeat);
  const avgHeatRatio = Math.min(1.0, (hammerUnlocked ? 0.52 : 0.35) + 0.04 * up.coreHeat + 0.05 * geysers);

  const walkSpd = getWalkSpeed(up.sprintBoots);
  const snowMult = getSnowSpeedMultiplier(snowDepth, up.sprintBoots);
  const dashBoost = up.skiDash >= 1 ? 0.55 + 0.45 * getSprintMultiplier(up.skiDash) : 1.12;
  const effMoveSpd = walkSpd * snowMult * dashBoost;

  const travelSpd = getTravelSpeed(simState, walkSpd, effMoveSpd);
  const barePenalty = hammerUnlocked ? 1.0 : 0.78;
  const manualDuty = Math.min(0.88, 0.68 * skillFactor * barePenalty);

  // v66: 망치가 있으면 내려찍기 주기에 맞춰 끊고, 맨손이면 최대치까지 키워 파쇄한다
  const slamCycleSec = hammerUnlocked ? Math.max(SLAM_CYCLE_MIN, SLAM_CYCLE_BASE - 0.35 * up.snowAbsorption - 0.16 * up.hammerForce) : Infinity;
  const fullCycle = integrateRollCycle({ up, moveSpd: effMoveSpd, snowDepth, maxR });
  const cycle = hammerUnlocked ? integrateRollCycle({ up, moveSpd: effMoveSpd, snowDepth, maxR, maxSec: slamCycleSec }) : fullCycle;
  // v78: 배출대가 열탄을 다시 달구는 시간보다 빨리 깨뜨리면 그만큼 기다린다
  const spawnSec = getBallSpawnIntervalSec(up.ballSpawnSpeed);
  const punchSec = getBallShatterHits(up.maxBallSize, hammerUnlocked) * (hammerUnlocked ? BALANCE.shatter.hammerCooldownSec : BALANCE.shatter.punchCooldownSec) * PUNCH_HUMAN_MULT;
  const useSec = hammerUnlocked ? slamCycleSec : fullCycle.sec + punchSec;
  const supplySec = Math.max(getSupplySec(simState, travelSpd), spawnSec - useSec);
  const avgManualR = cycle.avgR;
  const avgManualHit = hammerUnlocked ? 1.1 + 0.14 * up.hammerForce : 0;
  const overDur = getOverchargeDurationSec(up.overchargeChain);
  const manualOverDuty = hammerUnlocked
    ? Math.min(0.62, overDur / 11.5)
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
    const slamR = getSnowballExplodeRadius(cycle.endR, maxHeat * avgHeatRatio, maxHeat, avgManualHit, false, up.pressureBlast, up.overchargeChain, 0, up.hammerForce);
    const slamDepth = getSnowballExplodeMeltDepth(cycle.endR, maxHeat * avgHeatRatio, maxHeat, avgManualHit, up.pressureBlast, 0);
    const slamClearFrac = Math.min(1.0, (slamDepth / meltResistance) / snowDepth);
    const splitKids = shouldSnowballSplit(cycle.endR, 0) ? getSnowballSplitCount(cycle.endR, maxHeat * avgHeatRatio, maxHeat, up.pressureBlast) : 0;
    const kidExtraArea = splitKids * Math.PI * Math.pow(getSplitChildRadius(cycle.endR) * 1.35, 2) * Math.min(1.0, 2.2 / (meltResistance * snowDepth));
    const slamSupplySec = supplySec * (splitKids > 0 ? SPLIT_REUSE_RATIO : 1);
    rollShare = slamCycleSec / (slamCycleSec + slamSupplySec);
    manualSlamAreaPerSec = ((Math.PI * slamR * slamR * slamClearFrac * 0.72 + kidExtraArea * 0.65) / (slamCycleSec + slamSupplySec)) * manualDuty;
  }

  // 최대치 파쇄: 맨손은 매 주기, 망치는 내려찍기보다 나을 때만 선택
  const shatterCycleSec = fullCycle.sec + punchSec + supplySec;
  const shatterAreaPerSec =
    (getShatterAreaM2({ radius: maxR, heatRatio: 1, blastLevel: up.pressureBlast, hammerLevel: up.hammerForce, seekLevel: up.shatterSeeking, meltResistance, snowDepth }) / shatterCycleSec) * manualDuty;
  manualSlamAreaPerSec = Math.max(manualSlamAreaPerSec, shatterAreaPerSec);

  const manualRollAreaPerSec = fullRollAreaPerSec * rollShare;
  const skiTrail = getSkiDashTrailParams(up.skiDash);
  const skiAreaPerSec = skiTrail.enabled
    ? skiTrail.radius * 1.5 * effMoveSpd * 0.35 * Math.min(1.0, skiTrail.meltDepth / (meltResistance * snowDepth)) * manualDuty
    : 0;

  const manualAreaPerSec = (manualRollAreaPerSec + manualSlamAreaPerSec + skiAreaPerSec) * (1 + getEdgeMeltShare(up.edgeMeltConduction, snowDepth));
  const litersOf = (area, hit, over) =>
    getMeltwaterGain(area, getWaterYieldFactor(zoneId, hit, getOverchargeWaterMultiplier(over, up.overchargeChain)));
  const manualLitersPerSec =
    litersOf(manualAreaPerSec * (1 - manualOverDuty), avgManualHit, false) +
    litersOf(manualAreaPerSec * manualOverDuty, avgManualHit + 1, true);

  // v73: 거점에 들르는 주기. 화로 불똥을 가지러 가는 길에 탱크를 비운다
  const visitSec = useSec + supplySec;
  const frontierM = getFrontierM(simState);

  // ── v75 소형 기계 ──
  const { machines } = simState;
  // 열기 말뚝: 옮겨 박기 전까지 둘레를 녹인다 (융해수는 남기지 않는다)
  const stakeR = getHeatStakeRadius(up.heatStake_radius);
  const stakeSec = visitSec * STAKE_MOVE_VISITS;
  const stakeClear = Math.min(1, (getHeatStakeMeltRate(up.heatStake_speed) * stakeSec) / (meltResistance * snowDepth));
  const stakeAreaPerSec = (machines.heat_stake * (1 - CORRIDOR_SHARE) * Math.PI * stakeR * stakeR * stakeClear) / stakeSec;
  // 화물 썰매: 짐을 실은 만큼 거점 길이 느려지고, 예열 스키드가 끌고 간 길을 녹인다
  let haulSec = 0;
  let skidAreaPerSec = 0;
  if (machines.hand_sled > 0) {
    const load = Math.max(0, simState.carried.length - getHandCarryLimit(up.handCarryLimit)); // 손에 드는 만큼은 썰매에 싣지 않는다
    haulSec = load > 0 ? (frontierM / travelSpd) * Math.max(0, 1 / getSledPullSpeedMult(load, up.sled_runners) - 1) : 0;
    const skid = getSledSkidTrail(up.sled_heatedSkids);
    if (skid.enabled) skidAreaPerSec = (skid.widthM * frontierM * Math.min(1, skid.meltDepth / (meltResistance * snowDepth))) / visitSec;
  }
  // 고철 수거기: 일하는 자리 둘레의 얇은 눈을 충격파로 턴다 (고철 쪽 효과는 발굴에서 계산)
  const sweepCover = machines.scrap_sweeper > 0 ? Math.min(1, getSweeperRadius(up.sweeper_radius) / WORK_RADIUS_M) : 0;
  const pulseAreaPerSec = manualAreaPerSec * PULSE_THIN_SHARE * sweepCover * Math.min(1, getSweeperPulseThinDepth(up.sweeper_pulse) / snowDepth);
  // 투석 발판
  const kickAreaPerSec = machines.spring_kicker > 0
    ? (getKickAreaM2(up, cycle.endR, avgHeatRatio, snowDepth, meltResistance) * KICK_USE_RATIO * manualDuty) / visitSec
    : 0;
  const machineAreaPerSec = stakeAreaPerSec + skidAreaPerSec + pulseAreaPerSec + kickAreaPerSec;
  const machineLitersPerSec =
    litersOf(skidAreaPerSec + pulseAreaPerSec, 0, false) +
    litersOf(kickAreaPerSec, 0, false) * getKickerWaterRecovery(up.kicker_preheat).yieldMult;

  return {
    fullCycleSec: fullCycle.sec,
    manualRollAreaPerSec,
    manualBurstAreaPerSec: manualSlamAreaPerSec,
    totalAreaPerSec: manualAreaPerSec + machineAreaPerSec,
    litersPerSec: manualLitersPerSec + machineLitersPerSec,
    visitSec,
    haulSec,
    sweepCover,
    activeFillSec: getPortableTankCapacity(up.tankCapacity) / Math.max(1e-9, manualLitersPerSec / manualDuty), // 쉬지 않고 손을 놀릴 때
    manualAreaPerSec,
    autoAreaPerSec: stakeAreaPerSec,
  };
}

/** 과압 없이 한 번 오가는 동안 담을 수 있는 물. 배관이 닿는 만큼은 들판에서 한 번 더 비운다 */
function getTripCapacityL(simState) {
  return getPortableTankCapacity(simState.upgrades.tankCapacity) * (1 + getRelayCover(simState));
}

/** v78: 100%까지는 제 속도로, 130%까지는 과압 감속만큼 느리게 차고, 그 뒤로는 멈춘다 */
function fillTank(simState, litersPerSec, sec, water = 0) {
  const cap = getTripCapacityL(simState);
  const limit = cap * BALANCE.water.overpressureRatio;
  const calmSec = Math.min(sec, Math.max(0, cap - water) / Math.max(1e-9, litersPerSec));
  const calm = water + litersPerSec * calmSec;
  return Math.min(limit, calm + litersPerSec * getOverpressureSpeedMult(true) * (sec - calmSec));
}

/** 한 번 오간 물의 증기 동력. 중계 말뚝으로 비운 몫에는 가압 보너스가 붙는다 */
function settleTrip(simState, liters) {
  const share = getRelayCover(simState);
  return getBoilerConversion(liters, simState.upgrades.boilerEfficiency) * (1 + share * (getRelayPressureMult(simState.upgrades.relay_pressure) - 1));
}

/** 탱크 용량과 거점 왕복 주기까지 따진 실제 증기 동력 수입 (초당) */
export function getSteamIncomePerSec(simState, rates) {
  const cycle = rates.visitSec + rates.haulSec + DROP_OFF_SEC;
  return settleTrip(simState, fillTank(simState, rates.litersPerSec, cycle)) / cycle;
}

const MACHINE_IDS = CH1_MACHINES.map((m) => m.id);
const newMachines = () => Object.fromEntries(MACHINE_IDS.map((id) => [id, 0]));

/** Ch.1 완주에 필요한 기계별 핵심 강화 (각 1단계) */
const CORE_UPGRADES = ['heatStake_warmGround', 'sled_capacity', 'pinger_fracture', 'sweeper_pulse', 'kicker_splitter', 'relay_warmLine'];

/** 구역 안 흙무덤 수와, 하나를 만날 때까지 녹이는 면적 */
function getMoundSupply(zoneId) {
  const { innerRadiusM, radiusBound } = BALANCE.zones[zoneId - 1];
  const count = SCRAP_LAYOUT.filter((m) => m.zone === zoneId).length;
  return { count, areaPerMound: (Math.PI * (radiusBound ** 2 - innerRadiusM ** 2)) / count / SEEK_RATIO };
}
const MOUND_SUPPLY = { 1: getMoundSupply(1), 2: getMoundSupply(2) };

/** 해동로에서 다 녹은 덩어리를 고철로 받는다 */
function finishThaw(simState) {
  const c = simState.furnaceChunk;
  const gain = getThawScrap(c.tierIndex, c.zone, simState.upgrades.excavationTool, c.swept, simState.upgrades.sweeper_compress);
  simState.scrap += gain;
  simState.totalScrap += gain;
  simState.thawed++;
  simState.furnaceChunk = null;
}

export function runBalanceSimulation({ skillFactor = 1.0, maxMinutes = 30, useMachines = true } = {}) {
  const simState = {
    zone: 1,
    meltedAreaM2: 0,
    steamPower: 0,
    totalSteam: 0,
    scrap: 0,
    totalScrap: 0,
    water: 0,
    drains: 0,
    carried: [],        // 들고 있는 동결 부품
    waiting: [],        // 캤지만 손이 모자라 현장에 남겨 둔 부품
    pile: [],           // 해동로 옆에 내려놓은 부품
    furnaceSec: 0,      // 해동로 남은 시간
    furnaceChunk: null,
    thawed: 0,
    sinceVisitSec: 0,
    awaySec: 0,         // 왕복·하역으로 손이 멈춘 시간
    visits: [],
    excavatedCount: 0,
    dug: { 1: 0, 2: 0 },
    scrapProgressArea: 0,
    unlockedGeysers: 0,
    unlockedRollBots: 0,
    nextTreasureIdx: 0,
    upgrades: Object.fromEntries(UPGRADE_DEFS.map((u) => [u.id, 0])),
    machines: newMachines(),
    zone1DoneMin: null,
    completeMin: null,  // Ch.1 완주
    scrapAtZone1Done: 0,
    buySecs: [],        // 강화·제작을 산 시각
  };

  const milestoneTimes = {};
  const zoneTimes = { 1: 0 };
  const unlockTimes = {};
  const minuteLog = [];
  const dt = 1.0;
  const maxSec = maxMinutes * 60;

  const zone1CapM2 = Math.PI * Math.pow(BALANCE.zones[0].radiusBound, 2);

  // 고철 우선 구매 순서 (플레이어가 자연스럽게 해금하는 순서)
  const scrapPriority = [
    'unlockThermalHammer', 'unlockHeatStake', 'handCarryLimit', 'unlockHandSled', 'excavationTool',
    'unlockPinger', 'unlockSweeper', 'unlockKicker', 'unlockRelay',
    'heatStake_warmGround', 'sled_capacity', 'pinger_fracture', 'kicker_splitter', 'relay_warmLine', 'sweeper_compress',
  ].map((id) => UPGRADE_DEFS.find((u) => u.id === id)).filter((u) => useMachines || u.station !== 'workshop');
  const hasAllMachines = () => MACHINE_IDS.every((id) => simState.machines[id] > 0);
  const coreDone = () => CORE_UPGRADES.every((id) => simState.upgrades[id] >= 1);
  const onBuy = (id, sec) => {
    simState.buySecs.push(sec);
    unlockTimes[id] ??= sec;
  };

  for (let sec = 1; sec <= maxSec; sec++) {
    if (simState.zone1DoneMin === null && getZoneMeltProgress(1, simState.meltedAreaM2).done) {
      simState.zone1DoneMin = sec / 60;
      simState.scrapAtZone1Done = simState.totalScrap;
    }
    if (simState.completeMin === null && simState.zone1DoneMin !== null && hasAllMachines() && coreDone()) {
      simState.completeMin = sec / 60;
      simState.dugAtComplete = simState.dug[1];
    }
    // 1) 구역 진출
    if (simState.zone === 1 && getZoneMeltProgress(1, simState.meltedAreaM2).done) {
      const r1 = computeInstantRates(simState, 1, skillFactor);
      const r2 = computeInstantRates(simState, 2, skillFactor);
      if (simState.meltedAreaM2 >= zone1CapM2 * 0.72 || r2.litersPerSec >= r1.litersPerSec * 1.12) {
        simState.zone = 2;
        zoneTimes[2] = sec / 60;
      }
    }

    // 2) 초당 해빙 & 휴대 탱크 (거점에 들른 동안에는 말뚝만 일한다)
    const rates = computeInstantRates(simState, simState.zone, skillFactor);
    const away = simState.awaySec > 0;
    if (away) simState.awaySec = Math.max(0, simState.awaySec - dt);
    else simState.sinceVisitSec += dt;
    // 과압이면 느려지고, 130%에 닿으면 배출할 때까지 손으로는 더 녹이지 못한다
    const tankCap = getTripCapacityL(simState);
    const water = away ? simState.water : fillTank(simState, rates.litersPerSec, dt, simState.water);
    const work = rates.litersPerSec > 0 ? (water - simState.water) / (rates.litersPerSec * dt) : 0;
    const dArea = (rates.autoAreaPerSec + (rates.totalAreaPerSec - rates.autoAreaPerSec) * (away ? 0 : work)) * dt;
    simState.meltedAreaM2 += dArea;
    simState.water = water;

    // 해동로: 한 번에 하나
    if (simState.furnaceChunk) {
      simState.furnaceSec -= dt;
      if (simState.furnaceSec <= 0) {
        finishThaw(simState);
      }
    }

    // 거점 방문: 탱크 배출 + 부품 투입. 여러 개를 들고 왔으면 해동로 옆에 내려놓고 들를 때마다 하나씩 넣는다
    if (!away && simState.sinceVisitSec >= rates.visitSec) {
      const steam = settleTrip(simState, simState.water);
      simState.steamPower += steam;
      simState.totalSteam += steam;
      simState.drains++;
      simState.visits.push({ sec, liters: simState.water, capacity: tankCap });
      simState.water = 0;
      simState.sinceVisitSec = 0;
      let stay = DROP_OFF_SEC;
      simState.pile.push(...simState.carried.splice(0));
      while (simState.pile.length > 0 && (!simState.furnaceChunk || simState.pile.length > PILE_LIMIT)) {
        if (simState.furnaceChunk) {
          stay += Math.max(0, simState.furnaceSec);
          finishThaw(simState);
        }
        simState.furnaceChunk = simState.pile.shift();
        simState.furnaceSec = getThawDurationSec(simState.furnaceChunk.tierIndex, simState.upgrades.furnaceSpeed, getThawTemperatureBonus(getValleyTemperatureC(simState.meltedAreaM2)));
      }
      simState.awaySec = rates.haulSec + stay;
    }

    // 3) 동결 고철 더미 발굴 시뮬레이션 (스폰 근처 5개는 ~60m²당 1개, 이후 구역별 밀도 + 음파 탐지 보너스)
    const pingCover = simState.machines.clockwork_pinger > 0
      ? Math.min(1, (getPingerRadius(simState.upgrades.pinger_radius) / 40) * (getPingerSpringSec(simState.upgrades.pinger_spring) / 60) * simState.machines.clockwork_pinger)
      : 0;
    const radarMult = 1.0 + ((simState.upgrades.unlockThermalHammer || 0) >= 1 ? 0.2 : 0) + PINGER_FIND_BONUS * pingCover;
    const supply = MOUND_SUPPLY[simState.zone];
    const areaPerScrap = simState.excavatedCount < NEAR_MOUNDS ? NEAR_MOUND_AREA : supply.areaPerMound;
    simState.scrapProgressArea += dArea * radarMult;
    if (simState.scrapProgressArea >= areaPerScrap && simState.dug[simState.zone] < supply.count) {
      simState.scrapProgressArea -= areaPerScrap;
      simState.excavatedCount++;
      simState.dug[simState.zone]++;
      const tierIdx = (simState.zone - 1) * 2 + (simState.excavatedCount % 2);
      const lucky = (simState.excavatedCount * 0.618) % 1 < pingCover * getPingerTierUpChance(simState.upgrades.pinger_fracture);
      const tier = FROZEN_TIERS[Math.min(FROZEN_TIERS.length - 1, tierIdx + (lucky ? 1 : 0))];
      const fracture = pingCover > 0 ? getPingerFractureHits(simState.upgrades.pinger_fracture) : 0;
      simState.awaySec += DIG_HIT_SEC * getScrapRequiredHits(FROZEN_TIERS[tierIdx].baseHits, simState.upgrades.excavationTool, fracture);
      const swept = (simState.excavatedCount * 0.382) % 1 < rates.sweepCover;
      if (swept) {
        const dust = getSweeperDust(tier.tierIndex, tier.zone, simState.upgrades.excavationTool, simState.upgrades.sweeper_compress);
        simState.scrap += dust;
        simState.totalScrap += dust;
      }
      simState.waiting.push({ tierIndex: tier.tierIndex, zone: tier.zone, swept });
    }
    // 손이 비는 대로 현장에 남겨 둔 것부터 든다
    while (!away && simState.waiting.length > 0 && simState.carried.length < getHaulLimit(simState)) {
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

    // 6) 3초마다 작업대 구매(고철/증기 동력 분리) & 소형 기계 제작
    if (sec % 3 === 0) {
      // (a) 고철 업그레이드 / 해금 (우선순위 순)
      for (const def of scrapPriority) {
        const lvl = simState.upgrades[def.id];
        if (lvl >= def.maxLevel || getUpgradeCurrency(def, lvl) !== 'scrap' || !isUpgradePrereqMet(def, simState.upgrades)) continue;
        // 기계 6종과 핵심 강화를 먼저 갖추고, 두 번째 단계부터는 그 뒤에 이어 간다
        if (lvl >= 1 && useMachines && !(hasAllMachines() && coreDone())) continue;
        const cost = getUpgradeCostById(def.id, lvl);
        if (simState.scrap >= cost) {
          simState.scrap -= cost;
          simState.upgrades[def.id]++;
          onBuy(def.id, sec);
        }
        break; // 모자라면 모일 때까지 기다린다
      }

      // (b) 소형 기계 제작 (고철). 첫 대는 바로, 중계 말뚝은 작업 구역에 닿을 만큼, 나머지 여벌은 완주 뒤에
      for (const id of MACHINE_IDS) {
        if (!useMachines || !isMachineUnlocked(id, simState.upgrades)) continue;
        const owned = simState.machines[id];
        const wanted = owned === 0 || (id === 'relay_valve' && getRelayCover(simState) < 1) || (hasAllMachines() && coreDone());
        const cost = getMachineCraftCost(id, owned);
        if (!wanted || owned >= BALANCE.machines[id].maxOwned || simState.scrap < cost) continue;
        simState.scrap -= cost;
        simState.machines[id]++;
        onBuy(`craft_${id}`, sec);
      }

      // (c) 증기 동력 업그레이드 중 ROI 최고 항목 구매
      const baseRates = computeInstantRates(simState, simState.zone, skillFactor);
      const baseIncome = getSteamIncomePerSec(simState, baseRates);
      let bestId = null;
      let bestScore = 0;

      for (const def of UPGRADE_DEFS) {
        const lvl = simState.upgrades[def.id];
        if (lvl >= def.maxLevel) continue;
        if (!isUpgradeAvailable(def) || !isUpgradePrereqMet(def, simState.upgrades)) continue;
        if (getUpgradeCurrency(def, lvl) !== 'steamPower') continue;
        const cost = getUpgradeCostById(def.id, lvl);
        if (simState.steamPower < cost) continue;

        simState.upgrades[def.id] = lvl + 1;
        const nextRates = computeInstantRates(simState, simState.zone, skillFactor);
        const nextIncome = getSteamIncomePerSec(simState, nextRates);
        simState.upgrades[def.id] = lvl;

        const areaGain = Math.max(0.01, nextRates.totalAreaPerSec - baseRates.totalAreaPerSec);
        const steamGain = Math.max(0, nextIncome - baseIncome);
        // 해빙 속도와 수입을 각각 지금 대비 비율로 본다
        const score = useMachines && lvl === 0 && CORE_UPGRADES.includes(def.id) ? Infinity : ((areaGain / baseRates.totalAreaPerSec + (steamGain / Math.max(0.1, baseIncome)) * 0.7) / cost);
        if (score > bestScore) {
          bestScore = score;
          bestId = def.id;
        }
      }

      if (bestId) {
        const cost = getUpgradeCostById(bestId, simState.upgrades[bestId]);
        simState.steamPower -= cost;
        simState.upgrades[bestId]++;
        onBuy(bestId, sec);
      }
    }

    if (sec % 180 === 0) {
      minuteLog.push({
        min: sec / 60,
        zone: simState.zone,
        melted: Math.round(simState.meltedAreaM2),
        areaPerSec: Number(rates.totalAreaPerSec.toFixed(1)),
        tank: `${simState.visits.length ? Math.round(simState.visits.at(-1).liters) : 0}/${Math.round(getTripCapacityL(simState))}`,
        steamPerSec: Number(getSteamIncomePerSec(simState, rates).toFixed(1)),
        mounds: simState.thawed,
        tempC: getValleyTemperatureC(simState.meltedAreaM2, simState.unlockedGeysers + simState.unlockedRollBots).toFixed(1),
        upgradesBought: Object.values(simState.upgrades).reduce((a, b) => a + b, 0),
        devices: Object.values(simState.machines).reduce((a, b) => a + b, 0),
      });
    }
  }

  return { simState, milestoneTimes, zoneTimes, unlockTimes, minuteLog };
}

const isMain = import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('balance-sim.mjs');

if (isMain) {
  console.log('=== SNOWBOUND HEARTH — v78 Ch.1 Full Growth Balance Simulation ===\n');

  const avg = runBalanceSimulation();
  const casual = runBalanceSimulation({ skillFactor: 0.85 });
  const active = runBalanceSimulation({ skillFactor: 1.15 });
  const bare = runBalanceSimulation({ useMachines: false });

  console.log('--- 평균 플레이어(1.00×) 3분 간격 진행 표 (탱크는 한 번 오가며 정산한 물 / 한도) ---');
  console.log('분(m) | 구역 | 누적 해빙(m²) | 해빙/s | 탱크(L) | 동력(⚡/s) | 해동 | 업그레이드 | 기계 | 기온');
  for (const row of avg.minuteLog) {
    console.log(
      `${String(row.min).padStart(4)}m |  Z${row.zone}  | ${String(row.melted.toLocaleString('en-US')).padStart(13)} | ${String(row.areaPerSec).padStart(6)} | ${row.tank.padStart(9)} | ${String(row.steamPerSec).padStart(8)} | ${String(row.mounds).padStart(4)} | ${String(row.upgradesBought).padStart(10)} | ${String(row.devices).padStart(4)} | ${row.tempC}`
    );
  }

  const fmtMin = (v) => (v == null ? '미도달' : `${v.toFixed(2)}분`);
  const within = (v, lo, hi) => v != null && v >= lo && v <= hi;
  const minOf = (run, id) => (run.unlockTimes[id] != null ? run.unlockTimes[id] / 60 : null);
  const craftMins = (run) => MACHINE_IDS.map((id) => minOf(run, `craft_${id}`));
  const goalMin = (run) => run.simState.zone1DoneMin;
  const doneMin = (run) => run.simState.completeMin;
  const rowAt = (run, min) => run.minuteLog.find((r) => r.min === min);
  /** 완주 전까지 아무것도 사지 못한 가장 긴 시간 (초) */
  const longestWaitSec = (run) => {
    const t = [0, ...run.simState.buySecs.filter((sec) => sec <= doneMin(run) * 60)];
    return Math.max(...t.slice(1).map((v, i) => v - t[i]));
  };

  console.log('\n--- 마일스톤 (평균 플레이어) ---');
  for (const m of BALANCE.milestones) {
    const t = avg.milestoneTimes[m.id];
    if (t) console.log(`  ${m.areaM2.toLocaleString('en-US').padStart(7)} m² | ${fmtMin(t)} | ${m.title}`);
  }
  console.log('\n--- 첫 제작 시각 (캐주얼 / 평균 / 숙련) ---');
  console.log(`  열기 망치 | ${[casual, avg, active].map((r) => fmtMin(minOf(r, 'unlockThermalHammer'))).join(' / ')}`);
  CH1_MACHINES.forEach((m, i) => console.log(`  ${m.name} | ${[casual, avg, active].map((r) => fmtMin(craftMins(r)[i])).join(' / ')}`));
  console.log(`  정비 구역 ${getZoneMeltProgress(1, 0).goal.toLocaleString('en-US')} m² | ${[casual, avg, active].map((r) => fmtMin(goalMin(r))).join(' / ')} (기계 없이 ${fmtMin(goalMin(bare))})`);
  console.log(`  Ch.1 완주 | ${[casual, avg, active].map((r) => fmtMin(doneMin(r))).join(' / ')}`);
  console.log(`1구역 흙무덤 ${MOUND_SUPPLY[1].count}개 가운데 완주까지 평균 ${avg.simState.dugAtComplete}개 발굴, 목표 달성까지 고철 ${avg.simState.scrapAtZone1Done} ⚙️`);

  // 탱크 강화별 주기: 쉬지 않고 굴리고 깰 때 한 통이 차는 시간
  const fills = [0, 1, 2, 3, 4, 5].map((tankCapacity) => computeInstantRates({
    meltedAreaM2: 200, unlockedGeysers: 0, unlockedRollBots: 0,
    upgrades: { ...Object.fromEntries(UPGRADE_DEFS.map((u) => [u.id, 0])), tankCapacity },
    carried: [],
    machines: newMachines(),
  }, 1, 1.0).activeFillSec);
  const fillSteps = fills.slice(1).map((v, i) => v / fills[i]);

  const hammerMin = minOf(avg, 'unlockThermalHammer');
  const crafts = craftMins(avg);
  const craftGaps = crafts.slice(1).map((v, i) => v - crafts[i]);
  const runs = [casual, avg, active];

  const checks = [
    { ok: within(fills[0], 25, 35), msg: `초반 탱크: 강화 없이 ${fills[0].toFixed(1)}초면 100% (25~35초)` },
    { ok: fillSteps.every((r) => r > 1.1 && r < 1.35), msg: `탱크 강화 Lv0→5: ${fills.map((v) => v.toFixed(0)).join(' → ')}초, 단계마다 최대 ×${Math.max(...fillSteps).toFixed(2)}` },
    { ok: [casual, avg].every((r) => within(minOf(r, 'unlockThermalHammer'), 2, 4)) && minOf(active, 'unlockThermalHammer') < hammerMin, msg: `첫 열기 망치 2~4분 (캐주얼 ${fmtMin(minOf(casual, 'unlockThermalHammer'))}, 평균 ${fmtMin(hammerMin)}, 숙련자는 더 빨라 ${fmtMin(minOf(active, 'unlockThermalHammer'))})` },
    { ok: avg.simState.waiting.length <= 6 && avg.simState.thawed >= avg.simState.excavatedCount - 10, msg: `발굴 → 운반 → 1칸 해동이 밀리지 않음 (발굴 ${avg.simState.excavatedCount} / 해동 ${avg.simState.thawed})` },
    { ok: within(crafts[0], hammerMin, 6), msg: `첫 열기 말뚝 6분 안 (${fmtMin(crafts[0])})` },
    { ok: craftGaps.every((g) => g > 0.3 && g < 3.5), msg: `기계 6종을 차례로 제작, 간격 ${craftGaps.map((g) => g.toFixed(1)).join(' / ')}분 (3.5분 안)` },
    { ok: runs.every((r) => doneMin(r) !== null && r.unlockTimes.craft_relay_valve / 60 <= goalMin(r) + 1), msg: `정비 구역을 다 녹일 무렵 기계 6종을 갖춤 (6번째 ${fmtMin(crafts[5])}, 구역 ${fmtMin(goalMin(avg))})` },
    { ok: within(doneMin(avg), 13, 22) && within(doneMin(casual), 13, 26), msg: `Ch.1 완주: 평균 ${fmtMin(doneMin(avg))}, 캐주얼 ${fmtMin(doneMin(casual))}` },
    { ok: runs.every((r) => longestWaitSec(r) <= 100), msg: `완주 전 아무것도 못 사는 시간 최대 ${runs.map(longestWaitSec).join(' / ')}초 (100초 안)` },
    { ok: runs.every((r) => r.simState.dugAtComplete <= MOUND_SUPPLY[1].count * 0.95), msg: `1구역 흙무덤을 다 캐지 않아도 완주 (${runs.map((r) => r.simState.dugAtComplete).join(' / ')} / ${MOUND_SUPPLY[1].count}개)` },
    { ok: goalMin(avg) < goalMin(bare) + 1 && rowAt(avg, 18).melted > rowAt(bare, 18).melted * 1.2 && rowAt(avg, 18).steamPerSec > rowAt(bare, 18).steamPerSec * 1.5,
      msg: `기계 투자가 완주 직후 돌아옴: 18분에 해빙 ${rowAt(avg, 18).melted.toLocaleString('en-US')} m² (기계 없이 ${rowAt(bare, 18).melted.toLocaleString('en-US')}), 동력 ${rowAt(avg, 18).steamPerSec} ⚡/s (기계 없이 ${rowAt(bare, 18).steamPerSec})` },
    { ok: avg.simState.meltedAreaM2 > 15_000 && Boolean(avg.zoneTimes[2]), msg: `완주 뒤에도 2구역 해빙이 이어짐 (30분에 ${Math.round(avg.simState.meltedAreaM2).toLocaleString('en-US')} m²)` },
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
