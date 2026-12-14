/**
 * 화면 아이콘
 * - ICON_IMAGES: 그림 아이콘 18장 (기계 6 · 동결 부품 6 · 생존자 장비 6). 이름이 곧 파일 이름이다
 * - UPGRADE_ICON_IMAGE: 생존자 정비대 강화 -> 장비 그림
 * - ICON_SVG: 그림이 없는 강화의 아이콘이자, 그림을 못 읽었을 때의 대체 아이콘
 */

import { VERSION } from '../config.js?v=78';

export const ICON_IMAGES = Object.freeze([
  'heat_stake', 'hand_sled', 'clockwork_pinger', 'scrap_sweeper', 'spring_kicker', 'relay_valve',
  'frozen_bolts', 'frozen_gear', 'frozen_pipe', 'frozen_valve', 'frozen_coil', 'frozen_core',
  'thermal_hammer', 'meltwater_tank', 'excavation_shovel', 'thermal_gloves', 'heat_core', 'sprint_boots',
]);

export const UPGRADE_ICON_IMAGE = Object.freeze({
  tankCapacity: 'meltwater_tank',
  boilerEfficiency: 'meltwater_tank',
  furnaceSpeed: 'meltwater_tank',
  unlockThermalHammer: 'thermal_hammer',
  hammerForce: 'thermal_hammer',
  pressureBlast: 'thermal_hammer',
  overchargeChain: 'thermal_hammer',
  excavationTool: 'excavation_shovel',
  handCarryLimit: 'thermal_gloves',
  maxBallSize: 'thermal_gloves',
  snowAbsorption: 'thermal_gloves',
  coreHeat: 'heat_core',
  maxActiveBalls: 'heat_core',
  ballSpawnSpeed: 'heat_core',
  edgeMeltConduction: 'heat_core',
  shatterSeeking: 'heat_core',
  sprintBoots: 'sprint_boots',
  skiDash: 'sprint_boots',
});

export const getIconPath = (name) => `assets/icons/${name}.webp`;

/** 그림 아이콘. 그림을 못 읽으면 img가 사라지고 뒤의 대체 표시(fallback)가 나타난다 */
export function iconHtml(name, fallback = ICON_SVG[name] || '') {
  if (!ICON_IMAGES.includes(name)) return fallback;
  return `<span class="art-icon"><img src="./${getIconPath(name)}?v=${VERSION}" alt="" draggable="false" onerror="this.remove()"><span>${fallback}</span></span>`;
}

/** 동결 부품 종류(FROZEN_TIERS id)별 아이콘 */
export const tierIconHtml = (tierId) => iconHtml(tierId, '🧊');

/** 36×36 SVG */
export const ICON_SVG = Object.freeze({
  hammer_power: `<svg viewBox="0 0 36 36"><rect x="16" y="15" width="4" height="17" rx="1.5" fill="#8b5a34"/><rect x="7" y="6" width="22" height="10" rx="2.5" fill="#465260" stroke="#e5b44e" stroke-width="1.8"/><rect x="14" y="7" width="8" height="8" fill="#ff9824"/></svg>`,
  pressure_blast: `<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="11" fill="none" stroke="#ff7a24" stroke-width="2.2" stroke-dasharray="4 3"/><polygon points="18,4 22,13 32,14 24,20 27,30 18,24 9,30 12,20 4,14 14,13" fill="#ffd25a" stroke="#b3380a" stroke-width="1.4"/></svg>`,
  overcharge: `<svg viewBox="0 0 36 36"><polygon points="21,3 9,20 17,20 14,33 27,15 19,15" fill="#fff4a8" stroke="#ff9618" stroke-width="1.8" stroke-linejoin="round"/></svg>`,
  magnet: `<svg viewBox="0 0 36 36"><path d="M9,8 v11 a9,9 0 0 0 18,0 V8" fill="none" stroke="#ff5c42" stroke-width="5.2" stroke-linecap="butt"/><rect x="6.4" y="6" width="5.2" height="5" fill="#e6edf5"/><rect x="24.4" y="6" width="5.2" height="5" fill="#e6edf5"/></svg>`,
  size: `<svg viewBox="0 0 36 36"><circle cx="18" cy="19" r="12" fill="#dce7f2" stroke="#ff9824" stroke-width="2.2"/><path d="M12,15 L18,20 L25,13 M18,20 L16,28" fill="none" stroke="#ff7214" stroke-width="2.2" stroke-linecap="round"/></svg>`,
  edge_melt: `<svg viewBox="0 0 36 36"><rect x="3" y="25" width="30" height="7" rx="2" fill="#8a5f3a"/><path d="M10,25 Q11,16 18,16 Q25,16 26,25 Z" fill="#e6f0fa" stroke="#78d6ff" stroke-width="1.6"/><path d="M12,12 q-2,-3 0,-6 M18,11 q-2,-3 0,-7 M24,12 q-2,-3 0,-6" fill="none" stroke="#ff9a2e" stroke-width="2.2" stroke-linecap="round"/></svg>`,
  shatter_seek: `<svg viewBox="0 0 36 36"><polygon points="6,9 12,5 16,10 11,15 5,14" fill="#2b211b" stroke="#ff7a1a" stroke-width="1.8" stroke-linejoin="round"/><path d="M15,10 Q27,9 27,21" fill="none" stroke="#ffc04a" stroke-width="2.2" stroke-dasharray="3 2"/><circle cx="27" cy="27" r="5.5" fill="#e6f0fa" stroke="#78d6ff" stroke-width="1.6"/><circle cx="27" cy="27" r="2" fill="#ff7a1a"/></svg>`,
  absorb: `<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="7.5" fill="#e6f0fa" stroke="#ff9224" stroke-width="2"/><path d="M18,3 v5 M18,28 v5 M3,18 h5 M28,18 h5" stroke="#78d6ff" stroke-width="2.4" stroke-linecap="round"/></svg>`,
  heat: `<svg viewBox="0 0 36 36"><path d="M18,4 C25,12 28,17 28,22 A10,10 0 0 1 8,22 C8,16 13,12 18,4 Z" fill="#ff6a14"/><path d="M18,13 C22,18 23,21 23,24 A5,5 0 0 1 13,24 C13,21 15,18 18,13 Z" fill="#fff09c"/></svg>`,
  balls: `<svg viewBox="0 0 36 36"><circle cx="12" cy="13" r="6" fill="#e2ecf6" stroke="#ff7c1c" stroke-width="1.8"/><circle cx="24" cy="14" r="6" fill="#e2ecf6" stroke="#ff9c2a" stroke-width="1.8"/><circle cx="18" cy="24" r="6.5" fill="#e2ecf6" stroke="#ffd258" stroke-width="2"/></svg>`,
  split_gate: `<svg viewBox="0 0 36 36"><rect x="4" y="8" width="5" height="22" rx="1" fill="#8b9bb0"/><rect x="27" y="8" width="5" height="22" rx="1" fill="#8b9bb0"/><rect x="3" y="5" width="30" height="5" rx="1.5" fill="#d9a148"/><line x1="18" y1="10" x2="18" y2="29" stroke="#ff4b24" stroke-width="2.8"/></svg>`,
  launch_ramp: `<svg viewBox="0 0 36 36"><polygon points="4,29 31,13 31,29" fill="#6f7f94"/><line x1="6" y1="27" x2="30" y2="13" stroke="#ff9a2e" stroke-width="3" stroke-linecap="round"/><path d="M11,16 Q21,5 31,9" fill="none" stroke="#ffe178" stroke-width="2" stroke-dasharray="3 2"/></svg>`,
  collector: `<svg viewBox="0 0 36 36"><polygon points="4,13 12,17 12,24 4,28" fill="#d9a148"/><rect x="11" y="10" width="14" height="19" rx="3" fill="#5e6c7e"/><circle cx="18" cy="20" r="4.5" fill="#ff741a" stroke="#ffe07d" stroke-width="1.5"/><rect x="25" y="16" width="7" height="8" rx="1" fill="#3a4350"/></svg>`,
  dispenser: `<svg viewBox="0 0 36 36"><polygon points="8,7 22,7 19,15 11,15" fill="#d9a148"/><rect x="6" y="14" width="18" height="14" rx="2.5" fill="#6b7b8f"/><rect x="23" y="17" width="9" height="8" rx="1.5" fill="#39424e"/><circle cx="31.5" cy="21" r="2.2" fill="#ffba42"/></svg>`,
  boots: `<svg viewBox="0 0 36 36"><path d="M10,7 h9 v14 l9,3 v5 H9 V7 Z" fill="#6e4b30" stroke="#e0aa4e" stroke-width="1.8" stroke-linejoin="round"/><line x1="9" y1="29" x2="29" y2="29" stroke="#ff9824" stroke-width="2.5"/></svg>`,
  ski_dash: `<svg viewBox="0 0 36 36"><path d="M4,26 L26,26 Q31,26 33,21" fill="none" stroke="#ff9824" stroke-width="3.2" stroke-linecap="round"/><path d="M6,18 L24,18 M10,12 L22,12" stroke="#9be4ff" stroke-width="2.4" stroke-linecap="round"/></svg>`,
  tank: `<svg viewBox="0 0 36 36"><rect x="10" y="7" width="16" height="24" rx="5" fill="#465260" stroke="#d9a148" stroke-width="2"/><path d="M12 18 q3 -2 6 0 t6 0 V26 a3 3 0 0 1 -3 3 H15 a3 3 0 0 1 -3 -3 Z" fill="#4fc6dd"/><rect x="15" y="3" width="6" height="4" rx="1" fill="#d9a148"/></svg>`,
  boiler: `<svg viewBox="0 0 36 36"><rect x="7" y="12" width="22" height="19" rx="4" fill="#6b7b8f" stroke="#2a1a0a" stroke-width="1.6"/><circle cx="18" cy="22" r="5.5" fill="#ff741a" stroke="#ffd258" stroke-width="1.8"/><rect x="21" y="5" width="5" height="8" fill="#d9a148"/><path d="M12 10 q-2 -3 0 -6 M17 10 q-2 -3 0 -6" fill="none" stroke="#e9f7ff" stroke-width="2" stroke-linecap="round"/></svg>`,
  carry: `<svg viewBox="0 0 36 36"><path d="M9 16 Q9 5 18 5 Q27 5 27 16" fill="none" stroke="#8b5a34" stroke-width="3.2"/><polygon points="7,17 18,13 29,17 27,29 18,32 9,29" fill="#bfe6fa" stroke="#5aa5c8" stroke-width="1.8" stroke-linejoin="round"/><circle cx="18" cy="23" r="4" fill="none" stroke="#8a4a28" stroke-width="2.6"/></svg>`,
  radar: `<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="12" fill="none" stroke="#ffaa38" stroke-width="2"/><circle cx="18" cy="18" r="6.5" fill="none" stroke="#ffd878" stroke-width="1.6" stroke-dasharray="3 2"/><circle cx="18" cy="18" r="2.6" fill="#ff7a1a"/></svg>`,
  shovel: `<svg viewBox="0 0 36 36"><line x1="11" y1="25" x2="23" y2="13" stroke="#8b5a34" stroke-width="3.2" stroke-linecap="round"/><polygon points="21,11 29,7 25,15" fill="#8fa0b5" stroke="#222" stroke-width="1.4"/></svg>`,
  overdrive: `<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="13" fill="none" stroke="#ffd258" stroke-width="2.2"/><circle cx="18" cy="18" r="7.5" fill="#ff8418"/><polygon points="19,8 13,19 18,19 16,28 24,16 19,16" fill="#fffbe0"/></svg>`,
  furnace: `<svg viewBox="0 0 36 36"><path d="M6 31 V17 Q6 7 18 7 Q30 7 30 17 V31 Z" fill="#8a4a30" stroke="#2a150c" stroke-width="1.6"/><path d="M11 31 V21 Q11 14 18 14 Q25 14 25 21 V31 Z" fill="#1b1310"/><path d="M18 17 C22 22 23 24 23 26.500 A5 5 0 0 1 13 26.500 C13 24 15 21 18 17 Z" fill="#ff8a24"/><path d="M18 23 q3 3 0 6 q-3 -3 0 -6Z" fill="#ffe28a"/></svg>`,
  heat_stake: `<svg viewBox="0 0 36 36"><path d="M16 17 h4 v10 l-2 6 -2 -6 Z" fill="#59636e" stroke="#16191d" stroke-width="1.2"/><g stroke="#d0763f" stroke-width="2.4" stroke-linecap="round"><path d="M12 19 h12 M13 22.500 h10 M14 26 h8"/></g><rect x="12" y="5" width="12" height="11" rx="2.500" fill="#2a1a12" stroke="#d9a148" stroke-width="1.600"/><circle cx="18" cy="11" r="3.600" fill="#ff7a1c"/><circle cx="18" cy="11.500" r="1.700" fill="#ffe28a"/></svg>`,
  hand_sled: `<svg viewBox="0 0 36 36"><path d="M3 29 H27 Q33 29 32.500 22" fill="none" stroke="#a9b6c4" stroke-width="2.600" stroke-linecap="round"/><path d="M9 29 v-6 M22 29 v-6" stroke="#59636e" stroke-width="2.400"/><rect x="4" y="19.500" width="23" height="4" rx="1" fill="#9a6a40" stroke="#2b1a0e" stroke-width="1.200"/><polygon points="7,19 9,11 16,9 20,14 19,19" fill="#bfe6fa" stroke="#5aa5c8" stroke-width="1.400" stroke-linejoin="round"/><circle cx="13" cy="15" r="2.400" fill="#b8683a"/></svg>`,
  clockwork_pinger: `<svg viewBox="0 0 36 36"><path d="M18 20 L9 32 M18 20 L27 32 M18 20 V32" stroke="#6a7683" stroke-width="2.400" stroke-linecap="round"/><rect x="12" y="15" width="12" height="8" rx="2" fill="#d9a148" stroke="#33210b" stroke-width="1.400"/><circle cx="18" cy="9" r="4.500" fill="none" stroke="#d9a148" stroke-width="2"/><path d="M24 19 h4 M30 16.500 a2.500 2.500 0 1 1 -.1 5" fill="none" stroke="#c98a3a" stroke-width="2"/><path d="M8 5 a10 10 0 0 0 0 9 M28 5 a10 10 0 0 1 0 8" fill="none" stroke="#ffc65c" stroke-width="1.600" stroke-linecap="round"/></svg>`,
  stake_radius: `<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="4" fill="#ff7a1c"/><circle cx="18" cy="18" r="8.500" fill="none" stroke="#ffb04a" stroke-width="2"/><circle cx="18" cy="18" r="13.500" fill="none" stroke="#ffb04a" stroke-width="1.800" stroke-dasharray="4 3"/></svg>`,
  stake_speed: `<svg viewBox="0 0 36 36"><path d="M15 4 C21 11 24 15 24 21 A9 9 0 0 1 6 21 C6 15 11 12 15 4 Z" fill="#ff6a14"/><path d="M15 14 c4 5 4.500 7 4.500 9 a4.500 4.500 0 0 1 -9 0 c0 -2 1 -4 4.500 -9Z" fill="#ffe99a"/><path d="M28 27 V9 M23.500 14 L28 8 L32.500 14" fill="none" stroke="#ffd258" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  stake_ground: `<svg viewBox="0 0 36 36"><ellipse cx="18" cy="25" rx="14" ry="6.500" fill="#a45c35" stroke="#d9a24c" stroke-width="2"/><g fill="#d6a373"><circle cx="11" cy="25" r="1.500"/><circle cx="19" cy="27.500" r="1.800"/><circle cx="25" cy="24" r="1.400"/></g><path d="M11 15 l5 -5 -5 -5 M19 15 l5 -5 -5 -5" fill="none" stroke="#ffd258" stroke-width="2.800" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  sled_capacity: `<svg viewBox="0 0 36 36"><rect x="4" y="27" width="28" height="4" rx="1" fill="#9a6a40"/><g fill="#bfe6fa" stroke="#5aa5c8" stroke-width="1.400"><rect x="6" y="18" width="9" height="8" rx="2"/><rect x="17" y="18" width="9" height="8" rx="2"/><rect x="11" y="9" width="9" height="8" rx="2"/></g><path d="M29 16 V6 M25.500 9.500 L29 5.500 L32.500 9.500" fill="none" stroke="#ffd258" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  sled_runners: `<svg viewBox="0 0 36 36"><path d="M4 25 H25 Q33 25 32 15" fill="none" stroke="#c9d6e2" stroke-width="3.600" stroke-linecap="round"/><path d="M4 30 H22" stroke="#78d6ff" stroke-width="2" stroke-linecap="round" stroke-dasharray="5 3"/><path d="M9 18 H20 M6 12 H17" stroke="#ffd258" stroke-width="2.200" stroke-linecap="round"/></svg>`,
  sled_skids: `<svg viewBox="0 0 36 36"><path d="M4 19 H25 Q32 19 31.500 11" fill="none" stroke="#ff8a2a" stroke-width="3.400" stroke-linecap="round"/><path d="M9 24 q-2 3 0 6 M16 24 q-2 3 0 6 M23 24 q-2 3 0 6" fill="none" stroke="#ff6a14" stroke-width="2" stroke-linecap="round"/><path d="M13 5 c3 4 4 5.500 4 7.500 a4 4 0 0 1 -8 0 c0 -2 1 -3.500 4 -7.500Z" fill="#4fc6dd"/></svg>`,
  pinger_radius: `<svg viewBox="0 0 36 36"><circle cx="18" cy="24" r="3.400" fill="#d9a148"/><path d="M11 18 a10 10 0 0 1 14 0 M6.500 13 a16.500 16.500 0 0 1 23 0 M3 7.500 a22 22 0 0 1 30 0" fill="none" stroke="#ffc65c" stroke-width="2.200" stroke-linecap="round"/><path d="M18 27 V33" stroke="#6a7683" stroke-width="2.600"/></svg>`,
  pinger_spring: `<svg viewBox="0 0 36 36"><path d="M18 18 m0 -2 a2 2 0 1 1 -2 2 a5 5 0 1 0 5 -5 a8.500 8.500 0 1 0 8.500 8.500" fill="none" stroke="#d9a148" stroke-width="2.600" stroke-linecap="round"/><circle cx="18" cy="18" r="14" fill="none" stroke="#59636e" stroke-width="1.800"/></svg>`,
  pinger_fracture: `<svg viewBox="0 0 36 36"><path d="M3 24 Q18 12 33 24 V32 H3 Z" fill="#5b4332" stroke="#2b1c12" stroke-width="1.400"/><path d="M18 17 L15 22 L20 25 L16 32 M15 22 L9 25 M20 25 L27 27" fill="none" stroke="#ff9a2e" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 9 a8 8 0 0 1 12 0" fill="none" stroke="#ffc65c" stroke-width="2" stroke-linecap="round"/></svg>`,
  scrap_sweeper: `<svg viewBox="0 0 36 36"><path d="M9 25 V15 a9 9 0 0 1 18 0 V25" fill="none" stroke="#59636e" stroke-width="6"/><path d="M6 17 h6 M6 21 h6 M24 17 h6 M24 21 h6" stroke="#d0763f" stroke-width="2.4"/><path d="M6 25 h6 M24 25 h6" stroke="#e6edf5" stroke-width="3"/><path d="M4 29 H32 L29 34 H7 Z" fill="#d9a148" stroke="#33210b" stroke-width="1.2"/><circle cx="18" cy="24" r="2.6" fill="#bfe6fa" stroke="#5aa5c8" stroke-width="1.2"/></svg>`,
  spring_kicker: `<svg viewBox="0 0 36 36"><path d="M4 32 H28" stroke="#59636e" stroke-width="3.2" stroke-linecap="round"/><path d="M5 27 L27 17" stroke="#a9b6c4" stroke-width="3.6" stroke-linecap="round"/><path d="M22 31 l5 -2.500 -6 -2.500 6 -2.500 -5 -2.500" fill="none" stroke="#d0763f" stroke-width="2"/><circle cx="26" cy="8" r="5" fill="#e6f0fa" stroke="#ff8a2a" stroke-width="1.8"/><path d="M9 20 Q12 9 19 7" fill="none" stroke="#ffd258" stroke-width="2" stroke-dasharray="3 2"/></svg>`,
  relay_valve: `<svg viewBox="0 0 36 36"><path d="M2 29 H14 M18 33 V10" stroke="#d0763f" stroke-width="5"/><rect x="13" y="28" width="10" height="5" rx="1" fill="#d9a148"/><circle cx="18" cy="18" r="7" fill="none" stroke="#e5b44e" stroke-width="2.6"/><path d="M11 18 h14 M18 11 v14" stroke="#e5b44e" stroke-width="2"/><circle cx="18" cy="6" r="3.4" fill="#2dff6a" stroke="#0c3a18" stroke-width="1.4"/></svg>`,
  sweeper_radius: `<svg viewBox="0 0 36 36"><path d="M12 20 V15 a6 6 0 0 1 12 0 V20" fill="none" stroke="#ff5c42" stroke-width="4.4"/><path d="M10 20 h4 M22 20 h4" stroke="#e6edf5" stroke-width="3"/><circle cx="18" cy="18" r="14" fill="none" stroke="#7ad8ff" stroke-width="1.8" stroke-dasharray="4 3"/></svg>`,
  sweeper_compress: `<svg viewBox="0 0 36 36"><rect x="9" y="13" width="18" height="10" rx="1.500" fill="#8fa0b5" stroke="#222" stroke-width="1.4"/><path d="M13 13 v10 M18 13 v10 M23 13 v10" stroke="#59636e" stroke-width="1.6"/><path d="M18 3 v6 M14.500 6 L18 9.500 L21.500 6 M18 33 v-6 M14.500 30 L18 26.500 L21.500 30" fill="none" stroke="#ffd258" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  sweeper_pulse: `<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="14" fill="none" stroke="#4ac8ff" stroke-width="2"/><circle cx="18" cy="18" r="9.500" fill="none" stroke="#ff8a2a" stroke-width="2"/><polygon points="20,7 12,19 17,19 15,29 24,16 19,16" fill="#fff4a8" stroke="#b3380a" stroke-width="1.2" stroke-linejoin="round"/></svg>`,
  kicker_tension: `<svg viewBox="0 0 36 36"><path d="M9 31 H27 M9 6 H27" stroke="#a9b6c4" stroke-width="3" stroke-linecap="round"/><path d="M11 28 L25 25 L11 21 L25 17 L11 13 L25 9" fill="none" stroke="#d0763f" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  kicker_preheat: `<svg viewBox="0 0 36 36"><path d="M4 30 L31 21" stroke="#ff7a1c" stroke-width="4" stroke-linecap="round"/><path d="M10 21 q-3 -4 0 -8 M18 18 q-3 -4 0 -8 M26 15 q-3 -4 0 -8" fill="none" stroke="#ffc04a" stroke-width="2.400" stroke-linecap="round"/></svg>`,
  kicker_splitter: `<svg viewBox="0 0 36 36"><circle cx="18" cy="29" r="4.500" fill="#e6f0fa" stroke="#ff8a2a" stroke-width="1.800"/><path d="M18 22 V7 M15 22 L7 11 M21 22 L29 11" stroke="#ffd258" stroke-width="2.200" stroke-linecap="round"/><g fill="#ff7a1a"><circle cx="18" cy="6" r="3"/><circle cx="6" cy="10" r="3"/><circle cx="30" cy="10" r="3"/></g></svg>`,
  relay_range: `<svg viewBox="0 0 36 36"><path d="M6 25 H30" stroke="#d0763f" stroke-width="4"/><path d="M6 31 V18 M30 31 V18" stroke="#d9a148" stroke-width="4" stroke-linecap="round"/><path d="M10 10 H26 M13 6.500 L9.500 10 L13 13.500 M23 6.500 L26.500 10 L23 13.500" fill="none" stroke="#ffd258" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  relay_pressure: `<svg viewBox="0 0 36 36"><circle cx="18" cy="20" r="12" fill="#efe4cc" stroke="#d9a148" stroke-width="2.600"/><path d="M18 20 L25 13" stroke="#c2361a" stroke-width="2.600" stroke-linecap="round"/><path d="M9 20 h2 M18 11 v2 M25 20 h2" stroke="#33210b" stroke-width="1.800"/><circle cx="18" cy="20" r="2" fill="#33210b"/></svg>`,
  relay_warm: `<svg viewBox="0 0 36 36"><path d="M3 23 H33" stroke="#d0763f" stroke-width="5"/><path d="M4 31 H32" stroke="#a45c35" stroke-width="3" stroke-dasharray="5 3"/><path d="M9 15 l5 -5 -5 -5 M18 15 l5 -5 -5 -5" fill="none" stroke="#ffd258" stroke-width="2.800" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
});
