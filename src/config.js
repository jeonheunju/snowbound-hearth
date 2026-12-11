/**
 * SNOWBOUND HEARTH v2 — World Coordinates, First-Person Player Config, Palette
 * Reference: docs/03_ART_VISUAL_AND_AUDIO_SPEC.md, docs/04_ARCHITECTURE_AND_QA_SPEC.md
 */

import { BALANCE } from './data/balance.js?v=49';

export const VERSION = '49';

export const PALETTE = Object.freeze({
  // Snow & Soil
  snowSun: 0xdce6f2,
  snowShadow: 0x8fa6c0,
  snowWallTint: 0xc5d6e8,
  snowWetEdge: 0x6d87a3,
  thawedSoilDark: 0x3a2b20,
  thawedSoilMid: 0x523e2e,

  // Timber & Resin
  pineBark: 0x4b3427,
  pineNeedles: 0x273c2c,
  pineNeedlesGolden: 0x5c531c,
  pineNeedlesSnow: 0x8ea4b8,
  birchBark: 0xdfd9cc,
  birchMarking: 0x262320,
  birchLeaves: 0x869458,
  oakBark: 0x38281e,
  oakLeaves: 0x3c4f2d,
  deadwoodBark: 0x6b6258,
  charredBark: 0x17130f,
  charredVein: 0xff3a12,
  ironwoodBark: 0x3d5064,
  ironwoodNeedles: 0x2f4656,
  frostCrystal: 0xbfe6ff,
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
  canisterRed: 0xc93b2b,

  // Atmosphere & Lighting
  skyHorizon: '#dfcab4',
  skyZenith: '#5f768f',
  fogColor: 0xb8c6d4,
  fogDensity: 0.0105,
  sunColor: 0xffe4b5,
  hemiSky: 0xb4cde4,
  hemiGround: 0x7a6a5e, // 눈 반사광: 그늘진 면이 너무 검게 뭉개지지 않게
});

export const PLAYER = Object.freeze({
  fov: 76,
  eyeHeight: 1.68,
  radius: 0.42,
  gravity: 20.0,
  jumpSpeed: 6.6,
  reach: 3.8,
  mouseSensitivity: 0.0022,
  worldBound: Math.sqrt(BALANCE.world.areaM2) * 0.5 - BALANCE.world.edgeMarginM, // 10,000,000 m² 월드 끝 (±1579m)
  spawnX: 0,
  spawnZ: 3.4,
  spawnYaw: Math.PI,
  spawnPitch: -0.08,
});

export const WORLD = Object.freeze({
  legacyGridSegments: 95, // v48 이전 세이브의 96 x 96 적설 배열 해석용
  legacyFieldSize: 88,    // v48 이전 세이브의 88m 설원 한 변
  groundBowlClampM: 44,   // 옛 설원 밖에서는 옆 분지 경사를 더 올리지 않음
  hearthPos: { x: 0, y: 0, z: 0 },
  bellowsOffset: { x: -1.38, z: 0.38 },
  blockPos: { x: 5.0, y: 0, z: 0.2 },
  anvilPos: { x: -5.0, y: 0, z: 3.4 },
  cabinPos: { x: 0, y: 0, z: 7.5 },
  woodshedPos: { x: 8.6, y: 0, z: 5.6 },
  yardSafeRadius: 9.5,
  minFacilityClearance: 3.5,
  minTreeSpacing: 4.0,
  bridgePos: { x: 0.2, y: 0, z: -13.5 },
  minePos: { x: -10.5, y: 0, z: -22.5 },
  outpostPos: { x: 10.2, y: 0, z: -21.5 },
  gatePos: { x: 0, y: 0, z: -34.0 },

  pools: {
    maxWoodPieces: 160,
    maxParticles: 650,
  },
});

/**
 * 설산 기저 지형 높이 함수 (해빙 후 드러나는 흙바닥 고도)
 */
export function getGroundElevation(x, z) {
  const distFromYard = Math.hypot(x, z - 0.8);
  const yardFlatMask = Math.min(1, Math.max(0, (distFromYard - 7.8) / 5.5));
  const northSlope = z < -1.5 ? Math.pow(Math.min(36, -1.5 - z), 1.12) * 0.105 : 0;
  const sideBowl = Math.pow(Math.min(Math.abs(x), WORLD.groundBowlClampM) / 26, 1.8) * 1.35;
  const undulation = 0.14 * Math.sin(x * 0.19) * Math.cos(z * 0.17);
  return (northSlope + sideBowl + undulation) * yardFlatMask;
}
