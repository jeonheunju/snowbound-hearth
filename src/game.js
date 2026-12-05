/**
 * SNOWBOUND HEARTH — Core Game State, Chopping, Magnet, SnowGrid Thaw & Upgrades
 * Reference: docs/04_ARCHITECTURE_AND_QA_SPEC.md, docs/02_BALANCE_AND_FORMULAS.md
 */

import {
  BALANCE,
  getSplitPieces,
  getLogMaxHp,
  getAxePower,
  isCriticalSplit,
  getFuelPerPiece,
  getResinDrop,
  getHearthStageSpec,
  getTotalHeatPower,
  getTotalHeatRadius,
  getSnowMeltRateAtDistance,
  getFuelBurnRate,
  getMagnetRadius,
  getOverdriveGainPerPiece,
  getInitialSnowDepthAt,
} from './data/balance.js?v=2';
import { UPGRADES, HEARTH_REBUILDS, getUpgradeCost } from './data/upgrades.js?v=2';
import { WORLD } from './config.js?v=2';

const SAVE_KEY = 'snowbound_hearth_save_v1';

export function createInitialState() {
  return {
    version: '0.1.0',
    elapsedSec: 0,
    // 자원 3종 (+ 강철 주괴)
    resources: {
      firewood: 0,
      resin: 0,
      scrap: 0,
      steel: 0,
    },
    // 열원 상태
    hearth: {
      stage: 1,              // 1: 모닥불 ~ 5: 증기 보일러
      currentFuel: 35,       // 시작 시 기본 불씨 보유
      overdriveGauge: 0,     // 0 ~ 100
      heatWaveTimer: 0,      // > 0 이면 폭염 발동 중
      heatWaveDirAngle: -Math.PI * 0.5,
      beacons: [],           // { id, x, z, radius }
    },
    // 현재 모탕 위 통나무 상태
    choppingBlock: {
      hasLog: true,
      respawnTimer: 0,
      logTier: 1,            // 1: 소나무 ~ 4: 거대 황금 고목
      isGoldenGiant: false,
      hp: 10,
      maxHp: 10,
      grainAngle: 0.42,      // 라디안 기준 나무결 각도
      aimAngle: 0.42,        // 현재 마우스 조준 각도
    },
    // 설산 해빙 및 구역 상태
    world: {
      unlockedZone: 1,       // 1 ~ 4
      thawRatio: 0,          // 0.0 ~ 1.0 (1.0 도달 시 산문 탈출 엔딩)
      blizzardTimer: 240,    // 다음 블리자드까지 남은 시간(초)
      blizzardActive: false,
      dozerTargetZone: 3,    // 플레이어가 지정한 불도저 작업 구역
    },
    // 업그레이드 레벨 맵
    upgrades: {
      axe_power: 0,
      split_tier: 0,
      crit_mastery: 0,
      magnet_radius: 0,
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
    // 누적 통계 및 앞마당 오브젝트 상태
    stats: {
      totalFirewoodEarned: 0,
      totalLogsSplit: 0,
      totalCrits: 0,
      stonesCollected: 0,
    },
    // Milestone 1 프로토타입 분할 모드 오버라이드 (null이면 업그레이드 레벨 사용)
    prototypeSplitOverride: null,
  };
}

/**
 * 96 x 96 SnowGrid 런타임 모델
 * 버텍스 단위 적설 깊이 및 해빙 진행률 관리
 */
export class SnowGridModel {
  constructor() {
    this.cols = WORLD.gridSegments + 1; // 96
    this.rows = WORLD.gridSegments + 1; // 96
    this.count = this.cols * this.rows; // 9,216
    this.halfSize = WORLD.fieldSize * 0.5;
    this.cellSize = WORLD.fieldSize / WORLD.gridSegments;

    this.depth = new Float32Array(this.count);
    this.initialDepth = new Float32Array(this.count);
    this.worldX = new Float32Array(this.count);
    this.worldZ = new Float32Array(this.count);
    this.dirtyIndices = [];
    this.anyDirty = true;

    this.totalInitialSnow = 0;
    this.currentSnow = 0;

    this.reset();
  }

  reset() {
    this.totalInitialSnow = 0;
    this.currentSnow = 0;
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
        this.totalInitialSnow += d0;
        this.currentSnow += d0;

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
   * 월드 좌표의 현재 적설 두께 샘플링
   */
  getDepthAtWorld(x, z) {
    const c = Math.round((x + this.halfSize) / this.cellSize);
    const r = Math.round((z + this.halfSize) / this.cellSize);
    if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) return 2.0;
    return this.depth[r * this.cols + c];
  }

  /**
   * 열원 반경 내 버텍스 부분 업데이트 (Dirty Flag 최적화)
   */
  applyHeatMelt(dt, centerX, centerZ, pTotal, rTotal, waveMult = 1.0, waveDirAngle = null) {
    this.dirtyIndices.length = 0;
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

        // 수동 조준 폭염 파동일 때 조준 방향 전방 부채꼴에 추가 집중 보너스(1.45x)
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
          this.currentSnow = Math.max(0, this.currentSnow - delta);
          meltedVolume += delta;
          this.dirtyIndices.push(idx);
        }
      }
    }

    if (this.dirtyIndices.length > 0) {
      this.anyDirty = true;
    }
    return meltedVolume;
  }

  /**
   * 국소 지점 즉시 폭파/충격파 해빙 (폭염 파동 발사 순간 등)
   */
  applyDirectionalPulse(originX, originZ, dirAngle, maxDist, strength) {
    const steps = 8;
    for (let i = 1; i <= steps; i++) {
      const dist = (maxDist * i) / steps;
      const px = originX + Math.cos(dirAngle) * dist;
      const pz = originZ + Math.sin(dirAngle) * dist;
      const coneRadius = 1.8 + i * 0.42;
      this.applyHeatMelt(1.0, px, pz, strength, coneRadius, 1.0, null);
    }
  }

  getThawRatio() {
    if (!this.playableIndices || this.playableIndices.length === 0) return 0;
    let thawedCellsSum = 0;
    for (let k = 0; k < this.playableIndices.length; k++) {
      const idx = this.playableIndices[k];
      const initD = this.initialDepth[idx];
      if (initD <= 0.001) {
        thawedCellsSum += 1;
      } else {
        thawedCellsSum += 1 - Math.min(1, this.depth[idx] / initD);
      }
    }
    return Math.min(1, Math.max(0, thawedCellsSum / this.playableIndices.length));
  }
}

/**
 * 앞마당(Zone 1) 눈 속에 묻힌 돌무더기 & 초기 고철 오브젝트 생성
 */
export function createYardProps() {
  return [
    // Stage 2 돌 화덕 개축용 돌무더기 3개 (모닥불 초기 반경 ~ 약간 확장 반경 내 위치)
    { id: 'stone_1', kind: 'stone', x: -3.25, z: 1.55, amount: 1, collected: false, revealDepth: 0.25 },
    { id: 'stone_2', kind: 'stone', x: -0.65, z: -1.85, amount: 1, collected: false, revealDepth: 0.25 },
    { id: 'stone_3', kind: 'stone', x: 1.15, z: -0.95, amount: 1, collected: false, revealDepth: 0.25 },
    // 앞마당 초기 고철 잔해 (눈 녹으면 클릭/자석 수거 가능 -> 도끼·분할 업그레이드용)
    { id: 'scrap_1', kind: 'scrap', x: -3.9, z: -0.8, amount: 18, collected: false, revealDepth: 0.22 },
    { id: 'scrap_2', kind: 'scrap', x: 0.4, z: -3.6, amount: 22, collected: false, revealDepth: 0.22 },
    { id: 'scrap_3', kind: 'scrap', x: -2.4, z: -4.8, amount: 25, collected: false, revealDepth: 0.22 },
    { id: 'scrap_4', kind: 'scrap', x: 3.8, z: -2.2, amount: 24, collected: false, revealDepth: 0.22 },
  ];
}

export class GameController {
  constructor() {
    this.state = createInitialState();
    this.snowGrid = new SnowGridModel();
    this.yardProps = createYardProps();
    this.woodPieces = []; // 바닥에 흩어진 장작 조각 런타임 리스트
    this.nextPieceId = 1;
    this.events = [];     // 렌더러/오디오/UI 전달용 프레임 이벤트 큐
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

  setAimAngle(angleRad) {
    // 직선 대칭이 아닌 원주 각도로 저장하되 렌더링/판정에서 사용
    this.state.choppingBlock.aimAngle = angleRad;
  }

  /**
   * 새 통나무를 모탕 위에 스폰
   */
  spawnNextLog(forceGolden = false) {
    const zone = this.state.world.unlockedZone;
    const isGolden = forceGolden || (this.state.stats.totalLogsSplit > 0 && this.state.stats.totalLogsSplit % 14 === 0);

    let tier = 1;
    if (isGolden) {
      tier = Math.min(4, zone + 1);
    } else if (zone >= 3) {
      tier = Math.random() < 0.45 ? 3 : 2;
    } else if (zone >= 2) {
      tier = Math.random() < 0.4 ? 2 : 1;
    }

    const maxHp = getLogMaxHp(tier);
    const grainAngle = (Math.random() * Math.PI) - Math.PI * 0.5;

    this.state.choppingBlock.hasLog = true;
    this.state.choppingBlock.respawnTimer = 0;
    this.state.choppingBlock.logTier = tier;
    this.state.choppingBlock.isGoldenGiant = isGolden;
    this.state.choppingBlock.hp = maxHp;
    this.state.choppingBlock.maxHp = maxHp;
    this.state.choppingBlock.grainAngle = grainAngle;

    this.events.push({ type: 'log_spawned', tier, isGolden, grainAngle });
  }

  /**
   * 플레이어가 모탕 위 통나무를 클릭/드래그하여 타격
   */
  strikeLog(aimAngle = this.state.choppingBlock.aimAngle) {
    const block = this.state.choppingBlock;
    if (!block.hasLog) return null;

    block.aimAngle = aimAngle;
    const steelTier = this.state.hearth.stage >= 4 ? 1 : 0;
    const damage = getAxePower(this.state.upgrades.axe_power, steelTier);
    const isCrit = isCriticalSplit(aimAngle, block.grainAngle, this.state.upgrades.crit_mastery);

    // 결 정밀 조준 시 타격 데미지도 1.5배 보너스
    const effectiveDamage = isCrit ? damage * 1.5 : damage;
    block.hp = Math.max(0, block.hp - effectiveDamage);

    if (block.hp > 0) {
      this.events.push({
        type: 'log_hit',
        aimAngle,
        isCrit,
        hpRatio: block.hp / block.maxHp,
      });
      return { split: false, isCrit };
    }

    // 통나무 분할 성공!
    const splitLevel = this.getActiveSplitLevel();
    const pieceCount = getSplitPieces(splitLevel);
    const fuelPerPiece = getFuelPerPiece(block.logTier, isCrit, this.state.upgrades.crit_mastery);
    const resinDrop = getResinDrop(
      block.logTier,
      isCrit,
      block.isGoldenGiant,
      this.state.world.unlockedZone
    );

    if (resinDrop > 0) {
      this.state.resources.resin += resinDrop;
    }

    this.state.stats.totalLogsSplit += 1;
    if (isCrit) {
      this.state.stats.totalCrits += 1;
    }

    // 분할된 부채꼴(Wedge) 조각들을 물리 공간에 생성
    const stepAngle = (Math.PI * 2) / pieceCount;
    for (let i = 0; i < pieceCount; i++) {
      if (this.woodPieces.length >= WORLD.pools.maxWoodPieces) {
        // 풀이 가득 찼을 경우 가장 오래된 조각을 즉시 열원에 자동 흡수
        const oldest = this.woodPieces.shift();
        if (oldest) this._absorbWoodPiece(oldest);
      }

      const midAngle = aimAngle + stepAngle * (i + 0.5);
      const radialSpeed = (2.35 + Math.random() * 1.45) * (isCrit ? 1.25 : 1.0);
      this.woodPieces.push({
        id: this.nextPieceId++,
        pieceCount,
        sliceIndex: i,
        cutBaseAngle: aimAngle,
        midAngle,
        isCrit,
        isGolden: block.isGoldenGiant,
        tier: block.logTier,
        fuelValue: fuelPerPiece,
        x: WORLD.blockPos.x + Math.cos(midAngle) * 0.16,
        y: 0.92,
        z: WORLD.blockPos.z + Math.sin(midAngle) * 0.16,
        vx: Math.cos(midAngle) * radialSpeed,
        vy: 2.8 + Math.random() * 1.4,
        vz: Math.sin(midAngle) * radialSpeed,
        rotX: 0,
        rotY: aimAngle,
        rotZ: 0,
        vRotX: (Math.random() - 0.5) * 9,
        vRotY: (Math.random() - 0.5) * 6,
        vRotZ: (Math.random() - 0.5) * 9,
        age: 0,
        magnetized: false,
        grounded: false,
      });
    }

    block.hasLog = false;
    block.respawnTimer = BALANCE.chop.spawnDelaySec;

    this.events.push({
      type: 'log_split',
      pieceCount,
      aimAngle,
      isCrit,
      isGolden: block.isGoldenGiant,
      resinDrop,
      tier: block.logTier,
    });

    return { split: true, pieceCount, isCrit, resinDrop };
  }

  _absorbWoodPiece(piece) {
    const spec = getHearthStageSpec(this.state.hearth.stage);
    // 확정 사양 A4: 열원 연료 충전과 장작 재화 적립이 동시에 이루어짐
    const firewoodGain = piece.isGolden ? 3 : 1;
    this.state.resources.firewood += firewoodGain;
    this.state.stats.totalFirewoodEarned += firewoodGain;

    this.state.hearth.currentFuel = Math.min(
      spec.maxFuel,
      this.state.hearth.currentFuel + piece.fuelValue
    );

    // Stage 2 이상(또는 충전 게이지 자체 누적) 폭염 게이지 상승
    if (this.state.hearth.stage >= 2 && this.state.hearth.heatWaveTimer <= 0) {
      const gain = getOverdriveGainPerPiece(piece.isCrit, this.state.upgrades.overdrive_charge);
      this.state.hearth.overdriveGauge = Math.min(100, this.state.hearth.overdriveGauge + gain);
    }

    this.events.push({
      type: 'piece_stoked',
      isCrit: piece.isCrit,
      firewoodGain,
      fuelAdded: piece.fuelValue,
    });
  }

  /**
   * 앞마당 해빙 오브젝트(돌무더기, 초기 고철) 수집
   */
  collectYardProp(propId) {
    const prop = this.yardProps.find((p) => p.id === propId);
    if (!prop || prop.collected) return false;

    const snowDepth = this.snowGrid.getDepthAtWorld(prop.x, prop.z);
    if (snowDepth > prop.revealDepth) return false;

    prop.collected = true;
    if (prop.kind === 'stone') {
      this.state.stats.stonesCollected += prop.amount;
    } else if (prop.kind === 'scrap') {
      this.state.resources.scrap += prop.amount;
    }

    this.events.push({
      type: 'prop_collected',
      kind: prop.kind,
      amount: prop.amount,
      x: prop.x,
      z: prop.z,
    });
    return true;
  }

  /**
   * 폭염 파동(Heat Wave) 수동 조준 발사 ([SPACE] 또는 게이지 클릭)
   */
  triggerHeatWave(targetWorldX = 0, targetWorldZ = -8) {
    const hearth = this.state.hearth;
    if (hearth.stage < 2 || hearth.overdriveGauge < 100 || hearth.heatWaveTimer > 0) {
      return false;
    }

    const spec = getHearthStageSpec(hearth.stage);
    const dirAngle = Math.atan2(targetWorldZ - WORLD.hearthPos.z, targetWorldX - WORLD.hearthPos.x);

    hearth.overdriveGauge = 0;
    hearth.heatWaveTimer = spec.waveDuration;
    hearth.heatWaveDirAngle = dirAngle;

    // 발사 순간 조준 방향으로 즉각 열기 충격파 해빙 펄스 적용
    const pTotal = getTotalHeatPower(hearth.stage, this.state.upgrades.heat_output, hearth.currentFuel);
    const rTotal = getTotalHeatRadius(hearth.stage, this.state.upgrades.heat_radius, true);
    this.snowGrid.applyDirectionalPulse(WORLD.hearthPos.x, WORLD.hearthPos.z, dirAngle, rTotal * 1.15, pTotal * 4.2);

    this.events.push({
      type: 'heat_wave_triggered',
      dirAngle,
      radius: rTotal * 1.15,
    });
    return true;
  }

  /**
   * 열원 단계 개축 가능 여부 확인 및 실행
   */
  canRebuildHearth() {
    const nextStage = this.state.hearth.stage + 1;
    const def = HEARTH_REBUILDS[nextStage];
    if (!def) return { can: false, reason: '최종 단계 달성', def: null };

    if (def.requiresTotalFirewood && this.state.stats.totalFirewoodEarned < def.requiresTotalFirewood) {
      return { can: false, reason: `누적 장작 ${this.state.stats.totalFirewoodEarned}/${def.requiresTotalFirewood}`, def };
    }
    if (def.requiresStones && this.state.stats.stonesCollected < def.requiresStones) {
      return { can: false, reason: `주변 돌 수집 ${this.state.stats.stonesCollected}/${def.requiresStones}`, def };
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

  /**
   * 3탭 업그레이드 구매
   */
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
    // 프로토타입 수동 분할 오버라이드가 켜져 있었다면 실제 분할 업그레이드 구매 시 해제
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
   * 매 프레임 시뮬레이션 틱 업데이트
   */
  update(dt, pointerWorldPos = null) {
    const clampedDt = Math.min(0.1, Math.max(0, dt));
    if (clampedDt <= 0) return;

    this.state.elapsedSec += clampedDt;

    // 1. 통나무 자동 리스폰 타이머
    const block = this.state.choppingBlock;
    if (!block.hasLog) {
      block.respawnTimer -= clampedDt;
      if (block.respawnTimer <= 0) {
        this.spawnNextLog(false);
      }
    }

    // 2. 바닥 장작 조각 물리 이동 & 커서 자석 흡입 -> 열원 아가리 투입
    const magnetRadius = getMagnetRadius(this.state.upgrades.magnet_radius);
    const hearthX = WORLD.hearthPos.x;
    const hearthY = 0.55;
    const hearthZ = WORLD.hearthPos.z;

    for (let i = this.woodPieces.length - 1; i >= 0; i--) {
      const p = this.woodPieces[i];
      p.age += clampedDt;

      // 낙하 후 최소 0.16초가 지나면 커서 자석 오라 감지
      if (!p.magnetized && pointerWorldPos && p.age > 0.16) {
        const dCursor = Math.hypot(p.x - pointerWorldPos.x, p.z - pointerWorldPos.z);
        if (dCursor <= magnetRadius) {
          p.magnetized = true;
        }
      }

      // 레일 수레(auto_cart)가 있으면 일정 시간 지난 조각 자동 자석화
      if (!p.magnetized && this.state.upgrades.auto_cart > 0) {
        const autoDelay = Math.max(0.45, 2.6 - this.state.upgrades.auto_cart * 0.18);
        if (p.age >= autoDelay) {
          p.magnetized = true;
        }
      }

      if (p.magnetized) {
        // 커서 주변을 살짝 스쳐 곡선 궤적으로 열원 중심으로 빨려 들어감
        const toHearthX = hearthX - p.x;
        const toHearthY = hearthY - p.y;
        const toHearthZ = hearthZ - p.z;
        const distHearth = Math.hypot(toHearthX, toHearthY, toHearthZ);

        if (distHearth < 0.55) {
          this._absorbWoodPiece(p);
          this.woodPieces.splice(i, 1);
          continue;
        }

        const speed = BALANCE.magnet.pullSpeed * (1 + Math.min(1.2, p.age * 0.35));
        const inv = 1 / Math.max(0.001, distHearth);
        // 곡선 회전 스월(Swirl) 성분 추가
        const swirlX = -toHearthZ * inv * 2.6;
        const swirlZ = toHearthX * inv * 2.6;

        p.x += (toHearthX * inv * speed + swirlX) * clampedDt;
        p.y += (toHearthY * inv * speed + Math.sin(p.age * 14) * 1.1) * clampedDt;
        p.z += (toHearthZ * inv * speed + swirlZ) * clampedDt;
        p.rotX += 9 * clampedDt;
        p.rotY += 11 * clampedDt;
      } else {
        // 중력 및 지면 바운스 물리
        if (!p.grounded) {
          p.vy -= 13.5 * clampedDt;
          p.x += p.vx * clampedDt;
          p.y += p.vy * clampedDt;
          p.z += p.vz * clampedDt;
          p.rotX += p.vRotX * clampedDt;
          p.rotY += p.vRotY * clampedDt;
          p.rotZ += p.vRotZ * clampedDt;

          const floorY = 0.14;
          if (p.y <= floorY) {
            p.y = floorY;
            if (Math.abs(p.vy) > 1.3) {
              p.vy = -p.vy * 0.32;
              p.vx *= 0.55;
              p.vz *= 0.55;
            } else {
              p.vy = 0;
              p.vx = 0;
              p.vz = 0;
              p.grounded = true;
            }
          }
        }
      }
    }

    // 3. 열원 연소 & 폭염 타이머 & 실시간 SnowGrid 해빙
    const hearth = this.state.hearth;
    const stageSpec = getHearthStageSpec(hearth.stage);

    const burnRate = getFuelBurnRate(hearth.stage);
    hearth.currentFuel = Math.max(0, hearth.currentFuel - burnRate * clampedDt);

    const isWaveActive = hearth.heatWaveTimer > 0;
    if (isWaveActive) {
      hearth.heatWaveTimer = Math.max(0, hearth.heatWaveTimer - clampedDt);
    }

    const pTotal = getTotalHeatPower(hearth.stage, this.state.upgrades.heat_output, hearth.currentFuel);
    const rTotal = getTotalHeatRadius(hearth.stage, this.state.upgrades.heat_radius, isWaveActive);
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

    // 해빙된 돌/고철 오브젝트 위로 커서가 지나가면 자동 수집 편의 지원
    if (pointerWorldPos) {
      for (const prop of this.yardProps) {
        if (prop.collected) continue;
        const d = Math.hypot(prop.x - pointerWorldPos.x, prop.z - pointerWorldPos.z);
        if (d <= magnetRadius * 0.72) {
          this.collectYardProp(prop.id);
        }
      }
    }

    // 4. 전체 해빙률 및 해금 구역 갱신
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
  }

  saveToStorage() {
    try {
      const payload = {
        state: this.state,
        yardProps: this.yardProps.map((p) => ({ id: p.id, collected: p.collected })),
        snowDepth: Array.from(this.snowGrid.depth.map((v) => Math.round(v * 1000) / 1000)),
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
      if (!parsed || !parsed.state) return false;

      const fresh = createInitialState();
      this.state = {
        ...fresh,
        ...parsed.state,
        resources: { ...fresh.resources, ...parsed.state.resources },
        hearth: { ...fresh.hearth, ...parsed.state.hearth },
        choppingBlock: { ...fresh.choppingBlock, ...parsed.state.choppingBlock },
        world: { ...fresh.world, ...parsed.state.world },
        upgrades: { ...fresh.upgrades, ...parsed.state.upgrades },
        stats: { ...fresh.stats, ...(parsed.state.stats || {}) },
      };

      if (Array.isArray(parsed.yardProps)) {
        for (const savedProp of parsed.yardProps) {
          const target = this.yardProps.find((p) => p.id === savedProp.id);
          if (target) target.collected = Boolean(savedProp.collected);
        }
      }

      if (Array.isArray(parsed.snowDepth) && parsed.snowDepth.length === this.snowGrid.depth.length) {
        let sum = 0;
        for (let i = 0; i < this.snowGrid.depth.length; i++) {
          const val = Math.max(0, Number(parsed.snowDepth[i]) || 0);
          this.snowGrid.depth[i] = val;
          sum += val;
        }
        this.snowGrid.currentSnow = sum;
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
    this.yardProps = createYardProps();
    this.woodPieces.length = 0;
  }
}
