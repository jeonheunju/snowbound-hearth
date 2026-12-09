/**
 * 비버 일꾼단 렌더: GLB 비버(assets/models/beaver.glb) + 장비 외형 + 떨기/꼬리 흔들기 + 얼어붙은 눈더미
 * 모델 규격: 키 0.6m, 발바닥 가운데 원점, 앞 +Z (scripts/normalize_glb.py)
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BALANCE } from './data/balance.js?v=48';
import { VERSION, getGroundElevation } from './config.js?v=48';

const TAIL_Z = -0.17;          // 이보다 뒤(-Z)이고 낮은 삼각형은 꼬리로 분리해 따로 흔듦
const TAIL_MAX_Y = 0.24;
const TAIL_PIVOT = new THREE.Vector3(0, 0.11, -0.17);
const HOT_RATIO = BALANCE.beaver.warmth.hotRatio;

/** 머리 위 상태 표시 말풍선 텍스처 (글자 길이에 맞춰 폭 조정) */
function createLabelTexture(text, { fg = '#1f4f7a', bg = 'rgba(232, 244, 255, 0.96)', border = '#4f8fc4', size = 50 } = {}) {
  const c = document.createElement('canvas');
  const g = c.getContext('2d');
  const font = `bold ${size}px "Noto Sans KR", "Malgun Gothic", sans-serif`;
  g.font = font;
  const w = Math.max(200, Math.ceil(g.measureText(text).width) + 76);
  c.width = w;
  c.height = 160;
  const r = 34;
  const mid = w / 2;
  g.fillStyle = bg;
  g.strokeStyle = border;
  g.lineWidth = 8;
  g.beginPath();
  g.moveTo(r + 6, 6);
  g.arcTo(w - 6, 6, w - 6, 126, r);
  g.arcTo(w - 6, 126, 6, 126, r);
  g.lineTo(mid + 20, 126);
  g.lineTo(mid, 154);
  g.lineTo(mid - 20, 126);
  g.arcTo(6, 126, 6, 6, r);
  g.arcTo(6, 6, w - 6, 6, r);
  g.closePath();
  g.fill();
  g.stroke();
  g.fillStyle = fg;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, mid, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return { tex, aspect: w / 160 };
}

/** 상태별 머리 위 표시 */
const STATUS_LABELS = {
  cold: ['추워요… 연료 주세요', { fg: '#1f4f7a' }],
  cozy: ['♨ 불 쬐는 중~', { fg: '#8a3a10', bg: 'rgba(255, 236, 214, 0.96)', border: '#e08a3c' }],
  slack: ['♪ 농땡이 중', { fg: '#3d5a12', bg: 'rgba(238, 250, 214, 0.96)', border: '#8cb83c' }],
  sleep: ['Z z z · [E] 깨우기', { fg: '#3b3170', bg: 'rgba(232, 228, 255, 0.96)', border: '#7c6cc8' }],
  strike: ['파업! 배고파요 · [E] 먹이', { fg: '#ffffff', bg: 'rgba(196, 48, 40, 0.95)', border: '#ffd0c8' }],
  hungry: ['배고파…', { fg: '#7a4a08', bg: 'rgba(255, 240, 200, 0.96)', border: '#d89a2c' }],
  hustle: ['열일 모드!', { fg: '#7a3a00', bg: 'rgba(255, 226, 140, 0.97)', border: '#e8a020' }],
  wake: ['!!', { fg: '#c62828', bg: 'rgba(255, 255, 255, 0.97)', border: '#c62828', size: 64 }],
  eat: ['냠냠 ♥', { fg: '#a0285a', bg: 'rgba(255, 228, 240, 0.97)', border: '#e0709c' }],
};

/** 지금 머리 위에 띄울 상태 (없으면 null) */
function getStatusKey(u, hungryBelow) {
  switch (u.state) {
    case 'WARM': return u.warmCold ? 'cold' : 'cozy';
    case 'SLACK': return 'slack';
    case 'SLEEP': return 'sleep';
    case 'STRIKE': return 'strike';
    case 'WAKE': return 'wake';
    case 'EAT': return 'eat';
    default:
      if (u.hustleTimer > 0) return 'hustle';
      return u.hunger < hungryBelow ? 'hungry' : null;
  }
}

/** 파업 팻말 텍스처 */
function createSignTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 160;
  const g = c.getContext('2d');
  g.fillStyle = '#d9b47a';
  g.fillRect(0, 0, 256, 160);
  g.strokeStyle = '#7a5428';
  g.lineWidth = 10;
  g.strokeRect(5, 5, 246, 150);
  g.fillStyle = '#b3261e';
  g.font = 'bold 78px "Noto Sans KR", "Malgun Gothic", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('파업!', 128, 84);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 꼬리 삼각형만 떼어 내 [몸, 꼬리] 두 지오메트리로 나눔 */
function splitTail(geometry) {
  const geo = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  const pos = geo.getAttribute('position');
  const uv = geo.getAttribute('uv');
  const body = { p: [], u: [] };
  const tail = { p: [], u: [] };
  for (let i = 0; i < pos.count; i += 3) {
    let isTail = true;
    for (let k = 0; k < 3; k++) {
      if (pos.getZ(i + k) > TAIL_Z || pos.getY(i + k) > TAIL_MAX_Y) isTail = false;
    }
    const dst = isTail ? tail : body;
    for (let k = 0; k < 3; k++) {
      const off = isTail ? TAIL_PIVOT : null;
      dst.p.push(pos.getX(i + k) - (off ? off.x : 0), pos.getY(i + k) - (off ? off.y : 0), pos.getZ(i + k) - (off ? off.z : 0));
      if (uv) dst.u.push(uv.getX(i + k), uv.getY(i + k));
    }
  }
  const build = ({ p, u }) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    if (u.length) g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
    g.computeVertexNormals();
    return g;
  };
  return [build(body), build(tail)];
}

export class BeaverView {
  constructor(renderer) {
    this.r = renderer;
    this.scene = renderer.scene;
    this.ready = false;
    this.units = new Map();
    this.time = 0;
    this.breathTimer = 0;
    this.mound = null;
    this.moundBroken = false;

    this.matTeeth = new THREE.MeshStandardMaterial({ color: 0xf4efe2, roughness: 0.6 });
    this.matSteelTeeth = new THREE.MeshStandardMaterial({ color: 0xd8e2ea, roughness: 0.22, metalness: 0.9, emissive: 0x30404c, emissiveIntensity: 0.35 });
    this.matLeather = new THREE.MeshStandardMaterial({ color: 0x5a3420, roughness: 0.85 });
    this.matBuckle = new THREE.MeshStandardMaterial({ color: 0xc9a24a, roughness: 0.35, metalness: 0.8 });
    this.matBrass = new THREE.MeshStandardMaterial({ color: 0xc99a3a, roughness: 0.3, metalness: 0.85, emissive: 0x3a2508, emissiveIntensity: 0.3 });
    this.matLog = new THREE.MeshStandardMaterial({ color: 0x7a5232, roughness: 0.9, flatShading: true });
    this.matLogEnd = new THREE.MeshStandardMaterial({ color: 0xd8b680, roughness: 0.9, flatShading: true });
    this.matIce = new THREE.MeshStandardMaterial({ color: 0xbfe2f6, roughness: 0.25, metalness: 0.05, transparent: true, opacity: 0.82, emissive: 0x1d4058, emissiveIntensity: 0.35 });
    this.matMound = new THREE.MeshStandardMaterial({ color: 0xf4f8fc, roughness: 0.95, flatShading: true });
    this.statusMats = {};
    for (const [key, [text, opts]] of Object.entries(STATUS_LABELS)) {
      const { tex, aspect } = createLabelTexture(text, opts);
      this.statusMats[key] = { mat: new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }), aspect };
    }
    this.matSign = new THREE.MeshStandardMaterial({ map: createSignTexture(), roughness: 0.9 });
    this.matPinecone = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.95, flatShading: true });

    new GLTFLoader().load(`./assets/models/beaver.glb?v=${VERSION}`, (gltf) => {
      let srcMesh = null;
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse((o) => { if (o.isMesh && !srcMesh) srcMesh = o; });
      if (!srcMesh) return;
      const geo = srcMesh.geometry.clone().applyMatrix4(srcMesh.matrixWorld); // 정규화 노드 변환을 정점에 굽기
      const [bodyGeo, tailGeo] = splitTail(geo);
      const mat = srcMesh.material.clone();
      mat.roughness = 0.92;
      mat.metalness = 0;
      this.bodyGeo = bodyGeo;
      this.tailGeo = tailGeo;
      this.furMat = mat;
      this.ready = true;
    });
  }

  _createUnitMesh() {
    const root = new THREE.Group();
    const body = new THREE.Group(); // 뒤뚱·떨기용
    root.add(body);
    const fur = new THREE.Mesh(this.bodyGeo, this.furMat);
    fur.castShadow = true;
    body.add(fur);
    const tail = new THREE.Mesh(this.tailGeo, this.furMat);
    tail.castShadow = true;
    const tailPivot = new THREE.Group();
    tailPivot.position.copy(TAIL_PIVOT);
    tailPivot.add(tail);
    body.add(tailPivot);

    // 앞니 (기본 흰 이 / 강철 덧니)
    const teeth = new THREE.Group();
    for (const sx of [-1, 1]) {
      const t = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.034, 0.012), this.matTeeth);
      t.position.set(sx * 0.0125, 0.418, 0.158);
      teeth.add(t);
    }
    body.add(teeth);

    // 가죽 멜빵: 몸통을 두르는 끈 두 줄 + 버클
    const harness = new THREE.Group();
    for (const [y, r] of [[0.22, 0.178], [0.33, 0.165]]) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(r, 0.012, 4, 18), this.matLeather);
      band.rotation.x = Math.PI / 2;
      band.position.set(0, y, 0.008);
      band.scale.set(1, 0.95, 1.5);
      harness.add(band);
    }
    // 어깨끈 두 줄 (앞에서 X자로 보이게)
    for (const sx of [-1, 1]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.16, 0.01), this.matLeather);
      strap.position.set(sx * 0.05, 0.28, 0.162);
      strap.rotation.set(-0.2, 0, sx * 0.35);
      harness.add(strap);
    }
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.032, 0.012), this.matBuckle);
    buckle.position.set(0, 0.22, 0.172);
    harness.add(buckle);
    body.add(harness);

    // 농땡이용 솔방울 (발 앞에서 굴림)
    const pinecone = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.1, 7), this.matPinecone);
    pinecone.rotation.x = Math.PI / 2;
    pinecone.castShadow = true;
    pinecone.visible = false;
    root.add(pinecone);

    // 파업 팻말 (앞발로 들고 흔듦)
    const sign = new THREE.Group();
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.5, 6), this.matLog);
    stick.position.y = 0.25;
    sign.add(stick);
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.19, 0.015), [this.matLog, this.matLog, this.matLog, this.matLog, this.matSign, this.matSign]);
    board.position.y = 0.5;
    board.castShadow = true;
    sign.add(board);
    sign.position.set(0.1, 0.22, 0.17);
    sign.scale.setScalar(0.82);
    sign.visible = false;
    body.add(sign);

    // 황동 안전모
    const helmet = new THREE.Group();
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.125, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), this.matBrass);
    dome.scale.set(1.05, 0.72, 1.02);
    helmet.add(dome);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.012, 14), this.matBrass);
    brim.position.set(0, 0.004, 0.02);
    helmet.add(brim);
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.024, 0.02, 8), new THREE.MeshStandardMaterial({ color: 0xfff1b8, emissive: 0xffd36a, emissiveIntensity: 1.2 }));
    lamp.rotation.x = Math.PI / 2;
    lamp.position.set(0, 0.05, 0.12);
    helmet.add(lamp);
    helmet.position.set(0, 0.535, 0.0);
    helmet.scale.setScalar(0.85);
    helmet.rotation.x = -0.12;
    body.add(helmet);

    // 머리 위 상태 표시 (열일·농땡이·낮잠·불 쬐기·파업 등)
    const bubble = new THREE.Sprite(this.statusMats.cold.mat);
    bubble.position.set(0, 0.95, 0);
    bubble.renderOrder = 20;
    bubble.visible = false;
    root.add(bubble);

    this.scene.add(root);
    return { root, body, tailPivot, teeth, harness, pinecone, sign, helmet, bubble, statusKey: null, lastTeeth: -1, wakeT: 0 };
  }

  _ensureMound() {
    if (this.mound || !this.ready) return;
    const { x, z } = BALANCE.beaver.rescue;
    const g = new THREE.Group();
    const snow = new THREE.Mesh(new THREE.IcosahedronGeometry(0.62, 1), this.matMound);
    snow.scale.set(1.15, 0.5, 1.0);
    snow.position.y = 0.05;
    snow.receiveShadow = true;
    snow.castShadow = true;
    g.add(snow);
    // 눈더미 위로 반쯤 드러난 얼음 비버 실루엣
    const statue = new THREE.Group();
    statue.add(new THREE.Mesh(this.bodyGeo, this.matIce));
    const tail = new THREE.Mesh(this.tailGeo, this.matIce);
    tail.position.copy(TAIL_PIVOT);
    statue.add(tail);
    statue.scale.setScalar(1.6);
    statue.position.y = 0.1;
    statue.rotation.y = 0.9; // 앞마당(화로) 쪽을 봄
    g.add(statue);
    g.position.set(x, getGroundElevation(x, z), z);
    this.scene.add(g);
    this.mound = { group: g, statue, x, z };
  }

  /** 구출 순간: 얼음이 깨지며 흩어짐 */
  onRescued(ev) {
    this.moundBroken = true;
    if (this.mound) this.mound.group.visible = false;
    for (let i = 0; i < 46; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 1.2 + Math.random() * 2.6;
      this.r.spawnParticle({
        x: ev.x + Math.cos(a) * 0.2, y: ev.y, z: ev.z + Math.sin(a) * 0.2,
        vx: Math.cos(a) * s, vy: 2 + Math.random() * 3.2, vz: Math.sin(a) * s,
        gravity: -9, scale: 0.6 + Math.random() * 0.9, maxLife: 0.8 + Math.random() * 0.6,
        color: i % 3 ? 0xe8f4fc : 0x9ccfee,
      });
    }
  }

  /** 갉는 나무 줄기 표면에서 입이 닿는 점 (줄기 반지름은 렌더 메시 기준) */
  _getGnawContact(u) {
    const game = this.r.game;
    const tree = game.state.entities.trees.find((t) => t.id === u.targetTreeId);
    if (!tree) return null;
    const mesh = this.r.treeMeshMap?.get(tree.id);
    const trunkR = mesh?.userData.trunkR ?? 0.35;
    const dx = u.x - tree.x;
    const dz = u.z - tree.z;
    const d = Math.hypot(dx, dz) || 0.001;
    return {
      dist: d,
      trunkR,
      x: tree.x + (dx / d) * trunkR,
      z: tree.z + (dz / d) * trunkR,
      y: getGroundElevation(tree.x, tree.z) + (tree.notchY ?? BALANCE.beaver.gnawNotchY),
      nx: dx / d,
      nz: dz / d,
    };
  }

  onGnaw(ev) {
    const u = this.r.game.state.beavers.units.find((k) => k.id === ev.unitId);
    const c = u && this._getGnawContact(u);
    const ox = c ? c.x : ev.x;
    const oy = c ? c.y : ev.y;
    const oz = c ? c.z : ev.z;
    const nx = c ? c.nx : 0;
    const nz = c ? c.nz : 0;
    // 나무껍질 조각이 비버 쪽(바깥)으로 튀어나옴
    for (let i = 0; i < 9; i++) {
      const side = (Math.random() - 0.5) * 2.2;
      const s = 1.1 + Math.random() * 1.6;
      this.r.spawnParticle({
        x: ox, y: oy + (Math.random() - 0.5) * 0.12, z: oz,
        vx: nx * s - nz * side, vy: 0.8 + Math.random() * 2.2, vz: nz * s + nx * side,
        gravity: -9.8, scale: 0.4 + Math.random() * 0.45, maxLife: 0.55 + Math.random() * 0.4,
        color: i % 3 === 0 ? 0x8a5a32 : i % 3 === 1 ? 0xc89a62 : 0xe8c890,
      });
    }
  }

  /** [E]로 깨움: 놀라 튀어 오르며 반짝임 */
  onWoken(ev) {
    const v = this.units.get(ev.unitId);
    if (v) v.wakeT = 0;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      this.r.spawnParticle({ x: ev.x, y: ev.y, z: ev.z, vx: Math.cos(a) * 1.6, vy: 1.4, vz: Math.sin(a) * 1.6, gravity: -4, scale: 0.35, maxLife: 0.5, color: 0xffe27a });
    }
  }

  /** 먹이: 하트·부스러기 */
  onFed(ev) {
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      this.r.spawnParticle({
        x: ev.x, y: ev.y, z: ev.z,
        vx: Math.cos(a) * 0.5, vy: 0.9 + Math.random() * 0.8, vz: Math.sin(a) * 0.5,
        gravity: 0.6, scale: 0.4, maxLife: 0.9, color: i % 2 ? 0xff7aa8 : 0xffb3cc,
      });
    }
  }

  update(dt) {
    const game = this.r.game;
    const b = game.state.beavers;
    if (!this.ready || !b) return;
    this.time += dt;
    const t = this.time;

    // 얼어붙은 눈더미: 쌓인 눈 위에 얹혀 살짝 흔들리다 녹으면 사라짐
    if (!b.rescued) {
      this._ensureMound();
      if (this.mound) {
        const m = this.mound;
        m.group.visible = true;
        m.group.position.y = this.r._getSnowSurfaceY(m.x, m.z) - 0.12; // 화면에 그려진 눈 표면 위에 얹음
        m.statue.rotation.z = Math.sin(t * 2.3) * 0.045;
        m.statue.position.x = Math.sin(t * 7.1) * 0.006;
      }
    } else if (this.mound && this.mound.group.visible) {
      this.mound.group.visible = false;
    }

    const heat = game.state.hearth.currentHeat || 0;
    const hot = heat >= HOT_RATIO && !b.shivering;
    const teethLv = b.upgrades.steelTeeth;
    const hungryBelow = BALANCE.beaver.hunger.lowWarn;
    const seen = new Set();
    this.breathTimer -= dt;
    const breathe = this.breathTimer <= 0;
    if (breathe) this.breathTimer = 0.42;
    this.zzzTimer = (this.zzzTimer || 0) - dt;
    const zzz = this.zzzTimer <= 0;
    if (zzz) this.zzzTimer = 0.75;

    for (const u of b.units) {
      seen.add(u.id);
      let v = this.units.get(u.id);
      if (!v) {
        v = this._createUnitMesh();
        this.units.set(u.id, v);
      }
      const gy = getGroundElevation(u.x, u.z) + (this.r._getSnowSurfaceY(u.x, u.z) - getGroundElevation(u.x, u.z)) * 0.6;
      v.root.position.set(u.x, gy, u.z);
      v.root.rotation.y = u.yaw;

      // 장비 외형
      if (v.lastTeeth !== teethLv) {
        v.lastTeeth = teethLv;
        v.teeth.children.forEach((m) => { m.material = teethLv >= 1 ? this.matSteelTeeth : this.matTeeth; });
      }
      v.harness.visible = b.upgrades.leatherHarness >= 1;
      v.helmet.visible = b.upgrades.brassHelmet >= 1;

      // 머리 위 상태 표시
      const key = getStatusKey(u, hungryBelow);
      if (key !== v.statusKey) {
        v.statusKey = key;
        if (key) {
          const sm = this.statusMats[key];
          v.bubble.material = sm.mat;
          v.bubble.scale.set(0.3 * sm.aspect, 0.3, 1);
        }
      }
      v.bubble.visible = Boolean(key);
      if (key) v.bubble.position.y = (u.state === 'SLEEP' ? 0.7 : 0.98) + Math.sin(t * 2.4 + u.id) * 0.03;

      // 동작: 상태마다 자세가 다름 (멍하니 서 있는 상태 없음)
      const ph = u.animPhase;
      const body = v.body;
      const s = u.state;
      body.position.set(0, 0, 0);
      body.rotation.set(0, 0, 0);
      body.scale.set(1, 1, 1);
      v.pinecone.visible = false;
      v.sign.visible = false;
      if (s !== 'WAKE') v.wakeT = 0;
      let tailY = hot ? Math.sin(t * 17 + u.id) * 0.45 : Math.sin(t * 2.6 + u.id) * 0.12;
      let tailX = hot ? 0.16 + Math.sin(t * 17 + u.id) * 0.08 : 0;
      const fx = Math.sin(u.yaw);
      const fz = Math.cos(u.yaw);

      if (u.moving) {
        body.rotation.z = Math.sin(ph) * 0.13; // 뒤뚱
        body.position.y = Math.abs(Math.sin(ph)) * 0.028;
        body.rotation.x = 0.08;
        if (s === 'STRIKE') v.sign.visible = true;
      } else if (s === 'GNAW' && u.gnawing) {
        // 줄기에 바짝 붙어 머리를 숙이고 앞뒤·좌우로 빠르게 갉작, 꼬리로 바닥을 탁탁
        const c = this._getGnawContact(u);
        const reach = c ? Math.max(0, Math.min(0.95, c.dist - c.trunkR - 0.2)) : 0.4;
        const bite = Math.pow(Math.abs(Math.sin(t * 13 + u.id)), 0.5);
        body.scale.set(0.97, 1.1, 0.97);
        body.position.z = reach + bite * 0.04;
        body.rotation.x = 0.06 + bite * 0.24;
        body.rotation.y = Math.sin(t * 6.5 + u.id) * 0.22;
        body.rotation.z = Math.sin(t * 6.5 + u.id + 1) * 0.07;
        tailX = -0.12 + Math.abs(Math.sin(t * 7 + u.id)) * 0.45;
        tailY = Math.sin(t * 3.5 + u.id) * 0.15;
      } else if (s === 'WARM' && u.warmCold) {
        // 추위: 웅크려 덜덜, 꼬리를 몸에 붙이고 입김
        body.position.x = Math.sin(t * 71 + u.id) * 0.009;
        body.position.z = Math.cos(t * 63 + u.id) * 0.006;
        body.rotation.z = Math.sin(t * 57 + u.id) * 0.03;
        body.scale.set(1.04, 0.95, 1.04);
        tailY = 0.75;
        tailX = 0.05;
        if (breathe) {
          this.r.spawnParticle({
            x: u.x + fx * 0.22, y: gy + 0.44, z: u.z + fz * 0.22,
            vx: fx * 0.35, vy: 0.22, vz: fz * 0.35, gravity: 0.4,
            scale: 0.4, maxLife: 0.75, color: 0xa8d8ff, isSmoke: true,
          });
        }
      } else if (s === 'WARM') {
        // 불 쬐기: 화로 앞에 앉아 등을 펴고 느긋하게 흔들, 꼬리 살랑
        body.scale.set(1.05, 0.9, 1.05);
        body.rotation.x = -0.16 + Math.sin(t * 1.3 + u.id) * 0.03;
        body.rotation.z = Math.sin(t * 1.1 + u.id) * 0.07;
        tailY = Math.sin(t * 3 + u.id) * 0.3;
      } else if (s === 'SLACK') {
        if (u.slackKind === 1) {
          // 등을 대고 뒹굴뒹굴
          body.position.set(0.05, 0.1, 0);
          body.rotation.x = -0.35;
          body.rotation.z = Math.sin(t * 2.4 + u.id) * 1.1;
          tailY = Math.sin(t * 2.4 + u.id) * 0.5;
        } else if (u.slackKind === 2) {
          // 고개를 돌려 꼬리 손질
          body.rotation.y = 1.0 + Math.sin(t * 5 + u.id) * 0.1;
          body.rotation.x = 0.12;
          body.scale.set(1.04, 0.93, 1.04);
          tailY = -0.7 + Math.sin(t * 5) * 0.08;
          tailX = 0.45;
        } else {
          // 주저앉아 솔방울 굴리기
          body.scale.set(1.05, 0.9, 1.05);
          body.rotation.x = -0.2;
          body.rotation.z = Math.sin(t * 2.2 + u.id) * 0.09;
          v.pinecone.visible = true;
          v.pinecone.position.set(Math.sin(t * 2.2 + u.id) * 0.13, 0.045, 0.3);
          v.pinecone.rotation.set(Math.PI / 2, t * 3, 0);
        }
      } else if (s === 'SLEEP') {
        // 옆으로 웅크려 누운 낮잠: 숨쉬기 + Zzz
        body.position.set(0.15, 0.13, 0);
        body.rotation.z = 1.4;
        const br = 1 + Math.sin(t * 1.6 + u.id) * 0.035;
        body.scale.set(br, 1, br);
        tailY = 1.05;
        tailX = 0.1;
        if (zzz) {
          this.r.spawnParticle({
            x: u.x + fx * 0.1, y: gy + 0.42, z: u.z + fz * 0.1,
            vx: (Math.random() - 0.5) * 0.15, vy: 0.42, vz: (Math.random() - 0.5) * 0.15, gravity: 0,
            scale: 0.32, maxLife: 1.3, color: 0xc8bfff,
          });
        }
      } else if (s === 'STRIKE') {
        // 배고픔 파업: 꼿꼿이 서서 발을 구르고 팻말을 흔듦, 꼬리로 바닥을 탕탕
        body.scale.set(0.96, 1.12, 0.96);
        body.position.y = Math.abs(Math.sin(t * 6 + u.id)) * 0.05;
        body.rotation.z = Math.sin(t * 3 + u.id) * 0.05;
        v.sign.visible = true;
        v.sign.rotation.z = Math.sin(t * 3 + u.id) * 0.28;
        tailX = -0.2 + Math.abs(Math.sin(t * 6 + u.id)) * 0.42;
        tailY = 0;
      } else if (s === 'WAKE') {
        // 깜짝 깨어 튀어 오름
        v.wakeT += dt;
        const k = Math.min(1, v.wakeT / BALANCE.beaver.wake.reactSec);
        body.position.y = Math.sin(k * Math.PI) * 0.28;
        const st = 1 + (1 - k) * 0.12;
        body.scale.set(2 - st, st, 2 - st);
        tailY = Math.sin(t * 20) * 0.5;
      } else if (s === 'EAT') {
        // 앉아서 오물오물
        body.scale.set(1.04, 0.92, 1.04);
        body.rotation.x = 0.12 + Math.sin(t * 16 + u.id) * 0.07;
        tailY = Math.sin(t * 6 + u.id) * 0.3;
      } else if (s === 'WAIT_FALL') {
        // 넘어가는 나무를 일어서서 구경
        body.scale.set(0.97, 1.08, 0.97);
        body.rotation.x = -0.12;
      } else {
        body.position.y = Math.sin(t * 2 + u.id) * 0.006; // 숨쉬기
      }
      v.tailPivot.rotation.y = tailY;
      v.tailPivot.rotation.x = tailX;
    }
    for (const [id, v] of this.units) {
      if (seen.has(id)) continue;
      this.scene.remove(v.root);
      this.units.delete(id);
    }
  }
}
