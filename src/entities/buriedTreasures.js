/**
 * SNOWBOUND HEARTH — Phase 3 Buried Treasures (18 Total) & Autonomous Thermal Roll-Bot (3 Units)
 *
 * - 눈 표면 위로 15~25%만 삐져나와 은은히 반짝이며, 주변 반경 눈이 70% 이상 해빙되면 봉인 해제:
 *   1) 얼어붙은 고대 열기 코어 (10개, Zone 1~3): 대량 증기 결정 + 영구 해빙 배율 +8% 누적
 *   2) 얼어붙은 지열 간헐천 (5개, Zone 1~3): 주기적 증기 분출 + 지나가는 눈덩이 heat 즉시 100% 재충전
 *   3) 얼어붙은 미니 열기 오토마톤 Thermal Roll-Bot (3대, Zone 1·2·3 각 1대):
 *      구버전 비버 자산 없이 새로 제작한 1륜 바퀴형 증기 오토마톤.
 *      해동 시 점프·경적 후 식거나 멈춘 눈덩이를 찾아 재점화 화로/분열 게이트/플레이어 쪽으로 자율 굴림 보조.
 */

import {
  BALANCE,
  getZoneAtPosition,
  getCoreCrystalReward,
  getPermanentMeltMultiplier,
  getInitialSnowDepthAt,
  getTerrainSurfaceOffset,
} from '../data/balance.js?v=61';
import { PALETTE, PLAYER, WORLD, getGroundElevation } from '../config.js?v=61';
import { SNOWBALL_STATES } from './snowball.js?v=61';
import { getSteampunkMaterials, buildPressureGauge } from '../art/steampunkMaterials.js?v=61';

/** 결정론적 18개 매립 보물 좌표 (고대 코어 10 + 지열 간헐천 5 + Roll-Bot 3 = 18) */
export const TREASURE_LAYOUT = Object.freeze([
  // 1) 얼어붙은 고대 열기 코어 (10개: Zone 1 x3, Zone 2 x4, Zone 3 x3)
  { id: 'core_z1_1', type: 'ancient_core', x: 14, z: 16 },
  { id: 'core_z1_2', type: 'ancient_core', x: -30, z: 36 },
  { id: 'core_z1_3', type: 'ancient_core', x: 46, z: -42 },
  { id: 'core_z2_1', type: 'ancient_core', x: 96, z: 38 },
  { id: 'core_z2_2', type: 'ancient_core', x: -116, z: 64 },
  { id: 'core_z2_3', type: 'ancient_core', x: 34, z: -140 },
  { id: 'core_z2_4', type: 'ancient_core', x: -82, z: -164 },
  { id: 'core_z3_1', type: 'ancient_core', x: 248, z: 72 },
  { id: 'core_z3_2', type: 'ancient_core', x: -214, z: 196 },
  { id: 'core_z3_3', type: 'ancient_core', x: 96, z: -288 },

  // 2) 얼어붙은 지열 간헐천 (5개: Zone 1 x1, Zone 2 x2, Zone 3 x2)
  { id: 'geyser_z1_1', type: 'geothermal_geyser', x: -18, z: -22 },
  { id: 'geyser_z2_1', type: 'geothermal_geyser', x: 114, z: -56 },
  { id: 'geyser_z2_2', type: 'geothermal_geyser', x: -66, z: 148 },
  { id: 'geyser_z3_1', type: 'geothermal_geyser', x: 266, z: -94 },
  { id: 'geyser_z3_2', type: 'geothermal_geyser', x: -256, z: -148 },

  // 3) 얼어붙은 미니 열기 오토마톤 Thermal Roll-Bot (3대: Zone 1·2·3 각 1대)
  { id: 'rollbot_z1', type: 'roll_bot', x: 24, z: -12 },
  { id: 'rollbot_z2', type: 'roll_bot', x: -128, z: -42 },
  { id: 'rollbot_z3', type: 'roll_bot', x: 274, z: 158 },
]);

export class BuriedTreasureManager {
  constructor() {
    this.items = [];
    this._checkAccum = 0;
    this.reset();
  }

  reset() {
    this.items = TREASURE_LAYOUT.map((def, index) => {
      const zone = getZoneAtPosition(def.x, def.z, WORLD.hearthPos.x, WORLD.hearthPos.z);
      const y = getGroundElevation(def.x, def.z);
      return {
        id: def.id,
        index,
        type: def.type,
        zone,
        homeX: def.x,
        homeZ: def.z,
        x: def.x,
        y,
        z: def.z,
        yaw: (index * 1.17) % (Math.PI * 2),
        unlocked: false,
        thawProgress: 0,
        // 지열 간헐천 상태
        pulseTimer: (index * 0.7) % BALANCE.treasures.geyserPulseIntervalSec,
        // Roll-Bot 자율 보조 AI 상태
        wheelAngle: 0,
        celebrateTimer: 0,
        hopTimer: 0,
        nudgeCooldown: 0,
        targetBallId: null,
        patrolPhase: index * 2.1,
      };
    });
    this._checkAccum = 0;
  }

  getById(id) {
    for (let i = 0; i < this.items.length; i++) {
      if (this.items[i].id === id) return this.items[i];
    }
    return null;
  }

  getUnlockedCoreCount() {
    let n = 0;
    for (let i = 0; i < this.items.length; i++) {
      if (this.items[i].type === 'ancient_core' && this.items[i].unlocked) n++;
    }
    return n;
  }

  getUnlockedCounts() {
    let cores = 0, geysers = 0, bots = 0;
    for (const t of this.items) {
      if (!t.unlocked) continue;
      if (t.type === 'ancient_core') cores++;
      else if (t.type === 'geothermal_geyser') geysers++;
      else if (t.type === 'roll_bot') bots++;
    }
    return { cores, geysers, bots, total: cores + geysers + bots };
  }

  _unlockTreasure(t, sim) {
    if (t.unlocked) return;
    t.unlocked = true;
    t.thawProgress = 1;

    // 70% 해빙 봉인 해제 순간 남은 30% 눈 밑으로 파묻히지 않도록 반경 2.8m 완전 해빙 & 통계 반영
    const clearedArea = sim.snowGrid.clearRadius(t.homeX, t.homeZ, 2.8);
    if (clearedArea > 0) sim._syncSnowStats();

    const initD = getInitialSnowDepthAt(t.homeX, t.homeZ);
    const thawedY = getGroundElevation(t.homeX, t.homeZ) + getTerrainSurfaceOffset(0, initD).lift;
    if (t.type === 'ancient_core' || t.type === 'geothermal_geyser') {
      t.y = thawedY;
    } else if (t.type === 'roll_bot') {
      t.y = sim.getSnowSurfaceY(t.x, t.z);
    }

    if (t.type === 'ancient_core') {
      const unlockedCores = this.getUnlockedCoreCount();
      const reward = getCoreCrystalReward(t.zone, sim.state.upgrades.crystalMagnet || 0);
      sim.state.stats.unlockedCores = unlockedCores;
      sim._awardCrystal(reward, { x: t.x, y: t.y + 1.1, z: t.z, isExplosion: true });
      sim.events.push({
        type: 'treasure_unlocked',
        treasureType: 'ancient_core',
        id: t.id,
        zone: t.zone,
        x: t.x,
        y: t.y + 1.0,
        z: t.z,
        crystalReward: reward,
        unlockedCores,
        permanentMeltMult: getPermanentMeltMultiplier(unlockedCores),
      });
    } else if (t.type === 'geothermal_geyser') {
      sim.state.stats.unlockedGeysers = (sim.state.stats.unlockedGeysers || 0) + 1;
      t.pulseTimer = 0.2;
      sim.events.push({
        type: 'treasure_unlocked',
        treasureType: 'geothermal_geyser',
        id: t.id,
        zone: t.zone,
        x: t.x,
        y: t.y + 0.8,
        z: t.z,
      });
    } else if (t.type === 'roll_bot') {
      sim.state.stats.unlockedRollBots = (sim.state.stats.unlockedRollBots || 0) + 1;
      t.celebrateTimer = 1.6;
      t.hopTimer = 0.55;
      sim.events.push({
        type: 'treasure_unlocked',
        treasureType: 'roll_bot',
        id: t.id,
        zone: t.zone,
        x: t.x,
        y: t.y + 1.0,
        z: t.z,
      });
    }
  }

  /** 매 프레임 매립 보물 해동 판정, 간헐천 열기 재충전, Roll-Bot 자율 보조 행동 갱신 */
  update(dt, sim) {
    const tCfg = BALANCE.treasures;
    const grid = sim.snowGrid;
    const pool = sim.snowballPool;

    // 1) 잠긴 보물들의 주변 반경 해빙률 체크 (청크 미할당 시 O(1) 스킵)
    this._checkAccum += dt;
    const shouldCheckThaw = this._checkAccum >= 0.12;
    if (shouldCheckThaw) this._checkAccum = 0;

    for (let i = 0; i < this.items.length; i++) {
      const t = this.items[i];

      if (!t.unlocked) {
        if (!shouldCheckThaw) continue;
        // 주변 4개 청크 중 하나라도 할당되어 있을 때만 샘플링 (초고속 O(1) 가드)
        const r = tCfg.sampleRadiusM;
        const cs = grid.chunkSize;
        const cx0 = Math.floor((t.homeX - r) / cs);
        const cx1 = Math.floor((t.homeX + r) / cs);
        const cz0 = Math.floor((t.homeZ - r) / cs);
        const cz1 = Math.floor((t.homeZ + r) / cs);
        let anyChunk = false;
        for (let cz = cz0; cz <= cz1 && !anyChunk; cz++) {
          for (let cx = cx0; cx <= cx1; cx++) {
            if (grid.chunks.has(grid.key(cx, cz))) {
              anyChunk = true;
              break;
            }
          }
        }
        if (!anyChunk) continue;

        const ratio = grid.getLocalThawRatio(t.homeX, t.homeZ, r);
        t.thawProgress = ratio;
        if (ratio >= tCfg.thawUnlockRatio) {
          this._unlockTreasure(t, sim);
        }
        continue;
      }

      // 2) 해동된 지열 간헐천: 주기적 뜨거운 증기 분출 & 지나가는 눈덩이 heat 즉시 100% 재충전
      if (t.type === 'geothermal_geyser') {
        t.pulseTimer -= dt;
        if (t.pulseTimer <= 0) {
          t.pulseTimer = tCfg.geyserPulseIntervalSec;
          sim.events.push({
            type: 'geyser_eruption',
            id: t.id,
            x: t.x,
            y: t.y + 0.2,
            z: t.z,
          });
        }

        const gR2 = tCfg.geyserRechargeRadiusM * tCfg.geyserRechargeRadiusM;
        for (let bi = 0; bi < pool.activeList.length; bi++) {
          const ball = pool.activeList[bi];
          if (!ball.active || ball.state === SNOWBALL_STATES.EXPLODING || ball.state === SNOWBALL_STATES.REHEATING) continue;
          const dx = ball.position.x - t.x;
          const dz = ball.position.z - t.z;
          if (dx * dx + dz * dz <= gR2) {
            if (ball.heat < ball.maxHeat - 0.5) {
              ball.heat = ball.maxHeat;
              sim.events.push({
                type: 'geyser_recharge',
                geyserId: t.id,
                ballId: ball.id,
                x: ball.position.x,
                y: ball.position.y + ball.radius,
                z: ball.position.z,
              });
            }
          }
        }
        continue;
      }

      // 3) 해동된 미니 열기 오토마톤 (Thermal Roll-Bot): 자율 보조 마스코트 (배고픔·파업 0%)
      if (t.type === 'roll_bot') {
        this._updateRollBot(t, dt, sim);
      }
    }
  }

  _updateRollBot(bot, dt, sim) {
    const tCfg = BALANCE.treasures;
    if (bot.hopTimer > 0) bot.hopTimer = Math.max(0, bot.hopTimer - dt);
    if (bot.nudgeCooldown > 0) bot.nudgeCooldown = Math.max(0, bot.nudgeCooldown - dt);

    if (bot.celebrateTimer > 0) {
      bot.celebrateTimer = Math.max(0, bot.celebrateTimer - dt);
      bot.yaw += dt * 4.5;
      bot.y = sim.getSnowSurfaceY(bot.x, bot.z);
      return;
    }

    // 멈춰 식어버린 눈덩이 탐색 (FREE_ROLLING 중 속도가 느리거나 식어가는 구슬 우선)
    let targetBall = null;
    let bestScore = Infinity;
    const balls = sim.snowballPool.activeList;
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i];
      if (!b.active || b.state !== SNOWBALL_STATES.FREE_ROLLING) continue;
      const spd = Math.hypot(b.velocity.x, b.velocity.z);
      if (spd > tCfg.rollBotIdleBallMaxSpeed && b.getHeatRatio() > 0.55) continue;
      const d = Math.hypot(b.position.x - bot.x, b.position.z - bot.z);
      if (d > tCfg.rollBotSeekRangeM * 1.8) continue;
      const score = d - (spd < 0.4 ? 12 : 0) - (1 - b.getHeatRatio()) * 8;
      if (score < bestScore) {
        bestScore = score;
        targetBall = b;
      }
    }

    let goalX, goalZ, moveSpeed;
    if (targetBall) {
      bot.targetBallId = targetBall.id;
      goalX = targetBall.position.x;
      goalZ = targetBall.position.z;
      moveSpeed = tCfg.rollBotSpeed;
    } else {
      bot.targetBallId = null;
      // 할 일이 없으면 플레이어 또는 홈 주변을 즐겁게 순찰
      bot.patrolPhase += dt * 0.75;
      const p = sim.state.player;
      const distPlayer = Math.hypot(p.x - bot.x, p.z - bot.z);
      const anchorX = distPlayer < 45 ? p.x : bot.homeX;
      const anchorZ = distPlayer < 45 ? p.z : bot.homeZ;
      goalX = anchorX + Math.cos(bot.patrolPhase) * 4.6;
      goalZ = anchorZ + Math.sin(bot.patrolPhase) * 4.6;
      moveSpeed = tCfg.rollBotSpeed * 0.62;
    }

    const dx = goalX - bot.x;
    const dz = goalZ - bot.z;
    const dist = Math.hypot(dx, dz);

    if (dist > 0.25) {
      const nx = dx / dist;
      const nz = dz / dist;
      const step = Math.min(dist, moveSpeed * dt);
      bot.x = Math.max(-PLAYER.worldBound + 1, Math.min(PLAYER.worldBound - 1, bot.x + nx * step));
      bot.z = Math.max(-PLAYER.worldBound + 1, Math.min(PLAYER.worldBound - 1, bot.z + nz * step));
      bot.wheelAngle += step / 0.32;

      const targetYaw = Math.atan2(nx, nz);
      let diff = targetYaw - bot.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      bot.yaw += diff * Math.min(1, dt * 8.5);
    }

    bot.y = sim.getSnowSurfaceY(bot.x, bot.z);

    // 눈덩이에 도달하면 가장 가까운 재점화 화로 / 분열 게이트 / 플레이어 방향으로 통통 밀어줌
    if (targetBall && bot.nudgeCooldown <= 0) {
      const bd = Math.hypot(targetBall.position.x - bot.x, targetBall.position.z - bot.z);
      if (bd <= targetBall.radius + 1.05) {
        const dest = this._findBestPushDestination(targetBall, sim);
        const pdx = dest.x - targetBall.position.x;
        const pdz = dest.z - targetBall.position.z;
        const plen = Math.hypot(pdx, pdz) || 1;
        const pushSpd = tCfg.rollBotNudgeSpeed;

        targetBall.velocity.set((pdx / plen) * pushSpd, 0, (pdz / plen) * pushSpd);
        targetBall.heat = Math.min(targetBall.maxHeat, targetBall.heat + targetBall.maxHeat * 0.22);
        targetBall.idleSec = 0;
        targetBall.fromCourse = true;

        bot.nudgeCooldown = 1.35;
        bot.hopTimer = 0.45;
        bot.yaw = Math.atan2(pdx, pdz);

        sim.events.push({
          type: 'rollbot_nudge',
          botId: bot.id,
          ballId: targetBall.id,
          x: targetBall.position.x,
          y: targetBall.position.y + targetBall.radius,
          z: targetBall.position.z,
        });
      }
    }
  }

  _findBestPushDestination(ball, sim) {
    // 1순위: 가장 가까운 재점화 화로(collector_hearth), 2순위: 분열 게이트/점프 램프, 3순위: 플레이어
    let best = null;
    let bestScore = Infinity;
    const items = sim.contraptions.items;
    for (let i = 0; i < items.length; i++) {
      const c = items[i];
      if (c.type !== 'collector_hearth' && c.type !== 'split_gate' && c.type !== 'launch_ramp') continue;
      const d = Math.hypot(c.x - ball.position.x, c.z - ball.position.z);
      if (d < 1.5 || d > 90) continue;
      const priorityBias = c.type === 'collector_hearth' ? 0 : c.type === 'split_gate' ? 6 : 12;
      const score = d + priorityBias;
      if (score < bestScore) {
        bestScore = score;
        best = { x: c.x, z: c.z };
      }
    }
    if (best) return best;
    return { x: sim.state.player.x, z: sim.state.player.z };
  }

  serialize() {
    return this.items
      .filter((t) => t.unlocked || t.thawProgress > 0.05)
      .map((t) => ({
        id: t.id,
        unlocked: t.unlocked,
        thawProgress: t.thawProgress,
        x: t.x,
        z: t.z,
      }));
  }

  deserialize(list) {
    this.reset();
    if (!Array.isArray(list)) return;
    for (const raw of list) {
      const item = this.getById(raw?.id);
      if (!item) continue;
      item.unlocked = Boolean(raw.unlocked);
      item.thawProgress = item.unlocked ? 1 : Number(raw.thawProgress) || 0;
      if (item.type === 'roll_bot' && item.unlocked) {
        if (Number.isFinite(raw.x)) item.x = raw.x;
        if (Number.isFinite(raw.z)) item.z = raw.z;
      }
    }
  }
}

// ── 브라우저 Three.js 18개 매립 보물 & 신규 1륜 Thermal Roll-Bot 뷰 ──────────

function createShimmerTexture(THREE) {
  const s = 64;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(s / 2, s / 2, 2, s / 2, s / 2, s / 2);
  g.addColorStop(0.0, 'rgba(255, 252, 224, 0.95)');
  g.addColorStop(0.35, 'rgba(255, 200, 96, 0.52)');
  g.addColorStop(1.0, 'rgba(255, 160, 40, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 손그림 스팀펑크 1륜 바퀴형 증기 오토마톤 (Thermal Roll-Bot) 프로시저럴 PBR 메시 */
function createRollBotMesh(THREE) {
  const root = new THREE.Group();
  const mats = getSteampunkMaterials(THREE);

  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0xffe084,
    emissive: new THREE.Color(0xff9824),
    emissiveIntensity: 3.0,
    roughness: 0.2,
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: 0xffaa24,
    emissive: new THREE.Color(0xff5a08),
    emissiveIntensity: 2.6,
    roughness: 0.25,
  });

  // 1륜 자이로 주철/황동 바퀴
  const wheelGroup = new THREE.Group();
  wheelGroup.position.set(0, 0.34, 0);
  const tire = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.095, 10, 18), mats.darkIron);
  tire.rotation.y = Math.PI * 0.5;
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.24, 10), mats.agedBrass);
  hub.rotation.z = Math.PI * 0.5;
  const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.36, 8), mats.castIron);
  axle.rotation.z = Math.PI * 0.5;
  wheelGroup.add(tire, hub, axle);
  root.add(wheelGroup);

  // 둥글고 귀여운 리벳 구리 증기 보일러 몸통
  const bodyGroup = new THREE.Group();
  bodyGroup.position.set(0, 0.88, 0);

  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.46, 16, 12), mats.copper);
  torso.scale.set(1.0, 0.96, 0.96);
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.055, 8, 18), mats.agedBrass);
  belt.rotation.x = Math.PI * 0.5;
  belt.position.y = -0.04;
  const bellyWindow = new THREE.Mesh(new THREE.CircleGeometry(0.16, 12), glowMat);
  bellyWindow.position.set(0, -0.06, 0.44);
  const bellyRim = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.028, 6, 14), mats.agedBrass);
  bellyRim.position.set(0, -0.06, 0.43);

  // 앞 얼굴 주철 바이저 & 따뜻한 황금 발광 두 눈
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.19, 0.14), mats.darkIron);
  visor.position.set(0, 0.16, 0.38);
  const leftEye = new THREE.Mesh(new THREE.SphereGeometry(0.052, 10, 8), eyeMat);
  leftEye.position.set(-0.11, 0.16, 0.45);
  const rightEye = new THREE.Mesh(new THREE.SphereGeometry(0.052, 10, 8), eyeMat);
  rightEye.position.set(0.11, 0.16, 0.45);

  // 머리 위 황동 굴뚝 + 미니 압력 게이지
  const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.08, 0.48, 10), mats.agedBrass);
  chimney.position.set(0, 0.56, -0.06);
  const chimneyRim = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.032, 6, 12), mats.castIron);
  chimneyRim.rotation.x = Math.PI * 0.5;
  chimneyRim.position.set(0, 0.80, -0.06);
  const backGauge = buildPressureGauge(THREE, 0.11);
  backGauge.position.set(0, 0.12, -0.46);
  backGauge.rotation.y = Math.PI;

  // 눈덩이를 밀어주는 앞쪽 주철/황동 범퍼 팔 2개
  const arms = new THREE.Group();
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.12, 0.34), mats.castIron);
    arm.position.set(side * 0.46, -0.08, 0.22);
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 10), mats.agedBrass);
    pad.rotation.x = Math.PI * 0.5;
    pad.position.set(side * 0.44, -0.08, 0.41);
    arms.add(arm, pad);
  }

  bodyGroup.add(torso, belt, bellyWindow, bellyRim, visor, leftEye, rightEye, chimney, chimneyRim, backGauge, arms);
  root.add(bodyGroup);

  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });

  return { root, wheelGroup, bodyGroup, arms, totalHeight: 1.72 };
}

function createAncientCoreMesh(THREE) {
  const root = new THREE.Group();
  const mats = getSteampunkMaterials(THREE);
  const crystalMat = new THREE.MeshStandardMaterial({
    color: 0xffd966,
    emissive: new THREE.Color(0xff7a12),
    emissiveIntensity: 3.1,
    roughness: 0.22,
    metalness: 0.15,
  });

  const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.90, 0.48, 8), mats.stone);
  ped.position.y = 0.24;
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.06, 6, 16), mats.castIron);
  collar.rotation.x = Math.PI * 0.5;
  collar.position.y = 0.48;
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.54, 0), crystalMat);
  crystal.position.y = 1.28;
  const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.055, 8, 22), mats.agedBrass);
  ring1.position.y = 1.28;
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.66, 0.048, 8, 18), mats.copper);
  ring2.position.y = 1.28;
  ring2.rotation.x = Math.PI * 0.5;

  root.add(ped, collar, crystal, ring1, ring2);
  root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { root, crystal, ring1, ring2, crystalMat, totalHeight: 1.94 };
}

function createGeyserMesh(THREE) {
  const root = new THREE.Group();
  const mats = getSteampunkMaterials(THREE);
  const ventMat = new THREE.MeshStandardMaterial({
    color: 0xffcc70,
    emissive: new THREE.Color(0xff7e18),
    emissiveIntensity: 2.6,
    roughness: 0.3,
  });

  const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 1.44, 1.05, 10), mats.stone);
  cone.position.y = 0.52;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.15, 8, 16), mats.castIron);
  rim.rotation.x = Math.PI * 0.5;
  rim.position.y = 1.02;
  const brassBand = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.06, 6, 16), mats.agedBrass);
  brassBand.rotation.x = Math.PI * 0.5;
  brassBand.position.y = 0.72;
  const throat = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.46, 0.22, 10), ventMat);
  throat.position.y = 0.96;

  root.add(cone, rim, brassBand, throat);
  root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { root, ventMat, totalHeight: 1.24 };
}

export class BuriedTreasureView {
  constructor(THREE, scene, sim) {
    this.THREE = THREE;
    this.scene = scene;
    this.sim = sim;
    this.shimmerTex = createShimmerTexture(THREE);
    this.entries = new Map();

    const iceMatBase = new THREE.MeshStandardMaterial({
      color: 0xaee2ff,
      roughness: 0.2,
      metalness: 0.1,
      transparent: true,
      opacity: 0.52,
      flatShading: true,
    });

    for (const item of sim.treasures.items) {
      const holder = new THREE.Group();
      let parts;
      if (item.type === 'ancient_core') parts = createAncientCoreMesh(THREE);
      else if (item.type === 'geothermal_geyser') parts = createGeyserMesh(THREE);
      else parts = createRollBotMesh(THREE);

      holder.add(parts.root);

      // 잠김 상태의 얼음 봉인 껍질
      const iceShell = new THREE.Mesh(new THREE.DodecahedronGeometry(0.88, 0), iceMatBase.clone());
      iceShell.position.y = parts.totalHeight * 0.52;
      iceShell.scale.set(1.05, 0.85, 1.05);
      holder.add(iceShell);

      // 눈 위로 15~25% 삐져나온 부분을 은은히 반짝이게 하는 비콘 스프라이트
      const shimmerColor = item.type === 'ancient_core' ? 0xffcb52 : item.type === 'geothermal_geyser' ? 0x7ef2ff : 0xff9a44;
      const shimmerMat = new THREE.SpriteMaterial({
        map: this.shimmerTex,
        color: shimmerColor,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const shimmer = new THREE.Sprite(shimmerMat);
      shimmer.position.y = parts.totalHeight + 0.18;
      shimmer.scale.setScalar(1.35);
      holder.add(shimmer);

      this.scene.add(holder);
      this.entries.set(item.id, { holder, parts, iceShell, shimmer, shimmerMat });
    }
  }

  update(dt, elapsedSec, spawnParticle) {
    const p = this.sim.state.player;
    const viewR2 = (BALANCE.world.viewRadiusM + 25) * (BALANCE.world.viewRadiusM + 25);

    for (const item of this.sim.treasures.items) {
      const entry = this.entries.get(item.id);
      if (!entry) continue;

      const d2 = (item.x - p.x) * (item.x - p.x) + (item.z - p.z) * (item.z - p.z);
      if (d2 > viewR2) {
        entry.holder.visible = false;
        continue;
      }
      entry.holder.visible = true;

      const { holder, parts, iceShell, shimmer, shimmerMat } = entry;

      if (!item.unlocked) {
        // 눈 표면 위로 정확히 15~25%(평균 21%)만 삐져나오도록 위치 계산
        const initD = getInitialSnowDepthAt(item.homeX, item.homeZ);
        const thawedBaseY = getGroundElevation(item.homeX, item.homeZ) + getTerrainSurfaceOffset(0, initD).lift;
        const snowY = this.sim.getSnowSurfaceY(item.homeX, item.homeZ);
        const visibleFrac = 0.21 + item.thawProgress * 0.45;
        const baseY = Math.max(thawedBaseY, snowY - parts.totalHeight * (1 - visibleFrac));
        holder.position.set(item.homeX, baseY, item.homeZ);
        holder.rotation.y = item.yaw;

        iceShell.visible = true;
        iceShell.material.opacity = Math.max(0.15, 0.56 * (1 - item.thawProgress * 0.75));
        iceShell.scale.setScalar(1 - item.thawProgress * 0.25);

        shimmer.visible = true;
        const pulse = 0.52 + 0.35 * Math.sin(elapsedSec * 3.4 + item.index * 1.7);
        shimmerMat.opacity = pulse;
        shimmer.scale.setScalar(1.1 + 0.45 * pulse);
        continue;
      }

      // 해동 완료! (지면 음각 오프셋에 정확히 안착)
      iceShell.visible = false;

      if (item.type === 'ancient_core') {
        const initD = getInitialSnowDepthAt(item.homeX, item.homeZ);
        const thawedY = getGroundElevation(item.homeX, item.homeZ) + getTerrainSurfaceOffset(0, initD).lift;
        holder.position.set(item.homeX, thawedY, item.homeZ);
        parts.crystal.rotation.y = elapsedSec * 1.8 + item.index;
        parts.crystal.position.y = 1.28 + Math.sin(elapsedSec * 2.8 + item.index) * 0.1;
        parts.ring1.rotation.x = elapsedSec * 1.3;
        parts.ring1.rotation.y = elapsedSec * 0.9;
        parts.ring2.rotation.z = -elapsedSec * 1.6;
        parts.crystalMat.emissiveIntensity = 2.6 + 0.5 * Math.sin(elapsedSec * 5.2);
        shimmer.visible = true;
        shimmerMat.opacity = 0.35;
        shimmer.scale.setScalar(1.6);
      } else if (item.type === 'geothermal_geyser') {
        const initD = getInitialSnowDepthAt(item.homeX, item.homeZ);
        const thawedY = getGroundElevation(item.homeX, item.homeZ) + getTerrainSurfaceOffset(0, initD).lift;
        holder.position.set(item.homeX, thawedY, item.homeZ);
        parts.ventMat.emissiveIntensity = 2.0 + 0.8 * Math.sin(elapsedSec * 6.5 + item.index);
        shimmer.visible = false;
      } else if (item.type === 'roll_bot') {
        const hopY = item.hopTimer > 0 ? Math.sin((item.hopTimer / 0.45) * Math.PI) * 0.58 : 0;
        const celebY = item.celebrateTimer > 0 ? Math.abs(Math.sin(elapsedSec * 12)) * 0.52 : 0;
        holder.position.set(item.x, item.y + hopY + celebY, item.z);
        holder.rotation.y = item.yaw;
        parts.wheelGroup.rotation.x = item.wheelAngle;
        parts.bodyGroup.rotation.z = Math.sin(elapsedSec * 6.5 + item.index) * 0.06;
        parts.bodyGroup.rotation.x = item.targetBallId ? 0.12 : 0;
        shimmer.visible = false;

        // 굴뚝 미니 증기 뿜뿜
        if (spawnParticle && Math.random() < dt * 7.5) {
          spawnParticle({
            x: item.x,
            y: item.y + hopY + 1.65,
            z: item.z,
            vx: (Math.random() - 0.5) * 0.35,
            vy: 1.2 + Math.random() * 0.8,
            vz: (Math.random() - 0.5) * 0.35,
            gravity: 0.4,
            scale: 0.34,
            maxLife: 0.55,
            color: 0xf0f6ff,
          });
        }
      }
    }
  }
}
