/**
 * SNOWBOUND HEARTH — Phase 4 Toon/Comic Ink Thermal Hammer 3D Viewmodel + Orange-Gold Heat Trail Ribbon
 * - MeshToonMaterial + Inverted Hull 검정 외곽선
 * - 좌클릭 횡스윙 / 우클릭 수직 내려찍기 시 주황-황금 열기 트레일 리본(Trail Mesh) 동적 렌더링
 */

import { createToonMaterial, applyInkOutlines } from '../art/toonStyle.js?v=54';

const TRAIL_SEGMENTS = 12;

export class ThermalHammerView {
  constructor(THREE, camera) {
    this.THREE = THREE;
    this.camera = camera;

    this.pivot = new THREE.Group();
    this.camera.add(this.pivot);

    // 근거리 뷰모델 전용 밝은 코믹 보조광
    const vmLight = new THREE.PointLight(0xeef8ff, 1.05, 1.8, 1.4);
    vmLight.position.set(-0.1, 0.24, -0.08);
    this.camera.add(vmLight);

    const mat = (color, opts = {}) => createToonMaterial(THREE, color, opts);

    const shaftMat = mat(0x6e4326);
    const gripMat = mat(0x281e1c);
    const ironMat = mat(0x364454);
    const brassMat = mat(0xf0b23a);
    const gloveMat = mat(0x875632);
    const cuffMat = mat(0xeaf6ff);
    const sleeveMat = mat(0x2d689c);

    this.coreMat = mat(0xffaa22, {
      emissive: 0xff6210,
      emissiveIntensity: 1.7,
    });

    // 망치 본체
    this.hammer = new THREE.Group();
    this.pivot.add(this.hammer);

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.026, 0.62, 8), shaftMat);
    shaft.position.set(0, 0.16, 0);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.029, 0.22, 8), gripMat);
    grip.position.set(0, -0.02, 0);
    const pommel = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.026, 0.048, 8), brassMat);
    pommel.position.set(0, -0.15, 0);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.03, 0.08, 8), ironMat);
    collar.position.set(0, 0.36, 0);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.008, 6, 12), brassMat);
    ring.rotation.x = Math.PI * 0.5;
    ring.position.set(0, 0.325, 0);
    this.hammer.add(shaft, grip, pommel, collar, ring);

    // 팔각 주철 헤드 + 황동 타격면 + 발광 용암 코어 + 리브 + 증기 배출구
    const headBody = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.082, 0.24, 8), ironMat);
    headBody.rotation.x = Math.PI * 0.5;
    headBody.position.set(0, 0.445, -0.015);
    const frontFace = new THREE.Mesh(new THREE.CylinderGeometry(0.094, 0.088, 0.038, 8), brassMat);
    frontFace.rotation.x = Math.PI * 0.5;
    frontFace.position.set(0, 0.445, -0.145);
    const rearCap = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.084, 0.044, 8), brassMat);
    rearCap.rotation.x = Math.PI * 0.5;
    rearCap.position.set(0, 0.445, 0.115);
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.089, 0.089, 0.09, 8), this.coreMat);
    core.rotation.x = Math.PI * 0.5;
    core.position.set(0, 0.445, -0.015);
    core.userData.noOutline = true;
    this.hammer.add(headBody, frontFace, rearCap, core);

    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.018, 0.13), ironMat);
      rib.position.set(Math.cos(a) * 0.087, 0.445 + Math.sin(a) * 0.087, -0.015);
      rib.rotation.z = a;
      this.hammer.add(rib);
    }

    for (const side of [-1, 1]) {
      const vent = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.024, 0.055, 6), ironMat);
      vent.rotation.z = side * Math.PI * 0.5;
      vent.position.set(side * 0.094, 0.455, 0.055);
      const ventGlow = new THREE.Mesh(new THREE.CircleGeometry(0.014, 6), this.coreMat);
      ventGlow.rotation.y = side * Math.PI * 0.5;
      ventGlow.position.set(side * 0.122, 0.455, 0.055);
      ventGlow.userData.noOutline = true;
      this.hammer.add(vent, ventGlow);
    }

    // 양손 글러브 그립
    const makeHand = (y, side) => {
      const g = new THREE.Group();
      g.position.set(0, y, 0.01);
      const fist = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.075, 0.084), gloveMat);
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.052, 0.05, 8), cuffMat);
      cuff.position.set(side * 0.015, -0.055, 0.055);
      cuff.rotation.x = 0.72;
      const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.044, 0.44, 8), sleeveMat);
      sleeve.position.set(side * 0.055, -0.22, 0.2);
      sleeve.rotation.set(0.75, 0, -side * 0.18);
      g.add(fist, cuff, sleeve);
      return g;
    };
    this.hammer.add(makeHand(0.055, 1), makeHand(-0.075, -1));

    // Style 3: Inverted Hull 굵은 검정 잉크 외곽선 부착
    applyInkOutlines(THREE, this.hammer, 1.07);

    // 주황-황금 열기 트레일 리본 메쉬 (카메라 로컬 공간)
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
      opacity: 0.0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.trailMesh = new THREE.Mesh(this.trailGeom, this.trailMat);
    this.trailMesh.frustumCulled = false;
    this.trailMesh.visible = false;
    this.camera.add(this.trailMesh);

    // 대기 자세 기준값
    this.restPos = new THREE.Vector3(0.32, -0.34, -0.58);
    this.restRot = new THREE.Euler(0.14, 0.36, -0.26);

    this.anim = { type: null, t: 0, dur: 0.3 };
    this.burstGlow = 0;
    this._isReboundTrail = false;

    this.pivot.position.copy(this.restPos);
    this.pivot.rotation.copy(this.restRot);
  }

  /** 좌클릭: 횡스윙(우 -> 좌 채찍 휘두르기) + 열기 트레일 리본 활성화 */
  triggerSwing(isRebound = false) {
    this.anim = { type: 'swing', t: 0, dur: 0.32 };
    this.burstGlow = Math.max(this.burstGlow, isRebound ? 1.0 : 0.72);
    this._isReboundTrail = Boolean(isRebound);
    this._trailHistory.length = 0;
    this._trailAlpha = 1.0;
  }

  /** 우클릭: 수직 내려찍기 + 강렬한 황금 열기 트레일 리본 활성화 */
  triggerSlam() {
    this.anim = { type: 'slam', t: 0, dur: 0.44 };
    this.burstGlow = 1.0;
    this._isReboundTrail = true;
    this._trailHistory.length = 0;
    this._trailAlpha = 1.0;
  }

  _updateTrailRibbon(dt) {
    const activeAnim = Boolean(this.anim.type) && this.anim.t < this.anim.dur * 0.72;
    if (activeAnim) {
      this.pivot.updateMatrix();
      this._tmpA.copy(this._trailTipLocal).applyMatrix4(this.pivot.matrix);
      this._tmpB.copy(this._trailBaseLocal).applyMatrix4(this.pivot.matrix);
      this._trailHistory.unshift({
        ax: this._tmpA.x, ay: this._tmpA.y, az: this._tmpA.z,
        bx: this._tmpB.x, by: this._tmpB.y, bz: this._tmpB.z,
      });
      if (this._trailHistory.length > TRAIL_SEGMENTS) this._trailHistory.pop();
      this._trailAlpha = 1.0;
    } else if (this._trailAlpha > 0) {
      this._trailAlpha = Math.max(0, this._trailAlpha - dt * 5.2);
    }

    if (this._trailAlpha <= 0.01 || this._trailHistory.length < 2) {
      this.trailMesh.visible = false;
      return;
    }

    this.trailMesh.visible = true;
    this.trailMat.opacity = this._trailAlpha * (this._isReboundTrail ? 0.92 : 0.78);

    const pos = this.trailGeom.attributes.position.array;
    const col = this.trailGeom.attributes.color.array;
    const lastIdx = this._trailHistory.length - 1;

    for (let i = 0; i < TRAIL_SEGMENTS; i++) {
      const sample = this._trailHistory[Math.min(i, lastIdx)];
      const fade = Math.max(0, 1 - i / Math.max(1, TRAIL_SEGMENTS - 1));
      const v0 = i * 6;
      pos[v0] = sample.ax;
      pos[v0 + 1] = sample.ay;
      pos[v0 + 2] = sample.az;
      pos[v0 + 3] = sample.bx;
      pos[v0 + 4] = sample.by;
      pos[v0 + 5] = sample.bz;

      // 바깥쪽 끝(황금-백열) -> 안쪽 자루(강렬한 주황) 코믹 그라데이션
      col[v0] = 1.0 * fade;
      col[v0 + 1] = (this._isReboundTrail ? 0.95 : 0.78) * fade;
      col[v0 + 2] = (this._isReboundTrail ? 0.42 : 0.14) * fade;
      col[v0 + 3] = 1.0 * fade * 0.75;
      col[v0 + 4] = 0.38 * fade * 0.75;
      col[v0 + 5] = 0.05 * fade * 0.75;
    }
    this.trailGeom.attributes.position.needsUpdate = true;
    this.trailGeom.attributes.color.needsUpdate = true;
  }

  update(dt, elapsedSec, { bobX = 0, bobY = 0, isHolding = false, hammerLevel = 0 } = {}) {
    const holdOffX = isHolding ? 0.05 : 0;
    const holdOffY = isHolding ? -0.05 + Math.sin(elapsedSec * 5.2) * 0.01 : 0;

    let px = this.restPos.x + bobX * 0.75 + holdOffX;
    let py = this.restPos.y + bobY * 0.85 + holdOffY;
    let pz = this.restPos.z;
    let rx = this.restRot.x + (isHolding ? 0.14 : 0);
    let ry = this.restRot.y;
    let rz = this.restRot.z - (isHolding ? 0.12 : 0);

    if (this.anim.type) {
      this.anim.t += dt;
      const u = Math.min(1, this.anim.t / this.anim.dur);
      const smooth = (k) => k * k * (3 - 2 * k);

      if (this.anim.type === 'swing') {
        if (u < 0.18) {
          const k = smooth(u / 0.18);
          px += 0.18 * k;
          py += 0.04 * k;
          pz += 0.08 * k;
          rx += 0.35 * k;
          ry -= 0.72 * k;
          rz -= 0.92 * k;
        } else if (u < 0.48) {
          const k = Math.pow((u - 0.18) / 0.3, 0.55);
          px += 0.18 - 0.76 * k;
          py += 0.04 - 0.12 * Math.sin(k * Math.PI);
          pz += 0.08 - 0.24 * Math.sin(k * Math.PI);
          rx += 0.35 + 0.52 * k;
          ry += -0.72 + 2.15 * k;
          rz += -0.92 + 2.15 * k;
        } else {
          const k = 1 - smooth((u - 0.48) / 0.52);
          px -= 0.58 * k;
          rx += 0.87 * k;
          ry += 1.43 * k;
          rz += 1.23 * k;
        }
      } else if (this.anim.type === 'slam') {
        if (u < 0.22) {
          const k = smooth(u / 0.22);
          px -= 0.28 * k;
          py += 0.34 * k;
          pz += 0.06 * k;
          rx += 0.92 * k;
          ry -= 0.34 * k;
          rz += 0.26 * k;
        } else if (u < 0.44) {
          const k = Math.pow((u - 0.22) / 0.22, 2.2);
          px -= 0.28;
          py += 0.34 - 0.56 * k;
          pz += 0.06 - 0.3 * k;
          rx += 0.92 - 2.32 * k;
          ry -= 0.34;
          rz += 0.26;
        } else if (u < 0.64) {
          const vib = Math.sin((u - 0.44) * 90) * 0.025;
          px -= 0.28;
          py -= 0.22;
          pz -= 0.24;
          rx += -1.4 + vib;
          ry -= 0.34;
          rz += 0.26;
        } else {
          const k = 1 - smooth((u - 0.64) / 0.36);
          px -= 0.28 * k;
          py -= 0.22 * k;
          pz -= 0.24 * k;
          rx -= 1.4 * k;
          ry -= 0.34 * k;
          rz += 0.26 * k;
        }
      }

      if (u >= 1) this.anim.type = null;
    }

    this.pivot.position.set(px, py, pz);
    this.pivot.rotation.set(rx, ry, rz);
    this._updateTrailRibbon(dt);

    if (this.burstGlow > 0) this.burstGlow = Math.max(0, this.burstGlow - dt * 2.5);
    const pulse = 0.22 * Math.sin(elapsedSec * (5.8 + hammerLevel * 0.35));
    this.coreMat.emissiveIntensity = 1.45 + hammerLevel * 0.12 + pulse + this.burstGlow * 2.8 + (isHolding ? 0.42 : 0);
    if (this.burstGlow > 0.35) {
      this.coreMat.emissive.setHex(0xfff5a8);
    } else if (isHolding || hammerLevel >= 4) {
      this.coreMat.emissive.setHex(0xff9b24);
    } else {
      this.coreMat.emissive.setHex(0xff5a12);
    }
  }
}
