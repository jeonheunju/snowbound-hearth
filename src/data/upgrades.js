/**
 * SNOWBOUND HEARTH — Upgrades, Hearth Stage Rebuilds, and Relics Data
 * Reference: docs/01_GAME_DESIGN_AND_AGY_SPEC.md, docs/02_BALANCE_AND_FORMULAS.md
 */

import { calcExponentialCost } from './balance.js?v=2';

export const UPGRADE_TABS = Object.freeze([
  { id: 'axe', label: '도끼 & 분할', subLabel: 'AXE & SPLIT' },
  { id: 'hearth', label: '열원 & 해빙', subLabel: 'HEARTH & HEAT' },
  { id: 'automation', label: '설비 & 제련', subLabel: 'AUTOMATION' },
]);

export const UPGRADES = Object.freeze([
  {
    id: 'axe_power',
    tab: 'axe',
    name: '도끼 날 단련',
    desc: '타격당 절단 위력이 상승해 단단한 상급 통나무도 단숨에 쪼갭니다.',
    primaryCurrency: 'scrap',
    secondaryCurrency: 'steel',
    baseCost: 12,
    growth: 1.32,
    maxLevel: 30,
  },
  {
    id: 'split_tier',
    tab: 'axe',
    name: '다중 쐐기 분할',
    desc: '1회 절단 시 통나무가 2 → 4(십자) → 6 → 8(피자) → 다단 조각으로 갈라집니다.',
    primaryCurrency: 'scrap',
    secondaryCurrency: 'steel',
    baseCost: 35,
    growth: 2.60,
    maxLevel: 5,
  },
  {
    id: 'crit_mastery',
    tab: 'axe',
    name: '나무결 정밀 감각',
    desc: '결 정밀 절단 허용 각도(+2.5°)와 크리티컬 연료 배율(+0.35x)이 증가합니다.',
    primaryCurrency: 'resin',
    secondaryCurrency: null,
    baseCost: 8,
    growth: 1.45,
    maxLevel: 15,
  },
  {
    id: 'magnet_radius',
    tab: 'axe',
    name: '자석 수확 갈퀴',
    desc: '커서 주변으로 흩어진 장작 조각을 쓸어 담는 흡입 반경이 넓어집니다.',
    primaryCurrency: 'scrap',
    secondaryCurrency: null,
    baseCost: 15,
    growth: 1.38,
    maxLevel: 15,
  },
  {
    id: 'heat_output',
    tab: 'hearth',
    name: '화실 통풍구 개량',
    desc: '열원의 총 열출력(P_total)이 레벨당 +18% 상승해 눈이 더 빠르게 녹습니다.',
    primaryCurrency: 'firewood',
    secondaryCurrency: null,
    baseCost: 40,
    growth: 1.28,
    maxLevel: 40,
  },
  {
    id: 'heat_radius',
    tab: 'hearth',
    name: '복사열 반사판',
    desc: '열원의 해빙 반경(R_total)이 레벨당 +8% 확장됩니다.',
    primaryCurrency: 'firewood',
    secondaryCurrency: 'resin',
    baseCost: 60,
    growth: 1.34,
    maxLevel: 25,
  },
  {
    id: 'overdrive_charge',
    tab: 'hearth',
    name: '송진 과열 촉매',
    desc: '장작 투입 시 폭염 파동(Heat Wave) 게이지 충전 속도가 증가합니다.',
    primaryCurrency: 'resin',
    secondaryCurrency: null,
    baseCost: 10,
    growth: 1.42,
    maxLevel: 15,
  },
  {
    id: 'beacon_cap',
    tab: 'hearth',
    name: '간이 화톳불 비콘',
    desc: '설산 외곽에 설치 가능한 안전 영토 화톳불 수와 보호 반경이 증가합니다.',
    primaryCurrency: 'scrap',
    secondaryCurrency: 'steel',
    baseCost: 30,
    growth: 1.55,
    maxLevel: 12,
  },
  {
    id: 'tree_regrow',
    tab: 'automation',
    name: '해빙토 침엽수 순환',
    desc: '눈이 녹아 흙이 드러난 산비탈에서 새 침엽수가 자라나는 속도가 빨라집니다.',
    primaryCurrency: 'firewood',
    secondaryCurrency: 'resin',
    baseCost: 50,
    growth: 1.35,
    maxLevel: 20,
  },
  {
    id: 'auto_wedge',
    tab: 'automation',
    name: '자동 쐐기 프레스',
    desc: '모탕 위 일반 통나무를 주기적으로 자동 분할합니다. (거대 황금 고목 제외)',
    primaryCurrency: 'steel',
    secondaryCurrency: null,
    baseCost: 10,
    growth: 1.48,
    maxLevel: 15,
  },
  {
    id: 'auto_cart',
    tab: 'automation',
    name: '레일 장작 수레',
    desc: '바닥에 흩어진 장작 조각을 자동으로 수거해 열원에 투입합니다.',
    primaryCurrency: 'scrap',
    secondaryCurrency: 'steel',
    baseCost: 25,
    growth: 1.45,
    maxLevel: 12,
  },
  {
    id: 'dozer_power',
    tab: 'automation',
    name: '제설 불도저 출력 강화',
    desc: '지정한 구역의 눈더미를 물리적으로 밀어내는 제설 속도가 증가합니다.',
    primaryCurrency: 'steel',
    secondaryCurrency: null,
    baseCost: 25,
    growth: 1.55,
    maxLevel: 10,
  },
]);

/**
 * 복합 재화 비용 계산 규칙 (확정 사양 A5):
 * 초반 레벨은 앞쪽 기본 재화만 소모하고,
 * 중반 레벨(최대 레벨 절반 이상)부터 상위 재화(강철/송진)를 함께 요구
 */
export function getUpgradeCost(upgradeDef, currentLevel = 0) {
  const primaryAmount = calcExponentialCost(upgradeDef.baseCost, upgradeDef.growth, currentLevel);
  const cost = { [upgradeDef.primaryCurrency]: primaryAmount };

  if (upgradeDef.secondaryCurrency) {
    const midThreshold = Math.ceil(upgradeDef.maxLevel * 0.5);
    if (currentLevel >= midThreshold) {
      const tierOffset = currentLevel - midThreshold;
      const secondaryBase = upgradeDef.secondaryCurrency === 'steel' ? 3 : 5;
      cost[upgradeDef.secondaryCurrency] = calcExponentialCost(secondaryBase, 1.35, tierOffset);
    }
  }
  return cost;
}

export const HEARTH_REBUILDS = Object.freeze({
  2: {
    targetStage: 2,
    name: '돌 화덕 개축',
    desc: '바람막이 화강암 돌담을 쌓아 해빙 반경(6.8m)을 넓히고 폭염 파동(Heat Wave)을 개방합니다.',
    requiresTotalFirewood: 60,
    requiresStones: 3,
    costs: { firewood: 40 },
  },
  3: {
    targetStage: 3,
    name: '주철 난로 개축',
    desc: '연통 달린 무쇠 난로로 개축해 화력을 대폭 높이고 간이 화톳불(비콘) 설치를 개방합니다.',
    costs: { scrap: 45, firewood: 350 },
  },
  4: {
    targetStage: 4,
    name: '야외 단조 용광로 개축',
    desc: '고철을 녹여 강철 주괴를 제련하고 모루 단조 설비를 가동합니다.',
    costs: { scrap: 180, resin: 25 },
  },
  5: {
    targetStage: 5,
    name: '산업용 증기 보일러 개축',
    desc: '산장 전체에 고압 증기 열파를 뿜어 산문 만년설 빙벽을 녹이는 최종 열원입니다.',
    costs: { steel: 60, resin: 120 },
  },
});

export const CURRENCY_LABELS = Object.freeze({
  firewood: '장작',
  scrap: '고철',
  steel: '강철',
  resin: '황금 송진',
});
