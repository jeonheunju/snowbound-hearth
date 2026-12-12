/**
 * SNOWBOUND HEARTH — Phase 2 Build & Demolish Mode (Controller + 3D Hologram Preview)
 *
 * - 단축키: [1~4] 장치 선택, [Q/E] 15도 단위 회전, [좌클릭] 배치, [우클릭/ESC] 취소, 조준 대상 [X] 철거
 * - 프리뷰: 설치 가능(초록 반투명) / 불가(빨강 반투명) 홀로그램 + 바닥 발사·진행 방향 화살표 가이드
 * - 철거 시 건설 비용(증기 결정) 100% 환급
 */

import {
  BALANCE,
  CONTRAPTION_ORDER,
  getContraptionDef,
  getCollectorRadius,
  getSplitGateCount,
  getSplitGateFanAnglesRad,
  isContraptionUnlocked,
} from '../data/balance.js?v=60';
import { PLAYER, getGroundElevation } from '../config.js?v=60';
import { buildContraptionModel, getCollectorRingScale } from '../entities/contraptions.js?v=60';

const STEP_RAD = (BALANCE.contraptions.rotateStepDeg * Math.PI) / 180; // 15도

export class BuildModeController {
  constructor() {
    this.active = false;
    this.selectedType = null;
    this.rotationSteps = 0; // 15도 단위 정수 스텝
    this.preview = {
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      valid: false,
      reason: 'inactive',
      cost: 0,
    };
  }

  getSelectedSlot() {
    if (!this.active || !this.selectedType) return 0;
    const idx = CONTRAPTION_ORDER.indexOf(this.selectedType);
    return idx >= 0 ? idx + 1 : 0;
  }

  getYawRad() {
    return this.rotationSteps * STEP_RAD;
  }

  getYawDeg() {
    const raw = (this.rotationSteps * BALANCE.contraptions.rotateStepDeg) % 360;
    return (raw + 360) % 360;
  }

  /** [1~4] 슬롯 선택 (이미 선택된 슬롯 재입력 시 취소 토글) */
  selectSlot(slotNumber, sim = null) {
    const idx = Math.floor(slotNumber) - 1;
    if (idx < 0 || idx >= CONTRAPTION_ORDER.length) return false;
    const type = CONTRAPTION_ORDER[idx];

    if (this.active && this.selectedType === type) {
      this.cancel();
      return false;
    }

    if (sim && !isContraptionUnlocked(type, sim.state.upgrades)) {
      sim.events.push({ type: 'build_locked', contraptionType: type });
      return false;
    }

    const wasActive = this.active;
    this.active = true;
    this.selectedType = type;

    if (sim) {
      // 굴리던 눈덩이가 있으면 깔끔하게 해제하고, 처음 배치 모드 진입 시 시선 전방 15도 스냅
      if (sim.state.player.heldSnowballId) sim.releaseHeldSnowball(true);
      if (!wasActive) {
        this.rotationSteps = Math.round(sim.state.player.yaw / STEP_RAD);
      }
      this.updatePreview(sim);
    }
    return true;
  }

  /** [Q] = -15도, [E] = +15도 회전 */
  rotateStep(deltaSteps, sim = null) {
    if (!this.active) return false;
    this.rotationSteps += Math.sign(deltaSteps) || 1;
    if (sim) this.updatePreview(sim);
    return true;
  }

  /** [우클릭 / ESC] 배치 모드 취소 */
  cancel() {
    if (!this.active) return false;
    this.active = false;
    this.selectedType = null;
    this.preview.valid = false;
    this.preview.reason = 'inactive';
    return true;
  }

  /** 플레이어 시선 레이캐스트로 바닥 프리뷰 좌표·회전·설치 가능 여부 갱신 */
  updatePreview(sim) {
    if (!this.active || !this.selectedType) {
      this.preview.valid = false;
      this.preview.reason = 'inactive';
      return this.preview;
    }

    const p = sim.state.player;
    const { dx, dy, dz } = sim.getLookDirection();
    const eyeY = p.y + PLAYER.eyeHeight;
    const minR = BALANCE.contraptions.buildMinRangeM;
    const maxR = BALANCE.contraptions.buildMaxRangeM;

    let targetDist = 6.5;
    if (dy < -0.06) {
      const surfaceApprox = sim.getSnowSurfaceY(p.x, p.z);
      const t = (surfaceApprox - eyeY) / dy;
      if (Number.isFinite(t) && t > 0) {
        targetDist = Math.max(minR, Math.min(maxR, t));
      }
    } else {
      targetDist = 8.5;
    }

    const horizLen = Math.hypot(dx, dz) || 1;
    const hx = (dx / horizLen) * targetDist;
    const hz = (dz / horizLen) * targetDist;
    // 0.25m 미세 스냅으로 코스 정렬 용이성 향상 + 눈 표면 높이 안착
    const px = Math.round((p.x + hx) * 4) / 4;
    const pz = Math.round((p.z + hz) * 4) / 4;
    const py = Math.max(
      getGroundElevation(px, pz) - BALANCE.snowVisual.carveDipMaxM,
      sim.getSnowSurfaceY(px, pz)
    );
    const yaw = this.getYawRad();

    const check = sim.contraptions.validatePlacement(
      this.selectedType,
      px,
      pz,
      sim.state.resources.steamCrystal,
      sim.state.upgrades
    );

    this.preview.x = px;
    this.preview.y = py;
    this.preview.z = pz;
    this.preview.yaw = yaw;
    this.preview.valid = check.valid;
    this.preview.reason = check.reason;
    this.preview.cost = check.cost;
    return this.preview;
  }

  /** [좌클릭] 배치 확정 */
  tryPlace(sim) {
    if (!this.active || !this.selectedType) return { placed: false, reason: 'inactive' };
    const pv = this.updatePreview(sim);
    if (!pv.valid) {
      sim.events.push({
        type: 'build_invalid',
        contraptionType: this.selectedType,
        reason: pv.reason,
        cost: pv.cost,
      });
      return { placed: false, reason: pv.reason, cost: pv.cost };
    }

    const paidCost = pv.cost;
    sim.state.resources.steamCrystal = Math.max(0, sim.state.resources.steamCrystal - paidCost);
    const item = sim.contraptions.place(this.selectedType, pv.x, pv.z, pv.yaw, paidCost, { y: pv.y, sim });
    sim.state.stats.totalPlaced = (sim.state.stats.totalPlaced || 0) + 1;
    sim.events.push({
      type: 'contraption_placed',
      item,
      cost: paidCost,
      x: item.x,
      y: item.y,
      z: item.z,
    });
    this.updatePreview(sim);
    return { placed: true, item, cost: paidCost };
  }

  /** [X] 조준 중인 장치 철거 및 건설 비용(증기 결정) 100% 환급 */
  tryDemolish(sim) {
    const p = sim.state.player;
    const { dx, dy, dz } = sim.getLookDirection();
    const target = sim.contraptions.findTargeted(p.x, p.y + PLAYER.eyeHeight, p.z, dx, dy, dz);
    if (!target) return { demolished: false };

    const res = sim.contraptions.remove(target.item.id);
    if (!res) return { demolished: false };

    sim.state.resources.steamCrystal += res.refund;
    sim.events.push({
      type: 'contraption_demolished',
      item: res.item,
      refund: res.refund,
      x: res.item.x,
      y: res.item.y + 1.0,
      z: res.item.z,
    });
    if (this.active) this.updatePreview(sim);
    return { demolished: true, item: res.item, refund: res.refund };
  }
}

// ── 브라우저 Three.js 홀로그램 프리뷰 & 바닥 진행 방향 화살표 가이드 뷰 ──────

function createGroundArrow(THREE, mat, length = 3.2, zStart = 1.25) {
  const g = new THREE.Group();
  const shaftLen = Math.max(0.6, length - 0.85);
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.05, shaftLen), mat);
  shaft.position.set(0, 0.08, zStart + shaftLen * 0.5);

  const head = new THREE.Mesh(new THREE.ConeGeometry(0.52, 0.92, 4), mat);
  head.rotation.x = Math.PI * 0.5;
  head.rotation.y = Math.PI * 0.25;
  head.scale.set(1, 1, 0.22);
  head.position.set(0, 0.08, zStart + shaftLen + 0.42);
  g.add(shaft, head);
  return g;
}

export class BuildModeView {
  constructor(THREE, scene, sim) {
    this.THREE = THREE;
    this.scene = scene;
    this.sim = sim;

    this.validColor = new THREE.Color(0x38f28a);
    this.invalidColor = new THREE.Color(0xff4252);

    this.root = new THREE.Group();
    this.root.visible = false;
    this.scene.add(this.root);

    this.guideMat = new THREE.MeshBasicMaterial({
      color: 0x38f28a,
      transparent: true,
      opacity: 0.86,
      side: THREE.DoubleSide,
      depthWrite: false,
      depthTest: false,
    });

    this.previews = new Map();
    for (const type of CONTRAPTION_ORDER) {
      const container = new THREE.Group();
      container.visible = false;

      const model = buildContraptionModel(THREE, type, true);
      container.add(model);

      // 바닥 발사·진행 방향 화살표 가이드 (눈 표면 위로 항상 선명하게 표시)
      const guides = new THREE.Group();
      guides.renderOrder = 6;
      if (type === 'split_gate') {
        // 중앙 진입 화살표 + 업그레이드 레벨(2/3/4분열)에 따라 실시간 전환되는 부채꼴 분열 화살표 세트
        guides.add(createGroundArrow(THREE, this.guideMat, 2.2, -2.5));
        this.splitFanGroups = new Map();
        for (const count of [2, 3, 4]) {
          const fanGroup = new THREE.Group();
          const fanAngles = getSplitGateFanAnglesRad(count);
          for (const ang of fanAngles) {
            const branch = new THREE.Group();
            branch.rotation.y = ang;
            branch.add(createGroundArrow(THREE, this.guideMat, 3.2, 0.85));
            fanGroup.add(branch);
          }
          fanGroup.visible = count === 2;
          guides.add(fanGroup);
          this.splitFanGroups.set(count, fanGroup);
        }
      } else if (type === 'launch_ramp') {
        // 30도 포물선 도약 방향 화살표 + 공중 궤적 가이드 점 4개
        guides.add(createGroundArrow(THREE, this.guideMat, 4.2, 1.45));
        for (let i = 1; i <= 4; i++) {
          const t = i * 0.28;
          const dot = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), this.guideMat);
          dot.position.set(0, 1.15 + 11.5 * t - 0.5 * 18.0 * t * t * 0.45, 1.4 + i * 2.4);
          guides.add(dot);
        }
      } else if (type === 'collector_hearth') {
        // 후방 흡입 화살표 + 전방 고속 재발사 화살표 + 업그레이드 연동 흡입 반경 링
        guides.add(createGroundArrow(THREE, this.guideMat, 4.0, 1.65));
        const inArrow = createGroundArrow(THREE, this.guideMat, 2.2, -4.1);
        guides.add(inArrow);
        const baseR = BALANCE.contraptions.collector_hearth.baseCollectRadiusM;
        const ring = new THREE.Mesh(new THREE.RingGeometry(baseR - 0.16, baseR, 48), this.guideMat);
        ring.rotation.x = -Math.PI * 0.5;
        ring.position.y = 0.08;
        guides.add(ring);
        this.collectorRing = ring;
      } else if (type === 'dispenser') {
        // 자동 사출 정면 방향 화살표
        guides.add(createGroundArrow(THREE, this.guideMat, 4.0, 1.4));
      }

      container.add(guides);
      this.root.add(container);
      this.previews.set(type, { container, model, guides });
    }

    // [X] 철거 조준 대상 하이라이트 링
    this.demolishRingMat = new THREE.MeshBasicMaterial({
      color: 0xff5a5f,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.demolishRing = new THREE.Mesh(new THREE.RingGeometry(1.55, 1.85, 32), this.demolishRingMat);
    this.demolishRing.rotation.x = -Math.PI * 0.5;
    this.demolishRing.visible = false;
    this.scene.add(this.demolishRing);
  }

  update(elapsedSec) {
    const bm = this.sim.buildMode;
    if (bm.active && bm.selectedType) {
      const pv = bm.preview;
      this.root.visible = true;
      this.root.position.set(pv.x, pv.y + 0.04, pv.z);
      this.root.rotation.y = pv.yaw;

      const tint = pv.valid ? this.validColor : this.invalidColor;
      const pulse = 0.48 + 0.14 * Math.sin(elapsedSec * 7.5);
      const snowLift = Math.max(0.08, this.sim.getSnowSurfaceY(pv.x, pv.z) - pv.y + 0.14);
      this.guideMat.color.copy(tint);
      this.guideMat.opacity = pv.valid ? 0.86 : 0.72;

      const up = this.sim.state.upgrades;
      if (bm.selectedType === 'collector_hearth' && this.collectorRing) {
        this.collectorRing.scale.setScalar(getCollectorRingScale(up.unlockCollector || 1));
      } else if (bm.selectedType === 'split_gate' && this.splitFanGroups) {
        const activeSplitCount = Math.max(2, Math.min(4, getSplitGateCount(Math.max(1, up.unlockSplitGate || 1), false)));
        for (const [count, grp] of this.splitFanGroups.entries()) {
          grp.visible = count === activeSplitCount;
        }
      }

      for (const [type, entry] of this.previews.entries()) {
        const show = type === bm.selectedType;
        entry.container.visible = show;
        if (!show) continue;
        entry.guides.position.y = snowLift;
        entry.model.traverse((obj) => {
          if (obj.isMesh && obj.material) {
            obj.material.color.copy(tint);
            obj.material.emissive?.copy(tint);
            obj.material.emissiveIntensity = pv.valid ? 0.55 : 0.75;
            obj.material.opacity = pulse;
          }
        });
      }
    } else {
      this.root.visible = false;
    }

    // [X] 철거 조준 장치 하이라이트 링
    const target = this.sim.state.player.targetInfo;
    if (target && target.kind === 'contraption') {
      const item = this.sim.contraptions.getById(target.id);
      if (item) {
        const def = getContraptionDef(item.type);
        const r = (def ? def.footprintRadiusM : 1.6) * 0.98;
        this.demolishRing.visible = true;
        this.demolishRing.position.set(item.x, Math.max(item.y, this.sim.getSnowSurfaceY(item.x, item.z)) + 0.14, item.z);
        this.demolishRing.scale.setScalar(r / 1.7);
        this.demolishRingMat.opacity = 0.58 + 0.2 * Math.sin(elapsedSec * 8);
        return;
      }
    }
    this.demolishRing.visible = false;
  }
}
