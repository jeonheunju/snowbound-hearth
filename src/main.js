/**
 * SNOWBOUND HEARTH v2 — First-Person PointerLock Input, WASD Loop & Audio Routing
 * Reference: docs/04_ARCHITECTURE_AND_QA_SPEC.md
 */

import { GameController } from './game.js?v=15';
import { GameRenderer } from './render.js?v=15';
import { GameUI } from './ui.js?v=15';
import { audio } from './audio.js?v=15';
import { PLAYER } from './config.js?v=15';

const canvas = document.getElementById('game-canvas');
const game = new GameController();

game.loadFromStorage();

const renderer = new GameRenderer(canvas, game);
const ui = new GameUI(game, {
  onRequestPointerLock: () => {
    requestLock();
  },
  onShakeStrengthChange: (ratio) => {
    renderer.setShakeStrength(ratio);
  },
});

window.__SNOWBOUND__ = { game, renderer, ui, audio };
window.__THREE_GAME_DIAGNOSTICS__ = () => renderer.getDiagnostics();

// 이동 및 액션 입력 상태
const input = {
  forward: false,
  backward: false,
  left: false,
  right: false,
  sprint: false,
  jump: false,
};

let swingHeld = false;
let fallbackDragLook = false;
let lastPointerPos = { x: 0, y: 0 };

function requestLock() {
  audio.init();
  if (!ui.drawerOpen && document.pointerLockElement !== canvas && canvas.requestPointerLock) {
    try {
      const maybePromise = canvas.requestPointerLock();
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {
          ui.overlayDismissed = true;
          ui.setPointerLocked(false);
        });
      }
    } catch {
      ui.overlayDismissed = true;
      ui.setPointerLocked(false);
    }
  }
}

document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  ui.setPointerLocked(locked);
  if (!locked) {
    swingHeld = false;
  }
});

canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
});

canvas.addEventListener('mousedown', (e) => {
  if (ui.drawerOpen || ui.isModalOpen()) return;
  audio.init();

  if (e.button === 0) {
    if (game.state.minigame?.active) {
      game.performPrimarySwing();
      return;
    }
    if (document.pointerLockElement !== canvas) {
      requestLock();
      fallbackDragLook = true;
      lastPointerPos = { x: e.clientX, y: e.clientY };
    }
    swingHeld = true;
    game.performPrimarySwing();
  } else if (e.button === 2) {
    game.performInteract();
  }
});

window.addEventListener('mouseup', (e) => {
  if (e.button === 0) {
    swingHeld = false;
    fallbackDragLook = false;
  }
});

window.addEventListener('mousemove', (e) => {
  if (ui.drawerOpen || ui.isModalOpen() || game.state.minigame?.active) return;
  const sens = PLAYER.mouseSensitivity * (ui.mouseSensScale || 1.0);
  if (document.pointerLockElement === canvas) {
    game.rotateLook(-e.movementX * sens, -e.movementY * sens);
  } else if (fallbackDragLook) {
    const dx = e.clientX - lastPointerPos.x;
    const dy = e.clientY - lastPointerPos.y;
    lastPointerPos = { x: e.clientX, y: e.clientY };
    game.rotateLook(-dx * sens, -dy * sens);
  }
});

window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape') {
    e.preventDefault();
    if (game.state.minigame?.active) {
      game.exitBlockMinigame();
    } else if (ui.drawerOpen) {
      ui.toggleDrawer(false);
    } else if (ui.settingsModalOpen) {
      ui.toggleSettings(false);
    } else if (!ui.isModalOpen()) {
      ui.toggleSettings(true);
    }
    return;
  }

  if (ui.isModalOpen() || ui.drawerOpen) return;

  switch (e.code) {
    case 'KeyW':
    case 'ArrowUp':
      input.forward = true;
      break;
    case 'KeyS':
    case 'ArrowDown':
      input.backward = true;
      break;
    case 'KeyA':
    case 'ArrowLeft':
      input.left = true;
      break;
    case 'KeyD':
    case 'ArrowRight':
      input.right = true;
      break;
    case 'ShiftLeft':
    case 'ShiftRight':
      input.sprint = true;
      break;
    case 'Space':
      e.preventDefault();
      input.jump = true;
      break;
    case 'KeyE':
      e.preventDefault();
      game.performInteract();
      break;
    case 'KeyQ':
      e.preventDefault();
      if (game.triggerHeatWave()) {
        audio.playHeatWave();
      }
      break;
    case 'KeyB':
      e.preventDefault();
      if (game.placeBeacon()) {
        audio.playForgeClang();
      }
      break;
    default:
      break;
  }
});

window.addEventListener('keyup', (e) => {
  switch (e.code) {
    case 'KeyW':
    case 'ArrowUp':
      input.forward = false;
      break;
    case 'KeyS':
    case 'ArrowDown':
      input.backward = false;
      break;
    case 'KeyA':
    case 'ArrowLeft':
      input.left = false;
      break;
    case 'KeyD':
    case 'ArrowRight':
      input.right = false;
      break;
    case 'ShiftLeft':
    case 'ShiftRight':
      input.sprint = false;
      break;
    case 'Space':
      input.jump = false;
      break;
    default:
      break;
  }
});

window.addEventListener('blur', () => {
  input.forward = false;
  input.backward = false;
  input.left = false;
  input.right = false;
  input.sprint = false;
  input.jump = false;
  swingHeld = false;
  fallbackDragLook = false;
});

window.addEventListener('resize', () => {
  renderer.onResize();
});

window.addEventListener('beforeunload', () => {
  game.saveToStorage();
});

let lastTime = performance.now();
let saveAccumSec = 0;
let stokeSoundCooldown = 0;

function animate(now) {
  const dt = Math.min(0.1, (now - lastTime) / 1000);
  lastTime = now;

  // 좌클릭 홀드 시 일정 리듬 자동 연속 스윙 (광클 방지, 탑뷰 미니게임 중 제외)
  if (swingHeld && !ui.drawerOpen && !ui.isModalOpen() && !game.state.minigame?.active && game.state.player.swingCooldown <= 0) {
    game.performPrimarySwing();
  }

  game.update(dt, input);

  stokeSoundCooldown = Math.max(0, stokeSoundCooldown - dt);
  const events = game.consumeEvents();
  for (const ev of events) {
    if (ev.type === 'axe_swing_start') {
      audio.playSwingWhoosh(ev.mode);
    } else if (ev.type === 'footstep') {
      audio.playFootstep(ev.surface);
    } else if (ev.type === 'axe_hit') {
      if (ev.kind === 'stone' || ev.kind === 'scrap') {
        audio.playMineralStrike(ev.kind, false);
      } else if (ev.isGlance) {
        audio.playGlanceBounce();
      } else {
        audio.playThud(ev);
      }
    } else if (ev.type === 'axe_bounce') {
      audio.playGlanceBounce();
    } else if (ev.type === 'prop_broken') {
      audio.playMineralStrike(ev.propType, true);
    } else if (ev.type === 'tree_falling') {
      audio.playTreeFall();
    } else if (ev.type === 'tree_landed') {
      audio.playTreeLanded();
    } else if (ev.type === 'trunk_bucked') {
      audio.playChop(ev.count || 2, ev);
    } else if (ev.type === 'stump_cleared') {
      if (ev.dropType === 'resin') audio.playCritSplit(4, ev);
      else audio.playChop(4, ev);
    } else if (ev.type === 'round_split') {
      if (ev.isCrit) audio.playCritSplit(ev.pieceCount, ev);
      else audio.playChop(ev.pieceCount, ev);
    } else if (ev.type === 'block_round_refilled') {
      audio.playDrop();
    } else if (ev.type === 'pickup') {
      audio.playPickup();
    } else if (ev.type === 'drop') {
      audio.playDrop();
    } else if (ev.type === 'canister_exploded') {
      audio.playExplosion();
    } else if (ev.type === 'steel_smelted' || ev.type === 'relic_chosen' || ev.type === 'hearth_rebuilt') {
      audio.playForgeClang();
    } else if (ev.type === 'crate_opened') {
      audio.playCritSplit(4);
      swingHeld = false;
      fallbackDragLook = false;
      input.forward = input.backward = input.left = input.right = input.sprint = input.jump = false;
      if (document.pointerLockElement) document.exitPointerLock();
    } else if (ev.type === 'game_escaped') {
      audio.playForgeClang();
      swingHeld = false;
      fallbackDragLook = false;
      input.forward = input.backward = input.left = input.right = input.sprint = input.jump = false;
      if (document.pointerLockElement) document.exitPointerLock();
    } else if (ev.type === 'open_forge_modal') {
      swingHeld = false;
      fallbackDragLook = false;
      input.forward = input.backward = input.left = input.right = input.sprint = input.jump = false;
      if (document.pointerLockElement) document.exitPointerLock();
    } else if (ev.type === 'game_reset') {
      swingHeld = false;
      fallbackDragLook = false;
      input.forward = input.backward = input.left = input.right = input.sprint = input.jump = false;
      if (document.pointerLockElement) document.exitPointerLock();
    } else if (ev.type === 'piece_stoked') {
      if (stokeSoundCooldown <= 0) {
        audio.playStokeFire(ev.isCrit);
        stokeSoundCooldown = 0.06;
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
