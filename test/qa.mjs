/**
 * SNOWBOUND HEARTH v2 — Milestone 2 Automated QA
 * Reference: docs/04_ARCHITECTURE_AND_QA_SPEC.md (Section 4)
 */

import assert from 'node:assert/strict';
import { GameController } from '../src/game.js?v=49';
import { SparseSnowField } from '../src/snowField.js?v=49';
import {
  BALANCE,
  SNOW_BARRIER_DEPTH,
  getSplitPieces,
  getEffectiveSplitPieces,
  getAxeSwingProfile,
  getFellingSwingProfile,
  getImpactHitstopSec,
  getDominoImpactDamage,
  getInitialSnowDepthAt,
  getTotalHeatRadius,
  getEffectiveResidual,
  getTotalHeatPower,
  getSnowMeltRateAtDistance,
  getBellowsMeltMultiplier,
  getCombustionModifiers,
  getHeatFuel,
  getHearthHeat,
  getHeatRatio,
  getHearthSoundMix,
  getMeltSteamRate,
  getRedHotGlow,
  stepIronHeat,
  getLogBurnSec,
  getLogIgniteSec,
  getOxygenDevice,
  getPinePopIntervalSec,
  getPinePopWaveGain,
  getSmolderingLogs,
  getHearthStageSpec,
  getTrunkCutMotion,
  getTreeHardness,
  getTreeRareDrop,
  getKindlingModifiers,
  getSmeltRecipe,
  getTreeMaxHp,
  getRoundsPerTrunk,
  getRoundMaxHp,
  getFuelPerPiece,
  getStumpMaxHp,
  getAxeVisualTier,
  getChargeSpec,
  getChargeProgress,
  getChargeGrade,
  getPerfectComboMult,
  getBlockStrikePieces,
  getBlockStrikeDamage,
  getBlockRhythm,
  getAxeStickChance,
  getAxeStickReleaseSec,
  getFellingNotchY,
  getBeaverSpeed,
  getBeaverGnawDps,
  getBeaverWarmthMult,
  getBeaverCount,
  getBeaverEnergyDrain,
  getBeaverSlackChance,
  getBeaverResinChance,
  isBeaverShivering,
} from '../src/data/balance.js?v=49';
import { afterFell, interactBeaver, getBeaverInteraction } from '../src/beavers.js?v=49';
import { UPGRADES, RELICS, getUpgradeCost, canAffordUpgrade } from '../src/data/upgrades.js?v=49';
import { PLAYER, WORLD, getGroundElevation } from '../src/config.js?v=49';

const memoryStorage = new Map();
globalThis.localStorage = {
  getItem: (k) => (memoryStorage.has(k) ? memoryStorage.get(k) : null),
  setItem: (k, v) => memoryStorage.set(k, String(v)),
  removeItem: (k) => memoryStorage.delete(k),
};

function stepSim(game, seconds, input = {}) {
  const dt = 1 / 60;
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    game.update(dt, {
      forward: false,
      backward: false,
      left: false,
      right: false,
      sprint: false,
      jump: false,
      ...input,
    });
  }
}

function surfaceY(game, x, z) {
  const gy = getGroundElevation(x, z);
  const d = Math.max(0, game.snowGrid.getDepthAtWorld(x, z));
  return gy + (d <= 0.01 ? 0 : d * (d >= SNOW_BARRIER_DEPTH ? 1.42 : 1.0));
}

function lookAt(game, tx, tz, ty = 0.8) {
  const p = game.state.player;
  const dx = tx - p.x;
  const dz = tz - p.z;
  const dy = ty - (p.y + 1.68);
  const horiz = Math.hypot(dx, dz);
  p.yaw = Math.atan2(dx, dz);
  p.pitch = Math.atan2(dy, Math.max(0.001, horiz));
}

function swingAndImpact(game) {
  game.state.player.swingCooldown = 0;
  game.state.player.pendingSwing = null;
  game.state.player.axeStuck = null;
  const startRes = game.performPrimarySwing();
  if (!startRes) return null;
  if (startRes.blocked) return startRes;
  if (startRes.pending) {
    let guard = 0;
    while (game.state.player.pendingSwing && guard++ < 60) {
      stepSim(game, 1 / 60);
    }
  }
  const events = game.consumeEvents();
  const fellEv = events.find((e) => e.type === 'tree_falling');
  const buckEv = events.find((e) => e.type === 'trunk_bucked');
  const splitEv = events.find((e) => e.type === 'round_split');
  const hitEv = events.find((e) => e.type === 'axe_hit');
  const bounceEv = events.find((e) => e.type === 'axe_bounce');
  const propEv = events.find((e) => e.type === 'prop_broken');
  if (bounceEv) return { hit: false, blocked: true, reason: bounceEv.reason };
  return {
    hit: Boolean(fellEv || buckEv || splitEv || hitEv || propEv),
    felled: Boolean(fellEv),
    bucked: Boolean(buckEv),
    split: Boolean(splitEv),
    pieceCount: splitEv?.pieceCount,
    isCrit: Boolean(splitEv?.isCrit),
    isCharcoal: Boolean(splitEv?.isCharcoal),
    collected: Boolean(propEv),
  };
}

/** 모탕 작업 모드에서 holdSec만큼 누르고 있다가 떼어 임팩트까지 진행 */
function blockStrike(game, holdSec) {
  const work = game.state.blockWork;
  let guard = 0;
  while (!game._isBlockWorkReady() && guard++ < 120) stepSim(game, 1 / 60);
  game.consumeEvents();
  game.pressBlockWork();
  if (work.charge) game.update(0.0001);
  let left = holdSec;
  while (left > 1e-6 && work.charge) {
    const step = Math.min(1 / 120, left);
    game.update(step);
    left -= step;
  }
  game.releaseBlockWork();
  guard = 0;
  while (game.state.blockWork.pendingStrike && guard++ < 120) game.update(1 / 120);
  return game.consumeEvents().find((e) => e.strikeGrade);
}

/** 게이지가 목표 진행률에 도달하는 홀드 시간 */
function holdFor(progress, level = 0) {
  return BALANCE.chop.blockWork.charge.chargeSec * Math.pow(progress, 1 / getChargeSpec(level).k);
}

function runQA() {
  const game = new GameController();
  const st = game.state;

  // 1. 초기 스폰 및 도달 가능 소나무 & 눈벽 차단 확인
  const spawnDepth = game.snowGrid.getDepthAtWorld(st.player.x, st.player.z);
  assert.ok(spawnDepth < SNOW_BARRIER_DEPTH, `Spawn depth (${spawnDepth.toFixed(2)}m) must be walkable`);

  st.player.x = 2.2;
  st.player.z = 2.0;
  lookAt(game, 2.2, -8.0, 1.4);
  stepSim(game, 3.0, { forward: true });
  assert.ok(st.player.z < 2.0, 'Player moved forward via WASD');
  assert.ok(st.player.z > -5.5, `Deep snow barrier (>= ${SNOW_BARRIER_DEPTH}m) blocked player (z=${st.player.z.toFixed(2)})`);
  assert.ok(st.player.snowBlockedTimer > 0, 'Snow wall hint timer triggered');

  // 2. 과충전 열기 반경 보너스 수식 (+22% max when fuel/maxFuel > 0.5) 검증
  const s1Spec = getHearthStageSpec(1);
  const rHalf = getTotalHeatRadius(1, 0, false, s1Spec.maxFuel * 0.5);
  const rFull = getTotalHeatRadius(1, 0, false, s1Spec.maxFuel);
  assert.ok(Math.abs(rHalf - 3.2) < 0.001, `At <=50% fuel, Stage 1 radius is 3.2m (got ${rHalf})`);
  assert.ok(Math.abs(rFull - 3.2 * 1.22) < 0.001, `At 100% fuel, Stage 1 radius scales +22% (got ${rFull})`);

  // 3. M2.6 임팩트 지연 동기화 · 공정 역할 분리(바닥 원목 토막내기 -> 토막만 모탕 올리기) · 뷰모델 상태 머신 검증
  game.setPrototypeSplitOverride(3); // 8등분 모드 활성화
  assert.equal(getSplitPieces(game.getActiveSplitLevel()), 8);
  assert.equal(st.player.viewmodelState, 'axe', 'Initial viewmodelState is axe');

  const tree0 = st.entities.trees[0];
  const treeDepth = getInitialSnowDepthAt(tree0.x, tree0.z, WORLD.hearthPos.x, WORLD.hearthPos.z);
  assert.ok(treeDepth < SNOW_BARRIER_DEPTH, `Starter tree #1 reachable at t=0 (depth=${treeDepth.toFixed(2)})`);
  assert.equal(tree0.species, 'pine', 'Starter tree #1 is Pine');
  assert.equal(tree0.maxHp, 90, 'Starter pine tree HP raised to 90 (9 hits with base axe)');

  st.player.x = tree0.x - 1.3;
  st.player.z = tree0.z;
  lookAt(game, tree0.x, tree0.z, 1.2);

  // 임팩트 프레임 지연 검증: 클릭 직후 데미지 미적용 -> 0.58s(Wind-up/Hold/Strike 중) 미적용 -> 임팩트 프레임(0.61s)에 데미지 반영
  game.consumeEvents();
  const firstSwingStart = game.performPrimarySwing();
  assert.equal(firstSwingStart?.pending, true, 'Primary swing schedules delayed impact frame');
  assert.equal(firstSwingStart?.mode, 'horizontal_chop', 'Standing tree triggers horizontal_chop motion');
  assert.equal(tree0.hp, 90, 'Tree HP unchanged at click t=0 before impact delay completes');
  stepSim(game, 0.58);
  assert.equal(tree0.hp, 90, 'Tree HP still unchanged during wind-up/apex hold');
  stepSim(game, 0.05);
  assert.equal(tree0.hp, 80, 'Tree HP reduced exactly on Strike impact frame (80/90)');

  let felled = false;
  for (let i = 0; i < 10; i++) {
    if (swingAndImpact(game)?.felled) {
      felled = true;
      break;
    }
  }
  assert.ok(felled, 'Standing starter pine tree felled in 9 total hits');
  stepSim(game, 1.3);
  assert.equal(st.entities.trunks.length, 1, 'WholeTrunk spawned');

  // 원목 [E] 운반 시 뷰모델이 carry_log로 전환되고 스윙이 차단되며 모탕에 올릴 수 없음 검증
  const forestTrunk = st.entities.trunks[0];
  st.player.x = forestTrunk.x - 1.0;
  st.player.z = forestTrunk.z;
  lookAt(game, forestTrunk.x, forestTrunk.z, 0.3);
  assert.equal(game.performInteract()?.action, 'pickup_trunk', 'Picked up forest trunk with [E]');
  assert.equal(st.player.viewmodelState, 'carry_log', 'Viewmodel switched to carry_log while carrying trunk');
  assert.equal(game.performPrimarySwing()?.reason, 'carrying_log', 'Axe swing blocked while carrying log');

  st.player.x = WORLD.blockPos.x - 1.2;
  st.player.z = WORLD.blockPos.z + 1.1;
  lookAt(game, WORLD.blockPos.x, WORLD.blockPos.z, 0.55);
  assert.equal(game.performInteract()?.action, 'block_reject', 'WholeTrunk cannot be placed onto Chopping Block');

  // 바닥에 내려놓은 뒤 원목 현장에서 도끼로 토막 내기(overhead_strike) 성공 검증
  lookAt(game, WORLD.blockPos.x - 5.0, WORLD.blockPos.z + 4.0, 0.1);
  st.player.x = tree0.x - 1.5;
  st.player.z = tree0.z;
  lookAt(game, tree0.x, tree0.z, 0.1);
  assert.equal(game.performInteract()?.action, 'drop_trunk', 'Dropped WholeTrunk onto ground');
  assert.equal(st.player.viewmodelState, 'axe', 'Viewmodel returned to axe after dropping trunk');

  const droppedTrunk = st.entities.trunks[0];
  st.player.x = droppedTrunk.x - 1.1;
  st.player.z = droppedTrunk.z;
  lookAt(game, droppedTrunk.x, droppedTrunk.z, surfaceY(game, droppedTrunk.x, droppedTrunk.z) + 0.3);
  let buckedOnGround = false;
  for (let i = 0; i < 4; i++) {
    const res = swingAndImpact(game);
    if (res?.bucked) {
      buckedOnGround = true;
      break;
    }
  }
  assert.ok(buckedOnGround, 'Dropped trunk bucked on ground into rounds');
  assert.ok(st.entities.rounds.length >= 2, 'Ground bucking spawned LogRounds');

  // 바닥 토막 직접 분할은 여전히 차단('must_use_block')됨을 검증
  stepSim(game, 1.5); // 튕겨 나간 토막이 땅에 멈춘 뒤 조준
  const groundRound0 = st.entities.rounds[0];
  st.player.x = groundRound0.x;
  st.player.z = groundRound0.z + 1.0;
  lookAt(game, groundRound0.x, groundRound0.z, surfaceY(game, groundRound0.x, groundRound0.z) + 0.28);
  const blockedRoundSwing = swingAndImpact(game);
  assert.equal(blockedRoundSwing?.blocked, true, 'Ground round splitting is blocked off the chopping block');
  assert.equal(blockedRoundSwing?.reason, 'must_use_block');

  // 바닥 토막을 [E]로 들어(carry_log) 모탕 위에 올리고 결 조준(빗맞음 vs 크리티컬) 검증
  assert.equal(game.performInteract()?.action, 'pickup_round', 'Picked up ground round with [E]');
  assert.equal(st.player.viewmodelState, 'carry_log', 'Viewmodel switched to carry_log while carrying round');
  st.player.x = WORLD.blockPos.x - 1.2;
  st.player.z = WORLD.blockPos.z + 1.1;
  lookAt(game, WORLD.blockPos.x, WORLD.blockPos.z, 0.55);
  assert.equal(game.performInteract()?.action, 'place_round_on_block', 'Placed carried round onto Chopping Block');
  assert.equal(st.player.viewmodelState, 'axe', 'Viewmodel restored to axe after placing round');

  const firstSeated = st.entities.rounds.find((r) => r.onBlock);
  assert.ok(firstSeated, 'First round seated on Chopping Block');

  // 해금 전 1인칭 좌클릭은 쪼개지 않고 작업 자세로 들어가 충전 시작. 홀드 자동 스윙은 무시
  lookAt(game, WORLD.blockPos.x, WORLD.blockPos.z, 0.85);
  st.player.swingCooldown = 0;
  assert.equal(game.performPrimarySwing({ auto: true }), null, 'Held auto-swing does not touch the block');
  assert.ok(game.performPrimarySwing()?.enteredBlockWork, 'Click on the block enters work mode');
  assert.ok(st.blockWork.charge, 'The same press starts charging');
  stepSim(game, 0.1);
  assert.ok(game.releaseBlockWork()?.aborted, 'Short click cannot split');
  assert.equal(firstSeated.hp, firstSeated.maxHp);
  game.exitBlockWork();

  // 쐐기 해금 후에는 게이지 없이 가벼운 2등분
  st.automation.wedgeBypassUnlocked = true;
  const lightSplit = swingAndImpact(game);
  assert.ok(lightSplit?.split && !lightSplit.isCrit, 'First-person click splits the round without a timing check');
  assert.equal(lightSplit.pieceCount, 2, 'Light click splits into 2 pieces');
  st.automation.wedgeBypassUnlocked = false;

  // 4. 0.7초 수거 유예 시간 & 자동 수거(Auto-Collect) 확인 & carry_wood 뷰모델 전환 검증
  stepSim(game, 0.35);
  assert.equal(st.player.carryFirewood.length, 0, 'Pickup delayed during 0.7s bounce grace window');
  stepSim(game, 0.45, { forward: true });
  stepSim(game, 0.7);
  assert.ok(st.player.carryFirewood.length >= 2, `Auto-collect pulled ground woodPieces after 0.7s delay (carried=${st.player.carryFirewood.length})`);
  assert.equal(st.player.viewmodelState, 'carry_wood', 'Viewmodel switched to carry_wood when carrying firewood');

  // 남은 바닥 토막 정리 후 두 번째 소나무 벌목 -> 현장 토막내기 -> 토막 [E] 운반 -> 모탕 위 8등분 크리티컬 검증
  st.entities.rounds = [];
  const tree1 = st.entities.trees[1];
  st.player.x = tree1.x - 1.3;
  st.player.z = tree1.z;
  lookAt(game, tree1.x, tree1.z, 1.2);
  for (let i = 0; i < 10; i++) {
    if (swingAndImpact(game)?.felled) break;
  }
  stepSim(game, 1.3);
  const trunk2 = st.entities.trunks[0];
  assert.ok(trunk2, 'Second WholeTrunk spawned');
  st.player.x = trunk2.x;
  st.player.z = trunk2.z + 1.35;
  lookAt(game, trunk2.x, trunk2.z, surfaceY(game, trunk2.x, trunk2.z) + 0.3);
  for (let i = 0; i < 4; i++) {
    if (swingAndImpact(game)?.bucked) break;
  }
  assert.ok(st.entities.rounds.length >= 1, 'Second trunk (Birch) bucked on ground into rounds');

  stepSim(game, 1.5);
  const secondRound0 = st.entities.rounds[0];
  st.player.x = secondRound0.x;
  st.player.z = secondRound0.z + 1.25;
  lookAt(game, secondRound0.x, secondRound0.z, surfaceY(game, secondRound0.x, secondRound0.z) + 0.28);
  assert.equal(game.performInteract()?.action, 'pickup_round', 'Picked up round from ground');

  st.player.x = WORLD.blockPos.x - 1.2;
  st.player.z = WORLD.blockPos.z + 1.1;
  lookAt(game, WORLD.blockPos.x, WORLD.blockPos.z, 0.55);
  assert.equal(game.performInteract()?.action, 'place_round_on_block', 'Placed carried round onto Chopping Block');

  const seatedRound = st.entities.rounds.find((r) => r.onBlock);
  assert.ok(seatedRound, 'Carried round seated on Chopping Block');

  lookAt(game, WORLD.blockPos.x, WORLD.blockPos.z, 0.85);
  assert.equal(game.performInteract()?.action, 'enter_block_work');
  const blockSplit = blockStrike(game, holdFor(0.78));
  assert.equal(blockSplit?.strikeGrade, 'perfect');
  assert.equal(blockSplit.type, 'round_split', 'Perfect strike splits the round in one hit');
  assert.equal(blockSplit.pieceCount, 8, 'Perfect strike yields upgraded 8 pieces');
  assert.ok(st.resources.resin > 0, 'Perfect strike dropped Golden Resin');
  game.exitBlockWork();

  // 6. 동적 열원 프롬프트(Stage 1 -> Stage 2) 및 연료/장작 동시 적립 검증
  stepSim(game, 1.3);
  st.player.x = WORLD.hearthPos.x + 1.4;
  st.player.z = WORLD.hearthPos.z + 1.0;
  lookAt(game, WORLD.hearthPos.x, WORLD.hearthPos.z, 0.6);
  const s1Target = game.updateTargetRaycast();
  assert.ok(s1Target?.prompt === '[E] 화로', `Stage 1 prompt dynamic check: ${s1Target?.prompt}`);

  const fuelBefore = st.hearth.currentFuel;
  const fwBefore = st.resources.firewood;
  assert.equal(game.performInteract()?.action, 'feed_hearth', 'Tossed firewood into hearth');
  stepSim(game, 1.0);
  assert.ok(st.hearth.currentFuel > fuelBefore, 'currentFuel increased');
  assert.ok(st.resources.firewood > fwBefore, 'resources.firewood increased simultaneously');

  // Stage 2 개축 후 동적 프롬프트 검증
  st.hearth.yardStonesCollected = 3;
  st.resources.firewood = 200;
  assert.ok(game.rebuildHearth(), 'Rebuilt to Stage 2 Stone Hearth');
  st.player.carryFirewood.push({ tier: 1, fuel: 4, isCrit: false, isGolden: false });
  const s2Target = game.updateTargetRaycast();
  assert.ok(s2Target?.prompt === '[E] 화로', `Stage 2 prompt dynamic check: ${s2Target?.prompt}`);

  // 7. 해빙 진행 검증
  const thawBefore = st.world.thawRatio;
  stepSim(game, 10.0);
  assert.ok(st.world.thawRatio > thawBefore, 'thawRatio increased');

  const haulDef = UPGRADES.find((u) => u.id === 'haul_capacity');
  const midCost = getUpgradeCost(haulDef, Math.floor(haulDef.maxLevel / 2));
  assert.ok(midCost.scrap > 0, 'Mid+ upgrade compound cost active');

  assert.ok(game.buyUpgrade('boot_speed'));

  // ==================== MILESTONE 2 v2 CHECKS ====================

  // 8. Zone 1~4 월드 엔티티 밀도 · 안전 반경(9.5m) · 나무 간격(4.0m) · Zone 1~3 고철 20+ 검증
  assert.equal(st.entities.trees.length, 40, '36 common + 4 rare trees across Zones 1-4');
  for (const t of st.entities.trees) {
    const dist = Math.hypot(t.x - WORLD.hearthPos.x, t.z - WORLD.hearthPos.z);
    assert.ok(dist >= WORLD.yardSafeRadius, `Tree #${t.id} outside yard safe radius >= ${WORLD.yardSafeRadius}m (got ${dist.toFixed(2)}m)`);
  }
  for (let i = 0; i < st.entities.trees.length; i++) {
    for (let j = i + 1; j < st.entities.trees.length; j++) {
      const a = st.entities.trees[i];
      const b = st.entities.trees[j];
      const sep = Math.hypot(a.x - b.x, a.z - b.z);
      assert.ok(sep >= WORLD.minTreeSpacing, `Trees #${a.id} & #${b.id} spacing >= ${WORLD.minTreeSpacing}m (got ${sep.toFixed(2)}m)`);
    }
  }
  const scrapProps = st.entities.props.filter((p) => p.type === 'scrap');
  const z13ScrapProps = scrapProps.filter((p) => Math.hypot(p.x - WORLD.hearthPos.x, p.z - WORLD.hearthPos.z) <= 32.5);
  const canisterProps = st.entities.props.filter((p) => p.type === 'canister');
  const crateProps = st.entities.props.filter((p) => p.type === 'crate');
  assert.ok(z13ScrapProps.length >= 20, `Expected >= 20 scrap veins in Zones 1-3 (got ${z13ScrapProps.length})`);
  assert.ok(canisterProps.length >= 7, `Expected >= 7 canisters (got ${canisterProps.length})`);
  assert.equal(crateProps.length, 5, '5 buried supply crates');

  // 9. 해빙토 위 침엽수 새싹 자연 재생 (Sapling Regrowth)
  assert.equal(tree0.state, 'stump', 'Felled starter tree starts as stump');
  game.snowGrid.applyExplosionBlast(tree0.x, tree0.z, 3.0, 40.0);
  st.upgrades.tree_regrow = 5;
  stepSim(game, 1.5);
  assert.ok(tree0.regrowProgress > 0, `Stump regrowProgress advancing (${tree0.regrowProgress.toFixed(2)})`);
  for (let s = 0; s < 35 && tree0.state !== 'standing'; s++) {
    stepSim(game, 1.0);
  }
  assert.equal(tree0.state, 'standing', 'Regrown stump restored to standing tree');
  assert.equal(tree0.hp, tree0.maxHp, 'Regrown tree HP restored');

  // 10. 고철 광맥 채굴 (Scrap Mining)
  const scrap0 = scrapProps.find((p) => !p.collected);
  assert.ok(scrap0, 'Available scrap vein exists');
  game.snowGrid.applyExplosionBlast(scrap0.x, scrap0.z, 3.5, 45.0);
  stepSim(game, 0.2);
  assert.ok(scrap0.revealed, 'Scrap vein revealed after snow melt');
  const scrapGy = getGroundElevation(scrap0.x, scrap0.z);
  st.player.x = scrap0.x;
  st.player.z = scrap0.z + 1.3;
  lookAt(game, scrap0.x, scrap0.z, scrapGy + 0.32);
  let scrapCollected = false;
  for (let i = 0; i < 10; i++) {
    const hit = swingAndImpact(game);
    if (hit?.collected || scrap0.collected) {
      scrapCollected = true;
      break;
    }
  }
  assert.ok(scrapCollected && scrap0.collected, 'Scrap vein broken by axe');
  stepSim(game, 1.3);
  assert.ok(st.resources.scrap > 0, 'Scrap mineralShards auto-collected and credited');

  // 10-1. 고철 재생: 플레이어가 비키면 240초 뒤 더 많은 매장량으로 되살아남
  const scrapBase = scrap0.amount;
  delete scrap0.respawnSec; // 재생이 없던 세이브
  stepSim(game, 241);
  assert.ok(scrap0.collected, 'Vein waits while the player stands on it');
  st.player.x += 4;
  stepSim(game, 0.1);
  assert.ok(!scrap0.collected && scrap0.revealed && scrap0.hp === scrap0.maxHp, 'Scrap vein respawned');
  assert.equal(scrap0.amount, Math.floor(scrapBase * 1.15), 'Respawned vein is richer');
  scrap0.collected = true;

  // 11. Stage 3 주철 난로 + 비콘 & Stage 4 용광로 + 강철 주괴 제련 + 모루 [E] 제련
  st.resources.scrap = Math.max(st.resources.scrap, 260);
  st.resources.firewood = Math.max(st.resources.firewood, 400);
  st.resources.resin = Math.max(st.resources.resin, 40);
  assert.ok(game.rebuildHearth(), 'Rebuilt to Stage 3 Cast-Iron Stove');
  assert.equal(st.hearth.stage, 3);
  assert.ok(game.placeBeacon(), 'Stage 3 beacon placed');
  assert.equal(st.hearth.beacons.length, 1);

  assert.ok(game.rebuildHearth(), 'Rebuilt to Stage 4 Outdoor Forge');
  assert.equal(st.hearth.stage, 4);

  const s4Recipe = getSmeltRecipe(4, st.relics);
  assert.equal(s4Recipe.scrapCost, 5);
  assert.equal(s4Recipe.fuelCost, 80);

  st.hearth.currentFuel = Math.max(st.hearth.currentFuel, 320);
  st.resources.scrap = Math.max(st.resources.scrap, 30);
  assert.ok(game.canSmeltSteel(1).can, 'canSmeltSteel(1) true at Stage 4');
  assert.equal(game.smeltSteel(2), 2, 'Smelted 2 steel ingots');
  assert.equal(st.resources.steel, 2);
  assert.equal(st.stats.totalSteelSmelted, 2);

  // 3D 강화소(WORLD.anvilPos) [E] 열기 & Stage 4 용광로(WORLD.hearthPos) [E] 강철 제련 검증
  const aGy = getGroundElevation(WORLD.anvilPos.x, WORLD.anvilPos.z);
  st.player.x = WORLD.anvilPos.x;
  st.player.z = WORLD.anvilPos.z + 1.45;
  lookAt(game, WORLD.anvilPos.x, WORLD.anvilPos.z, aGy + 0.95);
  const anvilRay = game.updateTargetRaycast();
  assert.equal(anvilRay?.kind, 'forge_station', `Anvil Forge Station raycast resolved kind=forge_station (got ${anvilRay?.kind})`);
  assert.equal(game.performInteract()?.action, 'open_forge_modal', 'Opened Forge Modal via 3D Forge Station [E]');

  const hGy = getGroundElevation(WORLD.hearthPos.x, WORLD.hearthPos.z);
  st.player.carryFirewood = [];
  st.player.x = WORLD.hearthPos.x + 1.5;
  st.player.z = WORLD.hearthPos.z + 1.1;
  lookAt(game, WORLD.hearthPos.x, WORLD.hearthPos.z, hGy + 0.7);
  const s4HearthRay = game.updateTargetRaycast();
  assert.equal(s4HearthRay?.kind, 'smelt', `Stage 4 Hearth raycast resolved kind=smelt (got ${s4HearthRay?.kind})`);
  assert.equal(game.performInteract()?.action, 'smelt_steel', 'Smelted steel at Stage 4 Furnace with [E]');
  assert.equal(st.resources.steel, 3);

  // 12. 생존 보급상자 유물 3택 + 유물 패시브 보정 검증
  const crate0 = crateProps.find((p) => !p.collected);
  assert.ok(crate0, 'Supply crate available');
  game.snowGrid.applyExplosionBlast(crate0.x, crate0.z, 3.5, 45.0);
  stepSim(game, 0.2);
  const crateChoices = game.openSupplyCrate(crate0);
  assert.equal(crateChoices.length, 3, 'Supply crate offers 3 relic choices');
  assert.ok(crateChoices.every((id) => RELICS.some((r) => r.id === id)), 'Every choice exists in RELICS');
  assert.ok(game.chooseRelic(crateChoices[0]), 'Chose first relic');
  assert.equal(st.pendingRelicChoices.length, 0);
  assert.ok(st.relics.includes(crateChoices[0]));

  if (!st.relics.includes('relic_slag_crucible')) st.relics.push('relic_slag_crucible');
  if (!st.relics.includes('relic_bellows')) st.relics.push('relic_bellows');
  assert.equal(getSmeltRecipe(4, st.relics).scrapCost, 4, 'relic_slag_crucible reduces Stage 4 scrap cost to 4');
  assert.equal(getSmeltRecipe(5, st.relics).scrapCost, 3, 'Stage 5 + relic_slag_crucible reduces scrap cost to 3');
  assert.ok(
    getTotalHeatPower(4, 0, 200, ['relic_bellows']) > getTotalHeatPower(4, 0, 200, []),
    'relic_bellows increases total heat power'
  );

  // 13. 매몰 가스통 BFS 연쇄 폭발 검증
  const chainA = { id: game.nextEntityId++, type: 'canister', x: 2.0, z: -12.0, revealDepth: 1.0, revealed: true, collected: false, hp: 12, maxHp: 12, amount: 1 };
  const chainB = { id: game.nextEntityId++, type: 'canister', x: 5.5, z: -12.0, revealDepth: 1.0, revealed: true, collected: false, hp: 12, maxHp: 12, amount: 1 };
  st.entities.props.push(chainA, chainB);
  game.snowGrid.applyExplosionBlast(chainB.x, chainB.z, 3.0, 40.0);
  game._detonateCanister(chainA);
  assert.equal(chainA.collected, true, 'Primary canister detonated');
  assert.equal(chainB.collected, true, 'Adjacent canister chain-detonated via BFS');

  // 14. 자동 쐐기 (auto_wedge) & 레일 수레 (auto_cart) 자동화 틱 검증
  st.upgrades.auto_wedge = 4;
  st.upgrades.auto_cart = 4;
  st.entities.rounds = [
    {
      id: game.nextEntityId++,
      x: WORLD.blockPos.x,
      z: WORLD.blockPos.z,
      tier: 1,
      isGoldenGiant: false,
      grainAngle: 0,
      hp: 25,
      maxHp: 25,
      onBlock: true,
    },
  ];
  // 플레이어를 멀리 이동시켜 auto-collect 간섭 없이 auto_cart 투입 확인
  st.player.x = 7.5;
  st.player.z = 7.5;
  const earnedBeforeAuto = st.stats.totalFirewoodEarned;
  stepSim(game, 6.0);
  assert.equal(st.entities.rounds.length, 0, 'auto_wedge split round seated on block');
  assert.ok(
    st.stats.totalFirewoodEarned > earnedBeforeAuto,
    `auto_cart tossed split firewood into hearth (+${st.stats.totalFirewoodEarned - earnedBeforeAuto})`
  );

  // 15. Stage 5 산업용 증기 보일러 개축 + Zone 4 산문 빙벽 돌파 도보 탈출
  st.resources.steel = Math.max(st.resources.steel, 65);
  st.resources.resin = Math.max(st.resources.resin, 130);
  assert.ok(game.rebuildHearth(), 'Rebuilt to Stage 5 Industrial Steam Boiler');
  assert.equal(st.hearth.stage, 5);

  for (let b = 0; b < 6; b++) {
    game.snowGrid.applyExplosionBlast(0, -33.2, 7.5, 250.0);
  }
  stepSim(game, 0.25);
  assert.ok(st.world.gateIceRatio <= 0.12, `Mountain gate ice melted (gateIceRatio=${st.world.gateIceRatio.toFixed(3)})`);
  st.player.x = 0;
  st.player.z = -35.5;
  stepSim(game, 0.25);
  assert.equal(st.world.escaped, true, 'Zone 4 Mountain Gate escape triggered');

  // 16. 저장 / 복원 검증
  assert.ok(game.saveToStorage());
  const restored = new GameController();
  assert.ok(restored.loadFromStorage());
  assert.equal(restored.state.upgrades.boot_speed, 1);
  assert.equal(restored.state.hearth.stage, 5);
  assert.equal(restored.state.relics.length, st.relics.length);
  assert.equal(restored.state.world.escaped, true);

  // 17. resetStorage() 전체 초기화 검증
  assert.equal(game.resetStorage(), true);
  assert.equal(globalThis.localStorage.getItem('snowbound_hearth_save_v2'), null, 'Saved storage cleared on reset');
  assert.equal(game.state.hearth.stage, 1, 'Hearth stage reset to 1');
  assert.equal(game.state.resources.firewood, 0, 'Firewood reset to 0');
  assert.equal(game.state.resources.steel, 0, 'Steel reset to 0');
  assert.equal(game.state.relics.length, 0, 'Relics reset to empty');
  assert.equal(game.state.world.escaped, false, 'Escaped state reset to false');
  assert.ok(game.consumeEvents().some((e) => e.type === 'game_reset'), 'game_reset event emitted');

  // 18. M2.6/M2.7 수식/물리/프롬프트/펄스 검증
  // 18-a. 4종 수종 나무 체력 대폭 상향 & 거대 황금 고목 Zone 연동 체력 수식 검증
  assert.equal(getTreeMaxHp(1, false, 1, 'pine'), 90, 'T=1 pine tree HP is 90 (9 hits)');
  assert.equal(getTreeMaxHp(1, false, 1, 'oak'), 162, 'T=1 oak tree HP is 162 (17 hits)');
  assert.equal(getTreeMaxHp(1, false, 1, 'birch'), 59, 'T=1 birch tree HP is 59 (6 hits)');
  assert.equal(getTreeMaxHp(1, false, 1, 'deadwood'), 50, 'T=1 deadwood tree HP is 50 (5 hits)');
  const goldenZ1TreeHp = getTreeMaxHp(4, true, 1, 'pine');
  const goldenZ1RoundHp = getRoundMaxHp(4, true, 1, 'pine');
  assert.ok(goldenZ1TreeHp >= 160 && goldenZ1TreeHp <= 200, `Zone 1 golden giant tree HP in [160,200] (got ${goldenZ1TreeHp})`);
  assert.ok(goldenZ1RoundHp >= 20 && goldenZ1RoundHp <= 25, `Zone 1 golden giant round HP in [20,25] (got ${goldenZ1RoundHp})`);
  assert.ok(
    getTreeMaxHp(4, true, 4, 'pine') > getTreeMaxHp(4, true, 2, 'pine') && getTreeMaxHp(4, true, 2, 'pine') > goldenZ1TreeHp,
    'Golden giant HP scales progressively across Zones 1-4'
  );

  // 18-b. FOV(75~78), 사거리(3.8m), 수평 충돌 밀어내기(0.85~1.1m) 검증
  assert.equal(PLAYER.reach, 3.8, 'Axe/interact reach expanded to 3.8m');
  assert.ok(PLAYER.fov >= 75 && PLAYER.fov <= 78, `FOV widened to ${PLAYER.fov} deg`);
  const tNear = game.state.entities.trees[0];
  game.state.player.x = tNear.x - 0.35;
  game.state.player.z = tNear.z;
  stepSim(game, 0.05);
  assert.ok(
    Math.hypot(game.state.player.x - tNear.x, game.state.player.z - tNear.z) >= 0.85,
    'Player horizontally pushed out from standing tree trunk (>= 0.85m)'
  );

  // 18-c. 바닥 원목 HP 프롬프트 & 6s 장작 투입 반경 확장 펄스 검증
  const groundTrunkX = WORLD.blockPos.x - 2.0;
  const groundTrunkZ = WORLD.blockPos.z + 2.0;
  game.state.entities.trunks.push({
    id: game.nextEntityId++,
    x: groundTrunkX,
    z: groundTrunkZ,
    rotY: 0,
    tier: 1,
    isGoldenGiant: true,
    roundsLeft: 4,
    maxHp: 24,
  });
  game.state.player.x = groundTrunkX - 1.4;
  game.state.player.z = groundTrunkZ;
  const trkGy = getGroundElevation(groundTrunkX, groundTrunkZ);
  lookAt(game, groundTrunkX, groundTrunkZ, trkGy + 0.3);
  const trunkRay = game.updateTargetRaycast();
  assert.ok(trunkRay?.prompt === '[좌클릭] 절단 [E] 운반', `Trunk prompt: ${trunkRay?.prompt}`);

  game.state.player.carryFirewood.push({ tier: 1, fuel: 4, isCrit: false, isGolden: false });
  game.state.player.x = WORLD.hearthPos.x + 1.4;
  game.state.player.z = WORLD.hearthPos.z + 1.0;
  lookAt(game, WORLD.hearthPos.x, WORLD.hearthPos.z, 0.6);
  assert.equal(game.performInteract()?.action, 'feed_hearth');
  stepSim(game, 0.5);
  assert.ok(game.state.hearth.stokePulseTimer > 5.0, 'Stoking firewood activates 6s radius expansion pulse');
  const rBase = getTotalHeatRadius(1, 0, false, game.state.hearth.currentFuel, 0);
  const rPulsed = getTotalHeatRadius(1, 0, false, game.state.hearth.currentFuel, game.state.hearth.stokePulseTimer);
  assert.ok(rPulsed > rBase * 1.1, `Heat radius expanded by stoke pulse (${rBase.toFixed(2)}m -> ${rPulsed.toFixed(2)}m)`);

  // 18-d. 화강암 돌 도끼 타격 채굴 & 파편 회수 검증 ([E] 줍기 불가 확인)
  const stone0 = game.state.entities.props.find((pr) => pr.type === 'stone' && !pr.collected);
  assert.ok(stone0, 'Granite stone prop present after reset');
  game.snowGrid.applyExplosionBlast(stone0.x, stone0.z, 3.0, 45.0);
  stepSim(game, 0.2);
  const stGy = getGroundElevation(stone0.x, stone0.z);
  game.state.player.x = stone0.x;
  game.state.player.z = stone0.z + 1.25;
  lookAt(game, stone0.x, stone0.z, stGy + 0.3);
  const stoneRay = game.updateTargetRaycast();
  assert.ok(stoneRay?.prompt === '[좌클릭] 돌', `Stone prompt: ${stoneRay?.prompt}`);
  assert.equal(game.performInteract(), null, 'Stone cannot be picked up directly with [E]');
  for (let i = 0; i < 6 && !stone0.collected; i++) {
    swingAndImpact(game);
  }
  assert.equal(stone0.collected, true, 'Granite stone shattered by axe swings');
  stepSim(game, 1.3);
  assert.equal(game.state.hearth.yardStonesCollected, 1, 'Stone shards auto-collected to yardStonesCollected');

  // 19. Batch B: 1단계 3D 강화소 [E] 상호작용 · 남은 설원 면적(m2) 감소 · 업그레이드 메타 검증
  const fGy = getGroundElevation(WORLD.anvilPos.x, WORLD.anvilPos.z);
  game.state.player.x = WORLD.anvilPos.x;
  game.state.player.z = WORLD.anvilPos.z + 1.45;
  lookAt(game, WORLD.anvilPos.x, WORLD.anvilPos.z, fGy + 0.95);
  const s1ForgeRay = game.updateTargetRaycast();
  assert.equal(s1ForgeRay?.kind, 'forge_station', 'Stage 1 Forge Station reachable and interactive');
  assert.ok(s1ForgeRay?.prompt === '[E] 강화소', `Forge prompt check: ${s1ForgeRay?.prompt}`);
  assert.equal(game.performInteract()?.action, 'open_forge_modal');

  assert.ok(game.state.world.totalSnowAreaM2 > 0, `Total snow area calculated (${game.state.world.totalSnowAreaM2.toFixed(1)} m2)`);
  const areaBefore = game.state.world.remainingSnowAreaM2;
  assert.ok(areaBefore > 0 && areaBefore <= game.state.world.totalSnowAreaM2);
  game.snowGrid.applyExplosionBlast(0, -5.0, 5.0, 45.0);
  stepSim(game, 0.2);
  assert.ok(game.state.world.remainingSnowAreaM2 < areaBefore, `Remaining snow area decreased (${areaBefore.toFixed(1)} -> ${game.state.world.remainingSnowAreaM2.toFixed(1)} m2)`);

  for (const u of UPGRADES) {
    assert.ok(u.icon && u.icon.length > 0, `Upgrade ${u.id} has icon`);
    assert.ok(u.desc.length <= 15, `Upgrade ${u.id} desc concise <= 15 chars (${u.desc.length}: ${u.desc})`);
  }

  // 20. Batch 2: 화구 문 개폐 · 4단계 도끼 진화 · 폭염 8초 피버 검증
  assert.equal(BALANCE.chop.pickupDelaySec, 0.7, 'Pickup delay configured to 0.7s');
  assert.deepEqual(
    [getAxeVisualTier(0), getAxeVisualTier(3), getAxeVisualTier(8), getAxeVisualTier(15)],
    [0, 1, 2, 3],
    'Axe visual evolution tiers resolve at Lv 0/3/8/15'
  );
  // Stage 3 화구 문 개폐 & 화구 좌표 포물선 투척 & 8초 화염 도끼 피버 검증
  game.state.hearth.stage = 3;
  game.state.hearth.overdriveGauge = 100;
  game.state.hearth.heatWaveTimer = 0;
  assert.equal(game.triggerHeatWave(), true, '[Q] Heat Wave triggered at Stage 3');
  assert.equal(game.state.player.flameAxeFeverTimer, 8.0, '8s Flame Axe Fever activated');

  const feverTree = game.state.entities.trees[2];
  feverTree.state = 'standing';
  feverTree.hp = 50;
  feverTree.maxHp = 50;
  game.state.player.x = feverTree.x - 1.4;
  game.state.player.z = feverTree.z;
  lookAt(game, feverTree.x, feverTree.z, getGroundElevation(feverTree.x, feverTree.z) + 1.1);
  swingAndImpact(game);
  assert.equal(feverTree.hp, 35, 'Flame Axe Fever deals +50% tree damage (15 dmg)');

  game.state.entities.rounds = [
    { id: game.nextEntityId++, x: WORLD.blockPos.x, z: WORLD.blockPos.z, tier: 1, isGoldenGiant: false, hp: 10, maxHp: 10, grainAngle: 0, onBlock: true },
  ];
  game.state.player.x = WORLD.blockPos.x;
  game.state.player.z = WORLD.blockPos.z - 1.35;
  lookAt(game, WORLD.blockPos.x, WORLD.blockPos.z, getGroundElevation(WORLD.blockPos.x, WORLD.blockPos.z) + 0.85);
  game.state.player.swingCooldown = 0;
  game.state.automation.wedgeBypassUnlocked = true;
  const feverSplit = swingAndImpact(game);
  assert.equal(feverSplit?.isCharcoal, true, 'Fever split creates charcoal firewood');

  game.state.player.carryFirewood = [{ tier: 1, fuel: 6, isCrit: false, isGolden: false, isCharcoal: true }];
  game.state.player.x = WORLD.hearthPos.x + 1.5;
  game.state.player.z = WORLD.hearthPos.z + 1.3;
  lookAt(game, WORLD.hearthPos.x, WORLD.hearthPos.z, getGroundElevation(WORLD.hearthPos.x, WORLD.hearthPos.z) + 0.7);
  game.consumeEvents();
  assert.equal(game.performInteract()?.action, 'feed_hearth');
  assert.ok(game.state.hearth.fireboxDoorTimer > 0, 'Stage 3 firebox door opens on feed_hearth');
  stepSim(game, 2.0);
  const doorClosedEv = game.consumeEvents().some((e) => e.type === 'firebox_closed');
  assert.equal(doorClosedEv, true, 'Firebox door closed event emitted after throw completes');

  // 21. save-systems 스킬 검증: v3 저장 · 백업 회전(.bak) 손상 복구 · v1->v3 마이그레이션 · 미래 버전 거부
  game.resetStorage();
  game.state.resources.firewood = 123;
  assert.equal(game.saveToStorage(), true);
  const savedV2 = JSON.parse(globalThis.localStorage.getItem('snowbound_hearth_save_v2'));
  assert.equal(savedV2.saveVersion, 5, 'Saved payload stamped with integer saveVersion=5');

  // 두 번째 저장 -> 첫 번째 세이브(123)가 .bak에 회전 보관됨
  game.state.resources.firewood = 456;
  assert.equal(game.saveToStorage(), true);
  assert.ok(globalThis.localStorage.getItem('snowbound_hearth_save_v2_bak'), 'Backup save slot populated on second save');

  // 주 세이브 JSON 손상 시 .bak에서 자동 복구 확인
  globalThis.localStorage.setItem('snowbound_hearth_save_v2', '{"saveVersion":3,"state":');
  const recovered = new GameController();
  assert.equal(recovered.loadFromStorage(), true, 'Recovered from backup slot when primary save truncated');
  assert.equal(recovered.state.resources.firewood, 123, 'Backup state preserved previous valid save');

  // saveVersion 및 tree.species 없는 구 v1 세이브 마이그레이션(1 -> 3, 4종 수종 복원) 검증
  delete savedV2.saveVersion;
  savedV2.state.resources.firewood = 777;
  savedV2.state.entities.trunks = [{ id: 999, x: 1, z: 1, rotY: 0, tier: 1, hp: 10, maxHp: 10, onBlock: true }];
  for (const lt of savedV2.state.entities.trees) {
    lt.species = 'pine';
    delete lt.stumpHp;
    delete lt.maxStumpHp;
  }
  globalThis.localStorage.setItem('snowbound_hearth_save_v2', JSON.stringify(savedV2));
  const migrated = new GameController();
  assert.equal(migrated.loadFromStorage(), true, 'Legacy save migrated to v3');
  assert.equal(migrated.state.resources.firewood, 777);
  assert.equal(migrated.state.entities.trunks[0].onBlock, undefined, 'Legacy trunk.onBlock cleaned during migration');
  const migratedSpecies = new Set(migrated.state.entities.trees.map((t) => t.species));
  assert.ok(migratedSpecies.has('birch') && migratedSpecies.has('oak') && migratedSpecies.has('deadwood'), 'Legacy save trees migrated to 4 species');

  // 미래 버전(v99) 세이브 거부 검증
  savedV2.saveVersion = 99;
  globalThis.localStorage.setItem('snowbound_hearth_save_v2', JSON.stringify(savedV2));
  const futureGuard = new GameController();
  assert.equal(futureGuard.loadFromStorage(), false, 'Newer saveVersion=99 refused safely');
  assert.equal(futureGuard.state.resources.firewood, 0, 'Refused newer save did not partially mutate state');

  // v3 세이브(비버 없음) -> v4 마이그레이션: 진행 손실 없이 비버 상태만 추가
  const savedV3 = JSON.parse(JSON.stringify(savedV2));
  savedV3.saveVersion = 3;
  delete savedV3.state.beavers;
  savedV3.state.resources.firewood = 555;
  globalThis.localStorage.setItem('snowbound_hearth_save_v2', JSON.stringify(savedV3));
  const migratedV4 = new GameController();
  assert.equal(migratedV4.loadFromStorage(), true, 'v3 save migrated to v4');
  assert.equal(migratedV4.state.resources.firewood, 555, 'v3 -> v4 keeps progress');
  assert.deepEqual(
    { rescued: migratedV4.state.beavers.rescued, count: migratedV4.state.beavers.count, units: migratedV4.state.beavers.units.length },
    { rescued: false, count: 0, units: 0 },
    'v3 -> v4 injects empty beaver crew',
  );
  assert.deepEqual(migratedV4.state.beavers.upgrades, { crewCount: 0, steelTeeth: 0, leatherHarness: 0, brassHelmet: 0 });

  // 22. M2.7 Step 1/4: 3대 버그 수정 · 4종 수종 · 그루터기 제거 · 지형 스무딩 검증
  game.resetStorage();

  // 22-a. 모탕 분할 조각이 도끼 방향의 양옆으로 절반씩 갈라지고, 카메라 쪽으로 날아오지 않는지 검증
  const countSplitSides = (pieces, grain) => {
    const sides = pieces.map((wp) => Math.sign((wp.x - WORLD.blockPos.x) * Math.cos(grain) - (wp.z - WORLD.blockPos.z) * Math.sin(grain)));
    return [sides.filter((v) => v > 0).length, sides.filter((v) => v < 0).length];
  };
  game.setPrototypeSplitOverride(3); // 8등분
  game.state.entities.woodPieces = [];
  game.state.entities.rounds = [
    { id: game.nextEntityId++, x: WORLD.blockPos.x, z: WORLD.blockPos.z, tier: 1, species: 'pine', isGoldenGiant: false, hp: 10, maxHp: 10, grainAngle: 0, onBlock: true },
  ];
  game.state.player.x = WORLD.blockPos.x - 1.35;
  game.state.player.z = WORLD.blockPos.z + 0.4;
  lookAt(game, WORLD.blockPos.x, WORLD.blockPos.z, getGroundElevation(WORLD.blockPos.x, WORLD.blockPos.z) + 0.85);
  assert.equal(game.performInteract()?.action, 'enter_block_work');
  blockStrike(game, holdFor(0.78));
  game.exitBlockWork();
  assert.equal(game.state.entities.woodPieces.length, 8, '8 wood pieces spawned from block split');
  const awayDx1 = WORLD.blockPos.x - game.state.player.x;
  const awayDz1 = WORLD.blockPos.z - game.state.player.z;
  const awayLen1 = Math.hypot(awayDx1, awayDz1);
  assert.deepEqual(countSplitSides(game.state.entities.woodPieces, game.state.player.yaw), [4, 4], 'Pieces split evenly to both sides of the axe');
  for (const wp of game.state.entities.woodPieces) {
    const toAway = (wp.vx * awayDx1 + wp.vz * awayDz1) / awayLen1;
    assert.ok(toAway >= 0.2, `Perfect fan never launches toward the player (${toAway.toFixed(3)})`);
  }
  assert.equal(game.state.entities.woodPieces[0].y, game.state.entities.woodPieces[7].y, 'Pieces wait together while the round opens');
  game.consumeEvents();
  stepSim(game, 1.3);
  assert.ok(game.consumeEvents().some((e) => e.type === 'wood_landed'), 'Landing pieces emit wood_landed');

  game.state.entities.woodPieces = [];
  game.state.entities.rounds = [
    { id: game.nextEntityId++, x: WORLD.blockPos.x, z: WORLD.blockPos.z, tier: 1, species: 'oak', isGoldenGiant: false, hp: 10, maxHp: 10, grainAngle: 0.4, onBlock: true },
  ];
  game.state.player.x = WORLD.blockPos.x + 1.25;
  game.state.player.z = WORLD.blockPos.z - 0.5;
  lookAt(game, WORLD.blockPos.x, WORLD.blockPos.z, getGroundElevation(WORLD.blockPos.x, WORLD.blockPos.z) + 0.85);
  game.state.automation.wedgeBypassUnlocked = true;
  game.state.player.swingCooldown = 0;
  swingAndImpact(game);
  const [sideA, sideB] = countSplitSides(game.state.entities.woodPieces, game.state.player.yaw);
  assert.ok(sideA > 0 && sideA === sideB, 'First-person pieces split evenly to both sides of the axe');

  // 22-b. 앞마당 안전 반경(9.5m) 및 시설 주변 3.5m 이격 내 자연 재생 차단 검증
  assert.equal(game.isSafeTreeSpawnPosition(WORLD.blockPos.x + 1.5, WORLD.blockPos.z), false, 'Near block is unsafe for tree regrow');
  assert.equal(game.isSafeTreeSpawnPosition(WORLD.anvilPos.x - 1.5, WORLD.anvilPos.z), false, 'Near anvil is unsafe for tree regrow');
  assert.equal(game.isSafeTreeSpawnPosition(WORLD.hearthPos.x + 3.0, WORLD.hearthPos.z), false, 'Inside yard safe radius is unsafe for regrow');
  const unsafeStump = {
    id: game.nextEntityId++,
    x: WORLD.blockPos.x + 1.2,
    z: WORLD.blockPos.z + 1.0,
    tier: 1,
    species: 'pine',
    isGoldenGiant: false,
    hp: 0,
    maxHp: 90,
    stumpHp: 18,
    maxStumpHp: 18,
    state: 'stump',
    regrowProgress: 0.9,
  };
  game.state.entities.trees.push(unsafeStump);
  game.state.upgrades.tree_regrow = 5;
  stepSim(game, 25.0);
  assert.equal(unsafeStump.state, 'stump', 'Unsafe stump near chopping block never regrows into standing tree');
  assert.equal(unsafeStump.regrowProgress, 0, 'Unsafe stump regrowProgress stays reset to 0');
  game.state.entities.trees.pop();

  // 22-c. 4종 수종 다양성 및 스탯 공식 검증 (pine / birch / oak / deadwood)
  const speciesSet = new Set(game.state.entities.trees.map((t) => t.species));
  for (const sp of ['pine', 'birch', 'oak', 'deadwood']) {
    assert.ok(speciesSet.has(sp), `World contains tree species '${sp}'`);
  }
  assert.ok(getRoundsPerTrunk(1, 'oak') >= 3 && getRoundsPerTrunk(4, 'oak') === 4, 'Oak yields 3-4 rounds');
  assert.ok(getRoundsPerTrunk(1, 'birch') === 1 && getRoundsPerTrunk(2, 'birch') === 2, 'Birch yields 1-2 rounds');
  assert.ok(
    getFuelPerPiece(1, false, true, [], 'oak') > getFuelPerPiece(1, false, true, [], 'pine'),
    'Oak firewood yields higher fuel than Pine'
  );
  assert.ok(
    getFuelPerPiece(1, false, true, [], 'deadwood') > getFuelPerPiece(1, false, true, [], 'pine') &&
      getRoundMaxHp(1, false, 1, 'deadwood') < getRoundMaxHp(1, false, 1, 'pine'),
    'Deadwood has higher fuel and faster split efficiency than Pine'
  );

  // 22-d. 그루터기 도끼 제거 및 보너스 드롭(송진 1개 또는 잔가지 땔감) + 이후 안전 위치 자연 재생 검증
  const stumpTargetTree = game.state.entities.trees[0]; // T=1 Pine (9.8, 1.0)
  stumpTargetTree.hp = 10;
  game.state.player.x = stumpTargetTree.x - 1.3;
  game.state.player.z = stumpTargetTree.z;
  lookAt(game, stumpTargetTree.x, stumpTargetTree.z, getGroundElevation(stumpTargetTree.x, stumpTargetTree.z) + 1.1);
  assert.equal(swingAndImpact(game)?.felled, true, 'Tree felled to leave stump');
  stepSim(game, 1.3);
  assert.equal(stumpTargetTree.state, 'stump');
  assert.equal(stumpTargetTree.maxStumpHp, getStumpMaxHp(1, false, 'pine'));

  lookAt(game, stumpTargetTree.x, stumpTargetTree.z, getGroundElevation(stumpTargetTree.x, stumpTargetTree.z) + 0.25);
  const stumpRay = game.updateTargetRaycast();
  assert.equal(stumpRay?.kind, 'stump', `Stump targeted by raycast (prompt=${stumpRay?.prompt})`);

  game.state.entities.woodPieces = [];
  const resinBeforeStump = game.state.resources.resin;
  let stumpCleared = false;
  for (let i = 0; i < 4; i++) {
    swingAndImpact(game);
    if (stumpTargetTree.state === 'cleared') {
      stumpCleared = true;
      break;
    }
  }
  assert.ok(stumpCleared, 'Stump removed cleanly in 1-2 axe hits');
  assert.ok(
    game.state.resources.resin > resinBeforeStump || game.state.entities.woodPieces.length > 0,
    'Clearing stump dropped Golden Resin or bonus kindling firewood'
  );

  // 22-e. SnowGrid 1-pass 가중 평균 스무딩 검증
  const sGrid = game.snowGrid;
  sGrid.setDepthAt(-4, -4, 0);
  sGrid.setDepthAt(-4, -5, 2.0);
  sGrid.setDepthAt(-4, -3, 2.0);
  const smoothedEdge = sGrid.getSmoothedDepthAt(-4, -4);
  assert.ok(smoothedEdge > 0 && smoothedEdge < 2.0, `1-pass neighbor average smooths boundary height (got ${smoothedEdge.toFixed(3)})`);

  // 23. M2.7 Step 2/4: 4구간 스윙·임팩트 동기화 · 도끼 티어별 타격 변화 · 도미노 벌목 · 토막 탄성 반동 검증
  game.resetStorage();

  // 23-a. 4구간 스윙 프로파일 합산 일치 및 Apex Hold(0.05s) / Hitstop(0.05s) 검증
  for (const lv of [0, 3, 8, 15]) {
    const prof = getAxeSwingProfile(lv);
    const sum = prof.windupSec + prof.apexHoldSec + prof.strikeSec + prof.recoilSec + prof.recoverySec;
    assert.ok(Math.abs(sum - prof.totalDuration) < 0.0001, `Lv ${lv} 4-phase swing segments sum to totalDuration`);
    assert.equal(prof.apexHoldSec, 0.05, `Lv ${lv} apexHoldSec is 0.05s`);
    assert.equal(prof.strikeSec, 0.1, `Lv ${lv} strike stays 0.10s`);
    assert.equal(prof.hitstopSec, 0.05, `Lv ${lv} hitstopSec is 0.05s`);
  }

  const swing0 = getAxeSwingProfile(0);
  // 원목 토막내기: 들기 0.34 → 정점 0.05 → 강타 0.10 → 히트스톱 0.05 + 박힘 0.05 → 복귀 0.24
  assert.deepEqual([swing0.windupSec, swing0.recoilSec, swing0.recoverySec], [0.34, 0.05, 0.24]);
  assert.equal(getImpactHitstopSec({ type: 'axe_hit', kind: 'trunk', hitstopSec: 0.05 }), 0.05);
  // 모탕 강타: 정점 0.04 → 강타 0.11 → 히트스톱 + 박힘 0.13 → 복귀 0.28
  for (const grade of ['good', 'perfect']) {
    const spec = BALANCE.chop.blockWork.grades[grade];
    assert.deepEqual([spec.raiseSec, spec.strikeSec, spec.pullSec], [0.04, 0.11, 0.28]);
    assert.ok(Math.abs(spec.hitstopSec + spec.embedSec - 0.13) < 1e-9);
  }
  assert.ok(BALANCE.chop.overheadRig.armLengthM <= 0.42, 'Overhead sleeves never stretch');
  assert.ok(swing0.totalDuration >= 0.75 && swing0.totalDuration <= 0.85, 'Lv 0 swing is heavy');
  for (let lv = 1; lv <= 30; lv++) {
    assert.ok(getAxeSwingProfile(lv).totalDuration < getAxeSwingProfile(lv - 1).totalDuration, `Lv ${lv} swings faster`);
  }

  // 벌목 횡베기: 백스윙 0.42 → 정점 0.06 → 강타 0.11 → 박힘 0.13(히트스톱 0.06 포함) → 복귀 0.30
  const fell0 = getFellingSwingProfile(0);
  assert.deepEqual([fell0.windupSec, fell0.apexHoldSec, fell0.strikeSec, fell0.recoverySec], [0.42, 0.06, 0.11, 0.3]);
  assert.ok(Math.abs(fell0.recoilSec + fell0.hitstopSec - 0.13) < 1e-9);
  assert.equal(getImpactHitstopSec({ type: 'axe_hit', kind: 'tree', hitstopSec: 0.06 }), 0.06);
  for (let lv = 1; lv <= 30; lv++) {
    assert.ok(getFellingSwingProfile(lv).totalDuration < getFellingSwingProfile(lv - 1).totalDuration, `Lv ${lv} fells faster`);
  }

  // 예비 동작 중 원목을 짊어지면 예약된 타격은 취소
  game.performPrimarySwing();
  assert.ok(game.state.player.pendingSwing);
  game.state.player.carryTrunks.push({ tier: 1, species: 'pine' });
  game._syncViewmodelState();
  assert.equal(game.state.player.pendingSwing, null, 'Picking up a log cancels the pending swing');
  game.resetStorage();

  // 타격 종류별 월드 히트스톱: 일반 < 분할 < 벌목, 플레이어 타격이 아니면 0
  const stopOf = (type, extra = {}) => getImpactHitstopSec({ type, hitstopSec: 0.04, ...extra });
  assert.ok(stopOf('axe_hit') < stopOf('round_split'));
  assert.ok(stopOf('round_split') < stopOf('tree_falling'));
  assert.equal(stopOf('round_split', { strikeGrade: 'good' }), 0.06);
  assert.equal(stopOf('axe_hit', { strikeGrade: 'good' }), 0.06);
  assert.equal(stopOf('round_split', { strikeGrade: 'perfect' }), 0.11);
  assert.equal(stopOf('tree_falling'), 0.12);
  assert.equal(stopOf('axe_whiff'), 0, 'Whiff does not freeze the world');
  assert.equal(getImpactHitstopSec({ type: 'tree_falling', domino: true }), 0, 'Domino does not freeze the world');
  assert.equal(getImpactHitstopSec({ type: 'round_split' }), 0, 'Auto wedge does not freeze the world');

  // 23-b. 도끼 티어별 타격 방식 변화 검증 (Tier 1 눈발 충격파, Tier 2+ 붉은 불티 + 최소 4조각 분할)
  const profT0 = getAxeSwingProfile(0);
  const profT1 = getAxeSwingProfile(3);
  const profT2 = getAxeSwingProfile(8);
  assert.equal(profT0.tierSpec.shockwaveRadius, 0);
  assert.ok(profT1.tierSpec.shockwaveRadius > 0, 'Tier 1 Iron Axe adds floor snow shockwave');
  assert.equal(profT2.tierSpec.fireSparks, true, 'Tier 2+ Steel/Flame Axe adds fire sparks');
  assert.equal(getEffectiveSplitPieces(0, 8), 4, 'Tier 2+ Steel/Flame Axe enforces >= 4 split pieces even at split_tier=0');

  game.state.upgrades.axe_power = 8;
  game.state.upgrades.split_tier = 0;
  game.state.prototypeSplitOverride = null;
  game.state.entities.rounds = [
    { id: game.nextEntityId++, x: WORLD.blockPos.x, z: WORLD.blockPos.z, tier: 1, species: 'pine', isGoldenGiant: false, hp: 10, maxHp: 10, grainAngle: 0, onBlock: true },
  ];
  game.state.player.x = WORLD.blockPos.x;
  game.state.player.z = WORLD.blockPos.z - 1.35;
  lookAt(game, WORLD.blockPos.x, WORLD.blockPos.z, getGroundElevation(WORLD.blockPos.x, WORLD.blockPos.z) + 0.85);
  game.state.automation.wedgeBypassUnlocked = true;
  const t2Split = swingAndImpact(game);
  assert.equal(t2Split?.split, true);
  assert.ok(t2Split?.pieceCount >= 4, `Tier 2+ Steel Axe splits at least 4 pieces (got ${t2Split?.pieceCount})`);

  // 23-c. 쓰러지는 나무 도미노 충격 데미지 + 연쇄 벌목 + tree_landed 이벤트 검증
  game.resetStorage();
  const primaryFallTree = game.state.entities.trees[0]; // (9.8, 1.0)
  const neighborTree = {
    id: game.nextEntityId++,
    x: primaryFallTree.x + 2.8,
    z: primaryFallTree.z,
    tier: 1,
    species: 'birch',
    isGoldenGiant: false,
    hp: 30,
    maxHp: 59,
    stumpHp: 14,
    maxStumpHp: 14,
    state: 'standing',
    fallProgress: 0,
    fallDir: 0,
    regrowTimer: 0,
    regrowProgress: 0,
    hitFlash: 0,
    hitDir: 0,
  };
  game.state.entities.trees.push(neighborTree);
  primaryFallTree.hp = 10;
  game.state.player.x = primaryFallTree.x - 1.3;
  game.state.player.z = primaryFallTree.z;
  lookAt(game, primaryFallTree.x, primaryFallTree.z, getGroundElevation(primaryFallTree.x, primaryFallTree.z) + 1.1);
  assert.equal(swingAndImpact(game)?.felled, true);
  assert.ok(getDominoImpactDamage(1, false) >= 50);
  stepSim(game, 0.2);
  assert.equal(primaryFallTree.fallProgress, 0, 'Felled tree holds still before tipping');

  let landedEvent = null;
  let neighborFelledByDomino = false;
  for (let s = 0; s < 28; s++) {
    stepSim(game, 0.05);
    const evs = game.consumeEvents();
    const landed = evs.find((e) => e.type === 'tree_landed' && e.id === primaryFallTree.id);
    if (landed) landedEvent = landed;
    if (evs.some((e) => e.type === 'tree_falling' && e.id === neighborTree.id && e.domino)) {
      neighborFelledByDomino = true;
    }
  }
  assert.ok(landedEvent && landedEvent.dominoHits >= 1, 'Tree fall emits tree_landed and hits neighbor tree');
  assert.ok(neighborFelledByDomino && neighborTree.state !== 'standing', 'Domino impact triggers chain felling of adjacent tree');

  // 23-d. 원목 토막내기 탄성 반동 물리(vx/vz/vy -> 바운스 안착) 검증
  stepSim(game, 1.3);
  const dominoTrunk = game.state.entities.trunks.find((t) => t.x > 8.0);
  assert.ok(dominoTrunk, 'Felled tree spawned WholeTrunk');
  dominoTrunk.maxHp = 10;
  game.state.entities.rounds = [];
  game.state.player.x = dominoTrunk.x;
  game.state.player.z = dominoTrunk.z + 1.25;
  lookAt(game, dominoTrunk.x, dominoTrunk.z, surfaceY(game, dominoTrunk.x, dominoTrunk.z) + 0.3);
  const buckRes = swingAndImpact(game);
  assert.equal(buckRes?.bucked, true, 'WholeTrunk bucked into LogRounds');
  assert.ok(game.state.entities.rounds.length >= 1);
  const kickedRound = game.state.entities.rounds[0];
  const initKickSpeed = Math.hypot(kickedRound.vx || 0, kickedRound.vz || 0);
  assert.ok(initKickSpeed > 0.5 && (kickedRound.vy || 0) > 1.0, `Bucked round kicks outward with elastic bounce (v=${initKickSpeed.toFixed(2)})`);
  stepSim(game, 1.5);
  assert.equal(kickedRound.vy, 0, 'Bounced round settled smoothly onto ground');

  // 23-d. 조준한 절단선만 잘려 한 토막씩 떨어지고, 나머지는 짧아진 원목으로 남는지 검증
  game.resetStorage();
  game.state.entities.rounds = [];
  const cutX = WORLD.blockPos.x - 2.0;
  const cutZ = WORLD.blockPos.z + 2.4;
  game.state.entities.trunks = [
    { id: game.nextEntityId++, x: cutX, z: cutZ, rotY: 0, tier: 1, species: 'oak', isGoldenGiant: false, roundsLeft: 4, length: 2.4, cutDamage: [], maxHp: 45 },
  ];
  game.state.player.x = cutX + 0.6;
  game.state.player.z = cutZ + 1.3;
  const aimCut = (x) => lookAt(game, x, cutZ, surfaceY(game, cutX, cutZ) + 0.4);
  aimCut(cutX + 0.6);
  assert.equal(game.updateTargetRaycast()?.cutIndex, 2, 'Aiming at the right end selects the right cut');
  assert.equal(swingAndImpact(game)?.bucked, false, 'First hit only notches the aimed cut');
  assert.deepEqual(game.state.entities.trunks[0].cutDamage, [0, 0, 10], 'Only the aimed cut takes damage');
  assert.equal(swingAndImpact(game)?.bucked, true);
  assert.equal(game.state.entities.rounds.length, 1, 'One cut drops exactly one round from the end');
  const shortened = game.state.entities.trunks[0];
  assert.equal(shortened.roundsLeft, 3);
  assert.ok(Math.abs(shortened.length - 1.8) < 1e-9 && Math.abs(shortened.x - (cutX - 0.3)) < 1e-9, 'Remaining trunk is shorter and stays in place');
  stepSim(game, 1.5);
  assert.equal(game.state.entities.rounds[0].rollAngle, 0, 'Cut round lands upright');
  let cutGuard = 0;
  while (game.state.entities.trunks.length > 0 && cutGuard++ < 12) {
    const tk = game.state.entities.trunks[0];
    game.state.player.x = tk.x;
    game.state.player.z = cutZ + 1.3;
    game.state.entities.rounds.forEach((rd) => { rd.z = cutZ - 6; });
    aimCut(tk.x);
    swingAndImpact(game);
  }
  assert.equal(game.state.entities.rounds.length, 4, 'Cutting every line yields all 4 rounds');

  // 23-d2. M2.8 Step 2: 원목 모션 3분기, 특수 드랍·투입, 희귀 나무 세이브 호환
  const sideDot = Math.cos(Math.PI / 4);
  assert.equal(getTrunkCutMotion({ damage: 10, remainingHp: 10, absDot: 0 }).motion, 'cleave', 'One-shot cleaves from any position');
  assert.equal(getTrunkCutMotion({ damage: 10, remainingHp: 11, absDot: 1 }).motion, 'straight');
  assert.equal(getTrunkCutMotion({ damage: 10, remainingHp: 11, absDot: sideDot }).motion, 'vcut', '45 degrees counts as side approach');
  assert.deepEqual([0, 1, 2].map((i) => getTrunkCutMotion({ damage: 1, remainingHp: 9, absDot: 0, cutHitIndex: i }).side), [1, -1, 1]);
  assert.deepEqual(
    ['birch', 'pine', 'deadwood', 'oak', 'charred', 'ironwood'].map((sp) => getTreeHardness(sp)),
    [0.5, 1, 0.4, 1.6, 1.3, 2.4],
    'Species hardness'
  );
  assert.equal(getTreeRareDrop({ species: 'birch' }, 0.34), 'birch_bark');
  assert.equal(getTreeRareDrop({ species: 'birch' }, 0.36), null);
  assert.equal(getTreeRareDrop({ species: 'ironwood' }, 0.999), 'ironwood_core', 'Rare species always drop');
  assert.equal(getTreeRareDrop({ species: 'pine' }, 0), null);

  game.resetStorage();
  const bp = game.state.player;
  const bx = WORLD.blockPos.x - 2.0;
  const bz = WORLD.blockPos.z + 2.4;
  game.state.entities.trunks = [
    { id: game.nextEntityId++, x: bx, z: bz, rotY: 0, tier: 1, species: 'pine', isGoldenGiant: false, roundsLeft: 2, length: 2.35, cutDamage: [], maxHp: 25 },
  ];
  const motions = [];
  for (let i = 0; i < 3; i++) {
    bp.x = bx;
    bp.z = bz + 1.4;
    lookAt(game, bx, bz, surfaceY(game, bx, bz) + 0.4);
    bp.swingCooldown = 0;
    game.consumeEvents();
    assert.ok(game.performPrimarySwing()?.pending);
    motions.push(game.consumeEvents().find((e) => e.type === 'axe_swing_start').cut);
    let guard = 0;
    while (bp.pendingSwing && guard++ < 60) stepSim(game, 1 / 60);
  }
  assert.deepEqual(motions.map((m) => `${m.motion}${m.side}`), ['vcut1', 'vcut-1', 'cleave0'], 'Side approach alternates then cleaves');
  assert.equal(game.state.entities.trunks.length, 0);
  assert.equal(bp.axeStuck, null, 'Bucking never sticks');

  const rareTree = game.state.entities.trees.find((t) => t.species === 'charred');
  bp.x = rareTree.x + 1.6;
  bp.z = rareTree.z;
  Object.assign(rareTree, { state: 'falling', fallProgress: 0.99, fallHoldSec: 0, fallDir: Math.PI });
  stepSim(game, 0.5);
  assert.equal(game.state.entities.mineralShards.filter((s) => s.itemId === 'charred_core').length, 1, 'Core pops out as ground loot');
  assert.equal(game.state.rareItems.charred_core, 0);
  stepSim(game, 1.5);
  assert.equal(game.state.rareItems.charred_core, 1, 'Core collected into rareItems');

  game.state.rareItems.birch_bark = 2;
  game.state.rareItems.dry_tinder = 1;
  game.state.hearth.currentFuel = 20;
  game._useKindling();
  game._useKindling();
  assert.deepEqual([game.state.rareItems.birch_bark, game.state.rareItems.dry_tinder], [1, 0], 'Active boost is not wasted');
  assert.ok(Math.abs(game.state.hearth.currentFuel - (20 + getHearthStageSpec(1).maxFuel * 0.15)) < 1e-9, 'Bark ignites instantly');
  assert.deepEqual(getKindlingModifiers(game.state.hearth), { meltMult: 1.6, burnMult: 0.5 });

  game.saveToStorage();
  const oldSave = JSON.parse(globalThis.localStorage.getItem('snowbound_hearth_save_v2'));
  delete oldSave.state.rareItems;
  oldSave.state.entities.trees = oldSave.state.entities.trees.filter((t) => t.species !== 'charred' && t.species !== 'ironwood');
  globalThis.localStorage.setItem('snowbound_hearth_save_v2', JSON.stringify(oldSave));
  const upgraded = new GameController();
  assert.equal(upgraded.loadFromStorage(), true);
  assert.equal(upgraded.state.entities.trees.length, 40, 'Rare trees planted into older saves');
  assert.equal(upgraded.state.rareItems.ironwood_core, 0);
  const allIds = Object.values(upgraded.state.entities).flat().map((e) => e.id);
  assert.ok(!allIds.includes(upgraded.nextEntityId) && upgraded.nextEntityId > Math.max(...allIds), 'New ids never collide with saved ids');

  // 23-e. M2.8 Step 1: 벌목 박힘 수식·안전장치·비틀어 뽑기·교차 베기·전조
  const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} vs ${b}`);
  near(getAxeStickChance(0, 1), 0.22, 'Tier 0 stick chance');
  near(getAxeStickChance(1, 1), 0.22 * (1 - 1 / 3), 'Tier 1 stick chance');
  assert.equal(getAxeStickChance(3, 9), 0, 'Tier 3 never sticks');
  assert.equal(getAxeStickChance(0, 99), 0.55, 'Stick chance capped');
  near(getAxeStickReleaseSec(0), 4, 'Tier 0 release');
  near(getAxeStickReleaseSec(2), 4 * 0.6, 'Tier 2 release');
  near(getAxeStickReleaseSec(9), 4 * 0.35, 'Release floor');
  assert.deepEqual([0.5, 1.0, 1.8].map((y) => getFellingNotchY(y)), [0.95, 1.0, 1.1], 'Notch height clamps to waist~chest');

  game.resetStorage();
  const fp = game.state.player;
  const ft = game.state.entities.trees.find((t) => t.state === 'standing' && t.species === 'pine' && t.tier === 1 && !t.isGoldenGiant);
  game.state.entities.trees = [ft];
  fp.x = ft.x;
  fp.z = ft.z + 1.5;
  stepSim(game, 0.3);
  lookAt(game, ft.x, ft.z, fp.y + 1.8);
  const footLift = Math.max(0, Math.min(0.45, fp.y - getGroundElevation(ft.x, ft.z)));
  game.consumeEvents();
  const realRandom = Math.random;
  const impactOnce = () => {
    fp.swingCooldown = 0;
    assert.ok(game.performPrimarySwing()?.pending, 'Felling swing starts');
    let guard = 0;
    while (fp.pendingSwing && guard++ < 60) stepSim(game, 1 / 60);
    return game.consumeEvents();
  };
  try {
    Math.random = () => 0;
    const ev1 = impactOnce();
    assert.ok(Math.abs(ft.notchY - (1.1 + footLift)) < 0.03, 'High aim still carves at chest height');
    assert.ok(ev1.find((e) => e.type === 'axe_hit').stuck && fp.axeStuck, 'Axe sticks on low roll');
    fp.axeStuck.elapsed = 0;
    assert.equal(game.performPrimarySwing(), null, 'Click inside grace window ignored');
    stepSim(game, 0.12);
    assert.equal(game.performPrimarySwing({ auto: true }), null, 'Held button does not pull the axe');
    const hpBeforePull = ft.hp;
    for (let i = 1; i <= 4; i++) {
      assert.equal(game.performPrimarySwing()?.count, i, `Click ${i} tugs the axe`);
    }
    assert.ok(fp.axeStuck, 'Four clicks are not enough');
    assert.equal(game.consumeEvents().filter((e) => e.type === 'axe_tug').length, 4, 'Each tug emits an event');
    assert.ok(game.performPrimarySwing()?.pulled, 'Fifth click twists axe free');
    near(hpBeforePull - ft.hp, 10 * 0.35, 'Pull deals 35% base damage');
    game.consumeEvents();
    impactOnce();
    assert.equal(fp.axeStuck, null, 'No re-stick on 1st hit after sticking');
    impactOnce();
    assert.equal(fp.axeStuck, null, 'No re-stick on 2nd hit after sticking');
    impactOnce();
    assert.ok(fp.axeStuck, 'Can stick again on 3rd hit');
    const hpBeforeRelease = ft.hp;
    stepSim(game, 2);
    assert.ok(fp.axeStuck, 'Stays stuck long enough to mash');
    stepSim(game, 2.1);
    assert.equal(fp.axeStuck, null, 'Axe frees itself after release time');
    assert.equal(ft.hp, hpBeforeRelease, 'Natural release deals no damage');
    fp.stickCooldownHits = 0;
    impactOnce();
    stepSim(game, 0.12);
    const hpBeforeMash = ft.hp;
    game.rotateLook(0.08, 0);
    game.rotateLook(-0.08, 0);
    assert.ok(fp.axeStuck, 'Mouse shake no longer pulls the axe');
    for (let i = 0; i < 5; i++) game.performPrimarySwing(); // 쿨타임 없이 같은 프레임 연타도 모두 셈
    assert.equal(fp.axeStuck, null, 'Five rapid clicks pull the axe');
    assert.ok(ft.hp < hpBeforeMash);
    game.consumeEvents();

    ft.hp = ft.maxHp * 0.18 + 9;
    fp.stickCooldownHits = 2;
    assert.ok(impactOnce().some((e) => e.type === 'tree_creak'), 'Creak starts at 18% HP');
    ft.hp = 5;
    fp.stickCooldownHits = 0;
    const evFell = impactOnce();
    assert.equal(evFell.find((e) => e.type === 'tree_falling')?.fibersSnapped, true, 'Final hit snaps fibers');
    assert.equal(fp.axeStuck, null, 'Final hit never sticks');
  } finally {
    Math.random = realRandom;
  }

  // 24. M2.8 Step 3/3: 모탕 스탠딩 작업 모드 · 가속 게이지 홀드 강타
  game.resetStorage();
  assert.equal(getChargeProgress(0), 0);
  assert.ok(Math.abs(getChargeProgress(1.3 / 2) - 0.25) < 1e-9, 'p(t) = (t / 1.3)^2 at Lv 0');
  assert.equal(getChargeProgress(5), 1);
  assert.deepEqual(getChargeSpec(0), { k: 2, center: 0.78, perfectHalf: 0.045, goodHalf: 0.13 });
  assert.ok(Math.abs(getChargeSpec(5).k - 1.6) < 1e-9);
  assert.ok(Math.abs(getChargeSpec(5).perfectHalf - 0.0675) < 1e-9);
  assert.ok(Math.abs(getChargeSpec(5).goodHalf - 0.182) < 1e-9);
  assert.deepEqual(getChargeSpec(13), { k: 1.15, center: 0.78, perfectHalf: 0.1, goodHalf: 0.19 }, 'Max level reaches every cap');
  assert.deepEqual(
    [holdFor(0.14), holdFor(0.16), holdFor(0.66), holdFor(0.74), holdFor(0.82), holdFor(0.9), holdFor(0.95)].map((t) => getChargeGrade(t)),
    ['light', 'early', 'good', 'perfect', 'perfect', 'good', 'early']
  );
  assert.deepEqual([0, 1, 2, 3, 6, 9].map((c) => Math.round(getPerfectComboMult(c) * 100)), [100, 100, 110, 120, 150, 150]);
  assert.deepEqual(['light', 'early', 'good', 'perfect', 'over'].map((g) => getBlockStrikePieces(g, 0, 0)), [2, 2, 3, 4, 2]);
  assert.deepEqual(['light', 'good', 'perfect'].map((g) => getBlockStrikePieces(g, 3, 8)), [4, 5, 8]);

  const workRound = (dx = 0, hp = 10, extra = {}) => ({
    id: game.nextEntityId++, x: WORLD.blockPos.x + dx, z: WORLD.blockPos.z, tier: 1, species: 'pine', isGoldenGiant: false,
    hp, maxHp: hp, grainAngle: 0.3, onBlock: dx === 0, onBlockQueue: false, ...extra,
  });
  const work = () => game.state.blockWork;
  const aimBlock = () => {
    game.state.player.x = WORLD.blockPos.x - 1.4;
    game.state.player.z = WORLD.blockPos.z;
    game.state.player.swingCooldown = 0;
    lookAt(game, WORLD.blockPos.x, WORLD.blockPos.z, getGroundElevation(WORLD.blockPos.x, WORLD.blockPos.z) + 0.6);
  };

  // 빈 모탕이라도 2.5m 안에 대기 토막이 있으면 [E]로 진입하고 0.35초 뒤 자동 안착
  game.state.upgrades.axe_power = 0;
  game.state.entities.rounds = [workRound(2.45), workRound(2.0), workRound(3.2)];
  aimBlock();
  assert.equal(game.performInteract()?.action, 'enter_block_work', '[E] at empty block with nearby rounds enters work mode');
  game.consumeEvents();
  stepSim(game, 0.31);
  assert.equal(game.consumeEvents().some((e) => e.type === 'block_round_refilled'), false);
  stepSim(game, 0.07);
  assert.ok(game.consumeEvents().some((e) => e.type === 'block_round_refilled'), 'Round lands 0.35s after entering');
  assert.equal(game.state.entities.rounds.filter((r) => r.onBlock).length, 1);

  // 시선 이동은 ±6도로 제한되고 플레이어 시점은 그대로
  const yawBefore = game.state.player.yaw;
  game.rotateLook(3, -3);
  assert.ok(Math.abs(work().lookYaw - Math.PI / 30) < 1e-9 && Math.abs(work().lookPitch + Math.PI / 30) < 1e-9);
  assert.equal(game.state.player.yaw, yawBefore);

  // Perfect 2연속 콤보 -> 대기 토막(2.5m 안)만 소진하고 1인칭 복귀
  const perfect1 = blockStrike(game, holdFor(0.78));
  assert.deepEqual([perfect1.strikeGrade, perfect1.combo, perfect1.comboMult, perfect1.pieceCount], ['perfect', 1, 1, 4]);
  assert.equal(work().active, true, 'Stays in work mode while a round waits nearby');
  assert.ok(Math.abs(game.state.entities.woodPieces.at(-1).fuel - getFuelPerPiece(1, false, true) * 1.25) < 1e-9, 'Perfect firewood x1.25');
  const perfect2 = blockStrike(game, holdFor(0.78));
  assert.deepEqual([perfect2.combo, perfect2.comboMult], [2, 1.1]);
  assert.ok(Math.abs(game.state.entities.woodPieces.at(-1).fuel - getFuelPerPiece(1, false, true) * 1.25 * 1.1) < 1e-9);
  assert.equal(work().active, true, 'View holds so the last split is visible');
  stepSim(game, 1.1);
  assert.equal(work().active, false, 'Returns to first person when nearby rounds run out');
  assert.equal(game.state.entities.rounds.length, 1, 'Round outside 2.5m is left alone');

  // early·과충전은 금만 가고(2~3타), 과충전은 떼지 않아도 저절로 내려침. 너무 짧은 클릭은 스윙이 나가지 않음
  const power = 10;
  for (const [maxHp, hits] of [[4, 2], [10, 2], [1000, 3]]) {
    for (const grade of ['early', 'over']) {
      assert.equal(Math.ceil(maxHp / getBlockStrikeDamage(grade, power, maxHp)), hits, `${grade} splits ${maxHp}HP in ${hits} hits`);
    }
  }
  assert.ok(getBlockRhythm('good', 0).recoverSec > getBlockRhythm('good', 10).recoverSec);
  game.state.entities.rounds = [workRound(0, 1000)];
  aimBlock();
  assert.equal(game.performInteract()?.action, 'enter_block_work');
  const tough = game.state.entities.rounds[0];
  work().combo = 3;
  assert.equal(blockStrike(game, 0.05), undefined, 'Too short: no strike');
  assert.deepEqual([tough.hp, work().combo, work().charge], [1000, 3, null]);
  for (const [hold, grade] of [[holdFor(0.4), 'early'], [3, 'over']]) {
    work().combo = 3;
    const before = tough.hp;
    const ev = blockStrike(game, hold);
    assert.deepEqual([ev.strikeGrade, ev.type], [grade, 'axe_hit']);
    assert.ok(Math.abs(before - tough.hp - 340) < 1e-6);
    assert.equal(work().combo, 0, `${grade} ends the Perfect combo`);
  }
  assert.equal(work().held, false, 'Overcharge needs a fresh press');

  // 준비 전에 미리 누르고 있으면 준비되는 즉시 충전 시작, 입력이 끊기면 내려치지 않음
  game.state.player.swingCooldown = 0.2;
  game.pressBlockWork();
  assert.equal(work().charge, null);
  stepSim(game, 0.3);
  assert.ok(work().charge, 'Held press starts charging once ready');
  game.cancelBlockCharge();
  stepSim(game, 0.3);
  assert.equal(work().pendingStrike, null);

  // HP가 아무리 많아도 Good·Perfect는 한 방
  game.state.entities.rounds.push(workRound(1, 1000));
  const goodTough = blockStrike(game, holdFor(0.68));
  assert.deepEqual([goodTough.type, goodTough.strikeGrade, goodTough.pieceCount], ['round_split', 'good', 3]);
  const perfectTough = blockStrike(game, holdFor(0.78));
  assert.equal(perfectTough.type, 'round_split', 'Perfect splits any round in one hit');
  game.exitBlockWork();

  // 예전 crit_mastery 레벨은 charge_mastery로 이어짐
  game.saveToStorage();
  const critSave = JSON.parse(globalThis.localStorage.getItem('snowbound_hearth_save_v2'));
  delete critSave.state.upgrades.charge_mastery;
  critSave.state.upgrades.crit_mastery = 4;
  globalThis.localStorage.setItem('snowbound_hearth_save_v2', JSON.stringify(critSave));
  const critMigrated = new GameController();
  critMigrated.loadFromStorage();
  assert.equal(critMigrated.state.upgrades.charge_mastery, 4);
  assert.equal('crit_mastery' in critMigrated.state.upgrades, false);
  assert.equal(critMigrated.state.blockWork.active, false);
  game.resetStorage();

  // 일괄 내려놓기: 어느 쪽을 봐도 원목은 시선과 수직('ㅡ'), 1.45m부터 지름 + 0.18m 간격
  const dp = game.state.player;
  for (const yaw of [0, 0.7, Math.PI / 2, 2.5, -1.2]) {
    game.state.entities.trunks = [];
    game.state.entities.trees = [];
    game.snowGrid.clearRadius(0, 0, 48);
    Object.assign(dp, { x: 12, z: -6, yaw, pitch: -0.4 });
    dp.carryTrunks = Array.from({ length: 3 }, () => ({ tier: 1, species: 'pine' }));
    game._syncViewmodelState();
    game.consumeEvents();
    const res = game.dropCarried();
    assert.deepEqual(res, { action: 'drop_trunk', count: 3 });
    assert.equal(dp.viewmodelState, 'axe', 'Axe returns at once');
    game.state.entities.trunks.forEach((t, i) => {
      const fwd = (t.x - dp.x) * Math.sin(yaw) + (t.z - dp.z) * Math.cos(yaw);
      near(fwd, 1.45 + i * (0.29 * 2 + 0.18), `Trunk ${i} distance`);
      assert.ok(Math.abs(Math.cos(t.rotY) * Math.sin(yaw) + Math.sin(t.rotY) * Math.cos(yaw)) < 1e-9, 'Trunk lies across the view');
    });
    stepSim(game, 0.2);
    assert.equal(game.consumeEvents().filter((e) => e.type === 'load_landed').length, 1, 'One thud per drop');
    near(Math.hypot(dp.x - 12, dp.z + 6), 0, 'Player is not pushed by the dropped trunks');
    lookAt(game, game.state.entities.trunks[0].x, game.state.entities.trunks[0].z, dp.y + 0.3);
    assert.equal(game.updateTargetRaycast()?.kind, 'trunk', 'Nearest trunk can be cut in place');
    assert.equal(game._planTrunkCut(game.updateTargetRaycast()).motion === 'straight', false, 'Side-on V-cut angle');
  }
  // 앞에 이미 원목이 있으면 겹치지 않게 다음 칸으로
  dp.carryTrunks = [{ tier: 1, species: 'pine' }];
  Object.assign(dp, { yaw: -1.2, pitch: 0.3 });
  game.dropCarried();
  const [firstLog, , , extraLog] = game.state.entities.trunks;
  assert.ok(Math.hypot(firstLog.x - extraLog.x, firstLog.z - extraLog.z) > 0.6, 'Dropped trunk avoids existing ones');
  // 토막 5개는 3개 + 2개 두 줄
  dp.carryRounds = Array.from({ length: 5 }, () => ({ tier: 1, species: 'pine' }));
  game.state.entities.rounds = [];
  Object.assign(dp, { yaw: 0 });
  assert.deepEqual(game.dropCarried(), { action: 'drop_round', count: 5 });
  assert.deepEqual(game.state.entities.rounds.map((r) => Math.round((r.z - dp.z) * 100) / 100), [1.25, 1.25, 1.25, 2.25, 2.25]);
  game.resetStorage();

  // 점유된 모탕에 [E] 대기열 적재 -> 작업 모드 진입 -> [E] 수동 복귀
  game.state.entities.rounds = [workRound()];
  game.state.player.carryRounds = [
    { tier: 1, species: 'pine', isGoldenGiant: false, hp: 10, maxHp: 10, grainAngle: 0.5 },
  ];
  aimBlock();
  assert.equal(game.performInteract()?.action, 'queue_round_at_block', 'Holding second round on occupied block queues it at block');
  assert.equal(work().active, false);
  lookAt(game, WORLD.blockPos.x, WORLD.blockPos.z, getGroundElevation(WORLD.blockPos.x, WORLD.blockPos.z) + 0.85);
  assert.equal(game.performInteract()?.action, 'enter_block_work');
  assert.equal(work().active, true);
  assert.equal(game.performInteract()?.action, 'exit_block_work', '[E] cleanly exits work mode');
  assert.equal(work().active, false);

  const pumpAll = (g, n = BALANCE.hearth.bellowsPumpsToFill) => {
    let res;
    for (let i = 0; i < n; i++) {
      g.state.hearth.bellowsAnimTimer = 0;
      res = g.pumpBellows();
    }
    return res;
  };

  // 25. Milestone 2.7 Step 4/4: Stage 2+ 난로 풀무질(Bellows) 6회 -> 10초 백열 연소(해빙 2.0x) & 쿨다운 25초 & Step 1~4 통합 검증
  assert.equal(game.state.hearth.stage, 1);

  game.state.resources.firewood = Math.max(game.state.resources.firewood, 120);
  game.state.hearth.yardStonesCollected = Math.max(game.state.hearth.yardStonesCollected, 3);
  assert.equal(game.rebuildHearth(), true, 'Rebuild to Stage 2 Stone Hearth succeeds');
  assert.equal(game.state.hearth.stage, 2);

  const stage2MaxFuel = getHearthStageSpec(2).maxFuel;
  Object.assign(game.state.hearth, { logs: [], speciesQueue: [] });
  game.state.hearth.currentFuel = stage2MaxFuel * 0.12; // 20% 미만
  game.consumeEvents();
  const lowFuelRes = game.pumpBellows();
  assert.equal(lowFuelRes.ok, false);
  assert.equal(lowFuelRes.reason, 'low_fuel', 'Bellows blocked when hearth fuel < 20%');
  assert.ok(
    game.consumeEvents().some((e) => e.type === 'bellows_blocked' && e.reason === 'low_fuel'),
    'Low fuel emits bellows_blocked event'
  );

  // 연료 >= 20% 상태에서 3D 풀무 조준 레이캐스트 + [E] 6회 펌핑
  game.state.hearth.currentFuel = stage2MaxFuel * 0.65;
  const bPos = game.getBellowsWorldPos();
  game.state.player.x = bPos.x - 1.5;
  game.state.player.z = bPos.z;
  const bGy = getGroundElevation(bPos.x, bPos.z);
  const pEye = getGroundElevation(game.state.player.x, game.state.player.z) + PLAYER.eyeHeight;
  game.state.player.yaw = Math.atan2(bPos.x - game.state.player.x, bPos.z - game.state.player.z);
  game.state.player.pitch = Math.atan2((bGy + 0.58) - pEye, 1.5);
  const bHit = game.updateTargetRaycast();
  assert.equal(bHit?.kind, 'bellows', 'Aiming at left-side bellows selects bellows target');
  assert.equal(bHit?.prompt, '[E] 풀무');

  game.consumeEvents();
  const pump1 = game.performInteract();
  assert.equal(pump1?.action, 'bellows_pumped');
  assert.equal(pump1?.pumps, 1);
  assert.ok(game.state.hearth.bellowsAnimTimer > 0, 'Pump 1 starts bellows squeeze animation');
  assert.equal(game.performInteract()?.reason, 'stroke', 'One stroke at a time');
  stepSim(game, BALANCE.hearth.bellowsPumpAnimSec + 0.05);
  assert.equal(game.state.hearth.bellowsPumps, 2, '[E] pressed mid-stroke runs right after it');
  game.state.hearth.bellowsPumps = 1;
  assert.equal(pumpAll(game, 5).action, 'bellows_overburn');
  assert.equal(game.state.hearth.bellowsPumps, 0);
  assert.equal(game.state.hearth.bellowsTimer, BALANCE.hearth.bellowsDurationSec);
  assert.equal(game.state.hearth.bellowsCooldown, BALANCE.hearth.bellowsCooldownSec);

  const pumpEvents = game.consumeEvents();
  assert.ok(pumpEvents.some((e) => e.type === 'bellows_overburn_start' && e.meltMult === 2.0), 'Overburn start event emitted with 2.0x meltMult');

  // 순수 수식 + 실제 SnowGrid 해빙 속도 2.0배 검증
  const baseP = getTotalHeatPower(2, 0, stage2MaxFuel * 0.65, []);
  const baseR = getTotalHeatRadius(2, 0, false, stage2MaxFuel * 0.65, 0);
  const rateNormal = getSnowMeltRateAtDistance(2.5, baseP, baseR, 1.0, 1.0, getBellowsMeltMultiplier(0));
  const rateOverburn = getSnowMeltRateAtDistance(2.5, baseP, baseR, 1.0, 1.0, getBellowsMeltMultiplier(10.0));
  assert.ok(Math.abs(rateOverburn / rateNormal - 2.0) < 1e-6, 'Overburn melt rate is exactly 2.0x normal');

  // 실제 적설 셀 2.0x 해빙량 비교
  const simNormal = new GameController();
  simNormal.state.hearth.stage = 2;
  simNormal.state.hearth.currentFuel = stage2MaxFuel * 0.8;
  const simOver = new GameController();
  simOver.state.hearth.stage = 2;
  simOver.state.hearth.currentFuel = stage2MaxFuel * 0.8;
  simOver.state.hearth.bellowsTimer = BALANCE.hearth.bellowsDurationSec;
  const testMeltNormal = simNormal.snowGrid.applyHeatMelt(0.5, 0, 0, baseP, baseR, 1.0, null, 1.0);
  const testMeltOver = simOver.snowGrid.applyHeatMelt(0.5, 0, 0, baseP, baseR, 1.0, null, getBellowsMeltMultiplier(simOver.state.hearth.bellowsTimer));
  assert.ok(testMeltOver > testMeltNormal * 1.85, `Actual SnowGrid melt increases significantly during overburn (${testMeltNormal.toFixed(3)} -> ${testMeltOver.toFixed(3)})`);

  // 쿨다운 중 재시도 차단 및 10초/25초 경과 검증
  assert.equal(game.pumpBellows().reason, 'active', 'Cannot pump while White-Hot Overburn is active');
  stepSim(game, 10.5, {});
  assert.equal(game.state.hearth.bellowsTimer, 0, 'White-Hot Overburn expires after 10 seconds');
  assert.equal(game.pumpBellows().reason, 'cooldown', '25s cooldown blocks immediate reuse after 10s');
  stepSim(game, 15.0, {});
  assert.equal(game.state.hearth.bellowsCooldown, 0, 'Cooldown finishes 25 seconds after trigger');
  game.state.hearth.currentFuel = stage2MaxFuel * 0.7;
  assert.equal(game.pumpBellows().ok, true, 'Bellows works again after 25s cooldown');

  stepSim(game, BALANCE.hearth.bellowsPumpHoldSec + 0.1);
  assert.equal(game.state.hearth.bellowsPumps, 0, 'Unfinished pumping is released');

  // 26. Milestone 2.9 Step 1/2: 화구 장작 적재 · 착화 대기 · 산소 공급 · 수종별 연소
  const { combustion } = BALANCE;
  const burnGame = (stage = 1, fuel = 20) => {
    const g = new GameController();
    Object.assign(g.state.hearth, { stage, currentFuel: fuel });
    g._stepHeat(0);
    g.consumeEvents();
    return g;
  };
  const feed = (g, species, n = 1, fuel = 5) => {
    for (let i = 0; i < n; i++) g._stokePieceIntoHearth({ species, fuel, isCrit: false });
  };
  assert.deepEqual([1, 2, 3, 4, 5].map((s) => getOxygenDevice(s).id), ['bellows', 'bellows', 'damper', 'valve', 'valve']);
  near(getLogIgniteSec('birch'), getLogIgniteSec('pine') * 0.5, 'Birch ignites twice as fast');

  // 연료는 즉시 전부 들어가고, 화력은 넣기 전보다 낮아지지 않은 채 착화 시간 동안 100%까지 오름
  let fg = burnGame();
  const heatBefore = getHearthHeat(fg.state).power;
  feed(fg, 'oak', 4);
  near(fg.state.hearth.currentFuel, 40, 'Fuel is credited at once');
  near(getHearthHeat(fg.state).power, heatBefore, 'Smoldering never lowers current heat');
  stepSim(fg, combustion.igniteSec * 0.5);
  assert.ok(fg.state.hearth.currentHeat > 0.2 && fg.state.hearth.currentHeat < fg.state.hearth.targetHeat);
  stepSim(fg, combustion.igniteSec * 0.5 + 0.1);
  near(getHeatFuel(fg.state.hearth), fg.state.hearth.currentFuel, 'Full output after ignition, nothing lost');

  // 12개까지 쌓이고 나머지는 대기열. 얹은 연료도 화력 손실 없음
  fg = burnGame();
  feed(fg, 'oak', combustion.maxLogs + 5, 2);
  assert.equal(fg.state.hearth.logs.length, combustion.maxLogs);
  assert.equal(fg.state.hearth.speciesQueue.length, 5);
  near(getHeatFuel(fg.state.hearth), 20, 'Overflow fuel ramps up with the pile');
  stepSim(fg, combustion.igniteSec + getLogBurnSec('oak') + 0.3);
  assert.equal(fg.state.hearth.logs.length, 5, 'Queue refills emptied slots');
  assert.equal(fg.state.hearth.speciesQueue.length, 0);
  near(getCombustionModifiers(fg.state.hearth).decayMult, 0.65, 'Oak afterglow slows decay');
  stepSim(fg, combustion.igniteSec + getLogBurnSec('oak') + 1);
  assert.equal(fg.state.hearth.logs.length, 0, 'Logs burn to ash and return to the pool');

  // M2.10 Step 3/3: 예고 화력은 바로, 실제 화력은 10~12초에 걸쳐. 풀무 1회 = 처음 격차의 1/6
  assert.ok(combustion.igniteSec >= 10 && combustion.igniteSec <= 12);
  fg = burnGame(2, 90);
  feed(fg, 'pine', 4, 45);
  near(fg.state.hearth.targetHeat, 0.6, 'Target heat jumps at once');
  near(fg.state.hearth.currentHeat, 0.2, 'Current heat waits');
  for (let i = 1; i <= 5; i++) {
    pumpAll(fg, 1);
    near(fg.state.hearth.currentHeat, 0.2 + (0.4 * i) / 6, 'Each pump pulls one sixth of the gap');
  }
  assert.equal(fg.state.hearth.bellowsTimer, 0);
  pumpAll(fg, 1);
  near(fg.state.hearth.currentHeat, 0.6, 'Sixth pump reaches the target');
  assert.ok(fg.state.hearth.bellowsTimer > 0);
  fg = burnGame(2, 90);
  feed(fg, 'pine', 4, 45);
  stepSim(fg, combustion.igniteSec * 0.8);
  assert.ok(fg.state.hearth.targetHeat - fg.state.hearth.currentHeat > 0.04, 'Still rising at 80% of the time');
  stepSim(fg, combustion.igniteSec * 0.2 + 0.1);
  near(fg.state.hearth.currentHeat, fg.state.hearth.targetHeat, 'Meets the target');
  const heatPeak = fg.state.hearth.currentHeat;
  stepSim(fg, 5);
  assert.ok(fg.state.hearth.currentHeat < heatPeak, 'Then cools with the fuel');

  // 착화 대기 중 산소 공급: 연료 20% 미만이어도 6회로 백열 연소 (Stage 1 포함)
  fg = burnGame(1, 0);
  feed(fg, 'pine', 2, 2);
  const blast = pumpAll(fg);
  assert.equal(blast.action, 'bellows_overburn');
  assert.equal(getSmolderingLogs(fg.state.hearth).length, 0);
  assert.equal(fg.consumeEvents().find((e) => e.type === 'bellows_overburn_start').ignited, 2);
  feed(fg, 'oak');
  assert.equal(getSmolderingLogs(fg.state.hearth).length, 0, 'Wood fed during overburn catches at once');

  // 장작을 넣은 자리에서 그대로 [E] 한 번 더
  fg = burnGame(1);
  fg.state.player.carryFirewood = ['pine', 'pine', 'oak'].map((species) => ({ tier: 1, species, fuel: 4 }));
  fg.state.player.x = 0;
  fg.state.player.z = 2.2;
  lookAt(fg, WORLD.hearthPos.x, WORLD.hearthPos.z, 0.5);
  assert.equal(fg.performInteract()?.action, 'feed_hearth');
  stepSim(fg, 0.6);
  assert.deepEqual(fg.state.hearth.logs.map((l) => l.species), ['pine', 'oak', 'pine'], 'Carried species are interleaved');
  assert.equal(fg.performInteract()?.action, 'bellows_pumped', 'Next [E] at the hearth works the bellows');

  // 수종 보너스
  fg = burnGame(2, 200);
  feed(fg, 'deadwood');
  near(getCombustionModifiers(fg.state.hearth).powerMult, 1.3, 'Deadwood peak');
  stepSim(fg, combustion.traits.deadwood.peakSec + 0.1);
  near(getCombustionModifiers(fg.state.hearth).powerMult, 1, 'Peak ends');
  for (const species of ['charred', 'ironwood']) {
    const g = burnGame();
    feed(g, species);
    assert.ok(getCombustionModifiers(g.state.hearth).powerMult > 1);
  }
  fg = burnGame(2, 200);
  feed(fg, 'pine', 12);
  assert.ok(getPinePopIntervalSec(12) < getPinePopIntervalSec(1));
  stepSim(fg, combustion.igniteSec + 0.1);
  Object.assign(fg.state.hearth, { bellowsCooldown: 20, overdriveGauge: 10, pinePopCharge: 1 });
  fg.consumeEvents();
  fg._updateFireLogs(0.01);
  assert.ok(fg.consumeEvents().some((e) => e.type === 'resin_pop'));
  near(fg.state.hearth.bellowsCooldown, 20 - combustion.traits.pine.basePopCdReduce, 'Pop cuts device cooldown');
  near(fg.state.hearth.overdriveGauge, 10 + getPinePopWaveGain(), 'Pop charges heat wave');
  near(getCombustionModifiers(fg.state.hearth).powerMult, 1.2, 'Resin surge');

  // 27. Milestone 2.9 Step 2/2: 무쇠 적열 · 해빙 경계 · 화로 소리
  assert.equal(getRedHotGlow(0.35).intensity, 0, 'Cold iron stays dark');
  assert.ok(getRedHotGlow(0.6).intensity > 0 && getRedHotGlow(0.6).bright === 0);
  near(getRedHotGlow(1).intensity, BALANCE.heatFx.redHot.maxIntensity, 'Full glow');
  assert.ok(stepIronHeat(0.2, 0.2, true, 0.5) > stepIronHeat(0.2, 1, false, 0.5), 'Overburn heats iron faster');
  assert.ok(stepIronHeat(1, 0, false, 1) > 0.5, 'Iron cools slowly');

  fg = burnGame(3, getHearthStageSpec(3).maxFuel * 0.5);
  near(getHeatRatio(fg.state.hearth), 0.5, 'Heat ratio');
  assert.equal(fg.snowGrid.findMeltEdge(0, 0, 10, 0), null, 'Untouched snow has no melting edge');
  stepSim(fg, 20);
  const { minDepth } = BALANCE.heatFx.steam;
  const meltRadius = getHearthHeat(fg.state).radius;
  const edges = [0, 1, 2, 3, 4, 5].map((a) => fg.snowGrid.findMeltEdge(WORLD.hearthPos.x, WORLD.hearthPos.z, meltRadius, a)).filter(Boolean);
  assert.ok(edges.length > 0 && edges.every((e) => e.depth > minDepth), 'Melting edge found');
  assert.ok(fg.snowGrid.getMeltEdgeDistance(edges[0].x, edges[0].z, WORLD.hearthPos.x, WORLD.hearthPos.z, meltRadius) < 0.01);
  assert.deepEqual([getMeltSteamRate(0, false).points, getMeltSteamRate(1, false).points], [4, 8]);
  assert.ok(getMeltSteamRate(1, true).intervalSec < getMeltSteamRate(1, false).intervalSec);

  const quiet = getHearthSoundMix({ heatRatio: 0, dist: 2, edgeDist: 1 });
  const loud = getHearthSoundMix({ heatRatio: 1, dist: 2, edgeDist: 1 });
  near(quiet.roarCutoff, 180, 'Roar cutoff low');
  near(loud.roarCutoff, 620, 'Roar cutoff high');
  assert.ok(loud.roarGain > quiet.roarGain && loud.sizzleGain > quiet.sizzleGain && loud.crackleIntervalSec < quiet.crackleIntervalSec);
  const away = getHearthSoundMix({ heatRatio: 1, dist: 40 });
  assert.equal(away.roarGain + away.crackleGain + away.sizzleGain, 0, 'Silent far away');

  // 화로 열역학: 시작 연료 90, 연료 0 이후 잔열이 단계별 비율에서 180초에 걸쳐 0으로, 그 뒤 화력·해빙 0
  const tg = new GameController();
  assert.equal(tg.state.hearth.currentFuel, 90);
  near(getEffectiveResidual(1, 0), 0.35, 'Stage 1 residual');
  near(getEffectiveResidual(3, 90), 0.05, 'Stage 3 residual halves at 90s');
  assert.equal(getEffectiveResidual(5, 180), 0);
  assert.equal(getTotalHeatPower(2, 0, 0, [], 180), 0, 'No fuel, no residual -> no heat');
  assert.ok(getTotalHeatPower(2, 0, 0, [], 0) > 0, 'Residual heat right after fuel runs out');
  tg.state.hearth.currentFuel = 0;
  stepSim(tg, 2.0);
  assert.ok(tg.state.hearth.residualDecaySec > 1.9 && getHearthHeat(tg.state).power > 0, 'Residual heat decays after fuel 0');
  tg.state.hearth.residualDecaySec = 179.9;
  stepSim(tg, 0.5);
  assert.equal(getHearthHeat(tg.state).power, 0, 'Fire dead after 180s without fuel');
  const deadArea = tg.state.world.remainingSnowAreaM2;
  stepSim(tg, 3.0);
  assert.equal(tg.state.world.remainingSnowAreaM2, deadArea, 'Dead fire melts nothing');
  const deadMix = getHearthSoundMix({ heatRatio: 0.5, dist: 2, isDead: true });
  assert.equal(deadMix.roarGain, 0, 'Dead fire is silent');
  assert.equal(getHearthSoundMix({ heatRatio: 0.03, dist: 2 }).roarGain, 0, 'No roar below 5% heat');
  tg.state.player.carryFirewood.push({ tier: 1, fuel: 4, isCrit: false, isGolden: false, species: 'pine' });
  tg._addFuel(4, 0);
  assert.equal(tg.state.hearth.residualDecaySec, 0, 'Adding fuel resets residual decay');
  tg.state.player.carryFirewood.length = 0;
  tg.state.player.x = WORLD.hearthPos.x + 1.4;
  tg.state.player.z = WORLD.hearthPos.z + 1.0;
  lookAt(tg, WORLD.hearthPos.x, WORLD.hearthPos.z, 0.6);
  assert.equal(tg.updateTargetRaycast()?.prompt, '[E] 화로 (장작 필요)', 'Hearth prompt without firewood');

  // 강화 상한과 숨긴 강화
  assert.deepEqual(['axe_power', 'heat_output', 'heat_radius'].map((id) => UPGRADES.find((u) => u.id === id).maxLevel), [20, 25, 18]);
  assert.equal(UPGRADES.find((u) => u.id === 'dozer_power').hidden, true);

  console.log('ALL v2 MILESTONE 2 QA CHECKS PASSED:', {
    spawnDepth: Number(spawnDepth.toFixed(3)),
    rHalf: Number(rHalf.toFixed(2)),
    rFull: Number(rFull.toFixed(2)),
    hearthStage: st.hearth.stage,
    steel: st.resources.steel,
    relics: st.relics.length,
    thawPct: Number((st.world.thawRatio * 100).toFixed(3)),
    gateIceRatio: Number(st.world.gateIceRatio.toFixed(3)),
    escaped: st.world.escaped,
  });
}

/** 비버 일꾼단 3-1 보완: 최대 3마리 · 벌목 전담(운반 없음) · 농땡이/낮잠/불 쬐기/파업 · 먹이·깨우기 · 세이브 */
function runBeaverQA() {
  const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} vs ${b}`);
  near(getBeaverSpeed(0, 0.5), 1.55, 'base speed');
  near(getBeaverSpeed(8, 0.8), 1.55 * 1.8 * 1.25, 'harness 8 + hot speed');
  near(getBeaverSpeed(0, 0.5, true), 1.55 * 1.3, 'hustle speed');
  near(getBeaverGnawDps(10, 0.8), 2.6 * Math.pow(1.18, 10) * 1.25, 'teeth 10 + hot gnaw');
  near(getBeaverGnawDps(0, 0.5, true), 2.6 * 1.3, 'hustle gnaw');
  near(getBeaverWarmthMult(0.69), 1.0, 'normal warmth');
  near(getBeaverEnergyDrain(5), (1 / 160) * 0.7, 'harness cuts energy drain');
  near(getBeaverSlackChance(2), 0.3 * 0.5, 'helmet cuts slack chance');
  near(getBeaverResinChance(3), 0.36, 'helmet resin chance');
  assert.equal(isBeaverShivering(0.14, false), true);
  assert.equal(isBeaverShivering(0.2, true), true, 'hysteresis keeps shivering below 0.22');
  assert.equal(isBeaverShivering(0.22, true), false);
  assert.equal(getBeaverCount(true, 4), 3, 'beaver crew capped at 3');
  assert.equal(UPGRADES.find((u) => u.id === 'beaver_crew').maxLevel, 2);

  const g = new GameController();
  g.resetStorage();
  const sg = g.snowGrid;
  const H = g.state.hearth;
  const thaw = (r) => sg.clearRadius(0, 0, r);
  const events = [];
  const run = (sec, heat, keepThawed = true) => {
    for (let t = 0; t < sec; t += 0.05) {
      H.currentFuel = heat > 0.3 ? Math.max(H.currentFuel, 50) : 0;
      H.currentHeat = heat;
      H.targetHeat = heat;
      g.update(0.05, {});
      if (keepThawed) thaw(14);
      events.push(...g.consumeEvents());
    }
  };
  Object.assign(g.state.resources, { firewood: 1e6, scrap: 1e6, steel: 1e6, resin: 1e6 });
  assert.equal(g.buyUpgrade('beaver_crew'), false, 'beaver gear locked before rescue');
  assert.equal(canAffordUpgrade(UPGRADES.find((u) => u.id === 'beaver_teeth'), g.state), false);
  run(1, 0.5, false);
  assert.equal(g.state.beavers.rescued, false, 'mound still frozen under deep snow');
  thaw(14);
  run(1, 0.5);
  assert.equal(g.state.beavers.rescued, true, 'thawed mound rescues the beaver');
  assert.ok(events.some((e) => e.type === 'beaver_rescued'));
  const units = g.state.beavers.units;
  assert.equal(units.length, 1);

  // 벌목 전담: 쓰러뜨린 원목은 그 자리에 남고 비버는 나르지 않음
  const felled0 = g.state.stats.totalTreesFelled;
  const trunks0 = g.state.entities.trunks.length;
  units[0].hunger = 1;
  units[0].energy = 1;
  run(45, 0.5);
  const fellEv = events.find((e) => e.type === 'tree_falling' && e.byBeaver);
  assert.ok(fellEv, 'beaver felled a tree');
  assert.equal(fellEv.hitstopSec, undefined, 'beaver fall has no player hitstop');
  assert.ok(events.some((e) => e.type === 'beaver_gnaw'), 'gnaw ticks emitted (chip particles)');
  assert.ok(g.state.stats.totalTreesFelled > felled0);
  assert.ok(g.state.entities.trunks.length > trunks0, 'felled trunk stays on the ground');
  assert.ok(!events.some((e) => ['beaver_pickup', 'beaver_deposit'].includes(e.type)), 'no hauling events');
  assert.ok(units.every((u) => u.carryAmount === undefined && u.carryLoad === undefined), 'no carry state');
  assert.ok(g.state.entities.trunks.every((t) => t.claimBeaverId == null), 'trunks are not claimed by beavers');
  assert.ok(units[0].hunger < 1 && units[0].energy < 1, 'work drains hunger and energy');

  // 모든 수종: 참나무만 남겨도 벰
  const onlyOak = g.state.entities.trees.filter((t) => t.state === 'standing' && t.species !== 'oak');
  for (const t of onlyOak) t.state = 'stump';
  const oak = g.state.entities.trees.find((t) => t.state === 'standing' && t.species === 'oak' && Math.hypot(t.x, t.z) < 14);
  assert.ok(oak, 'oak tree available');
  Object.assign(units[0], { x: oak.x + 1.2, z: oak.z, hunger: 1, energy: 1, hustleTimer: 0, state: 'SEEK_TREE', targetTreeId: null });
  oak.hp = Math.min(oak.hp, 3);
  events.length = 0;
  run(8, 0.5);
  assert.ok(events.some((e) => e.type === 'tree_falling' && e.byBeaver && e.species === 'oak'), 'beaver fells non-basic species too');
  for (const t of onlyOak) t.state = 'standing';

  // 회귀: 밑동에서 1.26m(도착 판정 안·갉기 거리 밖)에 멈춰 꼬리만 흔들던 교착이 없어야 함
  const pine = g.state.entities.trees.find((t) => t.state === 'standing' && t.species === 'pine' && Math.hypot(t.x, t.z) < 14);
  Object.assign(units[0], { x: pine.x + 1.26, z: pine.z, state: 'SEEK_TREE', targetTreeId: null, hunger: 1, energy: 1 });
  for (const t of g.state.entities.trees) if (t !== pine && t.state === 'standing') t.claimBeaverId = 99;
  run(2, 0.5);
  assert.equal(units[0].targetTreeId, pine.id);
  assert.equal(units[0].gnawing, true, 'beaver at 1.26m starts gnawing instead of standing idle');
  for (const t of g.state.entities.trees) if (t.claimBeaverId === 99) delete t.claimBeaverId;

  // 동료 영입: 최대 3마리
  assert.equal(g.buyUpgrade('beaver_crew'), true);
  assert.equal(g.buyUpgrade('beaver_crew'), true);
  assert.equal(g.buyUpgrade('beaver_crew'), false, 'crew Lv capped at 2');
  assert.equal(units.length, 3, 'crew 2 -> 3 beavers max');
  assert.equal(g.state.upgrades.beaver_crew, undefined, 'beaver levels live in state.beavers.upgrades');

  const realRandom = Math.random;
  const withRandom = (value, fn) => { Math.random = () => value; try { fn(); } finally { Math.random = realRandom; } };
  const u = units[0];

  // 농땡이: 벌목 뒤 확률(안전모 0) -> 앉아 놀다가 다시 일
  Object.assign(u, { hunger: 1, energy: 1, overfed: false, hustleTimer: 0 });
  withRandom(0.2, () => afterFell(g, u, 0.5));
  assert.equal(u.state, 'SLACK', 'slack after fell');
  assert.ok(u.stateSec >= BALANCE.beaver.slack.minSec);
  // 불 쬐기: 화력 0.70 이상이면 화로 앞에서 쉼
  withRandom(0.2, () => { g.buyUpgrade('beaver_helmet'); g.buyUpgrade('beaver_helmet'); g.buyUpgrade('beaver_helmet'); });
  withRandom(0.2, () => afterFell(g, u, 0.8));
  assert.equal(u.state, 'WARM', 'cozy warming when hearth is hot');
  assert.equal(u.warmCold, false);
  // 벨 나무가 없으면 멍하니 서 있지 않고 쉼
  const standing = g.state.entities.trees.filter((t) => t.state === 'standing');
  for (const t of standing) t.state = 'stump';
  u.state = 'SEEK_TREE';
  run(0.1, 0.5);
  assert.ok(['SLACK', 'WARM'].includes(u.state), `no tree -> rest (${u.state})`);
  for (const t of standing) t.state = 'standing';

  // 낮잠: 체력 0 -> 그 자리에서 잠, [E]로 깨우면 열일 모드
  Object.assign(u, { state: 'SEEK_TREE', energy: 0, hunger: 1 });
  events.length = 0;
  run(0.1, 0.5);
  assert.equal(u.state, 'SLEEP', 'exhausted beaver naps');
  assert.equal(getBeaverInteraction(g, u).action, 'wake');
  assert.deepEqual(interactBeaver(g, u.id), { action: 'beaver_wake' });
  assert.equal(u.state, 'WAKE');
  assert.equal(u.hustleTimer, BALANCE.beaver.wake.hustleSec);
  run(1.2, 0.5);
  assert.ok(['GNAW', 'SEEK_TREE'].includes(u.state), `woken beaver goes to work (${u.state})`);
  assert.ok(u.hustleTimer > 0, 'hustle mode active');
  withRandom(0.2, () => afterFell(g, u, 0.5));
  assert.equal(u.state, 'GNAW', 'hustle mode skips slacking');
  // 자다가 스스로 깨기
  Object.assign(u, { energy: 0, hustleTimer: 0 });
  run(0.1, 0.5);
  assert.equal(u.state, 'SLEEP');
  run(BALANCE.beaver.energy.sleepSec + 0.5, 0.5);
  assert.notEqual(u.state, 'SLEEP', 'nap ends on its own');
  assert.ok(u.energy > 0.95, 'nap refills energy');

  // 배고픔 파업: 포만감 0 -> 화로 앞 농성, 먹이(장작 3) 주면 복귀
  u.hunger = 0.00001;
  u.state = 'SEEK_TREE';
  events.length = 0;
  run(12, 0.5);
  assert.equal(u.state, 'STRIKE', 'hungry beaver strikes');
  assert.ok(events.some((e) => e.type === 'beaver_strike' && e.on));
  assert.ok(!events.some((e) => e.type === 'beaver_gnaw' && e.unitId === u.id && u.hunger <= 0), 'no work on strike');
  const ds = Math.hypot(u.x - WORLD.hearthPos.x, u.z - WORLD.hearthPos.z);
  assert.ok(ds >= 3.3 && ds <= 4.7, `strike spot near hearth (${ds.toFixed(2)}m)`);
  g.state.resources.firewood = 2;
  assert.equal(getBeaverInteraction(g, u).can, false, 'cannot feed without 3 firewood');
  assert.deepEqual(interactBeaver(g, u.id), { action: 'beaver_feed_fail' });
  g.state.resources.firewood = 10;
  assert.deepEqual(interactBeaver(g, u.id), { action: 'beaver_feed' });
  assert.equal(g.state.resources.firewood, 7, 'feeding costs 3 firewood');
  near(u.hunger, BALANCE.beaver.hunger.feedGain, 'feed restores hunger');
  assert.equal(u.state, 'EAT');
  assert.equal(u.overfed, false);
  run(2, 0.5);
  assert.ok(u.state !== 'STRIKE' && u.state !== 'EAT', 'fed beaver returns to work');
  // 과식: 이미 배부른데 또 먹이면 다음 벌목 뒤 낮잠
  u.hunger = 0.8;
  interactBeaver(g, u.id);
  assert.equal(u.overfed, true, 'overfeeding flagged');
  withRandom(0.5, () => afterFell(g, u, 0.5));
  assert.equal(u.state, 'SLEEP', 'overfed beaver naps after felling');
  assert.equal(u.overfed, false);

  // 연료 0: 일을 멈추고 화로 앞 2.5~3.5m에서 떨기(WARM·추움), 0.22 이상에서 복귀
  for (const k of units) Object.assign(k, { hunger: 1, energy: 1, state: 'SEEK_TREE' });
  events.length = 0;
  run(15, 0.05);
  assert.equal(g.state.beavers.shivering, true);
  for (const k of units) {
    assert.equal(k.state, 'WARM');
    assert.equal(k.warmCold, true);
    const d = Math.hypot(k.x, k.z);
    assert.ok(d >= 2.3 && d <= 3.7, `shivering near hearth (${d.toFixed(2)}m)`);
  }
  assert.ok(!events.some((e) => e.type === 'beaver_gnaw'), 'no gnawing while freezing');
  run(1, 0.5);
  assert.equal(g.state.beavers.shivering, false, 'warm hearth resumes work');
  assert.ok(units.every((k) => !(k.state === 'WARM' && k.warmCold)));

  // 세이브/불러오기: 비버 상태 유지
  units[1].hunger = 0.42;
  assert.equal(g.saveToStorage(), true);
  const loaded = new GameController();
  assert.equal(loaded.loadFromStorage(), true);
  assert.equal(loaded.state.beavers.rescued, true);
  assert.equal(loaded.state.beavers.units.length, 3);
  assert.equal(loaded.state.beavers.upgrades.brassHelmet, 3);
  near(loaded.state.beavers.units[1].hunger, 0.42, 'hunger saved');

  // v4 -> v5: 5마리 세이브는 3마리로, 넘친 영입 Lv 값 환불, 지고 있던 원목은 내려놓음
  const v4 = JSON.parse(globalThis.localStorage.getItem('snowbound_hearth_save_v2'));
  v4.saveVersion = 4;
  v4.state.resources.firewood = 0;
  v4.state.resources.scrap = 0;
  v4.state.beavers.upgrades.crewCount = 4;
  v4.state.beavers.units = [1, 2, 3, 4, 5].map((id) => ({ id, x: id, z: 2, state: 'HAUL_BACK', carryAmount: id === 2 ? 2 : 0, carryLoad: id === 2 ? [{ tier: 1, species: 'pine' }, { tier: 2, species: 'birch' }] : [] }));
  const trunksBefore = v4.state.entities.trunks.length;
  globalThis.localStorage.setItem('snowbound_hearth_save_v2', JSON.stringify(v4));
  globalThis.localStorage.removeItem('snowbound_hearth_save_v2_bak');
  const m5 = new GameController();
  assert.equal(m5.loadFromStorage(), true, 'v4 save migrated to v5');
  const crewDef = UPGRADES.find((d) => d.id === 'beaver_crew');
  const refund = [2, 3].map((lv) => getUpgradeCost(crewDef, lv));
  assert.equal(m5.state.beavers.upgrades.crewCount, 2, 'crew clamped to Lv2');
  assert.equal(m5.state.beavers.units.length, 3, 'only 3 beavers kept');
  assert.equal(m5.state.resources.firewood, refund[0].firewood + refund[1].firewood, 'extra crew levels refunded');
  assert.equal(m5.state.entities.trunks.length, trunksBefore + 2, 'carried logs dropped on migration');
  assert.ok(m5.state.beavers.units.every((k) => k.carryLoad === undefined && k.state === 'SEEK_TREE'));
  console.log('BEAVER CREW QA PASSED:', { felled: g.state.stats.totalTreesFelled - felled0, refund });
}

runQA();
runBeaverQA();
runWorldQA();

/** 10,000,000 m² 희소 청크 설원 · 해빙 3축 곡선 · 면적 누적 · 세이브 델타 */
async function runWorldQA() {
  const bal = await import('../src/data/balance.js?v=49');
  const { PLAYER: P, WORLD: W } = await import('../src/config.js?v=49');
  const { BALANCE: B, getWorldSize, getThawHeatCurve, getThawReachFalloff, getThawResistance, getInitialSnowDepthAt } = bal;
  const { size, half } = getWorldSize();
  assert.ok(Math.abs(size - Math.sqrt(10_000_000)) < 1e-9 && Math.abs(half - 1581.1388) < 1e-3, 'world is sqrt(10,000,000) wide');
  assert.ok(Math.abs(P.worldBound - (half - B.world.edgeMarginM)) < 1e-9, 'player bound follows world size');

  // 화력 곡선: 잔불 미세 -> 서서히 -> 70% 이상 제곱 가속, 경계에서 끊김 없음
  const c = getThawHeatCurve;
  assert.equal(c(0), 0);
  assert.ok(c(0.1) < 0.1, 'ember melts only a little');
  assert.ok(Math.abs(c(0.15 - 1e-9) - c(0.15)) < 1e-6 && Math.abs(c(0.7 - 1e-9) - c(0.7)) < 1e-6, 'curve is continuous');
  assert.ok(c(0.5) - c(0.3) > 0.2, 'mid heat visibly faster');
  assert.ok(c(1) - c(0.85) > c(0.85) - c(0.7), 'high heat accelerates');
  for (let h = 0; h < 1; h += 0.01) assert.ok(c(h + 0.01) >= c(h), 'curve never drops');
  // 거리 감쇠: 반경에서 끊기지 않고 밖으로 서서히 줄어듦, 저항은 멀수록·관통력이 낮을수록 큼
  const R = 10;
  assert.ok(Math.abs(getThawReachFalloff(R - 1e-6, R) - getThawReachFalloff(R, R)) < 1e-5, 'falloff continuous at R');
  assert.ok(getThawReachFalloff(R * 1.2, R) > 0, 'melts past the radius');
  assert.ok(getThawReachFalloff(R * 1.2, R) < getThawReachFalloff(R * 1.05, R));
  assert.equal(getThawReachFalloff(R * B.thaw.maxReachMult, R), 0);
  assert.ok(getThawResistance(40, 1) > getThawResistance(10, 1) && getThawResistance(40, 5) < getThawResistance(40, 1));

  // 희소 청크: 처음엔 메모리 0, 녹은 곳만 할당
  const f = new SparseSnowField();
  assert.equal(f.chunks.size, 0, 'untouched world allocates nothing');
  assert.equal(f.getDepthAtWorld(900, -700), getInitialSnowDepthAt(900, -700), 'unvisited chunk = default snow');
  assert.ok(f.getDepthAtWorld(900, -700) > 8, 'far snow is deep');
  f.applyHeatMelt(2, 0, 0, 3.4, 6.8, 1, null, 1, { stage: 2 });
  assert.ok(f.chunks.size > 0 && f.chunks.size <= 4, `only chunks near the hearth allocated (${f.chunks.size})`);
  // O(1) 누적 면적 == 전수 재계산
  const recount = () => {
    let area = 0;
    for (const ch of f.chunks.values()) for (let i = 0; i < ch.init.length; i++) if (ch.init[i] > 0.001) area += (1 - ch.depth[i] / ch.init[i]) * f.cellAreaM2;
    return area;
  };
  f.applyExplosionBlast(20, 20, 4, 30);
  assert.ok(f.meltedAreaM2 > 0 && Math.abs(f.meltedAreaM2 - recount()) < 1e-3, `incremental area matches full scan (${f.meltedAreaM2.toFixed(3)})`);
  // 세이브 델타: 바뀐 청크만, 되살리면 면적이 같음
  const saved = f.serialize();
  const keys = Object.keys(saved.chunks);
  assert.ok(keys.length > 0 && keys.length <= f.chunks.size, 'only changed chunks saved');
  assert.ok(JSON.stringify(saved).length < 60000, 'save delta stays small');
  const f2 = new SparseSnowField();
  f2.deserialize(JSON.parse(JSON.stringify(saved)));
  assert.ok(Math.abs(f2.meltedAreaM2 - f.meltedAreaM2) < 0.05, 'save round trip keeps melted area');
  assert.ok(Math.abs(f2.getThawRatio() - f.getThawRatio()) < 1e-4, 'save round trip keeps zone thaw');

  // v48 이전 세이브(96 x 96 배열) 옮기기: 화로 둘레 5m를 녹인 배열
  const cols = W.legacyGridSegments + 1;
  const cell = W.legacyFieldSize / W.legacyGridSegments;
  const legacy = [];
  for (let r = 0; r < cols; r++) for (let col = 0; col < cols; col++) {
    const x = -W.legacyFieldSize / 2 + col * cell;
    const z = -W.legacyFieldSize / 2 + r * cell;
    legacy.push(Math.hypot(x, z) < 5 ? 0 : getInitialSnowDepthAt(x, z));
  }
  const f3 = new SparseSnowField();
  assert.ok(f3.loadLegacyGrid(legacy));
  assert.ok(f3.getDepthAtWorld(0, 3) < 0.05 && f3.getDepthAtWorld(0, 12) > 0.4, 'legacy thaw carried over');
  assert.ok(Math.abs(f3.meltedAreaM2 - Math.PI * 25) < 15, `legacy melted area ~ pi*5^2 (${f3.meltedAreaM2.toFixed(1)})`);

  // 게임 루프: 1단계 고화력이면 m²가 계속 오르고, 2단계로 올리면 훨씬 빨라짐
  const g = new GameController();
  g.resetStorage();
  const H = g.state.hearth;
  const burn = (stage, secs) => {
    H.stage = stage;
    for (let t = 0; t < secs; t += 0.05) {
      H.currentFuel = bal.getHearthStageSpec(stage).maxFuel;
      H.currentHeat = 1;
      H.targetHeat = 1;
      g.update(0.05, {});
    }
    return g.state.world.meltedAreaM2;
  };
  const a10 = burn(1, 10);
  const a20 = burn(1, 10);
  assert.ok(a10 > 0 && a20 > a10, `stage 1 keeps melting (${a10.toFixed(1)} -> ${a20.toFixed(1)} m2)`);
  const s1Rate = (a20 - a10) / 10;
  const a30 = burn(2, 10);
  assert.ok((a30 - a20) / 10 > s1Rate * 3, 'stage 2 melts much faster');
  const a60 = burn(2, 30);
  assert.ok(a60 - a30 > 1, 'stage 2 boundary keeps moving 10-40s after upgrade');
  console.log('WORLD QA PASSED:', { chunks: g.snowGrid.chunks.size, meltedM2: Math.round(a60), stage1RatePerSec: Number(s1Rate.toFixed(2)) });
}
