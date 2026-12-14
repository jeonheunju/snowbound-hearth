/**
 * SNOWBOUND HEARTH — Hand-Painted Warm Steampunk PBR Material & Procedural Texture Library
 *
 * - 주철·황동·구리·벽돌은 textureLibrary의 그림 텍스처, 나머지는 256px 회화적 브러시 질감 CanvasTexture
 * - 그림을 읽기 전이거나 파일이 없으면 주철·황동·벽돌도 브러시 질감으로 보인다
 * - 주철(#2F3338), 낡은 황동(#B88944), 망치질 구리(#C46C3B), 석조, 오일드 우드, 방한 가죽, 양털 커프스, 상단 적설, 압력 게이지
 * - RoomEnvironment IBL 환경맵에 반응하는 물리 기반 PBR 머티리얼을 캐시 공유
 */

import { getTiledMaps } from './textureLibrary.js?v=77';

const _libCache = new WeakMap();

// 그림 한 장이 덮는 실제 크기 (m). PartBatch가 이 값으로 부품 크기에 맞는 UV를 만든다
const IRON_TILE_M = 2.2;
const BRICK_TILE_M = 1.5;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(size = 256) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  return c;
}

function toTexture(THREE, canvas, isColor = true, repeat = 1) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** 회화적 브러시 스트로크 + 해머드/그레인 질감 텍스처 페어 생성 */
function createPaintedPair(THREE, opts) {
  const {
    size = 256,
    baseHex,
    darkHex,
    lightHex,
    strokes = 320,
    strokeW = 14,
    strokeH = 4,
    angleRange = Math.PI,
    grain = 14,
    seed = 101,
    repeat = 1,
    brickLines = false,
  } = opts;

  const rng = mulberry32(seed);
  const colC = makeCanvas(size);
  const bumpC = makeCanvas(size);
  const cCtx = colC.getContext('2d');
  const bCtx = bumpC.getContext('2d');

  cCtx.fillStyle = baseHex;
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // 회화적 붓터치 레이어
  for (let i = 0; i < strokes; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const w = strokeW * (0.55 + rng() * 0.95);
    const h = strokeH * (0.55 + rng() * 0.95);
    const ang = (rng() - 0.5) * angleRange;
    const isLight = rng() > 0.48;
    const alpha = 0.08 + rng() * 0.16;

    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        if (x + ox < -w || x + ox > size + w || y + oy < -h || y + oy > size + h) continue;
        cCtx.save();
        cCtx.translate(x + ox, y + oy);
        cCtx.rotate(ang);
        cCtx.globalAlpha = alpha;
        cCtx.fillStyle = isLight ? lightHex : darkHex;
        cCtx.beginPath();
        cCtx.roundRect(-w * 0.5, -h * 0.5, w, h, h * 0.45);
        cCtx.fill();
        cCtx.restore();

        bCtx.save();
        bCtx.translate(x + ox, y + oy);
        bCtx.rotate(ang);
        bCtx.globalAlpha = alpha * 1.15;
        bCtx.fillStyle = isLight ? '#c8c8c8' : '#3a3a3a';
        bCtx.fillRect(-w * 0.5, -h * 0.5, w, h);
        bCtx.restore();
      }
    }
  }

  // 석조 블록 줄눈
  if (brickLines) {
    const rows = 4;
    const rowH = size / rows;
    cCtx.strokeStyle = 'rgba(20, 22, 26, 0.55)';
    cCtx.lineWidth = 4;
    bCtx.strokeStyle = '#181818';
    bCtx.lineWidth = 5;
    for (let r = 0; r < rows; r++) {
      const y = r * rowH;
      cCtx.beginPath();
      cCtx.moveTo(0, y);
      cCtx.lineTo(size, y);
      cCtx.stroke();
      bCtx.beginPath();
      bCtx.moveTo(0, y);
      bCtx.lineTo(size, y);
      bCtx.stroke();

      const cols = 3;
      const offset = (r % 2) * (size / (cols * 2));
      for (let col = 0; col < cols; col++) {
        const x = (col * (size / cols) + offset) % size;
        cCtx.beginPath();
        cCtx.moveTo(x, y);
        cCtx.lineTo(x, y + rowH);
        cCtx.stroke();
        bCtx.beginPath();
        bCtx.moveTo(x, y);
        bCtx.lineTo(x, y + rowH);
        bCtx.stroke();
      }
    }
  }

  // 미세 입자 노이즈
  if (grain > 0) {
    const img = cCtx.getImageData(0, 0, size, size);
    const bImg = bCtx.getImageData(0, 0, size, size);
    const d = img.data;
    const bd = bImg.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (rng() - 0.5) * grain;
      d[i] = Math.max(0, Math.min(255, d[i] + n));
      d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
      d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
      const bn = (rng() - 0.5) * grain * 1.6;
      const bv = Math.max(0, Math.min(255, bd[i] + bn));
      bd[i] = bd[i + 1] = bd[i + 2] = bv;
    }
    cCtx.putImageData(img, 0, 0);
    bCtx.putImageData(bImg, 0, 0);
  }

  return {
    map: toTexture(THREE, colC, true, repeat),
    bumpMap: toTexture(THREE, bumpC, false, repeat),
  };
}

/** 스팀펑크 아날로그 황동 압력 계기판 다이얼 텍스처 */
function createPressureGaugeTexture(THREE) {
  const size = 128;
  const c = makeCanvas(size);
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.44;

  // 빈티지 상아색 다이얼
  const grad = ctx.createRadialGradient(cx, cy - 6, 4, cx, cy, r);
  grad.addColorStop(0, '#fff7df');
  grad.addColorStop(0.78, '#e8d5a8');
  grad.addColorStop(1, '#9e8152');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  // 위험 압력 주황-적색 아크
  ctx.strokeStyle = '#d94816';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.78, -Math.PI * 0.25, Math.PI * 0.22);
  ctx.stroke();

  // 눈금선
  ctx.strokeStyle = '#2b241c';
  ctx.lineWidth = 2.5;
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.78 + (i / 10) * Math.PI * 1.44;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r * 0.64, cy + Math.sin(a) * r * 0.64);
    ctx.lineTo(cx + Math.cos(a) * r * 0.86, cy + Math.sin(a) * r * 0.86);
    ctx.stroke();
  }

  // 계기 바늘
  const na = -Math.PI * 0.12;
  ctx.strokeStyle = '#1b1815';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - Math.cos(na) * 8, cy - Math.sin(na) * 8);
  ctx.lineTo(cx + Math.cos(na) * r * 0.72, cy + Math.sin(na) * r * 0.72);
  ctx.stroke();

  // 중앙 황동 핀
  ctx.fillStyle = '#c48d36';
  ctx.beginPath();
  ctx.arc(cx, cy, 6, 0, Math.PI * 2);
  ctx.fill();

  return toTexture(THREE, c, true, 1);
}

/**
 * 스팀펑크 공유 PBR 머티리얼 세트 획득 (THREE 인스턴스당 1회 캐시)
 */
export function getSteampunkMaterials(THREE) {
  let lib = _libCache.get(THREE);
  if (lib) return lib;

  const ironTex = createPaintedPair(THREE, {
    baseHex: '#2F3338',
    darkHex: '#1D2024',
    lightHex: '#4C545E',
    strokes: 360,
    strokeW: 16,
    strokeH: 6,
    grain: 18,
    seed: 101,
  });

  const brassTex = createPaintedPair(THREE, {
    baseHex: '#B88944',
    darkHex: '#6E4C1E',
    lightHex: '#E8C178',
    strokes: 380,
    strokeW: 26,
    strokeH: 3,
    angleRange: 0.22,
    grain: 12,
    seed: 202,
  });

  const stoneTex = createPaintedPair(THREE, {
    baseHex: '#5E666E',
    darkHex: '#3A4047',
    lightHex: '#848E99',
    strokes: 320,
    strokeW: 18,
    strokeH: 10,
    grain: 22,
    seed: 404,
    brickLines: true,
  });

  const woodTex = createPaintedPair(THREE, {
    baseHex: '#5A3923',
    darkHex: '#382113',
    lightHex: '#855838',
    strokes: 420,
    strokeW: 40,
    strokeH: 3,
    angleRange: 0.1,
    grain: 10,
    seed: 505,
  });

  const leatherTex = createPaintedPair(THREE, {
    baseHex: '#4A2C1B',
    darkHex: '#2C180E',
    lightHex: '#6D432B',
    strokes: 340,
    strokeW: 12,
    strokeH: 8,
    grain: 16,
    seed: 606,
  });

  const woolTex = createPaintedPair(THREE, {
    baseHex: '#DDD6C8',
    darkHex: '#B8AE9E',
    lightHex: '#EAE4D8',
    strokes: 460,
    strokeW: 8,
    strokeH: 8,
    grain: 18,
    seed: 707,
  });

  const snowTex = createPaintedPair(THREE, {
    baseHex: '#CDDCEB',
    darkHex: '#B1C6DC',
    lightHex: '#DEEBF6',
    strokes: 260,
    strokeW: 22,
    strokeH: 12,
    grain: 10,
    seed: 808,
  });

  const gaugeTex = createPressureGaugeTexture(THREE);

  const ironMaps = getTiledMaps(THREE, 'cast_iron', 0.025, 1, 1, ironTex.map);
  const brassMaps = getTiledMaps(THREE, 'weathered_brass', 0.018, 1, 1, brassTex.map);
  const brickMaps = getTiledMaps(THREE, 'frosted_brick', 0.03, 1, 1, stoneTex.map);

  const mkShared = (opts) => {
    const { userData, ...rest } = opts;
    const m = new THREE.MeshStandardMaterial(rest);
    Object.assign(m.userData, userData, { shared: true });
    return m;
  };

  lib = {
    castIron: mkShared({
      color: 0xd8dde2,
      ...ironMaps,
      metalness: 0.75,
      roughness: 0.42,
      userData: { tileM: IRON_TILE_M },
    }),
    darkIron: mkShared({
      color: 0x9aa1a9,
      ...ironMaps,
      metalness: 0.78,
      roughness: 0.48,
      userData: { tileM: IRON_TILE_M },
    }),
    agedBrass: mkShared({
      color: 0xffffff,
      ...brassMaps,
      metalness: 0.72,
      roughness: 0.34,
    }),
    agedBrassDouble: mkShared({
      color: 0xffffff,
      ...brassMaps,
      metalness: 0.72,
      roughness: 0.34,
      side: THREE.DoubleSide,
    }),
    // 황동과 같은 그림에 붉은 기를 입혀 구리로 쓴다
    copper: mkShared({
      color: 0xffa98c,
      ...brassMaps,
      metalness: 0.72,
      roughness: 0.34,
    }),
    brick: mkShared({
      color: 0xffffff,
      ...brickMaps,
      metalness: 0.02,
      roughness: 0.88,
      userData: { tileM: BRICK_TILE_M },
    }),
    stone: mkShared({
      color: 0xffffff,
      map: stoneTex.map,
      bumpMap: stoneTex.bumpMap,
      bumpScale: 0.045,
      metalness: 0.04,
      roughness: 0.86,
    }),
    wood: mkShared({
      color: 0xffffff,
      map: woodTex.map,
      bumpMap: woodTex.bumpMap,
      bumpScale: 0.028,
      metalness: 0.02,
      roughness: 0.78,
    }),
    leather: mkShared({
      color: 0xffffff,
      map: leatherTex.map,
      bumpMap: leatherTex.bumpMap,
      bumpScale: 0.026,
      metalness: 0.05,
      roughness: 0.65,
    }),
    woolFur: mkShared({
      color: 0xeae3d6,
      map: woolTex.map,
      bumpMap: woolTex.bumpMap,
      bumpScale: 0.04,
      metalness: 0.0,
      roughness: 0.94,
    }),
    // HDR Bloom 임계값(1.15) 하에서 번짐 0%로 깨끗하게 빛나는 상단 적설 머티리얼
    snowCap: mkShared({
      color: 0xdce8f4,
      map: snowTex.map,
      bumpMap: snowTex.bumpMap,
      bumpScale: 0.032,
      metalness: 0.0,
      roughness: 0.88,
    }),
    gaugeFace: mkShared({
      color: 0xffffff,
      map: gaugeTex,
      metalness: 0.08,
      roughness: 0.35,
    }),
    textures: {
      ironTex,
      brassTex,
      stoneTex,
      woodTex,
      leatherTex,
      woolTex,
      snowTex,
      gaugeTex,
    },
  };

  _libCache.set(THREE, lib);
  return lib;
}

/**
 * 스팀펑크 압력 게이지 서브 어셈블리 생성 헬퍼 (황동 베젤 + 상아색 다이얼 + 구리 연결관)
 */
export function buildPressureGauge(THREE, radius = 0.16) {
  const mats = getSteampunkMaterials(THREE);
  const g = new THREE.Group();

  const bezel = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius * 1.05, radius * 0.42, 16),
    mats.agedBrass
  );
  bezel.rotation.x = Math.PI * 0.5;
  g.add(bezel);

  const face = new THREE.Mesh(new THREE.CircleGeometry(radius * 0.86, 16), mats.gaugeFace);
  face.position.z = radius * 0.22;
  g.add(face);

  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.22, radius * 0.26, radius * 0.9, 8),
    mats.copper
  );
  stem.position.y = -radius * 1.15;
  g.add(stem);

  return g;
}

/**
 * 지붕/아치/기단 위에 얹히는 둥근 눈 쌓임 덩어리 생성 헬퍼
 */
export function buildSnowDriftCap(THREE, w, h, d, seed = 1) {
  const mats = getSteampunkMaterials(THREE);
  const geom = new THREE.SphereGeometry(0.5, 12, 8);
  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    if (y < 0) y *= 0.22; // 바닥면은 평평하게 안착
    const n = 1 + 0.09 * Math.sin(x * 7 + seed * 2.1) * Math.cos(z * 6 - seed);
    pos.setXYZ(i, x * w * n, y * h * n, z * d * n);
  }
  geom.computeVertexNormals();
  const mesh = new THREE.Mesh(geom, mats.snowCap);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}
