/**
 * SNOWBOUND HEARTH v2 — First-Person WASD Core Loop Automated QA
 * Reference: docs/04_ARCHITECTURE_AND_QA_SPEC.md (Section 4)
 */

import assert from 'node:assert/strict';
import { GameController } from '../src/game.js?v=3';
import { SNOW_BARRIER_DEPTH, getSplitPieces, getInitialSnowDepthAt } from '../src/data/balance.js?v=3';
import { UPGRADES, getUpgradeCost } from '../src/data/upgrades.js?v=3';
import { WORLD } from '../src/config.js?v=3';

// Node 환경용 경량 localStorage 폴리필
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

  // 1. 초기 스폰 및 도달 가능한 소나무 확인
  const spawnDepth = game.snowGrid.getDepthAtWorld(st.player.x, st.player.z);
  assert.ok(spawnDepth < SNOW_BARRIER_DEPTH, `Spawn depth (${spawnDepth.toFixed(2)}m) must be walkable (< ${SNOW_BARRIER_DEPTH}m)`);

  // 2. WASD 이동 & 깊은 눈벽(>= 0.72m) 물리 차단 확인
  st.player.x = 0.55;
  st.player.z = 2.0;
  lookAt(game, 0.55, -6.0, 1.4);
  stepSim(game, 2.5, { forward: true });
  assert.ok(st.player.z < 2.0, 'Player moved forward via WASD');
  assert.ok(st.player.z > -3.0, `Deep snow barrier (>= ${SNOW_BARRIER_DEPTH}m) must block player from walking infinitely north (z=${st.player.z.toFixed(2)})`);
  assert.ok(st.player.snowBlockedTimer > 0, 'Snow wall hint timer triggered when hitting deep snow');

  // 3. 앞마당 도달 가능 소나무 벌목 -> 원목 쓰러짐 -> [E] 들기 -> 모탕 근처 내리기 -> 토막 내기 -> 4/8분할 -> 땔감 수거 -> 모닥불 투입
  const tree = st.entities.trees[0]; // (3.55, 3.35)
  const treeDepth = getInitialSnowDepthAt(tree.x, tree.z, WORLD.hearthPos.x, WORLD.hearthPos.z);
  assert.ok(treeDepth < SNOW_BARRIER_DEPTH, `Starter tree #1 depth (${treeDepth.toFixed(2)}m) must be reachable at t=0`);

  st.player.x = tree.x - 1.3;
  st.player.z = tree.z;
  lookAt(game, tree.x, tree.z, 1.2);
  let felled = false;
  for (let i = 0; i < 6; i++) {
    st.player.swingCooldown = 0;
    const res = game.performPrimarySwing();
    if (res?.felled) {
      felled = true;
      break;
    }
  }
  assert.ok(felled, 'Standing starter tree felled via axe swings');
  stepSim(game, 0.9); // 쓰러짐 애니메이션(0.75s) 완료 대기
  assert.equal(st.entities.trunks.length, 1, 'WholeTrunk spawned after tree fell');

  // [E] 원목 어깨에 메기
  const trunk = st.entities.trunks[0];
  st.player.x = trunk.x - 1.0;
  st.player.z = trunk.z;
  lookAt(game, trunk.x, trunk.z, 0.3);
  const pickRes = game.performInteract();
  assert.equal(pickRes?.action, 'pickup_trunk', 'Picked up WholeTrunk onto shoulder with [E]');
  assert.equal(st.player.carryTrunks.length, 1);

  // 모탕 앞으로 이동해 [E] 원목 내려놓기
  st.player.x = WORLD.blockPos.x - 1.2;
  st.player.z = WORLD.blockPos.z + 1.2;
  lookAt(game, WORLD.blockPos.x, WORLD.blockPos.z, 0.5);
  const dropRes = game.performInteract();
  assert.equal(dropRes?.action, 'drop_trunk', 'Dropped WholeTrunk near chopping block');
  assert.equal(st.entities.trunks.length, 1);

  // 원목 도끼질 -> 토막 내기(LogRounds)
  const droppedTrunk = st.entities.trunks[0];
  lookAt(game, droppedTrunk.x, droppedTrunk.z, 0.3);
  let bucked = false;
  for (let i = 0; i < 5; i++) {
    st.player.swingCooldown = 0;
    const res = game.performPrimarySwing();
    if (res?.bucked) {
      bucked = true;
      break;
    }
  }
  assert.ok(bucked, 'WholeTrunk bucked into LogRounds');
  assert.ok(st.entities.rounds.length >= 2, 'At least 2 LogRounds created');

  // 토막을 모탕에 올리고 십자(4등분) 분할 테스트
  game.setPrototypeSplitOverride(1);
  assert.equal(getSplitPieces(game.getActiveSplitLevel()), 4);
  const round = st.entities.rounds[0];
  lookAt(game, round.x, round.z, 0.3);
  const placeRes = game.performInteract();
  assert.equal(placeRes?.action, 'place_round_on_block', 'Placed LogRound onto chopping block');

  lookAt(game, WORLD.blockPos.x, WORLD.blockPos.z, 0.9);
  let splitRes = null;
  for (let i = 0; i < 5; i++) {
    st.player.swingCooldown = 0;
    const res = game.performPrimarySwing();
    if (res?.split) {
      splitRes = res;
      break;
    }
  }
  assert.ok(splitRes?.split, 'LogRound split into firewood wedges');
  assert.equal(splitRes.pieceCount, 4, 'Cross split generated 4 wedges');
  assert.ok(st.entities.woodPieces.length >= 4, '4 woodPieces spawned in world');

  // 땔감 줍기 -> 열원 투입 -> currentFuel & firewood 동시 증가 확인
  stepSim(game, 0.8); // 바닥 낙하 대기
  st.player.x = WORLD.blockPos.x;
  st.player.z = WORLD.blockPos.z + 0.3;
  game.performInteract(); // 근접 수거
  assert.ok(st.player.carryFirewood.length > 0, 'Collected firewood pieces into arms');

  const fuelBefore = st.hearth.currentFuel;
  const fwBefore = st.resources.firewood;
  st.player.x = WORLD.hearthPos.x + 1.4;
  st.player.z = WORLD.hearthPos.z + 1.0;
  lookAt(game, WORLD.hearthPos.x, WORLD.hearthPos.z, 0.6);
  const feedRes = game.performInteract();
  assert.equal(feedRes?.action, 'feed_hearth', 'Tossed firewood into hearth');
  stepSim(game, 0.5); // 포물선 투입 완료
  assert.ok(st.hearth.currentFuel > fuelBefore, 'hearth.currentFuel increased on stoke');
  assert.ok(st.resources.firewood > fwBefore, 'resources.firewood increased simultaneously on stoke');

  // 4. 해빙 진행 및 눈벽 후퇴 확인
  const thawBefore = st.world.thawRatio;
  const barrierDepthBefore = game.snowGrid.getDepthAtWorld(-0.8, -1.55);
  stepSim(game, 18.0);
  assert.ok(st.world.thawRatio > thawBefore, 'thawRatio increased over time');
  const barrierDepthAfter = game.snowGrid.getDepthAtWorld(-0.8, -1.55);
  assert.ok(barrierDepthAfter < barrierDepthBefore, 'SnowGrid barrier melted toward walkable depth');

  // 5. 업그레이드 구매(복합 재화 전환 포함) 및 저장/복원 무결성 검증
  const haulDef = UPGRADES.find((u) => u.id === 'haul_capacity');
  const lowCost = getUpgradeCost(haulDef, 0);
  assert.equal(lowCost.scrap, undefined, 'Early haul_capacity only costs firewood');
  const midCost = getUpgradeCost(haulDef, Math.floor(haulDef.maxLevel / 2));
  assert.ok(midCost.scrap > 0, 'Mid+ haul_capacity adds secondary scrap cost');

  st.resources.firewood = 500;
  const bought = game.buyUpgrade('boot_speed');
  assert.ok(bought, 'Upgrade purchase succeeded');
  assert.equal(st.upgrades.boot_speed, 1);

  assert.ok(game.saveToStorage(), 'Saved game state to localStorage');
  const restored = new GameController();
  assert.ok(restored.loadFromStorage(), 'Loaded game state from localStorage');
  assert.equal(restored.state.upgrades.boot_speed, 1, 'Restored upgrade level intact');
  assert.equal(restored.state.resources.firewood, st.resources.firewood, 'Restored firewood intact');

  console.log('ALL v2 QA CHECKS PASSED:', {
    spawnDepth: Number(spawnDepth.toFixed(3)),
    thawPct: Number((st.world.thawRatio * 100).toFixed(3)),
    firewood: st.resources.firewood,
    fuel: Number(st.hearth.currentFuel.toFixed(1)),
    barrierMelted: Number((barrierDepthBefore - barrierDepthAfter).toFixed(3)),
  });
}

runQA();
