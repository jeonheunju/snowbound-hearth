/**
 * SNOWBOUND HEARTH — New First-Person Player Controller (WASD, Jump, PointerLock, Camera Feel)
 */

import {
  BALANCE,
  SNOW_SHALLOW_DEPTH,
  getWalkSpeed,
  getSprintMultiplier,
  getSnowSpeedMultiplier,
  getSkiDashTrailParams,
  getPlayerFloorOffset,
  getCameraMinY,
  getHoldLean,
  getRollEffort,
  getRockRumbleHz,
  getRockRumbleScale,
  getRockRumbleWave,
  getStrainTremor,
  stepRollMomentum,
} from '../data/balance.js?v=77';
import { PLAYER, WORLD, getGroundElevation } from '../config.js?v=77';
import { findBlockingLandmark, resolveCircleAgainstLandmarks } from '../data/worldColliders.js?v=77';

export function createPlayerState() {
  return {
    x: PLAYER.spawnX,
    y: 0,
    z: PLAYER.spawnZ,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: PLAYER.spawnYaw,
    pitch: PLAYER.spawnPitch,
    onGround: true,
    heldSnowballId: null,
    heldSnowballMode: null, // 'hold' | 'toggle' | null
    hearthSummonCooldown: 0,
    swingCooldown: 0,
    magnetCooldown: 0,
    overdriveCooldown: 0,
    radarCooldown: 0,
    rollMomentum: 0, // v68: 굴리기 탄력 0~1 (정지 마찰 -> 최고 속도)
    walkCycleDist: 0,
    skiTrailAccum: 0,
    targetInfo: null,
  };
}

export class PlayerController {
  constructor(state) {
    this.state = state;
    this.walkBobPhase = 0;
    this.cameraTrauma = 0;
    this.shakeTime = 0;
    this.pitchKick = 0;
    this.rollKick = 0;
    this.holdLeanDrop = 0;  // v67: 작은 공을 굴릴 때 몸 숙임
    this.holdLeanPitch = 0;
    // v70: 굴리기 무게감. 카메라와 손이 같은 값을 쓴다
    this.rollFeel = { bump: 0, tilt: 0, effort: 0, heave: 0, timeSec: 0 };
    this._rumblePhase = 0;
    this._rumbleScale = 0;
    this._heavePhase = 0;
    this.fovPunch = 0;
    this.rollFovOffset = 0;
    this._baseFov = PLAYER.fov;
    this._lastFov = PLAYER.fov;
    this.sensitivityScale = 1.0;

    this.input = {
      forward: false,
      backward: false,
      left: false,
      right: false,
      sprint: false,
      jump: false,
    };

    // 좌클릭 단타(횡스윙/리바운드) vs 홀드(3.2m 굴리기) 판별 상태
    this._lmbDown = false;
    this._lmbDownAt = 0;
    this._lmbResolvedHold = false;
    this._fallbackDrag = false;
    this._lastPtr = { x: 0, y: 0 };
  }

  setSensitivityScale(scale = 1.0) {
    this.sensitivityScale = Math.max(0.4, Math.min(2.5, Number(scale) || 1.0));
  }

  rotateLook(deltaYaw, deltaPitch) {
    const p = this.state;
    p.yaw += deltaYaw;
    p.pitch = Math.max(-1.42, Math.min(1.42, p.pitch + deltaPitch));
  }

  getLookDirection() {
    const { yaw, pitch } = this.state;
    const cosP = Math.cos(pitch);
    return {
      dx: Math.sin(yaw) * cosP,
      dy: Math.sin(pitch),
      dz: Math.cos(yaw) * cosP,
    };
  }

  addTrauma(amount) {
    this.cameraTrauma = Math.min(1, this.cameraTrauma + amount);
  }

  addKick(pitch = 0, roll = 0, fov = 0) {
    this.pitchKick += pitch;
    this.rollKick += roll;
    if (fov > 0) this.fovPunch = Math.max(this.fovPunch, fov);
  }

  _collidesHearth(nx, nz, curX, curZ) {
    const minDist = PLAYER.radius + BALANCE.hearth.colliderRadiusM;
    const nextDist = Math.hypot(nx - WORLD.hearthPos.x, nz - WORLD.hearthPos.z);
    const curDist = Math.hypot(curX - WORLD.hearthPos.x, curZ - WORLD.hearthPos.z);
    return nextDist < minDist && nextDist <= curDist;
  }

  /** 순수 물리 이동 스텝 (투명 벽 없음: 부츠/스키 대시 업그레이드 연동) */
  update(dt, inputOverride, snowGrid, events, upgrades = {}, onSkiMelt = null, pushSpeedFactor = 1, warmGround = null) {
    const p = this.state;
    const inp = inputOverride || this.input;

    if (p.swingCooldown > 0) p.swingCooldown = Math.max(0, p.swingCooldown - dt);
    if (p.hearthSummonCooldown > 0) p.hearthSummonCooldown = Math.max(0, p.hearthSummonCooldown - dt);
    if (p.magnetCooldown > 0) p.magnetCooldown = Math.max(0, p.magnetCooldown - dt);
    if (p.overdriveCooldown > 0) p.overdriveCooldown = Math.max(0, p.overdriveCooldown - dt);
    if (p.radarCooldown > 0) p.radarCooldown = Math.max(0, p.radarCooldown - dt);

    const fx = Math.sin(p.yaw);
    const fz = Math.cos(p.yaw);
    const rx = -Math.cos(p.yaw);
    const rz = Math.sin(p.yaw);

    const fwd = (inp.forward ? 1 : 0) - (inp.backward ? 1 : 0);
    const strafe = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);

    let wx = fx * fwd + rx * strafe;
    let wz = fz * fwd + rz * strafe;
    const len = Math.hypot(wx, wz);
    if (len > 1e-4) {
      wx /= len;
      wz /= len;
    }

    const bootsLvl = upgrades.sprintBoots || 0;
    const skiLvl = upgrades.skiDash || 0;
    const curSnow = snowGrid.getDepthAtWorld(p.x, p.z);
    // v75: 열기 말뚝이 데운 바닥에서는 눈 감속이 없고 더 빠르다
    const snowMult = warmGround ? warmGround.speedMult : getSnowSpeedMultiplier(curSnow, bootsLvl);
    const sprintMult = inp.sprint ? getSprintMultiplier(skiLvl) : 1.0;
    const speed = getWalkSpeed(bootsLvl) * sprintMult * snowMult * pushSpeedFactor;

    p.vx = wx * speed;
    p.vz = wz * speed;

    const prevPx = p.x;
    const prevPz = p.z;

    const stepX = p.vx * dt;
    if (Math.abs(stepX) > 1e-5) {
      const nx = Math.max(-PLAYER.worldBound, Math.min(PLAYER.worldBound, p.x + stepX));
      if (!this._collidesHearth(nx, p.z, p.x, p.z) && !findBlockingLandmark(nx, p.z, PLAYER.radius)) {
        p.x = nx;
      }
    }

    const stepZ = p.vz * dt;
    if (Math.abs(stepZ) > 1e-5) {
      const nz = Math.max(-PLAYER.worldBound, Math.min(PLAYER.worldBound, p.z + stepZ));
      if (!this._collidesHearth(p.x, nz, p.x, p.z) && !findBlockingLandmark(p.x, nz, PLAYER.radius)) {
        p.z = nz;
      }
    }

    // 화로 반발 보정 + 랜드마크·근거리 바위 부드러운 슬라이딩 분리
    const hdx = p.x - WORLD.hearthPos.x;
    const hdz = p.z - WORLD.hearthPos.z;
    const hDist = Math.hypot(hdx, hdz);
    const minH = PLAYER.radius + BALANCE.hearth.colliderRadiusM;
    if (hDist < minH) {
      const ux = hDist > 1e-4 ? hdx / hDist : 0;
      const uz = hDist > 1e-4 ? hdz / hDist : 1;
      p.x = WORLD.hearthPos.x + ux * minH;
      p.z = WORLD.hearthPos.z + uz * minH;
    }

    const lmRes = resolveCircleAgainstLandmarks(p.x, p.z, PLAYER.radius);
    if (lmRes.hits.length > 0) {
      p.x = Math.max(-PLAYER.worldBound, Math.min(PLAYER.worldBound, lmRes.x));
      p.z = Math.max(-PLAYER.worldBound, Math.min(PLAYER.worldBound, lmRes.z));
    }

    // 벽/장애물에 막혀 실제 이동이 차단된 경우 실제 변위로 수평 속도 보정 (벽 밀기 흔들기 꼼수 차단)
    if (dt > 1e-5) {
      const actualDx = p.x - prevPx;
      const actualDz = p.z - prevPz;
      if (Math.hypot(actualDx, actualDz) < Math.hypot(p.vx * dt, p.vz * dt) - 1e-4) {
        p.vx = actualDx / dt;
        p.vz = actualDz / dt;
      }
    }

    // v68: 공을 밀며 실제로 나아가고 있을 때만 탄력이 붙는다. 멈추거나 놓거나 벽에 막히면 빠르게 사라진다
    const intended = speed * dt;
    const pushing = p.heldSnowballId != null && len > 1e-4 && intended > 1e-6 &&
      Math.hypot(p.x - prevPx, p.z - prevPz) >= intended * BALANCE.ballPush.momentumMinMoveRatio;
    p.rollMomentum = stepRollMomentum(p.rollMomentum, dt, pushing, upgrades.maxBallSize || 0);

    const snowAfter = snowGrid.getDepthAtWorld(p.x, p.z);
    const floorY = getGroundElevation(p.x, p.z) + getPlayerFloorOffset(snowAfter);

    if (inp.jump && p.onGround) {
      if (p.y < floorY) p.y = floorY;
      p.vy = PLAYER.jumpSpeed;
      p.onGround = false;
    }

    if (!p.onGround) {
      p.vy -= PLAYER.gravity * dt;
      p.y += p.vy * dt;
      if (p.y <= floorY && p.vy <= 0) {
        p.y = floorY;
        p.vy = 0;
        p.onGround = true;
      }
    } else {
      p.y += (floorY - p.y) * Math.min(1, dt * 14);
    }

    const moved = Math.hypot(p.vx * dt, p.vz * dt);
    // [Shift] 열기 스키 대시 해금 시 발자국 얇은 눈 해빙
    if (inp.sprint && skiLvl >= 1 && p.onGround && moved > 0.01) {
      p.skiTrailAccum = (p.skiTrailAccum || 0) + moved;
      if (p.skiTrailAccum >= 0.45) {
        p.skiTrailAccum = 0;
        const trail = getSkiDashTrailParams(skiLvl);
        if (trail.enabled && onSkiMelt) onSkiMelt(p.x, p.z, trail.radius, trail.meltDepth);
      }
    }

    if (p.onGround && moved > 0.002) {
      p.walkCycleDist += moved;
      if (p.walkCycleDist >= 1.95) {
        p.walkCycleDist = 0;
        events.push({ type: 'footstep', surface: snowAfter > SNOW_SHALLOW_DEPTH ? 'snow' : 'soil' });
      }
    }
  }

  /** v70: 바위 덜컹거림(구른 거리 기준)과 무게 버티기(strain 기준) 갱신 */
  _updateRollFeel(dt, heldRadius, ballSpeed, strain) {
    const f = BALANCE.rollFeel;
    const inp = this.input;
    const out = this.rollFeel;
    const holding = heldRadius > 0;
    const pushing = inp.forward !== inp.backward || inp.left !== inp.right;

    if (holding) this._rumblePhase += dt * Math.PI * 2 * getRockRumbleHz(ballSpeed, heldRadius);
    const scale = holding && this.state.onGround ? getRockRumbleScale(ballSpeed, heldRadius) : 0;
    this._rumbleScale += (scale - this._rumbleScale) * (1 - Math.exp(-f.rumbleFollowPerSec * dt));
    const wave = getRockRumbleWave(this._rumblePhase);
    out.bump = wave.bump * this._rumbleScale;
    out.tilt = wave.tilt * this._rumbleScale;

    const effort = holding ? getRollEffort(strain, pushing) : 0;
    out.effort += (effort - out.effort) * (1 - Math.exp(-f.strainFollowPerSec * dt));
    this._heavePhase += dt * Math.PI * 2 * f.strainHeaveHz;
    out.heave = Math.sin(this._heavePhase) * out.effort; // 양쪽 어깨를 번갈아 싣는 흔들림
    out.timeSec += dt;
    return out;
  }

  /** Three.js 1인칭 카메라 동기화 (보행 흔들림, 트라우마 셰이크, 킥, FOV 펀치) */
  syncCamera(camera, dt, getSurfaceY = null, heldRadius = 0, ballSpeed = 0, strain = 0) {
    const p = this.state;
    const f = BALANCE.rollFeel;
    const feel = this._updateRollFeel(dt, heldRadius, ballSpeed, strain);
    const speedHoriz = Math.hypot(p.vx, p.vz);

    if (p.onGround && speedHoriz > 0.2) {
      this.walkBobPhase += dt * speedHoriz * 1.85;
    }
    const bobY = p.onGround ? Math.sin(this.walkBobPhase * 2) * Math.min(0.032, speedHoriz * 0.005) : 0;
    const bobX = p.onGround ? Math.cos(this.walkBobPhase) * Math.min(0.022, speedHoriz * 0.004) : 0;

    if (this.pitchKick !== 0) {
      this.pitchKick += (0 - this.pitchKick) * Math.min(1, dt * 15);
      if (Math.abs(this.pitchKick) < 0.0004) this.pitchKick = 0;
    }
    const leanTarget = heldRadius > 0 ? getHoldLean(heldRadius, p.pitch, feel.effort) : { dropM: 0, pitchRad: 0 };
    const leanFollow = 1 - Math.exp(-8 * dt);
    this.holdLeanDrop += (leanTarget.dropM - this.holdLeanDrop) * leanFollow;
    this.holdLeanPitch += (leanTarget.pitchRad - this.holdLeanPitch) * leanFollow;

    if (this.rollKick !== 0) {
      this.rollKick += (0 - this.rollKick) * Math.min(1, dt * 14);
      if (Math.abs(this.rollKick) < 0.0004) this.rollKick = 0;
    }
    // 감쇠하는 rollKick을 계속 밀어 주어, 놓는 순간 자연스럽게 풀린다
    this.rollKick += feel.heave * f.strainRollKickRad * Math.min(1, dt * 14);
    const tremor = getStrainTremor(feel.timeSec, 0.5);

    let shakeX = 0;
    let shakeY = 0;
    let shakeRoll = 0;
    if (this.cameraTrauma > 0) {
      this.cameraTrauma = Math.max(0, this.cameraTrauma - 1.7 * dt);
      const shake = this.cameraTrauma * this.cameraTrauma;
      if (shake > 0.0001) {
        this.shakeTime += dt * 34;
        shakeX = 0.055 * shake * Math.sin(this.shakeTime * 1.7);
        shakeY = 0.045 * shake * Math.sin(this.shakeTime * 2.3);
        shakeRoll = 0.032 * shake * Math.sin(this.shakeTime * 1.1);
      }
    }

    if (this.fovPunch !== 0) {
      this.fovPunch += (0 - this.fovPunch) * Math.min(1, dt * 11);
      if (Math.abs(this.fovPunch) < 0.02) this.fovPunch = 0;
    }

    // 눈덩이 굴리기(HELD_ROLLING) 중 전진 시 부드러운 +1.8° 다이내믹 FOV 줌아웃(롤링 속도감)
    const isHoldingSnowball = Boolean(p.heldSnowballId);
    const targetRollFov =
      isHoldingSnowball && p.onGround && speedHoriz > 0.35
        ? 1.8 * Math.min(1.25, speedHoriz / BALANCE.movement.baseWalkSpeed)
        : 0;
    this.rollFovOffset += (targetRollFov - this.rollFovOffset) * (1 - Math.exp(-7.5 * dt));
    if (Math.abs(this.rollFovOffset) < 0.01) this.rollFovOffset = 0;

    const sprintFov = p.onGround && speedHoriz > 5.8 ? 3.2 : 0;
    const targetFov = this._baseFov + this.fovPunch + this.rollFovOffset + sprintFov;
    if (Math.abs(targetFov - this._lastFov) > 0.05) {
      this._lastFov = targetFov;
      camera.fov = targetFov;
      camera.updateProjectionMatrix();
    }

    let camY = p.y + PLAYER.eyeHeight + bobY + shakeY + feel.bump * f.rumbleCamM - this.holdLeanDrop;
    if (getSurfaceY) {
      // v65: 발밑과 몸 반경 4방향의 눈 표면보다 항상 위에서 보도록 하한 보정
      const r = PLAYER.radius;
      const surfaceY = Math.max(
        getSurfaceY(p.x, p.z),
        getSurfaceY(p.x + r, p.z),
        getSurfaceY(p.x - r, p.z),
        getSurfaceY(p.x, p.z + r),
        getSurfaceY(p.x, p.z - r)
      );
      camY = Math.max(camY, getCameraMinY(surfaceY));
    }
    camera.position.set(p.x + shakeX, camY, p.z);
    camera.rotation.y = p.yaw - Math.PI;
    camera.rotation.x = p.pitch + this.pitchKick - this.holdLeanPitch + tremor.y * feel.effort * f.strainTremorCamRad;
    camera.rotation.z = this.rollKick + shakeRoll + feel.tilt * f.rumbleCamRollRad;

    return { bobX, bobY };
  }

  /** 좌클릭 홀드 임계시간(0.14초) 체크 — 저속 구체 조준 시에만 홀드 대기 */
  pollHoldInput(nowMs, isPaused, handlers) {
    if (!this._lmbDown || this._lmbResolvedHold || isPaused) return;
    if ((nowMs - this._lmbDownAt) / 1000 >= BALANCE.hammer.holdThresholdSec) {
      this._lmbResolvedHold = true;
      const grabbed = handlers.onGrabHold?.();
      if (!grabbed) handlers.onHammerSwing?.();
    }
  }

  clearInput() {
    this.input.forward = this.input.backward = this.input.left = this.input.right = false;
    this.input.sprint = this.input.jump = false;
    this._lmbDown = false;
    this._lmbResolvedHold = false;
    this._fallbackDrag = false;
  }

  /** 브라우저 PointerLock · 키보드 · 마우스 입력 바인딩 */
  bindBrowserInput(canvas, handlers) {
    const requestLock = () => {
      if (handlers.isPaused?.()) return;
      if (document.pointerLockElement !== canvas && canvas.requestPointerLock) {
        try {
          const p = canvas.requestPointerLock();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch {
          // ignore
        }
      }
    };

    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    canvas.addEventListener('mousedown', (e) => {
      if (handlers.isPaused?.()) return;
      handlers.onUserGesture?.();

      const inBuildMode = Boolean(handlers.isBuildMode?.());

      if (e.button === 0) {
        if (document.pointerLockElement !== canvas) {
          requestLock();
          this._fallbackDrag = true;
          this._lastPtr = { x: e.clientX, y: e.clientY };
          return;
        }
        if (inBuildMode) {
          handlers.onBuildPlace?.();
          return;
        }
        if (this.state.heldSnowballId) {
          handlers.onHammerSwing?.();
          return;
        }
        // v61: 잡아서 굴릴 저속 지상 구체(3.2m 이내)가 아니면 홀드 대기 없이 mousedown 즉시 망치 스윙!
        if (!handlers.canGrabSlowSnowball?.()) {
          handlers.onHammerSwing?.();
          return;
        }
        this._lmbDown = true;
        this._lmbDownAt = performance.now();
        this._lmbResolvedHold = false;
      } else if (e.button === 2) {
        this._lmbDown = false;
        this._lmbResolvedHold = false;
        if (inBuildMode) {
          handlers.onBuildCancel?.();
          return;
        }
        if (!handlers.onRecallAimed?.()) handlers.onHammerSlam?.();
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button !== 0) return;
      this._fallbackDrag = false;
      if (this._lmbDown) {
        if (!this._lmbResolvedHold) {
          handlers.onHammerSwing?.();
        } else if (this.state.heldSnowballMode === 'hold') {
          handlers.onReleaseHold?.();
        }
      }
      this._lmbDown = false;
      this._lmbResolvedHold = false;
    });

    window.addEventListener('mousemove', (e) => {
      if (handlers.isPaused?.() || handlers.isShopOpen?.()) return;
      const sens = PLAYER.mouseSensitivity * this.sensitivityScale;
      if (document.pointerLockElement === canvas) {
        this.rotateLook(-e.movementX * sens, -e.movementY * sens);
      } else if (this._fallbackDrag) {
        const dx = e.clientX - this._lastPtr.x;
        const dy = e.clientY - this._lastPtr.y;
        this._lastPtr = { x: e.clientX, y: e.clientY };
        this.rotateLook(-dx * sens, -dy * sens);
      }
    });

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Tab') {
        e.preventDefault();
        if (!e.repeat && !handlers.isPaused?.()) handlers.onTab?.();
        return;
      }
      if (e.code === 'Escape') {
        e.preventDefault();
        if (handlers.isShopOpen?.()) {
          handlers.onCloseShop?.();
        } else if (handlers.isBuildMode?.()) {
          handlers.onBuildCancel?.();
        } else {
          handlers.onTogglePause?.();
        }
        return;
      }
      handlers.onUserGesture?.();
      if (handlers.isPaused?.() || handlers.isShopOpen?.()) return;

      const inBuildMode = Boolean(handlers.isBuildMode?.());

      switch (e.code) {
        case 'KeyW':
        case 'ArrowUp':
          this.input.forward = true;
          break;
        case 'KeyS':
        case 'ArrowDown':
          this.input.backward = true;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          this.input.left = true;
          break;
        case 'KeyD':
        case 'ArrowRight':
          this.input.right = true;
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          this.input.sprint = true;
          break;
        case 'Space':
          e.preventDefault();
          this.input.jump = true;
          break;
        case 'Digit1':
        case 'Digit2':
        case 'Digit3':
        case 'Digit4':
        case 'Digit5':
        case 'Digit6':
          e.preventDefault();
          if (!e.repeat) handlers.onSelectBuildSlot?.(Number(e.code.slice(5)));
          break;
        case 'KeyQ':
          if (inBuildMode) {
            e.preventDefault();
            if (!e.repeat) handlers.onBuildRotate?.(-1);
          }
          break;
        case 'KeyE':
          e.preventDefault();
          if (!e.repeat) {
            if (inBuildMode) handlers.onBuildRotate?.(1);
            else handlers.onInteract?.();
          }
          break;
        case 'KeyX':
          e.preventDefault();
          if (!e.repeat) handlers.onRecall?.();
          break;
        case 'KeyV':
          e.preventDefault();
          if (!e.repeat) handlers.onScrapRadar?.();
          break;
        case 'KeyR':
          e.preventDefault();
          if (!e.repeat) handlers.onHandle?.();
          break;
        case 'KeyG':
          e.preventDefault();
          if (!e.repeat) handlers.onRemoteOverdrive?.();
          break;
        default:
          break;
      }
    });

    window.addEventListener('keyup', (e) => {
      switch (e.code) {
        case 'KeyW':
        case 'ArrowUp':
          this.input.forward = false;
          break;
        case 'KeyS':
        case 'ArrowDown':
          this.input.backward = false;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          this.input.left = false;
          break;
        case 'KeyD':
        case 'ArrowRight':
          this.input.right = false;
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          this.input.sprint = false;
          break;
        case 'Space':
          this.input.jump = false;
          break;
        default:
          break;
      }
    });

    window.addEventListener('blur', () => {
      if (this.state.heldSnowballMode === 'hold') handlers.onReleaseHold?.();
      this.clearInput();
    });

    return { requestLock };
  }
}
