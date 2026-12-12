/**
 * SNOWBOUND HEARTH — Phase 3 New Icon-Centric Upgrade Shop UI ([Tab], 4 Tabs, 16 Upgrades)
 * - 깔끔한 아이콘 중심 카드형 UI (아이콘 + 이름 + 현재 레벨 + 핵심 수치 변화 + 구매 버튼)
 * - 장황한 설명 텍스트 배제, 모든 비용·수치는 balance.js 원본 수식 함수로 계산
 */

import {
  UPGRADE_TABS,
  UPGRADE_DEFS,
  getUpgradeCostById,
  getHammerLaunchSpeed,
  getHammerReboundMultiplier,
  getSnowballExplodeRadius,
  getOverchargeDurationSec,
  getOverchargeMeltMultiplier,
  getMagnetPullRange,
  getSnowballMaxRadius,
  getSnowballAbsorptionRate,
  getSnowballMaxHeat,
  getSnowballMaxActive,
  getSplitGateCount,
  getSplitGateMaxGen,
  getRampLaunchVy,
  getCollectorRadius,
  getDispenserIntervalSec,
  getMaxDispenserCount,
  getWalkSpeed,
  getSprintMultiplier,
  getCrystalUpgradeMultiplier,
  R_MIN,
} from '../data/balance.js?v=59';

const INT_FMT = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

const ICON_SVG = {
  hammer_power: `<svg viewBox="0 0 36 36"><rect x="16" y="15" width="4" height="17" rx="1.5" fill="#8b5a34"/><rect x="7" y="6" width="22" height="10" rx="2.5" fill="#465260" stroke="#e5b44e" stroke-width="1.8"/><rect x="14" y="7" width="8" height="8" fill="#ff9824"/></svg>`,
  pressure_blast: `<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="11" fill="none" stroke="#ff7a24" stroke-width="2.2" stroke-dasharray="4 3"/><polygon points="18,4 22,13 32,14 24,20 27,30 18,24 9,30 12,20 4,14 14,13" fill="#ffd25a" stroke="#b3380a" stroke-width="1.4"/></svg>`,
  overcharge: `<svg viewBox="0 0 36 36"><polygon points="21,3 9,20 17,20 14,33 27,15 19,15" fill="#fff4a8" stroke="#ff9618" stroke-width="1.8" stroke-linejoin="round"/></svg>`,
  magnet: `<svg viewBox="0 0 36 36"><path d="M9,8 v11 a9,9 0 0 0 18,0 V8" fill="none" stroke="#ff5c42" stroke-width="5.2" stroke-linecap="butt"/><rect x="6.4" y="6" width="5.2" height="5" fill="#e6edf5"/><rect x="24.4" y="6" width="5.2" height="5" fill="#e6edf5"/></svg>`,
  size: `<svg viewBox="0 0 36 36"><circle cx="18" cy="19" r="12" fill="#dce7f2" stroke="#ff9824" stroke-width="2.2"/><path d="M12,15 L18,20 L25,13 M18,20 L16,28" fill="none" stroke="#ff7214" stroke-width="2.2" stroke-linecap="round"/></svg>`,
  absorb: `<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="7.5" fill="#e6f0fa" stroke="#ff9224" stroke-width="2"/><path d="M18,3 v5 M18,28 v5 M3,18 h5 M28,18 h5" stroke="#78d6ff" stroke-width="2.4" stroke-linecap="round"/></svg>`,
  heat: `<svg viewBox="0 0 36 36"><path d="M18,4 C25,12 28,17 28,22 A10,10 0 0 1 8,22 C8,16 13,12 18,4 Z" fill="#ff6a14"/><path d="M18,13 C22,18 23,21 23,24 A5,5 0 0 1 13,24 C13,21 15,18 18,13 Z" fill="#fff09c"/></svg>`,
  balls: `<svg viewBox="0 0 36 36"><circle cx="12" cy="13" r="6" fill="#e2ecf6" stroke="#ff7c1c" stroke-width="1.8"/><circle cx="24" cy="14" r="6" fill="#e2ecf6" stroke="#ff9c2a" stroke-width="1.8"/><circle cx="18" cy="24" r="6.5" fill="#e2ecf6" stroke="#ffd258" stroke-width="2"/></svg>`,
  split_gate: `<svg viewBox="0 0 36 36"><rect x="4" y="8" width="5" height="22" rx="1" fill="#8b9bb0"/><rect x="27" y="8" width="5" height="22" rx="1" fill="#8b9bb0"/><rect x="3" y="5" width="30" height="5" rx="1.5" fill="#d9a148"/><line x1="18" y1="10" x2="18" y2="29" stroke="#ff4b24" stroke-width="2.8"/></svg>`,
  launch_ramp: `<svg viewBox="0 0 36 36"><polygon points="4,29 31,13 31,29" fill="#6f7f94"/><line x1="6" y1="27" x2="30" y2="13" stroke="#ff9a2e" stroke-width="3" stroke-linecap="round"/><path d="M11,16 Q21,5 31,9" fill="none" stroke="#ffe178" stroke-width="2" stroke-dasharray="3 2"/></svg>`,
  collector: `<svg viewBox="0 0 36 36"><polygon points="4,13 12,17 12,24 4,28" fill="#d9a148"/><rect x="11" y="10" width="14" height="19" rx="3" fill="#5e6c7e"/><circle cx="18" cy="20" r="4.5" fill="#ff741a" stroke="#ffe07d" stroke-width="1.5"/><rect x="25" y="16" width="7" height="8" rx="1" fill="#3a4350"/></svg>`,
  dispenser: `<svg viewBox="0 0 36 36"><polygon points="8,7 22,7 19,15 11,15" fill="#d9a148"/><rect x="6" y="14" width="18" height="14" rx="2.5" fill="#6b7b8f"/><rect x="23" y="17" width="9" height="8" rx="1.5" fill="#39424e"/><circle cx="31.5" cy="21" r="2.2" fill="#ffba42"/></svg>`,
  boots: `<svg viewBox="0 0 36 36"><path d="M10,7 h9 v14 l9,3 v5 H9 V7 Z" fill="#6e4b30" stroke="#e0aa4e" stroke-width="1.8" stroke-linejoin="round"/><line x1="9" y1="29" x2="29" y2="29" stroke="#ff9824" stroke-width="2.5"/></svg>`,
  ski_dash: `<svg viewBox="0 0 36 36"><path d="M4,26 L26,26 Q31,26 33,21" fill="none" stroke="#ff9824" stroke-width="3.2" stroke-linecap="round"/><path d="M6,18 L24,18 M10,12 L22,12" stroke="#9be4ff" stroke-width="2.4" stroke-linecap="round"/></svg>`,
  crystal_mult: `<svg viewBox="0 0 36 36"><polygon points="18,3 29,13 24,32 12,32 7,13" fill="#ffd262" stroke="#7a3e0e" stroke-width="1.8"/><polygon points="18,3 23,14 18,30 13,14" fill="rgba(255,255,255,0.48)"/></svg>`,
  overdrive: `<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="13" fill="none" stroke="#ffd258" stroke-width="2.2"/><circle cx="18" cy="18" r="7.5" fill="#ff8418"/><polygon points="19,8 13,19 18,19 16,28 24,16 19,16" fill="#fffbe0"/></svg>`,
};

/** 카드 1줄 핵심 수치 변화 포맷 (장황한 문장 없이 "현재 → 다음"만 간결하게 표시) */
function formatUpgradeStatDelta(id, lvl, maxLvl) {
  const next = Math.min(maxLvl, lvl + 1);
  const isMax = lvl >= maxLvl;
  const pair = (a, b) => (isMax ? `${a} (MAX)` : `${a} → ${b}`);

  switch (id) {
    case 'hammerPower':
      return pair(
        `${getHammerLaunchSpeed(R_MIN, lvl, false).toFixed(1)}m/s · ${getHammerReboundMultiplier(lvl).toFixed(2)}×`,
        `${getHammerLaunchSpeed(R_MIN, next, false).toFixed(1)}m/s · ${getHammerReboundMultiplier(next).toFixed(2)}×`
      );
    case 'pressureBlast':
      return pair(
        `폭발 ${getSnowballExplodeRadius(1.0, 100, 100, 0, false, lvl).toFixed(1)}m`,
        `${getSnowballExplodeRadius(1.0, 100, 100, 0, false, next).toFixed(1)}m`
      );
    case 'overchargeChain':
      return pair(
        `${getOverchargeDurationSec(lvl).toFixed(1)}s · ${getOverchargeMeltMultiplier(true, lvl).toFixed(2)}×`,
        `${getOverchargeDurationSec(next).toFixed(1)}s · ${getOverchargeMeltMultiplier(true, next).toFixed(2)}×`
      );
    case 'magnetPull':
      return lvl === 0
        ? `[R] 해금 → ${getMagnetPullRange(1).toFixed(0)}m`
        : pair(`[R] ${getMagnetPullRange(lvl).toFixed(0)}m`, `${getMagnetPullRange(next).toFixed(0)}m`);
    case 'maxSnowballSize':
      return pair(`R ${getSnowballMaxRadius(lvl).toFixed(1)}m`, `${getSnowballMaxRadius(next).toFixed(1)}m`);
    case 'snowAbsorption':
      return pair(
        `흡수 +${Math.round((getSnowballAbsorptionRate(lvl) / getSnowballAbsorptionRate(0) - 1) * 100)}%`,
        `+${Math.round((getSnowballAbsorptionRate(next) / getSnowballAbsorptionRate(0) - 1) * 100)}%`
      );
    case 'lavaCoreHeat':
      return pair(`열기 ${getSnowballMaxHeat(lvl)}`, `${getSnowballMaxHeat(next)}`);
    case 'maxActiveBalls':
      return pair(`최대 ${getSnowballMaxActive(lvl)}개`, `${getSnowballMaxActive(next)}개`);
    case 'unlockSplitGate':
      return lvl === 0
        ? `[1] 해금 → x2 (1세대)`
        : pair(
            `x${getSplitGateCount(lvl, false)} · ${getSplitGateMaxGen(lvl)}세대`,
            `x${getSplitGateCount(next, false)} · ${getSplitGateMaxGen(next)}세대`
          );
    case 'unlockLaunchRamp':
      return lvl === 0
        ? `[2] 해금 → Vy ${getRampLaunchVy(1).toFixed(1)}`
        : pair(`Vy ${getRampLaunchVy(lvl).toFixed(1)}`, `${getRampLaunchVy(next).toFixed(1)}`);
    case 'unlockCollector':
      return lvl === 0
        ? `[3] 해금 → 반경 ${getCollectorRadius(1).toFixed(1)}m`
        : pair(`반경 ${getCollectorRadius(lvl).toFixed(1)}m`, `${getCollectorRadius(next).toFixed(1)}m`);
    case 'unlockDispenser':
      return lvl === 0
        ? `[4] 해금 → ${getDispenserIntervalSec(1).toFixed(1)}s · 1대`
        : pair(
            `${getDispenserIntervalSec(lvl).toFixed(1)}s · ${getMaxDispenserCount(lvl)}대`,
            `${getDispenserIntervalSec(next).toFixed(1)}s · ${getMaxDispenserCount(next)}대`
          );
    case 'snowBoots':
      return pair(`${getWalkSpeed(lvl).toFixed(1)}m/s`, `${getWalkSpeed(next).toFixed(1)}m/s`);
    case 'thermalSkiDash':
      return lvl === 0
        ? `[Shift] 해금 → ${getSprintMultiplier(1).toFixed(2)}× + 해빙`
        : pair(`${getSprintMultiplier(lvl).toFixed(2)}× 해빙`, `${getSprintMultiplier(next).toFixed(2)}×`);
    case 'crystalMagnet':
      return pair(`결정 ${getCrystalUpgradeMultiplier(lvl).toFixed(2)}×`, `${getCrystalUpgradeMultiplier(next).toFixed(2)}×`);
    case 'remoteOverdrive':
      return lvl === 0 ? `[G] 해금 → 전역 5초 폭주 (30s)` : `[G] 전역 오버드라이브 (MAX)`;
    default:
      return '';
  }
}

export class UpgradeShopUI {
  constructor(sim, onPurchaseCallback = null) {
    this.sim = sim;
    this.onPurchaseCallback = onPurchaseCallback;
    this.isOpen = false;
    this.activeTab = UPGRADE_TABS[0].id;

    this.modal = document.getElementById('upgrade-shop-modal');
    this.tabBar = document.getElementById('shop-tabs');
    this.grid = document.getElementById('shop-grid');
    this.elCrystal = document.getElementById('shop-crystal-val');
    this.elCores = document.getElementById('shop-core-val');
    this.btnClose = document.getElementById('shop-close-btn');

    this._renderTabs();
    this._bindEvents();
  }

  _renderTabs() {
    if (!this.tabBar) return;
    this.tabBar.innerHTML = UPGRADE_TABS.map(
      (t) => `<button type="button" class="shop-tab-btn" data-tab="${t.id}">${t.label}</button>`
    ).join('');
  }

  _bindEvents() {
    this.btnClose?.addEventListener('click', () => this.close());
    this.modal?.addEventListener('click', (e) => {
      if (e.target === this.modal) this.close();
    });
    this.tabBar?.addEventListener('click', (e) => {
      const btn = e.target.closest('.shop-tab-btn');
      if (!btn) return;
      this.activeTab = btn.dataset.tab;
      this.render();
    });
    this.grid?.addEventListener('click', (e) => {
      const btn = e.target.closest('.shop-buy-btn');
      if (!btn || btn.disabled) return;
      const id = btn.dataset.upgradeId;
      const res = this.sim.purchaseUpgrade(id);
      if (res && res.purchased) {
        this.onPurchaseCallback?.(res);
        this.render();
      }
    });
  }

  open() {
    if (!this.modal) return;
    this.isOpen = true;
    this.modal.style.display = 'flex';
    this.sim.playerCtrl.clearInput();
    if (document.pointerLockElement) document.exitPointerLock();
    this.render();
  }

  close() {
    if (!this.modal) return;
    this.isOpen = false;
    this.modal.style.display = 'none';
  }

  toggle() {
    if (this.isOpen) this.close();
    else this.open();
    return this.isOpen;
  }

  render() {
    if (!this.isOpen || !this.grid) return;

    const crystals = this.sim.state.resources.steamCrystal || 0;
    const upgrades = this.sim.state.upgrades;
    const unlockedCores = this.sim.treasures?.getUnlockedCoreCount() || 0;

    if (this.elCrystal) this.elCrystal.textContent = INT_FMT.format(Math.floor(crystals));
    if (this.elCores) this.elCores.textContent = `${unlockedCores}/10 (+${unlockedCores * 8}%)`;

    if (this.tabBar) {
      this.tabBar.querySelectorAll('.shop-tab-btn').forEach((btn) => {
        const isAct = btn.dataset.tab === this.activeTab;
        btn.classList.toggle('is-active', isAct);
        // 탭 내 구매 가능한 항목이 있으면 은은한 알림 점 표시
        const hasAffordable = UPGRADE_DEFS.some(
          (u) => u.tab === btn.dataset.tab && (upgrades[u.id] || 0) < u.maxLevel && crystals + 1e-6 >= getUpgradeCostById(u.id, upgrades[u.id] || 0)
        );
        btn.classList.toggle('has-ready', hasAffordable);
      });
    }

    const list = UPGRADE_DEFS.filter((u) => u.tab === this.activeTab);
    this.grid.innerHTML = list
      .map((u) => {
        const lvl = upgrades[u.id] || 0;
        const isMax = lvl >= u.maxLevel;
        const cost = getUpgradeCostById(u.id, lvl);
        const canBuy = !isMax && crystals + 1e-6 >= cost;
        const statText = formatUpgradeStatDelta(u.id, lvl, u.maxLevel);
        const iconHtml = ICON_SVG[u.icon] || ICON_SVG.crystal_mult;

        return `
          <div class="shop-card ${isMax ? 'is-max' : ''} ${canBuy ? 'is-ready' : ''}">
            <div class="shop-card-top">
              <div class="shop-icon-wrap">${iconHtml}</div>
              <div class="shop-card-meta">
                <div class="shop-card-name">${u.name}</div>
                <div class="shop-card-lvl">Lv ${lvl} / ${u.maxLevel}</div>
              </div>
            </div>
            <div class="shop-card-stat">${statText}</div>
            <button type="button" class="shop-buy-btn" data-upgrade-id="${u.id}" ${!canBuy ? 'disabled' : ''}>
              ${isMax ? 'MAX' : `<span class="slot-gem"></span><span>${INT_FMT.format(cost)}</span>`}
            </button>
          </div>
        `;
      })
      .join('');
  }
}
