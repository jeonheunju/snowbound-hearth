/**
 * SNOWBOUND HEARTH — Ultra-Minimal Boxless HUD & 3-Tab Forge Drawer
 * Reference: docs/03_ART_VISUAL_AND_AUDIO_SPEC.md (Section 3)
 */

import {
  BALANCE,
  getSplitPieces,
  getHearthStageSpec,
  getTotalHeatPower,
  getTotalHeatRadius,
  getCritAngleWindowDeg,
  isCriticalSplit,
} from './data/balance.js?v=2';
import {
  UPGRADE_TABS,
  UPGRADES,
  CURRENCY_LABELS,
  getUpgradeCost,
} from './data/upgrades.js?v=2';
import { audio } from './audio.js?v=2';

export class GameUI {
  constructor(game, callbacks = {}) {
    this.game = game;
    this.callbacks = callbacks;
    this.drawerOpen = false;
    this.activeTab = 'axe';

    this._cacheElements();
    this._bindEvents();
    this.renderDrawer();
    this.update(true);
  }

  _cacheElements() {
    this.elThawPct = document.getElementById('hud-thaw-pct');
    this.elZoneLabel = document.getElementById('hud-zone-label');
    this.elThawFill = document.getElementById('hud-thaw-fill');

    this.elFirewood = document.getElementById('res-firewood');
    this.elScrapSteel = document.getElementById('res-scrap-steel');
    this.elResin = document.getElementById('res-resin');

    this.elAimStatus = document.getElementById('hud-aim-status');
    this.elHearthTitle = document.getElementById('hearth-stage-title');
    this.elHearthStats = document.getElementById('hearth-live-stats');
    this.elFuelFill = document.getElementById('hearth-fuel-fill');
    this.elWaveFill = document.getElementById('hearth-wave-fill');
    this.elWaveHint = document.getElementById('hearth-wave-hint');
    this.elRebuildQuickBtn = document.getElementById('btn-quick-rebuild');

    this.elDrawer = document.getElementById('forge-drawer');
    this.elTabList = document.getElementById('drawer-tabs');
    this.elRebuildCard = document.getElementById('drawer-rebuild-card');
    this.elUpgradeList = document.getElementById('drawer-upgrade-list');

    this.elToastLayer = document.getElementById('toast-layer');
    this.elBtnForge = document.getElementById('btn-open-forge');
    this.elBtnMute = document.getElementById('btn-toggle-mute');
    this.elProtoButtons = document.querySelectorAll('[data-proto-split]');
    this.elBtnSpawnGolden = document.getElementById('btn-proto-golden');
  }

  _bindEvents() {
    this.elBtnForge?.addEventListener('click', () => {
      this.toggleDrawer();
    });

    document.getElementById('btn-close-drawer')?.addEventListener('click', () => {
      this.toggleDrawer(false);
    });

    this.elBtnMute?.addEventListener('click', () => {
      const muted = audio.toggleMute();
      this.elBtnMute.textContent = muted ? '음소거 해제' : '사운드 켜짐';
      this.elBtnMute.classList.toggle('is-muted', muted);
    });

    this.elRebuildQuickBtn?.addEventListener('click', () => {
      if (this.game.rebuildHearth()) {
        audio.playForgeClang();
        this.renderDrawer();
        this.update(true);
      } else {
        this.toggleDrawer(true);
        this.activeTab = 'hearth';
        this.renderDrawer();
      }
    });

    document.getElementById('hearth-bar-wrap')?.addEventListener('click', () => {
      this.callbacks.onRequestHeatWave?.();
    });

    this.elProtoButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.getAttribute('data-proto-split');
        const level = val === 'auto' ? null : Number(val);
        this.game.setPrototypeSplitOverride(level);
        this._syncProtoActiveButtons();
      });
    });

    this.elBtnSpawnGolden?.addEventListener('click', () => {
      this.game.spawnNextLog(true);
      this.spawnBanner('거대 황금 고목 등장! 결에 맞춰 절단하세요', true);
    });
  }

  _syncProtoActiveButtons() {
    const cur = this.game.state.prototypeSplitOverride;
    this.elProtoButtons.forEach((btn) => {
      const val = btn.getAttribute('data-proto-split');
      const matched = (val === 'auto' && cur === null) || (val !== 'auto' && Number(val) === cur);
      btn.classList.toggle('is-active', matched);
    });
  }

  toggleDrawer(forceState) {
    this.drawerOpen = typeof forceState === 'boolean' ? forceState : !this.drawerOpen;
    this.elDrawer?.classList.toggle('is-open', this.drawerOpen);
    if (this.drawerOpen) {
      this.renderDrawer();
    }
  }

  spawnBanner(text, isGold = false) {
    if (!this.elToastLayer) return;
    const item = document.createElement('div');
    item.className = `floating-banner${isGold ? ' is-gold' : ''}`;
    item.textContent = text;
    this.elToastLayer.appendChild(item);
    setTimeout(() => {
      item.remove();
    }, 1350);
  }

  handleGameEvent(ev) {
    if (ev.type === 'log_split') {
      if (ev.isCrit) {
        const resinTxt = ev.resinDrop > 0 ? ` · 황금 송진 +${ev.resinDrop}` : '';
        this.spawnBanner(`CRITICAL SPLIT! (${ev.pieceCount}조각${resinTxt})`, true);
      }
    } else if (ev.type === 'prop_collected') {
      if (ev.kind === 'stone') {
        this.spawnBanner(`화강암 돌 수집 (${this.game.state.stats.stonesCollected}/3)`, false);
      } else if (ev.kind === 'scrap') {
        this.spawnBanner(`매몰 고철 +${ev.amount} 발굴`, false);
      }
      if (this.drawerOpen) this.renderDrawer();
    } else if (ev.type === 'hearth_rebuilt') {
      this.spawnBanner(`STAGE ${ev.stage} · ${ev.name} 개축 완료!`, true);
      if (this.drawerOpen) this.renderDrawer();
    } else if (ev.type === 'heat_wave_triggered') {
      this.spawnBanner('HEAT WAVE! 폭염 충격파 방출', true);
    } else if (ev.type === 'upgrade_bought') {
      this._syncProtoActiveButtons();
      if (this.drawerOpen) this.renderDrawer();
    }
  }

  renderDrawer() {
    if (!this.elTabList || !this.elUpgradeList) return;
    const state = this.game.state;

    // 1. 탭 헤더 렌더링
    this.elTabList.innerHTML = '';
    for (const tab of UPGRADE_TABS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `drawer-tab-btn${this.activeTab === tab.id ? ' is-active' : ''}`;
      btn.innerHTML = `<span>${tab.label}</span><small>${tab.subLabel}</small>`;
      btn.addEventListener('click', () => {
        this.activeTab = tab.id;
        this.renderDrawer();
      });
      this.elTabList.appendChild(btn);
    }

    // 2. 열원 개축 카드 (열원 탭이거나 개축 가능 상태일 때 상단 노출)
    const rebuildCheck = this.game.canRebuildHearth();
    if (this.elRebuildCard) {
      if (rebuildCheck.def && (this.activeTab === 'hearth' || rebuildCheck.can)) {
        const def = rebuildCheck.def;
        const costParts = Object.entries(def.costs).map(
          ([k, amt]) => `${CURRENCY_LABELS[k]} ${Math.floor(state.resources[k] || 0)}/${amt}`
        );
        if (def.requiresStones) {
          costParts.unshift(`주변 돌 ${state.stats.stonesCollected}/${def.requiresStones}`);
        }
        if (def.requiresTotalFirewood) {
          costParts.unshift(`누적 장작 ${state.stats.totalFirewoodEarned}/${def.requiresTotalFirewood}`);
        }

        this.elRebuildCard.style.display = 'block';
        this.elRebuildCard.innerHTML = `
          <div class="rebuild-header">
            <strong>STAGE ${def.targetStage} · ${def.name}</strong>
            <span class="rebuild-badge">${rebuildCheck.can ? '개축 가능' : '조건 진행 중'}</span>
          </div>
          <p class="rebuild-desc">${def.desc}</p>
          <div class="rebuild-reqs">${costParts.join(' · ')}</div>
          <button type="button" id="btn-drawer-rebuild" class="upgrade-buy-btn" ${rebuildCheck.can ? '' : 'disabled'}>
            ${rebuildCheck.can ? '열원 개축 실행' : rebuildCheck.reason}
          </button>
        `;
        document.getElementById('btn-drawer-rebuild')?.addEventListener('click', () => {
          if (this.game.rebuildHearth()) {
            audio.playForgeClang();
            this.renderDrawer();
          }
        });
      } else {
        this.elRebuildCard.style.display = 'none';
      }
    }

    // 3. 선택된 탭의 업그레이드 리스트 렌더링
    this.elUpgradeList.innerHTML = '';
    const items = UPGRADES.filter((u) => u.tab === this.activeTab);
    for (const def of items) {
      const curLv = state.upgrades[def.id] || 0;
      const isMax = curLv >= def.maxLevel;
      const costs = getUpgradeCost(def, curLv);

      let affordable = !isMax;
      const costTags = Object.entries(costs).map(([k, amt]) => {
        const have = state.resources[k] || 0;
        if (have < amt) affordable = false;
        return `<span class="cost-chip ${have >= amt ? 'ok' : 'lack'}">${CURRENCY_LABELS[k]} ${amt}</span>`;
      });

      const row = document.createElement('div');
      row.className = 'upgrade-row';
      row.innerHTML = `
        <div class="upgrade-info">
          <div class="upgrade-title-line">
            <strong>${def.name}</strong>
            <span class="upgrade-lv">Lv.${curLv}/${def.maxLevel}</span>
          </div>
          <p>${def.desc}</p>
          <div class="upgrade-costs">${isMax ? '<span class="cost-chip ok">MAX</span>' : costTags.join('')}</div>
        </div>
        <button type="button" class="upgrade-buy-btn" ${affordable ? '' : 'disabled'}>
          ${isMax ? '완료' : '강화'}
        </button>
      `;

      row.querySelector('button')?.addEventListener('click', () => {
        if (this.game.buyUpgrade(def.id)) {
          audio.playForgeClang();
          this.renderDrawer();
        }
      });

      this.elUpgradeList.appendChild(row);
    }
  }

  update() {
    const state = this.game.state;
    const zoneSpec = BALANCE.zones[Math.max(0, Math.min(3, state.world.unlockedZone - 1))];

    // 1. 좌상단 해빙 탈출 진행률
    const pct = (state.world.thawRatio * 100).toFixed(2);
    if (this.elThawPct) this.elThawPct.textContent = `${pct}%`;
    if (this.elZoneLabel) {
      const nextTargetPct = Math.round(zoneSpec.thawRange[1] * 100);
      this.elZoneLabel.textContent = `ZONE ${zoneSpec.id} · ${zoneSpec.name} (목표 ${nextTargetPct}%)`;
    }
    if (this.elThawFill) {
      const zoneSpan = Math.max(0.01, zoneSpec.thawRange[1] - zoneSpec.thawRange[0]);
      const localRatio = Math.min(1, Math.max(0, (state.world.thawRatio - zoneSpec.thawRange[0]) / zoneSpan));
      this.elThawFill.style.width = `${(localRatio * 100).toFixed(1)}%`;
    }

    // 2. 자원 3줄 표시
    if (this.elFirewood) this.elFirewood.textContent = Math.floor(state.resources.firewood).toLocaleString();
    if (this.elScrapSteel) {
      const scrap = Math.floor(state.resources.scrap).toLocaleString();
      const steel = Math.floor(state.resources.steel).toLocaleString();
      this.elScrapSteel.textContent = state.hearth.stage >= 4 || state.resources.steel > 0
        ? `${scrap} / ${steel}`
        : `${scrap}`;
    }
    if (this.elResin) this.elResin.textContent = Math.floor(state.resources.resin).toLocaleString();

    // 3. 조준 결 일치 인디케이터 & 분할 조각 수 표시
    if (this.elAimStatus) {
      const pieces = getSplitPieces(this.game.getActiveSplitLevel());
      const critReady = state.choppingBlock.hasLog &&
        isCriticalSplit(state.choppingBlock.aimAngle, state.choppingBlock.grainAngle, state.upgrades.crit_mastery);
      const deg = getCritAngleWindowDeg(state.upgrades.crit_mastery).toFixed(0);
      this.elAimStatus.textContent = critReady
        ? `결 조준 일치! 클릭 시 ${pieces}조각 CRITICAL`
        : `${pieces}등분 절단 조준 중 (결 허용 ${deg}°)`;
      this.elAimStatus.classList.toggle('is-crit', critReady);
    }

    // 4. 하단 중앙 열원 단계 & 연료/폭염 바
    const stage = state.hearth.stage;
    const stageSpec = getHearthStageSpec(stage);
    const isWave = state.hearth.heatWaveTimer > 0;
    const pTotal = getTotalHeatPower(stage, state.upgrades.heat_output, state.hearth.currentFuel);
    const rTotal = getTotalHeatRadius(stage, state.upgrades.heat_radius, isWave);

    if (this.elHearthTitle) {
      this.elHearthTitle.textContent = `STAGE ${stage} · ${stageSpec.name}`;
    }
    if (this.elHearthStats) {
      this.elHearthStats.textContent = `반경 ${rTotal.toFixed(1)}m · 화력 ${pTotal.toFixed(1)}`;
    }
    if (this.elFuelFill) {
      const fRatio = Math.min(100, (state.hearth.currentFuel / stageSpec.maxFuel) * 100);
      this.elFuelFill.style.width = `${fRatio.toFixed(1)}%`;
    }
    if (this.elWaveFill) {
      const wRatio = isWave
        ? (state.hearth.heatWaveTimer / Math.max(1, stageSpec.waveDuration)) * 100
        : state.hearth.overdriveGauge;
      this.elWaveFill.style.width = `${Math.min(100, wRatio).toFixed(1)}%`;
      this.elWaveFill.classList.toggle('is-ready', !isWave && state.hearth.overdriveGauge >= 100);
      this.elWaveFill.classList.toggle('is-active', isWave);
    }
    if (this.elWaveHint) {
      if (stage < 2) {
        this.elWaveHint.textContent = `돌 화덕 개축 필요: 누적 장작 ${Math.min(60, state.stats.totalFirewoodEarned)}/60 · 돌 수집 ${state.stats.stonesCollected}/3`;
      } else if (isWave) {
        this.elWaveHint.textContent = `폭염 파동 가동 중 (${state.hearth.heatWaveTimer.toFixed(1)}s)`;
      } else if (state.hearth.overdriveGauge >= 100) {
        this.elWaveHint.textContent = '[SPACE] 또는 클릭으로 커서 방향 폭염 파동 발사!';
      } else {
        this.elWaveHint.textContent = `폭염 충전 ${Math.floor(state.hearth.overdriveGauge)}%`;
      }
    }

    if (this.elRebuildQuickBtn) {
      const check = this.game.canRebuildHearth();
      if (check.def && check.can) {
        this.elRebuildQuickBtn.style.display = 'inline-flex';
        this.elRebuildQuickBtn.textContent = `STAGE ${check.def.targetStage} ${check.def.name} 가능!`;
      } else {
        this.elRebuildQuickBtn.style.display = 'none';
      }
    }
  }
}
