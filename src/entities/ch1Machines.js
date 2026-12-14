/**
 * SNOWBOUND HEARTH — Ch.1 소형 기계 시뮬레이션 (DOM·WebGL 없음, Node QA 공용)
 *
 * 1. 열기 말뚝 (heat_stake)        둘레 눈을 천천히 녹이고, 강화하면 바닥을 데워 빠른 길을 만든다
 * 2. 간이 화물 썰매 (hand_sled)    동결 덩어리를 싣고 밧줄로 끌려온다. 예열 스키드는 지나간 길을 녹인다
 * 3. 태엽식 탐지 핀 (clockwork_pinger) 태엽이 도는 동안 흙무덤을 빛기둥으로 짚고 땅에 균열을 낸다
 * 4. 자석 고철 수거기 (scrap_sweeper) 떨어진 덩어리를 쟁반으로 끌어모으고, 때리면 자성 충격파로 얇은 눈을 턴다
 * 5. 스프링 투석 발판 (spring_kicker) 올라온 눈덩이를 화살표 쪽으로 튕겨 보낸다 (착탄은 game.js 눈덩이 물리)
 * 6. 중계 증기 말뚝 (relay_valve)    보일러에서 배관으로 이어지면 그 자리에서 탱크를 비울 수 있다
 *
 * 보유 수(owned)에서 설치 수를 뺀 것이 가방에 든 수다. 설치와 회수는 무료다.
 */

import {
  BALANCE,
  CH1_MACHINES,
  getHeatStakeGroundSpeedMult,
  getHeatStakeInterval,
  getHeatStakeMeltRate,
  getHeatStakeRadius,
  getKickerFanAnglesRad,
  getKickerLaunchVelocity,
  getKickerPreheatRatio,
  getKickerSplitCount,
  getKickerSplitRadius,
  getMachineDef,
  getPingerPulseSec,
  getPingerRadius,
  getPingerSpringSec,
  getRelayLinkRange,
  getRelayWarmLineSpeedMult,
  getRelayWarmRate,
  getSledCapacity,
  getSledSkidTrail,
  getSweeperPulseThinDepth,
  getSweeperRadius,
} from '../data/balance.js?v=78';
import { PLAYER, WORLD } from '../config.js?v=78';
import { SNOWBALL_STATES } from './snowball.js?v=78';
import { findBlockingLandmark, isOnOutpostFloor, resolveCircleAgainstLandmarks } from '../data/worldColliders.js?v=78';

const MACHINE_TYPES = CH1_MACHINES.map((m) => m.id);

/** 놓을 때 종류마다 붙는 상태 */
const INITIAL_FIELDS = {
  heat_stake: () => ({ pulseSec: 0, thawRatio: 0, warmth: 0 }),
  hand_sled: () => ({ chunks: [], skidAccumM: 0, speed: 0 }),
  clockwork_pinger: () => ({ springSec: 0, springTotalSec: 0, pulseSec: 0, windAnimSec: 0 }),
  scrap_sweeper: () => ({ cooldownSec: 0, rushSec: 0, pullCount: 0 }),
  spring_kicker: () => ({ kickSec: 0 }),
  relay_valve: () => ({ link: null, warmSec: 0 }), // link: 앞쪽 연결점 { id, x, z } (끊겼으면 null)
};

/** 점 (x, z)에서 선분까지의 거리 */
function distToSegment(x, z, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export class Ch1MachineManager {
  constructor() {
    this.clear();
  }

  clear() {
    this.items = [];
    this.nextId = 1;
    this.owned = Object.fromEntries(MACHINE_TYPES.map((t) => [t, 0]));
    this.pullingId = null;
    this._linkRange = -1; // 배관을 이을 때 쓴 연결 거리. 음수면 다시 잇는다
  }

  getById(id) {
    return this.items.find((m) => m.id === id) || null;
  }

  countPlaced(type) {
    return this.items.reduce((n, m) => n + (m.type === type ? 1 : 0), 0);
  }

  /** 가방에 든 수 */
  getStock(type) {
    return (this.owned[type] || 0) - this.countPlaced(type);
  }

  getSled() {
    return this.items.find((m) => m.type === 'hand_sled') || null;
  }

  getPulledSled() {
    return this.pullingId === null ? null : this.getById(this.pullingId);
  }

  /** 설치 가능 여부. ignoreId는 옮기는 중인 기계 자신 */
  validatePlacement(type, x, z, ignoreId = null) {
    const def = getMachineDef(type);
    if (!def) return { valid: false, reason: 'invalid_type' };
    const limit = PLAYER.worldBound - def.footprintM - 1;
    if (Math.abs(x) > limit || Math.abs(z) > limit) return { valid: false, reason: 'out_of_bounds' };
    if (Math.hypot(x - WORLD.hearthPos.x, z - WORLD.hearthPos.z) < BALANCE.hearth.colliderRadiusM + def.footprintM + 0.3) {
      return { valid: false, reason: 'blocked_hearth' };
    }
    // 썰매는 해동로 옆 바닥에도 세울 수 있다
    if (findBlockingLandmark(x, z, def.footprintM) || (type !== 'hand_sled' && isOnOutpostFloor(x, z, def.footprintM * 0.5))) {
      return { valid: false, reason: 'blocked_landmark' };
    }
    for (const other of this.items) {
      if (other.id === ignoreId) continue;
      if (Math.hypot(x - other.x, z - other.z) < def.footprintM + getMachineDef(other.type).footprintM + BALANCE.machines.spacingM) {
        return { valid: false, reason: 'blocked_machine' };
      }
    }
    return { valid: true, reason: 'ok' };
  }

  /** 가방에서 하나 꺼내 놓는다 (가방이 비었으면 null) */
  place(type, x, z, yaw, y = 0) {
    if (!getMachineDef(type) || this.getStock(type) <= 0) return null;
    const item = { id: this.nextId++, type, x, y, z, yaw, ...INITIAL_FIELDS[type]() };
    this.items.push(item);
    this._linkRange = -1;
    return item;
  }

  /** 설치한 기계를 가방으로 되돌린다. 짐이 실린 썰매는 되돌릴 수 없다 */
  recall(id) {
    const item = this.getById(id);
    if (!item) return { recalled: false, reason: 'not_found' };
    if (item.chunks?.length > 0) return { recalled: false, reason: 'sled_loaded', item };
    if (this.pullingId === id) this.pullingId = null;
    this.items.splice(this.items.indexOf(item), 1);
    this._linkRange = -1;
    return { recalled: true, item };
  }

  /** 시선이 닿는 기계 */
  findTargeted(ox, oy, oz, dx, dy, dz, maxRange = BALANCE.machines.recallRangeM) {
    let best = null;
    let bestScore = Infinity;
    for (const m of this.items) {
      const r = getMachineDef(m.type).footprintM + 0.35;
      const rx = m.x - ox;
      const ry = m.y + 0.6 - oy;
      const rz = m.z - oz;
      const proj = rx * dx + ry * dy + rz * dz;
      if (proj < 0.2 || proj > maxRange) continue;
      const perp = Math.hypot(rx - dx * proj, (ry - dy * proj) * 0.6, rz - dz * proj);
      if (perp > r) continue;
      const score = proj + perp * 1.4;
      if (score < bestScore) {
        bestScore = score;
        best = m;
      }
    }
    return best;
  }

  /** 이 자리가 데워진 지열 바닥이나 방열 통로면 { speedMult }, 아니면 null. 겹치면 빠른 쪽 */
  getWarmGroundAt(x, z, upgrades, snowGrid) {
    let speedMult = 0;
    const stakeLv = upgrades.heatStake_warmGround || 0;
    const r = getHeatStakeRadius(upgrades.heatStake_radius || 0);
    if (stakeLv >= 1 && this.items.some((m) => m.type === 'heat_stake' && m.warmth >= 1 && Math.hypot(x - m.x, z - m.z) <= r)) {
      speedMult = getHeatStakeGroundSpeedMult(stakeLv);
    }
    const lineLv = upgrades.relay_warmLine || 0;
    if (lineLv >= 1 && this.isOnRelayLine(x, z, upgrades) && snowGrid.getDepthAtWorld(x, z) <= BALANCE.machines.relay_valve.warmMaxDepthM) {
      speedMult = Math.max(speedMult, getRelayWarmLineSpeedMult(lineLv));
    }
    return speedMult > 0 ? { speedMult } : null;
  }

  // ── 열기 말뚝 ────────────────────────────────────────────────────────────

  _updateStake(m, dt, sim) {
    const up = sim.state.upgrades;
    const radius = getHeatStakeRadius(up.heatStake_radius || 0);
    const interval = getHeatStakeInterval(up.heatStake_speed || 0);
    m.pulseSec += dt;
    if (m.pulseSec >= interval) {
      sim.snowGrid.meltCircle(m.x, m.z, radius, getHeatStakeMeltRate(up.heatStake_speed || 0) * m.pulseSec);
      m.pulseSec = 0;
      m.thawRatio = sim.snowGrid.getLocalThawRatio(m.x, m.z, radius);
    }
    const s = BALANCE.machines.heat_stake;
    if ((up.heatStake_warmGround || 0) < 1) m.warmth = 0;
    else if (m.thawRatio >= s.warmThawRatio) m.warmth = Math.min(1, m.warmth + dt / s.warmUpSec);
  }

  // ── 화물 썰매 ────────────────────────────────────────────────────────────

  /** 손잡이(썰매 앞쪽) 위치 */
  getSledHandle(sled) {
    const d = BALANCE.machines.hand_sled.footprintM;
    return { x: sled.x + Math.sin(sled.yaw) * d, z: sled.z + Math.cos(sled.yaw) * d };
  }

  _updateSled(m, dt, sim) {
    const s = BALANCE.machines.hand_sled;
    m.speed = 0;
    if (this.pullingId !== m.id || dt <= 0) return;
    const p = sim.state.player;
    const dx = p.x - m.x;
    const dz = p.z - m.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= s.ropeM) return;

    const step = dist - s.ropeM;
    const fromX = m.x;
    const fromZ = m.z;
    let x = m.x + (dx / dist) * step;
    let z = m.z + (dz / dist) * step;
    const hx = x - WORLD.hearthPos.x;
    const hz = z - WORLD.hearthPos.z;
    const hd = Math.hypot(hx, hz);
    const minH = BALANCE.hearth.colliderRadiusM + s.footprintM * 0.7;
    if (hd < minH && hd > 1e-4) {
      x = WORLD.hearthPos.x + (hx / hd) * minH;
      z = WORLD.hearthPos.z + (hz / hd) * minH;
    }
    const res = resolveCircleAgainstLandmarks(x, z, s.footprintM * 0.7);
    m.x = res.x;
    m.z = res.z;
    m.yaw += wrapAngle(Math.atan2(dx, dz) - m.yaw) * (1 - Math.exp(-s.turnPerSec * dt));

    const moved = Math.hypot(m.x - fromX, m.z - fromZ);
    m.speed = moved / dt;
    if (Math.hypot(p.x - m.x, p.z - m.z) > s.ropeM + s.snagM) {
      this.pullingId = null;
      sim.events.push({ type: 'sled_snagged', x: m.x, y: m.y, z: m.z });
      return;
    }

    const trail = getSledSkidTrail(sim.state.upgrades.sled_heatedSkids || 0);
    if (!trail.enabled) return;
    m.skidAccumM += moved;
    if (m.skidAccumM < s.skidStepM) return;
    m.skidAccumM = 0;
    const area = sim.meltForTank(m.x, m.z, trail.widthM * 0.5, trail.meltDepth);
    sim._collectMeltwater(area, m.x, m.z);
  }

  // ── 태엽식 탐지 핀 ───────────────────────────────────────────────────────

  windPinger(m, upgrades) {
    m.springTotalSec = getPingerSpringSec(upgrades.pinger_spring || 0);
    m.springSec = m.springTotalSec;
    m.windAnimSec = BALANCE.machines.clockwork_pinger.windSec;
    m.pulseSec = m.windAnimSec; // 다 감은 뒤 첫 파동
  }

  /** 도는 탐지 핀의 파동이 닿는 자리의 지층 균열 레벨 (없으면 0) */
  getFractureLevelAt(x, z, upgrades) {
    const level = upgrades.pinger_fracture || 0;
    if (level < 1) return 0;
    const r = getPingerRadius(upgrades.pinger_radius || 0);
    return this.items.some((m) => m.type === 'clockwork_pinger' && m.springSec > 0 && Math.hypot(x - m.x, z - m.z) <= r) ? level : 0;
  }

  _updatePinger(m, dt, sim) {
    m.windAnimSec = Math.max(0, m.windAnimSec - dt);
    if (m.springSec <= 0) return;
    const s = BALANCE.machines.clockwork_pinger;
    const up = sim.state.upgrades;
    m.springSec = Math.max(0, m.springSec - dt);
    m.pulseSec -= dt;
    if (m.pulseSec <= 0) {
      const period = getPingerPulseSec(up.pinger_spring || 0);
      const radius = getPingerRadius(up.pinger_radius || 0);
      m.pulseSec = period;
      const found = sim.scrapMounds.triggerRadarPing(m.x, m.z, radius, s.maxBeacons, period * s.beaconHoldRatio);
      sim.events.push({ type: 'pinger_pulse', id: m.id, x: m.x, y: m.y, z: m.z, radius, count: found.length });
    }
    if (m.springSec <= 0) sim.events.push({ type: 'pinger_stopped', id: m.id, x: m.x, y: m.y, z: m.z });
  }

  // ── 자석 고철 수거기 ─────────────────────────────────────────────────────

  /** 이 자리에 자력이 닿는 가장 가까운 수거기 (없으면 null) */
  getSweeperAt(x, z, upgrades) {
    let best = null;
    let bestD = getSweeperRadius(upgrades.sweeper_radius || 0);
    for (const m of this.items) {
      if (m.type !== 'scrap_sweeper') continue;
      const d = Math.hypot(x - m.x, z - m.z);
      if (d <= bestD) {
        best = m;
        bestD = d;
      }
    }
    return best;
  }

  /** 떨어진 덩어리를 자기 쟁반 둘레로 끌어다 늘어놓는다 */
  _updateSweeper(m, dt, sim) {
    const s = BALANCE.machines.scrap_sweeper;
    m.cooldownSec = Math.max(0, m.cooldownSec - dt);
    m.rushSec = Math.max(0, m.rushSec - dt);
    m.pullCount = 0;
    const step = (m.rushSec > 0 ? s.pulsePullSpeedMps : s.pullSpeedMps) * dt;
    let slot = 0;
    for (const c of sim.state.droppedChunks) {
      if (this.getSweeperAt(c.x, c.z, sim.state.upgrades) !== m) continue;
      c.swept = true;
      const a = m.yaw + (slot++ / s.traySlots) * Math.PI * 2;
      const dx = m.x + Math.sin(a) * s.trayRadiusM - c.x;
      const dz = m.z + Math.cos(a) * s.trayRadiusM - c.z;
      const d = Math.hypot(dx, dz);
      if (d < 1e-3) continue;
      const k = Math.min(1, step / d);
      c.x += dx * k;
      c.z += dz * k;
      m.pullCount++;
    }
  }

  /** 수거기를 때렸을 때. 충격파가 나가면 { pulsed: true, area, count } */
  strikeSweeper(m, sim) {
    const up = sim.state.upgrades;
    const level = up.sweeper_pulse || 0;
    const at = { id: m.id, x: m.x, y: m.y, z: m.z };
    if (level < 1 || m.cooldownSec > 0) {
      const reason = level < 1 ? 'locked' : 'cooldown';
      sim.events.push({ type: 'sweeper_clang', ...at, reason, remainingSec: m.cooldownSec });
      return { pulsed: false, reason };
    }
    const s = BALANCE.machines.scrap_sweeper;
    const radius = getSweeperRadius(up.sweeper_radius || 0);
    m.cooldownSec = s.pulseCooldownSec;
    m.rushSec = s.pulsePullSec;
    const area = sim.snowGrid.clearThinSnow(m.x, m.z, radius, getSweeperPulseThinDepth(level));
    sim._collectMeltwater(area, m.x, m.z, { burst: true });
    const count = sim.state.droppedChunks.filter((c) => this.getSweeperAt(c.x, c.z, up) === m).length;
    sim.events.push({ type: 'sweeper_pulse', ...at, radius, area, count });
    return { pulsed: true, area, count };
  }

  // ── 스프링 투석 발판 ─────────────────────────────────────────────────────

  /** 발판에 올라온 눈덩이를 튕겨 보낸다. 분열 갈퀴가 있으면 부채꼴로 쪼갠다 */
  _updateKicker(m, dt, sim) {
    const s = BALANCE.machines.spring_kicker;
    m.kickSec = Math.max(0, m.kickSec - dt);
    if (sim.getTankPressure().isBlocked) return; // 착탄한 물을 담을 자리가 없다
    for (const ball of sim.snowballPool.activeList.slice()) {
      const state = ball.state;
      if (state !== SNOWBALL_STATES.FREE_ROLLING && state !== SNOWBALL_STATES.AIRBORNE && state !== SNOWBALL_STATES.HELD_ROLLING) continue;
      if (ball.rampCooldown > 0 || ball.position.y - ball.radius - m.y > s.triggerHeightM) continue;
      if (Math.hypot(ball.position.x - m.x, ball.position.z - m.z) > s.triggerRadiusM + ball.radius * s.triggerBallRatio) continue;
      this._kickBall(m, ball, sim);
    }
  }

  _kickBall(m, ball, sim) {
    const s = BALANCE.machines.spring_kicker;
    const up = sim.state.upgrades;
    if (sim.state.player.heldSnowballId === ball.id) sim.releaseHeldSnowball(false);
    const canSplit = ball.generation < BALANCE.snowball.maxGeneration;
    const count = canSplit ? getKickerSplitCount(up.kicker_splitter || 0) : 1;
    const { horiz, vy } = getKickerLaunchVelocity(up.kicker_tension || 0);
    const radius = getKickerSplitRadius(ball.radius, count);
    const shot = {
      x: m.x, y: m.y + s.launchHeightM + radius, z: m.z, vy, radius,
      heat: Math.min(ball.maxHeat, ball.heat + ball.maxHeat * getKickerPreheatRatio(up.kicker_preheat || 0)),
      maxHeat: ball.maxHeat,
      hitCount: ball.hitCount,
      generation: ball.generation + (count > 1 ? 1 : 0),
      state: SNOWBALL_STATES.AIRBORNE,
      launchedByHammer: true,
      overchargeTimer: ball.overchargeTimer,
      rampLaunched: true,
      kicked: true,
      rampCooldown: s.retriggerSec,
      fromCourse: true,
    };
    const { id } = ball;
    sim.snowballPool.release(ball);
    for (const a of getKickerFanAnglesRad(count)) {
      sim.snowballPool.acquire({ ...shot, vx: Math.sin(m.yaw + a) * horiz, vz: Math.cos(m.yaw + a) * horiz });
    }
    m.kickSec = s.kickSec;
    sim.events.push({ type: 'kicker_launched', id: m.id, ballId: id, splitCount: count, radius, yaw: m.yaw, x: m.x, y: m.y + s.launchHeightM, z: m.z });
  }

  // ── 중계 증기 말뚝 ───────────────────────────────────────────────────────

  /** 보일러에서 가까운 것부터 차례로 이어 붙인다. 말뚝이나 연결 거리가 바뀔 때만 다시 잇는다 */
  _linkRelays(upgrades) {
    const range = getRelayLinkRange(upgrades.relay_range || 0);
    if (range === this._linkRange) return;
    this._linkRange = range;
    const linked = [{ id: 0, x: WORLD.hearthPos.x, z: WORLD.hearthPos.z }];
    const loose = this.items.filter((m) => m.type === 'relay_valve');
    for (const m of loose) m.link = null;
    while (loose.length > 0) {
      let best = null;
      for (const m of loose) {
        for (const node of linked) {
          const d = Math.hypot(m.x - node.x, m.z - node.z);
          if (d <= range && (!best || d < best.d)) best = { m, node, d };
        }
      }
      if (!best) break;
      best.m.link = { id: best.node.id, x: best.node.x, z: best.node.z };
      linked.push(best.m);
      loose.splice(loose.indexOf(best.m), 1);
    }
  }

  isRelayLinked(m, upgrades) {
    this._linkRelays(upgrades);
    return m.link !== null;
  }

  /** 이 자리에 말뚝을 놓으면 이어질 연결점: { x, z, distM, connected } */
  findRelayNode(x, z, upgrades) {
    this._linkRelays(upgrades);
    let best = { x: WORLD.hearthPos.x, z: WORLD.hearthPos.z, distM: Math.hypot(x - WORLD.hearthPos.x, z - WORLD.hearthPos.z) };
    for (const m of this.items) {
      if (m.type !== 'relay_valve' || !m.link) continue;
      const distM = Math.hypot(x - m.x, z - m.z);
      if (distM < best.distM) best = { x: m.x, z: m.z, distM };
    }
    return { ...best, connected: best.distM <= this._linkRange };
  }

  /** 이어진 배관의 옆 폭 안인지 */
  isOnRelayLine(x, z, upgrades) {
    this._linkRelays(upgrades);
    const half = BALANCE.machines.relay_valve.warmHalfWidthM;
    return this.items.some((m) => m.type === 'relay_valve' && m.link && distToSegment(x, z, m.x, m.z, m.link.x, m.link.z) <= half);
  }

  /** 방열 통로: 배관을 따라 눈을 녹여 둔다 (융해수는 남기지 않는다) */
  _updateRelay(m, dt, sim) {
    const up = sim.state.upgrades;
    if (!this.isRelayLinked(m, up) || (up.relay_warmLine || 0) < 1) return;
    const s = BALANCE.machines.relay_valve;
    m.warmSec += dt;
    if (m.warmSec < s.warmPulseSec) return;
    const depth = getRelayWarmRate(up.relay_warmLine) * m.warmSec;
    m.warmSec = 0;
    const steps = Math.max(1, Math.ceil(Math.hypot(m.x - m.link.x, m.z - m.link.z) / s.warmStepM));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      sim.snowGrid.meltCircle(m.x + (m.link.x - m.x) * t, m.z + (m.link.z - m.z) * t, s.warmHalfWidthM, depth);
    }
  }

  // ── 공통 ─────────────────────────────────────────────────────────────────

  update(dt, sim) {
    const settle = Math.min(1, dt * 8);
    for (const m of this.items) {
      if (m.type === 'heat_stake') this._updateStake(m, dt, sim);
      else if (m.type === 'hand_sled') this._updateSled(m, dt, sim);
      else if (m.type === 'clockwork_pinger') this._updatePinger(m, dt, sim);
      else if (m.type === 'scrap_sweeper') this._updateSweeper(m, dt, sim);
      else if (m.type === 'spring_kicker') this._updateKicker(m, dt, sim);
      else this._updateRelay(m, dt, sim);
      m.y += (sim.getSnowSurfaceY(m.x, m.z) - m.y) * settle;
    }
  }

  serialize() {
    return {
      owned: { ...this.owned },
      items: this.items.map(({ type, x, z, yaw, chunks, springSec, warmth }) => ({ type, x, z, yaw, chunks, springSec, warmth })),
    };
  }

  /** readChunks: 저장된 덩어리 목록을 검사해 돌려주는 함수 */
  deserialize(data, sim, readChunks) {
    this.clear();
    const up = sim.state.upgrades;
    for (const type of MACHINE_TYPES) {
      const n = Math.floor(Number(data?.owned?.[type]) || 0);
      this.owned[type] = Math.max(0, Math.min(BALANCE.machines[type].maxOwned, n));
    }
    for (const d of Array.isArray(data?.items) ? data.items : []) {
      if (!Number.isFinite(d?.x) || !Number.isFinite(d?.z)) continue;
      const m = this.place(d.type, d.x, d.z, Number(d.yaw) || 0, sim.getSnowSurfaceY(d.x, d.z));
      if (!m) continue;
      if (m.type === 'heat_stake') m.warmth = d.warmth >= 1 ? 1 : 0;
      if (m.type === 'hand_sled') m.chunks = readChunks(d.chunks).slice(0, getSledCapacity(up.sled_capacity || 0));
      if (m.type === 'clockwork_pinger') {
        m.springTotalSec = getPingerSpringSec(up.pinger_spring || 0);
        m.springSec = Math.max(0, Math.min(m.springTotalSec, Number(d.springSec) || 0));
      }
    }
  }
}
