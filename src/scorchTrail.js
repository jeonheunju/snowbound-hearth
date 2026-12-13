/**
 * SNOWBOUND HEARTH — 열기 구체 궤적 그을음 격자 (순수 JS, 시각 전용)
 *
 * 플레이어를 따라다니는 정사각 창을 나머지 연산(토러스)으로 감아 쓰는 8비트 격자.
 * 해빙 깊이·면적·정산은 snowField/snowChunks가 그대로 담당하고, 여기 값은 지면 셰이더의 색·광택·요철에만 쓰인다.
 */

import { BALANCE, getScorchFalloff } from './data/balance.js?v=69';

export class ScorchTrailField {
  constructor() {
    const c = BALANCE.scorchTrail;
    this.size = c.gridCells;
    this.mask = this.size - 1; // gridCells는 2의 거듭제곱
    this.cell = c.cellM;
    this.windowM = this.size * this.cell;
    this.data = new Uint8Array(this.size * this.size);
    this.cx = 0;
    this.cz = 0;
    this.dirty = true;
  }

  clear() {
    this.data.fill(0);
    this.dirty = true;
  }

  /** 창 중심 이동: 새로 들어온 줄만 지워 반대편 흔적이 되살아나지 않게 한다 */
  recenter(x, z) {
    const nx = Math.round(x / this.cell);
    const nz = Math.round(z / this.cell);
    const dx = nx - this.cx;
    const dz = nz - this.cz;
    if (dx === 0 && dz === 0) return;
    const { size, mask, data } = this;
    const half = size >> 1;
    this.cx = nx;
    this.cz = nz;
    if (Math.abs(dx) >= size || Math.abs(dz) >= size) {
      this.clear();
      return;
    }
    for (let k = 0; k < Math.abs(dx); k++) {
      const col = (dx > 0 ? nx + half - 1 - k : nx - half + k) & mask;
      for (let j = 0; j < size; j++) data[j * size + col] = 0;
    }
    for (let k = 0; k < Math.abs(dz); k++) {
      const row = (dz > 0 ? nz + half - 1 - k : nz - half + k) & mask;
      data.fill(0, row * size, row * size + size);
    }
    this.dirty = true;
  }

  _inWindow(ix, iz) {
    const half = this.size >> 1;
    return ix >= this.cx - half && ix < this.cx + half && iz >= this.cz - half && iz < this.cz + half;
  }

  /** (x0,z0)→(x1,z1) 구간을 반지름 radius의 붓으로 그을린다. 기존 값보다 진할 때만 덮어쓴다 */
  stampSegment(x0, z0, x1, z1, radius, strength = 1) {
    const { cell, size, mask, data } = this;
    const minX = Math.floor((Math.min(x0, x1) - radius) / cell);
    const maxX = Math.ceil((Math.max(x0, x1) + radius) / cell);
    const minZ = Math.floor((Math.min(z0, z1) - radius) / cell);
    const maxZ = Math.ceil((Math.max(z0, z1) + radius) / cell);
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len2 = dx * dx + dz * dz;
    for (let iz = minZ; iz <= maxZ; iz++) {
      for (let ix = minX; ix <= maxX; ix++) {
        if (!this._inWindow(ix, iz)) continue;
        // 텍셀 중심 = (i + 0.5) * cell (셰이더 샘플 위치와 동일)
        const px = (ix + 0.5) * cell - x0;
        const pz = (iz + 0.5) * cell - z0;
        const t = len2 > 0 ? Math.max(0, Math.min(1, (px * dx + pz * dz) / len2)) : 0;
        const v = Math.round(255 * strength * getScorchFalloff(Math.hypot(px - dx * t, pz - dz * t) / radius));
        const k = (iz & mask) * size + (ix & mask);
        if (v > data[k]) {
          data[k] = v;
          this.dirty = true;
        }
      }
    }
  }

  /** 월드 좌표의 그을음 세기 0~1 (창 밖은 0) */
  sample(x, z) {
    const ix = Math.floor(x / this.cell);
    const iz = Math.floor(z / this.cell);
    if (!this._inWindow(ix, iz)) return 0;
    return this.data[(iz & this.mask) * this.size + (ix & this.mask)] / 255;
  }
}
