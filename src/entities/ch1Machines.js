/**
 * SNOWBOUND HEARTH — Ch.1 소형 기계 시뮬레이션 (DOM·WebGL 없음, Node QA 공용)
 *
 * 1. 열기 말뚝 (heat_stake)        둘레 눈을 천천히 녹이고, 강화하면 바닥을 데워 빠른 길을 만든다
 * 2. 간이 화물 썰매 (hand_sled)    동결 덩어리를 싣고 밧줄로 끌려온다. 예열 스키드는 지나간 길을 녹인다
 * 3. 태엽식 탐지 핀 (clockwork_pinger) 태엽이 도는 동안 흙무덤을 빛기둥으로 짚고 땅에 균열을 낸다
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
  getMachineDef,
  getPingerPulseSec,
  getPingerRadius,
  getPingerSpringSec,
  getSledCapacity,
  getSledSkidTrail,
} from '../data/balance.js?v=75';
import { PLAYER, WORLD } from '../config.js?v=75';
import { findBlockingLandmark, isOnOutpostFloor, resolveCircleAgainstLandmarks } from '../data/worldColliders.js?v=75';

const READY_TYPES = CH1_MACHINES.filter((m) => m.ready).map((m) => m.id);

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
    this.owned = Object.fromEntries(READY_TYPES.map((t) => [t, 0]));
    this.pullingId = null;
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
    const item = { id: this.nextId++, type, x, y, z, yaw };
    if (type === 'heat_stake') Object.assign(item, { pulseSec: 0, thawRatio: 0, warmth: 0 });
    if (type === 'hand_sled') Object.assign(item, { chunks: [], skidAccumM: 0, speed: 0 });
    if (type === 'clockwork_pinger') Object.assign(item, { springSec: 0, springTotalSec: 0, pulseSec: 0, windAnimSec: 0 });
    this.items.push(item);
    return item;
  }

  /** 설치한 기계를 가방으로 되돌린다. 짐이 실린 썰매는 되돌릴 수 없다 */
  recall(id) {
    const item = this.getById(id);
    if (!item) return { recalled: false, reason: 'not_found' };
    if (item.chunks?.length > 0) return { recalled: false, reason: 'sled_loaded', item };
    if (this.pullingId === id) this.pullingId = null;
    this.items.splice(this.items.indexOf(item), 1);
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

  // ── 열기 말뚝 ────────────────────────────────────────────────────────────

  /** 이 자리가 데워진 지열 바닥이면 { speedMult }, 아니면 null */
  getWarmGroundAt(x, z, upgrades) {
    const level = upgrades.heatStake_warmGround || 0;
    if (level < 1) return null;
    const r = getHeatStakeRadius(upgrades.heatStake_radius || 0);
    for (const m of this.items) {
      if (m.type === 'heat_stake' && m.warmth >= 1 && Math.hypot(x - m.x, z - m.z) <= r) {
        return { speedMult: getHeatStakeGroundSpeedMult(level) };
      }
    }
    return null;
  }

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
    const area = sim.snowGrid.meltCircle(m.x, m.z, trail.widthM * 0.5, trail.meltDepth);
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

  // ── 공통 ─────────────────────────────────────────────────────────────────

  update(dt, sim) {
    const settle = Math.min(1, dt * 8);
    for (const m of this.items) {
      if (m.type === 'heat_stake') this._updateStake(m, dt, sim);
      else if (m.type === 'hand_sled') this._updateSled(m, dt, sim);
      else this._updatePinger(m, dt, sim);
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
    for (const type of READY_TYPES) {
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
