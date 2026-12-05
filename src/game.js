/**
 * SNOWBOUND HEARTH v2 — First-Person WASD Core State, Physics, Entities & SnowGrid
 * Reference: docs/04_ARCHITECTURE_AND_QA_SPEC.md, docs/02_BALANCE_AND_FORMULAS.md
 */

import {
  BALANCE,
  SNOW_SHALLOW_DEPTH,
  SNOW_BARRIER_DEPTH,
  getWalkSpeed,
  getSprintMultiplier,
  getTrunkCarrySpeedFactor,
  getSnowSpeedMultiplier,
  getMaxCarryTrunks,
  getMaxCarryFirewood,
  getPickupRadius,
  getTreeMaxHp,
  getRoundsPerTrunk,
  getTrunkMaxHp,
  getRoundMaxHp,
  getSwingCooldownSec,
  getSplitPieces,
  getAxePower,
  isCriticalSplit,
  getFuelPerPiece,
  getResinDrop,
  getHearthStageSpec,
  getTotalHeatPower,
  getTotalHeatRadius,
  getSnowMeltRateAtDistance,
  getFuelBurnRate,
  getOverdriveGainPerPiece,
  getBeaconRadius,
  getInitialSnowDepthAt,
} from './data/balance.js?v=4';
import { UPGRADES, HEARTH_REBUILDS, getUpgradeCost } from './data/upgrades.js?v=4';
import { PLAYER, WORLD, getGroundElevation } from './config.js?v=4';

const SAVE_KEY = 'snowbound_hearth_save_v2';

export function createInitialState() {
  return {
    version: '0.2.0-fps',
    elapsedSec: 0,
    resources: {
      firewood: 0,
      resin: 0,
      scrap: 0,
      steel: 0,
    },

    // 1인칭 플레이어 상태
    player: {
      x: PLAYER.spawnX,
      y: 0,
      z: PLAYER.spawnZ,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: PLAYER.spawnYaw,
      pitch: PLAYER.spawnPitch,
      onGround: true,
      carryTrunks: [],       // [{ tier }]
      carryRounds: [],       // [{ tier, isGoldenGiant, hp, maxHp, grainAngle }]
      carryFirewood: [],     // [{ tier, fuel, isCrit, isGolden }]
      swingCooldown: 0,
      targetInfo: null,      // 크로스헤어가 조준 중인 대상 정보
      snowBlockedTimer: 0,
      walkCycleDist: 0,
    },

    // 열원 5단계 상태
    hearth: {
      stage: 1,
      currentFuel: 35,
      overdriveGauge: 0,
      heatWaveTimer: 0,
      heatWaveDirAngle: -Math.PI * 0.5,
      yardStonesCollected: 0,
      radiusClearedRatio: 0,
      beacons: [],
    },

    // 월드 실물 엔티티
    entities: {
      trees: [],       // { id, x, z, tier, isGoldenGiant, hp, maxHp, state: 'standing'|'falling'|'stump', fallProgress, fallDir, regrowTimer, hitFlash }
      trunks: [],      // { id, x, z, rotY, tier, isGoldenGiant, roundsLeft, hp, maxHp }
      rounds: [],      // { id, x, z, tier, isGoldenGiant, hp, maxHp, grainAngle, onBlock }
      woodPieces: [],  // { id, x, y, z, vx, vy, vz, rotX, rotY, rotZ, pieceCount, tier, fuel, isCrit, isGolden, age, state: 'ground'|'tossed', tossStart, tossT }
      props: [],       // { id, type: 'stone'|'scrap'|'canister', x, z, hp, maxHp, amount, revealDepth, revealed, collected }
    },

    world: {
      unlockedZone: 1,
      thawRatio: 0,
      blizzardTimer: 240,
      blizzardActive: false,
      dozerTargetZone: 3,
    },

    upgrades: {
      axe_power: 0,
      split_tier: 0,
      haul_capacity: 0,
      boot_speed: 0,
      crit_mastery: 0,
      heat_output: 0,
      heat_radius: 0,
      overdrive_charge: 0,
      beacon_cap: 0,
      tree_regrow: 0,
      auto_wedge: 0,
      auto_cart: 0,
      dozer_power: 0,
    },

    relics: [],
    stats: {
      totalFirewoodEarned: 0,
      totalLogsSplit: 0,
      totalTreesFelled: 0,
      totalCrits: 0,
    },
    prototypeSplitOverride: null,
  };
}

/**
 * 96 x 96 SnowGrid 런타임 모델
 */
export class SnowGridModel {
  constructor() {
    this.cols = WORLD.gridSegments + 1;
    this.rows = WORLD.gridSegments + 1;
    this.count = this.cols * this.rows;
    this.halfSize = WORLD.fieldSize * 0.5;
    this.cellSize = WORLD.fieldSize / WORLD.gridSegments;

    this.depth = new Float32Array(this.count);
    this.initialDepth = new Float32Array(this.count);
    this.worldX = new Float32Array(this.count);
    this.worldZ = new Float32Array(this.count);
    this.dirtyIndices = [];
    this.playableIndices = [];
    this.anyDirty = true;

    this.reset();
  }

  reset() {
    this.playableIndices = [];
    let idx = 0;
    for (let r = 0; r < this.rows; r++) {
      const z = -this.halfSize + r * this.cellSize;
      for (let c = 0; c < this.cols; c++) {
        const x = -this.halfSize + c * this.cellSize;
        this.worldX[idx] = x;
        this.worldZ[idx] = z;
        const d0 = getInitialSnowDepthAt(x, z, WORLD.hearthPos.x, WORLD.hearthPos.z);
        this.initialDepth[idx] = d0;
        this.depth[idx] = d0;

        const distHearth = Math.hypot(x - WORLD.hearthPos.x, z - WORLD.hearthPos.z);
        if (distHearth <= 38.0) {
          this.playableIndices.push(idx);
        }
        idx++;
      }
    }
    this.anyDirty = true;
  }

  /**
   * 4점 바이리니어 보간 적설 깊이 조회 (물리 이동 및 발소리 판정용)
   */
  getDepthAtWorld(x, z) {
    const fx = (x + this.halfSize) / this.cellSize;
    const fz = (z + this.halfSize) / this.cellSize;
    const c0 = Math.max(0, Math.min(this.cols - 2, Math.floor(fx)));
    const r0 = Math.max(0, Math.min(this.rows - 2, Math.floor(fz)));
    const tx = Math.max(0, Math.min(1, fx - c0));
    const tz = Math.max(0, Math.min(1, fz - r0));

    const d00 = this.depth[r0 * this.cols + c0];
    const d10 = this.depth[r0 * this.cols + (c0 + 1)];
    const d01 = this.depth[(r0 + 1) * this.cols + c0];
    const d11 = this.depth[(r0 + 1) * this.cols + (c0 + 1)];

    const dx0 = d00 + (d10 - d00) * tx;
    const dx1 = d01 + (d11 - d01) * tx;
    return dx0 + (dx1 - dx0) * tz;
  }

  applyHeatMelt(dt, centerX, centerZ, pTotal, rTotal, waveMult = 1.0, waveDirAngle = null) {
    if (rTotal <= 0 || dt <= 0) return 0;

    const minC = Math.max(0, Math.floor((centerX - rTotal + this.halfSize) / this.cellSize));
    const maxC = Math.min(this.cols - 1, Math.ceil((centerX + rTotal + this.halfSize) / this.cellSize));
    const minR = Math.max(0, Math.floor((centerZ - rTotal + this.halfSize) / this.cellSize));
    const maxR = Math.min(this.rows - 1, Math.ceil((centerZ + rTotal + this.halfSize) / this.cellSize));

    let meltedVolume = 0;

    for (let r = minR; r <= maxR; r++) {
      const rowOffset = r * this.cols;
      for (let c = minC; c <= maxC; c++) {
        const idx = rowOffset + c;
        const cur = this.depth[idx];
        if (cur <= 0) continue;

        const dx = this.worldX[idx] - centerX;
        const dz = this.worldZ[idx] - centerZ;
        const dist = Math.hypot(dx, dz);
        if (dist >= rTotal) continue;

        let directionalBoost = 1.0;
        if (waveDirAngle !== null && dist > 0.8) {
          const cellAngle = Math.atan2(dz, dx);
          const diff = Math.abs(Math.atan2(Math.sin(cellAngle - waveDirAngle), Math.cos(cellAngle - waveDirAngle)));
          directionalBoost = diff <= 0.85 ? 1.55 : 0.85;
        }

        const rate = getSnowMeltRateAtDistance(dist, pTotal, rTotal, waveMult * directionalBoost, 1.0);
        if (rate <= 0) continue;

        const delta = Math.min(cur, rate * dt);
        if (delta > 0.00001) {
          this.depth[idx] = cur - delta;
          meltedVolume += delta;
          this.dirtyIndices.push(idx);
        }
      }
    }

    if (meltedVolume > 0) {
      this.anyDirty = true;
    }
    return meltedVolume;
  }

  applyDirectionalPulse(originX, originZ, dirAngle, maxDist, strength) {
    const steps = 8;
    for (let i = 1; i <= steps; i++) {
      const dist = (maxDist * i) / steps;
      const px = originX + Math.cos(dirAngle) * dist;
      const pz = originZ + Math.sin(dirAngle) * dist;
      const coneRadius = 1.9 + i * 0.45;
      this.applyHeatMelt(1.0, px, pz, strength, coneRadius, 1.0, null);
    }
  }

  applyExplosionBlast(cx, cz, radius = 6.0, strength = 24.0) {
    this.applyHeatMelt(1.0, cx, cz, strength, radius, 1.0, null);
  }

  getThawRatio() {
    if (!this.playableIndices || this.playableIndices.length === 0) return 0;
    let thawedSum = 0;
    for (let k = 0; k < this.playableIndices.length; k++) {
      const idx = this.playableIndices[k];
      const initD = this.initialDepth[idx];
      if (initD <= 0.001) {
        thawedSum += 1;
      } else {
        thawedSum += 1 - Math.min(1, this.depth[idx] / initD);
      }
    }
    return Math.min(1, Math.max(0, thawedSum / this.playableIndices.length));
  }

  /**
   * 특정 반경 내 눈 해빙 완료율 (0..1) — 해빙 정체 감지용
   */
  getRadiusClearedRatio(centerX, centerZ, radius) {
    if (radius <= 0) return 0;
    const minC = Math.max(0, Math.floor((centerX - radius + this.halfSize) / this.cellSize));
    const maxC = Math.min(this.cols - 1, Math.ceil((centerX + radius + this.halfSize) / this.cellSize));
    const minR = Math.max(0, Math.floor((centerZ - radius + this.halfSize) / this.cellSize));
    const maxR = Math.min(this.rows - 1, Math.ceil((centerZ + radius + this.halfSize) / this.cellSize));

    let initSum = 0;
    let curSum = 0;
    for (let r = minR; r <= maxR; r++) {
      const rowOffset = r * this.cols;
      for (let c = minC; c <= maxC; c++) {
        const idx = rowOffset + c;
        const dist = Math.hypot(this.worldX[idx] - centerX, this.worldZ[idx] - centerZ);
        if (dist > radius) continue;
        initSum += this.initialDepth[idx];
        curSum += this.depth[idx];
      }
    }
    if (initSum <= 0.05) return 1.0;
    return Math.min(1, Math.max(0, 1 - curSum / initSum));
  }
}

/**
 * 레이-구 교차 거리 반환 (미교차 시 Infinity)
 */
function raySphereHit(ox, oy, oz, dx, dy, dz, sx, sy, sz, radius, maxRange) {
  const lx = ox - sx;
  const ly = oy - sy;
  const lz = oz - sz;
  const b = lx * dx + ly * dy + lz * dz;
  const c = lx * lx + ly * ly + lz * lz - radius * radius;
  if (c <= 0) return 0.1; // 이미 반경 내부
  if (b > 0) return Infinity;
  const disc = b * b - c;
  if (disc < 0) return Infinity;
  const t = -b - Math.sqrt(disc);
  return t >= 0 && t <= maxRange ? t : Infinity;
}

/**
 * 레이-원통(수직 기둥) 근사 교차 검사
 */
function rayVerticalCylinderHit(ox, oy, oz, dx, dy, dz, cx, baseY, cz, radius, height, maxRange) {
  let bestT = Infinity;
  const samples = 4;
  for (let i = 0; i < samples; i++) {
    const sy = baseY + (height * (i + 0.4)) / samples;
    const t = raySphereHit(ox, oy, oz, dx, dy, dz, cx, sy, cz, radius, maxRange);
    if (t < bestT) bestT = t;
  }
  return bestT;
}

function createInitialEntities() {
  let nextId = 1;

  // 앞마당 남동쪽 도달 가능한 소나무 5그루 + 눈벽 너머 Zone 1~3 침엽수 및 황금 고목
  const treeDefs = [
    // t=0 도달 가능한 앞마당 가장자리 소나무 5그루 (T=1)
    { x: 3.55, z: 3.35, tier: 1 },
    { x: 4.15, z: 1.05, tier: 1 },
    { x: -2.05, z: 3.95, tier: 1 },
    { x: -2.75, z: 2.05, tier: 1 },
    { x: 1.35, z: 5.05, tier: 1 },
    // 눈벽 너머 Zone 1 외곽 소나무 7그루 (총 12그루)
    { x: -3.7, z: -2.4, tier: 1 },
    { x: -0.35, z: -3.5, tier: 1 },
    { x: 3.4, z: -2.7, tier: 1 },
    { x: 5.7, z: -1.1, tier: 1 },
    { x: -5.6, z: 1.4, tier: 1 },
    { x: 5.2, z: 4.6, tier: 1 },
    { x: -0.8, z: -5.8, tier: 1 },
    // Zone 2 참나무 & 외곽 나무
    { x: -5.8, z: -7.5, tier: 2 },
    { x: 4.9, z: -7.2, tier: 2 },
    { x: -8.6, z: -4.2, tier: 2 },
    { x: 8.2, z: -3.5, tier: 2 },
    { x: -2.5, z: -11.4, tier: 2 },
    { x: 2.8, z: -11.8, tier: 2 },
    // Zone 3 설산 고목 & 거대 황금 고목
    { x: -6.5, z: -15.5, tier: 3 },
    { x: 6.2, z: -16.2, tier: 3 },
    { x: -3.8, z: -20.5, tier: 3 },
    { x: 4.2, z: -21.0, tier: 3 },
    { x: 0.2, z: -14.8, tier: 4, golden: true },
  ];

  const trees = treeDefs.map((d) => ({
    id: nextId++,
    x: d.x,
    z: d.z,
    tier: d.tier,
    isGoldenGiant: Boolean(d.golden),
    hp: getTreeMaxHp(d.tier),
    maxHp: getTreeMaxHp(d.tier),
    state: 'standing',
    fallProgress: 0,
    fallDir: 0,
    regrowTimer: 0,
    hitFlash: 0,
  }));

  // Stage 2 개축용 화강암 돌 3개 (모닥불 북/서/동 외곽 2.4~2.7m 눈 속에 묻혀 시작)
  // + 고철 잔해 + 매몰 가스통
  const propDefs = [
    { type: 'stone', x: -0.8, z: -2.0, amount: 1, hp: 1, revealDepth: 0.56 },
    { type: 'stone', x: -3.1, z: 0.2, amount: 1, hp: 1, revealDepth: 0.56 },
    { type: 'stone', x: 1.15, z: -1.35, amount: 1, hp: 1, revealDepth: 0.56 },

    { type: 'scrap', x: -3.9, z: -0.9, amount: 18, hp: 24, revealDepth: 0.48 },
    { type: 'scrap', x: 0.6, z: -3.8, amount: 24, hp: 24, revealDepth: 0.48 },
    { type: 'scrap', x: -2.6, z: -5.4, amount: 28, hp: 30, revealDepth: 0.48 },
    { type: 'scrap', x: 4.1, z: -3.4, amount: 26, hp: 28, revealDepth: 0.48 },
    { type: 'scrap', x: -5.4, z: -9.8, amount: 55, hp: 45, revealDepth: 0.48 },

    { type: 'canister', x: 2.2, z: -5.2, amount: 1, hp: 10, revealDepth: 0.65 },
    { type: 'canister', x: -1.8, z: -10.5, amount: 1, hp: 10, revealDepth: 0.65 },
  ].map((p) => {
    const type = p.type === 'scrap' || p.type === 'stone' || p.type === 'canister' ? p.type : 'scrap';
    return {
      id: nextId++,
      type,
      x: p.x,
      z: p.z,
      amount: p.amount,
      hp: p.hp,
      maxHp: p.hp,
      revealDepth: p.revealDepth,
      revealed: false,
      collected: false,
    };
  });

  return { trees, props: propDefs, nextId };
}

export class GameController {
  constructor() {
    this.state = createInitialState();
    this.snowGrid = new SnowGridModel();
    this.nextEntityId = 1;
    this.events = [];

    this._seedInitialWorld();
  }

  _seedInitialWorld() {
    const seeded = createInitialEntities();
    this.state.entities.trees = seeded.trees;
    this.state.entities.props = seeded.props;
    this.nextEntityId = seeded.nextId;
  }

  consumeEvents() {
    if (this.events.length === 0) return [];
    const out = this.events.slice();
    this.events.length = 0;
    return out;
  }

  getActiveSplitLevel() {
    if (this.state.prototypeSplitOverride !== null) {
      return this.state.prototypeSplitOverride;
    }
    return this.state.upgrades.split_tier;
  }

  setPrototypeSplitOverride(levelOrNull) {
    this.state.prototypeSplitOverride = levelOrNull;
  }

  /**
   * 마우스 delta 기반 1인칭 시점 회전
   */
  rotateLook(deltaYaw, deltaPitch) {
    const p = this.state.player;
    p.yaw += deltaYaw;
    p.pitch = Math.max(-1.42, Math.min(1.42, p.pitch + deltaPitch));
  }

  /**
   * 3D 크로스헤어 시선 벡터
   */
  getLookDirection() {
    const { yaw, pitch } = this.state.player;
    const cosP = Math.cos(pitch);
    return {
      dx: Math.sin(yaw) * cosP,
      dy: Math.sin(pitch),
      dz: Math.cos(yaw) * cosP,
    };
  }

  /**
   * 플레이어 위치가 구조물/서있는 나무와 충돌하는지 검사
   */
  _collidesWithSolid(nx, nz) {
    const r = PLAYER.radius;

    // 산장(Cabin) 박스 영역
    if (
      nx > WORLD.cabinPos.x - 2.35 &&
      nx < WORLD.cabinPos.x + 2.35 &&
      nz > WORLD.cabinPos.z - 2.1 &&
      nz < WORLD.cabinPos.z + 2.1
    ) {
      return true;
    }

    // 열원(Hearth) 반경
    const hearthR = this.state.hearth.stage >= 3 ? 1.12 : 0.65;
    if (Math.hypot(nx - WORLD.hearthPos.x, nz - WORLD.hearthPos.z) < r + hearthR) {
      return true;
    }

    // 모탕(Chopping Block) 반경
    if (Math.hypot(nx - WORLD.blockPos.x, nz - WORLD.blockPos.z) < r + 0.62) {
      return true;
    }

    // 서 있는 나무 줄기 반경
    for (const tree of this.state.entities.trees) {
      if (tree.state !== 'standing') continue;
      const trunkR = 0.28 + (tree.tier - 1) * 0.08;
      if (Math.hypot(nx - tree.x, nz - tree.z) < r + trunkR) {
        return true;
      }
    }

    return false;
  }

  /**
   * 특정 좌표가 깊은 눈벽(>= 0.72m)인지 검사
   */
  _isBlockedByDeepSnow(nx, nz) {
    const dCenter = this.snowGrid.getDepthAtWorld(nx, nz);
    return dCenter >= SNOW_BARRIER_DEPTH;
  }

  /**
   * 1인칭 PlayerController 이동 & 물리 업데이트
   */
  updatePlayer(dt, input) {
    const p = this.state.player;
    const up = this.state.upgrades;

    if (p.swingCooldown > 0) {
      p.swingCooldown = Math.max(0, p.swingCooldown - dt);
    }
    if (p.snowBlockedTimer > 0) {
      p.snowBlockedTimer = Math.max(0, p.snowBlockedTimer - dt);
    }

    // 입력 방향 계산 (yaw 기준)
    const fx = Math.sin(p.yaw);
    const fz = Math.cos(p.yaw);
    const rx = -Math.cos(p.yaw);
    const rz = Math.sin(p.yaw);

    let moveForward = (input.forward ? 1 : 0) - (input.backward ? 1 : 0);
    let moveRight = (input.right ? 1 : 0) - (input.left ? 1 : 0);

    let wishX = fx * moveForward + rx * moveRight;
    let wishZ = fz * moveForward + rz * moveRight;
    const wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 0.001) {
      wishX /= wishLen;
      wishZ /= wishLen;
    }

    const curSnow = this.snowGrid.getDepthAtWorld(p.x, p.z);
    const snowSpeedMult = Math.max(0.28, getSnowSpeedMultiplier(curSnow));
    const sprintMult = input.sprint && p.carryTrunks.length === 0 ? getSprintMultiplier() : 1.0;
    const carryMult = getTrunkCarrySpeedFactor(p.carryTrunks.length > 0, up.haul_capacity);
    const speed = getWalkSpeed(up.boot_speed) * sprintMult * carryMult * snowSpeedMult;

    p.vx = wishX * speed;
    p.vz = wishZ * speed;

    // X/Z 축 분리 슬라이딩 충돌 (깊은 눈벽 >= 0.72m 및 고체 충돌 차단)
    let hitDeepSnow = false;
    const stepX = p.vx * dt;
    if (Math.abs(stepX) > 0.00001) {
      const nx = Math.max(-PLAYER.worldBound, Math.min(PLAYER.worldBound, p.x + stepX));
      const edgeX = nx + Math.sign(stepX) * PLAYER.radius;
      if (this._isBlockedByDeepSnow(edgeX, p.z) || this._isBlockedByDeepSnow(nx, p.z)) {
        hitDeepSnow = true;
      } else if (!this._collidesWithSolid(nx, p.z)) {
        p.x = nx;
      }
    }

    const stepZ = p.vz * dt;
    if (Math.abs(stepZ) > 0.00001) {
      const nz = Math.max(-PLAYER.worldBound, Math.min(PLAYER.worldBound, p.z + stepZ));
      const edgeZ = nz + Math.sign(stepZ) * PLAYER.radius;
      if (this._isBlockedByDeepSnow(p.x, edgeZ) || this._isBlockedByDeepSnow(p.x, nz)) {
        hitDeepSnow = true;
      } else if (!this._collidesWithSolid(p.x, nz)) {
        p.z = nz;
      }
    }

    if (hitDeepSnow) {
      p.snowBlockedTimer = 1.0;
    }

    // 점프 & 지형/적설 높이 추적
    const afterSnow = this.snowGrid.getDepthAtWorld(p.x, p.z);
    const floorY = getGroundElevation(p.x, p.z) + Math.min(afterSnow, 0.35);

    if (input.jump && p.onGround) {
      p.vy = PLAYER.jumpSpeed;
      p.onGround = false;
    }

    if (!p.onGround) {
      p.vy -= PLAYER.gravity * dt;
      p.y += p.vy * dt;
      if (p.y <= floorY) {
        p.y = floorY;
        p.vy = 0;
        p.onGround = true;
      }
    } else {
      // 경사면 부드러운 추종
      p.y = p.y + (floorY - p.y) * Math.min(1, dt * 14);
    }

    // 발소리 거리 누적 (눈 vs 젖은 흙)
    const movedHoriz = Math.hypot(p.vx * dt, p.vz * dt);
    if (p.onGround && movedHoriz > 0.002 && !hitDeepSnow) {
      p.walkCycleDist += movedHoriz;
      if (p.walkCycleDist >= 1.95) {
        p.walkCycleDist = 0;
        const surface = afterSnow > SNOW_SHALLOW_DEPTH ? 'snow' : 'soil';
        this.events.push({ type: 'footstep', surface });
      }
    }
  }

  /**
   * 정중앙 크로스헤어 3D 레이캐스트 (reach = 3.4m)
   * 우선순위: 열원(땔감 투입/개축) > 모탕 > 원목/토막/땔감 > 서있는 나무 > 노출 프롭
   */
  updateTargetRaycast() {
    const p = this.state.player;
    const { dx, dy, dz } = this.getLookDirection();
    const ox = p.x;
    const oy = p.y + PLAYER.eyeHeight;
    const oz = p.z;
    const reach = PLAYER.reach;

    let bestTarget = null;
    let bestScore = Infinity;

    // 1. 열원 체크 (땔감 소지 시 또는 개축 가능 시 최우선)
    const hGy = getGroundElevation(WORLD.hearthPos.x, WORLD.hearthPos.z);
    const hRadius = this.state.hearth.stage >= 3 ? 1.55 : 1.35;
    const tHearth = rayVerticalCylinderHit(
      ox, oy, oz, dx, dy, dz,
      WORLD.hearthPos.x, hGy, WORLD.hearthPos.z,
      hRadius, 1.9, reach
    );
    const rebuildCheck = this.canRebuildHearth();
    const stageSpec = getHearthStageSpec(this.state.hearth.stage);
    if (tHearth < Infinity && (p.carryFirewood.length > 0 || rebuildCheck.can)) {
      if (p.carryFirewood.length > 0) {
        bestTarget = {
          kind: 'hearth',
          id: 'hearth',
          dist: tHearth,
          prompt: `[E] ${stageSpec.name}에 장작 넣기 (보유 ${p.carryFirewood.length}개)`,
        };
      } else {
        bestTarget = {
          kind: 'hearth_rebuild',
          id: 'hearth',
          dist: tHearth,
          prompt: `[E] STAGE ${rebuildCheck.def.targetStage} · ${rebuildCheck.def.name} 개축`,
        };
      }
      p.targetInfo = bestTarget;
      return bestTarget;
    }

    // 2. 모탕 위 토막 / 모탕 위 원목 / 빈 모탕 배치
    const bGy = getGroundElevation(WORLD.blockPos.x, WORLD.blockPos.z);
    const roundOnBlock = this.state.entities.rounds.find((r) => r.onBlock);
    const trunkOnBlock = this.state.entities.trunks.find((t) => t.onBlock);

    if (roundOnBlock) {
      const tRound = raySphereHit(
        ox, oy, oz, dx, dy, dz,
        WORLD.blockPos.x, bGy + 0.85, WORLD.blockPos.z,
        0.74, reach
      );
      if (tRound < bestScore) {
        bestScore = tRound;
        const pieces = getSplitPieces(this.getActiveSplitLevel());
        const critReady = isCriticalSplit(p.yaw, roundOnBlock.grainAngle, this.state.upgrades.crit_mastery);
        bestTarget = {
          kind: 'round',
          id: roundOnBlock.id,
          onBlock: true,
          critReady,
          dist: tRound,
          prompt: `[좌클릭] 모탕 위 땔감 ${pieces}등분 분할 (+25%${critReady ? ' · 결 크리티컬!' : ''})`,
        };
      }
    } else if (trunkOnBlock) {
      const tTrunkBlock = raySphereHit(
        ox, oy, oz, dx, dy, dz,
        WORLD.blockPos.x, bGy + 0.78, WORLD.blockPos.z,
        1.05, reach
      );
      if (tTrunkBlock < bestScore) {
        bestScore = tTrunkBlock;
        const roundsCnt = trunkOnBlock.roundsLeft || getRoundsPerTrunk(trunkOnBlock.tier);
        bestTarget = {
          kind: 'trunk',
          id: trunkOnBlock.id,
          onBlock: true,
          dist: tTrunkBlock,
          prompt: `[좌클릭] 모탕 위 원목 토막 내기 (${roundsCnt}토막)`,
        };
      }
    } else if (p.carryTrunks.length > 0 || (p.carryRounds && p.carryRounds.length > 0)) {
      const tBlock = raySphereHit(
        ox, oy, oz, dx, dy, dz,
        WORLD.blockPos.x, bGy + 0.55, WORLD.blockPos.z,
        1.25, reach
      );
      if (tBlock < bestScore) {
        bestScore = tBlock;
        bestTarget = {
          kind: 'block',
          id: 'block',
          dist: tBlock,
          prompt: p.carryTrunks.length > 0 ? '[E] 모탕 위에 원목 올리기' : '[E] 모탕 위에 토막 올리기',
        };
      }
    }

    // 3. 바닥 토막(rounds) / 쓰러진 원목(trunks) — woodPieces 레이캐스트는 제거해 바닥 응시 해소
    const blockOccupied = Boolean(roundOnBlock || trunkOnBlock);
    for (const r of this.state.entities.rounds) {
      if (r.onBlock) continue;
      const rGy = getGroundElevation(r.x, r.z);
      const t = raySphereHit(ox, oy, oz, dx, dy, dz, r.x, rGy + 0.28, r.z, 0.54, reach);
      if (t < bestScore) {
        bestScore = t;
        const nearBlock = Math.hypot(r.x - WORLD.blockPos.x, r.z - WORLD.blockPos.z) <= 4.2;
        const actionHint = !blockOccupied && nearBlock
          ? '[E] 모탕에 올리기 (다중분할·크리티컬) · '
          : (p.carryTrunks.length === 0 && (!p.carryRounds || p.carryRounds.length === 0) ? '[E] 토막 들기 · ' : '');
        bestTarget = {
          kind: 'round',
          id: r.id,
          onBlock: false,
          critReady: false,
          dist: t,
          prompt: `${actionHint}[좌클릭] 현장 2등분 (기본 장작)`,
        };
      }
    }

    for (const tr of this.state.entities.trunks) {
      if (tr.onBlock) continue;
      const trGy = getGroundElevation(tr.x, tr.z);
      const c = Math.cos(tr.rotY);
      const s = Math.sin(tr.rotY);
      let minTrT = Infinity;
      for (const off of [-0.75, 0, 0.75]) {
        const t = raySphereHit(
          ox, oy, oz, dx, dy, dz,
          tr.x + c * off, trGy + 0.3, tr.z + s * off,
          0.52, reach
        );
        if (t < minTrT) minTrT = t;
      }
      if (minTrT < bestScore) {
        bestScore = minTrT;
        const trunkCap = getMaxCarryTrunks(this.state.upgrades.haul_capacity);
        const roundsCnt = getRoundsPerTrunk(tr.tier);
        bestTarget = {
          kind: 'trunk',
          id: tr.id,
          onBlock: false,
          dist: minTrT,
          prompt: `[좌클릭] 원목 토막 내기 (${roundsCnt}토막) · [E] 들기 (${p.carryTrunks.length}/${trunkCap})`,
        };
      }
    }

    // 4. 서 있는 나무 (trees)
    for (const tree of this.state.entities.trees) {
      if (tree.state !== 'standing') continue;
      const tGy = getGroundElevation(tree.x, tree.z);
      const cylR = 0.58 + (tree.tier - 1) * 0.12;
      const t = rayVerticalCylinderHit(ox, oy, oz, dx, dy, dz, tree.x, tGy, tree.z, cylR, 3.6, reach);
      if (t < bestScore) {
        bestScore = t;
        const label = tree.isGoldenGiant ? '거대 황금 고목' : (tree.tier >= 2 ? '설산 침엽수' : '소나무');
        bestTarget = {
          kind: 'tree',
          id: tree.id,
          dist: t,
          prompt: `[좌클릭] ${label} 벌목 (HP ${Math.ceil(tree.hp)}/${Math.ceil(tree.maxHp)})`,
        };
      }
    }

    // 5. 노출된 월드 오브젝트 (돌 / 고철 / 가스통)
    for (const prop of this.state.entities.props) {
      if (prop.collected || !prop.revealed) continue;
      const prGy = getGroundElevation(prop.x, prop.z);
      const t = raySphereHit(ox, oy, oz, dx, dy, dz, prop.x, prGy + 0.28, prop.z, 0.65, reach);
      if (t < bestScore) {
        bestScore = t;
        let prompt = '';
        if (prop.type === 'stone') {
          prompt = `[E] 화강암 돌 줍기 (${this.state.hearth.yardStonesCollected}/3)`;
        } else if (prop.type === 'scrap') {
          prompt = `[좌클릭] 고철 채굴 (HP ${Math.ceil(prop.hp)}/${Math.ceil(prop.maxHp)})`;
        } else {
          prompt = '[좌클릭] 매몰 가스통 기폭! (반경 6m 폭파)';
        }
        bestTarget = {
          kind: 'prop',
          propType: prop.type,
          id: prop.id,
          dist: t,
          prompt,
        };
      }
    }

    // 원목/토막을 들고 있을 때 모탕 근처 또는 빈 지면 내려놓기 안내
    if (!bestTarget && (p.carryTrunks.length > 0 || (p.carryRounds && p.carryRounds.length > 0))) {
      const nearBlock = Math.hypot(p.x - WORLD.blockPos.x, p.z - WORLD.blockPos.z) <= 2.75;
      if (nearBlock && !blockOccupied) {
        bestTarget = {
          kind: 'block',
          id: 'block',
          dist: 0,
          prompt: p.carryTrunks.length > 0 ? '[E] 모탕 위에 원목 올리기' : '[E] 모탕 위에 토막 올리기',
        };
      } else {
        bestTarget = {
          kind: 'drop_hint',
          id: null,
          dist: 0,
          prompt: p.carryTrunks.length > 0 ? '[E] 들고 있는 원목 앞에 내려놓기' : '[E] 들고 있는 토막 앞에 내려놓기',
        };
      }
    }

    p.targetInfo = bestTarget;
    return bestTarget;
  }

  /**
   * [좌클릭] 도끼 휘두르기 (벌목 / 토막 내기 / 땔감 분할 / 고철 / 가스통)
   */
  performPrimarySwing() {
    const p = this.state.player;
    if (p.swingCooldown > 0) return null;

    p.swingCooldown = getSwingCooldownSec(this.state.upgrades.axe_power);
    const target = this.updateTargetRaycast();
    const steelTier = this.state.hearth.stage >= 4 ? 1 : 0;
    const damage = getAxePower(this.state.upgrades.axe_power, steelTier);

    if (!target || target.kind === 'hearth' || target.kind === 'hearth_rebuild' || target.kind === 'block' || target.kind === 'woodPiece' || target.kind === 'drop_hint') {
      this.events.push({ type: 'axe_whiff' });
      return { hit: false };
    }

    if (target.kind === 'tree') {
      const tree = this.state.entities.trees.find((t) => t.id === target.id && t.state === 'standing');
      if (!tree) return null;
      tree.hp = Math.max(0, tree.hp - damage);
      tree.hitFlash = 0.14;

      if (tree.hp > 0) {
        this.events.push({ type: 'axe_hit', kind: 'tree', x: tree.x, y: getGroundElevation(tree.x, tree.z) + 1.1, z: tree.z, isCrit: false });
        return { hit: true, felled: false };
      }

      // 나무 벌목 완료 -> 쓰러지는 연출 시작
      tree.state = 'falling';
      tree.fallProgress = 0;
      tree.fallDir = Math.atan2(tree.z - p.z, tree.x - p.x);
      this.state.stats.totalTreesFelled += 1;
      this.events.push({ type: 'tree_falling', id: tree.id, x: tree.x, z: tree.z, isGolden: tree.isGoldenGiant });
      return { hit: true, felled: true };
    }

    if (target.kind === 'trunk') {
      const trunk = this.state.entities.trunks.find((t) => t.id === target.id);
      if (!trunk) return null;
      trunk.hp = Math.max(0, trunk.hp - damage);
      if (trunk.hp > 0) {
        const ty = getGroundElevation(trunk.x, trunk.z) + (trunk.onBlock ? 0.78 : 0.35);
        this.events.push({ type: 'axe_hit', kind: 'trunk', x: trunk.x, y: ty, z: trunk.z, isCrit: false });
        return { hit: true, bucked: false };
      }

      // 토막 내기 완료 -> 2~4개의 LogRound 생성
      const idx = this.state.entities.trunks.indexOf(trunk);
      if (idx >= 0) this.state.entities.trunks.splice(idx, 1);

      const count = trunk.roundsLeft || getRoundsPerTrunk(trunk.tier);
      const hasRoundOnBlock = this.state.entities.rounds.some((r) => r.onBlock);

      if (trunk.onBlock) {
        for (let i = 0; i < count; i++) {
          const seatOnBlock = i === 0 && !hasRoundOnBlock;
          const qOffset = i - 1;
          this.state.entities.rounds.push({
            id: this.nextEntityId++,
            x: seatOnBlock ? WORLD.blockPos.x : WORLD.blockPos.x - 0.88,
            z: seatOnBlock ? WORLD.blockPos.z : WORLD.blockPos.z + 0.32 + qOffset * 0.62,
            tier: trunk.tier,
            isGoldenGiant: trunk.isGoldenGiant,
            hp: getRoundMaxHp(trunk.tier),
            maxHp: getRoundMaxHp(trunk.tier),
            grainAngle: (Math.random() * Math.PI) - Math.PI * 0.5,
            onBlock: seatOnBlock,
            onBlockQueue: !seatOnBlock,
          });
        }
      } else {
        const c = Math.cos(trunk.rotY);
        const s = Math.sin(trunk.rotY);
        for (let i = 0; i < count; i++) {
          const offset = (i - (count - 1) * 0.5) * 0.9;
          this.state.entities.rounds.push({
            id: this.nextEntityId++,
            x: trunk.x + c * offset + (Math.random() - 0.5) * 0.25,
            z: trunk.z + s * offset + (Math.random() - 0.5) * 0.25,
            tier: trunk.tier,
            isGoldenGiant: trunk.isGoldenGiant,
            hp: getRoundMaxHp(trunk.tier),
            maxHp: getRoundMaxHp(trunk.tier),
            grainAngle: (Math.random() * Math.PI) - Math.PI * 0.5,
            onBlock: false,
            onBlockQueue: false,
          });
        }
      }
      this.events.push({ type: 'trunk_bucked', count, x: trunk.x, z: trunk.z, onBlock: Boolean(trunk.onBlock) });
      return { hit: true, bucked: true, count };
    }

    if (target.kind === 'round') {
      const round = this.state.entities.rounds.find((r) => r.id === target.id);
      if (!round) return null;

      // 모탕 위(onBlock === true)에서만 업그레이드 다중 분할(4~8+등분) 및 결 크리티컬 발동
      // 바닥 토막(onBlock === false)은 기본 2등분(일반 장작)으로 엄격 제한
      const onBlock = Boolean(round.onBlock);
      const isCrit = onBlock
        ? isCriticalSplit(p.yaw, round.grainAngle, this.state.upgrades.crit_mastery)
        : false;
      const effectiveDamage = isCrit ? damage * 1.5 : damage;
      round.hp = Math.max(0, round.hp - effectiveDamage);

      const rGy = getGroundElevation(round.x, round.z);
      if (round.hp > 0) {
        this.events.push({ type: 'axe_hit', kind: 'round', x: round.x, y: rGy + (onBlock ? 0.85 : 0.45), z: round.z, isCrit });
        return { hit: true, split: false, isCrit };
      }

      const idx = this.state.entities.rounds.indexOf(round);
      if (idx >= 0) this.state.entities.rounds.splice(idx, 1);

      const pieceCount = onBlock ? getSplitPieces(this.getActiveSplitLevel()) : BALANCE.chop.groundSplitPieces;
      const fuelPerPiece = getFuelPerPiece(round.tier, isCrit, this.state.upgrades.crit_mastery, onBlock);
      const resinDrop = onBlock
        ? getResinDrop(round.tier, isCrit, round.isGoldenGiant, this.state.world.unlockedZone)
        : 0;
      if (resinDrop > 0) {
        this.state.resources.resin += resinDrop;
      }

      this.state.stats.totalLogsSplit += 1;
      if (isCrit) this.state.stats.totalCrits += 1;

      const stepAngle = (Math.PI * 2) / pieceCount;
      const originX = onBlock ? WORLD.blockPos.x : round.x;
      const originZ = onBlock ? WORLD.blockPos.z : round.z;
      const originY = getGroundElevation(originX, originZ) + (onBlock ? 0.92 : 0.42);

      for (let i = 0; i < pieceCount; i++) {
        if (this.state.entities.woodPieces.length >= WORLD.pools.maxWoodPieces) {
          this.state.entities.woodPieces.shift();
        }
        const midAngle = p.yaw + stepAngle * (i + 0.5);
        const speed = (2.1 + Math.random() * 1.2) * (isCrit ? 1.2 : 1.0);
        this.state.entities.woodPieces.push({
          id: this.nextEntityId++,
          x: originX + Math.cos(midAngle) * 0.14,
          y: originY,
          z: originZ + Math.sin(midAngle) * 0.14,
          vx: Math.cos(midAngle) * speed,
          vy: 2.5 + Math.random() * 1.2,
          vz: Math.sin(midAngle) * speed,
          rotX: 0,
          rotY: midAngle,
          rotZ: 0,
          pieceCount,
          tier: round.tier,
          fuel: fuelPerPiece,
          isCrit,
          isGolden: round.isGoldenGiant,
          age: 0,
          state: 'ground',
        });
      }

      // 모탕 옆 대기 중이던 다음 토막이 있으면 자동으로 모탕 위로 슬라이드 안착
      if (onBlock) {
        const queued = this.state.entities.rounds.find((r) => !r.onBlock && r.onBlockQueue);
        if (queued) {
          queued.onBlock = true;
          queued.onBlockQueue = false;
          queued.x = WORLD.blockPos.x;
          queued.z = WORLD.blockPos.z;
        }
      }

      this.events.push({
        type: 'round_split',
        pieceCount,
        isCrit,
        isGolden: round.isGoldenGiant,
        onBlock,
        resinDrop,
        x: originX,
        y: originY,
        z: originZ,
      });
      return { hit: true, split: true, pieceCount, isCrit, resinDrop, onBlock };
    }

    if (target.kind === 'prop') {
      const prop = this.state.entities.props.find((pr) => pr.id === target.id && !pr.collected);
      if (!prop) return null;

      if (prop.type === 'scrap') {
        prop.hp = Math.max(0, prop.hp - damage);
        const pGy = getGroundElevation(prop.x, prop.z);
        if (prop.hp > 0) {
          this.events.push({ type: 'axe_hit', kind: 'scrap', x: prop.x, y: pGy + 0.3, z: prop.z, isCrit: false });
          return { hit: true, collected: false };
        }
        prop.collected = true;
        this.state.resources.scrap += prop.amount;
        this.events.push({ type: 'prop_collected', propType: 'scrap', amount: prop.amount, x: prop.x, z: prop.z });
        return { hit: true, collected: true };
      }

      if (prop.type === 'canister') {
        this._detonateCanister(prop);
        return { hit: true, exploded: true };
      }
    }

    this.events.push({ type: 'axe_whiff' });
    return { hit: false };
  }

  _detonateCanister(prop) {
    if (!prop || prop.collected) return;
    prop.collected = true;
    this.snowGrid.applyExplosionBlast(prop.x, prop.z, 6.0, 26.0);
    this.events.push({ type: 'canister_exploded', x: prop.x, z: prop.z, radius: 6.0 });
  }

  /**
   * [E] / [우클릭] 컨텍스트 상호작용 (집기 / 모탕 올리기 / 내려놓기 / 열원 투입 / 개축)
   */
  performInteract() {
    const p = this.state.player;
    const target = this.updateTargetRaycast();

    // 1. 열원에 들고 있는 땔감 던져 넣기
    if (target && target.kind === 'hearth' && p.carryFirewood.length > 0) {
      const batch = p.carryFirewood.splice(0, p.carryFirewood.length);
      batch.forEach((piece, idx) => {
        const delayFactor = idx * 0.03;
        this.state.entities.woodPieces.push({
          id: this.nextEntityId++,
          x: p.x + Math.sin(p.yaw) * 0.45 + (Math.random() - 0.5) * 0.25,
          y: p.y + 1.15,
          z: p.z + Math.cos(p.yaw) * 0.45 + (Math.random() - 0.5) * 0.25,
          vx: 0,
          vy: 0,
          vz: 0,
          rotX: 0,
          rotY: p.yaw,
          rotZ: 0,
          pieceCount: 4,
          tier: piece.tier,
          fuel: piece.fuel,
          isCrit: piece.isCrit,
          isGolden: piece.isGolden,
          age: 0,
          state: 'tossed',
          tossT: -delayFactor,
          tossStartX: p.x + Math.sin(p.yaw) * 0.45,
          tossStartY: p.y + 1.15,
          tossStartZ: p.z + Math.cos(p.yaw) * 0.45,
        });
      });
      this.events.push({ type: 'firewood_tossed', count: batch.length });
      return { action: 'feed_hearth', count: batch.length };
    }

    // 2. 열원 개축 실행
    if (target && target.kind === 'hearth_rebuild') {
      if (this.rebuildHearth()) {
        return { action: 'rebuild_hearth' };
      }
    }

    // 3. 앞마당 돌 줍기
    if (target && target.kind === 'prop' && target.propType === 'stone') {
      const prop = this.state.entities.props.find((pr) => pr.id === target.id && !pr.collected);
      if (prop) {
        prop.collected = true;
        this.state.hearth.yardStonesCollected += prop.amount;
        this.events.push({ type: 'prop_collected', propType: 'stone', amount: prop.amount, x: prop.x, z: prop.z });
        return { action: 'collect_stone' };
      }
    }

    // 4. 쓰러진 원목 어깨에 메기
    if (target && target.kind === 'trunk' && !target.onBlock) {
      const cap = getMaxCarryTrunks(this.state.upgrades.haul_capacity);
      if (p.carryTrunks.length < cap) {
        const idx = this.state.entities.trunks.findIndex((t) => t.id === target.id);
        if (idx >= 0) {
          const [trunk] = this.state.entities.trunks.splice(idx, 1);
          p.carryTrunks.push({ tier: trunk.tier, isGoldenGiant: trunk.isGoldenGiant, roundsLeft: trunk.roundsLeft });
          this.events.push({ type: 'pickup', item: 'trunk' });
          return { action: 'pickup_trunk' };
        }
      }
    }

    // 5. 바닥 토막을 모탕 위로 올리거나 손에 들기
    const blockOccupied =
      this.state.entities.rounds.some((r) => r.onBlock) ||
      this.state.entities.trunks.some((t) => t.onBlock);

    if (target && target.kind === 'round' && !target.onBlock) {
      const roundIdx = this.state.entities.rounds.findIndex((r) => r.id === target.id);
      if (roundIdx >= 0) {
        const round = this.state.entities.rounds[roundIdx];
        const nearBlock = Math.hypot(round.x - WORLD.blockPos.x, round.z - WORLD.blockPos.z) <= 4.2;
        if (!blockOccupied && nearBlock) {
          round.onBlock = true;
          round.onBlockQueue = false;
          round.x = WORLD.blockPos.x;
          round.z = WORLD.blockPos.z;
          this.events.push({ type: 'pickup', item: 'round' });
          return { action: 'place_round_on_block' };
        }
        if (p.carryTrunks.length === 0 && (!p.carryRounds || p.carryRounds.length < 1)) {
          this.state.entities.rounds.splice(roundIdx, 1);
          if (!p.carryRounds) p.carryRounds = [];
          p.carryRounds.push({
            tier: round.tier,
            isGoldenGiant: round.isGoldenGiant,
            hp: round.hp,
            maxHp: round.maxHp,
            grainAngle: round.grainAngle,
          });
          this.events.push({ type: 'pickup', item: 'round' });
          return { action: 'pickup_round' };
        }
      }
    }

    // 6. 들고 있는 원목 또는 토막을 모탕 위에 올리거나 바닥에 내려놓기
    const playerNearBlock = Math.hypot(p.x - WORLD.blockPos.x, p.z - WORLD.blockPos.z) <= 2.75;
    const placeOnBlock = !blockOccupied && ((target && target.kind === 'block') || playerNearBlock);

    if (p.carryTrunks.length > 0) {
      const trunkData = p.carryTrunks.pop();
      const dropX = placeOnBlock ? WORLD.blockPos.x : p.x + Math.sin(p.yaw) * 1.65;
      const dropZ = placeOnBlock ? WORLD.blockPos.z : p.z + Math.cos(p.yaw) * 1.65;

      this.state.entities.trunks.push({
        id: this.nextEntityId++,
        x: dropX,
        z: dropZ,
        rotY: p.yaw + Math.PI * 0.5,
        tier: trunkData.tier,
        isGoldenGiant: Boolean(trunkData.isGoldenGiant),
        roundsLeft: trunkData.roundsLeft || getRoundsPerTrunk(trunkData.tier),
        hp: getTrunkMaxHp(trunkData.tier),
        maxHp: getTrunkMaxHp(trunkData.tier),
        onBlock: placeOnBlock,
      });
      this.events.push({ type: 'drop', item: 'trunk', onBlock: placeOnBlock });
      return { action: placeOnBlock ? 'place_trunk_on_block' : 'drop_trunk' };
    }

    if (p.carryRounds && p.carryRounds.length > 0) {
      const rData = p.carryRounds.pop();
      const dropX = placeOnBlock ? WORLD.blockPos.x : p.x + Math.sin(p.yaw) * 1.35;
      const dropZ = placeOnBlock ? WORLD.blockPos.z : p.z + Math.cos(p.yaw) * 1.35;

      this.state.entities.rounds.push({
        id: this.nextEntityId++,
        x: dropX,
        z: dropZ,
        tier: rData.tier,
        isGoldenGiant: Boolean(rData.isGoldenGiant),
        hp: rData.hp ?? getRoundMaxHp(rData.tier),
        maxHp: rData.maxHp ?? getRoundMaxHp(rData.tier),
        grainAngle: rData.grainAngle ?? (Math.random() * Math.PI - Math.PI * 0.5),
        onBlock: placeOnBlock,
        onBlockQueue: false,
      });
      this.events.push({ type: 'drop', item: 'round', onBlock: placeOnBlock });
      return { action: placeOnBlock ? 'place_round_on_block' : 'drop_round' };
    }

    // 7. 근접 반경 내 땔감 수동 즉시 수거 폴백
    const firewoodCap = getMaxCarryFirewood(this.state.upgrades.haul_capacity);
    if (p.carryFirewood.length < firewoodCap) {
      const pickupR = getPickupRadius(this.state.upgrades.haul_capacity);
      let picked = 0;
      for (let i = this.state.entities.woodPieces.length - 1; i >= 0; i--) {
        if (p.carryFirewood.length >= firewoodCap) break;
        const wp = this.state.entities.woodPieces[i];
        if (wp.state !== 'ground' && wp.state !== 'pulling') continue;
        const d = Math.hypot(wp.x - p.x, wp.z - p.z);
        if (d <= pickupR) {
          this.state.entities.woodPieces.splice(i, 1);
          p.carryFirewood.push({ tier: wp.tier, fuel: wp.fuel, isCrit: wp.isCrit, isGolden: wp.isGolden });
          picked++;
        }
      }
      if (picked > 0) {
        this.events.push({ type: 'pickup', item: 'firewood', count: picked });
        return { action: 'pickup_firewood', count: picked };
      }
    }

    return null;
  }

  _stokePieceIntoHearth(piece) {
    const spec = getHearthStageSpec(this.state.hearth.stage);
    // 02_BALANCE_AND_FORMULAS_v2.md 3.2: currentFuel += V_fuel AND resources.firewood += round(V_fuel) 동시 적립
    const fuelGain = piece.fuel;
    const firewoodGain = Math.max(1, Math.round(fuelGain));

    this.state.hearth.currentFuel = Math.min(spec.maxFuel, this.state.hearth.currentFuel + fuelGain);
    this.state.resources.firewood += firewoodGain;
    this.state.stats.totalFirewoodEarned += firewoodGain;

    if (this.state.hearth.stage >= 2 && this.state.hearth.heatWaveTimer <= 0) {
      const gain = getOverdriveGainPerPiece(piece.isCrit, this.state.upgrades.overdrive_charge);
      this.state.hearth.overdriveGauge = Math.min(100, this.state.hearth.overdriveGauge + gain);
    }

    this.events.push({
      type: 'piece_stoked',
      isCrit: piece.isCrit,
      firewoodGain,
      fuelAdded: fuelGain,
    });
  }

  /**
   * [Q] 폭염 파동(Heat Wave) 시선 방향으로 수동 발사 (Stage 2 이상)
   */
  triggerHeatWave() {
    const hearth = this.state.hearth;
    if (hearth.stage < 2 || hearth.overdriveGauge < 100 || hearth.heatWaveTimer > 0) {
      return false;
    }

    const spec = getHearthStageSpec(hearth.stage);
    const dirAngle = Math.atan2(Math.cos(this.state.player.yaw), Math.sin(this.state.player.yaw));

    hearth.overdriveGauge = 0;
    hearth.heatWaveTimer = spec.waveDuration;
    hearth.heatWaveDirAngle = dirAngle;

    const pTotal = getTotalHeatPower(hearth.stage, this.state.upgrades.heat_output, hearth.currentFuel);
    const rTotal = getTotalHeatRadius(hearth.stage, this.state.upgrades.heat_radius, true, hearth.currentFuel);
    this.snowGrid.applyDirectionalPulse(WORLD.hearthPos.x, WORLD.hearthPos.z, dirAngle, rTotal * 1.15, pTotal * 4.2);

    this.events.push({
      type: 'heat_wave_triggered',
      dirAngle,
      radius: rTotal * 1.15,
    });
    return true;
  }

  /**
   * [B] 간이 화톳불 비콘 현장 설치 (Stage 3 이상)
   */
  placeBeacon() {
    if (this.state.hearth.stage < 3) return false;
    const cap = 1 + this.state.upgrades.beacon_cap;
    if (this.state.hearth.beacons.length >= cap) return false;

    const p = this.state.player;
    const r = getBeaconRadius(this.state.upgrades.beacon_cap);
    const beacon = {
      id: this.nextEntityId++,
      x: p.x,
      z: p.z,
      radius: r,
    };
    this.state.hearth.beacons.push(beacon);
    this.events.push({ type: 'beacon_placed', x: beacon.x, z: beacon.z, radius: r });
    return true;
  }

  canRebuildHearth() {
    const nextStage = this.state.hearth.stage + 1;
    const def = HEARTH_REBUILDS[nextStage];
    if (!def) return { can: false, reason: '최종 단계 달성', def: null };

    if (def.requiresStones && this.state.hearth.yardStonesCollected < def.requiresStones) {
      return { can: false, reason: `앞마당 돌 수집 ${this.state.hearth.yardStonesCollected}/${def.requiresStones}`, def };
    }
    for (const [resKey, amt] of Object.entries(def.costs)) {
      if ((this.state.resources[resKey] || 0) < amt) {
        return { can: false, reason: '자원 부족', def };
      }
    }
    return { can: true, reason: '', def };
  }

  rebuildHearth() {
    const check = this.canRebuildHearth();
    if (!check.can || !check.def) return false;

    for (const [resKey, amt] of Object.entries(check.def.costs)) {
      this.state.resources[resKey] -= amt;
    }
    this.state.hearth.stage = check.def.targetStage;
    const newSpec = getHearthStageSpec(this.state.hearth.stage);
    this.state.hearth.currentFuel = Math.max(this.state.hearth.currentFuel, newSpec.maxFuel * 0.45);

    this.events.push({
      type: 'hearth_rebuilt',
      stage: this.state.hearth.stage,
      name: newSpec.name,
    });
    return true;
  }

  buyUpgrade(upgradeId) {
    const def = UPGRADES.find((u) => u.id === upgradeId);
    if (!def) return false;

    const curLv = this.state.upgrades[upgradeId] || 0;
    if (curLv >= def.maxLevel) return false;

    const costs = getUpgradeCost(def, curLv);
    for (const [resKey, amt] of Object.entries(costs)) {
      if ((this.state.resources[resKey] || 0) < amt) return false;
    }
    for (const [resKey, amt] of Object.entries(costs)) {
      this.state.resources[resKey] -= amt;
    }

    this.state.upgrades[upgradeId] = curLv + 1;
    if (upgradeId === 'split_tier') {
      this.state.prototypeSplitOverride = null;
    }

    this.events.push({
      type: 'upgrade_bought',
      upgradeId,
      level: this.state.upgrades[upgradeId],
    });
    return true;
  }

  /**
   * 매 프레임 전체 시뮬레이션 업데이트
   */
  update(dt, input = { forward: false, backward: false, left: false, right: false, sprint: false, jump: false }) {
    const clampedDt = Math.min(0.1, Math.max(0, dt));
    if (clampedDt <= 0) return;

    this.state.elapsedSec += clampedDt;

    // 1. 1인칭 플레이어 이동 & 눈벽 충돌
    this.updatePlayer(clampedDt, input);

    // 2. 서 있는 나무 쓰러짐 애니메이션 및 해빙토 자연 재생
    const regrowInterval = Math.max(8, 28 / (1 + 0.14 * this.state.upgrades.tree_regrow));
    for (const tree of this.state.entities.trees) {
      if (tree.hitFlash > 0) tree.hitFlash = Math.max(0, tree.hitFlash - clampedDt);

      if (tree.state === 'falling') {
        tree.fallProgress += clampedDt / 0.75;
        if (tree.fallProgress >= 1) {
          tree.state = 'stump';
          tree.regrowTimer = regrowInterval;

          // 쓰러진 위치에 긴 원목(WholeTrunk) 생성
          const trunkOffset = 1.65;
          const tx = tree.x + Math.cos(tree.fallDir) * trunkOffset;
          const tz = tree.z + Math.sin(tree.fallDir) * trunkOffset;
          this.state.entities.trunks.push({
            id: this.nextEntityId++,
            x: tx,
            z: tz,
            rotY: tree.fallDir,
            tier: tree.tier,
            isGoldenGiant: tree.isGoldenGiant,
            roundsLeft: getRoundsPerTrunk(tree.tier),
            hp: getTrunkMaxHp(tree.tier),
            maxHp: getTrunkMaxHp(tree.tier),
          });
          this.events.push({ type: 'trunk_spawned', x: tx, z: tz });
        }
      } else if (tree.state === 'stump') {
        const snowAtTree = this.snowGrid.getDepthAtWorld(tree.x, tree.z);
        if (snowAtTree < 0.55) {
          tree.regrowTimer -= clampedDt;
          if (tree.regrowTimer <= 0) {
            tree.state = 'standing';
            tree.hp = tree.maxHp;
            tree.fallProgress = 0;
          }
        }
      }
    }

    // 3. 바닥 땔감 물리 & 열원 투척 포물선 & pickupRadius 자동 포물선 수거(Auto-Collect)
    const pieces = this.state.entities.woodPieces;
    const p = this.state.player;
    const hearthX = WORLD.hearthPos.x;
    const hearthY = getGroundElevation(hearthX, WORLD.hearthPos.z) + 0.62;
    const hearthZ = WORLD.hearthPos.z;
    const firewoodCap = getMaxCarryFirewood(this.state.upgrades.haul_capacity);
    const pickupRadius = getPickupRadius(this.state.upgrades.haul_capacity);

    let pullingCount = 0;
    for (let i = 0; i < pieces.length; i++) {
      if (pieces[i].state === 'pulling') pullingCount++;
    }

    const carryTargetX = p.x - Math.cos(p.yaw) * 0.28 + Math.sin(p.yaw) * 0.32;
    const carryTargetY = p.y + 1.12;
    const carryTargetZ = p.z + Math.sin(p.yaw) * 0.28 + Math.cos(p.yaw) * 0.32;

    for (let i = pieces.length - 1; i >= 0; i--) {
      const wp = pieces[i];
      if (wp.state === 'tossed') {
        wp.tossT += clampedDt / 0.28;
        if (wp.tossT < 0) continue;
        if (wp.tossT >= 1) {
          this._stokePieceIntoHearth(wp);
          pieces.splice(i, 1);
          continue;
        }
        const t = wp.tossT;
        wp.x = wp.tossStartX + (hearthX - wp.tossStartX) * t;
        wp.z = wp.tossStartZ + (hearthZ - wp.tossStartZ) * t;
        wp.y = wp.tossStartY + (hearthY - wp.tossStartY) * t + Math.sin(t * Math.PI) * 0.95;
        wp.rotX += 11 * clampedDt;
        wp.rotZ += 8 * clampedDt;
        continue;
      }

      if (wp.state === 'pulling') {
        wp.pullT += clampedDt / BALANCE.chop.autoCollectPullDurationSec;
        if (wp.pullT >= 1) {
          pieces.splice(i, 1);
          if (p.carryFirewood.length < firewoodCap) {
            p.carryFirewood.push({
              tier: wp.tier,
              fuel: wp.fuel,
              isCrit: wp.isCrit,
              isGolden: wp.isGolden,
            });
            this.events.push({ type: 'pickup', item: 'firewood', count: 1 });
          }
          continue;
        }
        const t = wp.pullT;
        wp.x = wp.pullStartX + (carryTargetX - wp.pullStartX) * t;
        wp.z = wp.pullStartZ + (carryTargetZ - wp.pullStartZ) * t;
        wp.y = wp.pullStartY + (carryTargetY - wp.pullStartY) * t + Math.sin(t * Math.PI) * 0.45;
        wp.rotX += 8 * clampedDt;
        wp.rotY += 10 * clampedDt;
        continue;
      }

      wp.age += clampedDt;
      const groundY = getGroundElevation(wp.x, wp.z) + 0.14;
      if (wp.y > groundY || Math.abs(wp.vy) > 0.05) {
        wp.vy -= 13.5 * clampedDt;
        wp.x += wp.vx * clampedDt;
        wp.y += wp.vy * clampedDt;
        wp.z += wp.vz * clampedDt;
        wp.rotX += 5 * clampedDt;
        wp.rotZ += 4 * clampedDt;

        if (wp.y <= groundY) {
          wp.y = groundY;
          if (Math.abs(wp.vy) > 1.2) {
            wp.vy = -wp.vy * 0.3;
            wp.vx *= 0.55;
            wp.vz *= 0.55;
          } else {
            wp.vy = 0;
            wp.vx = 0;
            wp.vz = 0;
          }
        }
      }

      // pickupRadius(초기 2.2m) 이내로 걸어가면 포물선을 그리며 팔/바구니로 자동 수거
      if (wp.age >= BALANCE.chop.autoCollectDelaySec && (p.carryFirewood.length + pullingCount) < firewoodCap) {
        const dPlayer = Math.hypot(wp.x - p.x, wp.z - p.z);
        if (dPlayer <= pickupRadius) {
          wp.state = 'pulling';
          wp.pullT = 0;
          wp.pullStartX = wp.x;
          wp.pullStartY = wp.y;
          wp.pullStartZ = wp.z;
          pullingCount++;
        }
      }
    }

    // 4. 열원 연소 · 비콘 보조 해빙 · SnowGrid 실시간 해빙 (과충전 반경 보너스 포함)
    const hearth = this.state.hearth;
    const stageSpec = getHearthStageSpec(hearth.stage);
    hearth.currentFuel = Math.max(0, hearth.currentFuel - getFuelBurnRate(hearth.stage) * clampedDt);

    const isWaveActive = hearth.heatWaveTimer > 0;
    if (isWaveActive) {
      hearth.heatWaveTimer = Math.max(0, hearth.heatWaveTimer - clampedDt);
    }

    const pTotal = getTotalHeatPower(hearth.stage, this.state.upgrades.heat_output, hearth.currentFuel);
    const rTotal = getTotalHeatRadius(hearth.stage, this.state.upgrades.heat_radius, isWaveActive, hearth.currentFuel);
    const waveMult = isWaveActive ? stageSpec.waveMult : 1.0;

    this.snowGrid.applyHeatMelt(
      clampedDt,
      WORLD.hearthPos.x,
      WORLD.hearthPos.z,
      pTotal,
      rTotal,
      waveMult,
      isWaveActive ? hearth.heatWaveDirAngle : null
    );

    hearth.radiusClearedRatio = this.snowGrid.getRadiusClearedRatio(WORLD.hearthPos.x, WORLD.hearthPos.z, rTotal);

    for (const beacon of hearth.beacons) {
      this.snowGrid.applyHeatMelt(
        clampedDt,
        beacon.x,
        beacon.z,
        pTotal * BALANCE.beacon.heatEfficiency,
        beacon.radius,
        1.0,
        null
      );
    }

    // 5. 노출된 돌 / 고철 / 가스통 상태 갱신
    for (const prop of this.state.entities.props) {
      if (prop.collected) continue;
      const snowD = this.snowGrid.getDepthAtWorld(prop.x, prop.z);
      prop.revealed = snowD <= prop.revealDepth;
    }

    // 6. 전체 해빙률 & 구역 해금
    const thawRatio = this.snowGrid.getThawRatio();
    this.state.world.thawRatio = thawRatio;
    let zone = 1;
    if (thawRatio >= 0.80) zone = 4;
    else if (thawRatio >= 0.48) zone = 3;
    else if (thawRatio >= 0.18) zone = 2;
    if (zone > this.state.world.unlockedZone) {
      this.state.world.unlockedZone = zone;
      this.events.push({ type: 'zone_unlocked', zone });
    }

    // 7. 크로스헤어 레이캐스트 업데이트
    this.updateTargetRaycast();
  }

  saveToStorage() {
    try {
      const payload = {
        state: this.state,
        snowDepth: Array.from(this.snowGrid.depth, (v) => Math.round(v * 1000) / 1000),
      };
      localStorage.setItem(SAVE_KEY, JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  loadFromStorage() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.state || parsed.state.version !== '0.2.0-fps') return false;

      const fresh = createInitialState();
      this.state = {
        ...fresh,
        ...parsed.state,
        resources: { ...fresh.resources, ...parsed.state.resources },
        player: { ...fresh.player, ...parsed.state.player },
        hearth: { ...fresh.hearth, ...parsed.state.hearth },
        entities: { ...fresh.entities, ...parsed.state.entities },
        world: { ...fresh.world, ...parsed.state.world },
        upgrades: { ...fresh.upgrades, ...parsed.state.upgrades },
        stats: { ...fresh.stats, ...(parsed.state.stats || {}) },
      };

      if (Array.isArray(parsed.snowDepth) && parsed.snowDepth.length === this.snowGrid.depth.length) {
        for (let i = 0; i < this.snowGrid.depth.length; i++) {
          this.snowGrid.depth[i] = Math.max(0, Number(parsed.snowDepth[i]) || 0);
        }
        this.snowGrid.anyDirty = true;
      }
      return true;
    } catch {
      return false;
    }
  }

  resetStorage() {
    try {
      localStorage.removeItem(SAVE_KEY);
    } catch {
      // ignore
    }
    this.state = createInitialState();
    this.snowGrid.reset();
    this._seedInitialWorld();
  }
}
