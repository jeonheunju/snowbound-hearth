/**
 * SNOWBOUND HEARTH — Phase 4 Common Thawed Ground Foliage (Moss -> Grass Tufts -> Wildflowers)
 *
 * - 눈이 녹아 드러난 바닥(snowDepth <= 0.05)에 작은 풀 패치와 다채로운 코믹 야생화가 서서히 피어오름
 * - InstancedMesh 2드로우콜(풀 1 + 야생화 1)로 50FPS+ 성능 예산 유지
 */

import { getGroundElevation } from '../config.js?v=54';
import { getToonGradientMap } from '../art/toonStyle.js?v=54';

function hash2D(ix, iz, salt = 0) {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(salt, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

const FLOWER_COLORS = [0xffe042, 0xff6b4a, 0x6ef2ff, 0xfff8e6, 0xff8fe3];
const GRASS_COLORS = [0x3ca852, 0x52c45e, 0x2f8f4b, 0x76d45e];

export class ThawFoliageView {
  constructor(THREE, scene, sim) {
    this.THREE = THREE;
    this.scene = scene;
    this.sim = sim;

    this.maxGrass = 720;
    this.maxFlowers = 240;
    this.qualityScale = 1.0; // low=0.4, medium=0.75, high=1.0

    const grad = getToonGradientMap(THREE);

    // 1) 작은 풀 패치 지오메트리 (3날 뾰족 원뿔 다발 -> 단일 InstancedMesh)
    const grassGeom = new THREE.ConeGeometry(0.11, 0.34, 4);
    grassGeom.translate(0, 0.16, 0);
    const grassMat = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: grad });
    this.grassMesh = new THREE.InstancedMesh(grassGeom, grassMat, this.maxGrass);
    this.grassMesh.frustumCulled = false;
    this.grassMesh.count = 0;
    this.grassMesh.receiveShadow = true;
    this.scene.add(this.grassMesh);

    // 2) 야생화 꽃봉오리 지오메트리 (다각형 꽃 송이 -> 단일 InstancedMesh)
    const flowerGeom = new THREE.DodecahedronGeometry(0.085, 0);
    flowerGeom.translate(0, 0.32, 0);
    const flowerMat = new THREE.MeshToonMaterial({
      color: 0xffffff,
      gradientMap: grad,
      emissive: 0x221808,
      emissiveIntensity: 0.35,
    });
    this.flowerMesh = new THREE.InstancedMesh(flowerGeom, flowerMat, this.maxFlowers);
    this.flowerMesh.frustumCulled = false;
    this.flowerMesh.count = 0;
    this.scene.add(this.flowerMesh);

    this._dummy = new THREE.Object3D();
    this._color = new THREE.Color();
    this._lastPx = Infinity;
    this._lastPz = Infinity;
    this._lastMelted = -1;
    this._refreshAccum = 0;
    this._activeItems = []; // { x, y, z, rotY, scale, isFlower, colorHex, birthTime }
    this._cellBirth = new Map(); // "ix,iz" -> elapsedSec (서서히 피어나는 성장 애니메이션용)
  }

  setQuality(quality = 'high') {
    this.qualityScale = quality === 'low' ? 0.38 : quality === 'medium' ? 0.7 : 1.0;
    this._lastMelted = -1;
  }

  reset() {
    this._cellBirth.clear();
    this._activeItems.length = 0;
    this.grassMesh.count = 0;
    this.flowerMesh.count = 0;
    this._lastMelted = -1;
  }

  _rebuildNearPlayer(elapsedSec) {
    const p = this.sim.state.player;
    const grid = this.sim.snowGrid;
    const scanR = 26;
    const cix = Math.round(p.x);
    const ciz = Math.round(p.z);
    const gCap = Math.floor(this.maxGrass * this.qualityScale);
    const fCap = Math.floor(this.maxFlowers * this.qualityScale);

    this._activeItems.length = 0;
    let gCount = 0;
    let fCount = 0;

    for (let dz = -scanR; dz <= scanR; dz++) {
      for (let dx = -scanR; dx <= scanR; dx++) {
        if (dx * dx + dz * dz > scanR * scanR) continue;
        const ix = cix + dx;
        const iz = ciz + dz;
        // 화로 기단 바로 아래 제외
        if (ix * ix + iz * iz < 3.6) continue;

        const d = grid.depthAt(ix, iz);
        if (d > 0.06) continue;

        const key = `${ix},${iz}`;
        let birth = this._cellBirth.get(key);
        if (birth === undefined) {
          birth = elapsedSec;
          this._cellBirth.set(key, birth);
        }

        // 결정론적 해시로 셀당 풀 1~2포기 + 일정 확률로 야생화 배치
        const r0 = hash2D(ix, iz, 1);
        if (r0 < 0.28) continue;

        const subCount = r0 > 0.72 ? 2 : 1;
        for (let k = 0; k < subCount; k++) {
          if (gCount >= gCap) break;
          const ox = (hash2D(ix, iz, 11 + k * 5) - 0.5) * 0.86;
          const oz = (hash2D(ix, iz, 23 + k * 5) - 0.5) * 0.86;
          const wx = ix + ox;
          const wz = iz + oz;
          const wy = getGroundElevation(wx, wz);
          const rotY = hash2D(ix, iz, 37 + k * 5) * Math.PI * 2;
          const baseScale = 0.72 + hash2D(ix, iz, 53 + k * 5) * 0.68;
          const gColor = GRASS_COLORS[Math.floor(hash2D(ix, iz, 71 + k * 5) * GRASS_COLORS.length)];
          this._activeItems.push({ x: wx, y: wy, z: wz, rotY, baseScale, isFlower: false, colorHex: gColor, birth });
          gCount++;

          if (k === 0 && fCount < fCap && hash2D(ix, iz, 97) > 0.62) {
            const fColor = FLOWER_COLORS[Math.floor(hash2D(ix, iz, 109) * FLOWER_COLORS.length)];
            this._activeItems.push({
              x: wx,
              y: wy,
              z: wz,
              rotY: rotY + 0.5,
              baseScale: baseScale * 0.95,
              isFlower: true,
              colorHex: fColor,
              birth: birth + 0.35,
            });
            fCount++;
          }
        }
      }
    }
  }

  update(dt, elapsedSec) {
    const p = this.sim.state.player;
    const melted = this.sim.state.world.meltedAreaM2;
    this._refreshAccum += dt;

    const moved = Math.hypot(p.x - this._lastPx, p.z - this._lastPz);
    const meltedChanged = Math.abs(melted - this._lastMelted) > 0.4;
    if ((moved > 3.2 || meltedChanged) && this._refreshAccum >= 0.22) {
      this._refreshAccum = 0;
      this._lastPx = p.x;
      this._lastPz = p.z;
      this._lastMelted = melted;
      this._rebuildNearPlayer(elapsedSec);
    }

    let gi = 0;
    let fi = 0;
    const dummy = this._dummy;
    const col = this._color;

    for (let i = 0; i < this._activeItems.length; i++) {
      const it = this._activeItems[i];
      // 해빙 후 0 -> 1로 서서히 피어오르는 탄성 성장 곡선
      const age = Math.max(0, elapsedSec - it.birth);
      const grow = Math.min(1, age / 1.15);
      const eased = grow < 1 ? 1 - Math.pow(1 - grow, 3) : 1;
      const sway = Math.sin(elapsedSec * 2.4 + it.x * 0.7 + it.z * 0.5) * 0.09;

      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(sway, it.rotY, sway * 0.6);
      dummy.scale.setScalar(Math.max(0.001, it.baseScale * eased));
      dummy.updateMatrix();
      col.setHex(it.colorHex);

      if (it.isFlower) {
        if (fi < this.maxFlowers) {
          this.flowerMesh.setMatrixAt(fi, dummy.matrix);
          this.flowerMesh.setColorAt(fi, col);
          fi++;
        }
      } else if (gi < this.maxGrass) {
        this.grassMesh.setMatrixAt(gi, dummy.matrix);
        this.grassMesh.setColorAt(gi, col);
        gi++;
      }
    }

    this.grassMesh.count = gi;
    this.flowerMesh.count = fi;
    if (gi > 0) {
      this.grassMesh.instanceMatrix.needsUpdate = true;
      if (this.grassMesh.instanceColor) this.grassMesh.instanceColor.needsUpdate = true;
    }
    if (fi > 0) {
      this.flowerMesh.instanceMatrix.needsUpdate = true;
      if (this.flowerMesh.instanceColor) this.flowerMesh.instanceColor.needsUpdate = true;
    }
  }
}
