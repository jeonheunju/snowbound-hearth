/**
 * SNOWBOUND HEARTH — Application Entry, Loop & Input Bindings
 * Reference: docs/04_ARCHITECTURE_AND_QA_SPEC.md
 */

import { GameController } from './game.js?v=2';
import { GameRenderer } from './render.js?v=2';
import { GameUI } from './ui.js?v=2';
import { audio } from './audio.js?v=2';

const canvas = document.getElementById('game-canvas');
const game = new GameController();

// 저장 데이터가 있으면 복원
game.loadFromStorage();

const renderer = new GameRenderer(canvas, game);
const ui = new GameUI(game, {
  onRequestHeatWave: () => {
    if (game.triggerHeatWave(renderer.pointerWorld.x, renderer.pointerWorld.z)) {
      audio.playHeatWave();
    }
  },
});

// 자동 검증(test/qa.mjs) 및 디버깅용 전역 핸들 노출
window.__SNOWBOUND__ = { game, renderer, ui, audio };

// 포인터 조준 및 드래그 슬라이스 / 원클릭 타격 바인딩
let pointerDownPos = null;
let dragTriggeredStrike = false;

window.addEventListener('pointermove', (e) => {
  renderer.updatePointerFromClient(e.clientX, e.clientY);

  // 모탕 위를 드래그로 가로질러 베는 동작도 1타격으로 자연스럽게 지원 (연타 강요 없음)
  if (pointerDownPos && !dragTriggeredStrike) {
    const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
    if (dist >= 28) {
      const target = renderer.pickActionTarget(e.clientX, e.clientY);
      if (target.type === 'chop') {
        dragTriggeredStrike = true;
        game.strikeLog(game.state.choppingBlock.aimAngle);
      }
    }
  }
});

canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  audio.init();
  pointerDownPos = { x: e.clientX, y: e.clientY };
  dragTriggeredStrike = false;

  const target = renderer.pickActionTarget(e.clientX, e.clientY);
  if (target.type === 'prop') {
    if (game.collectYardProp(target.propId)) {
      audio.playForgeClang();
    }
    pointerDownPos = null;
  }
});

window.addEventListener('pointerup', (e) => {
  if (!pointerDownPos) return;
  const start = pointerDownPos;
  pointerDownPos = null;

  if (dragTriggeredStrike) return;

  const moveDist = Math.hypot(e.clientX - start.x, e.clientY - start.y);
  if (moveDist < 28) {
    const target = renderer.pickActionTarget(e.clientX, e.clientY);
    if (target.type === 'chop') {
      game.strikeLog(game.state.choppingBlock.aimAngle);
    }
  }
});

// 키보드 단축키 ([TAB] 업그레이드 드로어, [SPACE] 폭염 방출, [1~4] 분할 프로토타입 테스트)
window.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') {
    e.preventDefault();
    ui.toggleDrawer();
  } else if (e.code === 'Space') {
    e.preventDefault();
    if (game.triggerHeatWave(renderer.pointerWorld.x, renderer.pointerWorld.z)) {
      audio.playHeatWave();
    }
  } else if (e.key === '1') {
    game.setPrototypeSplitOverride(0);
    ui._syncProtoActiveButtons();
  } else if (e.key === '2') {
    game.setPrototypeSplitOverride(1);
    ui._syncProtoActiveButtons();
  } else if (e.key === '3') {
    game.setPrototypeSplitOverride(3);
    ui._syncProtoActiveButtons();
  } else if (e.key === '4') {
    game.spawnNextLog(true);
    ui.spawnBanner('거대 황금 고목 등장! 결에 맞춰 절단하세요', true);
  }
});

window.addEventListener('resize', () => {
  renderer.onResize();
});

// 10초마다 자동 저장 및 탭 종료 시 저장
let saveAccumSec = 0;
window.addEventListener('beforeunload', () => {
  game.saveToStorage();
});

// 메인 게임 루프
let lastTime = performance.now();
let stokeSoundCooldown = 0;

function animate(now) {
  const dt = Math.min(0.1, (now - lastTime) / 1000);
  lastTime = now;

  game.update(dt, renderer.pointerWorld);

  stokeSoundCooldown = Math.max(0, stokeSoundCooldown - dt);
  const events = game.consumeEvents();
  for (const ev of events) {
    if (ev.type === 'log_hit') {
      audio.playThud();
    } else if (ev.type === 'log_split') {
      if (ev.isCrit) audio.playCritSplit(ev.pieceCount);
      else audio.playChop(ev.pieceCount);
    } else if (ev.type === 'piece_stoked') {
      if (stokeSoundCooldown <= 0) {
        audio.playStokeFire(ev.isCrit);
        stokeSoundCooldown = 0.055;
      }
    }
    renderer.handleGameEvent(ev);
    ui.handleGameEvent(ev);
  }

  renderer.render(dt);
  ui.update();

  saveAccumSec += dt;
  if (saveAccumSec >= 10) {
    saveAccumSec = 0;
    game.saveToStorage();
  }

  requestAnimationFrame(animate);
}

requestAnimationFrame(animate);
