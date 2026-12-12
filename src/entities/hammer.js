/**
 * SNOWBOUND HEARTH — High-Detail 1st-Person Steampunk Thermal Hammer & Fur-Cuffed Gauntlets Viewmodel
 *
 * - 우측 손 & 열기 망치:
 *   * 가죽 끈을 감은 나무 자루 + 손잡이 끝 황동 캡
 *   * 모서리 챔퍼/베벨 주철 헤드(#2F3338, metalness 0.75, roughness 0.42) + 양쪽 낡은 황동 밴드(#B88944, metalness 0.85, roughness 0.32) + 구형 리벳 12개
 *   * 측면 3줄 수직 발광 열기 슬릿(emissive #FF6A00, intensity 2.5 -> Bloom 반응) + 굽은 구리 증기 파이프
 *   * 짙은 갈색 가죽 + 손등 철제 플레이트 + 하얀 양털 커프스 방한 장갑 오른손
 * - 좌측 보조 손:
 *   * 화면 좌측 하단 방한 가죽·양털 장갑 왼손
 *   * 눈덩이 굴리기(HELD_ROLLING) 시 앞으로 뻗어 미는 포즈로 부드럽게 보간 + 망치 스윙 시 반동 모션
 * - 걷기 봅핑(Bobbing) + 시선 회전 무기 지연(Weapon Sway) + 선딜/후딜 타격 모션 + 주황 열기 스윙 궤적(Trail)
 */

import { getSteampunkMaterials } from '../art/steampunkMaterials.js?v=64';

const TRAIL_SEGMENTS = 14;

/** 모서리를 깎은 챔퍼 팔각 단면 ExtrudeGeometry 생성 (망치 헤드용) */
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

/** 방한 가죽 장갑 + 손등 철제 플레이트 + 하얀 양털 커프스 + 겨울 코트 소매 생성 */
function buildWinterGauntlet(THREE, mats, side = 1, gripping = true) {
  const hand = new THREE.Group();
  const sleeveMat = new THREE.MeshStandardMaterial({
    color: 0x35404a,
    map: mats.textures.leatherTex.map,
    bumpMap: mats.textures.leatherTex.bumpMap,
    bumpScale: 0.02,
    roughness: 0.84,
    metalness: 0.04,
  });

  // 1) 가죽 손바닥/손등 (둥글게 다듬어진 형태)
  const palm = new THREE.Mesh(createChamferedBlockGeometry(THREE, 0.078, 0.072, 0.096, 0.012), mats.leather);
  hand.add(palm);

  // 2) 손등 철제 보호 플레이트 + 황동 리벳 2개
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

  // 3) 손가락 4마디 + 엄지
  if (gripping) {
    // 자루를 단단히 감아 쥔 손가락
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
    // 왼손: 살짝 굽힌 자연스러운 방한 장갑 손가락 (굴릴 때 앞으로 뻗어 미는 실루엣)
    for (let f = 0; f < 4; f++) {
      const fx = -0.026 + f * 0.0175;
      const len = f === 1 || f === 2 ? 0.046 : 0.038;
      const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.0095, len, 4, 8), mats.leather);
      finger.position.set(fx, -0.002, -0.068);
      finger.rotation.x = Math.PI * 0.44;
      hand.add(finger);
    }
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.0115, 0.036, 4, 8), mats.leather);
    thumb.position.set(0.042, -0.008, -0.026);
    thumb.rotation.set(Math.PI * 0.38, 0, -0.55);
    hand.add(thumb);
  }

  // 4) 손목 하얀 양털 커프스 (풍성하게 겹친 털 링)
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

  // 5) 황동 버클 스트랩 + 겨울 방한 코트 소매
  const strap = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.006, 6, 14), mats.agedBrass);
  strap.position.set(side * 0.006, -0.012, 0.042);
  hand.add(strap);

  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.054, 0.062, 0.36, 10), sleeveMat);
  sleeve.rotation.x = Math.PI * 0.5;
  sleeve.position.set(side * 0.015, -0.028, 0.255);
  hand.add(sleeve);

  return hand;
}

export class ThermalHammerView {
  constructor(THREE, camera) {
    this.THREE = THREE;
    this.camera = camera;
    const mats = getSteampunkMaterials(THREE);

    // 근거리 뷰모델 전용 은은한 따뜻한 보조광 (양털 커프스 백화 방지)
    this.vmLight = new THREE.PointLight(0xffe0b2, 0.42, 1.5, 1.6);
    this.vmLight.position.set(-0.08, 0.2, -0.14);
    this.camera.add(this.vmLight);

    // ── [우측 손 & 다중 파츠 열기 망치] ───────────────────────────────────────
    this.pivot = new THREE.Group();
    this.camera.add(this.pivot);

    this.hammer = new THREE.Group();
    this.pivot.add(this.hammer);

    // 3줄 수직 발광 열기 슬릿용 HDR 발광 머티리얼 (emissive #FF6A00, intensity 2.5 -> Bloom 반응)
    this.slitMat = new THREE.MeshStandardMaterial({
      color: 0xff9a3c,
      emissive: new THREE.Color(0xff6a00),
      emissiveIntensity: 2.5,
      roughness: 0.22,
      metalness: 0.1,
    });

    // 1) 오일드 나무 자루 + 사선 가죽 끈 감기 + 손잡이 끝 황동 캡
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.024, 0.62, 12), mats.wood);
    shaft.position.set(0, 0.15, 0);
    this.hammer.add(shaft);

    // 손잡이에 사선으로 감긴 가죽 스트랩 7겹
    for (let i = 0; i < 7; i++) {
      const wrap = new THREE.Mesh(new THREE.TorusGeometry(0.0235, 0.0052, 6, 14), mats.leather);
      wrap.position.set(0, -0.095 + i * 0.029, 0);
      wrap.rotation.set(Math.PI * 0.5 + 0.22, 0, i * 0.4);
      this.hammer.add(wrap);
    }

    // 손잡이 끝 황동 폼멜 캡 + 고리
    const pommel = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.024, 0.052, 12), mats.agedBrass);
    pommel.position.set(0, -0.175, 0);
    const pommelRing = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.0045, 6, 12), mats.agedBrass);
    pommelRing.position.set(0, -0.21, 0);
    this.hammer.add(pommel, pommelRing);

    // 자루 상단 주철 소켓 칼라 + 황동 너트 링
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.029, 0.085, 10), mats.castIron);
    collar.position.set(0, 0.34, 0);
    const brassRing = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.0075, 8, 16), mats.agedBrass);
    brassRing.rotation.x = Math.PI * 0.5;
    brassRing.position.set(0, 0.298, 0);
    this.hammer.add(collar, brassRing);

    // 2) 챔퍼/베벨 주철 망치 헤드 (#2F3338)
    const headY = 0.44;
    const headBody = new THREE.Mesh(
      createChamferedBlockGeometry(THREE, 0.145, 0.145, 0.24, 0.015),
      mats.castIron
    );
    headBody.position.set(0, headY, -0.015);
    this.hammer.add(headBody);

    // 양쪽을 감싸는 낡은 황동 보강 밴드 (#B88944) + 앞/뒤 타격면 캡
    for (const zPos of [-0.105, 0.075]) {
      const band = new THREE.Mesh(
        createChamferedBlockGeometry(THREE, 0.158, 0.158, 0.036, 0.006),
        mats.agedBrass
      );
      band.position.set(0, headY, zPos);
      this.hammer.add(band);
    }

    const frontFace = new THREE.Mesh(
      createChamferedBlockGeometry(THREE, 0.162, 0.162, 0.028, 0.008),
      mats.darkIron
    );
    frontFace.position.set(0, headY, -0.146);
    const rearCap = new THREE.Mesh(
      createChamferedBlockGeometry(THREE, 0.132, 0.132, 0.034, 0.008),
      mats.agedBrass
    );
    rearCap.position.set(0, headY, 0.116);
    this.hammer.add(frontFace, rearCap);

    // 황동 밴드 위 12개 구형 리벳 (좌/우/상 각 2줄)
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

    // 3) 헤드 양 측면 3줄 수직 발광 열기 슬릿 (베벨 헤드 반폭 0.085m 바깥에 정확히 돌출, emissive #FF6A00, Bloom 반응)
    const slitGrooveG = new THREE.BoxGeometry(0.012, 0.098, 0.019);
    const slitGlowG = new THREE.BoxGeometry(0.011, 0.086, 0.012);
    for (const side of [-1, 1]) {
      for (const sz of [-0.050, -0.015, 0.020]) {
        const groove = new THREE.Mesh(slitGrooveG, mats.darkIron);
        groove.position.set(side * 0.084, headY, sz);
        const slit = new THREE.Mesh(slitGlowG, this.slitMat);
        slit.position.set(side * 0.0885, headY, sz);
        this.hammer.add(groove, slit);
      }
    }

    // 헤드 상단 소형 열기 배출 밸브
    const topVent = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.024, 10), mats.agedBrass);
    topVent.position.set(0, headY + 0.086, -0.015);
    const topGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.027, 10), this.slitMat);
    topGlow.position.set(0, headY + 0.087, -0.015);
    this.hammer.add(topVent, topGlow);

    // 4) 자루 칼라에서 헤드 후면으로 이어지는 굽은 구리 증기 파이프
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

    // 5) 자루를 단단히 쥔 오른손 가죽/양털 방한 장갑
    this.rightHand = buildWinterGauntlet(THREE, mats, 1, true);
    this.rightHand.position.set(0.032, 0.015, 0.018);
    this.rightHand.rotation.set(0.55, -0.22, -0.18);
    this.hammer.add(this.rightHand);

    // ── [좌측 보조 방한 장갑 손] ──────────────────────────────────────────────
    this.leftPivot = new THREE.Group();
    this.camera.add(this.leftPivot);
    this.leftHand = buildWinterGauntlet(THREE, mats, -1, false);
    this.leftPivot.add(this.leftHand);

    // ── 주황색 열기 스윙 궤적 리본 (카메라 공간 HDR Additive Trail) ─────────────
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
    const trailGeom = new THREE.BufferGeometry();
    trailGeom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    trailGeom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    trailGeom.setIndex(indices);

    this.trailMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.trailMesh = new THREE.Mesh(trailGeom, this.trailMat);
    this.trailMesh.frustumCulled = false;
    this.trailMesh.visible = false;
    this.camera.add(this.trailMesh);

    // 애니메이션 상태 (봅핑, 웨폰 스웨이, 왼손 굴리기 보간, 타격 선딜/후딜)
    this.bobTime = 0;
    this.animMode = 'idle'; // 'idle' | 'swing' | 'slam'
    this.animTime = 0;
    this.animDuration = 0.40;
    this.reboundGlow = 0;
    this.holdBlend = 0;
    this.lastYaw = null;
    this.lastPitch = null;
    this.swayX = 0;
    this.swayY = 0;

    this._applyPose(0, 0, 0, 0, 0);
  }

  triggerSwing(isRebound = false) {
    this.animMode = 'swing';
    this.animTime = 0;
    this.animDuration = isRebound ? 0.36 : 0.42;
    this.reboundGlow = isRebound ? 1.0 : 0.48;
    this._trailHistory.length = 0;
    this._trailAlpha = isRebound ? 1.0 : 0.78;
  }

  triggerSlam() {
    this.animMode = 'slam';
    this.animTime = 0;
    this.animDuration = 0.50;
    this.reboundGlow = 1.0;
    this._trailHistory.length = 0;
    this._trailAlpha = 1.0;
  }

  _updateTrailRibbon(dt, recordNow) {
    if (recordNow) {
      this.pivot.updateMatrixWorld(true);
      const invCam = this.camera.matrixWorld.clone().invert();
      this._tmpA.copy(this._trailTipLocal).applyMatrix4(this.hammer.matrixWorld).applyMatrix4(invCam);
      this._tmpB.copy(this._trailBaseLocal).applyMatrix4(this.hammer.matrixWorld).applyMatrix4(invCam);
      this._trailHistory.unshift({ tip: this._tmpA.clone(), base: this._tmpB.clone() });
      if (this._trailHistory.length > TRAIL_SEGMENTS) this._trailHistory.pop();
    } else {
      this._trailAlpha = Math.max(0, this._trailAlpha - dt * 5.2);
      if (this._trailAlpha <= 0.01) this._trailHistory.length = 0;
    }

    const n = this._trailHistory.length;
    if (n < 2 || this._trailAlpha <= 0.02) {
      this.trailMesh.visible = false;
      return;
    }

    this.trailMesh.visible = true;
    const pos = this.trailMesh.geometry.attributes.position.array;
    const col = this.trailMesh.geometry.attributes.color.array;
    for (let i = 0; i < TRAIL_SEGMENTS; i++) {
      const sample = this._trailHistory[Math.min(i, n - 1)];
      const fade = Math.max(0, 1 - i / Math.max(1, n - 1)) * this._trailAlpha;
      const vi = i * 2;

      pos[vi * 3] = sample.tip.x;
      pos[vi * 3 + 1] = sample.tip.y;
      pos[vi * 3 + 2] = sample.tip.z;
      pos[(vi + 1) * 3] = sample.base.x;
      pos[(vi + 1) * 3 + 1] = sample.base.y;
      pos[(vi + 1) * 3 + 2] = sample.base.z;

      // 따뜻한 주황-황금 열기 트레일 (HDR Bloom 반응)
      col[vi * 3] = 1.35 * fade;
      col[vi * 3 + 1] = (0.62 + 0.35 * fade) * fade;
      col[vi * 3 + 2] = 0.14 * fade;

      col[(vi + 1) * 3] = 0.95 * fade * 0.5;
      col[(vi + 1) * 3 + 1] = 0.30 * fade * 0.5;
      col[(vi + 1) * 3 + 2] = 0.04 * fade * 0.5;
    }
    this.trailMesh.geometry.attributes.position.needsUpdate = true;
    this.trailMesh.geometry.attributes.color.needsUpdate = true;
  }

  _applyPose(bx, by, rollBlend, swX, swY) {
    // 3줄 수직 발광 열기 슬릿과 구리 파이프, 방한 장갑이 1인칭 시야에서 입체적으로 드러나는 3/4 구도
    let rx = -0.14;
    let ry = 0.72;
    let rz = 0.14;
    let px = 0.35 + bx + swX;
    let py = -0.44 + by + swY;
    let pz = -0.58;

    // 왼손 기본 위치 (화면 좌측 하단 방한 가죽/양털 장갑이 자연스럽게 잡히도록 배치)
    let lx = -0.34 - bx * 0.65 + swX * 0.85;
    let ly = -0.28 + by * 0.8 + swY * 0.85;
    let lz = -0.45;
    let lrx = 0.14;
    let lry = -0.34;
    let lrz = -0.14;

    // 눈덩이 굴리기(HELD_ROLLING) 시 왼손 방한 장갑이 전방으로 뻗어 공을 밀고 오른손 망치는 우측 하단으로 비켜 시야 확보
    if (rollBlend > 0.001) {
      const pushBob = Math.sin(this.bobTime * 1.15) * 0.014 * rollBlend;
      lx += 0.16 * rollBlend;
      ly += (0.02 + pushBob * 1.5) * rollBlend;
      lz += -0.28 * rollBlend;
      lrx += -0.42 * rollBlend;
      lry += 0.28 * rollBlend;
      lrz += 0.18 * rollBlend;

      // 오른손 망치도 굴리는 동안 자루를 거두고 우측 하단으로 내려 공 시야 확보
      px += 0.06 * rollBlend;
      py += -0.08 * rollBlend;
      pz += 0.08 * rollBlend;
      rz += -0.08 * rollBlend;
    }

    if (this.animMode === 'swing') {
      const t = Math.min(1, this.animTime / Math.max(0.01, this.animDuration));
      if (t < 0.24) {
        // 묵직한 선딜(오른쪽 뒤로 끌어올림)
        const u = t / 0.24;
        const e = u * u * (3 - 2 * u);
        px += 0.13 * e;
        py += 0.09 * e;
        pz += 0.06 * e;
        rx += 0.18 * e;
        ry -= 0.54 * e;
        rz -= 0.44 * e;

        // 왼손 카운터밸런스
        lx -= 0.04 * e;
        lz += 0.05 * e;
      } else if (t < 0.54) {
        // 폭발적인 우->좌 대각선 강타
        const u = (t - 0.24) / 0.30;
        const e = 1 - Math.pow(1 - u, 3);
        px += 0.13 - 0.56 * e;
        py += 0.09 - 0.08 * e;
        pz += 0.06 - 0.24 * e;
        rx += 0.18 - 0.62 * e;
        ry += -0.54 + 1.56 * e;
        rz += -0.44 + 1.12 * e;

        // 왼손 스윙 반동
        lx -= 0.04 + 0.07 * e;
        ly -= 0.05 * e;
        lz += 0.05 + 0.08 * e;
        lrz -= 0.24 * e;
      } else {
        // 묵직한 후딜 복귀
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
      if (t < 0.30) {
        // 머리 위로 크게 들어 올리는 선딜
        const u = t / 0.30;
        const e = u * u * (3 - 2 * u);
        px -= 0.16 * e;
        py += 0.28 * e;
        pz += 0.05 * e;
        rx += 0.64 * e;
        ry -= 0.36 * e;
        rz += 0.10 * e;

        // 왼손도 함께 들어 올려 힘을 싣는 모션
        lx += 0.06 * e;
        ly += 0.12 * e;
        lrx += 0.25 * e;
      } else if (t < 0.55) {
        // 수직 내려찍기 임팩트
        const u = (t - 0.30) / 0.25;
        const e = u * u * u;
        px += -0.16 - 0.04 * e;
        py += 0.28 - 0.48 * e;
        pz += 0.05 - 0.26 * e;
        rx += 0.64 - 1.88 * e;
        ry += -0.36 + 0.06 * e;
        rz += 0.10 - 0.06 * e;

        lx += 0.06 - 0.12 * e;
        ly += 0.12 - 0.22 * e;
        lrx += 0.25 - 0.55 * e;
      } else {
        // 반동 여진 후 복귀
        const u = (t - 0.55) / 0.45;
        const e = 1 - Math.pow(1 - u, 2.3);
        px += -0.20 * (1 - e);
        py += -0.20 * (1 - e);
        pz += -0.21 * (1 - e);
        rx += -1.24 * (1 - e);
        ry += -0.30 * (1 - e);
        rz += 0.04 * (1 - e);

        lx += -0.06 * (1 - e);
        ly += -0.10 * (1 - e);
        lrx += -0.30 * (1 - e);
      }
    }

    this.pivot.position.set(px, py, pz);
    this.pivot.rotation.set(rx, ry, rz);
    this.leftPivot.position.set(lx, ly, lz);
    this.leftPivot.rotation.set(lrx, lry, lrz);
  }

  update(dt, elapsedSec, moveSpeed = 0, isHoldingSnowball = false, playerYaw = 0, playerPitch = 0) {
    // 걷기 봅핑
    const spdNorm = Math.min(1.5, moveSpeed / 6.0);
    if (moveSpeed > 0.2) this.bobTime += dt * (7.2 + spdNorm * 3.0);
    else this.bobTime += dt * 1.45;

    const bobAmp = moveSpeed > 0.2 ? 0.015 * Math.min(1.3, spdNorm) : 0.0038;
    const bx = Math.cos(this.bobTime) * bobAmp;
    const by = Math.abs(Math.sin(this.bobTime)) * bobAmp * 1.35;

    // 시선 회전 시 미세한 무기 지연(Weapon Sway)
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

    // 왼손 굴리기 포즈 부드러운 보간
    const targetHold = isHoldingSnowball ? 1 : 0;
    this.holdBlend += (targetHold - this.holdBlend) * (1 - Math.exp(-9.5 * dt));

    let recordTrail = false;
    if (this.animMode !== 'idle') {
      this.animTime += dt;
      const prog = this.animTime / Math.max(0.01, this.animDuration);
      if (this.animMode === 'swing' && prog >= 0.20 && prog <= 0.62) recordTrail = true;
      if (this.animMode === 'slam' && prog >= 0.26 && prog <= 0.60) recordTrail = true;
      if (this.animTime >= this.animDuration) {
        this.animMode = 'idle';
        this.animTime = 0;
      }
    }

    this.reboundGlow = Math.max(0, this.reboundGlow - dt * 2.2);
    const pulse = 2.6 + 0.35 * Math.sin(elapsedSec * 5.2) + this.reboundGlow * 2.4 + this.holdBlend * 0.55;
    this.slitMat.emissiveIntensity = pulse;
    this.vmLight.intensity = 0.42 + this.reboundGlow * 0.28;

    this._applyPose(bx, by, this.holdBlend, this.swayX, this.swayY);
    this._updateTrailRibbon(dt, recordTrail);
  }
}
