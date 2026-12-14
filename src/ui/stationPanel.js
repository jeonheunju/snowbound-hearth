/**
 * SNOWBOUND HEARTH — 거점 작업대 화면의 공통 부분
 *
 * - StationPanel: 열기/닫기, 보유 자원 표시, 누르는 동안 버튼을 바꾸지 않는 클릭 보호
 * - renderUpgradeCard: 아이콘 + 이름 + 레벨 + "현재 → 다음" 수치 + 구매 버튼
 * 모든 비용과 수치는 balance.js 원본 수식으로 계산한다.
 */

import {
  BALANCE,
  getRollTopSpeedFactor,
  UPGRADE_MAP,
  getBurstReachScale,
  getBallSpawnIntervalSec,
  getSnowballExplodeRadius,
  getOverchargeDurationSec,
  getOverchargeMeltMultiplier,
  getRollMomentumRampSec,
  getMaxBallRadius,
  getEdgeMeltNeighborRatio,
  getEdgeMeltMaxDepth,
  getEdgeMeltRate,
  getShatterSeekRatio,
  getShatterSeekScanRadius,
  getShatterSeekMeltBonus,
  getSnowballAbsorptionRate,
  getSnowballMaxHeat,
  getSnowballMaxActive,
  getWalkSpeed,
  getSprintMultiplier,
  getBoilerConversion,
  getPortableTankCapacity,
  getHandCarryLimit,
  FROZEN_TIERS,
  getThawDurationSec,
  getHeatStakeRadius,
  getHeatStakeMeltRate,
  getHeatStakeInterval,
  getHeatStakeGroundSpeedMult,
  getSledCapacity,
  getSledPullSpeedMult,
  getSledSkidTrail,
  getPingerRadius,
  getPingerSpringSec,
  getPingerPulseSec,
  getPingerFractureHits,
  getPingerTierUpChance,
  getSweeperRadius,
  getSweeperCompressMult,
  getSweeperPulseThinDepth,
  getKickerLaunchSpeed,
  getKickerImpactRadius,
  getKickerPreheatRatio,
  getKickerWaterRecovery,
  getKickerSplitCount,
  getRelayLinkRange,
  getRelayPressureMult,
  getRelayWarmRate,
  getRelayWarmLineSpeedMult,
  formatAmount,
  getUpgradeCostById,
  getUpgradeCurrency,
  isUpgradePrereqMet,
} from '../data/balance.js?v=78';
import { ICON_SVG, UPGRADE_ICON_IMAGE, iconHtml } from './icons.js?v=78';

// v66: 밀기 힘 강화 표기 — 강화 0단계 밀기 힘 / 강화 0단계 최대치 공을 미는 속도를 기준으로 비교
const topRollSpeedPct = (lvl) => Math.round(getRollTopSpeedFactor(lvl) * 100);

const pct = (v) => Math.round(v * 100);
const cm = (m) => (m * 100).toFixed(1);

/** 카드 1줄 핵심 수치 변화 포맷 (장황한 문장 없이 "현재 → 다음"만 간결하게 표시) */
export function formatUpgradeStatDelta(id, lvl, maxLvl = UPGRADE_MAP[id].maxLevel) {
  const next = Math.min(maxLvl, lvl + 1);
  const isMax = lvl >= maxLvl;
  const pair = (a, b) => (isMax ? `${a} (MAX)` : `${a} → ${b}`);

  switch (id) {
    case 'unlockThermalHammer':
      return lvl === 0 ? `미해금 → 스윙·리바운드·폭발` : `열기 망치 장착 완료 (MAX)`;
    case 'excavationTool': {
      const toolName = (l) => (l === 0 ? '삽' : l <= 2 ? '곡괭이' : '증기 드릴');
      return pair(`${toolName(lvl)} (+${lvl * 18}%)`, `${toolName(next)} (+${next * 18}%)`);
    }
    case 'hammerForce':
      return pair(
        `파쇄·폭발 범위 ${pct(getBurstReachScale(0, lvl) / getBurstReachScale())}%`,
        `${pct(getBurstReachScale(0, next) / getBurstReachScale())}%`
      );
    case 'pressureBlast':
      return pair(
        `폭발 ${getSnowballExplodeRadius(1.0, 100, 100, 0, false, lvl).toFixed(1)}m · 범위 ${pct(getBurstReachScale(lvl) / getBurstReachScale())}%`,
        `${getSnowballExplodeRadius(1.0, 100, 100, 0, false, next).toFixed(1)}m · ${pct(getBurstReachScale(next) / getBurstReachScale())}%`
      );
    case 'overchargeChain':
      return pair(
        `${getOverchargeDurationSec(lvl).toFixed(1)}s · ${getOverchargeMeltMultiplier(true, lvl).toFixed(2)}×`,
        `${getOverchargeDurationSec(next).toFixed(1)}s · ${getOverchargeMeltMultiplier(true, next).toFixed(2)}×`
      );
    case 'maxBallSize':
      return [
        pair(`최고 속도 ${topRollSpeedPct(lvl)}%`, `${topRollSpeedPct(next)}%`),
        pair(`가속 ${getRollMomentumRampSec(lvl).toFixed(2)}초`, `${getRollMomentumRampSec(next).toFixed(2)}초`),
        pair(`밀기 한계 ${getMaxBallRadius(lvl).toFixed(1)}m`, `${getMaxBallRadius(next).toFixed(1)}m`),
      ].join('<br>');
    case 'edgeMeltConduction': {
      const near = (l) => Math.ceil(getEdgeMeltNeighborRatio(l) * 8 - 1e-6);
      if (lvl === 0) return `잔설 자동 해빙 해금<br>녹은 이웃 ${near(1)}/8칸 · 두께 ${getEdgeMeltMaxDepth(1).toFixed(2)}m<br>속도 ${getEdgeMeltRate(1).toFixed(2)}m/s`;
      return [
        pair(`녹은 이웃 ${near(lvl)}/8칸`, `${near(next)}/8칸`),
        pair(`두께 ${getEdgeMeltMaxDepth(lvl).toFixed(2)}m`, `${getEdgeMeltMaxDepth(next).toFixed(2)}m`),
        pair(`속도 ${getEdgeMeltRate(lvl).toFixed(2)}m/s`, `${getEdgeMeltRate(next).toFixed(2)}m/s`),
      ].join('<br>');
    }
    case 'shatterSeeking': {
      return [
        pair(`유도 파편 ${pct(getShatterSeekRatio(lvl))}%`, `${pct(getShatterSeekRatio(next))}%`),
        pair(`탐색 범위 +${pct(getShatterSeekScanRadius(lvl, 1) - 1)}%`, `+${pct(getShatterSeekScanRadius(next, 1) - 1)}%`),
        pair(`유도 해빙 +${pct(getShatterSeekMeltBonus(lvl) - 1)}%`, `+${pct(getShatterSeekMeltBonus(next) - 1)}%`),
      ].join('<br>');
    }
    case 'snowAbsorption':
      return pair(
        `흡수 +${Math.round((getSnowballAbsorptionRate(lvl) / getSnowballAbsorptionRate(0) - 1) * 100)}%`,
        `+${Math.round((getSnowballAbsorptionRate(next) / getSnowballAbsorptionRate(0) - 1) * 100)}%`
      );
    case 'coreHeat':
      return pair(`열기 ${getSnowballMaxHeat(lvl)}`, `${getSnowballMaxHeat(next)}`);
    case 'maxActiveBalls':
      return pair(`최대 ${getSnowballMaxActive(lvl)}개`, `${getSnowballMaxActive(next)}개`);
    case 'ballSpawnSpeed':
      return pair(`재가열 ${getBallSpawnIntervalSec(lvl).toFixed(1)}초`, `${getBallSpawnIntervalSec(next).toFixed(1)}초`);
    case 'sprintBoots':
      return pair(`${getWalkSpeed(lvl).toFixed(1)}m/s`, `${getWalkSpeed(next).toFixed(1)}m/s`);
    case 'skiDash':
      return lvl === 0
        ? `[Shift] 해금 → ${getSprintMultiplier(1).toFixed(2)}× + 해빙`
        : pair(`${getSprintMultiplier(lvl).toFixed(2)}× 해빙`, `${getSprintMultiplier(next).toFixed(2)}×`);
    case 'boilerEfficiency':
      return pair(`100 L = ${getBoilerConversion(100, lvl)} ⚡`, `${getBoilerConversion(100, next)} ⚡`);
    case 'tankCapacity':
      return pair(`용량 ${getPortableTankCapacity(lvl)} L`, `${getPortableTankCapacity(next)} L`);
    case 'handCarryLimit':
      return pair(`한 번에 ${getHandCarryLimit(lvl)}개`, `${getHandCarryLimit(next)}개`);
    case 'furnaceSpeed':
      return pair(`${FROZEN_TIERS[0].name} ${getThawDurationSec(0, lvl).toFixed(1)}초`, `${getThawDurationSec(0, next).toFixed(1)}초`);

    case 'heatStake_radius':
      return pair(`해빙 반경 ${getHeatStakeRadius(lvl).toFixed(1)}m`, `${getHeatStakeRadius(next).toFixed(1)}m`);
    case 'heatStake_speed':
      return [
        pair(`초당 ${cm(getHeatStakeMeltRate(lvl))}cm`, `${cm(getHeatStakeMeltRate(next))}cm`),
        pair(`주기 ${getHeatStakeInterval(lvl).toFixed(2)}초`, `${getHeatStakeInterval(next).toFixed(2)}초`),
      ].join('<br>');
    case 'heatStake_warmGround':
      return lvl === 0
        ? `해금 → 녹인 바닥 위 이동속도 +${pct(getHeatStakeGroundSpeedMult(1) - 1)}%`
        : pair(`바닥 이동속도 +${pct(getHeatStakeGroundSpeedMult(lvl) - 1)}%`, `+${pct(getHeatStakeGroundSpeedMult(next) - 1)}%`);
    case 'sled_capacity':
      return pair(`짐칸 ${getSledCapacity(lvl)}칸`, `${getSledCapacity(next)}칸`);
    case 'sled_runners':
      return [0, 3].map((n) => pair(
        `${n ? `짐 ${n}개` : '빈 썰매'} ${pct(getSledPullSpeedMult(n, lvl))}%`, `${pct(getSledPullSpeedMult(n, next))}%`
      )).join('<br>');
    case 'sled_heatedSkids':
      return lvl === 0
        ? `해금 → 끌고 간 길 폭 ${getSledSkidTrail(1).widthM.toFixed(1)}m 해빙 + 융해수 회수`
        : [
            pair(`폭 ${getSledSkidTrail(lvl).widthM.toFixed(1)}m`, `${getSledSkidTrail(next).widthM.toFixed(1)}m`),
            pair(`두께 ${cm(getSledSkidTrail(lvl).meltDepth)}cm`, `${cm(getSledSkidTrail(next).meltDepth)}cm`),
          ].join('<br>');
    case 'pinger_radius':
      return pair(`탐지 반경 ${getPingerRadius(lvl)}m`, `${getPingerRadius(next)}m`);
    case 'pinger_spring':
      return [
        pair(`작동 ${getPingerSpringSec(lvl)}초`, `${getPingerSpringSec(next)}초`),
        pair(`파동 주기 ${getPingerPulseSec(lvl).toFixed(1)}초`, `${getPingerPulseSec(next).toFixed(1)}초`),
      ].join('<br>');
    case 'pinger_fracture':
      return lvl === 0
        ? `해금 → 발굴 타수 -${getPingerFractureHits(1)} · 상위 부품 ${pct(getPingerTierUpChance(1))}%`
        : [
            pair(`발굴 타수 -${getPingerFractureHits(lvl)}`, `-${getPingerFractureHits(next)}`),
            pair(`상위 부품 ${pct(getPingerTierUpChance(lvl))}%`, `${pct(getPingerTierUpChance(next))}%`),
          ].join('<br>');
    case 'sweeper_radius':
      return pair(`자력 반경 ${getSweeperRadius(lvl)}m`, `${getSweeperRadius(next)}m`);
    case 'sweeper_compress':
      return pair(`고철 보상 +${pct(getSweeperCompressMult(lvl) - 1)}%`, `+${pct(getSweeperCompressMult(next) - 1)}%`);
    case 'sweeper_pulse': {
      const thin = (l) => `${pct(getSweeperPulseThinDepth(l))}cm`;
      return lvl === 0 ? `해금 → 때리면 ${thin(1)} 이하 눈을 털어냄` : pair(`털어내는 눈 ${thin(lvl)}`, thin(next));
    }
    case 'kicker_tension': {
      const impact = (l) => getKickerImpactRadius(BALANCE.snowball.refRadiusM, 1, l).toFixed(1);
      return [
        pair(`사출 ${getKickerLaunchSpeed(lvl).toFixed(1)}m/s`, `${getKickerLaunchSpeed(next).toFixed(1)}m/s`),
        pair(`착탄 반경 ${impact(lvl)}m`, `${impact(next)}m`),
      ].join('<br>');
    }
    case 'kicker_preheat': {
      const share = (l) => `${pct(getKickerWaterRecovery(l).boilerShare)}%`;
      return [
        pair(`열기 +${pct(getKickerPreheatRatio(lvl))}%`, `+${pct(getKickerPreheatRatio(next))}%`),
        pair(`넘친 물 회수 ${share(lvl)}`, share(next)),
      ].join('<br>');
    }
    case 'kicker_splitter':
      return pair(`${getKickerSplitCount(lvl)}갈래`, `${getKickerSplitCount(next)}갈래`);
    case 'relay_range':
      return pair(`연결 거리 ${getRelayLinkRange(lvl)}m`, `${getRelayLinkRange(next)}m`);
    case 'relay_pressure':
      return pair(`배출 동력 +${pct(getRelayPressureMult(lvl) - 1)}%`, `+${pct(getRelayPressureMult(next) - 1)}%`);
    case 'relay_warmLine': {
      const speed = (l) => `+${pct(getRelayWarmLineSpeedMult(l) - 1)}%`;
      const rate = (l) => `${cm(getRelayWarmRate(l))}cm/s`;
      return lvl === 0
        ? `해금 → 배관 옆 눈이 녹고 이동속도 ${speed(1)}`
        : [pair(`이동속도 ${speed(lvl)}`, speed(next)), pair(`해빙 ${rate(lvl)}`, rate(next))].join('<br>');
    }
    default:
      return '';
  }
}

/** 지금 값을 치르고 올릴 수 있는 강화인지 */
export function canBuyUpgrade(def, state) {
  const lvl = state.upgrades[def.id] || 0;
  if (lvl >= def.maxLevel || !isUpgradePrereqMet(def, state.upgrades)) return false;
  return state.resources[getUpgradeCurrency(def, lvl)] + 1e-6 >= getUpgradeCostById(def.id, lvl);
}

export function renderUpgradeCard(u, state) {
  const lvl = state.upgrades[u.id] || 0;
  const isMax = lvl >= u.maxLevel;
  const prereqMet = isUpgradePrereqMet(u, state.upgrades);
  const isScrap = getUpgradeCurrency(u, lvl) === 'scrap';
  const canBuy = canBuyUpgrade(u, state);
  const btnClass = isMax ? '' : !prereqMet ? 'is-prereq-locked' : isScrap ? 'is-scrap-btn' : 'is-steam-btn';
  const label = isMax
    ? 'MAX'
    : !prereqMet
      ? `<span>🔒 ${UPGRADE_MAP[u.requires].name} 필요</span>`
      : `<span>${isScrap ? '⚙️' : '⚡'}</span><span>${formatAmount(getUpgradeCostById(u.id, lvl))}</span>`;
  return `
    <div class="shop-card ${isMax ? 'is-max' : ''} ${canBuy ? 'is-ready' : ''} ${prereqMet ? '' : 'is-locked'}">
      <div class="shop-card-top">
        <div class="shop-icon-wrap">${iconHtml(UPGRADE_ICON_IMAGE[u.id], ICON_SVG[u.icon])}</div>
        <div class="shop-card-meta">
          <div class="shop-card-name">${u.name}</div>
          <div class="shop-card-lvl">Lv ${lvl} / ${u.maxLevel}</div>
        </div>
      </div>
      <div class="shop-card-stat">${formatUpgradeStatDelta(u.id, lvl)}</div>
      <button type="button" class="shop-buy-btn ${btnClass}" data-upgrade-id="${u.id}" ${canBuy ? '' : 'disabled'}>${label}</button>
    </div>`;
}

/**
 * 하위 클래스는 stationId, activeTab, renderTabs(), renderBody(), onAction(button)을 채운다.
 * 화면 요소는 `${prefix}-modal / -tabs / -body / -steam / -scrap / -close` id로 찾는다 (자원 표시는 없어도 된다).
 */
export class StationPanel {
  constructor(sim, prefix, stationId, onPurchased) {
    this.sim = sim;
    this.stationId = stationId;
    this.onPurchased = onPurchased;
    this.isOpen = false;
    const el = (name) => document.getElementById(`${prefix}-${name}`);
    this.modal = el('modal');
    this.tabBar = el('tabs');
    this.body = el('body');
    this.elSteam = el('steam');
    this.elScrap = el('scrap');

    // 매 프레임 render()가 불려도 내용이 같으면 DOM을 건드리지 않고, 누르는 동안에는 바꾸지 않는다.
    // 버튼이 누름과 뗌 사이에 새로 만들어지면 브라우저가 클릭을 버린다.
    this._pressing = false;
    this._html = new Map();

    el('close').addEventListener('click', () => this.onClose?.());
    this.modal.addEventListener('click', (e) => {
      if (e.target === this.modal) this.onClose?.();
    });
    for (const root of [this.tabBar, this.body]) {
      root.addEventListener('pointerdown', () => {
        this._pressing = true;
      });
      root.addEventListener('click', (e) => {
        this._pressing = false;
        const btn = e.target.closest('button');
        if (!btn || btn.disabled) return;
        if (btn.dataset.tab) this.activeTab = btn.dataset.tab;
        else this._act(btn);
        this.render();
      });
    }
    const endPress = () => {
      // click은 pointerup 바로 뒤에 오므로 그다음에 푼다
      if (this._pressing) setTimeout(() => { this._pressing = false; }, 0);
    };
    for (const type of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(type, endPress);
  }

  _act(btn) {
    const id = btn.dataset.upgradeId;
    const res = id ? this.sim.purchaseAtStation(this.stationId, id) : this.onAction?.(btn);
    if (res?.purchased) this.onPurchased?.(res);
  }

  open() {
    this.isOpen = true;
    this.modal.style.display = 'flex';
    this.sim.playerCtrl.clearInput();
    if (document.pointerLockElement) document.exitPointerLock();
    this.render();
  }

  close() {
    this.isOpen = false;
    this._pressing = false;
    this.modal.style.display = 'none';
  }

  _setHtml(el, html) {
    if (this._pressing || this._html.get(el) === html) return;
    this._html.set(el, html);
    el.innerHTML = html;
  }

  render() {
    if (!this.isOpen) return;
    const { steamPower, scrap } = this.sim.state.resources;
    if (this.elSteam) this.elSteam.textContent = formatAmount(steamPower);
    if (this.elScrap) this.elScrap.textContent = formatAmount(scrap);
    this._setHtml(this.tabBar, this.renderTabs());
    this._setHtml(this.body, this.renderBody());
  }
}
