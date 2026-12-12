/**
 * SNOWBOUND HEARTH — Phase 2 Physics Contraptions (4 Types: Simulation Manager + Procedural 3D Views)
 *
 * 1. 분열 게이트 (split_gate)       [키 1]: 3.2m 열선 아치, 부채꼴 분열(±18°~±32°), radius*0.72, speed*1.15, hitCount+1, gen+1
 * 2. 점프 램프 (launch_ramp)        [키 2]: 30° 가열 철제 도약대, 포물선 AIRBORNE 발사 -> 착탄 시 운석 크레이터 해빙 + 65% 속도 유지 구름
 * 3. 재점화 화로 (collector_hearth) [키 3]: 7~14m 느린 구슬(<3.5m/s) 흡입 -> 0.8초 재가열(heat=max, r>=R_MIN*1.5) -> 배출구 고속 재발사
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
  getSnowballMaxRadius,
  isContraptionUnlocked,
  getMaxDispenserCount,
} from '../data/balance.js?v=54';
import { PALETTE, PLAYER, WORLD, getGroundElevation } from '../config.js?v=54';
import { SNOWBALL_STATES } from './snowball.js?v=54';
import { createToonMaterial, applyInkOutlines } from '../art/toonStyle.js?v=54';

/**
 * 코스 장치 4종 시뮬레이션 관리자 (Node.js Headless QA / 브라우저 공용)
 */
export class ContraptionManager {
  constructor() {
    this.items = [];
    this.nextId = 1;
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
  validatePlacement(type, x, z, steamCrystal = Infinity, upgrades = null) {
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

    // 기존 배치 장치와 겹침 방지
    for (let i = 0; i < this.items.length; i++) {
      const other = this.items[i];
      const oDef = getContraptionDef(other.type);
      const minDist = def.footprintRadiusM + (oDef ? oDef.footprintRadiusM : 1.6) - 0.35;
      if (Math.hypot(x - other.x, z - other.z) < minDist) {
        return { valid: false, reason: 'blocked_contraption', cost };
      }
    }

    if (steamCrystal + 1e-6 < cost) {
      return { valid: false, reason: 'insufficient_crystal', cost };
    }

    return { valid: true, reason: 'ok', cost };
  }

  /** 장치 배치 (비용 차감은 호출자 GameSimulation에서 수행하거나 forceFree로 QA 배치 가능) */
  place(type, x, z, yaw, paidCost, extra = {}) {
    const def = getContraptionDef(type);
    if (!def) return null;
    const id = extra.id ?? this.nextId++;
    if (id >= this.nextId) this.nextId = id + 1;
    const y = getGroundElevation(x, z);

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
    const maxHeat = getSnowballMaxHeat(up.lavaCoreHeat || 0);
    const maxRadius = getSnowballMaxRadius(up.maxSnowballSize || 0);
    const splitLvl = Math.max(1, up.unlockSplitGate || 0);
    const rampLvl = Math.max(1, up.unlockLaunchRamp || 0);
    const collectorLvl = Math.max(1, up.unlockCollector || 0);
    const dispenserLvl = Math.max(1, up.unlockDispenser || 0);

    // 재점화 중인 구슬 카운트 초기화
    for (let i = 0; i < this.items.length; i++) {
      const c = this.items[i];
      c.reheatingCount = 0;
      if (c.flashTimer > 0) c.flashTimer = Math.max(0, c.flashTimer - dt);
      if (c.recoilTimer > 0) c.recoilTimer = Math.max(0, c.recoilTimer - dt);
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
        // 재가열 완료: heat = maxHeat, radius = Math.max(radius, R_MIN * 1.5), 배출구 방향 고속 재발사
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

          // 고속 이동 터널링 방지를 위해 속도 기반 통과 두께 보정
          const halfDepth = Math.max(gDef.triggerHalfDepthM, hSpd * dt * 1.15);
          if (Math.abs(localFwd) > halfDepth) continue;
          if (Math.abs(localLat) > gDef.passWidthM * 0.5) continue;
          if (localY < -0.5 || localY > gDef.archHeightM) continue;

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
          if (localY < -0.5 || localY > 2.15) continue;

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

// ── 브라우저 Three.js 4종 코스 장치 프로시저럴 3D 메시 팩토리 & 뷰 ────────────

const _sharedMats = new WeakMap();
function getSharedContraptionMats(THREE) {
  let m = _sharedMats.get(THREE);
  if (m) return m;
  const mk = (color) => {
    const mat = createToonMaterial(THREE, color);
    mat.userData.shared = true;
    return mat;
  };
  m = {
    ironMat: mk(0x304254),
    darkIronMat: mk(0x1f2b38),
    stoneMat: mk(PALETTE.hearthStone),
    brassMat: mk(0xefb43a),
    brassDoubleMat: (() => {
      const mat = createToonMaterial(THREE, 0xefb43a, { side: THREE.DoubleSide });
      mat.userData.shared = true;
      return mat;
    })(),
    snowCapMat: mk(PALETTE.snowSun),
  };
  _sharedMats.set(THREE, m);
  return m;
}

/**
 * 로컬 +Z = 정면(진행/발사/배출 방향) 기준으로 4종 코스 장치의 3D 메시 생성.
 * 실제 배치 모델과 배치 모드 홀로그램 프리뷰가 동일한 실루엣을 공유한다.
 */
export function buildContraptionModel(THREE, type, isPreview = false) {
  const group = new THREE.Group();
  const animRefs = { glowMats: [], barrel: null, wheel: null, ringMat: null };

  const std = (color, opts = {}) =>
    createToonMaterial(THREE, color, {
      emissive: opts.emissive ?? 0x000000,
      emissiveIntensity: opts.emissiveIntensity ?? 0,
      transparent: isPreview || Boolean(opts.transparent),
      opacity: isPreview ? 0.56 : (opts.opacity ?? 1.0),
      side: opts.side ?? THREE.FrontSide,
    });

  const shared = isPreview ? null : getSharedContraptionMats(THREE);
  const ironMat = shared ? shared.ironMat : std(0x304254);
  const darkIronMat = shared ? shared.darkIronMat : std(0x1f2b38);
  const stoneMat = shared ? shared.stoneMat : std(PALETTE.hearthStone);
  const brassMat = shared ? shared.brassMat : std(0xefb43a);
  const markDetail = (...meshes) => {
    for (const m of meshes) {
      m.userData.noOutline = true;
      m.userData.noShadow = true;
    }
  };

  if (type === 'split_gate') {
    const gDef = BALANCE.contraptions.split_gate;
    const halfW = gDef.passWidthM * 0.5 + 0.18; // 기둥 중심 간격 = 3.56m (내경 3.2m)

    const wireMat = std(0xff3814, {
      roughness: 0.25,
      metalness: 0.1,
      emissive: 0xff2a08,
      emissiveIntensity: 2.6,
    });
    animRefs.glowMats.push(wireMat);

    // 좌/우 석재 기단 + 주철 기둥 + 황동 캡
    for (const side of [-1, 1]) {
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.36, 0.82), stoneMat);
      base.position.set(side * halfW, 0.18, 0);
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.36, 3.05, 0.44), ironMat);
      pillar.position.set(side * halfW, 1.75, 0);
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.5), brassMat);
      band.position.set(side * halfW, 1.5, 0);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.28, 8), brassMat);
      cap.position.set(side * halfW, 3.34, 0);
      markDetail(base, band, cap);
      group.add(base, pillar, band, cap);
    }

    // 상단 아치 들보
    const topBeam = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2 + 0.48, 0.32, 0.48), ironMat);
    topBeam.position.set(0, 3.26, 0);
    const crest = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.22, 0.54), brassMat);
    crest.position.set(0, 3.46, 0);
    markDetail(crest);
    group.add(topBeam, crest);

    // 붉은 열선 (수직 중앙 분할선 + 3단 수평 열선)
    const centerWire = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 2.95, 8), wireMat);
    centerWire.position.set(0, 1.62, 0);
    group.add(centerWire);

    for (const h of [0.72, 1.55, 2.38]) {
      const hWire = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, gDef.passWidthM, 6), wireMat);
      hWire.rotation.z = Math.PI * 0.5;
      hWire.position.set(0, h, 0);
      group.add(hWire);
    }

    // 바닥 문턱 레일
    const threshold = new THREE.Mesh(new THREE.BoxGeometry(gDef.passWidthM, 0.06, 0.36), darkIronMat);
    threshold.position.set(0, 0.03, 0);
    markDetail(threshold);
    group.add(threshold);
  } else if (type === 'launch_ramp') {
    const rDef = BALANCE.contraptions.launch_ramp;
    const slopeRad = (rDef.slopeDeg * Math.PI) / 180;
    const glowMat = std(0xff8418, {
      roughness: 0.35,
      metalness: 0.2,
      emissive: 0xff5a10,
      emissiveIntensity: 1.9,
    });
    animRefs.glowMats.push(glowMat);

    // 바닥 기초 프레임
    const basePlate = new THREE.Mesh(new THREE.BoxGeometry(rDef.widthM, 0.12, rDef.lengthM), darkIronMat);
    basePlate.position.set(0, 0.06, 0);
    markDetail(basePlate);
    group.add(basePlate);

    // 30도 경사 가열 철제 도약대 (+Z 방향으로 올라감 -> rotation.x = -slopeRad)
    const deckLen = rDef.lengthM / Math.cos(slopeRad);
    const deckGroup = new THREE.Group();
    deckGroup.position.set(0, 0.08, -rDef.lengthM * 0.5);
    deckGroup.rotation.x = -slopeRad;

    const deck = new THREE.Mesh(new THREE.BoxGeometry(rDef.widthM - 0.14, 0.14, deckLen), ironMat);
    deck.position.set(0, 0.07, deckLen * 0.5);
    deckGroup.add(deck);

    // 좌/우 황동 가이드 가드레일
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.28, deckLen), brassMat);
      rail.position.set(side * (rDef.widthM * 0.5 - 0.07), 0.18, deckLen * 0.5);
      deckGroup.add(rail);
    }

    // 가열 도약 셰브론 열선 3개
    for (let i = 0; i < 3; i++) {
      const zOff = 0.72 + i * 0.92;
      for (const side of [-1, 1]) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.05, 0.11), glowMat);
        bar.position.set(side * 0.34, 0.16, zOff);
        bar.rotation.y = side * -0.45;
        deckGroup.add(bar);
      }
    }
    group.add(deckGroup);

    // 전면(+Z) 지지 유압 기둥 2개
    const frontH = Math.tan(slopeRad) * rDef.lengthM;
    for (const side of [-1, 1]) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, frontH, 8), darkIronMat);
      strut.position.set(side * (rDef.widthM * 0.38), frontH * 0.5, rDef.lengthM * 0.44);
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.14, 8), brassMat);
      collar.position.set(side * (rDef.widthM * 0.38), frontH * 0.65, rDef.lengthM * 0.44);
      markDetail(strut, collar);
      group.add(strut, collar);
    }
  } else if (type === 'collector_hearth') {
    const coreMat = std(0xffa430, {
      roughness: 0.3,
      metalness: 0.12,
      emissive: 0xff5208,
      emissiveIntensity: 2.1,
    });
    animRefs.glowMats.push(coreMat);

    // 기단 & 소형 용광로 본체
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.32, 1.48, 0.26, 8), stoneMat);
    plinth.position.y = 0.13;
    const furnace = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.08, 1.25, 8), ironMat);
    furnace.position.y = 0.88;
    const topBand = new THREE.Mesh(new THREE.TorusGeometry(0.98, 0.075, 6, 16), brassMat);
    topBand.rotation.x = Math.PI * 0.5;
    topBand.position.y = 1.46;
    const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.34, 0.95, 8), darkIronMat);
    chimney.position.set(0, 1.92, -0.18);
    const coreGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.74, 0.74, 0.46, 8), coreMat);
    coreGlow.position.set(0, 0.96, 0);
    markDetail(plinth, topBand, chimney);
    group.add(plinth, furnace, topBand, chimney, coreGlow);

    // 후방(-Z) 넓은 깔때기형 흡입구
    const funnel = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 0.52, 0.92, 6, 1, true), shared ? shared.brassDoubleMat : std(0xefb43a, { side: THREE.DoubleSide }));
    funnel.rotation.x = Math.PI * 0.5;
    funnel.position.set(0, 0.72, -1.18);
    markDetail(funnel);
    group.add(funnel);

    // 전방(+Z) 고속 재발사 배출구 노즐
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.54, 0.88, 8), darkIronMat);
    nozzle.rotation.x = Math.PI * 0.5;
    nozzle.position.set(0, 0.72, 1.15);
    const nozzleRing = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.065, 6, 14), coreMat);
    nozzleRing.position.set(0, 0.72, 1.56);
    markDetail(nozzle);
    group.add(nozzle, nozzleRing);
    animRefs.barrel = nozzle;

    // 흡입 반경 바닥 표시 링 (미세 발광)
    if (!isPreview) {
      const rMat = new THREE.MeshBasicMaterial({
        color: 0xff8c30,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const rMesh = new THREE.Mesh(
        new THREE.RingGeometry(BALANCE.contraptions.collector_hearth.baseCollectRadiusM - 0.12, BALANCE.contraptions.collector_hearth.baseCollectRadiusM, 48),
        rMat
      );
      rMesh.rotation.x = -Math.PI * 0.5;
      rMesh.position.y = 0.05;
      group.add(rMesh);
      animRefs.ringMat = rMat;
    }
  } else if (type === 'dispenser') {
    const chargeMat = std(0xffb83c, {
      roughness: 0.35,
      metalness: 0.2,
      emissive: 0xff6e18,
      emissiveIntensity: 1.5,
    });
    animRefs.glowMats.push(chargeMat);

    // 프레임 + 상단 눈 압축 호퍼
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.34, 1.75), stoneMat);
    base.position.y = 0.17;
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.96, 1.42), ironMat);
    body.position.y = 0.82;
    const hopper = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.44, 0.62, 8), brassMat);
    hopper.position.set(0, 1.56, -0.1);
    const snowCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.62, 10, 8),
      shared ? shared.snowCapMat : std(PALETTE.snowSun)
    );
    snowCap.scale.set(1, 0.55, 1);
    snowCap.position.set(0, 1.82, -0.1);
    markDetail(base);
    group.add(base, body, hopper, snowCap);

    // 전방(+Z) 사출 포신 & 열기 링
    const barrelGroup = new THREE.Group();
    barrelGroup.position.set(0, 0.82, 0.92);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.96, 10), darkIronMat);
    barrel.rotation.x = Math.PI * 0.5;
    const muzzleRing = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.06, 6, 14), chargeMat);
    muzzleRing.position.z = 0.46;
    markDetail(barrel);
    barrelGroup.add(barrel, muzzleRing);
    group.add(barrelGroup);
    animRefs.barrel = barrelGroup;

    // 측면 황동 플라이휠
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.065, 6, 12), brassMat);
    wheel.rotation.y = Math.PI * 0.5;
    wheel.position.set(0.68, 0.84, -0.15);
    markDetail(wheel);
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
    applyInkOutlines(THREE, group, 1.058);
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
    slot.light.intensity = peak;
    slot.t = dur;
    slot.dur = dur;
    slot.peak = peak;
  }

  update(dt, elapsedSec) {
    const aliveIds = new Set();
    const list = this.manager.items;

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
      }

      const refs = mesh.userData.animRefs;
      if (!refs) continue;

      const flashBoost = c.flashTimer > 0 ? (c.flashTimer / 0.45) * 4.2 : 0;
      const reheatBoost = c.reheatingCount > 0 ? 2.6 + 1.1 * Math.sin(elapsedSec * 22) : 0;
      const basePulse = 0.25 * Math.sin(elapsedSec * 6.5 + c.id);

      for (const mat of refs.glowMats) {
        mat.emissiveIntensity = 1.9 + basePulse + flashBoost + reheatBoost;
      }

      if (c.type === 'dispenser') {
        if (refs.wheel) refs.wheel.rotation.x += dt * (2.6 + (c.recoilTimer > 0 ? 8.0 : 0));
        if (refs.barrel) {
          const kick = c.recoilTimer > 0 ? Math.sin((c.recoilTimer / 0.25) * Math.PI) * 0.24 : 0;
          refs.barrel.position.z = 0.92 - kick;
        }
      } else if (c.type === 'collector_hearth' && refs.ringMat) {
        refs.ringMat.opacity = c.reheatingCount > 0 ? 0.38 : (0.14 + 0.05 * Math.sin(elapsedSec * 3.5 + c.id));
      }
    }

    // 광원 섬광(PointLight 펄스) 감쇠 갱신 (visible 토글 금지 -> 0 셰이더 재컴파일)
    for (let i = 0; i < this.flashLights.length; i++) {
      const fl = this.flashLights[i];
      if (fl.t <= 0) continue;
      fl.t = Math.max(0, fl.t - dt);
      if (fl.t <= 0) {
        fl.light.intensity = 0;
      } else {
        const u = fl.t / fl.dur;
        fl.light.intensity = fl.peak * u * u;
      }
    }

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
