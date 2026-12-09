/**
 * 상단 손그림 HUD 2종: 좌측 자원 바(ui_top_left_hud.png), 중앙 해빙 진행도(ui_top_center_hud.png)
 */

import { BALANCE, getMaterialCounts, getMaxCarryFirewood, getMaxCarryTrunks } from '../data/balance.js?v=40';
import { canAffordUpgrade, UPGRADES } from '../data/upgrades.js?v=40';

const RATE_WINDOW_SEC = 4;
const RATE_SAMPLE_SEC = 0.25;
const NOTICE_MS = 4000;

/** 1,000부터는 1.2k처럼 짧게. 가진 것보다 많아 보이지 않게 버림 */
function shortCount(value) {
  const n = Math.floor(value || 0);
  if (n < 1000) return `${n}`;
  const [unit, suffix] = n < 1e6 ? [1e3, 'k'] : [1e6, 'm'];
  const scaled = n / unit;
  return `${scaled < 10 ? Math.floor(scaled * 10) / 10 : Math.floor(scaled)}${suffix}`;
}

export class TopHud {
  constructor() {
    this.root = document.querySelector('.top-center-hud');
    this.resources = document.querySelector('.top-resources');
    this.el = {};
    document.querySelectorAll('[data-top]').forEach((node) => { this.el[node.dataset.top] = node; });
    this.fitted = new Map();
    this.samples = [];
    this.gateNoticed = false;
  }

  /** 평소 숨겨 둔 아래 칸을 잠깐 펼쳐 알림 */
  showNotice(text) {
    this.el.goal.textContent = text;
    this.root.classList.add('is-notice');
    clearTimeout(this.noticeTimeout);
    this.noticeTimeout = setTimeout(() => this.root.classList.remove('is-notice'), NOTICE_MS);
  }

  /** 최근 몇 초 동안 녹은 면적의 평균 (m²/s) */
  _getMeltRate({ elapsedSec, world }) {
    const area = world.remainingSnowAreaM2 || 0;
    const last = this.samples.at(-1);
    if (last && elapsedSec < last.t) this.samples.length = 0;
    if (!this.samples.length || elapsedSec - last.t >= RATE_SAMPLE_SEC) this.samples.push({ t: elapsedSec, area });
    while (this.samples.length > 2 && elapsedSec - this.samples[0].t > RATE_WINDOW_SEC) this.samples.shift();
    const [first] = this.samples;
    const span = this.samples.at(-1).t - first.t;
    return span > 0 ? Math.max(0, (first.area - this.samples.at(-1).area) / span) : 0;
  }

  /** 칸보다 내용이 길면 무쇠 테두리를 넘지 않게 줄임. 내용이나 칸 너비가 바뀔 때만 다시 잼 */
  _fit(node) {
    const key = `${node.textContent}|${node.clientWidth}|${node.querySelectorAll('[hidden]').length}`;
    if (this.fitted.get(node) === key) return;
    this.fitted.set(node, key);
    node.style.setProperty('--fit', 1);
    if (node.scrollWidth > node.clientWidth) node.style.setProperty('--fit', (node.clientWidth / node.scrollWidth) * 0.98);
  }

  update(state, canRebuild, { power, radius }) {
    const { el } = this;
    const { player: p, resources, hearth, world, upgrades, relics, stats } = state;
    const set = (name, text) => { if (el[name].textContent !== text) el[name].textContent = text; };

    // 좌측: 손에 든 원목·토막, 모아 둔 장작, 얻은 적 있는 재료
    const rounds = p.carryRounds?.length || 0;
    const trunks = p.carryTrunks.length;
    const firewood = p.carryFirewood.length;
    set('trunks', `${trunks}`);
    set('rounds', `${rounds}`);
    set('firewood', shortCount(resources.firewood));
    for (const [id, amount] of Object.entries(getMaterialCounts(state))) {
      set(id, shortCount(amount));
      el[id].parentElement.hidden = amount < 1 && !stats.foundMaterials.includes(id);
    }

    let carry = `${trunks}/${getMaxCarryTrunks(upgrades.haul_capacity, relics)}`;
    if (rounds > 0) carry = `${rounds}/1`;
    else if (firewood > 0) carry = `${firewood}/${getMaxCarryFirewood(upgrades.haul_capacity, relics)}`;
    set('carry', carry);
    el.carry.classList.toggle('is-held', trunks + rounds + firewood > 0);
    el.forge.classList.toggle('is-ready', canRebuild || UPGRADES.some((def) => canAffordUpgrade(def, state)));

    // 중앙: 구역, 해빙 게이지
    set('title', BALANCE.zones[world.unlockedZone - 1].shortName);
    const pct = world.thawRatio * 100;
    el.thawFill.style.width = `${pct.toFixed(2)}%`;
    el.thawFill.classList.toggle('is-empty', pct <= 0.05);
    set('pct', `${pct.toFixed(1)}%`);
    // 4초 평균을 원 넓이의 15%로 제한. 화력이 0이면 바로 0
    if (power <= 0) this.samples.length = 0;
    const rate = power > 0 ? Math.min(this._getMeltRate(state), Math.PI * radius * radius * BALANCE.hearth.meltRateCapRatio) : 0;
    set('rate', `+${rate.toFixed(1)}/s`);
    el.rate.style.setProperty('--heat', `${Math.round(Math.min(1, hearth.currentHeat) * 100)}%`);

    const isGateOpen = hearth.stage >= 5 && !world.escaped && world.gateIceRatio <= 0.12;
    if (isGateOpen && !this.gateNoticed) this.showNotice('북쪽 관문 열림!');
    this.gateNoticed = isGateOpen;

    document.querySelectorAll('[data-fit]').forEach((node) => this._fit(node));
  }
}
