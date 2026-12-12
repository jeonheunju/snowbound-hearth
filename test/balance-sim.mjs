/**
 * SNOWBOUND HEARTH — Phase 3 30-Minute Demo Balance Simulation (Written from Scratch)
 * 실행: node test/balance-sim.mjs
 *
 * - 모든 성장, 해빙, 열저항, 코스 장치, 오버차지, 매립 보물, 업그레이드 비용 계산에
 *   src/data/balance.js의 원본 수식 함수만 직접 호출한다.
 * - 평균 플레이어(skillFactor = 1.0) 기준 250,000 m² 도달 시간이 25~35분 구간에 안착하는지 검증한다.
 */

import {
  BALANCE,
  R_MIN,
  UPGRADE_DEFS,
  UPGRADE_MAP,
  getUpgradeCostById,
  getZoneDef,
  getCoreCrystalReward,
  getPermanentMeltMultiplier,
  getWalkSpeed,
  getSprintMultiplier,
  getSnowSpeedMultiplier,
  getSkiDashTrailParams,
  getOverchargeDurationSec,
  getOverchargeMeltMultiplier,
  getOverchargeCrystalMultiplier,
  getRemoteOverdriveParams,
  getSnowballMaxRadius,
  getSnowballMaxHeat,
  getSnowballMaxActive,
  getSnowballAbsorptionRate,
  getSnowballMeltRadius,
  getSnowballRollMeltDepth,
  getHammerLaunchSpeed,
  getSnowballExplodeRadius,
  getSnowballExplodeMeltDepth,
  getSnowballSplitCount,
  getContraptionBuildCost,
  isContraptionUnlocked,
  getMaxDispenserCount,
  getSplitGateCount,
  getSplitGateMaxGen,
  getRampLaunchVy,
  getMeteorImpactRadius,
  getMeteorImpactMeltDepth,
  getCollectorRadius,
  getDispenserIntervalSec,
  getSteamCrystalGain,
  getMagnetPullRange,
} from '../src/data/balance.js?v=64';

// 매립 보물 18개(고대 코어 10, 간헐천 5, Roll-Bot 3)의 구역별 자연 발견 임계 해빙 면적
const TREASURE_DISCOVERY_SCHEDULE = [
  // Zone 1 (0 ~ 25,000 m²)
  { areaM2: 420, type: 'ancient_core', zone: 1 },
  { areaM2: 1_100, type: 'geothermal_geyser', zone: 1 },
  { areaM2: 2_400, type: 'roll_bot', zone: 1 },
  { areaM2: 5_200, type: 'ancient_core', zone: 1 },
  { areaM2: 11_000, type: 'ancient_core', zone: 1 },
  // Zone 2 (25,000 ~ 110,000 m²)
  { areaM2: 20_000, type: 'ancient_core', zone: 2 },
  { areaM2: 32_000, type: 'geothermal_geyser', zone: 2 },
  { areaM2: 44_000, type: 'ancient_core', zone: 2 },
  { areaM2: 56_000, type: 'roll_bot', zone: 2 },
  { areaM2: 72_000, type: 'geothermal_geyser', zone: 2 },
  { areaM2: 86_000, type: 'ancient_core', zone: 2 },
  { areaM2: 102_000, type: 'ancient_core', zone: 2 },
  // Zone 3 (110,000 ~ 250,000 m²)
  { areaM2: 124_000, type: 'ancient_core', zone: 3 },
  { areaM2: 145_000, type: 'geothermal_geyser', zone: 3 },
  { areaM2: 168_000, type: 'roll_bot', zone: 3 },
  { areaM2: 192_000, type: 'ancient_core', zone: 3 },
  { areaM2: 215_000, type: 'geothermal_geyser', zone: 3 },
  { areaM2: 235_000, type: 'ancient_core', zone: 3 },
];

/** 특정 상태와 구역에서의 초당 해빙 면적(m²/s) 및 증기 결정 획득률(crystal/s) 계산 */
function computeInstantRates(simState, zoneId, skillFactor) {
  const up = simState.upgrades;
  const zDef = getZoneDef(zoneId);
  const { snowDepth, meltResistance } = zDef;
  const cores = simState.unlockedCores;
  const geysers = simState.unlockedGeysers;
  const bots = simState.unlockedRollBots;

  const maxR = getSnowballMaxRadius(up.maxSnowballSize);
  const maxHeat = getSnowballMaxHeat(up.lavaCoreHeat);
  const absorbRatio = getSnowballAbsorptionRate(up.snowAbsorption) / getSnowballAbsorptionRate(0);
  const avgHeatRatio = Math.min(1.0, 0.52 + 0.04 * up.lavaCoreHeat + 0.05 * geysers);

  // ── 1) 수동 플레이어 루프 (굴리기 + 리바운드 오버차지 + 압력 폭발 + 스키 대시) ──
  const walkSpd = getWalkSpeed(up.snowBoots);
  const snowMult = getSnowSpeedMultiplier(snowDepth, up.snowBoots);
  const dashBoost = up.thermalSkiDash >= 1 ? 0.55 + 0.45 * getSprintMultiplier(up.thermalSkiDash) : 1.12;
  const effMoveSpd = walkSpd * snowMult * dashBoost;

  // 평균 플레이어 실가동률(70%, 자석 끌어당김 해금 시 회수 이동 절약으로 상승)
  const magnetUptimeBonus = up.magnetPull >= 1 ? 0.06 + 0.015 * (up.magnetPull - 1) : 0;
  const manualDuty = Math.min(0.88, (0.68 + magnetUptimeBonus) * skillFactor);

  // 수동 굴리기 평균 구슬 크기 (R_MIN ~ R_MAX 사이, 흡수율 높을수록 빠르게 R_MAX 도달)
  const avgManualR = Math.min(maxR, R_MIN + (maxR - R_MIN) * Math.min(0.86, 0.42 + 0.09 * absorbRatio));
  const avgManualHit = 1.1 + 0.14 * up.hammerPower;
  const overDur = getOverchargeDurationSec(up.overchargeChain);
  const manualOverDuty = Math.min(0.62, overDur / (11.5 - Math.min(3.5, 0.45 * up.magnetPull)));

  const rollMeltR = getSnowballMeltRadius(avgManualR, maxHeat * avgHeatRatio, maxHeat, false, up.overchargeChain, cores);
  const rollMeltROver = getSnowballMeltRadius(avgManualR, maxHeat, maxHeat, true, up.overchargeChain, cores);
  const effRollMeltR = rollMeltR * (1 - manualOverDuty) + rollMeltROver * manualOverDuty;

  const rollDepth = getSnowballRollMeltDepth(1.0, avgManualR, maxHeat * avgHeatRatio, maxHeat, avgManualHit, cores);
  const rollClearFrac = Math.min(1.0, (rollDepth / meltResistance) / snowDepth);
  // 겹침 보정(0.56): 이미 녹인 궤적을 일부 재통과하는 현실적 플레이 반영
  const manualRollAreaPerSec = effRollMeltR * 1.45 * effMoveSpd * rollClearFrac * manualDuty * 0.56;

  // 수동 우클릭 압력 폭발 + 잔열 분열 (주기: 약 10초 -> 흡수/망치 강화 시 6.8초)
  const slamCycleSec = Math.max(6.8, 10.5 - 0.35 * up.snowAbsorption - 0.16 * up.hammerPower);
  const slamR = getSnowballExplodeRadius(avgManualR, maxHeat * avgHeatRatio, maxHeat, avgManualHit, false, up.pressureBlast, up.overchargeChain, cores);
  const slamDepth = getSnowballExplodeMeltDepth(avgManualR, maxHeat * avgHeatRatio, maxHeat, avgManualHit, up.pressureBlast, cores);
  const slamClearFrac = Math.min(1.0, (slamDepth / meltResistance) / snowDepth);
  const splitKids = avgManualR >= R_MIN * 2.2 ? getSnowballSplitCount(avgManualR, maxHeat * avgHeatRatio, maxHeat, up.pressureBlast) : 0;
  const kidExtraArea = splitKids * Math.PI * Math.pow(R_MIN * 1.35, 2) * Math.min(1.0, (2.2 * getPermanentMeltMultiplier(cores)) / (meltResistance * snowDepth));
  const manualSlamAreaPerSec = ((Math.PI * slamR * slamR * slamClearFrac * 0.72 + kidExtraArea * 0.65) / slamCycleSec) * manualDuty;

  // [Shift] 열기 스키 대시 발자국 해빙
  const skiTrail = getSkiDashTrailParams(up.thermalSkiDash);
  const skiAreaPerSec = skiTrail.enabled
    ? skiTrail.radius * 1.5 * effMoveSpd * 0.35 * Math.min(1.0, (skiTrail.meltDepth * getPermanentMeltMultiplier(cores)) / (meltResistance * snowDepth)) * manualDuty
    : 0;

  const manualAreaPerSec = manualRollAreaPerSec + manualSlamAreaPerSec + skiAreaPerSec;
  const manualCrystalNormal = getSteamCrystalGain(manualAreaPerSec * (1 - manualOverDuty), avgManualHit, zoneId, false, up.crystalMagnet, up.overchargeChain);
  const manualCrystalOver = getSteamCrystalGain(manualAreaPerSec * manualOverDuty, avgManualHit + 1, zoneId, true, up.crystalMagnet, up.overchargeChain);

  // ── 2) 물리 변주 코스 자동화 루프 (분열 게이트 + 점프 램프 + 재점화 화로 + 자동 사출기) ──
  const placed = simState.contraptions;
  const maxBalls = getSnowballMaxActive(up.maxActiveBalls);
  let autoAreaPerSec = 0;
  let autoCrystalPerSec = 0;

  if (placed.split_gate + placed.launch_ramp + placed.collector_hearth + placed.dispenser > 0) {
    const dispInterval = getDispenserIntervalSec(Math.max(1, up.unlockDispenser));
    const dispRate = placed.dispenser > 0 ? placed.dispenser / dispInterval : 0;
    const manualFeedRate = 0.14 * skillFactor; // 플레이어가 코스에 직접 던져넣는 구슬

    // 재점화 화로 순환 유지율 (화로 + Roll-Bot이 많을수록 영구 순환 수명이 길어짐)
    const collRadius = getCollectorRadius(Math.max(1, up.unlockCollector));
    const collectEfficiency = placed.collector_hearth > 0
      ? Math.min(0.92, 0.34 + 0.11 * placed.collector_hearth + (collRadius - 7.0) * 0.025 + 0.08 * bots)
      : 0.08 * bots;

    // 분열 게이트 증폭 (분열 수 & 2세대 확장 반영)
    const splitMult = placed.split_gate > 0
      ? Math.min(5.2, getSplitGateCount(Math.max(1, up.unlockSplitGate), false) * (1 + 0.25 * (getSplitGateMaxGen(Math.max(1, up.unlockSplitGate)) - 1)) * Math.min(1.6, 0.8 + 0.28 * placed.split_gate))
      : 1.0;

    // 유효 순환 활성 구슬 수 (maxActiveBalls 엄격 상한)
    const rawBalls = (dispRate * 7.5 + manualFeedRate * 6.0) * splitMult * (1 / Math.max(0.16, 1 - collectEfficiency));
    const activeCourseBalls = Math.min(maxBalls, rawBalls * 0.72);

    // 코스 오버차지 가동률 (플레이어 타이밍 리바운드 + [G] 원격 코스 오버드라이브)
    const od = getRemoteOverdriveParams(up.remoteOverdrive);
    const remoteOdDuty = od.unlocked ? od.durationSec / od.cooldownSec : 0;
    const manualCourseOverDuty = Math.min(0.28, (overDur / 24.0) * skillFactor);
    const courseOverDuty = Math.min(0.65, manualCourseOverDuty + remoteOdDuty);

    // 코스 구슬 평균 반지름 (재점화 최소 R_MIN*1.5 ~ 최대 R_MAX의 45% 수준)
    const courseR = Math.min(maxR * 0.72, Math.max(R_MIN * 1.45, R_MIN * 1.45 + (maxR - R_MIN * 1.45) * 0.34));
    const courseHit = 1.0 + (placed.split_gate > 0 ? 1.2 : 0) + (placed.launch_ramp > 0 ? 0.6 : 0);
    const courseHeatRatio = placed.collector_hearth > 0 ? 0.92 : avgHeatRatio;

    // (a) 코스 구름 경로 해빙 (Zone 2 경사 가속 보너스 포함, 기존 트랙 재통과 보정 0.28)
    const avgCourseSpd = (10.5 + (zoneId === 2 ? 2.4 : 0)) * (placed.collector_hearth > 0 ? 1.15 : 0.85);
    const cMeltR = getSnowballMeltRadius(courseR, maxHeat * courseHeatRatio, maxHeat, false, up.overchargeChain, cores);
    const cMeltROver = getSnowballMeltRadius(courseR, maxHeat, maxHeat, true, up.overchargeChain, cores);
    const effCMeltR = cMeltR * (1 - courseOverDuty) + cMeltROver * courseOverDuty;
    const cRollDepth = getSnowballRollMeltDepth(1.0, courseR, maxHeat * courseHeatRatio, maxHeat, courseHit, cores);
    const cRollFrac = Math.min(1.0, (cRollDepth / meltResistance) / snowDepth);
    const courseRollAreaPerSec = activeCourseBalls * effCMeltR * 1.2 * avgCourseSpd * cRollFrac * 0.22;

    // (b) 점프 램프 운석 착탄 크레이터 해빙 (가장 강력한 원형 광역 개척원)
    let courseMeteorAreaPerSec = 0;
    if (placed.launch_ramp > 0) {
      const rampLvl = Math.max(1, up.unlockLaunchRamp);
      const vy = getRampLaunchVy(rampLvl);
      const airTime = (2 * vy) / BALANCE.snowball.gravity;
      const mRad = getMeteorImpactRadius(courseR, airTime, courseHit, false, rampLvl, up.overchargeChain, cores);
      const mRadOver = getMeteorImpactRadius(courseR, airTime, courseHit, true, rampLvl, up.overchargeChain, cores);
      const effMRad = mRad * (1 - courseOverDuty) + mRadOver * courseOverDuty;
      const mDepth = getMeteorImpactMeltDepth(courseR, airTime, courseHit, rampLvl, cores);
      const mFrac = Math.min(1.0, (mDepth / meltResistance) / snowDepth);
      // 램프 1기당 순환 체공 주기(약 6.8초) + 플레이어가 새 눈밭으로 코스 방향을 주기적으로 재배치하는 실전 개척 계수(0.36)
      const impactsPerSec = activeCourseBalls * Math.min(1.0, 0.35 + 0.18 * placed.launch_ramp) / 6.8;
      courseMeteorAreaPerSec = impactsPerSec * Math.PI * effMRad * effMRad * mFrac * 0.36;
    }

    autoAreaPerSec = courseRollAreaPerSec + courseMeteorAreaPerSec;
    const autoCrystalNormal = getSteamCrystalGain(autoAreaPerSec * (1 - courseOverDuty), courseHit, zoneId, false, up.crystalMagnet, up.overchargeChain);
    const autoCrystalOver = getSteamCrystalGain(autoAreaPerSec * courseOverDuty, courseHit + 1, zoneId, true, up.crystalMagnet, up.overchargeChain);
    autoCrystalPerSec = autoCrystalNormal + autoCrystalOver;
  }

  return {
    totalAreaPerSec: manualAreaPerSec + autoAreaPerSec,
    manualAreaPerSec,
    autoAreaPerSec,
    totalCrystalPerSec: manualCrystalNormal + manualCrystalOver + autoCrystalPerSec,
  };
}

/** 평균 플레이어 30분(최대 45분) 풀 진행 시뮬레이터 */
export function runBalanceSimulation({ skillFactor = 1.0, maxMinutes = 45 } = {}) {
  const simState = {
    crystals: 0,
    totalCrystals: 0,
    meltedAreaM2: 0,
    zone: 1,
    unlockedCores: 0,
    unlockedGeysers: 0,
    unlockedRollBots: 0,
    nextTreasureIdx: 0,
    upgrades: Object.fromEntries(UPGRADE_DEFS.map((u) => [u.id, 0])),
    contraptions: { split_gate: 0, launch_ramp: 0, collector_hearth: 0, dispenser: 0 },
  };

  const milestoneTimes = {};
  const zoneTimes = { 1: 0 };
  const unlockTimes = {};
  const minuteLog = [];
  const dt = 1.0;
  const maxSec = maxMinutes * 60;

  const zone1CapM2 = Math.PI * Math.pow(BALANCE.zones[0].radiusBound, 2); // ~20,106 m²
  const zone2CapM2 = Math.PI * (Math.pow(BALANCE.zones[1].radiusBound, 2) - Math.pow(BALANCE.zones[0].radiusBound, 2)); // ~131,947 m²

  for (let sec = 1; sec <= maxSec; sec++) {
    // 1) 최적 구역 자연 이동 판정 (동심원 실제 면적 용량 & 수익성 비교로 자연 진출)
    if (simState.zone === 1 && simState.meltedAreaM2 >= 8_000) {
      const r1 = computeInstantRates(simState, 1, skillFactor);
      const r2 = computeInstantRates(simState, 2, skillFactor);
      if (simState.meltedAreaM2 >= zone1CapM2 * 0.72 || r2.totalCrystalPerSec >= r1.totalCrystalPerSec * 1.12) {
        simState.zone = 2;
        zoneTimes[2] = sec / 60;
      }
    } else if (simState.zone === 2 && simState.meltedAreaM2 >= 60_000) {
      const r2 = computeInstantRates(simState, 2, skillFactor);
      const r3 = computeInstantRates(simState, 3, skillFactor);
      if (simState.meltedAreaM2 >= (zone1CapM2 + zone2CapM2) * 0.72 || r3.totalCrystalPerSec >= r2.totalCrystalPerSec * 1.12) {
        simState.zone = 3;
        zoneTimes[3] = sec / 60;
      }
    }

    // 2) 초당 해빙 & 증기 결정 누적
    const rates = computeInstantRates(simState, simState.zone, skillFactor);
    simState.meltedAreaM2 += rates.totalAreaPerSec * dt;
    simState.crystals += rates.totalCrystalPerSec * dt;
    simState.totalCrystals += rates.totalCrystalPerSec * dt;

    // 3) 눈 속 매립 보물 18개 자연 해동 처리
    while (
      simState.nextTreasureIdx < TREASURE_DISCOVERY_SCHEDULE.length &&
      simState.meltedAreaM2 >= TREASURE_DISCOVERY_SCHEDULE[simState.nextTreasureIdx].areaM2
    ) {
      const tr = TREASURE_DISCOVERY_SCHEDULE[simState.nextTreasureIdx++];
      if (tr.type === 'ancient_core') {
        simState.unlockedCores++;
        const reward = getCoreCrystalReward(tr.zone, simState.upgrades.crystalMagnet);
        simState.crystals += reward;
        simState.totalCrystals += reward;
      } else if (tr.type === 'geothermal_geyser') {
        simState.unlockedGeysers++;
      } else if (tr.type === 'roll_bot') {
        simState.unlockedRollBots++;
      }
    }

    // 4) 마일스톤 기록
    for (const m of BALANCE.milestones) {
      if (!milestoneTimes[m.id] && simState.meltedAreaM2 >= m.areaM2) {
        milestoneTimes[m.id] = sec / 60;
      }
    }

    // 5) 3초마다 평균 플레이어의 합리적 강화소 구매 & 코스 장치 배치 의사결정
    if (sec % 3 === 0) {
      // (a) 해금된 코스 장치 적정 수량 먼저 배치
      const desired = {
        split_gate: isContraptionUnlocked('split_gate', simState.upgrades) ? Math.min(4, 1 + simState.upgrades.unlockSplitGate) : 0,
        launch_ramp: isContraptionUnlocked('launch_ramp', simState.upgrades) ? Math.min(4, 1 + simState.upgrades.unlockLaunchRamp) : 0,
        collector_hearth: isContraptionUnlocked('collector_hearth', simState.upgrades) ? Math.min(4, 1 + simState.upgrades.unlockCollector) : 0,
        dispenser: getMaxDispenserCount(simState.upgrades.unlockDispenser),
      };
      for (const type of ['split_gate', 'launch_ramp', 'collector_hearth', 'dispenser']) {
        if (simState.contraptions[type] < desired[type]) {
          const cCost = getContraptionBuildCost(type, simState.contraptions[type]);
          if (simState.crystals >= cCost) {
            simState.crystals -= cCost;
            simState.contraptions[type]++;
          }
        }
      }

      // (b) 16종 업그레이드 중 ROI(초당 해빙+결정 증가 / 비용) 최고 항목 구매
      const baseRates = computeInstantRates(simState, simState.zone, skillFactor);
      let bestId = null;
      let bestScore = 0;

      for (const def of UPGRADE_DEFS) {
        const lvl = simState.upgrades[def.id];
        if (lvl >= def.maxLevel) continue;
        const cost = getUpgradeCostById(def.id, lvl);
        if (simState.crystals < cost) continue;

        simState.upgrades[def.id] = lvl + 1;
        // 신규 장치 해금 레벨(0->1)은 즉시 1기 배치 효과를 반영해 평가
        let tempType = null;
        if (lvl === 0) {
          if (def.id === 'unlockSplitGate') tempType = 'split_gate';
          else if (def.id === 'unlockLaunchRamp') tempType = 'launch_ramp';
          else if (def.id === 'unlockCollector') tempType = 'collector_hearth';
          else if (def.id === 'unlockDispenser') tempType = 'dispenser';
        }
        if (tempType) simState.contraptions[tempType]++;
        const nextRates = computeInstantRates(simState, simState.zone, skillFactor);
        if (tempType) simState.contraptions[tempType]--;
        simState.upgrades[def.id] = lvl;

        const areaGain = Math.max(0.01, nextRates.totalAreaPerSec - baseRates.totalAreaPerSec);
        const crysGain = Math.max(0.01, nextRates.totalCrystalPerSec - baseRates.totalCrystalPerSec);
        const unlockBonus = tempType || def.id === 'remoteOverdrive' ? 2.4 : 1.0;
        const score = ((areaGain * 1.4 + crysGain * 0.7) / cost) * unlockBonus;
        if (score > bestScore) {
          bestScore = score;
          bestId = def.id;
        }
      }

      if (bestId) {
        const cost = getUpgradeCostById(bestId, simState.upgrades[bestId]);
        simState.crystals -= cost;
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
        crysPerSec: Number(rates.totalCrystalPerSec.toFixed(1)),
        cores: simState.unlockedCores,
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

// ── CLI 실행 & 25~35분 안착 검증 ──────────────────────────────────────────────
const isMain = import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('balance-sim.mjs');

if (isMain) {
  console.log('=== SNOWBOUND HEARTH — Phase 3 30-Minute Balance Simulation ===\n');

  const avg = runBalanceSimulation({ skillFactor: 1.0, maxMinutes: 45 });
  const casual = runBalanceSimulation({ skillFactor: 0.85, maxMinutes: 50 });
  const active = runBalanceSimulation({ skillFactor: 1.15, maxMinutes: 45 });

  console.log('--- 평균 플레이어(1.00×) 3분 간격 진행 표 ---');
  console.log('분(m) | 구역 | 누적 해빙(m²) | 해빙/s | 결정/s | 코어 | 업그레이드 | 장치');
  for (const row of avg.minuteLog) {
    console.log(
      `${String(row.min).padStart(4)}m |  Z${row.zone}  | ${String(row.melted.toLocaleString('en-US')).padStart(13)} | ${String(row.areaPerSec).padStart(6)} | ${String(row.crysPerSec).padStart(6)} | ${String(row.cores).padStart(2)}/10 | ${String(row.upgradesBought).padStart(10)} | ${String(row.devices).padStart(4)}`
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
    `장치 해금 시점: 분열게이트=${fmtUnlock('unlockSplitGate')} | 점프램프=${fmtUnlock('unlockLaunchRamp')} | 재점화화로=${fmtUnlock('unlockCollector')} | 자동사출기=${fmtUnlock('unlockDispenser')} | 오버드라이브=${fmtUnlock('remoteOverdrive')}`
  );
  console.log(`최종 원격 오버드라이브 해금: Lv ${avg.simState.upgrades.remoteOverdrive}, 총 업그레이드 구매: ${Object.values(avg.simState.upgrades).reduce((a, b) => a + b, 0)}`);
  console.log(`민감도 체크 (250,000 m²): 캐주얼(0.85×)=${casual.milestoneTimes.m_250k?.toFixed(2) ?? 'N/A'}분 | 평균(1.00×)=${avg.milestoneTimes.m_250k?.toFixed(2) ?? 'N/A'}분 | 숙련(1.15×)=${active.milestoneTimes.m_250k?.toFixed(2) ?? 'N/A'}분`);

  const clearMin = avg.milestoneTimes.m_250k;
  const checks = [
    { ok: Boolean(avg.milestoneTimes.m_1k) && avg.milestoneTimes.m_1k <= 5.5, msg: `1,000 m² 조기 달성 (${avg.milestoneTimes.m_1k?.toFixed(2)}분 <= 5.5분)` },
    { ok: Boolean(avg.milestoneTimes.m_10k) && avg.milestoneTimes.m_10k >= 5 && avg.milestoneTimes.m_10k <= 15, msg: `10,000 m² 초반 전환 (${avg.milestoneTimes.m_10k?.toFixed(2)}분)` },
    { ok: Boolean(avg.milestoneTimes.m_50k) && avg.milestoneTimes.m_50k >= 12 && avg.milestoneTimes.m_50k <= 24, msg: `50,000 m² 중반 협곡 해동 (${avg.milestoneTimes.m_50k?.toFixed(2)}분)` },
    { ok: Boolean(avg.milestoneTimes.m_120k) && avg.milestoneTimes.m_120k >= 18 && avg.milestoneTimes.m_120k <= 30, msg: `120,000 m² 후반 열기 네트워크 (${avg.milestoneTimes.m_120k?.toFixed(2)}분)` },
    { ok: Boolean(clearMin) && clearMin >= 25.0 && clearMin <= 35.0, msg: `250,000 m² 데모 클리어 25~35분 안착 (${clearMin?.toFixed(2)}분)` },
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
