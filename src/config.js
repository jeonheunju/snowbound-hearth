/**
 * SNOWBOUND HEARTH — World, 3-Zone Concentric Terrain & Restored Warm Winter Dusk Palette (from c2b325c)
 *
 * - c2b325c 초기 배경의 따뜻한 석양 지평선(#dfcab4) -> 겨울 슬레이트 하늘(#5f768f), 황혼 3점 라이팅, 설원/해빙토/수종 팔레트 복원
 * - Phase 1~3 신규 3구역 동심원 설원 지형(앞마당 분지 / 빙하 경사로 & 얼음 도랑 / 고대 열기 유적 평원) 100% 유지
 */

import { BALANCE, getWorldSize } from './data/balance.js?v=77';

export const VERSION = '77';

export const PALETTE = Object.freeze({
  // Restored c2b325c Snow & Thawed Soil Palette
  snowSun: 0xdce6f2,
  snowShadow: 0x8fa6c0,
  snowWallTint: 0xc5d6e8,
  snowWetEdge: 0x6d87a3,
  thawedSoilDark: 0x3a2b20,
  thawedSoilMid: 0x523e2e,
  thawedMossDark: 0x425233,
  thawedMossBright: 0x566c3c,

  // Restored c2b325c Forest Species & Alpine Stone
  pineBark: 0x4b3427,
  pineNeedles: 0x273c2c,
  pineNeedle: 0x273c2c,
  pineSnow: 0xdce6f2,
  birchBark: 0xdfd9cc,
  birchMarking: 0x262320,
  birchLeaves: 0x869458,
  oakBark: 0x38281e,
  oakLeaves: 0x3c4f2d,
  graniteStone: 0x6b7075,

  // Steampunk Metals & Masonry (harmonized with warm dusk lighting)
  castIron: 0x2f3338,
  darkIron: 0x23262b,
  agedBrass: 0xb88944,
  warmCopper: 0xc46c3b,
  hearthStone: 0x6b7075,
  hearthIron: 0x2c3137,

  // Restored c2b325c Hearth Fire & Molten Emissives
  basaltChip: 0x2b211b,
  fireCore: 0xfff3b0,
  fireMid: 0xff7a1a,
  fireOuter: 0xd9381e,
  goldEmber: 0xffb703,
  hearthPointLight: 0xff6b1a,

  // Restored c2b325c Warm Dusk-Winter Atmosphere & Lighting
  skyHorizon: '#dfcab4',
  skyMid: '#9aa4b2',
  skyZenith: '#5f768f',
  fogColor: 0xb8c6d4,
  fogDensity: 0.0068,
  sunColor: 0xffe4b5,
  hemiSky: 0xb4cde4,
  hemiGround: 0x7a6a5e,
  rimColor: 0xffbe88,
});

const { half } = getWorldSize();

export const PLAYER = Object.freeze({
  fov: 74,
  eyeHeight: 1.68,
  radius: 0.42,
  gravity: 20.0,
  jumpSpeed: 7.0,
  mouseSensitivity: 0.0022,
  worldBound: half - BALANCE.world.edgeMarginM,
  spawnX: BALANCE.outpost.layout.spawn.x,
  spawnZ: BALANCE.outpost.layout.spawn.z,
  spawnYaw: Math.PI,
  spawnPitch: -0.09,
});

export const WORLD = Object.freeze({
  hearthPos: { x: 0, y: 0, z: 0 },
  // 거점(Outpost 01) 밖의 랜드마크. 거점 배치는 아래 OUTPOST
  bridgePos: { x: 0.0, y: 0, z: -26.5 },
  minePos: { x: -30.5, y: 0, z: -36.5 },
  outpostPos: { x: 24.5, y: 0, z: -31.5 },
  gatePos: { x: 0.0, y: 0, z: -56.0 },
  maxParticles: 760,
});

/** v74: 제1 지열 대피소 & 정비 격납고 배치 (원본: balance.js outpost.layout) */
export const OUTPOST = BALANCE.outpost.layout;

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / Math.max(1e-6, e1 - e0)));
  return t * t * (3 - 2 * t);
}

/**
 * 3구역 동심원 설원 기저 지형 고도:
 * - Zone 1 (0 ~ 80m, 앞마당 분지): 평탄 분지 + 외곽 완만한 구릉
 * - Zone 2 (80 ~ 220m, 소나무 협곡 & 빙하 경사로): 108m 능선에서 218m까지 긴 자연 내리막 경사 + 156m 얕은 얼음 도랑
 * - Zone 3 (220 ~ 420m, 고대 열기 유적 평원): 광활한 평원
 */
export function getGroundElevation(x, z) {
  const dist = Math.hypot(x, z);
  const angle = Math.atan2(z, x);

  const flatMask = smoothstep(16.0, 25.0, dist);
  const microWave =
    (0.24 * Math.sin(x * 0.055) * Math.cos(z * 0.055) +
      0.12 * Math.sin(x * 0.13 - z * 0.11)) *
    flatMask;

  const riseZ2 = smoothstep(76.0, 108.0, dist);
  const slopeDownZ2 = 1.0 - smoothstep(108.0, 218.0, dist);
  const canyonRidge = 0.8 + 0.2 * Math.cos(angle * 4.0);
  const glacialSlope = 6.8 * riseZ2 * slopeDownZ2 * canyonRidge;

  const trenchDist = Math.abs(dist - 156.0);
  const trenchMask = Math.max(0, 1.0 - trenchDist / 5.5);
  const iceTrench = -2.1 * trenchMask * trenchMask * (0.75 + 0.25 * Math.sin(angle * 6.0));

  const plainsZ3 = 0.6 * smoothstep(210.0, 240.0, dist);

  return microWave + glacialSlope + iceTrench + plainsZ3;
}

/** 지형 기울기(법선 기울기 근사): 내리막 경사 구름 가속 계산용 */
export function getGroundSlope(x, z) {
  const e = 0.6;
  const dhdx = (getGroundElevation(x + e, z) - getGroundElevation(x - e, z)) / (2 * e);
  const dhdz = (getGroundElevation(x, z + e) - getGroundElevation(x, z - e)) / (2 * e);
  return { dhdx, dhdz };
}
