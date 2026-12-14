/**
 * SNOWBOUND HEARTH — 거점 강화소 ① 생존자 정비대 (주인공 강화 전용, 탭 3개)
 */

import { UPGRADE_DEFS, UPGRADE_TABS } from '../data/balance.js?v=76';
import { StationPanel, canBuyUpgrade, renderUpgradeCard } from './stationPanel.js?v=76';

const DEFS = UPGRADE_DEFS.filter((u) => u.station === 'survivor');

export class PlayerStationUI extends StationPanel {
  constructor(sim, onPurchased = null) {
    super(sim, 'player-station', 'survivor', onPurchased);
    this.activeTab = UPGRADE_TABS[0].id;
  }

  renderTabs() {
    return UPGRADE_TABS.map((t) => {
      const ready = DEFS.some((u) => u.tab === t.id && canBuyUpgrade(u, this.sim.state));
      return `<button type="button" class="shop-tab-btn ${t.id === this.activeTab ? 'is-active' : ''} ${ready ? 'has-ready' : ''}" data-tab="${t.id}">${t.label}</button>`;
    }).join('');
  }

  renderBody() {
    return DEFS.filter((u) => u.tab === this.activeTab).map((u) => renderUpgradeCard(u, this.sim.state)).join('');
  }
}
