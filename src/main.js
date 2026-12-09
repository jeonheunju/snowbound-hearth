/**
 * SNOWBOUND HEARTH v2 — First-Person PointerLock Input, WASD Loop & Audio Routing
 * Reference: docs/04_ARCHITECTURE_AND_QA_SPEC.md
 */

import { GameController } from './game.js?v=46';
import { GameRenderer } from './render.js?v=46';
import { GameUI } from './ui.js?v=46';
import { audio } from './audio.js?v=46';
import { PLAYER, WORLD } from './config.js?v=46';
import { BALANCE, getEffectiveResidual, getHearthHeat, getHeatRatio, getImpactHitstopSec, getHearthStageSpec } from './data/balance.js?v=46';

const canvas = document.getElementById('game-canvas');
const game = new GameController();

game.loadFromStorage();

const urlParams = new URLSearchParams(window.location.search);
const previewStageRaw = urlParams.get('previewStage');
const isStagePreview = previewStageRaw !== null;
if (isStagePreview) {
  const ps = Math.min(5, Math.max(1, Math.floor(Number(previewStageRaw) || 1)));
  game.state.hearth.stage = ps;
  game.state.hearth.currentFuel = getHearthStageSpec(ps).maxFuel * 0.8;
  if (ps === 5) {
    // 보일러 정면에서 전체가 들어오게
    const { dist, pitch } = BALANCE.hearth.boilerView;
    Object.assign(game.state.player, { x: WORLD.hearthPos.x, z: WORLD.hearthPos.z + dist, yaw: Math.PI, pitch });
  }
}

const previewAxeRaw = urlParams.get('previewAxe');
const isAxePreview = previewAxeRaw !== null;
if (isAxePreview) {
  const pa = Math.min(3, Math.max(0, Math.floor(Number(previewAxeRaw) || 0)));
  const previewLevels = [0, 3, 8, 15];
  game.state.upgrades.axe_power = previewLevels[pa];
  if (urlParams.get('fever') === '1') {
    game.state.player.flameAxeFeverTimer = 99;
  }
}

const renderer = new GameRenderer(canvas, game);
const ui = new GameUI(game, {
  onRequestPointerLock: () => {
    requestLock();
  },
  onShakeStrengthChange: (ratio) => {
    renderer.setShakeStrength(ratio);
  },
  onReduceFlashChange: (on) => {
    renderer.reduceFlash = on;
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

// 쿨다운이 끝나기 직전의 클릭을 기억했다가 바로 이어서 휘두름.
// 모탕 작업 모드는 누른 시간이 판정이라 제외 (game.js의 pressBlockWork / releaseBlockWork가 처리)
const SWING_BUFFER_SEC = 0.12;
let swingBufferSec = 0;
let hitstopSec = 0;

let swingHeld = false;
let fallbackDragLook = false;
let lastPointerPos = { x: 0, y: 0 };

// 브라우저는 사용자 입력 뒤에만 소리를 허용함 (ESC는 입력으로 치지 않음)
window.addEventListener('pointerdown', () => audio.unlock(), true);
window.addEventListener('pointerup', () => audio.unlock(), true);
window.addEventListener('keydown', (e) => {
  if (e.code !== 'Escape') audio.unlock();
}, true);
document.addEventListener('visibilitychange', () => audio.setSuspended(document.hidden));

function updateHearthSound(dt) {
  const { hearth, player } = game.state;
  const { x, z } = WORLD.hearthPos;
  const heatRatio = getHeatRatio(hearth);
  const isOverburn = hearth.bellowsTimer > 0;
  audio.updateHearth(dt, {
    heatRatio,
    isOverburn,
    dist: Math.hypot(player.x - x, player.z - z),
    edgeDist: game.snowGrid.getMeltEdgeDistance(player.x, player.z, x, z, getHearthHeat(game.state).radius),
    hasIron: hearth.stage >= BALANCE.heatFx.redHot.fromStage,
    ironStrain: Math.abs((isOverburn ? 1 : heatRatio) - renderer.ironHeat),
    isDead: hearth.currentFuel <= 0 && getEffectiveResidual(hearth.stage, hearth.residualDecaySec) <= 0,
  });
}

function requestLock() {
  audio.init();
  if (!ui.drawerOpen && document.pointerLockElement !== canvas && canvas.requestPointerLock) {
    try {
      const maybePromise = canvas.requestPointerLock();
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {
          ui.setPointerLocked(false);
        });
      }
    } catch {
      ui.setPointerLocked(false);
    }
  }
}

document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  ui.setPointerLocked(locked);
  if (!locked) {
    swingHeld = false;
    // 마우스가 잠긴 상태의 ESC는 keydown 없이 잠금 해제로만 들어옴
    game.exitBlockWork();
  }
});

canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
});

canvas.addEventListener('mousedown', (e) => {
  if (ui.drawerOpen || ui.isModalOpen()) return;
  audio.init();

  if (e.button === 0) {
    // 마우스가 잠기지 않은 상태의 클릭은 잠그기만 하고 휘두르지 않음
    if (document.pointerLockElement !== canvas) {
      requestLock();
      fallbackDragLook = true;
      lastPointerPos = { x: e.clientX, y: e.clientY };
      return;
    }
    if (game.state.blockWork.active) {
      swingHeld = false;
      game.pressBlockWork();
      return;
    }
    swingHeld = true;
    swingBufferSec = game.performPrimarySwing() === null ? SWING_BUFFER_SEC : 0;
  } else if (e.button === 2) {
    game.performInteract();
  }
});

window.addEventListener('mouseup', (e) => {
  if (e.button === 0) {
    swingHeld = false;
    fallbackDragLook = false;
    game.releaseBlockWork();
  }
});

window.addEventListener('mousemove', (e) => {
  if (ui.drawerOpen || ui.isModalOpen()) return;
  const sens = PLAYER.mouseSensitivity * (ui.mouseSensScale || 1.0);
  if (document.pointerLockElement === canvas || game.state.blockWork.active) {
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
    if (game.state.blockWork.active) {
      game.exitBlockWork();
    } else if (ui.drawerOpen) {
      ui.toggleDrawer(false);
    } else if (ui.settingsModalOpen) {
      ui.toggleSettings(false);
    } else if (!ui.isModalOpen()) {
      ui.toggleSettings(true);
    }
    return;
  }

  if (e.code === 'Tab') {
    e.preventDefault();
    if (!e.repeat && !game.state.blockWork.active && (ui.drawerOpen || !ui.isModalOpen())) ui.toggleDrawer();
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
      if (e.repeat) return;
      game.performInteract();
      break;
    case 'KeyG':
      e.preventDefault();
      game.dropCarried();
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
  swingBufferSec = 0;
  fallbackDragLook = false;
  game.cancelBlockCharge();
});

window.addEventListener('resize', () => {
  renderer.onResize();
});

window.addEventListener('beforeunload', () => {
  if (!isStagePreview && !isAxePreview) {
    game.saveToStorage();
  }
});

let lastTime = performance.now();
let saveAccumSec = 0;
let stokeSoundCooldown = 0;

function animate(now) {
  const dt = Math.min(0.1, (now - lastTime) / 1000);
  lastTime = now;

  // 좌클릭 홀드 / 선입력 시 일정 리듬 자동 연속 스윙 (광클 방지, 모탕 작업 모드 제외)
  const canSwing = !ui.drawerOpen && !ui.isModalOpen() && !game.state.blockWork.active;
  if (!canSwing) swingBufferSec = 0;
  if ((swingHeld || swingBufferSec > 0) && canSwing && game.state.player.swingCooldown <= 0) {
    swingBufferSec = 0;
    game.performPrimarySwing({ auto: true });
  }
  // 히트스톱: 남은 정지 시간만큼 월드 시간만 멈춤 (카메라 킥·시점 회전은 계속 진행)
  const frozenSec = Math.min(hitstopSec, dt);
  hitstopSec -= frozenSec;
  const worldDt = dt - frozenSec;
  // 정지 중에 누른 클릭이 사라지지 않게 선입력도 월드 시간으로 셈
  swingBufferSec = Math.max(0, swingBufferSec - worldDt);
  game.update(worldDt, input);

  stokeSoundCooldown = Math.max(0, stokeSoundCooldown - dt);
  const events = game.consumeEvents();
  for (const ev of events) {
    // 타격 프레임 자체도 정지 시간에 포함
    hitstopSec = Math.max(hitstopSec, getImpactHitstopSec(ev) - dt);
    if (ev.strikeGrade) audio.playBlockSlam(BALANCE.chop.blockWork.grades[ev.strikeGrade].weight);
    if (ev.type === 'axe_swing_start') {
      audio.playSwingWhoosh(ev.mode, ev.impactDelay);
    } else if (ev.type === 'block_strike_start') {
      if (ev.grade !== 'over') audio.playSwingWhoosh('overhead_strike', ev.impactDelay);
    } else if (ev.strikeGrade === 'over') {
      audio.playDullThunk();
      if (ev.type === 'round_split') audio.playChop(ev.pieceCount, ev);
    } else if (ev.type === 'footstep') {
      audio.playFootstep(ev.surface);
    } else if (ev.type === 'axe_hit') {
      if (ev.kind === 'stone' || ev.kind === 'scrap') {
        audio.playMineralStrike(ev.kind, false);
      } else if (ev.isGlance) {
        audio.playGlanceBounce();
      } else {
        audio.playThud(ev);
        if (ev.stuck) audio.playAxeStuck();
      }
    } else if (ev.type === 'axe_bounce') {
      audio.playGlanceBounce();
    } else if (ev.type === 'prop_broken') {
      audio.playMineralStrike(ev.propType, true);
    } else if (ev.type === 'beaver_gnaw') {
      const pl = game.state.player;
      const near = Math.max(0, 1 - Math.hypot(ev.x - pl.x, ev.z - pl.z) / BALANCE.beaver.soundFalloffM);
      audio.playBeaverGnaw(BALANCE.beaver.gnawSoundDb, near * near);
    } else if (ev.type === 'tree_falling' && ev.byBeaver) {
      // 비버가 쓰러뜨린 나무는 기우는·떨어지는 소리만 (도끼 마무리 쿵 소리 없음)
    } else if (ev.type === 'tree_falling') {
      audio.playThud({ kind: 'tree', species: ev.species, damageRatio: 1, axeTier: ev.axeTier });
      if (ev.fibersSnapped) audio.playFiberSnap();
    } else if (ev.type === 'tree_creak') {
      audio.playTreeCreak();
    } else if (ev.type === 'axe_pulled') {
      audio.playAxePull();
    } else if (ev.type === 'tree_tipping') {
      audio.playTreeFall();
    } else if (ev.type === 'tree_landed') {
      audio.playTreeLanded();
    } else if (ev.type === 'trunk_bucked') {
      audio.playChop(ev.count || 2, ev);
      audio.playLogKnock(ev.remaining);
    } else if (ev.type === 'stump_cleared') {
      if (ev.dropType === 'resin') audio.playCritSplit(4, ev);
      else audio.playChop(4, ev);
    } else if (ev.type === 'round_split') {
      if (ev.isCrit) audio.playCritSplit(ev.pieceCount, ev);
      else audio.playChop(ev.pieceCount, ev);
    } else if (ev.type === 'block_round_refilled') {
      audio.playLogKnock(1);
    } else if (ev.type === 'wood_landed') {
      const p = game.state.player;
      audio.playWoodLanded({ speed: ev.speed, heavy: ev.heavy, distance: Math.hypot(ev.x - p.x, ev.z - p.z) });
    } else if (ev.type === 'rare_collected') {
      audio.playRarePickup();
    } else if (ev.type === 'kindling_used') {
      audio.playStokeFire(true);
    } else if (ev.type === 'pickup') {
      audio.playPickup();
    } else if (ev.type === 'load_landed') {
      audio.playLoadLanded(ev.count, ev.item === 'trunk');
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
    } else if (ev.type === 'bellows_pumped') {
      audio.playBellowsWhoosh(ev.pumpCount || 1, Boolean(ev.triggered), ev.device);
    } else if (ev.type === 'resin_pop') {
      audio.playResinPop(Math.hypot(game.state.player.x - WORLD.hearthPos.x, game.state.player.z - WORLD.hearthPos.z));
    } else if (ev.type === 'bellows_overburn_start') {
      audio.playStokeFire(true);
    } else if (ev.type === 'piece_stoked') {
      if (stokeSoundCooldown <= 0) {
        audio.playStokeFire(ev.isCrit);
        stokeSoundCooldown = 0.06;
      }
    }
    renderer.handleGameEvent(ev);
    ui.handleGameEvent(ev);
  }

  renderer.render(dt, worldDt);
  updateHearthSound(dt);
  ui.update();

  saveAccumSec += dt;
  if (saveAccumSec >= 10) {
    saveAccumSec = 0;
    if (!isStagePreview && !isAxePreview) {
      game.saveToStorage();
    }
  }

  requestAnimationFrame(animate);
}

requestAnimationFrame(animate);
