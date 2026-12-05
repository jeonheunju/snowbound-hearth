/**
 * SNOWBOUND HEARTH v2 — Milestone 2 Automated QA
 * Reference: docs/04_ARCHITECTURE_AND_QA_SPEC.md (Section 4)
 */

import assert from 'node:assert/strict';
import { GameController } from '../src/game.js?v=9';
import {
  SNOW_BARRIER_DEPTH,
  getSplitPieces,
  getInitialSnowDepthAt,
  getTotalHeatRadius,
  getTotalHeatPower,
  getHearthStageSpec,
  getSmeltRecipe,
  getTreeMaxHp,
  getRoundMaxHp,
  evaluateBlockSwingAccuracy,
} from '../src/data/balance.js?v=9';
import { UPGRADES, RELICS, getUpgradeCost } from '../src/data/upgrades.js?v=9';
import { PLAYER, WORLD, getGroundElevation } from '../src/config.js?v=9';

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

function lookAt(game, tx, tz, ty = 0.8) {
  const p = game.state.player;
  const dx = tx - p.x;
  const dz = tz - p.z;
  const dy = ty - (p.y + 1.68);
  const horiz = Math.hypot(dx, dz);
  p.yaw = Math.atan2(dx, dz);
  p.pitch = Math.atan2(dy, Math.max(0.001, horiz));
}

function runQA() {
  const game = new GameController();
  const st = game.state;

  // 1. 초기 스폰 및 도달 가능 소나무 & 눈벽 차단 확인
  const spawnDepth = game.snowGrid.getDepthAtWorld(st.player.x, st.player.z);
  assert.ok(spawnDepth < SNOW_BARRIER_DEPTH, `Spawn depth (${spawnDepth.toFixed(2)}m) must be walkable`);

  st.player.x = 0.55;
  st.player.z = 2.0;
  lookAt(game, 0.55, -6.0, 1.4);
  stepSim(game, 2.5, { forward: true });
  assert.ok(st.player.z < 2.0, 'Player moved forward via WASD');
  assert.ok(st.player.z > -3.0, `Deep snow barrier (>= ${SNOW_BARRIER_DEPTH}m) blocked player`);
  assert.ok(st.player.snowBlockedTimer > 0, 'Snow wall hint timer triggered');

  // 2. 과충전 열기 반경 보너스 수식 (+22% max when fuel/maxFuel > 0.5) 검증
  const s1Spec = getHearthStageSpec(1);
  const rHalf = getTotalHeatRadius(1, 0, false, s1Spec.maxFuel * 0.5);
  const rFull = getTotalHeatRadius(1, 0, false, s1Spec.maxFuel);
  assert.ok(Math.abs(rHalf - 3.2) < 0.001, `At <=50% fuel, Stage 1 radius is 3.2m (got ${rHalf})`);
  assert.ok(Math.abs(rFull - 3.2 * 1.22) < 0.001, `At 100% fuel, Stage 1 radius scales +22% (got ${rFull})`);

  // 3. 현장 절단 금지('원목 운반 -> 모탕 작업' 필수화) & 모탕 결 조준 컨트롤 검증
  game.setPrototypeSplitOverride(3); // 8등분 모드 활성화
  assert.equal(getSplitPieces(game.getActiveSplitLevel()), 8);

  const tree0 = st.entities.trees[0];
  const treeDepth = getInitialSnowDepthAt(tree0.x, tree0.z, WORLD.hearthPos.x, WORLD.hearthPos.z);
  assert.ok(treeDepth < SNOW_BARRIER_DEPTH, 'Starter tree #1 reachable at t=0');

  st.player.x = tree0.x - 1.3;
  st.player.z = tree0.z;
  lookAt(game, tree0.x, tree0.z, 1.2);
  let felled = false;
  for (let i = 0; i < 6; i++) {
    st.player.swingCooldown = 0;
    if (game.performPrimarySwing()?.felled) {
      felled = true;
      break;
    }
  }
  assert.ok(felled, 'Standing starter tree felled');
  stepSim(game, 0.9);
  assert.equal(st.entities.trunks.length, 1, 'WholeTrunk spawned');

  // 바닥 원목/토막을 현장에서 직접 도끼질하면 차단('must_use_block')되는지 검증
  const forestTrunk = st.entities.trunks[0];
  st.player.x = forestTrunk.x - 1.1;
  st.player.z = forestTrunk.z;
  lookAt(game, forestTrunk.x, forestTrunk.z, 0.3);
  const blockedTrunkSwing = game.performPrimarySwing();
  assert.equal(blockedTrunkSwing?.blocked, true, 'Ground trunk bucking is blocked off the chopping block');
  assert.equal(blockedTrunkSwing?.reason, 'must_use_block');

  const groundDummyRound = {
    id: game.nextEntityId++,
    x: forestTrunk.x + 1.1,
    z: forestTrunk.z,
    tier: 1,
    isGoldenGiant: false,
    hp: 10,
    maxHp: 10,
    grainAngle: 0,
    onBlock: false,
    onBlockQueue: false,
  };
  st.entities.rounds.push(groundDummyRound);
  st.player.x = groundDummyRound.x - 1.0;
  st.player.z = groundDummyRound.z;
  lookAt(game, groundDummyRound.x, groundDummyRound.z, 0.28);
  st.player.swingCooldown = 0;
  const blockedRoundSwing = game.performPrimarySwing();
  assert.equal(blockedRoundSwing?.blocked, true, 'Ground round splitting is blocked off the chopping block');
  st.entities.rounds.pop();

  // [E]로 원목을 어깨에 메고 모탕까지 옮겨 토막 내기 & 결 조준(빗맞음 vs 크리티컬) 검증
  st.player.x = forestTrunk.x - 1.0;
  st.player.z = forestTrunk.z;
  lookAt(game, forestTrunk.x, forestTrunk.z, 0.3);
  assert.equal(game.performInteract()?.action, 'pickup_trunk', 'Picked up forest trunk with [E]');

  st.player.x = WORLD.blockPos.x - 1.2;
  st.player.z = WORLD.blockPos.z + 1.1;
  lookAt(game, WORLD.blockPos.x, WORLD.blockPos.z, 0.55);
  assert.equal(game.performInteract()?.action, 'place_trunk_on_block', 'Placed forest trunk on Chopping Block');

  lookAt(game, WORLD.blockPos.x, WORLD.blockPos.z, 0.78);
  let buckedFirst = false;
  for (let i = 0; i < 5; i++) {
    st.player.swingCooldown = 0;
    if (game.performPrimarySwing()?.bucked) {
      buckedFirst = true;
      break;
    }
  }
  assert.ok(buckedFirst, 'Forest trunk bucked once placed onto Chopping Block');
  const firstSeated = st.entities.rounds.find((r) => r.onBlock);
  assert.ok(firstSeated, 'First round seated on Chopping Block');

  // 결에서 90도 벗어난 빗맞은 타격 시 glance (-35% 데미지) 검증
  const offAngle = firstSeated.grainAngle + Math.PI * 0.5;
  assert.equal(evaluateBlockSwingAccuracy(offAngle, firstSeated.grainAngle, 0), 'glance');
  st.player.x = WORLD.blockPos.x - Math.sin(offAngle) * 1.35;
  st.player.z = WORLD.blockPos.z - Math.cos(offAngle) * 1.35;
  lookAt(game, WORLD.blockPos.x, WORLD.blockPos.z, 0.85);
  st.player.swingCooldown = 0;
  const glanceHit = game.performPrimarySwing();
  assert.equal(glanceHit?.isGlance, true, 'Off-grain swing triggered glance penalty');
  assert.equal(glanceHit?.split, false, 'Glancing 0.65x hit leaves HP remaining');
  assert.ok(Math.abs(firstSeated.hp - 3.5) < 0.01, `Glancing swing dealt 6.5 damage (hp=${firstSeated.hp})`);

  // 결에 정확히 맞춘 타격으로 마무리 + 자동 수거 확인
  st.player.x = WORLD.blockPos.x - Math.sin(firstSeated.grainAngle) * 1.35;
  st.player.z = WORLD.blockPos.z - Math.cos(firstSeated.grainAngle) * 1.35;
  lookAt(game, WORLD.blockPos.x, WORLD.blockPos.z, 0.85);
  st.player.swingCooldown = 0;
  const finishSplit = game.performPrimarySwing();
  assert.ok(finishSplit?.split && finishSplit?.isCrit, 'Aligned strike finished round with Critical Split');

  // 대기 중이던 2번째 토막도 모탕 위로 자동 안착 후 마저 분할해 모탕을 비움
  const secondSeated = st.entities.rounds.find((r) => r.onBlock);
  assert.ok(secondSeated, 'Second queued round auto-seated onto block');
  st.player.x = WORLD.blockPos.x - Math.sin(secondSeated.grainAngle) * 1.35;
  st.player.z = WORLD.blockPos.z - Math.cos(secondSeated.grainAngle) * 1.35;
  lookAt(game, WORLD.blockPos.x, WORLD.blockPos.z, 0.85);
  st.player.swingCooldown = 0;
  const secondSplit = game.performPrimarySwing();
  assert.ok(secondSplit?.split, 'Second auto-queued round split cleanly');
  assert.equal(st.entities.rounds.some((r) => r.onBlock), false, 'Chopping block now empty for next trunk');

  // 4. 자동 수거(Auto-Collect) 확인: [E]를 누르지 않아도 2.2m 반경 내 땔감이 포물선으로 자동 수거됨
  stepSim(game, 1.0);
  assert.ok(st.player.carryFirewood.length >= 2, `Auto-collect pulled ground woodPieces without pressing E (carried=${st.player.carryFirewood.length})`);

  // 5. 두 번째 소나무 벌목 -> [E] 원목 들기 -> 모탕 위에 올리기 -> 1타 토막 내기 -> 모탕 위 8등분 & 결 크리티컬 검증
  const tree1 = st.entities.trees[1];
  st.player.x = tree1.x - 1.3;
  st.player.z = tree1.z;
  lookAt(game, tree1.x, tree1.z, 1.2);
  for (let i = 0; i < 6; i++) {
    st.player.swingCooldown = 0;
    if (game.performPrimarySwing()?.felled) break;
  }
  stepSim(game, 0.9);
  const trunk2 = st.entities.trunks[0];
  st.player.x = trunk2.x - 1.0;
  st.player.z = trunk2.z;
  lookAt(game, trunk2.x, trunk2.z, 0.3);
  assert.equal(game.performInteract()?.action, 'pickup_trunk', 'Picked up WholeTrunk with [E]');

  // 모탕 앞 이동 후 [E]로 원목을 모탕 위에 올리기
  st.player.x = WORLD.blockPos.x - 1.2;
  st.player.z = WORLD.blockPos.z + 1.1;
  lookAt(game, WORLD.blockPos.x, WORLD.blockPos.z, 0.55);
  assert.equal(game.performInteract()?.action, 'place_trunk_on_block', 'Placed WholeTrunk directly onto Chopping Block');

  // 모탕 위 원목 토막 내기 -> 첫 토막 자동 안착 + 대기 토막 정렬
  lookAt(game, WORLD.blockPos.x, WORLD.blockPos.z, 0.78);
  let blockBucked = false;
  for (let i = 0; i < 5; i++) {
    st.player.swingCooldown = 0;
    if (game.performPrimarySwing()?.bucked) {
      blockBucked = true;
      break;
    }
  }
  assert.ok(blockBucked, 'Trunk bucked directly on Chopping Block');
  const seatedRound = st.entities.rounds.find((r) => r.onBlock);
  assert.ok(seatedRound, 'First round automatically seated on Chopping Block');

  // 모탕 위 토막을 결 각도에 맞춰 8등분 피자 + 크리티컬 분할 검증 (결 방향 반대편에 서서 모탕 조준)
  st.player.x = WORLD.blockPos.x - Math.sin(seatedRound.grainAngle) * 1.35;
  st.player.z = WORLD.blockPos.z - Math.cos(seatedRound.grainAngle) * 1.35;
  lookAt(game, WORLD.blockPos.x, WORLD.blockPos.z, 0.85);
  let blockSplit = null;
  for (let i = 0; i < 5; i++) {
    st.player.swingCooldown = 0;
    const res = game.performPrimarySwing();
    if (res?.split) {
      blockSplit = res;
      break;
    }
  }
  assert.ok(blockSplit?.split, 'On-block round split succeeded');
  assert.equal(blockSplit.pieceCount, 8, 'On-block round split yielded upgraded 8 pieces');
  assert.equal(blockSplit.isCrit, true, 'On-block round split triggered Critical Split');
  assert.ok(st.resources.resin > 0, 'Critical Split on block dropped Golden Resin');
  assert.ok(st.entities.rounds.some((r) => r.onBlock), 'Next queued round automatically slid onto block');

  // 6. 동적 열원 프롬프트(Stage 1 -> Stage 2) 및 연료/장작 동시 적립 검증
  stepSim(game, 0.9);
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

  // 8. Zone 1~4 월드 엔티티 밀도 검증
  assert.equal(st.entities.trees.length, 36, '36 trees across Zones 1-4');
  const scrapProps = st.entities.props.filter((p) => p.type === 'scrap');
  const canisterProps = st.entities.props.filter((p) => p.type === 'canister');
  const crateProps = st.entities.props.filter((p) => p.type === 'crate');
  assert.ok(scrapProps.length >= 15, `Expected >= 15 scrap veins (got ${scrapProps.length})`);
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
    st.player.swingCooldown = 0;
    const hit = game.performPrimarySwing();
    if (hit?.collected || scrap0.collected) {
      scrapCollected = true;
      break;
    }
  }
  assert.ok(scrapCollected && scrap0.collected, 'Scrap vein broken by axe');
  stepSim(game, 1.0);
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

  // 18. M2 폴리싱 5종 수식/물리/프롬프트/펄스 검증
  // 18-a. 거대 황금 고목 Zone 연동 체력 수식 검증
  const goldenZ1TreeHp = getTreeMaxHp(4, true, 1);
  const goldenZ1RoundHp = getRoundMaxHp(4, true, 1);
  assert.ok(goldenZ1TreeHp >= 60 && goldenZ1TreeHp <= 80, `Zone 1 golden giant tree HP in [60,80] (got ${goldenZ1TreeHp})`);
  assert.ok(goldenZ1RoundHp >= 20 && goldenZ1RoundHp <= 25, `Zone 1 golden giant round HP in [20,25] (got ${goldenZ1RoundHp})`);
  assert.ok(
    getTreeMaxHp(4, true, 4) > getTreeMaxHp(4, true, 2) && getTreeMaxHp(4, true, 2) > goldenZ1TreeHp,
    'Golden giant HP scales progressively across Zones 1-4'
  );

  // 18-b. FOV(75~78), 사거리(3.8m), 수평 충돌 밀어내기(0.85~1.1m) 검증
  assert.equal(PLAYER.reach, 3.8, 'Axe/interact reach expanded to 3.8m');
  assert.ok(PLAYER.fov >= 75 && PLAYER.fov <= 78, `FOV widened to ${PLAYER.fov} deg`);
  const tNear = game.state.entities.trees[0];
  game.state.player.x = tNear.x + 0.35;
  game.state.player.z = tNear.z;
  stepSim(game, 0.05);
  assert.ok(
    Math.hypot(game.state.player.x - tNear.x, game.state.player.z - tNear.z) >= 0.85,
    'Player horizontally pushed out from standing tree trunk (>= 0.85m)'
  );

  // 18-c. 원목/토막 HP 프롬프트 & axe_hit damageRatio + 6s 장작 투입 반경 확장 펄스 검증
  game.state.entities.trunks.push({
    id: game.nextEntityId++,
    x: WORLD.blockPos.x,
    z: WORLD.blockPos.z,
    rotY: 0,
    tier: 1,
    isGoldenGiant: true,
    roundsLeft: 4,
    hp: 24,
    maxHp: 24,
    onBlock: true,
  });
  game.state.player.x = WORLD.blockPos.x - 1.4;
  game.state.player.z = WORLD.blockPos.z;
  const blkGy = getGroundElevation(WORLD.blockPos.x, WORLD.blockPos.z);
  lookAt(game, WORLD.blockPos.x, WORLD.blockPos.z, blkGy + 0.78);
  const trunkRay = game.updateTargetRaycast();
  assert.ok(trunkRay?.prompt.includes('HP 24/24'), `Trunk prompt displays HP readout: ${trunkRay?.prompt}`);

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
    game.state.player.swingCooldown = 0;
    game.performPrimarySwing();
  }
  assert.equal(stone0.collected, true, 'Granite stone shattered by axe swings');
  stepSim(game, 1.0);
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
