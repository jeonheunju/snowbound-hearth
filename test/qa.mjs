/**
 * SNOWBOUND HEARTH — Phase 1 + 2 + 3 + 4 Full Automated QA Suite
 * 실행: node test/qa.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  BALANCE,
  R_MIN,
  TOTAL_AREA_M2,
  UPGRADE_TABS,
  UPGRADE_DEFS,
  getUpgradeCost,
  getUpgradeCostById,
  getUpgradeCurrency,
  isUpgradePrereqMet,
  getRemainingSnowAreaM2,
  getZoneAtPosition,
  getZoneDef,
  getMeltResistanceAt,
  getInitialSnowDepthAt,
  getSnowSpeedMultiplier,
  getPermanentMeltMultiplier,
  getSnowballMaxActive,
  getMaxBallRadius,
  getPushCapacity,
  getBallSizeRatio,
  getBallPushSpeedFactor,
  getFreeRollMassCoef,
  getBallHoldDistance,
  getRollCycleRate,
  getRollHandSpread,
  getHoldLean,
  getSmallBallClearance,
  getRollContact,
  getRollStrain,
  getRollEffort,
  getRockRumbleHz,
  getRockRumbleScale,
  getRockRumbleWave,
  getStrainTremor,
  getSizzleIntensity,
  getRollSoundMix,
  getWakeNearFade,
  getBallShatterHits,
  getShatterFragmentCount,
  getShatterFragmentRange,
  getShatterFragmentMeltRadius,
  getRollTopSpeedFactor,
  getRollMomentumRampSec,
  getRollMomentumFactor,
  stepRollMomentum,
  getRollPushSpeedFactor,
  getRollStroke,
  getRollStrokeScale,
  getDispenserLaunch,
  getDispenserSlot,
  getBallSpawnIntervalSec,
  getBurstReachScale,
  getOverpressureSpeedMult,
  getStrikeNudgeSpeed,
  getTankPressure,
  isGroundThawed,
  getSnowballAbsorptionRate,
  getSnowballHeatGainPerMeter,
  getHeldRollGrowthDistance,
  getSnowballRadiusDelta,
  getSnowballHeatDelta,
  getSnowballMeltRadius,
  getSnowballExplodeRadius,
  getMeltwaterGain,
  getWaterYieldFactor,
  getPortableTankCapacity,
  getBoilerConversion,
  getHandCarryLimit,
  getThawDurationSec, getThawTemperatureBonus, getIceShellState, getRackDisplayCounts,
  getThawedPartCount,
  getScrapReward,
  getValleyTemperatureC,
  getZoneMeltProgress,
  convertLegacyCash,
  convertLegacyDigResource,
  getThermometerFill,
  FROZEN_TIERS,
  PART_DEFS,
  getContraptionBuildCost,
  getContraptionRefund,
  isContraptionUnlocked,
  getMaxDispenserCount,
  getSplitGateMinRadius,
  getSplitGateMaxGen,
  getSplitGateCount,
  getSplitGateFanAnglesRad,
  getSplitGateChildProps,
  getRampLaunchHorizSpeed,
  getRampLaunchVy,
  getMeteorImpactRadius,
  getCollectorRadius,
  getCollectorMinRadius,
  getDispenserIntervalSec,
  getOverchargeDurationSec,
  getOverchargeMeltMultiplier,
  getOverchargeWaterMultiplier,
  getScrapRequiredHits,
  getScrapRadarRadius,
  getVisualSnowHeight,
  getTerrainSurfaceOffset,
  getPlayerFloorOffset,
  getScorchRadius,
  getScorchStrength,
} from '../src/data/balance.js?v=78';
import { paintMagmaRockMaps, getBoulderRelief, hexToRgb } from '../src/art/magmaRock.js?v=78';
import { ScorchTrailField, ThermalWake } from '../src/scorchTrail.js?v=78';
import { OUTPOST, PALETTE, PLAYER, VERSION, WORLD, getGroundElevation } from '../src/config.js?v=78';
import { getLandmarkColliders, findBlockingLandmark, isOnOutpostFloor } from '../src/data/worldColliders.js?v=78';
import { BLACKBOX_LOGS, BLACKBOX_LOG_IDS } from '../src/data/blackboxLogs.js?v=78';
import { SparseSnowField } from '../src/snowField.js?v=78';
import {
  SnowballPool,
  SNOWBALL_STATES,
  applyRollingQuaternion,
} from '../src/entities/snowball.js?v=78';
import { getCollectorRingScale } from '../src/entities/contraptions.js?v=78';
import { TREASURE_LAYOUT } from '../src/entities/buriedTreasures.js?v=78';
import { SCRAP_LAYOUT, MOUND_STATES } from '../src/entities/scrapMounds.js?v=78';
import { ProceduralSfxEngine } from '../src/audio/sfx.js?v=78';
import {
  ONBOARDING_STEPS,
  DEFAULT_SETTINGS,
  OnboardingTracker,
  loadUserSettings,
  saveUserSettings,
} from '../src/ui/menu.js?v=78';
import { GameSimulation } from '../src/game.js?v=78';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (cond) {
    passed++;
    console.log(`  [PASS] ${msg}`);
  } else {
    failed++;
    console.error(`  [FAIL] ${msg}`);
  }
}

function approx(a, b, eps = 1e-4) {
  return Math.abs(a - b) <= eps;
}

function section(title) {
  console.log(`\n=== ${title} ===`);
}

function walkFiles(dir, exts, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, exts, out);
    else if (exts.includes(path.extname(entry.name))) out.push(full);
  }
  return out;
}

// ── 1. 구조 & 전역 ESM ?v=78 통일 검증 ───────────────────────────────────────
section('1. Structure, Preserved Modules, Restored c2b325c Background & ESM ?v=78 Consistency');
{
  assert(VERSION === '78', `config VERSION === '78' (actual=${VERSION})`);

  const requiredFiles = [
    'src/snowField.js',
    'src/snowChunks.js',
    'src/data/worldColliders.js',
    'assets/ui/ui_top_center_hud.png',
    'assets/models/hearth_stage2.glb',
    'src/ui/frameImage.js',
    'src/ui/topHud.js',
    'src/art/steampunkMaterials.js',
    'src/core/renderer.js',
    'src/entities/environment.js',
    'src/audio/sfx.js',
    'src/entities/contraptions.js',
    'src/entities/buriedTreasures.js',
    'src/entities/thawFoliage.js',
    'src/systems/buildMode.js',
    'src/ui/stationPanel.js',
    'src/ui/playerStationUi.js',
    'src/ui/machineStationUi.js',
    'src/ui/icons.js',
    'src/entities/ch1Machines.js',
    'src/entities/ch1MachineViews.js',
    'src/ui/menu.js',
    'test/balance-sim.mjs',
  ];
  for (const rel of requiredFiles) {
    assert(fs.existsSync(path.join(ROOT, rel)), `필수 모듈 존재: ${rel}`);
  }
  assert(!fs.existsSync(path.join(ROOT, 'src/core/audio.js')), '구버전 src/core/audio.js 정리 완료');
  assert(!fs.existsSync(path.join(ROOT, 'src/art/toonStyle.js')), '구 스타일 src/art/toonStyle.js 정리 완료');
  assert(!fs.existsSync(path.join(ROOT, 'assets/models/beaver.glb')), '구버전 비버 GLB 복원 배제 확인');
  assert(!fs.existsSync(path.join(ROOT, 'assets/models/axe_tier0.glb')), '구버전 도끼 GLB 복원 배제 확인');

  assert(
    PALETTE.skyHorizon === '#dfcab4' && PALETTE.skyZenith === '#5f768f',
    `c2b325c 원작 스카이돔 팔레트 복원 (${PALETTE.skyHorizon} -> ${PALETTE.skyZenith})`
  );
  const landmarks = [WORLD.bridgePos, WORLD.minePos, WORLD.outpostPos, WORLD.gatePos];
  const minLmDist = Math.min(...landmarks.map((p) => Math.hypot(p.x, p.z)));
  assert(minLmDist >= 19.0, `복원 랜드마크 전부 중앙 18m 활동 공간 외곽 배치 (minDist=${minLmDist.toFixed(1)}m)`);

  const codeFiles = [
    path.join(ROOT, 'index.html'),
    path.join(ROOT, 'style.css'),
    ...walkFiles(path.join(ROOT, 'src'), ['.js', '.mjs']),
    ...walkFiles(path.join(ROOT, 'test'), ['.js', '.mjs']),
  ];
  const badVersions = [];
  let versionCount = 0;
  for (const file of codeFiles) {
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(/\?v=(\d+)/g)) {
      if (m[1] === VERSION) versionCount++;
      else badVersions.push(`${path.relative(ROOT, file)}:?v=${m[1]}`);
    }
  }
  assert(versionCount >= 60 && badVersions.length === 0, `전역 ESM/HTML 캐시 버스팅 ?v=78 통일 (count=${versionCount}, mismatches=${badVersions.join(', ') || 'none'})`);

  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
  const topHudSrc = fs.readFileSync(path.join(ROOT, 'src/ui/topHud.js'), 'utf8');
  const gameSrc = fs.readFileSync(path.join(ROOT, 'src/game.js'), 'utf8');
  const snowChunksSrc = fs.readFileSync(path.join(ROOT, 'src/snowChunks.js'), 'utf8');
  const rendererSrc = fs.readFileSync(path.join(ROOT, 'src/core/renderer.js'), 'utf8');
  assert(
    snowChunksSrc.includes('this.field.key(cx, cz)') && snowChunksSrc.includes('getTerrainSurfaceOffset(') && !snowChunksSrc.includes('wallScale'),
    'SnowChunkStreamer 정수 청크 키 일치 및 단일 원본 getTerrainSurfaceOffset 호출'
  );
  assert(
    rendererSrc.includes('BALANCE.render.bloomThreshold') && rendererSrc.includes('BALANCE.render.bloomStrength') &&
    BALANCE.render.bloomThreshold >= 1.35 && BALANCE.render.bloomThreshold <= 1.45 &&
    BALANCE.render.bloomStrength >= 0.30 && BALANCE.render.bloomStrength <= 0.34 &&
    BALANCE.render.exposure === 1.08 && rendererSrc.includes('min(col * 0.96, vec3(1.08))'),
    'HDR Bloom 임계값(1.35~1.45)·강도(0.30~0.34), 노출(1.08), 스카이돔 상한 클램핑(1.08) 적용 확인'
  );
  assert(
    html.includes('ui_top_center_hud.png') && html.includes('roller-drum') && html.includes('brass-plaque') && !html.includes('top-thaw-track'),
    '상단 기계식 롤러 카운터 유지 & 하단 게이지 바 0%'
  );
  assert(
    html.includes('three/addons/') && html.includes('player-station-modal') && html.includes('machine-station-modal') && !html.includes('upgrade-shop-modal') && html.includes('milestone-toast') && html.includes('machine-hotbar'),
    'three/addons importmap, 거점 강화소 화면 2종, 마일스톤 토스트, 소형 기계 핫바 HTML 존재'
  );
  assert(
    !html.includes('comic-speedlines') && !css.includes('comic-speedlines') && !css.includes('comicSpeedFlash') &&
    !topHudSrc.includes('flashSpeedLines') && !gameSrc.includes('flashSpeedLines') &&
    html.includes('screen-heat-vignette') && css.includes('.screen-heat-vignette.is-pulse') && topHudSrc.includes('flashHeatPulse'),
    '만화 집중선(comic-speedlines) 완전 제거 & 따뜻한 열기 비네트 펄스 대체 확인'
  );
  assert(
    topHudSrc.includes('slot-lock-icon') && topHudSrc.includes('CH1_MACHINES.map(') && !css.includes('is-locked::after') &&
    css.includes('.hotbar-slot:not(.is-locked) .slot-lock-icon'),
    '깨진 자물쇠 문자 제거 및 핫바 황동 자물쇠 SVG 교체 확인'
  );
  assert(
    topHudSrc.includes('syncImmediate(') && topHudSrc.includes('_syncedOnce') && !topHudSrc.includes('오버차지 6초!') &&
    html.includes('onboarding-hints') && html.includes('opt-sens') && html.includes('opt-master') && html.includes('opt-sfx') && html.includes('opt-quality'),
    'TopHud.syncImmediate, 동적 오버차지 배너, 온보딩 힌트 바 및 ESC 설정 컨트롤 확인'
  );
}

// ── 2. 원본 수식 검증 (Phase 1 + 2 + 3 16종 업그레이드) ──────────────────────
section('2. Original Formulas (Phase 1 + 2 + 3)');
{
  assert(TOTAL_AREA_M2 === 10_000_000 && approx(R_MIN, 0.24), 'TOTAL_AREA_M2=10,000,000 & R_MIN=0.24m');
  assert(getRemainingSnowAreaM2(2965) === 9_997_035, 'getRemainingSnowAreaM2 차감 수식 정확');
  const at = (station) => UPGRADE_DEFS.filter((u) => u.station === station);
  assert(
    UPGRADE_TABS.length === 3 && at('survivor').length === 18 && at('workshop').length === 24 && at('survivor').every((u) => UPGRADE_TABS.some((t) => t.id === u.tab)),
    `생존자 정비대 3탭 18종 · 기계 공학대 설계도 6종과 전용 강화 18종 (survivor=${at('survivor').length}, workshop=${at('workshop').length})`
  );
  const maxOf = (id) => UPGRADE_DEFS.find((u) => u.id === id).maxLevel;
  assert(
    maxOf('tankCapacity') === 8 && maxOf('boilerEfficiency') === 6 && maxOf('furnaceSpeed') === 5 && maxOf('handCarryLimit') === 3 &&
    [0, 1, 2, 3].map(getHandCarryLimit).join() === '1,2,3,4',
    '탱크 8 · 보일러 6 · 용광로 5 · 운반 스트랩 3레벨 (1→2→3→4개)'
  );

  // 모든 16종 업그레이드 비용이 getUpgradeCost(baseCost, growthRate, level) 원본 수식과 일치
  let allCostsMatch = true;
  for (const u of UPGRADE_DEFS) {
    for (let lvl = 0; lvl < Math.min(3, u.maxLevel); lvl++) {
      if (getUpgradeCostById(u.id, lvl) !== Math.round(u.baseCost * Math.pow(u.growthRate, lvl))) {
        allCostsMatch = false;
      }
    }
  }
  assert(allCostsMatch && getUpgradeCost(100, 2.5, 3) === Math.round(100 * Math.pow(2.5, 3)), 'getUpgradeCost(baseCost, growthRate, level) 원본 수식 전수 일치');

  // R_MAX (1.0m -> 4.2m) & maxActiveBalls (2 -> 8)
  assert(
    approx(getMaxBallRadius(0), 1.0, 0.02) && approx(getMaxBallRadius(10), 4.2, 0.02) &&
    approx(getMaxBallRadius(4), R_MIN + Math.pow(getPushCapacity(4), 1 / BALANCE.ballPush.massExponent), 1e-9),
    '최대 눈덩이 크기는 밀기 힘 역산 수식 (약 1.0m -> 4.2m, Lv 0~10)'
  );
  assert(getSnowballMaxActive(0) === BALANCE.snowball.baseMaxActiveBalls && getSnowballMaxActive(6) === BALANCE.snowball.maxActiveBallsCap, `열탄 한도 ${getSnowballMaxActive(0)} -> ${getSnowballMaxActive(6)}개 (Lv 0~6)`);

  // 코스 장치 해금 & 스케일링
  assert(getSplitGateCount(1, false) === 2 && getSplitGateCount(4, false) === 4 && getSplitGateCount(1, true) === 3, '분열 게이트 분열 수 2~4 (+오버차지 +1)');
  assert(getSplitGateMaxGen(1) === 1 && getSplitGateMaxGen(4) === 2, '분열 세대 한도 1 -> 2');
  assert(approx(getCollectorRadius(1), 7.0) && approx(getCollectorRadius(5), 14.0), '재점화 화로 흡입 반경 7.0m -> 14.0m');
  assert(approx(getDispenserIntervalSec(1), 8.0) && approx(getDispenserIntervalSec(6), 2.5), '자동 사출기 주기 8.0s -> 2.5s');
  assert(getMaxDispenserCount(0) === 0 && getMaxDispenserCount(1) === 1 && getMaxDispenserCount(6) === 6, '자동 사출기 최대 설치 수 1 -> 6대');
  assert(getRampLaunchVy(1) >= 11 && getRampLaunchVy(5) === 16, '점프 램프 수직 속도 11~16 m/s 범위');

  // Phase 1~2 핵심 공식 정합성
  assert(approx(getSnowballRadiusDelta(0.65, 2.5, 1.0, 0), (2.5 * getSnowballAbsorptionRate(0)) / Math.pow(0.65 / R_MIN, 1.15), 1e-6), 'dRadius 원본 수식 (radius, ds, snowDepth, absorptionLevel)');
  assert(approx(getSnowballHeatDelta(2.5, 3, 0), 2.5 * getSnowballHeatGainPerMeter(0) * 1.45, 1e-6), 'dHeat 원본 수식');
  assert(approx(getSnowballMeltRadius(0.9, 60, 100, true, 0, 0), 0.9 * (1.15 + 0.35 * 0.6) * 1.6, 1e-6), 'meltRadius 오버차지 1.6×');
  assert(approx(getMeteorImpactRadius(0.8, 1.25, 2, true, 1, 0, 0), 0.8 * (2.2 + 0.8 * 1.25) * 1.3 * 1.6, 1e-6), '운석 착탄 반경 & 오버차지 1.6×');
  assert(approx(getMeltwaterGain(10, getWaterYieldFactor(3, 2, getOverchargeWaterMultiplier(true, 0))), 10 * BALANCE.water.baseLitersPerM2 * 7.5 * 1.5 * 2.0, 1e-6), '융해수 수식 Zone 3(7.5×) + 타격 2회(1.5×) + 오버차지(2.0×)');
  assert(approx(getPermanentMeltMultiplier(10), 1.8, 1e-6), '고대 열기 코어 10개 영구 해빙 배율 +80% (1.8×)');
}

// ── 3. 3구역 동심원 설원 지형 · 열저항 · 투명 벽 없음 검증 ────────────────────
section('3. 3-Zone Concentric Snowfield, Slopes, Ice Trench & No Invisible Walls');
{
  const z1 = getZoneDef(1), z2 = getZoneDef(2), z3 = getZoneDef(3);
  assert(z1.radiusBound === 80 && z1.snowDepth === 1.0 && z1.waterDepthFactor === 1.0, 'Zone 1 제1 지열 정비 구역 (0~80m, depth=1.0, mult=1.0)');
  assert(z2.radiusBound === 220 && z2.snowDepth === 2.2 && z2.waterDepthFactor === 2.8, 'Zone 2 소나무 협곡 (80~220m, depth=2.2, mult=2.8)');
  assert(z3.radiusBound === 420 && z3.snowDepth === 4.5 && z3.waterDepthFactor === 7.5, 'Zone 3 고대 열기 유적 평원 (220~420m, depth=4.5, mult=7.5)');

  assert(getZoneAtPosition(30, 0) === 1 && getZoneAtPosition(140, 0) === 2 && getZoneAtPosition(300, 0) === 3, '반경별 3구역 판정 정확');
  assert(getMeltResistanceAt(30, 0) < getMeltResistanceAt(140, 0) && getMeltResistanceAt(140, 0) < getMeltResistanceAt(300, 0), '외곽일수록 열저항 상승');
  assert(getInitialSnowDepthAt(30, 0) < getInitialSnowDepthAt(140, 0) && getInitialSnowDepthAt(140, 0) < getInitialSnowDepthAt(300, 0), '외곽일수록 적설 깊이 증가');

  // Zone 2 자연 내리막 경사 & 156m 얼음 도랑 확인
  const ridgeY = getGroundElevation(108, 0);
  const trenchY = getGroundElevation(156, 0);
  const lowerSlopeY = getGroundElevation(195, 0);
  assert(ridgeY > lowerSlopeY + 3.0 && trenchY < getGroundElevation(145, 0) - 0.8, `Zone 2 자연 내리막(${ridgeY.toFixed(1)}m -> ${lowerSlopeY.toFixed(1)}m) 및 얕은 얼음 도랑(${trenchY.toFixed(1)}m) 확인`);

  // 투명 벽 없음: 4.5m 심설에서도 플레이어 이동 속도 > 0
  assert(getSnowSpeedMultiplier(4.5, 0) >= 0.42 && getSnowSpeedMultiplier(4.5, 6) > getSnowSpeedMultiplier(4.5, 0), '투명 벽 없음(4.5m 눈에서도 보행 가능 & 부츠 업그레이드 완화)');
  const sim = new GameSimulation();
  sim.state.player.x = 260;
  sim.state.player.z = 0;
  sim.state.player.yaw = Math.PI * 0.5;
  const xBefore = sim.state.player.x;
  for (let i = 0; i < 30; i++) sim.update(1 / 60, { forward: true });
  assert(sim.state.player.x > xBefore + 1.0 && sim.state.world.currentZone === 3, 'Zone 3 깊은 설원 자유 이동 확인');
}

// ── 4. 지열 간헐천(5) + Thermal Roll-Bot(3) + 동결 고철 더미(~190) 검증 ───────────
section('4. Geothermal Geysers, Thermal Roll-Bot & Scrap Mounds');
{
  const geysers = TREASURE_LAYOUT.filter((t) => t.type === 'geothermal_geyser');
  const bots = TREASURE_LAYOUT.filter((t) => t.type === 'roll_bot');
  assert(TREASURE_LAYOUT.length === 8 && geysers.length === 5 && bots.length === 3, '지열 간헐천 5 + Thermal Roll-Bot 3 구성');
  assert(SCRAP_LAYOUT.length >= 180, `동결 고철 더미 절차적 배치 (count=${SCRAP_LAYOUT.length})`);

  const botZones = bots.map((b) => getZoneAtPosition(b.x, b.z)).sort();
  assert(botZones[0] === 1 && botZones[1] === 2 && botZones[2] === 3, `Thermal Roll-Bot 3대 Zone 1·2·3 각 1대 배치 (zones=${botZones.join(',')})`);

  const sim = new GameSimulation();
  // (1) 지열 간헐천 해동 -> 지나가는 눈덩이 heat 즉시 100% 재충전
  const geyser1 = sim.treasures.getById('geyser_z1_1');
  sim.snowGrid.meltCircle(geyser1.homeX, geyser1.homeZ, 4.0, 10.0);
  for (let i = 0; i < 10; i++) sim.update(0.05, {});
  assert(geyser1.unlocked, '지열 간헐천 70% 해빙 개방');
  const coldBall = sim.snowballPool.acquire({ x: geyser1.x + 1.0, y: 0.7, z: geyser1.z, radius: 0.6, heat: 5, state: SNOWBALL_STATES.FREE_ROLLING }, 0);
  sim.update(0.05, {});
  assert(approx(coldBall.heat, coldBall.maxHeat, 1e-3), `간헐천 통과 눈덩이 heat 즉시 100% 재충전 (${coldBall.heat}/${coldBall.maxHeat})`);

  // (3) 미니 열기 오토마톤(Thermal Roll-Bot) 해동 -> 멈춘 눈덩이를 찾아 코스 장치 쪽으로 자율 굴림
  sim.snowballPool.clear();
  const bot1 = sim.treasures.getById('rollbot_z1');
  sim.snowGrid.meltCircle(bot1.homeX, bot1.homeZ, 4.0, 10.0);
  for (let i = 0; i < 10; i++) sim.update(0.05, {});
  assert(bot1.unlocked, 'Zone 1 Thermal Roll-Bot 해동 성공');

  // 흡입 반경(7m) 밖에 재점화 화로(18m 거리) + 멈춘 식은 눈덩이 배치 후 Roll-Bot이 스스로 다가와 밀어주는지 검증
  sim.contraptions.place('collector_hearth', bot1.homeX + 18, bot1.homeZ, 0, 80);
  const idleBall = sim.snowballPool.acquire({ x: bot1.homeX + 3.5, y: 0.7, z: bot1.homeZ, vx: 0, vy: 0, vz: 0, radius: 0.65, heat: 10, state: SNOWBALL_STATES.FREE_ROLLING }, 0);
  let nudged = false;
  for (let i = 0; i < 200; i++) {
    sim.update(0.05, {});
    if (sim.consumeEvents().some((e) => e.type === 'rollbot_nudge')) {
      nudged = true;
      break;
    }
  }
  assert(nudged && idleBall.velocity.x > 5.0, `Roll-Bot 자율 이동 후 멈춘 눈덩이를 화로 방향으로 밀어줌 (vx=${idleBall.velocity.x.toFixed(1)})`);
}

// ── 5. 신규 강화소(16종), 장치 해금/환급, [R]/[Shift]/[G] 스킬 & 5대 마일스톤 ─
section('5. 16-Upgrade Shop, [R]/[Shift]/[G] Skills & 5 Milestones');
{
  const sim = new GameSimulation();
  sim.state.resources.steamPower = 1_000_000;
  sim.state.resources.scrap = 10_000;

  const p = sim.state.player;
  p.x = 13; p.z = 4; p.yaw = 0; p.pitch = -0.26; // 거점 밖 빈 설원

  // v75: Ch.2 장치와 원격 기술은 숨겨 두어 살 수 없다 (엔진은 레벨을 직접 넣어 확인한다)
  const retired = ['magnetPull', 'scrapRadar', 'unlockSplitGate', 'unlockLaunchRamp', 'unlockCollector', 'unlockDispenser', 'remoteOverdrive'];
  assert(retired.every((id) => sim.purchaseUpgrade(id).reason === 'unavailable') && !isContraptionUnlocked('split_gate', sim.state.upgrades), 'Ch.2 장치 4종 · 자석 · 탐지 강화 · 원격 오버드라이브 구매 불가');

  // [R] 자기장 끌어당김 작동
  assert(!sim.performMagnetPull().pulled, '미해금 시 [R] 자기장 미작동');
  sim.state.upgrades.magnetPull = 1;
  const farBall = sim.snowballPool.acquire({ x: p.x, y: 0.7, z: p.z + 10.0, vx: 0, vy: 0, vz: 0, radius: 0.6, state: SNOWBALL_STATES.FREE_ROLLING }, 0);
  const pulled = sim.performMagnetPull();
  assert(pulled.pulled && farBall.velocity.z < -12, `[R] 자기장 끌어당김 작동 (vz=${farBall.velocity.z.toFixed(1)})`);

  // [Shift] 열기 스키 대시 해금 & 발자국 눈 해빙
  sim.purchaseUpgrade('skiDash');
  const areaBeforeSki = sim.state.world.meltedAreaM2;
  for (let i = 0; i < 40; i++) sim.update(1 / 60, { forward: true, sprint: true });
  assert(sim.state.world.meltedAreaM2 > areaBeforeSki + 0.5, '[Shift] 열기 스키 대시 발자국 해빙 정상');

  // [G] 원격 코스 오버드라이브 해금 -> 맵 전체 활성 눈덩이 5초 오버차지 + 30초 쿨타임
  sim.state.upgrades.remoteOverdrive = 1;
  sim.snowballPool.acquire({ x: 30, y: 0.7, z: 30, radius: 0.7, state: SNOWBALL_STATES.FREE_ROLLING }, 0);
  const od = sim.performRemoteOverdrive();
  assert(od.activated && od.count >= 2 && approx(p.overdriveCooldown, 30.0, 0.1), `[G] 원격 코스 오버드라이브 맵 전체 ${od.count}개 5초 폭주 & 30초 쿨타임`);
  assert(sim.snowballPool.activeList.every((b) => b.isOvercharged()), '모든 활성 눈덩이 오버차지 상태 전환 확인');

  // 5대 마일스톤 토스트 발행 검증 (1k, 10k, 50k, 120k, 250k)
  sim.snowGrid.meltedAreaM2 = 250_500;
  sim.consumeEvents();
  sim.update(0.02, {});
  const mEvs = sim.consumeEvents().filter((e) => e.type === 'milestone_reached');
  assert(mEvs.length === 5 && mEvs[4].title.includes('데모 클리어'), `5대 마일스톤 전체 발행 확인 (최종: ${mEvs[4]?.title})`);
}

// ── 6. Phase 2 연쇄 순환 코스 & 60FPS 3,600프레임 풀링 누수/폭주 검증 ─────────
section('6. Full Contraption Chain Loop & 60FPS 60s Zero-Leak Stress Test');
{
  const sim = new GameSimulation();
  sim.state.upgrades.unlockSplitGate = 1;
  sim.state.upgrades.unlockLaunchRamp = 1;
  sim.state.upgrades.unlockCollector = 1;
  sim.state.upgrades.unlockDispenser = 1;
  sim.state.upgrades.maxActiveBalls = 6;
  sim._updateDispenser = () => {}; // 코스 장치만의 순환을 본다

  // v74: 스폰 앞은 거점이라 빈 설원(x=-25)에 코스를 깐다
  sim.state.player.x = -29; sim.state.player.z = 6;
  sim.contraptions.place('dispenser', -25.0, 6, 0, 100, { timer: 0.2 });
  sim.contraptions.place('split_gate', -25.0, 10, 0, 40);
  sim.contraptions.place('launch_ramp', -26.8, 14.5, 0, 55);
  sim.contraptions.place('launch_ramp', -23.2, 14.5, 0, 55);
  sim.contraptions.place('collector_hearth', -28.2, 35.0, Math.PI - 0.14, 80);
  sim.contraptions.place('collector_hearth', -21.8, 35.0, Math.PI + 0.14, 80);
  sim.contraptions.place('collector_hearth', -25.0, 18.0, 0, 80);

  const counts = { dispense: 0, split: 0, ramp: 0, meteor: 0, collect: 0, relaunch: 0 };
  let maxObservedActive = 0;
  let nanFound = false;

  for (let f = 0; f < 3600; f++) {
    sim.update(1 / 60, {});
    const curActive = sim.snowballPool.getActiveCount();
    if (curActive > maxObservedActive) maxObservedActive = curActive;
    for (const b of sim.snowballPool.activeList) {
      if (!Number.isFinite(b.position.x) || !Number.isFinite(b.position.y) || !Number.isFinite(b.position.z)) nanFound = true;
    }
    for (const ev of sim.consumeEvents()) {
      if (ev.type === 'contraption_dispense') counts.dispense++;
      else if (ev.type === 'contraption_split') counts.split++;
      else if (ev.type === 'contraption_ramp_launch') counts.ramp++;
      else if (ev.type === 'meteor_impact') counts.meteor++;
      else if (ev.type === 'contraption_collect') counts.collect++;
      else if (ev.type === 'contraption_relaunch') counts.relaunch++;
    }
  }

  assert(counts.dispense >= 4 && counts.split >= 4 && counts.ramp >= 4 && counts.meteor >= 4, `연쇄 사출(${counts.dispense})·분열(${counts.split})·도약(${counts.ramp})·운석착탄(${counts.meteor}) 정상`);
  assert(counts.collect >= 2 && counts.relaunch >= 2, `재점화 순환(collect=${counts.collect}, relaunch=${counts.relaunch}) 정상`);
  assert(maxObservedActive < BALANCE.snowball.poolCapacity && sim.snowballPool.slots.length === BALANCE.snowball.poolCapacity && !nanFound, `풀링 누수·무한 증식·NaN 0건 (maxActive=${maxObservedActive}/${BALANCE.snowball.poolCapacity})`);
}

// ── 7. 세이브 / 로드 / 초기화 라운드트립 (장치·보물·업그레이드·마일스톤 포함) ─
section('7. Save / Load / Reset Roundtrip (Full Phase 3 State)');
{
  const mem = new Map();
  globalThis.localStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };

  const sim1 = new GameSimulation();
  sim1.state.resources.steamPower = 10_000;
  sim1.state.resources.scrap = 1_000;
  sim1.purchaseUpgrade('unlockThermalHammer');
  sim1.purchaseUpgrade('hammerForce');
  sim1.machines.owned.heat_stake = 2;
  sim1.machines.place('heat_stake', 18, 8, Math.PI / 6);
  const geyserSave = sim1.treasures.getById('geyser_z1_1');
  sim1.snowGrid.meltCircle(geyserSave.homeX, geyserSave.homeZ, 4.0, 10.0);
  for (let i = 0; i < 6; i++) sim1.update(0.05, {});
  assert(sim1.saveToStorage(), 'saveToStorage 성공');

  const sim2 = new GameSimulation();
  assert(sim2.loadFromStorage(), 'loadFromStorage 성공');
  assert(
    sim2.state.upgrades.hammerForce === 1 &&
    sim2.machines.items.length === 1 && sim2.machines.getStock('heat_stake') === 1 &&
    sim2.treasures.getById('geyser_z1_1').unlocked === true,
    '업그레이드·소형 기계·매립 보물 해동 상태 복원 정확'
  );
  sim2.resetStorage();
  assert(
    sim2.machines.items.length === 0 && sim2.machines.owned.heat_stake === 0 &&
    sim2.treasures.getUnlockedCoreCount() === 0 &&
    sim2.state.world.remainingSnowAreaM2 === TOTAL_AREA_M2,
    'resetStorage 전체 초기화 확인'
  );
}

// ── 8. Phase 4 타격감·사운드·온보딩·설정 & 30+ 눈덩이 동시 스트레스 테스트 ────
section('8. Phase 4 Juice, Audio, Onboarding, Settings & 30+ Ball Stress Test');
{
  // (1) 히트스톱 35~55ms 범위 확인
  const { reboundHitstopSec, slamHitstopSec } = BALANCE.hammer;
  const normalHitstopSec = BALANCE.shatter.hitstopSec;
  assert(
    normalHitstopSec >= 0.035 && normalHitstopSec <= 0.055 &&
    reboundHitstopSec >= 0.035 && reboundHitstopSec <= 0.055 &&
    slamHitstopSec >= 0.035 && slamHitstopSec <= 0.055,
    `히트스톱 35~55ms 규격 일치 (${(normalHitstopSec * 1000).toFixed(0)}/${(reboundHitstopSec * 1000).toFixed(0)}/${(slamHitstopSec * 1000).toFixed(0)}ms)`
  );

  // (2) 절차적 WebAudio 엔진 headless 안전성
  let audioOk = true;
  try {
    const engine = new ProceduralSfxEngine();
    engine.setMasterVolume(0.6);
    engine.setSfxVolume(0.8);
    engine.playHammerSwing(true, true, 3);
    engine.playSteamExplosion(3.0);
    engine.playMeteorImpact(2.8);
    engine.playSplitGate(3);
    engine.playCounterTick(1.2);
    engine.playBuildAssemble();
    engine.playTreasureUnlock('roll_bot');
    engine.playMilestone();
    engine.updateRollingLoop(10, 1.2, 0.8, true, 12);
    engine.updateRollingLoop(0, 0.45, 0, false);
  } catch {
    audioOk = false;
  }
  assert(audioOk, 'ProceduralSfxEngine(src/audio/sfx.js) 모든 API 무오류 실행');

  // (3) 클린 미니 온보딩 5단계 자동 접힘 & ESC 사용자 설정 라운드트립
  const tracker = new OnboardingTracker();
  tracker.reset();
  assert(ONBOARDING_STEPS.length === 5 && !tracker.isAllDone(), '미니 온보딩 5단계 초기 미완료 상태');
  for (const s of ONBOARDING_STEPS) tracker.markDone(s.id);
  const tracker2 = new OnboardingTracker();
  assert(tracker.isAllDone() && tracker2.isAllDone(), '5개 동작 1회 수행 후 전체 완료 및 영속화 확인');
  tracker.reset();
  assert(!tracker.isDone('roll'), '온보딩 초기화 확인');

  saveUserSettings({ mouseSensitivity: 1.75, masterVolume: 0.5, sfxVolume: 0.9, particleQuality: 'medium' });
  const loadedCfg = loadUserSettings();
  assert(
    approx(loadedCfg.mouseSensitivity, 1.75) &&
    approx(loadedCfg.masterVolume, 0.5) &&
    approx(loadedCfg.sfxVolume, 0.9) &&
    loadedCfg.particleQuality === 'medium',
    'ESC 사용자 설정(감도/볼륨/파티클 품질) 저장·복원 일치'
  );
  saveUserSettings({ ...DEFAULT_SETTINGS });

  // (4) 30+ 눈덩이 분열 게이트 + 점프 램프 동시 통과 스트레스 테스트
  const sim = new GameSimulation();
  sim.state.upgrades.maxActiveBalls = 6;   // 40개 한도
  sim.state.upgrades.unlockSplitGate = 4;  // 최대 4분열, 2세대
  sim.state.upgrades.unlockLaunchRamp = 5;
  sim.state.upgrades.unlockCollector = 5;
  sim.state.upgrades.unlockDispenser = 6;

  // 4레인 [분열 게이트 -> 점프 램프 -> 재점화 화로] 아레나 구축
  for (let lane = 0; lane < 4; lane++) {
    const lx = (lane - 1.5) * 9.0;
    sim.contraptions.place('split_gate', lx, 12, 0, 40);
    sim.contraptions.place('launch_ramp', lx, 18, 0, 55);
    sim.contraptions.place('collector_hearth', lx, 44, Math.PI, 80);
    sim.contraptions.place('dispenser', lx, 4, 0, 100, { timer: 0.1 + lane * 0.1 });
  }
  // 34개 활성 눈덩이를 4레인에 동시 투입 (분열 게이트 + 점프 램프 동시 통과 유도)
  for (let i = 0; i < 34; i++) {
    const lane = i % 4;
    const lx = (lane - 1.5) * 9.0 + ((i % 3) - 1) * 0.4;
    const lz = 6.0 + Math.floor(i / 4) * 1.4;
    const gy = getGroundElevation(lx, lz);
    sim.snowballPool.acquire({
      x: lx,
      y: gy + 0.9,
      z: lz,
      vx: 0,
      vy: 0,
      vz: 14.5 + (i % 5) * 0.8,
      radius: 0.88,
      heat: 85,
      state: SNOWBALL_STATES.FREE_ROLLING,
    }, 6);
  }

  let peakActive = sim.snowballPool.getActiveCount();
  let splits = 0;
  let ramps = 0;
  let meteors = 0;
  let nanFound = false;
  const t0 = performance.now();
  for (let f = 0; f < 300; f++) {
    sim.update(1 / 60, {});
    const cur = sim.snowballPool.getActiveCount();
    if (cur > peakActive) peakActive = cur;
    for (const b of sim.snowballPool.activeList) {
      if (!Number.isFinite(b.position.x) || !Number.isFinite(b.position.y) || !Number.isFinite(b.position.z)) nanFound = true;
    }
    for (const ev of sim.consumeEvents()) {
      if (ev.type === 'contraption_split') splits++;
      else if (ev.type === 'contraption_ramp_launch') ramps++;
      else if (ev.type === 'meteor_impact') meteors++;
    }
  }
  const elapsedMs = performance.now() - t0;
  const avgFrameMs = elapsedMs / 300;
  assert(
    peakActive >= 30 && peakActive <= 40 && splits >= 4 && ramps >= 4 && !nanFound && avgFrameMs < 12,
    `30+구슬 동시 분열/점프 스트레스 통과 (peak=${peakActive}/40, splits=${splits}, ramps=${ramps}, meteors=${meteors}, avgSim=${avgFrameMs.toFixed(2)}ms/f)`
  );
}

// ── 9. v57 시각 적설 높이 단일화 & Zone 1~3 진행 불능 버그 회귀 검증 ─────────
section('9. v57 Unified Visual Snow Height, Zone 1~3 Camera Clearance & Contraption/Treasure Parity');
{
  // (1) 원본 수식 포화 곡선 검증 (depth 0.5 -> ~0.37, 1.0 -> ~0.62, 2.2 -> ~0.94, 4.5 -> ~1.12, max <= 1.15)
  const h0 = getVisualSnowHeight(0);
  const h05 = getVisualSnowHeight(0.5);
  const h10 = getVisualSnowHeight(1.0);
  const h22 = getVisualSnowHeight(2.2);
  const h45 = getVisualSnowHeight(4.5);
  assert(
    h0 === 0 && h05 > 0.34 && h05 < 0.40 && h10 > 0.59 && h10 < 0.66 && h22 > 0.91 && h22 < 0.98 && h45 > 1.08 && h45 <= BALANCE.snowVisual.visualMaxHeightM,
    `getVisualSnowHeight 지수 포화 정확 (0.5m=${h05.toFixed(2)}, 1.0m=${h10.toFixed(2)}, 2.2m=${h22.toFixed(2)}, 4.5m=${h45.toFixed(2)} <= 1.15m)`
  );

  // (2) 회귀 테스트 1: Zone 1(r=20m), Zone 2(r=140m), Zone 3(r=300m)에서 플레이어 카메라 Y가 항상 getSnowSurfaceY + 1.2m 이상
  const sim = new GameSimulation();
  const zoneProbes = [
    { label: 'Zone 1 (r=20m)', x: 20, z: 0 },
    { label: 'Zone 2 (r=140m)', x: 140, z: 0 },
    { label: 'Zone 3 (r=300m)', x: 300, z: 0 },
  ];
  for (const probe of zoneProbes) {
    const p = sim.state.player;
    p.x = probe.x;
    p.z = probe.z;
    p.y = getGroundElevation(probe.x, probe.z) + getPlayerFloorOffset(sim.snowGrid.getDepthAtWorld(probe.x, probe.z));
    p.onGround = true;
    for (let f = 0; f < 30; f++) sim.update(1 / 60, {});
    const surfaceY = sim.getSnowSurfaceY(p.x, p.z);
    const camY = p.y + PLAYER.eyeHeight;
    const clearance = camY - surfaceY;
    assert(
      clearance >= 1.2,
      `${probe.label} 플레이어 카메라 눈 표면 시야 확보 (camY=${camY.toFixed(2)}, snowY=${surfaceY.toFixed(2)}, +${clearance.toFixed(2)}m >= 1.2m)`
    );
  }

  // (3) 회귀 테스트 2: Zone 2(r=140m)와 Zone 3(r=300m) 미해빙 눈 위 split_gate & launch_ramp 정상 작동 + 해빙 시 부드러운 하강
  for (const zTest of [
    { label: 'Zone 2 (r=140m)', x: 0, z: -140 },
    { label: 'Zone 3 (r=300m)', x: 0, z: -300 },
  ]) {
    const zSim = new GameSimulation();
    zSim.state.upgrades.unlockSplitGate = 2;
    zSim.state.upgrades.unlockLaunchRamp = 2;
    zSim.state.upgrades.maxActiveBalls = 2;

    const gate = zSim.contraptions.place('split_gate', zTest.x, zTest.z, Math.PI, 40);
    const ramp = zSim.contraptions.place('launch_ramp', zTest.x, zTest.z - 6.0, Math.PI, 55);
    const gateSnowY = zSim.getSnowSurfaceY(gate.x, gate.z);
    assert(
      Math.abs(gate.y - gateSnowY) < 0.05,
      `${zTest.label} 미해빙 눈 위 분열 게이트 표면 안착 (gateY=${gate.y.toFixed(2)}, snowY=${gateSnowY.toFixed(2)})`
    );

    const startZ = zTest.z + 3.2;
    zSim.snowballPool.acquire({
      x: zTest.x,
      y: zSim.getSnowSurfaceY(zTest.x, startZ) + 0.85 * 0.88,
      z: startZ,
      vx: 0,
      vy: 0,
      vz: -13.5,
      radius: 0.85,
      heat: 85,
      state: SNOWBALL_STATES.FREE_ROLLING,
    }, 2);

    for (let f = 0; f < 140; f++) zSim.update(1 / 60, {});
    const splits = zSim.state.stats.totalSplits || 0;
    const launches = zSim.state.stats.totalRampLaunches || 0;
    assert(
      splits > 0 && launches > 0,
      `${zTest.label} 미해빙 눈 위 분열 게이트(splits=${splits}) & 점프 램프(launches=${launches}) 정상 트리거`
    );

    // 장치 아래 눈이 완전히 녹았을 때 공중에 뜨지 않고 내려앉는지 검증
    const prevGateY = gate.y;
    zSim.snowGrid.clearRadius(gate.x, gate.z, 3.0);
    for (let f = 0; f < 60; f++) zSim.update(1 / 60, {});
    const settledTarget = Math.max(
      getGroundElevation(gate.x, gate.z) - BALANCE.snowVisual.carveDipMaxM,
      zSim.getSnowSurfaceY(gate.x, gate.z)
    );
    assert(
      gate.y < prevGateY - 0.5 && Math.abs(gate.y - settledTarget) < 0.05,
      `${zTest.label} 눈 해빙 후 장치 부드러운 하강 안착 (prev=${prevGateY.toFixed(2)} -> cur=${gate.y.toFixed(2)}, target=${settledTarget.toFixed(2)})`
    );
  }

  // (4) 회귀 테스트 3: snowChunks 정점 높이(9점 스무딩 + getTerrainSurfaceOffset)와 sim.getSnowSurfaceY 오차가 0.05m 이내
  const chunkSim = new GameSimulation();
  chunkSim.snowGrid.meltCircle(12, 0, 5.5, 1.2); // 부분 해빙 영역 포함
  const samplePoints = [
    { label: 'Zone 1 unmelted (20, 0)', x: 20, z: 0 },
    { label: 'Zone 1 melted center (12, 0)', x: 12, z: 0 },
    { label: 'Zone 1 hearth bare (0, 0)', x: 0, z: 0 },
    { label: 'Zone 2 unmelted (140, 0)', x: 140, z: 0 },
    { label: 'Zone 3 unmelted (300, 0)', x: 300, z: 0 },
  ];
  let maxErr = 0;
  for (const pt of samplePoints) {
    const ix = Math.round(pt.x);
    const iz = Math.round(pt.z);
    const f = chunkSim.snowGrid;
    const dRaw = f.depthAt(ix, iz);
    const dSmooth =
      dRaw * 0.44 +
      (f.depthAt(ix, iz - 1) + f.depthAt(ix, iz + 1) + f.depthAt(ix - 1, iz) + f.depthAt(ix + 1, iz)) * 0.1 +
      (f.depthAt(ix - 1, iz - 1) + f.depthAt(ix + 1, iz - 1) + f.depthAt(ix - 1, iz + 1) + f.depthAt(ix + 1, iz + 1)) * 0.04;
    const initD = getInitialSnowDepthAt(ix, iz);
    const chunkVertexY = getGroundElevation(ix, iz) + getTerrainSurfaceOffset(dSmooth, initD, dRaw).lift;
    const surfaceY = chunkSim.getSnowSurfaceY(ix, iz);
    const err = Math.abs(chunkVertexY - surfaceY);
    if (err > maxErr) maxErr = err;
    assert(
      err <= 0.05,
      `snowChunks 정점 vs getSnowSurfaceY 일치 [${pt.label}] (chunkY=${chunkVertexY.toFixed(3)}, surfY=${surfaceY.toFixed(3)}, err=${err.toFixed(4)}m <= 0.05m)`
    );
  }

  // (5) 매립 보물 70% 해빙 해제 시 반경 2.8m 완전 해빙 및 음각 안착 검증
  const trSim = new GameSimulation();
  const z2Geyser = trSim.treasures.items.find((t) => t.id === 'geyser_z2_1');
  trSim.snowGrid.meltCircle(z2Geyser.homeX, z2Geyser.homeZ, 4.0, 20.0);
  trSim.treasures.update(0.2, trSim);
  const depthAtGeyser = trSim.snowGrid.getDepthAtWorld(z2Geyser.homeX, z2Geyser.homeZ);
  const expectedGeyserY = getGroundElevation(z2Geyser.homeX, z2Geyser.homeZ) + getTerrainSurfaceOffset(0, getInitialSnowDepthAt(z2Geyser.homeX, z2Geyser.homeZ)).lift;
  assert(
    z2Geyser.unlocked && depthAtGeyser === 0 && approx(z2Geyser.y, expectedGeyserY, 0.01),
    `Zone 2 매립 보물 해동 시 반경 2.8m 완전 해빙(depth=${depthAtGeyser}) 및 음각 지면 안착(y=${z2Geyser.y.toFixed(2)})`
  );

  // (6) v59 오버차지 연쇄 업그레이드(Lv 5) 시 snowball_rebound 이벤트가 동적 지속시간·배율을 발행하는지 검증
  const ocSim = new GameSimulation();
  ocSim.state.upgrades.unlockThermalHammer = 1;
  ocSim.state.upgrades.overchargeChain = 5;
  const pOc = ocSim.state.player;
  pOc.x = 0; pOc.z = 5; pOc.yaw = Math.PI; pOc.pitch = -0.15;
  const ocBall = ocSim.snowballPool.acquire({
    x: 0,
    y: ocSim.getSnowSurfaceY(0, 2.5) + 0.65,
    z: 2.5,
    vx: 0,
    vy: 0,
    vz: -6.0,
    radius: 0.72,
    heat: 50,
    state: SNOWBALL_STATES.FREE_ROLLING,
    launchedByHammer: true,
  });
  ocSim.consumeEvents();
  const sw = ocSim.performHammerSwing();
  const rebEv = ocSim.consumeEvents().find((e) => e.type === 'snowball_rebound');
  const expSec = getOverchargeDurationSec(5);
  const expMelt = getOverchargeMeltMultiplier(true, 5);
  const expWater = getOverchargeWaterMultiplier(true, 5);
  assert(
    sw.hit && sw.isRebound && rebEv &&
    approx(rebEv.overchargeSec, expSec, 0.01) &&
    approx(rebEv.overchargeMeltMult, expMelt, 0.01) &&
    approx(rebEv.overchargeWaterMult, expWater, 0.01) &&
    expSec > 6.5,
    `overchargeChain Lv5 리바운드 동적 수치 발행 (${rebEv?.overchargeSec?.toFixed(1)}s, 해빙 ${rebEv?.overchargeMeltMult?.toFixed(2)}×, 융해수 ${rebEv?.overchargeWaterMult?.toFixed(2)}×)`
  );
}

// ── 10. v60 랜드마크·바위 충돌, 탄성 반사, 목교/폐광 침수 보정 & 업그레이드 시각 동기화 ──
section('10. v60 Landmark/Rock Colliders, Snowball Ricochet, Bridge/Mine Clearance & Upgrade Visual Sync');
{
  const cols = getLandmarkColliders();
  assert(cols.length >= 25, `랜드마크 + 근거리 바위 공용 콜라이더 생성 (count=${cols.length})`);

  // (1) 플레이어가 거점 격납고 왼쪽 벽을 뚫고 진입하지 못하고 정상 차단/슬라이딩되는지 검증
  const sim = new GameSimulation();
  const cab = { x: OUTPOST.hangar.x - OUTPOST.hangar.w * 0.5, z: OUTPOST.hangar.z }; // 격납고 왼쪽 벽
  const p = sim.state.player;
  // 격납고 안(동쪽 5m)에서 벽 쪽으로 2초간 직진
  p.x = cab.x + 5.2;
  p.z = cab.z;
  p.yaw = Math.atan2(cab.x - p.x, cab.z - p.z);
  for (let f = 0; f < 120; f++) {
    sim.update(1 / 60, { forward: true });
  }
  const playerDistToCabin = Math.hypot(p.x - cab.x, p.z - cab.z);
  assert(
    p.x > cab.x && playerDistToCabin >= PLAYER.radius && !findBlockingLandmark(p.x, p.z, PLAYER.radius - 0.05),
    `플레이어 격납고 벽 진입 차단 & 벽면 슬라이딩 정상 (distToCenter=${playerDistToCabin.toFixed(2)}m)`
  );

  // (2) 눈덩이가 격납고 벽에 고속 충돌 시 진입 차단 및 탄성 반사(snowball_bounce 이벤트) 검증
  const ballSim = new GameSimulation();
  const startX = cab.x + 5.5;
  const startZ = cab.z;
  const ball = ballSim.snowballPool.acquire({
    x: startX,
    y: ballSim.getSnowSurfaceY(startX, startZ) + 0.65,
    z: startZ,
    vx: -14.0,
    vy: 0,
    vz: 0,
    radius: 0.72,
    heat: 60,
    state: SNOWBALL_STATES.FREE_ROLLING,
  });
  let bouncedCabin = false;
  let bounceSpeed = 0;
  let postBounceVx = 0;
  let minBallCabinDist = Infinity;
  ballSim.consumeEvents();
  for (let f = 0; f < 90; f++) {
    ballSim.update(1 / 60, {});
    const d = Math.hypot(ball.position.x - cab.x, ball.position.z - cab.z);
    if (d < minBallCabinDist) minBallCabinDist = d;
    for (const ev of ballSim.consumeEvents()) {
      if (ev.type === 'snowball_bounce' && ev.colliderId === 'outpost01_wall_left') {
        bouncedCabin = true;
        bounceSpeed = ev.speed || 0;
        postBounceVx = ball.velocity.x;
      }
    }
  }
  assert(
    bouncedCabin && bounceSpeed > 4.0 && postBounceVx > 0.5 && minBallCabinDist >= 0.72 && ball.position.x > cab.x,
    `눈덩이 격납고 벽 탄성 반사(리코셰) 정상 (bounced=${bouncedCabin}, impactSpd=${bounceSpeed.toFixed(2)}, vxPostBounce=${postBounceVx.toFixed(2)}, minDist=${minBallCabinDist.toFixed(2)}m)`
  );

  // (3) 계곡 목교 중앙 통행로는 개방(통과 가능) & 양쪽 난간은 차단 확인
  assert(
    !findBlockingLandmark(WORLD.bridgePos.x, WORLD.bridgePos.z, PLAYER.radius) &&
    Boolean(findBlockingLandmark(WORLD.bridgePos.x - 2.05, WORLD.bridgePos.z, PLAYER.radius)),
    '계곡 목교 중앙 통행로 개방 & 양쪽 난간 기둥 차단 정상'
  );

  // (4) 격납고 벽 자리에 코스 장치 배치 시 blocked_landmark 거부 확인
  const placeSim = new GameSimulation();
  placeSim.state.resources.steamPower = 9999;
  placeSim.state.upgrades.unlockSplitGate = 2;
  const checkCab = placeSim.contraptions.validatePlacement(
    'split_gate',
    cab.x,
    cab.z,
    placeSim.state.resources.steamPower,
    placeSim.state.upgrades
  );
  assert(
    !checkCab.valid && checkCab.reason === 'blocked_landmark',
    `격납고 안 장치 배치 차단 (valid=${checkCab.valid}, reason=${checkCab.reason})`
  );

  // (5) 목교 상판 & 옛 폐광 철길 입구 초기 적설 침수 보정 확인 (<= 0.12m)
  const bridgeSnow = getInitialSnowDepthAt(WORLD.bridgePos.x, WORLD.bridgePos.z);
  const mineSnow = getInitialSnowDepthAt(WORLD.minePos.x, WORLD.minePos.z);
  assert(
    bridgeSnow <= 0.12 && mineSnow <= 0.12,
    `목교(${bridgeSnow.toFixed(3)}m) & 폐광 입구(${mineSnow.toFixed(3)}m) 적설 침수 보정 확인 (<= 0.12m)`
  );

  // (6) 재점화 화로 Lv1(7m)->Lv5(14m) 흡입 반경 확장 & 링 스케일(1.0x -> 2.0x) 동기화 검증
  const r1 = getCollectorRadius(1);
  const r5 = getCollectorRadius(5);
  const s1 = getCollectorRingScale(1);
  const s5 = getCollectorRingScale(5);
  assert(
    approx(r1, 7.0) && approx(r5, 14.0) && approx(s1, 1.0) && approx(s5, 2.0),
    `재점화 화로 Lv1->Lv5 흡입 반경(${r1}m->${r5}m) 및 링 스케일(${s1.toFixed(2)}×->${s5.toFixed(2)}×) 동기화 정확`
  );
}

// ── 11. v61 망치 즉시 반응 입력, 마우스 흔들기 꼼수 차단 & 열저항/초반 해금 검증 ──
section('11. v61 Instant Hammer Input, Anti-Wiggle Roll Cap & MeltResistance/Early Hook');
{
  assert(approx(BALANCE.hammer.holdThresholdSec, 0.14), `holdThresholdSec 0.14s 단축 확인 (${BALANCE.hammer.holdThresholdSec}s)`);

  const playerSrc = fs.readFileSync(path.join(ROOT, 'src/core/player.js'), 'utf8');
  assert(
    playerSrc.includes('!handlers.canGrabSlowSnowball?.()') && playerSrc.includes('handlers.onHammerSwing?.()'),
    'player.js mousedown 비저속 대상 즉시 망치 스윙 분기 확인'
  );

  // (1) 이동 중인 리바운드 대상 / 공중 구체 / 빈 공간 조준 시 canGrabSlowSnowball() === false, 저속 지상 구체 조준 시 true
  const aimSim = new GameSimulation();
  const p = aimSim.state.player;
  p.x = 0; p.z = 8; p.yaw = 0; p.pitch = -0.18;
  assert(aimSim.canGrabSlowSnowball() === false, '빈 설원 조준 시 canGrabSlowSnowball() === false (즉시 스윙)');

  const slowBall = aimSim.snowballPool.acquire({
    x: 0,
    y: aimSim.getSnowSurfaceY(0, 10.2) + R_MIN * 0.88,
    z: 10.2,
    vx: 0,
    vy: 0,
    vz: 0.1,
    radius: R_MIN,
    heat: 10,
    generation: 0,
    state: SNOWBALL_STATES.FREE_ROLLING,
    launchedByHammer: false,
  });
  assert(aimSim.canGrabSlowSnowball() === true, '3.2m 이내 저속 지상 구체 조준 시 canGrabSlowSnowball() === true (홀드/단타 판별)');

  slowBall.velocity.set(0, 0, -4.5); // 이동 중인 리바운드 대상
  assert(aimSim.canGrabSlowSnowball() === false, '이동 중인 리바운드 대상 조준 시 canGrabSlowSnowball() === false (mousedown 즉시 스윙)');

  slowBall.velocity.set(0, 0, 0);
  slowBall.launchedByHammer = true;
  assert(aimSim.canGrabSlowSnowball() === true, 'v78: 때려서 금이 간 공도 멈추면 다시 잡아 굴릴 수 있음');

  slowBall.launchedByHammer = false;
  slowBall.state = SNOWBALL_STATES.AIRBORNE;
  assert(aimSim.canGrabSlowSnowball() === false, '공중(AIRBORNE) 리바운드 대상 조준 시 canGrabSlowSnowball() === false');

  // (2) HELD_ROLLING 중 플레이어 정지(vx=0, vz=0) 상태에서 시점만 180도 왕복 회전 시 반지름 증가 < 0.05m 억제 검증
  const wiggleSim = new GameSimulation();
  const wp = wiggleSim.state.player;
  wp.x = 12; wp.z = 12; wp.yaw = 0; wp.pitch = -0.15;
  const wBall = wiggleSim.snowballPool.acquire({
    x: 12,
    y: wiggleSim.getSnowSurfaceY(12, 14) + R_MIN * 0.88,
    z: 14,
    radius: R_MIN,
    state: SNOWBALL_STATES.FREE_ROLLING,
  }, 0);
  const grabbed = wiggleSim.tryGrabSnowball('toggle');
  assert(Boolean(grabbed) && wBall.state === SNOWBALL_STATES.HELD_ROLLING, 'HELD_ROLLING 테스트 구체 진입 성공');

  // 안정 위치 정착 1스텝 후 초기 반지름·열기 기록
  wiggleSim.update(1 / 60, {});
  const startR = wBall.radius;
  const startHeat = wBall.heat;
  let sweptDist = 0;
  for (let f = 0; f < 120; f++) {
    const prevBx = wBall.position.x;
    const prevBz = wBall.position.z;
    // 매 프레임 시점을 180도(π) 왕복 흔들기 (플레이어는 제자리 정지)
    wp.yaw = Math.sin((f / 120) * Math.PI * 16) * (Math.PI * 0.5);
    wiggleSim.update(1 / 60, {});
    sweptDist += Math.hypot(wBall.position.x - prevBx, wBall.position.z - prevBz);
  }
  const wiggleRadiusGain = wBall.radius - startR;
  const wiggleHeatGain = wBall.heat - startHeat;
  assert(
    sweptDist > 12.0 && wiggleRadiusGain < 0.05 && wiggleHeatGain < 1.0,
    `제자리 180° 마우스 흔들기 꼼수 차단 확인 (swept=${sweptDist.toFixed(1)}m, dR=${wiggleRadiusGain.toFixed(4)}m < 0.05m, dHeat=${wiggleHeatGain.toFixed(2)})`
  );

  // 정상적으로 걸으며 굴릴 때는 정상 성장 확인
  wp.yaw = 0;
  const walkStartR = wBall.radius;
  for (let f = 0; f < 120; f++) {
    wiggleSim.update(1 / 60, { forward: true });
  }
  const walkRadiusGain = wBall.radius - walkStartR;
  assert(
    walkRadiusGain >= 0.15 && approx(getHeldRollGrowthDistance(0.1, 0, 1 / 60), 0.03 / 60, 1e-6),
    `정상 보행 굴리기 시 100% 정상 성장 유지 (walk dR=+${walkRadiusGain.toFixed(3)}m >= 0.15m)`
  );

  // (3) Zone 1~3 열저항(1.0 / 2.0 / 3.6) & 초반 장치 해금 baseCost 확인
  assert(
    approx(getZoneDef(1).meltResistance, 1.0) &&
    approx(getZoneDef(2).meltResistance, 2.0) &&
    approx(getZoneDef(3).meltResistance, 3.6) &&
    ['unlockSplitGate', 'unlockLaunchRamp', 'unlockCollector', 'unlockDispenser'].every((id, i, a) => getUpgradeCurrency(id, 0) === 'scrap' && (i === 0 || getUpgradeCostById(id, 0) > getUpgradeCostById(a[i - 1], 0))),
    'Zone 열저항(1.0/2.0/3.6) & 코스 장치 해금은 고철, 뒤로 갈수록 비쌈'
  );
}

// ── 12. 융해수 회수, 화로 불똥, 맨손->망치 해금 & 동결 고철 발굴 검증 ─────
section('12. Meltwater, Ball Dispenser, Barehand->Hammer Unlock & Scrap Excavation');
{
  // (1) v78 배출대: 클릭·[E]로는 절대 나오지 않고, 시간이 되면 출구 → 포물선 → 받침 → CORE_FORMING → R_MIN 눈덩이
  const DP = BALANCE.ballDispenser;
  const spawnSec = getBallSpawnIntervalSec(0);
  const cap0 = getSnowballMaxActive(0);
  assert(spawnSec >= 12 && spawnSec <= 15 && getBallSpawnIntervalSec(6) < spawnSec * 0.5, `재가열 시간 Lv0 ${spawnSec.toFixed(1)}초 → Lv6 ${getBallSpawnIntervalSec(6).toFixed(1)}초`);
  assert(cap0 >= 1 && cap0 <= 2 && getSnowballMaxActive(6) > cap0 && [1, 2, 3, 4, 5, 6].every((l) => getSnowballMaxActive(l) - getSnowballMaxActive(l - 1) <= 2), `열탄 최대 개수 Lv0 ${cap0}개 → Lv6 ${getSnowballMaxActive(6)}개로 완만히`);

  const clickSim = new GameSimulation();
  clickSim.state.dispenser.remainingSec = 999;
  for (const [x, z] of [[0, 3.4], [12, 12], [-20, 6]]) {
    Object.assign(clickSim.state.player, { x, z, yaw: Math.PI, pitch: -0.3 });
    for (let i = 0; i < 20; i++) {
      clickSim.state.player.swingCooldown = 0;
      clickSim.performHammerSwing();
      clickSim.tryGrabSnowball('hold');
      clickSim.performInteract();
      clickSim.performHammerSlam();
      clickSim.update(1 / 60, {});
    }
  }
  assert(clickSim.snowballPool.getActiveCount() === 0 && typeof clickSim.summonSnowball === 'undefined', '들판·보일러 앞에서 클릭·[E]를 연타해도 공이 생기지 않음');

  const coreSim = new GameSimulation();
  const slotDist = (x, z) => Math.min(...Array.from({ length: BALANCE.snowball.maxActiveBallsCap }, (_, i) => { const q = getDispenserSlot(i); return Math.hypot(x - WORLD.hearthPos.x - q.x, z - WORLD.hearthPos.z - q.z); }));
  const spawnAt = [];
  const landings = [];
  let sawForming = false;
  for (let f = 0; f < 60 * 60; f++) {
    coreSim.update(1 / 60, {});
    for (const ev of coreSim.consumeEvents()) {
      if (ev.type === 'snowball_summoned') spawnAt.push({ t: f / 60, source: ev.source });
      if (ev.type === 'core_sizzle') landings.push(slotDist(ev.x, ev.z));
    }
    if (coreSim.snowballPool.activeList.some((b) => b.state === SNOWBALL_STATES.CORE_FORMING)) sawForming = true;
  }
  assert(spawnAt.length === cap0 && spawnAt.every((s) => s.source === 'dispenser') && approx(spawnAt[0].t, DP.initialDelaySec, 0.1) && approx(spawnAt[1].t - spawnAt[0].t, spawnSec, 0.1), `배출대가 ${spawnAt.map((s) => s.t.toFixed(1)).join('s, ')}s에 배출, ${cap0}개에서 멈춤`);
  assert(landings.every((d) => d < 0.6), `대기 받침에 착지 (오차 ${Math.max(...landings).toFixed(2)}m)`);
  const settled = coreSim.snowballPool.activeList.filter((b) => b.state === SNOWBALL_STATES.FREE_ROLLING);
  assert(sawForming && settled.length === cap0 && settled.every((b) => approx(b.radius, R_MIN, 0.02)), `착지 후 CORE_FORMING -> FREE_ROLLING(R_MIN ${R_MIN}m) 전환`);

  // 한도에서 타이머 정지, 깨지면 곧바로 이어서
  const paused = coreSim.getDispenserStatus();
  coreSim.update(1, {});
  assert(paused.isPaused && coreSim.getDispenserStatus().remainingSec === paused.remainingSec, '한도에 닿으면 재가열 타이머 정지');
  coreSim._refreshMaxed(settled[0]);
  coreSim._shatterSnowball(settled[0], 0, 1);
  coreSim.update(1 / 60, {});
  const resumed = coreSim.getDispenserStatus();
  assert(!resumed.isPaused && resumed.remainingSec < paused.remainingSec && resumed.active === cap0 - 1, '하나가 깨지면 타이머 즉시 재개');
  for (let f = 0; f < 60 * (spawnSec + 3); f++) coreSim.update(1 / 60, {});
  assert(coreSim.snowballPool.getCoreCount() === cap0, '빈 자리를 다시 채움');

  // (2) 초기 상태(unlockThermalHammer === 0) 우클릭 차단 & 눈 해빙 시 융해수 증가(옛 재화 잔재 0건)
  const bareSim = new GameSimulation();
  assert(bareSim.state.upgrades.unlockThermalHammer === 0, '초기 상태 unlockThermalHammer === 0 (맨손)');
  const slamLocked = bareSim.performHammerSlam();
  assert(slamLocked && slamLocked.locked === true && !slamLocked.exploded, '맨손 상태 우클릭 내려찍기 차단 확인');
  assert(Object.keys(bareSim.state.resources).sort().join() === 'parts,portableWater,scrap,steamPower,waterReserve', '재화는 증기 동력·고철·부품·융해수뿐 (현금·화석·결정 잔재 0건)');

  const rollBall = bareSim.snowballPool.acquire({
    x: 0,
    y: bareSim.getSnowSurfaceY(0, 6) + R_MIN * 0.88,
    z: 6,
    radius: R_MIN,
    heat: 40,
    state: SNOWBALL_STATES.FREE_ROLLING,
  }, 0);
  bareSim.state.player.x = 0; bareSim.state.player.z = 4; bareSim.state.player.yaw = 0; bareSim.state.player.pitch = -0.15;
  const pushRes = bareSim.performHammerSwing();
  assert(pushRes.hit && pushRes.action === 'strike' && !pushRes.isRebound && rollBall.shatterHits === 1, '맨손 좌클릭은 크기와 상관없이 균열을 쌓음');
  bareSim.tryGrabSnowball('toggle');
  for (let f = 0; f < 60; f++) bareSim.update(1 / 60, { forward: true });
  assert(bareSim.state.resources.portableWater > 0 && bareSim.state.resources.steamPower === 0, `눈 해빙 시 융해수만 탱크에 쌓임 (${bareSim.state.resources.portableWater.toFixed(2)} L, 동력 0)`);

  // (3) 눈 75% 이상 해빙 후 EXPOSED 동결 고철 더미 자동 발굴 -> EXCAVATED & 얼음 덩어리 휴대 확인
  const fosSim = new GameSimulation();
  const targetMound = fosSim.scrapMounds.mounds[0];
  fosSim.snowGrid.meltCircle(targetMound.x, targetMound.z, 3.0, 10.0);
  for (let i = 0; i < 6; i++) fosSim.update(0.1, {});
  assert(targetMound.state === MOUND_STATES.EXPOSED, `눈 75% 이상 해빙 후 동결 고철 더미 EXPOSED 전환 (${targetMound.id})`);

  const fp = fosSim.state.player;
  fp.x = targetMound.x;
  fp.z = targetMound.z - 2.2;
  fp.yaw = 0;
  fp.pitch = -0.45;
  for (let h = 0; h < targetMound.baseHits; h++) {
    fp.swingCooldown = 0;
    fosSim.performHammerSwing();
  }
  assert(
    targetMound.state === MOUND_STATES.EXCAVATED && fosSim.state.carriedFrozenChunks.length === 1 && fosSim.state.resources.scrap === 0,
    `자동 삽 타격 후 EXCAVATED 완료 & 얼음 덩어리 휴대 (${fosSim.state.carriedFrozenChunks[0]?.tierId}, 고철은 아직 0)`
  );

  // (4) unlockThermalHammer 해금 후 망치 스윙·리바운드·내려찍기·음파 탐지 정상 작동 확인
  fosSim.state.resources.scrap = 100;
  const buyHammer = fosSim.purchaseUpgrade('unlockThermalHammer');
  assert(buyHammer.purchased && fosSim.state.upgrades.unlockThermalHammer === 1, '강화소에서 고철로 열기 망치 해금 완료');

  const hBall = fosSim.snowballPool.acquire({
    x: fp.x,
    y: fosSim.getSnowSurfaceY(fp.x, fp.z + 2.5) + 0.65,
    z: fp.z + 2.5,
    vx: 0,
    vy: 0,
    vz: -5.0,
    radius: 0.7,
    heat: 60,
    state: SNOWBALL_STATES.FREE_ROLLING,
    launchedByHammer: true,
  }, 0);
  fp.swingCooldown = 0;
  const hammerSwing = fosSim.performHammerSwing();
  assert(hammerSwing.hit && hammerSwing.isRebound && hammerSwing.overcharged, '열기 망치 해금 후 리바운드 & 오버차지 정상 발동');

  fp.swingCooldown = 0;
  hBall.position.set(fp.x, fosSim.getSnowSurfaceY(fp.x, fp.z + 2.0) + 0.7, fp.z + 2.0);
  hBall.state = SNOWBALL_STATES.FREE_ROLLING;
  const slamRes = fosSim.performHammerSlam();
  const radarRes = fosSim.performScrapRadar(fp.x, fp.z, 1.0, 1.0, true);
  assert(slamRes.exploded && radarRes.pinged && radarRes.count > 0, `열기 망치 내려찍기 폭발 & 음파 탐지 정상 작동 (탐지 ${radarRes.count}곳)`);
}

// ── 13. v59 하이브리드 재화 규칙, 선행 조건 잠금 & SFX 검증 ───
section('13. v59 Hybrid Currency, Prereq Lock & SFX Verification');
{
  assert(
    getUpgradeCurrency('unlockSplitGate', 0) === 'scrap' &&
    getUpgradeCurrency('unlockSplitGate', 1) === 'steamPower' &&
    getUpgradeCurrency('unlockThermalHammer', 0) === 'scrap' &&
    getUpgradeCurrency('hammerForce', 0) === 'steamPower',
    '하이브리드 재화 규칙(코스 장치 Lv0=고철, Lv1+=증기 동력) 정확'
  );

  const v59Sim = new GameSimulation();
  v59Sim.state.resources.steamPower = 50_000;
  v59Sim.state.resources.scrap = 500;
  assert(!isUpgradePrereqMet('hammerForce', v59Sim.state.upgrades), '선행 조건 미충족 시 hammerForce 잠금 확인');
  const blockedBuy = v59Sim.purchaseUpgrade('hammerForce');
  assert(!blockedBuy.purchased && blockedBuy.reason === 'prereq_not_met', '열기 망치 미해금 시 hammerForce 구매 차단 확인');

  v59Sim.purchaseUpgrade('unlockThermalHammer');
  const okBuy = v59Sim.purchaseUpgrade('hammerForce');
  assert(okBuy.purchased && okBuy.currency === 'steamPower', '열기 망치 해금 후 hammerForce 증기 동력 구매 성공');

  const sfxTest = new ProceduralSfxEngine();
  sfxTest.playEmberPop(2);
  sfxTest.playCoreSizzle();
  sfxTest.playDigHit(3, true);
  sfxTest.playScrapFound(4);
  sfxTest.playSonarPing(3);
  sfxTest.playWaterGain(40);
  sfxTest.playTankVent(true);
  sfxTest.playTankVent(false);
  sfxTest.playTankDeposit(45);
  sfxTest.playFurnaceLoad();
  sfxTest.playFurnaceComplete();
  sfxTest.playClockworkWind();
  sfxTest.playClockworkTick(2);
  sfxTest.playSpringKick(1);
  sfxTest.playSpringKick(4);
  sfxTest.playRadioStatic();
  sfxTest.playBuildAssemble();
  sfxTest.playMagnetPulse();
  sfxTest.playMetalClang();
  sfxTest.playScrapDust();
  sfxTest.playChunkPickup();
  assert(true, '절차적 WebAudio SFX (불똥/발굴/탐지/탱크/해동/태엽/발판/무전/조립/자력) 무오류 실행');
}

// ── 14. v65 화이트아웃 상한·카메라 하한·작은 폭발 하한·고철 종류 ──────────────
section('14. v65 Light Clamps, Camera Floor, Explosion Floor & Scrap Tiers');
{
  const bal = await import('../src/data/balance.js?v=78');
  const r = BALANCE.render;

  assert(bal.clampEmissiveIntensity(9.8) === r.emissiveMax && bal.clampEmissiveIntensity(1.9) === 1.9, '발광 세기 상한 클램프');
  const pool = bal.clampLightPool([15, 15, 15]);
  const sum = pool.reduce((a, b) => a + b, 0);
  assert(sum <= r.lightPoolBudget + 1e-9 && pool.every((v) => v <= r.lightMaxEach), `광원 3개 중첩 합계 상한 (sum=${sum.toFixed(1)})`);
  assert(bal.clampLightPool([3, 0, 0])[0] === 3, '약한 단일 광원은 그대로 유지');
  assert(
    approx(bal.getSteamNearFade(0, 1.5), r.steamNearMinOpacity, 1e-9) && bal.getSteamNearFade(20, 1.5) === 1,
    '카메라가 증기 기둥 속이면 흐려지고 멀면 그대로'
  );
  assert(bal.getSteamStackScale(1) === 1 && bal.getSteamStackScale(4) === 0.25, '증기 기둥이 겹치면 개당 불투명도 감소');
  assert(bal.getCameraMinY(2.0) === 2.0 + BALANCE.snowVisual.minCameraClearanceM, '카메라 하한 = 눈 표면 + 최소 여유');

  const small = getSnowballExplodeRadius(BALANCE.snowball.rMin, 0, 100);
  assert(approx(small, BALANCE.snowball.explodeMinRadiusM * getBurstReachScale(), 1e-9) && getSnowballExplodeRadius(BALANCE.snowball.rMin, 0, 100, 0, false, 10) > small * 1.5, `작은 눈덩이 폭발 반경 하한 (${small.toFixed(2)}m)`);
  assert(getSnowballExplodeRadius(0, 100, 100) === 0, '반지름 0은 폭발 없음');
  assert(bal.getExplodeDebrisCount(small) >= BALANCE.snowball.explodeDebrisMinCount, '폭발 파편 개수 하한');

  const partIds = new Set(PART_DEFS.map((d) => d.id));
  assert(
    FROZEN_TIERS.map((t) => t.id).join() === 'frozen_bolts,frozen_gear,frozen_pipe,frozen_valve,frozen_coil,frozen_core' && FROZEN_TIERS.every((t) => partIds.has(t.partId)),
    '동결 부품 6종과 각각의 정제 부품 연결'
  );
  const tierIds = new Set(bal.FROZEN_TIERS.map((t) => t.id));
  assert(SCRAP_LAYOUT.every((m) => tierIds.has(m.tierId)), '배치된 모든 고철 더미의 종류 ID 유효');
}

// ── 15. v66 작은 시작·느린 성장, 질량-속도 수식, 최대치 연타 파쇄 & 화로 불똥 ──
section('15. v66 Slow Growth, Mass-Speed Curve, Max-Ball Shatter & Hearth Embers');
{
  // (1) 축소된 시작 크기 & 완만한 성장
  assert(R_MIN < 0.45 && BALANCE.thermalCore.coreRadiusM < R_MIN, `시작 크기 축소 (core=${BALANCE.thermalCore.coreRadiusM}m -> R_MIN=${R_MIN}m)`);
  const d1 = getSnowballRadiusDelta(R_MIN, 1, 1, 0);
  const d2 = getSnowballRadiusDelta(0.6, 1, 1, 0);
  const d3 = getSnowballRadiusDelta(1.1, 1, 1, 0);
  assert(d1 > d2 && d2 > d3 && d3 > 0, `클수록 성장 둔화 (1m당 ${d1.toFixed(3)} > ${d2.toFixed(3)} > ${d3.toFixed(3)}m)`);
  let shortR = R_MIN;
  for (let i = 0; i < 30; i++) shortR += getSnowballRadiusDelta(shortR, 0.1, 1, 0);
  assert(shortR > R_MIN + 0.05 && shortR < getMaxBallRadius(0) * 0.5, `3m 굴림에도 최대치의 절반 미만 (${shortR.toFixed(2)}m / ${getMaxBallRadius(0).toFixed(2)}m)`);
  let rollM = 0;
  for (let r = R_MIN; r < getMaxBallRadius(0) * BALANCE.ballPush.maxedRadiusRatio && rollM < 500; rollM += 0.1) r += getSnowballRadiusDelta(r, 0.1, 1, 0);
  assert(rollM > 15 && rollM < 45, `최대치까지 실제 굴림 거리 15~45m (${rollM.toFixed(1)}m)`);
  const gapOf = (r) => getBallHoldDistance(r) - r;
  assert(getBallHoldDistance(R_MIN) < 1.6 && getBallHoldDistance(4.2) > getBallHoldDistance(1.2) && gapOf(4.2) > 1.0, '굴림 거리 holdDist가 반지름에 비례하고 공이 몸을 파고들지 않음');

  // (2) 질량-속도 수식
  let mono = true;
  let levelUp = true;
  for (let lvl = 0; lvl <= 10; lvl++) {
    const maxR = getMaxBallRadius(lvl);
    let prev = Infinity;
    for (let i = 0; i <= 20; i++) {
      const f = getBallPushSpeedFactor(R_MIN + ((maxR - R_MIN) * i) / 20, lvl);
      if (f >= prev) mono = false;
      prev = f;
    }
    if (!approx(prev, BALANCE.ballPush.minSpeedFactor, 1e-9)) mono = false;
    if (lvl > 0 && !(maxR > getMaxBallRadius(lvl - 1) && getBallPushSpeedFactor(0.9, lvl) > getBallPushSpeedFactor(0.9, lvl - 1) &&
      getRollTopSpeedFactor(lvl) > getRollTopSpeedFactor(lvl - 1) && getRollMomentumRampSec(lvl) < getRollMomentumRampSec(lvl - 1))) levelUp = false;
  }
  assert(mono && approx(getBallPushSpeedFactor(R_MIN, 0), 1, 1e-9), '반지름이 커질수록 속도 단조 감소, 최대 크기에서도 minSpeedFactor 보장');
  assert(levelUp, '밀기 힘 강화 시 최고 속도·가속력·한계 크기가 함께 증가');
  assert(getFreeRollMassCoef(2) > getFreeRollMassCoef(0.8) && approx(getFreeRollMassCoef(R_MIN), 1, 1e-9), '자유 구름 관성 질량 계수가 반지름에 따라 증가');

  const heldSpeed = (radius) => {
    const s = new GameSimulation();
    const sp = s.state.player;
    sp.x = 20; sp.z = 20; sp.yaw = 0; sp.pitch = -0.3;
    s.snowballPool.acquire({ x: 20, y: s.getSnowSurfaceY(20, 22) + radius * 0.88, z: 22, radius, state: SNOWBALL_STATES.FREE_ROLLING }, 0);
    s.tryGrabSnowball('toggle');
    for (let f = 0; f < 45; f++) s.update(1 / 60, { forward: true });
    return Math.hypot(sp.vx, sp.vz);
  };
  const vSmall = heldSpeed(R_MIN);
  const vBig = heldSpeed(0.85);
  assert(vBig < vSmall * 0.8 && vBig > vSmall * 0.4, `굴리는 중 플레이어 이동 속도 감속 (${vSmall.toFixed(2)} -> ${vBig.toFixed(2)} m/s)`);

  // (2-0) v68 탄력: 0.22에서 시작해 ~0.6초에 1.0, 멈추거나 놓으면 빠르게 0
  assert(approx(getRollMomentumFactor(0), 0.22, 1e-9) && approx(getRollMomentumFactor(1), 1, 1e-9) && getRollMomentumFactor(0.5) < 0.5, '탄력 배율 0.22 -> 1.0 비선형 가속');
  assert(approx(getRollMomentumRampSec(0), 0.6, 1e-9) && stepRollMomentum(1, 0.3, false) < 0.1, '탄력은 0.6초에 다 붙고, 멈추면 0.3초 안에 10% 미만');
  {
    const s = new GameSimulation();
    const sp = s.state.player;
    sp.x = 20; sp.z = 20; sp.yaw = 0; sp.pitch = -0.3;
    s.snowballPool.acquire({ x: 20, y: s.getSnowSurfaceY(20, 21.4) + 0.2, z: 21.4, radius: R_MIN, state: SNOWBALL_STATES.FREE_ROLLING }, 0);
    s.update(1 / 60, { forward: true });
    const walk = Math.hypot(sp.vx, sp.vz);
    s.tryGrabSnowball('toggle');
    s.update(1 / 60, { forward: true });
    const first = Math.hypot(sp.vx, sp.vz);
    for (let f = 0; f < 45; f++) s.update(1 / 60, { forward: true });
    const top = Math.hypot(sp.vx, sp.vz);
    const full = sp.rollMomentum;
    for (let f = 0; f < 30; f++) s.update(1 / 60, {});
    const stopped = sp.rollMomentum;
    for (let f = 0; f < 45; f++) s.update(1 / 60, { forward: true });
    s.releaseHeldSnowball(true);
    for (let f = 0; f < 30; f++) s.update(1 / 60, { forward: true });
    assert(first < walk * 0.25 && top > first * 3 && top < walk && full === 1, `실제 이동 속도: 걷기 ${walk.toFixed(2)} / 밀기 시작 ${first.toFixed(2)} -> 탄력 ${top.toFixed(2)} m/s`);
    assert(stopped < 0.02 && sp.rollMomentum < 0.02, '멈춤·놓기 후 0.5초 안에 탄력 소멸');
  }
  {
    // 한계 크기: 무겁지만 멈추지 않고 밀린다
    const s = new GameSimulation();
    const sp = s.state.player;
    sp.x = 20; sp.z = 20; sp.yaw = 0; sp.pitch = -0.2;
    const lim = getMaxBallRadius(0);
    const b = s.snowballPool.acquire({ x: 20, y: s.getSnowSurfaceY(20, 22.4) + lim * 0.88, z: 22.4, radius: lim, state: SNOWBALL_STATES.FREE_ROLLING }, 0);
    const held = s.tryGrabSnowball('toggle');
    for (let f = 0; f < 60; f++) s.update(1 / 60, { forward: true });
    const v = Math.hypot(sp.vx, sp.vz);
    assert(held === b && sp.heldSnowballId === b.id && v > 1 && getRollPushSpeedFactor(lim, 1, 1) > getRollPushSpeedFactor(lim, 0, 1), `한계 크기 ${lim.toFixed(2)}m도 계속 밀림 (${v.toFixed(2)} m/s), 강화하면 더 빠름`);
  }
  {
    // 손동작 궤적: 밀 때 전진+하강, 돌아올 때 후퇴+상승·바깥
    const a = getRollStroke(0.5, 0.4); const b = getRollStroke(2.4, 0.4);
    const c = getRollStroke(Math.PI * 1.5, 0.4); const d = getRollStroke(Math.PI * 0.5, 0.4);
    assert(b.forwardM > a.forwardM && b.upM < a.upM && c.upM > d.upM && c.outM > 0 && d.outM === 0, '손 궤적: 누르며 전진·하강 -> 옆·위로 빠져 복귀');
    assert(getRollStrokeScale(4, 1) > getRollStrokeScale(1, 0.2) && getRollStrokeScale(0, 1) === 0, '손동작 폭이 공 속도·탄력에 비례');
  }

  // (2-1) v67 굴리기 손동작 수식 & 걷는 동안 공 간격 유지
  assert(getRollCycleRate(3, 0.3, 0.2) < getRollCycleRate(3, 0.3, 1) && getRollCycleRate(0, 0.3) === 0 && getRollCycleRate(0.2, 0.3) === 0 && getRollCycleRate(5, 0.3) > getRollCycleRate(2, 0.3) && getRollCycleRate(3, 1.2) < getRollCycleRate(3, 0.3), '굴리기 위상: 정지 시 0, 속도 비례, 큰 공일수록 느림');
  assert(getRollHandSpread(1.2) > getRollHandSpread(0.6) && getRollHandSpread(0.6) > getRollHandSpread(R_MIN), '양손 간격이 반지름에 비례해 넓어짐');
  assert(getHoldLean(R_MIN, 0).dropM > 0 && getHoldLean(1.2, 0).dropM === 0 && getHoldLean(R_MIN, -0.7).pitchRad === 0, '작은 공에서만 몸을 숙이고, 이미 내려다보면 시선은 그대로');
  {
    const s = new GameSimulation();
    const sp = s.state.player;
    sp.x = 24; sp.z = 24; sp.yaw = 0; sp.pitch = -0.3;
    const hb = s.snowballPool.acquire({ x: 24, y: s.getSnowSurfaceY(24, 25.4) + 0.2, z: 25.4, radius: R_MIN, state: SNOWBALL_STATES.FREE_ROLLING }, 0);
    s.tryGrabSnowball('toggle');
    for (let f = 0; f < 60; f++) s.update(1 / 60, { forward: true });
    const gap = Math.hypot(hb.position.x - sp.x, hb.position.z - sp.z);
    assert(Math.abs(gap - getBallHoldDistance(hb.radius)) < 0.2, `걷는 동안에도 공 간격 유지 (${gap.toFixed(2)}m / 목표 ${getBallHoldDistance(hb.radius).toFixed(2)}m)`);
  }

  // (3) 최대치 공 연타 파쇄 (맨손)
  assert(getBallShatterHits(0, false) === 4 && getBallShatterHits(10, false) === 7 && getBallShatterHits(0, true) === 2 && getBallShatterHits(10, true) === 4 && getBallShatterHits(0, false, 0) < getBallShatterHits(0, false, 1), '파쇄 타수 맨손 4~7타 / 망치 2~4타, 작은 공은 더 적게');
  assert(
    getShatterFragmentCount(1.2, 0) === Math.round(8 + (1.2 / R_MIN) * 2.2) && getShatterFragmentCount(4.2, 10) === BALANCE.shatter.fragmentCountCap &&
    approx(getShatterFragmentRange(4.2, 0) / getShatterFragmentRange(4.2, 10, 10), getBurstReachScale() / getBurstReachScale(10, 10), 0.25) && getShatterFragmentMeltRadius(4.2, 0) > getShatterFragmentMeltRadius(1.2, 0),
    '파편 개수·비거리·해빙 반경 원본 수식'
  );

  const sh = new GameSimulation();
  const shP = sh.state.player;
  shP.x = 24; shP.z = 24; shP.yaw = 0; shP.pitch = -0.3;
  const startR = getMaxBallRadius(0) * 0.97;
  const big = sh.snowballPool.acquire({ x: 24, y: sh.getSnowSurfaceY(24, 26.7) + startR * 0.88, z: 26.7, radius: startR, heat: 80, state: SNOWBALL_STATES.FREE_ROLLING }, 0);
  assert(Boolean(sh.tryGrabSnowball('hold')), '최대치 직전 공은 정상적으로 잡힘');
  let maxedEv = null;
  for (let f = 0; f < 900 && !maxedEv; f++) {
    sh.update(1 / 60, { forward: true });
    maxedEv = sh.consumeEvents().find((e) => e.type === 'snowball_maxed') || null;
  }
  assert(Boolean(maxedEv?.wasHeld) && big.isMaxed && shP.heldSnowballId === big.id, `굴리다 최대치에 닿아도 손에서 놓치지 않음 (r=${big.radius.toFixed(2)}m)`);
  sh.releaseHeldSnowball(false);
  assert(sh.canGrabSlowSnowball() === true, '최대치 공도 다시 잡아 굴릴 수 있음');
  sh.update(1 / 60, {});
  assert(/깨뜨리기 \(남은 타수 4\)/.test(shP.targetInfo?.prompt || ''), `파쇄 프롬프트 표시 (${shP.targetInfo?.prompt})`);

  for (let f = 0; f < 60; f++) sh.update(1 / 60, { forward: true });
  assert(Math.hypot(shP.x - big.position.x, shP.z - big.position.z) >= big.radius + 1.0, '최대치 공 속으로 걸어 들어가지 않음');

  const need = getBallShatterHits(0, false);
  const water0 = sh.state.resources.portableWater;
  const area0 = sh.state.world.meltedAreaM2;
  let accumOk = true;
  const sides = [];
  let res = null;
  for (let h = 1; h <= need; h++) {
    shP.swingCooldown = 0;
    big.velocity.set(0, 0, 0);
    res = sh.performHammerSwing();
    sides.push(sh.consumeEvents().find((e) => e.type === 'shatter_hit')?.side);
    if (h < need && (big.shatterHits !== h || res.shattered || !big.active)) accumOk = false;
  }
  assert(accumOk && sides.join() === 'left,right,left,right', `연타 시 shatterHits 누적 & 좌우 주먹 교대 (${sides.join('/')})`);
  const spawned = sh.shatterFragments.length;
  assert(res.shattered && !big.active && spawned === getShatterFragmentCount(big.radius, 0), `최종 타격에 본체 제거 + 파편 ${spawned}개 생성`);

  const areaBurst = sh.state.world.meltedAreaM2;
  let lands = 0;
  let minD = Infinity;
  let maxD = 0;
  for (let f = 0; f < 360 && sh.shatterFragments.length > 0; f++) {
    sh.update(1 / 60, {});
    for (const ev of sh.consumeEvents()) {
      if (ev.type !== 'fragment_land') continue;
      lands++;
      const d = Math.hypot(ev.x - res.ball.position.x, ev.z - res.ball.position.z);
      minD = Math.min(minD, d);
      maxD = Math.max(maxD, d);
    }
  }
  assert(lands === spawned && sh.shatterFragments.length === 0, `파편 전부 착탄 후 소멸 (${lands}/${spawned}, 거리 ${minD.toFixed(1)}~${maxD.toFixed(1)}m)`);
  assert(areaBurst > area0 && sh.state.world.meltedAreaM2 > areaBurst + 8, `중심 + 파편 착탄 해빙 (+${(areaBurst - area0).toFixed(1)} m², +${(sh.state.world.meltedAreaM2 - areaBurst).toFixed(1)} m²)`);
  assert(sh.state.resources.portableWater > water0, `파쇄 해빙 면적만큼 융해수 회수 (+${(sh.state.resources.portableWater - water0).toFixed(1)} L)`);

  // (4) 파편 해빙으로 동결 고철 더미 노출
  const fx = new GameSimulation();
  const m0 = fx.scrapMounds.mounds[0];
  fx.state.player.x = m0.x; fx.state.player.z = m0.z - 3;
  const fb = fx.snowballPool.acquire({ x: m0.x, y: fx.getSnowSurfaceY(m0.x, m0.z) + 1, z: m0.z, radius: getMaxBallRadius(0), heat: 100, state: SNOWBALL_STATES.FREE_ROLLING }, 0);
  fx._refreshMaxed(fb);
  fx._shatterSnowball(fb, 0, 1);
  for (let f = 0; f < 240; f++) fx.update(1 / 60, {});
  assert(m0.state === MOUND_STATES.EXPOSED, '파쇄 해빙으로 동결 고철 더미 EXPOSED 전환');

  // (5) 망치: 굴러오는 공은 리바운드(오버차지), 멈춘 공은 균열
  const hs = new GameSimulation();
  hs.state.upgrades.unlockThermalHammer = 1;
  const hp = hs.state.player;
  hp.x = 24; hp.z = 24; hp.yaw = 0; hp.pitch = -0.2;
  const hb = hs.snowballPool.acquire({ x: 24, y: hs.getSnowSurfaceY(24, 27) + 1, z: 27, vz: -5, radius: getMaxBallRadius(0), heat: 60, launchedByHammer: true, state: SNOWBALL_STATES.FREE_ROLLING }, 0);
  const reb = hs.performHammerSwing();
  hb.velocity.set(0, 0, 0); hb.position.set(24, hb.position.y, 27); hb.state = SNOWBALL_STATES.FREE_ROLLING;
  hp.swingCooldown = 0;
  const brk = hs.performHammerSwing();
  assert(reb.isRebound && !brk.isRebound && brk.shattered && !hb.active, '망치: 굴러오는 공은 리바운드, 두 번째 타격에 파쇄');

  // (6) 배출 포물선 역산: 원하는 거리에 떨어진다
  const l = getDispenserLaunch(1.4, 0.8);
  assert(l.vy > 0 && Math.abs(l.speed * l.flightSec - 1.4) < 0.2, `배출 속도 역산 (${l.speed.toFixed(2)}m/s, ${l.flightSec.toFixed(2)}s)`);
}

// ── v69: 열기 구체(Thermal Core Boulder) 겉모습 & 그을음 궤적 ─────────────────
section('v69. Thermal Core Boulder Look & Scorch Trail');
{
  const V = BALANCE.thermalBoulder;
  const W = 128;
  const H = 64;
  const maps = paintMagmaRockMaps(W, H);
  const [dr, dg, db] = hexToRgb(V.crustDark);
  const [lr, lg, lb] = hexToRgb(V.crustLight);
  const iceRgb = hexToRgb(V.iceFilm);
  let lava = 0, ice = 0, crust = 0, crustOk = 0, brightest = 0;
  for (let i = 0; i < W * H * 4; i += 4) {
    const [r, g, b] = maps.albedo.subarray(i, i + 3);
    brightest = Math.max(brightest, r, g, b);
    if (maps.lava[i] > 90) { lava++; continue; }
    if (maps.rough[i] < 90) { ice++; continue; }
    if (maps.rough[i] < 220) continue; // 얼음과 껍질의 경계
    crust++;
    if (r <= lr + 3 && g <= lg + 5 && b <= lb + 7) crustOk++;
  }
  const n = W * H;
  assert(brightest <= Math.max(...iceRgb) * 1.35, `하얀 눈 질감 없음 (가장 밝은 표면색 ${brightest}/255)`);
  assert(crust / n > 0.3 && crustOk / crust > 0.98 && dr < lr && dg < lg && db < lb, `검갈색 현무암 껍질이 바탕 (${(crust / n * 100).toFixed(0)}%)`);
  assert(ice / n > 0.08 && ice / n < 0.35 && lava / n > 0.08 && lava / n < 0.3, `얼음 막 ${(ice / n * 100).toFixed(0)}% / 용암 균열 ${(lava / n * 100).toFixed(0)}%`);

  let min = 9, max = 0, sum = 0;
  const count = 2000;
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count;
    const r = Math.sqrt(1 - y * y);
    const k = getBoulderRelief(Math.cos(i * 2.4) * r, y, Math.sin(i * 2.4) * r);
    min = Math.min(min, k); max = Math.max(max, k); sum += k;
  }
  assert(min >= V.reliefMin && max <= V.reliefMax && max - min > 0.15 && Math.abs(sum / count - 1) < 0.03, `울퉁불퉁 지형 ${min.toFixed(2)}~${max.toFixed(2)}, 평균 ${(sum / count).toFixed(3)} (물리 반지름과 일치)`);

  const tr = new ScorchTrailField();
  tr.recenter(0, 0);
  const rad = getScorchRadius(1);
  tr.stampSegment(-5, 0, 5, 0, rad, getScorchStrength(1));
  assert(tr.sample(0, 0) > 0.95 && tr.sample(3, 0) > 0.95 && tr.sample(0, rad + 0.5) === 0, '궤적: 지나간 선은 까맣게, 폭 밖은 그대로');
  const rimV = tr.sample(0, rad * 0.85);
  assert(rimV > 0.02 && rimV < 0.9, `궤적 가장자리는 슬러시 띠로 옅어짐 (${rimV.toFixed(2)})`);
  tr.recenter(tr.windowM * 0.75, 0);
  assert(tr.sample(tr.windowM, 0) === 0 && tr.data.every((v) => v === 0), '멀리 이동하면 반대편에 옛 궤적이 되살아나지 않음');

  const a = new SparseSnowField();
  const before = a.meltedAreaM2;
  tr.stampSegment(0, 0, 10, 0, 2, 1);
  assert(a.meltedAreaM2 === before && !fs.readFileSync(path.join(ROOT, 'src/scorchTrail.js'), 'utf8').includes('snowField.js'), '궤적은 시각 전용 (해빙 면적·융해수에 영향 없음)');

  const view = fs.readFileSync(path.join(ROOT, 'src/entities/snowball.js'), 'utf8');
  assert(!view.includes('snowSun') && !view.includes('createPackedSnowballGeometry') && view.includes('spawnSteamJet'), '구름 이펙트: 눈가루 제거, 수증기 제트 사용');
}

// ── v70: 굴리기 무게감 · 지글거림 · 작은 구체 시야 ─────────────────────────
section('v70. Roll Weight, Sizzling Rim & Small Ball View');
{
  // (1) 궤적 열기: 갓 지나간 자리는 뜨겁고, 식은 뒤에도 그을음은 남는다
  const c = BALANCE.scorchTrail;
  const tr = new ScorchTrailField();
  tr.recenter(0, 0);
  const rad = getScorchRadius(0.6);
  tr.stampSegment(0, 0, 4, 0, rad, 1);
  const char0 = tr.sample(2, 0);
  const hot0 = tr.sampleHeat(2, 0);
  const rimHeat = tr.sampleHeat(2, rad * 0.8);
  for (let t = 0; t < c.heatCoolSec * 0.5; t += 1 / 60) tr.cool(1 / 60);
  const hotHalf = tr.sampleHeat(2, 0);
  for (let t = 0; t < c.heatCoolSec * 0.6; t += 1 / 60) tr.cool(1 / 60);
  assert(hot0 > 0.95 && rimHeat > 0.5 && Math.abs(hotHalf - 0.5) < 0.05 && tr.sampleHeat(2, 0) === 0, `궤적 열기가 ${c.heatCoolSec}초에 걸쳐 식음 (${hot0.toFixed(2)} → ${hotHalf.toFixed(2)} → 0)`);
  assert(tr.sample(2, 0) < char0 && tr.sample(2, 0) > char0 * 0.6 && tr.hotRows.every((v) => v === 0), '열기는 몇 초 만에 식고 그을음은 천천히 옅어짐');
  for (let t = 0; t < c.sootFadeSec + 2; t += 0.25) tr.cool(0.25);
  assert(tr.sample(0, 0) === 0 && !tr.sootRows.some(Boolean), `그을음도 ${c.sootFadeSec}초쯤이면 사라져 풀 단계로 넘어감`);
  const lockTr = new ScorchTrailField((x) => x > 0);
  lockTr.recenter(0, 0);
  lockTr.stampSegment(-5, 0, 5, 0, getScorchRadius(1), getScorchStrength(1));
  assert(lockTr.sample(-3, 0) > 0.9 && lockTr.sample(3, 0) === 0 && lockTr.sampleHeat(3, 0) > 0.5, '이미 풀이 돋은 땅은 다시 흙으로 돌아가지 않고 열기만 스침');

  // (2) 증기 잔상: 1.5~2.5초 동안만, 지점 수 상한
  const w = BALANCE.thermalWake;
  const wake = new ThermalWake();
  for (let i = 0; i < w.maxPoints + 20; i++) wake.add(i, 0, 0.5);
  const capped = wake.points.length === w.maxPoints;
  let last = 0;
  let puffs = 0;
  let at15 = 0;
  for (let t = 1 / 60; t < 4; t += 1 / 60) {
    wake.step(1 / 60, (p, fade) => { puffs++; last = t; if (fade < 0 || fade > 1) puffs = -1e9; });
    if (t < w.durMinSec - 0.02) at15 = wake.points.length;
  }
  assert(capped && at15 === w.maxPoints && last > w.durMinSec && last <= w.durMaxSec && wake.points.length === 0 && puffs > w.maxPoints, `증기 잔상 ${w.durMinSec}~${w.durMaxSec}초 뒤 소멸 (마지막 ${last.toFixed(2)}초, 지점 상한 ${w.maxPoints})`);
  assert(w.maxWisps < 128 && getWakeNearFade(0.5) === 0 && getWakeNearFade(5) === 1, '잔상 김은 풀 일부만 쓰고 카메라 앞에서는 사라짐');

  // (3) 소리: 새로 녹이는 양에 따라 음량·음높이가 함께 오른다
  const s0 = getRollSoundMix(4, 0.6, 0.5, 0);
  const s1 = getRollSoundMix(4, 0.6, 0.5, 4);
  const s2 = getRollSoundMix(4, 0.6, 0.5, 14);
  const up = (k) => s0[k] < s1[k] && s1[k] < s2[k];
  assert(['sizzleVol', 'sizzleHz', 'crackleVol', 'crackleRate', 'squashVol', 'squashHz'].every(up) && s0.crackleVol === 0 && getSizzleIntensity(1e6) <= 1, '지글거림·젖은 눈 눌림: 녹이는 양에 비례해 음량·음높이 상승, 맨땅에서는 잦아듦');

  // (4) 무게 버티기: 가벼우면 0, 한계에서 1, 힘을 강화하면 같은 공이 다시 가벼워진다
  const lim = getMaxBallRadius(0);
  let mono = true;
  for (let r = R_MIN; r < lim - 0.02; r += 0.02) if (getRollStrain(r + 0.02, 0) < getRollStrain(r, 0)) mono = false;
  assert(mono && getRollStrain(R_MIN, 0) === 0 && getRollStrain(lim, 0) === 1 && getRollStrain(lim * 0.9, 3) < getRollStrain(lim * 0.9, 0) && getRollEffort(1, false) < getRollEffort(1, true), '무게 버티기 0~1: 한계 크기에서 최대, 밀기 강화 시 감소');
  const look = getHoldLean(1.2, 0, 1);
  assert(look.pitchRad > 0 && look.dropM > 0 && getHoldLean(1.2, -0.7, 1).pitchRad === 0, '한계 무게에서 몸을 숙이되 이미 내려다보면 시선은 유지');

  // (5) 바위 덜컹거림: 속도 비례, 멈추면 0, 큰 공은 느리고 굵게
  let peak = 0;
  for (let ph = 0; ph < 400; ph += 0.05) {
    const v = getRockRumbleWave(ph);
    const q = getStrainTremor(ph, 1);
    peak = Math.max(peak, Math.abs(v.bump), Math.abs(v.tilt), Math.abs(q.x), Math.abs(q.y));
  }
  assert(peak <= 1 && getRockRumbleScale(0, 1) === 0 && getRockRumbleScale(4, 0.5) > getRockRumbleScale(2, 0.5) && getRockRumbleHz(3, 1) < getRockRumbleHz(3, 0.3) && getRockRumbleHz(50, 0.3) === BALANCE.rollFeel.rumbleMaxHz, '바위 덜컹거림: 이동 거리·속도 비례, 저주파 상한');

  const ctl = new GameSimulation().playerCtrl;
  const cam = { position: { set() {} }, rotation: {}, updateProjectionMatrix() {} };
  ctl.input.forward = true;
  let sway = 0;
  for (let f = 0; f < 120; f++) { ctl.syncCamera(cam, 1 / 60, null, lim * 0.98, 0.3, getRollStrain(lim * 0.98, 0)); sway = Math.max(sway, Math.abs(ctl.rollKick)); }
  const heavyPitch = ctl.holdLeanPitch;
  for (let f = 0; f < 240; f++) ctl.syncCamera(cam, 1 / 60, null, 0, 0, 0);
  assert(heavyPitch > 0.03 && sway > 0.005 && sway < 0.03 && ctl.rollFeel.effort < 1e-3 && Math.abs(ctl.rollKick) < 1e-3 && ctl.holdLeanPitch < 1e-3, `한계 무게: 카메라 숙임 ${heavyPitch.toFixed(3)} · 좌우 쏠림 ${sway.toFixed(3)}, 놓으면 원위치`);

  // (6) 작은 구체 시야: 작을수록 앞·위, 커지는 동안 공이 몸 쪽으로 되돌아오지 않는다
  const small = getRollContact(0.13);
  const large = getRollContact(1.0);
  let forward = true;
  for (let r = 0.11; r < 1.2; r += 0.01) if (getBallHoldDistance(r + 0.01) <= getBallHoldDistance(r)) forward = false;
  assert(getSmallBallClearance(0.11) === 1 && getSmallBallClearance(0.2) === 1 && getSmallBallClearance(R_MIN) > 0.9 && getSmallBallClearance(1) === 0 && small.up > large.up && small.toCam < large.toCam && forward, '작은 구체: 손은 꼭대기 쪽을 짚고 공은 조금 더 앞에, 크기에 따라 매끄럽게 이어짐');
}

// ── v71: 강화소 구매 버튼은 누르는 동안 새로 만들어지지 않는다 ───────────────
section('v71. Station Panel Click');
{
  const { PlayerStationUI } = await import('../src/ui/playerStationUi.js?v=78');
  const makeEl = () => {
    const on = {};
    let html = '';
    return {
      on, writes: 0, style: {}, textContent: '',
      get innerHTML() { return html; },
      set innerHTML(v) { html = v; this.writes++; },
      addEventListener(type, fn) { on[type] = fn; },
      querySelectorAll: () => [],
    };
  };
  const els = {};
  const saved = { document: globalThis.document, window: globalThis.window };
  const winOn = {};
  globalThis.document = { getElementById: (id) => (els[id] ||= makeEl()), pointerLockElement: null };
  globalThis.window = { addEventListener: (type, fn) => { winOn[type] = fn; } };
  try {
    const s = new GameSimulation();
    s.state.resources.steamPower = 1000;
    s.state.resources.scrap = 0;
    s.state.player.x = OUTPOST.survivor.x;
    s.state.player.z = OUTPOST.survivor.z + OUTPOST.survivor.d * 0.5 + 1;
    const shop = new PlayerStationUI(s);
    shop.open();
    const grid = els['player-station-body'];
    const first = grid.writes;
    for (let f = 0; f < 120; f++) { s.state.resources.steamPower += 0.01; shop.render(); }
    assert(first === 1 && grid.writes === 1, '강화소를 열어 둔 120프레임 동안 카드 버튼이 그대로 유지됨');

    const def = UPGRADE_DEFS.find((u) => u.tab === shop.activeTab && getUpgradeCurrency(u, 0) === 'scrap' && isUpgradePrereqMet(u, s.state.upgrades));
    grid.on.pointerdown({});
    s.state.resources.scrap = 500; // 누르는 사이 고철이 늘어 카드 내용이 바뀌는 경우
    shop.render();
    const during = grid.writes;
    const btn = { disabled: false, dataset: { upgradeId: def.id } };
    grid.on.click({ target: { closest: () => btn } });
    assert(during === 1 && s.state.upgrades[def.id] === 1 && grid.writes === 2, `누르는 동안에는 카드 교체를 미루고, 클릭하면 구매 후 갱신 (${def.name})`);
  } finally {
    globalThis.document = saved.document;
    globalThis.window = saved.window;
  }
}

// ── v72: 잔설 열전도 · 파편 잔설 유도 · 해빙 지면 ────────────────────────────
section('v72. Edge Melt Conduction & Shatter Seeking');
{
  const b = await import('../src/data/balance.js?v=78');
  const lv = [1, 2, 3, 4, 5];
  const rising = (fn) => lv.every((l) => l === 1 || fn(l) > fn(l - 1));
  assert(
    !(1 >= b.getEdgeMeltNeighborRatio(0)) && approx(b.getEdgeMeltNeighborRatio(1), 0.75) && approx(b.getEdgeMeltNeighborRatio(5), 0.5) &&
    approx(b.getEdgeMeltMaxDepth(1), 0.45) && approx(b.getEdgeMeltMaxDepth(5), 1.35) && b.getEdgeMeltRate(0) === 0 && rising(b.getEdgeMeltRate),
    '열전도 수식: 이웃 6/8 -> 4/8, 두께 0.45 -> 1.35m, 속도는 레벨마다 증가'
  );
  assert(
    b.getShatterSeekRatio(0) === 0 && approx(b.getShatterSeekRatio(1), 0.35) && approx(b.getShatterSeekRatio(5), 0.85) && rising(b.getShatterSeekRatio) &&
    approx(b.getShatterSeekScanRadius(2, 10), 12.4) && approx(b.getShatterSeekMeltBonus(5), 1.4) &&
    b.getShatterSeekSampleCount(1) === 24 && b.getShatterSeekSampleCount(5) === 36,
    '파편 유도 수식: 35% -> 85%, 탐색 반경, 해빙 보너스, 표본 24 -> 36'
  );

  // (1) 고립 잔설: 미구매면 그대로, 구매하면 저절로 녹고 레벨이 오를수록 빠르다
  const makeIsland = (level) => {
    const s = new GameSimulation();
    s.state.player.x = 30; s.state.player.z = 30;
    s.state.upgrades.edgeMeltConduction = level;
    s.snowGrid.clearRadius(30, 36, 6);
    s.snowGrid.setDepthAt(30, 36, 0.4);
    s._syncSnowStats();
    return s;
  };
  const secToMelt = (level) => {
    const s = makeIsland(level);
    const area0 = s.state.world.meltedAreaM2;
    const water0 = s.state.resources.portableWater;
    let sec = 0;
    while (s.snowGrid.depthAt(30, 36) > 0 && sec < 12) { s._updateEdgeMelt(1 / 60); sec += 1 / 60; }
    s._syncSnowStats();
    return { sec, depth: s.snowGrid.depthAt(30, 36), area: s.state.world.meltedAreaM2 - area0, water: s.state.resources.portableWater - water0, events: s.consumeEvents() };
  };
  const off = secToMelt(0);
  const on = lv.map(secToMelt);
  assert(approx(off.depth, 0.4) && off.area === 0 && off.water === 0, '열전도 미구매: 고립 잔설이 그대로 남음');
  assert(
    on.every((r) => r.depth === 0 && r.area > 0.2 && r.water > 0) && on.every((r, i) => i === 0 || r.sec < on[i - 1].sec),
    `열전도 구매: 고립 잔설이 녹아 m²·융해수 증가, 레벨마다 빨라짐 (${on.map((r) => r.sec.toFixed(1)).join(' > ')}초)`
  );

  // (2) 넓은 눈밭의 직선 경계는 최고 레벨에서도 저절로 번져 녹지 않는다
  const line = new GameSimulation();
  line.state.player.x = 30; line.state.player.z = 64;
  line.state.upgrades.edgeMeltConduction = 5;
  for (let x = -20; x <= 80; x++) for (let z = 54; z < 64; z++) line.snowGrid.setDepthAt(x, z, 0);
  const lineArea = line.snowGrid.meltedAreaM2;
  let maxCells = 0;
  const conduct = line.snowGrid.conductChunk.bind(line.snowGrid);
  let frameCells = 0;
  line.snowGrid.conductChunk = (c, from, count, ...rest) => { frameCells += count; return conduct(c, from, count, ...rest); };
  for (let f = 0; f < 1200; f++) { frameCells = 0; line._updateEdgeMelt(1 / 60); maxCells = Math.max(maxCells, frameCells); }
  assert(approx(line.snowGrid.meltedAreaM2, lineArea), 'Lv5에서도 눈밭의 직선 경계는 20초 동안 그대로');
  assert(maxCells > 0 && maxCells <= BALANCE.edgeMelt.cellsPerFrame, `프레임당 검사 셀 수 상한 준수 (${maxCells} / ${BALANCE.edgeMelt.cellsPerFrame})`);

  // (3) 열전도로 고철 더미 둘레 눈이 녹아도 흙무덤이 드러난다
  const fe = new GameSimulation();
  const mound = fe.scrapMounds.mounds[0];
  fe.state.player.x = mound.x; fe.state.player.z = mound.z - 5;
  fe.state.upgrades.edgeMeltConduction = 5;
  const mix0 = Math.round(mound.x);
  const miz0 = Math.round(mound.z);
  for (let z = miz0 - 5; z <= miz0 + 5; z++) {
    for (let x = mix0 - 5; x <= mix0 + 5; x++) fe.snowGrid.setDepthAt(x, z, (x + z) % 2 === 0 ? fe.snowGrid.initialAt(x, z) * 0.7 : 0);
  }
  const hidden = fe.snowGrid.getLocalThawRatio(mound.x, mound.z, BALANCE.scrapMounds.sampleRadiusM) < BALANCE.scrapMounds.exposeMeltRatio;
  for (let f = 0; f < 600 && mound.state !== MOUND_STATES.EXPOSED; f++) fe.update(1 / 60, {});
  assert(hidden && mound.state === MOUND_STATES.EXPOSED, '열전도 해빙으로 동결 고철 더미 EXPOSED 전환');

  // (4) 파편 유도: 겨눈 파편이 실제 잔설로 날아가 녹인다
  const shatterAt = (level) => {
    const s = new GameSimulation();
    s.state.player.x = 30; s.state.player.z = 26;
    s.state.upgrades.shatterSeeking = level;
    s.snowGrid.clearRadius(30, 30, 14);
    const spots = [[33, 30], [30, 34], [27, 31], [27, 27], [32, 27]]; // v78: 줄어든 기본 파쇄 범위 안
    for (const [x, z] of spots) s.snowGrid.setDepthAt(x, z, 0.5);
    const ball = s.snowballPool.acquire({ x: 30, y: s.getSnowSurfaceY(30, 30) + 1, z: 30, radius: getMaxBallRadius(0), heat: 100, state: SNOWBALL_STATES.FREE_ROLLING }, 0);
    s._refreshMaxed(ball);
    s._shatterSnowball(ball, 0, 1);
    const total = s.shatterFragments.length;
    const seekers = s.shatterFragments.filter((f) => f.seekTarget);
    const aimed = seekers.every((f) => {
      const onSnow = s.snowGrid.getDepthAtWorld(f.seekTarget.x, f.seekTarget.z) > BALANCE.shatterSeek.minDepthM;
      const dx = f.seekTarget.x - f.position.x;
      const dz = f.seekTarget.z - f.position.z;
      return onSnow && (dx * f.velocity.x + dz * f.velocity.z) / (Math.hypot(dx, dz) * Math.hypot(f.velocity.x, f.velocity.z)) > 0.999;
    });
    let hits = 0;
    const landed = new Set();
    for (let f = 0; f < 240; f++) {
      s._updateShatterFragments(1 / 60);
      for (const k of seekers) {
        if (k.landings < 1 || landed.has(k)) continue;
        landed.add(k);
        if (Math.hypot(k.position.x - k.seekTarget.x, k.position.z - k.seekTarget.z) < k.meltRadius) hits++;
      }
    }
    return { total, seekers: seekers.length, aimed, hits, left: spots.filter(([x, z]) => s.snowGrid.depthAt(x, z) > 0.03).length };
  };
  const s0 = shatterAt(0);
  const s5 = shatterAt(5);
  assert(s0.seekers === 0, '파편 유도 미구매: 기존 360° 산개 유지');
  assert(
    s5.seekers === Math.min(s5.total, Math.round(s5.total * b.getShatterSeekRatio(5))) && s5.aimed && s5.seekers < s5.total,
    `Lv5: 파편 ${s5.seekers}/${s5.total}개가 실제 잔설을 겨눔, 나머지는 산개`
  );
  assert(s5.hits === s5.seekers, `유도 파편이 전부 겨눈 잔설의 해빙 반경 안에 착탄 (명중 ${s5.hits}/${s5.seekers})`);
  // 탐색 위치는 매번 무작위라 한 번의 결과로 판정하지 않고 여러 번 쏴 평균으로 비교한다
  const meanLeft = (level) => Array.from({ length: 12 }, () => shatterAt(level).left).reduce((a, n) => a + n, 0) / 12;
  const left0 = meanLeft(0);
  const left5 = meanLeft(5);
  assert(left5 < 1.2 && left5 < left0 * 0.5, `잔설 5곳 중 남는 곳 평균: 미구매 ${left0.toFixed(1)} -> Lv5 ${left5.toFixed(1)}`);

  // (5) 얇은 눈섬에는 눈둑이 없고, 흙 전환 구간은 이전(폭 0.16)보다 넓다
  assert(
    getTerrainSurfaceOffset(0.12, 0.2).rimLip === 0 && getTerrainSurfaceOffset(0.7, 1.0).rimLip > 0 && BALANCE.snowVisual.rimLipMaxM < 0.055 &&
    ['slush', 'wetSoil', 'thawed'].every((k) => { const z = b.getThawBlendBand(k); return z.to - z.from > 0.2 && z.from > 0 && z.to < 1; }),
    '얇은 잔설 눈둑 제거 & 눈-흙 전환 구간 확대'
  );
}

// ── 20. v73 융해수 탱크 · 보일러 · 동결 부품 해동 · 구역 카운터 · 온도계 ─────
section('20. v73 Meltwater Tank, Boiler, Frozen Parts, Zone Counter & Thermometer');
{
  const W = BALANCE.water;
  const toHearth = (s) => { s.state.player.x = WORLD.hearthPos.x; s.state.player.z = WORLD.hearthPos.z + 3; s.state.player.yaw = Math.PI; };
  const toFurnace = (s) => { s.state.player.x = OUTPOST.furnace.x; s.state.player.z = OUTPOST.furnace.z + 2; s.state.player.yaw = Math.PI; };

  // (1) 탱크: 녹인 만큼 차고, 상한에서 멈추며, 동력은 바로 오르지 않는다
  const t = new GameSimulation();
  const gain = t._collectMeltwater(40, 10, 10);
  assert(approx(gain, getMeltwaterGain(40, getWaterYieldFactor(1, 0, 1)), 1e-9) && approx(t.state.resources.portableWater, gain, 1e-9) && t.state.resources.steamPower === 0, `눈 40 m² 해빙: 융해수 +${gain.toFixed(1)} L, 증기 동력 0`);
  t.consumeEvents();
  for (let i = 0; i < 20; i++) t._collectMeltwater(40, 10, 10);
  const fullEvs = t.consumeEvents();
  const cap0 = getPortableTankCapacity(0);
  const limit0 = cap0 * W.overpressureRatio;
  const collected = gain * 21;
  assert(approx(t.state.resources.portableWater, limit0, 1e-6) && approx(t.state.resources.portableWater + t.state.resources.waterReserve, collected, 1e-6), `탱크는 ${limit0.toFixed(1)} L(130%)까지, 이미 날아가던 물은 버리지 않고 예비로 보관 (유실 0 L)`);
  assert(!fullEvs.some((e) => e.type === 'tank_overflow'), '넘쳐 사라지는 물 없음');
  assert([0, 1, 2, 5].every((l) => getPortableTankCapacity(l) === Math.round(W.baseTankCapacityL * Math.pow(W.tankGrowthRate, l))) && W.tankGrowthRate >= 1.22 && W.tankGrowthRate <= 1.26, `탱크 용량 원본 수식 (${[0, 1, 2].map(getPortableTankCapacity).join(' -> ')} L)`);

  // (2) 보일러 배출
  t.state.player.x = 30; t.state.player.z = 30;
  assert(t.drainTankToBoiler().reason === 'too_far' && approx(t.state.resources.portableWater, limit0, 1e-6), '화로에서 멀면 배출 불가');
  toHearth(t);
  t.state.upgrades.boilerEfficiency = 2;
  const drained = t.performInteract();
  const expSteam = Math.round(collected * BALANCE.boiler.baseConversionRate * (1 + 0.15 * 2));
  assert(drained.action === 'drain_tank' && t.state.resources.portableWater === 0 && t.state.resources.waterReserve === 0 && t.state.resources.steamPower === expSteam && getBoilerConversion(collected, 2) === expSteam, `화로 [E] 배출: ${collected.toFixed(1)} L -> +${expSteam} ⚡, 탱크 0`);
  assert(t.consumeEvents().some((e) => e.type === 'boiler_drained' && e.steam === expSteam), '보일러 정산 이벤트 발행');

  // (3) 동결 부품: 1개 휴대 -> 초과분 바닥 -> 해동로 1칸 -> 자동 완료
  const f = new GameSimulation();
  const digOut = (m) => {
    f.snowGrid.meltCircle(m.x, m.z, 3, 10);
    for (let i = 0; i < 6; i++) f.update(0.1, {});
    const p = f.state.player;
    p.x = m.x; p.z = m.z - 2.2; p.yaw = 0; p.pitch = -0.45;
    for (let h = 0; h < 8 && m.state === MOUND_STATES.EXPOSED; h++) f.scrapMounds.hitMound(m.id, f);
  };
  const [ma, mb] = f.scrapMounds.mounds;
  digOut(ma);
  assert(f.state.carriedFrozenChunks.length === 1 && f.state.carriedFrozenChunks[0].tierId === ma.tierId && f.state.resources.scrap === 0, `발굴하면 얼음 덩어리 1개 휴대 (${ma.tierId})`);
  digOut(mb);
  assert(getHandCarryLimit(0) === 1 && f.state.carriedFrozenChunks.length === 1 && f.state.droppedChunks.length === 1, '손이 꽉 차면 바닥에 드롭');
  assert(f.pickUpDroppedChunk() === null, '손이 찬 동안에는 줍지 못함');

  toFurnace(f);
  f.state.resources.portableWater = 0;
  const load = f.performInteract();
  const total = getThawDurationSec(ma.tierIndex, 0, getThawTemperatureBonus(f.getValleyTemperature()));
  assert(load.action === 'load_furnace' && f.state.furnaceState.status === 'THAWING' && approx(f.state.furnaceState.totalSec, total) && f.state.carriedFrozenChunks.length === 0, `화로 [E] 투입 -> THAWING (${total.toFixed(1)}초)`);

  const drop = f.state.droppedChunks[0];
  f.state.player.x = drop.x; f.state.player.z = drop.z - 0.8; f.state.player.yaw = 0;
  assert(f.pickUpDroppedChunk()?.tierId === mb.tierId && f.state.droppedChunks.length === 0, '빈손으로 떨어진 덩어리 줍기');
  toFurnace(f);
  assert(f.loadFurnace().reason === 'busy' && f.state.carriedFrozenChunks.length === 1, '해동 중에는 두 번째 투입 차단 (덩어리 유지)');

  const saved = JSON.parse(JSON.stringify(f.state.furnaceState));
  for (let s = 0; s < total - 0.5; s += 0.1) f._updateFurnace(0.1);
  assert(f.state.furnaceState.status === 'THAWING' && f.state.resources.scrap === 0 && saved.status === 'THAWING', '완료 전에는 보상 없음');
  for (let i = 0; i < 10; i++) f._updateFurnace(0.1);
  const tierA = FROZEN_TIERS.find((x) => x.id === ma.tierId);
  assert(
    f.state.furnaceState.status === 'IDLE' && f.state.resources.scrap === getScrapReward(tierA.tierIndex, tierA.zone, 0) && f.state.resources.parts[tierA.partId] === getThawedPartCount(0),
    `시간이 지나면 자동 완료: 고철 +${f.state.resources.scrap}, ${tierA.partId} +${f.state.resources.parts[tierA.partId]}`
  );
  assert(f.loadFurnace().loaded, '완료 뒤에는 다음 덩어리 투입 가능');

  // (4) 구역 카운터와 온도계
  const z = new GameSimulation();
  z.update(1 / 60, {});
  const p0 = z.getZoneProgress(1);
  const t0 = z.getValleyTemperature();
  z.snowGrid.meltCircle(30, 0, 9, 10);
  z.snowGrid.meltCircle(140, 0, 5, 10);
  z.update(1 / 60, {});
  const p1 = z.getZoneProgress(1);
  assert(p0.goal === 8000 && p1.melted > p0.melted + 200 && approx(p1.remaining, p1.goal - p1.melted, 1e-6) && z.getZoneProgress(2).melted > 50, `구역별 해빙 집계 (1구역 ${p1.melted.toFixed(0)} / ${p1.goal} m², 2구역 ${z.getZoneProgress(2).melted.toFixed(0)} m²)`);
  assert(approx(z.state.world.zoneMeltedM2.reduce((a, b2) => a + b2, 0), z.state.world.meltedAreaM2, 1), '구역 합계 = 전체 해빙 면적');
  const t1 = z.getValleyTemperature();
  assert(getValleyTemperatureC(0, 0) === -45 && t1 > t0 && getValleyTemperatureC(5000, 3) > getValleyTemperatureC(5000, 0) && getThermometerFill(t1) > getThermometerFill(t0), `온도계 -45.0°C에서 상승 (${t0.toFixed(2)} -> ${t1.toFixed(2)}°C)`);
  assert(getZoneMeltProgress(1, 8000).done && getZoneMeltProgress(1, 9000).remaining === 0, '구역 목표 달성 판정');
  z.snowGrid.meltCircle(0, 0, 55, 10);
  z.update(1 / 60, {});
  z.update(1 / 60, {});
  assert(z.consumeEvents().filter((e) => e.type === 'zone_goal_reached' && e.zone === 1).length === 1, '1구역 목표 달성 이벤트 한 번');

  // (5) 저장 왕복과 옛 세이브 변환
  // 브라우저 저장소 대신 쓰는 임시 저장소
  const box = new Map();
  const prevStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, String(v)), removeItem: (k) => box.delete(k) } });
  f.saveToStorage();
  const [saveKey, save] = [...box][0];
  const back = new GameSimulation();
  assert(back.loadFromStorage() && back.state.furnaceState.status === 'THAWING' && back.state.resources.scrap === f.state.resources.scrap && back.state.resources.parts[tierA.partId] === f.state.resources.parts[tierA.partId], '새 세이브 왕복 (해동 중 상태·고철·부품 유지)');
  const old = JSON.parse(save);
  old.v = 4;
  old.state.resources = { cash: 5000, fossils: 80, crystals: 12 };
  delete old.state.furnaceState; delete old.state.carriedFrozenChunks; delete old.state.droppedChunks;
  old.state.upgrades = { ...old.state.upgrades, payoutMagnet: 2, fossilRadar: 1, lavaCoreHeat: 3 };
  delete old.state.upgrades.coreHeat; // 옛 세이브에는 새 이름이 없다
  old.excavatedMoundIds = ['fossil_z1_0'];
  const mig = new GameSimulation();
  box.set(saveKey, JSON.stringify(old));
  const okMig = mig.loadFromStorage();
  if (prevStorage) Object.defineProperty(globalThis, 'localStorage', prevStorage); else delete globalThis.localStorage;
  mig.update(1 / 60, {});
  const r = mig.state.resources;
  const radarRefund = getUpgradeCostById('scrapRadar', 0); // 숨긴 탐지 강화는 고철로 돌려준다
  assert(
    okMig && r.steamPower === convertLegacyCash(5000) && r.scrap === convertLegacyDigResource(80) + radarRefund && r.portableWater === 0 && r.cash === undefined && r.fossils === undefined &&
    mig.state.carriedFrozenChunks.length === 0 && mig.state.furnaceState.status === 'IDLE' && mig.state.upgrades.boilerEfficiency === 2 && mig.state.upgrades.scrapRadar === 0 && mig.state.upgrades.coreHeat === 3 &&
    mig.scrapMounds.mounds.find((m) => m.id === 'scrap_z1_0').state === MOUND_STATES.EXCAVATED,
    `옛 세이브(현금 5000·화석 80) -> ⚡ ${r.steamPower} · ⚙️ ${r.scrap}, 나머지는 빈 상태`
  );

  // (6) 화면 연결: HUD 자리와 옛 명칭 잔재
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert(['zone-bar-fill', 'valley-thermometer', 'thermo-fill', 'parts-hud', 'tank-gauge', 'tank-fill', 'chunk-chip', 'furnace-chip'].every((id) => html.includes(`id="${id}"`)), 'HUD 요소 모두 존재');
  const uiText = ['index.html', 'style.css', 'src/ui/topHud.js', 'src/ui/stationPanel.js', 'src/ui/playerStationUi.js', 'src/ui/machineStationUi.js', 'src/ui/menu.js'].map((x) => fs.readFileSync(path.join(ROOT, x), 'utf8')).join('');
  assert(!/화석|현금|수당|🦴|fossil|\bcash\b|crystal/i.test(uiText), '화면 파일에 현금·화석·결정 잔재 0건');
}

// ── 21. v74 Outpost 01: 거점 충돌 · 1슬롯 해동로 · 자재 랙 · 블랙박스 ─────────
section('21. v74 Outpost 01 Colliders, Single-Slot Furnace, Material Rack & Blackbox Logs');
{
  // (1) 충돌과 스폰
  const ids = new Set(getLandmarkColliders().map((c) => c.id));
  const need = ['hatch', 'hopper', 'pipe', 'furnace', 'rack', 'survivor', 'workshop', 'crane', 'radio', 'wall_left', 'wall_right'];
  assert(need.every((k) => ids.has(`outpost01_${k}`)) && !ids.has('cabin') && !ids.has('woodshed') && !WORLD.cabinPos, `거점 구조물 ${need.length}종 충돌 등록, 산장·창고 제거`);
  const sp = new GameSimulation().state.player;
  assert(
    !findBlockingLandmark(sp.x, sp.z, PLAYER.radius + 0.5) && sp.z < OUTPOST.hatch.z - OUTPOST.hatch.d * 0.5 && OUTPOST.hatch.z - sp.z < 5 && Math.cos(sp.yaw) < -0.99,
    '스폰은 벙커 해치 앞 빈자리이고 보일러와 격납고를 정면으로 본다'
  );
  const solid = ['hatch', 'furnace', 'rack', 'survivor', 'workshop', 'radio'].filter((k) => {
    const w = new GameSimulation();
    const s = OUTPOST[k];
    const pl = w.state.player;
    const dir = k === 'hatch' ? -1 : 1;
    pl.x = s.x; pl.z = s.z + dir * (s.d * 0.5 + 1.2);
    pl.yaw = dir > 0 ? Math.PI : 0;
    const bl = w.snowballPool.acquire({ x: s.x, y: w.getSnowSurfaceY(pl.x, pl.z) + 0.6, z: s.z + dir * (s.d * 0.5 + 2.4), vx: 0, vy: 0, vz: -dir * 12, radius: 0.6, heat: 60, state: SNOWBALL_STATES.FREE_ROLLING });
    let ok = true;
    for (let i = 0; i < 90; i++) {
      w.update(1 / 60, { forward: true });
      if ((pl.z - s.z) * dir < s.d * 0.5 || (bl.active && Math.abs(bl.position.x - s.x) < s.w * 0.5 && (bl.position.z - s.z) * dir < s.d * 0.5)) ok = false;
    }
    return ok;
  });
  assert(solid.length === 6, `플레이어와 눈덩이가 거점 벽면을 뚫지 못함 (${solid.join(', ')})`);
  const em = new GameSimulation();
  let sunk = 0;
  let landed = 0;
  const slotCount = BALANCE.snowball.maxActiveBallsCap;
  for (let i = 0; i < slotCount; i++) {
    const b0 = em._dispenseBall(i);
    for (let k = 0; k < 120 && b0.state === SNOWBALL_STATES.CORE_THROWN; k++) em._updateSnowballs(1 / 60);
    landed++;
    if (findBlockingLandmark(b0.position.x, b0.position.z, 0.2)) sunk++;
    b0.deactivate?.();
    em.snowballPool.clear();
  }
  assert(landed === slotCount && sunk === 0, `열탄이 구조물 속으로 떨어지지 않음 (받침 ${slotCount}곳)`);
  assert(SCRAP_LAYOUT.every((m) => !isOnOutpostFloor(m.x, m.z)), '고철 더미가 거점 바닥에 겹치지 않음');

  // (2) 해동로 1슬롯과 자재 랙
  const g = new GameSimulation();
  const tier = FROZEN_TIERS[1];
  const mk = (id) => ({ id, tierId: tier.id, tierIndex: tier.tierIndex, zone: tier.zone });
  const aim = (s) => { const pl = g.state.player; pl.x = s.x; pl.z = s.z + 1.9; pl.yaw = Math.PI; pl.pitch = -0.1; g.snowballPool.clear(); g._updateTargetPrompt(); };
  assert(
    [0, 1, 2, 3, 4, 5].every((i) => getThawDurationSec(i) >= 8 - 1e-9 && getThawDurationSec(i) <= 15.1) && getThawDurationSec(2, 3) < getThawDurationSec(2) && getThawDurationSec(2, 0, 1.2) < getThawDurationSec(2),
    `해동 시간 원본 수식: ${[0, 5].map((i) => getThawDurationSec(i).toFixed(1)).join(' ~ ')}초, 강화·기온이 줄여 준다`
  );
  g.state.carriedFrozenChunks.push(mk('a'), mk('b'));
  aim(OUTPOST.furnace);
  const rack0 = getRackDisplayCounts(g.state.resources);
  assert(g.performInteract().action === 'load_furnace' && g.state.furnaceState.status === 'THAWING', '해동로 [E] 투입 -> THAWING');
  g.consumeEvents();
  const again = g.performInteract();
  const busyEv = g.consumeEvents().find((e) => e.type === 'furnace_busy');
  assert(again.action === 'furnace_busy' && !again.loaded && g.state.carriedFrozenChunks.length === 1 && approx(busyEv?.remainingSec, g.state.furnaceState.remainingSec), '해동 중 추가 투입 차단 + 남은 시간 안내');
  aim(OUTPOST.furnace);
  assert(/해동 진행 중 \(남은 시간 \d+\.\d초\)/.test(g.state.player.targetInfo.prompt), g.state.player.targetInfo.prompt);
  const half = getIceShellState(0.5);
  assert(getIceShellState(1).scale === 1 && half.scale < 1 && half.opacity < getIceShellState(1).opacity && getIceShellState(0).opacity === 0, '남은 시간에 따라 얼음 껍질이 작아지고 투명해짐');
  for (let i = 0; i < 160; i++) g._updateFurnace(0.1);
  const rack1 = getRackDisplayCounts(g.state.resources);
  assert(
    g.state.furnaceState.status === 'IDLE' && g.state.resources.scrap > 0 && g.state.resources.parts[tier.partId] === 1 && rack1.scrap > rack0.scrap && rack1[tier.partId] === rack0[tier.partId] + 1,
    `완료 뒤 IDLE, 고철 +${g.state.resources.scrap} · 부품 +1, 랙 표시 ${rack0.scrap} -> ${rack1.scrap}`
  );
  assert(g.performInteract().action === 'load_furnace', '비워진 해동로에 바로 다음 덩어리 투입');
  const full = getRackDisplayCounts({ scrap: 1e6, parts: Object.fromEntries(PART_DEFS.map((d) => [d.id, 1e6])) });
  assert(full.scrap === BALANCE.rackDisplay.scrap.cap && PART_DEFS.every((d) => full[d.id] === BALANCE.rackDisplay.part.cap), '랙 표시 수 상한');
  aim(OUTPOST.rack);
  const nearRack = g.isNearRack();
  g.state.player.x += 6;
  assert(nearRack && !g.isNearRack(), '랙 3.5m 안에서만 요약 표시');
  g.state.furnaceState = { status: 'IDLE', chunk: null, remainingSec: 0, totalSec: 0 };
  const prompts = ['survivor', 'workshop', 'radio'].map((k) => { aim(OUTPOST[k]); return g.state.player.targetInfo?.prompt || ''; });
  assert(prompts[0] === '[E] 생존자 정비대 (주인공 강화)' && prompts[1] === '[E] 기계 공학대 (Ch.1 장비 제작·강화)' && prompts[2].startsWith('[E] 라디오 블랙박스'), `작업대 안내: ${prompts.join(' / ')}`);
  aim(OUTPOST.workshop);
  g.consumeEvents();
  assert(g.performInteract().station === 'workshop' && g.consumeEvents().some((e) => e.type === 'station_opened' && e.station === 'workshop'), '작업대 [E]가 강화 화면 열기 이벤트를 보냄');

  // (3) 블랙박스
  const r = new GameSimulation();
  const unlockedIds = () => r.consumeEvents().filter((e) => e.type === 'blackbox_unlocked').map((e) => e.id);
  const run = (sec) => { for (let i = 0; i < sec * 10; i++) r.update(0.1, {}); };
  run(2.5);
  const early = unlockedIds();
  run(1);
  assert(early.length === 0 && unlockedIds().join() === 'log_01_wake', '시작 3초 뒤 첫 기록');
  const deposit = () => { r.state.resources.portableWater = 20; r.state.player.x = 0; r.state.player.z = 3; r.drainTankToBoiler(); run(0.2); };
  deposit();
  const first = unlockedIds();
  deposit();
  assert(first.join() === 'log_02_first_deposit' && unlockedIds().length === 0, '첫 배출 기록은 한 번만');
  const thawOne = () => { r.state.furnaceState = { status: 'THAWING', chunk: mk('r'), remainingSec: 0.05, totalSec: 9 }; run(0.3); };
  thawOne();
  const firstThaw = unlockedIds();
  thawOne();
  assert(firstThaw.join() === 'log_03_first_thaw' && unlockedIds().length === 0, '첫 해동 기록은 한 번만');
  r.state.upgrades.unlockThermalHammer = 1; run(0.2);
  r.state.stats.totalCrafted = 1; run(0.2);
  assert(unlockedIds().join() === 'log_04_hammer,log_05_first_machine', '망치 해금과 첫 기계 기록');
  assert(r.getBlackboxClue().direction?.startsWith('북'), `다음 단서 방향: ${r.getBlackboxClue().text} (${r.getBlackboxClue().direction})`);
  r.state.player.x = WORLD.bridgePos.x; r.state.player.z = WORLD.bridgePos.z + 5; run(0.2);
  assert(unlockedIds().join() === 'log_06_bridge_clue', '목교 근처에서 여섯째 기록');
  r.snowGrid.meltCircle(0, 0, 55, 10); run(0.3);
  assert(unlockedIds().join() === 'log_07_ch1_cleared' && r.state.blackboxLogs.length === BLACKBOX_LOGS.length, '1구역 8,000 m² 해빙 완료 기록, 7편 모두 해금');
  Object.assign(r.state.player, { x: OUTPOST.radio.x, z: OUTPOST.radio.z + OUTPOST.radio.d * 0.5 + 1, yaw: Math.PI, pitch: 0 });
  r.consumeEvents();
  const opened = r.performInteract();
  assert(opened?.station === 'radio' && r.consumeEvents().some((e) => e.type === 'station_opened' && e.station === 'radio'), '단말기 앞 [E]: 기록 보관함 화면이 열림');
  assert(BLACKBOX_LOGS.length === 7 && BLACKBOX_LOGS.every((l) => l.lines.length >= 2 && l.lines.length <= 3), '기록 7편, 편마다 2~3줄');

  // (4) 저장 왕복 · 블랙박스가 없던 v73 세이브 · 거점 자리에 있던 장치 환급
  const store = new Map();
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) } });
  const steam0 = r.state.resources.steamPower;
  r.saveToStorage();
  const [[key, plain]] = [...store];
  const withOld = JSON.parse(plain);
  withOld.contraptions = [{ type: 'split_gate', x: 4, z: -9, yaw: 0, paidCost: 77 }, { type: 'split_gate', x: 14, z: 14, yaw: 0, paidCost: 50 }];
  withOld.state.upgrades.unlockSplitGate = 2;
  const json = JSON.stringify(withOld);
  store.set(key, json);
  const back = new GameSimulation();
  const okBack = back.loadFromStorage();
  back.update(0.1, {});
  const replayed = back.consumeEvents().some((e) => e.type === 'blackbox_unlocked');
  const v73 = JSON.parse(json);
  delete v73.state.blackboxLogs;
  store.set(key, JSON.stringify(v73));
  const older = new GameSimulation();
  const okOld = older.loadFromStorage();
  older.update(0.1, {});
  const oldReplayed = older.consumeEvents().some((e) => e.type === 'blackbox_unlocked');
  if (prev) Object.defineProperty(globalThis, 'localStorage', prev); else delete globalThis.localStorage;
  assert(okBack && back.state.blackboxLogs.length === 7 && !replayed, '기록 저장 왕복, 불러온 뒤 다시 울리지 않음');
  assert(
    back.contraptions.items.length === 0 && back.state.upgrades.unlockSplitGate === 0 &&
    back.state.resources.steamPower === steam0 + 77 + 50 + getUpgradeCostById('unlockSplitGate', 1) &&
    back.state.resources.scrap === r.state.resources.scrap + getUpgradeCostById('unlockSplitGate', 0),
    'Ch.2로 미룬 장치와 해금 비용은 값을 돌려주고 치움'
  );
  assert(okOld && older.state.blackboxLogs.length >= 6 && !oldReplayed, '블랙박스가 없던 세이브는 지난 기록을 조용히 채움');

  const page = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert(page.includes('id="radio-log"') && page.includes('id="rack-tip"'), '라디오 자막 바와 자재 랙 요약 자리');
}

// ── 22. v75 거점 2분할 강화소 · Ch.1 소형 기계 1~3번 ─────────────────────────
section('22. v75 Two Stations, Heat Stake, Hand Sled & Clockwork Pinger');
{
  const b = await import('../src/data/balance.js?v=78');
  const { findBlockingLandmark } = await import('../src/data/worldColliders.js?v=78');
  const run = (s, sec, input = {}) => { for (let i = 0; i < Math.round(sec * 60); i++) s.update(1 / 60, input); };
  const standAt = (s, id) => {
    s.state.player.x = OUTPOST[id].x;
    s.state.player.z = OUTPOST[id].z + OUTPOST[id].d * 0.5 + 1;
  };
  const rich = () => {
    const s = new GameSimulation();
    s.state.resources.steamPower = 50_000;
    s.state.resources.scrap = 50_000;
    return s;
  };
  const chunk = (id) => ({ id, tierId: 'frozen_bolts', tierIndex: 0, zone: 1 });
  // 배출대 열탄이 녹이는 눈이 섞이지 않게 배출을 끈 시뮬레이션
  const quiet = () => Object.assign(new GameSimulation(), { _updateDispenser() {} });

  // (1) [Tab] 원격 강화 차단 · 작업대별 독립 구매
  const playerSrc = fs.readFileSync(path.join(ROOT, 'src/core/player.js'), 'utf8');
  const bootSrc = fs.readFileSync(path.join(ROOT, 'src/game.js'), 'utf8');
  const hudSrc = fs.readFileSync(path.join(ROOT, 'src/ui/topHud.js'), 'utf8');
  const tabBody = bootSrc.match(/onTab: \(\) => \{([\s\S]*?)\n    \},/)[1];
  assert(
    playerSrc.includes('handlers.onTab') && !playerSrc.includes('onToggleShop') && !/open\(|purchase/.test(tabBody) && tabBody.includes('showFieldSummary') &&
    hudSrc.includes('강화 및 제작은 거점 작업대 [E]에서 진행하세요'),
    '[Tab]은 강화 화면을 열지 않고 안내와 보유 자원 요약만 표시'
  );
  const st = rich();
  st.state.player.x = 30; st.state.player.z = 30;
  assert(
    st.purchaseAtStation('survivor', 'tankCapacity').reason === 'too_far' && st.purchaseAtStation('workshop', 'unlockHeatStake').reason === 'too_far' &&
    st.craftMachine('heat_stake').reason === 'too_far' && st.state.resources.scrap === 50_000,
    '필드에서는 강화도 제작도 거절됨'
  );
  standAt(st, 'survivor');
  assert(
    st.purchaseAtStation('survivor', 'tankCapacity').purchased && st.state.upgrades.tankCapacity === 1 &&
    st.purchaseAtStation('survivor', 'unlockHeatStake').reason === 'wrong_station' && st.purchaseAtStation('workshop', 'unlockHeatStake').reason === 'too_far',
    '생존자 정비대에서는 주인공 강화만 구매'
  );
  standAt(st, 'workshop');
  assert(st.purchaseAtStation('workshop', 'sprintBoots').reason === 'wrong_station' && st.purchaseAtStation('workshop', 'heatStake_radius').reason === 'prereq_not_met', '기계 공학대에서는 기계 것만, 설계도가 먼저');
  assert(st.craftMachine('heat_stake').reason === 'locked' && st.purchaseAtStation('workshop', 'unlockHeatStake').purchased, '설계도 해금');
  const s0 = st.state.resources.scrap;
  const crafts = Array.from({ length: 7 }, () => st.craftMachine('heat_stake'));
  const paid = crafts.slice(0, 6).reduce((n, c, i) => n + b.getMachineCraftCost('heat_stake', i), 0);
  assert(
    crafts.filter((c) => c.crafted).length === 6 && crafts[6].reason === 'maxed' && approx(s0 - st.state.resources.scrap, paid) && st.machines.getStock('heat_stake') === 6,
    `열기 말뚝 6대까지 제작, 값은 원본 수식 (합계 ${paid} ⚙️)`
  );
  assert(
    b.CH1_MACHINES.map((m) => m.id).join() === 'heat_stake,hand_sled,clockwork_pinger,scrap_sweeper,spring_kicker,relay_valve' &&
    st.craftMachine('scrap_sweeper').reason === 'locked' && !st.buildMode.selectSlot(4, st) && st.craftMachine('machine_4').reason === 'unavailable',
    '핫바 6칸이 모두 실제 기계, 설계도 전에는 잠김'
  );
  st.update(1 / 60, {});
  assert(st.state.blackboxLogs.includes('log_05_first_machine'), '첫 기계를 만들면 블랙박스 5편 해금');

  // 배치 · 회전 · 회수
  const sp = st.state.player;
  Object.assign(sp, { x: 30, z: 30, yaw: 0, pitch: -0.5 });
  assert(st.buildMode.selectSlot(1, st), '[1] 배치 모드 진입');
  const deg0 = st.buildMode.getYawDeg();
  st.buildMode.rotateStep(1, st);
  assert(st.buildMode.getYawDeg() === (deg0 + 15) % 360, '[E] +15° 회전');
  const put = st.buildMode.tryPlace(st);
  st.buildMode.cancel();
  run(st, 0.1);
  assert(put.placed && st.machines.getStock('heat_stake') === 5 && sp.targetInfo?.kind === 'machine', '설치하면 가방에서 하나 줄고, 조준하면 회수 안내');
  assert(st.buildMode.tryRecall(st).recalled && st.machines.getStock('heat_stake') === 6 && st.machines.items.length === 0, '[X]/[RMB] 회수하면 가방으로 돌아옴');

  // (2) 열기 말뚝: 해빙과 지열 바닥 이동속도
  const meltAfter = (up) => {
    const s = quiet();
    Object.assign(s.state.upgrades, up);
    s.machines.owned.heat_stake = 1;
    s.machines.place('heat_stake', 30, 30, 0);
    const before = s.snowGrid.meltedAreaM2;
    run(s, 12);
    return { s, ratio: s.snowGrid.getLocalThawRatio(30, 30, b.getHeatStakeRadius(up.heatStake_radius || 0)), area: s.snowGrid.meltedAreaM2 - before };
  };
  const base = meltAfter({});
  const fast = meltAfter({ heatStake_speed: 5 });
  const wide = meltAfter({ heatStake_radius: 5, heatStake_speed: 5 });
  assert(base.ratio > 0 && fast.ratio > base.ratio && wide.area > fast.area, `말뚝 둘레 해빙 12초: 기본 ${(base.ratio * 100).toFixed(0)}% · 고압 연소 ${(fast.ratio * 100).toFixed(0)}%, 범위 강화 ${fast.area.toFixed(0)} → ${wide.area.toFixed(0)} m²`);
  assert(base.s.state.resources.portableWater === 0, '말뚝이 녹인 눈은 탱크에 담기지 않음');
  const walkSpeed = (lv, warm) => {
    const s = new GameSimulation();
    s.state.upgrades.heatStake_warmGround = lv;
    if (warm) {
      s.machines.owned.heat_stake = 1;
      s.machines.place('heat_stake', 30, 30, 0).warmth = 1;
      if (lv < 1) s.machines.items[0].thawRatio = 1;
    }
    Object.assign(s.state.player, { x: 30, z: 28.2, yaw: 0, pitch: 0 });
    let top = 0;
    for (let i = 0; i < 30; i++) {
      s.update(1 / 60, { forward: true });
      top = Math.max(top, Math.hypot(s.state.player.vx, s.state.player.vz));
    }
    return top;
  };
  const v1 = walkSpeed(1, true);
  const v5 = walkSpeed(5, true);
  assert(
    approx(v1, b.getWalkSpeed(0) * b.getHeatStakeGroundSpeedMult(1), 0.02) && approx(v5, b.getWalkSpeed(0) * b.getHeatStakeGroundSpeedMult(5), 0.02) &&
    approx(b.getHeatStakeGroundSpeedMult(5), 1.7) && walkSpeed(5, false) < b.getWalkSpeed(0),
    `지열 바닥 이동속도: 눈밭 ${walkSpeed(5, false).toFixed(2)} → Lv1 ${v1.toFixed(2)} → Lv5 ${v5.toFixed(2)} m/s (눈 감속 무시)`
  );
  assert(walkSpeed(0, true) < b.getWalkSpeed(0), '지열 경화를 올리지 않으면 바닥이 데워지지 않음');
  const warmUp = meltAfter({ heatStake_speed: 5, heatStake_warmGround: 1 });
  run(warmUp.s, 20);
  assert(warmUp.s.machines.items[0].warmth === 1, '실제로 녹이고 나면 바닥이 데워짐');

  // (3) 화물 썰매: 적재 · 하차 · 해동로 투입 · 예열 스키드
  const sl = new GameSimulation();
  sl.machines.owned.hand_sled = 1;
  const sled = sl.machines.place('hand_sled', 30, 32, 0);
  const lp = sl.state.player;
  Object.assign(lp, { x: 30, z: 30.4, yaw: 0, pitch: -0.4 });
  for (const id of ['a', 'b', 'c']) {
    sl.state.carriedFrozenChunks = [chunk(id)];
    assert(sl.performInteract().action === 'load_sled', `[E] 썰매에 적재 (${sled.chunks.length}/3)`);
  }
  sl.state.carriedFrozenChunks = [chunk('d')];
  assert(sl.performInteract().action === 'grab_sled' && sl.machines.pullingId === sled.id && sled.chunks.length === 3, '짐칸이 차면 더 싣지 않고 손잡이를 잡음');
  assert(!sl.machines.recall(sled.id).recalled, '짐이 실린 썰매는 회수되지 않음');
  sl.performInteract();
  sl.state.carriedFrozenChunks = [];
  assert(sl.machines.pullingId === null && sl.performInteract().action === 'unload_sled' && sled.chunks.length === 2 && sl.state.carriedFrozenChunks[0].id === 'c', '손잡이를 놓고, 빈손으로 짐칸에서 [E] 하차');
  sl.state.droppedChunks = [{ ...chunk('e'), x: sled.x + 1, z: sled.z }];
  sl.state.carriedFrozenChunks = [];
  assert(sl.performInteract().action === 'load_sled' && sl.state.droppedChunks.length === 0 && sled.chunks.at(-1).id === 'e' && sled.chunks.at(-1).x === undefined, '바닥에 떨어진 덩어리도 바로 적재');

  const tow = (lv, runners = 0) => {
    const s = quiet();
    Object.assign(s.state.upgrades, { sled_heatedSkids: lv, sled_runners: runners });
    s.machines.owned.hand_sled = 1;
    const item = s.machines.place('hand_sled', 30, 30, 0);
    item.chunks = [chunk('x'), chunk('y'), chunk('z')];
    Object.assign(s.state.player, { x: 30, z: 32, yaw: 0, pitch: 0 });
    s.grabSled();
    const before = s.snowGrid.meltedAreaM2;
    run(s, 4, { forward: true });
    return { moved: item.z - 30, gap: s.state.player.z - item.z, area: s.snowGrid.meltedAreaM2 - before, water: s.state.resources.portableWater, walked: s.state.player.z - 32 };
  };
  const t0 = tow(0);
  const t1 = tow(1);
  const t4 = tow(4);
  assert(t0.moved > 3 && t0.gap <= b.BALANCE.machines.hand_sled.ropeM + 0.05 && t0.area === 0 && t0.water === 0, `썰매가 밧줄 길이를 지키며 따라옴 (${t0.moved.toFixed(1)} m)`);
  assert(t1.area > 1 && t1.water > 0 && t4.water > t1.water, `예열 스키드: 지나간 길 ${t1.area.toFixed(1)} m² 해빙, 탱크에 ${t1.water.toFixed(1)} L (Lv4 ${t4.water.toFixed(1)} L)`);
  assert(tow(0, 5).walked > t0.walked * 1.2 && approx(b.getSledSkidTrail(1).widthM, 0.9) && approx(b.getSledSkidTrail(4).widthM, 1.8), '썰매날 강화로 견인이 빨라지고, 스키드 폭은 0.9 → 1.8 m');
  assert([0, 1, 2, 3, 4].map(b.getSledCapacity).join() === '3,4,5,6,7', '짐칸 3 → 7칸');

  const fu = new GameSimulation();
  fu.machines.owned.hand_sled = 1;
  const fz = OUTPOST.furnace.z + OUTPOST.furnace.d * 0.5;
  const fsled = fu.machines.place('hand_sled', OUTPOST.furnace.x, fz + 3.4, Math.PI);
  fsled.chunks = [chunk('a'), chunk('b')];
  Object.assign(fu.state.player, { x: OUTPOST.furnace.x, z: fz + 1, yaw: Math.PI, pitch: -0.1 });
  assert(!findBlockingLandmark(fsled.x, fsled.z, 0.5) && fu.performInteract().action !== undefined && fu.state.furnaceState.status === 'THAWING' && fsled.chunks.length === 1, '해동로 옆에 세운 썰매에서 바로 투입');

  // (4) 탐지 핀: 태엽 · 빛기둥 · 균열
  const pg = new GameSimulation();
  pg.machines.owned.clockwork_pinger = 1;
  const mound = pg.scrapMounds.mounds.find((m) => m.zone === 1 && m.baseHits >= 3);
  const spot = [[2, 0], [-2, 0], [0, 2], [0, -2], [3, 3], [-3, 3]].map(([dx, dz]) => [mound.x + dx * 2, mound.z + dz * 2]).find(([x, z]) => pg.machines.validatePlacement('clockwork_pinger', x, z).valid);
  const pin = pg.machines.place('clockwork_pinger', spot[0], spot[1], 0);
  Object.assign(pg.state.player, { x: spot[0], z: spot[1] - 1.3, yaw: 0, pitch: -0.3 });
  run(pg, 5);
  assert(mound.beaconTimer <= 0 && pin.springSec === 0, '태엽을 감기 전에는 탐지하지 않음');
  const wound = pg.performInteract();
  assert(wound.action === 'wind_pinger' && wound.springSec === b.getPingerSpringSec(0) && b.getPingerSpringSec(0) === 25, '[E] 태엽 감기 25초');
  run(pg, 2);
  assert(mound.state === MOUND_STATES.SNOW_COVERED && mound.beaconTimer > 0, '도는 동안 눈 속 흙무덤을 빛기둥으로 표시');
  let dark = 0;
  for (let i = 0; i < 60 * 20; i++) { pg.update(1 / 60, {}); if (mound.beaconTimer <= 0) dark++; }
  assert(dark === 0, '다음 파동까지 빛기둥이 끊기지 않음');
  run(pg, 12);
  assert(pin.springSec === 0 && mound.beaconTimer <= 0, '태엽이 다 풀리면 멈춤');
  assert(b.getPingerRadius(0) === 16 && b.getPingerRadius(5) === 51 && b.getPingerSpringSec(5) === 85 && b.getPingerPulseSec(5) < b.getPingerPulseSec(0), '탐지 반경 16 → 51 m, 작동 25 → 85초, 주기 단축');
  const hits0 = pg.scrapMounds.getRequiredHits(mound, pg);
  pg.state.upgrades.pinger_fracture = 1;
  const idle = pg.scrapMounds.getRequiredHits(mound, pg);
  pg.machines.windPinger(pin, pg.state.upgrades);
  const hits1 = pg.scrapMounds.getRequiredHits(mound, pg);
  pg.state.upgrades.pinger_fracture = 3;
  const hits3 = pg.scrapMounds.getRequiredHits(mound, pg);
  assert(idle === hits0 && hits1 === hits0 - 1 && hits3 === Math.max(1, hits0 - 2), `지층 균열: 필요 타수 ${hits0} → ${hits1} → ${hits3} (도는 동안만)`);
  pg.snowGrid.meltCircle(mound.x, mound.z, 3, 10);
  run(pg, 0.5);
  assert(mound.state === MOUND_STATES.EXPOSED && mound.fractured, '드러난 흙무덤에 균열 표시');
  pg.state.carriedFrozenChunks = [];
  let swings = 0;
  while (mound.state === MOUND_STATES.EXPOSED && swings < 9) { pg.scrapMounds.hitMound(mound.id, pg); swings++; }
  assert(swings === hits3 && pg.state.carriedFrozenChunks[0].tierIndex >= mound.tierIndex, `실제로 ${swings}번 만에 발굴`);
}

// ── 23. v76 Ch.1 소형 기계 4~6번 ───────────────────────────────────────────
section('23. v76 Scrap Sweeper, Spring Kicker & Relay Valve');
{
  const b = await import('../src/data/balance.js?v=78');
  const { SNOWBALL_STATES } = await import('../src/entities/snowball.js?v=78');
  const run = (s, sec, input = {}) => { for (let i = 0; i < Math.round(sec * 60); i++) s.update(1 / 60, input); };
  const quiet = (up = {}) => {
    const s = Object.assign(new GameSimulation(), { _updateDispenser() {} });
    Object.assign(s.state.upgrades, up);
    return s;
  };
  const put = (s, type, x, z, yaw = 0) => {
    s.machines.owned[type] += 1;
    return s.machines.place(type, x, z, yaw, s.getSnowSurfaceY(x, z));
  };
  const chunk = (id, extra = {}) => ({ id, tierId: 'frozen_bolts', tierIndex: 0, zone: 1, ...extra });

  // (0) 원본 수식 · 구매
  const lv = (n, f) => Array.from({ length: n + 1 }, (_, i) => Number(f(i).toFixed(4))).join();
  assert(
    lv(5, b.getSweeperRadius) === '8,11.5,15,18.5,22,25.5' && lv(5, b.getSweeperCompressMult) === '1,1.16,1.32,1.48,1.64,1.8' &&
    lv(5, b.getRelayLinkRange) === '18,24,30,36,42,48' && lv(5, b.getRelayPressureMult) === '1,1.08,1.16,1.24,1.32,1.4' &&
    lv(4, b.getRelayWarmLineSpeedMult) === '1,1.12,1.24,1.36,1.48' && b.BALANCE.machines.relay_valve.warmHalfWidthM === 1.6,
    '수거기 반경·압축, 배관 거리·가압·통로 속도가 지정한 수식대로'
  );
  assert(
    approx(b.getKickerLaunchSpeed(5), b.getKickerLaunchSpeed(0) * 1.8) && lv(5, b.getKickerPreheatRatio) === '0,0.2,0.3,0.4,0.5,0.6' &&
    lv(3, b.getKickerSplitCount) === '1,2,3,4' && b.getKickerImpactRadius(0.45, 1, 5) > b.getKickerImpactRadius(0.45, 1, 0),
    '발판 초속 1 + 0.16 lv, 예열 20~60%, 갈래 1~4, 장력 강화로 착탄 반경 확장'
  );
  const shop = new GameSimulation();
  Object.assign(shop.state.resources, { steamPower: 1e6, scrap: 1e6 });
  Object.assign(shop.state.player, { x: OUTPOST.workshop.x, z: OUTPOST.workshop.z + OUTPOST.workshop.d * 0.5 + 1 });
  const bought = b.CH1_MACHINES.slice(3).map((m) => {
    const early = b.UPGRADE_DEFS.filter((u) => u.machine === m.id).map((u) => shop.purchaseAtStation('workshop', u.id).reason);
    const plan = shop.purchaseAtStation('workshop', m.unlockKey).purchased;
    const ups = b.UPGRADE_DEFS.filter((u) => u.machine === m.id).every((u) => Array.from({ length: u.maxLevel }, () => shop.purchaseAtStation('workshop', u.id).purchased).every(Boolean));
    return early.length === 3 && early.every((r) => r === 'prereq_not_met') && plan && ups && shop.craftMachine(m.id).crafted && shop.buildMode.selectSlot(b.CH1_MACHINES.indexOf(m) + 1, shop);
  });
  assert(bought.every(Boolean), '4~6번: 설계도 → 강화 3갈래 끝까지 → 제작 → 핫바 [4]~[6] 선택');
  const { formatUpgradeStatDelta } = await import('../src/ui/stationPanel.js?v=78');
  const { ICON_SVG } = await import('../src/ui/icons.js?v=78');
  const shopRows = b.UPGRADE_DEFS.filter((u) => u.station === 'workshop');
  assert(
    shopRows.every((u) => ICON_SVG[u.icon]) && shopRows.filter((u) => u.machine).every((u) => [0, 1, u.maxLevel].every((l) => /\d|해금/.test(formatUpgradeStatDelta(u.id, l)) && !/NaN|undefined/.test(formatUpgradeStatDelta(u.id, l)))),
    '강화 카드마다 아이콘과 현재 → 다음 수치'
  );

  // (1) 자석 고철 수거기
  const sw = quiet({ sweeper_compress: 5 });
  const sweeper = put(sw, 'scrap_sweeper', 30, 30);
  sw.state.droppedChunks = [chunk('near', { x: 36, z: 30 }), chunk('near2', { x: 30, z: 36.5 }), chunk('far', { x: 45, z: 30 })];
  run(sw, 5);
  const distTo = (c) => Math.hypot(c.x - sweeper.x, c.z - sweeper.z);
  const [c1, c2, c3] = sw.state.droppedChunks;
  assert(distTo(c1) < 1.3 && distTo(c2) < 1.3 && Math.hypot(c1.x - c2.x, c1.z - c2.z) > 0.5 && c3.x === 45 && !c3.swept, '반경 8 m 안의 덩어리만 쟁반 둘레로 끌려와 서로 겹치지 않게 놓임');
  sw.state.upgrades.sweeper_radius = 3;
  run(sw, 8);
  assert(distTo(c3) < 1.3, '코일을 증폭하면 더 먼 덩어리도 끌려옴');
  const thaw = (swept) => {
    const s = quiet({ sweeper_compress: 5 });
    s.state.furnaceState = { status: 'THAWING', chunk: chunk('t', swept ? { swept } : {}), remainingSec: 0.01, totalSec: 1 };
    run(s, 0.1);
    return s.state.resources.scrap;
  };
  assert(thaw(true) === Math.round(b.getScrapReward(0, 1, 0) * 1.8) && thaw(false) === b.getScrapReward(0, 1, 0), `수거기를 거친 덩어리의 해동 보상 ${thaw(false)} → ${thaw(true)} ⚙️ (압축 Lv5)`);

  const digDust = (withSweeper, compress = 0) => {
    const s = quiet({ sweeper_compress: compress });
    const m = s.scrapMounds.mounds.find((q) => q.zone === 1);
    if (withSweeper) put(s, 'scrap_sweeper', m.x + 4, m.z);
    m.state = MOUND_STATES.EXPOSED;
    while (m.state === MOUND_STATES.EXPOSED) s.scrapMounds.hitMound(m.id, s);
    return { scrap: s.state.resources.scrap, swept: s.state.carriedFrozenChunks[0].swept === true, want: b.getSweeperDust(m.tierIndex, 1, 0, compress) };
  };
  const [dust0, dust1, dust5] = [digDust(false), digDust(true), digDust(true, 5)];
  assert(dust0.scrap === 0 && !dust0.swept && dust1.scrap === dust1.want && dust1.scrap > 0 && dust1.swept && dust5.scrap === dust5.want && dust5.scrap > dust1.scrap, `곁에서 파내면 고철 가루 +${dust1.scrap}, 압축 Lv5면 +${dust5.scrap} ⚙️`);

  const pu = quiet();
  const target = put(pu, 'scrap_sweeper', 30, 30);
  Object.assign(pu.state.player, { x: 30, z: 27.8, yaw: 0, pitch: -0.3 });
  run(pu, 0.1);
  for (let x = 24; x <= 36; x++) for (let z = 32; z <= 36; z++) pu.snowGrid.setDepthAt(x, z, 0.3);
  const thinArea0 = pu.snowGrid.meltedAreaM2;
  const thick = pu.snowGrid.getDepthAtWorld(30, 25);
  const locked = pu.performHammerSwing();
  assert(locked.action === 'strike_sweeper' && !locked.pulsed && locked.reason === 'locked' && pu.snowGrid.meltedAreaM2 === thinArea0, '충격파를 배우기 전에는 때려도 쇳소리만');
  pu.state.upgrades.sweeper_pulse = 1;
  pu.state.droppedChunks = [chunk('p', { x: 36, z: 32 })];
  run(pu, 0.6);
  pu.consumeEvents();
  const pulsed = pu.performHammerSwing();
  assert(pulsed.pulsed && pulsed.area > 12 && pu.snowGrid.getDepthAtWorld(30, 34) === 0 && pu.snowGrid.getDepthAtWorld(30, 25) === thick && pu.state.resources.portableWater > 0,
    `주먹으로 때리면 자성 충격파: 얇은 눈만 털어냄 (+${pulsed.area.toFixed(0)} m²)`);
  run(pu, 0.4);
  assert(Math.hypot(pu.state.droppedChunks[0].x - 30, pu.state.droppedChunks[0].z - 30) < 1.3, '충격파가 떨어진 덩어리를 순식간에 낚아챔');
  run(pu, 0.4);
  assert(pu.performHammerSwing().reason === 'cooldown' && target.cooldownSec > 6, '재충전 8초 전에는 다시 나가지 않음');
  run(pu, 7.5);
  pu.state.upgrades.unlockThermalHammer = 1;
  assert(pu.performHammerSwing().pulsed === true, '8초 뒤 열기 망치로도 발동');

  // (2) 스프링 투석 발판
  const shoot = (up, { radius = 0.45, heat = 10, waterFull = false } = {}) => {
    const s = quiet(up);
    put(s, 'spring_kicker', 30, 30, Math.PI / 2);
    Object.assign(s.state.player, { x: 30, z: 20 });
    if (waterFull) s.state.resources.portableWater = s.getTankCapacity();
    s.snowballPool.acquire({ x: 30, y: s.getSnowSurfaceY(30, 27) + radius, z: 27, vx: 0, vz: 7, radius, heat, maxHeat: 100 }, 0);
    const out = { launched: null, impacts: [], s };
    for (let i = 0; i < 60 * 6 && (!out.launched || out.impacts.length < out.launched.splitCount); i++) {
      s.update(1 / 60, {});
      for (const e of s.consumeEvents()) {
        if (e.type === 'kicker_launched') {
          out.launched ??= e;
          out.flying ??= s.snowballPool.activeList.map((q) => ({ r: q.radius, heat: q.heat, vx: q.velocity.x, vz: q.velocity.z, state: q.state }));
        }
        if (e.type === 'meteor_impact' && e.kicked) out.impacts.push(e);
      }
    }
    return out;
  };
  const k0 = shoot({});
  const k5 = shoot({ kicker_tension: 5 });
  const rangeOf = (k) => k.impacts[0].x - 30;
  assert(k0.launched?.splitCount === 1 && k0.impacts.length === 1 && rangeOf(k0) > 8 && Math.abs(k0.impacts[0].z - 30) < 0.5 && k0.impacts[0].deltaAreaM2 > 5,
    `굴려 올린 눈덩이를 화살표 쪽으로 ${rangeOf(k0).toFixed(1)} m 날려 ${k0.impacts[0].deltaAreaM2.toFixed(0)} m² 해빙`);
  assert(rangeOf(k5) > rangeOf(k0) * 2 && k5.impacts[0].impactRadius > k0.impacts[0].impactRadius * 1.4, `장력 Lv5: ${rangeOf(k5).toFixed(1)} m, 착탄 반경 ${k0.impacts[0].impactRadius.toFixed(1)} → ${k5.impacts[0].impactRadius.toFixed(1)} m`);
  let arcT = 0;
  while (b.getKickerArcPoint(0, arcT).height > 0.4) arcT += 0.01;
  assert(Math.abs(b.getKickerArcPoint(0, arcT).dist - rangeOf(k0)) < 1, `미리보기 포물선의 착탄점이 실제와 일치 (${b.getKickerArcPoint(0, arcT).dist.toFixed(1)} m)`);
  const splits = [1, 2, 3].map((l) => shoot({ kicker_splitter: l }, { radius: 0.8 }));
  assert(
    splits.every((k, i) => k.launched.splitCount === i + 2 && k.flying.length === i + 2 && k.impacts.length === i + 2 && k.flying.every((q) => q.state === SNOWBALL_STATES.AIRBORNE && q.r < 0.8) &&
      new Set(k.flying.map((q) => Math.atan2(q.vx, q.vz).toFixed(3))).size === i + 2),
    `분열 갈퀴: 실제로 날아가 떨어진 조각 ${splits.map((k) => k.impacts.length).join(' / ')}개`
  );
  const areaSum = (k) => k.impacts.reduce((n, e) => n + e.deltaAreaM2, 0);
  assert(areaSum(splits[2]) > areaSum(shoot({}, { radius: 0.8 })), '갈라서 떨어뜨리면 더 넓게 녹음');
  const [cold, hot] = [shoot({}), shoot({ kicker_preheat: 5 })];
  assert(hot.flying[0].heat - cold.flying[0].heat > 55 && hot.impacts[0].waterGainL > cold.impacts[0].waterGainL, '예열 발사판: 열기 +60%, 융해수도 더 담음');
  // 100%를 넘긴 몫만 예열 발사판의 보일러 분담에 든다
  const [fullCold, fullHot] = [shoot({}, { waterFull: true }), shoot({ kicker_preheat: 5 }, { waterFull: true })];
  assert(fullCold.s.state.resources.steamPower === 0 && fullHot.s.state.resources.steamPower > 0, `탱크가 가득 차도 예열 착탄의 물 일부는 보일러로 (+${fullHot.s.state.resources.steamPower} ⚡)`);
  const hk = quiet();
  put(hk, 'spring_kicker', 30, 30);
  Object.assign(hk.state.player, { x: 30, z: 26.5, yaw: 0, pitch: -0.3 });
  hk.snowballPool.acquire({ x: 30, y: hk.getSnowSurfaceY(30, 27.6) + 0.4, z: 27.6, radius: 0.4, heat: 50, maxHeat: 100 }, 0);
  run(hk, 0.1);
  const grabbed = hk.tryGrabSnowball('hold');
  run(hk, 3, { forward: true });
  assert(grabbed && hk.state.player.heldSnowballId === null && hk.consumeEvents().some((e) => e.type === 'kicker_launched'), '손으로 밀고 올라가면 손에서 빠져 튕겨 나감');

  // (3) 중계 증기 말뚝
  const rv = quiet();
  const r1 = put(rv, 'relay_valve', 17, 0);
  const r2 = put(rv, 'relay_valve', 33, 0);
  const r3 = put(rv, 'relay_valve', 60, 0);
  const on = (m) => rv.machines.isRelayLinked(m, rv.state.upgrades);
  assert(on(r1) && r1.link.id === 0 && on(r2) && r2.link.id === r1.id && !on(r3), '보일러 18 m 안 → 이어진 말뚝에서 다시 18 m 안까지만 연결');
  const node = rv.machines.findRelayNode(50, 0, rv.state.upgrades);
  assert(node.connected && node.x === 33 && !rv.machines.findRelayNode(52, 0, rv.state.upgrades).connected, '설치 전 미리보기도 같은 거리로 판정');
  const rp = rv.state.player;
  const stand = (m) => { Object.assign(rp, { x: m.x, z: m.z - 1.4, yaw: 0, pitch: -0.3 }); rv.state.resources.portableWater = 40; run(rv, 0.05); };
  stand(r3);
  const cut = rv.performInteract();
  assert(cut.action === 'drain_relay' && !cut.drained && cut.reason === 'unlinked' && rv.state.resources.portableWater === 40 && rv.state.resources.steamPower === 0 && rv.consumeEvents().some((e) => e.type === 'relay_blocked'), '끊긴 말뚝에서는 배출이 막히고 물도 그대로');
  stand(r2);
  assert(rp.targetInfo.prompt.includes('배관으로 융해수 배출'), '이어진 말뚝에 다가가면 배출 안내');
  const sent = rv.performInteract();
  assert(sent.drained && sent.steam === b.getBoilerConversion(40, 0) && rv.state.resources.portableWater === 0 && rv.state.resources.steamPower === sent.steam, `들판에서 바로 정산 (40 L → ${sent.steam} ⚡)`);
  rv.state.upgrades.relay_pressure = 5;
  stand(r2);
  assert(rv.performInteract().steam === b.getRelayConversion(40, 0, 5) && b.getRelayConversion(40, 0, 5) === Math.round(b.getBoilerConversion(40, 0) * 1.4), '고압 흡입 밸브 Lv5면 동력 +40%');
  rv.state.upgrades.relay_range = 2;
  assert(on(r3) && r3.link.id === r2.id, '연결 거리를 늘리면 끊겼던 말뚝이 이어짐');
  rv.machines.recall(r1.id);
  assert(!on(r2) && !on(r3), '가운데 말뚝을 뽑으면 그 뒤가 모두 끊김');
  put(rv, 'relay_valve', 17, 0);
  assert(on(r2) && on(r3), '다시 꽂으면 되살아남');

  const line = (level, laps = 0) => {
    const s = quiet({ relay_warmLine: level, relay_range: 5 });
    put(s, 'relay_valve', 44, 0);
    Object.assign(s.state.player, { x: 30, z: 20 });
    run(s, 30);
    const thawed = s.snowGrid.getDepthAtWorld(32, 0);
    const beside = s.snowGrid.getDepthAtWorld(32, 4);
    Object.assign(s.state.player, { x: 24, z: 0, yaw: Math.PI / 2, pitch: 0, vx: 0, vz: 0 });
    let top = 0;
    for (let i = 0; i < 60; i++) { s.update(1 / 60, { forward: true }); top = Math.max(top, Math.hypot(s.state.player.vx, s.state.player.vz)); }
    return { thawed, beside, top, water: s.state.resources.portableWater };
  };
  const [w0, w1, w4] = [line(0), line(1), line(4)];
  assert(w0.thawed > 0.5 && w1.thawed <= 0.12 && w1.beside > 0.5 && w1.water === 0, '방열 통로: 배관 옆 1.6 m만 녹고 탱크에는 담기지 않음');
  assert(
    w0.top < b.getWalkSpeed(0) && approx(w1.top, b.getWalkSpeed(0) * 1.12, 0.02) && approx(w4.top, b.getWalkSpeed(0) * 1.48, 0.02),
    `배관 위 이동속도: 눈밭 ${w0.top.toFixed(2)} → Lv1 ${w1.top.toFixed(2)} → Lv4 ${w4.top.toFixed(2)} m/s`
  );

  // (4) 저장 · 썰매에서 바로 넣는 해동 안내
  const store = new Map();
  const before = globalThis.localStorage;
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const sv = quiet();
  put(sv, 'relay_valve', 17, 0);
  put(sv, 'scrap_sweeper', 30, 30, 1);
  put(sv, 'spring_kicker', 36, 30, 2);
  sv.state.carriedFrozenChunks = [chunk('s', { swept: true })];
  sv.saveToStorage();
  const ld = new GameSimulation();
  ld.loadFromStorage();
  globalThis.localStorage = before;
  assert(
    ld.machines.items.map((m) => m.type).join() === 'relay_valve,scrap_sweeper,spring_kicker' && ld.machines.items[2].yaw === 2 && ld.state.carriedFrozenChunks[0].swept === true &&
    ld.machines.isRelayLinked(ld.machines.items[0], ld.state.upgrades),
    '저장했다 불러와도 기계 방향, 배관 연결, 압축 표시가 남음'
  );
  const fs2 = quiet();
  const fz = OUTPOST.furnace.z + OUTPOST.furnace.d * 0.5;
  put(fs2, 'hand_sled', OUTPOST.furnace.x, fz + 3.4, Math.PI).chunks = [chunk('a')];
  Object.assign(fs2.state.player, { x: OUTPOST.furnace.x, z: fz + 1, yaw: Math.PI, pitch: -0.1 });
  run(fs2, 0.05);
  assert(fs2.state.player.targetInfo?.prompt.includes('해동하기'), '빈손이어도 해동로 옆 썰매의 짐으로 해동 안내가 뜸');
}

// ── 24. v77 그림 에셋 연결 ─────────────────────────────────────────────────
section('24. v77 Visual Assets');
{
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const isWebp = (rel) => {
    const file = path.join(root, rel);
    if (!fs.existsSync(file)) return false;
    const head = fs.readFileSync(file).subarray(0, 12).toString('latin1');
    return head.startsWith('RIFF') && head.endsWith('WEBP');
  };
  const b = await import('../src/data/balance.js?v=78');
  const { ICON_IMAGES, ICON_SVG, UPGRADE_ICON_IMAGE, getIconPath, iconHtml } = await import('../src/ui/icons.js?v=78');
  const noIcon = ICON_IMAGES.filter((n) => !isWebp(getIconPath(n)));
  assert(ICON_IMAGES.length === 18 && noIcon.length === 0, `아이콘 18장이 모두 있음 ${noIcon.join()}`);
  assert([...b.CH1_MACHINES, ...b.FROZEN_TIERS].every((d) => ICON_IMAGES.includes(d.id)), '기계 6종과 동결 부품 6종의 id가 아이콘 이름과 같음');
  const survivor = b.UPGRADE_DEFS.filter((u) => u.station === 'survivor');
  assert(
    survivor.every((u) => ICON_IMAGES.includes(UPGRADE_ICON_IMAGE[u.id])) && Object.keys(UPGRADE_ICON_IMAGE).length === survivor.length,
    `생존자 정비대 강화 ${survivor.length}종 모두 장비 그림에 연결됨`
  );
  assert(iconHtml('heat_stake').includes('onerror') && iconHtml('heat_stake').includes(ICON_SVG.heat_stake) && iconHtml(undefined, 'x') === 'x', '그림을 못 읽으면 기존 아이콘으로 대신함');
  const photos = BLACKBOX_LOGS.filter((l) => l.photoPath);
  assert(
    photos.map((l) => l.id).sort().join() === 'log_01_wake,log_02_first_deposit,log_03_first_thaw,log_05_first_machine,log_06_bridge_clue'
      && photos.every((l) => isWebp(l.photoPath)) && new Set(photos.map((l) => l.photoPath)).size === 4,
    '블랙박스 기록 5편에 현장 사진 4장이 연결됨'
  );
  const others = ['textures/cast_iron', 'textures/weathered_brass', 'textures/frosted_brick', 'textures/thawed_soil', 'decals/outpost01_sign', 'decals/blueprint_sheet', 'keyart/key_art_main'];
  assert(others.every((n) => isWebp(`assets/${n}.webp`)), '재질 4장, 데칼 2장, 키아트가 모두 있음');

  // 모든 ?v= 쿼리가 VERSION과 같은지 (css 안의 그림 주소 포함)
  const files = ['index.html', 'style.css'];
  const walk = (dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : files.push(`${dir}/${e.name}`)));
  walk('src');
  walk('test');
  const stale = files.filter((f) => [...fs.readFileSync(path.join(root, f), 'utf8').matchAll(/\?v=(\d+)/g)].some((m) => m[1] !== VERSION));
  assert(stale.length === 0, `모든 ?v= 버전이 ${VERSION}로 같음 ${stale.join()}`);
}

// ── 25. v78 굴리기 · 타격 · 과압 리밸런싱 ───────────────────────────────────
section('25. v78 Rolling, Strike, One-way Ground & Tank Overpressure');
{
  const P = BALANCE.ballPush;
  const step = (s, sec, input = {}) => { for (let i = 0; i < Math.round(sec * 60); i++) s.update(1 / 60, input); };
  const ballAt = (s, x, z, radius, extra = {}) => s.snowballPool.acquire({ x, y: s.getSnowSurfaceY(x, z) + radius * 0.88, z, radius, heat: 40, state: SNOWBALL_STATES.FREE_ROLLING, ...extra });
  const stand = (s, x, z) => { Object.assign(s.state.player, { x, z, yaw: 0, pitch: -0.3 }); s.state.dispenser.remainingSec = 1e9; };

  // (1) 크기별 감속 곡선: 70%까지 완만, 그 뒤 급격, 최대에서도 바닥값
  const maxR = getMaxBallRadius(0);
  const at = (ratio) => getBallPushSpeedFactor(R_MIN + (maxR - R_MIN) * ratio, 0);
  assert(getBallSizeRatio(R_MIN, 0) === 0 && getBallSizeRatio(maxR, 0) === 1 && getBallSizeRatio(99, 0) === 1, 'sizeRatio 0~1 클램프');
  assert(at(0) === 1 && at(0.7) > 0.93 && at(0.7) - at(1) > (at(0) - at(0.7)) * 5 && P.minSpeedFactor >= 0.45 && P.minSpeedFactor <= 0.5 && approx(at(1), P.minSpeedFactor, 1e-9), `크기 감속: 50% ${at(0.5).toFixed(2)} · 70% ${at(0.7).toFixed(2)} · 85% ${at(0.85).toFixed(2)} · 100% ${at(1).toFixed(2)}`);

  // (2) 굴리기가 주먹질보다 항상 빠르다 (같은 5초 동안 실제 이동 거리)
  const rollDist = (r) => { const s = new GameSimulation(); stand(s, 30, 30); const b = ballAt(s, 30, 30 + r + 1.2, r); s.tryGrabSnowball('toggle'); const z0 = b.position.z; step(s, 5, { forward: true }); return b.position.z - z0; };
  const punchDist = (r, hammer) => {
    const s = new GameSimulation(); stand(s, 30, 30);
    Object.assign(s.state.upgrades, hammer ? { unlockThermalHammer: 1, hammerForce: 10 } : {});
    const b = ballAt(s, 30, 30 + r + 1.2, r); const z0 = b.position.z; let z = z0;
    for (let i = 0; i < 300; i++) {
      b.shatterHits = 0; // 깨지지 않는다고 쳐도 굴리기를 앞지르지 못해야 한다
      s.state.player.z = b.position.z - r - 1.2;
      if (s.state.player.swingCooldown <= 0) s.performHammerSwing();
      s.update(1 / 60, {});
      if (b.active) z = b.position.z;
    }
    return z - z0;
  };
  const rows = [0.3, 0.6, 0.95].map((r) => [rollDist(r), punchDist(r, false), punchDist(r, true)]);
  assert(rows.every(([roll, fist, hammer]) => roll > fist * 1.5 && roll > hammer * 1.5), `5초 이동: ${rows.map((q) => `굴리기 ${q[0].toFixed(1)} > 주먹 ${q[1].toFixed(1)} · 망치Lv10 ${q[2].toFixed(1)}m`).join(' / ')}`);
  assert([0.3, 0.6, 1].every((r) => [0, 10].every((lvl) => getStrikeNudgeSpeed(r, { hasHammer: true, hammerLevel: lvl, isRebound: true }) <= BALANCE.movement.baseWalkSpeed * getRollPushSpeedFactor(r, 0, 1) * BALANCE.hammer.impulseRollCap + 1e-9)), '타격 추진은 어떤 강화에서도 굴리기 최고 속도의 절반 이하');

  // (3) 미끄럼 없는 회전: 회전각 = 이동거리 / 현재 반지름, 축 = up × 진행 방향
  const spin = (() => {
    const s = new GameSimulation(); stand(s, 30, 30);
    const b = ballAt(s, 30, 31.6, 0.5); s.tryGrabSnowball('toggle'); step(s, 1, { forward: true });
    let dist = 0; let expected = 0; let turned = 0; let axisOk = true;
    for (let i = 0; i < 30; i++) {
      const q0 = { x: b.quaternion.x, y: b.quaternion.y, z: b.quaternion.z, w: b.quaternion.w };
      const { x, z } = b.position;
      s.update(1 / 60, { forward: true });
      const d = Math.hypot(b.position.x - x, b.position.z - z);
      const q = b.quaternion;
      // dq = q * conj(q0)
      const w = q.w * q0.w + q.x * q0.x + q.y * q0.y + q.z * q0.z;
      const ax = -q.w * q0.x + q.x * q0.w - q.y * q0.z + q.z * q0.y;
      dist += d; expected += d / b.radius; turned += 2 * Math.acos(Math.min(1, Math.abs(w)));
      if (d > 1e-4 && ax * Math.sign(w || 1) <= 0) axisOk = false; // +Z로 굴리면 +X축 둘레
    }
    return { dist, expected, turned, axisOk };
  })();
  assert(spin.dist > 0.5 && approx(spin.turned, spin.expected, spin.expected * 0.03) && spin.axisOk, `${spin.dist.toFixed(2)}m 굴러 ${spin.turned.toFixed(2)}rad 회전 (기대 ${spin.expected.toFixed(2)}) — 헛돎 없음`);

  // (4) 파쇄·폭발 범위: 기본 50%, 망치·폭발 강화로 다시 넓어짐
  assert((({ baseReachScale: k, reachPerBlast: pb, reachPerHammer: ph }) => approx(k, 0.5, 1e-9) && approx(getBurstReachScale(5, 0), k * (1 + pb * 5), 1e-9) && approx(getBurstReachScale(0, 5), k * (1 + ph * 5), 1e-9) && getBurstReachScale(10, 10) > 1)(BALANCE.shatter), `폭발 범위 배율 ${getBurstReachScale()} → 압력5 ${getBurstReachScale(5, 0).toFixed(2)} → 망치5 ${getBurstReachScale(0, 5).toFixed(2)} → 모두10 ${getBurstReachScale(10, 10).toFixed(2)}`);

  // (5) 지면 단계는 한 방향: 풀이 된 자리는 다시 굴리고 터뜨려도 풀
  const g = new GameSimulation(); stand(g, 30, 30);
  g.snowGrid.meltCircle(30, 30, 5, 10);
  const grass = () => [[30, 30], [31, 32], [28, 29]].every(([x, z]) => isGroundThawed(g.snowGrid.getDepthAtWorld(x, z), g.snowGrid.initialAt(x, z)));
  const before = grass();
  const gb = ballAt(g, 30, 31.5, 0.5); g.tryGrabSnowball('toggle'); step(g, 2, { forward: true });
  g.releaseHeldSnowball(false); g._refreshMaxed(gb); g._shatterSnowball(gb, 0, 1); step(g, 2);
  assert(before && grass() && !isGroundThawed(g.snowGrid.initialAt(60, 60), g.snowGrid.initialAt(60, 60)), '풀이 돋은 땅은 다시 굴리고 터뜨려도 흙으로 돌아가지 않음');

  // (6) 탱크 과압 100~130%
  const W = BALANCE.water;
  const o = new GameSimulation(); stand(o, 30, 30);
  const cap = o.getTankCapacity();
  const walk = (liters) => { o.state.resources.portableWater = liters; o.state.player.vx = o.state.player.vz = 0; step(o, 1, { forward: true }); return Math.hypot(o.state.player.vx, o.state.player.vz); };
  const calm = walk(0); o.consumeEvents();
  const heavy = walk(cap * 1.1);
  const evs = o.consumeEvents().map((e) => e.type);
  assert(approx(heavy / calm, getOverpressureSpeedMult(true), 0.02) && W.overpressureSpeedMult >= 0.6 && W.overpressureSpeedMult <= 0.65, `과압이면 이동이 ${Math.round((1 - heavy / calm) * 100)}% 느려짐`);
  assert(evs.filter((e) => e === 'tank_overpressure').length === 1, '과압에 들어설 때 안전 밸브 경고 1회');
  step(o, W.ventRepeatSec * 2 + 0.5);
  assert(o.consumeEvents().filter((e) => e.type === 'tank_vent').length === 2, `머무는 동안 ${W.ventRepeatSec}초마다 김 경고`);

  o.state.resources.portableWater = cap * W.overpressureRatio;
  const ob = ballAt(o, o.state.player.x, o.state.player.z + 1.7, 0.5);
  step(o, 0.1);
  const area0 = o.state.world.meltedAreaM2;
  const refused = o.tryGrabSnowball('toggle');
  o.state.player.swingCooldown = 0;
  const strike = o.performHammerSwing();
  assert(getTankPressure(cap * W.overpressureRatio, cap).isBlocked && refused === null && !strike.hit && ob.shatterHits === 0 && o.state.world.meltedAreaM2 === area0 && o.meltForTank(40, 40, 2, 10) === 0, '130%: 굴리기·타격·녹이기가 모두 막힘');

  // 굴리던 중 한계에 닿으면 손이 멈추고, 물은 한 방울도 새지 않는다
  const l = new GameSimulation(); stand(l, 30, 30);
  ballAt(l, 30, 31.5, 0.5); l.tryGrabSnowball('toggle');
  l.state.resources.portableWater = cap * W.overpressureRatio - 1;
  let credited = 0;
  const collect = l._collectMeltwater.bind(l);
  l._collectMeltwater = (...a) => { const v = collect(...a); credited += v; return v; };
  step(l, 3, { forward: true });
  const held = l.state.resources.portableWater + l.state.resources.waterReserve;
  assert(l.state.player.heldSnowballId === null && credited > 1 && approx(held, cap * W.overpressureRatio - 1 + credited, 1e-6), `130%에 닿는 순간 굴리기 정지, 유실 0 L (${held.toFixed(2)} L 보관)`);
  Object.assign(l.state.player, { x: WORLD.hearthPos.x, z: WORLD.hearthPos.z + 3, yaw: Math.PI });
  l.consumeEvents();
  const out = l.performInteract();
  step(l, 0.05);
  assert(out.action === 'drain_tank' && !l.getTankPressure().isOver && l.state.resources.waterReserve === 0 && l.consumeEvents().some((e) => e.type === 'tank_relieved') && getOverpressureSpeedMult(false) === 1, '보일러 [E] 배출 한 번에 과압·감속·경고 해제');

  // 배출대 열탄에 손이 닿는 자리라면 과압일 때 [E]는 언제나 배출이 먼저다
  const e = new GameSimulation();
  step(e, 5);
  const near = [0.1, 0.3, 0.5, 0.7].every((t) => {
    const q = e.snowballPool.activeList[0].position;
    const a = Math.atan2(q.x, q.z) + (t - 0.4);
    const r = BALANCE.ballDispenser.slotRadiusM + 2.4;
    Object.assign(e.state.player, { x: Math.sin(a) * r, z: Math.cos(a) * r });
    Object.assign(e.state.player, { yaw: Math.atan2(q.x - e.state.player.x, q.z - e.state.player.z), pitch: -0.4 });
    e.state.resources.portableWater = cap * W.overpressureRatio;
    return e.performInteract()?.action === 'drain_tank';
  });
  assert(near, '과압이면 열탄을 보고 있어도 보일러 앞 [E]는 배출');

  // (7) HUD
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert(['tank-gauge', 'tank-fill', 'pressure-badge', 'pressure-vignette', 'ball-bar-fill'].every((id) => html.includes(`id="${id}"`)) && html.includes('탱크 과압! 거점 보일러에 배출 [E]'), '탱크 압력계·과압 배지·재가열 막대 HUD 존재');
}

console.log(`\n========================================`);
console.log(`QA SUMMARY: ${passed} passed, ${failed} failed`);
console.log(`========================================`);
process.exit(failed > 0 ? 1 : 0);
