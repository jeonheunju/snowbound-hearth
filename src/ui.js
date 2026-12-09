/**
 * SNOWBOUND HEARTH v2 — First-Person Boxless HUD, Crosshair Prompts & 3-Tab Forge Drawer
 * Reference: docs/03_ART_VISUAL_AND_AUDIO_SPEC.md
 */

import {
  BALANCE,
  getAxePower,
  getSplitPieces,
  getMaxCarryTrunks,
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
  getEffectiveResidual,
  getHearthHeat,
  getMaterialCounts,
  getBeaverCount,
  getBeaverGnawDps,
  getBeaverSpeed,
  getBeaverEnergyDrain,
  getBeaverSlackChance,
  getBeaverResinChance,
} from './data/balance.js?v=47';
import {
  UPGRADE_TABS,
  UPGRADES,
  CURRENCY_LABELS,
  RELICS,
  getUpgradeCost,
  canAffordUpgrade,
  getUpgradeLevel,
  isUpgradeLocked,
} from './data/upgrades.js?v=47';
import { audio } from './audio.js?v=47';
import { loadUiFrames, loadUiImage } from './ui/frameImage.js?v=47';
import { VERSION } from './config.js?v=47';
import { HearthHud } from './ui/hearthHud.js?v=47';
import { TopHud } from './ui/topHud.js?v=47';

// 특수 아이템 아이콘 (viewBox 20x20)
// 강화소 v4 손그림 파츠 11종 (assets/ui/forge_v4). 하나라도 못 불러오면 loadUiImage가 빨간 오류 경로를 띄움
const FORGE_V4_SPRITES = Object.freeze({
  '--fv4-tab-active': 'ui_forge_v4_tab_active.png',
  '--fv4-tab-inactive': 'ui_forge_v4_tab_inactive.png',
  '--fv4-card': 'ui_forge_v4_card.png',
  '--fv4-btn': 'ui_forge_v4_btn_gold.png',
});
const FORGE_V4_ARTS = ['axe', 'wedge', 'sled', 'boots', 'hearth', 'automation', 'vent', 'reflector', 'catalyst', 'conifer'];
// 카드 원화: 도끼·절단 / 쐐기·분할 / 썰매·운반 / 장화·이동 / 화로·열 / 설비·제련
const FORGE_V4_ART_BY_ID = Object.freeze({
  axe_power: 'axe', charge_mastery: 'axe',
  split_tier: 'wedge', auto_wedge: 'wedge',
  haul_capacity: 'sled', auto_cart: 'sled',
  boot_speed: 'boots',
  rebuild: 'hearth', heat_output: 'vent', heat_radius: 'reflector', overdrive_charge: 'catalyst', beacon_cap: 'hearth',
  tree_regrow: 'conifer', smelt: 'automation',
  beaver_crew: 'beaver', beaver_teeth: 'beaver', beaver_harness: 'beaver', beaver_helmet: 'beaver',
});
const FORGE_V4_TAB_ART = Object.freeze({ axe: 'axe', hearth: 'hearth', automation: 'automation' });
// 재료 손그림 아이콘 (강철은 손그림이 아직 없어 글자만)
const MATERIAL_ICONS = Object.freeze({ firewood: 'icon_firewood', scrap: 'icon_scrap', resin: 'icon_resin', heartwood: 'icon_heartwood' });
const MATERIAL_NAMES = Object.freeze({ firewood: '장작', scrap: '고철', steel: '강철', resin: '송진', heartwood: '심재' });
const PIP_COUNT = 10;
const forgeV4Url = (file) => `./assets/ui/forge_v4/${file}?v=${VERSION}`;
const materialIcon = (key) => (MATERIAL_ICONS[key] ? `<img class="fv4-mat-icon" src="./assets/ui/icons/${MATERIAL_ICONS[key]}.png?v=${VERSION}" alt="" draggable="false">` : '');
const escapeHtml = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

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
    this._lastRelicKey = null;
    this._lastPendingRelicKey = null;
    this._stagnationNotifiedKey = null;
    this._lastBoughtUpgradeId = null;

    this._cacheElements();
    loadUiFrames();
    this._restorePreferences();
    this._bindEvents();
    this.renderDrawer();
    this.renderRelicModal();
    this.update();
  }

  _cacheElements() {
    this.topHud = new TopHud();

    this.elCrosshairDot = document.getElementById('crosshair-dot');
    this.elCrosshairPrompt = document.getElementById('crosshair-prompt');
    this.elCrosshairFeedback = document.getElementById('crosshair-feedback');
    this.elChargeGauge = document.getElementById('charge-gauge');
    this.elStrikeResult = document.getElementById('strike-result');
    this.elSnowWallHint = document.getElementById('snow-wall-hint');
    this.elHeatVignette = document.getElementById('screen-heat-vignette');
    this.elActionCallout = document.getElementById('hearth-action-callout');

    this.hearthHud = new HearthHud(document.getElementById('hearth-hud'));

    this.elForgeModal = document.getElementById('forge-modal');
    this.elForgeResBar = document.getElementById('forge-res-bar');
    this.elTabList = document.getElementById('drawer-tabs');
    this.elStuckMash = document.getElementById('stuck-mash');
    this._mashTugs = -1;
    this._loadForgeV4();
    this.elUpgradeList = document.getElementById('drawer-upgrade-list');

    this.elRelicModal = document.getElementById('relic-modal');
    this.elRelicChoices = document.getElementById('relic-choices');
    this.elEscapeModal = document.getElementById('escape-modal');
    this.elEscapeStats = document.getElementById('escape-stats');
    this.elBtnEscapeContinue = document.getElementById('btn-escape-continue');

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
    this.elInputReduceFlash = document.getElementById('input-reduce-flash');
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

    this.elInputReduceFlash?.addEventListener('change', (e) => {
      try {
        localStorage.setItem('snowbound_reduce_flash', e.target.checked ? '1' : '0');
      } catch {
        // ignore
      }
      this._setReduceFlash(e.target.checked);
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

    this.elBtnEscapeContinue?.addEventListener('click', () => {
      this.escapeModalOpen = false;
      if (this.elEscapeModal) this.elEscapeModal.style.display = 'none';
    });
  }

  _setReduceFlash(on) {
    this.reduceFlash = on;
    if (this.elInputReduceFlash) this.elInputReduceFlash.checked = on;
    document.body.classList.toggle('reduce-flash', on);
    this.callbacks.onReduceFlashChange?.(on);
  }

  _restorePreferences() {
    let savedFlash = null;
    try {
      savedFlash = localStorage.getItem('snowbound_reduce_flash');
    } catch {
      // ignore
    }
    // 창 애니메이션만 끈 PC에서도 타격감이 줄지 않게, 직접 켰을 때만 적용
    this._setReduceFlash(savedFlash === '1');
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
  }

  setPointerLocked(locked) {
    this.pointerLocked = Boolean(locked);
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
  }

  renderRelicModal() {
    const choices = this.game.state.pendingRelicChoices || [];
    this._lastPendingRelicKey = choices.join(',');
    if (!this.elRelicModal || !this.elRelicChoices) return;

    if (choices.length === 0) {
      this.elRelicModal.style.display = 'none';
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
  }

  /** 조준점 안내 명판. [E] 같은 키 표시는 황동 키캡으로 */
  /** 도끼가 박혔을 때 크로스헤어 옆 '연타' 표시: 누를 때마다 튀어 오르고 칸이 하나씩 켜짐 */
  _syncStuckMash(stuck) {
    const el = this.elStuckMash;
    if (!el) return;
    const tugs = stuck ? stuck.tugs : -1;
    if (tugs === this._mashTugs) return;
    const need = BALANCE.chop.felling.stick.tugsToFree;
    if (stuck && this._mashTugs < 0) {
      el.querySelector('.stuck-mash-pips').innerHTML = '<i></i>'.repeat(need);
    }
    el.classList.toggle('is-visible', Boolean(stuck));
    if (stuck) {
      el.querySelectorAll('.stuck-mash-pips i').forEach((pip, i) => pip.classList.toggle('is-lit', i < tugs));
      if (tugs > 0) {
        el.classList.remove('is-hit');
        void el.offsetWidth; // 같은 애니메이션을 다시 재생
        el.classList.add('is-hit');
      }
    }
    this._mashTugs = tugs;
  }

  _setPrompt(text) {
    if (text === this._lastPrompt) return;
    this._lastPrompt = text;
    this.elCrosshairPrompt.innerHTML = text.replace(/\[([^\]]+)\]/g, '<kbd>$1</kbd>');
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
    if (ev.type === 'beaver_rescued') {
      this.spawnBanner('얼어붙은 비버를 구출했습니다! 앞마당 동료 합류', true, 3600);
      if (this.drawerOpen) this.renderDrawer();
      return;
    }
    if (ev.type === 'beaver_shiver') {
      this.spawnBanner(ev.on ? '화로 연료가 떨어져 비버들이 일을 멈추고 떨고 있습니다 · 장작을 넣어 주세요' : '화로가 따뜻해져 비버들이 다시 일하러 갑니다', false, 2600);
      return;
    }
    if (ev.type === 'beaver_resin') {
      this.spawnBanner(`비버 안전모 · 송진 +${ev.resin}`, true);
      return;
    }
    if (ev.type === 'beaver_strike') {
      if (ev.on) this.spawnBanner('배고픈 비버가 화로 앞에서 파업 중! 다가가 [E]로 먹이(장작)를 주세요', false, 3600);
      return;
    }
    if (ev.type === 'beaver_fed') {
      this.spawnBanner(ev.wasStrike ? '냠냠! 파업 해제 · 비버가 다시 일하러 갑니다' : ev.overfed ? '냠냠… 과식했어요 (곧 낮잠 잘지도)' : '냠냠! 포만감 회복', true, 2200);
      return;
    }
    if (ev.type === 'beaver_feed_fail') {
      this.showCrosshairFeedback(`장작 ${BALANCE.beaver.hunger.feedCost.firewood}개가 있어야 먹이를 줄 수 있어요`);
      return;
    }
    if (ev.type === 'beaver_woken') {
      this.spawnBanner(`비버가 깜짝 깨어났습니다! ${BALANCE.beaver.wake.hustleSec}초 열일 모드`, true, 2200);
      return;
    }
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
        if (!this.scrapHintShown) {
          this.scrapHintShown = true;
          this.spawnBanner('고철 더미는 시간이 지나면 더 많이 다시 쌓입니다', false, 3200);
        }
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
      this.topHud.showNotice(`${BALANCE.zones[ev.zone - 1].shortName} 해금!`);
    } else if (ev.type === 'bellows_pumped') {
      if (!ev.triggered && !this.reduceFlash) this.hearthHud.flashHeat(ev.pumpCount);
    } else if (ev.type === 'resin_pop') {
      if (ev.waveGain > 0 && !this.reduceFlash) this.hearthHud.flashWave();
    } else if (ev.type === 'bellows_overburn_start') {
      this.spawnBanner(`백열 연소! ${ev.duration}초간 해빙 속도 ${ev.meltMult.toFixed(1)}배`, true, 3600);
    } else if (ev.type === 'bellows_blocked') {
      this.showCrosshairFeedback('연료 부족');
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
      case 'beaver_crew': {
        const cur = getBeaverCount(true, curLv);
        if (isMax) return `비버 ${cur}마리 (MAX)`;
        return `비버 ${cur}마리 → ${getBeaverCount(true, nextLv)}마리`;
      }
      case 'beaver_teeth': {
        const cur = getBeaverGnawDps(curLv, 0.5);
        if (isMax) return `갉기 ${cur.toFixed(1)}/s (MAX)`;
        return `갉기 ${cur.toFixed(1)}/s → ${getBeaverGnawDps(nextLv, 0.5).toFixed(1)}/s`;
      }
      case 'beaver_harness': {
        const spd = (lv) => Math.round((getBeaverSpeed(lv, 0.5) / getBeaverSpeed(0, 0.5) - 1) * 100);
        const tire = (lv) => Math.round((1 - getBeaverEnergyDrain(lv) / getBeaverEnergyDrain(0)) * 100);
        if (isMax) return `속도 +${spd(curLv)}%·피로 -${tire(curLv)}%`;
        return `속도 +${spd(curLv)}→${spd(nextLv)}%·피로 -${tire(nextLv)}%`;
      }
      case 'beaver_helmet': {
        const slack = (lv) => Math.round(getBeaverSlackChance(lv) * 100);
        const resin = (lv) => Math.round(getBeaverResinChance(lv) * 100);
        if (isMax) return `농땡이 ${slack(curLv)}%·송진 ${resin(curLv)}%`;
        return `농땡이 ${slack(curLv)}→${slack(nextLv)}%·송진 ${resin(nextLv)}%`;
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

  /** 강화소 파츠 11종을 미리 불러 확인하고, 탭·카드·버튼 바탕은 CSS 변수로 넘김 */
  _loadForgeV4() {
    const modal = this.elForgeModal?.querySelector('.forge-v4-modal');
    if (!modal) return;
    const panel = modal.querySelector('[data-fv4-src]');
    loadUiImage(`forge_v4/${panel.dataset.fv4Src}`, (image) => { panel.src = image.src; });
    for (const [cssVar, file] of Object.entries(FORGE_V4_SPRITES)) {
      loadUiImage(`forge_v4/${file}`, (image) => modal.style.setProperty(cssVar, `url("${image.src}")`));
    }
    for (const art of FORGE_V4_ARTS) loadUiImage(`forge_v4/art_v4_${art}.png`, () => {});
  }

  renderDrawer() {
    if (!this.elTabList || !this.elUpgradeList) return;
    const state = this.game.state;
    const { resources } = state;

    // 상단 보유 자원: 손그림 아이콘 + 이름 + 수량 (심재·불쏘시개·유물은 얻은 뒤부터)
    const counts = getMaterialCounts(state);
    const chips = [
      ['firewood', resources.firewood], ['scrap', resources.scrap], ['steel', resources.steel], ['resin', resources.resin],
    ];
    if (counts.heartwood > 0 || state.stats.foundMaterials.includes('heartwood')) chips.push(['heartwood', counts.heartwood]);
    let resHtml = chips.map(([key, amount]) => `<span class="fv4-res-chip">${materialIcon(key)}${MATERIAL_NAMES[key]} <b>${Math.floor(amount || 0).toLocaleString()}</b></span>`).join('');
    for (const id of ['birch_bark', 'dry_tinder']) {
      const count = state.rareItems[id] || 0;
      if (count > 0) resHtml += `<span class="fv4-res-chip" title="${escapeHtml(BALANCE.rareItems[id].desc)}">${BALANCE.rareItems[id].name} <b>${count}</b></span>`;
    }
    const relics = state.relics || [];
    if (relics.length > 0) {
      const names = relics.map((id) => RELICS.find((r) => r.id === id)?.name || id).join(', ');
      resHtml += `<span class="fv4-res-chip" title="${escapeHtml(names)}">유물 <b>${relics.length}</b></span>`;
    }
    this.elForgeResBar.innerHTML = resHtml;

    // 3단 폴더 탭
    this.elTabList.innerHTML = '';
    for (const tab of UPGRADE_TABS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(this.activeTab === tab.id));
      btn.className = `forge-v4-tab${this.activeTab === tab.id ? ' is-active' : ''}`;
      btn.innerHTML = `<strong>${tab.label}</strong><small>${tab.subLabel}</small>`;
      btn.addEventListener('click', () => {
        if (this.activeTab === tab.id) return;
        this.activeTab = tab.id;
        this.elUpgradeList.scrollTop = 0;
        this.renderDrawer();
      });
      this.elTabList.appendChild(btn);
    }

    // 2열 카드: 개축(열원 탭 또는 바로 가능할 때) · 제련(4단계부터 설비 탭) · 강화
    const cards = [];
    const rebuildCheck = this.game.canRebuildHearth();
    const rebuildDef = rebuildCheck.def;
    if (rebuildDef && (rebuildCheck.can || this.activeTab === 'hearth')) {
      const costs = Object.entries(rebuildDef.costs).map(([key, amount]) => ({ key, amount, have: resources[key] || 0 }));
      if (rebuildDef.requiresStones) costs.unshift({ key: 'stone', label: '앞마당 돌', amount: rebuildDef.requiresStones, have: state.hearth.yardStonesCollected });
      cards.push({
        art: 'rebuild', name: rebuildDef.name, level: `STAGE ${rebuildDef.targetStage}`, desc: rebuildDef.desc,
        stat: [`열원 ${state.hearth.stage}단계`, `${rebuildDef.targetStage}단계`], costs,
        button: rebuildCheck.can ? '개축' : '부족', canBuy: rebuildCheck.can, isMax: false,
        onBuy: () => this.game.rebuildHearth(),
      });
    }
    if (state.hearth.stage >= 4 && this.activeTab === 'automation') {
      const smelt = this.game.canSmeltSteel(1);
      cards.push({
        art: 'smelt', name: '강철 주괴 제련', level: smelt.maxCount > 0 ? `최대 ${smelt.maxCount}개` : '', desc: '고철을 녹여 강철 주괴 1개',
        stat: [`강철 ${Math.floor(resources.steel || 0)}`, `${Math.floor(resources.steel || 0) + 1}`],
        costs: [
          { key: 'scrap', amount: smelt.recipe.scrapCost, have: resources.scrap || 0 },
          { key: 'fuel', label: '연료', amount: smelt.recipe.fuelCost, have: state.hearth.currentFuel || 0 },
        ],
        button: smelt.can ? '제련' : '부족', canBuy: smelt.can, isMax: false,
        onBuy: () => this.game.smeltSteel(1) > 0,
      });
    }
    for (const def of UPGRADES.filter((u) => u.tab === this.activeTab && !u.hidden)) {
      const level = getUpgradeLevel(def, state);
      const isMax = level >= def.maxLevel;
      const canBuy = canAffordUpgrade(def, state);
      const locked = isUpgradeLocked(def, state);
      const label = locked ? '눈더미를 녹여 비버를 구출하세요' : this._getUpgradeDeltaLabel(def, level, isMax, state);
      const arrow = label.indexOf('→');
      cards.push({
        id: def.id, art: def.id, name: def.name, level: isMax ? 'MAX' : `Lv.${level}/${def.maxLevel}`, desc: def.desc,
        stat: arrow < 0 ? [label] : [label.slice(0, arrow).trim(), label.slice(arrow + 1).trim()],
        progress: level / def.maxLevel,
        costs: isMax ? [] : Object.entries(getUpgradeCost(def, level)).map(([key, amount]) => ({ key, amount, have: resources[key] || 0 })),
        button: locked ? '잠김' : isMax ? '최대' : canBuy ? '강화' : '부족', canBuy, isMax, locked,
        onBuy: () => this.game.buyUpgrade(def.id),
      });
    }

    const scrollTop = this.elUpgradeList.scrollTop; // 사고 나서 다시 그려도 보던 자리 유지
    this.elUpgradeList.innerHTML = '';
    for (const info of cards) this.elUpgradeList.appendChild(this._buildForgeCard(info, state));
    this.elUpgradeList.scrollTop = scrollTop;
    this._lastBoughtUpgradeId = null;
  }

  _buildForgeCard(info, state) {
    const art = FORGE_V4_ART_BY_ID[info.art] || FORGE_V4_TAB_ART[this.activeTab];
    const pips = info.progress === undefined ? '' : Array.from({ length: PIP_COUNT }, (_, i) => `<i class="${i < Math.round(info.progress * PIP_COUNT) ? 'is-lit' : ''}"></i>`).join('');
    const costs = info.costs.map(({ key, label, amount, have }) => {
      const name = label || MATERIAL_NAMES[key] || CURRENCY_LABELS[key] || key;
      return `<span class="fv4-cost ${have >= amount ? 'is-ok' : 'is-lack'}">${name} ${Math.ceil(amount).toLocaleString()}${materialIcon(key)}</span>`;
    }).join('');
    const stat = info.stat.length > 1
      ? `${escapeHtml(info.stat[0])} <span class="fv4-arrow">→</span> <em>${escapeHtml(info.stat[1])}</em>`
      : escapeHtml(info.stat[0]);
    const card = document.createElement('div');
    card.className = `forge-v4-card${info.canBuy ? ' is-affordable' : ''}${info.isMax ? ' is-max' : ''}${info.id && this._lastBoughtUpgradeId === info.id ? ' is-just-bought' : ''}${info.locked ? ' is-locked' : ''}`;
    card.innerHTML = `
      <div class="fv4-card-body">
        <div class="fv4-info">
          <div class="fv4-head" title="${escapeHtml(info.desc)}"><strong class="fv4-name${info.name.length > 9 ? ' is-long' : ''}">${escapeHtml(info.name)}</strong><span class="fv4-lv">${info.level}</span></div>
          <p class="fv4-stat${info.stat.join('').length > 14 ? ' is-long' : ''}">${stat}</p>
          <div class="fv4-foot">
            <div class="fv4-costs">${costs}</div>
            ${pips ? `<div class="fv4-pips" aria-label="${info.level}">${pips}</div>` : ''}
          </div>
        </div>
        <div class="fv4-side">
          <img class="card-art" src="${forgeV4Url(`art_v4_${art}.png`)}" alt="" draggable="false">
          <button type="button" class="fv4-buy" ${info.canBuy ? '' : 'disabled'}>${info.button}</button>
        </div>
      </div>`;
    card.querySelector('.fv4-buy').addEventListener('click', () => {
      if (!info.onBuy()) return;
      this._lastBoughtUpgradeId = info.id || null;
      audio.playForgeClang();
      this.renderDrawer();
    });
    return card;
  }

  update() {
    const state = this.game.state;
    const p = state.player;

    // 2. 중앙 크로스헤어 & 컨텍스트 프롬프트 + 모탕 작업 모드 안내 + 깊은 눈벽 차단 힌트
    const target = p.targetInfo;
    if (this.elCrosshairDot && this.elCrosshairPrompt) {
      this.elCrosshairPrompt.classList.toggle('is-stuck', Boolean(p.axeStuck));
      const work = state.blockWork;
      document.body.classList.toggle('is-block-work', work.active);
      if (work.active) {
        this._setPrompt(work.exitTimer > 0 ? '완료' : '[좌클릭 길게] 강타 [E] 나가기');
        this.elCrosshairPrompt.classList.add('is-visible');
        this.elCrosshairPrompt.classList.remove('is-crit');
      } else if (p.axeStuck) {
        this.elCrosshairDot.classList.add('is-target', 'is-crit');
        this.elCrosshairPrompt.classList.remove('is-visible', 'is-crit');
      } else if (target && target.prompt) {
        this.elCrosshairDot.classList.add('is-target');
        this.elCrosshairDot.classList.toggle('is-crit', Boolean(target.critReady));
        this._setPrompt(target.prompt);
        this.elCrosshairPrompt.classList.add('is-visible');
        this.elCrosshairPrompt.classList.toggle('is-crit', Boolean(target.critReady));
      } else {
        this.elCrosshairDot.classList.remove('is-target', 'is-crit');
        this.elCrosshairPrompt.classList.remove('is-visible', 'is-crit');
      }
    }

    this._syncStuckMash(p.axeStuck);
    this._syncChargeGauge();

    if (this.elSnowWallHint) {
      this.elSnowWallHint.classList.toggle('is-visible', p.snowBlockedTimer > 0);
    }

    // 3. 유물 선택 모달 동기화
    const pendingKey = (state.pendingRelicChoices || []).join(',');
    if (pendingKey !== this._lastPendingRelicKey) {
      this.renderRelicModal();
    }

    // 4. 하단 중앙 열원 상태 & 폭염/반경 정체 화면 가장자리 안내
    const stage = state.hearth.stage;
    const stageSpec = getHearthStageSpec(stage);
    const isWave = state.hearth.heatWaveTimer > 0;
    const heat = getHearthHeat(state);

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
        this.elActionCallout.textContent = `백열 ×${getBellowsMeltMultiplier(bellowsTimer).toFixed(1)} · ${bellowsTimer.toFixed(1)}s`;
        this.elActionCallout.classList.add('is-visible', 'is-wave');
      } else if (feverTimer > 0) {
        this.elActionCallout.textContent = `화염 도끼 · ${feverTimer.toFixed(1)}s`;
        this.elActionCallout.classList.add('is-visible', 'is-wave');
      } else if (heatWaveReady) {
        this.elActionCallout.textContent = '[Q] 폭염';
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

    this.topHud.update(state, this.game.canRebuildHearth().can, heat);
    this.hearthHud.update({
      currentHeat: state.hearth.currentHeat,
      targetHeat: state.hearth.targetHeat,
      waveRatio: isWave ? state.hearth.heatWaveTimer / stageSpec.waveDuration : state.hearth.overdriveGauge / 100,
      isWaveReady: heatWaveReady,
      isWaveLocked: stage < 2,
      isOverburn,
      residual: state.hearth.currentFuel <= 0 ? getEffectiveResidual(stage, state.hearth.residualDecaySec) : 0,
    });
  }
}
