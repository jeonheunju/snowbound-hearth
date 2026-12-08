/**
 * 상단 손그림 HUD 2종: 좌측 자원 바(ui_top_left_hud.png), 중앙 해빙 진행도(ui_top_center_hud.png)
 */

import {
  getBellowsMeltMultiplier,
  getHearthStageSpec,
  getMaxCarryFirewood,
  getMaxCarryTrunks,
  getSmolderingLogs,
} from '../data/balance.js?v=36';
import { canAffordUpgrade, CURRENCY_LABELS, UPGRADES } from '../data/upgrades.js?v=36';

const RATE_WINDOW_SEC = 4;
const RATE_SAMPLE_SEC = 0.25;

const count = (v) => Math.floor(v || 0).toLocaleString();

/** 지금 켜져 있는 보너스·이벤트 문구 */
function getActiveEvents({ hearth, world }) {
  if (hearth.stage >= 5 && !world.escaped && world.gateIceRatio <= 0.12) return ['설산 관문 해빙 완료! 북쪽으로 걸어서 탈출하세요'];
  const smoldering = getSmolderingLogs(hearth).length > 0;
  return [
    hearth.heatWaveTimer > 0 && `폭염 파동 ${hearth.heatWaveTimer.toFixed(1)}s`,
    hearth.bellowsTimer > 0 && `백열 연소 x${getBellowsMeltMultiplier(hearth.bellowsTimer).toFixed(1)} ${hearth.bellowsTimer.toFixed(1)}s`,
    smoldering && '장작에 불붙는 중',
    hearth.igniteTimer > 0 && `점화 ${Math.ceil(hearth.igniteTimer)}s`,
    hearth.tinderTimer > 0 && `연료 절약 ${Math.ceil(hearth.tinderTimer)}s`,
    hearth.oakAfterglowTimer > 0 && `참나무 잔열 ${Math.ceil(hearth.oakAfterglowTimer)}s`,
  ].filter(Boolean);
}

function getNextGoal(state, { can, def }) {
  if (!def) return `다음 목표: 북쪽 관문 빙벽 녹이기 ${Math.round((1 - state.world.gateIceRatio) * 100)}%`;
  if (can) return `강화소에서 ${def.name} 개축 가능!`;
  const costs = Object.entries(def.costs).map(([k, amt]) => `${CURRENCY_LABELS[k]} ${count(state.resources[k])}/${count(amt)}`);
  if (def.requiresStones) costs.unshift(`앞마당 돌 ${state.hearth.yardStonesCollected}/${def.requiresStones}`);
  return `다음 ${def.name}: ${costs.join(' · ')}`;
}

export class TopHud {
  constructor() {
    this.el = {};
    document.querySelectorAll('[data-top]').forEach((node) => { this.el[node.dataset.top] = node; });
    this.fitted = new Map();
    this.samples = [];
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

  /** 칸보다 글이 길면 무쇠 테두리를 넘지 않게 글자만 줄임. 글이나 칸 너비가 바뀔 때만 다시 잼 */
  _fit(node) {
    const key = `${node.textContent}|${node.clientWidth}`;
    if (this.fitted.get(node) === key) return;
    this.fitted.set(node, key);
    node.style.setProperty('--fit', 1);
    if (node.scrollWidth > node.clientWidth) node.style.setProperty('--fit', (node.clientWidth / node.scrollWidth) * 0.98);
  }

  update(state, { power, radius }, rebuildCheck) {
    const { el } = this;
    const { player: p, resources, hearth, world, upgrades, relics } = state;
    const set = (name, text) => { if (el[name].textContent !== text) el[name].textContent = text; };

    // 좌측: 손에 든 원목·토막, 모아 둔 장작
    const rounds = p.carryRounds?.length || 0;
    const trunks = p.carryTrunks.length;
    const firewood = p.carryFirewood.length;
    set('trunks', `${trunks}`);
    set('rounds', `${rounds}`);
    set('firewood', count(resources.firewood));
    let carry = `운반 ${trunks}/${getMaxCarryTrunks(upgrades.haul_capacity, relics)}`;
    if (rounds > 0) carry = `토막 ${rounds}/1`;
    else if (firewood > 0) carry = `장작 ${firewood}/${getMaxCarryFirewood(upgrades.haul_capacity, relics)}`;
    set('carry', carry);
    el.carry.classList.toggle('is-held', trunks + rounds + firewood > 0);
    const hasSteel = hearth.stage >= 4 || resources.steel > 0;
    set('materials', `고철 ${count(resources.scrap)}${hasSteel ? ` · 강철 ${count(resources.steel)}` : ''} · 송진 ${count(resources.resin)}`);
    el.forge.classList.toggle('is-ready', rebuildCheck.can || UPGRADES.some((def) => canAffordUpgrade(def, state)));

    // 중앙: 단계, 해빙 게이지, 목표
    set('title', `STAGE ${hearth.stage} · ${getHearthStageSpec(hearth.stage).name}`);
    const pct = world.thawRatio * 100;
    el.thawFill.style.width = `${pct.toFixed(2)}%`;
    set('area', `남은 설원 ${count(Math.round(world.remainingSnowAreaM2 || 0))} m²`);
    set('pct', `(해빙 ${pct.toFixed(1)}%)`);
    set('rate', `+${this._getMeltRate(state).toFixed(1)} m²/s`);
    el.rate.style.setProperty('--heat', `${Math.round(Math.min(1, hearth.currentHeat) * 100)}%`);
    set('heat', `반경 ${radius.toFixed(1)}m · 화력 ${power.toFixed(1)}`);
    const events = getActiveEvents(state);
    set('goal', events.length > 0 ? events.join(' · ') : getNextGoal(state, rebuildCheck));
    el.goal.classList.toggle('is-event', events.length > 0 || rebuildCheck.can);

    document.querySelectorAll('[data-fit]').forEach((node) => this._fit(node));
  }
}
