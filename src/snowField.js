/**
 * SNOWBOUND HEARTH — 10,000,000 m² 희소 청크(Sparse Chunk) 적설 모델
 *
 * - 월드는 32m x 32m 청크로 나누고, 실제로 눈이 녹은 청크만 Float32Array를 할당함.
 *   한 번도 녹지 않은 청크는 메모리 없이 getInitialSnowDepthAt()의 기본 적설(100%)로 계산.
 * - 해빙 면적(meltedAreaM2)과 구역 해빙률(thawRatio)은 셀이 녹는 순간 변화량만 O(1)로 누적.
 * - 세이브는 원래 깊이와 달라진 청크만 Uint16 비율(깊이 / 원래 깊이)로 묶어 저장.
 */

import {
  BALANCE,
  getInitialSnowDepthAt,
  getSnowMeltRateAtDistance,
  getThawMeltRate,
  getWorldSize,
} from './data/balance.js?v=49';
import { WORLD } from './config.js?v=49';

const MELT_EPS = 1e-7;
const BARE_INIT = 0.001;    // 원래 깊이가 이보다 얕으면 처음부터 맨땅
const RATIO_SCALE = 65535;  // 세이브: 깊이 비율을 Uint16으로
const WAVE_BOOST = 1.55;    // 열기 파동 진행 방향 해빙 배율 (기존 값 유지)
const WAVE_SIDE = 0.85;
const WAVE_CONE = 0.85;

function encodeBytes(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function decodeBytes(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export class SparseSnowField {
  constructor() {
    const w = BALANCE.world;
    const { size, half } = getWorldSize();
    this.worldSize = size;
    this.halfSize = half;
    this.chunkSize = w.chunkSizeM;
    this.cellSize = w.cellSizeM;
    this.n = Math.round(w.chunkSizeM / w.cellSizeM);
    this.cellAreaM2 = w.cellSizeM * w.cellSizeM;
    this.totalAreaM2 = w.areaM2;
    this.sampleLimit = Math.floor(half / w.cellSizeM);
    this.chunkMin = Math.floor(-this.sampleLimit / this.n);
    this.chunkMax = Math.floor(this.sampleLimit / this.n);
    this.keyOffset = Math.max(-this.chunkMin, this.chunkMax) + 1;
    this.keyStride = this.keyOffset * 2 + 1;
    this.hx = WORLD.hearthPos.x;
    this.hz = WORLD.hearthPos.z;

    this.chunks = new Map();
    this.dirtyChunks = new Set();
    this.revision = 0;
    this._cacheKey = -1;
    this._cacheChunk = null;
    this.reset();
  }

  reset() {
    this.chunks.clear();
    this.dirtyChunks.clear();
    this._cacheKey = -1;
    this._cacheChunk = null;
    this.meltedAreaM2 = 0;
    this.revision++;

    // 구역 해금용 화로 둘레 표본 (한 번만 셈)
    const pr = BALANCE.world.playableRadiusM;
    this.playableR2 = pr * pr;
    const span = Math.ceil(pr / this.cellSize);
    const hix = Math.round(this.hx / this.cellSize);
    const hiz = Math.round(this.hz / this.cellSize);
    let count = 0;
    let bare = 0;
    for (let iz = hiz - span; iz <= hiz + span; iz++) {
      for (let ix = hix - span; ix <= hix + span; ix++) {
        if (!this._isPlayable(ix, iz)) continue;
        count++;
        if (this.initialAt(ix, iz) <= BARE_INIT) bare++;
      }
    }
    this.playableCount = count;
    this.playableMeltSum = bare;
  }

  // ── 좌표 · 청크 ─────────────────────────────────────────

  key(cx, cz) {
    return (cx + this.keyOffset) * this.keyStride + (cz + this.keyOffset);
  }

  chunkOf(i) {
    return Math.floor(i / this.n);
  }

  _isPlayable(ix, iz) {
    const dx = ix * this.cellSize - this.hx;
    const dz = iz * this.cellSize - this.hz;
    return dx * dx + dz * dz <= this.playableR2;
  }

  _getChunk(cx, cz) {
    const key = this.key(cx, cz);
    if (key === this._cacheKey) return this._cacheChunk;
    const chunk = this.chunks.get(key) || null;
    this._cacheKey = key;
    this._cacheChunk = chunk;
    return chunk;
  }

  _alloc(cx, cz) {
    const { n } = this;
    const depth = new Float32Array(n * n);
    const init = new Float32Array(n * n);
    let alive = 0;
    for (let lz = 0; lz < n; lz++) {
      for (let lx = 0; lx < n; lx++) {
        const d0 = this.initialAt(cx * n + lx, cz * n + lz);
        init[lz * n + lx] = d0;
        depth[lz * n + lx] = d0;
        if (d0 > 0) alive++;
      }
    }
    const chunk = { cx, cz, key: this.key(cx, cz), depth, init, alive };
    this.chunks.set(chunk.key, chunk);
    this._cacheKey = chunk.key;
    this._cacheChunk = chunk;
    return chunk;
  }

  _inWorld(ix, iz) {
    return Math.abs(ix) <= this.sampleLimit && Math.abs(iz) <= this.sampleLimit;
  }

  /** 원래(녹기 전) 적설 깊이 */
  initialAt(ix, iz) {
    return getInitialSnowDepthAt(ix * this.cellSize, iz * this.cellSize, this.hx, this.hz);
  }

  /** 표본 (ix, iz)의 현재 적설 깊이. 미방문 청크는 원래 깊이 */
  depthAt(ix, iz) {
    const cx = Math.floor(ix / this.n);
    const cz = Math.floor(iz / this.n);
    const chunk = this._getChunk(cx, cz);
    if (!chunk) return this.initialAt(ix, iz);
    return chunk.depth[(iz - cz * this.n) * this.n + (ix - cx * this.n)];
  }

  /** 3x3 가중 평균 (해빙 경계 눈벽을 둥글게) */
  getSmoothedDepthAt(ix, iz) {
    const center = this.depthAt(ix, iz);
    const cardinal = this.depthAt(ix, iz - 1) + this.depthAt(ix, iz + 1) + this.depthAt(ix - 1, iz) + this.depthAt(ix + 1, iz);
    const diag = this.depthAt(ix - 1, iz - 1) + this.depthAt(ix + 1, iz - 1) + this.depthAt(ix - 1, iz + 1) + this.depthAt(ix + 1, iz + 1);
    return center * 0.44 + cardinal * 0.1 + diag * 0.04;
  }

  /** 4점 바이리니어 보간 적설 깊이 (이동·발소리·나무·비버 판정) */
  getDepthAtWorld(x, z) {
    const fx = x / this.cellSize;
    const fz = z / this.cellSize;
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    const d00 = this.depthAt(ix, iz);
    const d10 = this.depthAt(ix + 1, iz);
    const d01 = this.depthAt(ix, iz + 1);
    const d11 = this.depthAt(ix + 1, iz + 1);
    const a = d00 + (d10 - d00) * tx;
    const b = d01 + (d11 - d01) * tx;
    return a + (b - a) * tz;
  }

  // ── 쓰기 (변화량만 O(1) 누적) ─────────────────────────────

  _markDirty(chunk, lx, lz) {
    this.dirtyChunks.add(chunk.key);
    const last = this.n - 1;
    // 경계 셀은 이웃 청크 메쉬의 스무딩·법선에도 쓰임
    const sx = lx <= 1 ? -1 : lx >= last - 1 ? 1 : 0;
    const sz = lz <= 1 ? -1 : lz >= last - 1 ? 1 : 0;
    if (sx) this.dirtyChunks.add(this.key(chunk.cx + sx, chunk.cz));
    if (sz) this.dirtyChunks.add(this.key(chunk.cx, chunk.cz + sz));
    if (sx && sz) this.dirtyChunks.add(this.key(chunk.cx + sx, chunk.cz + sz));
  }

  _setCell(chunk, li, ix, iz, next) {
    const prev = chunk.depth[li];
    if (prev === next) return;
    chunk.depth[li] = next;
    const init = chunk.init[li];
    if (init > BARE_INIT) {
      const meltedFrac = (prev - next) / init;
      this.meltedAreaM2 += meltedFrac * this.cellAreaM2;
      if (this._isPlayable(ix, iz)) this.playableMeltSum += meltedFrac;
    }
    if (prev > 0 && next <= 0) chunk.alive--;
    else if (prev <= 0 && next > 0) chunk.alive++;
    this._markDirty(chunk, li % this.n, Math.floor(li / this.n));
  }

  /** 표본 하나의 깊이를 직접 정함 (폭발·테스트·세이브 복원) */
  setDepthAt(ix, iz, depth) {
    if (!this._inWorld(ix, iz)) return;
    const cx = Math.floor(ix / this.n);
    const cz = Math.floor(iz / this.n);
    const chunk = this._getChunk(cx, cz) || this._alloc(cx, cz);
    const li = (iz - cz * this.n) * this.n + (ix - cx * this.n);
    this._setCell(chunk, li, ix, iz, Math.max(0, depth));
  }

  /** (x, z) 반경 r 안의 눈을 모두 치움 */
  clearRadius(x, z, r) {
    const span = Math.ceil(r / this.cellSize);
    const cix = Math.round(x / this.cellSize);
    const ciz = Math.round(z / this.cellSize);
    for (let iz = ciz - span; iz <= ciz + span; iz++) {
      for (let ix = cix - span; ix <= cix + span; ix++) {
        if (Math.hypot(ix * this.cellSize - x, iz * this.cellSize - z) < r) this.setDepthAt(ix, iz, 0);
      }
    }
  }

  /**
   * 열 해빙. model이 없으면 기존 반경 안쪽 공식(폭발·봉화·파동), model = { stage, slice? }이면
   * 화력 곡선·거리 감쇠·눈 저항을 쓰는 화로 공식. slice = { count, index }면 그 몫의 청크만 처리
   */
  applyHeatMelt(dt, centerX, centerZ, pTotal, rTotal, waveMult = 1.0, waveDirAngle = null, bellowsMult = 1.0, model = null) {
    if (rTotal <= 0 || dt <= 0 || pTotal <= 0) return 0;
    const { n, cellSize, chunkSize } = this;
    const reach = model ? rTotal * BALANCE.thaw.maxReachMult : rTotal;
    const minRate = BALANCE.world.minAllocMeltRate;
    const rateAt = model
      ? (dist, boost) => getThawMeltRate(dist, pTotal, rTotal, model.stage, waveMult * boost * bellowsMult)
      : (dist, boost) => getSnowMeltRateAtDistance(dist, pTotal, rTotal, waveMult * boost, 1.0, bellowsMult);
    const maxBoost = waveDirAngle !== null ? WAVE_BOOST : 1;

    const c0x = Math.max(this.chunkMin, Math.floor((centerX - reach) / chunkSize));
    const c1x = Math.min(this.chunkMax, Math.floor((centerX + reach) / chunkSize));
    const c0z = Math.max(this.chunkMin, Math.floor((centerZ - reach) / chunkSize));
    const c1z = Math.min(this.chunkMax, Math.floor((centerZ + reach) / chunkSize));
    const slice = model?.slice;
    let meltedVolume = 0;

    for (let cz = c0z; cz <= c1z; cz++) {
      for (let cx = c0x; cx <= c1x; cx++) {
        if (slice && (((cx * 7 + cz * 13) % slice.count) + slice.count) % slice.count !== slice.index) continue;
        const x0 = cx * chunkSize;
        const z0 = cz * chunkSize;
        const nearX = Math.max(x0, Math.min(centerX, x0 + chunkSize));
        const nearZ = Math.max(z0, Math.min(centerZ, z0 + chunkSize));
        const nearDist = Math.hypot(nearX - centerX, nearZ - centerZ);
        if (nearDist >= reach) continue;
        let chunk = this._getChunk(cx, cz);
        if (chunk && chunk.alive === 0) continue;
        if (!chunk) {
          const best = rateAt(nearDist, maxBoost);
          if (best <= 0 || (model ? best < minRate : best * dt <= MELT_EPS)) continue;
          chunk = this._alloc(cx, cz);
        }

        for (let lz = 0; lz < n; lz++) {
          const iz = cz * n + lz;
          if (Math.abs(iz) > this.sampleLimit) continue;
          const dz = iz * cellSize - centerZ;
          for (let lx = 0; lx < n; lx++) {
            const li = lz * n + lx;
            const cur = chunk.depth[li];
            if (cur <= 0) continue;
            const ix = cx * n + lx;
            if (Math.abs(ix) > this.sampleLimit) continue;
            const dx = ix * cellSize - centerX;
            const dist = Math.hypot(dx, dz);
            if (dist >= reach) continue;

            let boost = 1.0;
            if (waveDirAngle !== null && dist > 0.8) {
              const a = Math.atan2(dz, dx) - waveDirAngle;
              boost = Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) <= WAVE_CONE ? WAVE_BOOST : WAVE_SIDE;
            }
            const rate = rateAt(dist, boost);
            if (rate <= 0) continue;
            const delta = Math.min(cur, rate * dt);
            if (delta > MELT_EPS) {
              this._setCell(chunk, li, ix, iz, cur - delta);
              meltedVolume += delta;
            }
          }
        }
      }
    }
    return meltedVolume;
  }

  applyDirectionalPulse(originX, originZ, dirAngle, maxDist, strength) {
    const steps = 8;
    for (let i = 1; i <= steps; i++) {
      const dist = (maxDist * i) / steps;
      const px = originX + Math.cos(dirAngle) * dist;
      const pz = originZ + Math.sin(dirAngle) * dist;
      this.applyHeatMelt(1.0, px, pz, strength, 1.9 + i * 0.45, 1.0, null);
    }
  }

  applyExplosionBlast(cx, cz, radius = 6.0, strength = 24.0) {
    this.applyHeatMelt(1.0, cx, cz, strength, radius, 1.0, null);
  }

  // ── 통계 ────────────────────────────────────────────────

  /** 화로 둘레(38m) 해빙률 0~1 — 구역 해금 기준. 누적값이라 O(1) */
  getThawRatio() {
    if (this.playableCount <= 0) return 0;
    return Math.min(1, Math.max(0, this.playableMeltSum / this.playableCount));
  }

  /** 월드 전체 10,000,000 m² 기준 면적 */
  getSnowAreaStats() {
    const melted = Math.max(0, this.meltedAreaM2);
    return { meltedAreaM2: melted, remainingAreaM2: this.totalAreaM2 - melted, totalAreaM2: this.totalAreaM2 };
  }

  /** 반경 안 해빙 완료율 (0..1). 큰 반경은 표본을 건너뛰며 셈 */
  getRadiusClearedRatio(centerX, centerZ, radius) {
    if (radius <= 0) return 0;
    const step = Math.max(1, Math.floor(radius / 16));
    const span = Math.ceil(radius / this.cellSize);
    const cix = Math.round(centerX / this.cellSize);
    const ciz = Math.round(centerZ / this.cellSize);
    let initSum = 0;
    let curSum = 0;
    for (let iz = ciz - span; iz <= ciz + span; iz += step) {
      for (let ix = cix - span; ix <= cix + span; ix += step) {
        if (Math.hypot(ix * this.cellSize - centerX, iz * this.cellSize - centerZ) > radius) continue;
        initSum += this.initialAt(ix, iz);
        curSum += this.depthAt(ix, iz);
      }
    }
    if (initSum <= 0.05) return 1.0;
    return Math.min(1, Math.max(0, 1 - curSum / initSum));
  }

  /** 열원에서 angle 방향으로 나가며 처음 만나는 '녹고 있는' 눈 (없으면 null). 반경 밖 꼬리까지 살핌 */
  findMeltEdge(centerX, centerZ, radius, angle) {
    const { minDepth, maxDepthRatio } = BALANCE.heatFx.steam;
    const dirX = Math.cos(angle);
    const dirZ = Math.sin(angle);
    const reach = radius * BALANCE.thaw.maxReachMult;
    for (let d = this.cellSize; d < reach; d += this.cellSize * 0.5) {
      const x = centerX + dirX * d;
      const z = centerZ + dirZ * d;
      const ix = Math.round(x / this.cellSize);
      const iz = Math.round(z / this.cellSize);
      if (!this._inWorld(ix, iz)) return null;
      const depth = this.depthAt(ix, iz);
      if (depth > minDepth && depth < this.initialAt(ix, iz) * maxDepthRatio) return { x, z, depth };
    }
    return null;
  }

  /** (x, z)에서 가장 가까운 해빙 경계까지의 거리. 열원에서 본 그 방향 주변만 살핌 */
  getMeltEdgeDistance(x, z, centerX, centerZ, radius) {
    const base = Math.atan2(z - centerZ, x - centerX);
    let best = Infinity;
    for (const offset of [-0.35, 0, 0.35]) {
      const edge = this.findMeltEdge(centerX, centerZ, radius, base + offset);
      if (edge) best = Math.min(best, Math.hypot(edge.x - x, edge.z - z));
    }
    return best;
  }

  // ── 세이브 (변경된 청크만) ──────────────────────────────────

  serialize() {
    const chunks = {};
    const { n } = this;
    for (const chunk of this.chunks.values()) {
      const ratios = new Uint16Array(n * n);
      let changed = false;
      for (let i = 0; i < n * n; i++) {
        const init = chunk.init[i];
        const r = init > BARE_INIT ? Math.min(1, chunk.depth[i] / init) : 1;
        ratios[i] = Math.round(r * RATIO_SCALE);
        if (ratios[i] !== RATIO_SCALE) changed = true;
      }
      if (changed) chunks[`${chunk.cx},${chunk.cz}`] = encodeBytes(new Uint8Array(ratios.buffer));
    }
    return { v: 1, chunkSizeM: this.chunkSize, cellSizeM: this.cellSize, chunks };
  }

  deserialize(data) {
    this.reset();
    if (!data || data.chunkSizeM !== this.chunkSize || data.cellSizeM !== this.cellSize || !data.chunks) return false;
    const { n } = this;
    for (const [id, b64] of Object.entries(data.chunks)) {
      const [cx, cz] = id.split(',').map(Number);
      if (!Number.isInteger(cx) || !Number.isInteger(cz) || cx < this.chunkMin || cx > this.chunkMax || cz < this.chunkMin || cz > this.chunkMax) continue;
      let bytes;
      try {
        bytes = decodeBytes(b64);
      } catch {
        continue;
      }
      if (bytes.length !== n * n * 2) continue;
      const ratios = new Uint16Array(bytes.buffer, bytes.byteOffset, n * n);
      const chunk = this._getChunk(cx, cz) || this._alloc(cx, cz);
      for (let i = 0; i < n * n; i++) {
        const init = chunk.init[i];
        if (init <= BARE_INIT) continue;
        const ix = cx * n + (i % n);
        const iz = cz * n + Math.floor(i / n);
        if (!this._inWorld(ix, iz)) continue;
        this._setCell(chunk, i, ix, iz, (ratios[i] / RATIO_SCALE) * init);
      }
    }
    return true;
  }

  /** v48 이전 세이브: 88m 설원 96 x 96 깊이 배열을 새 표본으로 옮김 */
  loadLegacyGrid(arr) {
    const segs = WORLD.legacyGridSegments;
    const cols = segs + 1;
    if (!Array.isArray(arr) || arr.length !== cols * cols) return false;
    this.reset();
    const size = WORLD.legacyFieldSize;
    const half = size * 0.5;
    const cell = size / segs;
    const oldInit = (c, r) => getInitialSnowDepthAt(-half + c * cell, -half + r * cell, this.hx, this.hz);
    const span = Math.floor(half / this.cellSize);
    for (let iz = -span; iz <= span; iz++) {
      for (let ix = -span; ix <= span; ix++) {
        const fx = (ix * this.cellSize + half) / cell;
        const fz = (iz * this.cellSize + half) / cell;
        const c0 = Math.max(0, Math.min(cols - 2, Math.floor(fx)));
        const r0 = Math.max(0, Math.min(cols - 2, Math.floor(fz)));
        const tx = Math.max(0, Math.min(1, fx - c0));
        const tz = Math.max(0, Math.min(1, fz - r0));
        const lerp2 = (f) => {
          const a = f(c0, r0) + (f(c0 + 1, r0) - f(c0, r0)) * tx;
          const b = f(c0, r0 + 1) + (f(c0 + 1, r0 + 1) - f(c0, r0 + 1)) * tx;
          return a + (b - a) * tz;
        };
        const oldD = lerp2((c, r) => Math.max(0, Number(arr[r * cols + c]) || 0));
        const oldI = lerp2(oldInit);
        if (oldI <= BARE_INIT) continue;
        const ratio = Math.min(1, oldD / oldI);
        if (ratio >= 0.999) continue;
        this.setDepthAt(ix, iz, ratio * this.initialAt(ix, iz));
      }
    }
    return true;
  }
}
