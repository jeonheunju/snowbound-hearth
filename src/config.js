/**
 * SNOWBOUND HEARTH — World, 3-Zone Concentric Terrain (Glacial Slopes & Ice Trenches), Player & Palette
 */

import { BALANCE, getWorldSize } from './data/balance.js?v=54';

export const VERSION = '54';

export const PALETTE = Object.freeze({
  // Style 3: Toon Shading & Comic Ink — 고채도 시안-화이트 설원 + 축축한 흙/이끼 해빙 + 강렬한 주황-노랑 열기
  snowSun: 0xf4fcff,
  snowShadow: 0x76cff5,
  snowWallTint: 0xb7ebff,
  snowWetEdge: 0x3eb8e6,
  thawedSoilDark: 0x452d1f,
  thawedSoilMid: 0x6b472f,
  thawedMossDark: 0x2f7d43,
  thawedMossBright: 0x59bd57,

  // Comic Ink & Thermal Accents
  inkBlack: 0x10131a,
  hearthStone: 0x4b5c6e,
  hearthIron: 0x222933,
  fireCore: 0xfff899,
  fireMid: 0xff7b14,
  fireOuter: 0xff3b14,
  goldEmber: 0xffcc29,

  // High-Saturation Cyan Comic Sky & Crisp Sun
  skyHorizon: '#c9f4ff',
  skyMid: '#5ecbff',
  skyZenith: '#1e88e5',
  fogColor: 0xbdeeff,
  fogDensity: 0.0056,
  sunColor: 0xfff5d6,
  hemiSky: 0x8be4ff,
  hemiGround: 0x4b7d55,
});

const { half } = getWorldSize();

export const PLAYER = Object.freeze({
  fov: 76,
  eyeHeight: 1.68,
  radius: 0.42,
  gravity: 20.0,
  jumpSpeed: 7.0,
  mouseSensitivity: 0.0022,
  worldBound: half - BALANCE.world.edgeMarginM,
  spawnX: 0,
  spawnZ: 4.2,
  spawnYaw: Math.PI,
  spawnPitch: -0.08,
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
 * - Zone 2 (80 ~ 220m, 소나무 협곡 & 빙하 경사로): 105m 능선에서 210m까지 길게 뻗은 자연 내리막 경사 + 156m 얕은 얼음 도랑(점프 램프 도약 지형)
 * - Zone 3 (220 ~ 420m, 고대 열기 유적 평원): 고속 순환 코스 구축에 최적화된 광활한 평원
 */
export function getGroundElevation(x, z) {
  const dist = Math.hypot(x, z);
  const angle = Math.atan2(z, x);

  // 중앙 화로 반경 10m 완전 평탄
  const flatMask = smoothstep(9.0, 18.0, dist);
  const microWave =
    (0.24 * Math.sin(x * 0.055) * Math.cos(z * 0.055) +
      0.12 * Math.sin(x * 0.13 - z * 0.11)) *
    flatMask;

  // Zone 2 빙하 경사로: 78m~108m에서 +7.2m 능선으로 올라갔다 108m~218m까지 긴 자연 내리막
  const riseZ2 = smoothstep(76.0, 108.0, dist);
  const slopeDownZ2 = 1.0 - smoothstep(108.0, 218.0, dist);
  const canyonRidge = 0.8 + 0.2 * Math.cos(angle * 4.0);
  const glacialSlope = 6.8 * riseZ2 * slopeDownZ2 * canyonRidge;

  // Zone 2 얕은 얼음 도랑 (반경 156m 부근, 폭 약 9m, 깊이 -2.0m — 점프 램프로 시원하게 도약 가능)
  const trenchDist = Math.abs(dist - 156.0);
  const trenchMask = Math.max(0, 1.0 - trenchDist / 5.5);
  const iceTrench = -2.1 * trenchMask * trenchMask * (0.75 + 0.25 * Math.sin(angle * 6.0));

  // Zone 3 고대 열기 유적 평원: 광활한 평탄 고지대 (+0.6m)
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
