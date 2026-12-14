/**
 * SNOWBOUND HEARTH — 10,000,000 m² 희소 청크(Sparse Chunk) 적설 모델 (보존 모듈)
 *
 * - 월드는 32m x 32m 청크로 나누고, 실제로 눈이 녹은 청크만 Float32Array를 할당함.
 *   한 번도 녹지 않은 청크는 메모리 없이 getInitialSnowDepthAt()의 기본 적설(100%)로 계산.
 * - 해빙 면적(meltedAreaM2)과 구역 해빙률(thawRatio)은 셀이 녹는 순간 변화량만 O(1)로 누적.
 * - meltCircle(worldX, worldZ, meltRadius, meltDepth) 인터페이스로 원형 해빙 후 신규 해빙 면적(deltaAreaM2)을 반환.
 */

import {
  BALANCE,
  getInitialSnowDepthAt,
  getMeltResistanceAt,
  getWorldSize,
} from './data/balance.js?v=77';
import { WORLD } from './config.js?v=77';

const MELT_EPS = 1e-7;
const BARE_INIT = 0.001;
const RATIO_SCALE = 65535;

function encodeBytes(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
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
    this.zoneMeltedM2 = BALANCE.zones.map(() => 0); // v73: 구역별 누적 해빙 면적
    this.revision++;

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
    const zone = new Int8Array(n * n);
    let alive = 0;
    for (let lz = 0; lz < n; lz++) {
      for (let lx = 0; lx < n; lx++) {
        const d0 = this.initialAt(cx * n + lx, cz * n + lz);
        init[lz * n + lx] = d0;
        depth[lz * n + lx] = d0;
        zone[lz * n + lx] = this._zoneIndexAt(cx * n + lx, cz * n + lz);
        if (d0 > 0) alive++;
      }
    }
    const chunk = { cx, cz, key: this.key(cx, cz), depth, init, zone, alive };
    this.chunks.set(chunk.key, chunk);
    this._cacheKey = chunk.key;
    this._cacheChunk = chunk;
    return chunk;
  }

  /** 칸이 속한 구역 순번 (3구역 밖은 -1) */
  _zoneIndexAt(ix, iz) {
    const d = Math.hypot(ix * this.cellSize - this.hx, iz * this.cellSize - this.hz);
    return BALANCE.zones.findIndex((z) => d <= z.radiusBound);
  }

  _inWorld(ix, iz) {
    return Math.abs(ix) <= this.sampleLimit && Math.abs(iz) <= this.sampleLimit;
  }

  initialAt(ix, iz) {
    return getInitialSnowDepthAt(ix * this.cellSize, iz * this.cellSize, this.hx, this.hz);
  }

  depthAt(ix, iz) {
    const cx = Math.floor(ix / this.n);
    const cz = Math.floor(iz / this.n);
    const chunk = this._getChunk(cx, cz);
    if (!chunk) return this.initialAt(ix, iz);
    return chunk.depth[(iz - cz * this.n) * this.n + (ix - cx * this.n)];
  }

  /** 4점 바이리니어 보간 적설 깊이 */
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

  _markDirty(chunk, lx, lz) {
    this.dirtyChunks.add(chunk.key);
    const last = this.n - 1;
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
      if (chunk.zone[li] >= 0) this.zoneMeltedM2[chunk.zone[li]] += meltedFrac * this.cellAreaM2;
      if (this._isPlayable(ix, iz)) this.playableMeltSum += meltedFrac;
    }
    if (prev > 0 && next <= 0) chunk.alive--;
    else if (prev <= 0 && next > 0) chunk.alive++;
    this._markDirty(chunk, li % this.n, Math.floor(li / this.n));
  }

  setDepthAt(ix, iz, depth) {
    if (!this._inWorld(ix, iz)) return;
    const cx = Math.floor(ix / this.n);
    const cz = Math.floor(iz / this.n);
    const chunk = this._getChunk(cx, cz) || this._alloc(cx, cz);
    const li = (iz - cz * this.n) * this.n + (ix - cx * this.n);
    this._setCell(chunk, li, ix, iz, Math.max(0, depth));
  }

  clearRadius(x, z, r) {
    const before = this.meltedAreaM2;
    const span = Math.ceil(r / this.cellSize);
    const cix = Math.round(x / this.cellSize);
    const ciz = Math.round(z / this.cellSize);
    for (let iz = ciz - span; iz <= ciz + span; iz++) {
      for (let ix = cix - span; ix <= cix + span; ix++) {
        if (Math.hypot(ix * this.cellSize - x, iz * this.cellSize - z) < r) {
          this.setDepthAt(ix, iz, 0);
        }
      }
    }
    return Math.max(0, this.meltedAreaM2 - before);
  }

  /**
   * (worldX, worldZ) 중심 반경 meltRadius 원형 해빙.
   * 3구역 열저항(getMeltResistanceAt)을 물리적으로 반영하고,
   * 1m 격자 셀 경계와 해빙 원의 겹침을 계산해 사각지대 없이 연속 해빙하며 신규 해빙 면적(deltaAreaM2)을 반환.
   */
  meltCircle(worldX, worldZ, meltRadius, meltDepth = Infinity) {
    if (meltRadius <= 0 || meltDepth <= 0) return 0;
    const { n, cellSize, chunkSize } = this;
    const beforeArea = this.meltedAreaM2;
    const resistance = getMeltResistanceAt(worldX, worldZ, this.hx, this.hz);
    const effectiveDepth = Number.isFinite(meltDepth) ? meltDepth / Math.max(0.1, resistance) : Infinity;
    const effectiveReach = meltRadius + cellSize * 0.5;

    const c0x = Math.max(this.chunkMin, Math.floor((worldX - effectiveReach) / chunkSize));
    const c1x = Math.min(this.chunkMax, Math.floor((worldX + effectiveReach) / chunkSize));
    const c0z = Math.max(this.chunkMin, Math.floor((worldZ - effectiveReach) / chunkSize));
    const c1z = Math.min(this.chunkMax, Math.floor((worldZ + effectiveReach) / chunkSize));

    for (let cz = c0z; cz <= c1z; cz++) {
      for (let cx = c0x; cx <= c1x; cx++) {
        const x0 = cx * chunkSize;
        const z0 = cz * chunkSize;
        const nearX = Math.max(x0, Math.min(worldX, x0 + chunkSize));
        const nearZ = Math.max(z0, Math.min(worldZ, z0 + chunkSize));
        if (Math.hypot(nearX - worldX, nearZ - worldZ) >= effectiveReach) continue;

        let chunk = this._getChunk(cx, cz);
        if (chunk && chunk.alive === 0) continue;

        for (let lz = 0; lz < n; lz++) {
          const iz = cz * n + lz;
          if (Math.abs(iz) > this.sampleLimit) continue;
          const dz = iz * cellSize - worldZ;
          if (Math.abs(dz) >= effectiveReach) continue;
          for (let lx = 0; lx < n; lx++) {
            const ix = cx * n + lx;
            if (Math.abs(ix) > this.sampleLimit) continue;
            const dx = ix * cellSize - worldX;
            const dist = Math.hypot(dx, dz);
            if (dist >= effectiveReach) continue;

            if (!chunk) chunk = this._alloc(cx, cz);
            const li = lz * n + lx;
            const cur = chunk.depth[li];
            if (cur <= 0) continue;

            const coverage = Math.min(1, Math.max(0, (effectiveReach - dist) / cellSize));
            const radial = dist <= meltRadius
              ? 0.45 + 0.55 * Math.pow(1 - dist / Math.max(0.01, meltRadius), 0.85)
              : 0.45;
            const delta = Math.min(cur, effectiveDepth * coverage * radial);
            if (delta > MELT_EPS) {
              this._setCell(chunk, li, ix, iz, cur - delta);
            }
          }
        }
      }
    }
    return Math.max(0, this.meltedAreaM2 - beforeArea);
  }

  /** 반경 안에서 두께가 maxDepthM 이하로 얇아진 눈만 한 번에 걷어낸다. 새로 녹은 면적(m²)을 돌려준다 */
  clearThinSnow(worldX, worldZ, radius, maxDepthM) {
    const before = this.meltedAreaM2;
    const { n, cellSize } = this;
    for (const chunk of this.collectThawingChunks(worldX, worldZ, radius)) {
      for (let li = 0; li < n * n; li++) {
        const depth = chunk.depth[li];
        if (depth <= 0 || depth > maxDepthM) continue;
        const ix = chunk.cx * n + (li % n);
        const iz = chunk.cz * n + Math.floor(li / n);
        if (Math.hypot(ix * cellSize - worldX, iz * cellSize - worldZ) <= radius) this._setCell(chunk, li, ix, iz, 0);
      }
    }
    return Math.max(0, this.meltedAreaM2 - before);
  }

  /** 이웃 8칸 중 녹은(meltedDepthM 미만) 칸의 비율 */
  getMeltedNeighborRatio(ix, iz, meltedDepthM = BALANCE.edgeMelt.meltedDepthM) {
    let melted = 0;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if ((dx !== 0 || dz !== 0) && this.depthAt(ix + dx, iz + dz) < meltedDepthM) melted++;
      }
    }
    return melted / 8;
  }

  /** v72: 반경 안에서 일부만 녹은 청크 목록. 손대지 않은 청크(메모리 없음)와 다 녹은 청크는 건너뛴다 */
  collectThawingChunks(worldX, worldZ, rangeM) {
    const { chunkSize } = this;
    const out = [];
    const c0x = Math.max(this.chunkMin, Math.floor((worldX - rangeM) / chunkSize));
    const c1x = Math.min(this.chunkMax, Math.floor((worldX + rangeM) / chunkSize));
    const c0z = Math.max(this.chunkMin, Math.floor((worldZ - rangeM) / chunkSize));
    const c1z = Math.min(this.chunkMax, Math.floor((worldZ + rangeM) / chunkSize));
    for (let cz = c0z; cz <= c1z; cz++) {
      for (let cx = c0x; cx <= c1x; cx++) {
        const chunk = this.chunks.get(this.key(cx, cz));
        if (!chunk || chunk.alive === 0) continue;
        const nearX = Math.max(cx * chunkSize, Math.min(worldX, (cx + 1) * chunkSize));
        const nearZ = Math.max(cz * chunkSize, Math.min(worldZ, (cz + 1) * chunkSize));
        if (Math.hypot(nearX - worldX, nearZ - worldZ) <= rangeM) out.push(chunk);
      }
    }
    return out;
  }

  /**
   * v72: 청크의 셀 [from, from + count)에서 주변이 녹은 얇은 눈을 meltM만큼 녹인다.
   * onMelt(x, z, areaM2, gone)를 녹은 셀마다 부르고 신규 해빙 면적을 반환한다.
   */
  conductChunk(chunk, from, count, { worldX, worldZ, rangeM, neighborRatio, maxDepthM, meltM }, onMelt = null) {
    const { n, cellSize } = this;
    const to = Math.min(n * n, from + count);
    const range2 = rangeM * rangeM;
    const start = this.meltedAreaM2;
    for (let li = from; li < to; li++) {
      const cur = chunk.depth[li];
      if (cur <= 0 || cur > maxDepthM) continue;
      const ix = chunk.cx * n + (li % n);
      const iz = chunk.cz * n + Math.floor(li / n);
      if (!this._inWorld(ix, iz)) continue;
      const x = ix * cellSize;
      const z = iz * cellSize;
      if ((x - worldX) * (x - worldX) + (z - worldZ) * (z - worldZ) > range2) continue;
      if (this.getMeltedNeighborRatio(ix, iz) < neighborRatio) continue;
      const before = this.meltedAreaM2;
      const next = cur - meltM > MELT_EPS ? cur - meltM : 0;
      this._setCell(chunk, li, ix, iz, next);
      onMelt?.(x, z, this.meltedAreaM2 - before, next === 0);
    }
    return Math.max(0, this.meltedAreaM2 - start);
  }

  /** 특정 지점 주변 반경(sampleRadiusM)의 실제 해빙 비율 (0..1) — 매립 보물 70% 봉인 해제 판정용 */
  getLocalThawRatio(worldX, worldZ, sampleRadiusM = BALANCE.treasures.sampleRadiusM) {
    const span = Math.max(1, Math.ceil(sampleRadiusM / this.cellSize));
    const cix = Math.round(worldX / this.cellSize);
    const ciz = Math.round(worldZ / this.cellSize);
    const r2 = sampleRadiusM * sampleRadiusM;
    let initSum = 0;
    let curSum = 0;
    for (let iz = ciz - span; iz <= ciz + span; iz++) {
      for (let ix = cix - span; ix <= cix + span; ix++) {
        if (!this._inWorld(ix, iz)) continue;
        const dx = ix * this.cellSize - worldX;
        const dz = iz * this.cellSize - worldZ;
        if (dx * dx + dz * dz > r2) continue;
        const d0 = this.initialAt(ix, iz);
        if (d0 <= BARE_INIT) continue;
        initSum += d0;
        curSum += Math.min(d0, this.depthAt(ix, iz));
      }
    }
    if (initSum <= BARE_INIT) return 1;
    return Math.min(1, Math.max(0, 1 - curSum / initSum));
  }

  getThawRatio() {
    if (this.playableCount <= 0) return 0;
    return Math.min(1, Math.max(0, this.playableMeltSum / this.playableCount));
  }

  /** 월드 전체 10,000,000 m² 기준 면적 */
  getSnowAreaStats() {
    const melted = Math.max(0, this.meltedAreaM2);
    return {
      meltedAreaM2: melted,
      remainingAreaM2: Math.max(0, this.totalAreaM2 - melted),
      totalAreaM2: this.totalAreaM2,
    };
  }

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
}
