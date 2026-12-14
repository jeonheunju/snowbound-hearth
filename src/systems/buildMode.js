/**
 * SNOWBOUND HEARTH — Ch.1 소형 기계 배치 모드 (조작 + 홀로그램)
 *
 * - [1~6] 슬롯 선택, [Q/E] 15도 회전, [좌클릭] 배치, [우클릭/ESC] 취소
 * - 설치한 기계는 조준하고 [X] 또는 [우클릭]으로 가방에 되돌린다. 설치·회수는 무료다
 * - 썰매는 한 대뿐이라, 이미 눈밭에 있으면 [2]로 불러와 자리를 옮긴다 (짐이 실려 있으면 직접 끌어야 한다)
 */

import { BALANCE, CH1_MACHINES, getHeatStakeRadius, getMachineDef, getPingerRadius, isMachineUnlocked } from '../data/balance.js?v=75';
import { PLAYER } from '../config.js?v=75';
import { buildMachineModel } from '../entities/ch1MachineViews.js?v=75';

const STEP_RAD = (BALANCE.machines.rotateStepDeg * Math.PI) / 180;

export class BuildModeController {
  constructor() {
    this.active = false;
    this.selectedType = null;
    this.rotationSteps = 0;
    this.preview = { x: 0, y: 0, z: 0, yaw: 0, valid: false, reason: 'inactive' };
  }

  getSelectedSlot() {
    return this.active ? CH1_MACHINES.findIndex((m) => m.id === this.selectedType) + 1 : 0;
  }

  getYawRad() {
    return this.rotationSteps * STEP_RAD;
  }

  getYawDeg() {
    const raw = (this.rotationSteps * BALANCE.machines.rotateStepDeg) % 360;
    return (raw + 360) % 360;
  }

  /** 가방이 비었을 때 대신 옮길 기계 (썰매만) */
  _getMovable(type, sim) {
    return type === 'hand_sled' && sim.machines.getStock(type) <= 0 ? sim.machines.getSled() : null;
  }

  /** [1~6] 슬롯 선택. 고른 슬롯을 다시 누르면 취소 */
  selectSlot(slotNumber, sim) {
    const info = CH1_MACHINES[Math.floor(slotNumber) - 1];
    if (!info) return false;
    const type = info.id;
    if (this.active && this.selectedType === type) {
      this.cancel();
      return false;
    }
    const refuse = (reason) => {
      sim.events.push({ type: 'build_locked', machineType: type, reason });
      return false;
    };
    if (!info.ready) return refuse('planned');
    if (!isMachineUnlocked(type, sim.state.upgrades)) return refuse('locked');
    if (sim.machines.owned[type] <= 0) return refuse('not_crafted');
    if (sim.machines.getStock(type) <= 0) {
      const movable = this._getMovable(type, sim);
      if (!movable) return refuse('all_placed');
      if (movable.chunks.length > 0) return refuse('sled_loaded');
      sim.releaseSled();
    }

    if (sim.state.player.heldSnowballId) sim.releaseHeldSnowball(true);
    if (!this.active) this.rotationSteps = Math.round(sim.state.player.yaw / STEP_RAD);
    this.active = true;
    this.selectedType = type;
    this.updatePreview(sim);
    return true;
  }

  /** [Q] -15도, [E] +15도 */
  rotateStep(deltaSteps, sim = null) {
    if (!this.active) return false;
    this.rotationSteps += Math.sign(deltaSteps) || 1;
    if (sim) this.updatePreview(sim);
    return true;
  }

  cancel() {
    if (!this.active) return false;
    this.active = false;
    this.selectedType = null;
    this.preview.valid = false;
    this.preview.reason = 'inactive';
    return true;
  }

  /** 시선이 닿는 바닥으로 홀로그램을 옮기고 설치 가능 여부를 다시 본다 */
  updatePreview(sim) {
    const pv = this.preview;
    if (!this.active) return pv;
    const m = BALANCE.machines;
    const p = sim.state.player;
    const { dx, dy, dz } = sim.getLookDirection();
    const horiz = Math.hypot(dx, dz) || 1;
    const t = dy < -0.02 ? ((sim.getSnowSurfaceY(p.x, p.z) - p.y - PLAYER.eyeHeight) / dy) * horiz : m.buildMaxRangeM;
    const dist = Math.max(m.buildMinRangeM, Math.min(m.buildMaxRangeM, t));
    const snap = (v) => Math.round(v / m.buildSnapM) * m.buildSnapM;
    pv.x = snap(p.x + (dx / horiz) * dist);
    pv.z = snap(p.z + (dz / horiz) * dist);
    pv.y = sim.getSnowSurfaceY(pv.x, pv.z);
    pv.yaw = this.getYawRad();
    const check = sim.machines.validatePlacement(this.selectedType, pv.x, pv.z, this._getMovable(this.selectedType, sim)?.id);
    pv.valid = check.valid;
    pv.reason = check.reason;
    return pv;
  }

  /** [좌클릭] 배치. 가방이 비면 배치 모드가 끝난다 */
  tryPlace(sim) {
    if (!this.active) return { placed: false, reason: 'inactive' };
    const type = this.selectedType;
    const pv = this.updatePreview(sim);
    if (!pv.valid) {
      sim.events.push({ type: 'build_invalid', machineType: type, reason: pv.reason });
      return { placed: false, reason: pv.reason };
    }
    const movable = this._getMovable(type, sim);
    if (movable) sim.machines.recall(movable.id);
    const item = sim.machines.place(type, pv.x, pv.z, pv.yaw, pv.y);
    sim.state.stats.totalPlaced += 1;
    sim.events.push({ type: 'machine_placed', machineType: type, x: item.x, y: item.y, z: item.z });
    if (sim.machines.getStock(type) <= 0) this.cancel();
    return { placed: true, item };
  }

  /** [X] / [우클릭] 조준한 기계를 가방으로 회수 */
  tryRecall(sim) {
    const p = sim.state.player;
    const { dx, dy, dz } = sim.getLookDirection();
    const shown = p.targetInfo?.kind === 'machine' ? sim.machines.getById(p.targetInfo.id) : null;
    const target = shown || sim.machines.findTargeted(p.x, p.y + PLAYER.eyeHeight, p.z, dx, dy, dz);
    if (!target) return { recalled: false, reason: 'no_target' };
    const res = sim.machines.recall(target.id);
    if (res.recalled) {
      sim.events.push({ type: 'machine_recalled', machineType: target.type, x: target.x, y: target.y, z: target.z });
    } else {
      sim.events.push({ type: 'build_invalid', machineType: target.type, reason: res.reason });
    }
    return res;
  }
}

// ── 홀로그램 ──────────────────────────────────────────────────────────────

const RANGE_OF = {
  heat_stake: (up) => getHeatStakeRadius(up.heatStake_radius || 0),
  clockwork_pinger: (up) => getPingerRadius(up.pinger_radius || 0),
};

export class BuildModeView {
  constructor(THREE, scene, sim) {
    this.sim = sim;
    this.validColor = new THREE.Color(0x38f28a);
    this.invalidColor = new THREE.Color(0xff4252);
    this.root = new THREE.Group();
    this.root.visible = false;
    scene.add(this.root);

    this.ghostMat = new THREE.MeshBasicMaterial({ color: 0x38f28a, transparent: true, opacity: 0.42, depthWrite: false });
    this.guideMat = new THREE.MeshBasicMaterial({ color: 0x38f28a, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false, depthTest: false });
    this.models = new Map();
    for (const { id, ready } of CH1_MACHINES) {
      if (!ready) continue;
      const model = buildMachineModel(THREE, id).root;
      model.traverse((o) => {
        if (!o.isMesh) return;
        o.material = this.ghostMat;
        o.castShadow = false;
      });
      model.visible = false;
      this.root.add(model);
      this.models.set(id, model);
    }
    // 작동 범위 링 (반지름 1m를 늘려 쓴다)
    this.rangeRing = new THREE.Mesh(new THREE.RingGeometry(0.975, 1, 72), this.guideMat);
    this.rangeRing.rotation.x = -Math.PI * 0.5;
    this.rangeRing.renderOrder = 6;
    // 썰매 앞쪽 화살표
    this.arrow = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.6, 4), this.guideMat);
    this.arrow.rotation.set(Math.PI * 0.5, Math.PI * 0.25, 0);
    this.arrow.scale.set(1, 1, 0.25);
    this.arrow.position.set(0, 0.2, 1.7);
    this.arrow.renderOrder = 6;
    this.root.add(this.rangeRing, this.arrow);

    // 회수 조준 링
    this.recallMat = new THREE.MeshBasicMaterial({ color: 0xffb45a, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false });
    this.recallRing = new THREE.Mesh(new THREE.RingGeometry(0.88, 1, 36), this.recallMat);
    this.recallRing.rotation.x = -Math.PI * 0.5;
    this.recallRing.visible = false;
    scene.add(this.recallRing);
  }

  update(elapsedSec) {
    const { sim } = this;
    const bm = sim.buildMode;
    this.root.visible = bm.active;
    if (bm.active) {
      const pv = bm.preview;
      this.root.position.set(pv.x, pv.y + 0.04, pv.z);
      this.root.rotation.y = pv.yaw;
      const tint = pv.valid ? this.validColor : this.invalidColor;
      this.ghostMat.color.copy(tint);
      this.guideMat.color.copy(tint);
      this.ghostMat.opacity = 0.42 + 0.12 * Math.sin(elapsedSec * 7.5);
      for (const [type, model] of this.models) model.visible = type === bm.selectedType;
      const range = RANGE_OF[bm.selectedType]?.(sim.state.upgrades) || 0;
      this.rangeRing.visible = range > 0;
      if (range > 0) this.rangeRing.scale.setScalar(range);
      this.arrow.visible = bm.selectedType === 'hand_sled';
    }

    const t = sim.state.player.targetInfo;
    const item = t?.kind === 'machine' ? sim.machines.getById(t.id) : null;
    this.recallRing.visible = Boolean(item);
    if (item) {
      this.recallRing.position.set(item.x, sim.getSnowSurfaceY(item.x, item.z) + 0.12, item.z);
      this.recallRing.scale.setScalar(getMachineDef(item.type).footprintM + 0.35);
      this.recallMat.opacity = 0.5 + 0.2 * Math.sin(elapsedSec * 8);
    }
  }
}
