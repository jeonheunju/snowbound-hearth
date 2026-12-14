/**
 * SNOWBOUND HEARTH — Restored c2b325c Thawed Ground Details (Pebbles + Pine Needles/Twigs + Alpine Grass)
 *
 * - c2b325c _initThawedGroundDetails()의 자갈(0x73777c/0x5c4f43/0x86817a) + 떨어진 솔잎/잔가지(0x6b4d33/0x425233/0x7a6345)
 *   + 해동된 대지 풀 덤불을 희소 청크 해빙 진행도(meltFactor)에 연동해 실시간 팝업
 * - InstancedMesh 3드로우콜로 50FPS+ 유지
 */

import { getInitialSnowDepthAt, getTerrainSurfaceOffset } from '../data/balance.js?v=78';
import { getGroundElevation } from '../config.js?v=78';
import { isOnOutpostFloor } from '../data/worldColliders.js?v=78';

function hash2D(ix, iz, salt = 0) {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(salt, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

// c2b325c 원작 해빙 지면 디테일 팔레트
const PEBBLE_COLORS = [0x73777c, 0x5c4f43, 0x86817a];
const NEEDLE_COLORS = [0x6b4d33, 0x425233, 0x7a6345];
const GRASS_COLORS = [0x425233, 0x4c6834, 0x5c783d, 0x3b532a];

/** 5갈래 방사형 고산 풀 덤불 지오메트리 */
function createGrassTuftGeometry(THREE) {
  const positions = [];
  const normals = [];
  const blades = 5;

  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2 + (i % 2) * 0.28;
    const lean = 0.13 + (i % 3) * 0.038;
    const h = 0.22 + (i % 3) * 0.055;
    const halfW = 0.034;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const px = -sa * halfW;
    const pz = ca * halfW;

    const tipX = ca * lean;
    const tipZ = sa * lean;
    const midX = ca * lean * 0.42;
    const midZ = sa * lean * 0.42;
    const midY = h * 0.54;

    const bx = ca * 0.032;
    const bz = sa * 0.032;

    const p0 = [bx - px, 0, bz - pz];
    const p1 = [bx + px, 0, bz + pz];
    const p2 = [midX + px * 0.65, midY, midZ + pz * 0.65];
    const p3 = [midX - px * 0.65, midY, midZ - pz * 0.65];
    const p4 = [tipX, h, tipZ];

    const pushTri = (vA, vB, vC) => {
      positions.push(...vA, ...vB, ...vC);
      normals.push(ca * 0.35, 0.92, sa * 0.35, ca * 0.35, 0.92, sa * 0.35, ca * 0.35, 0.92, sa * 0.35);
    };
    pushTri(p0, p1, p2);
    pushTri(p0, p2, p3);
    pushTri(p3, p2, p4);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return geom;
}

/** c2b325c 원작 스타일 패싯 자갈 지오메트리 */
function createPebbleGeometry(THREE) {
  const geom = new THREE.DodecahedronGeometry(0.10, 0);
  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    pos.setXYZ(i, x * 1.12, y * 0.52 + 0.035, z * 0.95);
  }
  geom.computeVertexNormals();
  return geom;
}

export class ThawFoliageView {
  constructor(THREE, scene, sim) {
    this.THREE = THREE;
    this.scene = scene;
    this.sim = sim;

    this.maxGrass = 560;
    this.maxPebbles = 440;
    this.maxNeedles = 460;
    this.qualityScale = 1.0;

    // 1) 다엽 고산 풀 덤불
    const grassGeom = createGrassTuftGeometry(THREE);
    const grassMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.88,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    this.grassMesh = new THREE.InstancedMesh(grassGeom, grassMat, this.maxGrass);
    this.grassMesh.frustumCulled = false;
    this.grassMesh.count = 0;
    this.grassMesh.receiveShadow = true;
    this.scene.add(this.grassMesh);

    // 2) c2b325c 패싯 자갈/돌멩이
    const pebbleGeom = createPebbleGeometry(THREE);
    const pebbleMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.93,
      metalness: 0.04,
      flatShading: true,
    });
    this.pebbleMesh = new THREE.InstancedMesh(pebbleGeom, pebbleMat, this.maxPebbles);
    this.pebbleMesh.frustumCulled = false;
    this.pebbleMesh.count = 0;
    this.pebbleMesh.receiveShadow = true;
    this.scene.add(this.pebbleMesh);

    // 3) c2b325c 떨어진 솔잎 & 잔가지 (BoxGeometry 0.32 x 0.028 x 0.065)
    const needleGeom = new THREE.BoxGeometry(0.32, 0.028, 0.065);
    needleGeom.translate(0, 0.015, 0);
    const needleMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.94,
      metalness: 0.02,
      flatShading: true,
    });
    this.needleMesh = new THREE.InstancedMesh(needleGeom, needleMat, this.maxNeedles);
    this.needleMesh.frustumCulled = false;
    this.needleMesh.count = 0;
    this.needleMesh.receiveShadow = true;
    this.scene.add(this.needleMesh);

    this._dummy = new THREE.Object3D();
    this._color = new THREE.Color();
    this._lastPx = Infinity;
    this._lastPz = Infinity;
    this._lastMelted = -1;
    this._refreshAccum = 0;
    this._activeItems = [];
    this._cellBirth = new Map();
  }

  setQuality(quality = 'high') {
    this.qualityScale = quality === 'low' ? 0.38 : quality === 'medium' ? 0.7 : 1.0;
    this._lastMelted = -1;
  }

  reset() {
    this._cellBirth.clear();
    this._activeItems.length = 0;
    this.grassMesh.count = 0;
    this.pebbleMesh.count = 0;
    this.needleMesh.count = 0;
    this._lastMelted = -1;
  }

  _rebuildNearPlayer(elapsedSec) {
    const p = this.sim.state.player;
    const grid = this.sim.snowGrid;
    const scanR = 28;
    const cix = Math.round(p.x);
    const ciz = Math.round(p.z);
    const gCap = Math.floor(this.maxGrass * this.qualityScale);
    const pCap = Math.floor(this.maxPebbles * this.qualityScale);
    const nCap = Math.floor(this.maxNeedles * this.qualityScale);

    this._activeItems.length = 0;
    let gCount = 0;
    let pCount = 0;
    let nCount = 0;

    for (let dz = -scanR; dz <= scanR; dz++) {
      const iz = ciz + dz;
      for (let dx = -scanR; dx <= scanR; dx++) {
        if (dx * dx + dz * dz > scanR * scanR) continue;
        const ix = cix + dx;
        if (ix * ix + iz * iz < 4 || isOnOutpostFloor(ix, iz, 0.5)) continue; // 보일러·거점 바닥 제외

        const snowD = grid.getDepthAtWorld(ix, iz);
        const initD = getInitialSnowDepthAt(ix, iz);
        const { meltFactor } = getTerrainSurfaceOffset(snowD, initD);
        if (meltFactor < 0.68) continue;

        const r0 = hash2D(ix, iz, 1);
        const ox = (hash2D(ix, iz, 2) - 0.5) * 0.82;
        const oz = (hash2D(ix, iz, 3) - 0.5) * 0.82;
        const wx = ix + ox;
        const wz = iz + oz;
        const wSnow = grid.getDepthAtWorld(wx, wz);
        const wInit = getInitialSnowDepthAt(wx, wz);
        const wy = getGroundElevation(wx, wz) + getTerrainSurfaceOffset(wSnow, wInit).lift;

        const key = `${ix},${iz}`;
        let birth = this._cellBirth.get(key);
        if (birth === undefined) {
          birth = elapsedSec;
          this._cellBirth.set(key, birth);
        }

        // 자갈/돌멩이 (meltFactor > 0.68)
        if (r0 < 0.25 && pCount < pCap) {
          this._activeItems.push({
            kind: 'pebble',
            x: wx,
            y: wy,
            z: wz,
            rotY: hash2D(ix, iz, 4) * Math.PI * 2,
            scale: 0.72 + hash2D(ix, iz, 5) * 0.95,
            colorHex: PEBBLE_COLORS[Math.floor(hash2D(ix, iz, 6) * PEBBLE_COLORS.length)],
            birthTime: birth,
          });
          pCount++;
          continue;
        }

        // 떨어진 솔잎/잔가지 (meltFactor > 0.72)
        if (r0 >= 0.25 && r0 < 0.52 && meltFactor > 0.72 && nCount < nCap) {
          this._activeItems.push({
            kind: 'needle',
            x: wx,
            y: wy,
            z: wz,
            rotY: hash2D(ix, iz, 7) * Math.PI * 2,
            scale: 0.75 + hash2D(ix, iz, 8) * 0.85,
            colorHex: NEEDLE_COLORS[Math.floor(hash2D(ix, iz, 9) * NEEDLE_COLORS.length)],
            birthTime: birth,
          });
          nCount++;
          continue;
        }

        // 완전히 해동된 대지(meltFactor > 0.85): 고산 풀 덤불 팝업
        if (meltFactor <= 0.85 || r0 > 0.78) continue;
        if (gCount >= gCap) continue;

        this._activeItems.push({
          kind: 'grass',
          x: wx,
          y: wy,
          z: wz,
          rotY: hash2D(ix, iz, 10) * Math.PI * 2,
          scale: 0.76 + hash2D(ix, iz, 11) * 0.72,
          colorHex: GRASS_COLORS[Math.floor(hash2D(ix, iz, 12) * GRASS_COLORS.length)],
          birthTime: birth,
        });
        gCount++;
      }
    }

    if (this._cellBirth.size > 4000) this._cellBirth.clear();
  }

  update(dt, elapsedSec) {
    const p = this.sim.state.player;
    const melted = this.sim.snowGrid.meltedAreaM2;
    this._refreshAccum += dt;

    const moved = Math.hypot(p.x - this._lastPx, p.z - this._lastPz) > 3.2;
    const meltedChanged = Math.abs(melted - this._lastMelted) > 1.2;

    if (moved || (meltedChanged && this._refreshAccum >= 0.25) || this._lastMelted < 0) {
      this._refreshAccum = 0;
      this._lastPx = p.x;
      this._lastPz = p.z;
      this._lastMelted = melted;
      this._rebuildNearPlayer(elapsedSec);
    }

    let gi = 0;
    let pi = 0;
    let ni = 0;
    for (let i = 0; i < this._activeItems.length; i++) {
      const it = this._activeItems[i];
      const age = Math.max(0, elapsedSec - it.birthTime);
      const t = Math.min(1, age / 0.5);
      const pop = t < 1 ? 1 - Math.pow(1 - t, 3) + Math.sin(t * Math.PI) * 0.12 : 1;
      const sway = it.kind === 'grass' ? Math.sin(elapsedSec * 2.0 + it.x * 0.8 + it.z * 0.6) * 0.06 : 0;

      this._dummy.position.set(it.x, it.y, it.z);
      this._dummy.rotation.set(sway, it.rotY, sway * 0.6);
      this._dummy.scale.setScalar(it.scale * pop);
      this._dummy.updateMatrix();
      this._color.setHex(it.colorHex);

      if (it.kind === 'grass') {
        this.grassMesh.setMatrixAt(gi, this._dummy.matrix);
        this.grassMesh.setColorAt(gi, this._color);
        gi++;
      } else if (it.kind === 'pebble') {
        this.pebbleMesh.setMatrixAt(pi, this._dummy.matrix);
        this.pebbleMesh.setColorAt(pi, this._color);
        pi++;
      } else {
        this.needleMesh.setMatrixAt(ni, this._dummy.matrix);
        this.needleMesh.setColorAt(ni, this._color);
        ni++;
      }
    }

    this.grassMesh.count = gi;
    this.pebbleMesh.count = pi;
    this.needleMesh.count = ni;
    if (gi > 0) {
      this.grassMesh.instanceMatrix.needsUpdate = true;
      if (this.grassMesh.instanceColor) this.grassMesh.instanceColor.needsUpdate = true;
    }
    if (pi > 0) {
      this.pebbleMesh.instanceMatrix.needsUpdate = true;
      if (this.pebbleMesh.instanceColor) this.pebbleMesh.instanceColor.needsUpdate = true;
    }
    if (ni > 0) {
      this.needleMesh.instanceMatrix.needsUpdate = true;
      if (this.needleMesh.instanceColor) this.needleMesh.instanceColor.needsUpdate = true;
    }
  }
}
