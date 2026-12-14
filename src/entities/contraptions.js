/**
 * SNOWBOUND HEARTH — Phase 2 Physics Contraptions (4 Types: Simulation Manager + Procedural 3D Views)
 *
 * 1. 분열 게이트 (split_gate)       [키 1]: 3.2m 열선 아치, 부채꼴 분열(±18°~±32°), radius*0.72, speed*1.15, hitCount+1, gen+1
 * 2. 점프 램프 (launch_ramp)        [키 2]: 30° 가열 철제 도약대, 포물선 AIRBORNE 발사 -> 착탄 시 운석 크레이터 해빙 + 65% 속도 유지 구름
 * 3. 재점화 화로 (collector_hearth) [키 3]: 7~14m 느린 구슬(<3.5m/s) 흡입 -> 0.8초 재가열(heat=max, r>=기준 체급*1.5) -> 배출구 고속 재발사
 * 4. 자동 사출기 (dispenser)        [키 4]: dispenseInterval마다 지정 방향 자동 사출 (활성 수 < maxActiveBalls 엄격 준수)
 */

import {
  BALANCE,
  CONTRAPTION_ORDER,
  R_MIN,
  getContraptionDef,
  getContraptionBuildCost,
  getContraptionRefund,
  getSplitGateMinRadius,
  getSplitGateMaxGen,
  getSplitGateCount,
  getSplitGateFanAnglesRad,
  getSplitGateChildProps,
  getRampLaunchHorizSpeed,
  getRampLaunchVy,
  getCollectorRadius,
  getCollectorMinRadius,
  getCollectorRelaunchSpeed,
  getDispenserIntervalSec,
  getDispenserSpawnRadius,
  getDispenserLaunchSpeed,
  getSnowballMaxActive,
  getSnowballMaxHeat,
  getMaxBallRadius,
  isContraptionUnlocked,
  getMaxDispenserCount,
  getInitialSnowDepthAt,
  getTerrainSurfaceOffset,
  clampEmissiveIntensity,
  clampLightPool,
} from '../data/balance.js?v=76';
import { PALETTE, PLAYER, WORLD, getGroundElevation } from '../config.js?v=76';
import { findBlockingLandmark, isOnOutpostFloor } from '../data/worldColliders.js?v=76';
import { SNOWBALL_STATES } from './snowball.js?v=76';
import {
  getSteampunkMaterials,
  buildPressureGauge,
  buildSnowDriftCap,
} from '../art/steampunkMaterials.js?v=76';

/** 재점화 화로 바닥 흡입 링 스케일 배율 (Lv 1: 7m -> 1.0×, Lv 5: 14m -> 2.0×) */
export function getCollectorRingScale(unlockCollectorLevel = 1) {
  const baseR = BALANCE.contraptions.collector_hearth.baseCollectRadiusM;
  const targetR = getCollectorRadius(Math.max(1, unlockCollectorLevel || 1));
  return targetR / Math.max(0.01, baseR);
}

/**
 * 코스 장치 4종 시뮬레이션 관리자 (Node.js Headless QA / 브라우저 공용)
 */
export class ContraptionManager {
  constructor(snowGrid = null) {
    this.snowGrid = snowGrid;
    this.items = [];
    this.nextId = 1;
  }

  /** 장치 배치/안착용 표면 높이 (눈 표면 위 안착, 해빙 음각 하한 보장) */
  _getPlacementSurfaceY(x, z, sim = null) {
    const gy = getGroundElevation(x, z);
    const minY = gy - BALANCE.snowVisual.carveDipMaxM;
    if (sim && typeof sim.getSnowSurfaceY === 'function') {
      return Math.max(minY, sim.getSnowSurfaceY(x, z));
    }
    if (this.snowGrid) {
      const d = Math.max(0, this.snowGrid.getDepthAtWorld(x, z));
      const initD = getInitialSnowDepthAt(x, z);
      return Math.max(minY, gy + getTerrainSurfaceOffset(d, initD).lift);
    }
    return gy;
  }

  clear() {
    this.items.length = 0;
    this.nextId = 1;
  }

  getById(id) {
    if (!id) return null;
    for (let i = 0; i < this.items.length; i++) {
      if (this.items[i].id === id) return this.items[i];
    }
    return null;
  }

  countByType(type) {
    let n = 0;
    for (let i = 0; i < this.items.length; i++) {
      if (this.items[i].type === type) n++;
    }
    return n;
  }

  getBuildCost(type) {
    return getContraptionBuildCost(type, this.countByType(type));
  }

  /** 설치 가능 여부 검사 (해금 여부, 사출기 한도, 경계, 중앙 화로 겹침, 기존 장치 겹침, 총 상한, 비용) */
  validatePlacement(type, x, z, steamPower = Infinity, upgrades = null) {
    const def = getContraptionDef(type);
    if (!def) return { valid: false, reason: 'invalid_type', cost: Infinity };

    const cost = this.getBuildCost(type);
    if (upgrades && !isContraptionUnlocked(type, upgrades)) {
      return { valid: false, reason: 'locked', cost };
    }
    if (upgrades && type === 'dispenser') {
      const cap = getMaxDispenserCount(upgrades.unlockDispenser || 0);
      if (this.countByType('dispenser') >= cap) {
        return { valid: false, reason: 'dispenser_cap', cost };
      }
    }
    if (this.items.length >= BALANCE.contraptions.maxTotalPlaced) {
      return { valid: false, reason: 'limit_reached', cost };
    }

    const limit = PLAYER.worldBound - def.footprintRadiusM - 1.0;
    if (Math.abs(x) > limit || Math.abs(z) > limit) {
      return { valid: false, reason: 'out_of_bounds', cost };
    }

    // 중앙 화로 안전 거리 확보
    const minHearthDist = BALANCE.hearth.colliderRadiusM + def.footprintRadiusM + 0.85;
    if (Math.hypot(x - WORLD.hearthPos.x, z - WORLD.hearthPos.z) < minHearthDist) {
      return { valid: false, reason: 'blocked_hearth', cost };
    }

    // 거점 바닥 · 랜드마크 건물/기둥/빙벽 · 근거리 바위 겹침 차단
    if (isOnOutpostFloor(x, z, def.footprintRadiusM * 0.5) || findBlockingLandmark(x, z, def.footprintRadiusM * 0.85)) {
      return { valid: false, reason: 'blocked_landmark', cost };
    }

    // 기존 배치 장치와 겹침 방지
    for (let i = 0; i < this.items.length; i++) {
      const other = this.items[i];
      const oDef = getContraptionDef(other.type);
      const minDist = def.footprintRadiusM + (oDef ? oDef.footprintRadiusM : 1.6) - 0.35;
      if (Math.hypot(x - other.x, z - other.z) < minDist) {
        return { valid: false, reason: 'blocked_contraption', cost };
      }
    }

    if (steamPower + 1e-6 < cost) {
      return { valid: false, reason: 'insufficient_steam', cost };
    }

    return { valid: true, reason: 'ok', cost };
  }

  /** 장치 배치 (비용 차감은 호출자 GameSimulation에서 수행하거나 forceFree로 QA 배치 가능) */
  place(type, x, z, yaw, paidCost, extra = {}) {
    const def = getContraptionDef(type);
    if (!def) return null;
    const id = extra.id ?? this.nextId++;
    if (id >= this.nextId) this.nextId = id + 1;
    const y = Number.isFinite(extra.y) ? extra.y : this._getPlacementSurfaceY(x, z, extra.sim || null);

    const item = {
      id,
      type,
      x,
      y,
      z,
      yaw,
      paidCost: Math.max(0, Math.round(paidCost)),
      timer: type === 'dispenser' ? (extra.timer ?? BALANCE.contraptions.dispenser.initialDelaySec) : 0,
      flashTimer: 0,
      recoilTimer: 0,
      reheatingCount: 0,
      totalTriggers: 0,
    };
    this.items.push(item);
    return item;
  }

  /** 장치 철거 및 100% 환급액 계산 */
  remove(id) {
    const idx = this.items.findIndex((c) => c.id === id);
    if (idx < 0) return null;
    const [removed] = this.items.splice(idx, 1);
    const refund = getContraptionRefund(removed.paidCost);
    return { item: removed, refund };
  }

  /** 시선 레이캐스트/근접 탐색으로 조준 중인 장치 찾기 ([X] 철거 대상) */
  findTargeted(ox, oy, oz, dx, dy, dz, maxRange = BALANCE.contraptions.demolishRangeM) {
    let best = null;
    let bestScore = Infinity;

    for (let i = 0; i < this.items.length; i++) {
      const c = this.items[i];
      const def = getContraptionDef(c.type);
      const r = (def ? def.footprintRadiusM : 1.6) + 0.35;
      const cy = c.y + 1.0;

      const rx = c.x - ox;
      const ry = cy - oy;
      const rz = c.z - oz;
      const dist = Math.hypot(rx, ry, rz);
      if (dist > maxRange + r) continue;

      const proj = rx * dx + ry * dy + rz * dz;
      if (proj < 0.2 || proj > maxRange) continue;

      const px = ox + dx * proj - c.x;
      const py = oy + dy * proj - cy;
      const pz = oz + dz * proj - c.z;
      const perpDist = Math.hypot(px, py, pz);
      if (perpDist > r) continue;

      const score = proj + perpDist * 1.4;
      if (score < bestScore) {
        bestScore = score;
        best = { item: c, dist: proj };
      }
    }
    return best;
  }

  /** 매 프레임 모든 코스 장치 작동 & 눈덩이 상호작용 갱신 */
  update(dt, sim) {
    const pool = sim.snowballPool;
    const up = sim.state.upgrades;
    const maxActive = getSnowballMaxActive(up.maxActiveBalls || 0);
    const maxHeat = getSnowballMaxHeat(up.coreHeat || 0);
    const maxRadius = getMaxBallRadius(up.maxBallSize || 0);
    const splitLvl = Math.max(1, up.unlockSplitGate || 0);
    const rampLvl = Math.max(1, up.unlockLaunchRamp || 0);
    const collectorLvl = Math.max(1, up.unlockCollector || 0);
    const dispenserLvl = Math.max(1, up.unlockDispenser || 0);

    // 재점화 중인 구슬 카운트 초기화 + 장치 아래 눈이 녹을 때 부드럽게 표면으로 내려앉도록 보간
    const settleAlpha = Math.min(1, dt * 8);
    for (let i = 0; i < this.items.length; i++) {
      const c = this.items[i];
      c.reheatingCount = 0;
      if (c.flashTimer > 0) c.flashTimer = Math.max(0, c.flashTimer - dt);
      if (c.recoilTimer > 0) c.recoilTimer = Math.max(0, c.recoilTimer - dt);
      const targetY = this._getPlacementSurfaceY(c.x, c.z, sim);
      c.y += (targetY - c.y) * settleAlpha;
    }

    // 1) 재점화 회수 화로 내부에서 0.8초 재가열 중인 구슬 처리
    const activeBalls = pool.activeList;
    for (let i = activeBalls.length - 1; i >= 0; i--) {
      const ball = activeBalls[i];
      if (!ball.active || ball.state !== SNOWBALL_STATES.REHEATING) continue;

      const collector = this.getById(ball.collectorId);
      if (!collector) {
        // 화로가 철거되었으면 즉시 안전하게 지면으로 방출
        ball.state = SNOWBALL_STATES.FREE_ROLLING;
        ball.collectorId = null;
        ball.reheatTimer = 0;
        ball.position.y = sim.getSnowSurfaceY(ball.position.x, ball.position.z) + ball.radius * 0.88;
        continue;
      }

      collector.reheatingCount += 1;
      const cDef = BALANCE.contraptions.collector_hearth;
      ball.reheatTimer -= dt;
      ball.heat = Math.min(maxHeat, ball.heat + (maxHeat / Math.max(0.1, cDef.reheatDurationSec)) * dt);
      ball.position.set(collector.x, collector.y + 0.72, collector.z);
      ball.velocity.set(0, 0, 0);

      if (ball.reheatTimer <= 0) {
        // 재가열 완료: heat = maxHeat, radius = Math.max(radius, 기준 체급 * 1.5), 배출구 방향 고속 재발사
        const fwdX = Math.sin(collector.yaw);
        const fwdZ = Math.cos(collector.yaw);
        const relaunchSpeed = getCollectorRelaunchSpeed(collectorLvl);

        ball.maxHeat = maxHeat;
        ball.heat = maxHeat;
        ball.radius = Math.min(maxRadius, Math.max(ball.radius, getCollectorMinRadius()));
        ball.generation = 0; // 재점화로 코어 재단조 -> 영구 순환 코스 연계 가능
        ball.age = 0;
        ball.idleSec = 0;
        ball.collectorId = null;
        ball.reheatTimer = 0;
        ball.collectorCooldown = cDef.relaunchImmunitySec;
        ball.gateCooldown = 0;
        ball.rampCooldown = 0;
        ball.fromCourse = true;
        ball.launchedByHammer = true;

        const ex = collector.x + fwdX * cDef.relaunchOutletDistM;
        const ez = collector.z + fwdZ * cDef.relaunchOutletDistM;
        const ey = sim.getSnowSurfaceY(ex, ez) + ball.radius * 0.88;
        ball.position.set(ex, ey, ez);
        ball.velocity.set(fwdX * relaunchSpeed, 0, fwdZ * relaunchSpeed);
        ball.state = SNOWBALL_STATES.FREE_ROLLING;

        collector.flashTimer = 0.42;
        collector.totalTriggers += 1;
        sim.state.stats.totalContraptionTriggers = (sim.state.stats.totalContraptionTriggers || 0) + 1;
        sim.events.push({
          type: 'contraption_relaunch',
          contraptionId: collector.id,
          ballId: ball.id,
          x: ex,
          y: ey,
          z: ez,
          vx: ball.velocity.x,
          vz: ball.velocity.z,
          radius: ball.radius,
          speed: relaunchSpeed,
        });
      }
    }

    // 2) 각 코스 장치별 트리거 & 작동
    for (let ci = 0; ci < this.items.length; ci++) {
      const c = this.items[ci];
      const fwdX = Math.sin(c.yaw);
      const fwdZ = Math.cos(c.yaw);
      const latX = Math.cos(c.yaw);
      const latZ = -Math.sin(c.yaw);

      if (c.type === 'dispenser') {
        // (4) 자동 눈덩이 사출기
        const dDef = BALANCE.contraptions.dispenser;
        const interval = getDispenserIntervalSec(dispenserLvl);
        c.timer -= dt;
        if (c.timer <= 0) {
          if (pool.getActiveCount() < maxActive) {
            const r = Math.min(maxRadius, getDispenserSpawnRadius(dispenserLvl));
            const spd = getDispenserLaunchSpeed(dispenserLvl);
            const sx = c.x + fwdX * dDef.outletDistM;
            const sz = c.z + fwdZ * dDef.outletDistM;
            const sy = sim.getSnowSurfaceY(sx, sz) + r * 0.88;
            const spawned = pool.acquire(
              {
                x: sx,
                y: sy,
                z: sz,
                vx: fwdX * spd,
                vy: 0,
                vz: fwdZ * spd,
                radius: r,
                heat: maxHeat * dDef.spawnHeatRatio,
                maxHeat,
                hitCount: 0,
                generation: 0,
                state: SNOWBALL_STATES.FREE_ROLLING,
                launchedByHammer: true,
                fromCourse: true,
              },
              up.maxActiveBalls || 0
            );
            if (spawned) {
              c.timer = interval;
              c.flashTimer = 0.35;
              c.recoilTimer = 0.25;
              c.totalTriggers += 1;
              sim.state.stats.totalContraptionTriggers = (sim.state.stats.totalContraptionTriggers || 0) + 1;
              sim.events.push({
                type: 'contraption_dispense',
                contraptionId: c.id,
                ballId: spawned.id,
                x: sx,
                y: sy,
                z: sz,
                radius: r,
              });
            } else {
              c.timer = 0.25;
            }
          } else {
            // 활성 구체가 maxActiveBalls 이상이면 성능 폭주 방지를 위해 대기
            c.timer = 0.25;
          }
        }
        continue;
      }

      if (c.type === 'split_gate') {
        // (1) 분열 게이트
        const gDef = BALANCE.contraptions.split_gate;
        const minR = getSplitGateMinRadius();
        const maxGen = getSplitGateMaxGen(splitLvl);
        const snapshotLen = pool.activeList.length;

        for (let bi = 0; bi < snapshotLen; bi++) {
          const ball = pool.activeList[bi];
          if (!ball || !ball.active) continue;
          if (ball.state !== SNOWBALL_STATES.FREE_ROLLING && ball.state !== SNOWBALL_STATES.AIRBORNE) continue;
          if (ball.gateCooldown > 0) continue;
          if (ball.radius < minR || ball.generation >= maxGen) continue;

          const hSpd = Math.hypot(ball.velocity.x, ball.velocity.z);
          if (hSpd < gDef.minEntrySpeed) continue;

          const rx = ball.position.x - c.x;
          const rz = ball.position.z - c.z;
          const localFwd = rx * fwdX + rz * fwdZ;
          const localLat = rx * latX + rz * latZ;
          const localY = ball.position.y - c.y;

          // 고속 이동 터널링 방지를 위해 속도 기반 통과 두께 보정 + 눈 표면 추종 여유 높이 검사
          const halfDepth = Math.max(gDef.triggerHalfDepthM, hSpd * dt * 1.15);
          if (Math.abs(localFwd) > halfDepth) continue;
          if (Math.abs(localLat) > gDef.passWidthM * 0.5) continue;
          if (localY < -0.65 || localY > Math.max(gDef.archHeightM, ball.radius * 1.15 + 0.85)) continue;

          const isOver = ball.isOvercharged();
          const splitCount = getSplitGateCount(splitLvl, isOver);
          const angles = getSplitGateFanAnglesRad(splitCount);
          const props = getSplitGateChildProps(ball.radius, hSpd, ball.hitCount, ball.generation);
          const baseYaw = Math.atan2(ball.velocity.x, ball.velocity.z);
          const travelSign = Math.cos(baseYaw) * fwdZ + Math.sin(baseYaw) * fwdX >= 0 ? 1 : -1;
          const exitOffset = gDef.triggerHalfDepthM + 0.18;
          const originX = c.x + fwdX * (exitOffset * travelSign) + latX * Math.max(-0.9, Math.min(0.9, localLat * 0.5));
          const originZ = c.z + fwdZ * (exitOffset * travelSign) + latZ * Math.max(-0.9, Math.min(0.9, localLat * 0.5));
          const originY = ball.state === SNOWBALL_STATES.AIRBORNE
            ? ball.position.y
            : sim.getSnowSurfaceY(originX, originZ) + props.radius * 0.88;
          const parentHeat = ball.heat;
          const parentVy = ball.state === SNOWBALL_STATES.AIRBORNE ? ball.velocity.y : 0;
          const parentState = ball.state;
          const parentOver = ball.overchargeTimer;

          // 자식 #0: 부모 슬롯을 제자리 재활용 (풀 누수 없음)
          let spawnedTotal = 1;
          const a0 = baseYaw + angles[0];
          const latSpread0 = -0.35 * (splitCount > 2 ? 1 : 0.7);
          ball.position.set(originX + latX * latSpread0, originY, originZ + latZ * latSpread0);
          ball.velocity.set(Math.sin(a0) * props.speed, parentVy, Math.cos(a0) * props.speed);
          ball.radius = props.radius;
          ball.heat = parentHeat;
          ball.hitCount = props.hitCount;
          ball.generation = props.generation;
          ball.gateCooldown = gDef.cooldownSec;
          ball.age = 0;
          ball.idleSec = 0;
          ball.overchargeTimer = parentOver;
          ball.fromCourse = true;
          ball.launchedByHammer = true;

          // 자식 #1..(splitCount-1): 활성 한도(maxActive) 이내에서만 풀 획득하여 무한 증식 원천 차단
          for (let k = 1; k < splitCount; k++) {
            if (pool.getActiveCount() >= maxActive) break;
            const ak = baseYaw + angles[k];
            const spreadT = splitCount > 1 ? (k / (splitCount - 1)) * 2 - 1 : 0;
            const cx = originX + latX * (spreadT * 0.42);
            const cz = originZ + latZ * (spreadT * 0.42);
            const cy = parentState === SNOWBALL_STATES.AIRBORNE
              ? originY
              : sim.getSnowSurfaceY(cx, cz) + props.radius * 0.88;

            const child = pool.acquire(
              {
                x: cx,
                y: cy,
                z: cz,
                vx: Math.sin(ak) * props.speed,
                vy: parentVy,
                vz: Math.cos(ak) * props.speed,
                radius: props.radius,
                heat: parentHeat,
                maxHeat,
                hitCount: props.hitCount,
                generation: props.generation,
                state: parentState,
                launchedByHammer: true,
                overchargeTimer: parentOver,
                gateCooldown: gDef.cooldownSec,
                fromCourse: true,
              },
              up.maxActiveBalls || 0
            );
            if (child) spawnedTotal++;
          }

          c.flashTimer = 0.45;
          c.totalTriggers += 1;
          sim.state.stats.totalContraptionTriggers = (sim.state.stats.totalContraptionTriggers || 0) + 1;
          sim.state.stats.totalSplits = (sim.state.stats.totalSplits || 0) + 1;
          sim.events.push({
            type: 'contraption_split',
            contraptionId: c.id,
            x: c.x,
            y: c.y + 2.2,
            z: c.z,
            splitCount: spawnedTotal,
            requestedSplitCount: splitCount,
            isOvercharged: isOver,
          });
        }
        continue;
      }

      if (c.type === 'launch_ramp') {
        // (2) 점프 램프
        const rDef = BALANCE.contraptions.launch_ramp;
        for (let bi = 0; bi < pool.activeList.length; bi++) {
          const ball = pool.activeList[bi];
          if (!ball || !ball.active) continue;
          if (ball.state !== SNOWBALL_STATES.FREE_ROLLING && ball.state !== SNOWBALL_STATES.AIRBORNE) continue;
          if (ball.rampCooldown > 0) continue;

          const rx = ball.position.x - c.x;
          const rz = ball.position.z - c.z;
          const localFwd = rx * fwdX + rz * fwdZ;
          const localLat = rx * latX + rz * latZ;
          const localY = ball.position.y - c.y;

          if (Math.abs(localLat) > rDef.widthM * 0.55) continue;
          if (localFwd < -rDef.lengthM * 0.62 || localFwd > rDef.lengthM * 0.62) continue;
          if (localY < -0.65 || localY > Math.max(2.35, ball.radius * 1.45 + 0.65)) continue;

          const curSpd = Math.hypot(ball.velocity.x, ball.velocity.z);
          const launchHoriz = getRampLaunchHorizSpeed(curSpd, rampLvl);
          const launchVy = getRampLaunchVy(rampLvl);

          const lipX = c.x + fwdX * (rDef.lengthM * 0.42);
          const lipZ = c.z + fwdZ * (rDef.lengthM * 0.42);
          const lipY = c.y + Math.max(1.15, ball.radius + 0.55);

          ball.position.set(lipX, lipY, lipZ);
          ball.velocity.set(fwdX * launchHoriz, launchVy, fwdZ * launchHoriz);
          ball.state = SNOWBALL_STATES.AIRBORNE;
          ball.rampLaunched = true;
          ball.kicked = false;
          ball.airTime = 0;
          ball.rampCooldown = rDef.retriggerCooldownSec;
          ball.idleSec = 0;
          ball.fromCourse = true;
          ball.launchedByHammer = true;

          c.flashTimer = 0.4;
          c.totalTriggers += 1;
          sim.state.stats.totalContraptionTriggers = (sim.state.stats.totalContraptionTriggers || 0) + 1;
          sim.state.stats.totalRampLaunches = (sim.state.stats.totalRampLaunches || 0) + 1;
          sim.events.push({
            type: 'contraption_ramp_launch',
            contraptionId: c.id,
            ballId: ball.id,
            x: lipX,
            y: lipY,
            z: lipZ,
            horizSpeed: launchHoriz,
            vy: launchVy,
          });
        }
        continue;
      }

      if (c.type === 'collector_hearth') {
        // (3) 재점화 회수 화로
        const cDef = BALANCE.contraptions.collector_hearth;
        const collectR = getCollectorRadius(collectorLvl);

        for (let bi = 0; bi < pool.activeList.length; bi++) {
          const ball = pool.activeList[bi];
          if (!ball || !ball.active) continue;
          if (ball.state !== SNOWBALL_STATES.FREE_ROLLING && ball.state !== SNOWBALL_STATES.AIRBORNE) continue;
          if (ball.collectorCooldown > 0) continue;
          if (ball.emberSource !== null) continue; // v68: 방금 튀어나와 기다리는 불똥은 도로 빨아들이지 않는다
          if (c.reheatingCount >= cDef.maxInternalQueue) break;

          const dx = c.x - ball.position.x;
          const dz = c.z - ball.position.z;
          const dist = Math.hypot(dx, dz);
          if (dist > collectR) continue;

          const hSpd = Math.hypot(ball.velocity.x, ball.velocity.z);
          const nx = dist > 1e-4 ? dx / dist : 0;
          const nz = dist > 1e-4 ? dz / dist : 1;
          const towardSpd = ball.velocity.x * nx + ball.velocity.z * nz;

          // 반경 내에서 속도가 느려진(<3.5m/s) 구슬, 또는 이미 흡입구 근처로 끌려드는 구슬 흡수
          const slowEnough = hSpd < cDef.captureMaxSpeed;
          const alreadyPulled = dist <= 2.6 && towardSpd > 0.5 && hSpd < 7.5;
          if (!slowEnough && !alreadyPulled) continue;

          if (dist <= cDef.absorbDistM) {
            ball.state = SNOWBALL_STATES.REHEATING;
            ball.collectorId = c.id;
            ball.reheatTimer = cDef.reheatDurationSec;
            ball.velocity.set(0, 0, 0);
            ball.position.set(c.x, c.y + 0.72, c.z);
            ball.rampLaunched = false;
            ball.airTime = 0;
            ball.idleSec = 0;
            ball.fromCourse = true;
            c.reheatingCount += 1;
            c.flashTimer = 0.25;
            sim.events.push({
              type: 'contraption_collect',
              contraptionId: c.id,
              ballId: ball.id,
              x: c.x,
              y: c.y + 0.85,
              z: c.z,
            });
          } else {
            // 부드러운 흡입 가속 (구슬을 깔때기 입구로 유도)
            const pullBoost = 1 + (1 - dist / collectR) * 0.9;
            const pull = cDef.pullAccel * pullBoost * dt;
            const damp = Math.exp(-3.2 * dt);
            ball.velocity.x = ball.velocity.x * damp + nx * pull;
            ball.velocity.z = ball.velocity.z * damp + nz * pull;
            ball.idleSec = 0;
          }
        }
      }
    }
  }

  serialize() {
    return this.items.map((c) => ({
      id: c.id,
      type: c.type,
      x: c.x,
      z: c.z,
      yaw: c.yaw,
      paidCost: c.paidCost,
    }));
  }

  deserialize(list) {
    this.clear();
    if (!Array.isArray(list)) return;
    for (const raw of list) {
      if (!raw || !CONTRAPTION_ORDER.includes(raw.type)) continue;
      this.place(
        raw.type,
        Number(raw.x) || 0,
        Number(raw.z) || 0,
        Number(raw.yaw) || 0,
        Number(raw.paidCost) || getContraptionDef(raw.type).baseCost,
        { id: Number(raw.id) || undefined }
      );
    }
  }
}

// ── 브라우저 Three.js 4종 코스 장치 손그림 스팀펑크 3D 메시 팩토리 & 뷰 ────

/**
 * 로컬 +Z = 정면(진행/발사/배출 방향) 기준으로 4종 코스 장치의 스팀펑크 3D 메시 생성.
 * 돌(Stone) + 주철(Cast Iron) + 낡은 황동(Brass) + 구리 파이프 + 압력 게이지 + 상단 적설 + 따뜻한 발광 통일.
 */
export function buildContraptionModel(THREE, type, isPreview = false) {
  const group = new THREE.Group();
  const animRefs = { glowMats: [], barrel: null, wheel: null, ringMat: null };

  const pbr = isPreview ? null : getSteampunkMaterials(THREE);
  const mkPrev = (color, opts = {}) =>
    new THREE.MeshStandardMaterial({
      color,
      roughness: opts.roughness ?? 0.5,
      metalness: opts.metalness ?? 0.35,
      emissive: opts.emissive ?? 0x000000,
      emissiveIntensity: opts.emissiveIntensity ?? 0,
      transparent: isPreview || Boolean(opts.transparent),
      opacity: isPreview ? 0.56 : (opts.opacity ?? 1.0),
      side: opts.side ?? THREE.FrontSide,
    });

  const ironMat = pbr ? pbr.castIron : mkPrev(0x2f3338);
  const darkIronMat = pbr ? pbr.darkIron : mkPrev(0x22262b);
  const stoneMat = pbr ? pbr.stone : mkPrev(0x5e666e);
  const brassMat = pbr ? pbr.agedBrass : mkPrev(0xb88944);
  const brassDoubleMat = pbr ? pbr.agedBrassDouble : mkPrev(0xb88944, { side: THREE.DoubleSide });
  const copperMat = pbr ? pbr.copper : mkPrev(0xc46c3b);
  const snowCapMat = pbr ? pbr.snowCap : mkPrev(0xdce8f4);

  const markNoShadow = (...meshes) => {
    for (const m of meshes) m.userData.noShadow = true;
  };

  if (type === 'split_gate') {
    const gDef = BALANCE.contraptions.split_gate;
    const halfW = gDef.passWidthM * 0.5 + 0.22;

    const wireMat = mkPrev(0xffa428, {
      roughness: 0.2,
      metalness: 0.1,
      emissive: 0xff6208,
      emissiveIntensity: 2.9,
    });
    animRefs.glowMats.push(wireMat);

    // 1) 두꺼운 석조 받침대(y=-0.55 기초 파운데이션 연장) + 양쪽 주철 기둥 + 황동 플랜지 + 아날로그 압력 게이지
    for (const side of [-1, 1]) {
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.76, 1.01, 0.94), stoneMat);
      base.position.set(side * halfW, -0.045, 0);
      const baseStep = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.20, 0.78), stoneMat);
      baseStep.position.set(side * halfW, 0.55, 0);

      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.24, 2.35, 10), ironMat);
      pillar.position.set(side * halfW, 1.82, 0);
      const midBand = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.045, 6, 12), brassMat);
      midBand.rotation.x = Math.PI * 0.5;
      midBand.position.set(side * halfW, 1.65, 0);
      const topFlange = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.16, 10), brassMat);
      topFlange.position.set(side * halfW, 2.98, 0);

      // 구리 압력 도관 + 황동 압력 게이지
      const cPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.45, 8), copperMat);
      cPipe.position.set(side * (halfW + 0.22), 1.48, 0.12);
      markNoShadow(baseStep, midBand, topFlange, cPipe);
      group.add(base, baseStep, pillar, midBand, topFlange, cPipe);

      if (!isPreview) {
        const gauge = buildPressureGauge(THREE, 0.17);
        gauge.position.set(side * (halfW + 0.14), 2.15, 0.28);
        gauge.rotation.y = side * 0.25;
        markNoShadow(gauge);
        group.add(gauge);
      }
    }

    // 2) 아치형 주철 파이프 문 (TubeGeometry 아치) + 황동 키스톤 리브
    const archCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-halfW, 2.98, 0),
      new THREE.Vector3(-halfW * 0.72, 3.64, 0),
      new THREE.Vector3(0, 3.92, 0),
      new THREE.Vector3(halfW * 0.72, 3.64, 0),
      new THREE.Vector3(halfW, 2.98, 0),
    ]);
    const archPipe = new THREE.Mesh(new THREE.TubeGeometry(archCurve, 18, 0.19, 10, false), ironMat);
    const crest = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.42, 0.48), brassMat);
    crest.position.set(0, 3.94, 0);
    markNoShadow(crest);
    group.add(archPipe, crest);

    // 아치 상단 눈 쌓임
    if (!isPreview) {
      const snow1 = buildSnowDriftCap(THREE, 2.35, 0.34, 0.46, 31);
      snow1.position.set(-0.35, 4.02, -0.02);
      snow1.rotation.z = 0.09;
      const snow2 = buildSnowDriftCap(THREE, 1.15, 0.24, 0.42, 37);
      snow2.position.set(1.15, 3.68, 0.02);
      snow2.rotation.z = -0.34;
      group.add(snow1, snow2);
    }

    // 3) 중앙에서 지글거리는 황금-주황 열선 (Bloom 발광)
    const centerWire = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 3.65, 8), wireMat);
    centerWire.position.set(0, 1.92, 0);
    group.add(centerWire);

    for (const h of [0.78, 1.62, 2.48]) {
      const hWire = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, gDef.passWidthM, 6), wireMat);
      hWire.rotation.z = Math.PI * 0.5;
      hWire.position.set(0, h, 0);
      group.add(hWire);
    }

    const threshold = new THREE.Mesh(new THREE.BoxGeometry(gDef.passWidthM, 0.08, 0.42), darkIronMat);
    threshold.position.set(0, 0.04, 0);
    const thresholdFooting = new THREE.Mesh(new THREE.BoxGeometry(gDef.passWidthM, 0.55, 0.46), stoneMat);
    thresholdFooting.position.set(0, -0.275, 0);
    markNoShadow(threshold, thresholdFooting);
    group.add(threshold, thresholdFooting);
  } else if (type === 'launch_ramp') {
    const rDef = BALANCE.contraptions.launch_ramp;
    const slopeRad = (rDef.slopeDeg * Math.PI) / 180;
    const glowMat = mkPrev(0xffa024, {
      roughness: 0.24,
      metalness: 0.15,
      emissive: 0xff6208,
      emissiveIntensity: 2.5,
    });
    animRefs.glowMats.push(glowMat);

    // 1) 석조·주철 바닥 기초 프레임 (y=-0.55까지 기초 파운데이션 연장 -> 경사/눈 가장자리 공중 부양 차단)
    const basePlate = new THREE.Mesh(new THREE.BoxGeometry(rDef.widthM + 0.16, 0.73, rDef.lengthM + 0.12), stoneMat);
    basePlate.position.set(0, -0.185, 0);
    markNoShadow(basePlate);
    group.add(basePlate);

    // 2) 30도 리벳 박힌 경사 주철판 + 측면 발광 가열 코일 레일 + 화살표형 열선
    const deckLen = rDef.lengthM / Math.cos(slopeRad);
    const deckGroup = new THREE.Group();
    deckGroup.position.set(0, 0.14, -rDef.lengthM * 0.5);
    deckGroup.rotation.x = -slopeRad;

    const deck = new THREE.Mesh(new THREE.BoxGeometry(rDef.widthM - 0.16, 0.16, deckLen), ironMat);
    deck.position.set(0, 0.08, deckLen * 0.5);
    deckGroup.add(deck);

    const rivetG = new THREE.SphereGeometry(0.036, 6, 5);
    for (const side of [-1, 1]) {
      // 황동 사이드 레일
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.30, deckLen), brassMat);
      rail.position.set(side * (rDef.widthM * 0.5 - 0.08), 0.19, deckLen * 0.5);
      // 측면 발광 가열 코일 파이프 (Bloom)
      const coilRail = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, deckLen * 0.92, 8), glowMat);
      coilRail.rotation.x = Math.PI * 0.5;
      coilRail.position.set(side * (rDef.widthM * 0.5 - 0.18), 0.24, deckLen * 0.5);
      deckGroup.add(rail, coilRail);

      // 경사 철판 리벳 열
      for (let ri = 0; ri < 5; ri++) {
        const rv = new THREE.Mesh(rivetG, brassMat);
        rv.position.set(side * (rDef.widthM * 0.5 - 0.26), 0.17, 0.45 + ri * ((deckLen - 0.9) / 4));
        markNoShadow(rv);
        deckGroup.add(rv);
      }
    }

    // 빛나는 화살표형(셰브론) 가열 코일 3줄
    for (let i = 0; i < 3; i++) {
      const zOff = 0.78 + i * 0.92;
      for (const side of [-1, 1]) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.055, 0.11), glowMat);
        bar.position.set(side * 0.34, 0.18, zOff);
        bar.rotation.y = side * -0.45;
        deckGroup.add(bar);
      }
    }
    group.add(deckGroup);

    // 3) 전면 유압 주철 기둥 + 구리 증기 공급관
    const frontH = Math.tan(slopeRad) * rDef.lengthM;
    for (const side of [-1, 1]) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.17, frontH, 10), darkIronMat);
      strut.position.set(side * (rDef.widthM * 0.38), frontH * 0.5 + 0.08, rDef.lengthM * 0.44);
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.20, 0.16, 10), brassMat);
      collar.position.set(side * (rDef.widthM * 0.38), frontH * 0.65, rDef.lengthM * 0.44);
      const feedPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, frontH * 0.85, 8), copperMat);
      feedPipe.position.set(side * (rDef.widthM * 0.22), frontH * 0.45, rDef.lengthM * 0.35);
      markNoShadow(strut, collar, feedPipe);
      group.add(strut, collar, feedPipe);
    }
  } else if (type === 'collector_hearth') {
    const coreMat = mkPrev(0xffa430, {
      roughness: 0.25,
      metalness: 0.1,
      emissive: 0xff5a08,
      emissiveIntensity: 2.7,
    });
    animRefs.glowMats.push(coreMat);

    // 1) 석조 기단(y=-0.55 기초 파운데이션 연장) + 리벳 박힌 주철 보일러 용광로 본체 + 황동 압력 밴드
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.36, 1.64, 0.87, 12), stoneMat);
    plinth.position.y = -0.115;
    const furnace = new THREE.Mesh(new THREE.CylinderGeometry(0.96, 1.10, 1.28, 14), ironMat);
    furnace.position.y = 0.94;
    const midBand = new THREE.Mesh(new THREE.TorusGeometry(1.04, 0.06, 6, 18), brassMat);
    midBand.rotation.x = Math.PI * 0.5;
    midBand.position.y = 0.72;
    const topBand = new THREE.Mesh(new THREE.TorusGeometry(0.98, 0.08, 8, 18), brassMat);
    topBand.rotation.x = Math.PI * 0.5;
    topBand.position.y = 1.54;
    const domeTop = new THREE.Mesh(
      new THREE.SphereGeometry(0.96, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5),
      darkIronMat
    );
    domeTop.scale.y = 0.55;
    domeTop.position.y = 1.54;
    const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.32, 0.96, 10), ironMat);
    chimney.position.set(-0.22, 2.22, -0.18);
    const coreGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.76, 0.42, 12), coreMat);
    coreGlow.position.set(0, 1.04, 0);

    // 구리 측면 파이프 + 압력 게이지
    const pipeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.95, 0.52, -0.25),
      new THREE.Vector3(1.26, 0.88, 0.0),
      new THREE.Vector3(1.18, 1.38, 0.32),
      new THREE.Vector3(0.76, 1.52, 0.42),
    ]);
    const cPipe = new THREE.Mesh(new THREE.TubeGeometry(pipeCurve, 12, 0.052, 8, false), copperMat);
    markNoShadow(plinth, midBand, topBand, chimney, cPipe);
    group.add(plinth, furnace, midBand, topBand, domeTop, chimney, coreGlow, cPipe);

    if (!isPreview) {
      const gauge = buildPressureGauge(THREE, 0.16);
      gauge.position.set(0.98, 1.18, 0.56);
      gauge.rotation.y = 0.88;
      markNoShadow(gauge);
      const snowCap = buildSnowDriftCap(THREE, 1.25, 0.32, 1.05, 43);
      snowCap.position.set(0.18, 2.02, 0.08);
      group.add(gauge, snowCap);
    }

    // 2) 후방(-Z) 넓은 황동 깔때기 흡입구
    const funnel = new THREE.Mesh(new THREE.CylinderGeometry(0.96, 0.52, 0.94, 10, 1, true), brassDoubleMat);
    funnel.rotation.x = Math.PI * 0.5;
    funnel.position.set(0, 0.76, -1.22);
    markNoShadow(funnel);
    group.add(funnel);

    // 3) 전방(+Z) 황동/주철 고속 재발사 배출 노즐 + 발광 링
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.56, 0.92, 12), darkIronMat);
    nozzle.rotation.x = Math.PI * 0.5;
    nozzle.position.set(0, 0.76, 1.18);
    const nozzleBrass = new THREE.Mesh(new THREE.TorusGeometry(0.50, 0.065, 6, 16), brassMat);
    nozzleBrass.position.set(0, 0.76, 1.38);
    const nozzleRing = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.055, 6, 16), coreMat);
    nozzleRing.position.set(0, 0.76, 1.62);
    markNoShadow(nozzle, nozzleBrass);
    group.add(nozzle, nozzleBrass, nozzleRing);
    animRefs.barrel = nozzle;

    if (!isPreview) {
      const rMat = new THREE.MeshBasicMaterial({
        color: 0xff8c30,
        transparent: true,
        opacity: 0.15,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const rMesh = new THREE.Mesh(
        new THREE.RingGeometry(
          BALANCE.contraptions.collector_hearth.baseCollectRadiusM - 0.12,
          BALANCE.contraptions.collector_hearth.baseCollectRadiusM,
          48
        ),
        rMat
      );
      rMesh.rotation.x = -Math.PI * 0.5;
      rMesh.position.y = 0.05;
      group.add(rMesh);
      animRefs.ringMat = rMat;
      animRefs.ringMesh = rMesh;
    }
  } else if (type === 'dispenser') {
    const chargeMat = mkPrev(0xffb83c, {
      roughness: 0.25,
      metalness: 0.15,
      emissive: 0xff6e14,
      emissiveIntensity: 2.5,
    });
    animRefs.glowMats.push(chargeMat);

    // 1) 석조 받침(y=-0.55 기초 파운데이션 연장) + 주철 압력 탱크 주조기 본체 + 황동 눈 압축 호퍼 + 구리 파이프 + 압력 게이지
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.91, 1.84), stoneMat);
    base.position.y = -0.095;
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.98, 1.46), ironMat);
    body.position.y = 0.85;
    const bodyBand = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.14, 1.52), brassMat);
    bodyBand.position.y = 1.28;
    const hopper = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.44, 0.64, 12), brassMat);
    hopper.position.set(0, 1.62, -0.1);
    const snowCap = new THREE.Mesh(new THREE.SphereGeometry(0.66, 12, 8), snowCapMat);
    snowCap.scale.set(1, 0.52, 1);
    snowCap.position.set(0, 1.88, -0.1);

    const pipeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.66, 0.65, -0.45),
      new THREE.Vector3(-0.88, 0.98, 0.0),
      new THREE.Vector3(-0.78, 1.25, 0.55),
      new THREE.Vector3(-0.42, 0.96, 0.72),
    ]);
    const cPipe = new THREE.Mesh(new THREE.TubeGeometry(pipeCurve, 12, 0.048, 8, false), copperMat);
    markNoShadow(base, bodyBand, snowCap, cPipe);
    group.add(base, body, bodyBand, hopper, snowCap, cPipe);

    if (!isPreview) {
      const gauge = buildPressureGauge(THREE, 0.15);
      gauge.position.set(-0.66, 1.05, 0.35);
      gauge.rotation.y = -Math.PI * 0.5;
      markNoShadow(gauge);
      group.add(gauge);
    }

    // 2) 전방(+Z) 황동/주철 사출 포신 + 발광 코일 링
    const barrelGroup = new THREE.Group();
    barrelGroup.position.set(0, 0.84, 0.94);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.98, 12), darkIronMat);
    barrel.rotation.x = Math.PI * 0.5;
    const barrelBrass = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.055, 6, 14), brassMat);
    barrelBrass.position.z = 0.24;
    const muzzleRing = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.055, 6, 16), chargeMat);
    muzzleRing.position.z = 0.48;
    markNoShadow(barrel, barrelBrass);
    barrelGroup.add(barrel, barrelBrass, muzzleRing);
    group.add(barrelGroup);
    animRefs.barrel = barrelGroup;

    // 3) 측면 회전 황동 플라이휠 (살대 2개 포함)
    const wheel = new THREE.Group();
    wheel.position.set(0.70, 0.86, -0.12);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.06, 6, 14), brassMat);
    rim.rotation.y = Math.PI * 0.5;
    const spoke1 = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.70, 6), brassMat);
    const spoke2 = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.70, 6), brassMat);
    spoke2.rotation.x = Math.PI * 0.5;
    markNoShadow(rim, spoke1, spoke2);
    wheel.add(rim, spoke1, spoke2);
    group.add(wheel);
    animRefs.wheel = wheel;
  }

  if (!isPreview) {
    group.traverse((obj) => {
      if (obj.isMesh) {
        const isGlowWire = (obj.material?.emissiveIntensity ?? 0) >= 1.4;
        obj.castShadow = !obj.userData.noShadow && !isGlowWire && !obj.material?.transparent;
        obj.receiveShadow = !isGlowWire;
      }
    });
  }

  group.userData.animRefs = animRefs;
  return group;
}

/** 배치된 코스 장치 4종의 Three.js 씬 동기화 & 분열 게이트 섬광 PointLight 풀 */
export class ContraptionView {
  constructor(THREE, scene, manager) {
    this.THREE = THREE;
    this.scene = scene;
    this.manager = manager;
    this.meshes = new Map(); // contraption.id -> Group

    // 분열 게이트 통과 / 재점화 배출 짧은 광원 섬광(PointLight 펄스) 풀 (2개 상시 활성, intensity만 0~peak 제어 -> 셰이더 재컴파일 0회!)
    this.flashLights = [];
    for (let i = 0; i < 2; i++) {
      const light = new THREE.PointLight(0xff9824, 0, 14, 1.6);
      light.visible = true;
      this.scene.add(light);
      this.flashLights.push({ light, t: 0, dur: 0.22, peak: 12 });
    }
    this._flashCursor = 0;
  }

  spawnFlashLight(x, y, z, colorHex = 0xff9a24, peak = 13, dur = 0.22) {
    const slot = this.flashLights[this._flashCursor];
    this._flashCursor = (this._flashCursor + 1) % this.flashLights.length;
    slot.light.position.set(x, y, z);
    slot.light.color.setHex(colorHex);
    slot.t = dur;
    slot.dur = dur;
    slot.peak = peak;
    this._applyFlashIntensity();
  }

  /** 남은 시간에 따른 섬광 세기를 풀 합계 상한 안에서 적용 */
  _applyFlashIntensity() {
    const raw = this.flashLights.map((fl) => (fl.t > 0 ? fl.peak * (fl.t / fl.dur) ** 2 : 0));
    clampLightPool(raw).forEach((v, i) => {
      this.flashLights[i].light.intensity = v;
    });
  }

  update(dt, elapsedSec, upgrades = null) {
    const aliveIds = new Set();
    const list = this.manager.items;
    const collectorRingScale = getCollectorRingScale(upgrades?.unlockCollector || 1);

    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      aliveIds.add(c.id);

      let mesh = this.meshes.get(c.id);
      if (!mesh) {
        mesh = buildContraptionModel(this.THREE, c.type, false);
        mesh.position.set(c.x, c.y, c.z);
        mesh.rotation.y = c.yaw;
        this.scene.add(mesh);
        this.meshes.set(c.id, mesh);
      } else {
        // 장치 아래 눈이 녹을 때 시뮬레이션 높이와 실시간 동기화
        mesh.position.y = c.y;
      }

      const refs = mesh.userData.animRefs;
      if (!refs) continue;

      const flashBoost = c.flashTimer > 0 ? (c.flashTimer / 0.45) * 4.2 : 0;
      const reheatBoost = c.reheatingCount > 0 ? 2.6 + 1.1 * Math.sin(elapsedSec * 22) : 0;
      const basePulse = 0.25 * Math.sin(elapsedSec * 6.5 + c.id);

      for (const mat of refs.glowMats) {
        mat.emissiveIntensity = clampEmissiveIntensity(1.9 + basePulse + flashBoost + reheatBoost);
      }

      if (c.type === 'dispenser') {
        if (refs.wheel) refs.wheel.rotation.x += dt * (2.6 + (c.recoilTimer > 0 ? 8.0 : 0));
        if (refs.barrel) {
          const kick = c.recoilTimer > 0 ? Math.sin((c.recoilTimer / 0.25) * Math.PI) * 0.24 : 0;
          refs.barrel.position.z = 0.92 - kick;
        }
      } else if (c.type === 'collector_hearth') {
        if (refs.ringMat) {
          refs.ringMat.opacity = c.reheatingCount > 0 ? 0.38 : (0.14 + 0.05 * Math.sin(elapsedSec * 3.5 + c.id));
        }
        if (refs.ringMesh) {
          refs.ringMesh.scale.setScalar(collectorRingScale);
        }
      }
    }

    // 광원 섬광(PointLight 펄스) 감쇠 갱신 (visible 토글 금지 -> 0 셰이더 재컴파일)
    for (const fl of this.flashLights) {
      if (fl.t > 0) fl.t = Math.max(0, fl.t - dt);
    }
    this._applyFlashIntensity();

    // 철거된 장치 메시 정리
    for (const [id, mesh] of this.meshes.entries()) {
      if (!aliveIds.has(id)) {
        this.scene.remove(mesh);
        mesh.traverse((o) => {
          if (o.isMesh) {
            if (!o.userData?.isOutline) o.geometry?.dispose?.();
            if (o.material && !o.material.userData?.shared) o.material.dispose?.();
          }
        });
        this.meshes.delete(id);
      }
    }
  }
}
