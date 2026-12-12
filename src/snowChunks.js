/**
 * SNOWBOUND HEARTH — 설원 청크 메쉬 스트리밍 (렌더 전용)
 *
 * - 플레이어 반경 viewRadiusM(200m) 안의 32m 청크만 메쉬 풀에서 꺼내 그리고, 벗어나면 풀로 반환.
 * - 0~80m는 1m 간격 고해상도(스무딩된 둥근 눈벽 + 그림자), 80~200m는 4m 간격 저해상도.
 *   LOD 이음매 틈은 청크 가장자리 치마(skirt)로 가리고, 그 너머는 장면의 FogExp2가 마감.
 * - 해빙으로 바뀐 청크(field.dirtyChunks)는 프레임당 chunkRebuildsPerFrame개까지만 다시 만듦.
 * - 녹은 땅은 이 메쉬가 직접 흙색으로 칠해짐 (따로 흙 평면을 깔지 않아 월드 크기와 무관).
 */

import * as THREE from 'three';
import { BALANCE } from './data/balance.js?v=54';
import { PALETTE, getGroundElevation } from './config.js?v=54';

const NEAR = 0;
const MID = 1;

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** 고정 크기 격자 + 네 변 치마 인덱스 (청크 로컬 좌표 0..size) */
function createChunkGeometry(segs, size) {
  const side = segs + 1;
  const gridCount = side * side;
  const count = gridCount + side * 4;
  const pos = new Float32Array(count * 3);
  const step = size / segs;
  for (let j = 0; j < side; j++) {
    for (let i = 0; i < side; i++) {
      const v = (j * side + i) * 3;
      pos[v] = i * step;
      pos[v + 2] = j * step;
    }
  }
  // 치마: 변 순서 = 위(j=0), 아래(j=segs), 왼(i=0), 오른(i=segs)
  const edges = [
    (k) => k, (k) => segs * side + k, (k) => k * side, (k) => k * side + segs,
  ];
  edges.forEach((at, e) => {
    for (let k = 0; k < side; k++) {
      const src = at(k);
      const dst = gridCount + e * side + k;
      pos[dst * 3] = pos[src * 3];
      pos[dst * 3 + 2] = pos[src * 3 + 2];
    }
  });

  const index = [];
  for (let j = 0; j < segs; j++) {
    for (let i = 0; i < segs; i++) {
      const a = j * side + i;
      const b = a + 1;
      const c = a + side;
      const d = c + 1;
      index.push(a, c, b, b, c, d);
    }
  }
  edges.forEach((at, e) => {
    for (let k = 0; k < segs; k++) {
      const t0 = at(k);
      const t1 = at(k + 1);
      const b0 = gridCount + e * side + k;
      const b1 = b0 + 1;
      // 양면이 보이도록 두 방향 모두
      index.push(t0, b0, t1, t1, b0, b1, t0, t1, b0, t1, b1, b0);
    }
  });

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geom.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geom.setIndex(index);
  geom.boundingSphere = new THREE.Sphere();
  geom.userData = { segs, side, gridCount, edges };
  return geom;
}

export class SnowChunkStreamer {
  constructor(scene, field, material) {
    const w = BALANCE.world;
    this.scene = scene;
    this.field = field;
    this.material = material;
    this.chunkSize = w.chunkSizeM;
    this.segs = [w.nearLodSegments, w.midLodSegments];
    this.pools = [[], []];
    this.active = new Map(); // key -> { mesh, lod, cx, cz }
    this.rebuildQueue = new Set();
    this.lastEval = { x: Infinity, z: Infinity };
    this.revision = -1;
    this.stats = { builds: 0, active: 0, pooled: 0 };

    this.colors = {
      sun: new THREE.Color(PALETTE.snowSun),
      shadow: new THREE.Color(PALETTE.snowShadow),
      wall: new THREE.Color(PALETTE.snowWallTint),
      wet: new THREE.Color(PALETTE.snowWetEdge),
      soilDark: new THREE.Color(PALETTE.thawedSoilDark),
      soilMid: new THREE.Color(PALETTE.thawedSoilMid),
      mossDark: new THREE.Color(PALETTE.thawedMossDark),
      mossBright: new THREE.Color(PALETTE.thawedMossBright),
    };
    this._tmp = new THREE.Color();
    this._soil = new THREE.Color();
    this._moss = new THREE.Color();

    // 빌드용 작업 버퍼 (고해상도 기준 최대 크기, 패딩 2칸)
    const maxSide = Math.max(...this.segs) + 5;
    this._raw = new Float32Array(maxSide * maxSide);
    this._smooth = new Float32Array(maxSide * maxSide);
    this._height = new Float32Array(maxSide * maxSide);
  }

  _acquire(lod) {
    const pool = this.pools[lod];
    let mesh = pool.pop();
    if (!mesh) {
      mesh = new THREE.Mesh(createChunkGeometry(this.segs[lod], this.chunkSize), this.material);
      mesh.matrixAutoUpdate = false;
      mesh.castShadow = lod === NEAR;
      mesh.receiveShadow = true;
      mesh.userData.lod = lod;
      this.scene.add(mesh);
    }
    mesh.visible = true;
    return mesh;
  }

  _release(entry) {
    this.rebuildQueue.delete(entry.key);
    const pool = this.pools[entry.lod];
    if (pool.length >= BALANCE.world.maxPooledPerLod) {
      // 쉬는 메쉬가 너무 많으면 GPU 버퍼까지 해제 (순간이동 등으로 한꺼번에 밀려날 때)
      this.scene.remove(entry.mesh);
      entry.mesh.geometry.dispose();
      return;
    }
    entry.mesh.visible = false;
    pool.push(entry.mesh);
  }

  /** 다음 프레임 전에 보이는 청크를 모두 다시 만듦 (세이브 불러오기·리셋) */
  markAllDirty() {
    for (const key of this.active.keys()) this.rebuildQueue.add(key);
  }

  _desiredLod(entry, dist) {
    const { nearLodRadiusM, lodHysteresisM } = BALANCE.world;
    if (!entry) return dist < nearLodRadiusM ? NEAR : MID;
    if (entry.lod === NEAR) return dist < nearLodRadiusM + lodHysteresisM ? NEAR : MID;
    return dist < nearLodRadiusM - lodHysteresisM ? NEAR : MID;
  }

  _evaluate(vx, vz) {
    const { viewRadiusM } = BALANCE.world;
    const { field, chunkSize } = this;
    const span = Math.ceil(viewRadiusM / chunkSize) + 1;
    const pcx = Math.floor(vx / chunkSize);
    const pcz = Math.floor(vz / chunkSize);
    const keep = new Set();
    for (let cz = Math.max(field.chunkMin, pcz - span); cz <= Math.min(field.chunkMax, pcz + span); cz++) {
      for (let cx = Math.max(field.chunkMin, pcx - span); cx <= Math.min(field.chunkMax, pcx + span); cx++) {
        const x0 = cx * chunkSize;
        const z0 = cz * chunkSize;
        const dist = Math.hypot(vx - Math.max(x0, Math.min(vx, x0 + chunkSize)), vz - Math.max(z0, Math.min(vz, z0 + chunkSize)));
        if (dist > viewRadiusM) continue;
        const key = field.key(cx, cz);
        keep.add(key);
        let entry = this.active.get(key);
        const lod = this._desiredLod(entry, dist);
        if (entry && entry.lod !== lod) {
          this._release(entry);
          entry = null;
        }
        if (!entry) {
          entry = { key, cx, cz, lod, mesh: this._acquire(lod) };
          entry.mesh.position.set(x0, 0, z0);
          entry.mesh.updateMatrix();
          this.active.set(key, entry);
          this._build(entry);
        }
      }
    }
    for (const [key, entry] of this.active) {
      if (keep.has(key)) continue;
      this._release(entry);
      this.active.delete(key);
    }
  }

  update(vx, vz, budgetOverride) {
    const { field } = this;
    if (field.revision !== this.revision) {
      this.revision = field.revision;
      this.markAllDirty();
    }
    if (Math.hypot(vx - this.lastEval.x, vz - this.lastEval.z) > 2) {
      this.lastEval = { x: vx, z: vz };
      this._evaluate(vx, vz);
    }
    for (const key of field.dirtyChunks) {
      if (this.active.has(key)) this.rebuildQueue.add(key);
    }
    field.dirtyChunks.clear();

    // 녹고 있는 청크는 매 프레임 더러워지므로, 청크마다 chunkRebuildMinSec에 한 번만 다시 만듦
    let budget = budgetOverride ?? BALANCE.world.chunkRebuildsPerFrame;
    const now = performance.now();
    const minMs = budgetOverride === undefined ? BALANCE.world.chunkRebuildMinSec * 1000 : 0;
    for (const key of this.rebuildQueue) {
      if (budget <= 0) break;
      const entry = this.active.get(key);
      if (entry && now - entry.builtAt < minMs) continue;
      this.rebuildQueue.delete(key);
      if (!entry) continue;
      budget--;
      this._build(entry);
    }
    this.stats.active = this.active.size;
    this.stats.pooled = this.pools[NEAR].length + this.pools[MID].length;
  }

  /** 공통 지면 해빙 비주얼: 축축한 흙 -> 이끼 -> 생기 있는 초록 패치로 자연스럽게 드러남 */
  _soilColor(x, z, dSmooth = 0) {
    const n1 = 0.5 + 0.5 * Math.sin(x * 0.42 + z * 0.36) * Math.cos(x * 0.28 - z * 0.48);
    const n2 = 0.5 + 0.5 * Math.sin(x * 0.17 - z * 0.21 + 1.3);
    this._soil.copy(this.colors.soilDark).lerp(this.colors.soilMid, n1);
    // 눈 경계 바로 안쪽은 축축한 흙, 완전히 녹아 햇볕을 받은 중심부는 선명한 이끼·풀밭 패치
    const dryFactor = 1 - smoothstep(0.0, 0.12, dSmooth);
    const mossMask = smoothstep(0.32, 0.72, n2 * 0.65 + n1 * 0.35) * dryFactor;
    if (mossMask > 0.01) {
      this._moss.copy(this.colors.mossDark).lerp(this.colors.mossBright, n1);
      this._soil.lerp(this._moss, mossMask * 0.85);
    }
    return this._soil;
  }

  /** 깊이 -> 보이는 높이·색 (고채도 시안-화이트 툰 설원 & 흙->이끼 해빙) */
  _shade(dRaw, dSmooth, x, z) {
    const c = this.colors;
    if (dRaw <= 0.01 && dSmooth <= 0.025) return { lift: 0, color: this._soilColor(x, z, dSmooth) };
    const wallScale = 1.0 + 0.42 * smoothstep(0.45, 1.05, dSmooth);
    const edgeDip = dSmooth < 0.16 ? (1 - dSmooth / 0.16) * -0.07 : 0;
    const lift = dSmooth * wallScale + edgeDip;
    const deepTintStart = BALANCE.zones[0].snowDepth * 1.15;
    let color;
    if (dSmooth < 0.22) color = this._tmp.copy(this._soilColor(x, z, dSmooth)).lerp(c.wet, smoothstep(0, 0.07, dSmooth)).lerp(c.sun, Math.min(1, dSmooth / 0.22));
    else if (dSmooth < deepTintStart) color = this._tmp.copy(c.sun);
    else color = this._tmp.copy(c.wall).lerp(c.shadow, Math.min(1, (dSmooth - deepTintStart) / 3.8) * 0.42);
    return { lift, color };
  }

  _build(entry) {
    const { field, chunkSize } = this;
    const geom = entry.mesh.geometry;
    const { segs, side, gridCount, edges } = geom.userData;
    const stepS = field.n / segs;           // 표본 간격 (1 또는 4)
    const stepM = chunkSize / segs;
    const ix0 = entry.cx * field.n;
    const iz0 = entry.cz * field.n;
    const x0 = entry.cx * chunkSize;
    const z0 = entry.cz * chunkSize;
    const smoothOn = stepS === 1;
    const pad = smoothOn ? 2 : 1;           // 스무딩 1칸 + 법선 1칸
    const w = side + pad * 2;
    const raw = this._raw;
    const sm = this._smooth;
    const h = this._height;

    for (let j = 0; j < w; j++) {
      for (let i = 0; i < w; i++) {
        raw[j * w + i] = field.depthAt(ix0 + (i - pad) * stepS, iz0 + (j - pad) * stepS);
      }
    }
    const inner = smoothOn ? 1 : 0;
    for (let j = inner; j < w - inner; j++) {
      for (let i = inner; i < w - inner; i++) {
        const k = j * w + i;
        if (!smoothOn) {
          sm[k] = raw[k];
          continue;
        }
        sm[k] = raw[k] * 0.44
          + (raw[k - w] + raw[k + w] + raw[k - 1] + raw[k + 1]) * 0.1
          + (raw[k - w - 1] + raw[k - w + 1] + raw[k + w - 1] + raw[k + w + 1]) * 0.04;
      }
    }

    const pos = geom.attributes.position.array;
    const col = geom.attributes.color.array;
    const nor = geom.attributes.normal.array;
    let minY = Infinity;
    let maxY = -Infinity;

    // 높이: 격자 + 법선용 한 칸 둘레
    for (let j = inner; j < w - inner; j++) {
      for (let i = inner; i < w - inner; i++) {
        const k = j * w + i;
        const x = x0 + (i - pad) * stepM;
        const z = z0 + (j - pad) * stepM;
        const ground = getGroundElevation(x, z);
        const { lift, color } = this._shade(raw[k], sm[k], x, z);
        h[k] = ground + lift;
        const gi = i - pad;
        const gj = j - pad;
        if (gi < 0 || gj < 0 || gi >= side || gj >= side) continue;
        const v = gj * side + gi;
        pos[v * 3 + 1] = h[k];
        col[v * 3] = color.r;
        col[v * 3 + 1] = color.g;
        col[v * 3 + 2] = color.b;
        if (h[k] < minY) minY = h[k];
        if (h[k] > maxY) maxY = h[k];
      }
    }

    for (let gj = 0; gj < side; gj++) {
      for (let gi = 0; gi < side; gi++) {
        const k = (gj + pad) * w + (gi + pad);
        const nx = h[k - 1] - h[k + 1];
        const ny = 2 * stepM;
        const nz = h[k - w] - h[k + w];
        const len = Math.hypot(nx, ny, nz) || 1;
        const v = (gj * side + gi) * 3;
        nor[v] = nx / len;
        nor[v + 1] = ny / len;
        nor[v + 2] = nz / len;
      }
    }

    // 치마: 가장자리 정점을 아래로 내려 LOD 이음매 틈을 가림
    const skirt = BALANCE.world.skirtDepthM;
    edges.forEach((at, e) => {
      for (let k = 0; k < side; k++) {
        const s = at(k) * 3;
        const d = (gridCount + e * side + k) * 3;
        pos[d + 1] = pos[s + 1] - skirt;
        col[d] = col[s];
        col[d + 1] = col[s + 1];
        col[d + 2] = col[s + 2];
        nor[d] = nor[s];
        nor[d + 1] = nor[s + 1];
        nor[d + 2] = nor[s + 2];
      }
    });

    geom.attributes.position.needsUpdate = true;
    geom.attributes.color.needsUpdate = true;
    geom.attributes.normal.needsUpdate = true;
    const half = chunkSize * 0.5;
    const lowY = minY - skirt;
    geom.boundingSphere.center.set(half, (lowY + maxY) * 0.5, half);
    geom.boundingSphere.radius = Math.hypot(half, half, (maxY - lowY) * 0.5);
    entry.builtAt = performance.now();
    this.stats.builds++;
  }

  dispose() {
    for (const entry of this.active.values()) this._release(entry);
    this.active.clear();
    for (const pool of this.pools) {
      for (const mesh of pool) {
        this.scene.remove(mesh);
        mesh.geometry.dispose();
      }
      pool.length = 0;
    }
  }
}
