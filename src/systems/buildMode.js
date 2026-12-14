/**
 * SNOWBOUND HEARTH — Ch.1 소형 기계 배치 모드 (조작 + 홀로그램)
 *
 * - [1~6] 슬롯 선택, [Q/E/R] 15도 회전, [좌클릭] 배치, [우클릭/ESC] 취소
 * - 설치한 기계는 조준하고 [X] 또는 [우클릭]으로 가방에 되돌린다. 설치·회수는 무료다
 * - 썰매는 한 대뿐이라, 이미 눈밭에 있으면 [2]로 불러와 자리를 옮긴다 (짐이 실려 있으면 직접 끌어야 한다)
 */

import {
  BALANCE,
  CH1_MACHINES,
  getHeatStakeRadius,
  getKickerArcPoint,
  getKickerFanAnglesRad,
  getKickerImpactRadius,
  getKickerSplitCount,
  getMachineDef,
  getPingerRadius,
  getRelayLinkRange,
  getSweeperRadius,
  isMachineUnlocked,
} from '../data/balance.js?v=76';
import { PLAYER } from '../config.js?v=76';
import { buildMachineModel } from '../entities/ch1MachineViews.js?v=76';

const STEP_RAD = (BALANCE.machines.rotateStepDeg * Math.PI) / 180;

export class BuildModeController {
  constructor() {
    this.active = false;
    this.selectedType = null;
    this.rotationSteps = 0;
    this.preview = { x: 0, y: 0, z: 0, yaw: 0, valid: false, reason: 'inactive', link: null }; // link: 증기 말뚝이 이어질 연결점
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

  /** [Q] -15도, [E]·[R] +15도 */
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
    pv.link = this.selectedType === 'relay_valve' ? sim.machines.findRelayNode(pv.x, pv.z, sim.state.upgrades) : null;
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
  scrap_sweeper: (up) => getSweeperRadius(up.sweeper_radius || 0),
  relay_valve: (up) => getRelayLinkRange(up.relay_range || 0),
};

const GUIDE_SEGMENTS = 72;  // 포물선 점선과 배관 선이 나눠 쓰는 토막 수
const ARC_STEP_SEC = 0.06;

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
    for (const { id } of CH1_MACHINES) {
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

    // 투석 포물선 점선 · 증기 배관 선 (월드 좌표 토막) 과 착탄 예상 원
    const seg = new THREE.CylinderGeometry(0.06, 0.06, 1, 6);
    seg.rotateX(Math.PI * 0.5);
    this.arcColor = new THREE.Color(0xffc04a);
    this.lineMat = new THREE.MeshBasicMaterial({ color: 0x38f28a, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, depthTest: false });
    this.line = new THREE.InstancedMesh(seg, this.lineMat, GUIDE_SEGMENTS);
    this.line.frustumCulled = false;
    this.line.renderOrder = 6;
    this.line.visible = false;
    this.impactRing = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 48), this.lineMat);
    this.impactRing.rotation.x = -Math.PI * 0.5;
    this.impactRing.renderOrder = 6;
    this.impactRing.visible = false;
    scene.add(this.line, this.impactRing);
    this._dummy = new THREE.Object3D();
    this._from = new THREE.Vector3();
    this._to = new THREE.Vector3();

    // 회수 조준 링
    this.recallMat = new THREE.MeshBasicMaterial({ color: 0xffb45a, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false });
    this.recallRing = new THREE.Mesh(new THREE.RingGeometry(0.88, 1, 36), this.recallMat);
    this.recallRing.rotation.x = -Math.PI * 0.5;
    this.recallRing.visible = false;
    scene.add(this.recallRing);
  }

  _addSegment([ax, ay, az], [bx, by, bz], fill = 1) {
    if (this.line.count >= GUIDE_SEGMENTS) return;
    this._from.set(ax, ay, az);
    this._to.set(bx, by, bz);
    const d = this._dummy;
    d.position.copy(this._from).lerp(this._to, 0.5);
    d.lookAt(this._to);
    d.scale.set(1, 1, this._from.distanceTo(this._to) * fill);
    d.updateMatrix();
    this.line.setMatrixAt(this.line.count++, d.matrix);
  }

  /** 발사 방향의 포물선 점선과 착탄 원. 갈라지면 갈래들의 착탄점도 잇는다 */
  _drawArc(pv, up) {
    const tension = up.kicker_tension || 0;
    const at = (t, yaw, lift = 0) => {
      const { dist, height } = getKickerArcPoint(tension, t);
      return [pv.x + Math.sin(yaw) * dist, pv.y + height + lift, pv.z + Math.cos(yaw) * dist];
    };
    let prev = at(0, pv.yaw);
    let t = 0;
    do {
      t += ARC_STEP_SEC;
      const p = at(t, pv.yaw);
      this._addSegment(prev, p, 0.55);
      prev = p;
    } while (t < 4 && prev[1] > this.sim.getSnowSurfaceY(prev[0], prev[2]));
    this.impactRing.visible = true;
    this.impactRing.position.set(prev[0], prev[1] + 0.2, prev[2]);
    this.impactRing.scale.setScalar(getKickerImpactRadius(BALANCE.snowball.refRadiusM, t, tension));
    const lands = getKickerFanAnglesRad(getKickerSplitCount(up.kicker_splitter || 0)).map((a) => at(t, pv.yaw + a, 0.2));
    for (let i = 1; i < lands.length; i++) this._addSegment(lands[i - 1], lands[i], 0.9);
  }

  /** 이어질 연결점까지의 배관 선. 닿지 않으면 토막토막 끊어 그린다 */
  _drawPipe(pv) {
    const n = Math.min(GUIDE_SEGMENTS, Math.max(2, Math.ceil(pv.link.distM)));
    const at = (t) => {
      const x = pv.x + (pv.link.x - pv.x) * t;
      const z = pv.z + (pv.link.z - pv.z) * t;
      return [x, this.sim.getSnowSurfaceY(x, z) + 0.18, z];
    };
    for (let i = 0; i < n; i++) this._addSegment(at(i / n), at((i + 1) / n), pv.link.connected ? 1 : 0.5);
  }

  _updateGuideLine(pv, type) {
    this.line.count = 0;
    this.impactRing.visible = false;
    if (type === 'spring_kicker') {
      this._drawArc(pv, this.sim.state.upgrades);
      this.lineMat.color.copy(pv.valid ? this.arcColor : this.invalidColor);
    } else if (type === 'relay_valve' && pv.link) {
      this._drawPipe(pv);
      this.lineMat.color.copy(pv.link.connected ? this.validColor : this.invalidColor);
    }
    this.line.visible = this.line.count > 0;
    this.line.instanceMatrix.needsUpdate = this.line.visible;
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
    this._updateGuideLine(bm.preview, bm.active ? bm.selectedType : null);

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
