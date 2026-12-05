/**
 * SNOWBOUND HEARTH — World Coordinates, Palette, Camera & Performance Config
 * Reference: docs/03_ART_VISUAL_AND_AUDIO_SPEC.md, docs/04_ARCHITECTURE_AND_QA_SPEC.md
 */

export const VERSION = '1';

export const PALETTE = Object.freeze({
  // Snow & Soil
  snowSun: 0xdce6f2,
  snowShadow: 0x8fa6c0,
  snowWetEdge: 0x6d87a3,
  thawedSoilDark: 0x2b211a,
  thawedSoilMid: 0x3e2f23,

  // Timber & Resin
  pineBark: 0x3b281e,
  pineNeedles: 0x273c2c,
  pineNeedlesSnow: 0x8ea4b8,
  woodInner: 0xd9a76a,
  woodRing: 0xa67442,
  choppingStump: 0x4a3426,
  goldenResin: 0xffb703,

  // Hearth Fire
  fireCore: 0xfff3b0,
  fireMid: 0xff7a1a,
  fireOuter: 0xd9381e,
  hearthPointLight: 0xff6b1a,

  // Metals & Stone
  scrapRust: 0x5c473d,
  steelRefined: 0x7c8b99,
  graniteStone: 0x6b7075,

  // Atmosphere & Lighting
  skyHorizon: '#c8b8a6',
  skyZenith: '#52657a',
  fogColor: 0xb8c6d4,
  fogDensity: 0.014,
  sunColor: 0xffe4b5,
  hemiSky: 0x9bb5ce,
  hemiGround: 0x3a2e25,
});

export const WORLD = Object.freeze({
  gridSegments: 95,       // 95 segments => 96 x 96 = 9,216 vertices
  fieldSize: 88,          // 88m x 88m snowfield
  hearthPos: { x: -1.45, y: 0, z: 0.65 },
  blockPos: { x: 1.65, y: 0, z: 2.15 },
  cabinPos: { x: -6.2, y: 0, z: -3.4 },

  camera: {
    fov: 45,
    near: 0.2,
    far: 180,
    pos: { x: 0.35, y: 4.95, z: 8.75 },
    lookAt: { x: -0.05, y: 0.95, z: -4.4 },
    shakeDecaySec: 0.12,
  },

  pools: {
    maxWoodPieces: 120,
    maxParticles: 600,
    normalUpdateIntervalSec: 0.25,
  },
});

/**
 * 설산 기저 지형 높이 함수 (해빙 후 드러나는 흙바닥 고도)
 * 앞마당(모닥불·모탕 부근)은 평탄하고 뒤쪽 설산 비탈로 갈수록 완만하게 높아짐
 */
export function getGroundElevation(x, z) {
  const distFromYard = Math.hypot(x - 0.1, z - 1.2);
  const yardFlatMask = Math.min(1, Math.max(0, (distFromYard - 4.2) / 6.0));
  const northSlope = z < -1.5 ? Math.pow(Math.min(36, -1.5 - z), 1.12) * 0.105 : 0;
  const sideBowl = Math.pow(Math.abs(x) / 26, 1.8) * 1.35;
  const undulation = 0.14 * Math.sin(x * 0.19) * Math.cos(z * 0.17);
  return (northSlope + sideBowl + undulation) * yardFlatMask;
}
