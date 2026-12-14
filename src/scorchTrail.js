/**
 * SNOWBOUND HEARTH — 열기 구체 궤적 그을음 격자 (순수 JS, 시각 전용)
 *
 * 플레이어를 따라다니는 정사각 창을 나머지 연산(토러스)으로 감아 쓰는 8비트 격자.
 * 해빙 깊이·면적·정산은 snowField/snowChunks가 그대로 담당하고, 여기 값은 지면 셰이더의 색·광택·요철에만 쓰인다.
 * v70: 칸마다 [그을음, 열기] 두 값. 열기는 몇 초 만에 식고, 식는 동안 경계가 부글거린다.
 * v78: 지면 단계는 한 방향(눈 -> 흙 -> 풀)이다. 이미 풀 단계에 닿은 칸(isLocked)에는 그을음을 새로 찍지 않고,
 *      처음 녹일 때 찍힌 그을음도 시간이 지나면 옅어져 풀 단계로 넘어간다.
 */

import { BALANCE, getScorchFalloff, getTrailHeatFalloff } from './data/balance.js?v=78';

export class ScorchTrailField {
  /** isLocked(x, z): 풀 단계에 닿아 다시 흙으로 돌아가면 안 되는 자리인지 */
  constructor(isLocked = () => false) {
    const c = BALANCE.scorchTrail;
    this.isLocked = isLocked;
    this.size = c.gridCells;
    this.mask = this.size - 1; // gridCells는 2의 거듭제곱
    this.cell = c.cellM;
    this.windowM = this.size * this.cell;
    this.data = new Uint8Array(this.size * this.size * 2); // [그을음, 열기]
    this.hotRows = new Uint8Array(this.size); // 열기가 남은 줄만 식힌다
    this.sootRows = new Uint8Array(this.size); // 그을음이 남은 줄만 옅어진다
    this._coolAcc = 0;
    this._fadeAcc = 0;
    this.cx = 0;
    this.cz = 0;
    this.dirty = true;
  }

  clear() {
    this.data.fill(0);
    this.hotRows.fill(0);
    this.sootRows.fill(0);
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
      for (let j = 0; j < size; j++) data.fill(0, (j * size + col) * 2, (j * size + col) * 2 + 2);
    }
    for (let k = 0; k < Math.abs(dz); k++) {
      const row = (dz > 0 ? nz + half - 1 - k : nz - half + k) & mask;
      data.fill(0, row * size * 2, (row + 1) * size * 2);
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
        const u = Math.hypot(px - dx * t, pz - dz * t) / radius;
        if (u >= 1) continue;
        const v = Math.round(255 * strength * getScorchFalloff(u));
        const heat = Math.round(255 * strength * getTrailHeatFalloff(u));
        const k = ((iz & mask) * size + (ix & mask)) * 2;
        if (v > data[k] && !this.isLocked(px + x0, pz + z0)) {
          data[k] = v;
          this.sootRows[iz & mask] = 1;
          this.dirty = true;
        }
        if (heat > data[k + 1]) {
          data[k + 1] = heat;
          this.hotRows[iz & mask] = 1;
          this.dirty = true;
        }
      }
    }
  }

  /** 열기는 몇 초 만에 식고, 그을음은 천천히 옅어진다 */
  cool(dt) {
    const c = BALANCE.scorchTrail;
    this._coolAcc += (255 * dt) / c.heatCoolSec;
    const step = Math.floor(this._coolAcc);
    if (step >= 1) {
      this._coolAcc -= step;
      this._decay(this.hotRows, 1, step);
    }
    this._fadeAcc += (255 * dt) / c.sootFadeSec;
    if (this._fadeAcc >= c.sootFadeStep) {
      this._fadeAcc -= c.sootFadeStep;
      this._decay(this.sootRows, 0, c.sootFadeStep);
    }
  }

  _decay(rows, channel, step) {
    const { data, size } = this;
    for (let row = 0; row < size; row++) {
      if (!rows[row]) continue;
      let left = 0;
      const end = (row + 1) * size * 2;
      for (let k = row * size * 2 + channel; k < end; k += 2) {
        if (data[k] === 0) continue;
        data[k] = data[k] > step ? data[k] - step : 0;
        left |= data[k];
      }
      if (!left) rows[row] = 0;
      this.dirty = true;
    }
  }

  /** 월드 좌표의 그을음 세기 0~1 (창 밖은 0) */
  sample(x, z) {
    return this._read(x, z, 0);
  }

  /** 월드 좌표에 남은 열기 0~1 */
  sampleHeat(x, z) {
    return this._read(x, z, 1);
  }

  _read(x, z, channel) {
    const ix = Math.floor(x / this.cell);
    const iz = Math.floor(z / this.cell);
    if (!this._inWindow(ix, iz)) return 0;
    return this.data[((iz & this.mask) * this.size + (ix & this.mask)) * 2 + channel] / 255;
  }
}

/** v70: 지나간 자리 증기 잔상(Thermal Wake). 최근 지점만 기억했다가 1.5~2.5초 동안 김을 낸다 */
export class ThermalWake {
  constructor() {
    this.points = [];
  }

  clear() {
    this.points.length = 0;
  }

  add(x, z, radius, random = Math.random) {
    const w = BALANCE.thermalWake;
    if (this.points.length >= w.maxPoints) this.points.shift();
    this.points.push({
      x, z, radius,
      age: 0,
      dur: w.durMinSec + (w.durMaxSec - w.durMinSec) * random(),
      next: w.emitGapMinSec * random(),
    });
  }

  /** emit(point, fade): fade는 갓 지나간 1에서 사라지기 직전 0까지 */
  step(dt, emit, random = Math.random) {
    const w = BALANCE.thermalWake;
    let keep = 0;
    for (const p of this.points) {
      p.age += dt;
      if (p.age >= p.dur) continue;
      p.next -= dt;
      if (p.next <= 0) {
        p.next = w.emitGapMinSec + (w.emitGapMaxSec - w.emitGapMinSec) * random();
        emit(p, 1 - p.age / p.dur);
      }
      this.points[keep++] = p;
    }
    this.points.length = keep;
  }
}
