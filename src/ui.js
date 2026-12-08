/**
 * SNOWBOUND HEARTH v2 — First-Person Boxless HUD, Crosshair Prompts & 3-Tab Forge Drawer
 * Reference: docs/03_ART_VISUAL_AND_AUDIO_SPEC.md
 */

import { WORLD } from './config.js?v=26';
import {
  BALANCE,
  getAxePower,
  getSplitPieces,
  getMaxCarryTrunks,
  isManualSplitForced,
  getMaxCarryFirewood,
  getWalkSpeed,
  getChargeSpec,
  getHearthStageSpec,
  getTotalHeatPower,
  getTotalHeatRadius,
  getOverdriveGainPerPiece,
  getBeaconRadius,
  getAutoWedgePeriod,
  getBellowsMeltMultiplier,
  getHearthHeat,
  getHeatLevelName,
  getSmolderingLogs,
} from './data/balance.js?v=26';
import {
  UPGRADE_TABS,
  UPGRADES,
  CURRENCY_LABELS,
  RELICS,
  getUpgradeCost,
} from './data/upgrades.js?v=26';
import { audio } from './audio.js?v=26';

// 특수 아이템 아이콘 (viewBox 20x20)
const RARE_ITEM_ICONS = {
  birch_bark: 'M4 3c4 2 8 2 12 0v14c-4-2-8-2-12 0V3zm3 4v1.4h4V7H7zm3 4v1.4h4V11h-4z',
  dry_tinder: 'M3 15L15 3l2 1.6L5 17l-2-2zm1-9l1.8-1.6L16 15l-1.6 1.8L4 6zm5-4h2v16H9V2z',
  charred_core: 'M10 1l6 5 1 8-7 5-7-5 1-8 6-5zm1 4l-4 6h3l-1 4 4-6h-3l1-4z',
  ironwood_core: 'M10 1l8 5v8l-8 5-8-5V6l8-5zm0 4L6 7.5v5L10 15l4-2.5v-5L10 5z',
};
const rareItemIcon = (id) =>
  `<svg viewBox="0 0 20 20" width="18" height="18" fill="${BALANCE.rareItems[id].color}" fill-rule="evenodd" aria-hidden="true"><path d="${RARE_ITEM_ICONS[id]}"/></svg>`;

const UPGRADE_ICONS = Object.freeze({
  axe: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4l6 6-4 4-6-6 4-4z"/><path d="M10 10L4 20"/><path d="M14 4l2-2"/></svg>',
  split: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6L5.6 18.4"/></svg>',
  haul: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="7" width="16" height="12" rx="2"/><path d="M8 7V5a4 4 0 0 1 8 0v2"/><path d="M4 12h16"/></svg>',
  boot: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4v10l-2 3v3h14v-3l-5-2V4H7z"/></svg>',
  crit: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>',
  flame: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2c2 4 6 6 6 11a6 6 0 1 1-12 0c0-3 2-5 3-7 0 2 2 3 2 3s-1-4 1-7z"/></svg>',
  radius: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9" stroke-dasharray="3 2"/><circle cx="12" cy="12" r="4"/><path d="M12 12l6-4"/></svg>',
  wave: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/></svg>',
  beacon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 20h12M8 20l1-7h6l1 7M12 3v4M5 8l2 2M19 8l-2 2"/></svg>',
  tree: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 3l6 7h-3l4 6H5l4-6H6l6-7z"/><path d="M12 16v5"/></svg>',
  wedge: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 3l5 10H7L12 3z"/><path d="M4 20h16M12 13v7"/></svg>',
  cart: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="4" y="6" width="16" height="9" rx="1"/><circle cx="8" cy="18" r="2"/><circle cx="16" cy="18" r="2"/></svg>',
  dozer: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3" y="7" width="12" height="9" rx="1"/><path d="M15 11h4l2 5h-6"/><circle cx="7" cy="18" r="2"/><circle cx="13" cy="18" r="2"/></svg>',
});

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
    this._lastBoughtUpgradeId = null;

    this._cacheElements();
    this._restorePreferences();
    this._bindEvents();
    this.renderDrawer();
    this.renderRelicModal();
    this.update();
  }

  _cacheElements() {
    this.elSnowArea = document.getElementById('hud-snow-area');
    this.elThawPct = document.getElementById('hud-thaw-pct');
    this.elZoneLabel = document.getElementById('hud-zone-label');
    this.elThawFill = document.getElementById('hud-thaw-fill');

    this.elFirewood = document.getElementById('res-firewood');
    this.elScrapSteel = document.getElementById('res-scrap-steel');
    this.elResin = document.getElementById('res-resin');

    this.elCrosshairDot = document.getElementById('crosshair-dot');
    this.elCrosshairPrompt = document.getElementById('crosshair-prompt');
    this.elCrosshairFeedback = document.getElementById('crosshair-feedback');
    this.elChargeGauge = document.getElementById('charge-gauge');
    this.elStrikeResult = document.getElementById('strike-result');
    this.elSnowWallHint = document.getElementById('snow-wall-hint');
    this.elHeatVignette = document.getElementById('screen-heat-vignette');
    this.elActionCallout = document.getElementById('hearth-action-callout');

    this.elCarryStatus = document.getElementById('hud-carry-status');
    this.elHearthTitle = document.getElementById('hearth-stage-title');
    this.elHearthStats = document.getElementById('hearth-live-stats');
    this.elFlameGauge = document.getElementById('flame-gauge');
    this.elFlameLevel = document.getElementById('fg-level-path');
    this.elFlameTarget = document.getElementById('fg-target');
    this.elFlameTargetMark = document.getElementById('fg-target-mark');
    this.elHeatLevel = document.getElementById('hearth-heat-level');
    this.elHeatPct = document.getElementById('hearth-heat-pct');
    this.elSnowLeft = document.getElementById('hearth-snow-left');
    this.elWaveBadge = document.getElementById('hearth-wave-badge');
    this._gaugeHeat = 0;
    this._gaugeTarget = 0;
    this._gaugeAt = 0;
    this.elWaveFill = document.getElementById('hearth-wave-fill');
    this.elWaveHint = document.getElementById('hearth-wave-hint');

    this.elForgeModal = document.getElementById('forge-modal');
    this.elDrawer = document.getElementById('forge-drawer');
    this.elForgeResBar = document.getElementById('forge-res-bar');
    this.elTabList = document.getElementById('drawer-tabs');
    this.elRebuildCard = document.getElementById('drawer-rebuild-card');
    this.elSmeltCard = document.getElementById('drawer-smelt-card');
    this.elDrawerRareStrip = document.getElementById('drawer-rare-strip');
    this.elRareItems = document.getElementById('hud-rare-items');
    this.elDrawerRelicStrip = document.getElementById('drawer-relic-strip');
    this.elUpgradeList = document.getElementById('drawer-upgrade-list');

    this.elRelicModal = document.getElementById('relic-modal');
    this.elRelicChoices = document.getElementById('relic-choices');
    this.elEscapeModal = document.getElementById('escape-modal');
    this.elEscapeStats = document.getElementById('escape-stats');
    this.elBtnEscapeContinue = document.getElementById('btn-escape-continue');

    this.elOverlay = document.getElementById('pointer-overlay');
    this.elToastLayer = document.getElementById('toast-layer');
    this.elSettingsModal = document.getElementById('settings-modal');
    this.elBtnCloseSettings = document.getElementById('btn-close-settings');
    this.elBtnSettingsMute = document.getElementById('btn-settings-mute');
    this.elInputMasterVolume = document.getElementById('input-master-volume');
    this.elLabelMasterVolume = document.getElementById('label-master-volume');
    this.elInputMouseSens = document.getElementById('input-mouse-sens');
    this.elLabelMouseSens = document.getElementById('label-mouse-sens');
    this.elInputShakeStrength = document.getElementById('input-shake-strength');
    this.elLabelShakeStrength = document.getElementById('label-shake-strength');
    this.elBtnResetSave = document.getElementById('btn-reset-save');
    this.elResetConfirmBox = document.getElementById('settings-reset-confirm');
    this.elBtnResetConfirm = document.getElementById('btn-reset-confirm');
    this.elBtnResetCancel = document.getElementById('btn-reset-cancel');
  }

  _syncMuteButtons() {
    const label = audio.muted ? '음소거 해제' : '사운드 켜짐';
    if (this.elBtnSettingsMute) {
      this.elBtnSettingsMute.textContent = label;
      this.elBtnSettingsMute.classList.toggle('is-muted', audio.muted);
    }
  }

  _bindEvents() {
    document.getElementById('btn-close-drawer')?.addEventListener('click', () => {
      this.toggleDrawer(false);
      this.callbacks.onRequestPointerLock?.();
    });

    this.elForgeModal?.addEventListener('click', (e) => {
      if (e.target === this.elForgeModal) {
        this.toggleDrawer(false);
        this.callbacks.onRequestPointerLock?.();
      }
    });

    this.elBtnCloseSettings?.addEventListener('click', () => {
      this.toggleSettings(false);
      this.callbacks.onRequestPointerLock?.();
    });

    this.elSettingsModal?.addEventListener('click', (e) => {
      if (e.target === this.elSettingsModal) {
        this.toggleSettings(false);
        this.callbacks.onRequestPointerLock?.();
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

    this.elInputShakeStrength?.addEventListener('input', (e) => {
      const pct = Math.max(0, Math.min(100, Number(e.target.value) ?? 100));
      try {
        localStorage.setItem('snowbound_shake_strength', String(pct));
      } catch {
        // ignore
      }
      if (this.elLabelShakeStrength) {
        this.elLabelShakeStrength.textContent = `${pct}%`;
      }
      this.callbacks.onShakeStrengthChange?.(pct / 100);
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

    this.elOverlay?.addEventListener('click', () => {
      this.overlayDismissed = true;
      this.elOverlay.classList.add('is-hidden');
      this.callbacks.onRequestPointerLock?.();
    });

    this.elBtnEscapeContinue?.addEventListener('click', () => {
      this.escapeModalOpen = false;
      if (this.elEscapeModal) this.elEscapeModal.style.display = 'none';
      this._syncOverlayVisibility();
    });
  }

  _restorePreferences() {
    try {
      const savedShake = localStorage.getItem('snowbound_shake_strength');
      if (savedShake !== null) {
        const pct = Math.max(0, Math.min(100, Number(savedShake) ?? 100));
        if (this.elInputShakeStrength) this.elInputShakeStrength.value = String(pct);
        if (this.elLabelShakeStrength) this.elLabelShakeStrength.textContent = `${pct}%`;
        this.callbacks.onShakeStrengthChange?.(pct / 100);
      }
    } catch {
      // ignore
    }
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

  setPointerLocked(locked) {
    this.pointerLocked = Boolean(locked);
    this._syncOverlayVisibility();
  }

  toggleDrawer(forceState) {
    this.drawerOpen = typeof forceState === 'boolean' ? forceState : !this.drawerOpen;
    if (this.elForgeModal) {
      this.elForgeModal.style.display = this.drawerOpen ? 'flex' : 'none';
    }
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

  /** 모탕 강타 판정 + Perfect 콤보 팝업 (상단 중앙) */
  showStrikeResult(ev) {
    if (!this.elStrikeResult || ev.strikeGrade === 'light') return;
    const title = { early: '얕게 박혔다', good: 'GOOD', perfect: 'PERFECT', over: '힘이 빠졌다' }[ev.strikeGrade];
    const details = [];
    details.push(ev.type === 'round_split' ? `${ev.pieceCount}조각` : '금이 갔다 · 한 번 더');
    if (ev.combo > 1) details.push(`화력 ×${ev.comboMult.toFixed(1)}`);
    if (ev.resinDrop > 0) details.push(`황금 송진 +${ev.resinDrop}`);
    if (ev.isCharcoal) details.push('숯불 1.5x');
    const el = this.elStrikeResult;
    el.className = `strike-result is-${ev.strikeGrade}`;
    el.innerHTML = `<strong>${title}${ev.combo > 1 ? `<em>${ev.combo} COMBO</em>` : ''}</strong><span>${details.join(' · ')}</span>`;
    void el.offsetWidth; // 연속 강타에서도 팝업 애니메이션을 처음부터 재생
    el.classList.add('is-playing');
  }

  _syncChargeGauge() {
    if (!this.elChargeGauge) return;
    const { active, charge } = this.game.state.blockWork;
    const spec = getChargeSpec(this.game.state.upgrades.charge_mastery);
    const isCharging = Boolean(active && charge);
    // 뗀 뒤에는 멈춘 위치를 잠깐 보여 주고 사라짐 (CSS transition)
    this.elChargeGauge.classList.toggle('is-visible', isCharging);
    if (!isCharging) return;
    const diff = Math.abs(charge.p - spec.center);
    const zone = charge.p >= 1 ? 'over' : diff <= spec.perfectHalf ? 'perfect' : diff <= spec.goodHalf ? 'good' : 'early';
    this.elChargeGauge.dataset.zone = zone;
    const style = this.elChargeGauge.style;
    style.setProperty('--p', charge.p);
    style.setProperty('--min', BALANCE.chop.blockWork.charge.minReleaseProgress);
    style.setProperty('--c', spec.center);
    style.setProperty('--perfect', spec.perfectHalf);
    style.setProperty('--good', spec.goodHalf);
  }

  handleGameEvent(ev) {
    if (ev.type === 'axe_bounce') {
      this.showCrosshairFeedback(ev.message || '[E]로 들어 모탕으로 옮기세요');
    } else if (ev.type === 'block_charge_abort') {
      this.showCrosshairFeedback('길게 눌러 힘을 모으세요', 1100);
    } else if (ev.strikeGrade) {
      this.showStrikeResult(ev);
    } else if (ev.type === 'stump_cleared') {
      const msg = ev.dropType === 'resin'
        ? `그루터기 제거! 황금 송진 +${ev.amount}`
        : `그루터기 제거! 잔가지 땔감 +${ev.amount}`;
      this.spawnBanner(msg, ev.dropType === 'resin');
    } else if (ev.type === 'round_split') {
      if (ev.resinDrop > 0) this.spawnBanner(`황금 송진 +${ev.resinDrop}`, true);
    } else if (ev.type === 'prop_collected') {
      if (ev.propType === 'stone') {
        this.spawnBanner(`화강암 돌 수집 (${this.game.state.hearth.yardStonesCollected}/3)`, false);
      } else if (ev.propType === 'scrap') {
        this.spawnBanner(`고철 +${ev.amount} 채굴`, false);
      } else if (ev.propType === 'crate_bonus') {
        this.spawnBanner(`보급 보너스 · 황금 송진 +${ev.amount} / 강철 +10`, true);
      }
      if (this.drawerOpen) this.renderDrawer();
    } else if (ev.type === 'rare_collected') {
      this.spawnBanner(`${BALANCE.rareItems[ev.itemId].name} +${ev.amount}`, true);
      if (this.drawerOpen) this.renderDrawer();
    } else if (ev.type === 'kindling_used') {
      this.spawnBanner(ev.itemId === 'birch_bark' ? '자작나무 껍질 점화! 불길이 확 치솟습니다' : '마른 불쏘시개 투입! 연료가 천천히 탑니다', true);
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
    } else if (ev.type === 'bellows_pumped') {
      // 펌핑한 순간 불꽃 게이지가 아래를 딛고 쑥 늘어남
      this.elFlameGauge?.animate(
        [{ transform: 'none', filter: 'brightness(1)' }, { transform: `scaleY(${1.04 + 0.012 * ev.pumpCount})`, filter: 'brightness(1.35)' }, { transform: 'none', filter: 'brightness(1)' }],
        { duration: 260, easing: 'ease-out' }
      );
    } else if (ev.type === 'resin_pop') {
      if (ev.waveGain > 0) {
        this.elWaveFill?.animate([{ stroke: '#fff6d0', strokeWidth: '10px' }, { strokeWidth: '6.5px' }], { duration: 340, easing: 'ease-out' });
      }
    } else if (ev.type === 'bellows_overburn_start') {
      this.spawnBanner(`백열 연소! ${ev.duration}초간 해빙 속도 ${ev.meltMult.toFixed(1)}배`, true, 3600);
    } else if (ev.type === 'bellows_blocked') {
      this.showCrosshairFeedback('장작을 넣거나 연료 20% 이상일 때 사용 가능');
    } else if (ev.type === 'heat_wave_triggered') {
      this.spawnBanner('HEAT WAVE! 폭염 충격파 방출', true);
    } else if (ev.type === 'beacon_placed') {
      this.spawnBanner('간이 화톳불 비콘 설치 완료', false);
    } else if (ev.type === 'open_forge_modal') {
      this.toggleDrawer(true);
    } else if (ev.type === 'upgrade_bought') {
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
      this._lastBoughtUpgradeId = null;
      this.elCrosshairFeedback?.classList.remove('is-visible');
      this.renderRelicModal();
      this.renderDrawer();
      this.update();
      this.spawnBanner('진행 데이터가 초기화되었습니다.', true);
    }
  }

  _getUpgradeDeltaLabel(def, curLv, isMax, state) {
    const stage = state.hearth.stage;
    const fuel = state.hearth.currentFuel;
    const relics = state.relics;
    const steelTier = stage >= 4 ? 1 : 0;
    const nextLv = isMax ? curLv : curLv + 1;

    switch (def.id) {
      case 'axe_power': {
        const curV = getAxePower(curLv, steelTier, relics);
        if (isMax) return `절단 위력 ${curV.toFixed(1)} (MAX)`;
        return `절단 위력 ${curV.toFixed(1)} → ${getAxePower(nextLv, steelTier, relics).toFixed(1)}`;
      }
      case 'split_tier': {
        const curP = getSplitPieces(curLv);
        if (isMax) return `분할 조각 ${curP}개 (MAX)`;
        const nextP = getSplitPieces(nextLv);
        const shape = nextP === 4 ? '(십자)' : (nextP === 8 ? '(피자)' : '');
        return `분할 조각 ${curP}개 → ${nextP}개${shape}`;
      }
      case 'haul_capacity': {
        const curW = getMaxCarryFirewood(curLv, relics);
        if (isMax) return `운반 한도 ${curW}개 (MAX)`;
        const nextW = getMaxCarryFirewood(nextLv, relics);
        const curT = getMaxCarryTrunks(curLv, relics);
        const nextT = getMaxCarryTrunks(nextLv, relics);
        return nextT > curT
          ? `운반 ${curW}→${nextW}개 · 원목 ${curT}→${nextT}`
          : `운반 한도 ${curW} → ${nextW}개`;
      }
      case 'boot_speed': {
        const curS = getWalkSpeed(curLv, relics);
        if (isMax) return `이동 속도 ${curS.toFixed(1)} m/s (MAX)`;
        return `이동 속도 ${curS.toFixed(1)} → ${getWalkSpeed(nextLv, relics).toFixed(1)} m/s`;
      }
      case 'charge_mastery': {
        const cur = getChargeSpec(curLv);
        const pct = (s) => `±${(s.perfectHalf * 100).toFixed(1)}%`;
        if (isMax) return `Perfect ${pct(cur)} · 가속 ${cur.k.toFixed(2)} (MAX)`;
        const next = getChargeSpec(nextLv);
        return `Perfect ${pct(cur)}→${pct(next)} · 가속 ${cur.k.toFixed(2)}→${next.k.toFixed(2)}`;
      }
      case 'heat_output': {
        const curP = getTotalHeatPower(stage, curLv, fuel, relics);
        if (isMax) return `열출력 ${curP.toFixed(1)} (MAX)`;
        return `열출력 ${curP.toFixed(1)} → ${getTotalHeatPower(stage, nextLv, fuel, relics).toFixed(1)}`;
      }
      case 'heat_radius': {
        const curR = getTotalHeatRadius(stage, curLv, false, fuel, 0);
        if (isMax) return `해빙 반경 ${curR.toFixed(1)}m (MAX)`;
        return `해빙 반경 ${curR.toFixed(1)}m → ${getTotalHeatRadius(stage, nextLv, false, fuel, 0).toFixed(1)}m`;
      }
      case 'overdrive_charge': {
        const curG = getOverdriveGainPerPiece(false, curLv, relics);
        if (isMax) return `폭염 충전 ${curG.toFixed(1)}% (MAX)`;
        return `폭염 충전 ${curG.toFixed(1)}% → ${getOverdriveGainPerPiece(false, nextLv, relics).toFixed(1)}%`;
      }
      case 'beacon_cap': {
        const curR = getBeaconRadius(curLv);
        if (isMax) return `비콘 ${1 + curLv}개 · ${curR.toFixed(1)}m (MAX)`;
        return `비콘 ${1 + curLv}→${1 + nextLv}개 · ${curR.toFixed(1)}→${getBeaconRadius(nextLv).toFixed(1)}m`;
      }
      case 'tree_regrow': {
        const curPct = 100 + curLv * 14;
        if (isMax) return `재생 속도 ${curPct}% (MAX)`;
        return `재생 속도 ${curPct}% → ${100 + nextLv * 14}%`;
      }
      case 'auto_wedge': {
        if (curLv === 0) return `미가동 → ${getAutoWedgePeriod(1).toFixed(1)}s 자동 분할`;
        const curW = getAutoWedgePeriod(curLv);
        if (isMax) return `분할 주기 ${curW.toFixed(1)}s (MAX)`;
        return `분할 주기 ${curW.toFixed(1)}s → ${getAutoWedgePeriod(nextLv).toFixed(1)}s`;
      }
      case 'auto_cart': {
        const curC = Math.max(0.6, 3.2 - curLv * 0.2);
        if (curLv === 0) return `미가동 → ${Math.max(0.6, 3.2 - nextLv * 0.2).toFixed(1)}s 자동 투입`;
        if (isMax) return `수레 주기 ${curC.toFixed(1)}s (MAX)`;
        return `수레 주기 ${curC.toFixed(1)}s → ${Math.max(0.6, 3.2 - nextLv * 0.2).toFixed(1)}s`;
      }
      case 'dozer_power': {
        const base = BALANCE.automation.dozerBaseMeltPerSec;
        const step = BALANCE.automation.dozerPowerPerLevel;
        const curD = base * (1 + step * curLv);
        if (isMax) return `제설 출력 ${curD.toFixed(2)} m/s (MAX)`;
        return `제설 출력 ${curD.toFixed(2)} → ${(base * (1 + step * nextLv)).toFixed(2)} m/s`;
      }
      default:
        return '';
    }
  }

  renderDrawer() {
    if (!this.elTabList || !this.elUpgradeList) return;
    const state = this.game.state;

    if (this.elForgeResBar) {
      this.elForgeResBar.innerHTML = `
        <span class="forge-res-chip">장작 ${Math.floor(state.resources.firewood).toLocaleString()}</span>
        <span class="forge-res-chip">고철 ${Math.floor(state.resources.scrap).toLocaleString()}</span>
        <span class="forge-res-chip">강철 ${Math.floor(state.resources.steel).toLocaleString()}</span>
        <span class="forge-res-chip">송진 ${Math.floor(state.resources.resin).toLocaleString()}</span>
      `;
    }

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
      if (rebuildCheck.def) {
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

    if (this.elDrawerRareStrip) {
      this.elDrawerRareStrip.innerHTML = Object.entries(BALANCE.rareItems)
        .map(([id, item]) => {
          const count = state.rareItems[id];
          return `<div class="rare-slot${count > 0 ? ' is-owned' : ''}" style="--item-color: ${item.color}" title="${item.desc}">
            ${rareItemIcon(id)}
            <div><strong>${item.name}</strong><small>${item.desc}</small></div>
            <b>${count}</b>
          </div>`;
        })
        .join('');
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

      const iconSvg = UPGRADE_ICONS[def.icon] || UPGRADE_ICONS.axe;
      const deltaLabel = this._getUpgradeDeltaLabel(def, curLv, isMax, state);
      const justBought = this._lastBoughtUpgradeId === def.id;

      const card = document.createElement('div');
      card.className = `upgrade-card${justBought ? ' is-just-bought' : ''}`;
      card.innerHTML = `
        <div class="upgrade-card-top">
          <div class="upgrade-icon-box">${iconSvg}</div>
          <div class="upgrade-title-wrap">
            <div class="upgrade-title-line">
              <strong>${def.name}</strong>
              <span class="upgrade-lv">Lv.${curLv}/${def.maxLevel}</span>
            </div>
            <p class="upgrade-summary">${def.desc}</p>
          </div>
        </div>
        <div class="upgrade-delta-badge${isMax ? ' is-max' : ''}">${deltaLabel}</div>
        <div class="upgrade-card-foot">
          <div class="upgrade-costs">${isMax ? '<span class="cost-chip ok">MAX</span>' : costTags.join('')}</div>
          <button type="button" class="upgrade-buy-btn" ${affordable ? '' : 'disabled'}>
            ${isMax ? '완료' : '강화'}
          </button>
        </div>
      `;

      card.querySelector('button')?.addEventListener('click', () => {
        if (this.game.buyUpgrade(def.id)) {
          this._lastBoughtUpgradeId = def.id;
          audio.playForgeClang();
          this.renderDrawer();
        }
      });

      this.elUpgradeList.appendChild(card);
    }
    this._lastBoughtUpgradeId = null;
  }

  update() {
    const state = this.game.state;
    const p = state.player;
    const zoneSpec = BALANCE.zones[Math.max(0, Math.min(3, state.world.unlockedZone - 1))];

    // 1. 상단 중앙 남은 설원 면적(m²) 카운트다운 + % + 좌상단 자원 3줄
    if (this.elSnowArea) {
      const remainM2 = Math.max(0, Math.round(state.world.remainingSnowAreaM2 || 0));
      this.elSnowArea.textContent = `남은 설원 ${remainM2.toLocaleString()} m²`;
      if (this.elSnowLeft) this.elSnowLeft.textContent = `${remainM2.toLocaleString()} m²`;
    }
    const pct = (state.world.thawRatio * 100).toFixed(1);
    if (this.elThawPct) this.elThawPct.textContent = `${pct}%`;
    if (this.elZoneLabel) {
      const shortName = zoneSpec.name.split(' & ')[0];
      this.elZoneLabel.textContent = `Zone ${zoneSpec.id} · ${shortName}`;
    }
    if (this.elThawFill) {
      this.elThawFill.style.width = `${(state.world.thawRatio * 100).toFixed(2)}%`;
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
    const rareKey = Object.values(state.rareItems).join();
    if (this.elRareItems && rareKey !== this._lastRareKey) {
      this._lastRareKey = rareKey;
      this.elRareItems.innerHTML = Object.entries(state.rareItems)
        .filter(([, count]) => count > 0)
        .map(([id, count]) => `<span class="rare-chip" title="${BALANCE.rareItems[id].name}">${rareItemIcon(id)}${count}</span>`)
        .join('');
    }

    // 2. 중앙 크로스헤어 & 컨텍스트 프롬프트 + 모탕 작업 모드 안내 + 깊은 눈벽 차단 힌트
    const target = p.targetInfo;
    if (this.elCrosshairDot && this.elCrosshairPrompt) {
      this.elCrosshairPrompt.classList.toggle('is-stuck', Boolean(p.axeStuck));
      const work = state.blockWork;
      document.body.classList.toggle('is-block-work', work.active);
      if (work.active) {
        const queued = state.entities.rounds.filter((r) => !r.onBlock
          && (r.onBlockQueue || Math.hypot(r.x - WORLD.blockPos.x, r.z - WORLD.blockPos.z) <= BALANCE.chop.blockWork.queueRadiusM)).length;
        const seated = state.entities.rounds.find((r) => r.onBlock);
        const hpTxt = seated && seated.hp < seated.maxHp ? ` · HP ${Math.ceil(seated.hp)}/${Math.ceil(seated.maxHp)}` : '';
        this.elCrosshairPrompt.textContent = work.exitTimer > 0
          ? '토막을 모두 쪼갰습니다'
          : `${isManualSplitForced(state.automation) ? '' : '[좌클릭] 톡 · '}[좌클릭 길게 눌렀다 떼기] 강타${hpTxt} · 대기 ${queued}개 · [E / ESC] 나가기`;
        this.elCrosshairPrompt.classList.add('is-visible');
        this.elCrosshairPrompt.classList.remove('is-crit');
      } else if (p.axeStuck) {
        this.elCrosshairDot.classList.add('is-target', 'is-crit');
        this.elCrosshairPrompt.textContent = '[좌클릭 / 마우스 흔들기] 비틀어 뽑기';
        this.elCrosshairPrompt.classList.add('is-visible', 'is-crit');
      } else if (target && target.prompt) {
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

    this._syncChargeGauge();

    if (this.elSnowWallHint) {
      this.elSnowWallHint.classList.toggle('is-visible', p.snowBlockedTimer > 0);
    }

    // 3. 우하단 손/배낭 적재 상태 (모달/유물 동기화 포함)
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
    const { power: pTotal, radius: rTotal } = getHearthHeat(state);

    const heatWaveReady = stage >= 2 && state.hearth.overdriveGauge >= 100 && !isWave;
    const radiusCleared =
      (state.hearth.radiusClearedRatio || 0) >= BALANCE.hearth.stagnationClearedThreshold && !isWave;

    const feverTimer = p.flameAxeFeverTimer || 0;
    const bellowsTimer = state.hearth.bellowsTimer || 0;
    const isOverburn = bellowsTimer > 0;
    if (this.elHeatVignette) {
      this.elHeatVignette.classList.toggle('is-ready', heatWaveReady || isWave || feverTimer > 0 || isOverburn);
      this.elHeatVignette.classList.remove('is-stagnant');
    }
    if (this.elActionCallout) {
      if (isOverburn) {
        this.elActionCallout.textContent = `🔥 백열 연소 중 ${bellowsTimer.toFixed(1)}s — 해빙 속도 ${getBellowsMeltMultiplier(bellowsTimer).toFixed(1)}배`;
        this.elActionCallout.classList.add('is-visible', 'is-wave');
      } else if (feverTimer > 0) {
        this.elActionCallout.textContent = `🔥 화염 도끼 피버 ${feverTimer.toFixed(1)}s — 타격 +50% · 숯불 장작 1.5x`;
        this.elActionCallout.classList.add('is-visible', 'is-wave');
      } else if (heatWaveReady) {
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
          ? `강화소([E]) 복사열 반사판 강화 · 앞마당 돌(${state.hearth.yardStonesCollected}/3)로 화덕 개축`
          : '강화소([E])에서 복사열 반사판·화덕 개축으로 해빙 확장';
        this.spawnBanner(msg, false, 4000);
      }
    }

    if (this.elHearthTitle) {
      this.elHearthTitle.textContent = `STAGE ${stage} · ${stageSpec.name}`;
    }
    if (this.elHearthStats) {
      const overburnTag = isOverburn ? ` · 백열 연소 ${bellowsTimer.toFixed(1)}s` : '';
      const igniteTag = state.hearth.igniteTimer > 0 ? ` · 점화 ${Math.ceil(state.hearth.igniteTimer)}s` : '';
      const tinderTag = state.hearth.tinderTimer > 0 ? ` · 연료 절약 ${Math.ceil(state.hearth.tinderTimer)}s` : '';
      const smolderTag = getSmolderingLogs(state.hearth).length > 0 ? ' · 불붙는 중' : '';
      const afterglowTag = state.hearth.oakAfterglowTimer > 0 ? ` · 참나무 잔열 ${Math.ceil(state.hearth.oakAfterglowTimer)}s` : '';
      this.elHearthStats.textContent = `반경 ${rTotal.toFixed(1)}m · 화력 ${pTotal.toFixed(1)}${overburnTag}${smolderTag}${igniteTag}${tinderTag}${afterglowTag}`;
    }
    if (this.elFlameGauge) this._updateFlameGauge(state.hearth, isOverburn);
    if (this.elWaveFill) {
      const charge = Math.min(100, isWave
        ? (state.hearth.heatWaveTimer / Math.max(1, stageSpec.waveDuration)) * 100
        : state.hearth.overdriveGauge);
      this.elWaveFill.style.strokeDasharray = `${charge.toFixed(1)} 200`;
      this.elWaveFill.classList.toggle('is-empty', charge < 0.5);
      this.elFlameGauge.classList.toggle('is-wave-locked', stage < 2);
      this.elFlameGauge.classList.toggle('is-wave-ready', heatWaveReady);
      this.elFlameGauge.classList.toggle('is-wave-active', isWave);
      this.elWaveBadge.classList.toggle('is-locked', stage < 2);
      this.elWaveBadge.classList.toggle('is-ready', heatWaveReady);
      this.elWaveBadge.classList.toggle('is-active', isWave);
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
  }

  /** 불꽃 게이지: 실제 화력은 아래에서 차오르고, 예고 화력은 사선 무늬로 먼저 올라가 있음 */
  _updateFlameGauge(hearth, isOverburn) {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this._gaugeAt) / 1000);
    this._gaugeAt = now;
    const follow = 1 - Math.exp(-14 * dt);
    this._gaugeHeat += (hearth.currentHeat - this._gaugeHeat) * follow;
    this._gaugeTarget += (hearth.targetHeat - this._gaugeTarget) * follow;
    const heightOf = (heat) => 104 - 100 * heat; // 받침대 위로 보이는 구간
    const sway = (now / 70) % 28; // 불꽃 혀 한 칸(28)만큼 흐르면 처음 모양과 같아짐
    this.elFlameLevel.setAttribute('transform', `translate(${sway.toFixed(2)} ${(heightOf(this._gaugeHeat) + 9 * (1 - this._gaugeHeat) + Math.sin(now / 210)).toFixed(2)})`);
    const targetY = heightOf(this._gaugeTarget).toFixed(2);
    this.elFlameTarget.setAttribute('transform', `translate(0 ${targetY})`);
    this.elFlameTargetMark.setAttribute('transform', `translate(0 ${targetY})`);
    this.elFlameGauge.classList.toggle('has-target', hearth.targetHeat - hearth.currentHeat > 0.01);
    this.elFlameGauge.classList.toggle('is-overburn', isOverburn);
    this.elHeatLevel.textContent = isOverburn ? '백열 연소' : getHeatLevelName(hearth.currentHeat);
    this.elHeatPct.textContent = `${Math.round(hearth.currentHeat * 100)}%`;
  }
}
