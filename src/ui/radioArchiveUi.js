/**
 * SNOWBOUND HEARTH — 라디오 블랙박스 단말기 화면
 * 왼쪽에서 찾은 기록을 고르면 오른쪽에 글과 낡은 현장 사진이 나온다. 맨 위는 아직 못 찾은 다음 기록의 단서.
 */

import { BLACKBOX_LOGS, BLACKBOX_LOG_IDS, getBlackboxLog } from '../data/blackboxLogs.js?v=77';
import { VERSION } from '../config.js?v=77';
import { StationPanel } from './stationPanel.js?v=77';

const CLUE_TAB = 'clue';

export class RadioArchiveUI extends StationPanel {
  constructor(sim) {
    super(sim, 'radio-archive', 'radio');
    this.activeTab = CLUE_TAB;
  }

  /** 열 때마다 가장 최근에 찾은 기록부터 보여 준다 */
  open() {
    this.activeTab = this.sim.state.blackboxLogs.at(-1) || CLUE_TAB;
    super.open();
  }

  renderTabs() {
    const found = this.sim.state.blackboxLogs;
    const item = (tab, label, sub, locked) =>
      `<button type="button" class="archive-item ${tab === this.activeTab ? 'is-active' : ''}" data-tab="${tab}" ${locked ? 'disabled' : ''}><b>${label}</b><small>${sub}</small></button>`;
    return item(CLUE_TAB, '다음 단서', `기록 ${found.length} / ${BLACKBOX_LOGS.length}`, false)
      + BLACKBOX_LOG_IDS.map((id, i) => (found.includes(id)
        ? item(id, getBlackboxLog(id).title, `기록 ${i + 1}`, false)
        : item(id, '수신되지 않음', `기록 ${i + 1}`, true))).join('');
  }

  renderBody() {
    if (this.activeTab === CLUE_TAB) {
      const clue = this.sim.getBlackboxClue();
      return `<div class="archive-text"><h3>다음 단서</h3><p>${clue.text}</p>${clue.direction ? `<p class="archive-direction">${clue.direction}</p>` : ''}</div>`;
    }
    const log = getBlackboxLog(this.activeTab);
    const photo = log.photoPath
      ? `<figure class="archive-photo"><img src="./${log.photoPath}?v=${VERSION}" alt="${log.title} 현장 사진" draggable="false" onerror="this.parentNode.remove()"></figure>`
      : '';
    return `${photo}<div class="archive-text"><h3>${log.title}</h3>${log.lines.map((l) => `<p>${l}</p>`).join('')}</div>`;
  }
}
