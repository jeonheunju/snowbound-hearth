/**
 * 보존 모듈 + 자원 HUD 컨트롤러:
 * - 상단 중앙 기계식 롤러 카운터: 10,000,000 m² 차감식 카운트다운(72%) + 볼트 고정 황동 명판 백분율 소수 5자리(28%), 하단 게이지 바 0%
 * - 카운터 아래 구역 해빙 명판 + 오른쪽 황동 온도계
 * - 우측 상단 증기 동력 · 정제 고철 · 부품, 좌측 하단 휴대 탱크 · 얼음 덩어리 · 해동로
 * - 크로스헤어 프롬프트 & 리바운드 "+N COMBO!" 배너
 */

import {
  CH1_MACHINES,
  TOTAL_AREA_M2,
  getMachineDef,
  getRelayLinkRange,
  getRemainingSnowAreaM2,
  getZoneDef,
  isMachineUnlocked,
  getOverchargeDurationSec,
  getOverchargeMeltMultiplier,
  getOverchargeWaterMultiplier,
  formatAmount,
  formatTemperatureC,
  getThermometerFill,
  FROZEN_TIERS,
  PART_DEFS,
  BALANCE,
} from '../data/balance.js?v=78';
import { WORLD } from '../config.js?v=78';
import { loadUiFrames } from './frameImage.js?v=78';
import { iconHtml, tierIconHtml } from './icons.js?v=78';
import { BLACKBOX_LOGS } from '../data/blackboxLogs.js?v=78';

const NOTICE_MS = 3800;
const INT_FMT = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

const TIER_NAMES = Object.fromEntries(FROZEN_TIERS.map((t) => [t.id, t.name]));

const TIER_OF_PART = Object.fromEntries(FROZEN_TIERS.map((t) => [t.partId, t.id]));

const LOCK_SVG = '<svg class="slot-lock-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M5.2 7V5.2a2.8 2.8 0 0 1 5.6 0V7" fill="none" stroke="#e4bc72" stroke-width="1.6" stroke-linecap="round"/><rect x="3.5" y="6.8" width="9" height="6.8" rx="1.6" fill="#c79546" stroke="#231910" stroke-width="1.2"/><circle cx="8" cy="10.1" r="1.1" fill="#231910"/></svg>';

const renderHotbar = () => CH1_MACHINES.map((m, i) => `<button type="button" class="hotbar-slot" data-slot="${i + 1}" title="${m.name} [${i + 1}]"><kbd class="slot-key">${i + 1}</kbd>${LOCK_SVG}<span class="slot-icon">${iconHtml(m.id)}</span><span class="slot-count"></span></button>`).join('');

const BUILD_LOCKED_TEXT = {
  locked: (name) => `거점 기계 공학대에서 ${name} 설계도 해금 필요`,
  not_crafted: (name) => `거점 기계 공학대에서 ${name} 제작 필요`,
  all_placed: (name) => `${name}: 모두 설치함 — 조준 후 [X]로 회수`,
  sled_loaded: () => '짐이 실린 썰매는 손잡이를 잡고 끌어야 합니다',
};

export class TopHud {
  constructor() {
    this.root = document.querySelector('.top-center-hud');
    this.rollerDrum = document.querySelector('.roller-drum');
    this.bottomPopupLayer = document.getElementById('bottom-gain-popup-layer');
    this.elCrosshairDot = document.getElementById('crosshair-dot');
    this.elCrosshairPrompt = document.getElementById('crosshair-prompt');
    this.elCrosshairFeedback = document.getElementById('crosshair-feedback');
    this.elComboBanner = document.getElementById('combo-banner');
    this.elMilestoneToast = document.getElementById('milestone-toast');
    this.elHeatVignette = document.getElementById('screen-heat-vignette');
    this.elBuildStrip = document.getElementById('build-mode-strip');
    this.elZoneBar = document.getElementById('zone-bar-fill');
    this.elThermo = document.getElementById('valley-thermometer');
    this.elThermoFill = document.getElementById('thermo-fill');
    this.elParts = document.getElementById('parts-hud');
    this.elTank = document.getElementById('tank-gauge');
    this.elTankFill = document.getElementById('tank-fill');
    this.elTank.style.setProperty('--over-start', `${(100 / BALANCE.water.overpressureRatio).toFixed(2)}%`);
    this.elPressureVignette = document.getElementById('pressure-vignette');
    this.elPressureBadge = document.getElementById('pressure-badge');
    this.elPressureArrow = this.elPressureBadge.querySelector('.pressure-arrow');
    this.elBallBar = document.getElementById('ball-bar-fill');
    this.elChunkChip = document.getElementById('chunk-chip');
    this.elChunkIcons = document.getElementById('chunk-icons');
    this._lastChunkIcons = null;
    document.getElementById('tank-icon').innerHTML = iconHtml('meltwater_tank', '💧');
    this.elFurnace = document.getElementById('furnace-chip');
    this.elFurnaceIcon = this.elFurnace.querySelector('.chip-icon');
    this.elFurnaceText = this.elFurnace.querySelector('.chip-text');
    this._furnaceTier = null;
    this.elRackTip = document.getElementById('rack-tip');
    this._lastRackTip = '';
    this._furnaceDoneSec = 0;
    this._lastPartsHtml = null;
    const hotbar = document.getElementById('machine-hotbar');
    hotbar.innerHTML = renderHotbar();
    this.hotbarSlots = Array.from(hotbar.querySelectorAll('.hotbar-slot'));

    this.el = {};
    document.querySelectorAll('[data-top]').forEach((node) => {
      this.el[node.dataset.top] = node;
    });

    this.fitted = new Map();
    this._syncedOnce = false;
    this._lastRemainingInt = TOTAL_AREA_M2;
    this._displayedMelted = 0;
    this._lastActualMelted = 0;
    this._burstWindowMelted = 0;
    this._burstWindowTimer = 0;
    this._heatPulseTimer = null;
    this._lastPrompt = '';
    this._lastBuildStrip = '';
    this.onCounterTick = null;

    loadUiFrames();
  }

  /** 세이브 로드·최초 부팅·리셋 시 거짓 MegaDrop 진동/고속 틱 없이 카운터 즉시 동기화 */
  syncImmediate(sim) {
    const actualMelted = Math.max(0, sim?.state?.world?.meltedAreaM2 || 0);
    const remainingExact = getRemainingSnowAreaM2(actualMelted);
    const remainingInt = actualMelted > 0 ? Math.max(0, Math.floor(remainingExact)) : TOTAL_AREA_M2;
    this._displayedMelted = actualMelted;
    this._lastActualMelted = actualMelted;
    this._lastRemainingInt = remainingInt;
    this._burstWindowMelted = 0;
    this._burstWindowTimer = 0;
    this._syncedOnce = true;
    clearTimeout(this._megaDropTimer);
    if (this.root) this.root.classList.remove('is-mega-drop');
    if (this.rollerDrum) this.rollerDrum.classList.remove('is-ticking');
  }

  /** 타격·리바운드·폭발 시 따뜻한 주황-황금 열기 비네트 펄스 (스팀펑크 톤 통일) */
  flashHeatPulse(strong = false) {
    if (!this.elHeatVignette) return;
    const el = this.elHeatVignette;
    clearTimeout(this._heatPulseTimer);
    el.classList.remove('is-pulse', 'is-pulse-strong');
    void el.offsetWidth;
    el.classList.add(strong ? 'is-pulse-strong' : 'is-pulse');
    this._heatPulseTimer = setTimeout(() => {
      el.classList.remove('is-pulse', 'is-pulse-strong');
    }, strong ? 380 : 300);
  }

  /** 상단 롤러 카운터 500 m² 이상 대량 차감 시 프레임 진동 + 황금 테두리 글로우 */
  triggerMegaDropFx() {
    if (!this.root) return;
    this.root.classList.remove('is-mega-drop');
    void this.root.offsetWidth;
    this.root.classList.add('is-mega-drop');
    clearTimeout(this._megaDropTimer);
    this._megaDropTimer = setTimeout(() => {
      this.root?.classList.remove('is-mega-drop');
    }, 680);
  }

  bindHotbarClick(onSelectSlot) {
    for (const btn of this.hotbarSlots) {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        onSelectSlot?.(Number(btn.dataset.slot));
      });
    }
  }

  showNotice(text) {
    if (!this.el.goal || !this.root) return;
    this.el.goal.textContent = text;
    this.root.classList.add('is-notice');
    clearTimeout(this.noticeTimeout);
    this.noticeTimeout = setTimeout(() => this.root.classList.remove('is-notice'), NOTICE_MS);
  }

  /** 화면 중앙 하단에 "+12.4 L", "+45 ⚡ 보일러 정산" 같은 짧은 팝업 표시 (최대 3개 동시 유지) */
  spawnBottomPopup(text, extraClass = '') {
    if (!this.bottomPopupLayer) return;
    while (this.bottomPopupLayer.children.length >= 3) {
      this.bottomPopupLayer.firstElementChild?.remove();
    }
    const pop = document.createElement('div');
    pop.className = `bottom-gain-popup ${extraClass}`.trim();
    pop.textContent = text;
    this.bottomPopupLayer.appendChild(pop);
    setTimeout(() => pop.remove(), 1180);
  }

  showComboBanner(
    combo,
    heatRatio,
    overcharged = false,
    overchargeSec = getOverchargeDurationSec(0),
    meltMult = getOverchargeMeltMultiplier(true, 0),
    waterMult = getOverchargeWaterMultiplier(true, 0)
  ) {
    if (!this.elComboBanner) return;
    const el = this.elComboBanner;
    el.className = 'combo-banner';
    const secStr = Number(overchargeSec).toFixed(1);
    const meltStr = Number(meltMult).toFixed(1);
    const waterStr = Number(waterMult).toFixed(1);
    const sub = overcharged
      ? `오버차지 ${secStr}초! · 분열+1 · 해빙 ${meltStr}× · 융해수 ${waterStr}×`
      : `리바운드 강타 · 열기 ${Math.round(heatRatio * 100)}% · 추진 1.25×`;
    el.innerHTML = `<strong>+${combo} COMBO!</strong><span>${sub}</span>`;
    void el.offsetWidth;
    el.classList.add('is-playing');
  }

  showFeedback(text, durationMs = 900) {
    if (!this.elCrosshairFeedback) return;
    clearTimeout(this._feedbackTimeout);
    this.elCrosshairFeedback.textContent = text;
    this.elCrosshairFeedback.classList.add('is-visible');
    this._feedbackTimeout = setTimeout(() => {
      this.elCrosshairFeedback?.classList.remove('is-visible');
    }, durationMs);
  }

  _setPrompt(text) {
    if (text === this._lastPrompt || !this.elCrosshairPrompt) return;
    this._lastPrompt = text;
    this.elCrosshairPrompt.innerHTML = text.replace(/\[([^\]]+)\]/g, '<kbd>$1</kbd>');
  }

  _fit(node) {
    if (!node || !node.clientWidth) return;
    const key = `${node.textContent}|${node.clientWidth}`;
    if (this.fitted.get(node) === key) return;
    this.fitted.set(node, key);
    node.style.setProperty('--fit', 1);
    if (node.scrollWidth > node.clientWidth) {
      node.style.setProperty('--fit', (node.clientWidth / node.scrollWidth) * 0.98);
    }
  }

  showMilestoneToast(title, subtitle = '', durationMs = 4600) {
    if (!this.elMilestoneToast) return;
    clearTimeout(this._toastTimeout);
    this.elMilestoneToast.innerHTML = `<strong>${title}</strong>${subtitle ? `<span>${subtitle}</span>` : ''}`;
    this.elMilestoneToast.classList.add('is-visible');
    this._toastTimeout = setTimeout(() => {
      this.elMilestoneToast?.classList.remove('is-visible');
    }, durationMs);
  }

  /** v75: 필드에서 [Tab] — 읽기 전용 자원 요약. 강화와 제작은 거점 작업대에서만 한다 */
  showFieldSummary(sim) {
    const { resources, blackboxLogs } = sim.state;
    const parts = PART_DEFS.filter((d) => resources.parts[d.id] > 0).map((d) => `${d.name} ${formatAmount(resources.parts[d.id])}`);
    this.showMilestoneToast('강화 및 제작은 거점 작업대 [E]에서 진행하세요', [
      `⚡ ${formatAmount(resources.steamPower)}`,
      `⚙️ ${formatAmount(resources.scrap)}`,
      ...parts,
      `블랙박스 ${blackboxLogs.length}/${BLACKBOX_LOGS.length}`,
    ].join(' · '), 2600);
  }

  handleEvent(ev) {
    if (ev.type === 'water_popup') {
      this.spawnBottomPopup(`+${ev.liters.toFixed(1)} L`, 'is-water');
    } else if (ev.type === 'boiler_drained') {
      this.spawnBottomPopup(`+${formatAmount(ev.steam)} ⚡ ${ev.relayId === null ? '보일러 정산' : '배관 압송'}`);
    } else if (ev.type === 'tank_limit') {
      this.showFeedback('탱크 한계 130% — 배출할 때까지 녹이기·굴리기 중단', 2600);
    } else if (ev.type === 'tank_relieved') {
      this.showFeedback('압력 해제', 900);
    } else if (ev.type === 'furnace_done') {
      const part = PART_DEFS.find((d) => d.id === ev.partId);
      this._furnaceDoneSec = BALANCE.frozenChunk.doneNoticeSec;
      this.spawnBottomPopup(`+${formatAmount(ev.scrap)} ⚙️ · ${part?.name || ''} +${ev.partCount}`);
    } else if (ev.type === 'furnace_busy') {
      this.showFeedback(`해동 진행 중 (남은 시간 ${ev.remainingSec.toFixed(1)}초) — 완료 후 투입 가능`, 1600);
    } else if (ev.type === 'zone_goal_reached') {
      this.showMilestoneToast(`${ev.name} 해빙 목표 달성!`, `${INT_FMT.format(ev.goalM2)} m²`, 4200);
    } else if (ev.type === 'game_reset') {
      this._furnaceDoneSec = 0;
    } else if (ev.type === 'scrap_excavated') {
      this.showFeedback(ev.carried ? `${ev.tierName} 획득 — 해동로에서 해동 [E]` : '손이 꽉 참 — 바닥에 떨어뜨렸습니다', 1700);
    } else if (ev.type === 'scrap_radar_ping') {
      this.showFeedback(ev.count > 0 ? `음파 탐지: 동결 잔해 ${ev.count}곳 포착!` : '탐지 반경 안에 묻힌 잔해 없음', 1100);
    } else if (ev.type === 'snowball_rebound') {
      this.showComboBanner(
        ev.combo,
        ev.maxHeat > 0 ? ev.heat / ev.maxHeat : 1,
        Boolean(ev.overcharged),
        ev.overchargeSec ?? getOverchargeDurationSec(0),
        ev.overchargeMeltMult ?? getOverchargeMeltMultiplier(true, 0),
        ev.overchargeWaterMult ?? getOverchargeWaterMultiplier(true, 0)
      );
    } else if (ev.type === 'milestone_reached') {
      this.showMilestoneToast(ev.title, ev.subtitle, ev.id === 'm_250k' ? 6800 : 4600);
    } else if (ev.type === 'treasure_unlocked') {
      if (ev.treasureType === 'geothermal_geyser') {
        this.showMilestoneToast('지열 간헐천 개방!', '지나가는 눈덩이 열기 즉시 100% 재충전', 3800);
      } else if (ev.treasureType === 'roll_bot') {
        this.showMilestoneToast('미니 열기 오토마톤 가동!', '멈춘 눈덩이를 찾아 스스로 다시 굴립니다', 4200);
      }
    } else if (ev.type === 'remote_overdrive') {
      this.showMilestoneToast('원격 코스 오버드라이브!', `맵 전체 눈덩이 ${ev.count}개 · 5초간 황금 백열 폭주`, 3200);
    } else if (ev.type === 'build_locked') {
      this.showFeedback(BUILD_LOCKED_TEXT[ev.reason](getMachineDef(ev.machineType)?.name), 1700);
    } else if (ev.type === 'build_invalid') {
      this.showFeedback(
        ev.reason === 'sled_loaded'
          ? '짐을 모두 내려야 썰매를 회수할 수 있습니다'
          : ev.reason === 'blocked_machine' ? '다른 기계와 겹칩니다' : ev.reason === 'blocked_landmark' ? '건물/장애물과 겹칩니다' : '설치 불가 위치',
        1200
      );
    } else if (ev.type === 'machine_placed') {
      this.showFeedback(`${getMachineDef(ev.machineType).name} 설치 완료`, 900);
    } else if (ev.type === 'machine_recalled') {
      this.showFeedback(`${getMachineDef(ev.machineType).name} 회수 — 가방에 넣음`, 1050);
    } else if (ev.type === 'sled_loaded') {
      this.showFeedback(`${ev.tierName} 적재 (짐 ${ev.count}개)`, 1000);
    } else if (ev.type === 'sled_snagged') {
      this.showFeedback('썰매가 걸려 손잡이를 놓쳤습니다', 1300);
    } else if (ev.type === 'pinger_wound') {
      this.showFeedback(`태엽을 감았습니다 — ${ev.springSec}초 동안 탐지`, 1500);
    } else if (ev.type === 'pinger_stopped') {
      this.showFeedback('탐지 핀의 태엽이 다 풀렸습니다', 1500);
    } else if (ev.type === 'sweeper_clang') {
      this.showFeedback(ev.reason === 'locked' ? '거점 기계 공학대에서 [자성 충격파] 강화 필요' : `충격파 충전 중 (${Math.ceil(ev.remainingSec)}초)`, 1200);
    } else if (ev.type === 'sweeper_pulse') {
      this.showFeedback(`자성 충격파! 눈 ${Math.round(ev.area)} m² 제거${ev.count > 0 ? ` · 덩어리 ${ev.count}개 회수` : ''}`, 1500);
    } else if (ev.type === 'scrap_dust') {
      this.spawnBottomPopup(`+${formatAmount(ev.scrap)} ⚙️ 고철 가루`);
    } else if (ev.type === 'retired_refund') {
      this.showMilestoneToast('쓰지 않게 된 장치와 강화를 환급했습니다', `⚡ +${formatAmount(ev.steamPower)} · ⚙️ +${formatAmount(ev.scrap)}`, 6500);
    } else if (ev.type === 'zone_unlocked') {
      const z = getZoneDef(ev.zone);
      if (z) this.showNotice(`${z.shortName} 진입 (융해수 ×${z.waterDepthFactor})`);
    }
  }

  update(sim, dt = 1 / 60) {
    const { el } = this;
    const { state, snowballPool } = sim;
    const { player: p, world, resources, upgrades } = state;
    const set = (name, text) => {
      if (el[name] && el[name].textContent !== text) el[name].textContent = text;
    };

    // 1. 상단 중앙 기계식 롤러 카운터 (10,000,000 m² 차감 + 고속 숫자 롤링 + 500 m² 대량 차감 연출)
    const zoneDef = getZoneDef(world.currentZone || 1);
    set('title', '대동결 해빙 현황');

    if (!this._syncedOnce) {
      this.syncImmediate(sim);
    }

    const actualMelted = Math.max(0, world.meltedAreaM2 || 0);
    if (actualMelted < this._lastActualMelted) {
      // 리셋 시 즉시 동기화
      this.syncImmediate(sim);
    } else if (actualMelted > this._lastActualMelted) {
      const stepDelta = actualMelted - this._lastActualMelted;
      this._burstWindowMelted += stepDelta;
      this._burstWindowTimer = 0.45;
      if (this._burstWindowMelted >= 500) {
        this.triggerMegaDropFx();
        this._burstWindowMelted = 0;
      }
    }
    this._lastActualMelted = actualMelted;
    if (this._burstWindowTimer > 0) {
      this._burstWindowTimer = Math.max(0, this._burstWindowTimer - dt);
      if (this._burstWindowTimer <= 0) this._burstWindowMelted = 0;
    }

    // 고속 숫자 롤링 보간: 대량 해빙 시 숫자가 드르륵 고속 회전하며 목표치로 수렴
    const diff = actualMelted - this._displayedMelted;
    if (diff > 0.5) {
      const rate = Math.max(12, diff * 9.5);
      this._displayedMelted = Math.min(actualMelted, this._displayedMelted + rate * Math.max(0.016, dt));
      if (diff >= 18) this.onCounterTick?.(Math.min(1, diff / 450));
    } else {
      this._displayedMelted = actualMelted;
    }

    const remainingExact = getRemainingSnowAreaM2(this._displayedMelted);
    const remainingInt = this._displayedMelted > 0 ? Math.max(0, Math.floor(remainingExact)) : TOTAL_AREA_M2;
    set('area', `${INT_FMT.format(remainingInt)} m²`);

    if (remainingInt < this._lastRemainingInt && this.rollerDrum) {
      this.rollerDrum.classList.remove('is-ticking');
      void this.rollerDrum.offsetWidth;
      this.rollerDrum.classList.add('is-ticking');
    }
    this._lastRemainingInt = remainingInt;

    const pct = Math.min(100, (this._displayedMelted / TOTAL_AREA_M2) * 100);
    set('pct', `${pct.toFixed(5)}%`);

    // 2. 구역 명판 · 온도계
    const zp = sim.getZoneProgress(zoneDef.id);
    set('zoneName', zoneDef.name);
    set('zoneCount', zp.done ? '해빙 완료' : `${INT_FMT.format(Math.floor(zp.melted))} / ${INT_FMT.format(zp.goal)} m²`);
    if (this.elZoneBar) this.elZoneBar.style.width = `${(zp.ratio * 100).toFixed(2)}%`;

    const tempC = sim.getValleyTemperature();
    const tempText = formatTemperatureC(tempC);
    if (el.temperature && el.temperature.textContent !== tempText) {
      el.temperature.textContent = tempText;
      if (this.elThermoFill) this.elThermoFill.style.height = `${(getThermometerFill(tempC) * 100).toFixed(1)}%`;
      if (this.elThermo) {
        this.elThermo.classList.remove('is-rising');
        void this.elThermo.offsetWidth;
        this.elThermo.classList.add('is-rising');
      }
    }

    // 2-b. 우상단 증기 동력 · 고철 · 부품
    set('steamPower', formatAmount(resources.steamPower));
    set('scrap', formatAmount(resources.scrap));
    const partsHtml = PART_DEFS.filter((d) => resources.parts[d.id] > 0)
      .map((d) => `<span>${d.name} <b>${formatAmount(resources.parts[d.id])}</b></span>`)
      .join('');
    if (this.elParts && partsHtml !== this._lastPartsHtml) {
      this._lastPartsHtml = partsHtml;
      this.elParts.innerHTML = partsHtml;
    }

    // 2-c. 핫바 위 휴대 탱크 압력계 · 과압 경고와 보일러 방향 · 좌하단 얼음 덩어리 · 해동로
    const pressure = sim.getTankPressure();
    set('tankText', `${resources.portableWater.toFixed(1)} / ${sim.getTankCapacity().toFixed(1)} L`);
    this.elTankFill.style.width = `${Math.min(100, (pressure.ratio / BALANCE.water.overpressureRatio) * 100).toFixed(1)}%`;
    this.elTank.classList.toggle('is-over', pressure.isOver);
    this.elTank.classList.toggle('is-blocked', pressure.isBlocked);
    this.elPressureVignette.style.opacity = pressure.isOver ? (0.5 + 0.5 * pressure.strain).toFixed(2) : '0';
    this.elPressureBadge.classList.toggle('is-visible', pressure.isOver);
    if (pressure.isOver) {
      const dx = WORLD.hearthPos.x - p.x;
      const dz = WORLD.hearthPos.z - p.z;
      const ahead = dx * Math.sin(p.yaw) + dz * Math.cos(p.yaw);
      const right = -dx * Math.cos(p.yaw) + dz * Math.sin(p.yaw);
      this.elPressureArrow.style.transform = `rotate(${Math.round((Math.atan2(right, ahead) * 180) / Math.PI)}deg)`;
      set('boilerDist', `${Math.round(Math.hypot(dx, dz))} m`);
    }
    const carried = state.carriedFrozenChunks.length;
    const sledInfo = sim.getSledInfo();
    const sled = sledInfo ? ` · 🛷 ${sledInfo.count} / ${sledInfo.capacity}` : '';
    set('chunkText', `${carried} / ${sim.getCarryLimit()}${sled}`);
    const chunkIcons = state.carriedFrozenChunks.map((c) => c.tierId).join() || FROZEN_TIERS[0].id; // 빈손이면 흐린 첫 종류
    if (this.elChunkIcons && chunkIcons !== this._lastChunkIcons) {
      this._lastChunkIcons = chunkIcons;
      this.elChunkIcons.innerHTML = chunkIcons.split(',').map(tierIconHtml).join('');
    }
    this.elChunkChip?.classList.toggle('has-chunk', carried > 0);
    if (this.elFurnace) {
      const f = state.furnaceState;
      this._furnaceDoneSec = Math.max(0, this._furnaceDoneSec - dt);
      const thawing = f.status === 'THAWING';
      const done = !thawing && this._furnaceDoneSec > 0;
      const text = thawing ? `해동 중: ${TIER_NAMES[f.chunk.tierId]} ${f.remainingSec.toFixed(1)}s` : done ? '해동 완료!' : '';
      if (text && this.elFurnaceText.textContent !== text) this.elFurnaceText.textContent = text;
      if (thawing && this._furnaceTier !== f.chunk.tierId) {
        this._furnaceTier = f.chunk.tierId;
        this.elFurnaceIcon.innerHTML = tierIconHtml(f.chunk.tierId);
      }
      this.elFurnace.classList.toggle('is-visible', thawing || done);
      this.elFurnace.classList.toggle('is-done', done);
    }

    // 2-d. 자재 랙 가까이: 보유 자재 한눈에 보기
    if (this.elRackTip) {
      const near = sim.isNearRack();
      this.elRackTip.classList.toggle('is-visible', near);
      if (near) {
        const parts = PART_DEFS.filter((d) => resources.parts[d.id] > 0)
          .map((d) => `<span>${tierIconHtml(TIER_OF_PART[d.id])}${d.name} ${formatAmount(resources.parts[d.id])}</span>`);
        const tip = ['<span>자재 랙</span>', `<span>⚙️ 고철 ${formatAmount(resources.scrap)}</span>`, ...(parts.length ? parts : ['<span>부품 없음</span>'])].join('');
        if (tip !== this._lastRackTip) {
          this._lastRackTip = tip;
          this.elRackTip.innerHTML = tip;
        }
      }
    }

    // 3. 좌상단 눈덩이 활성 수 & [V] 탐지 · [R] 자석 · [G] 오버드라이브
    const spawn = sim.getDispenserStatus();
    set('ballCount', `${spawn.isPaused ? '열탄 대기' : `다음 열탄 ${spawn.remainingSec.toFixed(1)}s`} · ${spawn.active}/${spawn.cap}`);
    this.elBallBar.style.width = `${((spawn.isPaused ? 1 : spawn.progress) * 100).toFixed(1)}%`;
    el.ballPill.classList.toggle('is-paused', spawn.isPaused);

    if (el.radarPill) {
      const rcd = p.radarCooldown || 0;
      el.radarPill.classList.toggle('is-cooldown', rcd > 0.05);
      set('radarText', rcd > 0.05 ? `${rcd.toFixed(1)}s` : '탐지');
    }

    if (el.magnetPill) {
      const hasMagnet = (upgrades.magnetPull || 0) >= 1;
      el.magnetPill.style.display = hasMagnet ? 'inline-flex' : 'none';
      const mcd = p.magnetCooldown || 0;
      el.magnetPill.classList.toggle('is-cooldown', mcd > 0.02);
      set('magnetText', mcd > 0.02 ? `${mcd.toFixed(1)}s` : '자석');
    }

    if (el.overdrivePill) {
      const hasOD = (upgrades.remoteOverdrive || 0) >= 1;
      el.overdrivePill.style.display = hasOD ? 'inline-flex' : 'none';
      const ocd = p.overdriveCooldown || 0;
      el.overdrivePill.classList.toggle('is-cooldown', ocd > 0.05);
      set('overdriveText', ocd > 0.05 ? `${Math.ceil(ocd)}s` : '폭주');
    }

    // 4. 크로스헤어 & 프롬프트
    const target = p.targetInfo;
    if (this.elCrosshairDot && this.elCrosshairPrompt) {
      if (target && target.prompt) {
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

    const held = p.heldSnowballId ? snowballPool.getById(p.heldSnowballId) : null;
    if (this.elHeatVignette) {
      this.elHeatVignette.classList.toggle('is-hot', Boolean(held && (held.getHeatRatio() >= 0.7 || held.isOvercharged())));
    }

    // 5. 하단 중앙 소형 기계 6칸 핫바 (가방에 든 수 / 보유 수) & 배치 모드 스트립
    const bm = sim.buildMode;
    {
      const activeSlot = bm.getSelectedSlot();
      CH1_MACHINES.forEach((m, i) => {
        const slotEl = this.hotbarSlots[i];
        const unlocked = isMachineUnlocked(m.id, upgrades);
        const owned = sim.machines.owned[m.id] || 0;
        const stock = unlocked ? sim.machines.getStock(m.id) : 0;
        const text = !unlocked ? m.short : owned === 0 ? '제작 필요' : `${stock} / ${owned}`;
        const countEl = slotEl.lastElementChild;
        if (countEl.textContent !== text) countEl.textContent = text;
        slotEl.classList.toggle('is-locked', !unlocked);
        slotEl.classList.toggle('is-selected', activeSlot === i + 1);
        slotEl.classList.toggle('is-empty', unlocked && stock <= 0);
      });

      if (this.elBuildStrip) {
        if (bm.active && bm.selectedType) {
          const def = getMachineDef(bm.selectedType);
          const pv = bm.preview;
          const linkOk = pv.link?.connected !== false;
          let status = pv.valid ? '설치 가능' : '설치 불가';
          if (pv.valid && pv.link) status = linkOk ? `배관 연결 가능 (${Math.round(pv.link.distM)} m)` : `배관이 닿지 않음 (${Math.round(pv.link.distM)} / ${getRelayLinkRange(upgrades.relay_range || 0)} m)`;
          const html = `${def.name} (${bm.getYawDeg()}°) · ${status} · <kbd>Q/E/R</kbd> 15° 회전 · <kbd>좌클릭</kbd> 배치 · <kbd>우클릭/ESC</kbd> 취소`;
          if (html !== this._lastBuildStrip) {
            this._lastBuildStrip = html;
            this.elBuildStrip.innerHTML = html;
          }
          this.elBuildStrip.classList.add('is-visible');
          this.elBuildStrip.classList.toggle('is-valid', pv.valid && linkOk);
          this.elBuildStrip.classList.toggle('is-invalid', !pv.valid || !linkOk);
        } else {
          this.elBuildStrip.classList.remove('is-visible', 'is-valid', 'is-invalid');
        }
      }
    }

    document.querySelectorAll('[data-fit]').forEach((node) => this._fit(node));
  }
}
