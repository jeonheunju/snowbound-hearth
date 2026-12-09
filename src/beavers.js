/**
 * 비버 일꾼단: 구출 · 벌목/운반 AI · 화로 온기 반응
 * 게임 로직만 담당 (렌더는 beaverView.js). 수치는 모두 BALANCE.beaver.
 */
import {
  BALANCE,
  TRUNK_LENGTH,
  getBeaverSpeed,
  getBeaverGnawDps,
  getBeaverCarryCap,
  getBeaverCount,
  isBeaverShivering,
  isBeaverWorkTree,
  getTreeNotchY,
  getRoundsPerTrunk,
  getRoundMaxHp,
  getTrunkMaxHp,
} from './data/balance.js?v=46';
import { WORLD, getGroundElevation } from './config.js?v=46';

export const BEAVER_UPGRADE_KEYS = ['crewCount', 'steelTeeth', 'leatherHarness', 'brassHelmet'];
const BEAVER_UPGRADE_MAX = { crewCount: 4, steelTeeth: 10, leatherHarness: 8, brassHelmet: 3 };

export function createBeaverState() {
  return {
    rescued: false,
    count: 0,
    shivering: false,
    rescueCheckTimer: 0,
    units: [],
    upgrades: { crewCount: 0, steelTeeth: 0, leatherHarness: 0, brassHelmet: 0 },
  };
}

function createUnit(id, x, z) {
  return {
    id,
    state: 'SEEK_TREE',
    x,
    z,
    yaw: Math.PI * 0.5,
    targetTreeId: null,
    targetTrunkId: null,
    carryType: null,
    carrySpecies: null,
    carryAmount: 0,
    carryLoad: [],
    workTimer: 0,
    animPhase: (id * 2.39) % (Math.PI * 2),
    stuckTimer: 0,
    stuckRefX: x,
    stuckRefZ: z,
    sidestep: 0,
    moving: false,
  };
}

/** 저장본을 현재 규격으로 맞춤 (상한·마리 수·진행 중이던 목표 초기화) */
export function normalizeBeaverState(saved) {
  const fresh = createBeaverState();
  const b = { ...fresh, ...(saved || {}) };
  b.upgrades = { ...fresh.upgrades, ...(saved?.upgrades || {}) };
  for (const key of BEAVER_UPGRADE_KEYS) {
    b.upgrades[key] = Math.max(0, Math.min(BEAVER_UPGRADE_MAX[key], Math.floor(Number(b.upgrades[key]) || 0)));
  }
  b.rescued = Boolean(b.rescued);
  b.shivering = Boolean(b.shivering);
  b.rescueCheckTimer = 0;
  b.units = Array.isArray(b.units) ? b.units.map((u) => {
    const unit = { ...createUnit(u.id, Number(u.x) || 0, Number(u.z) || 0), ...u };
    unit.carryLoad = Array.isArray(u.carryLoad) ? u.carryLoad : [];
    unit.carryAmount = unit.carryLoad.length;
    unit.state = unit.carryAmount > 0 ? 'HAUL_BACK' : 'SEEK_TREE';
    unit.targetTreeId = null;
    unit.targetTrunkId = null;
    unit.workTimer = 0;
    return unit;
  }) : [];
  syncBeaverCount(b);
  return b;
}

/** 구출 여부·동료 영입 레벨에 맞게 일꾼 수를 맞춤 (새로 온 비버는 하역장 옆에서 시작) */
export function syncBeaverCount(b) {
  b.count = getBeaverCount(b.rescued, b.upgrades.crewCount);
  const { deposit, rescue, spawnScatterM } = BALANCE.beaver;
  while (b.units.length < b.count) {
    const first = b.units.length === 0;
    const id = b.units.reduce((m, u) => Math.max(m, u.id), 0) + 1;
    const ang = id * 2.1;
    const bx = first ? rescue.x : deposit.x;
    const bz = first ? rescue.z : deposit.z;
    b.units.push(createUnit(id, bx + Math.cos(ang) * spawnScatterM, bz + Math.sin(ang) * spawnScatterM));
  }
  if (b.units.length > b.count) b.units.length = b.count;
}

/** 구출 지점 반경 안 평균 눈 깊이 */
export function getRescueSnowDepth(snowGrid) {
  const { x, z, radiusM, sampleStepM } = BALANCE.beaver.rescue;
  let sum = 0;
  let n = 0;
  for (let dx = -radiusM; dx <= radiusM + 1e-6; dx += sampleStepM) {
    for (let dz = -radiusM; dz <= radiusM + 1e-6; dz += sampleStepM) {
      if (dx * dx + dz * dz > radiusM * radiusM) continue;
      sum += Math.max(0, snowGrid.getDepthAtWorld(x + dx, z + dz));
      n += 1;
    }
  }
  return n ? sum / n : 0;
}

export function rescueBeaver(game) {
  const b = game.state.beavers;
  if (b.rescued) return false;
  b.rescued = true;
  syncBeaverCount(b);
  const { x, z } = BALANCE.beaver.rescue;
  game.events.push({ type: 'beaver_rescued', x, y: getGroundElevation(x, z) + 0.4, z });
  return true;
}

const dist = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);

function getStuckTreeId(game) {
  return game.state.player.axeStuck?.treeId ?? null;
}

function releaseClaims(game, unit) {
  for (const t of game.state.entities.trees) {
    if (t.claimBeaverId === unit.id && t.state === 'standing') delete t.claimBeaverId;
  }
  unit.targetTreeId = null;
  unit.targetTrunkId = null;
}

/** 직선 경로가 깊은 눈벽에 막히지 않는지 (A* 없이 몇 점만 확인) */
function isPathPassable(game, ax, az, bx, bz) {
  const limit = BALANCE.beaver.workSnowDepthM;
  const steps = Math.max(2, Math.ceil(dist(ax, az, bx, bz) / 1.2));
  for (let i = 1; i <= steps; i++) {
    const k = i / steps;
    if (game.snowGrid.getDepthAtWorld(ax + (bx - ax) * k, az + (bz - az) * k) > limit) return false;
  }
  return true;
}

function isInDepositZone(x, z) {
  const { deposit } = BALANCE.beaver;
  return dist(x, z, deposit.x, deposit.z) <= deposit.zoneRadiusM || dist(x, z, WORLD.blockPos.x, WORLD.blockPos.z) <= deposit.zoneRadiusM;
}

/** 비버가 주워 갈 수 있는 원목: 기본 수종, 아직 자르지 않음, 하역장·모탕 밖, 다른 비버가 노리지 않음 */
function isLooseWorkTrunk(game, trunk, unit) {
  if (trunk.isGoldenGiant || (trunk.cutDamage && trunk.cutDamage.length > 0)) return false;
  if (!BALANCE.beaver.workSpecies.includes(trunk.species || 'pine')) return false;
  if (trunk.claimBeaverId != null && trunk.claimBeaverId !== unit.id) return false;
  if (game.state.beavers.units.some((u) => u !== unit && u.targetTrunkId === trunk.id)) return false;
  return !isInDepositZone(trunk.x, trunk.z);
}

function findLooseTrunk(game, unit, maxDist) {
  let best = null;
  let bestD = maxDist;
  for (const tk of game.state.entities.trunks) {
    if (!isLooseWorkTrunk(game, tk, unit)) continue;
    const d = dist(unit.x, unit.z, tk.x, tk.z);
    if (d < bestD && isPathPassable(game, unit.x, unit.z, tk.x, tk.z)) {
      bestD = d;
      best = tk;
    }
  }
  return best;
}

function findWorkTree(game, unit, maxDist = Infinity) {
  const stuckId = getStuckTreeId(game);
  const limit = BALANCE.beaver.workSnowDepthM;
  const skip = unit.skipTrees || {};
  let best = null;
  let bestD = maxDist;
  for (const t of game.state.entities.trees) {
    if (!isBeaverWorkTree(t) || t.id === stuckId || skip[t.id] > game.state.elapsedSec) continue;
    if (t.claimBeaverId != null && t.claimBeaverId !== unit.id) continue;
    const d = dist(unit.x, unit.z, t.x, t.z);
    if (d >= bestD) continue;
    if (game.snowGrid.getDepthAtWorld(t.x, t.z) > limit) continue;
    if (!isPathPassable(game, unit.x, unit.z, t.x, t.z)) continue;
    bestD = d;
    best = t;
  }
  return best;
}

/** 화로·설비·나무 둘레를 밀어내는 간단한 반발 벡터 */
function getAvoidVector(game, unit, ignoreTreeId) {
  const { marginM, strength, treeRadiusM } = BALANCE.beaver.avoid;
  const obstacles = [
    [WORLD.hearthPos.x, WORLD.hearthPos.z, game.state.hearth.stage >= 3 ? 1.25 : 0.8],
    [WORLD.blockPos.x, WORLD.blockPos.z, 0.55],
    [WORLD.anvilPos.x, WORLD.anvilPos.z, 1.0],
    [WORLD.cabinPos.x, WORLD.cabinPos.z, 2.6],
    [WORLD.woodshedPos.x, WORLD.woodshedPos.z, 1.3],
  ];
  for (const t of game.state.entities.trees) {
    if (t.state !== 'standing' || t.id === ignoreTreeId) continue;
    if (Math.abs(t.x - unit.x) > 3 || Math.abs(t.z - unit.z) > 3) continue;
    obstacles.push([t.x, t.z, treeRadiusM]);
  }
  for (const other of game.state.beavers.units) {
    if (other !== unit) obstacles.push([other.x, other.z, 0.3]);
  }
  let ax = 0;
  let az = 0;
  for (const [ox, oz, r] of obstacles) {
    const dx = unit.x - ox;
    const dz = unit.z - oz;
    const d = Math.hypot(dx, dz) || 0.001;
    const edge = d - r;
    if (edge > marginM) continue;
    const push = strength * Math.min(2.5, 1 - edge / marginM);
    ax += (dx / d) * push;
    az += (dz / d) * push;
  }
  return { ax, az };
}

/** 목표 지점으로 한 걸음. 도착하면 true */
function stepToward(game, unit, tx, tz, dt, speed, ignoreTreeId = null) {
  const { arriveM, turnRate, stuck } = BALANCE.beaver;
  const dx = tx - unit.x;
  const dz = tz - unit.z;
  const d = Math.hypot(dx, dz);
  if (d <= arriveM) {
    unit.moving = false;
    return true;
  }
  let vx = dx / d;
  let vz = dz / d;
  // 목적지 바로 앞에서는 반발을 줄여 설비 옆 하역 자리에 들어갈 수 있게 함
  const avoidScale = Math.min(1, d / 1.2);
  const { ax, az } = getAvoidVector(game, unit, ignoreTreeId);
  vx += ax * avoidScale;
  vz += az * avoidScale;
  if (unit.sidestep > 0) {
    unit.sidestep = Math.max(0, unit.sidestep - dt);
    const side = unit.id % 2 ? 1 : -1;
    vx += -dz / d * side * 1.4;
    vz += dx / d * side * 1.4;
  }
  const vl = Math.hypot(vx, vz) || 1;
  const step = Math.min(d, speed * dt);
  let nx = unit.x + (vx / vl) * step;
  let nz = unit.z + (vz / vl) * step;
  // 깊은 눈벽은 피해서 옆으로
  const limit = BALANCE.beaver.workSnowDepthM + 0.25;
  if (game.snowGrid.getDepthAtWorld(nx, nz) > limit && game.snowGrid.getDepthAtWorld(unit.x, unit.z) <= limit) {
    const side = unit.id % 2 ? 1 : -1;
    nx = unit.x + (-vz / vl) * side * step;
    nz = unit.z + (vx / vl) * side * step;
    if (game.snowGrid.getDepthAtWorld(nx, nz) > limit) {
      nx = unit.x;
      nz = unit.z;
    }
  }
  const bound = 40;
  unit.x = Math.max(-bound, Math.min(bound, nx));
  unit.z = Math.max(-bound, Math.min(bound, nz));
  turnToward(unit, Math.atan2(vx, vz), dt * turnRate);
  unit.moving = true;

  // 5초 동안 거의 못 움직이면 막힌 것으로 보고 목표를 바꿈
  unit.stuckTimer += dt;
  if (unit.stuckTimer >= stuck.checkSec) {
    const moved = dist(unit.x, unit.z, unit.stuckRefX, unit.stuckRefZ);
    unit.stuckTimer = 0;
    unit.stuckRefX = unit.x;
    unit.stuckRefZ = unit.z;
    if (moved < stuck.minProgressM) unit.stuckFlag = true;
  }
  return false;
}

/** yaw = atan2(x, z): 모델 앞(+Z)이 향하는 방향 */
function turnToward(unit, targetYaw, maxStep) {
  let diff = targetYaw - unit.yaw;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  unit.yaw += Math.max(-maxStep, Math.min(maxStep, diff));
}

function setState(unit, state) {
  unit.state = state;
  unit.workTimer = 0;
  unit.stuckTimer = 0;
  unit.stuckRefX = unit.x;
  unit.stuckRefZ = unit.z;
  unit.stuckFlag = false;
}

function getShiverSpot(unit) {
  const { minM, maxM } = BALANCE.beaver.shiverRing;
  const r = minM + ((unit.id * 0.37) % 1) * (maxM - minM);
  const ang = -Math.PI * 0.5 + (unit.id - 3) * 0.55; // 화로 남쪽(구출 지점 쪽) 반원에 나란히
  return { x: WORLD.hearthPos.x + Math.cos(ang) * r, z: WORLD.hearthPos.z + Math.sin(ang) * r };
}

function getDepositSpot(unit) {
  const { deposit } = BALANCE.beaver;
  const ang = Math.PI + unit.id * 0.7;
  return { x: deposit.x + Math.cos(ang) * 0.9, z: deposit.z + Math.sin(ang) * 0.9 };
}

/** 하역장 원목 자리: 화로 쪽을 향해 나란히 눕힌 줄 */
function findDepositTrunkSlot(game) {
  const { deposit } = BALANCE.beaver;
  const rotY = 0.35;
  const px = -Math.sin(rotY);
  const pz = Math.cos(rotY);
  const slots = [];
  for (let i = 0; i < deposit.slotCount; i++) {
    const k = i - (deposit.slotCount - 1) / 2;
    slots.push({ x: deposit.x + 0.6 + px * k * deposit.slotGapM, z: deposit.z + pz * k * deposit.slotGapM, rotY, length: TRUNK_LENGTH });
  }
  const free = slots.find((s) => !game.state.entities.trunks.some((t) => game._getClosestPointOnTrunk(s.x, s.z, t).dist < deposit.slotGapM * 0.6));
  return free || slots[Math.floor(Math.random() * slots.length)];
}

function depositLoad(game, unit) {
  const b = game.state.beavers;
  const { deposit, helmet } = BALANCE.beaver;
  const zone = game.state.world.unlockedZone;
  const helmetLv = b.upgrades.brassHelmet;
  let rounds = 0;
  let resin = 0;
  const load = unit.carryLoad.splice(0);
  for (const data of load) {
    const species = data.species || 'pine';
    if (helmetLv >= helmet.autoBuckLv) {
      // 황동 안전모: 원목을 토막으로 잘라 모탕 대기열(가득 차면 하역장 둘레)에 놓음
      const count = data.roundsLeft || getRoundsPerTrunk(data.tier, species);
      for (let i = 0; i < count; i++) {
        const queued = game.state.entities.rounds.filter((r) => r.onBlockQueue && !r.onBlock).length;
        const toQueue = queued < deposit.maxQueuedRounds;
        const ang = Math.random() * Math.PI * 2;
        const hp = getRoundMaxHp(data.tier, false, zone, species);
        game.state.entities.rounds.push({
          id: game.nextEntityId++,
          x: deposit.x + Math.cos(ang) * deposit.looseRoundRingM,
          z: deposit.z + Math.sin(ang) * deposit.looseRoundRingM,
          tier: data.tier,
          species,
          isGoldenGiant: false,
          hp,
          maxHp: hp,
          grainAngle: Math.random() * Math.PI - Math.PI * 0.5,
          onBlock: false,
          onBlockQueue: toQueue,
          popAnim: 0,
          dropSec: 0,
        });
        rounds += 1;
        if (helmetLv >= helmet.resinLv && Math.random() < helmet.resinChance) resin += 1;
      }
    } else {
      const slot = findDepositTrunkSlot(game);
      game.state.entities.trunks.push({
        id: game.nextEntityId++,
        ...slot,
        tier: data.tier,
        species,
        isGoldenGiant: false,
        roundsLeft: data.roundsLeft || getRoundsPerTrunk(data.tier, species),
        length: data.length || TRUNK_LENGTH,
        cutDamage: [],
        maxHp: data.maxHp ?? getTrunkMaxHp(data.tier, false, zone, species),
        dropSec: 0,
      });
    }
  }
  if (rounds > 0) {
    game._relayoutBlockQueue();
    game._advanceBlockQueue();
  }
  if (resin > 0) {
    game.state.resources.resin = (game.state.resources.resin || 0) + resin;
    game.state.stats.foundMaterials = [...new Set([...(game.state.stats.foundMaterials || []), 'resin'])];
  }
  unit.carryAmount = 0;
  unit.carryType = null;
  unit.carrySpecies = null;
  game.events.push({
    type: 'beaver_deposit',
    unitId: unit.id,
    kind: rounds > 0 ? 'round' : 'trunk',
    logs: load.length,
    rounds,
    resin,
    x: unit.x,
    y: getGroundElevation(unit.x, unit.z) + 0.5,
    z: unit.z,
  });
}

function pickUpTrunk(game, unit, trunk) {
  const idx = game.state.entities.trunks.indexOf(trunk);
  if (idx < 0) return;
  game.state.entities.trunks.splice(idx, 1);
  unit.carryLoad.push({
    tier: trunk.tier,
    species: trunk.species || 'pine',
    roundsLeft: trunk.roundsLeft,
    length: trunk.length || TRUNK_LENGTH,
    maxHp: trunk.maxHp,
  });
  unit.carryAmount = unit.carryLoad.length;
  unit.carryType = 'trunk';
  unit.carrySpecies = trunk.species || 'pine';
  game.events.push({ type: 'beaver_pickup', unitId: unit.id, x: trunk.x, y: getGroundElevation(trunk.x, trunk.z) + 0.3, z: trunk.z });
}

/** 다음 할 일: 근처 원목 줍기 > 근처 나무 갉기 > 짐이 있으면 하역 > 먼 나무 찾기 */
function chooseNextTask(game, unit) {
  const b = game.state.beavers;
  const cap = getBeaverCarryCap(b.upgrades.leatherHarness);
  const near = BALANCE.beaver.carry.extraPickupRadiusM;
  releaseClaims(game, unit);
  if (unit.carryAmount < cap) {
    const trunk = findLooseTrunk(game, unit, unit.carryAmount > 0 ? near : near * 2);
    if (trunk) {
      unit.targetTrunkId = trunk.id;
      trunk.claimBeaverId = unit.id;
      return setState(unit, 'PICKUP');
    }
    const tree = findWorkTree(game, unit, unit.carryAmount > 0 ? near : Infinity);
    if (tree) {
      unit.targetTreeId = tree.id;
      tree.claimBeaverId = unit.id;
      return setState(unit, 'GNAW');
    }
  }
  if (unit.carryAmount > 0) return setState(unit, 'HAUL_BACK');
  return setState(unit, 'IDLE');
}

function startBeaverFall(game, unit, tree) {
  const fallDir = Math.atan2(tree.z - unit.z, tree.x - unit.x); // 비버 반대쪽으로 넘어감
  tree.state = 'falling';
  tree.fallProgress = 0;
  tree.fallHoldSec = BALANCE.chop.treeFallHoldSec;
  tree.fallDir = fallDir;
  tree.hitDir = fallDir;
  tree.beaverFelledId = unit.id;
  game.state.stats.totalTreesFelled += 1;
  game.events.push({
    type: 'tree_falling',
    id: tree.id,
    species: tree.species,
    hitDir: fallDir,
    x: tree.x,
    y: getGroundElevation(tree.x, tree.z) + getTreeNotchY(tree),
    z: tree.z,
    isGolden: false,
    byBeaver: true,
  });
}

function updateUnit(game, unit, dt, heat) {
  const b = game.state.beavers;
  const speed = getBeaverSpeed(b.upgrades.leatherHarness, heat);
  const trees = game.state.entities.trees;
  unit.animPhase = (unit.animPhase + dt * (unit.moving ? speed * 7 : 2)) % (Math.PI * 200);

  if (b.shivering) {
    if (unit.state !== 'SHIVER') {
      releaseClaims(game, unit);
      setState(unit, 'SHIVER');
    }
    const spot = getShiverSpot(unit);
    if (stepToward(game, unit, spot.x, spot.z, dt, speed)) {
      turnToward(unit, Math.atan2(WORLD.hearthPos.x - unit.x, WORLD.hearthPos.z - unit.z), dt * BALANCE.beaver.turnRate);
    }
    return;
  }
  if (unit.state === 'SHIVER') return chooseNextTask(game, unit);

  if (unit.stuckFlag) {
    // 막힘: 지금 목표를 잠시 건너뛰고 옆걸음 후 다시 찾음
    unit.stuckFlag = false;
    unit.sidestep = BALANCE.beaver.stuck.sidestepSec;
    if (unit.targetTreeId != null) {
      unit.skipTrees = { ...(unit.skipTrees || {}), [unit.targetTreeId]: game.state.elapsedSec + 30 };
    }
    if (unit.state !== 'HAUL_BACK') return chooseNextTask(game, unit);
  }

  switch (unit.state) {
    case 'IDLE': {
      unit.workTimer += dt;
      const rest = getDepositSpot(unit);
      stepToward(game, unit, rest.x, rest.z, dt, speed * 0.6);
      if (unit.workTimer >= 2) chooseNextTask(game, unit);
      return;
    }
    case 'SEEK_TREE':
      return chooseNextTask(game, unit);
    case 'GNAW': {
      const tree = trees.find((t) => t.id === unit.targetTreeId);
      if (!tree || tree.state !== 'standing' || tree.id === getStuckTreeId(game)) return chooseNextTask(game, unit);
      const { gnawReachM, gnawTickSec } = BALANCE.beaver;
      const d = dist(unit.x, unit.z, tree.x, tree.z) || 0.001;
      if (d > gnawReachM + 0.15) {
        // 밑동 앞 1.1m 자리 (지금 서 있는 쪽)
        const tx = tree.x + ((unit.x - tree.x) / d) * gnawReachM;
        const tz = tree.z + ((unit.z - tree.z) / d) * gnawReachM;
        stepToward(game, unit, tx, tz, dt, speed, tree.id);
        unit.workTimer = 0;
        return;
      }
      unit.moving = false;
      unit.gnawing = true;
      turnToward(unit, Math.atan2(tree.x - unit.x, tree.z - unit.z), dt * BALANCE.beaver.turnRate);
      unit.workTimer += dt;
      while (unit.workTimer >= gnawTickSec && tree.state === 'standing') {
        unit.workTimer -= gnawTickSec;
        if (tree.notchY == null) tree.notchY = BALANCE.beaver.gnawNotchY; // 입 높이에 홈이 파이게
        tree.hitDir = Math.atan2(tree.z - unit.z, tree.x - unit.x);
        game._damageStandingTree(tree, getBeaverGnawDps(b.upgrades.steelTeeth, heat) * gnawTickSec);
        tree.hitFlash = 0.12;
        game.events.push({
          type: 'beaver_gnaw',
          unitId: unit.id,
          treeId: tree.id,
          species: tree.species,
          x: unit.x + Math.sin(unit.yaw) * 0.55,
          y: getGroundElevation(tree.x, tree.z) + 0.35,
          z: unit.z + Math.cos(unit.yaw) * 0.55,
        });
        if (tree.hp <= 0) {
          startBeaverFall(game, unit, tree);
          setState(unit, 'WAIT_FALL');
        }
      }
      return;
    }
    case 'WAIT_FALL': {
      unit.gnawing = false;
      unit.workTimer += dt;
      const trunk = game.state.entities.trunks.find((t) => t.claimBeaverId === unit.id);
      if (trunk) {
        unit.targetTrunkId = trunk.id;
        return setState(unit, 'PICKUP');
      }
      if (unit.workTimer > BALANCE.beaver.waitFallSec) chooseNextTask(game, unit);
      return;
    }
    case 'PICKUP': {
      unit.gnawing = false;
      const trunk = game.state.entities.trunks.find((t) => t.id === unit.targetTrunkId);
      if (!trunk || (trunk.cutDamage && trunk.cutDamage.length > 0)) return chooseNextTask(game, unit);
      const near = game._getClosestPointOnTrunk(unit.x, unit.z, trunk);
      if (near.dist <= BALANCE.beaver.carry.pickupReachM) {
        pickUpTrunk(game, unit, trunk);
        return chooseNextTask(game, unit);
      }
      stepToward(game, unit, near.cx, near.cz, dt, speed);
      return;
    }
    case 'HAUL_BACK': {
      unit.gnawing = false;
      const spot = getDepositSpot(unit);
      if (stepToward(game, unit, spot.x, spot.z, dt, speed) || dist(unit.x, unit.z, spot.x, spot.z) <= BALANCE.beaver.deposit.arriveM) {
        depositLoad(game, unit);
        setState(unit, 'DEPOSIT');
      }
      return;
    }
    case 'DEPOSIT': {
      unit.moving = false;
      unit.workTimer += dt;
      if (unit.workTimer >= BALANCE.beaver.deposit.restSec) chooseNextTask(game, unit);
      return;
    }
    default:
      chooseNextTask(game, unit);
  }
}

/** 매 프레임 비버 일꾼단 갱신 (game.update에서 호출) */
export function updateBeavers(game, dt) {
  const b = game.state.beavers;
  if (!b.rescued) {
    b.rescueCheckTimer += dt;
    if (b.rescueCheckTimer >= BALANCE.beaver.rescue.checkSec) {
      b.rescueCheckTimer = 0;
      if (getRescueSnowDepth(game.snowGrid) <= BALANCE.beaver.rescue.thawDepthM) rescueBeaver(game);
    }
    return;
  }
  const heat = game.state.hearth.currentHeat || 0;
  const wasShivering = b.shivering;
  b.shivering = isBeaverShivering(heat, wasShivering);
  if (b.shivering !== wasShivering) game.events.push({ type: 'beaver_shiver', on: b.shivering });
  for (const unit of b.units) {
    unit.gnawing = unit.state === 'GNAW' && unit.gnawing;
    updateUnit(game, unit, dt, heat);
  }
}

/** 기존 세이브(v3)에 비버 상태를 끼워 넣음 */
export function migrateBeaverSave(state) {
  return { ...state, beavers: state.beavers ? normalizeBeaverState(state.beavers) : createBeaverState() };
}
