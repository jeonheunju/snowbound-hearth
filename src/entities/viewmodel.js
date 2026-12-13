/**
 * SNOWBOUND HEARTH — v58 1st-Person Multi-State Viewmodel
 *
 * 4가지 상태 관리:
 * 1) 맨손 모드 (unlockThermalHammer === 0): 방한 장갑 양손, 굴리기/맨손 밀기 포즈
 * 2) 열탄 투척 모션 (공통, v66): 주머니에서 꺼내기 -> 차지 준비(뒤·아래로 당김 + 떨림) -> 앞으로 보내기 -> 손 복귀
 *    + 최대치 공 파쇄용 왼손 잽/오른손 스트레이트
 * 3) 열기 망치 모드 (unlockThermalHammer >= 1): 스팀펑크 열기 망치 + 스윙 궤적(Trail)
 * 4) 자동 발굴 도구 전환: EXPOSED 화석 흙무덤 타격 시 Lv0 삽 -> Lv1~2 곡괭이 -> Lv3~5 회전 증기 드릴 자동 장착 후 1.1초 뒤 복귀
 */

import { getSteampunkMaterials } from '../art/steampunkMaterials.js?v=67';
import { BALANCE, clampEmissiveIntensity, getRollCycleRate, getRollHandSpread } from '../data/balance.js?v=67';

const TRAIL_SEGMENTS = 14;
const LONG_SLEEVE = 0.8; // 팔을 뻗어도 소매 끝 단면이 보이지 않는 길이
const ROLL_REACH = 0.74; // 굴릴 때 손을 뻗는 거리 (카메라 기준)

// v66: 왼손 열탄 동작의 카메라 기준 자세 [x, y, z, rx, ry, rz]
const HAND_IDLE = [-0.34, -0.28, -0.45, 0.14, -0.34, -0.14];
const HAND_POCKET = [-0.58, -0.68, -0.36, 0.75, -0.1, -0.5];
const HAND_CHEST = [-0.32, -0.22, -0.45, 0.3, -0.28, -0.1];
const HAND_WINDUP = [-0.34, -0.285, -0.385, 0.5, -0.3, -0.16]; // 차지 100% 자세
const CORE_LOCAL = [0.01, 0.03, -0.1];
const EXTENDED_RX = 0.16;
const EXTENDED_RY = -0.3;
/** 뻗은 손의 피벗 위치: 손에 쥔 열탄이 시뮬레이션 발사 지점과 정확히 겹치도록 역산 */
const HAND_EXTENDED = (() => {
  const [cx, cy, cz] = CORE_LOCAL;
  const x = cx * Math.cos(EXTENDED_RY) + cz * Math.sin(EXTENDED_RY);
  const z1 = -cx * Math.sin(EXTENDED_RY) + cz * Math.cos(EXTENDED_RY);
  const y = cy * Math.cos(EXTENDED_RX) - z1 * Math.sin(EXTENDED_RX);
  const z = cy * Math.sin(EXTENDED_RX) + z1 * Math.cos(EXTENDED_RX);
  const tc = BALANCE.thermalCore;
  return [tc.releaseOffsetRightM - x, tc.releaseOffsetUpM - y, -tc.releaseOffsetForwardM - z, EXTENDED_RX, EXTENDED_RY, 0];
})();

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smooth = (t) => t * t * (3 - 2 * t);
const mixPose = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function createChamferedBlockGeometry(THREE, width, height, length, bevel = 0.016) {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const c = Math.min(hw, hh) * 0.36;
  const shape = new THREE.Shape();
  shape.moveTo(-hw + c, -hh);
  shape.lineTo(hw - c, -hh);
  shape.lineTo(hw, -hh + c);
  shape.lineTo(hw, hh - c);
  shape.lineTo(hw - c, hh);
  shape.lineTo(-hw + c, hh);
  shape.lineTo(-hw, hh - c);
  shape.lineTo(-hw, -hh + c);
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.85,
    bevelSegments: 2,
    curveSegments: 4,
  });
  geom.center();
  return geom;
}

function buildWinterGauntlet(THREE, mats, side = 1, gripping = true, sleeveLen = 0.36) {
  const hand = new THREE.Group();
  const sleeveMat = new THREE.MeshStandardMaterial({
    color: 0x35404a,
    map: mats.textures.leatherTex.map,
    bumpMap: mats.textures.leatherTex.bumpMap,
    bumpScale: 0.02,
    roughness: 0.84,
    metalness: 0.04,
  });

  const palm = new THREE.Mesh(createChamferedBlockGeometry(THREE, 0.078, 0.072, 0.096, 0.012), mats.leather);
  hand.add(palm);

  const dorsalPlate = new THREE.Mesh(
    createChamferedBlockGeometry(THREE, 0.068, 0.016, 0.062, 0.004),
    mats.castIron
  );
  dorsalPlate.position.set(side * 0.008, 0.036, -0.004);
  dorsalPlate.rotation.z = -side * 0.14;
  hand.add(dorsalPlate);

  const rivetG = new THREE.SphereGeometry(0.0055, 8, 6);
  for (const rz of [-0.018, 0.014]) {
    const rv = new THREE.Mesh(rivetG, mats.agedBrass);
    rv.position.set(side * 0.01, 0.044, rz);
    hand.add(rv);
  }

  if (gripping) {
    for (let f = 0; f < 4; f++) {
      const fz = -0.032 + f * 0.021;
      const seg1 = new THREE.Mesh(new THREE.CapsuleGeometry(0.0105, 0.026, 4, 8), mats.leather);
      seg1.position.set(-side * 0.034, 0.012, fz);
      seg1.rotation.z = side * 0.95;
      const seg2 = new THREE.Mesh(new THREE.CapsuleGeometry(0.0095, 0.024, 4, 8), mats.leather);
      seg2.position.set(-side * 0.044, -0.016, fz);
      seg2.rotation.z = side * 0.25;
      hand.add(seg1, seg2);
    }
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.034, 4, 8), mats.leather);
    thumb.position.set(-side * 0.028, 0.032, -0.028);
    thumb.rotation.set(0.45, side * 0.3, side * 0.85);
    hand.add(thumb);
  } else {
    for (let f = 0; f < 4; f++) {
      const fx = -0.026 + f * 0.0175;
      const len = f === 1 || f === 2 ? 0.046 : 0.038;
      const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.0095, len, 4, 8), mats.leather);
      finger.position.set(fx, -0.002, -0.068);
      finger.rotation.x = Math.PI * 0.44;
      hand.add(finger);
    }
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.0115, 0.036, 4, 8), mats.leather);
    thumb.position.set(-side * 0.042, -0.008, -0.026);
    thumb.rotation.set(Math.PI * 0.38, 0, side * 0.55);
    hand.add(thumb);
  }

  const cuffGroup = new THREE.Group();
  cuffGroup.position.set(side * 0.006, -0.012, 0.072);
  const cuffBase = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.056, 0.058, 12), mats.woolFur);
  cuffBase.rotation.x = Math.PI * 0.5;
  cuffGroup.add(cuffBase);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const tuft = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 6), mats.woolFur);
    tuft.position.set(Math.cos(a) * 0.044, Math.sin(a) * 0.044, (i % 2) * 0.012 - 0.006);
    tuft.scale.set(1.0, 1.0, 1.25);
    cuffGroup.add(tuft);
  }
  hand.add(cuffGroup);

  const strap = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.006, 6, 14), mats.agedBrass);
  strap.position.set(side * 0.006, -0.012, 0.042);
  hand.add(strap);

  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.054, 0.062 + (sleeveLen - 0.36) * 0.03, sleeveLen, 10), sleeveMat);
  sleeve.rotation.x = Math.PI * 0.5;
  sleeve.position.set(side * 0.015, -0.028, 0.075 + sleeveLen * 0.5);
  hand.add(sleeve);

  return hand;
}

function buildExcavationTools(THREE, mats) {
  // 1) Lv0: 삽 (Shovel)
  const shovel = new THREE.Group();
  const sShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.56, 10), mats.wood);
  sShaft.position.set(0, 0.14, 0);
  const sBlade = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.18, 0.016), mats.castIron);
  sBlade.position.set(0, 0.48, -0.015);
  sBlade.rotation.x = 0.15;
  const sRim = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.028, 0.022), mats.agedBrass);
  sRim.position.set(0, 0.40, -0.005);
  shovel.add(sShaft, sBlade, sRim, buildWinterGauntlet(THREE, mats, 1, true));

  // 2) Lv1~2: 곡괭이 (Pickaxe)
  const pickaxe = new THREE.Group();
  const pShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.02, 0.58, 10), mats.wood);
  pShaft.position.set(0, 0.15, 0);
  const pCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.06, 10), mats.agedBrass);
  pCollar.position.set(0, 0.42, 0);
  const pPickF = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.22, 6), mats.castIron);
  pPickF.rotation.x = -Math.PI * 0.52;
  pPickF.position.set(0, 0.43, -0.11);
  const pPickB = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.16, 6), mats.darkIron);
  pPickB.rotation.x = Math.PI * 0.48;
  pPickB.position.set(0, 0.43, 0.08);
  pickaxe.add(pShaft, pCollar, pPickF, pPickB, buildWinterGauntlet(THREE, mats, 1, true));

  // 3) Lv3~5: 회전 증기 드릴 (Steam Drill)
  const drill = new THREE.Group();
  const dBody = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.058, 0.28, 12), mats.castIron);
  dBody.rotation.x = Math.PI * 0.5;
  dBody.position.set(0, 0.12, -0.08);
  const dBand = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.012, 8, 14), mats.agedBrass);
  dBand.position.set(0, 0.12, -0.14);
  const drillTip = new THREE.Mesh(new THREE.ConeGeometry(0.046, 0.24, 8), mats.copper);
  drillTip.rotation.x = -Math.PI * 0.5;
  drillTip.position.set(0, 0.12, -0.32);
  const dHand = buildWinterGauntlet(THREE, mats, 1, true);
  dHand.position.set(0.02, -0.02, 0.04);
  drill.add(dBody, dBand, drillTip, dHand);

  shovel.visible = false;
  pickaxe.visible = false;
  drill.visible = false;
  return { shovel, pickaxe, drill, drillTip };
}

export class FirstPersonViewmodel {
  constructor(THREE, camera) {
    this.THREE = THREE;
    this.camera = camera;
    const mats = getSteampunkMaterials(THREE);

    this.vmLight = new THREE.PointLight(0xffe0b2, 0.42, 1.5, 1.6);
    this.vmLight.position.set(-0.08, 0.2, -0.14);
    this.camera.add(this.vmLight);

    this.hammerUnlocked = false;
    this.excavateTimer = 0;
    this.excavateToolLevel = 0;

    // ── [우측 피벗] ───────────────────────────────────────────────────────────
    this.pivot = new THREE.Group();
    this.camera.add(this.pivot);

    // 1) 맨손 모드 오른손
    this.bareRightHand = buildWinterGauntlet(THREE, mats, 1, false, LONG_SLEEVE);
    this.bareRightHand.position.set(0.02, -0.02, 0.06);
    this.bareRightHand.rotation.set(0.14, 0.34, 0.14);
    this.pivot.add(this.bareRightHand);

    this.rightFist = buildWinterGauntlet(THREE, mats, 1, true, LONG_SLEEVE);
    this.rightFist.position.copy(this.bareRightHand.position);
    this.rightFist.visible = false;
    this.pivot.add(this.rightFist);

    // 2) 스팀펑크 열기 망치
    this.hammer = new THREE.Group();
    this.hammer.visible = false;
    this.pivot.add(this.hammer);

    this.slitMat = new THREE.MeshStandardMaterial({
      color: 0xff9a3c,
      emissive: new THREE.Color(0xff6a00),
      emissiveIntensity: 2.5,
      roughness: 0.22,
      metalness: 0.1,
    });

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.024, 0.62, 12), mats.wood);
    shaft.position.set(0, 0.15, 0);
    this.hammer.add(shaft);

    for (let i = 0; i < 7; i++) {
      const wrap = new THREE.Mesh(new THREE.TorusGeometry(0.0235, 0.0052, 6, 14), mats.leather);
      wrap.position.set(0, -0.095 + i * 0.029, 0);
      wrap.rotation.set(Math.PI * 0.5 + 0.22, 0, i * 0.4);
      this.hammer.add(wrap);
    }

    const pommel = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.024, 0.052, 12), mats.agedBrass);
    pommel.position.set(0, -0.175, 0);
    const pommelRing = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.0045, 6, 12), mats.agedBrass);
    pommelRing.position.set(0, -0.21, 0);
    this.hammer.add(pommel, pommelRing);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.029, 0.085, 10), mats.castIron);
    collar.position.set(0, 0.34, 0);
    const brassRing = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.0075, 8, 16), mats.agedBrass);
    brassRing.rotation.x = Math.PI * 0.5;
    brassRing.position.set(0, 0.298, 0);
    this.hammer.add(collar, brassRing);

    const headY = 0.44;
    const headBody = new THREE.Mesh(createChamferedBlockGeometry(THREE, 0.145, 0.145, 0.24, 0.015), mats.castIron);
    headBody.position.set(0, headY, -0.015);
    this.hammer.add(headBody);

    for (const zPos of [-0.105, 0.075]) {
      const band = new THREE.Mesh(createChamferedBlockGeometry(THREE, 0.158, 0.158, 0.036, 0.006), mats.agedBrass);
      band.position.set(0, headY, zPos);
      this.hammer.add(band);
    }

    const frontFace = new THREE.Mesh(createChamferedBlockGeometry(THREE, 0.162, 0.162, 0.028, 0.008), mats.darkIron);
    frontFace.position.set(0, headY, -0.146);
    const rearCap = new THREE.Mesh(createChamferedBlockGeometry(THREE, 0.132, 0.132, 0.034, 0.008), mats.agedBrass);
    rearCap.position.set(0, headY, 0.116);
    this.hammer.add(frontFace, rearCap);

    const rivetGeom = new THREE.SphereGeometry(0.0075, 8, 6);
    for (const zPos of [-0.105, 0.075]) {
      for (const side of [-1, 1]) {
        for (const yOff of [-0.042, 0.042]) {
          const rv = new THREE.Mesh(rivetGeom, mats.agedBrass);
          rv.position.set(side * 0.083, headY + yOff, zPos);
          this.hammer.add(rv);
        }
      }
      for (const xOff of [-0.042, 0.042]) {
        const rvTop = new THREE.Mesh(rivetGeom, mats.agedBrass);
        rvTop.position.set(xOff, headY + 0.083, zPos);
        this.hammer.add(rvTop);
      }
    }

    const slitGrooveG = new THREE.BoxGeometry(0.012, 0.098, 0.019);
    const slitGlowG = new THREE.BoxGeometry(0.011, 0.086, 0.012);
    for (const side of [-1, 1]) {
      for (const sz of [-0.05, -0.015, 0.02]) {
        const groove = new THREE.Mesh(slitGrooveG, mats.darkIron);
        groove.position.set(side * 0.084, headY, sz);
        const slit = new THREE.Mesh(slitGlowG, this.slitMat);
        slit.position.set(side * 0.0885, headY, sz);
        this.hammer.add(groove, slit);
      }
    }

    const topVent = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.024, 10), mats.agedBrass);
    topVent.position.set(0, headY + 0.086, -0.015);
    const topGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.027, 10), this.slitMat);
    topGlow.position.set(0, headY + 0.087, -0.015);
    this.hammer.add(topVent, topGlow);

    const pipeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.024, 0.25, 0.018),
      new THREE.Vector3(0.056, 0.28, 0.068),
      new THREE.Vector3(0.064, 0.36, 0.096),
      new THREE.Vector3(0.036, 0.43, 0.098),
    ]);
    const pipeMesh = new THREE.Mesh(new THREE.TubeGeometry(pipeCurve, 14, 0.0115, 8, false), mats.copper);
    this.hammer.add(pipeMesh);

    const flange1 = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.016, 10), mats.agedBrass);
    flange1.position.set(0.026, 0.255, 0.022);
    flange1.rotation.set(0.6, 0, -0.6);
    const flange2 = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.016, 10), mats.agedBrass);
    flange2.position.set(0.04, 0.43, 0.098);
    flange2.rotation.z = Math.PI * 0.5;
    this.hammer.add(flange1, flange2);

    this.rightHand = buildWinterGauntlet(THREE, mats, 1, true);
    this.rightHand.position.set(0.032, 0.015, 0.018);
    this.rightHand.rotation.set(0.55, -0.22, -0.18);
    this.hammer.add(this.rightHand);

    // 3) 자동 발굴 도구 3종
    this.tools = buildExcavationTools(THREE, mats);
    this.pivot.add(this.tools.shovel, this.tools.pickaxe, this.tools.drill);

    // ── [좌측 손 & 열탄 쇳덩이] ──────────────────────────────────────────────
    this.leftPivot = new THREE.Group();
    this.camera.add(this.leftPivot);
    this.leftHand = buildWinterGauntlet(THREE, mats, -1, false, LONG_SLEEVE);
    this.leftPivot.add(this.leftHand);
    this.leftFist = buildWinterGauntlet(THREE, mats, -1, true, LONG_SLEEVE);
    this.leftFist.visible = false;
    this.leftPivot.add(this.leftFist);

    this.coreMat = new THREE.MeshStandardMaterial({
      color: 0xffb347,
      emissive: new THREE.Color(0xff5e14),
      emissiveIntensity: clampEmissiveIntensity(4.2),
      roughness: 0.35,
      metalness: 0.65,
    });
    this.heldCoreMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.05, 1), this.coreMat);
    this.heldCoreMesh.position.set(...CORE_LOCAL);
    this.heldCoreMesh.visible = false;
    this.leftPivot.add(this.heldCoreMesh);

    // ── 스윙 궤적 리본 ────────────────────────────────────────────────────────
    this._trailTipLocal = new THREE.Vector3(0, 0.53, -0.15);
    this._trailBaseLocal = new THREE.Vector3(0, 0.34, 0.08);
    this._tmpA = new THREE.Vector3();
    this._tmpB = new THREE.Vector3();
    this._trailHistory = [];
    this._trailAlpha = 0;

    const vertCount = TRAIL_SEGMENTS * 2;
    const positions = new Float32Array(vertCount * 3);
    const colors = new Float32Array(vertCount * 3);
    const indices = [];
    for (let i = 0; i < TRAIL_SEGMENTS - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }

    this.trailGeom = new THREE.BufferGeometry();
    this.trailGeom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.trailGeom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.trailGeom.setIndex(indices);
    this.trailMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.trailMesh = new THREE.Mesh(this.trailGeom, this.trailMat);
    this.trailMesh.frustumCulled = false;
    this.trailMesh.visible = false;
    this.camera.add(this.trailMesh);

    this.animMode = 'idle'; // 'idle' | 'swing' | 'slam' | 'push' | 'punch' | 'excavate'
    this.punchSide = 'left';
    this.coreHand = { phase: 'none', t: 0, charge: 0 };
    this.animTime = 0;
    this.animDuration = 0.28;
    this.leftThrowTimer = 0;
    this.leftThrowDuration = BALANCE.thermalCore.recoverSec;
    this.bobTime = 0;
    this.reboundGlow = 0;
    this.holdBlend = 0;
    this.rollCycle = 0;   // 교대 굴리기 위상 (왼손 기준, 오른손은 +π)
    this.rollDrive = 0;   // 0: 공을 짚고만 있음 ~ 1: 굴리는 중
    this.rollRadius = BALANCE.snowball.rMin;
    this.rollAnchor = new THREE.Vector3(0, -0.3, -ROLL_REACH); // 공 앞 윗면의 카메라 기준 손 위치
    this._ballCam = new THREE.Vector3();
    this._upCam = new THREE.Vector3();
    this.lastYaw = null;
    this.lastPitch = null;
    this.swayX = 0;
    this.swayY = 0;
  }

  setHammerUnlocked(unlocked) {
    this.hammerUnlocked = Boolean(unlocked);
  }

  triggerSwing(isRebound = false) {
    this.animMode = 'swing';
    this.animTime = 0;
    this.animDuration = isRebound ? 0.28 : 0.30;
    this._trailHistory.length = 0;
    if (isRebound) this.reboundGlow = 1.0;
  }

  triggerSlam() {
    this.animMode = 'slam';
    this.animTime = 0;
    this.animDuration = 0.36;
    this._trailHistory.length = 0;
    this.reboundGlow = 0.85;
  }

  triggerPushSwing() {
    this.animMode = 'push';
    this.animTime = 0;
    this.animDuration = 0.26;
  }

  /** 맨손 파쇄 타격: 왼손 잽 / 오른손 스트레이트 */
  triggerPunch(side = 'left') {
    this.animMode = 'punch';
    this.animTime = 0;
    this.animDuration = side === 'left' ? 0.18 : 0.21;
    this.punchSide = side;
  }

  /** 왼손에 쥔 열탄의 월드 위치 (불티 연출용). 쥐고 있지 않으면 null */
  getHeldCoreWorldPosition(target) {
    if (!this.heldCoreMesh.visible) return null;
    this.camera.updateMatrixWorld(true);
    return this.heldCoreMesh.getWorldPosition(target);
  }

  /** 열탄이 손을 떠난 순간: 뻗은 팔이 제자리로 돌아온다 */
  triggerCoreThrow() {
    this.leftThrowTimer = this.leftThrowDuration;
  }

  triggerExcavate(toolLevel = 0) {
    this.excavateToolLevel = toolLevel;
    this.excavateTimer = 1.1;
    this.animMode = 'excavate';
    this.animTime = 0;
    this.animDuration = toolLevel >= 3 ? 0.24 : 0.28;
  }

  _updateActiveToolVisibility() {
    const isExcavating = this.excavateTimer > 0;
    this.tools.shovel.visible = isExcavating && this.excavateToolLevel === 0;
    this.tools.pickaxe.visible = isExcavating && this.excavateToolLevel >= 1 && this.excavateToolLevel <= 2;
    this.tools.drill.visible = isExcavating && this.excavateToolLevel >= 3;
    this.hammer.visible = !isExcavating && this.hammerUnlocked;
    // v67: 망치가 있어도 굴리는 동안에는 망치를 내리고 두 손으로 공을 짚는다
    const stowed = this._isHammerStowed();
    if (stowed) this.hammer.visible = false;
    const bare = !isExcavating && (!this.hammerUnlocked || stowed);
    const punching = this.animMode === 'punch';
    this.rightFist.visible = bare && punching;
    this.bareRightHand.visible = bare && !punching;
    this.leftFist.visible = punching;
    this.leftHand.visible = !punching;
  }

  _isHammerStowed() {
    return this.hammerUnlocked && this.animMode === 'idle' && this.holdBlend > 0.5;
  }

  /** 잡은 공의 실제 위치를 카메라 기준으로 옮겨, 손이 어느 시선 각도에서도 공 앞 윗면에 닿게 한다 */
  _trackHeldBall(dt, ball) {
    this.camera.updateMatrixWorld(true);
    const inv = this.camera.matrixWorldInverse;
    const c = this._ballCam.copy(ball.position).applyMatrix4(inv);
    const up = this._upCam.set(0, 1, 0).transformDirection(inv);
    const toCam = 1 / Math.max(0.01, c.length());
    // 접촉점 = 중심 + 반지름 * (위쪽 0.72 + 카메라 쪽 0.55)
    const r = ball.radius;
    const x = c.x + r * (up.x * 0.72 - c.x * toCam * 0.55);
    const y = c.y + r * (up.y * 0.72 - c.y * toCam * 0.55);
    const z = c.z + r * (up.z * 0.72 - c.z * toCam * 0.55);
    const k = ROLL_REACH / Math.max(0.2, Math.hypot(x, y, z));
    const follow = this.holdBlend < 0.05 ? 1 : 1 - Math.exp(-22 * dt);
    this.rollAnchor.x += (clamp(x * k, -0.22, 0.22) - this.rollAnchor.x) * follow;
    this.rollAnchor.y += (clamp(y * k, -0.46, -0.12) - this.rollAnchor.y) * follow;
    this.rollAnchor.z += (Math.min(-0.62, z * k) - this.rollAnchor.z) * follow;
    this.rollRadius += (r - this.rollRadius) * follow;
  }

  /** 한 손의 굴리기 자세: 앞으로 뻗기 -> 공 윗면을 누르며 아래·뒤로 쓸기 -> 들어서 되돌아가기 */
  _getRollPose(side, phase) {
    const m = BALANCE.handMotion;
    const drive = this.rollDrive;
    const fwd = Math.cos(phase);
    const press = Math.sin(phase);
    const a = this.rollAnchor;
    const spread = getRollHandSpread(this.rollRadius);
    const wrap = spread / m.handSpreadMaxM; // 큰 공일수록 손바닥을 안쪽으로 돌려 감싼다
    return [
      a.x + side * (spread - 0.012 * press * drive),
      a.y - m.rollStrokeLiftM * press * drive,
      a.z + 0.1 - m.rollStrokeForwardM * fwd * drive,
      0.46 + m.rollWristRad * (0.75 * fwd - 0.35 * press) * drive,
      side * (0.06 + 0.16 * wrap),
      side * (0.1 + 0.3 * wrap),
    ];
  }

  _updateTrailRibbon(dt, recordNow) {
    if (!this.hammerUnlocked || this.excavateTimer > 0) {
      this._trailAlpha = 0;
      this.trailMesh.visible = false;
      return;
    }

    if (recordNow) {
      this.pivot.updateMatrixWorld(true);
      this._tmpA.copy(this._trailTipLocal).applyMatrix4(this.pivot.matrix);
      this._tmpB.copy(this._trailBaseLocal).applyMatrix4(this.pivot.matrix);
      this._trailHistory.unshift({
        tip: this._tmpA.clone(),
        base: this._tmpB.clone(),
      });
      if (this._trailHistory.length > TRAIL_SEGMENTS) this._trailHistory.pop();
      this._trailAlpha = 1.0;
    } else {
      this._trailAlpha = Math.max(0, this._trailAlpha - dt * 6.5);
      if (this._trailAlpha <= 0.02) this._trailHistory.length = 0;
    }

    if (this._trailHistory.length < 2) {
      this.trailMesh.visible = false;
      return;
    }

    this.trailMesh.visible = true;
    const posAttr = this.trailGeom.attributes.position;
    const colAttr = this.trailGeom.attributes.color;
    const count = this._trailHistory.length;

    for (let i = 0; i < TRAIL_SEGMENTS; i++) {
      const sample = this._trailHistory[Math.min(i, count - 1)];
      const fade = Math.max(0, 1 - i / Math.max(1, count - 1)) * this._trailAlpha;
      const idx0 = i * 2;
      const idx1 = idx0 + 1;

      posAttr.setXYZ(idx0, sample.tip.x, sample.tip.y, sample.tip.z);
      posAttr.setXYZ(idx1, sample.base.x, sample.base.y, sample.base.z);

      colAttr.setXYZ(idx0, 1.0 * fade, 0.62 * fade, 0.14 * fade);
      colAttr.setXYZ(idx1, 0.9 * fade, 0.25 * fade, 0.04 * fade);
    }

    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    this.trailMat.opacity = 0.85 * this._trailAlpha;
  }

  _applyPose(bx, by, rollBlend, swX, swY, elapsedSec) {
    let px = 0.34 + bx + swX;
    let py = -0.32 + by + swY;
    let pz = -0.49;
    let rx = -0.18;
    let ry = 0.24;
    let rz = 0.26;

    // 맨손 모드 기본 오른손 각도 보정
    const stowed = this._isHammerStowed();
    if ((!this.hammerUnlocked || stowed) && this.excavateTimer <= 0) {
      px = 0.31 + bx + swX;
      py = -0.27 + by + swY;
      pz = -0.45;
      rx = 0.0;
      ry = 0.0;
      rz = 0.0;
    }

    let lx = -0.34 - bx * 0.65 + swX * 0.85;
    let ly = -0.28 + by * 0.8 + swY * 0.85;
    let lz = -0.45;
    let lrx = 0.14;
    let lry = -0.34;
    let lrz = -0.14;

    if (rollBlend > 0.001) {
      const left = this._getRollPose(-1, this.rollCycle);
      [lx, ly, lz, lrx, lry, lrz] = mixPose([lx, ly, lz, lrx, lry, lrz], left, rollBlend);

      if (this.hammerUnlocked && !stowed) {
        // 망치를 화면 아래로 내린다 (절반 지점에서 빈손으로 교체)
        if (this.animMode === 'idle') py -= 0.62 * smooth(Math.min(1, rollBlend * 2));
      } else {
        const right = this._getRollPose(1, this.rollCycle + Math.PI);
        // 맨손 장갑은 피벗 안에서 이미 (0.14, 0.34, 0.14) 돌아가 있어 그만큼 빼 준다
        right[0] -= 0.02;
        right[1] += 0.02;
        right[2] -= 0.06;
        right[3] -= 0.14;
        right[4] -= 0.34;
        right[5] -= 0.14;
        // 왼손과 좌우 대칭: 팔꿈치가 바깥을 향한다
        [px, py, pz, rx, ry, rz] = mixPose([px, py, pz, rx, ry, rz], right, rollBlend);
        if (stowed) py -= 0.5 * (1 - smooth(clamp((rollBlend - 0.5) * 2, 0, 1)));
      }
    }

    // [F] 열탄 차지 & 릴리즈 왼손 모션
    const { phase, t: handT, charge } = this.coreHand;
    let handPose = null;
    let coreVisible = false;
    let coreScale = 1;
    if (phase === 'pull') {
      // 1) 주머니 속으로 쑥 -> 달궈진 열탄을 쥐고 가슴 앞으로
      if (handT < 0.42) {
        handPose = mixPose(HAND_IDLE, HAND_POCKET, smooth(handT / 0.42));
      } else {
        handPose = mixPose(HAND_POCKET, HAND_CHEST, 1 - Math.pow(1 - (handT - 0.42) / 0.58, 2));
        coreVisible = true;
      }
      // 몸을 쓰는 느낌: 왼손이 주머니로 갈 때 오른손은 몸쪽으로 살짝 당겨진다
      const recoil = Math.sin(handT * Math.PI);
      pz += 0.055 * recoil;
      py -= 0.022 * recoil;
      px -= 0.015 * recoil;
      rx += 0.08 * recoil;
    } else if (phase === 'hold') {
      // 2) 충전량만큼 뒤·아래로 당기고 미세하게 떨린다
      handPose = mixPose(HAND_CHEST, HAND_WINDUP, smooth(charge));
      const shake = 0.0045 * charge * charge;
      handPose[0] += Math.sin(elapsedSec * 61) * shake;
      handPose[1] += Math.sin(elapsedSec * 73 + 1.3) * shake;
      coreVisible = true;
    } else if (phase === 'pitch') {
      // 3) 아래에서 앞·위로 밀어 올리며 팔을 뻗는다. 끝(t = 1)에서 실제 열탄이 떠난다
      const from = mixPose(HAND_CHEST, HAND_WINDUP, smooth(charge));
      const e = 1 - Math.pow(1 - handT, 2.2);
      handPose = mixPose(from, HAND_EXTENDED, e);
      handPose[1] -= Math.sin(Math.min(1, handT * 1.6) * Math.PI) * 0.06;
      coreVisible = true;
      coreScale = 1 + 0.5 * e;
      // 손목 스냅: 마지막 구간에서 뒤로 젖혔다가 놓는 순간 앞으로 탁 꺾는다
      const m = BALANCE.handMotion;
      if (handT > m.snapStart) {
        const u = (handT - m.snapStart) / (1 - m.snapStart);
        handPose[3] += m.snapCockRad * (u < 0.4 ? smooth(u / 0.4) : 1 - Math.pow((u - 0.4) / 0.6, 2));
      }
      const counter = Math.sin(handT * Math.PI); // 왼팔을 뻗는 동안 오른손은 뒤로 균형을 잡는다
      pz += 0.035 * counter;
      py -= 0.012 * counter;
    } else if (this.leftThrowTimer > 0) {
      // 놓은 직후: 손목과 팔이 조금 더 따라 나갔다가(앞반동) 부드럽게 감속하며 돌아온다
      const u = 1 - this.leftThrowTimer / this.leftThrowDuration;
      const back = 1 - Math.pow(1 - smooth(clamp((u - 0.14) / 0.86, 0, 1)), 1.7);
      const follow = Math.sin(Math.min(1, u / 0.5) * Math.PI);
      handPose = mixPose(HAND_EXTENDED, [lx, ly, lz, lrx, lry, lrz], back);
      handPose[1] -= 0.045 * follow;
      handPose[2] -= 0.05 * follow;
      handPose[3] -= BALANCE.handMotion.followThroughRad * follow;
    }
    this.heldCoreMesh.visible = coreVisible;
    this.heldCoreMesh.scale.setScalar(coreScale);
    if (handPose) {
      [lx, ly, lz, lrx, lry, lrz] = handPose;
      lx += swX * 0.5;
      ly += swY * 0.5 + by * 0.4;
    }

    if (this.animMode === 'swing') {
      const t = Math.min(1, this.animTime / Math.max(0.01, this.animDuration));
      if (t < 0.24) {
        const u = t / 0.24;
        const e = u * u * (3 - 2 * u);
        px += 0.13 * e;
        py += 0.09 * e;
        pz += 0.06 * e;
        rx += 0.18 * e;
        ry -= 0.54 * e;
        rz -= 0.44 * e;
        lx -= 0.04 * e;
        lz += 0.05 * e;
      } else if (t < 0.54) {
        const u = (t - 0.24) / 0.3;
        const e = 1 - Math.pow(1 - u, 3);
        px += 0.13 - 0.56 * e;
        py += 0.09 - 0.08 * e;
        pz += 0.06 - 0.24 * e;
        rx += 0.18 - 0.62 * e;
        ry += -0.54 + 1.56 * e;
        rz += -0.44 + 1.12 * e;
        lx -= 0.04 + 0.07 * e;
        ly -= 0.05 * e;
        lz += 0.05 + 0.08 * e;
        lrz -= 0.24 * e;
      } else {
        const u = (t - 0.54) / 0.46;
        const e = 1 - Math.pow(1 - u, 2.4);
        px += -0.43 * (1 - e);
        py += 0.01 * (1 - e);
        pz += -0.18 * (1 - e);
        rx += -0.44 * (1 - e);
        ry += 1.02 * (1 - e);
        rz += 0.68 * (1 - e);
        lx -= 0.11 * (1 - e);
        ly -= 0.05 * (1 - e);
        lz += 0.13 * (1 - e);
        lrz -= 0.24 * (1 - e);
      }
    } else if (this.animMode === 'slam') {
      const t = Math.min(1, this.animTime / Math.max(0.01, this.animDuration));
      if (t < 0.3) {
        const u = t / 0.3;
        const e = u * u * (3 - 2 * u);
        px -= 0.16 * e;
        py += 0.28 * e;
        pz += 0.05 * e;
        rx += 0.64 * e;
        ry -= 0.36 * e;
        rz += 0.1 * e;
        lx += 0.06 * e;
        ly += 0.12 * e;
        lrx += 0.25 * e;
      } else if (t < 0.55) {
        const u = (t - 0.3) / 0.25;
        const e = u * u * u;
        px += -0.16 - 0.04 * e;
        py += 0.28 - 0.48 * e;
        pz += 0.05 - 0.26 * e;
        rx += 0.64 - 1.88 * e;
        ry += -0.36 + 0.06 * e;
        rz += 0.1 - 0.06 * e;
        lx += 0.06 - 0.12 * e;
        ly += 0.12 - 0.22 * e;
        lrx += 0.25 - 0.55 * e;
      } else {
        const u = (t - 0.55) / 0.45;
        const e = 1 - Math.pow(1 - u, 2.3);
        px += -0.2 * (1 - e);
        py += -0.2 * (1 - e);
        pz += -0.21 * (1 - e);
        rx += -1.24 * (1 - e);
        ry += -0.3 * (1 - e);
        rz += 0.04 * (1 - e);
        lx += -0.06 * (1 - e);
        ly += -0.1 * (1 - e);
        lrx += -0.3 * (1 - e);
      }
    } else if (this.animMode === 'push') {
      const t = Math.min(1, this.animTime / Math.max(0.01, this.animDuration));
      const snap = Math.sin(t * Math.PI);
      px -= 0.14 * snap;
      py += 0.04 * snap;
      pz -= 0.26 * snap;
      rx -= 0.48 * snap;
      ry += 0.28 * snap;
    } else if (this.animMode === 'punch') {
      const t = Math.min(1, this.animTime / Math.max(0.01, this.animDuration));
      // 살짝 당겼다가 빠르게 내뻗고 돌아온다 (-0.25 -> 1 -> 0)
      const k = t < 0.16 ? -0.25 * (t / 0.16) : t < 0.46 ? -0.25 + 1.25 * (1 - Math.pow(1 - (t - 0.16) / 0.3, 3)) : 1 - smooth((t - 0.46) / 0.54);
      const guard = Math.min(1, Math.sin(Math.min(1, t * 1.15) * Math.PI) * 1.6);
      if (this.punchSide === 'left') {
        lx += 0.27 * k;
        ly += 0.12 * k;
        lz -= 0.36 * k;
        lrx -= 0.2 * k;
        lry += 0.3 * k;
        lrz -= 0.45 * k;
        pz += 0.05 * guard;
      } else {
        px -= 0.29 * k;
        py += 0.14 * k;
        pz -= 0.46 * k;
        rx -= 0.16 * k;
        ry += 0.12 * k;
        rz += 0.5 * k;
        lz += 0.06 * guard;
        ly += 0.04 * guard;
      }
    } else if (this.animMode === 'excavate') {
      const t = Math.min(1, this.animTime / Math.max(0.01, this.animDuration));
      const dig = Math.sin(t * Math.PI);
      px -= 0.08 * dig;
      py -= 0.12 * dig;
      pz -= 0.18 * dig;
      rx -= 0.85 * dig;
    }

    this.pivot.position.set(px, py, pz);
    this.pivot.rotation.set(rx, ry, rz);
    this.leftPivot.position.set(lx, ly, lz);
    this.leftPivot.rotation.set(lrx, lry, lrz);
  }

  update(dt, elapsedSec, moveSpeed = 0, heldBall = null, playerYaw = 0, playerPitch = 0, coreHand = null) {
    this.coreHand = coreHand || { phase: 'none', t: 0, charge: 0 };
    if (this.excavateTimer > 0) {
      this.excavateTimer = Math.max(0, this.excavateTimer - dt);
      if (this.tools.drill.visible) {
        this.tools.drillTip.rotation.y += dt * 28.0;
      }
    }
    if (this.leftThrowTimer > 0) {
      this.leftThrowTimer = Math.max(0, this.leftThrowTimer - dt);
    }

    if (heldBall) this._trackHeldBall(dt, heldBall);
    const rollRate = heldBall ? getRollCycleRate(moveSpeed, heldBall.radius) : 0;
    this.rollCycle = (this.rollCycle + rollRate * dt) % (Math.PI * 2);
    this.rollDrive += ((rollRate > 0 ? 1 : 0) - this.rollDrive) * (1 - Math.exp(-7 * dt));

    const spdNorm = Math.min(1.5, moveSpeed / 6.0);
    if (moveSpeed > 0.2) this.bobTime += dt * (7.2 + spdNorm * 3.0);
    else this.bobTime += dt * 1.45;

    // 공을 짚은 손은 걸음·숨쉬기에 흔들리지 않는다
    const bobAmp = (moveSpeed > 0.2 ? 0.015 * Math.min(1.3, spdNorm) : 0.0038) * (1 - this.holdBlend);
    const bx = Math.cos(this.bobTime) * bobAmp;
    const by = Math.abs(Math.sin(this.bobTime)) * bobAmp * 1.35;

    if (this.lastYaw !== null) {
      let dyaw = playerYaw - this.lastYaw;
      if (dyaw > Math.PI) dyaw -= Math.PI * 2;
      if (dyaw < -Math.PI) dyaw += Math.PI * 2;
      const dpitch = playerPitch - this.lastPitch;
      const targetSwayX = Math.max(-0.042, Math.min(0.042, -dyaw * 0.45));
      const targetSwayY = Math.max(-0.032, Math.min(0.032, -dpitch * 0.45));
      const k = 1 - Math.exp(-11 * dt);
      this.swayX += (targetSwayX - this.swayX) * k;
      this.swayY += (targetSwayY - this.swayY) * k;
    }
    this.lastYaw = playerYaw;
    this.lastPitch = playerPitch;

    const targetHold = heldBall ? 1 : 0;
    this.holdBlend += (targetHold - this.holdBlend) * (1 - Math.exp(-9.5 * dt));

    let recordTrail = false;
    if (this.animMode !== 'idle') {
      this.animTime += dt;
      const prog = this.animTime / Math.max(0.01, this.animDuration);
      if (this.animMode === 'swing' && prog >= 0.2 && prog <= 0.62) recordTrail = true;
      if (this.animMode === 'slam' && prog >= 0.26 && prog <= 0.6) recordTrail = true;
      if (this.animTime >= this.animDuration) {
        this.animMode = 'idle';
        this.animTime = 0;
      }
    }

    this.reboundGlow = Math.max(0, this.reboundGlow - dt * 2.2);
    const pulse = 2.6 + 0.35 * Math.sin(elapsedSec * 5.2) + this.reboundGlow * 2.4 + this.holdBlend * 0.55;
    this.slitMat.emissiveIntensity = pulse;
    this._updateActiveToolVisibility();
    this._applyPose(bx, by, this.holdBlend, this.swayX, this.swayY, elapsedSec);
    const coreGlow = this.heldCoreMesh.visible ? 0.25 + 0.3 * this.coreHand.charge : 0;
    this.vmLight.intensity = 0.42 + this.reboundGlow * 0.28 + coreGlow;
    this._updateTrailRibbon(dt, recordTrail);
  }
}

export { FirstPersonViewmodel as ThermalHammerView };
