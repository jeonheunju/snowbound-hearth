/**
 * SNOWBOUND HEARTH — 열기 구체(Thermal Core Boulder) 마그마 암석 필드 (순수 JS, DOM/WebGL 없음)
 *
 * 단위 구 위의 방향 벡터 하나로 암석 판·균열·얼음 막을 모두 계산한다.
 * 지오메트리(buildMagmaBoulder)와 텍스처(paintMagmaRockMaps)가 같은 필드를 읽으므로
 * 용암이 흐르는 틈과 실제로 파인 골짜기가 항상 같은 자리에 온다.
 */

import { BALANCE } from '../data/balance.js?v=72';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, v) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a + (b - a) * t;

/** 0xRRGGBB -> [r, g, b] (sRGB 바이트) */
export const hexToRgb = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];

function hash3(ix, iy, iz) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(iz, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// 64³ 난수 격자를 미리 채워 두고 감아 쓴다 (텍셀마다 해시를 8번 계산하지 않도록)
const LAT = new Float32Array(64 * 64 * 64);
for (let i = 0; i < LAT.length; i++) LAT[i] = hash3(i & 63, (i >> 6) & 63, i >> 12);

function noise3(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  let fx = x - ix, fy = y - iy, fz = z - iz;
  const x0 = ix & 63, x1 = (ix + 1) & 63;
  const y0 = (iy & 63) << 6, y1 = ((iy + 1) & 63) << 6;
  const z0 = (iz & 63) << 12, z1 = ((iz + 1) & 63) << 12;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  fz = fz * fz * (3 - 2 * fz);
  const a = mix(mix(LAT[x0 + y0 + z0], LAT[x1 + y0 + z0], fx), mix(LAT[x0 + y1 + z0], LAT[x1 + y1 + z0], fx), fy);
  const b = mix(mix(LAT[x0 + y0 + z1], LAT[x1 + y0 + z1], fx), mix(LAT[x0 + y1 + z1], LAT[x1 + y1 + z1], fx), fy);
  return mix(a, b, fz);
}

function fbm3(x, y, z, octaves) {
  let v = 0, a = 0.5, sum = 0;
  for (let i = 0; i < octaves; i++) {
    v += a * noise3(x, y, z);
    sum += a;
    x = x * 2.03 + 11.7; y = y * 2.03 + 5.3; z = z * 2.03 + 17.9;
    a *= 0.5;
  }
  return v / sum;
}

/** 구 위에 고르게 흩은 뒤 흔들어 놓은 암석 판 중심들 */
function scatterSeeds(count, jitter, salt) {
  const seeds = [];
  for (let i = 0; i < count; i++) {
    const r = (k) => hash3(i, k, salt) - 0.5;
    const y0 = 1 - (2 * (i + 0.5)) / count;
    const rad = Math.sqrt(1 - y0 * y0);
    const a = i * 2.399963;
    const x = Math.cos(a) * rad + r(1) * jitter;
    const y = y0 + r(2) * jitter;
    const z = Math.sin(a) * rad + r(3) * jitter;
    const l = Math.hypot(x, y, z) || 1;
    // 판마다 면이 조금씩 다른 쪽으로 기울어 각진 바위 조각처럼 보인다
    const nx = x / l + r(4) * 0.42, ny = y / l + r(5) * 0.42, nz = z / l + r(6) * 0.42;
    const nl = Math.hypot(nx, ny, nz) || 1;
    seeds.push({ x: x / l, y: y / l, z: z / l, nx: nx / nl, ny: ny / nl, nz: nz / nl, h: hash3(i, 7, salt), phase: hash3(i, 8, salt) });
  }
  return seeds;
}

const V = BALANCE.thermalBoulder;
const PLATES = scatterSeeds(V.plateCount, 0.42, 69);
const SHARDS = scatterSeeds(V.shardCount, 0.26, 690);

/** 반지름 reach 안의 어떤 점에서도 1·2등이 될 수 있는 판만 추린다 */
function candidatesNear(seeds, x, y, z, reach) {
  const d = seeds.map((s) => Math.hypot(x - s.x, y - s.y, z - s.z));
  const second = [...d].sort((a, b) => a - b)[1];
  const list = [];
  for (let i = 0; i < seeds.length; i++) if (d[i] <= second + reach * 2) list.push(i);
  return list;
}

function nearestTwo(seeds, x, y, z, out, only = null) {
  let d1 = 99, d2 = 99, id = 0;
  const n = only ? only.length : seeds.length;
  for (let k = 0; k < n; k++) {
    const i = only ? only[k] : k;
    const s = seeds[i];
    const dx = x - s.x, dy = y - s.y, dz = z - s.z;
    const d = dx * dx + dy * dy + dz * dz;
    if (d < d1) { d2 = d1; d1 = d; id = i; } else if (d < d2) d2 = d;
  }
  out.id = id;
  out.edge = Math.sqrt(d2) - Math.sqrt(d1);
}

const _plate = { id: 0, edge: 0 };
const _shard = { id: 0, edge: 0 };

/** 균열 선이 자로 그은 듯 곧지 않도록 좌표를 비튼다 */
function warp(x, y, z, out) {
  const fineW = (noise3(x * 9 + 2, y * 9, z * 9) - 0.5) * 0.09;
  out.x = x + (noise3(x * 3.1 + 4, y * 3.1, z * 3.1) - 0.5) * 0.26 + fineW;
  out.y = y + (noise3(x * 3.1, y * 3.1 + 9, z * 3.1) - 0.5) * 0.26 - fineW;
  out.z = z + (noise3(x * 3.1, y * 3.1, z * 3.1 + 14) - 0.5) * 0.26 + fineW * 0.6;
}
const _w = { x: 0, y: 0, z: 0 };

/** 방향 (x,y,z) -> 구체 표면 반지름 배율 (평균 약 1, reliefMin~reliefMax) */
export function getBoulderRelief(x, y, z) {
  warp(x, y, z, _w);
  nearestTwo(PLATES, _w.x, _w.y, _w.z, _plate);
  nearestTwo(SHARDS, _w.x, _w.y, _w.z, _shard);
  const p = PLATES[_plate.id];
  const s = SHARDS[_shard.id];
  const facet = (1 + (p.h - 0.5) * V.plateStep) * (p.x * p.nx + p.y * p.ny + p.z * p.nz)
    / Math.max(0.72, x * p.nx + y * p.ny + z * p.nz);
  const body = mix(1, facet, V.facetMix);
  const clump = (fbm3(x * 1.7 + 8, y * 1.7, z * 1.7, 2) - 0.5) * V.clumpAmp;
  const shard = (s.h - 0.5) * V.shardStep * smooth(0, 0.07, _shard.edge);
  const grit = (fbm3(x * 8, y * 8, z * 8, 2) - 0.5) * V.gritAmp;
  const valley = 1 - smooth(0, V.crackValleyWidth, _plate.edge);
  const r = body + clump + (shard + grit) * (1 - valley) - valley * V.crackDepth;
  return Math.max(V.reliefMin, Math.min(V.reliefMax, r));
}

/** 방향 (x,y,z) -> 표면 재질 마스크. out: { lava, rim, ice, height, tone, phase } */
export function sampleMagmaSurface(x, y, z, out, near = null) {
  warp(x, y, z, _w);
  nearestTwo(PLATES, _w.x, _w.y, _w.z, _plate, near && near.plates);
  nearestTwo(SHARDS, _w.x, _w.y, _w.z, _shard, near && near.shards);
  const edge = _plate.edge;
  const flow = fbm3(x * 2.3 + 21, y * 2.3, z * 2.3, 2);
  // 굵은 주맥 ↔ 거의 식어 닫힌 틈: 굴러갈 때 무늬가 바뀌어 회전이 읽힌다
  const open = smooth(0.30, 0.62, flow);
  const width = V.lavaWidth * (0.42 + 0.95 * open);
  let lava = 1 - smooth(width * 0.45, width, edge);
  lava *= 0.55 + 0.45 * open;
  const hair = (1 - smooth(0.006, 0.02, _shard.edge)) * smooth(0.50, 0.66, flow) * 0.62;
  lava = Math.max(lava, hair);

  const rim = Math.max(
    Math.exp(-Math.max(0, edge - width * 0.6) / V.charRimWidth) * (0.35 + 0.65 * open),
    Math.exp(-_shard.edge / 0.018) * hair
  );

  const n = fbm3(x * 2.1 + 3, y * 2.1 + 31, z * 2.1, 2);
  const fine = fbm3(x * 13, y * 13, z * 13, 3);
  const ice = smooth(V.iceThreshold, V.iceThreshold + 0.05, n + (fine - 0.5) * 0.16) * smooth(width + 0.015, width + 0.085, edge);

  const pits = smooth(0.60, 0.78, noise3(x * 30, y * 30, z * 30));
  const speck = noise3(x * 70, y * 70, z * 70);
  const crust = 0.56 + (SHARDS[_shard.id].h - 0.5) * 0.22 + (fine - 0.5) * 0.62 - pits * 0.20 + (speck - 0.5) * 0.10
    - (1 - smooth(0, 0.035, _shard.edge)) * 0.16;
  const film = ice > 0 ? 0.62 + (noise3(x * 6, y * 6, z * 6) - 0.5) * 0.16 + (fine - 0.5) * 0.22 : 0.62;
  const cut = 1 - smooth(width * 0.5, width + 0.05, edge);

  out.lava = clamp01(lava);
  out.rim = clamp01(rim);
  out.ice = clamp01(ice * (1 - lava));
  out.height = clamp01(mix(crust, film, ice) * (1 - cut * 0.94) - hair * 0.3);
  out.tone = clamp01(0.5 + (fine - 0.5) * 1.5 + (PLATES[_plate.id].h - 0.5) * 0.5 + (speck - 0.5) * 0.4);
  out.phase = PLATES[_plate.id].phase * 0.35 + flow * 0.65;
  return out;
}

/**
 * 등장방형 RGBA 바이트 4장.
 * albedo(sRGB) / lava(R=용암, G=달아오른 숯 가장자리, B=흐름 위상) / bump / rough
 */
export function paintMagmaRockMaps(width, height) {
  const size = width * height * 4;
  const albedo = new Uint8ClampedArray(size);
  const lava = new Uint8ClampedArray(size);
  const bump = new Uint8ClampedArray(size);
  const rough = new Uint8ClampedArray(size);
  const dark = hexToRgb(V.crustDark);
  const light = hexToRgb(V.crustLight);
  const iceRgb = hexToRgb(V.iceFilm);
  const s = {};
  const block = 16;
  // 블록 반대각선 + 좌표 비틀기 최대치(√3 × 0.165)만큼 여유를 두고 후보를 고른다
  const reach = Math.hypot(block / width, block / height / 2) * Math.PI + 0.29;
  const cols = Math.ceil(width / block);
  const near = new Array(cols);
  for (let py = 0; py < height; py++) {
    const lat = ((py + 0.5) / height) * Math.PI;
    const y = Math.cos(lat);
    const sl = Math.sin(lat);
    if (py % block === 0) {
      const la = ((py + block / 2) / height) * Math.PI;
      for (let b = 0; b < cols; b++) {
        const lo = (((b + 0.5) * block) / width) * Math.PI * 2;
        const cx = -Math.cos(lo) * Math.sin(la), cy = Math.cos(la), cz = Math.sin(lo) * Math.sin(la);
        near[b] = { plates: candidatesNear(PLATES, cx, cy, cz, reach), shards: candidatesNear(SHARDS, cx, cy, cz, reach) };
      }
    }
    for (let px = 0; px < width; px++) {
      const lon = ((px + 0.5) / width) * Math.PI * 2;
      // THREE.SphereGeometry의 UV 배치와 같은 방향
      sampleMagmaSurface(-Math.cos(lon) * sl, y, Math.sin(lon) * sl, s, near[(px / block) | 0]);
      const i = (py * width + px) * 4;
      const soot = 1 - 0.45 * s.rim;
      for (let c = 0; c < 3; c++) {
        const rock = mix(dark[c], light[c], s.tone) * soot;
        albedo[i + c] = mix(rock, iceRgb[c] * (0.35 + 0.95 * s.height), s.ice);
      }
      lava[i] = s.lava * 255;
      lava[i + 1] = s.rim * 255;
      lava[i + 2] = s.phase * 255;
      bump[i] = bump[i + 1] = bump[i + 2] = s.height * 255;
      const r = mix(mix(V.crustRoughness, V.iceRoughness, s.ice), 0.5, s.lava);
      rough[i] = rough[i + 1] = rough[i + 2] = r * 255;
      albedo[i + 3] = lava[i + 3] = bump[i + 3] = rough[i + 3] = 255;
    }
  }
  return { albedo, lava, bump, rough };
}

/** 구 정점 배열(xyz 반복)을 암석 덩어리로 변형한다 (제자리 수정) */
export function displaceBoulderPositions(array) {
  for (let i = 0; i < array.length; i += 3) {
    const l = Math.hypot(array[i], array[i + 1], array[i + 2]) || 1;
    const x = array[i] / l, y = array[i + 1] / l, z = array[i + 2] / l;
    const r = getBoulderRelief(x, y, z);
    array[i] = x * r;
    array[i + 1] = y * r;
    array[i + 2] = z * r;
  }
  return array;
}
