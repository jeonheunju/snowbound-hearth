/**
 * SNOWBOUND HEARTH — 거점 강화소 ② 기계 공학대 (Ch.1 소형 기계 제작 · 기계별 전용 강화)
 * 왼쪽에서 기계를 고르면 오른쪽에 개요 · 설계도/제작 버튼 · 전용 강화 3장이 펼쳐진다.
 */

import {
  CH1_MACHINES,
  UPGRADE_DEFS,
  UPGRADE_MAP,
  formatAmount,
  getMachineCraftCost,
  getMachineDef,
  getUpgradeCostById,
  isMachineUnlocked,
} from '../data/balance.js?v=75';
import { ICON_SVG } from './icons.js?v=75';
import { StationPanel, canBuyUpgrade, renderUpgradeCard } from './stationPanel.js?v=75';

export class MachineStationUI extends StationPanel {
  constructor(sim, onPurchased = null) {
    super(sim, 'machine-station', 'workshop', onPurchased);
    this.activeTab = CH1_MACHINES[0].id;
  }

  _canCraft(id) {
    return isMachineUnlocked(id, this.sim.state.upgrades) && this.sim.state.resources.scrap + 1e-6 >= getMachineCraftCost(id, this.sim.machines.owned[id]);
  }

  renderTabs() {
    const { state, machines } = this.sim;
    return CH1_MACHINES.map((m, i) => {
      if (!m.ready) {
        return `<button type="button" class="machine-item is-planned" disabled><i>${ICON_SVG.machine_planned}</i><span><b>${m.name}</b><small>다음 설계 준비 중</small></span></button>`;
      }
      const unlocked = isMachineUnlocked(m.id, state.upgrades);
      const ready = this._canCraft(m.id) || UPGRADE_DEFS.some((u) => (u.machine === m.id || u.id === m.unlockKey) && canBuyUpgrade(u, state));
      const sub = unlocked ? `보유 ${machines.owned[m.id]} / ${getMachineDef(m.id).maxOwned}` : '🔒 설계도 필요';
      return `<button type="button" class="machine-item ${m.id === this.activeTab ? 'is-active' : ''} ${ready ? 'has-ready' : ''}" data-tab="${m.id}"><i>${ICON_SVG[m.id]}</i><span><b>[${i + 1}] ${m.name}</b><small>${sub}</small></span></button>`;
    }).join('');
  }

  renderBody() {
    const { state, machines } = this.sim;
    const id = this.activeTab;
    const def = getMachineDef(id);
    const owned = machines.owned[id];
    let count = '설계도를 해금하면 만들 수 있습니다';
    let button;
    if (!isMachineUnlocked(id, state.upgrades)) {
      const u = UPGRADE_MAP[def.unlockKey];
      button = `<button type="button" class="shop-buy-btn is-scrap-btn" data-upgrade-id="${u.id}" ${canBuyUpgrade(u, state) ? '' : 'disabled'}>설계도 해금 ⚙️ ${formatAmount(getUpgradeCostById(u.id, 0))}</button>`;
    } else {
      count = `보유 ${owned} / 최대 ${def.maxOwned}대 · 가방에 ${machines.getStock(id)}대`;
      button = owned >= def.maxOwned
        ? '<button type="button" class="shop-buy-btn" disabled>최대 보유</button>'
        : `<button type="button" class="shop-buy-btn is-scrap-btn" data-craft="${id}" ${this._canCraft(id) ? '' : 'disabled'}>1대 제작 ⚙️ ${formatAmount(getMachineCraftCost(id, owned))}</button>`;
    }
    return `
      <div class="machine-overview">
        <div class="shop-icon-wrap">${ICON_SVG[id]}</div>
        <div class="machine-overview-text"><h3>${def.name}</h3><p>${def.desc}</p><b>${count}</b></div>
        ${button}
      </div>
      <div class="machine-upgrades">${UPGRADE_DEFS.filter((u) => u.machine === id).map((u) => renderUpgradeCard(u, state)).join('')}</div>`;
  }

  onAction(btn) {
    return this.sim.craftMachine(btn.dataset.craft);
  }
}
