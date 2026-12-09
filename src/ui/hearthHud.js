/**
 * 하단 중앙 가로형 화로 HUD (assets/ui/ui_hearth_bar.png).
 * 가운데 유리관: 현재 화력(좌->우) + 예고 화력, 오른쪽 원형 소켓: [Q] 폭염 파동 충전 링.
 * 관·소켓 자리는 style.css의 .hb-slot / .hb-socket이 그림 비율(4:1) 기준 %로 맞춤
 */

import { loadUiImage } from './frameImage.js?v=42';

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const RING_R = 44; // 소켓 SVG(100x100) 안 링 반지름

const MARKUP = `
  <img class="hb-frame" alt="" draggable="false" />
  <div class="hb-slot">
    <div class="hb-target" data-el="target"></div>
    <div class="hb-fill" data-el="fill"></div>
    <span id="hh-heat-text" class="hb-text hb-heat-text" data-el="heatText">0%</span>
  </div>
  <div class="hb-socket">
    <svg class="hb-ring" viewBox="0 0 100 100" aria-hidden="true">
      <circle class="hb-ring-track" cx="50" cy="50" r="${RING_R}" />
      <circle class="hb-ring-fill" data-el="ring" cx="50" cy="50" r="${RING_R}" pathLength="100" />
    </svg>
    <span id="hh-wave-text" class="hb-text hb-wave-text" data-el="waveText"></span>
  </div>`;

export class HearthHud {
  constructor(root) {
    this.root = root;
    root.innerHTML = MARKUP;
    this.el = {};
    root.querySelectorAll('[data-el]').forEach((node) => { this.el[node.dataset.el] = node; });
    this.heat = 0;
    this.target = 0;
    this.wave = 0;
    this.lastAt = 0;
    // 실패하면 loadUiImage가 화면에 오류를 띄움 (대체 그림 없음)
    loadUiImage('ui_hearth_bar.png', (image) => { root.querySelector('.hb-frame').src = image.src; });
  }

  update({ currentHeat, targetHeat, waveRatio, isWaveReady, isWaveLocked, isOverburn, residual = 0 }) {
    const now = performance.now();
    const follow = 1 - Math.exp(-0.014 * Math.min(100, now - this.lastAt));
    this.lastAt = now;
    const shownHeat = residual > 0 ? residual : currentHeat; // 연료 0이면 관도 잔열만큼 채움
    this.heat += (shownHeat - this.heat) * follow;
    this.target += (targetHeat - this.target) * follow;
    this.wave += (waveRatio - this.wave) * follow;
    const { el, root } = this;

    el.fill.style.width = `${(clamp01(this.heat) * 100).toFixed(2)}%`;
    el.target.style.width = `${(clamp01(Math.max(this.target, this.heat)) * 100).toFixed(2)}%`;
    root.classList.toggle('has-target', targetHeat > currentHeat + 0.02);
    root.classList.toggle('is-overburn', isOverburn);
    root.classList.toggle('is-wave-ready', isWaveReady);
    root.classList.toggle('is-wave-locked', isWaveLocked);
    // 연료가 바닥난 뒤에는 꺼져 가는 잔열을 대신 보여줌 (잉걸불 색)
    root.classList.toggle('is-residual', residual > 0);

    el.ring.style.strokeDashoffset = (100 * (1 - (isWaveReady ? 1 : clamp01(this.wave)))).toFixed(2);
    const heatText = `${Math.round(shownHeat * 100)}%`;
    const waveText = isWaveLocked ? '' : isWaveReady ? 'Q' : `${Math.min(99, Math.floor(waveRatio * 100))}%`;
    if (el.heatText.textContent !== heatText) el.heatText.textContent = heatText;
    if (el.waveText.textContent !== waveText) el.waveText.textContent = waveText;
  }

  /** 풀무 1회: 관 속 불이 번쩍 */
  flashHeat(pumpCount) {
    this.el.fill.animate([{ filter: `brightness(${1.3 + 0.08 * pumpCount})` }, { filter: 'brightness(1)' }], { duration: 260, easing: 'ease-out' });
  }

  /** 송진 파열로 폭염 링이 톡 차오름 */
  flashWave() {
    this.el.ring.animate([{ filter: 'brightness(1.9)' }, { filter: 'brightness(1)' }], { duration: 340, easing: 'ease-out' });
  }
}
