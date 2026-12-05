/**
 * SNOWBOUND HEARTH v2 — 3-Tab Upgrades, Hearth Stage Rebuilds & Currencies
 * Reference: docs/01_GAME_DESIGN_AND_AGY_SPEC.md, docs/02_BALANCE_AND_FORMULAS.md
 */

import { calcExponentialCost } from './balance.js?v=6';

export const UPGRADE_TABS = Object.freeze([
  { id: 'axe', label: '도끼 & 운반', subLabel: 'AXE & HAUL' },
  { id: 'hearth', label: '열원 & 해빙', subLabel: 'HEARTH & HEAT' },
  { id: 'automation', label: '설비 & 제련', subLabel: 'AUTOMATION' },
]);

export const UPGRADES = Object.freeze([
  {
    id: 'axe_power',
    tab: 'axe',
    name: '도끼 날 단련',
    desc: '스윙 위력과 속도가 상승해 나무와 토막, 고철을 더 빠르게 찍어냅니다.',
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
    desc: '토막을 1회 가격 시 2 → 4(십자) → 6 → 8(피자) → 다단 조각으로 갈라냅니다.',
    primaryCurrency: 'scrap',
    secondaryCurrency: 'steel',
    baseCost: 35,
    growth: 2.60,
    maxLevel: 5,
  },
  {
    id: 'haul_capacity',
    tab: 'axe',
    name: '장작 바구니 & 운반 썰매',
    desc: '한 번에 드는 땔감·원목 용량과 근접 수거 반경이 커지고 운반 페널티가 줄어듭니다.',
    primaryCurrency: 'firewood',
    secondaryCurrency: 'scrap',
    baseCost: 25,
    growth: 1.40,
    maxLevel: 15,
  },
  {
    id: 'boot_speed',
    tab: 'axe',
    name: '설원 방한 장화',
    desc: '설산 도보 이동 속도가 레벨당 +8% 빨라집니다.',
    primaryCurrency: 'firewood',
    secondaryCurrency: 'resin',
    baseCost: 30,
    growth: 1.36,
    maxLevel: 12,
  },
  {
    id: 'crit_mastery',
    tab: 'axe',
    name: '나무결 정밀 감각',
    desc: '결 크리티컬 허용 각도(+2.5°)와 화력 배율(+0.35x)이 상승합니다.',
    primaryCurrency: 'resin',
    secondaryCurrency: null,
    baseCost: 8,
    growth: 1.45,
    maxLevel: 15,
  },
  {
    id: 'heat_output',
    tab: 'hearth',
    name: '화실 통풍구 개량',
    desc: '열원의 총 열출력(P_total)이 레벨당 +18% 상승해 눈벽을 더 빨리 녹입니다.',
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
    desc: '장작 투입 시 폭염 파동([Q]) 게이지 충전 속도가 증가합니다.',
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
    desc: '설산 길목에 [B]로 설치 가능한 안전 영토 비콘 수와 보호 반경이 증가합니다.',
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
    desc: '눈이 녹은 흙 위에서 새 침엽수가 자라나는 속도가 빨라집니다.',
    primaryCurrency: 'firewood',
    secondaryCurrency: 'resin',
    baseCost: 50,
    growth: 1.35,
    maxLevel: 20,
  },
  {
    id: 'auto_wedge',
    tab: 'automation',
    name: '자동 쐐기 제재기',
    desc: '모탕 위 토막을 주기적으로 자동 분할합니다. (거대 황금 고목 제외)',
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
    desc: '바닥 땔감을 자동으로 수거해 열원에 투입합니다.',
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
    desc: '지정한 구역의 깊은 눈벽을 밀어내는 제설 속도가 증가합니다.',
    primaryCurrency: 'steel',
    secondaryCurrency: null,
    baseCost: 25,
    growth: 1.55,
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

  if (upgradeDef.secondaryCurrency) {
    const midThreshold = Math.floor(upgradeDef.maxLevel / 2);
    if (currentLevel >= midThreshold) {
      const tierOffset = currentLevel - midThreshold;
      const baseMap = { scrap: 8, steel: 3, resin: 5 };
      const secBase = baseMap[upgradeDef.secondaryCurrency] ?? 5;
      cost[upgradeDef.secondaryCurrency] = calcExponentialCost(secBase, 1.35, tierOffset);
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
    desc: '결 크리티컬 시 황금 송진 +2개 추가 드랍 및 배율 +0.5x를 부여합니다.',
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
