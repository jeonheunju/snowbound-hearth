/**
 * 라디오 블랙박스 자막 바: 화면 하단 중앙에 2~3줄이 떴다가 사라진다.
 * 조작을 막지 않으며, 여러 기록이 겹치면 차례로 보여 준다. 시간은 게임 루프가 흘려보낸다 (일시정지 중에는 멈춘다).
 */

import { BALANCE } from '../data/balance.js?v=76';
import { BLACKBOX_LOGS, getBlackboxLog } from '../data/blackboxLogs.js?v=76';

export class RadioLogUI {
  /** onSpeak(sec): 자막이 새로 뜰 때 (치직거리는 소리와 램프) */
  constructor(onSpeak) {
    this.onSpeak = onSpeak;
    this.root = document.getElementById('radio-log');
    this.elTitle = this.root.querySelector('.radio-log-title');
    this.elLines = this.root.querySelector('.radio-log-lines');
    this.queue = [];
    this.leftSec = 0;
  }

  handleEvent(ev) {
    if (ev.type === 'blackbox_unlocked') {
      this.queue.push(this._logEntry(ev.id));
    } else if (ev.type === 'radio_read') {
      this._show(ev.kind === 'log'
        ? this._logEntry(ev.id)
        : { title: `다음 단서 · 기록 ${ev.foundCount}/${ev.totalCount}`, lines: [ev.text, ev.direction].filter(Boolean) });
    } else if (ev.type === 'game_reset') {
      this.queue.length = 0;
      this._hide();
    }
  }

  _logEntry(id) {
    const log = getBlackboxLog(id);
    return { title: `블랙박스 ${Number(id.slice(4, 6))}/${BLACKBOX_LOGS.length} · ${log.title}`, lines: log.lines };
  }

  _show({ title, lines }) {
    this.elTitle.textContent = title;
    this.elLines.replaceChildren(...lines.map((text) => {
      const p = document.createElement('p');
      p.textContent = text;
      return p;
    }));
    this.leftSec = BALANCE.blackbox.showSec;
    this.root.classList.remove('is-visible');
    void this.root.offsetWidth; // 잡음 애니메이션을 처음부터 다시
    this.root.classList.add('is-visible');
    document.body.classList.add('has-radio-log');
    this.onSpeak(this.leftSec);
  }

  _hide() {
    this.leftSec = 0;
    this.root.classList.remove('is-visible');
    document.body.classList.remove('has-radio-log');
  }

  update(dt) {
    if (this.leftSec > 0) {
      this.leftSec -= dt;
      if (this.leftSec <= 0) this._hide();
    } else if (this.queue.length > 0) {
      this._show(this.queue.shift());
    }
  }
}
