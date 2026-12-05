/**
 * SNOWBOUND HEARTH — Single Source of Truth Balance & Pure Formulas
 * Reference: docs/02_BALANCE_AND_FORMULAS.md
 */

export const BALANCE = Object.freeze({
  zones: [
    { id: 1, name: '산장 앞마당 & 장작 창고', targetMin: [0, 30], thawRange: [0.0, 0.18], depthRange: [0.4, 1.0], radiusBound: 10.5 },
    { id: 2, name: '침엽수 벌목 비탈', targetMin: [30, 75], thawRange: [0.18, 0.48], depthRange: [1.0, 2.2], radiusBound: 20.0 },
    { id: 3, name: '옛 폐광 입구 & 관리소', targetMin: [75, 130], thawRange: [0.48, 0.80], depthRange: [2.2, 4.0], radiusBound: 32.0 },
    { id: 4, name: '산문 협곡 & 만년설 빙벽', targetMin: [130, 180], thawRange: [0.80, 1.0], depthRange: [4.0, 8.5], radiusBound: 48.0 },
  ],

  hearthStages: {
    1: { stage: 1, name: '작은 모닥불', enName: 'Campfire', baseRadius: 3.2, basePower: 1.0, maxFuel: 100, waveMult: 1.0, waveDuration: 0 },
    2: { stage: 2, name: '돌 화덕', enName: 'Stone Hearth', baseRadius: 6.8, basePower: 3.4, maxFuel: 450, waveMult: 2.8, waveDuration: 10 },
    3: { stage: 3, name: '주철 난로', enName: 'Cast-Iron Stove', baseRadius: 13.5, basePower: 11.5, maxFuel: 2200, waveMult: 3.4, waveDuration: 12 },
    4: { stage: 4, name: '야외 단조 용광로', enName: 'Forging Furnace', baseRadius: 24.0, basePower: 38.0, maxFuel: 12000, waveMult: 4.2, waveDuration: 14 },
    5: { stage: 5, name: '산업용 증기 보일러', enName: 'Steam Boiler', baseRadius: 42.0, basePower: 135.0, maxFuel: 75000, waveMult: 5.5, waveDuration: 16 },
  },

  chop: {
    baseLogHp: 10,
    logHpGrowth: 3.2,
    baseAxePower: 10,
    axeLinearFactor: 4.5,
    axeExpBase: 1.14,
    steelTierBonus: 0.85,
    baseCritAngleDeg: 16,
    critAnglePerLevelDeg: 2.5,
    maxCritAngleDeg: 36,
    baseCritMult: 2.5,
    critMultPerLevel: 0.35,
    baseFuelPerPiece: 4,
    fuelTierBase: 2.1,
    goldenLogResinBase: 8,
    goldenLogResinZoneGrowth: 1.6,
    spawnDelaySec: 0.28,
  },

  magnet: {
    baseRadius: 3.6,
    radiusPerLevel: 0.55,
    pullSpeed: 13.5,
  },

  hearth: {
    minResidualRatio: 0.35,
    fuelRatioWeight: 0.65,
    heatPowerPerLevel: 0.18,
    heatRadiusPerLevel: 0.08,
    waveRadiusMult: 1.35,
    falloffExponent: 1.35,
    // Converts unitless heat output into meters of snow melted per second
    meltRateCoeff: 0.055,
    // Fuel burn per second scaled gently by stage so stoking stays engaging
    baseFuelBurnPerSec: 1.8,
    stageFuelBurnGrowth: 2.15,
    baseOverdrivePerPiece: 4.2,
    critOverdriveBonus: 2.0,
    overdriveChargePerLevel: 0.14,
  },

  beacon: {
    baseRadius: 4.5,
    radiusPerLevel: 0.6,
    heatEfficiency: 0.22,
  },

  smelting: {
    baseScrapPerSteel: 5,
    minScrapPerSteel: 2,
    fuelCostPerSteel: 80,
  },

  automation: {
    wedgeBasePeriodSec: 4.5,
    wedgeSpeedPerLevel: 0.22,
    dozerWidth: 3.5,
    dozerBaseMeltPerSec: 0.45,
    dozerPowerPerLevel: 0.25,
  },

  blizzard: {
    intervalSec: 240,
    warningSec: 15,
    durationSec: 30,
    resnowRatePerSec: 0.015,
  },
});

/**
 * 2.1 분할 조각 수 (splitPieces)
 * L=0 -> 2, L=1 -> 4(십자), L=2 -> 6(피자6), L=3 -> 8(피자8), L>=4 -> 8 + 4*(L-3)
 */
export function getSplitPieces(splitLevel = 0) {
  const lv = Math.max(0, Math.floor(splitLevel));
  if (lv === 0) return 2;
  if (lv === 1) return 4;
  if (lv === 2) return 6;
  if (lv === 3) return 8;
  return 8 + 4 * (lv - 3);
}

/**
 * 2.1 통나무 내구도 (logHp)
 * HP_log(T) = 10 * 3.2^(T - 1)
 */
export function getLogMaxHp(tier = 1) {
  const t = Math.max(1, tier);
  return BALANCE.chop.baseLogHp * Math.pow(BALANCE.chop.logHpGrowth, t - 1);
}

/**
 * 2.1 도끼 절단 위력 (axePower)
 * P_axe(L_axe, K_steel) = (10 + 4.5 * L_axe * 1.14^(L_axe - 1)) * (1 + 0.85 * K_steel)
 */
export function getAxePower(axeLevel = 0, steelTier = 0) {
  const lv = Math.max(0, axeLevel);
  const k = Math.max(0, steelTier);
  const axeTerm = lv === 0
    ? BALANCE.chop.baseAxePower
    : BALANCE.chop.baseAxePower + BALANCE.chop.axeLinearFactor * lv * Math.pow(BALANCE.chop.axeExpBase, lv - 1);
  return axeTerm * (1 + BALANCE.chop.steelTierBonus * k);
}

/**
 * 2.2 결 정밀 절단 허용 오차 각도 (도 / 라디안)
 * 기본 16°, 레벨당 +2.5°, 최대 36°
 */
export function getCritAngleWindowDeg(critLevel = 0) {
  const lv = Math.max(0, critLevel);
  return Math.min(
    BALANCE.chop.maxCritAngleDeg,
    BALANCE.chop.baseCritAngleDeg + BALANCE.chop.critAnglePerLevelDeg * lv
  );
}

export function getCritAngleWindowRad(critLevel = 0) {
  return (getCritAngleWindowDeg(critLevel) * Math.PI) / 180;
}

/**
 * 두 직선(절단선과 나무결 방향, 180° 주기 대칭) 사이의 최소 각도 차이(라디안, 0 ~ PI/2)
 */
export function getLineAngleDiffRad(angleA, angleB) {
  const modPi = ((angleA - angleB) % Math.PI + Math.PI) % Math.PI;
  return modPi > Math.PI * 0.5 ? Math.PI - modPi : modPi;
}

/**
 * 조준 각도가 나무결 허용 오차 이내인지 판정
 * (허용 폭 critAngleWindowDeg 전체 아크 기준 ±window/2 판정)
 */
export function isCriticalSplit(aimAngle, grainAngle, critLevel = 0) {
  const halfWindowRad = getCritAngleWindowRad(critLevel) * 0.5;
  return getLineAngleDiffRad(aimAngle, grainAngle) <= halfWindowRad;
}

/**
 * 2.2 결 크리티컬 보너스 배율
 * M_crit(L_crit) = 2.5 + 0.35 * L_crit
 */
export function getCritMultiplier(critLevel = 0) {
  return BALANCE.chop.baseCritMult + BALANCE.chop.critMultPerLevel * Math.max(0, critLevel);
}

/**
 * 2.2 장작 1조각당 연료 가치
 * V_fuel(T, isCrit) = (4 * 2.1^(T - 1)) * (isCrit ? M_crit : 1.0)
 */
export function getFuelPerPiece(tier = 1, isCrit = false, critLevel = 0) {
  const base = BALANCE.chop.baseFuelPerPiece * Math.pow(BALANCE.chop.fuelTierBase, Math.max(1, tier) - 1);
  return isCrit ? base * getCritMultiplier(critLevel) : base;
}

/**
 * 2.2 황금 송진(Resin) 드랍량
 */
export function getResinDrop(tier = 1, isCrit = false, isGoldenGiant = false, zone = 1) {
  if (isGoldenGiant) {
    return Math.round(
      BALANCE.chop.goldenLogResinBase * Math.pow(BALANCE.chop.goldenLogResinZoneGrowth, Math.max(0, zone - 1))
    );
  }
  if (!isCrit) return 0;
  return 1 + Math.floor(0.25 * Math.max(1, tier));
}

/**
 * 3.1 열원 단계 스펙 조회
 */
export function getHearthStageSpec(stage = 1) {
  const clamped = Math.min(5, Math.max(1, Math.floor(stage)));
  return BALANCE.hearthStages[clamped];
}

/**
 * 3.2 총 열출력 (P_total)
 * P_total = P_0(Stage) * (1 + 0.18 * L_heat) * (0.35 + 0.65 * (currentFuel / F_max))
 */
export function getTotalHeatPower(stage = 1, heatLevel = 0, currentFuel = 0) {
  const spec = getHearthStageSpec(stage);
  const fuelRatio = Math.min(1, Math.max(0, currentFuel / spec.maxFuel));
  const fuelFactor = BALANCE.hearth.minResidualRatio + BALANCE.hearth.fuelRatioWeight * fuelRatio;
  return spec.basePower * (1 + BALANCE.hearth.heatPowerPerLevel * Math.max(0, heatLevel)) * fuelFactor;
}

/**
 * 3.2 총 해빙 반경 (R_total)
 * R_total = R_0(Stage) * (1 + 0.08 * L_radius) * (isWaveActive ? 1.35 : 1.0)
 */
export function getTotalHeatRadius(stage = 1, radiusLevel = 0, isWaveActive = false) {
  const spec = getHearthStageSpec(stage);
  const waveFactor = isWaveActive ? BALANCE.hearth.waveRadiusMult : 1.0;
  return spec.baseRadius * (1 + BALANCE.hearth.heatRadiusPerLevel * Math.max(0, radiusLevel)) * waveFactor;
}

/**
 * 3.2 거리 d에서의 초당 눈 녹는 속도 (m/s)
 * R_melt(d) = meltRateCoeff * P_total * max(0, 1 - d / R_total)^1.35 * M_wave * M_relic
 */
export function getSnowMeltRateAtDistance(distance, pTotal, rTotal, waveMult = 1.0, relicMult = 1.0) {
  if (rTotal <= 0 || distance >= rTotal) return 0;
  const falloff = Math.pow(Math.max(0, 1 - distance / rTotal), BALANCE.hearth.falloffExponent);
  return BALANCE.hearth.meltRateCoeff * pTotal * falloff * waveMult * relicMult;
}

/**
 * 열원 초당 연료 소모량
 */
export function getFuelBurnRate(stage = 1) {
  return BALANCE.hearth.baseFuelBurnPerSec * Math.pow(BALANCE.hearth.stageFuelBurnGrowth, Math.max(1, stage) - 1);
}

/**
 * 자석 흡입 반경 (m)
 */
export function getMagnetRadius(magnetLevel = 0) {
  return BALANCE.magnet.baseRadius + BALANCE.magnet.radiusPerLevel * Math.max(0, magnetLevel);
}

/**
 * 폭염(Overdrive) 조각당 충전량 (0~100 기준)
 */
export function getOverdriveGainPerPiece(isCrit = false, overdriveLevel = 0) {
  const base = BALANCE.hearth.baseOverdrivePerPiece * (isCrit ? BALANCE.hearth.critOverdriveBonus : 1.0);
  return base * (1 + BALANCE.hearth.overdriveChargePerLevel * Math.max(0, overdriveLevel));
}

/**
 * 3.2 비콘 반경
 */
export function getBeaconRadius(beaconLevel = 0) {
  return BALANCE.beacon.baseRadius + BALANCE.beacon.radiusPerLevel * Math.max(0, beaconLevel);
}

/**
 * 4.2 자동 쐐기 프레스 주기 (초)
 * T_wedge(L) = 4.5 / (1 + 0.22 * L)
 */
export function getAutoWedgePeriod(wedgeLevel = 0) {
  if (wedgeLevel <= 0) return Infinity;
  return BALANCE.automation.wedgeBasePeriodSec / (1 + BALANCE.automation.wedgeSpeedPerLevel * wedgeLevel);
}

/**
 * 4.2 제설 불도저 초당 제설 깊이 (m/s)
 */
export function getDozerMeltRate(dozerLevel = 0) {
  if (dozerLevel <= 0) return 0;
  return BALANCE.automation.dozerBaseMeltPerSec * (1 + BALANCE.automation.dozerPowerPerLevel * dozerLevel);
}

/**
 * 5. 업그레이드 기본 지수 비용 공식
 * Cost(L) = floor(C_base * g^L)
 */
export function calcExponentialCost(baseCost, growth, level = 0) {
  return Math.floor(baseCost * Math.pow(growth, Math.max(0, level)));
}

/**
 * 월드 위치 거리 기반으로 초기 적설 두께(m) 결정
 * Zone 1(0.4~1.0m) -> Zone 2(1.0~2.2m) -> Zone 3(2.2~4.0m) -> Zone 4(4.0~8.5m)
 */
export function getInitialSnowDepthAt(x, z, hearthX = 0, hearthZ = 0) {
  const dx = x - hearthX;
  const dz = z - hearthZ;
  const dist = Math.hypot(dx, dz);

  // 모닥불 및 모탕 바로 발밑 핵심 작업 반경은 얇게 시작하거나 이미 밟혀 있음
  if (dist < 1.35) return 0;
  const distBlock = Math.hypot(x - 1.65, z - 2.15);
  if (distBlock < 1.25) return 0.06;

  // 결정론적 지형 굴곡 노이즈 (매번 동일한 설산 능선 형성)
  const ridgeNoise =
    0.12 * Math.sin(x * 0.23 + z * 0.17) +
    0.08 * Math.cos(x * 0.41 - z * 0.31);

  let baseDepth = 0.45;
  if (dist <= 10.5) {
    const t = Math.max(0, (dist - 1.35) / (10.5 - 1.35));
    baseDepth = 0.4 + t * (1.0 - 0.4);
  } else if (dist <= 20.0) {
    const t = (dist - 10.5) / (20.0 - 10.5);
    baseDepth = 1.0 + t * (2.2 - 1.0);
  } else if (dist <= 32.0) {
    const t = (dist - 20.0) / (32.0 - 20.0);
    baseDepth = 2.2 + t * (4.0 - 2.2);
  } else {
    const t = Math.min(1, (dist - 32.0) / (48.0 - 32.0));
    baseDepth = 4.0 + t * (8.5 - 4.0);
  }

  // 북쪽 산문 협곡(z < -26) 쪽은 만년설 빙벽 지형으로 더 두껍게 형성
  const northGateBoost = z < -24 ? Math.min(2.2, (-24 - z) * 0.11) : 0;
  return Math.max(0.18, baseDepth + ridgeNoise + northGateBoost);
}
