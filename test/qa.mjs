/**
 * SNOWBOUND HEARTH v2 — Milestone 2 Automated QA
 * Reference: docs/04_ARCHITECTURE_AND_QA_SPEC.md (Section 4)
 */

import assert from 'node:assert/strict';
import { GameController } from '../src/game.js?v=18';
import {
  BALANCE,
  SNOW_BARRIER_DEPTH,
  getSplitPieces,
  getEffectiveSplitPieces,
  getAxeSwingProfile,
  getImpactHitstopSec,
  getDominoImpactDamage,
  getInitialSnowDepthAt,
  getTotalHeatRadius,
  getTotalHeatPower,
  getSnowMeltRateAtDistance,
  getBellowsMeltMultiplier,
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
  getMinigameSweepSpeed,
  getMinigameComboMult,
  evaluateBlockSwingAccuracy,
  getAxeStickChance,
  getAxeStickReleaseSec,
  getFellingNotchY,
} from '../src/data/balance.js?v=18';
import { UPGRADES, RELICS, getUpgradeCost } from '../src/data/upgrades.js?v=18';
import { PLAYER, WORLD, getGroundElevation } from '../src/config.js?v=18';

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
    while ((game.state.player.pendingSwing || game.state.minigame.pendingCut) && guard++ < 60) {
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
    combo: splitEv?.combo,
    comboMult: splitEv?.comboMult,
    isCrit: Boolean(splitEv?.isCrit || hitEv?.isCrit),
    isGlance: Boolean(splitEv?.isGlance || hitEv?.isGlance),
    isCharcoal: Boolean(splitEv?.isCharcoal),
    collected: Boolean(propEv),
  };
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

  // 임팩트 프레임 지연 검증: 클릭 직후 데미지 미적용 -> 0.10s(Wind-up/Hold 중) 미적용 -> 임팩트 프레임(0.25s)에 데미지 반영
  game.consumeEvents();
  const firstSwingStart = game.performPrimarySwing();
  assert.equal(firstSwingStart?.pending, true, 'Primary swing schedules delayed impact frame');
  assert.equal(firstSwingStart?.mode, 'horizontal_chop', 'Standing tree triggers horizontal_chop motion');
  assert.equal(tree0.hp, 90, 'Tree HP unchanged at click t=0 before impact delay completes');
  stepSim(game, 0.10);
  assert.equal(tree0.hp, 90, 'Tree HP still unchanged during wind-up/apex hold');
  stepSim(game, 0.16);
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

  // 결에서 90도 벗어난 빗맞은 타격 시 glance (-35% 데미지) 검증
  const offAngle = firstSeated.grainAngle + Math.PI * 0.5;
  assert.equal(evaluateBlockSwingAccuracy(offAngle, firstSeated.grainAngle, 0), 'glance');
  st.player.x = WORLD.blockPos.x - Math.sin(offAngle) * 1.35;
  st.player.z = WORLD.blockPos.z - Math.cos(offAngle) * 1.35;
  lookAt(game, WORLD.blockPos.x, WORLD.blockPos.z, 0.85);
  const glanceHit = swingAndImpact(game);
  assert.equal(glanceHit?.isGlance, true, 'Off-grain swing triggered glance penalty');
  assert.equal(glanceHit?.split, false, 'Glancing 0.65x hit leaves HP remaining');
  assert.ok(Math.abs(firstSeated.hp - 3.5) < 0.01, `Glancing swing dealt 6.5 damage (hp=${firstSeated.hp})`);

  // 결에 정확히 맞춘 타격으로 마무리 + 자동 수거 확인
  st.player.x = WORLD.blockPos.x - Math.sin(firstSeated.grainAngle) * 1.35;
  st.player.z = WORLD.blockPos.z - Math.cos(firstSeated.grainAngle) * 1.35;
  lookAt(game, WORLD.blockPos.x, WORLD.blockPos.z, 0.85);
  const finishSplit = swingAndImpact(game);
  assert.ok(finishSplit?.split && finishSplit?.isCrit, 'Aligned strike finished round with Critical Split');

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

  st.player.x = WORLD.blockPos.x - Math.sin(seatedRound.grainAngle) * 1.35;
  st.player.z = WORLD.blockPos.z - Math.cos(seatedRound.grainAngle) * 1.35;
  lookAt(game, WORLD.blockPos.x, WORLD.blockPos.z, 0.85);
  let blockSplit = null;
  for (let i = 0; i < 5; i++) {
    const res = swingAndImpact(game);
    if (res?.split) {
      blockSplit = res;
      break;
    }
  }
  assert.ok(blockSplit?.split, 'On-block round split succeeded');
  assert.equal(blockSplit.pieceCount, 8, 'On-block round split yielded upgraded 8 pieces');
  assert.equal(blockSplit.isCrit, true, 'On-block round split triggered Critical Split');
  assert.ok(st.resources.resin > 0, 'Critical Split on block dropped Golden Resin');

  // 6. 동적 열원 프롬프트(Stage 1 -> Stage 2) 및 연료/장작 동시 적립 검증
  stepSim(game, 1.3);
  st.player.x = WORLD.hearthPos.x + 1.4;
  st.player.z = WORLD.hearthPos.z + 1.0;
  lookAt(game, WORLD.hearthPos.x, WORLD.hearthPos.z, 0.6);
  const s1Target = game.updateTargetRaycast();
  assert.ok(s1Target?.prompt.includes('작은 모닥불에 장작 넣기'), `Stage 1 prompt dynamic check: ${s1Target?.prompt}`);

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
  assert.ok(s2Target?.prompt.includes('돌 화덕에 장작 넣기'), `Stage 2 prompt dynamic check: ${s2Target?.prompt}`);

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
  assert.ok(trunkRay?.prompt.includes('HP 8/8'), `Trunk prompt displays aimed cut HP (24 HP / 3 cuts): ${trunkRay?.prompt}`);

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
  assert.ok(stoneRay?.prompt.includes('화강암 돌 채굴 (HP'), `Stone prompt shows axe mining HP: ${stoneRay?.prompt}`);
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
  assert.ok(s1ForgeRay?.prompt.includes('[E] 강화소 열기'), `Forge prompt check: ${s1ForgeRay?.prompt}`);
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

  // 20. Batch 2: 탑뷰 '결 회전 컷' 미니게임 · 화구 문 개폐 · 4단계 도끼 진화 · 폭염 8초 피버 검증
  assert.equal(BALANCE.chop.pickupDelaySec, 0.7, 'Pickup delay configured to 0.7s');
  assert.deepEqual(
    [getAxeVisualTier(0), getAxeVisualTier(3), getAxeVisualTier(8), getAxeVisualTier(15)],
    [0, 1, 2, 3],
    'Axe visual evolution tiers resolve at Lv 0/3/8/15'
  );
  assert.ok(getMinigameSweepSpeed(5) < getMinigameSweepSpeed(0), 'crit_mastery stabilizes minigame guide speed');
  assert.equal(getMinigameComboMult(1), 1.0);
  assert.equal(getMinigameComboMult(2), 1.2);
  assert.equal(getMinigameComboMult(3), 1.5);
  assert.equal(getMinigameComboMult(5), 2.0);

  game.setPrototypeSplitOverride(3); // 8등분
  game.state.entities.rounds = [
    { id: game.nextEntityId++, x: WORLD.blockPos.x, z: WORLD.blockPos.z, tier: 1, isGoldenGiant: false, hp: 10, maxHp: 10, grainAngle: 0.4, onBlock: true, onBlockQueue: false },
    { id: game.nextEntityId++, x: WORLD.blockPos.x + 1.1, z: WORLD.blockPos.z, tier: 1, isGoldenGiant: false, hp: 10, maxHp: 10, grainAngle: 1.0, onBlock: false, onBlockQueue: true },
  ];
  game.state.player.x = WORLD.blockPos.x - 1.3;
  game.state.player.z = WORLD.blockPos.z;
  lookAt(game, WORLD.blockPos.x, WORLD.blockPos.z, getGroundElevation(WORLD.blockPos.x, WORLD.blockPos.z) + 0.85);
  assert.equal(game.performInteract()?.action, 'enter_minigame', '[E] on seated round enters top-view minigame');
  assert.equal(game.state.minigame.active, true);

  stepSim(game, 0.25);
  assert.ok(game.state.minigame.guideAngle > 0, 'Minigame guide line rotates');

  // 결 구간 적중 -> 임팩트 프레임 동기화 8등분 폭발 + 콤보 + 송진 보너스 + 0.35초 후 다음 토막 자동 리필
  game.state.minigame.guideAngle = 0.4;
  game.state.player.swingCooldown = 0;
  const resinBeforeMg = game.state.resources.resin;
  const mgCritRes = swingAndImpact(game);
  assert.equal(mgCritRes?.split, true);
  assert.equal(mgCritRes?.isCrit, true);
  assert.equal(mgCritRes?.combo, 1);
  assert.equal(mgCritRes?.pieceCount, 8);
  assert.ok(game.state.resources.resin > resinBeforeMg, 'Minigame crit grants Golden Resin');
  assert.equal(game.state.minigame.active, true, 'Minigame stays active while waiting for 0.35s refill');
  assert.ok(game.state.minigame.refillTimer > 0, 'Refill timer scheduled after split');
  stepSim(game, 0.38);
  assert.ok(game.state.entities.rounds.some((r) => r.onBlock), 'Queued round auto-refilled onto Chopping Block after 0.35s');

  // 결에서 빗나감 -> 실패 막힘 없이 2등분 기본 분할 후 토막 없으면 자동 복귀
  game.state.minigame.guideAngle = 1.0 + Math.PI * 0.5;
  game.state.player.swingCooldown = 0;
  const mgMissRes = swingAndImpact(game);
  assert.equal(mgMissRes?.isCrit, false);
  assert.equal(mgMissRes?.pieceCount, 2, 'Off-grain miss still splits into 2 pieces without blocking');
  assert.equal(game.state.minigame.active, true, 'Top view holds so the final split is visible');
  game.state.player.swingCooldown = 0;
  assert.equal(game.performPrimarySwing(), null, 'Clicking during the final hold does nothing');
  assert.equal(game.state.minigame.active, true, 'Clicking during the final hold does not cut it short');
  stepSim(game, 0.85);
  assert.equal(game.state.minigame.active, false, 'Minigame auto-exits when chopping block empties');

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
  const feverSplit = swingAndImpact(game);
  assert.equal(feverSplit?.isCharcoal, true, 'Fever split creates charcoal firewood');

  game.state.player.carryFirewood = [{ tier: 1, fuel: 6, isCrit: false, isGolden: false, isCharcoal: true }];
  game.state.player.x = WORLD.hearthPos.x + 1.5;
  game.state.player.z = WORLD.hearthPos.z + 1.3;
  lookAt(game, WORLD.hearthPos.x, WORLD.hearthPos.z, getGroundElevation(WORLD.hearthPos.x, WORLD.hearthPos.z) + 0.7);
  game.consumeEvents();
  assert.equal(game.performInteract()?.action, 'feed_hearth');
  assert.ok(game.state.hearth.fireboxDoorTimer > 0, 'Stage 3 firebox door opens on feed_hearth');
  stepSim(game, 1.0);
  const doorClosedEv = game.consumeEvents().some((e) => e.type === 'firebox_closed');
  assert.equal(doorClosedEv, true, 'Firebox door closed event emitted after throw completes');

  // 21. save-systems 스킬 검증: v3 저장 · 백업 회전(.bak) 손상 복구 · v1->v3 마이그레이션 · 미래 버전 거부
  game.resetStorage();
  game.state.resources.firewood = 123;
  assert.equal(game.saveToStorage(), true);
  const savedV2 = JSON.parse(globalThis.localStorage.getItem('snowbound_hearth_save_v2'));
  assert.equal(savedV2.saveVersion, 3, 'Saved payload stamped with integer saveVersion=3');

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

  // 22. M2.7 Step 1/4: 3대 버그 수정 · 4종 수종 · 그루터기 제거 · 지형 스무딩 검증
  game.resetStorage();

  // 22-a. 모탕 분할 조각이 결의 양옆으로 절반씩 갈라지고, 1인칭에서는 플레이어 쪽으로 날아오지 않는지 검증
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
  game.state.entities.rounds[0].grainAngle = game.state.player.yaw;
  swingAndImpact(game);
  assert.equal(game.state.entities.woodPieces.length, 8, '8 wood pieces spawned from block split');
  const awayDx1 = WORLD.blockPos.x - game.state.player.x;
  const awayDz1 = WORLD.blockPos.z - game.state.player.z;
  const awayLen1 = Math.hypot(awayDx1, awayDz1);
  assert.deepEqual(countSplitSides(game.state.entities.woodPieces, game.state.player.yaw), [4, 4], 'Pieces split evenly to both sides of the grain');
  for (const wp of game.state.entities.woodPieces) {
    const toAway = (wp.vx * awayDx1 + wp.vz * awayDz1) / awayLen1;
    assert.ok(toAway >= 0.2, `First-person split never launches toward the player (${toAway.toFixed(3)})`);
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
  assert.equal(game.performInteract()?.action, 'enter_minigame');
  game.state.minigame.guideAngle = 0.4;
  game.state.player.swingCooldown = 0;
  swingAndImpact(game);
  const [sideA, sideB] = countSplitSides(game.state.entities.woodPieces, 0.4);
  assert.ok(sideA > 0 && sideA === sideB, 'Minigame pieces split evenly to both sides of the grain');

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
    getFuelPerPiece(1, false, 0, true, [], 'oak') > getFuelPerPiece(1, false, 0, true, [], 'pine'),
    'Oak firewood yields higher fuel than Pine'
  );
  assert.ok(
    getFuelPerPiece(1, false, 0, true, [], 'deadwood') > getFuelPerPiece(1, false, 0, true, [], 'pine') &&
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
  const testR = 40;
  const testC = 40;
  const testIdx = testR * sGrid.cols + testC;
  sGrid.depth[testIdx] = 0;
  sGrid.depth[(testR - 1) * sGrid.cols + testC] = 2.0;
  sGrid.depth[(testR + 1) * sGrid.cols + testC] = 2.0;
  const smoothedEdge = sGrid.getSmoothedDepthAtIndex(testIdx);
  assert.ok(smoothedEdge > 0 && smoothedEdge < 2.0, `1-pass neighbor average smooths boundary height (got ${smoothedEdge.toFixed(3)})`);

  // 23. M2.7 Step 2/4: 4구간 스윙·임팩트 동기화 · 도끼 티어별 타격 변화 · 도미노 벌목 · 토막 탄성 반동 검증
  game.resetStorage();

  // 23-a. 4구간 스윙 프로파일 합산 일치 및 Apex Hold(0.04s) / Hitstop(0.04s) 검증
  for (const lv of [0, 3, 8, 15]) {
    const prof = getAxeSwingProfile(lv);
    const sum = prof.windupSec + prof.apexHoldSec + prof.strikeSec + prof.recoilSec + prof.recoverySec;
    assert.ok(Math.abs(sum - prof.totalDuration) < 0.0001, `Lv ${lv} 4-phase swing segments sum to totalDuration`);
    assert.equal(prof.apexHoldSec, 0.04, `Lv ${lv} apexHoldSec is 0.04s`);
    assert.equal(prof.hitstopSec, 0.04, `Lv ${lv} hitstopSec is 0.04s`);
  }

  // 타격 종류별 월드 히트스톱: 일반 < 분할 < 벌목 < 크리티컬, 플레이어 타격이 아니면 0
  const stopOf = (type, extra = {}) => getImpactHitstopSec({ type, hitstopSec: 0.04, ...extra });
  assert.ok(stopOf('axe_hit') < stopOf('round_split'));
  assert.ok(stopOf('round_split') < stopOf('tree_falling'));
  assert.ok(stopOf('tree_falling') < stopOf('round_split', { isCrit: true }));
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
  near(getAxeStickReleaseSec(0), 0.75, 'Tier 0 release');
  near(getAxeStickReleaseSec(2), 0.75 * 0.6, 'Tier 2 release');
  near(getAxeStickReleaseSec(9), 0.75 * 0.35, 'Release floor');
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
    assert.equal(ev1.find((e) => e.type === 'axe_swing_start').cutStyle, 'diagonal', 'Odd hit is diagonal');
    assert.ok(ev1.find((e) => e.type === 'axe_hit').stuck && fp.axeStuck, 'Axe sticks on low roll');
    fp.axeStuck.elapsed = 0;
    assert.equal(game.performPrimarySwing(), null, 'Click inside grace window ignored');
    stepSim(game, 0.12);
    assert.equal(game.performPrimarySwing({ auto: true }), null, 'Held button does not pull the axe');
    const hpBeforePull = ft.hp;
    assert.ok(game.performPrimarySwing()?.pulled, 'Fresh click twists axe free');
    near(hpBeforePull - ft.hp, 10 * 0.35, 'Pull deals 35% base damage');
    game.consumeEvents();
    const ev2 = impactOnce();
    assert.equal(ev2.find((e) => e.type === 'axe_swing_start').cutStyle, 'flat', 'Even hit is flat');
    assert.equal(fp.axeStuck, null, 'No re-stick on 1st hit after sticking');
    impactOnce();
    assert.equal(fp.axeStuck, null, 'No re-stick on 2nd hit after sticking');
    impactOnce();
    assert.ok(fp.axeStuck, 'Can stick again on 3rd hit');
    const hpBeforeRelease = ft.hp;
    stepSim(game, 0.8);
    assert.equal(fp.axeStuck, null, 'Axe frees itself after release time');
    assert.equal(ft.hp, hpBeforeRelease, 'Natural release deals no damage');
    fp.stickCooldownHits = 0;
    impactOnce();
    stepSim(game, 0.12);
    const hpBeforeShake = ft.hp;
    game.rotateLook(0.08, 0);
    assert.ok(fp.axeStuck, 'One-way look does not pull the axe');
    game.rotateLook(-0.08, 0);
    assert.equal(fp.axeStuck, null, 'Left-right mouse shake pulls the axe');
    assert.ok(ft.hp < hpBeforeShake);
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

  // 24. M2.7 Step 3/4: 모탕 연속 리듬 분할 미니게임 · 0.35초 자동 리필 · 콤보 배율(x1.0->x1.2->x1.5->x2.0) 검증
  game.resetStorage();
  assert.deepEqual(
    [1, 2, 3, 5, 7].map((c) => getMinigameComboMult(c)),
    [1.0, 1.2, 1.5, 2.0, 2.0],
    'Minigame combo multiplier table matches 1->1.0, 2->1.2, 3->1.5, 5+->2.0'
  );

  game.state.entities.rounds = [
    { id: game.nextEntityId++, x: WORLD.blockPos.x, z: WORLD.blockPos.z, tier: 1, species: 'pine', isGoldenGiant: false, hp: 10, maxHp: 10, grainAngle: 0.3, onBlock: true, onBlockQueue: false },
    { id: game.nextEntityId++, x: WORLD.blockPos.x + 1.2, z: WORLD.blockPos.z, tier: 1, species: 'pine', isGoldenGiant: false, hp: 10, maxHp: 10, grainAngle: 0.6, onBlock: false, onBlockQueue: true },
    { id: game.nextEntityId++, x: WORLD.blockPos.x - 1.2, z: WORLD.blockPos.z + 0.5, tier: 1, species: 'pine', isGoldenGiant: false, hp: 10, maxHp: 10, grainAngle: 0.9, onBlock: false, onBlockQueue: true },
  ];
  game.state.player.x = WORLD.blockPos.x - 1.3;
  game.state.player.z = WORLD.blockPos.z;
  lookAt(game, WORLD.blockPos.x, WORLD.blockPos.z, getGroundElevation(WORLD.blockPos.x, WORLD.blockPos.z) + 0.85);
  assert.equal(game.performInteract()?.action, 'enter_minigame', 'Entered continuous rhythm block mode');

  // 1타: 임팩트 지연(0.09s) 전에는 토막 유지 -> 임팩트 후 분할 + 0.35초 리필 타이머 가동
  game.state.minigame.guideAngle = 0.3;
  game.state.player.swingCooldown = 0;
  const cut1Start = game.performPrimarySwing();
  assert.equal(cut1Start?.pending, true, 'Minigame cut waits for strike impact frame');
  assert.equal(game.state.entities.rounds.filter((r) => r.onBlock).length, 1, 'Round stays seated until impact frame');
  stepSim(game, 0.12);
  assert.equal(game.state.minigame.combo, 1);
  assert.equal(game.state.minigame.active, true, 'Remains in top-view mode while waiting for next queued round');
  assert.ok(game.state.minigame.refillTimer > 0.2, '0.35s refill delay active before next round slides in');

  // 0.35초 경과 후 block_round_refilled 이벤트 및 다음 토막 자동 안착 확인
  game.consumeEvents();
  stepSim(game, 0.36);
  const refillEv = game.consumeEvents().find((e) => e.type === 'block_round_refilled');
  assert.ok(refillEv, 'block_round_refilled emitted after 0.35s delay');
  assert.equal(game.state.entities.rounds.filter((r) => r.onBlock).length, 1, 'Second round refilled onto center of block');

  // 2타: 2 COMBO x1.2 확인
  game.state.minigame.guideAngle = 0.6;
  game.state.player.swingCooldown = 0;
  const cut2 = swingAndImpact(game);
  assert.equal(cut2?.combo, 2);
  assert.equal(cut2?.comboMult, 1.2);
  assert.equal(game.state.minigame.active, true);
  stepSim(game, 0.38);

  // 3타: 3 COMBO x1.5 확인 + 대기열 소진 시 자동 1인칭 복귀
  game.state.minigame.guideAngle = 0.9;
  game.state.player.swingCooldown = 0;
  const cut3 = swingAndImpact(game);
  assert.equal(cut3?.combo, 3);
  assert.equal(cut3?.comboMult, 1.5);
  assert.equal(game.state.minigame.active, true, 'Top view holds after the last queued round');
  stepSim(game, 0.85);
  assert.equal(game.state.minigame.active, false, 'Auto-returns to FPS camera when all queued rounds finish');

  // 작업 도중 [E] / exitBlockMinigame() 수동 복귀 + 점유된 모탕에 [E] 대기열 적재 검증
  game.state.entities.rounds = [
    { id: game.nextEntityId++, x: WORLD.blockPos.x, z: WORLD.blockPos.z, tier: 1, species: 'pine', isGoldenGiant: false, hp: 10, maxHp: 10, grainAngle: 0.2, onBlock: true, onBlockQueue: false },
  ];
  game.state.player.carryRounds = [
    { tier: 1, species: 'pine', isGoldenGiant: false, hp: 10, maxHp: 10, grainAngle: 0.5 },
  ];
  assert.equal(game.performInteract()?.action, 'queue_round_at_block', 'Holding second round on occupied block queues it at block');
  assert.equal(game.state.minigame.active, false);
  assert.equal(game.performInteract()?.action, 'enter_minigame');
  assert.equal(game.state.minigame.active, true);
  assert.equal(game.performInteract()?.action, 'exit_minigame', '[E] cleanly exits continuous minigame mode');
  assert.equal(game.state.minigame.active, false);

  // 25. Milestone 2.7 Step 4/4: Stage 2+ 난로 풀무질(Bellows) 3연타 -> 10초 백열 연소(해빙 2.0x) & 쿨다운 25초 & Step 1~4 통합 검증
  assert.equal(game.state.hearth.stage, 1);
  assert.equal(game.pumpBellows().reason, 'stage_locked', 'Bellows locked at Stage 1 Campfire');

  game.state.resources.firewood = Math.max(game.state.resources.firewood, 120);
  game.state.hearth.yardStonesCollected = Math.max(game.state.hearth.yardStonesCollected, 3);
  assert.equal(game.rebuildHearth(), true, 'Rebuild to Stage 2 Stone Hearth succeeds');
  assert.equal(game.state.hearth.stage, 2);

  const stage2MaxFuel = getHearthStageSpec(2).maxFuel;
  game.state.hearth.currentFuel = stage2MaxFuel * 0.12; // 20% 미만
  game.consumeEvents();
  const lowFuelRes = game.pumpBellows();
  assert.equal(lowFuelRes.ok, false);
  assert.equal(lowFuelRes.reason, 'low_fuel', 'Bellows blocked when hearth fuel < 20%');
  assert.ok(
    game.consumeEvents().some((e) => e.type === 'bellows_blocked' && e.reason === 'low_fuel'),
    'Low fuel emits bellows_blocked event'
  );

  // 연료 >= 20% 상태에서 3D 풀무 조준 레이캐스트 + [E] 3회 펌핑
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
  assert.ok(bHit?.prompt.includes('(0/3)'), 'Initial bellows prompt shows (0/3)');

  game.consumeEvents();
  const pump1 = game.performInteract();
  assert.equal(pump1?.action, 'bellows_pumped');
  assert.equal(pump1?.pumps, 1);
  assert.ok(game.state.hearth.bellowsAnimTimer > 0, 'Pump 1 starts bellows squeeze animation');
  const pump2 = game.performInteract();
  assert.equal(pump2?.pumps, 2);
  const pump3 = game.performInteract();
  assert.equal(pump3?.action, 'bellows_overburn');
  assert.equal(pump3?.triggered, true);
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

runQA();
