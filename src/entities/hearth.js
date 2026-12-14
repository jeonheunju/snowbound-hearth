/**
 * SNOWBOUND HEARTH — 중앙 지열 보일러 (구리·주철 원통 + 융해수 투입구 + 압력계 + 굴뚝)
 *
 * - 융해수 정산소이자 열탄이 나오는 유일한 곳. 앞쪽 배출대가 시간마다 열탄을 대기 받침에 내놓는다.
 * - 화구 불꽃은 c2b325c GLSL 스타일라이즈드 화염(4방위 교차 셸 + 내부 코어 + 마름모 불티)을 그대로 쓴다.
 * - vent(): 배출할 때 굴뚝에서 하얀 증기 기둥이 솟고 압력계 바늘이 튄다.
 */

import { BALANCE, getBoilerGaugeRatio, getDispenserSlot } from '../data/balance.js?v=78';
import { OUTPOST, PALETTE, WORLD, getGroundElevation } from '../config.js?v=78';
import { getSteampunkMaterials } from '../art/steampunkMaterials.js?v=78';
import { PartBatch } from '../art/partBatch.js?v=78';

export function isNearHearth(x, z, range = BALANCE.hearth.nearRangeM) {
  return Math.hypot(x - WORLD.hearthPos.x, z - WORLD.hearthPos.z) <= range;
}

const CHIMNEY = { x: 0, y: 4.55, z: -0.62 };   // 굴뚝 끝 (보일러 기준)
const FIRE_Y = 2.05;                           // 꼭대기 화구 높이
const NEEDLE_SWING = Math.PI * 1.5;            // 압력계 바늘이 도는 각도
const VENT_SEC = 2.6;

/** 바늘 없는 압력계 눈금판 (끝 구간은 빨강) */
export function createDialTexture(THREE) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#efe3c6';
  ctx.fillRect(0, 0, 128, 128);
  const angle = (t) => Math.PI * 0.75 + t * NEEDLE_SWING;
  ctx.lineWidth = 9;
  ctx.strokeStyle = '#b8321f';
  ctx.beginPath();
  ctx.arc(64, 64, 46, angle(0.82), angle(1));
  ctx.stroke();
  ctx.strokeStyle = '#2b2118';
  for (let i = 0; i <= 10; i++) {
    const a = angle(i / 10);
    const inner = i % 5 === 0 ? 34 : 41;
    ctx.lineWidth = i % 5 === 0 ? 5 : 3;
    ctx.beginPath();
    ctx.moveTo(64 + Math.cos(a) * inner, 64 + Math.sin(a) * inner);
    ctx.lineTo(64 + Math.cos(a) * 51, 64 + Math.sin(a) * 51);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 황동 압력계 (+Z를 바라봄). set(0~1)로 바늘을 돌린다 */
export function createLiveGauge(THREE, radius, dialTex) {
  const mats = getSteampunkMaterials(THREE);
  const group = new THREE.Group();
  const bezel = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 1.06, radius * 0.45, 24), mats.agedBrass);
  bezel.rotation.x = Math.PI * 0.5;
  const face = new THREE.Mesh(new THREE.CircleGeometry(radius * 0.86, 24), new THREE.MeshStandardMaterial({ map: dialTex, roughness: 0.6 }));
  face.position.z = radius * 0.24;
  const pivot = new THREE.Group();
  pivot.position.z = radius * 0.27;
  const needleGeom = new THREE.BoxGeometry(radius * 0.72, radius * 0.075, radius * 0.03);
  needleGeom.translate(radius * 0.26, 0, 0);
  pivot.add(new THREE.Mesh(needleGeom, new THREE.MeshStandardMaterial({ color: 0x9c1f14, roughness: 0.5 })));
  group.add(bezel, face, pivot);
  return { group, set: (t) => { pivot.rotation.z = Math.PI * 1.25 - Math.min(1, Math.max(0, t)) * NEEDLE_SWING; } };
}

export class HearthView {
  constructor(THREE, scene) {
    this.THREE = THREE;
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.position.set(WORLD.hearthPos.x, getGroundElevation(WORLD.hearthPos.x, WORLD.hearthPos.z), WORLD.hearthPos.z);

    this._buildBoiler(THREE);
    this._buildDispenser(THREE);
    this._createStylizedFlameSystem(THREE);

    // 화로 열기 충전 영역 바닥 링
    this.auraRing = new THREE.Mesh(
      new THREE.RingGeometry(BALANCE.hearth.warmRadiusM - 0.08, BALANCE.hearth.warmRadiusM, 48),
      new THREE.MeshBasicMaterial({ color: 0xff9a3c, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false })
    );
    this.auraRing.rotation.x = -Math.PI * 0.5;
    this.auraRing.position.y = 0.06;
    this.group.add(this.auraRing);

    this.light = new THREE.PointLight(PALETTE.hearthPointLight, 6.2, 22, 1.45);
    this.group.add(this.light);

    this.scene.add(this.group);
    this._emberAccum = 0;
    this._ventSec = 0;
    this._ventAccum = 0;
    this._gauge = 0;
    this._gaugeKick = 0;
  }

  _buildBoiler(THREE) {
    const m = getSteampunkMaterials(THREE);
    this.emberMat = new THREE.MeshStandardMaterial({ color: 0x2d140c, emissive: 0xff5a14, emissiveIntensity: 1.9, roughness: 0.8 });
    this.emberMat.userData.noShadow = true;

    const b = new PartBatch(THREE);
    // 벽돌 기단 · 주철 받침 · 구리 몸통 · 돔
    b.cyl(m.brick, 1.28, 1.34, 0.34, [0, 0.17, 0], undefined, 20);
    b.cyl(m.darkIron, 1.2, 1.26, 0.16, [0, 0.42, 0], undefined, 28);
    b.cyl(m.copper, 1.02, 1.06, 1.16, [0, 1.06, 0], undefined, 32);
    b.add(new THREE.SphereGeometry(1.02, 32, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), m.castIron, [0, 1.62, 0], undefined, [1, 0.4, 1]);
    for (const y of [0.56, 1.08, 1.6]) {
      b.torus(m.agedBrass, 1.06, 0.05, [0, y, 0], [Math.PI * 0.5, 0, 0], undefined, 36);
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        b.ball(m.agedBrass, 0.035, [Math.cos(a) * 1.1, y + 0.1, Math.sin(a) * 1.1]);
      }
    }
    // 꼭대기 화구: 불똥이 나오는 벌어진 주철 테
    b.cyl(m.castIron, 0.56, 0.44, 0.2, [0, FIRE_Y - 0.02, 0.1], undefined, 20);
    b.torus(m.agedBrass, 0.55, 0.045, [0, FIRE_Y + 0.08, 0.1], [Math.PI * 0.5, 0, 0]);
    b.cyl(this.emberMat, 0.48, 0.48, 0.04, [0, FIRE_Y + 0.07, 0.1], undefined, 16);
    // 굴뚝 (몸통 뒤쪽)
    b.cyl(m.darkIron, 0.26, 0.32, 3.0, [CHIMNEY.x, CHIMNEY.y - 1.5, CHIMNEY.z], undefined, 18);
    b.cyl(m.castIron, 0.4, 0.28, 0.3, [CHIMNEY.x, CHIMNEY.y, CHIMNEY.z], undefined, 18);
    for (const y of [2.5, 3.4]) b.torus(m.agedBrass, 0.31, 0.04, [CHIMNEY.x, y, CHIMNEY.z], [Math.PI * 0.5, 0, 0]);
    // 좌우 불구멍: 숯불이 보이는 격자창
    for (const side of [-1, 1]) {
      const a = side * 1.02;
      const at = (r, y) => [Math.sin(a) * r, y, Math.cos(a) * r];
      b.cyl(m.castIron, 0.3, 0.3, 0.14, at(1.04, 0.98), [Math.PI * 0.5, 0, -a], 20);
      b.cyl(this.emberMat, 0.22, 0.22, 0.05, at(1.11, 0.98), [Math.PI * 0.5, 0, -a], 16);
      for (const dx of [-0.1, 0, 0.1]) {
        const p = at(1.15, 0.98);
        b.box(m.darkIron, 0.03, 0.44, 0.03, [p[0] + Math.cos(a) * dx, p[1], p[2] - Math.sin(a) * dx], [0, a, 0]);
      }
    }
    // 옆구리 배관
    for (const side of [-1, 1]) {
      b.cyl(m.copper, 0.075, 0.075, 1.5, [side * 1.16, 1.05, -0.4], undefined, 10);
      b.torus(m.copper, 0.2, 0.075, [side * 0.96, 1.8, -0.4], [0, 0, side > 0 ? 0 : Math.PI * 0.5], Math.PI * 0.5, 10);
    }

    // 앞쪽 융해수 투입구: 벌어진 깔때기 · 물받이 · 밸브 손잡이
    const hop = OUTPOST.hopper;
    const hz = hop.z - WORLD.hearthPos.z;
    this.hopperZ = hz;
    const water = new THREE.MeshStandardMaterial({ color: 0x2f7f9c, emissive: 0x0f3a4a, roughness: 0.12, metalness: 0.2 });
    water.userData.noShadow = true;
    b.cyl(m.darkIron, 0.34, 0.4, 0.16, [0, 0.08, hz], undefined, 18);
    b.cyl(m.castIron, 0.14, 0.18, 0.56, [0, 0.42, hz], undefined, 14);
    b.add(new THREE.CylinderGeometry(0.5, 0.15, 0.42, 22, 1, true), m.agedBrassDouble, [0, 0.88, hz]);
    b.torus(m.agedBrass, 0.5, 0.045, [0, 1.09, hz], [Math.PI * 0.5, 0, 0]);
    b.cyl(water, 0.42, 0.42, 0.02, [0, 1.0, hz], undefined, 20);
    b.cyl(m.copper, 0.1, 0.1, 0.8, [0, 0.5, hz - 0.44], [Math.PI * 0.5, 0, 0], 12);
    b.build(this.group);

    this.valve = new THREE.Group();
    this.valve.position.set(0.3, 0.5, hz + 0.16);
    const wheel = new PartBatch(THREE);
    const red = new THREE.MeshStandardMaterial({ color: 0xa8321f, roughness: 0.5, metalness: 0.5 });
    wheel.torus(red, 0.17, 0.024, [0, 0, 0], undefined, undefined, 20);
    for (let i = 0; i < 3; i++) wheel.box(red, 0.32, 0.026, 0.026, [0, 0, 0], [0, 0, (i * Math.PI) / 3]);
    wheel.cyl(m.agedBrass, 0.035, 0.035, 0.2, [0, 0, -0.08], [Math.PI * 0.5, 0, 0], 10);
    wheel.build(this.valve);
    this.group.add(this.valve);

    // 정면 큰 압력계
    this.gauge = createLiveGauge(THREE, 0.3, createDialTexture(THREE));
    this.gauge.group.position.set(0, 1.5, 1.08);
    this.gauge.group.rotation.x = -0.08;
    this.group.add(this.gauge.group);
  }

  /** v78: 열탄 배출대 — 몸통의 출구 · 원호로 늘어선 대기 받침 · 머리 위 재가열 고리 */
  _buildDispenser(THREE) {
    const m = getSteampunkMaterials(THREE);
    const d = BALANCE.ballDispenser;
    const a = d.outletAngleRad;
    const at = (r, y) => [Math.sin(a) * r, y, Math.cos(a) * r];
    const b = new PartBatch(THREE);
    b.box(m.darkIron, 0.5, 0.56, 0.3, at(1.1, d.outletHeightM), [0, a, 0]);
    b.add(new THREE.TorusGeometry(0.19, 0.04, 8, 22), m.agedBrass, at(1.26, d.outletHeightM), [0, a, 0]);
    b.cyl(this.emberMat, 0.16, 0.16, 0.03, at(1.26, d.outletHeightM), [Math.PI * 0.5, 0, -a], 18);
    b.box(m.castIron, 0.34, 0.04, 0.5, at(1.46, d.outletHeightM - 0.27), [0.45, a, 0]);
    b.build(this.group);

    // 받침은 지금 한도만큼만 보인다
    const cap = BALANCE.snowball.maxActiveBallsCap;
    const cradleGeom = new THREE.TorusGeometry(0.25, 0.05, 8, 24);
    cradleGeom.rotateX(Math.PI * 0.5);
    this.cradles = new THREE.InstancedMesh(cradleGeom, m.darkIron, cap);
    this.slotLamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.065, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }), cap);
    const mat4 = new THREE.Matrix4();
    for (let i = 0; i < cap; i++) {
      const s = getDispenserSlot(i);
      this.cradles.setMatrixAt(i, mat4.makeTranslation(s.x, 0.07, s.z));
      const out = 1 + 0.42 / d.slotRadiusM;
      this.slotLamps.setMatrixAt(i, mat4.makeTranslation(s.x * out, 0.16, s.z * out));
      this.slotLamps.setColorAt(i, new THREE.Color(0x3a2a20));
    }
    this.cradles.receiveShadow = true;
    this.group.add(this.cradles, this.slotLamps);
    this._lampOn = new THREE.Color(0xff9a2e);
    this._lampOff = new THREE.Color(0x33261d);
    this._slotKey = '';

    // 언제나 카메라를 향하는 고리: 차오르는 재가열 진행도 + 가운데에 열탄 수만큼 점등
    this.ringUniforms = { uProgress: { value: 0 }, uPaused: { value: 0 }, uActive: { value: 0 }, uCap: { value: 1 }, uFlash: { value: 0 } };
    const size = d.ringRadiusM * 2.3;
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.ShaderMaterial({
      uniforms: this.ringUniforms,
      vertexShader: /* glsl */ `
        varying vec2 vP;
        void main() {
          vP = (uv - 0.5) * 2.3;
          vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          mv.xy += position.xy;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uProgress, uPaused, uActive, uCap, uFlash;
        varying vec2 vP;
        void main() {
          float r = length(vP);
          float aa = fwidth(r);
          float plate = 1.0 - smoothstep(1.06, 1.06 + aa, r);
          float band = smoothstep(0.72 - aa, 0.72, r) * (1.0 - smoothstep(0.96, 0.96 + aa, r));
          float turn = fract(atan(vP.x, vP.y) / 6.2831853 + 1.0);
          float fill = max(step(turn, uProgress), uPaused);
          vec3 col = vec3(0.045, 0.036, 0.030);
          col = mix(col, vec3(0.16, 0.12, 0.09), band);
          col = mix(col, mix(vec3(1.0, 0.50, 0.10), vec3(0.36, 0.72, 0.40), uPaused), band * fill);
          // 열탄 수: 한 줄에 4개까지
          float rows = ceil(uCap / 4.0);
          for (float i = 0.0; i < 8.0; i++) {
            if (i >= uCap) break;
            float row = floor(i / 4.0);
            float inRow = min(4.0, uCap - row * 4.0);
            vec2 c = vec2((mod(i, 4.0) - (inRow - 1.0) * 0.5) * 0.29, ((rows - 1.0) * 0.5 - row) * 0.32);
            float dotMask = 1.0 - smoothstep(0.11, 0.11 + aa, length(vP - c));
            col = mix(col, i < uActive ? vec3(1.0, 0.64, 0.18) : vec3(0.24, 0.19, 0.16), dotMask);
          }
          col += vec3(1.0, 0.6, 0.2) * uFlash * band;
          gl_FragColor = vec4(col, plate * 0.94);
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      fog: false,
    }));
    const s0 = getDispenserSlot(0.5);
    ring.position.set(s0.x * 0.82, d.ringHeightM, s0.z * 0.82);
    ring.frustumCulled = false;
    this.group.add(ring);
  }

  /** 열탄이 나오는 순간: 고리가 번쩍인다 */
  dispense() {
    this.ringUniforms.uFlash.value = 1;
  }

  _updateDispenser(dt, d) {
    const u = this.ringUniforms;
    u.uProgress.value = d.progress;
    u.uPaused.value = d.isPaused ? 1 : 0;
    u.uActive.value = d.active;
    u.uCap.value = d.cap;
    u.uFlash.value *= Math.exp(-5 * dt);
    const key = `${d.cap}|${d.waitingSlots.join()}`;
    if (key === this._slotKey) return;
    this._slotKey = key;
    this.cradles.count = this.slotLamps.count = d.cap;
    for (let i = 0; i < d.cap; i++) this.slotLamps.setColorAt(i, d.waitingSlots[i] ? this._lampOn : this._lampOff);
    this.slotLamps.instanceColor.needsUpdate = true;
  }

  /** 굴뚝 끝의 월드 좌표 */
  getChimneyTop() {
    const p = this.group.position;
    return { x: p.x + CHIMNEY.x, y: p.y + CHIMNEY.y + 0.2, z: p.z + CHIMNEY.z };
  }

  /** 융해수 배출: 굴뚝 증기 기둥 + 바늘 튐 + 밸브 회전 */
  vent() {
    this._ventSec = VENT_SEC;
    this._gaugeKick = BALANCE.boilerGauge.drainKick;
  }

  _createStylizedFlameSystem(THREE) {
    this.flameGroup = new THREE.Group();
    this.flameGroup.position.set(0, FIRE_Y + 0.06, 0.1);
    this.flameGroup.scale.set(0.9, 0.82, 0.9);
    this.flameShaders = [];
    this.flameSparks = [];

    const flameVert = /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uSpeed;
      uniform float uSeed;
      varying vec2 vUv;

      void main() {
        vUv = uv;
        vec3 pos = position;
        float h = clamp(uv.y, 0.0, 1.0);
        float swayWeight = pow(h, 1.35);

        float t = uTime * uSpeed + uSeed;
        float wave1 = sin(t * 2.1 + h * 4.5);
        float wave2 = cos(t * 3.4 - h * 6.2 + uSeed * 1.7);
        float stretch = 0.84 + 0.34 * uIntensity + 0.08 * sin(t * 2.8 + h * 2.0);

        pos.x += (wave1 * 0.085 + wave2 * 0.045) * swayWeight * (0.85 + 0.35 * uIntensity);
        pos.z += (cos(t * 2.6 + h * 5.0) * 0.055) * swayWeight;
        pos.y *= stretch;

        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `;

    const flameFrag = /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uSpeed;
      uniform float uSeed;
      uniform float uIsCore;
      varying vec2 vUv;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.43);
        return fract(p.x * p.y);
      }

      float valueNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float amp = 0.55;
        for (int i = 0; i < 3; i++) {
          v += amp * valueNoise(p);
          p = p * 2.07 + vec2(13.1, 7.7);
          amp *= 0.48;
        }
        return v;
      }

      void main() {
        float y = clamp(vUv.y, 0.0, 1.0);
        float dx = (vUv.x - 0.5) * 2.0;

        vec2 noiseUv = vec2(vUv.x * 3.6 + uSeed, y * 2.7 - uTime * (1.65 * uSpeed));
        float n = fbm(noiseUv);
        float n2 = fbm(noiseUv * 1.9 + vec2(uSeed * 2.1, -uTime * 1.1));

        float envWidth = mix(0.86, 0.06, pow(y, 0.68)) * (1.0 + 0.14 * sin(y * 7.0 - uTime * 4.0 + uSeed));
        float radial = abs(dx) / max(0.05, envWidth);
        float erode = (n - 0.45) * (0.45 + 0.55 * y) + (n2 - 0.5) * 0.25;
        float shape = smoothstep(0.98, 0.42, radial + erode);

        float baseFade = smoothstep(0.0, 0.10, y);
        float tipFade = smoothstep(1.0, 0.78, y);
        float alpha = shape * baseFade * tipFade;
        if (alpha < 0.04) discard;

        float heat = clamp(y * 1.05 - (n - 0.45) * 0.38 - radial * 0.18, 0.0, 1.0);

        vec3 colCore = vec3(1.00, 0.97, 0.76); // #FFF7C2
        vec3 colGold = vec3(1.00, 0.72, 0.01); // #FFB703
        vec3 colMid  = vec3(1.00, 0.43, 0.10); // #FF6D1A
        vec3 colTip  = vec3(0.84, 0.16, 0.09); // #D62818

        vec3 col = colCore;
        if (uIsCore > 0.5) {
          col = mix(vec3(1.0, 0.99, 0.90), colGold, smoothstep(0.15, 0.85, heat));
          alpha *= 0.88;
        } else {
          if (heat < 0.30) {
            col = mix(colCore, colGold, heat / 0.30);
          } else if (heat < 0.64) {
            col = mix(colGold, colMid, (heat - 0.30) / 0.34);
          } else {
            col = mix(colMid, colTip, (heat - 0.64) / 0.36);
          }
          vec3 banded = floor(col * 6.0 + 0.5) / 6.0;
          col = mix(col, banded, 0.34);
        }

        // HDR Bloom 임계값(1.15)에서도 중앙 화로 활활 화염이 따뜻한 후광을 띠도록 발광 부스트 보정
        float lumBoost = uIsCore > 0.5 ? (1.65 + 0.35 * uIntensity) : (1.22 + 0.28 * uIntensity);
        gl_FragColor = vec4(col * lumBoost, alpha);
      }
    `;

    const makeFlameMaterial = (seed, isCore) => {
      const mat = new THREE.ShaderMaterial({
        vertexShader: flameVert,
        fragmentShader: flameFrag,
        uniforms: {
          uTime: { value: 0 },
          uIntensity: { value: 1.0 },
          uSpeed: { value: 1.05 },
          uSeed: { value: seed },
          uIsCore: { value: isCore ? 1.0 : 0.0 },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: isCore ? THREE.AdditiveBlending : THREE.NormalBlending,
        fog: false,
      });
      this.flameShaders.push(mat);
      return mat;
    };

    // 4개 방위 교차 외부 화염 셸
    const outerGeom = new THREE.PlaneGeometry(0.92, 1.32, 6, 14);
    outerGeom.translate(0, 0.66, 0);
    const outerAngles = [0, Math.PI * 0.25, Math.PI * 0.5, Math.PI * 0.75];
    outerAngles.forEach((ang, idx) => {
      const shell = new THREE.Mesh(outerGeom, makeFlameMaterial(idx * 1.73, false));
      shell.rotation.y = ang;
      shell.position.set(
        Math.cos(ang + 0.4) * (idx === 0 ? 0 : 0.05),
        0,
        Math.sin(ang + 0.4) * (idx === 0 ? 0 : 0.05)
      );
      shell.scale.set(idx % 2 === 0 ? 1.0 : 0.88, idx === 0 ? 1.06 : 0.94, 1.0);
      this.flameGroup.add(shell);
    });

    // 2개 내부 고온 백황 코어 (AdditiveBlending)
    const coreGeom = new THREE.PlaneGeometry(0.56, 0.88, 4, 10);
    coreGeom.translate(0, 0.44, 0);
    for (let i = 0; i < 2; i++) {
      const coreShell = new THREE.Mesh(coreGeom, makeFlameMaterial(9.1 + i * 2.3, true));
      coreShell.rotation.y = Math.PI * (0.18 + i * 0.5);
      this.flameGroup.add(coreShell);
    }

    // 스타일라이즈드 마름모 상승 불티 10개
    const sparkGeom = new THREE.OctahedronGeometry(0.036, 0);
    for (let i = 0; i < 10; i++) {
      const sMat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? PALETTE.fireCore : PALETTE.fireMid,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      });
      const spark = new THREE.Mesh(sparkGeom, sMat);
      this.flameGroup.add(spark);
      this.flameSparks.push({
        mesh: spark,
        mat: sMat,
        phase: (i / 10) * Math.PI * 2,
        speed: 0.85 + (i % 4) * 0.22,
        angle: i * 1.9,
        radiusScale: 0.35 + (i % 3) * 0.28,
      });
    }

    this.group.add(this.flameGroup);
  }

  /** spawnSteam(x, y, z, r): 굴뚝 증기 덩어리 */
  update(dt, elapsedSec, steamPower, dispenser, spawnParticle, spawnSteam) {
    this._updateDispenser(dt, dispenser);
    const pulse = 1 + 0.12 * Math.sin(elapsedSec * 9.4) + 0.06 * Math.cos(elapsedSec * 16.2);

    this.emberMat.emissiveIntensity = (1.7 + 0.3 * Math.sin(elapsedSec * 5.2)) * pulse;

    // GLSL 활활 화염 셰이더 업데이트
    for (let i = 0; i < this.flameShaders.length; i++) {
      const u = this.flameShaders[i].uniforms;
      u.uTime.value = elapsedSec;
      u.uIntensity.value = 0.96 + 0.14 * Math.sin(elapsedSec * 4.5 + i);
    }

    // 마름모 상승 불티 모션
    for (let i = 0; i < this.flameSparks.length; i++) {
      const sp = this.flameSparks[i];
      const life = ((elapsedSec * sp.speed * 1.05 + sp.phase / (Math.PI * 2)) % 1.0);
      const swirl = sp.angle + life * 3.8 + elapsedSec * 1.4;
      const rad = 0.44 * sp.radiusScale * (0.35 + life * 0.85);
      sp.mesh.position.set(
        Math.cos(swirl) * rad,
        0.18 + life * 0.95,
        Math.sin(swirl) * rad
      );
      sp.mesh.rotation.y = elapsedSec * 3.2 + sp.phase;
      sp.mesh.rotation.z = Math.sin(elapsedSec * 2.5 + sp.phase) * 0.35;
      const sScale = Math.sin(life * Math.PI) * 1.15;
      sp.mesh.scale.set(sScale, sScale * 1.65, sScale);
      sp.mat.opacity = Math.max(0, Math.sin(life * Math.PI) * 0.95);
    }

    // c2b325c 흔들리는 주황 웜라이트
    this.light.position.set(
      Math.sin(elapsedSec * 13.7) * 0.04,
      FIRE_Y + 0.55 + Math.cos(elapsedSec * 19.1) * 0.04,
      0.1 + Math.cos(elapsedSec * 11.3) * 0.04
    );
    this.light.intensity = 6.2 * pulse;

    // 압력계: 저장 동력을 따라가고, 배출 순간 잠깐 튀었다가 가라앉는다
    const g = BALANCE.boilerGauge;
    this._gaugeKick *= Math.exp(-g.settlePerSec * dt);
    this._gauge += (getBoilerGaugeRatio(steamPower) - this._gauge) * (1 - Math.exp(-g.settlePerSec * 2 * dt));
    this.gauge.set(Math.min(1, this._gauge + this._gaugeKick) + 0.008 * Math.sin(elapsedSec * 11));

    if (this._ventSec > 0) {
      this._ventSec = Math.max(0, this._ventSec - dt);
      this.valve.rotation.z += dt * 7 * (this._ventSec / VENT_SEC);
      this._ventAccum += dt;
      if (this._ventAccum > 0.06) {
        this._ventAccum = 0;
        const top = this.getChimneyTop();
        const sb = spawnSteam(top.x, top.y, top.z, 2.0);
        sb.vy = 3.4 + Math.random() * 1.2;
        sb.dur = 1.5;
        sb.peakOpacity = 0.85 * (0.4 + 0.6 * (this._ventSec / VENT_SEC));
      }
    }

    // 불티 & 굴뚝 연기
    if (spawnParticle) {
      this._emberAccum += dt;
      if (this._emberAccum >= 0.085) {
        this._emberAccum = 0;
        const ang = Math.random() * Math.PI * 2;
        const r = Math.random() * 0.36;
        spawnParticle({
          x: WORLD.hearthPos.x + Math.cos(ang) * r,
          y: this.group.position.y + FIRE_Y + 0.35,
          z: WORLD.hearthPos.z + Math.sin(ang) * r,
          vx: (Math.random() - 0.5) * 0.55,
          vy: 1.5 + Math.random() * 1.4,
          vz: (Math.random() - 0.5) * 0.55,
          gravity: 0.35,
          scale: 0.36 + Math.random() * 0.24,
          maxLife: 0.9,
          color: Math.random() < 0.45 ? PALETTE.fireCore : PALETTE.fireMid,
        });
        if (Math.random() < 0.42) {
          spawnParticle({
            x: WORLD.hearthPos.x + CHIMNEY.x + (Math.random() - 0.5) * 0.3,
            y: this.group.position.y + CHIMNEY.y + 0.2,
            z: WORLD.hearthPos.z + CHIMNEY.z + (Math.random() - 0.5) * 0.3,
            vx: (Math.random() - 0.5) * 0.35,
            vy: 1.05 + Math.random() * 0.55,
            vz: (Math.random() - 0.5) * 0.35,
            gravity: 0.16,
            scale: 0.95 + Math.random() * 0.45,
            maxLife: 1.25,
            color: 0xc2ccd6,
          });
        }
      }
    }
  }
}
