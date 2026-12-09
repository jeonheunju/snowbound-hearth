/**
 * 비버 일꾼단 렌더: GLB 비버(assets/models/beaver.glb) + 장비 외형 + 떨기/꼬리 흔들기 + 얼어붙은 눈더미
 * 모델 규격: 키 0.6m, 발바닥 가운데 원점, 앞 +Z (scripts/normalize_glb.py)
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BALANCE } from './data/balance.js?v=46';
import { VERSION, getGroundElevation } from './config.js?v=46';

const TAIL_Z = -0.17;          // 이보다 뒤(-Z)이고 낮은 삼각형은 꼬리로 분리해 따로 흔듦
const TAIL_MAX_Y = 0.24;
const TAIL_PIVOT = new THREE.Vector3(0, 0.11, -0.17);
const HOT_RATIO = BALANCE.beaver.warmth.hotRatio;

/** 떨 때 머리 위에 띄우는 말풍선 텍스처 (화로 연료가 떨어져 추움을 알림) */
function createColdBubbleTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const g = c.getContext('2d');
  const r = 34;
  g.fillStyle = 'rgba(232, 244, 255, 0.96)';
  g.strokeStyle = '#4f8fc4';
  g.lineWidth = 8;
  g.beginPath();
  g.moveTo(r + 6, 6);
  g.arcTo(506, 6, 506, 126, r);
  g.arcTo(506, 126, 6, 126, r);
  g.lineTo(276, 126);
  g.lineTo(256, 154);
  g.lineTo(236, 126);
  g.arcTo(6, 126, 6, 6, r);
  g.arcTo(6, 6, 506, 6, r);
  g.closePath();
  g.fill();
  g.stroke();
  g.fillStyle = '#1f4f7a';
  g.font = 'bold 50px "Noto Sans KR", "Malgun Gothic", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('추워요… 연료 주세요', 256, 68);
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
    this.matColdBubble = new THREE.SpriteMaterial({ map: createColdBubbleTexture(), depthTest: false, transparent: true });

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

    // 등에 진 통나무 (짐 수만큼)
    const logs = new THREE.Group();
    const logGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.36, 7);
    for (let i = 0; i < 5; i++) {
      const log = new THREE.Mesh(logGeo, [this.matLog, this.matLogEnd, this.matLogEnd]);
      log.rotation.z = Math.PI / 2;
      log.position.set(0, 0.3 + Math.floor(i / 2) * 0.085, -0.15 - (i % 2) * 0.085);
      log.castShadow = true;
      logs.add(log);
    }
    body.add(logs);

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

    // 떨 때 머리 위 말풍선 (화로 연료가 떨어졌다는 신호)
    const bubble = new THREE.Sprite(this.matColdBubble);
    bubble.scale.set(0.96, 0.3, 1);
    bubble.position.set(0, 0.95, 0);
    bubble.renderOrder = 20;
    bubble.visible = false;
    root.add(bubble);

    this.scene.add(root);
    return { root, body, tailPivot, teeth, harness, logs, helmet, bubble, lastTeeth: -1 };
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

  onDeposit(ev) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      this.r.spawnParticle({ x: ev.x, y: ev.y - 0.35, z: ev.z, vx: Math.cos(a) * 1.1, vy: 0.7, vz: Math.sin(a) * 1.1, gravity: -3, scale: 0.6, maxLife: 0.5, color: 0xeef4fa });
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
    const shiver = b.shivering;
    const teethLv = b.upgrades.steelTeeth;
    const seen = new Set();
    this.breathTimer -= dt;
    const breathe = shiver && this.breathTimer <= 0;
    if (breathe) this.breathTimer = 0.42;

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
      v.logs.visible = u.carryAmount > 0;
      v.logs.children.forEach((log, i) => { log.visible = i < u.carryAmount; });

      v.bubble.visible = u.state === 'SHIVER';
      if (v.bubble.visible) v.bubble.position.y = 0.95 + Math.sin(t * 2.4 + u.id) * 0.03;

      // 동작
      const ph = u.animPhase;
      const body = v.body;
      body.position.set(0, 0, 0);
      body.rotation.set(0, 0, 0);
      if (u.state === 'SHIVER' && !u.moving) {
        body.position.x = Math.sin(t * 71 + u.id) * 0.009;
        body.position.z = Math.cos(t * 63 + u.id) * 0.006;
        body.rotation.z = Math.sin(t * 57 + u.id) * 0.03;
        body.scale.set(1.04, 0.95, 1.04); // 몸을 웅크림
        if (breathe) {
          const fx = Math.sin(u.yaw);
          const fz = Math.cos(u.yaw);
          this.r.spawnParticle({
            x: u.x + fx * 0.22, y: gy + 0.44, z: u.z + fz * 0.22,
            vx: fx * 0.35, vy: 0.22, vz: fz * 0.35, gravity: 0.4,
            scale: 0.4, maxLife: 0.75, color: 0xa8d8ff, isSmoke: true,
          });
        }
      } else {
        body.scale.set(1, 1, 1);
        if (u.moving) {
          body.rotation.z = Math.sin(ph) * 0.13;            // 뒤뚱
          body.position.y = Math.abs(Math.sin(ph)) * 0.028;
          body.rotation.x = 0.08;
        } else if (u.gnawing) {
          // 뒷발로 일어서 줄기에 바짝 붙고, 머리를 앞뒤·좌우로 빠르게 비틀며 갉음
          const c = this._getGnawContact(u);
          const reach = c ? Math.max(0, Math.min(0.95, c.dist - c.trunkR - 0.2)) : 0.4;
          const bite = Math.pow(Math.abs(Math.sin(t * 13 + u.id)), 0.5); // 툭툭 끊어 무는 리듬
          body.scale.set(0.96, 1.14, 0.96);
          body.position.z = reach + bite * 0.035;
          body.rotation.x = -0.12 + bite * 0.2;
          body.rotation.y = Math.sin(t * 6.5 + u.id) * 0.2;
          body.rotation.z = Math.sin(t * 6.5 + u.id + 1) * 0.06;
        } else {
          body.position.y = Math.sin(t * 2 + u.id) * 0.006;  // 숨쉬기
        }
      }
      // 꼬리: 화력이 뜨거우면 빠르게 흔들고, 떨 때는 몸에 붙임
      const hot = heat >= HOT_RATIO && !shiver;
      v.tailPivot.rotation.y = shiver ? 0.75 : hot ? Math.sin(t * 17 + u.id) * 0.45 : Math.sin(t * 2.6 + u.id) * 0.12;
      v.tailPivot.rotation.x = shiver ? 0.05 : hot ? 0.16 + Math.sin(t * 17 + u.id) * 0.08 : 0;
    }
    for (const [id, v] of this.units) {
      if (seen.has(id)) continue;
      this.scene.remove(v.root);
      this.units.delete(id);
    }
  }
}
