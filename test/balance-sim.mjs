/**
 * 고철 경제 시뮬레이션 (npm run sim)
 * 플레이 시간의 일부만 고철 채굴에 쓴다고 보고, 살 수 있는 고철·강철 강화를 싼 것부터 모두 사는
 * 최악의 낭비에서도 열원 개축이 막히지 않는지 확인함. 장작·송진·해빙 속도는 계산하지 않음
 */
import assert from 'node:assert/strict';
import { GameController } from '../src/game.js?v=48';
import { BALANCE, getAxePower, getAxeSwingProfile, getScrapVeinAmount, getSmeltRecipe } from '../src/data/balance.js?v=48';
import { HEARTH_REBUILDS, UPGRADES, getUpgradeCost } from '../src/data/upgrades.js?v=48';

const SCRAP_TIME_SHARE = 0.25; // 플레이 시간 중 고철을 캐러 다니는 비율
const WALK_SEC = 10;           // 다음 더미까지 걷는 시간
const ZONE_OPEN_MIN = [0, 30, 75, 130]; // 설계 문서의 구역 진입 시각
const STAGE_4_MIN = 75;

const zoneOf = (z) => (z > -8 ? 0 : z > -17 ? 1 : z > -25 ? 2 : 3);
const veins = new GameController().state.entities.props
  .filter((p) => p.type === 'scrap')
  .map((p) => ({ base: p.amount, hp: p.maxHp, zone: zoneOf(p.z), harvests: 0, readyAt: 0 }));
const metals = UPGRADES.filter((u) => !u.beaverKey && ['scrap', 'steel'].some((c) => c === u.primaryCurrency || c === u.secondaryCurrency));
/** 강철은 제련에 드는 고철로 환산 */
const inScrap = (cost, stage) => (cost.scrap || 0) + (cost.steel || 0) * getSmeltRecipe(stage).scrapCost;

function run({ spendFirst }) {
  const level = Object.fromEntries(metals.map((u) => [u.id, 0]));
  for (const v of veins) Object.assign(v, { harvests: 0, readyAt: 0 });
  const stageAt = {};
  let scrap = 0;
  let mined = 0;
  let stage = 2;
  let t = 0;
  const axeAt = {};
  const buyUpgrades = () => {
    for (;;) {
      const next = metals
        .filter((u) => level[u.id] < u.maxLevel)
        .map((u) => ({ u, cost: getUpgradeCost(u, level[u.id]) }))
        .filter(({ cost }) => stage >= 4 || !cost.steel)
        .map(({ u, cost }) => ({ u, price: inScrap(cost, stage) }))
        .sort((a, b) => a.price - b.price)[0];
      if (!next || next.price > scrap) return;
      scrap -= next.price;
      level[next.u.id] += 1;
    }
  };
  const rebuild = () => {
    const spec = HEARTH_REBUILDS[stage + 1];
    const price = spec && inScrap(spec.costs, stage);
    if (!spec || scrap < price || (stage === 3 && t < STAGE_4_MIN * 60)) return;
    scrap -= price;
    stage += 1;
    stageAt[stage] = Math.round(t / 60);
  };
  while (t < 600 * 60) {
    const open = veins.filter((v) => t >= ZONE_OPEN_MIN[v.zone] * 60 && t >= v.readyAt);
    const vein = open.sort((a, b) => getScrapVeinAmount(b.base, b.harvests) - getScrapVeinAmount(a.base, a.harvests))[0];
    if (!vein) {
      t += 5;
      continue;
    }
    const hits = Math.ceil(vein.hp / getAxePower(level.axe_power));
    t += (WALK_SEC + hits * getAxeSwingProfile(level.axe_power).totalDuration) / SCRAP_TIME_SHARE;
    const amount = getScrapVeinAmount(vein.base, vein.harvests);
    scrap += amount;
    mined += amount;
    vein.harvests += 1;
    vein.readyAt = t + BALANCE.scrapVein.respawnSec;
    for (const step of spendFirst ? [buyUpgrades, rebuild] : [rebuild, buyUpgrades]) step();
    for (const min of [30, 75, 130]) if (t >= min * 60) axeAt[min] ??= level.axe_power;
    if (stage === 5 && metals.every((u) => level[u.id] >= u.maxLevel)) {
      return { stageAt, axeAt, allMaxMin: Math.round(t / 60), mined };
    }
  }
  return { stageAt, axeAt, allMaxMin: null, mined, level };
}

const total = { scrap: 0, steel: 0 };
for (const u of metals) {
  for (let lv = 0; lv < u.maxLevel; lv++) {
    const cost = getUpgradeCost(u, lv);
    total.scrap += cost.scrap || 0;
    total.steel += cost.steel || 0;
  }
}
const normal = run({ spendFirst: false });
const waste = run({ spendFirst: true });
console.log('강화 전체 비용', total, '/ 맵 1회분 고철', veins.reduce((s, v) => s + v.base, 0));
console.log('개축 우선', normal);
console.log('강화에 먼저 낭비', waste);
assert.ok(normal.stageAt[5] <= 180, '개축을 우선하면 설계 시간(180분) 안에 Stage 5 고철을 모음');
assert.ok(waste.stageAt[5], '강화에 먼저 써도 Stage 5까지 막히지 않음');
assert.ok(normal.allMaxMin, '고철·강철 강화를 끝까지 올릴 수 있음');
