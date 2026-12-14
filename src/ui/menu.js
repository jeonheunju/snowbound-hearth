/**
 * SNOWBOUND HEARTH — Phase 4 Clean Onboarding Hints & ESC Settings / Save Menu (src/ui/menu.js)
 *
 * - 좌측 하단 최소 아이콘+단축키 힌트: 각 동작을 1회 수행하면 자연스럽게 접힘(장문 튜토리얼 0%)
 * - ESC 설정 메뉴: 마우스 감도, 마스터/효과음 볼륨, 파티클 품질(하/중/상), 30초 자동 저장 및 수동 초기화
 */

const SETTINGS_KEY = 'snowbound_hearth_settings_v1';
const ONBOARDING_KEY = 'snowbound_hearth_onboarding_v1';

export const ONBOARDING_STEPS = Object.freeze([
  { id: 'roll', key: 'LMB 홀드', label: '보일러 앞 열탄 굴리기' },
  { id: 'strike', key: 'LMB 연타', label: '공 깨뜨리기' },
  { id: 'drain', key: 'E', label: '보일러에 탱크 비우기' },
  { id: 'dig', key: '흙무덤', label: '부품 캐기' },
  { id: 'shop', key: '정비대 E', label: '망치 해금' },
]);

export const ONBOARDING_STEPS_HAMMER = Object.freeze([
  { id: 'strike', key: 'LMB', label: '망치 타격' },
  { id: 'slam', key: 'RMB', label: '폭발·탐지' },
  { id: 'radar', key: 'V', label: '음파 핑' },
  { id: 'build', key: '1~6', label: '소형 기계 놓기' },
]);

export const DEFAULT_SETTINGS = Object.freeze({
  mouseSensitivity: 1.0, // 0.4 ~ 2.5 배율
  masterVolume: 0.75,    // 0 ~ 1
  sfxVolume: 0.85,       // 0 ~ 1
  particleQuality: 'high', // 'low' | 'medium' | 'high'
});

export function loadUserSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      mouseSensitivity: Math.max(0.4, Math.min(2.5, Number(parsed.mouseSensitivity) || DEFAULT_SETTINGS.mouseSensitivity)),
      masterVolume: Math.max(0, Math.min(1, Number(parsed.masterVolume ?? DEFAULT_SETTINGS.masterVolume))),
      sfxVolume: Math.max(0, Math.min(1, Number(parsed.sfxVolume ?? DEFAULT_SETTINGS.sfxVolume))),
      particleQuality: ['low', 'medium', 'high'].includes(parsed.particleQuality) ? parsed.particleQuality : 'high',
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveUserSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}

/** 클린 온보딩 상태 관리자 (Node.js QA / 브라우저 공용) */
export class OnboardingTracker {
  constructor() {
    this.completed = new Set();
    this.load();
  }

  load() {
    this.completed.clear();
    try {
      if (typeof localStorage === 'undefined') return;
      const raw = localStorage.getItem(ONBOARDING_KEY);
      if (!raw) return;
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) {
        for (const id of arr) this.completed.add(id);
      }
    } catch {
      // ignore
    }
  }

  save() {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(ONBOARDING_KEY, JSON.stringify(Array.from(this.completed)));
    } catch {
      // ignore
    }
  }

  markDone(stepId) {
    if (!stepId || this.completed.has(stepId)) return false;
    this.completed.add(stepId);
    this.save();
    return true;
  }

  reset() {
    this.completed.clear();
    try {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(ONBOARDING_KEY);
    } catch {
      // ignore
    }
  }

  isDone(stepId) {
    return this.completed.has(stepId);
  }

  isAllDone() {
    return ONBOARDING_STEPS.every((s) => this.completed.has(s.id));
  }
}

/** 브라우저 ESC 설정 메뉴 & 좌측 하단 자동 접힘 온보딩 컨트롤러 */
export class GameMenuUI {
  constructor({ sim, sfx, onApplySettings, onResume, onReset, onManualSave }) {
    this.sim = sim;
    this.sfx = sfx;
    this.onApplySettings = onApplySettings;
    this.onResume = onResume;
    this.onReset = onReset;
    this.onManualSave = onManualSave;

    this.settings = loadUserSettings();
    this.onboarding = new OnboardingTracker();
    this.hammerUnlocked = (sim?.state?.upgrades?.unlockThermalHammer || 0) >= 1;
    this.isOpen = false;
    this._resetArmed = false;

    this.modal = document.getElementById('pause-modal');
    this.hintsRoot = document.getElementById('onboarding-hints');
    this.elSens = document.getElementById('opt-sens');
    this.elSensVal = document.getElementById('opt-sens-val');
    this.elMaster = document.getElementById('opt-master');
    this.elMasterVal = document.getElementById('opt-master-val');
    this.elSfx = document.getElementById('opt-sfx');
    this.elSfxVal = document.getElementById('opt-sfx-val');
    this.elQuality = document.getElementById('opt-quality');
    this.elSaveStatus = document.getElementById('autosave-status');
    this.btnResume = document.getElementById('btn-resume');
    this.btnSaveNow = document.getElementById('btn-save-now');
    this.btnReset = document.getElementById('btn-reset');

    this._renderOnboarding();
    this._syncControls();
    this._bindEvents();
    this._applySettings();
  }

  _applySettings() {
    this.sfx?.setMasterVolume(this.settings.masterVolume);
    this.sfx?.setSfxVolume(this.settings.sfxVolume);
    this.onApplySettings?.(this.settings);
    saveUserSettings(this.settings);
  }

  _syncControls() {
    if (this.elSens) this.elSens.value = String(this.settings.mouseSensitivity);
    if (this.elSensVal) this.elSensVal.textContent = `${this.settings.mouseSensitivity.toFixed(1)}×`;
    if (this.elMaster) this.elMaster.value = String(Math.round(this.settings.masterVolume * 100));
    if (this.elMasterVal) this.elMasterVal.textContent = `${Math.round(this.settings.masterVolume * 100)}%`;
    if (this.elSfx) this.elSfx.value = String(Math.round(this.settings.sfxVolume * 100));
    if (this.elSfxVal) this.elSfxVal.textContent = `${Math.round(this.settings.sfxVolume * 100)}%`;
    if (this.elQuality) {
      this.elQuality.querySelectorAll('button[data-quality]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.quality === this.settings.particleQuality);
      });
    }
  }

  _bindEvents() {
    this.btnResume?.addEventListener('click', () => {
      this.close();
      this.onResume?.();
    });

    this.elSens?.addEventListener('input', () => {
      this.settings.mouseSensitivity = Number(this.elSens.value) || 1.0;
      this._syncControls();
      this._applySettings();
    });

    this.elMaster?.addEventListener('input', () => {
      this.settings.masterVolume = (Number(this.elMaster.value) || 0) / 100;
      this._syncControls();
      this._applySettings();
    });

    this.elSfx?.addEventListener('input', () => {
      this.settings.sfxVolume = (Number(this.elSfx.value) || 0) / 100;
      this._syncControls();
      this._applySettings();
    });

    this.elQuality?.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-quality]');
      if (!btn) return;
      this.settings.particleQuality = btn.dataset.quality;
      this._syncControls();
      this._applySettings();
    });

    this.btnSaveNow?.addEventListener('click', () => {
      this.onManualSave?.();
      this.setSaveTimestamp('수동 저장 완료');
    });

    this.btnReset?.addEventListener('click', () => {
      if (!this._resetArmed) {
        this._resetArmed = true;
        this.btnReset.textContent = '정말 초기화? (재클릭)';
        setTimeout(() => {
          this._resetArmed = false;
          if (this.btnReset) this.btnReset.textContent = '진행 초기화';
        }, 3500);
        return;
      }
      this._resetArmed = false;
      if (this.btnReset) this.btnReset.textContent = '진행 초기화';
      this.resetProgress();
      this.close();
    });
  }

  /** 저장과 조작 힌트를 모두 처음 상태로 (일시정지 메뉴와 시작 화면이 함께 쓴다) */
  resetProgress() {
    this.onboarding.reset();
    this.hammerUnlocked = false;
    this._renderOnboarding();
    this.onReset?.();
  }

  setSaveTimestamp(prefix = '자동 저장') {
    if (!this.elSaveStatus) return;
    const d = new Date();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    this.elSaveStatus.textContent = `${prefix} ${hh}:${mm}:${ss}`;
  }

  setHammerUnlocked(unlocked) {
    const next = Boolean(unlocked);
    if (this.hammerUnlocked === next) return;
    this.hammerUnlocked = next;
    this._renderOnboarding();
  }

  _getActiveSteps() {
    return this.hammerUnlocked ? ONBOARDING_STEPS_HAMMER : ONBOARDING_STEPS;
  }

  _renderOnboarding() {
    if (!this.hintsRoot) return;
    const steps = this._getActiveSteps();
    if (steps.every((s) => this.onboarding.isDone(s.id))) {
      this.hintsRoot.innerHTML = '';
      this.hintsRoot.style.display = 'none';
      return;
    }
    this.hintsRoot.style.display = 'flex';
    this.hintsRoot.innerHTML = steps.map((s) => {
      const done = this.onboarding.isDone(s.id);
      return `<div class="hint-chip ${done ? 'is-done' : ''}" data-hint="${s.id}"><kbd>${s.key}</kbd><span>${s.label}</span></div>`;
    }).join('');
  }

  completeOnboarding(stepId) {
    const normalized = stepId === 'roll' ? 'strike' : stepId;
    const steps = this._getActiveSteps();
    if (!steps.some((s) => s.id === normalized)) return;
    if (!this.onboarding.markDone(normalized)) return;
    const chip = this.hintsRoot?.querySelector(`.hint-chip[data-hint="${normalized}"]`);
    if (chip) {
      chip.classList.add('is-done');
      setTimeout(() => {
        if (this._getActiveSteps().every((s) => this.onboarding.isDone(s.id)) && this.hintsRoot) {
          this.hintsRoot.style.display = 'none';
        }
      }, 420);
    }
  }

  open() {
    this.isOpen = true;
    this._resetArmed = false;
    if (this.btnReset) this.btnReset.textContent = '진행 초기화';
    if (this.modal) this.modal.style.display = 'flex';
    this._syncControls();
  }

  close() {
    this.isOpen = false;
    if (this.modal) this.modal.style.display = 'none';
  }
}
