/**
 * SNOWBOUND HEARTH — 시작 화면 (키아트 + 시작하기 / 이어하기)
 * 시작하면 요소를 통째로 지워서 3D 화면 위에 아무것도 남기지 않는다.
 */

const CONFIRM_MS = 3500;

export class TitleScreen {
  /** onStart: 버튼을 누른 그 순간에 불린다 (마우스 잠금과 소리는 클릭 안에서만 켤 수 있다) */
  constructor({ hasSave, onStart, onNewGame }) {
    this.root = document.getElementById('title-screen');
    this.status = document.getElementById('title-status');
    this.btnContinue = document.getElementById('btn-continue');
    this.btnStart = document.getElementById('btn-start');
    this.hasSave = hasSave;
    this.onStart = onStart;
    this.onNewGame = onNewGame;
    this.isOpen = true;
    this._armed = false;

    this.btnContinue.addEventListener('click', () => this._begin());
    this.btnStart.addEventListener('click', () => {
      if (this.hasSave && !this._armed) {
        this._arm();
        return;
      }
      if (this.hasSave) this.onNewGame();
      this._begin();
    });
  }

  /** 저장된 진행을 지우기 전에 한 번 더 묻는다 */
  _arm() {
    this._armed = true;
    this.btnStart.textContent = '저장을 지우고 처음부터 (한 번 더 누르기)';
    setTimeout(() => {
      this._armed = false;
      this.btnStart.textContent = '처음부터 시작하기';
    }, CONFIRM_MS);
  }

  /** 게임이 다 준비되면 버튼을 보여 준다 */
  setReady() {
    this.status.hidden = true;
    this.btnContinue.hidden = !this.hasSave;
    this.btnStart.hidden = false;
    if (this.hasSave) this.btnStart.textContent = '처음부터 시작하기';
    this.btnStart.classList.toggle('is-primary', !this.hasSave);
    (this.hasSave ? this.btnContinue : this.btnStart).focus({ preventScroll: true });
  }

  _begin() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.root.remove();
    this.onStart();
  }
}
