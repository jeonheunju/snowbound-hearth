/**
 * SNOWBOUND HEARTH — Single Source of Truth Balance & Original Formulas
 * 모든 비용, 성장, 축열, 해빙, 열저항, 3구역 배율, 오버차지, 주인공 강화, Ch.1 소형 기계 6종과
 * 그 전용 강화, 매립 보물 및 마일스톤은 반드시 원본 수식 함수로 계산한다.
 */

export const BALANCE = Object.freeze({
  // 10,000,000 m² 희소 청크(Sparse Chunk) 설원 규격
  world: {
    areaM2: 10_000_000,
    chunkSizeM: 32,
    cellSizeM: 1,
    edgeMarginM: 2,
    playableRadiusM: 420,
    viewRadiusM: 210,
    nearLodRadiusM: 84,
    lodHysteresisM: 8,
    nearLodSegments: 32,
    midLodSegments: 8,
    skirtDepthM: 2.5,
    chunkRebuildsPerFrame: 6,
    chunkRebuildMinSec: 0.12,
    maxPooledPerLod: 48,
    farSnow: { fromM: 420, growthPerM: 0.015, maxDepthM: 10.5 },
    // v60: 목교 상판 & 옛 폐광 철길 입구 적설 침수 방지 얕은 눈 구간
    clearZones: {
      bridge: { x: 0.0, z: -26.5, halfW: 2.2, halfL: 2.6, blendMarginM: 1.6, maxDepthM: 0.06 },
      mine: { x: -30.5, z: -36.5, radiusM: 3.6, blendMarginM: 1.8, maxDepthM: 0.08 },
      outpost: { blendMarginM: 1.5, maxDepthM: 0.05 }, // v74: 거점 바닥(outpost.layout.floors)은 지붕·제설 덕에 눈이 거의 없다
    },
  },

  // v74: 제1 지열 대피소 & 정비 격납고. 시각(baseStations.js)과 충돌(worldColliders.js)이 같은 배치를 쓴다
  // 모든 구조물은 +Z(스폰 쪽)를 바라보고, 벙커 해치만 -Z(보일러 쪽)를 바라본다. w=좌우, d=앞뒤 (m)
  outpost: {
    interactReachM: 2.2,       // 작업대 가장자리에서 손이 닿는 거리
    aimDotMin: 0.5,            // 이보다 옆을 보고 있으면 그 작업대는 고르지 않는다
    aimDistancePenalty: 0.06,  // 비슷하게 바라볼 때는 가까운 쪽
    rackNoticeRangeM: 3.5,     // 자재 랙 요약 표시 거리
    layout: {
      spawn: { x: 0, z: 8.0 },
      hatch: { x: 0, z: 11.6, w: 4.2, d: 3.0 },
      hopper: { x: 0, z: 1.65, w: 1.1, d: 0.9 },
      pipe: { x: 1.8, z: -0.6, w: 1.0, d: 0.3 },
      furnace: { x: 3.2, z: -0.6, w: 1.9, d: 1.5 },
      rack: { x: 5.9, z: -0.8, w: 2.4, d: 0.9 },
      hangar: { x: 0, z: -10.6, w: 14.8, d: 6.0, wallThickM: 0.4, postM: 0.55 },
      survivor: { x: -4.7, z: -12.3, w: 2.6, d: 1.0 },
      workshop: { x: 4.7, z: -12.3, w: 2.6, d: 1.0 },
      pad: { x: 4.1, z: -9.6, w: 3.2, d: 3.2 },
      crane: { x: 6.7, z: -9.6, w: 0.5, d: 0.5 },
      radio: { x: -6.5, z: -8.3, w: 0.9, d: 0.7 },
      floors: [
        { x: 0, z: -10.6, w: 14.8, d: 6.4 },
        { x: 4.6, z: -0.3, w: 5.4, d: 2.6 },
        { x: 0, z: 9.0, w: 4.4, d: 4.0 },
      ],
    },
  },

  // v74: 보일러 압력계·자재 랙 표시·블랙박스 기록
  boilerGauge: { refSteam: 220, drainKick: 0.35, settlePerSec: 1.1 },
  rackDisplay: {
    scrap: { unit: 8, exponent: 0.7, cap: 16 },
    part: { unit: 1, exponent: 0.7, cap: 6 },
  },
  blackbox: { wakeDelaySec: 3, showSec: 6, bridgeZoneRatio: 0.4, bridgeRangeM: 9 },

  // v57: 시각 적설 높이 단일 원본 상수 (논리적 눈 두께 1.0/2.2/4.5m는 해빙 내구도에만 사용하고 3D 시각 높이는 완만 포화)
  snowVisual: {
    visualMaxHeightM: 1.15,  // 최대 시각 적설 높이
    visualHeightCurve: 0.78, // 지수 포화 곡률
    carveDipMaxM: 0.16,      // 완전 해빙 지면 음각 깊이
    rimLipMaxM: 0.036,       // 녹는 경계 눈둑 볼륨
    rimFadeThinM: 0.14,      // v72: 남은 눈이 이보다 얇으면 눈둑 없음
    rimFadeFullM: 0.62,      // v72: 남은 눈이 이보다 두꺼우면 눈둑 그대로
    playerSinkRatio: 0.35,   // 눈 위 보행 시 발 잠김 비율
    playerSinkMaxM: 0.22,    // 눈 위 보행 시 최대 발 잠김 깊이 (발목~정강이)
    minCameraClearanceM: 0.35, // v65: 카메라가 눈 표면 위로 항상 유지하는 최소 높이
  },

  // v72: 해빙 지면 셰이더 — 단계 전환 구간(중심·폭)과 흙 색(선형 RGB)
  thawShader: {
    slush: { center: 0.27, width: 0.26 },
    wetSoil: { center: 0.50, width: 0.28 },
    thawed: { center: 0.79, width: 0.28 },
    relief: { center: 0.52, width: 0.32 },
    edgeNoise: 0.17,         // 경계를 흐트러뜨리는 노이즈 폭
    rimAO: 0.14,             // 림 음영 깊이
    coldRimKeep: 0.12,       // 이미 녹은 땅 위 궤적: 식은 뒤에 남는 슬러시 고리 비율
    // v78: 거무죽죽하던 흙을 따뜻한 고산 갈색으로
    wetDark: [0.170, 0.104, 0.054],
    wetLight: [0.310, 0.196, 0.104],
    warmDark: [0.240, 0.154, 0.078],
    warmLight: [0.385, 0.258, 0.134],
    mudDark: [0.120, 0.072, 0.038],    // 막 지나간 궤적
    mudLight: [0.200, 0.124, 0.066],
    charDark: [0.070, 0.043, 0.026],   // 궤적 한가운데
    charLight: [0.125, 0.080, 0.048],
    dryGrass: [0.165, 0.178, 0.066],
    dryGrassMix: 0.62,
    // v77: 노출된 흙에 섞는 그림(thawed_soil). 그림 평균 밝기가 위 흙 색과 맞도록 gain을 곱한다
    soilMap: { tilesPerM: 0.22, gain: 1.7, wetMix: 0.8, warmMix: 0.68, relief: 0.4 },
  },

  // v69: 열기 구체(Thermal Core Boulder) 겉모습 — 검갈색 현무암 껍질 + 용암 균열 + 젖은 슬러시 얼음 막
  thermalBoulder: {
    crustDark: 0x1e1714,
    crustLight: 0x2b211b,
    crustRoughness: 0.88,
    iceFilm: 0x4a6278,
    iceRoughness: 0.22,
    lavaDeep: 0xff4500,
    lavaHot: 0xffa200,
    plateCount: 38,          // 큰 암석 판 수 (판 사이 = 용암 균열)
    shardCount: 170,         // 판 위에 덧붙은 작은 암석 조각 수
    plateStep: 0.12,         // 판끼리의 높이 차
    facetMix: 0.62,          // 0 = 둥근 구, 1 = 완전히 각진 다면체
    clumpAmp: 0.14,
    shardStep: 0.055,
    gritAmp: 0.05,
    crackValleyWidth: 0.15,
    crackDepth: 0.10,
    reliefMin: 0.82,
    reliefMax: 1.12,
    lavaWidth: 0.052,
    charRimWidth: 0.045,     // 벌겋게 달아오른 가장자리가 식어 가는 폭
    iceThreshold: 0.525,
    textureWidth: 768,
    textureHeight: 384,
    nearDetailM: 14,         // 화면에 크게 보이는 공만 고밀도 메시로 그린다 (거리 - 반지름×배율)
    nearDetailPerRadius: 6,
    breatheHz: 0.42,         // 용암이 숨 쉬는 기본 빈도
    breatheHzPerGlow: 0.5,
  },

  // v69: 구체가 지나간 그을음 궤적 (시각 전용 — 해빙 깊이·면적 정산에는 영향 없음)
  scorchTrail: {
    gridCells: 512,          // 2의 거듭제곱
    cellM: 0.2,
    radiusPad: 0.10,
    radiusRatio: 0.92,       // 구체 반지름 대비 그을음 폭
    coreRatio: 0.58,         // 이 안쪽은 완전히 그을림
    strengthBase: 0.82,
    strengthPerHeat: 0.18,
    contactGapRatio: 0.25,   // 지면과의 틈이 이 비율보다 작을 때만 자국을 남긴다
    uploadMinSec: 0.05,
    sootFadeSec: 26,         // v78: 처음 녹인 길의 그을음이 흙빛으로 돌아오는 시간
    sootFadeStep: 8,         // 한 번에 옅어지는 양 (0~255)
    heatCoolSec: 2.2,        // v70: 갓 지나간 자리의 열기가 식는 시간 (이 동안 경계가 부글거린다)
    heatCoreRatio: 0.8,
    rimRoughness: 0.16,      // 끓는 슬러시 림의 젖은 광택
    rimWobbleM: 0.05,        // 아지랑이로 경계가 일렁이는 폭
    rimCrawl: 0.32,          // 뜨거울 때 덜 녹은 채로 시작해 식는 동안 바깥으로 번지는 정도
    bubblesPerM: 8,
    timeWrapSec: 60,         // 셰이더 시간 주기 (모든 움직임이 이 주기로 이어진다)
  },

  // v70: 구체가 지나간 자리에서 피어오르는 김과 잔불티 (수증기·파티클 풀 재활용)
  thermalWake: {
    spacingM: 0.55,
    durMinSec: 1.5,
    durMaxSec: 2.5,
    emitGapMinSec: 0.35,
    emitGapMaxSec: 0.75,
    maxPoints: 72,
    maxWisps: 40,            // 수증기 풀 128개 중 잔상이 쓸 수 있는 몫
    minScorch: 0.55,         // 이보다 진하게 그을린 자리에서만
    rangeM: 30,
    emberChance: 0.2,
    wispOpacity: 0.27,
    wispSizeBaseM: 0.36,
    wispSizePerRadius: 0.55,
    nearFadeFromM: 0.8,      // 카메라 바로 앞의 김은 시야를 가리지 않게 지운다
    nearFadeToM: 2.4,
  },

  // v65: 블룸·노출·광원 상한 (다중 발광 중첩 시 화이트아웃 방지)
  render: {
    exposure: 1.08,
    bloomStrength: 0.32,
    bloomRadius: 0.40,
    bloomThreshold: 1.40,
    emissiveMax: 3.2,          // 발광 머티리얼 emissiveIntensity 상한
    lightMaxEach: 10.0,        // 동적 PointLight 1개 상한
    lightPoolBudget: 16.0,     // 같은 풀(눈덩이 웜라이트 / 섬광) 합계 상한
    steamNearFadeM: 5.0,       // 증기 기둥 가장자리에서 이 거리 안이면 흐려짐
    steamNearMinOpacity: 0.12, // 카메라가 증기 속일 때 남기는 불투명도 비율
  },

  // Phase 3: 3구역 동심원 설원 맵 (투명 벽/강제 잠금 없음 — 눈 두께·열저항·보상 배율로 자연 개척)
  zones: [
    {
      id: 1,
      name: '제1 지열 정비 구역',
      shortName: '제1 지열 정비 구역',
      innerRadiusM: 0,
      radiusBound: 80.0,
      snowDepth: 1.0,
      meltResistance: 1.0,
      waterDepthFactor: 1.0,
      meltGoalM2: 8_000,
    },
    {
      id: 2,
      name: '소나무 협곡 & 빙하 경사로',
      shortName: '소나무 협곡',
      innerRadiusM: 80.0,
      radiusBound: 220.0,
      snowDepth: 2.2,
      meltResistance: 2.0,
      waterDepthFactor: 2.8,
      meltGoalM2: 52_000,
    },
    {
      id: 3,
      name: '고대 열기 유적 평원',
      shortName: '열기 유적 평원',
      innerRadiusM: 220.0,
      radiusBound: 420.0,
      snowDepth: 4.5,
      meltResistance: 3.6,
      waterDepthFactor: 7.5,
      meltGoalM2: 190_000,
    },
  ],

  // 1인칭 이동 및 눈 저항 (투명 벽 없음: 깊은 눈에서도 천천히 보행 가능, 부츠/스키 대시로 고속 개척)
  movement: {
    baseWalkSpeed: 5.4,
    bootsSpeedPerLevel: 0.12,
    baseSprintMult: 1.32,
    skiDashBaseMult: 1.58,
    skiDashMultPerLevel: 0.12,
    skiDashTrailRadiusBase: 0.85,
    skiDashTrailRadiusPerLevel: 0.22,
    skiDashTrailMeltDepthBase: 0.95,
    skiDashTrailMeltDepthPerLevel: 0.35,
    snowShallowDepth: 0.25,
    snowMaxSlowDepth: 4.5,
    snowSlowMaxPenalty: 0.44, // 최대 감속 44% (절대 0으로 막지 않음)
    bootsSnowResistPerLevel: 0.11,
  },

  // 중앙 화로(Hearth) 기준점
  hearth: {
    colliderRadiusM: 1.35,     // v74: 지열 보일러 몸통
    nearRangeM: 4.2,
    warmRadiusM: 4.0,
    warmHeatPerSec: 28.0,
    clearSnowRadiusM: 3.4,     // v78: 배출대에서 기다리는 열탄이 눈에 파묻히지 않는 앞마당
  },

  // 열기 눈덩이(Thermal Snowball) 원본 파라미터
  snowball: {
    rMin: 0.24,       // v66: 열탄이 눈에 닿아 처음 뭉친 소형 눈덩이 반지름
    refRadiusM: 0.45, // v66: 위력·타구·장치 수식의 기준 체급 (시작 크기와 분리)
    maxHeatBase: 100,
    maxHeatPerLevel: 30,
    poolCapacity: 40,          // 쪼개진 새끼 눈덩이까지 포함한 기술적 상한
    baseMaxActiveBalls: 2,     // v78: 배출대가 동시에 내줄 수 있는 열탄 수 (새끼 눈덩이는 세지 않는다)
    maxActiveBallsCap: 8,
    maxActiveBallsMaxLevel: 6,
    grabRangeM: 4.2,
    holdBaseDistM: 1.1,     // v67: holdDist = base + radius * holdRadiusMult (작은 공도 손끝 바로 앞)
    holdRadiusMult: 1.1,
    holdMoveCarry: 0.9,     // v67: 걷는 동안 공이 몸 쪽으로 밀려 들어오는 스프링 지연을 보정하는 비율
    holdSpringRate: 8.5,
    heldGrowthPlayerMoveRatio: 1.35,
    heldGrowthBasePerSec: 0.03,
    snowAbsorptionBase: 0.1,
    snowAbsorptionPerLevel: 0.045,
    growthResistExponent: 1.15,   // v66: 표면적/부피 비례 성장 저항 지수
    growthMinRadiusRatio: 0.5,
    growthFullSnowDepthM: 0.6,    // v66: 이 깊이 이상이면 100% 흡수
    growthThinSnowRatio: 0.7,
    freeRollMassExponent: 0.3,    // v66: FREE_ROLLING 관성 질량 지수
    heatGainPerMeterBase: 7.0,
    heatGainPerLevel: 1.4,
    heatHitCountFactor: 0.15,
    heatCoolPerSec: 1.6,
    heatRetentionPerLevel: 0.25,
    meltRadiusBaseMult: 1.15,
    meltRadiusHeatMult: 0.35,
    rollMeltDepthPerM: 0.52,
    explodeBaseMult: 2.6,
    explodeHeatMult: 0.9,
    explodeHitCountMult: 0.12,
    explodeBlastPerLevel: 0.04,
    explodeBaseMeltDepth: 2.25,
    explodeMinRadiusM: 2.6,        // v65: 작은 눈덩이 폭발 반경 하한
    explodeDebrisMinCount: 46,     // v65: 폭발 파편 최소 개수
    explodeSnowChunkCount: 18,     // v65: 직접 내려찍기 때 추가되는 눈 덩어리 파편
    explodeAnimSec: 0.14,
    splitThresholdMult: 2.2,
    maxGeneration: 2,
    splitChildMin: 2,
    splitChildMax: 3,
    splitChildRadiusRatio: 0.42,
    splitChildMinRadius: 0.34,
    splitChildHeatRatio: 0.78,
    splitChildSpeedMin: 8.5,
    splitChildSpeedMax: 13.0,
    splitChildUpSpeed: 4.6,
    childLifetimeSec: 6.5,
    gravity: 18.0,
    slopeAccelScale: 10.5, // Zone 2 자연 내리막 경사 구름 가속
    groundBounce: 0.38,
    groundFriction: 1.15,
    snowFriction: 1.65,
    airDrag: 0.1,
    stopSpeed: 0.16,
    idleDespawnSec: 180.0,     // v78: 개수가 귀해졌으므로 오래 남긴다. 잃어버린 공이 자리를 영영 차지하지는 않는다
  },

  // v78: 크기-속도 단일 수식. sizeRatio(0~1)로 감속하고, 최대 크기에서도 minSpeedFactor 이상으로 반드시 밀린다
  ballPush: {
    baseCapacity: 0.6626,       // v68: Lv0 한계 반지름 약 1.0m
    capacityGrowth: 1.281,      // Lv10 한계 반지름 약 4.2m
    massExponent: 1.5,
    gentleUntilRatio: 0.7,      // v78: 이 크기 비율까지는 속도가 거의 그대로
    gentleDrop: 0.06,           // 그때까지 줄어드는 속도 비율
    heavyCurvePow: 2.5,         // 그 뒤로 묵직해지는 곡선
    minSpeedFactor: 0.48,       // 최대 크기에서도 보장되는 속도 비율
    maxedRadiusRatio: 0.99,
    topSpeedBase: 0.63,         // v78: 탄력이 다 붙었을 때의 최고 굴리기 속도 (걷기 속도 대비, v77의 70%)
    topSpeedPerLevel: 0.021,
    momentumStartFactor: 0.22,  // v68: 정지 마찰. 막 밀기 시작했을 때의 속도 배율
    momentumCurvePow: 2.2,
    momentumRampSec: 0.6,       // 탄력 0 -> 1 까지 걸리는 시간 (Lv0)
    momentumRampPerLevel: 0.07, // 강화할수록 짧아진다
    momentumDecayPerSec: 9.0,   // 멈추거나 놓으면 빠르게 사라진다
    momentumMinMoveRatio: 0.3,  // 벽에 막혀 실제로 이만큼도 못 움직이면 탄력이 붙지 않는다
    stickSlipAmp: 0.3,          // 초반에 걸렸다 풀렸다 하는 버벅임
    stickSlipCycles: 3,
  },

  // v78: 보일러 앞 열탄 배출대 (열탄이 나오는 유일한 곳)
  ballDispenser: {
    baseIntervalSec: 14,
    speedPerLevel: 0.22,        // 재가열 시간 = base / (1 + speedPerLevel * 배출대 강화)
    initialDelaySec: 1.6,       // 시작하자마자 첫 열탄이 나온다
    heatRatio: 0.25,
    outletRadiusM: 1.3,         // 보일러 중심에서 출구까지
    outletHeightM: 1.05,
    outletAngleRad: -0.55,      // 정면(+Z)에서 왼쪽으로 돌린 방향
    arcHeightM: 0.45,
    slotRadiusM: 2.6,           // 대기 받침이 놓이는 원호
    slotStepRad: 0.27,
    slotClearM: 0.5,            // 이 안에 다른 공이 있으면 찬 자리
    ringHeightM: 1.75,           // 재가열 고리
    ringRadiusM: 0.34,
  },

  // v66: 최대치 눈덩이 연타 파쇄 & 파편 해빙
  shatter: {
    bareHitsBase: 4,
    bareHitsPerLevels: 3,
    bareHitsCap: 7,
    hammerHitsRatio: 0.5,
    hammerHitsMin: 2,
    punchCooldownSec: 0.2,
    standGapM: 1.25,          // 최대치 공 표면과 플레이어 사이 최소 거리 (주먹이 닿는 간격)
    hammerCooldownSec: 0.32,
    hitstopSec: 0.036,
    burstHitstopSec: 0.07,
    squashSec: 0.24,
    squashAmp: 0.24,
    fragmentCountBase: 8,
    fragmentCountPerRatio: 2.2,
    fragmentCountPerBlast: 1.5,
    fragmentCountCap: 28,
    fragmentPoolCap: 96,
    fragmentRadiusMinM: 0.10,
    fragmentRadiusMaxM: 0.22,
    baseReachScale: 0.5,       // v78: 강화 0단계의 해빙·비산 반경 (v77 대비)
    reachPerBlast: 0.08,       // 압력 폭발 1레벨당
    reachPerHammer: 0.04,      // 망치 충격력 1레벨당
    smallHitsRatio: 0.6,       // v78: 가장 작은 공을 깨는 타수 비율 (클수록 1에 가까워진다)
    rangeMinM: 3.5,
    rangeBaseM: 5.4,
    rangePerRatio: 0.34,
    rangePerBlast: 0.28,
    forwardBias: 0.28,
    launchUpMin: 5.2,
    launchUpMax: 8.6,
    meltRadiusBaseM: 0.55,
    meltRadiusPerRatio: 0.125,
    meltRadiusPerBlast: 0.04,
    meltDepthBase: 2.0,
    meltDepthHeatMult: 1.1,
    meltDepthPerBlast: 0.12,
    meltDepthSizeExponent: 0.55,
    coreRadiusMult: 1.7,
    bounceRetention: 0.32,
    bounceUpSpeed: 2.4,
    residueSec: 0.55,
    maxFlightSec: 6.0,
  },

  // v72: 잔설 열전도 (edgeMeltConduction) — 주변이 녹은 얇은 눈이 저절로 녹는다
  edgeMelt: {
    ratioBase: 0.75,         // Lv1: 이웃 8칸 중 6칸 이상
    ratioPerLevel: 0.0625,
    ratioMin: 0.5,
    maxDepthBaseM: 0.45,
    maxDepthPerLevelM: 0.225,
    rateBaseMps: 0.12,
    rateGrowth: 1.42,
    meltedDepthM: 0.08,      // 이보다 얇은 이웃은 녹은 칸으로 센다
    passSec: 0.25,
    maxStepSec: 0.5,
    rangeM: 42,
    cellsPerFrame: 2048,
    settleSec: 4,            // 회수량 팝업은 모아서 한 번에
    popupMinLiters: 2,
    wispChance: 0.4,
    wispsPerPass: 3,
    wispRangeM: 26,
    wispSizeM: 0.6,
    wispOpacity: 0.3,
  },

  // v72: 파편 잔설 유도 (shatterSeeking) — 파편 일부가 남은 눈을 찾아 날아간다
  shatterSeek: {
    ratioBase: 0.35,
    ratioPerLevel: 0.125,
    ratioCap: 0.88,
    scanPerLevel: 0.12,
    meltBonusPerLevel: 0.08,
    samplesBase: 24,
    samplesPerLevel: 3,
    samplesCap: 36,
    minDepthM: 0.03,
    flightMinSec: 0.42,
    flightMaxSec: 0.78,
    islandWeight: 3.0,       // 주변이 많이 녹은 고립 잔설 우선
    thinWeight: 1.0,         // 얇게 남은 눈 우선
    thinDepthM: 0.9,
    crowdPenalty: 0.3,       // 이미 겨눈 자리 근처의 점수 감쇠
  },

  // 열기 망치(Thermal Hammer), 맨손 밀기 & [R] 자기장 끌어당김 원본 파라미터
  hammer: {
    basePushForce: 9.0,
    baseHammerForce: 15.5,
    impulseRatio: 0.12,        // v78: 타격은 균열을 내는 동작이다. 앞으로 밀리는 힘은 원래의 12%
    impulseRollCap: 0.5,       // 아무리 세게 쳐도 같은 공을 굴리는 속도의 절반을 넘지 않는다
    forcePerLevel: 0.18,
    massExponent: 0.35,
    swingRangeM: 4.5,
    slamRangeM: 4.2,
    holdThresholdSec: 0.14,
    reboundSpeedMult: 1.25,
    reboundMultPerPowerLevel: 0.035,
    reboundHeatGainRatio: 0.35,
    reboundMinSpeed: 0.55,
    reboundHitstopSec: 0.048,
    slamHitstopSec: 0.055,
    swingCooldownSec: 0.3,
    slamCooldownSec: 0.42,
    magnetBaseRangeM: 14.0,
    magnetRangePerLevel: 5.0,
    magnetPullSpeed: 19.0,
    magnetCooldownSec: 0.85,
  },

  // v67: 1인칭 굴리기·투척 손동작 원본 파라미터
  handMotion: {
    rollMinSpeed: 0.2,        // 이보다 느리면 손은 공을 짚고만 있는다
    rollCycleBase: 2.6,       // 교대 위상 속도 (rad/s) = (base + perSpeed * 속도) / 크기 저항
    rollCyclePerSpeed: 1.35,
    rollCycleSizeExponent: 0.25,
    rollStrokeForwardM: 0.1,  // v68: 타원 궤적의 앞뒤 반지름
    rollStrokeLiftM: 0.042,   // 되돌아올 때 떠오르고, 밀 때 눌리는 높이
    rollStrokeOutM: 0.026,    // 되돌아올 때 바깥으로 빠지는 폭
    rollStrokeDropM: 0.034,   // 둥근 윗면을 타고 앞으로 갈수록 내려가는 높이 (작은 공일수록 크다)
    rollScaleMin: 0.45,       // 막 밀기 시작했을 때의 손동작 폭
    rollFullSpeed: 3.2,       // 이 공 속도에서 손동작 폭이 최대
    rollCycleMomentumMin: 0.5,
    rollWristRad: 0.34,
    handSpreadBaseM: 0.1,     // 손 좌우 간격(중심에서 한 손까지) = base + radius * mult
    handSpreadPerRadius: 0.17,
    handSpreadMaxM: 0.42,
    smallClearFullM: 0.2,     // v70: 이 반지름까지는 작은 공 시야 보정 100%
    smallClearFadeM: 0.6,     // 여기서 사라진다
    smallHoldPushM: 0.16,     // 공을 조금 더 앞에 둔다
    smallHandLiftM: 0.035,
    smallHandYawRad: 0.5,     // 손가락 끝을 안쪽으로 모으고 팔은 바깥으로 뺀다
    contactUp: 0.72,          // 짚는 자리 = 중심 + 반지름 * (위 up + 카메라 쪽 toCam)
    contactToCam: 0.55,
    smallContactUp: 0.95,
    smallContactToCam: 0.1,
    leanDropM: 0.3,           // 작은 공을 굴릴 때 몸을 숙이는 높이
    leanPitchRad: 0.26,       // 그때 시선이 내려가는 각도
    leanFadeRadiusM: 1.1,     // 이 크기부터는 숙이지 않는다
    leanLookDownRad: 0.6,     // 이미 이만큼 내려다보고 있으면 시선은 더 내리지 않는다
    idleLeftPos: [-0.3, -0.24, -0.49], // v68: 왼손 대기 위치 (화면 안쪽·위로)
    idleLeftRot: [0.16, -0.3, -0.12],
  },

  // v70: 굴리기 무게감 — 바위 덜컹거림(Rock Rumble) & 무게 한계 버티기(Strain)
  rollFeel: {
    rumbleWaveBaseM: 0.34,     // 덜컹 한 번의 이동 거리 = base + perRadius * 반지름
    rumbleWavePerRadius: 0.9,
    rumbleMaxHz: 7,
    rumbleFullSpeed: 4.5,
    rumbleSizeBase: 0.55,
    rumbleSizePerRadius: 0.4,
    rumbleSizeMax: 1.35,
    rumbleFollowPerSec: 10,
    rumbleCamM: 0.0045,
    rumbleCamRollRad: 0.0024,
    rumbleHandM: 0.006,
    rumbleHandRad: 0.026,
    strainCurvePow: 1.35,      // 무게 비율 -> 버티기. 중간 크기까지는 티가 적고 한계 근처에서 급해진다
    strainIdleRatio: 0.35,     // 밀지 않고 짚고만 있을 때 남는 비율
    strainFollowPerSec: 5,
    strainLeanPitchRad: 0.11,
    strainLeanDropM: 0.12,
    strainRollKickRad: 0.017,  // 어깨를 번갈아 실으며 기우는 각도
    strainHeaveHz: 0.8,
    strainTremorHz: 10.5,
    strainTremorHandM: 0.0042,
    strainTremorHandRad: 0.026,
    strainTremorCamRad: 0.0014,
    strainPressTiltRad: 0.3,   // 손목을 세워 손바닥으로 누르는 각도
    strainPressDownM: 0.03,
    strainPressForwardM: 0.05,
  },

  // v70: 굴리기 소리 — 새로 녹이는 면적(m²/s)에 따라 지글거림과 젖은 눈 눌림이 커진다
  rollSound: {
    meltRateRef: 3,            // 이 속도로 녹일 때 세기 약 63%
    meltFollowPerSec: 9,
    minSpeed: 0.25,
    fullSpeed: 9.5,
    sizeFullM: 2.4,
    snowVolMax: 0.24,
    sizzleVolMin: 0.008,
    sizzleVolGain: 0.14,
    crackleVol: 0.2,
    squashVol: 0.17,
  },

  // v58: 달궈진 열탄(불똥)이 눈에 닿아 눈덩이로 뭉치는 원본 파라미터
  thermalCore: {
    coreRadiusM: 0.11,
    formDurationSec: 0.32,
    impactMeltRadiusM: 0.85,
    impactMeltDepthM: 0.48,
    formCarrySpeedRatio: 0.06, // v68: 착지 지점에 거의 멈춰 선다
  },

  // 수동-자동 시너지: 리바운드 오버차지 & [G] 원격 코스 오버드라이브
  overcharge: {
    durationSec: 6.0,
    durationPerLevel: 1.2,
    splitBonus: 1,
    meltRadiusMult: 1.6,
    meltRadiusPerLevel: 0.12,
    waterMult: 2.0,
    waterPerLevel: 0.25,
    remoteOverdriveDurationSec: 5.0,
    remoteOverdriveCooldownSec: 30.0,
  },

  // Phase 2+3: 물리 변주 코스 장치 4종 원본 파라미터
  contraptions: {
    maxTotalPlaced: 48,
    buildMaxRangeM: 18.0,
    buildMinRangeM: 2.4,
    demolishRangeM: 12.0,
    rotateStepDeg: 15,
    refundRatio: 1.0,
    costScalePerOwned: 0.2,

    split_gate: {
      slot: 1,
      unlockKey: 'unlockSplitGate',
      name: '분열 게이트',
      shortName: '분열',
      baseCost: 24,
      footprintRadiusM: 1.85,
      passWidthM: 3.2,
      archHeightM: 3.4,
      triggerHalfDepthM: 0.85,
      minRadiusMult: 1.35,
      baseMaxSplitGen: 1,
      maxSplitGenCap: 2,
      cooldownSec: 0.6,
      baseSplitCount: 2,
      maxSplitCountCap: 4,
      fanAngleMinDeg: 18,
      fanAngleMaxDeg: 32,
      childRadiusRatio: 0.72,
      childSpeedMult: 1.15,
      childHitCountAdd: 1,
      childGenAdd: 1,
      minEntrySpeed: 0.9,
    },

    launch_ramp: {
      slot: 2,
      unlockKey: 'unlockLaunchRamp',
      name: '점프 램프',
      shortName: '램프',
      baseCost: 32,
      footprintRadiusM: 1.75,
      slopeDeg: 30,
      widthM: 2.6,
      lengthM: 3.0,
      rampBaseSpeed: 14.0,
      speedPerLevel: 0.15,
      speedCarryMult: 1.3,
      launchVyBase: 11.5,
      launchVyPerLevel: 1.125,
      launchVyMin: 11.0,
      launchVyMax: 16.0,
      retriggerCooldownSec: 0.55,
      impactMinAirTimeSec: 0.42,
      impactBaseMult: 2.2,
      impactAirTimeMult: 0.8,
      impactHitCountMult: 0.15,
      impactPowerPerLevel: 0.05,
      impactBaseMeltDepth: 1.65,
      impactRollRetention: 0.65,
    },

    collector_hearth: {
      slot: 3,
      unlockKey: 'unlockCollector',
      name: '재점화 화로',
      shortName: '재점화',
      baseCost: 45,
      footprintRadiusM: 1.65,
      baseCollectRadiusM: 7.0,
      collectRadiusPerLevel: 1.75,
      maxCollectRadiusM: 14.0,
      captureMaxSpeed: 3.5,
      pullAccel: 14.5,
      absorbDistM: 1.35,
      maxInternalQueue: 4,
      reheatDurationSec: 0.8,
      minRadiusMult: 1.5,
      relaunchSpeedBase: 17.0,
      relaunchSpeedPerLevel: 2.0,
      relaunchOutletDistM: 1.75,
      relaunchImmunitySec: 1.1,
    },

    dispenser: {
      slot: 4,
      unlockKey: 'unlockDispenser',
      name: '자동 사출기',
      shortName: '사출기',
      baseCost: 60,
      footprintRadiusM: 1.55,
      baseIntervalSec: 8.0,
      intervalReductionPerLevel: 1.1,
      minIntervalSec: 2.5,
      maxPlacedCap: 6,
      initialDelaySec: 0.6,
      spawnRadiusMult: 1.4,
      spawnHeatRatio: 0.35,
      launchSpeedBase: 13.5,
      launchSpeedPerLevel: 1.25,
      outletDistM: 1.75,
    },
  },

  // Phase 3: 지열 간헐천(5개) & Thermal Roll-Bot(3대) 원본 파라미터
  treasures: {
    thawUnlockRatio: 0.7, // 주변 반경 눈 70% 이상 해빙 시 봉인 해제
    sampleRadiusM: 2.8,
    corePermanentMeltBonus: 0.08, // 영구 해빙 배율 보너스 (호환 유지)
    geyserRechargeRadiusM: 3.2,
    geyserPulseIntervalSec: 2.6,
    rollBotSpeed: 6.4,
    rollBotSeekRangeM: 55.0,
    rollBotNudgeSpeed: 10.5,
    rollBotIdleBallMaxSpeed: 1.4,
  },

  // v73: 동결 고철 더미(흙무덤) & 잔해 음파 탐지기 원본 파라미터
  scrapMounds: {
    exposeMeltRatio: 0.75,
    outlineMeltRatio: 0.50,
    sampleRadiusM: 2.2,
    interactRangeM: 3.8,
    baseScrapReward: 10,
    tierGrowth: 1.55,
    rewardPerToolLevel: 0.18,
    radarCooldownSec: 4.0,
    radarBaseRadiusM: 24.0,
    radarPerLevelM: 8.0,
    radarBallRadiusBonus: 4.0,
    radarHeatBonusM: 6.0,
    radarMaxBeacons: 6,
    radarBeaconDurationSec: 3.8,
    spawnCountZ1: 54,
    spawnCountZ2: 65,
    spawnCountZ3: 90,
  },

  // v73: 융해수 -> 휴대 응축 탱크 (Lv0에서 맨손으로 약 30초면 가득 찬다)
  water: {
    baseLitersPerM2: 0.29,
    hitCountBonusPerHit: 0.25,
    baseTankCapacityL: 45,
    tankGrowthRate: 1.24,
    overpressureRatio: 1.3,      // v78: 용량의 130%까지 과압으로 버틴다
    overpressureSpeedMult: 0.62, // 과압(100~130%) 동안 걷기·밀기 속도
    ventRepeatSec: 6,            // 과압 동안 안전 밸브가 김을 뿜는 간격
    blockedNoticeSec: 1.4,       // 130%에서 막혔다는 안내의 최소 간격
    burstPopupMinL: 1,
  },

  // v73: 거점 보일러 (중앙 지열 보일러, 앞쪽 융해수 투입구)
  boiler: {
    rangeM: 4.5,
    baseConversionRate: 1.0,
    efficiencyPerLevel: 0.15,
    minDrainL: 1,
    grabFirstTankRatio: 0.2, // 눈덩이를 조준 중이고 탱크가 이보다 비었으면 [E]는 잡기가 먼저
  },

  // v73: 동결 부품 덩어리 휴대 & 1칸 해동로
  frozenChunk: {
    baseCarryLimit: 1,
    pickupRangeM: 2.4,
    dropForwardM: 0.9,
    thawBaseSec: 8.0,           // v74: 가장 낮은 종류 8초, 가장 높은 종류 약 15초
    thawTierGrowth: 1.134,
    thawSpeedPerLevel: 0.15,    // 해동로 강화 1레벨당 속도
    thawSpeedPerDegree: 0.01,   // 계곡이 1°C 따뜻해질 때마다 속도
    iceScaleMin: 0.5,           // 다 녹기 직전 얼음 껍질 크기 비율
    iceOpacity: 0.62,
    bellRangeM: 45,             // 해동 완료 종소리가 들리는 거리
    deliverSec: 0.9,            // 완성품이 자재 랙으로 날아가는 시간
    partsPerChunk: 1,
    partsPerToolLevel: 0.2,
    doneNoticeSec: 3.2,
  },

  // v75: 지금 열려 있는 챕터. 이보다 뒤 챕터의 강화·장치는 숨기고 살 수 없다
  chapter: 1,

  // v75: Ch.1 소형 기계. 값은 작업대에서 고철로 치르고, 설치와 회수는 무료다
  machines: {
    interactRangeM: 2.3,       // [E] 손이 닿는 거리
    recallRangeM: 9.0,         // [X]/[RMB] 회수 조준 거리
    buildMinRangeM: 1.8,
    buildMaxRangeM: 9.0,
    buildSnapM: 0.25,
    rotateStepDeg: 15,
    spacingM: 0.35,            // 기계끼리 떨어져야 하는 여유
    assemblySec: 1.8,          // 조립 패드 연출 시간
    craftCostGrowth: 1.32,     // 한 대 늘 때마다 제작비 배율

    heat_stake: {
      footprintM: 0.5,
      craftCost: 14,
      maxOwned: 6,
      baseRadiusM: 2.6,
      radiusPerLevel: 0.24,
      baseRateMps: 0.05,       // 초당 녹이는 눈 두께 (m)
      ratePerLevel: 0.3,
      baseIntervalSec: 1.2,    // 해빙 펄스 주기 (고압 연소로 짧아진다)
      warmSpeedPerLevel: 0.14,
      warmThawRatio: 0.6,      // 주변이 이만큼 녹으면 바닥이 데워지기 시작한다
      warmUpSec: 2.5,
    },

    hand_sled: {
      footprintM: 0.9,
      craftCost: 30,
      maxOwned: 1,
      baseCapacity: 3,
      capacityPerLevel: 1,
      ropeM: 2.1,              // 손잡이를 잡았을 때 사람과 썰매 중심 사이
      snagM: 1.6,              // 장애물에 걸려 이만큼 더 벌어지면 손잡이를 놓친다
      handleZoneM: 1.15,       // 썰매 앞 손잡이에서 이 거리 안이면 [E]가 잡기
      furnaceReachM: 5.5,      // 해동로에서 이 안에 세워 두면 짐칸에서 바로 넣는다
      turnPerSec: 9,
      basePullMult: 0.94,
      loadPenalty: 0.075,      // 짐 1개당 감속
      runnerRelief: 0.68,      // 썰매날 1레벨마다 남는 감속 비율
      runnerBonus: 0.035,      // 썰매날 1레벨당 견인 속도 보너스
      minPullMult: 0.4,
      skidWidthBaseM: 0.9,
      skidWidthPerLevelM: 0.3,
      skidDepthBaseM: 0.35,
      skidDepthPerLevelM: 0.2,
      skidStepM: 0.4,          // 이 거리마다 한 번 녹인다
    },

    clockwork_pinger: {
      footprintM: 0.6,
      craftCost: 20,
      maxOwned: 3,
      baseRadiusM: 16,
      radiusPerLevelM: 7,
      baseSpringSec: 25,
      springPerLevelSec: 12,
      basePulseSec: 4.0,
      pulseDecay: 0.88,        // 스프링 1레벨마다 펄스 주기 배율
      beaconHoldRatio: 1.15,   // 빛기둥이 다음 펄스까지 끊기지 않게 남는 비율
      maxBeacons: 12,
      windSec: 1.1,            // 태엽 감는 동작 시간
      fractureLevelsPerHit: 1.5,
      fractureMaxHits: 2,
      fractureTierUpPerLevel: 0.12, // 한 단계 좋은 부품이 나올 확률
    },

    scrap_sweeper: {
      footprintM: 0.75,
      craftCost: 26,
      maxOwned: 2,
      baseRadiusM: 8,
      radiusPerLevelM: 3.5,
      compressPerLevel: 0.16,
      dustRatio: 0.2,          // 발굴 1번에 딸려 오는 고철 가루 (해동 보상 대비)
      pullSpeedMps: 2.6,       // 떨어진 덩어리를 끌어오는 속도
      pulsePullSpeedMps: 26,   // 충격파가 덩어리를 낚아채는 속도
      pulsePullSec: 1.2,
      trayRadiusM: 1.15,       // 덩어리를 늘어놓는 둘레
      traySlots: 8,
      pulseCooldownSec: 8,
      pulseThinBaseM: 0.35,    // 충격파가 털어내는 눈 두께 한도
      pulseThinPerLevelM: 0.12,
    },

    spring_kicker: {
      footprintM: 1.0,
      craftCost: 30,
      maxOwned: 2,
      launchBaseSpeed: 15,
      tensionPerLevel: 0.16,
      launchPitchDeg: 42,
      launchHeightM: 0.75,     // 튕겨 오르는 순간 발판 위 높이
      triggerRadiusM: 0.95,    // 눈덩이 중심이 여기 들어오면 튕긴다 (+ 반지름의 일부)
      triggerBallRatio: 0.35,
      triggerHeightM: 1.3,
      retriggerSec: 0.6,
      kickSec: 0.55,           // 발판이 튀어 올랐다 돌아오는 시간
      impactMinRadiusM: 3.4,
      impactBaseMult: 4.4,
      impactAirMult: 0.55,
      impactPowerPerLevel: 0.1,
      rollRetention: 0.5,      // 착탄 뒤 남는 속도
      preheatBase: 0.2,
      preheatPerLevel: 0.1,
      waterBonusPerLevel: 0.08,
      boilerSharePerLevel: 0.12, // 탱크가 넘칠 때 보일러로 바로 보내는 비율
      splitFanStepDeg: 14,
      splitVolumeKeep: 1.35,   // 쪼갠 조각들의 부피 합 / 원래 부피 (달궈진 날이 눈을 부풀린다)
    },

    relay_valve: {
      footprintM: 0.5,
      craftCost: 22,
      maxOwned: 6,
      baseLinkRangeM: 18,
      linkRangePerLevelM: 6,
      pressurePerLevel: 0.08,
      warmHalfWidthM: 1.6,     // 배관 양옆으로 녹는 폭
      warmRateMps: 0.07,
      warmRatePerLevel: 0.25,
      warmPulseSec: 1.0,
      warmStepM: 1.5,          // 배관을 따라 녹이는 간격
      warmMaxDepthM: 0.12,     // 눈이 이보다 얇아진 자리부터 빨라진다
      warmSpeedPerLevel: 0.12,
    },
  },

  // v73: 계곡 기온 (해빙 면적 제곱근 + 복구한 지열 설비 수)
  temperature: {
    baseC: -45.0,
    perSqrtM2: 0.02,
    perMachineC: 0.3,
    maxC: 4.0,
    gaugeMinC: -47.0,        // 온도계 눈금 아래·위 끝
    gaugeMaxC: -30.0,
  },

  // v73: 옛 세이브의 현금·발굴물을 새 자원으로 바꾸는 환산 (새 가격표와 같은 구매력이 되게)
  legacySave: {
    cashScale: 1.9,
    cashExponent: 0.47,
    scrapRate: 0.6,
  },

  // Phase 3: 30분 데모 마일스톤 5단계 (상단 비차단 토스트)
  milestones: [
    { id: 'm_1k', areaM2: 1_000, title: '첫 눈길 개척', subtitle: '1,000 m² 해빙 달성' },
    { id: 'm_10k', areaM2: 10_000, title: '연쇄의 시작', subtitle: '10,000 m² 해빙 달성' },
    { id: 'm_50k', areaM2: 50_000, title: '협곡 해동', subtitle: '50,000 m² 해빙 달성' },
    { id: 'm_120k', areaM2: 120_000, title: '열기 네트워크', subtitle: '120,000 m² 해빙 달성' },
    { id: 'm_250k', areaM2: 250_000, title: '1단계 계곡 완전 해방 — 데모 클리어! 계속 플레이 가능', subtitle: '250,000 m² 목표 돌파' },
  ],
});

export const FROZEN_TIERS = Object.freeze([
  { id: 'frozen_bolts', name: '동결 볼트 뭉치', zone: 1, baseHits: 3, tierIndex: 0, partId: 'bolt' },
  { id: 'frozen_gear', name: '동결 기어박스', zone: 1, baseHits: 3, tierIndex: 1, partId: 'gear' },
  { id: 'frozen_pipe', name: '동결 구리 파이프', zone: 2, baseHits: 4, tierIndex: 2, partId: 'pipe' },
  { id: 'frozen_valve', name: '동결 황동 밸브', zone: 2, baseHits: 4, tierIndex: 3, partId: 'valve' },
  { id: 'frozen_coil', name: '동결 유도 코일', zone: 3, baseHits: 5, tierIndex: 4, partId: 'coil' },
  { id: 'frozen_core', name: '동결 동력 코어', zone: 3, baseHits: 5, tierIndex: 5, partId: 'core' },
]);

/** 해동하면 나오는 기계 부품 (표시 순서) */
export const PART_DEFS = Object.freeze([
  { id: 'bolt', name: '볼트' },
  { id: 'gear', name: '기어' },
  { id: 'pipe', name: '파이프' },
  { id: 'valve', name: '밸브' },
  { id: 'coil', name: '코일' },
  { id: 'core', name: '동력 코어' },
]);

export const UPGRADE_TABS = Object.freeze([
  { id: 'boiler', label: '탱크 & 용광로' },
  { id: 'snowball', label: '열탄 & 눈덩이' },
  { id: 'gear', label: '장비 & 이동' },
]);

/** Ch.1 소형 기계 6종 (핫바 [1]~[6] 순서) */
export const CH1_MACHINES = Object.freeze([
  { id: 'heat_stake', name: '열기 말뚝', short: '말뚝', unlockKey: 'unlockHeatStake', desc: '눈밭에 꽂아 두면 둘레의 눈을 천천히 녹인다' },
  { id: 'hand_sled', name: '간이 화물 썰매', short: '썰매', unlockKey: 'unlockHandSled', desc: '동결 부품을 여러 개 싣고 끌어서 나른다' },
  { id: 'clockwork_pinger', name: '태엽식 탐지 핀', short: '탐지 핀', unlockKey: 'unlockPinger', desc: '태엽을 감아 두면 눈 속 흙무덤을 빛기둥으로 짚어 준다' },
  { id: 'scrap_sweeper', name: '자석 고철 수거기', short: '수거기', unlockKey: 'unlockSweeper', desc: '떨어진 동결 덩어리를 끌어모으고, 곁에서 발굴하면 고철 가루를 더 건져 올린다' },
  { id: 'spring_kicker', name: '스프링 투석 발판', short: '투석 발판', unlockKey: 'unlockKicker', desc: '눈덩이를 올리면 화살표 쪽으로 멀리 튕겨 내 눈을 터뜨린다' },
  { id: 'relay_valve', name: '중계 증기 말뚝', short: '증기 말뚝', unlockKey: 'unlockRelay', desc: '보일러와 배관으로 이어 두면 들판에서 [E]로 탱크를 비울 수 있다' },
]);

/**
 * station: 파는 곳 (survivor = 생존자 정비대, workshop = 기계 공학대)
 * machine: 그 기계의 전용 강화. chapter: 열리는 챕터 (없으면 1)
 */
export const UPGRADE_DEFS = Object.freeze([
  // [생존자 정비대 1. 탱크 & 용광로]
  { id: 'tankCapacity', station: 'survivor', tab: 'boiler', name: '휴대 응축 탱크', icon: 'tank', currency: 'steamPower', maxLevel: 8, baseCost: 26, growthRate: 1.62 },
  { id: 'boilerEfficiency', station: 'survivor', tab: 'boiler', name: '보일러 정제 효율', icon: 'boiler', currency: 'steamPower', maxLevel: 6, baseCost: 38, growthRate: 2.1 },
  { id: 'ballSpawnSpeed', station: 'survivor', tab: 'snowball', name: '배출대 가열 속도', icon: 'heat', currency: 'steamPower', maxLevel: 6, baseCost: 20, growthRate: 1.9 },
  { id: 'furnaceSpeed', station: 'survivor', tab: 'boiler', name: '용광로 해동 속도', icon: 'furnace', currency: 'steamPower', maxLevel: 5, baseCost: 34, growthRate: 1.9 },
  { id: 'handCarryLimit', station: 'survivor', tab: 'boiler', name: '운반 스트랩', icon: 'carry', currency: 'scrap', maxLevel: 3, baseCost: 28, growthRate: 2.2 },

  // [생존자 정비대 2. 열탄 & 눈덩이]
  { id: 'maxBallSize', station: 'survivor', tab: 'snowball', name: '밀기 힘 · 최대 눈덩이', icon: 'size', currency: 'steamPower', maxLevel: 10, baseCost: 18, growthRate: 2.17 },
  { id: 'snowAbsorption', station: 'survivor', tab: 'snowball', name: '눈 흡수율', icon: 'absorb', currency: 'steamPower', maxLevel: 8, baseCost: 23, growthRate: 2.09 },
  { id: 'coreHeat', station: 'survivor', tab: 'snowball', name: '열탄 코어 축열', icon: 'heat', currency: 'steamPower', maxLevel: 10, baseCost: 22, growthRate: 2.01 },
  { id: 'maxActiveBalls', station: 'survivor', tab: 'snowball', name: '열탄 최대 개수', icon: 'balls', currency: 'steamPower', maxLevel: 6, baseCost: 34, growthRate: 2.1 },
  { id: 'edgeMeltConduction', station: 'survivor', tab: 'snowball', name: '잔설 열전도', icon: 'edge_melt', currency: 'steamPower', maxLevel: 5, baseCost: 13, growthRate: 1.45 },
  { id: 'shatterSeeking', station: 'survivor', tab: 'snowball', name: '파편 잔설 유도', icon: 'shatter_seek', currency: 'steamPower', maxLevel: 5, baseCost: 14, growthRate: 1.48 },

  // [생존자 정비대 3. 장비 & 이동]
  { id: 'unlockThermalHammer', station: 'survivor', tab: 'gear', name: '열기 망치 해금', icon: 'hammer_power', currency: 'scrap', maxLevel: 1, baseCost: 55, growthRate: 1.0 },
  { id: 'hammerForce', station: 'survivor', tab: 'gear', name: '망치 충격력', icon: 'hammer_power', currency: 'steamPower', requires: 'unlockThermalHammer', maxLevel: 10, baseCost: 21, growthRate: 2.0 },
  { id: 'pressureBlast', station: 'survivor', tab: 'gear', name: '압력 폭발', icon: 'pressure_blast', currency: 'steamPower', requires: 'unlockThermalHammer', maxLevel: 10, baseCost: 24, growthRate: 2.04 },
  { id: 'overchargeChain', station: 'survivor', tab: 'gear', name: '오버차지 연쇄', icon: 'overcharge', currency: 'steamPower', requires: 'unlockThermalHammer', maxLevel: 5, baseCost: 71, growthRate: 2.46 },
  { id: 'excavationTool', station: 'survivor', tab: 'gear', name: '발굴 도구', icon: 'shovel', currency: 'scrap', maxLevel: 5, baseCost: 25, growthRate: 1.7 },
  { id: 'sprintBoots', station: 'survivor', tab: 'gear', name: '설원 질주 부츠', icon: 'boots', currency: 'steamPower', maxLevel: 6, baseCost: 25, growthRate: 2.05 },
  { id: 'skiDash', station: 'survivor', tab: 'gear', name: '열기 스키 대시', icon: 'ski_dash', currency: 'steamPower', maxLevel: 4, baseCost: 55, growthRate: 2.39 },

  // [기계 공학대] 설계도 6종
  { id: 'unlockHeatStake', station: 'workshop', name: '열기 말뚝 설계도', icon: 'heat_stake', currency: 'scrap', maxLevel: 1, baseCost: 22, growthRate: 1.0 },
  { id: 'unlockHandSled', station: 'workshop', name: '화물 썰매 설계도', icon: 'hand_sled', currency: 'scrap', maxLevel: 1, baseCost: 24, growthRate: 1.0 },
  { id: 'unlockPinger', station: 'workshop', name: '탐지 핀 설계도', icon: 'clockwork_pinger', currency: 'scrap', maxLevel: 1, baseCost: 38, growthRate: 1.0 },
  { id: 'unlockSweeper', station: 'workshop', name: '고철 수거기 설계도', icon: 'scrap_sweeper', currency: 'scrap', maxLevel: 1, baseCost: 44, growthRate: 1.0 },
  { id: 'unlockKicker', station: 'workshop', name: '투석 발판 설계도', icon: 'spring_kicker', currency: 'scrap', maxLevel: 1, baseCost: 48, growthRate: 1.0 },
  { id: 'unlockRelay', station: 'workshop', name: '증기 말뚝 설계도', icon: 'relay_valve', currency: 'scrap', maxLevel: 1, baseCost: 52, growthRate: 1.0 },

  // [기계 공학대] 기계별 전용 강화 3갈래씩
  { id: 'heatStake_radius', station: 'workshop', machine: 'heat_stake', name: '열복사 범위 증가', icon: 'stake_radius', currency: 'steamPower', requires: 'unlockHeatStake', maxLevel: 5, baseCost: 24, growthRate: 1.85 },
  { id: 'heatStake_speed', station: 'workshop', machine: 'heat_stake', name: '고압 연소', icon: 'stake_speed', currency: 'steamPower', requires: 'unlockHeatStake', maxLevel: 5, baseCost: 22, growthRate: 1.85 },
  { id: 'heatStake_warmGround', station: 'workshop', machine: 'heat_stake', name: '지열 경화 바닥', icon: 'stake_ground', currency: 'scrap', requires: 'unlockHeatStake', maxLevel: 5, baseCost: 22, growthRate: 1.7 },
  { id: 'sled_capacity', station: 'workshop', machine: 'hand_sled', name: '적재 프레임 확장', icon: 'sled_capacity', currency: 'scrap', requires: 'unlockHandSled', maxLevel: 4, baseCost: 28, growthRate: 1.75 },
  { id: 'sled_runners', station: 'workshop', machine: 'hand_sled', name: '왁스 강철 썰매날', icon: 'sled_runners', currency: 'steamPower', requires: 'unlockHandSled', maxLevel: 5, baseCost: 24, growthRate: 1.85 },
  { id: 'sled_heatedSkids', station: 'workshop', machine: 'hand_sled', name: '하부 예열 스키드', icon: 'sled_skids', currency: 'steamPower', requires: 'unlockHandSled', maxLevel: 4, baseCost: 40, growthRate: 2.0 },
  { id: 'pinger_radius', station: 'workshop', machine: 'clockwork_pinger', name: '공명 안테나 연장', icon: 'pinger_radius', currency: 'steamPower', requires: 'unlockPinger', maxLevel: 5, baseCost: 24, growthRate: 1.85 },
  { id: 'pinger_spring', station: 'workshop', machine: 'clockwork_pinger', name: '강화 태엽 스프링', icon: 'pinger_spring', currency: 'steamPower', requires: 'unlockPinger', maxLevel: 5, baseCost: 22, growthRate: 1.8 },
  { id: 'pinger_fracture', station: 'workshop', machine: 'clockwork_pinger', name: '지층 균열 파동', icon: 'pinger_fracture', currency: 'scrap', requires: 'unlockPinger', maxLevel: 3, baseCost: 45, growthRate: 2.1 },
  { id: 'sweeper_radius', station: 'workshop', machine: 'scrap_sweeper', name: '전자석 코일 증폭', icon: 'sweeper_radius', currency: 'steamPower', requires: 'unlockSweeper', maxLevel: 5, baseCost: 26, growthRate: 1.85 },
  { id: 'sweeper_compress', station: 'workshop', machine: 'scrap_sweeper', name: '고철 압축 파쇄 통', icon: 'sweeper_compress', currency: 'scrap', requires: 'unlockSweeper', maxLevel: 5, baseCost: 30, growthRate: 1.75 },
  { id: 'sweeper_pulse', station: 'workshop', machine: 'scrap_sweeper', name: '자성 충격파', icon: 'sweeper_pulse', currency: 'steamPower', requires: 'unlockSweeper', maxLevel: 4, baseCost: 42, growthRate: 2.0 },
  { id: 'kicker_tension', station: 'workshop', machine: 'spring_kicker', name: '고장력 강철 코일', icon: 'kicker_tension', currency: 'steamPower', requires: 'unlockKicker', maxLevel: 5, baseCost: 28, growthRate: 1.85 },
  { id: 'kicker_preheat', station: 'workshop', machine: 'spring_kicker', name: '예열 발사판', icon: 'kicker_preheat', currency: 'steamPower', requires: 'unlockKicker', maxLevel: 5, baseCost: 26, growthRate: 1.85 },
  { id: 'kicker_splitter', station: 'workshop', machine: 'spring_kicker', name: '다중 분열 갈퀴', icon: 'kicker_splitter', currency: 'scrap', requires: 'unlockKicker', maxLevel: 3, baseCost: 45, growthRate: 2.1 },
  { id: 'relay_range', station: 'workshop', machine: 'relay_valve', name: '배관 연결 사거리', icon: 'relay_range', currency: 'steamPower', requires: 'unlockRelay', maxLevel: 5, baseCost: 26, growthRate: 1.85 },
  { id: 'relay_pressure', station: 'workshop', machine: 'relay_valve', name: '고압 흡입 밸브', icon: 'relay_pressure', currency: 'steamPower', requires: 'unlockRelay', maxLevel: 5, baseCost: 30, growthRate: 1.9 },
  { id: 'relay_warmLine', station: 'workshop', machine: 'relay_valve', name: '배관 방열 통로', icon: 'relay_warm', currency: 'scrap', requires: 'unlockRelay', maxLevel: 4, baseCost: 35, growthRate: 1.8 },

  // [Ch.2 이후] 큰 코스 장치와 원격 기술. 지금은 숨겨 두고 살 수 없다
  { id: 'magnetPull', chapter: 2, name: '자기장 끌어당김', icon: 'magnet', currency: 'steamPower', maxLevel: 5, baseCost: 45, growthRate: 2.17 },
  { id: 'scrapRadar', chapter: 2, name: '잔해 음파 탐지기', icon: 'radar', currency: 'scrap', maxLevel: 4, baseCost: 30, growthRate: 1.8 },
  { id: 'unlockSplitGate', chapter: 2, name: '분열 게이트', icon: 'split_gate', hybridCurrency: true, maxLevel: 4, baseCost: 55, growthRate: 4.5 },
  { id: 'unlockLaunchRamp', chapter: 2, name: '점프 램프', icon: 'launch_ramp', hybridCurrency: true, maxLevel: 5, baseCost: 85, growthRate: 3.2 },
  { id: 'unlockCollector', chapter: 2, name: '재점화 화로', icon: 'collector', hybridCurrency: true, maxLevel: 5, baseCost: 180, growthRate: 2.9 },
  { id: 'unlockDispenser', chapter: 2, name: '자동 사출기', icon: 'dispenser', hybridCurrency: true, maxLevel: 6, baseCost: 420, growthRate: 2.2 },
  { id: 'remoteOverdrive', chapter: 2, name: '원격 코스 오버드라이브', icon: 'overdrive', currency: 'steamPower', maxLevel: 1, baseCost: 450, growthRate: 1.0 },
]);

export const UPGRADE_MAP = Object.freeze(Object.fromEntries(UPGRADE_DEFS.map((u) => [u.id, u])));

const MACHINE_BY_ID = new Map(CH1_MACHINES.map((m) => [m.id, m]));

/** v75: 이름이 바뀐 강화 (옛 세이브의 이름 -> 지금 이름) */
export const RENAMED_UPGRADES = Object.freeze({
  handCarry: 'handCarryLimit',
  maxSnowballSize: 'maxBallSize',
  lavaCoreHeat: 'coreHeat',
  hammerPower: 'hammerForce',
  snowBoots: 'sprintBoots',
  thermalSkiDash: 'skiDash',
});

export const TOTAL_AREA_M2 = BALANCE.world.areaM2;
export const R_MIN = BALANCE.snowball.rMin;
export const SNOW_SHALLOW_DEPTH = BALANCE.movement.snowShallowDepth;

export const CONTRAPTION_ORDER = Object.freeze([
  'split_gate',
  'launch_ramp',
  'collector_hearth',
  'dispenser',
]);

// ── 업그레이드 비용 원본 수식 ─────────────────────────────────────────────

/** getUpgradeCost(baseCost, growthRate, level) = Math.round(baseCost * Math.pow(growthRate, level)) */
export function getUpgradeCost(baseCost, growthRate, level = 0) {
  return Math.round(baseCost * Math.pow(growthRate, Math.max(0, level)));
}

export function getUpgradeCostById(id, level = 0) {
  const def = UPGRADE_MAP[id];
  if (!def || level >= def.maxLevel) return Infinity;
  return getUpgradeCost(def.baseCost, def.growthRate, level);
}

/** 하이브리드 자원 규칙: 코스 장치 4종은 Lv0->1 해금 시 'scrap'(고철), Lv1+ 강화 시 'steamPower'(증기 동력) */
export function getUpgradeCurrency(defOrId, level = 0) {
  const def = typeof defOrId === 'string' ? UPGRADE_MAP[defOrId] : defOrId;
  if (!def) return 'steamPower';
  if (def.hybridCurrency) return level <= 0 ? 'scrap' : 'steamPower';
  return def.currency === 'scrap' ? 'scrap' : 'steamPower';
}

/** 지금 챕터에서 살 수 있는 강화인지 */
export function isUpgradeAvailable(defOrId) {
  const def = typeof defOrId === 'string' ? UPGRADE_MAP[defOrId] : defOrId;
  return Boolean(def) && (def.chapter || 1) <= BALANCE.chapter;
}

/** fromLevel -> toLevel 로 낮출 때 돌려줄 자원 { steamPower, scrap } */
export function getUpgradeRefund(id, fromLevel, toLevel = 0) {
  const refund = { steamPower: 0, scrap: 0 };
  const def = UPGRADE_MAP[id];
  for (let lvl = toLevel; lvl < fromLevel; lvl++) refund[getUpgradeCurrency(def, lvl)] += getUpgradeCost(def.baseCost, def.growthRate, lvl);
  return refund;
}

/** 선행 업그레이드(unlockThermalHammer 등) 충족 여부 */
export function isUpgradePrereqMet(defOrId, upgrades = {}) {
  const def = typeof defOrId === 'string' ? UPGRADE_MAP[defOrId] : defOrId;
  if (!def || !def.requires) return true;
  return (upgrades[def.requires] || 0) >= 1;
}

// ── 3구역 동심원 월드 · 적설 깊이 · 열저항 원본 수식 ──────────────────────

export function getWorldSize() {
  const size = Math.sqrt(BALANCE.world.areaM2);
  return { size, half: size * 0.5 };
}

/** 차감식 남은 적설 면적 (m²): Math.max(0, TOTAL_AREA_M2 - meltedAreaM2) */
export function getRemainingSnowAreaM2(meltedAreaM2 = 0) {
  return Math.max(0, TOTAL_AREA_M2 - Math.max(0, meltedAreaM2));
}

export function getZoneDef(zoneId = 1) {
  return BALANCE.zones[Math.min(BALANCE.zones.length - 1, Math.max(0, Math.floor(zoneId) - 1))] || BALANCE.zones[0];
}

export function getZoneAtPosition(x, z, hearthX = 0, hearthZ = 0) {
  const dist = Math.hypot(x - hearthX, z - hearthZ);
  for (const zDef of BALANCE.zones) {
    if (dist <= zDef.radiusBound) return zDef.id;
  }
  return BALANCE.zones[BALANCE.zones.length - 1].id;
}

/** 구역 눈 두께에 따른 융해수 배율 (zoneDepthFactor) */
export function getZoneDepthFactor(zone = 1) {
  return getZoneDef(zone).waterDepthFactor;
}

/** v73: 구역 해빙 목표 진행 { melted, goal, remaining, ratio, done } */
export function getZoneMeltProgress(zone = 1, meltedM2 = 0) {
  const goal = getZoneDef(zone).meltGoalM2;
  const melted = Math.min(goal, Math.max(0, meltedM2));
  return { melted, goal, remaining: goal - melted, ratio: melted / goal, done: melted >= goal };
}

/** 거리별 열저항 (Zone 1: 1.0, Zone 2: 2.0, Zone 3: 3.6) */
export function getMeltResistanceAt(x, z, hearthX = 0, hearthZ = 0) {
  const dist = Math.hypot(x - hearthX, z - hearthZ);
  const z1 = BALANCE.zones[0];
  const z2 = BALANCE.zones[1];
  const z3 = BALANCE.zones[2];
  if (dist <= z1.radiusBound) return z1.meltResistance;
  if (dist <= z2.radiusBound) return z2.meltResistance;
  if (dist <= z3.radiusBound) return z3.meltResistance;
  return z3.meltResistance + (dist - z3.radiusBound) * 0.004;
}

/** 3구역 동심원 초기 적설 깊이 (Zone 1=1.0m, Zone 2=2.2m, Zone 3=4.5m; 중앙 화로 바로 주변만 평탄) */
export function getInitialSnowDepthAt(x, z, hearthX = 0, hearthZ = 0) {
  const dist = Math.hypot(x - hearthX, z - hearthZ);
  if (dist < BALANCE.hearth.clearSnowRadiusM) return 0;

  const ridgeNoise =
    0.08 * Math.sin(x * 0.14 + z * 0.11) +
    0.05 * Math.cos(x * 0.23 - z * 0.19);

  const z1 = BALANCE.zones[0];
  const z2 = BALANCE.zones[1];
  const z3 = BALANCE.zones[2];

  let baseDepth;
  if (dist <= z1.radiusBound) {
    // 화로 주변 2.4~6m에서 부드럽게 Zone 1 기준 1.0m로 상승
    const ramp = Math.min(1, Math.max(0, (dist - BALANCE.hearth.clearSnowRadiusM) / 4.2));
    baseDepth = 0.28 + (z1.snowDepth - 0.28) * ramp;
  } else if (dist <= z2.radiusBound) {
    const blend = Math.min(1, (dist - z1.radiusBound) / 14.0);
    baseDepth = z1.snowDepth + (z2.snowDepth - z1.snowDepth) * blend;
  } else if (dist <= z3.radiusBound) {
    const blend = Math.min(1, (dist - z2.radiusBound) / 18.0);
    baseDepth = z2.snowDepth + (z3.snowDepth - z2.snowDepth) * blend;
  } else {
    const far = BALANCE.world.farSnow;
    baseDepth = Math.min(far.maxDepthM, z3.snowDepth + (dist - far.fromM) * far.growthPerM);
  }

  let depth = Math.max(0.22, baseDepth + ridgeNoise);

  // v60: 계곡 목교 상판 & 옛 폐광 철길 입구 적설을 0~0.08m로 부드럽게 감쇠해 눈 밑 침수 방지
  const cz = BALANCE.world.clearZones;
  if (cz) {
    const br = cz.bridge;
    const bdx = Math.max(0, Math.abs(x - br.x) - br.halfW);
    const bdz = Math.max(0, Math.abs(z - br.z) - br.halfL);
    const bDist = Math.hypot(bdx, bdz);
    if (bDist < br.blendMarginM) {
      const bMask = _smoothstep(0, br.blendMarginM, bDist);
      depth = br.maxDepthM + (depth - br.maxDepthM) * bMask;
    }

    const mn = cz.mine;
    const mDist = Math.hypot(x - mn.x, z - mn.z);
    if (mDist < mn.radiusM + mn.blendMarginM) {
      const mMask = _smoothstep(mn.radiusM * 0.72, mn.radiusM + mn.blendMarginM, mDist);
      depth = mn.maxDepthM + (depth - mn.maxDepthM) * mMask;
    }

    const op = cz.outpost;
    for (const f of BALANCE.outpost.layout.floors) {
      const fDist = Math.hypot(Math.max(0, Math.abs(x - f.x) - f.w * 0.5), Math.max(0, Math.abs(z - f.z) - f.d * 0.5));
      if (fDist < op.blendMarginM) depth = op.maxDepthM + (depth - op.maxDepthM) * _smoothstep(0, op.blendMarginM, fDist);
    }
  }

  return Math.max(0, depth);
}

/** v78: 풀·이끼 단계에 닿은 땅인지. 눈 두께는 줄어들기만 하므로 한 번 참이면 끝까지 참이다 */
export function isGroundThawed(snowDepth, initDepth) {
  const { center, width } = BALANCE.thawShader.thawed;
  return getTerrainSurfaceOffset(snowDepth, initDepth).meltFactor >= center - width * 0.5;
}

// ── v57 시각 적설 높이 단일 원본 수식 (청크·플레이어·눈덩이·장치·보물 공용) ──

function _smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / Math.max(1e-6, e1 - e0)));
  return t * t * (3 - 2 * t);
}

/**
 * 논리적 적설 두께(snowDepth) -> 3D 시각 적설 높이(m) 지수 포화 원본 수식:
 * depth 0.5m -> ~0.37m, 1.0m -> ~0.62m, 2.2m -> ~0.94m, 4.5m -> ~1.12m (최대 1.15m 포화)
 */
export function getVisualSnowHeight(snowDepth) {
  if (snowDepth <= 0.005) return 0;
  const sv = BALANCE.snowVisual;
  return sv.visualMaxHeightM * (1 - Math.exp(-snowDepth * sv.visualHeightCurve));
}

/**
 * 청크 정점 및 월드 표면 높이 단일 원본 수식:
 * visualSnowHeight + 해빙 음각 변위(carveDip) + 녹는 경계 눈둑(rimLip) -> { lift, meltFactor, visualHeight, carveDip, rimLip }
 */
export function getTerrainSurfaceOffset(snowDepth, initDepth, rawDepth = snowDepth) {
  const sv = BALANCE.snowVisual;
  const initD = Math.max(0.85, initDepth);
  const dSmooth = Math.max(0, snowDepth);
  const dRaw = Math.max(0, rawDepth);

  let meltFactor;
  if (dRaw <= 0.01 && dSmooth <= 0.025) {
    meltFactor = 1.0;
  } else {
    meltFactor = Math.max(0, Math.min(1, 1.0 - dSmooth / (initD * 0.94)));
    if (dRaw <= 0.02) meltFactor = Math.max(meltFactor, 0.86);
  }

  const visualHeight = getVisualSnowHeight(dSmooth);
  const carveDip = -sv.carveDipMaxM * _smoothstep(0.40, 0.88, meltFactor);
  // v72: 얇게 남은 눈섬에는 눈둑이 서지 않는다
  const rimLip =
    sv.rimLipMaxM *
    _smoothstep(sv.rimFadeThinM, sv.rimFadeFullM, dSmooth) *
    _smoothstep(0.14, 0.32, meltFactor) *
    (1.0 - _smoothstep(0.32, 0.56, meltFactor));
  const lift = visualHeight + carveDip + rimLip;

  return { lift, meltFactor, visualHeight, carveDip, rimLip };
}

/** v72: 해빙 단계 전환 구간 { from, to } = center ∓ width / 2 */
export function getThawBlendBand(stage) {
  const b = BALANCE.thawShader[stage];
  return { from: b.center - b.width * 0.5, to: b.center + b.width * 0.5 };
}

// ── v72 잔설 열전도 · 파편 잔설 유도 원본 수식 ────────────────────────────

/** 열전도가 시작되는 녹은 이웃 비율: max(0.5, 0.75 - 0.0625 * (level - 1)). 미구매면 발동하지 않음 */
export function getEdgeMeltNeighborRatio(level = 0) {
  if (level <= 0) return Infinity;
  const e = BALANCE.edgeMelt;
  return Math.max(e.ratioMin, e.ratioBase - e.ratioPerLevel * (level - 1));
}

/** 열전도로 녹일 수 있는 최대 눈 두께 (m): 0.45 + 0.225 * (level - 1) */
export function getEdgeMeltMaxDepth(level = 0) {
  if (level <= 0) return 0;
  const e = BALANCE.edgeMelt;
  return e.maxDepthBaseM + e.maxDepthPerLevelM * (level - 1);
}

/** 열전도 해빙 속도 (m/s): 0.12 * 1.42 ^ (level - 1) */
export function getEdgeMeltRate(level = 0) {
  if (level <= 0) return 0;
  const e = BALANCE.edgeMelt;
  return e.rateBaseMps * Math.pow(e.rateGrowth, level - 1);
}

/** 남은 눈을 추적하는 파편 비율: min(0.88, 0.35 + 0.125 * (level - 1)) */
export function getShatterSeekRatio(level = 0) {
  if (level <= 0) return 0;
  const s = BALANCE.shatterSeek;
  return Math.min(s.ratioCap, s.ratioBase + s.ratioPerLevel * (level - 1));
}

/** 잔설 탐색 반경: baseRange * (1 + 0.12 * level) */
export function getShatterSeekScanRadius(level = 0, baseRange = 0) {
  return baseRange * (1 + BALANCE.shatterSeek.scanPerLevel * Math.max(0, level));
}

/** 유도 파편의 해빙 반경 배율: 1 + 0.08 * level */
export function getShatterSeekMeltBonus(level = 0) {
  return 1 + BALANCE.shatterSeek.meltBonusPerLevel * Math.max(0, level);
}

/** 잔설 후보 표본 수 (24 ~ 36) */
export function getShatterSeekSampleCount(level = 0) {
  const s = BALANCE.shatterSeek;
  return level <= 0 ? 0 : Math.min(s.samplesCap, s.samplesBase + s.samplesPerLevel * (level - 1));
}

/** 잔설 후보 점수: 고립될수록(녹은 이웃 비율의 제곱), 얇을수록 먼저 */
export function getShatterSeekWeight(depth, meltedNeighborRatio) {
  const s = BALANCE.shatterSeek;
  if (depth <= s.minDepthM) return 0;
  const thin = 1 - Math.min(1, depth / s.thinDepthM);
  return 1 + s.islandWeight * meltedNeighborRatio * meltedNeighborRatio + s.thinWeight * thin;
}

/** 유도 파편 발사 속도: 거리로 정한 체공 시간 T 뒤에 정확히 (dx, dy, dz)에 닿는 포물선 */
export function getShatterSeekLaunch(dx, dy, dz, scanRadius, gravity = BALANCE.snowball.gravity) {
  const s = BALANCE.shatterSeek;
  const far = Math.min(1, Math.hypot(dx, dz) / Math.max(0.01, scanRadius));
  const T = s.flightMinSec + (s.flightMaxSec - s.flightMinSec) * far;
  return { vx: dx / T, vy: (dy + 0.5 * gravity * T * T) / T, vz: dz / T, flightSec: T };
}

/**
 * 플레이어 발판 오프셋 원본 수식:
 * 깊은 눈일수록 발목~정강이(최대 0.22m)만 자연스럽게 잠기며, Zone 1~3 어디서나 눈 표면 위 +1.46m 이상 시야 확보
 */
export function getPlayerFloorOffset(snowDepth) {
  const sv = BALANCE.snowVisual;
  const visualSnow = getVisualSnowHeight(snowDepth);
  const sink = Math.min(visualSnow * sv.playerSinkRatio, sv.playerSinkMaxM);
  return Math.max(0, visualSnow - sink);
}

// ── 매립 보물 & 동결 고철 더미 원본 수식 ────────────────────────────────────────

/** 영구 해빙 배율: 1 + 0.08 * bonusCount */
export function getPermanentMeltMultiplier(unlockedCores = 0) {
  return 1 + BALANCE.treasures.corePermanentMeltBonus * Math.max(0, Math.floor(unlockedCores));
}

// ── v78 열탄 배출대 ──────────────────────────────────────────────────────

/** 열탄 하나를 다시 달구는 시간 (초) */
export function getBallSpawnIntervalSec(speedLevel = 0) {
  const d = BALANCE.ballDispenser;
  return d.baseIntervalSec / (1 + d.speedPerLevel * Math.max(0, speedLevel));
}

/** 보일러 중심 기준 대기 받침의 자리와 방향. 0번이 정면에서 가장 가깝다 */
export function getDispenserSlot(index) {
  const d = BALANCE.ballDispenser;
  const ang = d.outletAngleRad - d.slotStepRad * index;
  return { x: Math.sin(ang) * d.slotRadiusM, z: Math.cos(ang) * d.slotRadiusM, ang };
}

/** 정점 높이(arcHeightM)에서 역산한 포물선: 출구에서 distM 떨어진 받침까지 */
export function getDispenserLaunch(distM, dropM = 0) {
  const s = BALANCE.snowball;
  const vy = Math.sqrt(2 * s.gravity * BALANCE.ballDispenser.arcHeightM);
  const flightSec = (vy + Math.sqrt(Math.max(0, vy * vy + 2 * s.gravity * dropM))) / s.gravity;
  return { vy, flightSec, speed: (distM / flightSec) * (1 + 0.5 * s.airDrag * flightSec) };
}

/**
 * v78: 타격에 공이 앞으로 밀리는 속도. 원래 힘의 impulseRatio만 남기고,
 * 같은 공을 같은 강화로 굴리는 최고 속도의 impulseRollCap을 절대 넘지 않는다 (굴리기 > 주먹질)
 */
export function getStrikeNudgeSpeed(radius, { hasHammer = false, hammerLevel = 0, isRebound = false, pushLevel = 0 } = {}) {
  const h = BALANCE.hammer;
  const rRatio = Math.max(0.5, radius / BALANCE.snowball.refRadiusM);
  const force = hasHammer
    ? h.baseHammerForce * (1 + h.forcePerLevel * Math.max(0, hammerLevel)) * (isRebound ? getHammerReboundMultiplier(hammerLevel) : 1)
    : h.basePushForce;
  const rollSpeed = BALANCE.movement.baseWalkSpeed * getRollPushSpeedFactor(radius, pushLevel, 1);
  return Math.min((force / Math.pow(rRatio, h.massExponent)) * h.impulseRatio, rollSpeed * h.impulseRollCap);
}

/** 동결 고철 더미 필요 타수: Math.max(1, baseHits - Math.floor(toolLevel / 2) - 균열로 줄어든 타수) */
export function getScrapRequiredHits(baseHits = 3, toolLevel = 0, fractureHits = 0) {
  return Math.max(1, Math.floor(baseHits) - Math.floor(Math.max(0, toolLevel) / 2) - Math.max(0, fractureHits));
}

/** 동결 부품 1개를 해동했을 때 나오는 정제 고철 */
export function getScrapReward(tierIndex = 0, zoneIndex = 1, toolLevel = 0) {
  const f = BALANCE.scrapMounds;
  const zMult = getZoneDepthFactor(zoneIndex);
  return Math.round(
    f.baseScrapReward *
      Math.pow(f.tierGrowth, Math.max(0, tierIndex)) *
      zMult *
      (1 + f.rewardPerToolLevel * Math.max(0, toolLevel))
  );
}

/** 잔해 음파 탐지기 반경 */
export function getScrapRadarRadius(radarLevel = 0, ballRadius = BALANCE.snowball.rMin, heatRatio = 0) {
  const f = BALANCE.scrapMounds;
  return (
    f.radarBaseRadiusM +
    f.radarPerLevelM * Math.max(0, radarLevel) +
    Math.max(0, ballRadius - BALANCE.snowball.rMin) * f.radarBallRadiusBonus +
    Math.max(0, Math.min(1, heatRatio)) * f.radarHeatBonusM
  );
}

// ── 이동 & 열기 스키 대시 원본 수식 ────────────────────────────────────────

export function getWalkSpeed(bootsLevel = 0) {
  const m = BALANCE.movement;
  return m.baseWalkSpeed * (1 + m.bootsSpeedPerLevel * Math.max(0, bootsLevel));
}

export function getSprintMultiplier(skiDashLevel = 0) {
  const m = BALANCE.movement;
  if (skiDashLevel <= 0) return m.baseSprintMult;
  return m.skiDashBaseMult + m.skiDashMultPerLevel * Math.max(0, skiDashLevel - 1);
}

export function getSkiDashTrailParams(skiDashLevel = 0) {
  if (skiDashLevel <= 0) return { enabled: false, radius: 0, meltDepth: 0 };
  const m = BALANCE.movement;
  const eff = Math.max(0, skiDashLevel - 1);
  return {
    enabled: true,
    radius: m.skiDashTrailRadiusBase + m.skiDashTrailRadiusPerLevel * eff,
    meltDepth: m.skiDashTrailMeltDepthBase + m.skiDashTrailMeltDepthPerLevel * eff,
  };
}

/** 투명 벽 없음: 눈 두께에 따라 부드럽게 감속하며 부츠 업그레이드로 저항 완화 */
export function getSnowSpeedMultiplier(snowDepth = 0, bootsLevel = 0) {
  const m = BALANCE.movement;
  if (snowDepth <= m.snowShallowDepth) return 1.0;
  const ratio = Math.min(1, (snowDepth - m.snowShallowDepth) / (m.snowMaxSlowDepth - m.snowShallowDepth));
  const penaltyScale = Math.max(0.28, 1 - m.bootsSnowResistPerLevel * Math.max(0, bootsLevel));
  return Math.max(0.42, 1.0 - m.snowSlowMaxPenalty * ratio * penaltyScale);
}

// ── 오버차지 & [G] 원격 코스 오버드라이브 원본 수식 ────────────────────────

export function getOverchargeDurationSec(overchargeLevel = 0) {
  const o = BALANCE.overcharge;
  return o.durationSec + o.durationPerLevel * Math.max(0, overchargeLevel);
}

export function getOverchargeMeltMultiplier(isOvercharged = false, overchargeLevel = 0) {
  if (!isOvercharged) return 1.0;
  const o = BALANCE.overcharge;
  return o.meltRadiusMult + o.meltRadiusPerLevel * Math.max(0, overchargeLevel);
}

export function getOverchargeWaterMultiplier(isOvercharged = false, overchargeLevel = 0) {
  if (!isOvercharged) return 1.0;
  const o = BALANCE.overcharge;
  return o.waterMult + o.waterPerLevel * Math.max(0, overchargeLevel);
}

export function getRemoteOverdriveParams(level = 0) {
  return {
    unlocked: level >= 1,
    durationSec: BALANCE.overcharge.remoteOverdriveDurationSec,
    cooldownSec: BALANCE.overcharge.remoteOverdriveCooldownSec,
  };
}

// ── 열기 눈덩이 원본 수식 ─────────────────────────────────────────────────

// v66: 밀기 힘 하나로 감속 곡선과 최대 크기가 함께 정해지는 질량-속도 원본 수식

/** 강화 단계별 밀기 힘 = baseCapacity * capacityGrowth ^ level */
export function getPushCapacity(maxSizeLevel = 0) {
  const b = BALANCE.ballPush;
  return b.baseCapacity * Math.pow(b.capacityGrowth, Math.max(0, maxSizeLevel));
}

/** v78: 최소 크기 0 ~ 지금 강화로 키울 수 있는 최대 크기 1 */
export function getBallSizeRatio(radius, maxSizeLevel = 0) {
  const { rMin } = BALANCE.snowball;
  return Math.max(0, Math.min(1, (radius - rMin) / (getMaxBallRadius(maxSizeLevel) - rMin)));
}

/**
 * v78: 크기에 따른 속도 배율. 0~70%는 gentleDrop만큼만 완만하게, 그 뒤는 sizeRatio^2.5 곡선으로 묵직하게 줄어
 * 최대 크기에서 정확히 minSpeedFactor가 된다
 */
export function getBallPushSpeedFactor(radius, maxSizeLevel = 0) {
  const b = BALANCE.ballPush;
  const s = getBallSizeRatio(radius, maxSizeLevel);
  const knee = Math.pow(b.gentleUntilRatio, b.heavyCurvePow);
  const heavy = Math.max(0, (Math.pow(s, b.heavyCurvePow) - knee) / (1 - knee));
  return 1 - b.gentleDrop * Math.min(1, s / b.gentleUntilRatio) - (1 - b.gentleDrop - b.minSpeedFactor) * heavy;
}

/** v68: 강화로 올라가는 최고 굴리기 속도 (걷기 속도 대비) */
export function getRollTopSpeedFactor(pushLevel = 0) {
  const b = BALANCE.ballPush;
  return b.topSpeedBase + b.topSpeedPerLevel * Math.max(0, pushLevel);
}

/** v68: 탄력이 0에서 1까지 붙는 데 걸리는 시간 */
export function getRollMomentumRampSec(pushLevel = 0) {
  const b = BALANCE.ballPush;
  return b.momentumRampSec / (1 + b.momentumRampPerLevel * Math.max(0, pushLevel));
}

/** v68: 한 프레임 뒤의 탄력. 밀고 있으면 차오르고, 멈추거나 놓으면 빠르게 사라진다 */
export function stepRollMomentum(momentum, dt, pushing, pushLevel = 0) {
  const m = Math.max(0, Math.min(1, momentum || 0));
  if (pushing) return Math.min(1, m + dt / getRollMomentumRampSec(pushLevel));
  const next = m * Math.exp(-BALANCE.ballPush.momentumDecayPerSec * dt);
  return next < 1e-3 ? 0 : next;
}

/** v68: 탄력에 따른 속도 배율. 0.22에서 걸렸다 풀렸다 하며 1.0까지 비선형으로 붙는다 */
export function getRollMomentumFactor(momentum) {
  const b = BALANCE.ballPush;
  const m = Math.max(0, Math.min(1, momentum || 0));
  const base = b.momentumStartFactor + (1 - b.momentumStartFactor) * Math.pow(m, b.momentumCurvePow);
  const stick = b.stickSlipAmp * (1 - m) * Math.pow(Math.sin(Math.PI * b.stickSlipCycles * m), 2);
  return base * (1 - stick);
}

/** v68: 굴리는 중 이동 속도 배율 = 최고 속도 상한 x 탄력 x 크기 감속 */
export function getRollPushSpeedFactor(radius, pushLevel = 0, momentum = 1) {
  return getRollTopSpeedFactor(pushLevel) * getRollMomentumFactor(momentum) * getBallPushSpeedFactor(radius, pushLevel);
}

/** 밀기 힘으로 키울 수 있는 최대 반지름 */
export function getMaxBallRadius(maxSizeLevel = 0) {
  return BALANCE.snowball.rMin + Math.pow(getPushCapacity(maxSizeLevel), 1 / BALANCE.ballPush.massExponent);
}

export function isBallMaxed(radius, maxSizeLevel = 0) {
  return radius >= getMaxBallRadius(maxSizeLevel) * BALANCE.ballPush.maxedRadiusRatio;
}

/** 스스로 구르는 공의 관성 질량 계수 (R_MIN = 1, 클수록 늦게 붙고 늦게 멈춤) */
export function getFreeRollMassCoef(radius) {
  const s = BALANCE.snowball;
  return Math.pow(Math.max(1, radius / s.rMin), s.freeRollMassExponent);
}

/** 굴릴 때 공 중심까지의 거리: 작은 공은 손 바로 앞, 큰 공은 반지름만큼 멀리 */
export function getBallHoldDistance(radius) {
  const s = BALANCE.snowball;
  return s.holdBaseDistM + Math.max(0, radius) * s.holdRadiusMult + BALANCE.handMotion.smallHoldPushM * getSmallBallClearance(radius);
}

/** v70: 작은 공 시야 보정 세기. 갓 생긴 불똥 구체 = 1, 공이 커지면 0 */
export function getSmallBallClearance(radius) {
  const m = BALANCE.handMotion;
  return 1 - _smoothstep(m.smallClearFullM, m.smallClearFadeM, radius);
}

/** v70: 손이 공을 짚는 자리 (반지름 배수). 작은 공은 앞면이 아니라 꼭대기 쪽을 짚어 지면이 보인다 */
export function getRollContact(radius) {
  const m = BALANCE.handMotion;
  const k = getSmallBallClearance(radius);
  return {
    up: m.contactUp + (m.smallContactUp - m.contactUp) * k,
    toCam: m.contactToCam + (m.smallContactToCam - m.contactToCam) * k,
  };
}

/** v70: 무게 부담 체감 0~1. 크기 감속이 심해질수록 커져 한계 크기에서 1 (탄력·최고 속도 강화와 무관) */
export function getRollStrain(radius, pushLevel = 0) {
  const lost = (1 - getBallPushSpeedFactor(radius, pushLevel)) / (1 - BALANCE.ballPush.minSpeedFactor);
  return Math.pow(Math.max(0, Math.min(1, lost)), BALANCE.rollFeel.strainCurvePow);
}

/** v70: 실제로 힘을 주는 정도. 짚고만 있으면 일부만 남는다 */
export function getRollEffort(strain, pushing) {
  return strain * (pushing ? 1 : BALANCE.rollFeel.strainIdleRatio);
}

/** v70: 바위가 덜컹거리는 빈도(Hz). 이동 거리에 비례하고 큰 공일수록 느리고 굵다 */
export function getRockRumbleHz(ballSpeed, radius) {
  const f = BALANCE.rollFeel;
  return Math.min(f.rumbleMaxHz, Math.max(0, ballSpeed) / (f.rumbleWaveBaseM + f.rumbleWavePerRadius * Math.max(0, radius)));
}

/** v70: 덜컹거림 세기. 공 속도에 비례 */
export function getRockRumbleScale(ballSpeed, radius) {
  const f = BALANCE.rollFeel;
  return Math.min(1, Math.max(0, ballSpeed) / f.rumbleFullSpeed) * Math.min(f.rumbleSizeMax, f.rumbleSizeBase + f.rumbleSizePerRadius * Math.max(0, radius));
}

/** v70: 울퉁불퉁한 면이 바닥을 지나는 파형 (-1~1). phase는 구른 거리만큼 쌓인다 */
export function getRockRumbleWave(phase) {
  return {
    bump: 0.55 * Math.sin(phase) + 0.3 * Math.sin(phase * 1.7 + 1.1) + 0.15 * Math.sin(phase * 2.6 + 2.4),
    tilt: 0.6 * Math.sin(phase * 0.8 + 0.7) + 0.4 * Math.sin(phase * 1.9 + 3.1),
  };
}

/** v70: 힘줄 때의 미세한 떨림 (-1~1). side가 다르면 두 손이 따로 떨린다 */
export function getStrainTremor(timeSec, side = 0) {
  const w = timeSec * Math.PI * 2 * BALANCE.rollFeel.strainTremorHz;
  return {
    x: 0.6 * Math.sin(w + side * 1.9) + 0.4 * Math.sin(w * 0.63 + side * 4.1),
    y: 0.6 * Math.sin(w * 0.87 + 1.3 + side * 2.7) + 0.4 * Math.sin(w * 1.31 + side),
  };
}

/** v70: 새로 녹이는 면적 속도(m²/s) -> 지글거림 세기 0~1 */
export function getSizzleIntensity(meltRate) {
  return 1 - Math.exp(-Math.max(0, meltRate) / BALANCE.rollSound.meltRateRef);
}

/** v70: 굴리기 연속음 배합 (음량·음높이) */
export function getRollSoundMix(speed, radius, heatRatio, meltRate) {
  const c = BALANCE.rollSound;
  const spd = Math.min(1, speed / c.fullSpeed);
  const size = Math.min(1, Math.max(0, (radius - BALANCE.snowball.rMin) / c.sizeFullM));
  const sizzle = getSizzleIntensity(meltRate);
  return {
    sizzle,
    snowHz: Math.max(120, 260 + spd * 420 - size * 110),
    snowVol: Math.min(c.snowVolMax, 0.04 + spd * 0.14 + size * 0.06),
    sizzleHz: 1700 + heatRatio * 900 + sizzle * 1700,
    sizzleVol: c.sizzleVolMin + c.sizzleVolGain * sizzle * (0.6 + 0.4 * heatRatio),
    crackleRate: 0.75 + 0.75 * sizzle,
    crackleVol: c.crackleVol * sizzle,
    squashHz: 420 + 320 * sizzle - 200 * size,
    squashVol: c.squashVol * sizzle * (0.7 + 0.3 * size),
  };
}

/** v67: 교대 굴리기 위상 속도(rad/s). 공 속도와 탄력에 비례하고, 공이 클수록 느리고 묵직해진다 */
export function getRollCycleRate(ballSpeed, radius, momentum = 1) {
  const m = BALANCE.handMotion;
  if (!(ballSpeed > m.rollMinSpeed)) return 0;
  const t = Math.max(0, Math.min(1, momentum));
  return ((m.rollCycleBase + m.rollCyclePerSpeed * ballSpeed) * (m.rollCycleMomentumMin + (1 - m.rollCycleMomentumMin) * t)) /
    Math.pow(Math.max(1, radius / BALANCE.snowball.rMin), m.rollCycleSizeExponent);
}

/** v68: 손동작 폭 0~1. 공 속도와 탄력이 함께 커질수록 크게 민다 */
export function getRollStrokeScale(ballSpeed, momentum = 1) {
  const m = BALANCE.handMotion;
  if (!(ballSpeed > m.rollMinSpeed)) return 0;
  const spd = Math.min(1, ballSpeed / m.rollFullSpeed);
  const mom = Math.max(0, Math.min(1, momentum));
  return m.rollScaleMin + (1 - m.rollScaleMin) * 0.5 * (spd + mom);
}

/**
 * v68: 공 윗면을 도는 둥근 타원 궤적 (한 손, 짚은 자리 기준 m)
 * phase 0~PI = 앞으로 꾹 눌러 밀기(전진+하강), PI~2PI = 옆·위로 빠져 돌아오기(후퇴+상승)
 */
export function getRollStroke(phase, radius, scale = 1) {
  const m = BALANCE.handMotion;
  const forward = -Math.cos(phase);
  const press = Math.sin(phase);
  const roundness = BALANCE.snowball.refRadiusM / (BALANCE.snowball.refRadiusM + Math.max(0, radius));
  return {
    forwardM: m.rollStrokeForwardM * forward * scale,
    upM: (-m.rollStrokeLiftM * press - m.rollStrokeDropM * roundness * forward) * scale,
    outM: m.rollStrokeOutM * Math.max(0, -press) * scale,
    wristRad: m.rollWristRad * (-0.55 * forward - 0.35 * press) * scale,
  };
}

/** v67: 공 중심선에서 한 손까지의 좌우 간격. 반지름에 비례해 넓어진다 */
export function getRollHandSpread(radius) {
  const m = BALANCE.handMotion;
  return Math.min(m.handSpreadMaxM, m.handSpreadBaseM + Math.max(0, radius) * m.handSpreadPerRadius);
}

/** v67: 작은 공을 굴릴 때 몸을 숙이는 정도. 공이 커지면 사라졌다가, v70: 한계 무게에 가까우면 온몸을 실어 다시 숙인다 */
export function getHoldLean(radius, pitch = 0, effort = 0) {
  const f = BALANCE.rollFeel;
  const m = BALANCE.handMotion;
  const rMin = BALANCE.snowball.rMin;
  const size = Math.max(0, Math.min(1, 1 - (radius - rMin) / (m.leanFadeRadiusM - rMin)));
  const look = Math.max(0, Math.min(1, 1 + pitch / m.leanLookDownRad));
  return {
    dropM: m.leanDropM * size + f.strainLeanDropM * effort,
    pitchRad: (m.leanPitchRad * size + f.strainLeanPitchRad * effort) * look,
  };
}

/** 공 중심 기준 사거리: 기준 체급보다 큰 공은 표면까지 닿으면 되도록 반지름만큼 연장 */
export function getBallReachRange(baseRange, radius) {
  return baseRange + Math.max(0, radius - BALANCE.snowball.refRadiusM);
}

export function getSnowballMaxHeat(heatLevel = 0) {
  const s = BALANCE.snowball;
  return s.maxHeatBase + s.maxHeatPerLevel * Math.max(0, heatLevel);
}

export function getSnowballHeatCoolPerSec(heatLevel = 0) {
  const s = BALANCE.snowball;
  return s.heatCoolPerSec / (1 + s.heatRetentionPerLevel * Math.max(0, heatLevel));
}

/** 배출대가 동시에 유지하는 열탄 수: Lv 0 = 2 -> Lv 6 = 8 */
export function getSnowballMaxActive(capLevel = 0) {
  const s = BALANCE.snowball;
  const lvl = Math.min(s.maxActiveBallsMaxLevel, Math.max(0, Math.floor(capLevel)));
  return Math.min(
    s.maxActiveBallsCap,
    Math.round(s.baseMaxActiveBalls + ((s.maxActiveBallsCap - s.baseMaxActiveBalls) / s.maxActiveBallsMaxLevel) * lvl)
  );
}

export function getSnowballAbsorptionRate(absorbLevel = 0) {
  const s = BALANCE.snowball;
  return s.snowAbsorptionBase + s.snowAbsorptionPerLevel * Math.max(0, absorbLevel);
}

export function getSnowballHeatGainPerMeter(heatLevel = 0) {
  const s = BALANCE.snowball;
  return s.heatGainPerMeterBase + s.heatGainPerLevel * Math.max(0, heatLevel);
}

/** HELD_ROLLING 중 제자리 시점 흔들기 꼼수 차단: 실제 플레이어 이동 거리 기반 유효 성장 거리 원본 수식 */
export function getHeldRollGrowthDistance(ballDs, playerMoveDs, dt) {
  if (ballDs <= 0) return 0;
  const s = BALANCE.snowball;
  return Math.min(ballDs, Math.max(0, playerMoveDs) * s.heldGrowthPlayerMoveRatio + s.heldGrowthBasePerSec * Math.max(0, dt));
}

/** dRadius = ds * 흡수율 * 적설 계수 / (radius / R_MIN) ^ 1.15 — 커질수록 천천히 자란다 */
export function getSnowballRadiusDelta(radius, ds, snowDepth = BALANCE.snowball.growthFullSnowDepthM, absorptionLevel = 0) {
  if (ds <= 0) return 0;
  const s = BALANCE.snowball;
  const depthT = Math.min(1, Math.max(0, snowDepth) / s.growthFullSnowDepthM);
  const depthFactor = s.growthThinSnowRatio + (1 - s.growthThinSnowRatio) * depthT;
  const resist = Math.pow(Math.max(s.growthMinRadiusRatio, radius / s.rMin), s.growthResistExponent);
  return (ds * getSnowballAbsorptionRate(absorptionLevel) * depthFactor) / resist;
}

/** dHeat = ds * heatGainPerMeter * (1 + 0.15 * hitCount) */
export function getSnowballHeatDelta(ds, hitCount = 0, heatLevel = 0) {
  if (ds <= 0) return 0;
  const s = BALANCE.snowball;
  return ds * getSnowballHeatGainPerMeter(heatLevel) * (1 + s.heatHitCountFactor * Math.max(0, hitCount));
}

/** meltRadius = radius * (1.15 + 0.35 * (heat / maxHeat)) * overchargeMult * sqrt(permMult) */
export function getSnowballMeltRadius(
  radius,
  heat = 0,
  maxHeat = BALANCE.snowball.maxHeatBase,
  isOvercharged = false,
  overchargeLevel = 0,
  unlockedCores = 0
) {
  const s = BALANCE.snowball;
  const heatRatio = maxHeat > 0 ? Math.min(1, Math.max(0, heat / maxHeat)) : 0;
  return (
    Math.max(0, radius) *
    (s.meltRadiusBaseMult + s.meltRadiusHeatMult * heatRatio) *
    getOverchargeMeltMultiplier(isOvercharged, overchargeLevel) *
    Math.sqrt(getPermanentMeltMultiplier(unlockedCores))
  );
}

export function getSnowballRollMeltDepth(
  ds,
  radius,
  heat = 0,
  maxHeat = BALANCE.snowball.maxHeatBase,
  hitCount = 0,
  unlockedCores = 0
) {
  if (ds <= 0) return 0;
  const s = BALANCE.snowball;
  const heatRatio = maxHeat > 0 ? Math.min(1, Math.max(0, heat / maxHeat)) : 0;
  const sizeScale = Math.max(0.6, radius / s.refRadiusM);
  return (
    ds *
    s.rollMeltDepthPerM *
    (0.65 + 1.35 * heatRatio) *
    (1 + 0.2 * Math.max(0, hitCount)) *
    Math.pow(sizeScale, 0.5) *
    getPermanentMeltMultiplier(unlockedCores)
  );
}

// ── 열기 망치, [R] 자기장 끌어당김 & 압력 폭발 원본 수식 ───────────────────

export function getHammerReboundMultiplier(hammerPowerLevel = 0) {
  const h = BALANCE.hammer;
  return h.reboundSpeedMult + h.reboundMultPerPowerLevel * Math.max(0, hammerPowerLevel);
}

/** v78: 폭발·파쇄가 닿는 거리 배율. 기본은 v77의 절반이고 압력 폭발·망치 충격력으로 넓어진다 */
export function getBurstReachScale(blastLevel = 0, hammerLevel = 0) {
  const h = BALANCE.shatter;
  return h.baseReachScale * (1 + h.reachPerBlast * Math.max(0, blastLevel) + h.reachPerHammer * Math.max(0, hammerLevel));
}

/** [R] 자기장 끌어당김 해금 및 사거리 */
export function getMagnetPullRange(magnetLevel = 0) {
  if (magnetLevel <= 0) return 0;
  const h = BALANCE.hammer;
  return h.magnetBaseRangeM + h.magnetRangePerLevel * Math.max(0, magnetLevel - 1);
}

/** explodeRadius = radius * (2.6 + 0.9 * (heat / maxHeat)) * (1 + 0.12 * hitCount) * blastLevelMult * overchargeMult * burstReachScale */
export function getSnowballExplodeRadius(
  radius,
  heat = 0,
  maxHeat = BALANCE.snowball.maxHeatBase,
  hitCount = 0,
  isOvercharged = false,
  blastLevel = 0,
  overchargeLevel = 0,
  unlockedCores = 0,
  hammerLevel = 0
) {
  const s = BALANCE.snowball;
  const heatRatio = maxHeat > 0 ? Math.min(1, Math.max(0, heat / maxHeat)) : 0;
  if (!(radius > 0)) return 0;
  const scaled = (
    radius *
    (s.explodeBaseMult + s.explodeHeatMult * heatRatio) *
    (1 + s.explodeHitCountMult * Math.max(0, hitCount)) *
    (1 + s.explodeBlastPerLevel * Math.max(0, blastLevel)) *
    getOverchargeMeltMultiplier(isOvercharged, overchargeLevel) *
    Math.sqrt(getPermanentMeltMultiplier(unlockedCores))
  );
  return Math.max(s.explodeMinRadiusM, scaled) * getBurstReachScale(blastLevel, hammerLevel);
}

/** v65: 폭발 파편 개수 = 28 + 반경 * 6 을 [하한, 64] 로 제한 */
export function getExplodeDebrisCount(explodeRadius) {
  const s = BALANCE.snowball;
  return Math.min(64, Math.max(s.explodeDebrisMinCount, Math.round(28 + Math.max(0, explodeRadius) * 6)));
}

// ── v65 발광·광원·증기 상한 원본 수식 ───────────────────────────────────────

/** v69: 구체 반지름 -> 그을음 궤적 반폭 (m) */
export function getScorchRadius(ballRadius) {
  const c = BALANCE.scorchTrail;
  return c.radiusPad + ballRadius * c.radiusRatio;
}

/** v69: 열기 비율 -> 그을음 세기 0~1 */
export function getScorchStrength(heatRatio) {
  const c = BALANCE.scorchTrail;
  return Math.min(1, c.strengthBase + c.strengthPerHeat * Math.max(0, heatRatio));
}

/** v69: 궤적 중심에서의 상대 거리(0~1) -> 그을음 비율 (안쪽은 1, 가장자리로 갈수록 슬러시 띠) */
export function getScorchFalloff(u) {
  return 1 - _smoothstep(BALANCE.scorchTrail.coreRatio, 1, u);
}

/** v70: 궤적 열기는 슬러시 림까지 거의 같은 세기로 닿는다 */
export function getTrailHeatFalloff(u) {
  return 1 - _smoothstep(BALANCE.scorchTrail.heatCoreRatio, 1, u);
}

/** v70: 카메라와 잔상 김의 거리 -> 불투명도 배율 */
export function getWakeNearFade(distM) {
  const w = BALANCE.thermalWake;
  return _smoothstep(w.nearFadeFromM, w.nearFadeToM, distM);
}

/** v69: 용암 호흡 빈도 (Hz) — 달아오를수록 가쁘게 */
export function getLavaBreatheHz(glow) {
  const c = BALANCE.thermalBoulder;
  return c.breatheHz + c.breatheHzPerGlow * Math.max(0, glow);
}

/** v69: 고밀도 메시로 그릴 최대 거리 (m) */
export function getBoulderDetailDistance(ballRadius) {
  const c = BALANCE.thermalBoulder;
  return c.nearDetailM + ballRadius * c.nearDetailPerRadius;
}

export function clampEmissiveIntensity(intensity) {
  return Math.max(0, Math.min(BALANCE.render.emissiveMax, intensity));
}

/** 한 광원 풀: 개별 상한 적용 후, 합계가 예산을 넘으면 같은 비율로 축소 */
export function clampLightPool(intensities) {
  const r = BALANCE.render;
  const capped = intensities.map((v) => Math.max(0, Math.min(r.lightMaxEach, v)));
  const total = capped.reduce((a, b) => a + b, 0);
  const scale = total > r.lightPoolBudget ? r.lightPoolBudget / total : 1;
  return capped.map((v) => v * scale);
}

/** 카메라와 증기 기둥 중심의 수평 거리 -> 불투명도 배율 (속에 있으면 최소, 멀면 1) */
export function getSteamNearFade(distM, columnRadiusM) {
  const r = BALANCE.render;
  const t = _smoothstep(columnRadiusM, columnRadiusM + r.steamNearFadeM, distM);
  return r.steamNearMinOpacity + (1 - r.steamNearMinOpacity) * t;
}

/** 동시에 떠 있는 증기 기둥 수 -> 기둥 1개당 불투명도 배율 (겹쳐도 하얗게 쌓이지 않게) */
export function getSteamStackScale(activeColumns) {
  return 1 / Math.max(1, activeColumns);
}

/** v65: 눈 표면 높이 -> 카메라 Y 하한 */
export function getCameraMinY(surfaceY) {
  return surfaceY + BALANCE.snowVisual.minCameraClearanceM;
}

export function getSnowballExplodeMeltDepth(
  radius,
  heat = 0,
  maxHeat = BALANCE.snowball.maxHeatBase,
  hitCount = 0,
  blastLevel = 0,
  unlockedCores = 0
) {
  const s = BALANCE.snowball;
  const heatRatio = maxHeat > 0 ? Math.min(1, Math.max(0, heat / maxHeat)) : 0;
  return (
    s.explodeBaseMeltDepth *
    (1 + 1.15 * heatRatio) *
    (1 + 0.18 * Math.max(0, hitCount)) *
    (1 + 0.15 * Math.max(0, blastLevel)) *
    Math.pow(Math.max(0.6, radius / s.refRadiusM), 0.55) *
    getPermanentMeltMultiplier(unlockedCores)
  );
}

export function shouldSnowballSplit(radius, generation = 0) {
  const s = BALANCE.snowball;
  return generation < s.maxGeneration && radius >= s.refRadiusM * s.splitThresholdMult;
}

export function getSnowballSplitCount(radius, heat = 0, maxHeat = BALANCE.snowball.maxHeatBase, blastLevel = 0) {
  const s = BALANCE.snowball;
  const heatRatio = maxHeat > 0 ? Math.min(1, Math.max(0, heat / maxHeat)) : 0;
  const base = radius >= s.refRadiusM * 2.8 || heatRatio >= 0.65 ? s.splitChildMax : s.splitChildMin;
  return Math.min(5, base + Math.floor(Math.max(0, blastLevel) / 4));
}

/** 폭발 분열 자식 공 반지름 */
export function getSplitChildRadius(parentRadius) {
  const s = BALANCE.snowball;
  return Math.max(s.splitChildMinRadius, Math.min(s.refRadiusM, parentRadius * s.splitChildRadiusRatio));
}

// ── v66 최대치 눈덩이 연타 파쇄 & 파편 해빙 원본 수식 ──────────────────────

/** 파쇄 타수. 최대 크기 기준 맨손 min(7, 4 + floor(level / 3)), 망치 max(2, ceil(맨손 * 0.5)). v78: 작은 공일수록 적게 든다 */
export function getBallShatterHits(maxSizeLevel = 0, hasHammer = false, sizeRatio = 1) {
  const h = BALANCE.shatter;
  const fullHits = Math.min(h.bareHitsCap, h.bareHitsBase + Math.floor(Math.max(0, maxSizeLevel) / h.bareHitsPerLevels));
  const bareHits = Math.ceil(fullHits * (h.smallHitsRatio + (1 - h.smallHitsRatio) * Math.max(0, Math.min(1, sizeRatio))) - 1e-9);
  return hasHammer ? Math.max(h.hammerHitsMin, Math.ceil(bareHits * h.hammerHitsRatio)) : bareHits;
}

/** round(8 + (radius / R_MIN) * 2.2 + blastLevel * 1.5), 동시 파편 상한 적용 */
export function getShatterFragmentCount(radius, blastLevel = 0) {
  const h = BALANCE.shatter;
  const raw = Math.round(
    h.fragmentCountBase + (Math.max(0, radius) / BALANCE.snowball.rMin) * h.fragmentCountPerRatio + Math.max(0, blastLevel) * h.fragmentCountPerBlast
  );
  return Math.min(h.fragmentCountCap, raw);
}

/** 파편 최소 비거리 */
export function getShatterFragmentMinRange(blastLevel = 0, hammerLevel = 0) {
  return BALANCE.shatter.rangeMinM * getBurstReachScale(blastLevel, hammerLevel);
}

/** 파편 최대 비거리 */
export function getShatterFragmentRange(radius, blastLevel = 0, hammerLevel = 0) {
  const h = BALANCE.shatter;
  const reach = h.rangeBaseM + (Math.max(0, radius) / BALANCE.snowball.rMin) * h.rangePerRatio + Math.max(0, blastLevel) * h.rangePerBlast;
  return reach * getBurstReachScale(blastLevel, hammerLevel);
}

/** 파편 1개의 실제 비거리: 면적 균등 분포(sqrt) + 전방 편향. u = 0~1, forwardDot = -1~1 */
export function getShatterFragmentDistance(u, forwardDot, radius, blastLevel = 0, hammerLevel = 0) {
  const near = getShatterFragmentMinRange(blastLevel, hammerLevel);
  const far = getShatterFragmentRange(radius, blastLevel, hammerLevel);
  const base = near + (far - near) * Math.sqrt(Math.max(0, Math.min(1, u)));
  return Math.max(near, base * (1 + BALANCE.shatter.forwardBias * forwardDot));
}

export function getShatterFragmentMeltRadius(radius, blastLevel = 0) {
  const h = BALANCE.shatter;
  return h.meltRadiusBaseM + (Math.max(0, radius) / BALANCE.snowball.rMin) * h.meltRadiusPerRatio + Math.max(0, blastLevel) * h.meltRadiusPerBlast;
}

export function getShatterMeltDepth(radius, heatRatio = 0, blastLevel = 0, unlockedCores = 0) {
  const h = BALANCE.shatter;
  return (
    h.meltDepthBase *
    (1 + h.meltDepthHeatMult * Math.max(0, Math.min(1, heatRatio))) *
    (1 + h.meltDepthPerBlast * Math.max(0, blastLevel)) *
    Math.pow(Math.max(0.6, radius / BALANCE.snowball.refRadiusM), h.meltDepthSizeExponent) *
    getPermanentMeltMultiplier(unlockedCores)
  );
}

/** 최대치 공 중심에서 플레이어가 설 수 있는 최소 거리 */
export function getMaxedBallStandDistance(radius) {
  return Math.max(0, radius) + BALANCE.shatter.standGapM;
}

/** 파쇄 순간 본체 자리의 1차 해빙 반경 */
export function getShatterCoreMeltRadius(radius, blastLevel = 0, hammerLevel = 0) {
  return Math.max(0, radius) * BALANCE.shatter.coreRadiusMult * getBurstReachScale(blastLevel, hammerLevel);
}

/** 높이 h에서 수직 속도 vy로 떠난 물체가 distance만큼 날아가기 위한 수평 속도 */
export function getBallisticHorizSpeed(distance, vy, dropHeight, gravity = BALANCE.snowball.gravity) {
  const t = (vy + Math.sqrt(vy * vy + 2 * gravity * Math.max(0, dropHeight))) / gravity;
  return Math.max(0, distance) / Math.max(0.05, t);
}

/** 타격 후 찌그러짐 정도 (0~squashAmp, 되튐 포함) */
export function getShatterSquash(timerSec) {
  const h = BALANCE.shatter;
  if (timerSec <= 0) return 0;
  const t = 1 - Math.min(1, timerSec / h.squashSec);
  return h.squashAmp * Math.cos(t * Math.PI * 1.5) * (1 - t);
}

// ── v75 Ch.1 소형 기계 원본 수식 ──────────────────────────────────────────

export function getMachineDef(type) {
  const info = MACHINE_BY_ID.get(type);
  return info ? { ...info, ...BALANCE.machines[type] } : null;
}

export function isMachineUnlocked(type, upgrades = {}) {
  const info = MACHINE_BY_ID.get(type);
  return Boolean(info) && (upgrades[info.unlockKey] || 0) >= 1;
}

/** 기계 1대 제작비 (고철): round(craftCost * craftCostGrowth ^ 보유 수). 한도에 닿으면 Infinity */
export function getMachineCraftCost(type, ownedCount = 0) {
  const m = BALANCE.machines;
  const def = m[type];
  if (!def || ownedCount >= def.maxOwned) return Infinity;
  return Math.round(def.craftCost * Math.pow(m.craftCostGrowth, Math.max(0, ownedCount)));
}

/** 열기 말뚝 해빙 반경 (m): baseR * (1 + 0.24 * lv) */
export function getHeatStakeRadius(level = 0) {
  const s = BALANCE.machines.heat_stake;
  return s.baseRadiusM * (1 + s.radiusPerLevel * Math.max(0, level));
}

/** 열기 말뚝 초당 해빙 두께 (m/s): baseRate * (1 + 0.30 * lv) */
export function getHeatStakeMeltRate(level = 0) {
  const s = BALANCE.machines.heat_stake;
  return s.baseRateMps * (1 + s.ratePerLevel * Math.max(0, level));
}

/** 열기 말뚝 해빙 펄스 주기 (초): baseInterval / (1 + 0.30 * lv) */
export function getHeatStakeInterval(level = 0) {
  const s = BALANCE.machines.heat_stake;
  return s.baseIntervalSec / (1 + s.ratePerLevel * Math.max(0, level));
}

/** 지열 경화 바닥 위 이동속도 배율: 1 + 0.14 * lv */
export function getHeatStakeGroundSpeedMult(level = 0) {
  return 1 + BALANCE.machines.heat_stake.warmSpeedPerLevel * Math.max(0, level);
}

/** 썰매 짐칸 수: 3 + lv */
export function getSledCapacity(level = 0) {
  const s = BALANCE.machines.hand_sled;
  return s.baseCapacity + s.capacityPerLevel * Math.max(0, level);
}

/** 썰매를 끌 때 이동속도 배율: 기본 - 짐 감속 * 0.68^lv + 0.035 * lv */
export function getSledPullSpeedMult(loadCount = 0, runnersLevel = 0) {
  const s = BALANCE.machines.hand_sled;
  const lv = Math.max(0, runnersLevel);
  const penalty = s.loadPenalty * Math.max(0, loadCount) * Math.pow(s.runnerRelief, lv);
  return Math.max(s.minPullMult, s.basePullMult - penalty + s.runnerBonus * lv);
}

/** 하부 예열 스키드가 녹이는 길의 폭과 두께 */
export function getSledSkidTrail(level = 0) {
  const s = BALANCE.machines.hand_sled;
  if (level <= 0) return { enabled: false, widthM: 0, meltDepth: 0 };
  return {
    enabled: true,
    widthM: s.skidWidthBaseM + s.skidWidthPerLevelM * (level - 1),
    meltDepth: s.skidDepthBaseM + s.skidDepthPerLevelM * (level - 1),
  };
}

/** 탐지 핀 반경 (m): 16 + 7 * lv */
export function getPingerRadius(level = 0) {
  const s = BALANCE.machines.clockwork_pinger;
  return s.baseRadiusM + s.radiusPerLevelM * Math.max(0, level);
}

/** 태엽 한 번에 도는 시간 (초): 25 + 12 * lv */
export function getPingerSpringSec(level = 0) {
  const s = BALANCE.machines.clockwork_pinger;
  return s.baseSpringSec + s.springPerLevelSec * Math.max(0, level);
}

/** 탐지 펄스 주기 (초): 4 * 0.88^lv */
export function getPingerPulseSec(level = 0) {
  const s = BALANCE.machines.clockwork_pinger;
  return s.basePulseSec * Math.pow(s.pulseDecay, Math.max(0, level));
}

/** 지층 균열로 줄어드는 발굴 타수: min(2, ceil(lv / 1.5)) */
export function getPingerFractureHits(level = 0) {
  const s = BALANCE.machines.clockwork_pinger;
  return Math.min(s.fractureMaxHits, Math.ceil(Math.max(0, level) / s.fractureLevelsPerHit));
}

/** 균열이 간 흙무덤에서 한 단계 좋은 부품이 나올 확률 */
export function getPingerTierUpChance(level = 0) {
  return BALANCE.machines.clockwork_pinger.fractureTierUpPerLevel * Math.max(0, level);
}

/** 고철 수거기 자력 반경 (m): 8 + 3.5 * lv */
export function getSweeperRadius(level = 0) {
  const s = BALANCE.machines.scrap_sweeper;
  return s.baseRadiusM + s.radiusPerLevelM * Math.max(0, level);
}

/** 고철 압축 배율: 1 + 0.16 * lv */
export function getSweeperCompressMult(level = 0) {
  return 1 + BALANCE.machines.scrap_sweeper.compressPerLevel * Math.max(0, level);
}

/** 자력 범위에서 흙무덤을 파냈을 때 딸려 오는 고철 가루: max(1, round(해동 보상 * 0.2 * 압축 배율)) */
export function getSweeperDust(tierIndex = 0, zoneIndex = 1, toolLevel = 0, compressLevel = 0) {
  return Math.max(1, Math.round(getScrapReward(tierIndex, zoneIndex, toolLevel) * BALANCE.machines.scrap_sweeper.dustRatio * getSweeperCompressMult(compressLevel)));
}

/** 해동 보상. 수거기를 거친 덩어리는 압축 배율이 붙는다 */
export function getThawScrap(tierIndex = 0, zoneIndex = 1, toolLevel = 0, isSwept = false, compressLevel = 0) {
  return Math.round(getScrapReward(tierIndex, zoneIndex, toolLevel) * (isSwept ? getSweeperCompressMult(compressLevel) : 1));
}

/** 자성 충격파가 한 번에 털어내는 눈 두께 한도 (m): 0.35 + 0.12 * (lv - 1). 해금 전에는 0 */
export function getSweeperPulseThinDepth(level = 0) {
  const s = BALANCE.machines.scrap_sweeper;
  return level <= 0 ? 0 : s.pulseThinBaseM + s.pulseThinPerLevelM * (level - 1);
}

/** 투석 발판 사출 초속 (m/s): baseSpeed * (1 + 0.16 * lv) */
export function getKickerLaunchSpeed(tensionLevel = 0) {
  const s = BALANCE.machines.spring_kicker;
  return s.launchBaseSpeed * (1 + s.tensionPerLevel * Math.max(0, tensionLevel));
}

/** 사출 초속을 수평·수직으로 나눈 값 */
export function getKickerLaunchVelocity(tensionLevel = 0) {
  const speed = getKickerLaunchSpeed(tensionLevel);
  const pitch = (BALANCE.machines.spring_kicker.launchPitchDeg * Math.PI) / 180;
  return { horiz: speed * Math.cos(pitch), vy: speed * Math.sin(pitch) };
}

/** 발판에서 t초 뒤의 앞쪽 거리와 높이. 눈덩이 비행과 같은 중력·공기 저항을 쓴다 (미리보기 포물선) */
export function getKickerArcPoint(tensionLevel = 0, t = 0) {
  const b = BALANCE.snowball;
  const { horiz, vy } = getKickerLaunchVelocity(tensionLevel);
  return {
    dist: (horiz / b.airDrag) * (1 - Math.exp(-b.airDrag * t)),
    height: BALANCE.machines.spring_kicker.launchHeightM + vy * t - 0.5 * b.gravity * t * t,
  };
}

/** 투석 착탄 해빙 반경 (m): max(2.8, r * (3.4 + 0.55 * 체공)) * (1 + 0.10 * lv) * 오버차지 배율 */
export function getKickerImpactRadius(radius, airTimeSec = 0, tensionLevel = 0, overchargeMult = 1) {
  const s = BALANCE.machines.spring_kicker;
  return (
    Math.max(s.impactMinRadiusM, Math.max(0, radius) * (s.impactBaseMult + s.impactAirMult * Math.max(0, airTimeSec))) *
    (1 + s.impactPowerPerLevel * Math.max(0, tensionLevel)) *
    overchargeMult
  );
}

/** 예열 발사판이 채워 주는 코어 열기 비율: 0.2 + 0.1 * (lv - 1) */
export function getKickerPreheatRatio(level = 0) {
  const s = BALANCE.machines.spring_kicker;
  return level <= 0 ? 0 : s.preheatBase + s.preheatPerLevel * (level - 1);
}

/** 예열 착탄의 융해수 회수: 담는 배율과, 탱크가 넘칠 때 보일러로 바로 가는 비율 */
export function getKickerWaterRecovery(level = 0) {
  const s = BALANCE.machines.spring_kicker;
  const lv = Math.max(0, level);
  return { yieldMult: 1 + s.waterBonusPerLevel * lv, boilerShare: Math.min(1, s.boilerSharePerLevel * lv) };
}

/** 튕겨 나가는 눈덩이 수: 해금 전 1, 그 뒤 lv + 1 */
export function getKickerSplitCount(level = 0) {
  return 1 + Math.max(0, Math.floor(level));
}

/** 갈라진 조각의 반지름: r * cbrt(1.35 / n) */
export function getKickerSplitRadius(radius, count = 1) {
  if (count <= 1) return radius;
  return Math.max(R_MIN, radius * Math.cbrt(BALANCE.machines.spring_kicker.splitVolumeKeep / count));
}

/** 부채꼴 사출 각도 (가운데가 0, 라디안) */
export function getKickerFanAnglesRad(count = 1) {
  const step = (BALANCE.machines.spring_kicker.splitFanStepDeg * Math.PI) / 180;
  return Array.from({ length: count }, (_, i) => (i - (count - 1) / 2) * step);
}

/** 중계 말뚝 배관 연결 거리 (m): 18 + 6 * lv */
export function getRelayLinkRange(level = 0) {
  const s = BALANCE.machines.relay_valve;
  return s.baseLinkRangeM + s.linkRangePerLevelM * Math.max(0, level);
}

/** 중계 배출의 가압 보너스: 1 + 0.08 * lv */
export function getRelayPressureMult(level = 0) {
  return 1 + BALANCE.machines.relay_valve.pressurePerLevel * Math.max(0, level);
}

/** 중계 말뚝으로 비운 물의 증기 동력: round(보일러 정산 * 가압 보너스) */
export function getRelayConversion(liters, boilerEffLevel = 0, pressureLevel = 0) {
  return Math.round(getBoilerConversion(liters, boilerEffLevel) * getRelayPressureMult(pressureLevel));
}

/** 방열 통로가 초당 녹이는 눈 두께 (m/s): 0.07 * (1 + 0.25 * (lv - 1)) */
export function getRelayWarmRate(level = 0) {
  const s = BALANCE.machines.relay_valve;
  return level <= 0 ? 0 : s.warmRateMps * (1 + s.warmRatePerLevel * (level - 1));
}

/** 배관을 따라 걸을 때 이동속도 배율: 1 + 0.12 * lv */
export function getRelayWarmLineSpeedMult(level = 0) {
  return 1 + BALANCE.machines.relay_valve.warmSpeedPerLevel * Math.max(0, level);
}

// ── 코스 장치 4종 해금 & 원본 수식 ────────────────────────────────────────

export function getContraptionDef(type) {
  return BALANCE.contraptions[type] || null;
}

export function isContraptionUnlocked(type, upgrades = {}) {
  const def = getContraptionDef(type);
  if (!def) return false;
  return (upgrades[def.unlockKey] || 0) >= 1;
}

export function getMaxDispenserCount(unlockDispenserLevel = 0) {
  if (unlockDispenserLevel <= 0) return 0;
  return Math.min(BALANCE.contraptions.dispenser.maxPlacedCap, Math.floor(unlockDispenserLevel));
}

export function getContraptionBuildCost(type, ownedCount = 0) {
  const def = getContraptionDef(type);
  if (!def) return Infinity;
  return Math.round(def.baseCost * (1 + BALANCE.contraptions.costScalePerOwned * Math.max(0, ownedCount)));
}

export function getContraptionRefund(paidCost = 0) {
  return Math.max(0, Math.round(paidCost * BALANCE.contraptions.refundRatio));
}

// (1) 분열 게이트: Lv1 해금(2분열, gen 1) -> Lv4(4분열, gen 2)
export function getSplitGateMinRadius() {
  return BALANCE.snowball.refRadiusM * BALANCE.contraptions.split_gate.minRadiusMult;
}

export function getSplitGateMaxGen(unlockLevel = 1) {
  const g = BALANCE.contraptions.split_gate;
  return unlockLevel >= 3 ? g.maxSplitGenCap : g.baseMaxSplitGen;
}

export function getSplitGateCount(unlockLevel = 1, isOvercharged = false) {
  const g = BALANCE.contraptions.split_gate;
  const eff = Math.max(0, Math.floor(unlockLevel) - 1); // Lv1->0, Lv2->1, Lv3->2, Lv4->3
  const base = Math.min(g.maxSplitCountCap, g.baseSplitCount + Math.round((eff * 2) / 3));
  return base + (isOvercharged ? BALANCE.overcharge.splitBonus : 0);
}

export function getSplitGateFanAnglesRad(splitCount) {
  const g = BALANCE.contraptions.split_gate;
  const n = Math.max(2, Math.floor(splitCount));
  const t = Math.min(1, Math.max(0, (n - g.baseSplitCount) / Math.max(1, g.maxSplitCountCap - g.baseSplitCount)));
  const halfDeg = g.fanAngleMinDeg + (g.fanAngleMaxDeg - g.fanAngleMinDeg) * t;
  const halfRad = (halfDeg * Math.PI) / 180;
  const angles = [];
  for (let i = 0; i < n; i++) {
    const frac = n > 1 ? (i / (n - 1)) * 2 - 1 : 0;
    angles.push(frac * halfRad);
  }
  return angles;
}

export function getSplitGateChildProps(parentRadius, parentSpeed, parentHitCount = 0, parentGeneration = 0) {
  const g = BALANCE.contraptions.split_gate;
  return {
    radius: parentRadius * g.childRadiusRatio,
    speed: parentSpeed * g.childSpeedMult,
    hitCount: Math.max(0, parentHitCount) + g.childHitCountAdd,
    generation: Math.max(0, parentGeneration) + g.childGenAdd,
  };
}

// (2) 점프 램프: Lv1 해금 -> Lv5 비거리 & 착탄 위력 증가
export function getRampLaunchHorizSpeed(currentSpeed, unlockLevel = 1) {
  const r = BALANCE.contraptions.launch_ramp;
  const eff = Math.max(0, unlockLevel - 1);
  return Math.max(Math.max(0, currentSpeed) * r.speedCarryMult, r.rampBaseSpeed * (1 + r.speedPerLevel * eff));
}

export function getRampLaunchVy(unlockLevel = 1) {
  const r = BALANCE.contraptions.launch_ramp;
  const eff = Math.max(0, unlockLevel - 1);
  return Math.min(r.launchVyMax, Math.max(r.launchVyMin, r.launchVyBase + r.launchVyPerLevel * eff));
}

export function getMeteorImpactRadius(
  radius,
  airTimeSeconds = 0,
  hitCount = 0,
  isOvercharged = false,
  rampUnlockLevel = 1,
  overchargeLevel = 0,
  unlockedCores = 0
) {
  const r = BALANCE.contraptions.launch_ramp;
  const eff = Math.max(0, rampUnlockLevel - 1);
  return (
    Math.max(0, radius) *
    (r.impactBaseMult + r.impactAirTimeMult * Math.max(0, airTimeSeconds)) *
    (1 + r.impactHitCountMult * Math.max(0, hitCount)) *
    (1 + r.impactPowerPerLevel * eff) *
    getOverchargeMeltMultiplier(isOvercharged, overchargeLevel) *
    Math.sqrt(getPermanentMeltMultiplier(unlockedCores))
  );
}

export function getMeteorImpactMeltDepth(radius, airTimeSeconds = 0, hitCount = 0, rampUnlockLevel = 1, unlockedCores = 0) {
  const r = BALANCE.contraptions.launch_ramp;
  const eff = Math.max(0, rampUnlockLevel - 1);
  return (
    r.impactBaseMeltDepth *
    (1 + 0.65 * Math.max(0, airTimeSeconds)) *
    (1 + 0.16 * Math.max(0, hitCount)) *
    (1 + 0.18 * eff) *
    Math.pow(Math.max(0.6, radius / BALANCE.snowball.refRadiusM), 0.5) *
    getPermanentMeltMultiplier(unlockedCores)
  );
}

// (3) 재점화 회수 화로: Lv1 해금(7.0m) -> Lv5(14.0m)
export function getCollectorRadius(unlockLevel = 1) {
  const c = BALANCE.contraptions.collector_hearth;
  const eff = Math.max(0, unlockLevel - 1);
  return Math.min(c.maxCollectRadiusM, c.baseCollectRadiusM + c.collectRadiusPerLevel * eff);
}

export function getCollectorMinRadius() {
  return BALANCE.snowball.refRadiusM * BALANCE.contraptions.collector_hearth.minRadiusMult;
}

export function getCollectorRelaunchSpeed(unlockLevel = 1) {
  const c = BALANCE.contraptions.collector_hearth;
  const eff = Math.max(0, unlockLevel - 1);
  return c.relaunchSpeedBase + c.relaunchSpeedPerLevel * eff;
}

// (4) 자동 사출기: Lv1 해금(8.0s, 1대) -> Lv6(2.5s, 6대)
export function getDispenserIntervalSec(unlockLevel = 1) {
  const d = BALANCE.contraptions.dispenser;
  const eff = Math.max(0, unlockLevel - 1);
  return Math.max(d.minIntervalSec, d.baseIntervalSec - d.intervalReductionPerLevel * eff);
}

export function getDispenserSpawnRadius(unlockLevel = 1) {
  const d = BALANCE.contraptions.dispenser;
  const eff = Math.max(0, unlockLevel - 1);
  return BALANCE.snowball.refRadiusM * (d.spawnRadiusMult + 0.06 * eff);
}

export function getDispenserLaunchSpeed(unlockLevel = 1) {
  const d = BALANCE.contraptions.dispenser;
  const eff = Math.max(0, unlockLevel - 1);
  return d.launchSpeedBase + d.launchSpeedPerLevel * eff;
}

// ── v73 융해수 · 휴대 탱크 · 보일러 · 동결 부품 · 기온 원본 수식 ──────────────

/** 같은 면적을 녹여도 더 많은 물을 모으는 배율: 구역 깊이 * (1 + 0.25 * 연속 타격) * 오버차지 배율 */
export function getWaterYieldFactor(zone = 1, hitCount = 0, overchargeMult = 1) {
  return getZoneDepthFactor(zone) * (1 + BALANCE.water.hitCountBonusPerHit * Math.max(0, hitCount)) * overchargeMult;
}

/** 융해수 (L): deltaAreaM2 * baseLitersPerM2 * zoneDepthFactor */
export function getMeltwaterGain(deltaAreaM2, zoneDepthFactor = 1) {
  if (!(deltaAreaM2 > 0)) return 0;
  return deltaAreaM2 * BALANCE.water.baseLitersPerM2 * zoneDepthFactor;
}

/** 휴대 탱크 용량 (L): round(baseTankCapacityL * tankGrowthRate ^ tankLevel) */
export function getPortableTankCapacity(tankLevel = 0) {
  const w = BALANCE.water;
  return Math.round(w.baseTankCapacityL * Math.pow(w.tankGrowthRate, Math.max(0, tankLevel)));
}

/** v78: 휴대 탱크 압력. ratio 1 이상이면 과압, overpressureRatio에 닿으면 더 담지 못한다 */
export function getTankPressure(liters, capacityL) {
  const w = BALANCE.water;
  const limitL = capacityL * w.overpressureRatio;
  return {
    ratio: capacityL > 0 ? liters / capacityL : 0,
    limitL,
    isOver: liters >= capacityL - 1e-9,
    isBlocked: liters >= limitL - 1e-9,
    strain: Math.max(0, Math.min(1, (liters - capacityL) / (limitL - capacityL))),
  };
}

/** v78: 과압 동안의 이동·밀기 속도 배율 */
export function getOverpressureSpeedMult(isOver) {
  return isOver ? BALANCE.water.overpressureSpeedMult : 1;
}

/** 보일러 정산 동력: round(liters * baseConversionRate * (1 + 0.15 * boilerEffLevel)) */
export function getBoilerConversion(liters, boilerEffLevel = 0) {
  const b = BALANCE.boiler;
  return Math.round(Math.max(0, liters) * b.baseConversionRate * (1 + b.efficiencyPerLevel * Math.max(0, boilerEffLevel)));
}

/** 맨손 휴대 가능 덩어리 수: 1 + carryLevel */
export function getHandCarryLimit(carryLevel = 0) {
  return BALANCE.frozenChunk.baseCarryLimit + Math.max(0, carryLevel);
}

/** 해동 시간 (초): thawBaseSec * thawTierGrowth ^ tierIndex / (1 + 0.15 * 해동로 강화) / 온도 보너스 */
export function getThawDurationSec(chunkTier = 0, furnaceSpeedLv = 0, temperatureBonus = 1) {
  const c = BALANCE.frozenChunk;
  const base = c.thawBaseSec * Math.pow(c.thawTierGrowth, Math.max(0, chunkTier));
  return base / (1 + c.thawSpeedPerLevel * Math.max(0, furnaceSpeedLv)) / Math.max(1, temperatureBonus);
}

/** 계곡이 따뜻할수록 해동이 빨라진다: 1 + 0.01 * (기온 - 시작 기온) */
export function getThawTemperatureBonus(valleyTempC = BALANCE.temperature.baseC) {
  return 1 + BALANCE.frozenChunk.thawSpeedPerDegree * Math.max(0, valleyTempC - BALANCE.temperature.baseC);
}

/** 해동 중 얼음 껍질: 남은 비율(1 -> 0)에 따른 크기와 불투명도 */
export function getIceShellState(remainingRatio) {
  const c = BALANCE.frozenChunk;
  const r = Math.min(1, Math.max(0, remainingRatio));
  return { scale: c.iceScaleMin + (1 - c.iceScaleMin) * Math.sqrt(r), opacity: c.iceOpacity * r };
}

/** 거점 작업대 상호작용 거리: 손이 닿는 거리 + 작업대 반폭 */
export function getStationRangeM(station) {
  return BALANCE.outpost.interactReachM + Math.max(station.w, station.d) * 0.5;
}

/** 보일러 배출 거리. 과압이면 배출대 열탄에 손이 닿는 자리까지 넓혀, [E]가 막힌 굴리기로 가지 않게 한다 */
export function getBoilerDrainRangeM(isOver = false) {
  const base = BALANCE.boiler.rangeM;
  return isOver ? Math.max(base, BALANCE.ballDispenser.slotRadiusM + BALANCE.snowball.grabRangeM) : base;
}

/** 작업대 중심까지의 거리와 방향 (바닥 평면) */
export function getStationApproach(station, x, z) {
  const dx = station.x - x;
  const dz = station.z - z;
  const distM = Math.hypot(dx, dz) || 1e-4;
  return { distM, dirX: dx / distM, dirZ: dz / distM };
}

/** 여러 작업대가 겹칠 때의 우선순위 점수. 범위 밖이거나 딴 곳을 보면 -Infinity */
export function getStationAimScore(distM, rangeM, aimDot) {
  const o = BALANCE.outpost;
  return distM > rangeM || aimDot < o.aimDotMin ? -Infinity : aimDot - o.aimDistancePenalty * distM;
}

/** 보일러 압력계 바늘 (0~1): 저장 동력이 늘수록 차오르되 끝에 닿지 않는다 */
export function getBoilerGaugeRatio(steamPower = 0) {
  return 1 - Math.exp(-Math.max(0, steamPower) / BALANCE.boilerGauge.refSteam);
}

function getRackStackCount(amount, def) {
  return amount > 0 ? Math.min(def.cap, Math.ceil(Math.pow(amount / def.unit, def.exponent) - 1e-9)) : 0;
}

/** 자재 랙에 보이는 3D 묶음 수 (종류마다 상한이 있다) */
export function getRackDisplayCounts(resources) {
  const d = BALANCE.rackDisplay;
  const counts = { scrap: getRackStackCount(Math.floor(resources.scrap), d.scrap) };
  for (const p of PART_DEFS) counts[p.id] = getRackStackCount(resources.parts[p.id] || 0, d.part);
  return counts;
}

/** 덩어리 하나에서 나오는 기계 부품 수: 1 + floor(0.2 * 발굴 도구 레벨) */
export function getThawedPartCount(toolLevel = 0) {
  const c = BALANCE.frozenChunk;
  return c.partsPerChunk + Math.floor(c.partsPerToolLevel * Math.max(0, toolLevel) + 1e-9);
}

/** 계곡 기온 (°C): -45 + 0.02 * sqrt(누적 해빙 m²) + 0.3 * 복구한 설비 수 */
export function getValleyTemperatureC(totalMeltedM2 = 0, restoredMachinesCount = 0) {
  const t = BALANCE.temperature;
  return Math.min(t.maxC, t.baseC + t.perSqrtM2 * Math.sqrt(Math.max(0, totalMeltedM2)) + t.perMachineC * Math.max(0, restoredMachinesCount));
}

/** 온도계 수은주 높이 (0~1) */
export function getThermometerFill(tempC) {
  const t = BALANCE.temperature;
  return Math.min(1, Math.max(0, (tempC - t.gaugeMinC) / (t.gaugeMaxC - t.gaugeMinC)));
}

/** 온도계 표시 문자열. 떠다니는 소수 오차가 -45.1°C로 내려가 보이지 않게 먼저 반올림한다 */
export function formatTemperatureC(tempC) {
  return `${(Math.round(tempC * 10) / 10).toFixed(1)}°C`;
}

const INT_FMT = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

export function formatAmount(amount = 0) {
  return INT_FMT.format(Math.max(0, Math.floor((amount || 0) + 1e-6)));
}

/** 옛 세이브 환산: 현금 -> 증기 동력 (cashScale * cash ^ cashExponent) */
export function convertLegacyCash(cash = 0) {
  const l = BALANCE.legacySave;
  const v = Number(cash);
  return v > 0 && Number.isFinite(v) ? Math.round(l.cashScale * Math.pow(v, l.cashExponent)) : 0;
}

/** 옛 세이브 환산: 옛 발굴물 -> 정제 고철 */
export function convertLegacyDigResource(amount = 0) {
  const v = Number(amount);
  return v > 0 && Number.isFinite(v) ? Math.round(v * BALANCE.legacySave.scrapRate) : 0;
}

export function getImpactHitstopSec(ev) {
  if (!ev) return 0;
  if (ev.type === 'snowball_rebound') return ev.hitstopSec ?? BALANCE.hammer.reboundHitstopSec;
  if (ev.type === 'shatter_hit') return BALANCE.shatter.hitstopSec;
  if (ev.type === 'snowball_shatter') return BALANCE.shatter.burstHitstopSec;
  if (ev.type === 'snowball_explode' && ev.byPlayer) return ev.hitstopSec ?? BALANCE.hammer.slamHitstopSec;
  return 0;
}
