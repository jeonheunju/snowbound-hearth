/**
 * SNOWBOUND HEARTH v2 — 3-Tab Upgrades, Hearth Stage Rebuilds & Currencies
 * Reference: docs/01_GAME_DESIGN_AND_AGY_SPEC.md, docs/02_BALANCE_AND_FORMULAS.md
 */

import { calcExponentialCost } from './balance.js?v=47';

export const UPGRADE_TABS = Object.freeze([
  { id: 'axe', label: '도끼 & 운반', subLabel: 'AXE & HAUL' },
  { id: 'hearth', label: '열원 & 해빙', subLabel: 'HEARTH & HEAT' },
  { id: 'automation', label: '설비 & 제련', subLabel: 'AUTOMATION' },
]);

export const UPGRADES = Object.freeze([
  {
    id: 'axe_power',
    tab: 'axe',
    icon: 'axe',
    name: '도끼 날 단련',
    desc: '도끼 위력·공속 강화',
    primaryCurrency: 'scrap',
    secondaryCurrency: 'steel',
    baseCost: 14,
    growth: 1.20,
    secondaryGrowth: 1.22,
    maxLevel: 20,
  },
  {
    id: 'split_tier',
    tab: 'axe',
    icon: 'split',
    name: '다중 쐐기 분할',
    desc: '장작 분할 조각 증가',
    primaryCurrency: 'scrap',
    secondaryCurrency: 'steel',
    baseCost: 35,
    growth: 2.10,
    maxLevel: 5,
  },
  {
    id: 'haul_capacity',
    tab: 'axe',
    icon: 'haul',
    name: '장작 바구니 & 운반 썰매',
    desc: '운반 용량·수거 반경 확장',
    primaryCurrency: 'firewood',
    secondaryCurrency: 'scrap',
    baseCost: 25,
    growth: 1.40,
    maxLevel: 15,
  },
  {
    id: 'boot_speed',
    tab: 'axe',
    icon: 'boot',
    name: '설원 방한 장화',
    desc: '설원 도보 이동 가속',
    primaryCurrency: 'firewood',
    secondaryCurrency: 'resin',
    baseCost: 30,
    growth: 1.36,
    maxLevel: 12,
  },
  {
    id: 'charge_mastery',
    tab: 'axe',
    icon: 'crit',
    name: '강타 숙련',
    desc: '게이지 감속·판정 확대',
    primaryCurrency: 'resin',
    secondaryCurrency: null,
    baseCost: 8,
    growth: 1.45,
    maxLevel: 13, // Perfect 폭이 상한에 닿는 레벨
  },
  {
    id: 'heat_output',
    tab: 'hearth',
    icon: 'flame',
    name: '화실 통풍구 개량',
    desc: '열원 화력(P) 강화',
    primaryCurrency: 'firewood',
    secondaryCurrency: null,
    baseCost: 40,
    growth: 1.28,
    maxLevel: 25,
  },
  {
    id: 'heat_radius',
    tab: 'hearth',
    icon: 'radius',
    name: '복사열 반사판',
    desc: '해빙 반경(R) 확장',
    primaryCurrency: 'firewood',
    secondaryCurrency: 'resin',
    baseCost: 60,
    growth: 1.34,
    maxLevel: 18,
  },
  {
    id: 'overdrive_charge',
    tab: 'hearth',
    icon: 'wave',
    name: '송진 과열 촉매',
    desc: '폭염 게이지 충전 가속',
    primaryCurrency: 'resin',
    secondaryCurrency: null,
    baseCost: 10,
    growth: 1.42,
    maxLevel: 15,
  },
  {
    id: 'beacon_cap',
    tab: 'hearth',
    icon: 'beacon',
    name: '간이 화톳불 비콘',
    desc: '비콘 한도·반경 증가',
    primaryCurrency: 'scrap',
    secondaryCurrency: 'steel',
    baseCost: 30,
    growth: 1.28,
    maxLevel: 12,
  },
  {
    id: 'tree_regrow',
    tab: 'automation',
    icon: 'tree',
    name: '해빙토 침엽수 순환',
    desc: '침엽수 자연 재생 가속',
    primaryCurrency: 'firewood',
    secondaryCurrency: 'resin',
    baseCost: 50,
    growth: 1.35,
    maxLevel: 20,
  },
  {
    id: 'auto_wedge',
    tab: 'automation',
    icon: 'wedge',
    name: '자동 쐐기 제재기',
    desc: '모탕 토막 자동 분할',
    primaryCurrency: 'steel',
    secondaryCurrency: null,
    baseCost: 10,
    growth: 1.18,
    maxLevel: 15,
  },
  {
    id: 'auto_cart',
    tab: 'automation',
    icon: 'cart',
    name: '레일 장작 수레',
    desc: '바닥 땔감 자동 투입',
    primaryCurrency: 'scrap',
    secondaryCurrency: 'steel',
    baseCost: 25,
    growth: 1.28,
    maxLevel: 12,
  },
  // 비버 일꾼단 장비: 레벨은 state.beavers.upgrades[beaverKey]에 저장, 구출 전에는 잠김.
  // secondaryBaseCost가 있으면 두 재화를 1레벨부터 함께 요구
  {
    id: 'beaver_crew',
    beaverKey: 'crewCount',
    requiresBeaver: true,
    tab: 'automation',
    icon: 'beaver',
    name: '비버 동료 영입',
    desc: '일꾼 비버 1마리 추가',
    primaryCurrency: 'firewood',
    secondaryCurrency: 'scrap',
    baseCost: 140,
    growth: 1.75,
    secondaryBaseCost: 24,
    secondaryGrowth: 1.6,
    maxLevel: 2, // 구출 1 + 영입 2 = 최대 3마리
  },
  {
    id: 'beaver_teeth',
    beaverKey: 'steelTeeth',
    requiresBeaver: true,
    tab: 'automation',
    icon: 'beaver',
    name: '강철 덧니',
    desc: '비버 갉기 속도 증가',
    primaryCurrency: 'scrap',
    secondaryCurrency: 'steel',
    baseCost: 30,
    growth: 1.3,
    secondaryBaseCost: 2,
    secondaryGrowth: 1.3,
    maxLevel: 10,
  },
  {
    id: 'beaver_harness',
    beaverKey: 'leatherHarness',
    requiresBeaver: true,
    tab: 'automation',
    icon: 'beaver',
    name: '가죽 멜빵',
    desc: '이동 속도·지구력 증가',
    primaryCurrency: 'firewood',
    secondaryCurrency: 'resin',
    baseCost: 70,
    growth: 1.32,
    secondaryBaseCost: 3,
    secondaryGrowth: 1.3,
    maxLevel: 8,
  },
  {
    id: 'beaver_helmet',
    beaverKey: 'brassHelmet',
    requiresBeaver: true,
    tab: 'automation',
    icon: 'beaver',
    name: '황동 안전모',
    desc: '농땡이 감소·송진 채취',
    primaryCurrency: 'steel',
    secondaryCurrency: 'resin',
    baseCost: 6,
    growth: 1.8,
    secondaryBaseCost: 10,
    secondaryGrowth: 1.6,
    maxLevel: 3,
  },
  {
    id: 'dozer_power',
    hidden: true, // 강화소에 안 보임. 예전 세이브의 레벨은 그대로 효과 유지
    tab: 'automation',
    icon: 'dozer',
    name: '제설 불도저 출력 강화',
    desc: '불도저 제설 출력 강화',
    primaryCurrency: 'steel',
    secondaryCurrency: null,
    baseCost: 25,
    growth: 1.25,
    maxLevel: 10,
  },
]);

/**
 * 복합 재화 전환 규칙 (02_BALANCE_AND_FORMULAS_v2.md 5.2):
 * L < floor(maxLevel / 2) 에서는 기본 재화만 소모하고,
 * L >= floor(maxLevel / 2) 부터 상위 재화(고철/강철/송진)를 함께 요구
 */
export function getUpgradeCost(upgradeDef, currentLevel = 0) {
  const primaryAmount = calcExponentialCost(upgradeDef.baseCost, upgradeDef.growth, currentLevel);
  const cost = { [upgradeDef.primaryCurrency]: primaryAmount };

  if (upgradeDef.secondaryCurrency && upgradeDef.secondaryBaseCost != null) {
    cost[upgradeDef.secondaryCurrency] = calcExponentialCost(upgradeDef.secondaryBaseCost, upgradeDef.secondaryGrowth ?? 1.35, currentLevel);
  } else if (upgradeDef.secondaryCurrency) {
    const midThreshold = Math.floor(upgradeDef.maxLevel / 2);
    if (currentLevel >= midThreshold) {
      const tierOffset = currentLevel - midThreshold;
      const baseMap = { scrap: 8, steel: 3, resin: 5 };
      const secBase = baseMap[upgradeDef.secondaryCurrency] ?? 5;
      cost[upgradeDef.secondaryCurrency] = calcExponentialCost(secBase, upgradeDef.secondaryGrowth ?? 1.35, tierOffset);
    }
  }
  return cost;
}

export const HEARTH_REBUILDS = Object.freeze({
  2: {
    targetStage: 2,
    name: '돌 화덕 개축',
    desc: '바람막이 화강암 돌담을 쌓아 해빙 반경(6.8m)을 넓히고 [Q] 폭염 파동을 해금합니다.',
    requiresStones: 3,
    costs: { firewood: 60 },
  },
  3: {
    targetStage: 3,
    name: '주철 난로 개축',
    desc: '연통 달린 무쇠 난로로 개축해 화력을 대폭 높이고 [B] 간이 화톳불(비콘) 현장 설치를 해금합니다.',
    costs: { scrap: 45, firewood: 350 },
  },
  4: {
    targetStage: 4,
    name: '야외 단조 용광로 개축',
    desc: '고철을 녹여 강철 주괴를 제련하고 자동 설비 제작을 개방합니다.',
    costs: { scrap: 180, resin: 25 },
  },
  5: {
    targetStage: 5,
    name: '산업용 증기 보일러 개축',
    desc: '산장 전체에 고압 증기 열파를 뿜어 산문 만년설 빙벽을 녹여 탈출하는 최종 열원입니다.',
    costs: { steel: 60, resin: 120 },
  },
});

/** 현재 레벨 (비버 장비는 state.beavers.upgrades에 따로 저장) */
export function getUpgradeLevel(def, state) {
  return (def.beaverKey ? state.beavers?.upgrades?.[def.beaverKey] : state.upgrades?.[def.id]) || 0;
}

/** 비버를 아직 구출하지 못해 잠긴 강화인지 */
export function isUpgradeLocked(def, state) {
  return Boolean(def.requiresBeaver && !state.beavers?.rescued);
}

/** 최대 레벨이 아니고 지금 자원으로 살 수 있는지 */
export function canAffordUpgrade(def, state) {
  const { resources } = state;
  const level = getUpgradeLevel(def, state);
  return !def.hidden && !isUpgradeLocked(def, state) && level < def.maxLevel
    && Object.entries(getUpgradeCost(def, level)).every(([key, amount]) => (resources[key] || 0) >= amount);
}

export const CURRENCY_LABELS = Object.freeze({
  firewood: '장작',
  scrap: '고철',
  steel: '강철',
  resin: '황금 송진',
});

export const RELICS = Object.freeze([
  {
    id: 'relic_bellows',
    name: '황동 풀무',
    tag: '화력',
    desc: '열원의 총 열출력(P_total)이 영구적으로 +25% 증가합니다.',
  },
  {
    id: 'relic_whetstone',
    name: '장인의 숫돌',
    tag: '벌목',
    desc: '도끼의 절단·채굴 위력이 영구적으로 +30% 상승합니다.',
  },
  {
    id: 'relic_resin_tap',
    name: '송진 채취관',
    tag: '송진',
    desc: 'Perfect 강타 시 황금 송진 +2개 추가 드랍 및 장작 화력 배율 +0.25x를 부여합니다.',
  },
  {
    id: 'relic_sled_runner',
    name: '강철 썰매 날',
    tag: '운반',
    desc: '원목 운반 한도 +1개 및 원목 운반 중에도 Shift 달리기를 허용합니다.',
  },
  {
    id: 'relic_fur_gloves',
    name: '산양 가죽 장갑',
    tag: '수거',
    desc: '땔감 소지 한도 +8개 및 자동 수거 반경 +1.2m를 부여합니다.',
  },
  {
    id: 'relic_slag_crucible',
    name: '보온 도가니',
    tag: '제련',
    desc: '강철 주괴 제련 시 고철 비용 -1개, 연료 비용 -20을 절감합니다.',
  },
  {
    id: 'relic_pine_cone',
    name: '만년설 솔방울',
    tag: '재생',
    desc: '해빙토 위 침엽수 자연 재생 속도가 +45% 빨라집니다.',
  },
  {
    id: 'relic_thermos',
    name: '조난자의 보온병',
    tag: '기동',
    desc: '도보 이동 속도 +15% 및 깊은 눈 감속 페널티를 35% 완화합니다.',
  },
  {
    id: 'relic_blast_cap',
    name: '광산 뇌관',
    tag: '폭발',
    desc: '가스통 폭발 반경 +2.5m 및 폭염 게이지 충전량 +30%를 부여합니다.',
  },
]);
