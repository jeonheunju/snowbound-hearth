/**
 * SNOWBOUND HEARTH v2 — First-Person Boxless HUD, Crosshair Prompts & 3-Tab Forge Drawer
 * Reference: docs/03_ART_VISUAL_AND_AUDIO_SPEC.md
 */

import {
  BALANCE,
  getMaxCarryTrunks,
  getMaxCarryFirewood,
  getHearthStageSpec,
  getTotalHeatPower,
  getTotalHeatRadius,
} from './data/balance.js?v=8';
import {
  UPGRADE_TABS,
  UPGRADES,
  CURRENCY_LABELS,
  RELICS,
  getUpgradeCost,
} from './data/upgrades.js?v=8';
import { audio } from './audio.js?v=8';

export class GameUI {
  constructor(game, callbacks = {}) {
    this.game = game;
    this.callbacks = callbacks;
    this.drawerOpen = false;
    this.escapeModalOpen = false;
    this.settingsModalOpen = false;
    this.mouseSensScale = 1.0;
    this.activeTab = 'axe';
    this.pointerLocked = false;
    this.overlayDismissed = false;
    this._lastRelicKey = null;
    this._lastPendingRelicKey = null;
    this._stagnationNotifiedKey = null;

    this._cacheElements();
    this._bindEvents();
    this.renderDrawer();
    this.renderRelicModal();
    this.update();
  }

  _cacheElements() {
    this.elThawPct = document.getElementById('hud-thaw-pct');
    this.elZoneLabel = document.getElementById('hud-zone-label');
    this.elThawFill = document.getElementById('hud-thaw-fill');

    this.elFirewood = document.getElementById('res-firewood');
    this.elScrapSteel = document.getElementById('res-scrap-steel');
    this.elResin = document.getElementById('res-resin');

    this.elCrosshairDot = document.getElementById('crosshair-dot');
    this.elCrosshairPrompt = document.getElementById('crosshair-prompt');
    this.elCrosshairFeedback = document.getElementById('crosshair-feedback');
    this.elSnowWallHint = document.getElementById('snow-wall-hint');
    this.elHeatVignette = document.getElementById('screen-heat-vignette');
    this.elActionCallout = document.getElementById('hearth-action-callout');

    this.elCarryStatus = document.getElementById('hud-carry-status');
    this.elHearthTitle = document.getElementById('hearth-stage-title');
    this.elHearthStats = document.getElementById('hearth-live-stats');
    this.elFuelFill = document.getElementById('hearth-fuel-fill');
    this.elWaveFill = document.getElementById('hearth-wave-fill');
    this.elWaveHint = document.getElementById('hearth-wave-hint');
    this.elRebuildQuickBtn = document.getElementById('btn-quick-rebuild');

    this.elDrawer = document.getElementById('forge-drawer');
    this.elTabList = document.getElementById('drawer-tabs');
    this.elRebuildCard = document.getElementById('drawer-rebuild-card');
    this.elSmeltCard = document.getElementById('drawer-smelt-card');
    this.elDrawerRelicStrip = document.getElementById('drawer-relic-strip');
    this.elUpgradeList = document.getElementById('drawer-upgrade-list');

    this.elHudRelicStrip = document.getElementById('hud-relic-strip');
    this.elRelicModal = document.getElementById('relic-modal');
    this.elRelicChoices = document.getElementById('relic-choices');
    this.elEscapeModal = document.getElementById('escape-modal');
    this.elEscapeStats = document.getElementById('escape-stats');
    this.elBtnEscapeContinue = document.getElementById('btn-escape-continue');

    this.elOverlay = document.getElementById('pointer-overlay');
    this.elToastLayer = document.getElementById('toast-layer');
    this.elBtnForge = document.getElementById('btn-open-forge');
    this.elBtnMute = document.getElementById('btn-toggle-mute');
    this.elBtnSettings = document.getElementById('btn-open-settings');
    this.elSettingsModal = document.getElementById('settings-modal');
    this.elBtnCloseSettings = document.getElementById('btn-close-settings');
    this.elBtnSettingsMute = document.getElementById('btn-settings-mute');
    this.elInputMasterVolume = document.getElementById('input-master-volume');
    this.elLabelMasterVolume = document.getElementById('label-master-volume');
    this.elInputMouseSens = document.getElementById('input-mouse-sens');
    this.elLabelMouseSens = document.getElementById('label-mouse-sens');
    this.elBtnResetSave = document.getElementById('btn-reset-save');
    this.elResetConfirmBox = document.getElementById('settings-reset-confirm');
    this.elBtnResetConfirm = document.getElementById('btn-reset-confirm');
    this.elBtnResetCancel = document.getElementById('btn-reset-cancel');
    this.elProtoButtons = document.querySelectorAll('[data-proto-split]');
  }

  _syncMuteButtons() {
    const label = audio.muted ? '음소거 해제' : '사운드 켜짐';
    for (const btn of [this.elBtnMute, this.elBtnSettingsMute]) {
      if (!btn) continue;
      btn.textContent = label;
      btn.classList.toggle('is-muted', audio.muted);
    }
  }

  _bindEvents() {
    this.elBtnForge?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleDrawer();
    });

    document.getElementById('btn-close-drawer')?.addEventListener('click', () => {
      this.toggleDrawer(false);
    });

    this.elBtnMute?.addEventListener('click', (e) => {
      e.stopPropagation();
      audio.toggleMute();
      this._syncMuteButtons();
    });

    this.elBtnSettings?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleSettings(true);
    });

    this.elBtnCloseSettings?.addEventListener('click', () => {
      this.toggleSettings(false);
    });

    this.elSettingsModal?.addEventListener('click', (e) => {
      if (e.target === this.elSettingsModal) {
        this.toggleSettings(false);
      }
    });

    this.elBtnSettingsMute?.addEventListener('click', () => {
      audio.toggleMute();
      this._syncMuteButtons();
    });

    this.elInputMasterVolume?.addEventListener('input', (e) => {
      const pct = Math.max(0, Math.min(100, Number(e.target.value) || 0));
      audio.setVolume(pct / 100);
      if (this.elLabelMasterVolume) {
        this.elLabelMasterVolume.textContent = `${pct}%`;
      }
    });

    this.elInputMouseSens?.addEventListener('input', (e) => {
      const pct = Math.max(40, Math.min(200, Number(e.target.value) || 100));
      this.mouseSensScale = pct / 100;
      if (this.elLabelMouseSens) {
        this.elLabelMouseSens.textContent = `${pct}%`;
      }
    });

    this.elBtnResetSave?.addEventListener('click', () => {
      if (this.elBtnResetSave) this.elBtnResetSave.style.display = 'none';
      if (this.elResetConfirmBox) this.elResetConfirmBox.style.display = 'flex';
    });

    this.elBtnResetCancel?.addEventListener('click', () => {
      if (this.elResetConfirmBox) this.elResetConfirmBox.style.display = 'none';
      if (this.elBtnResetSave) this.elBtnResetSave.style.display = 'inline-flex';
    });

    this.elBtnResetConfirm?.addEventListener('click', () => {
      this.game.resetStorage();
      audio.playForgeClang();
      this.toggleSettings(false);
    });

    this.elRebuildQuickBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.game.rebuildHearth()) {
        audio.playForgeClang();
        this.renderDrawer();
      } else {
        this.toggleDrawer(true);
        this.activeTab = 'hearth';
        this.renderDrawer();
      }
    });

    this.elOverlay?.addEventListener('click', () => {
      this.overlayDismissed = true;
      this.elOverlay.classList.add('is-hidden');
      this.callbacks.onRequestPointerLock?.();
    });

    this.elProtoButtons.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const val = btn.getAttribute('data-proto-split');
        const level = val === 'auto' ? null : Number(val);
        this.game.setPrototypeSplitOverride(level);
        this._syncProtoActiveButtons();
      });
    });

    this.elBtnEscapeContinue?.addEventListener('click', () => {
      this.escapeModalOpen = false;
      if (this.elEscapeModal) this.elEscapeModal.style.display = 'none';
      this._syncOverlayVisibility();
    });
  }

  isModalOpen() {
    const pending = this.game.state.pendingRelicChoices?.length || 0;
    return pending > 0 || this.escapeModalOpen || this.settingsModalOpen;
  }

  toggleSettings(forceState) {
    this.settingsModalOpen = typeof forceState === 'boolean' ? forceState : !this.settingsModalOpen;
    if (this.elResetConfirmBox) this.elResetConfirmBox.style.display = 'none';
    if (this.elBtnResetSave) this.elBtnResetSave.style.display = 'inline-flex';

    if (this.settingsModalOpen) {
      if (this.drawerOpen) {
        this.toggleDrawer(false);
      }
      if (document.pointerLockElement) {
        document.exitPointerLock();
      }
      this._syncMuteButtons();
      if (this.elSettingsModal) this.elSettingsModal.style.display = 'flex';
    } else if (this.elSettingsModal) {
      this.elSettingsModal.style.display = 'none';
    }
    this._syncOverlayVisibility();
  }

  _syncOverlayVisibility() {
    if (this.elOverlay) {
      this.elOverlay.classList.toggle(
        'is-hidden',
        this.pointerLocked || this.drawerOpen || this.overlayDismissed || this.isModalOpen()
      );
    }
  }

  _syncProtoActiveButtons() {
    const cur = this.game.state.prototypeSplitOverride;
    this.elProtoButtons.forEach((btn) => {
      const val = btn.getAttribute('data-proto-split');
      const matched = (val === 'auto' && cur === null) || (val !== 'auto' && Number(val) === cur);
      btn.classList.toggle('is-active', matched);
    });
  }

  setPointerLocked(locked) {
    this.pointerLocked = Boolean(locked);
    this._syncOverlayVisibility();
  }

  toggleDrawer(forceState) {
    this.drawerOpen = typeof forceState === 'boolean' ? forceState : !this.drawerOpen;
    this.elDrawer?.classList.toggle('is-open', this.drawerOpen);
    if (this.drawerOpen) {
      if (document.pointerLockElement) {
        document.exitPointerLock();
      }
      this.renderDrawer();
    }
    this._syncOverlayVisibility();
  }

  renderRelicModal() {
    const choices = this.game.state.pendingRelicChoices || [];
    this._lastPendingRelicKey = choices.join(',');
    if (!this.elRelicModal || !this.elRelicChoices) return;

    if (choices.length === 0) {
      this.elRelicModal.style.display = 'none';
      this._syncOverlayVisibility();
      return;
    }

    if (document.pointerLockElement) {
      document.exitPointerLock();
    }

    this.elRelicChoices.innerHTML = '';
    for (const relicId of choices) {
      const def = RELICS.find((r) => r.id === relicId);
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'relic-choice-card';
      card.innerHTML = `
        <span class="rebuild-badge">${def?.tag || '유물'}</span>
        <span class="relic-choice-name">${def?.name || relicId}</span>
        <span class="relic-choice-desc">${def?.desc || ''}</span>
      `;
      card.addEventListener('click', () => {
        if (this.game.chooseRelic(relicId)) {
          audio.playForgeClang();
          this.renderRelicModal();
          this.renderDrawer();
        }
      });
      this.elRelicChoices.appendChild(card);
    }

    this.elRelicModal.style.display = 'flex';
    this._syncOverlayVisibility();
  }

  showEscapeModal(elapsedSec = this.game.state.elapsedSec) {
    this.escapeModalOpen = true;
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }
    const totalSec = Math.max(0, Math.floor(elapsedSec || 0));
    const mins = Math.floor(totalSec / 60);
    const secs = String(totalSec % 60).padStart(2, '0');
    const st = this.game.state.stats || {};
    if (this.elEscapeStats) {
      this.elEscapeStats.innerHTML = `
        소요 시간 <strong>${mins}분 ${secs}초</strong> · 열원 <strong>STAGE ${this.game.state.hearth.stage}</strong><br />
        누적 땔감 <strong>${Math.floor(st.totalFirewoodEarned || 0).toLocaleString()}</strong> · 제련 강철 <strong>${st.totalSteelSmelted || 0}</strong> · 보유 유물 <strong>${this.game.state.relics.length}종</strong>
      `;
    }
    if (this.elEscapeModal) {
      this.elEscapeModal.style.display = 'flex';
    }
    this._syncOverlayVisibility();
  }

  showCrosshairFeedback(text, durationMs = 1400) {
    if (!this.elCrosshairFeedback) return;
    if (this._feedbackTimeout) {
      clearTimeout(this._feedbackTimeout);
    }
    this.elCrosshairFeedback.textContent = text;
    this.elCrosshairFeedback.classList.add('is-visible');
    this._feedbackTimeout = setTimeout(() => {
      this.elCrosshairFeedback?.classList.remove('is-visible');
    }, durationMs);
  }

  spawnBanner(text, isGold = false, durationMs = 1350) {
    if (!this.elToastLayer) return;
    const item = document.createElement('div');
    item.className = `floating-banner${isGold ? ' is-gold' : ''}`;
    item.style.animationDuration = `${durationMs}ms`;
    item.textContent = text;
    this.elToastLayer.appendChild(item);
    setTimeout(() => {
      item.remove();
    }, durationMs);
  }

  handleGameEvent(ev) {
    if (ev.type === 'axe_bounce') {
      this.showCrosshairFeedback(ev.message || '[E]로 들어 모탕으로 옮기세요');
    } else if (ev.type === 'axe_hit') {
      if (ev.isGlance) {
        this.showCrosshairFeedback('결에 맞춰 찍으세요 (위력 -35%)');
      }
    } else if (ev.type === 'round_split') {
      if (ev.isCrit) {
        const resinTxt = ev.resinDrop > 0 ? ` · 황금 송진 +${ev.resinDrop}` : '';
        this.spawnBanner(`CRITICAL SPLIT! (${ev.pieceCount}조각${resinTxt})`, true);
      }
    } else if (ev.type === 'prop_collected') {
      if (ev.propType === 'stone') {
        this.spawnBanner(`화강암 돌 수집 (${this.game.state.hearth.yardStonesCollected}/3)`, false);
      } else if (ev.propType === 'scrap') {
        this.spawnBanner(`고철 +${ev.amount} 채굴`, false);
      } else if (ev.propType === 'crate_bonus') {
        this.spawnBanner(`보급 보너스 · 황금 송진 +${ev.amount} / 강철 +10`, true);
      }
      if (this.drawerOpen) this.renderDrawer();
    } else if (ev.type === 'steel_smelted') {
      this.spawnBanner(`강철 주괴 +${ev.count} 제련 완료!`, true);
      if (this.drawerOpen) this.renderDrawer();
    } else if (ev.type === 'crate_opened') {
      this.spawnBanner('생존 보급상자 개봉! 유물 1종 선택', true);
      this.renderRelicModal();
    } else if (ev.type === 'relic_chosen') {
      const def = RELICS.find((r) => r.id === ev.relicId);
      this.spawnBanner(`유물 획득 · ${def ? def.name : ev.relicId}`, true);
      this.renderRelicModal();
      if (this.drawerOpen) this.renderDrawer();
    } else if (ev.type === 'canister_exploded') {
      this.spawnBanner('매몰 가스통 대폭발! 반경 6m 눈벽 붕괴', true);
    } else if (ev.type === 'hearth_rebuilt') {
      this.spawnBanner(`STAGE ${ev.stage} · ${ev.name} 개축 완료!`, true);
      if (this.drawerOpen) this.renderDrawer();
    } else if (ev.type === 'zone_unlocked') {
      this.spawnBanner(`ZONE ${ev.zone} 해금!`, true);
    } else if (ev.type === 'heat_wave_triggered') {
      this.spawnBanner('HEAT WAVE! 폭염 충격파 방출', true);
    } else if (ev.type === 'beacon_placed') {
      this.spawnBanner('간이 화톳불 비콘 설치 완료', false);
    } else if (ev.type === 'upgrade_bought') {
      this._syncProtoActiveButtons();
      if (this.drawerOpen) this.renderDrawer();
    } else if (ev.type === 'game_escaped') {
      this.spawnBanner('설산 관문 돌파! 혹한 탈출 성공!', true);
      this.showEscapeModal(ev.elapsedSec);
    } else if (ev.type === 'game_reset') {
      this.escapeModalOpen = false;
      this.settingsModalOpen = false;
      if (this.elEscapeModal) this.elEscapeModal.style.display = 'none';
      if (this.elSettingsModal) this.elSettingsModal.style.display = 'none';
      if (this.drawerOpen) this.toggleDrawer(false);
      this._lastRelicKey = null;
      this._lastPendingRelicKey = null;
      this._stagnationNotifiedKey = null;
      this.elCrosshairFeedback?.classList.remove('is-visible');
      this._syncProtoActiveButtons();
      this.renderRelicModal();
      this.renderDrawer();
      this.update();
      this.spawnBanner('진행 데이터가 초기화되었습니다.', true);
    }
  }

  renderDrawer() {
    if (!this.elTabList || !this.elUpgradeList) return;
    const state = this.game.state;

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

    const rebuildCheck = this.game.canRebuildHearth();
    if (this.elRebuildCard) {
      if (rebuildCheck.def && (this.activeTab === 'hearth' || rebuildCheck.can)) {
        const def = rebuildCheck.def;
        const costParts = Object.entries(def.costs).map(
          ([k, amt]) => `${CURRENCY_LABELS[k]} ${Math.floor(state.resources[k] || 0)}/${amt}`
        );
        if (def.requiresStones) {
          costParts.unshift(`앞마당 돌 ${state.hearth.yardStonesCollected}/${def.requiresStones}`);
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

    if (this.elSmeltCard) {
      if (state.hearth.stage >= 4) {
        const smeltCheck = this.game.canSmeltSteel(1);
        const haveScrap = Math.floor(state.resources.scrap || 0);
        const haveFuel = Math.floor(state.hearth.currentFuel || 0);
        this.elSmeltCard.style.display = 'block';
        this.elSmeltCard.innerHTML = `
          <div class="smelt-card-header">
            <strong>강철 주괴 제련 (모루 / 용광로)</strong>
            <span class="rebuild-badge">${smeltCheck.maxCount > 0 ? `최대 ${smeltCheck.maxCount}개 가능` : '재료 부족'}</span>
          </div>
          <div class="smelt-recipe-text">
            비용: 고철 ${haveScrap}/${smeltCheck.recipe.scrapCost} · 열원 연료 ${haveFuel}/${smeltCheck.recipe.fuelCost} → 강철 주괴 +1
          </div>
          <div class="smelt-actions">
            <button type="button" id="btn-smelt-one" class="smelt-btn" ${smeltCheck.can ? '' : 'disabled'}>강철 1개 제련</button>
            <button type="button" id="btn-smelt-max" class="smelt-btn secondary" ${smeltCheck.maxCount > 0 ? '' : 'disabled'}>최대 제련 (${smeltCheck.maxCount})</button>
          </div>
        `;
        document.getElementById('btn-smelt-one')?.addEventListener('click', () => {
          if (this.game.smeltSteel(1) > 0) {
            audio.playForgeClang();
            this.renderDrawer();
          }
        });
        document.getElementById('btn-smelt-max')?.addEventListener('click', () => {
          const checkNow = this.game.canSmeltSteel(1);
          if (checkNow.maxCount > 0 && this.game.smeltSteel(checkNow.maxCount) > 0) {
            audio.playForgeClang();
            this.renderDrawer();
          }
        });
      } else {
        this.elSmeltCard.style.display = 'none';
      }
    }

    if (this.elDrawerRelicStrip) {
      const owned = state.relics || [];
      if (owned.length > 0) {
        this.elDrawerRelicStrip.style.display = 'block';
        const chips = owned.map((id) => {
          const def = RELICS.find((r) => r.id === id);
          return `<span class="drawer-relic-chip" title="${def?.desc || ''}">${def?.name || id}</span>`;
        });
        this.elDrawerRelicStrip.innerHTML = `
          <div class="drawer-relic-title">보유 패시브 유물 (${owned.length}/${RELICS.length})</div>
          <div class="drawer-relic-chips">${chips.join('')}</div>
        `;
      } else {
        this.elDrawerRelicStrip.style.display = 'none';
      }
    }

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
    const p = state.player;
    const zoneSpec = BALANCE.zones[Math.max(0, Math.min(3, state.world.unlockedZone - 1))];

    // 1. 좌상단 해빙 진행률 & 자원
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

    if (this.elFirewood) this.elFirewood.textContent = Math.floor(state.resources.firewood).toLocaleString();
    if (this.elScrapSteel) {
      const scrap = Math.floor(state.resources.scrap).toLocaleString();
      const steel = Math.floor(state.resources.steel).toLocaleString();
      this.elScrapSteel.textContent = state.hearth.stage >= 4 || state.resources.steel > 0
        ? `${scrap} / ${steel}`
        : `${scrap}`;
    }
    if (this.elResin) this.elResin.textContent = Math.floor(state.resources.resin).toLocaleString();

    // 2. 중앙 크로스헤어 & 컨텍스트 프롬프트 + 깊은 눈벽 차단 힌트
    const target = p.targetInfo;
    if (this.elCrosshairDot && this.elCrosshairPrompt) {
      if (target && target.prompt) {
        this.elCrosshairDot.classList.add('is-target');
        this.elCrosshairDot.classList.toggle('is-crit', Boolean(target.critReady));
        this.elCrosshairPrompt.textContent = target.prompt;
        this.elCrosshairPrompt.classList.add('is-visible');
        this.elCrosshairPrompt.classList.toggle('is-crit', Boolean(target.critReady));
      } else {
        this.elCrosshairDot.classList.remove('is-target', 'is-crit');
        this.elCrosshairPrompt.textContent = '';
        this.elCrosshairPrompt.classList.remove('is-visible', 'is-crit');
      }
    }

    if (this.elSnowWallHint) {
      this.elSnowWallHint.classList.toggle('is-visible', p.snowBlockedTimer > 0);
    }

    // 3. 우하단 손/배낭 적재 상태 + 보유 유물 HUD 스트립
    const ownedRelics = state.relics || [];
    const relicKey = ownedRelics.join(',');
    if (this.elHudRelicStrip && relicKey !== this._lastRelicKey) {
      this._lastRelicKey = relicKey;
      this.elHudRelicStrip.innerHTML = ownedRelics
        .map((id) => {
          const def = RELICS.find((r) => r.id === id);
          return `<span class="hud-relic-pill" title="${def?.desc || ''}">${def?.name || id}</span>`;
        })
        .join('');
    }

    const pendingKey = (state.pendingRelicChoices || []).join(',');
    if (pendingKey !== this._lastPendingRelicKey) {
      this.renderRelicModal();
    }

    if (this.elCarryStatus) {
      const trunkCap = getMaxCarryTrunks(state.upgrades.haul_capacity, state.relics);
      const woodCap = getMaxCarryFirewood(state.upgrades.haul_capacity, state.relics);
      const roundCnt = p.carryRounds?.length || 0;
      const hasCarry = p.carryTrunks.length > 0 || roundCnt > 0 || p.carryFirewood.length > 0;
      this.elCarryStatus.textContent = roundCnt > 0
        ? `원목 ${p.carryTrunks.length}/${trunkCap} · 토막 ${roundCnt}/1 · 땔감 ${p.carryFirewood.length}/${woodCap}`
        : `원목 ${p.carryTrunks.length}/${trunkCap} · 땔감 ${p.carryFirewood.length}/${woodCap}`;
      this.elCarryStatus.classList.toggle('has-items', hasCarry);
    }

    // 4. 하단 중앙 열원 상태 & 폭염/반경 정체 화면 가장자리 안내
    const stage = state.hearth.stage;
    const stageSpec = getHearthStageSpec(stage);
    const isWave = state.hearth.heatWaveTimer > 0;
    const pTotal = getTotalHeatPower(stage, state.upgrades.heat_output, state.hearth.currentFuel, state.relics);
    const rTotal = getTotalHeatRadius(
      stage,
      state.upgrades.heat_radius,
      isWave,
      state.hearth.currentFuel,
      state.hearth.stokePulseTimer
    );

    const heatWaveReady = stage >= 2 && state.hearth.overdriveGauge >= 100 && !isWave;
    const radiusCleared =
      (state.hearth.radiusClearedRatio || 0) >= BALANCE.hearth.stagnationClearedThreshold && !isWave;

    if (this.elHeatVignette) {
      this.elHeatVignette.classList.toggle('is-ready', heatWaveReady || isWave);
      this.elHeatVignette.classList.remove('is-stagnant');
    }
    if (this.elActionCallout) {
      if (heatWaveReady) {
        this.elActionCallout.textContent = '[Q] 폭염 파동 준비 완료! — 눈벽을 향해 발사하세요';
        this.elActionCallout.classList.add('is-visible', 'is-wave');
      } else {
        this.elActionCallout.classList.remove('is-visible', 'is-wave');
      }
    }

    if (radiusCleared && !heatWaveReady && !isWave) {
      const stagKey = `${stage}:${state.upgrades.heat_radius}:${state.hearth.yardStonesCollected >= 3 ? 1 : 0}`;
      if (this._stagnationNotifiedKey !== stagKey) {
        this._stagnationNotifiedKey = stagKey;
        const msg = stage === 1 && state.hearth.yardStonesCollected < 3
          ? `[TAB] 복사열 반사판 강화 · 앞마당 돌(${state.hearth.yardStonesCollected}/3)로 화덕 개축`
          : '[TAB] 복사열 반사판 / 화덕 개축으로 해빙 반경 확장';
        this.spawnBanner(msg, false, 4000);
      }
    }

    if (this.elBtnForge) {
      const canRebuild = this.game.canRebuildHearth().can;
      this.elBtnForge.classList.toggle('has-notify-dot', (radiusCleared || canRebuild) && !this.drawerOpen);
    }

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
        this.elWaveHint.textContent = `돌 화덕 개축 필요: 장작 ${Math.floor(state.resources.firewood)}/60 · 앞마당 돌 ${state.hearth.yardStonesCollected}/3`;
      } else if (stage >= 5 && !state.world.escaped && state.world.gateIceRatio <= 0.12) {
        this.elWaveHint.textContent = '북쪽 설산 관문 해빙 완료! 관문 너머(북쪽)로 도보 탈출하세요!';
      } else if (isWave) {
        this.elWaveHint.textContent = `폭염 파동 가동 중 (${state.hearth.heatWaveTimer.toFixed(1)}s)`;
      } else if (state.hearth.overdriveGauge >= 100) {
        this.elWaveHint.textContent = '[Q] 키를 눌러 바라보는 방향으로 폭염 파동 발사!';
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
