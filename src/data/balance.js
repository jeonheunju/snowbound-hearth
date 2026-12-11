/**
 * SNOWBOUND HEARTH v2 — Single Source of Truth Balance & Pure Formulas
 * Reference: docs/02_BALANCE_AND_FORMULAS.md (v2 First-Person WASD)
 */

export const BALANCE = Object.freeze({
  zones: [
    { id: 1, name: '산장 앞마당 & 장작 창고', shortName: '앞마당', targetMin: [0, 30], thawRange: [0.0, 0.18], depthRange: [0.45, 1.1], radiusBound: 11.5 },
    { id: 2, name: '침엽수 벌목 비탈', shortName: '벌목 비탈', targetMin: [30, 75], thawRange: [0.18, 0.48], depthRange: [1.1, 2.3], radiusBound: 21.0 },
    { id: 3, name: '옛 폐광 입구 & 관리소', shortName: '폐광 입구', targetMin: [75, 130], thawRange: [0.48, 0.80], depthRange: [2.3, 4.2], radiusBound: 32.5 },
    { id: 4, name: '산문 협곡 & 만년설 빙벽', shortName: '산문 협곡', targetMin: [130, 180], thawRange: [0.80, 1.0], depthRange: [4.2, 8.5], radiusBound: 48.0 },
  ],

  hearthStages: {
    1: { stage: 1, name: '작은 모닥불', enName: 'Campfire', baseRadius: 3.2, basePower: 1.0, maxFuel: 100, waveMult: 1.0, waveDuration: 0 },
    2: { stage: 2, name: '돌 화덕', enName: 'Stone Hearth', baseRadius: 6.8, basePower: 3.4, maxFuel: 450, waveMult: 2.8, waveDuration: 10 },
    3: { stage: 3, name: '주철 난로', enName: 'Cast-Iron Stove', baseRadius: 13.5, basePower: 11.5, maxFuel: 2200, waveMult: 3.4, waveDuration: 12 },
    4: { stage: 4, name: '야외 단조 용광로', enName: 'Forging Furnace', baseRadius: 24.0, basePower: 38.0, maxFuel: 12000, waveMult: 4.2, waveDuration: 14 },
    5: { stage: 5, name: '산업용 증기 보일러', enName: 'Steam Boiler', baseRadius: 42.0, basePower: 135.0, maxFuel: 75000, waveMult: 5.5, waveDuration: 16 },
  },

  // 실제 월드 10,000,000 m² (한 변 sqrt(area) ≈ 3162.28m, 좌표 ±1581m). 32m 청크 단위 희소(Sparse) 저장
  world: {
    areaM2: 10_000_000,
    chunkSizeM: 32,          // 청크 한 변 (m)
    cellSizeM: 1,            // 적설 표본 간격 (m) -> 청크당 32 x 32 표본
    edgeMarginM: 2,          // 월드 끝에서 플레이어를 막는 여유
    playableRadiusM: 38,     // 구역 해금(thawRatio)을 재는 화로 둘레 반경
    viewRadiusM: 200,        // 이 반경 안 청크만 메쉬 풀에서 꺼내 그림. 그 너머는 FogExp2
    nearLodRadiusM: 80,      // 0~80m 고해상도, 80~200m 저해상도
    lodHysteresisM: 8,       // LOD 경계에서 깜빡이지 않게 두는 여유
    nearLodSegments: 32,     // 고해상도 청크 = 1m 간격
    midLodSegments: 8,       // 저해상도 청크 = 4m 간격
    skirtDepthM: 2.5,        // LOD 이음매 틈을 가리는 치마 깊이
    chunkRebuildsPerFrame: 6,
    chunkRebuildMinSec: 0.12, // 녹는 중인 청크도 이 간격보다 자주 다시 만들지 않음
    maxPooledPerLod: 48,      // 풀에 남겨 두는 쉬는 메쉬 수. 넘치면 geometry.dispose()
    meltSlices: 4,           // 화로 해빙 계산을 몇 프레임에 나눠 돌릴지
    radiusStatsIntervalSec: 0.25,
    minAllocMeltRate: 0.0004, // 이보다 느리게 녹는 미방문 청크는 메모리를 잡지 않음 (m/s)
    farSnow: { fromM: 48, growthPerM: 0.02, maxDepthM: 10.5 }, // 48m 너머 만년설은 완만히 더 두꺼워짐
  },

  // 해빙 3축: 화력 곡선 x 거리 감쇠·눈 저항 x 열원 단계 관통력
  thaw: {
    meltCoeff: 0.03,
    emberBelow: 0.15,        // 화력 15% 미만: 잔불 (아주 미세하게)
    emberRate: 0.12,         // 잔불 구간 끝(15%)에서의 해빙 배율
    slowUntil: 0.70,         // 15~70%: 서서히 (0.12 -> 1.0 선형)
    highBoost: 1.6,          // 70% 이상: 1 + 1.6 * ((h - 0.7) / 0.3)^2 -> 100%에서 2.6배
    highExp: 2,
    // 거리 감쇠 (x = d / R): 반경 안 = edge + (1 - edge)(1 - x)^innerExp, 반경 밖 = edge * e^(-(x - 1) / tailLen)
    // -> 반경까지는 20~40초에 걸쳐, 그 밖은 몇 분에 걸쳐 1.1R -> 1.3R로 서서히 밀려남 (뚝 끊기는 선 없음)
    reachEdge: 0.15,
    innerExp: 1.35,
    tailLen: 0.06,
    maxReachMult: 1.5,       // 1.5R 너머는 계산하지 않음 (반경 경계의 0.03% 미만)
    resistPerM: 0.025,       // 눈 저항 = 1 + (0.025 d)^1.15 / 관통력
    resistExp: 1.15,
    stagePenetration: [1.0, 1.35, 1.8, 2.4, 3.2],
  },

  movement: {
    baseWalkSpeed: 4.6,
    bootSpeedPerLevel: 0.08,
    sprintMult: 1.48,
    trunkCarryPenaltyBase: 0.78,
    trunkCarryPenaltyRecoveryPerLevel: 0.055,
    snowShallowDepth: 0.18,
    snowBarrierDepth: 0.72,
    snowSlowMaxPenalty: 0.58,
  },

  carry: {
    baseTrunks: 1,
    trunkHaulPerLevels: 3,
    maxTrunksCap: 5,
    baseFirewood: 6,
    firewoodLinear: 4,
    firewoodQuad: 2,
    basePickupRadius: 2.2,
    pickupRadiusPerLevel: 0.45,
    // 짐 일괄 내려놓기 (m). i번째 원목 거리 = trunkBaseDist + i * (반지름 * 2 + trunkGap)
    drop: {
      trunkBaseDist: 1.45,
      trunkGap: 0.18,
      trunkRadius: 0.29,
      trunkRadiusPerTier: 0.16,
      roundBaseDist: 1.25,
      roundGap: 0.12,
      roundRadius: 0.44,
      roundRadiusPerTier: 0.12,
      roundsPerRow: 3,
      searchSlots: 4,        // 앞이 막혔을 때 더 멀리 찾아보는 칸 수
      fallM: 0.8,            // 어깨에서 떨어지는 높이
      fallSec: 0.13,
      trauma: 0.34,
      traumaPerExtra: 0.06,
    },
    // 1인칭 어깨 운반 (카메라 좌표, m. +z가 등 뒤)
    shoulder: {
      maxVisibleLogs: 3,
      x: 0.37,
      y: -0.30,
      frontZ: -0.74,          // 통나무 앞쪽 끝. 나머지는 어깨를 지나 등 너머로 뻗음
      logRadius: 0.105,
      logVisualLength: 1.3,   // 기본 길이 원목의 표시 길이
      roundVisualLength: 0.34,
      bindHaulLevel: 2,       // 운반 강화가 이 레벨이면 1개여도 밧줄로 묶음
      liftSec: 0.32,          // 어깨에 얹는 시간
      strideRateMult: 0.72,   // 짊어졌을 때 걸음 흔들림 박자
      strideAmpMult: 1.35,
      breathHz: 0.28,
      breathM: 0.007,
      swayM: 0.016,
      stepDropM: 0.022,
      rollDeg: 1.6,
    },
  },

  chop: {
    baseTreeHp: 90,
    treeHpGrowth: 1.85,
    baseTrunkHp: 12,
    trunkHpGrowth: 2.4,
    baseRoundHp: 10,
    roundHpGrowth: 2.6,
    goldenBaseTreeHp: 180,
    goldenTreeZoneGrowth: 1.65,
    goldenBaseTrunkHp: 24,
    goldenTrunkZoneGrowth: 1.75,
    goldenBaseRoundHp: 22,
    goldenRoundZoneGrowth: 1.75,
    stumpBaseHp: 18,
    stumpResinChance: 0.35,
    stumpKindlingPieces: 2,
    stumpKindlingFuelMult: 0.75,
    woodLaunchConeHalfDeg: 65,
    baseAxePower: 10,
    axeLinearFactor: 4.5,
    axeExpBase: 1.14,
    steelTierBonus: 0.85,
    onBlockBonusMult: 1.25,
    stoneNodeHp: 22,
    baseFuelPerPiece: 4,
    fuelTierBase: 2.1,
    goldenLogResinBase: 8,
    goldenLogResinZoneGrowth: 1.6,
    groundSplitPieces: 2,
    pickupDelaySec: 0.7,
    autoCollectDelaySec: 0.7,
    autoCollectPullDurationSec: 0.22,
    treeNotchHeight: 1.0,  // 직접 치지 않은(도미노) 나무의 홈·부러짐 기본 높이 (m)
    felling: {
      notchMinY: 0.95, // 어디를 조준해도 홈은 서 있는 발밑 기준 이 높이에 파임 (m)
      notchMaxY: 1.10,
      maxSnowLift: 0.45, // 눈 위에 서 있으면 그만큼 홈도 올라감 (눈이 녹은 뒤 그루터기가 너무 길지 않게 제한)
      // 수평 강타 횡베기. 각도는 피벗의 rotation(rad), 위치는 m
      swing: {
        windupBaseSec: 0.42,   // 백스윙 (Lv.0)
        windupMinSec: 0.07,
        apexHoldSec: 0.06,
        strikeSec: 0.11,
        impactEmbedSec: 0.13,  // 히트스톱을 포함해 홈에 박혀 있는 시간
        hitstopSec: 0.06,
        recoverBaseSec: 0.30,  // 뽑아내기 + 대기 자세 복귀 (Lv.0)
        recoverMinSec: 0.05,
        pullFrac: 0.10 / 0.30, // 복귀 시간 중 자루 방향으로 뽑는 비율
      },
      rig: {
        rootPos: { x: 0.0, y: -0.34, z: 0.08 },  // chopRigRoot: 가슴·어깨 회전 중심
        gripPos: { x: 0.06, y: 0.0, z: -0.44 },  // gripPivot: 자루 끝을 쥔 손
        headReachM: 0.54,                        // gripPivot에서 도끼 머리까지
        leftHandM: 0.04,                         // 자루 끝에서 왼손(뒷손)까지
        rightHandM: 0.20,                        // 자루 끝에서 오른손(앞손)까지
        shoulder: { x: 0.34, y: -0.46, z: 0.22 }, // 좌우 대칭 어깨 기준점
        armBackRad: -(78 * Math.PI) / 180,
        armImpactRad: (8 * Math.PI) / 180,
        wristCockRad: -(36 * Math.PI) / 180,
        wristSnapRad: (10 * Math.PI) / 180,
        wristSnapFrom: 0.5,                      // 강타 구간의 이 시점부터 손목이 펴짐
        biteYawRad: -(36 * Math.PI) / 180,       // 임팩트에 몸을 튼 각도: 날이 나무로 파고들고 도끼 머리가 손에 가리지 않음
        coilPos: { x: 0.0, y: 0.06, z: -0.42 },  // 백스윙 동안 어깨를 내밀어 양팔이 화면에 남게 함
        trembleRad: (0.8 * Math.PI) / 180,
        pullM: 0.10,
        pullTwistRad: (6 * Math.PI) / 180,
        maxAimYawRad: (40 * Math.PI) / 180,      // 홈을 따라 몸을 돌리는 한계
        aimLift: { min: -0.22, max: 0.24 },      // 홈 높이에 맞춰 스윙 면을 올리고 내리는 한계 (m)
        bodyPitch: { min: -Math.PI / 3, max: Math.PI / 15 }, // 시선이 이 안에 있으면 스윙 면이 지면과 수평
        maxReachM: 2.4,
      },
      // 체중 이동. roll은 +가 오른쪽 기울임, yaw는 +가 오른쪽 회전
      windupRollRad: (2.2 * Math.PI) / 180,
      impactRollRad: -(3.2 * Math.PI) / 180,
      windupYawRad: (1.4 * Math.PI) / 180,
      stick: {
        baseChance: 0.22,       // P_base
        immuneTier: 3,          // T_immune (이 티어부터 박히지 않음)
        maxChance: 0.55,        // P_max
        goldenHardnessMult: 1.2,
        cooldownHits: 2,        // 한 번 박힌 뒤 다시 박히지 않는 타격 수
        baseReleaseSec: 4.0,    // D_base: 마지막 연타 뒤 이만큼 손을 놓고 있으면 힘없이 빠짐
        releaseReductionPerTier: 0.2,
        minReleaseMult: 0.35,
        inputGraceSec: 0.06,    // 박힌 순간의 같은 클릭이 바로 연타로 세지지 않게
        pullDamageMult: 0.35,
        tugsToFree: 5,          // 좌클릭 연타 횟수
        tugSec: 0.16,           // 연타 한 번의 잡아당김 모션
        angleDeg: 25,
        twistDeg: 15,
        pullSec: 0.28,
        slowReleaseSec: 0.4,
      },
      creak: { hpRatio: 0.18, leanMinDeg: 3, leanMaxDeg: 5, strips: 7 },
    },
    treeFallHoldSec: 0.3,   // 마지막 타격 후 쓰러지기 전 정적
    treeFallSec: 0.9,
    fellTrauma: 0.5,        // 마지막 한 방의 화면 흔들림
    // 나무가 땅을 때리는 흔들림: 가까울수록 크고 farM 밖에서는 farMult만 남음
    landShake: { trauma: 0.72, nearM: 4, farM: 18, farMult: 0.3 },
    pieceVisualScale: 0.75, // 장작 조각 표시 크기 (시야 가림 방지)
    splitOpenSec: 0.08, // 도끼가 박힌 뒤 토막이 결 따라 벌어지는 시간 (이후 조각 발사)
    // 모탕 스탠딩 작업: 홀드 게이지 강타
    blockWork: {
      queueRadiusM: 2.5,    // 이 반경 안의 토막을 대기 토막으로 봄
      // 설비가 해금되면 state.automation의 같은 이름 플래그를 true로 바꿔 홀드 강타 강제를 풂
      unlocks: {
        wedgeBypassUnlocked: false, // 강철 쐐기: 짧은 클릭(light)으로도 분할 가능
        autoSplitUnlocked: false,   // 해빙수 물레방아: 손으로 쪼갤 필요가 없어짐
      },
      // 회수·리필 T(L) = max(min, base / (1 + swing.speedPerLevel * L_axe))
      refillDelaySec: 0.35, // 분할 -> 다음 토막이 모탕에 '탁' 안착할 때까지
      refillMinSec: 0.30,
      pullMinSec: 0.14,
      refillHopSec: 0.22,   // 그중 토막이 모탕으로 날아오르는 시간
      exitDelaySec: 1.05,   // 마지막 조각이 땅에 떨어지고 도끼를 뽑는 것까지 보여주고 복귀
      tapBufferSec: 0.15,   // (쐐기 해금 후) 준비 전에 누른 짧은 클릭을 기억하는 시간
      abortLiftSec: 0.12,   // 너무 빨리 떼면 도끼가 살짝 들렸다 내려오는 시간
      // early·over는 한 번에 안 쪼개지고 2~3타에 끝나도록 최대 HP 비율로 제한
      weakHit: { minHpRatio: 0.34, maxHpRatio: 0.6 },
      camera: {
        enterSec: 0.25,
        backM: 1.25,        // 모탕 중심에서 플레이어 쪽으로 물러난 수평 거리
        heightM: 1.65,      // 모탕 윗면 기준 높이 (이때 모탕 윗면을 내려다보는 각도가 52.9도)
        pitchDeg: 52.5,
        parallaxDeg: 6,
        parallaxShiftM: 0.06,
        // 체중 이동: 충전하며 몸이 펴지고, 임팩트에 무릎이 굽혀지듯 침하
        chargePitchRad: [(1.0 * Math.PI) / 180, (4.5 * Math.PI) / 180], // 충전 0 → 1
        chargeRiseM: 0.05,
        impactPitchRad: -(5.0 * Math.PI) / 180, // 판정별 weight(최대 1)를 곱함
        impactDropM: 0.11,
        dipPressSec: 0.03,
        dipHoldSec: 0.10,     // 히트스톱 + 박힘이 끝날 때까지 눌린 채 유지
        dipReleaseSec: 0.28,
      },
      charge: {
        minReleaseProgress: 0.15, // 이보다 빨리 떼면 스윙이 나가지 않음
        gripSec: 0.16,      // 누르자마자 도끼가 들리기 시작하는 시간
        chargeSec: 1.3,     // T_charge
        kBase: 2.0,
        kPerLevel: 0.08,
        kMin: 1.15,
        center: 0.78,       // c
        perfectHalf: 0.045,
        perfectPerLevel: 0.10,
        perfectMaxHalf: 0.10,
        goodHalf: 0.13,
        goodPerLevel: 0.08,
        goodMaxHalf: 0.19,
        overSec: 0.15,      // 가득 찬 뒤 이 시간을 넘기면 힘이 빠져 저절로 내려침
        focusFrom: 0.65,    // 긴장 떨림 + 시야 집중 시작
        focusFovDeg: -3.5,
      },
      perfectFuelMult: 1.25,
      comboStep: 0.10,
      comboMaxBonus: 0.50,
      perfectFovPunchDeg: 4.5,
      perfectTrauma: 0.6,   // 흔들림은 값의 제곱이라 일반 강타(0.26)보다 확연히 큼
      // raiseSec: 정점에서 힘이 전환되는(과충전은 처지는) 시간, strikeSec: 내려치는 시간
      // embedSec: 히트스톱 뒤 날이 박혀 멈춘 시간 (hitstopSec + embedSec = 0.13), pullSec: 뽑아서 대기 자세로 복귀
      // minLift: 덜 모았어도 이만큼은 들고 침, weight: 카메라 침하·저역음 세기
      grades: {
        light: { damageMult: 1.0, minLift: 0.34, raiseSec: 0.06, strikeSec: 0.09, embedSec: 0.06, pullSec: 0.24, weight: 0.4, hitstopSec: 0.03, debrisMult: 0.7 },
        early: { damageMult: 0.55, minLift: 0.3, raiseSec: 0.04, strikeSec: 0.11, embedSec: 0.07, pullSec: 0.28, weight: 0.6, hitstopSec: 0.06, debrisMult: 0.6 },
        good: { minLift: 0, raiseSec: 0.04, strikeSec: 0.11, embedSec: 0.07, pullSec: 0.28, weight: 1, hitstopSec: 0.06, debrisMult: 1.5 },
        perfect: { minLift: 0, raiseSec: 0.04, strikeSec: 0.11, embedSec: 0.02, pullSec: 0.28, weight: 1.25, hitstopSec: 0.11, debrisMult: 1.7 },
        over: { damageMult: 0.55, minLift: 0, raiseSec: 0.17, strikeSec: 0.15, embedSec: 0.07, pullSec: 0.28, weight: 0.5, hitstopSec: 0.06, debrisMult: 0.35 },
      },
    },
    swing: {
      // T(L) = max(min, base / (1 + speedPerLevel * L)). 정점 멈칫과 타격은 레벨과 무관하게 고정
      windupBaseSec: 0.34,
      windupMinSec: 0.055,
      apexHoldSec: 0.05,
      strikeSec: 0.10,
      embedSec: 0.05,         // 히트스톱이 끝난 뒤 박힌 채 멈춘 시간
      recoveryBaseSec: 0.24,  // 위로 뽑아 올리며 대기 자세 복귀
      recoveryMinSec: 0.04,
      speedPerLevel: 0.16,
      // 휘두르는 동안의 카메라 (원목 토막내기)
      camera: {
        raisePitchRad: (2.5 * Math.PI) / 180,
        raiseM: 0.03,
        impactPitchRad: -(3.2 * Math.PI) / 180,
        impactDropM: 0.07,
      },
      hitstopSec: 0.05,
      glanceHitstopSec: 0.02,
      // 타격 종류별 월드 전체 정지 시간 (초)
      worldHitstop: { hit: 0.05, break: 0.07, fell: 0.12 },
    },
    /**
     * 수직 오버헤드 강타 리그 (원목 토막내기 + 모탕 쪼개기 공용, 벌목 리그와 별개). 각도 rad, 위치 m
     * arc(어깨 회전)와 wrist(손목)는 +가 머리 뒤로 들기, -가 아래로 찍기
     */
    overheadRig: {
      rootPos: { x: 0.0, y: -0.22, z: -0.06 },  // verticalChopRigRoot: 양어깨 중앙 회전축
      gripPos: { x: 0.0, y: -0.06, z: -0.46 },  // verticalGripPivot: 자루 끝을 쥔 손
      headReachM: 0.55,                         // 자루 끝에서 도끼 머리까지
      leftHandM: 0.04,                          // 자루 끝에서 왼손까지
      rightHandM: 0.22,                         // 자루 끝에서 오른손까지
      rightHandSlideM: 0.10,                    // 임팩트에 오른손이 미끄러져 모이는 곳
      slideFrom: 0.5,                           // 강타 구간의 이 시점부터 미끄러짐
      wristSnapFrom: 0.45,
      armLengthM: 0.42,                         // 장갑 + 소매 고정 길이 (절대 늘어나지 않음)
      shoulder: { x: 0.62, y: -0.12, z: 0.38 }, // 회전축 기준 좌우 어깨. 팔꿈치가 화면 아래 양쪽으로 빠짐
      elbowFlare: 0.3,                          // 소매 끝이 보여서 팔꿈치를 화면 밖으로 뺄 때 비스듬히 벌리는 비율
      highHandM: 0.09,                          // 손이 눈보다 이만큼 높아지면 팔꿈치를 옆으로 빼기 시작
      sleeveRadiusM: 0.056,
      shoulderFollow: 0.55,                     // 어깨가 arc를 따라 도는 비율
      // 들어 올리는 동안 회전축을 옮겨 쥔 손이 화면에 남고 소매 끝은 화면 밖에 있게 함
      raiseOffset: { from: { y: -0.14, z: 0.16 }, to: { y: -0.11, z: -0.40 } },
      maxReachM: 2.6,
      minAimDownRad: (28 * Math.PI) / 180,      // 대상이 없을 때 허공을 찍는 최소 내림각
      block: {
        arcRad: [(35 * Math.PI) / 180, (118 * Math.PI) / 180],  // 충전 0 → 1
        wristRad: [(10 * Math.PI) / 180, (32 * Math.PI) / 180],
        arcImpactRad: -(14 * Math.PI) / 180,
        wristImpactRad: -(8 * Math.PI) / 180,
        tremorFrom: 0.72,
        tremorRad: (0.6 * Math.PI) / 180,
        overDroopRad: (12 * Math.PI) / 180,     // 과충전으로 힘이 빠져 처지는 각도
        tipDistM: 1.12,                         // 임팩트에 눈에서 날끝까지 보이는 거리
        approachYawRad: 0,
        pullM: 0.07,                            // 뽑을 때 뒤로 당기는 거리
        pullFrac: 0.10 / 0.28,
      },
      log: {
        arcRad: [(20 * Math.PI) / 180, (92 * Math.PI) / 180],
        wristRad: [0, (24 * Math.PI) / 180],
        coil: (92 - 35) / (118 - 35),           // raiseOffset 비율: 모탕 충전에서 같은 각도일 때와 맞춤
        arcImpactRad: -(16 * Math.PI) / 180,
        wristImpactRad: -(6 * Math.PI) / 180,
        leanRad: (12 * Math.PI) / 180,          // 사선 V-컷이 좌우로 번갈아 기우는 각도
        tipDistM: 1.12,
        approachYawRad: (14 * Math.PI) / 180,   // 얕은 각도에서 손이 도끼 머리를 가리지 않게 살짝 비껴 섬
        pryRad: (12 * Math.PI) / 180,           // 위로 힘주어 뽑아 올리는 각도
        pullFrac: 0.09 / 0.24,
      },
    },
    axeTierProfiles: {
      0: { tier: 0, name: '손도끼', shockwaveRadius: 0, fireSparks: false, minSplitPieces: 2, cameraTraumaMult: 0.95 },
      1: { tier: 1, name: '철 양손 도끼', shockwaveRadius: 2.2, fireSparks: false, minSplitPieces: 2, cameraTraumaMult: 1.22 },
      2: { tier: 2, name: '강철 도끼', shockwaveRadius: 2.8, fireSparks: true, minSplitPieces: 4, cameraTraumaMult: 1.35 },
      3: { tier: 3, name: '화염 도끼', shockwaveRadius: 3.4, fireSparks: true, minSplitPieces: 4, cameraTraumaMult: 1.48 },
    },
    dominoBaseDamage: 60,
    dominoTierGrowth: 1.45,
    dominoReach: 5.6,
    dominoWidth: 2.1,
    dominoImpactRadius: 2.6,
    bucking: {
      sideAngleDeg: 45,   // 시선과 원목 축의 각도가 이 값 이상이면 측면 접근 (사선 V-컷)
      roundSpinRad: Math.PI * 1.5, // 잘린 토막이 세워지며 착지할 때까지 도는 각도
      roundSpinRadPerSec: 8.4,
    },
    roundBuckSpeedMin: 0.8, // 플레이어 반대쪽(옆)으로 밀리는 속도
    roundBuckSpeedMax: 1.2,
    roundBuckAxialSpeed: 1.7, // 절단면 바깥쪽으로 튕기는 속도
    roundBuckUpVelMin: 2.9,
    roundBuckUpVelMax: 3.6,
    roundBounceRestitution: 0.46,
    roundBounceFriction: 0.58,
  },

  // hardness = H_tree (도끼 박힘 수식), recoilMult = 타격 반동, dustMult = 톱밥 양
  // sound: rate = 녹음음 재생 속도, gain = 음량, bodyHz/bodySec/bodyGain = 저음 울림, layer = 수종 고유 소리
  treeSpecies: {
    pine: {
      id: 'pine',
      name: '소나무',
      tier2Name: '설산 침엽수',
      hpMult: 1.0,
      hardness: 1.0,
      trunkHpMult: 1.0,
      roundHpMult: 1.0,
      baseRounds: 2,
      roundTierGrowth: 0,
      maxRounds: 4, // 티어 4 = 거대 황금 고목 전용
      fuelMult: 1.0,
      splitEfficiency: 1.0,
      stumpHpMult: 1.0,
      recoilMult: 1.0,
      dustMult: 1.0,
      sound: { rate: 1.0, gain: 1.0, bodyHz: 116, bodySec: 0.076, bodyGain: 0.24, layer: null },
    },
    birch: {
      id: 'birch',
      name: '자작나무',
      hpMult: 0.65,
      hardness: 0.5,
      trunkHpMult: 0.75,
      roundHpMult: 0.85,
      baseRounds: 1,
      roundTierGrowth: 1.0,
      maxRounds: 2,
      fuelMult: 0.8,
      splitEfficiency: 1.15,
      stumpHpMult: 0.75,
      recoilMult: 0.8,
      dustMult: 0.8,
      sound: { rate: 1.28, gain: 0.8, bodyHz: 165, bodySec: 0.05, bodyGain: 0.12, layer: 'rustle' },
      drop: { item: 'birch_bark', chance: 0.35 },
    },
    oak: {
      id: 'oak',
      name: '굵은 참나무',
      hpMult: 1.8,
      hardness: 1.6,
      trunkHpMult: 1.35,
      roundHpMult: 1.25,
      baseRounds: 3,
      roundTierGrowth: 0.5,
      maxRounds: 4,
      fuelMult: 1.45,
      splitEfficiency: 0.9,
      stumpHpMult: 1.1,
      recoilMult: 1.5,
      dustMult: 0.9,
      sound: { rate: 0.76, gain: 1.05, bodyHz: 84, bodySec: 0.17, bodyGain: 0.3, layer: 'boom' },
    },
    deadwood: {
      id: 'deadwood',
      name: '고사목',
      hpMult: 0.55,
      hardness: 0.4,
      trunkHpMult: 0.65,
      roundHpMult: 0.6,
      baseRounds: 1,
      roundTierGrowth: 0,
      maxRounds: 1,
      fuelMult: 1.9,
      splitEfficiency: 1.5,
      stumpHpMult: 0.55,
      recoilMult: 0.85,
      dustMult: 2.6,
      sound: { rate: 1.18, gain: 0.8, bodyHz: 140, bodySec: 0.05, bodyGain: 0.12, layer: 'crack' },
      drop: { item: 'dry_tinder', chance: 0.35 },
    },
    charred: {
      id: 'charred',
      name: '벼락 맞은 탄화목',
      rare: true,
      hpMult: 1.5,
      hardness: 1.3,
      trunkHpMult: 1.2,
      roundHpMult: 1.0,
      baseRounds: 2,
      roundTierGrowth: 0.5,
      maxRounds: 3,
      fuelMult: 2.1,
      splitEfficiency: 1.1,
      stumpHpMult: 1.0,
      regrowTimeMult: 6, // 일반 나무보다 다시 자라는 시간이 몇 배 긴지
      recoilMult: 1.15,
      dustMult: 0.6,
      sound: { rate: 0.9, gain: 0.85, bodyHz: 104, bodySec: 0.09, bodyGain: 0.24, layer: 'ember' },
      drop: { item: 'charred_core', chance: 1 },
    },
    ironwood: {
      id: 'ironwood',
      name: '서리 철목',
      rare: true,
      hpMult: 2.8,
      hardness: 2.4,
      trunkHpMult: 1.8,
      roundHpMult: 1.6,
      baseRounds: 2,
      roundTierGrowth: 0.5,
      maxRounds: 3,
      fuelMult: 1.7,
      splitEfficiency: 0.85,
      stumpHpMult: 1.5,
      regrowTimeMult: 12,
      recoilMult: 1.7,
      dustMult: 0.4,
      sound: { rate: 0.85, gain: 0.5, bodyHz: 96, bodySec: 0.08, bodyGain: 0.2, layer: 'metal' },
      drop: { item: 'ironwood_core', chance: 1 },
    },
  },

  // 나무에서 떨어지는 특수·한정 아이템. kindling이 있으면 [E]로 장작을 넣을 때 한 개씩 함께 투입됨
  rareItems: {
    birch_bark: {
      name: '자작나무 껍질',
      color: '#f3e3c3',
      desc: '장작과 함께 넣으면 불이 확 붙어 연료 +15%, 6초간 해빙 1.6배',
      kindling: { timer: 'igniteTimer', durationSec: 6, fuelRatio: 0.15, meltMult: 1.6, burnMult: 1 },
    },
    dry_tinder: {
      name: '마른 불쏘시개',
      color: '#ffb35c',
      desc: '장작과 함께 넣으면 30초간 연료 소모 절반',
      kindling: { timer: 'tinderTimer', durationSec: 30, fuelRatio: 0, meltMult: 1, burnMult: 0.5 },
    },
    charred_core: { name: '천연 탄화 심재', color: '#ff5a36', desc: '벼락 맞은 탄화목의 한정 재료 (사용처 준비 중)' },
    ironwood_core: { name: '철목 심재', color: '#8fd4ff', desc: '서리 철목의 한정 재료 (사용처 준비 중)' },
  },
  rareLootHoldSec: 1.1, // 바닥에서 빛나다가 끌려오기 시작할 때까지

  hearth: {
    startFuel: 90,            // 새 게임 시작 연료 (1단계 최대 100)
    // 연료가 바닥나도 남는 잔열 비율 (단계별). 연료 0부터 residualDecayMaxSec 동안 0까지 선형 감쇠
    minResidualRatio: [0.35, 0.22, 0.10, 0.05, 0.02],
    residualDecayMaxSec: 180,
    ignitionBurnMult: 0.5,    // 장작에 불이 붙는 중에는 연료가 이 배율로 탐
    meltRateCapRatio: 0.15,   // HUD 해빙 속도 상한 = pi * R^2 * 이 값 (m²/s)
    boilerScale: 0.62,        // 5단계 증기 보일러 모델 크기
    boilerView: { dist: 5.2, pitch: -0.12 }, // 5단계 미리보기 시작 시점: 화로 앞 거리(m)와 내려다보는 각
    fuelRatioWeight: 0.65,
    heatPowerPerLevel: 0.18,
    heatRadiusPerLevel: 0.08,
    overchargeFuelThreshold: 0.5,
    overchargeMaxRadiusBonus: 0.22,
    stagnationClearedThreshold: 0.95,
    waveRadiusMult: 1.35,
    falloffExponent: 1.35,
    meltRateCoeff: 0.055,
    baseFuelBurnPerSec: 1.45,
    stageFuelBurnGrowth: 2.15,
    baseOverdrivePerPiece: 4.5,
    critOverdriveBonus: 2.0,
    overdriveChargePerLevel: 0.14,
    stokePulseDurationSec: 6.0,
    stokePulseMaxRadiusBonus: 0.18,
    tossIntervalSec: 0.06,
    flareDurationSec: 0.35,
    flareFlameScale: 1.55,
    feverDurationSec: 8.0,
    feverAxePowerMult: 1.5,
    feverCharcoalFuelMult: 1.5,
    fireboxDoorOpenMinSec: 0.65,
    bellowsPumpsToFill: 6,    // 1회 당김 = 남은 격차 / (6 - 이미 한 횟수) = 처음 격차의 1/6씩
    bellowsPumpHoldSec: 4.0,  // 이만큼 손을 놓으면 횟수가 풀림 (당겨 올린 화력은 그대로)
    bellowsDurationSec: 10.0,
    bellowsCooldownSec: 25.0,
    bellowsMinFuelRatio: 0.20,
    bellowsMeltMult: 2.0,
    bellowsEmberSpeedMult: 2.0,
    bellowsPumpAnimSec: 0.32, // 한 번 누르고 되돌아오는 시간. 이 동안 누른 [E]는 이어서 실행
    fireboxDoorHoldSec: 1.1, // 마지막 장작이 들어간 뒤 안을 볼 수 있게 문을 열어두는 시간
    // 열원 단계에 맞춰 바뀌는 산소 공급 장치
    oxygenDevices: {
      bellows: { name: '풀무', fromStage: 1 },
      damper: { name: '댐퍼', fromStage: 3 },
      valve: { name: '밸브', fromStage: 4 },
    },
  },

  // 화구에 실제로 쌓여 타는 장작. 연료량은 넣는 즉시 전부 들어가고, 수종 특성은 보너스만 있음
  combustion: {
    maxLogs: 12,            // 화구에 보이는 장작 수 (오브젝트 풀 크기)
    maxQueue: 24,           // 자리가 나면 이어서 올라갈 대기 장작 (speciesQueue)
    igniteSec: 11,          // 장작에 불이 붙고 currentHeat가 targetHeat까지 자연히 오르는 시간
    hotBedIgniteMult: 0.25, // 대기열에서 이글거리는 불 위로 올라간 장작은 금방 붙음
    burnSec: 36,            // 불이 붙은 뒤 재가 될 때까지
    phases: { smolder: 0.15, char: 0.55, ember: 0.88 }, // burnProgress 구간 경계
    waveFullChargeSec: 40,  // 폭염 게이지 0 -> 100%를 쿨타임 몇 초로 볼지 (송진 파열 단축 환산)
    traits: {
      pine: {
        popIntervalSec: 6,
        popRatePerExtraLog: 0.08,
        popJitter: 0.5,
        surgeSec: 1.5,
        surgePower: 0.20,
        basePopCdReduce: 0.8,
      },
      birch: { igniteMult: 0.5, smokeMult: 0.15 },
      oak: { afterglowSec: 30, decayMult: 0.65 },
      deadwood: { burnMult: 0.55, peakPower: 0.30, peakSec: 4 },
      charred: { burnMult: 1.5, glowPower: 0.30 },
      ironwood: { burnMult: 1.6, glowPower: 0.40 },
    },
  },

  // 화력(heatRatio 0~1)에 반응하는 무쇠 적열 · 경계 수증기 · 불티 · 화로 소리
  heatFx: {
    topFlameFrom: 0.72, // 이 화력부터 HUD 유리관 꼭대기로 불꽃이 분출
    redHot: {
      fromStage: 3,
      warmAt: 0.35,           // 여기까지는 어두운 무쇠 그대로
      hotAt: 0.85,            // 여기부터 밝은 주황 적열
      darkColor: 0x4a0e00,
      hotColor: 0xb82500,
      maxColor: 0xff5a14,
      hotIntensity: 0.42,     // hotAt에서의 발광 세기
      maxIntensity: 0.82,     // 최대 화력 / 백열 연소
      pulse: 0.14,            // 최대 적열일 때 맥동 폭 (화구 조명과 같은 박자)
      pulseHz: 0.55,
      heatRate: 0.8,          // 무쇠가 달아오르는 속도 (1/초)
      overburnHeatRate: 2.6,
      coolRate: 0.28,         // 식는 속도: 달아오를 때보다 느림
    },
    steam: {
      minDepth: 0.05,
      maxDepthRatio: 0.75,    // 처음 적설의 75% 아래로 줄어든 칸만 녹는 중인 경계로 봄
      minPoints: 4,
      maxPoints: 8,
      intervalSec: 0.75,
      heatRateBonus: 1.0,
      overburnRateMult: 1.8,
      riseMin: 0.8,
      riseMax: 1.6,
    },
    sparks: {
      pine: { count: 60, sec: 0.35, speedMin: 5, speedMax: 9 },
      pump: { count: 14, countPerPump: 12, sec: 0.22, speedMin: 3.5, speedMax: 6, speedPerPump: 0.6 },
      overburn: { count: 320, sec: 1.3, speedMin: 7, speedMax: 13 },
    },
    sound: {
      refDist: 5,             // 이 거리에서 소리가 절반
      maxDist: 32,
      roarCutoffMin: 180,
      roarCutoffMax: 620,
      roarMinHeat: 0.05,      // 화력이 이보다 낮거나 불씨가 완전히 꺼지면 웅웅 소리 없음
      roarGainMin: 0.1,
      roarGainMax: 0.42,
      crackleSlowSec: 1.5,    // 화력 0일 때 평균 간격
      crackleFastSec: 0.32,   // 화력 1일 때 평균 간격
      crackleGain: 0.85,
      tickMinHz: 2400,
      tickMaxHz: 3800,
      tickGain: 0.055,
      tickMinStrain: 0.06,    // 화력과 무쇠 온도 차이가 이보다 클 때만 울림
      tickPerSec: 3.2,        // 초당 횟수 = tickPerSec * 온도 차이
      tickMinGapSec: 0.4,
      sizzleGainMin: 0.04,
      sizzleGainMax: 0.09,
      sizzleRange: 6,         // 해빙 경계에서 이 거리까지 들림
    },
  },

  // 캐낸 고철 더미는 시간이 지나면 다시 쌓이고, 캘수록 매장량이 늘어남
  scrapVein: {
    respawnSec: 240,
    playerClearM: 3,       // 플레이어가 이보다 가까우면 비킬 때까지 기다림
    richnessPerHarvest: 0.15,
    maxRichness: 2.5,
    popSec: 0.45,
  },
  beacon: {
    baseRadius: 4.5,
    radiusPerLevel: 0.6,
    heatEfficiency: 0.24,
  },

  smelting: {
    baseScrapPerSteel: 5,
    minScrapPerSteel: 2,
    fuelCostPerSteel: 80,
    minFuelPerSteel: 30,
  },

  relics: {
    relic_bellows: { heatPowerMult: 0.25 },
    relic_whetstone: { axePowerMult: 0.30 },
    relic_resin_tap: { critResinBonus: 2, critMultBonus: 0.25 },
    relic_sled_runner: { trunkCapBonus: 1, allowTrunkSprint: true },
    relic_fur_gloves: { firewoodCapBonus: 8, pickupRadiusBonus: 1.2 },
    relic_slag_crucible: { smeltScrapDiscount: 1, smeltFuelDiscount: 20 },
    relic_pine_cone: { treeRegrowSpeedBonus: 0.45 },
    relic_thermos: { walkSpeedMult: 0.15, snowSlowReduction: 0.35 },
    relic_blast_cap: { canisterRadiusBonus: 2.5, overdriveBonusMult: 0.30 },
  },

  automation: {
    wedgeBasePeriodSec: 4.5,
    wedgeSpeedPerLevel: 0.22,
    dozerWidth: 3.5,
    dozerBaseMeltPerSec: 0.45,
    dozerPowerPerLevel: 0.25,
  },

  // 비버 일꾼단 (최대 3마리): 모든 수종 벌목만 맡음 (운반·절단은 플레이어 몫)
  // 열일(GNAW) · 농땡이(SLACK) · 낮잠(SLEEP) · 불 쬐기/떨기(WARM) · 배고픔 파업(STRIKE) 상태 머신
  beaver: {
    // 얼어붙은 눈더미: 반경 안 평균 눈 깊이가 기준 이하로 녹으면 자동 구출
    rescue: { x: -6.4, z: -5.8, radiusM: 2.2, thawDepthM: 0.18, sampleStepM: 0.55, checkSec: 0.5 },
    maxCount: 3,              // 구출 1마리 + 동료 영입 2
    baseSpeed: 1.55,          // m/s
    speedPerHarnessLv: 0.10,  // 이동 속도 = baseSpeed * (1 + 0.10 * 멜빵) * 온기 * 열일
    baseGnawDps: 2.6,
    gnawGrowth: 1.18,         // 갉기 DPS = baseGnawDps * 1.18^덧니 * 온기 * 열일
    gnawTickSec: 0.45,        // 이 간격마다 한 입씩 피해 + 나무칩
    gnawReachM: 1.1,          // 나무 밑동 앞 이 거리에서 갉음
    gnawNotchY: 0.62,         // 비버가 처음 갉는 나무의 홈 높이 (m, 입 높이)
    warmth: {
      hotRatio: 0.70,         // 화력 이상이면 신남 버프
      hotMult: 1.25,
      normalMult: 1.0,
      shiverBelow: 0.15,      // 화력이 이 아래로 떨어지면 작업 중단·화로 앞에서 떨기
      resumeAt: 0.22,         // 이만큼 회복해야 다시 일하러 감
    },
    shiverRing: { minM: 2.5, maxM: 3.5 },
    strikeRing: { minM: 3.6, maxM: 4.4 }, // 파업 농성 자리 (화로 북쪽 반원)
    workSnowDepthM: 0.65,     // 이보다 얕은 곳의 나무만 벰
    // 포만감 (1 = 배부름, 0 = 파업)
    hunger: {
      gnawDrainPerSec: 1 / 160,   // 갉는 동안 (약 3분 일하면 배고파 파업)
      moveDrainPerSec: 1 / 400,   // 걷는 동안
      lowWarn: 0.25,              // 이 아래면 머리 위에 '배고파'
      feedGain: 0.6,              // 먹이 한 번
      feedCost: { firewood: 3 },  // 장작(나무껍질) 간식
      overfeedFrom: 0.5,          // 이만큼 이상 찬 상태에서 또 먹이면 과식
      overfedNapChance: 0.75,     // 과식 후 다음 벌목 뒤 낮잠 확률
    },
    // 체력 (0이 되면 그 자리에서 낮잠)
    energy: {
      workDrainPerSec: 1 / 160,   // 갉기·걷기 중 소모 (멜빵이 줄여 줌)
      harnessDrainCut: 0.06,      // 멜빵 Lv당 소모 -6%
      sleepSec: 14,
      napAfterFellChance: 0.05,   // 평소에도 가끔 쓰러뜨린 뒤 꾸벅
    },
    slack: { afterFellChance: 0.3, minSec: 4, maxSec: 8, helmetCutPerLv: 0.25 }, // 안전모 Lv당 농땡이 확률 -25%
    cozy: { afterFellChance: 0.25, minSec: 5, maxSec: 8 },   // 화력 0.70 이상이면 가끔 불 쬐러 감
    noTreeRestSec: 5,           // 벨 나무가 없을 때 농땡이/불 쬐기 후 다시 찾음
    wake: { reachM: 2.6, reactSec: 0.9, hustleSec: 25, hustleMult: 1.3 }, // [E]로 깨우면 열일 모드
    eatSec: 1.4,
    helmet: { resinChancePerLv: 0.12 }, // 벌목마다 송진 확률
    waitFallSec: 4,           // 쓰러뜨린 나무를 지켜보는 최대 시간
    arriveM: 0.18,            // 목표 지점 도착 판정
    turnRate: 9,              // rad/s
    // 화로·설비 둘레를 피하는 간단한 반발 (A* 없음)
    avoid: { marginM: 1.1, strength: 1.6, treeRadiusM: 0.55 },
    stuck: { checkSec: 5, minProgressM: 0.5, sidestepSec: 1.2, approachMaxSec: 20 }, // approachMaxSec: 이만큼 다가가도 못 갉으면 다른 나무로
    spawnScatterM: 0.8,
    spawnPos: { x: 4.2, z: -3.4 }, // 새로 영입한 동료가 나타나는 자리
    gnawSoundDb: -8,          // 플레이어 도끼질보다 작게
    soundFalloffM: 18,        // 이 거리면 거의 안 들림
  },

  blizzard: {
    intervalSec: 240,
    warningSec: 15,
    durationSec: 30,
    resnowRatePerSec: 0.015,
  },
});

export const SNOW_SHALLOW_DEPTH = BALANCE.movement.snowShallowDepth;
export const SNOW_BARRIER_DEPTH = BALANCE.movement.snowBarrierDepth;

/**
 * 보유 유물 배열로부터 통합 보너스 계수 계산 (순수 함수)
 */
export function getRelicModifiers(relicIds = []) {
  const mods = {
    heatPowerMult: 1.0,
    axePowerMult: 1.0,
    critResinBonus: 0,
    critMultBonus: 0,
    trunkCapBonus: 0,
    allowTrunkSprint: false,
    firewoodCapBonus: 0,
    pickupRadiusBonus: 0,
    smeltScrapDiscount: 0,
    smeltFuelDiscount: 0,
    treeRegrowSpeedBonus: 0,
    walkSpeedMult: 1.0,
    snowSlowReduction: 0,
    canisterRadiusBonus: 0,
    overdriveBonusMult: 1.0,
  };

  if (!Array.isArray(relicIds)) return mods;
  for (const id of relicIds) {
    const def = BALANCE.relics[id];
    if (!def) continue;
    if (def.heatPowerMult) mods.heatPowerMult += def.heatPowerMult;
    if (def.axePowerMult) mods.axePowerMult += def.axePowerMult;
    if (def.critResinBonus) mods.critResinBonus += def.critResinBonus;
    if (def.critMultBonus) mods.critMultBonus += def.critMultBonus;
    if (def.trunkCapBonus) mods.trunkCapBonus += def.trunkCapBonus;
    if (def.allowTrunkSprint) mods.allowTrunkSprint = true;
    if (def.firewoodCapBonus) mods.firewoodCapBonus += def.firewoodCapBonus;
    if (def.pickupRadiusBonus) mods.pickupRadiusBonus += def.pickupRadiusBonus;
    if (def.smeltScrapDiscount) mods.smeltScrapDiscount += def.smeltScrapDiscount;
    if (def.smeltFuelDiscount) mods.smeltFuelDiscount += def.smeltFuelDiscount;
    if (def.treeRegrowSpeedBonus) mods.treeRegrowSpeedBonus += def.treeRegrowSpeedBonus;
    if (def.walkSpeedMult) mods.walkSpeedMult += def.walkSpeedMult;
    if (def.snowSlowReduction) mods.snowSlowReduction = Math.min(0.75, mods.snowSlowReduction + def.snowSlowReduction);
    if (def.canisterRadiusBonus) mods.canisterRadiusBonus += def.canisterRadiusBonus;
    if (def.overdriveBonusMult) mods.overdriveBonusMult += def.overdriveBonusMult;
  }
  return mods;
}

/** 비버 온기 배율: 화력 0.70 이상 신남 1.25, 그 아래 1.0 (떨기 구간은 상태 머신이 처리) */
export function getBeaverWarmthMult(heatRatio = 0) {
  const { hotRatio, hotMult, normalMult } = BALANCE.beaver.warmth;
  return heatRatio >= hotRatio ? hotMult : normalMult;
}

/** 떨기 상태 판정 (내려갈 땐 0.15 미만, 다시 일하려면 0.22 이상) */
export function isBeaverShivering(heatRatio = 0, wasShivering = false) {
  const { shiverBelow, resumeAt } = BALANCE.beaver.warmth;
  return wasShivering ? heatRatio < resumeAt : heatRatio < shiverBelow;
}

/** 이동 속도 = baseSpeed * (1 + 0.10 * 멜빵 Lv) * 온기 * (열일 모드 1.3) */
export function getBeaverSpeed(harnessLv = 0, heatRatio = 0, hustle = false) {
  const { baseSpeed, speedPerHarnessLv, wake } = BALANCE.beaver;
  return baseSpeed * (1 + speedPerHarnessLv * harnessLv) * getBeaverWarmthMult(heatRatio) * (hustle ? wake.hustleMult : 1);
}

/** 갉기 DPS = baseGnawDps * 1.18^덧니 Lv * 온기 * (열일 모드 1.3) */
export function getBeaverGnawDps(teethLv = 0, heatRatio = 0, hustle = false) {
  const { baseGnawDps, gnawGrowth, wake } = BALANCE.beaver;
  return baseGnawDps * Math.pow(gnawGrowth, teethLv) * getBeaverWarmthMult(heatRatio) * (hustle ? wake.hustleMult : 1);
}

/** 체력 소모율 (초당) = workDrainPerSec * (1 - 0.06 * 멜빵 Lv), 최소 40% */
export function getBeaverEnergyDrain(harnessLv = 0) {
  const { workDrainPerSec, harnessDrainCut } = BALANCE.beaver.energy;
  return workDrainPerSec * Math.max(0.4, 1 - harnessDrainCut * harnessLv);
}

/** 벌목 뒤 농땡이 확률 = 0.3 * (1 - 0.25 * 안전모 Lv), 최소 0 */
export function getBeaverSlackChance(helmetLv = 0) {
  const { afterFellChance, helmetCutPerLv } = BALANCE.beaver.slack;
  return afterFellChance * Math.max(0, 1 - helmetCutPerLv * helmetLv);
}

/** 벌목마다 송진 확률 = 0.12 * 안전모 Lv */
export function getBeaverResinChance(helmetLv = 0) {
  return BALANCE.beaver.helmet.resinChancePerLv * helmetLv;
}

/** 일꾼 수: 구출 전 0, 구출 후 1 + 동료 영입 Lv (최대 3) */
export function getBeaverCount(rescued, crewLv = 0) {
  return rescued ? Math.min(BALANCE.beaver.maxCount, 1 + crewLv) : 0;
}

/** 비버가 벨 수 있는 나무인지 (모든 수종, 거대 황금 고목만 제외) */
export function isBeaverWorkTree(tree) {
  return tree.state === 'standing' && !tree.isGoldenGiant;
}

/**
 * 원목을 플레이어 앞에 가로로 놓는 자리. 길이 축은 우측 벡터 (cos yaw, -sin yaw)와 평행하고 가까운 쪽부터 채움.
 * 음수 index는 플레이어 뒤쪽
 */
export function getTrunkDropSlot(player, index, radius) {
  const { trunkBaseDist, trunkGap } = BALANCE.carry.drop;
  const row = index < 0 ? -index - 1 : index;
  const dist = (index < 0 ? -1 : 1) * (trunkBaseDist + row * (radius * 2 + trunkGap));
  return { x: player.x + Math.sin(player.yaw) * dist, z: player.z + Math.cos(player.yaw) * dist, rotY: -player.yaw };
}

/** 토막을 플레이어 앞에 가로 한 줄로 놓는 자리 (한 줄이 차면 뒤에 새 줄) */
export function getRoundDropSlot(player, index, count, radius) {
  const { roundBaseDist, roundGap, roundsPerRow } = BALANCE.carry.drop;
  const step = radius * 2 + roundGap;
  const row = Math.floor(index / roundsPerRow);
  const inRow = Math.min(roundsPerRow, count - row * roundsPerRow);
  const dist = roundBaseDist + row * step;
  const side = ((index % roundsPerRow) - (inRow - 1) / 2) * step;
  return {
    x: player.x + Math.sin(player.yaw) * dist + Math.cos(player.yaw) * side,
    z: player.z + Math.cos(player.yaw) * dist - Math.sin(player.yaw) * side,
  };
}

/** 고철 더미 매장량: floor(base * min(2.5, 1 + 0.15 * 캔 횟수)) */
export function getScrapVeinAmount(baseAmount, harvests = 0) {
  const { richnessPerHarvest, maxRichness } = BALANCE.scrapVein;
  return Math.floor(baseAmount * Math.min(maxRichness, 1 + richnessPerHarvest * harvests));
}

/**
 * 5.1 Stage 4+ 강철 주괴 제련 비용 계산
 */
export function getSmeltRecipe(hearthStage = 4, relicIds = []) {
  const mods = getRelicModifiers(relicIds);
  const stageDiscount = hearthStage >= 5 ? 1 : 0;
  const scrapCost = Math.max(
    BALANCE.smelting.minScrapPerSteel,
    BALANCE.smelting.baseScrapPerSteel - stageDiscount - mods.smeltScrapDiscount
  );
  const fuelCost = Math.max(
    BALANCE.smelting.minFuelPerSteel,
    BALANCE.smelting.fuelCostPerSteel - mods.smeltFuelDiscount
  );
  return { scrapCost, fuelCost };
}

/**
 * 2.1 기본 걷기 속도 (m/s)
 * V_walk(L_boot) = 4.6 * (1 + 0.08 * L_boot)
 */
export function getWalkSpeed(bootLevel = 0, relicIds = []) {
  const mods = getRelicModifiers(relicIds);
  return BALANCE.movement.baseWalkSpeed * (1 + BALANCE.movement.bootSpeedPerLevel * Math.max(0, bootLevel)) * mods.walkSpeedMult;
}

export function getSprintMultiplier() {
  return BALANCE.movement.sprintMult;
}

/**
 * 2.1 원목 운반 중 이동 속도 배율 (기본 0.78x, 업그레이드 시 1.0x까지 회복)
 */
export function getTrunkCarrySpeedFactor(carryingTrunk = false, haulLevel = 0) {
  if (!carryingTrunk) return 1.0;
  return Math.min(
    1.0,
    BALANCE.movement.trunkCarryPenaltyBase +
      BALANCE.movement.trunkCarryPenaltyRecoveryPerLevel * Math.max(0, haulLevel)
  );
}

/**
 * 2.1 깊은 눈 감속 및 물리 차단 계수
 * <= 0.18m: 1.0, 0.18~0.72m: 선형 감속 (1.0 -> 0.42), >= 0.72m: 0.0 (이동 차단)
 */
export function getSnowSpeedMultiplier(snowDepth = 0, relicIds = []) {
  if (snowDepth <= SNOW_SHALLOW_DEPTH) return 1.0;
  if (snowDepth >= SNOW_BARRIER_DEPTH) return 0.0;
  const mods = getRelicModifiers(relicIds);
  const ratio = (snowDepth - SNOW_SHALLOW_DEPTH) / (SNOW_BARRIER_DEPTH - SNOW_SHALLOW_DEPTH);
  return 1.0 - BALANCE.movement.snowSlowMaxPenalty * (1 - mods.snowSlowReduction) * ratio;
}

/**
 * 2.2 원목 운반 한도 (초반 1개 -> 최대 5개 + 유물)
 */
export function getMaxCarryTrunks(haulLevel = 0, relicIds = []) {
  const mods = getRelicModifiers(relicIds);
  return Math.min(
    BALANCE.carry.maxTrunksCap + mods.trunkCapBonus,
    BALANCE.carry.baseTrunks + Math.floor(Math.max(0, haulLevel) / BALANCE.carry.trunkHaulPerLevels) + mods.trunkCapBonus
  );
}

/**
 * 2.2 땔감 운반 한도: 6 + 4*L + 2*L^2 (+ 유물)
 */
export function getMaxCarryFirewood(haulLevel = 0, relicIds = []) {
  const lv = Math.max(0, haulLevel);
  const mods = getRelicModifiers(relicIds);
  return BALANCE.carry.baseFirewood + BALANCE.carry.firewoodLinear * lv + BALANCE.carry.firewoodQuad * lv * lv + mods.firewoodCapBonus;
}

/**
 * 2.2 근접 수거 반경: 2.2 + 0.45*L (m) (+ 유물)
 */
export function getPickupRadius(haulLevel = 0, relicIds = []) {
  const mods = getRelicModifiers(relicIds);
  return BALANCE.carry.basePickupRadius + BALANCE.carry.pickupRadiusPerLevel * Math.max(0, haulLevel) + mods.pickupRadiusBonus;
}

/**
 * 수종별 스펙 조회 (미지정 시 pine 기본값)
 */
export function getTreeSpeciesSpec(species = 'pine') {
  return BALANCE.treeSpecies[species] || BALANCE.treeSpecies.pine;
}

/**
 * 3.1 서 있는 나무 벌목 체력 (수종/티어/황금 고목 연동):
 * Pine T=1: 90 HP (기본 도끼 9타), Oak T=1: 160 HP (16타), 황금 고목 Zone 1: 180 HP
 */
export function getTreeMaxHp(tier = 1, isGoldenGiant = false, unlockedZone = 1, species = 'pine') {
  if (isGoldenGiant) {
    return Math.round(
      BALANCE.chop.goldenBaseTreeHp * Math.pow(BALANCE.chop.goldenTreeZoneGrowth, Math.max(1, unlockedZone) - 1)
    );
  }
  const spec = getTreeSpeciesSpec(species);
  return Math.round(
    BALANCE.chop.baseTreeHp * spec.hpMult * Math.pow(BALANCE.chop.treeHpGrowth, Math.max(1, tier) - 1)
  );
}

/**
 * 3.1 원목 1그루당 토막 수 (수종별 토막 수 & 티어 성장)
 */
export function getRoundsPerTrunk(tier = 1, species = 'pine') {
  const spec = getTreeSpeciesSpec(species);
  const t = Math.max(1, tier);
  if (t >= 4) return spec.maxRounds;
  return Math.min(spec.maxRounds, spec.baseRounds + Math.floor((t - 1) * spec.roundTierGrowth));
}

export const TRUNK_LENGTH = 2.35;

/**
 * 원목의 절단선 위치(중심 기준 m)와 절단선 하나의 체력.
 * 토막 n개짜리는 n-1곳을 자르고, 1토막짜리(자작나무)는 가운데 한 번
 */
export function getTrunkCuts(trunk) {
  const segments = Math.max(1, trunk.roundsLeft || getRoundsPerTrunk(trunk.tier, trunk.species || 'pine'));
  const length = trunk.length || TRUNK_LENGTH;
  const offsets = segments === 1
    ? [0]
    : Array.from({ length: segments - 1 }, (_, i) => -length * 0.5 + (length / segments) * (i + 1));
  return { segments, length, offsets, cutHp: Math.max(1, trunk.maxHp / offsets.length) };
}

/**
 * 원목 토막 내기용 체력 (거대 황금 고목은 unlockedZone 연동)
 */
export function getTrunkMaxHp(tier = 1, isGoldenGiant = false, unlockedZone = 1, species = 'pine') {
  if (isGoldenGiant) {
    return Math.round(
      BALANCE.chop.goldenBaseTrunkHp * Math.pow(BALANCE.chop.goldenTrunkZoneGrowth, Math.max(1, unlockedZone) - 1)
    );
  }
  const spec = getTreeSpeciesSpec(species);
  return Math.round(
    BALANCE.chop.baseTrunkHp * spec.trunkHpMult * Math.pow(BALANCE.chop.trunkHpGrowth, Math.max(1, tier) - 1)
  );
}

/**
 * 3.1 토막 1개 분할 내구도 (수종별 분할 효율 반영, Pine T=1 = 10 HP)
 */
export function getRoundMaxHp(tier = 1, isGoldenGiant = false, unlockedZone = 1, species = 'pine') {
  if (isGoldenGiant) {
    return Math.round(
      BALANCE.chop.goldenBaseRoundHp * Math.pow(BALANCE.chop.goldenRoundZoneGrowth, Math.max(1, unlockedZone) - 1)
    );
  }
  const spec = getTreeSpeciesSpec(species);
  return Math.max(
    4,
    Math.round(
      BALANCE.chop.baseRoundHp *
        Math.pow(BALANCE.chop.roundHpGrowth, Math.max(1, tier) - 1) *
        (spec.roundHpMult / spec.splitEfficiency)
    )
  );
}

/**
 * 그루터기 제거 체력 (기본 도끼 1~2타)
 */
export function getStumpMaxHp(tier = 1, isGoldenGiant = false, species = 'pine') {
  const spec = getTreeSpeciesSpec(species);
  const mult = isGoldenGiant ? 1.1 : spec.stumpHpMult;
  return Math.max(8, Math.round(BALANCE.chop.stumpBaseHp * mult));
}

/**
 * 모탕 분할 시 장작 조각이 플레이어 카메라 쪽으로 날아오지 않도록 반대편 ±65° 콘으로 각도 제한
 */
export function getSafeWoodLaunchAngle(
  originX,
  originZ,
  playerX,
  playerZ,
  index = 0,
  pieceCount = 1,
  fallbackYaw = 0,
  jitterRad = 0
) {
  const dx = originX - playerX;
  const dz = originZ - playerZ;
  const awayAngle = Math.hypot(dx, dz) > 0.01
    ? Math.atan2(dz, dx)
    : Math.atan2(Math.cos(fallbackYaw), Math.sin(fallbackYaw));
  const coneHalfRad = (BALANCE.chop.woodLaunchConeHalfDeg * Math.PI) / 180;
  const spread = pieceCount <= 1
    ? 0
    : (((index + 0.5) / pieceCount) - 0.5) * 2 * (coneHalfRad * 0.88);
  const clampedOffset = Math.max(-coneHalfRad, Math.min(coneHalfRad, spread + jitterRad));
  return awayAngle + clampedOffset;
}

/**
 * 3.2 분할 조각 수 (splitPieces)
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
 * 3.2 도끼 스윙 위력 (axePower)
 */
export function getAxePower(axeLevel = 0, steelTier = 0, relicIds = []) {
  const lv = Math.max(0, axeLevel);
  const k = Math.max(0, steelTier);
  const mods = getRelicModifiers(relicIds);
  const axeTerm = lv === 0
    ? BALANCE.chop.baseAxePower
    : BALANCE.chop.baseAxePower + BALANCE.chop.axeLinearFactor * lv * Math.pow(BALANCE.chop.axeExpBase, lv - 1);
  return axeTerm * (1 + BALANCE.chop.steelTierBonus * k) * mods.axePowerMult;
}

/**
 * 3.2 강타 게이지 곡선과 판정 폭 (강타 숙련 레벨이 오를수록 완만하고 넓어짐)
 */
export function getChargeSpec(level = 0) {
  const c = BALANCE.chop.blockWork.charge;
  const lv = Math.max(0, level);
  return {
    k: Math.max(c.kMin, c.kBase - c.kPerLevel * lv),
    center: c.center,
    perfectHalf: Math.min(c.perfectMaxHalf, c.perfectHalf * (1 + c.perfectPerLevel * lv)),
    goodHalf: Math.min(c.goodMaxHalf, c.goodHalf * (1 + c.goodPerLevel * lv)),
  };
}

/** p(t) = min(1, (t / T_charge) ^ k(lv)) */
export function getChargeProgress(holdSec, level = 0) {
  return Math.min(1, Math.pow(Math.max(0, holdSec) / BALANCE.chop.blockWork.charge.chargeSec, getChargeSpec(level).k));
}

/** 설비가 해금되기 전에는 모탕 분할에 홀드 강타가 필수 */
export function isManualSplitForced(automation = {}) {
  return !automation.wedgeBypassUnlocked && !automation.autoSplitUnlocked;
}

/** 모탕 작업의 회수·리필 시간. 벌목 스윙과 같은 비율로 도끼 레벨에 따라 빨라짐 */
export function getBlockRhythm(grade, axeLevel = 0) {
  const spec = BALANCE.chop.blockWork;
  const speed = 1 + BALANCE.chop.swing.speedPerLevel * Math.max(0, axeLevel);
  const { embedSec, pullSec } = spec.grades[grade];
  return {
    recoverSec: embedSec + Math.max(spec.pullMinSec, pullSec / speed),
    refillSec: Math.max(spec.refillMinSec, spec.refillDelaySec / speed),
  };
}

/** 모탕 강타 피해. Good·Perfect는 한 방, early·over는 위력 x0.55를 최대 HP의 34~60%로 제한 */
export function getBlockStrikeDamage(grade, axeDamage, maxHp) {
  if (grade === 'good' || grade === 'perfect') return Infinity;
  const damage = axeDamage * BALANCE.chop.blockWork.grades[grade].damageMult;
  if (grade === 'light') return damage;
  const { minHpRatio, maxHpRatio } = BALANCE.chop.blockWork.weakHit;
  return Math.min(maxHp * maxHpRatio, Math.max(maxHp * minHpRatio, damage));
}

/** 버튼을 뗀 순간의 판정. light는 최소 충전 미달, Good 구간을 지나쳤지만 과충전 전이면 early */
export function getChargeGrade(holdSec, level = 0) {
  if (getChargeProgress(holdSec, level) < BALANCE.chop.blockWork.charge.minReleaseProgress) return 'light';
  const spec = getChargeSpec(level);
  const diff = Math.abs(getChargeProgress(holdSec, level) - spec.center);
  if (diff <= spec.perfectHalf) return 'perfect';
  if (diff <= spec.goodHalf) return 'good';
  return 'early';
}

/** M_combo = 1 + min(0.50, 0.10 * (combo - 1)) */
export function getPerfectComboMult(combo = 0) {
  const { comboStep, comboMaxBonus } = BALANCE.chop.blockWork;
  return 1 + Math.min(comboMaxBonus, comboStep * Math.max(0, combo - 1));
}

/** 기본 2조각(강철 도끼부터 4조각), Good +1조각, Perfect는 분할 강화 전체 조각(Good보다는 항상 많게) */
export function getBlockStrikePieces(grade, splitLevel = 0, axeLevel = 0) {
  const base = getEffectiveSplitPieces(0, axeLevel);
  if (grade === 'perfect') return Math.max(base + 2, getEffectiveSplitPieces(splitLevel, axeLevel));
  return grade === 'good' ? base + 1 : base;
}

export function getAxeVisualTier(axeLevel = 0) {
  const lv = Math.max(0, Math.floor(axeLevel));
  if (lv >= 15) return 3;
  if (lv >= 8) return 2;
  if (lv >= 3) return 1;
  return 0;
}

/** 조준 높이(발밑 기준 m)를 허리~가슴 높이로 클램프한 뒤, 딛고 선 눈 높이만큼 올림 */
export function getFellingNotchY(aimY, footLift = 0) {
  const { notchMinY, notchMaxY, maxSnowLift } = BALANCE.chop.felling;
  return Math.max(notchMinY, Math.min(notchMaxY, aimY)) + Math.max(0, Math.min(maxSnowLift, footLift));
}

/** 나무에 실제로 파인 홈 높이 (직접 친 적 없으면 기본값) */
export function getTreeNotchY(tree) {
  return tree.notchY ?? BALANCE.chop.treeNotchHeight;
}

/** H_tree: 수종별 경도 (거대 황금 고목은 추가 배율) */
export function getTreeHardness(species = 'pine', isGoldenGiant = false) {
  return getTreeSpeciesSpec(species).hardness * (isGoldenGiant ? BALANCE.chop.felling.stick.goldenHardnessMult : 1);
}

/** 나무를 쓰러뜨렸을 때 떨어지는 특수 아이템 id (없으면 null) */
export function getTreeRareDrop(tree, roll = Math.random()) {
  const drop = tree.isGoldenGiant ? null : getTreeSpeciesSpec(tree.species).drop;
  return drop && roll < drop.chance ? drop.item : null;
}

/** 화로에 투입된 껍질·불쏘시개가 타는 동안의 해빙/연료 소모 배율 */
export function getKindlingModifiers(hearth) {
  let meltMult = 1;
  let burnMult = 1;
  for (const { kindling } of Object.values(BALANCE.rareItems)) {
    if (!kindling || !(hearth[kindling.timer] > 0)) continue;
    meltMult *= kindling.meltMult;
    burnMult *= kindling.burnMult;
  }
  return { meltMult, burnMult };
}

/**
 * 원목 토막내기 모션 3분기.
 * cleave: 이번 타격으로 끊어짐 -> 수직 일도양단 / straight: 원목과 나란히 접근 -> 중앙 수직 내려찍기
 * vcut: 측면 접근 -> 사선 교차 (side 1 = 좌상단에서 우하단, -1 = 우상단에서 좌하단)
 */
export function getTrunkCutMotion({ damage, remainingHp, absDot, cutHitIndex = 0 }) {
  if (damage >= remainingHp) return { motion: 'cleave', side: 0 };
  if (absDot > Math.cos((BALANCE.chop.bucking.sideAngleDeg * Math.PI) / 180) + 1e-9) return { motion: 'straight', side: 0 };
  return { motion: 'vcut', side: cutHitIndex % 2 === 0 ? 1 : -1 };
}

/** clamp(P_base * max(0, 1 - axeTier / T_immune) * H_tree, 0, P_max) */
export function getAxeStickChance(axeTier = 0, treeHardness = 1) {
  const { baseChance, immuneTier, maxChance } = BALANCE.chop.felling.stick;
  return Math.max(0, Math.min(maxChance, baseChance * Math.max(0, 1 - axeTier / immuneTier) * treeHardness));
}

/** D_base * max(0.35, 1 - 0.2 * axeTier) */
export function getAxeStickReleaseSec(axeTier = 0) {
  const { baseReleaseSec, minReleaseMult, releaseReductionPerTier } = BALANCE.chop.felling.stick;
  return baseReleaseSec * Math.max(minReleaseMult, 1 - releaseReductionPerTier * axeTier);
}

/** 쓰러지기 직전 전조 상태 여부 */
export function isTreeCreaking(tree) {
  return tree.state === 'standing' && tree.hp > 0 && tree.hp / Math.max(1, tree.maxHp) <= BALANCE.chop.felling.creak.hpRatio;
}

/**
 * 도끼 레벨별 4구간 스윙. 예비·회수만 레벨에 따라 빨라지고, 회수는 박힘(recoil)과 복귀(recovery)로 나뉨
 */
export function getAxeSwingProfile(axeLevel = 0) {
  const tier = getAxeVisualTier(axeLevel);
  const tierSpec = BALANCE.chop.axeTierProfiles[tier] || BALANCE.chop.axeTierProfiles[0];
  const spec = BALANCE.chop.swing;
  const speed = 1 + spec.speedPerLevel * Math.max(0, axeLevel);
  const { apexHoldSec, strikeSec } = spec;
  const windupSec = Math.max(spec.windupMinSec, spec.windupBaseSec / speed);
  const recoilSec = spec.embedSec;
  const recoverySec = Math.max(spec.recoveryMinSec, spec.recoveryBaseSec / speed);
  const impactDelaySec = windupSec + apexHoldSec + strikeSec;
  const totalDuration = impactDelaySec + recoilSec + recoverySec;
  return {
    tier,
    tierSpec,
    totalDuration,
    windupSec,
    apexHoldSec,
    strikeSec,
    recoilSec,
    recoverySec,
    impactDelaySec,
    hitstopSec: BALANCE.chop.swing.hitstopSec,
    glanceHitstopSec: BALANCE.chop.swing.glanceHitstopSec,
  };
}

/**
 * 서 있는 나무 횡베기 프로파일. 백스윙·복귀만 레벨에 따라 빨라지고, 정점·강타·박힘은 고정.
 * recoilSec은 히트스톱이 끝난 뒤 박힌 채 버티는 시간 (히트스톱 동안은 월드 시간이 멈춤)
 */
export function getFellingSwingProfile(axeLevel = 0) {
  const spec = BALANCE.chop.felling.swing;
  const speed = 1 + BALANCE.chop.swing.speedPerLevel * Math.max(0, axeLevel);
  const { apexHoldSec, strikeSec } = spec;
  const windupSec = Math.max(spec.windupMinSec, spec.windupBaseSec / speed);
  const recoilSec = spec.impactEmbedSec - spec.hitstopSec;
  const recoverySec = Math.max(spec.recoverMinSec, spec.recoverBaseSec / speed);
  const impactDelaySec = windupSec + apexHoldSec + strikeSec;
  return {
    ...getAxeSwingProfile(axeLevel),
    totalDuration: impactDelaySec + recoilSec + recoverySec,
    windupSec,
    apexHoldSec,
    strikeSec,
    recoilSec,
    recoverySec,
    impactDelaySec,
    hitstopSec: spec.hitstopSec,
  };
}

/**
 * 타격 이벤트별 월드 히트스톱 (초). 플레이어가 직접 친 타격(hitstopSec 포함)에만 적용되고
 * 도미노 충격·자동 쐐기·헛스윙은 0
 */
export function getImpactHitstopSec(ev) {
  if (!ev || ev.hitstopSec == null) return 0;
  if (ev.strikeGrade) return BALANCE.chop.blockWork.grades[ev.strikeGrade].hitstopSec;
  const spec = BALANCE.chop.swing.worldHitstop;
  switch (ev.type) {
    case 'axe_hit':
      if (ev.isGlance) return ev.glanceHitstopSec ?? BALANCE.chop.swing.glanceHitstopSec;
      return ev.kind === 'tree' ? BALANCE.chop.felling.swing.hitstopSec : spec.hit;
    case 'round_split':
    case 'trunk_bucked':
    case 'stump_cleared':
    case 'prop_broken':
      return spec.break;
    case 'tree_falling':
      return spec.fell;
    default:
      return 0;
  }
}

/**
 * 분할 조각 수 (Tier 2+ 강철/화염 도끼는 최소 4조각 이상 강타)
 */
export function getEffectiveSplitPieces(splitLevel = 0, axeLevel = 0) {
  const tier = getAxeVisualTier(axeLevel);
  const minPieces = (BALANCE.chop.axeTierProfiles[tier] || BALANCE.chop.axeTierProfiles[0]).minSplitPieces;
  return Math.max(minPieces, getSplitPieces(splitLevel));
}

/**
 * 쓰러지는 나무 도미노 연쇄 충격 데미지
 */
export function getDominoImpactDamage(fallingTier = 1, isGoldenGiant = false) {
  return Math.round(
    BALANCE.chop.dominoBaseDamage *
      Math.pow(BALANCE.chop.dominoTierGrowth, Math.max(1, fallingTier) - 1) *
      (isGoldenGiant ? 1.5 : 1.0)
  );
}

export function getPerfectFuelMult(relicIds = []) {
  return BALANCE.chop.blockWork.perfectFuelMult + getRelicModifiers(relicIds).critMultBonus;
}

/**
 * 3.2 장작 1조각 연료 & 재화 가치
 * 모탕 위 분할 시 +25% 보너스 + 수종별 연료 배율 적용
 */
export function getFuelPerPiece(tier = 1, isPerfect = false, onBlock = false, relicIds = [], species = 'pine') {
  const spec = getTreeSpeciesSpec(species);
  const base = BALANCE.chop.baseFuelPerPiece * Math.pow(BALANCE.chop.fuelTierBase, Math.max(1, tier) - 1) * spec.fuelMult;
  const perfectMult = isPerfect ? getPerfectFuelMult(relicIds) : 1.0;
  const blockMult = onBlock ? BALANCE.chop.onBlockBonusMult : 1.0;
  return base * perfectMult * blockMult;
}

/**
 * 그루터기 제거 보너스 드롭 (황금 송진 1개 또는 잔가지 땔감 소량)
 */
export function getStumpBonusDrop(tier = 1, isGoldenGiant = false, species = 'pine', roll = Math.random()) {
  if (isGoldenGiant || roll < BALANCE.chop.stumpResinChance) {
    return { type: 'resin', amount: 1 };
  }
  return {
    type: 'kindling',
    count: BALANCE.chop.stumpKindlingPieces,
    fuelPerPiece: getFuelPerPiece(tier, false, false, [], species) * BALANCE.chop.stumpKindlingFuelMult,
  };
}

export function getResinDrop(tier = 1, isCrit = false, isGoldenGiant = false, zone = 1, relicIds = []) {
  const mods = getRelicModifiers(relicIds);
  if (isGoldenGiant) {
    return Math.round(
      BALANCE.chop.goldenLogResinBase * Math.pow(BALANCE.chop.goldenLogResinZoneGrowth, Math.max(0, zone - 1))
    ) + (isCrit ? mods.critResinBonus : 0);
  }
  if (!isCrit) return 0;
  return 1 + Math.floor(0.25 * Math.max(1, tier)) + mods.critResinBonus;
}

export function getHearthStageSpec(stage = 1) {
  const clamped = Math.min(5, Math.max(1, Math.floor(stage)));
  return BALANCE.hearthStages[clamped];
}

/** 유효 잔열 = minResidualRatio[단계] * max(0, 1 - 연료 0 이후 경과초 / residualDecayMaxSec) */
export function getEffectiveResidual(stage = 1, residualDecaySec = 0) {
  const { minResidualRatio, residualDecayMaxSec } = BALANCE.hearth;
  return minResidualRatio[getHearthStageSpec(stage).stage - 1] * Math.max(0, 1 - residualDecaySec / residualDecayMaxSec);
}

/** P = 기본 화력 * 열출력 레벨 * (유효 잔열 + 0.65 * 연료 비율). 연료와 잔열이 모두 0이면 0 */
export function getTotalHeatPower(stage = 1, heatLevel = 0, currentFuel = 0, relicIds = [], residualDecaySec = 0) {
  const spec = getHearthStageSpec(stage);
  const mods = getRelicModifiers(relicIds);
  const fuelRatio = Math.min(1, Math.max(0, currentFuel / spec.maxFuel));
  const residual = getEffectiveResidual(stage, residualDecaySec);
  if (fuelRatio <= 0 && residual <= 0) return 0;
  const fuelFactor = residual + BALANCE.hearth.fuelRatioWeight * fuelRatio;
  return spec.basePower * (1 + BALANCE.hearth.heatPowerPerLevel * Math.max(0, heatLevel)) * fuelFactor * mods.heatPowerMult;
}

/**
 * 과충전 열기 반경 보너스 배율 (연료 비율 > 0.5 일 때 최대 +22% 확장)
 */
export function getOverchargeRadiusMultiplier(currentFuel = 0, maxFuel = 100) {
  const fuelRatio = Math.min(1, Math.max(0, currentFuel / Math.max(1, maxFuel)));
  const threshold = BALANCE.hearth.overchargeFuelThreshold;
  if (fuelRatio <= threshold) return 1.0;
  const excess = (fuelRatio - threshold) / (1 - threshold);
  return 1 + BALANCE.hearth.overchargeMaxRadiusBonus * excess;
}

export function getStokePulseRadiusMultiplier(stokePulseTimer = 0) {
  if (stokePulseTimer <= 0) return 1.0;
  const ratio = Math.min(1, Math.max(0, stokePulseTimer / BALANCE.hearth.stokePulseDurationSec));
  return 1 + BALANCE.hearth.stokePulseMaxRadiusBonus * Math.pow(ratio, 0.75);
}

export function getTotalHeatRadius(stage = 1, radiusLevel = 0, isWaveActive = false, currentFuel = 0, stokePulseTimer = 0) {
  const spec = getHearthStageSpec(stage);
  const waveFactor = isWaveActive ? BALANCE.hearth.waveRadiusMult : 1.0;
  const overchargeFactor = getOverchargeRadiusMultiplier(currentFuel, spec.maxFuel);
  const stokePulseFactor = getStokePulseRadiusMultiplier(stokePulseTimer);
  return spec.baseRadius * (1 + BALANCE.hearth.heatRadiusPerLevel * Math.max(0, radiusLevel)) * overchargeFactor * waveFactor * stokePulseFactor;
}

/**
 * 풀무질 백열 연소(White-Hot Overburn) 해빙 배율 (활성화 10초 동안 2.0x)
 */
export function getBellowsMeltMultiplier(bellowsTimer = 0) {
  return bellowsTimer > 0 ? BALANCE.hearth.bellowsMeltMult : 1.0;
}

export function getSnowMeltRateAtDistance(distance, pTotal, rTotal, waveMult = 1.0, relicMult = 1.0, bellowsMult = 1.0) {
  if (rTotal <= 0 || distance >= rTotal) return 0;
  const falloff = Math.pow(Math.max(0, 1 - distance / rTotal), BALANCE.hearth.falloffExponent);
  return BALANCE.hearth.meltRateCoeff * pTotal * falloff * waveMult * relicMult * bellowsMult;
}

/** 월드 한 변 길이와 절반 (m) */
export function getWorldSize() {
  const size = Math.sqrt(BALANCE.world.areaM2);
  return { size, half: size * 0.5 };
}

/** 화력 비율 -> 해빙 배율. 잔불(<15%) 미세, 15~70% 서서히, 70% 이상 제곱 가속. 경계에서 끊김 없음 */
export function getThawHeatCurve(heatRatio = 0) {
  const t = BALANCE.thaw;
  const h = Math.min(1, Math.max(0, heatRatio));
  if (h < t.emberBelow) return t.emberRate * (h / t.emberBelow);
  if (h < t.slowUntil) return t.emberRate + (1 - t.emberRate) * ((h - t.emberBelow) / (t.slowUntil - t.emberBelow));
  return 1 + t.highBoost * Math.pow((h - t.slowUntil) / (1 - t.slowUntil), t.highExp);
}

/** 해빙에 쓰는 열원 힘 = 단계 기본 화력 x 화력 강화 x 유물 (연료량은 화력 곡선이 따로 반영) */
export function getThawPower(stage = 1, heatLevel = 0, relicIds = []) {
  const spec = getHearthStageSpec(stage);
  return spec.basePower * (1 + BALANCE.hearth.heatPowerPerLevel * Math.max(0, heatLevel)) * getRelicModifiers(relicIds).heatPowerMult;
}

/** 거리 감쇠: 반경 안은 강하게, 반경 밖은 꼬리처럼 서서히 줄어듦 (끊기는 선 없음) */
export function getThawReachFalloff(distance, radius) {
  if (radius <= 0) return 0;
  const t = BALANCE.thaw;
  const x = distance / radius;
  if (x >= t.maxReachMult) return 0;
  if (x < 1) return t.reachEdge + (1 - t.reachEdge) * Math.pow(1 - x, t.innerExp);
  return t.reachEdge * Math.exp(-(x - 1) / t.tailLen);
}

/** 눈 저항: 화로에서 멀수록 완만히 커지고, 열원 단계가 높을수록(관통력) 줄어듦 */
export function getThawResistance(distance, stage = 1) {
  const t = BALANCE.thaw;
  const pen = t.stagePenetration[Math.min(t.stagePenetration.length, Math.max(1, stage)) - 1];
  return 1 + Math.pow(t.resistPerM * Math.max(0, distance), t.resistExp) / pen;
}

/** 화로 해빙 속도 (m/s, 눈 깊이 기준) = 계수 x 힘(화력 곡선 포함) x 거리 감쇠 / 눈 저항 x 배율들 */
export function getThawMeltRate(distance, power, radius, stage = 1, mult = 1) {
  const falloff = getThawReachFalloff(distance, radius);
  if (falloff <= 0 || power <= 0) return 0;
  return (BALANCE.thaw.meltCoeff * power * falloff * mult) / getThawResistance(distance, stage);
}

export function getOxygenDevice(stage = 1) {
  const list = Object.entries(BALANCE.hearth.oxygenDevices).filter(([, d]) => stage >= d.fromStage);
  const [id, spec] = list[list.length - 1];
  return { id, ...spec };
}

export function getWoodTraits(species = 'pine') {
  return BALANCE.combustion.traits[species] || {};
}

/** T_ignite = igniteSec * igniteMult(수종) * (이미 타는 불 위면 hotBedIgniteMult) */
export function getLogIgniteSec(species = 'pine', onHotBed = false) {
  const { igniteSec, hotBedIgniteMult } = BALANCE.combustion;
  return igniteSec * (getWoodTraits(species).igniteMult ?? 1) * (onHotBed ? hotBedIgniteMult : 1);
}

/** T_burn = burnSec * burnMult(수종) */
export function getLogBurnSec(species = 'pine') {
  return BALANCE.combustion.burnSec * (getWoodTraits(species).burnMult ?? 1);
}

/** 송진 파열 간격 = popIntervalSec / (1 + popRatePerExtraLog * (n - 1)) */
export function getPinePopIntervalSec(burningPineLogs = 0) {
  if (burningPineLogs <= 0) return Infinity;
  const { popIntervalSec, popRatePerExtraLog } = BALANCE.combustion.traits.pine;
  return popIntervalSec / (1 + popRatePerExtraLog * (burningPineLogs - 1));
}

/** 송진 파열 1회가 채우는 폭염 게이지(%) = 100 * 단축 초 / 게이지 전체를 환산한 초 */
export function getPinePopWaveGain() {
  const { traits, waveFullChargeSec } = BALANCE.combustion;
  return (100 * traits.pine.basePopCdReduce) / waveFullChargeSec;
}

export function getSmolderingLogs(hearth) {
  return hearth.logs.filter((log) => log.ignite < 1);
}

/**
 * 타는 장작에서 나오는 보너스 (같은 효과는 중첩되지 않음).
 * powerMult = 1 + 고사목 피크 + 송진 서지 + 희귀목 고열, decayMult = 참나무 잔열
 */
export function getCombustionModifiers(hearth) {
  const { traits } = BALANCE.combustion;
  let peak = 0;
  let glow = 0;
  for (const log of hearth.logs) {
    const t = getWoodTraits(log.species);
    if (t.peakPower && log.age < t.peakSec) peak = Math.max(peak, t.peakPower);
    if (t.glowPower) glow = Math.max(glow, t.glowPower);
  }
  const surge = hearth.resinSurgeTimer > 0 ? traits.pine.surgePower : 0;
  return {
    powerMult: 1 + peak + surge + glow,
    decayMult: hearth.oakAfterglowTimer > 0 ? traits.oak.decayMult : 1,
  };
}

/** 목표 예고 화력 0~1 = 현재 연료 / 최대 연료 */
export function getTargetHeat(hearth) {
  return Math.min(1, Math.max(0, hearth.currentFuel / getHearthStageSpec(hearth.stage).maxFuel));
}

/**
 * 자연 상승: H += (목표 - H) * dt / 남은 시간. 목표가 줄어드는 중에도 남은 시간이 끝나면 정확히 만남.
 * 목표가 더 낮으면(연료 감소) 그대로 따라 내려감
 */
export function stepCurrentHeat(currentHeat, targetHeat, riseSec, dt) {
  if (currentHeat >= targetHeat || riseSec <= dt) return { currentHeat: targetHeat, riseSec: 0 };
  return { currentHeat: currentHeat + ((targetHeat - currentHeat) * dt) / riseSec, riseSec: riseSec - dt };
}

/** 상승 중에 장작을 더 넣으면 남은 시간 = 격차로 가중 평균 */
export function getMergedRiseSec(gap, riseSec, gain, gainSec) {
  return gap + gain > 0 ? (gap * riseSec + gain * gainSec) / (gap + gain) : 0;
}

/** 풀무 1회가 남은 것 중 끌어올리는 비율 = 1 / (bellowsPumpsToFill - 이미 한 횟수). 마지막 회차는 1 */
export function getBellowsPullRatio(pumpsDone = 0) {
  return 1 / Math.max(1, BALANCE.hearth.bellowsPumpsToFill - pumpsDone);
}

/** 풀무로 당겨 올릴 여지가 있는지 (불이 덜 붙은 장작 또는 예고 화력과의 격차) */
export function isFireRising(hearth) {
  return getSmolderingLogs(hearth).length > 0 || getTargetHeat(hearth) - hearth.currentHeat > 0.01;
}

/** HUD 유리관 꼭대기로 불꽃이 솟는 정도 = (화력 - topFlameFrom) / (1 - topFlameFrom) */
export function getTopFlameRatio(heat = 0) {
  const { topFlameFrom } = BALANCE.heatFx;
  return Math.min(1, Math.max(0, (heat - topFlameFrom) / (1 - topFlameFrom)));
}

/** 화력으로 나오고 있는 연료 = currentHeat * 최대 연료 */
export function getHeatFuel(hearth) {
  return hearth.currentHeat * getHearthStageSpec(hearth.stage).maxFuel;
}

/** 지금 열원이 내는 화력과 반경 (착화 진행도와 수종 보너스 포함) */
export function getHearthHeat({ hearth, upgrades, relics }) {
  const fuel = getHeatFuel(hearth);
  return {
    fuel,
    power: getTotalHeatPower(hearth.stage, upgrades.heat_output, fuel, relics, hearth.residualDecaySec) * getCombustionModifiers(hearth).powerMult,
    radius: getTotalHeatRadius(hearth.stage, upgrades.heat_radius, hearth.heatWaveTimer > 0, fuel, hearth.stokePulseTimer),
  };
}

/** 화력 비율 0~1 = currentHeat * 수종 보너스 */
export function getHeatRatio(hearth) {
  return Math.min(1, hearth.currentHeat * getCombustionModifiers(hearth).powerMult);
}

/** 무쇠 온도는 목표(화력, 백열 연소 중에는 1)를 천천히 따라감: T += (목표 - T) * (1 - e^(-rate * dt)) */
export function stepIronHeat(iron, heatRatio, isOverburn, dt) {
  const { heatRate, overburnHeatRate, coolRate } = BALANCE.heatFx.redHot;
  const target = isOverburn ? 1 : heatRatio;
  const rate = target < iron ? coolRate : isOverburn ? overburnHeatRate : heatRate;
  return iron + (target - iron) * (1 - Math.exp(-rate * dt));
}

/** 무쇠 온도 -> 색 섞는 비율(암적색 -> 적열 -> 주황)과 발광 세기 */
export function getRedHotGlow(ironHeat) {
  const { warmAt, hotAt, hotIntensity, maxIntensity } = BALANCE.heatFx.redHot;
  const clamp01 = (v) => Math.min(1, Math.max(0, v));
  const warm = clamp01((ironHeat - warmAt) / (hotAt - warmAt));
  const bright = clamp01((ironHeat - hotAt) / (1 - hotAt));
  return { warm, bright, intensity: hotIntensity * warm + (maxIntensity - hotIntensity) * bright };
}

/** 경계 수증기 한 번에 피는 지점 수와 간격 */
export function getMeltSteamRate(heatRatio, isOverburn) {
  const s = BALANCE.heatFx.steam;
  return {
    points: Math.round(s.minPoints + (s.maxPoints - s.minPoints) * (isOverburn ? 1 : heatRatio)),
    intervalSec: s.intervalSec / ((1 + s.heatRateBonus * heatRatio) * (isOverburn ? s.overburnRateMult : 1)),
  };
}

/** 거리 감쇠 = (1 - d / maxDist) / (1 + (d / refDist)^2) */
export function getHearthSoundNear(dist) {
  const { refDist, maxDist } = BALANCE.heatFx.sound;
  return Math.max(0, 1 - dist / maxDist) / (1 + Math.pow(dist / refDist, 2));
}

/** 화로 소리 4단 중 지속음의 크기와 파열음 간격. edgeDist = 플레이어와 해빙 경계의 거리 */
export function getHearthSoundMix({ heatRatio, isOverburn = false, dist = 0, edgeDist = Infinity, isDead = false }) {
  const s = BALANCE.heatFx.sound;
  const drive = isOverburn ? 1 : heatRatio;
  const near = getHearthSoundNear(dist);
  return {
    near,
    roarCutoff: s.roarCutoffMin * Math.pow(s.roarCutoffMax / s.roarCutoffMin, drive),
    roarGain: !isOverburn && (isDead || heatRatio < s.roarMinHeat) ? 0 : near * (s.roarGainMin + (s.roarGainMax - s.roarGainMin) * drive),
    crackleGain: near * s.crackleGain,
    crackleIntervalSec: s.crackleSlowSec * Math.pow(s.crackleFastSec / s.crackleSlowSec, drive),
    sizzleGain: Math.pow(Math.max(0, 1 - edgeDist / s.sizzleRange), 2) * (s.sizzleGainMin + (s.sizzleGainMax - s.sizzleGainMin) * drive),
  };
}

export function getFuelBurnRate(stage = 1) {
  return BALANCE.hearth.baseFuelBurnPerSec * Math.pow(BALANCE.hearth.stageFuelBurnGrowth, Math.max(1, stage) - 1);
}

export function getOverdriveGainPerPiece(isCrit = false, overdriveLevel = 0, relicIds = []) {
  const mods = getRelicModifiers(relicIds);
  const base = BALANCE.hearth.baseOverdrivePerPiece * (isCrit ? BALANCE.hearth.critOverdriveBonus : 1.0);
  return base * (1 + BALANCE.hearth.overdriveChargePerLevel * Math.max(0, overdriveLevel)) * mods.overdriveBonusMult;
}

export function getBeaconRadius(beaconLevel = 0) {
  return BALANCE.beacon.baseRadius + BALANCE.beacon.radiusPerLevel * Math.max(0, beaconLevel);
}

export function getAutoWedgePeriod(wedgeLevel = 0) {
  if (wedgeLevel <= 0) return Infinity;
  return BALANCE.automation.wedgeBasePeriodSec / (1 + BALANCE.automation.wedgeSpeedPerLevel * wedgeLevel);
}

export function getDozerMeltRate(dozerLevel = 0) {
  if (dozerLevel <= 0) return 0;
  return BALANCE.automation.dozerBaseMeltPerSec * (1 + BALANCE.automation.dozerPowerPerLevel * dozerLevel);
}

export function calcExponentialCost(baseCost, growth, level = 0) {
  return Math.floor(baseCost * Math.pow(growth, Math.max(0, level)));
}

/**
 * 1인칭 초기 적설 두께 생성:
 * - 열원(0,0), 모탕(5.0,0.2), 강화소(-5.0,0.2), 스폰(0,3.4), 산장(0,7.5)을 잇는 앞마당 및 초기 외곽 소나무 진입로는 t=0 이동 자유 (< 0.58m)
 * - 북쪽 z < -3.2 및 외곽 설원은 0.78m 이상 깊은 눈벽(>= 0.72m 물리 차단) 형성
 * - Zone 1 -> 2 -> 3 -> 4로 갈수록 0.45m ~ 8.5m로 두꺼워짐
 */
export function getInitialSnowDepthAt(x, z, hearthX = 0, hearthZ = 0) {
  const distHearth = Math.hypot(x - hearthX, z - hearthZ);
  if (distHearth < 1.55) return 0;

  const distBlock = Math.hypot(x - 5.0, z - 0.2);
  if (distBlock < 1.5) return 0.04;

  const distAnvil = Math.hypot(x + 5.0, z - 0.2);
  if (distAnvil < 1.5) return 0.04;

  const distCabinFront = Math.hypot(x, z - 5.2);
  if (distCabinFront < 1.6) return 0.08;

  // 앞마당 작업 공간(열원 ~ 모탕 ~ 강화소 ~ 산장 ~ 남/동/서 초기 소나무 진입로)은 발목~정강이 깊이(< 0.62m)로 열려 있음
  const distClearing = Math.hypot(x, z - 2.2);
  const clearingWeight = z >= -2.0 && distClearing < 12.2
    ? Math.max(0, 1 - Math.max(0, distClearing - 9.4) / 2.8)
    : 0;

  const ridgeNoise =
    0.11 * Math.sin(x * 0.24 + z * 0.18) +
    0.07 * Math.cos(x * 0.39 - z * 0.29);

  let baseDepth = 0.45;
  if (distHearth <= 11.5) {
    const t = Math.max(0, (distHearth - 1.55) / (11.5 - 1.55));
    baseDepth = 0.48 + t * (1.15 - 0.48);
  } else if (distHearth <= 21.0) {
    const t = (distHearth - 11.5) / (21.0 - 11.5);
    baseDepth = 1.15 + t * (2.3 - 1.15);
  } else if (distHearth <= 32.5) {
    const t = (distHearth - 21.0) / (32.5 - 21.0);
    baseDepth = 2.3 + t * (4.2 - 2.3);
  } else if (distHearth <= 48.0) {
    const t = (distHearth - 32.5) / (48.0 - 32.5);
    baseDepth = 4.2 + t * (8.5 - 4.2);
  } else {
    const far = BALANCE.world.farSnow;
    baseDepth = Math.min(far.maxDepthM, 8.5 + (distHearth - far.fromM) * far.growthPerM);
  }

  // 북쪽 산문 협곡 쪽은 만년설이 더 두텁게 쌓임
  const northBoost = z < -2.6 ? Math.min(0.45, (-2.6 - z) * 0.16) : 0;
  const gateBoost = z < -24 ? Math.min(2.2, (-24 - z) * 0.11) : 0;

  const raw = Math.max(0.22, baseDepth + ridgeNoise + northBoost + gateBoost);
  if (clearingWeight > 0) {
    // 앞마당 내부에서는 최대 0.56m 이하 유지 (물리 장벽 0.72m 미만)
    const clearingTarget = Math.min(0.56, 0.08 + distClearing * 0.044);
    return raw * (1 - clearingWeight) + clearingTarget * clearingWeight;
  }
  return raw;
}

/** 얻은 뒤부터 HUD에 보이는 재료의 보유량. 심재는 2종 합계 */
export function getMaterialCounts({ resources, rareItems }) {
  return { scrap: resources.scrap, resin: resources.resin, heartwood: rareItems.charred_core + rareItems.ironwood_core };
}
