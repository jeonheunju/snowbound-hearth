/**
 * SNOWBOUND HEARTH v2 — Milestone 1.5 Core Loop Automated QA
 * Reference: docs/04_ARCHITECTURE_AND_QA_SPEC.md (Section 4)
 */

import assert from 'node:assert/strict';
import { GameController } from '../src/game.js?v=4';
import {
  SNOW_BARRIER_DEPTH,
  getSplitPieces,
  getInitialSnowDepthAt,
  getTotalHeatRadius,
  getHearthStageSpec,
} from '../src/data/balance.js?v=4';
import { UPGRADES, getUpgradeCost } from '../src/data/upgrades.js?v=4';
import { WORLD } from '../src/config.js?v=4';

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

  // 3. 바닥 토막 분할은 업그레이드(피자 8등분)와 무관하게 기본 2등분·비크리티컬로 제한되는지 검증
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

  // 숲 현장에서 원목 토막 내고, 바닥 토막(onBlock === false) 직접 분할 테스트
  const forestTrunk = st.entities.trunks[0];
  st.player.x = forestTrunk.x - 1.1;
  st.player.z = forestTrunk.z;
  lookAt(game, forestTrunk.x, forestTrunk.z, 0.3);
  for (let i = 0; i < 5; i++) {
    st.player.swingCooldown = 0;
    if (game.performPrimarySwing()?.bucked) break;
  }
  assert.ok(st.entities.rounds.length >= 2, 'Forest trunk bucked into rounds');

  const groundRound = st.entities.rounds[0];
  assert.equal(groundRound.onBlock, false);
  // 결 각도와 완벽히 일치하게 조준해도 바닥에서는 크리티컬/다중분할 미발동 확인
  st.player.x = groundRound.x - 1.0;
  st.player.z = groundRound.z;
  st.player.yaw = groundRound.grainAngle;
  lookAt(game, groundRound.x, groundRound.z, 0.28);
  let groundSplit = null;
  for (let i = 0; i < 5; i++) {
    st.player.swingCooldown = 0;
    const res = game.performPrimarySwing();
    if (res?.split) {
      groundSplit = res;
      break;
    }
  }
  assert.ok(groundSplit?.split, 'Ground round split succeeded');
  assert.equal(groundSplit.pieceCount, 2, 'Ground round split MUST stay 2 pieces');
  assert.equal(groundSplit.isCrit, false, 'Ground round split MUST NOT trigger crit');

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
  stepSim(game, 0.5);
  assert.ok(st.hearth.currentFuel > fuelBefore, 'currentFuel increased');
  assert.ok(st.resources.firewood > fwBefore, 'resources.firewood increased simultaneously');

  // Stage 2 개축 후 동적 프롬프트 검증
  st.hearth.yardStonesCollected = 3;
  st.resources.firewood = 200;
  assert.ok(game.rebuildHearth(), 'Rebuilt to Stage 2 Stone Hearth');
  st.player.carryFirewood.push({ tier: 1, fuel: 4, isCrit: false, isGolden: false });
  const s2Target = game.updateTargetRaycast();
  assert.ok(s2Target?.prompt.includes('돌 화덕에 장작 넣기'), `Stage 2 prompt dynamic check: ${s2Target?.prompt}`);

  // 7. 해빙 진행 및 저장/복원 검증
  const thawBefore = st.world.thawRatio;
  stepSim(game, 10.0);
  assert.ok(st.world.thawRatio > thawBefore, 'thawRatio increased');

  const haulDef = UPGRADES.find((u) => u.id === 'haul_capacity');
  const midCost = getUpgradeCost(haulDef, Math.floor(haulDef.maxLevel / 2));
  assert.ok(midCost.scrap > 0, 'Mid+ upgrade compound cost active');

  assert.ok(game.buyUpgrade('boot_speed'));
  assert.ok(game.saveToStorage());
  const restored = new GameController();
  assert.ok(restored.loadFromStorage());
  assert.equal(restored.state.upgrades.boot_speed, 1);

  console.log('ALL v2 MILESTONE 1.5 QA CHECKS PASSED:', {
    spawnDepth: Number(spawnDepth.toFixed(3)),
    rHalf: Number(rHalf.toFixed(2)),
    rFull: Number(rFull.toFixed(2)),
    thawPct: Number((st.world.thawRatio * 100).toFixed(3)),
    firewood: st.resources.firewood,
    resin: st.resources.resin,
  });
}

runQA();
