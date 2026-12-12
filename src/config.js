/**
 * SNOWBOUND HEARTH — World, 3-Zone Concentric Terrain (Glacial Slopes & Ice Trenches), Player & Hand-Painted Steampunk Palette
 */

import { BALANCE, getWorldSize } from './data/balance.js?v=55';

export const VERSION = '55';

export const PALETTE = Object.freeze({
  // Style 1: 손그림 스팀펑크 (Hand-Painted Warm Steampunk)
  // 차가운 청백 설원 그림자 vs 따뜻한 겨울 오후 햇빛 & 용암/황동/구리 포인트
  snowSun: 0xe8f2fa,
  snowShadow: 0xa7c2dc,
  snowWallTint: 0xc8dced,
  snowWetEdge: 0xa7bacb,
  thawedSoilDark: 0x4e3b2b,
  thawedSoilMid: 0x6b5038,
  thawedMossDark: 0x476130,
  thawedMossBright: 0x5c7a3d,

  // Steampunk Metals, Masonry & Pine Accents
  castIron: 0x2f3338,
  darkIron: 0x23262b,
  agedBrass: 0xb88944,
  warmCopper: 0xc46c3b,
  hearthStone: 0x5e666e,
  hearthIron: 0x2b2e33,
  pineNeedle: 0x2c4a3e,
  pineSnow: 0xedf5fc,

  // Molten Thermal Emissives (HDR > 0.85 -> UnrealBloomPass 반응)
  fireCore: 0xfff2a6,
  fireMid: 0xff8a2b,
  fireOuter: 0xff4500,
  goldEmber: 0xffb800,

  // Winter Afternoon Alpine Sky & Fog
  skyHorizon: '#D8E6F2',
  skyMid: '#8CB4DC',
  skyZenith: '#4A78A8',
  fogColor: 0xcfe0ee,
  fogDensity: 0.0042,
  sunColor: 0xfff1d6,
  hemiSky: 0xb8d8f8,
  hemiGround: 0x6f7f94,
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
  spawnX: 0,
  spawnZ: 4.4,
  spawnYaw: Math.PI,
  spawnPitch: -0.09,
});

export const WORLD = Object.freeze({
  hearthPos: { x: 0, y: 0, z: 0 },
  maxParticles: 760,
});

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

  const flatMask = smoothstep(9.0, 18.0, dist);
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
