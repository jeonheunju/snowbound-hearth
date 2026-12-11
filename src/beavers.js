/**
 * 비버 일꾼단 (최대 3마리): 구출 · 벌목 AI · 포만감/체력 · 농땡이/낮잠/불 쬐기/파업 · 먹이·깨우기
 * 게임 로직만 담당 (렌더는 beaverView.js). 수치는 모두 BALANCE.beaver.
 * 비버는 나무를 쓰러뜨리기만 하고 원목·토막·장작은 나르지 않음.
 */
import {
  BALANCE,
  TRUNK_LENGTH,
  getBeaverSpeed,
  getBeaverGnawDps,
  getBeaverCount,
  getBeaverEnergyDrain,
  getBeaverSlackChance,
  getBeaverResinChance,
  isBeaverShivering,
  isBeaverWorkTree,
  getTreeNotchY,
  getRoundsPerTrunk,
  getTrunkMaxHp,
} from './data/balance.js?v=49';
import { WORLD, getGroundElevation } from './config.js?v=49';

export const BEAVER_UPGRADE_KEYS = ['crewCount', 'steelTeeth', 'leatherHarness', 'brassHelmet'];
export const BEAVER_UPGRADE_MAX = { crewCount: BALANCE.beaver.maxCount - 1, steelTeeth: 10, leatherHarness: 8, brassHelmet: 3 };
/** 쉬는 상태 (머리 위 상태 표시가 뜨는 상태) */
export const BEAVER_STATES = ['SEEK_TREE', 'GNAW', 'WAIT_FALL', 'SLACK', 'SLEEP', 'WARM', 'STRIKE', 'WAKE', 'EAT'];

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
    workTimer: 0,
    stateSec: 0,          // 지금 상태를 유지할 시간 (농땡이·낮잠·불 쬐기 등)
    warmCold: false,      // WARM: true = 추워서 떨기, false = 따뜻해서 불 쬐기
    hunger: 1,            // 포만감 1 = 배부름, 0 = 파업
    energy: 1,            // 체력 0이면 낮잠
    overfed: false,
    hustleTimer: 0,       // [E]로 깨운 뒤 열일 모드 남은 초
    slackKind: 0,         // 농땡이 모션 종류 (렌더용)
    animPhase: (id * 2.39) % (Math.PI * 2),
    stuckTimer: 0,
    stuckRefX: x,
    stuckRefZ: z,
    sidestep: 0,
    moving: false,
    gnawing: false,
  };
}

const clamp01 = (v) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 1));

/** 저장본을 현재 규격으로 맞춤 (상한·마리 수·진행 중이던 목표 초기화, 예전 운반 필드 제거) */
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
    const base = createUnit(u.id, Number(u.x) || 0, Number(u.z) || 0);
    const unit = { ...base, yaw: Number(u.yaw) || base.yaw };
    unit.hunger = clamp01(u.hunger ?? 1);
    unit.energy = clamp01(u.energy ?? 1);
    unit.overfed = Boolean(u.overfed);
    unit.state = unit.hunger <= 0 ? 'STRIKE' : 'SEEK_TREE';
    return unit;
  }) : [];
  syncBeaverCount(b);
  return b;
}

/** 구출 여부·동료 영입 레벨에 맞게 일꾼 수를 맞춤 (최대 3마리, 넘치는 개체는 정리) */
export function syncBeaverCount(b) {
  b.count = getBeaverCount(b.rescued, b.upgrades.crewCount);
  const { spawnPos, rescue, spawnScatterM } = BALANCE.beaver;
  while (b.units.length < b.count) {
    const first = b.units.length === 0;
    const id = b.units.reduce((m, u) => Math.max(m, u.id), 0) + 1;
    const ang = id * 2.1;
    const bx = first ? rescue.x : spawnPos.x;
    const bz = first ? rescue.z : spawnPos.z;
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

function findWorkTree(game, unit) {
  const stuckId = getStuckTreeId(game);
  const limit = BALANCE.beaver.workSnowDepthM;
  const skip = unit.skipTrees || {};
  let best = null;
  let bestD = Infinity;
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
  for (const prop of game.state.entities.props) {
    if (prop.collected || Math.abs(prop.x - unit.x) > 3 || Math.abs(prop.z - unit.z) > 3) continue;
    obstacles.push([prop.x, prop.z, 0.6]);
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

function faceHearth(unit, dt) {
  turnToward(unit, Math.atan2(WORLD.hearthPos.x - unit.x, WORLD.hearthPos.z - unit.z), dt * BALANCE.beaver.turnRate);
}

function setState(unit, state, stateSec = 0) {
  unit.state = state;
  unit.workTimer = 0;
  unit.stateSec = stateSec;
  unit.approachSec = 0;
  unit.stuckTimer = 0;
  unit.stuckRefX = unit.x;
  unit.stuckRefZ = unit.z;
  unit.stuckFlag = false;
  unit.moving = false;
  unit.gnawing = false;
}

const randRange = (a, b) => a + Math.random() * (b - a);

/** 화로 남쪽 반원: 떨기·불 쬐기 자리 */
function getWarmSpot(unit) {
  const { minM, maxM } = BALANCE.beaver.shiverRing;
  const r = minM + ((unit.id * 0.37) % 1) * (maxM - minM);
  const ang = -Math.PI * 0.5 + (unit.id - 2) * 0.55;
  return { x: WORLD.hearthPos.x + Math.cos(ang) * r, z: WORLD.hearthPos.z + Math.sin(ang) * r };
}

/** 화로 북쪽 반원: 배고픔 파업 농성 자리 (플레이어가 찾기 쉬운 앞마당) */
function getStrikeSpot(unit) {
  const { minM, maxM } = BALANCE.beaver.strikeRing;
  const r = minM + ((unit.id * 0.61) % 1) * (maxM - minM);
  const ang = Math.PI * 0.5 - 0.35 + (unit.id - 2) * 0.45; // 앞마당 돌무더기(-2.6, 3.8)를 피한 자리
  return { x: WORLD.hearthPos.x + Math.cos(ang) * r, z: WORLD.hearthPos.z + Math.sin(ang) * r };
}

function startSlack(unit, sec) {
  setState(unit, 'SLACK', sec);
  unit.slackKind = Math.floor(Math.random() * 3); // 0 솔방울 굴리기 · 1 뒹굴기 · 2 꼬리 손질
}

function startSleep(game, unit) {
  releaseClaims(game, unit);
  setState(unit, 'SLEEP', BALANCE.beaver.energy.sleepSec);
  game.events.push({ type: 'beaver_sleep', unitId: unit.id, x: unit.x, z: unit.z });
}

/** 벨 나무가 없을 때: 멍하니 서 있지 않고 화로가 따뜻하면 불 쬐기, 아니면 농땡이 */
function restWithoutTree(game, unit, heat) {
  const sec = BALANCE.beaver.noTreeRestSec;
  if (heat >= 0.3) {
    setState(unit, 'WARM', sec);
    unit.warmCold = false;
  } else {
    startSlack(unit, sec);
  }
}

function seekTree(game, unit, heat) {
  releaseClaims(game, unit);
  const tree = findWorkTree(game, unit);
  if (!tree) return restWithoutTree(game, unit, heat);
  unit.targetTreeId = tree.id;
  tree.claimBeaverId = unit.id;
  setState(unit, 'GNAW');
}

/** 한 그루 쓰러뜨린 뒤: 과식이면 낮잠, 아니면 확률로 농땡이·불 쬐기, 열일 모드면 바로 다음 나무 */
export function afterFell(game, unit, heat) {
  const b = game.state.beavers;
  const { hunger, energy, cozy, slack, warmth } = BALANCE.beaver;
  const overfed = unit.overfed;
  unit.overfed = false;
  if (overfed && Math.random() < hunger.overfedNapChance) return startSleep(game, unit);
  if (unit.hustleTimer > 0) return seekTree(game, unit, heat);
  if (Math.random() < energy.napAfterFellChance) return startSleep(game, unit);
  if (Math.random() < getBeaverSlackChance(b.upgrades.brassHelmet)) return startSlack(unit, randRange(slack.minSec, slack.maxSec));
  if (heat >= warmth.hotRatio && Math.random() < cozy.afterFellChance) {
    setState(unit, 'WARM', randRange(cozy.minSec, cozy.maxSec));
    unit.warmCold = false;
    return undefined;
  }
  return seekTree(game, unit, heat);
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
  // 황동 안전모: 벌목마다 송진 채취 확률
  if (Math.random() < getBeaverResinChance(game.state.beavers.upgrades.brassHelmet)) {
    game.state.resources.resin = (game.state.resources.resin || 0) + 1;
    game.state.stats.foundMaterials = [...new Set([...(game.state.stats.foundMaterials || []), 'resin'])];
    game.events.push({ type: 'beaver_resin', unitId: unit.id, resin: 1, x: unit.x, y: getGroundElevation(unit.x, unit.z) + 0.7, z: unit.z });
  }
}

function drain(unit, dt, harnessLv, gnawing) {
  const { hunger } = BALANCE.beaver;
  const eDrain = getBeaverEnergyDrain(harnessLv);
  if (gnawing) {
    unit.hunger = Math.max(0, unit.hunger - hunger.gnawDrainPerSec * dt);
    unit.energy = Math.max(0, unit.energy - eDrain * dt);
  } else if (unit.moving) {
    unit.hunger = Math.max(0, unit.hunger - hunger.moveDrainPerSec * dt);
    unit.energy = Math.max(0, unit.energy - eDrain * 0.5 * dt);
  }
}

function updateUnit(game, unit, dt, heat) {
  const b = game.state.beavers;
  const hustle = unit.hustleTimer > 0;
  unit.hustleTimer = Math.max(0, unit.hustleTimer - dt);
  const speed = getBeaverSpeed(b.upgrades.leatherHarness, heat, hustle);
  unit.animPhase = (unit.animPhase + dt * (unit.moving ? speed * 7 : 2)) % (Math.PI * 200);
  unit.gnawing = false;
  unit.moving = false; // 이번 프레임에 걸었을 때만 stepToward가 다시 켬

  // 1. 추위: 하던 일을 멈추고 화로 앞에서 떨기 (WARM · 추움)
  if (b.shivering) {
    if (unit.state !== 'WARM' || !unit.warmCold) {
      releaseClaims(game, unit);
      setState(unit, 'WARM');
      unit.warmCold = true;
    }
    const spot = getWarmSpot(unit);
    if (stepToward(game, unit, spot.x, spot.z, dt, speed)) faceHearth(unit, dt);
    return;
  }
  if (unit.state === 'WARM' && unit.warmCold) {
    unit.warmCold = false;
    return seekTree(game, unit, heat);
  }

  // 2. 배고픔 파업 (먹이를 줄 때까지)
  if (unit.hunger <= 0 && unit.state !== 'STRIKE' && unit.state !== 'EAT') {
    releaseClaims(game, unit);
    setState(unit, 'STRIKE');
    game.events.push({ type: 'beaver_strike', on: true, unitId: unit.id });
  }
  // 3. 체력 바닥: 그 자리에서 낮잠
  if (unit.energy <= 0 && !['SLEEP', 'STRIKE', 'EAT', 'WAKE'].includes(unit.state)) startSleep(game, unit);

  if (unit.stuckFlag) {
    // 막힘: 지금 목표를 잠시 건너뛰고 옆걸음 후 다시 찾음
    unit.stuckFlag = false;
    unit.sidestep = BALANCE.beaver.stuck.sidestepSec;
    if (unit.targetTreeId != null) {
      unit.skipTrees = { ...(unit.skipTrees || {}), [unit.targetTreeId]: game.state.elapsedSec + 30 };
    }
    if (unit.state === 'GNAW') return seekTree(game, unit, heat);
  }

  const trees = game.state.entities.trees;
  switch (unit.state) {
    case 'SEEK_TREE':
      return seekTree(game, unit, heat);
    case 'GNAW': {
      const tree = trees.find((t) => t.id === unit.targetTreeId);
      if (!tree || tree.state !== 'standing' || tree.id === getStuckTreeId(game)) return seekTree(game, unit, heat);
      const { gnawReachM, gnawTickSec, arriveM } = BALANCE.beaver;
      const d = dist(unit.x, unit.z, tree.x, tree.z) || 0.001;
      // 갉기 시작 거리는 도착 판정 오차(arriveM)보다 넉넉해야 '도착했는데 못 갉는' 교착이 안 생김
      if (d > gnawReachM + arriveM + 0.1) {
        unit.approachSec = (unit.approachSec || 0) + dt;
        if (unit.approachSec > BALANCE.beaver.stuck.approachMaxSec) {
          // 밑동에 끝내 못 붙으면 이 나무는 잠시 건너뜀 (멍하니 서 있지 않게)
          unit.approachSec = 0;
          unit.skipTrees = { ...(unit.skipTrees || {}), [tree.id]: game.state.elapsedSec + 30 };
          return seekTree(game, unit, heat);
        }
        // 밑동 앞 자리 (지금 서 있는 쪽, 판정 거리보다 조금 안쪽)
        const tx = tree.x + ((unit.x - tree.x) / d) * (gnawReachM - 0.05);
        const tz = tree.z + ((unit.z - tree.z) / d) * (gnawReachM - 0.05);
        if (stepToward(game, unit, tx, tz, dt, speed, tree.id)) unit.approachSec += dt * 4;
        drain(unit, dt, b.upgrades.leatherHarness, false);
        unit.workTimer = 0;
        return undefined;
      }
      unit.approachSec = 0;
      unit.moving = false;
      unit.gnawing = true;
      drain(unit, dt, b.upgrades.leatherHarness, true);
      turnToward(unit, Math.atan2(tree.x - unit.x, tree.z - unit.z), dt * BALANCE.beaver.turnRate);
      unit.workTimer += dt;
      while (unit.workTimer >= gnawTickSec && tree.state === 'standing') {
        unit.workTimer -= gnawTickSec;
        if (tree.notchY == null) tree.notchY = BALANCE.beaver.gnawNotchY; // 입 높이에 홈이 파이게
        tree.hitDir = Math.atan2(tree.z - unit.z, tree.x - unit.x);
        game._damageStandingTree(tree, getBeaverGnawDps(b.upgrades.steelTeeth, heat, hustle) * gnawTickSec);
        tree.hitFlash = 0.16;
        game.events.push({
          type: 'beaver_gnaw',
          unitId: unit.id,
          treeId: tree.id,
          species: tree.species,
          dmgRatio: 1 - tree.hp / Math.max(1, tree.maxHp),
          x: unit.x + Math.sin(unit.yaw) * 0.55,
          y: getGroundElevation(tree.x, tree.z) + 0.35,
          z: unit.z + Math.cos(unit.yaw) * 0.55,
        });
        if (tree.hp <= 0) {
          startBeaverFall(game, unit, tree);
          setState(unit, 'WAIT_FALL');
          unit.targetTreeId = tree.id;
        }
      }
      return undefined;
    }
    case 'WAIT_FALL': {
      // 쓰러지는 나무를 지켜본 뒤 다음 행동 (원목은 그 자리에 두고 감)
      unit.workTimer += dt;
      const tree = trees.find((t) => t.id === unit.targetTreeId);
      if (tree) turnToward(unit, Math.atan2(tree.x - unit.x, tree.z - unit.z), dt * BALANCE.beaver.turnRate);
      if (!tree || tree.state !== 'falling' || unit.workTimer > BALANCE.beaver.waitFallSec) {
        unit.targetTreeId = null;
        return afterFell(game, unit, heat);
      }
      return undefined;
    }
    case 'SLACK':
      unit.stateSec -= dt;
      if (unit.stateSec <= 0) return seekTree(game, unit, heat);
      return undefined;
    case 'WARM': {
      // 따뜻한 불 쬐기: 화로 앞에 앉아 체력을 조금 회복
      unit.stateSec -= dt;
      const spot = getWarmSpot(unit);
      if (stepToward(game, unit, spot.x, spot.z, dt, speed)) {
        faceHearth(unit, dt);
        unit.energy = Math.min(1, unit.energy + dt / 40);
      }
      if (unit.stateSec <= 0) return seekTree(game, unit, heat);
      return undefined;
    }
    case 'SLEEP':
      unit.stateSec -= dt;
      unit.energy = Math.min(1, unit.energy + dt / BALANCE.beaver.energy.sleepSec);
      if (unit.stateSec <= 0) {
        unit.energy = 1;
        game.events.push({ type: 'beaver_awake', unitId: unit.id });
        return seekTree(game, unit, heat);
      }
      return undefined;
    case 'WAKE':
    case 'EAT':
      unit.stateSec -= dt;
      if (unit.stateSec <= 0) return seekTree(game, unit, heat);
      return undefined;
    case 'STRIKE': {
      if (unit.hunger > 0) return seekTree(game, unit, heat);
      const spot = getStrikeSpot(unit);
      if (stepToward(game, unit, spot.x, spot.z, dt, speed * 0.8)) {
        // 앞마당 쪽(바깥)을 보고 농성
        turnToward(unit, Math.atan2(unit.x - WORLD.hearthPos.x, unit.z - WORLD.hearthPos.z), dt * BALANCE.beaver.turnRate);
      }
      return undefined;
    }
    default:
      return seekTree(game, unit, heat);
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
  for (const unit of b.units) updateUnit(game, unit, dt, heat);
}

/** [E] 상호작용 안내: 자는 비버는 깨우기, 배고픈 비버는 먹이 주기 */
export function getBeaverInteraction(game, unit) {
  const { hunger } = BALANCE.beaver;
  if (unit.state === 'SLEEP') return { action: 'wake', can: true, prompt: '[E] 비버 깨우기' };
  if (unit.state === 'EAT' || unit.state === 'WAKE') return { action: null, can: false, prompt: '비버' };
  if (unit.hunger >= 0.98) return { action: null, can: false, prompt: '비버 (배부름)' };
  const [res, amt] = Object.entries(hunger.feedCost)[0];
  const has = (game.state.resources[res] || 0) >= amt;
  const costLabel = `장작 ${amt}`;
  if (!has) return { action: 'feed', can: false, prompt: `먹이 부족 · ${costLabel} 필요` };
  if (unit.state === 'STRIKE') return { action: 'feed', can: true, prompt: `[E] 먹이 주기 · ${costLabel} (파업 중)` };
  if (unit.hunger >= hunger.overfeedFrom) return { action: 'feed', can: true, prompt: `[E] 간식 · ${costLabel} (과식 주의)` };
  return { action: 'feed', can: true, prompt: `[E] 먹이 주기 · ${costLabel}` };
}

/** [E]로 비버와 상호작용: 낮잠 깨우기(열일 모드) 또는 먹이 주기 */
export function interactBeaver(game, unitId) {
  const unit = game.state.beavers.units.find((u) => u.id === unitId);
  if (!unit) return null;
  const info = getBeaverInteraction(game, unit);
  const y = getGroundElevation(unit.x, unit.z) + 0.7;
  if (info.action === 'wake') {
    const { reactSec, hustleSec } = BALANCE.beaver.wake;
    setState(unit, 'WAKE', reactSec);
    unit.hustleTimer = hustleSec;
    unit.energy = Math.max(unit.energy, 0.7);
    game.events.push({ type: 'beaver_woken', unitId: unit.id, x: unit.x, y, z: unit.z });
    return { action: 'beaver_wake' };
  }
  if (info.action === 'feed') {
    if (!info.can) {
      game.events.push({ type: 'beaver_feed_fail', unitId: unit.id });
      return { action: 'beaver_feed_fail' };
    }
    const { hunger, eatSec } = BALANCE.beaver;
    for (const [res, amt] of Object.entries(hunger.feedCost)) game.state.resources[res] -= amt;
    const before = unit.hunger;
    const wasStrike = unit.state === 'STRIKE';
    unit.hunger = Math.min(1, before + hunger.feedGain);
    if (before >= hunger.overfeedFrom) unit.overfed = true;
    releaseClaims(game, unit);
    setState(unit, 'EAT', eatSec);
    game.events.push({ type: 'beaver_fed', unitId: unit.id, overfed: unit.overfed, wasStrike, x: unit.x, y, z: unit.z });
    if (wasStrike) game.events.push({ type: 'beaver_strike', on: false, unitId: unit.id });
    return { action: 'beaver_feed' };
  }
  return null;
}

/** 기존 세이브(v3)에 비버 상태를 끼워 넣음 */
export function migrateBeaverSave(state) {
  return { ...state, beavers: state.beavers ? normalizeBeaverState(state.beavers) : createBeaverState() };
}

/**
 * v4 -> v5: 비버 최대 3마리 · 운반 폐지.
 * 동료 영입 Lv 3~4는 Lv2로 낮추고 그 레벨 값은 refundFn(lv)로 돌려줌, 등에 지고 있던 원목은 그 자리에 내려놓음.
 */
export function migrateBeaverSaveV5(state, refundFn) {
  const b = state.beavers;
  if (!b) return migrateBeaverSave(state);
  const resources = { ...(state.resources || {}) };
  const maxCrew = BEAVER_UPGRADE_MAX.crewCount;
  const crewLv = Math.floor(Number(b.upgrades?.crewCount) || 0);
  for (let lv = maxCrew; lv < crewLv; lv++) {
    for (const [res, amt] of Object.entries(refundFn(lv) || {})) resources[res] = (resources[res] || 0) + amt;
  }
  const entities = { ...(state.entities || {}) };
  const trunks = [...(entities.trunks || [])];
  let nextId = [...trunks, ...(entities.rounds || []), ...(entities.trees || [])].reduce((m, e) => Math.max(m, Number(e.id) || 0), 0) + 1;
  for (const u of b.units || []) {
    for (const load of u.carryLoad || []) {
      const species = load.species || 'pine';
      trunks.push({
        id: nextId++,
        x: Number(u.x) || 0,
        z: Number(u.z) || 0,
        rotY: Number(u.yaw) || 0,
        tier: load.tier || 1,
        species,
        isGoldenGiant: false,
        roundsLeft: load.roundsLeft || getRoundsPerTrunk(load.tier || 1, species),
        length: load.length || TRUNK_LENGTH,
        cutDamage: [],
        maxHp: load.maxHp ?? getTrunkMaxHp(load.tier || 1, false, state.world?.unlockedZone || 1, species),
        dropSec: 0,
      });
    }
  }
  entities.trunks = trunks;
  return { ...state, resources, entities, beavers: normalizeBeaverState(b) };
}
