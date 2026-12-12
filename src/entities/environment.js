/**
 * SNOWBOUND HEARTH — Alpine Valley Framing: Stylized Layered Pines, Top-Snow Cliff Ridges & Ambient Drifting Snow
 *
 * - 다층 눈 덮인 소나무(Stylized Layered Pine): 굵은 기둥 + 4단 아래로 쳐진 침엽수 가지(#2C4A3E) + 두툼한 둥근 눈 덩어리(#EDF5FC)
 *   (단순 원뿔 1개 금지 -> 4단 스캘럽드 가지/눈 덩어리 병합 InstancedMesh 3드로우콜로 220+그루 렌더링)
 * - 설원 바위/절벽 능선: 각진 알프스 화강암 바위 & 능선 + 월드 노멀 Y 기반 Top-Snow 셰이더 (1드로우콜 InstancedMesh)
 * - 은은한 공기 중 눈가루 파티클: 플레이어 주변 42m 박스에서 느리게 흩날리는 1드로우콜 Points
 */

import { getGroundElevation } from '../config.js?v=55';
import { getSteampunkMaterials } from '../art/steampunkMaterials.js?v=55';
import { TREASURE_LAYOUT } from './buriedTreasures.js?v=55';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 여러 BufferGeometry를 단일 비인덱스 BufferGeometry로 병합 (외부 의존성 0) */
function mergeGeometriesSimple(THREE, list) {
  let totalVerts = 0;
  const nonIndexed = list.map((g) => {
    const ni = g.index ? g.toNonIndexed() : g.clone();
    if (!ni.attributes.normal) ni.computeVertexNormals();
    totalVerts += ni.attributes.position.count;
    return ni;
  });

  const pos = new Float32Array(totalVerts * 3);
  const nor = new Float32Array(totalVerts * 3);
  let offset = 0;

  for (const g of nonIndexed) {
    const p = g.attributes.position.array;
    const n = g.attributes.normal.array;
    pos.set(p, offset);
    nor.set(n, offset);
    offset += p.length;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return merged;
}

/** 아래로 쳐진 6~8갈래 스캘럽드 침엽수 가지 한 단 + 상단 두툼한 눈 덩어리 페어 생성 */
function buildPineTierPair(THREE, yBase, radius, height, lobes, phase) {
  // 1) 침엽수 가지 단 (가장자리가 아래로 쳐지고 잎갈래로 물결치는 형태)
  const branchGeom = new THREE.ConeGeometry(radius, height, lobes * 2, 3, false);
  const bp = branchGeom.attributes.position;
  for (let i = 0; i < bp.count; i++) {
    let x = bp.getX(i);
    let y = bp.getY(i); // -height/2 .. +height/2
    let z = bp.getZ(i);
    const r = Math.hypot(x, z);
    const t = (y + height * 0.5) / height; // 0=밑단, 1=꼭대기
    if (r > 1e-4) {
      const a = Math.atan2(z, x);
      const lobeWave = 0.84 + 0.22 * Math.cos(a * lobes + phase);
      // 아래쪽 가지가 바깥으로 둥글게 퍼지며 끝이 살짝 처짐
      const droop = (1 - t) * (1 - t) * (-height * 0.19) * (0.65 + 0.35 * Math.cos(a * lobes + phase));
      x *= lobeWave;
      z *= lobeWave;
      y += droop;
    }
    bp.setXYZ(i, x, y + yBase + height * 0.5, z);
  }
  branchGeom.computeVertexNormals();

  // 2) 각 가지 단 상단을 두툼하게 덮은 둥근 흰 눈 덩어리(Snow Cushion) — 아래 침엽수 초록 가지가 풍성하게 드러남
  const snowGeom = new THREE.ConeGeometry(radius * 0.90, height * 0.54, lobes * 2, 3, false);
  const sp = snowGeom.attributes.position;
  for (let i = 0; i < sp.count; i++) {
    let x = sp.getX(i);
    let y = sp.getY(i);
    let z = sp.getZ(i);
    const r = Math.hypot(x, z);
    const t = (y + height * 0.27) / (height * 0.54);
    if (r > 1e-4) {
      const a = Math.atan2(z, x);
      const pillowWave = 0.86 + 0.20 * Math.cos(a * lobes + phase);
      const puff = Math.sin(Math.min(1, t) * Math.PI) * 0.14 * radius;
      const scaleR = (r + puff) / r;
      const droop = (1 - t) * (1 - t) * (-height * 0.12) * (0.65 + 0.35 * Math.cos(a * lobes + phase));
      x *= pillowWave * scaleR;
      z *= pillowWave * scaleR;
      y += droop;
    }
    sp.setXYZ(i, x, y + yBase + height * 0.72, z);
  }
  snowGeom.computeVertexNormals();

  return { branchGeom, snowGeom };
}

/** 4단 다층 눈 덮인 소나무 지오메트리 세트 (기둥 + 4단 침엽수 가지 + 4단 적설 베개) */
function createLayeredPineGeometries(THREE) {
  const trunkGeom = new THREE.CylinderGeometry(0.18, 0.36, 2.9, 8);
  trunkGeom.translate(0, 1.35, 0);

  const tiers = [
    { y: 1.45, r: 2.25, h: 1.85, lobes: 7, phase: 0.0 },
    { y: 2.68, r: 1.82, h: 1.65, lobes: 7, phase: 0.45 },
    { y: 3.78, r: 1.34, h: 1.45, lobes: 6, phase: 0.9 },
    { y: 4.72, r: 0.84, h: 1.25, lobes: 5, phase: 1.4 },
  ];

  const bList = [];
  const sList = [];
  for (const t of tiers) {
    const pair = buildPineTierPair(THREE, t.y, t.r, t.h, t.lobes, t.phase);
    bList.push(pair.branchGeom);
    sList.push(pair.snowGeom);
  }

  return {
    trunkGeom,
    foliageGeom: mergeGeometriesSimple(THREE, bList),
    snowGeom: mergeGeometriesSimple(THREE, sList),
  };
}

/** 각지고 묵직한 알프스 설원 바위/절벽 지오메트리 */
function createAlpineRockGeometry(THREE) {
  const geom = new THREE.IcosahedronGeometry(1.0, 1);
  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const n1 = Math.sin(x * 3.7 + z * 2.9) * Math.cos(y * 3.1 - x * 2.1);
    const n2 = Math.cos(z * 5.2 - y * 4.3);
    const fac = 1.0 + n1 * 0.22 + n2 * 0.09;
    // 아랫면은 넓고 묵직하게, 윗면은 평탄한 능선 바위 형태로 다듬음
    const widthBias = y < 0 ? 1.18 : 0.88;
    const flatTop = y > 0.55 ? 0.55 + (y - 0.55) * 0.45 : y;
    pos.setXYZ(i, x * fac * widthBias, (flatTop + 0.65) * 0.88, z * fac * widthBias);
  }
  geom.computeVertexNormals();
  return geom;
}

/**
 * 월드 노멀 Y 기반 상단 적설(Top-Snow) 셰이더가 적용된 알프스 화강암 바위 PBR 머티리얼
 */
function createTopSnowRockMaterial(THREE) {
  const mats = getSteampunkMaterials(THREE);
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: mats.textures.stoneTex.map,
    bumpMap: mats.textures.stoneTex.bumpMap,
    bumpScale: 0.055,
    roughness: 0.86,
    metalness: 0.05,
  });

  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vRockWorldPos;
        varying vec3 vRockWorldNorm;
        `
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        vec4 rWp = modelMatrix * vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          rWp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
          vRockWorldNorm = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
        #else
          vRockWorldNorm = normalize(mat3(modelMatrix) * objectNormal);
        #endif
        vRockWorldPos = rWp.xyz;
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vRockWorldPos;
        varying vec3 vRockWorldNorm;
        float rkHash(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.5);
          return fract(p.x * p.y);
        }
        float rkNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(rkHash(i), rkHash(i + vec2(1.0, 0.0)), u.x),
            mix(rkHash(i + vec2(0.0, 1.0)), rkHash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        `
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        float rn = rkNoise(vRockWorldPos.xz * 0.28) * 0.65 + rkNoise(vRockWorldPos.xy * 0.55) * 0.35;
        // 짙은 알프스 화강암 암벽 색조
        vec3 rockTint = mix(vec3(0.14, 0.17, 0.21), vec3(0.28, 0.31, 0.35), rn);
        vec3 rockBase = diffuseColor.rgb * rockTint * 1.45;
        // 월드 노멀 Y값 기반으로 바위 윗면에 자연스럽게 눈이 두툼하게 쌓임 (Bloom 임계값 0.85 이하)
        float snowMask = smoothstep(0.46, 0.72, vRockWorldNorm.y + (rn - 0.5) * 0.24);
        vec3 snowTop = mix(vec3(0.23, 0.29, 0.37), vec3(0.33, 0.39, 0.46), rn);
        diffuseColor.rgb = mix(rockBase, snowTop, snowMask);
        `
      );
  };

  return mat;
}

/** 부드러운 원형 눈가루 파티클 텍스처 */
function createSnowflakeTexture(THREE) {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(244, 250, 255, 0.92)');
  g.addColorStop(0.45, 'rgba(220, 236, 250, 0.52)');
  g.addColorStop(1.0, 'rgba(205, 226, 245, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function isNearTreasureOrHearth(x, z, minTreasureDist = 7.5) {
  if (Math.hypot(x, z) < 16.0) return true;
  for (const t of TREASURE_LAYOUT) {
    if (Math.hypot(x - t.x, z - t.z) < minTreasureDist) return true;
  }
  return false;
}

/**
 * 알프스 계곡 설원 환경 뷰:
 * - 다층 눈 덮인 소나무 220그루 (InstancedMesh 3드로우콜)
 * - Top-Snow 셰이더 알프스 바위/절벽 능선 110개 (InstancedMesh 1드로우콜)
 * - 은은하게 흩날리는 공기 중 눈가루 파티클 420개 (Points 1드로우콜)
 */
export class ValleyEnvironmentView {
  constructor(THREE, scene) {
    this.THREE = THREE;
    this.scene = scene;
    const mats = getSteampunkMaterials(THREE);
    const rng = mulberry32(202612);

    // 1) 다층 눈 덮인 소나무 배치 (앞마당 분지 외곽 + Zone 2 소나무 협곡 능선 + 계곡 프레이밍)
    const pinePlacements = [];
    // 앞마당 분지 둘레 아늑한 숲띠 (반경 24 ~ 76m, 주요 동선/보물 회피)
    for (let i = 0; i < 110; i++) {
      const ang = (i / 110) * Math.PI * 2 + (rng() - 0.5) * 0.14;
      const dist = 25 + rng() * 52;
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist;
      // 남/북 플레이어 첫 시야 정면 중앙 통로(z = -18..+18, |x| < 12)는 쾌적하게 열어둠
      if (Math.abs(x) < 12 && z > -24 && z < 24) continue;
      if (isNearTreasureOrHearth(x, z, 8.0)) continue;
      pinePlacements.push({
        x,
        z,
        scale: 0.85 + rng() * 0.72,
        rotY: rng() * Math.PI * 2,
        tiltX: (rng() - 0.5) * 0.06,
        tiltZ: (rng() - 0.5) * 0.06,
      });
    }
    // Zone 2 소나무 협곡 능선 & 빙하 경사로 양옆 (반경 82 ~ 185m)
    for (let i = 0; i < 140; i++) {
      const ang = (i / 140) * Math.PI * 2 + (rng() - 0.5) * 0.1;
      const dist = 82 + rng() * 104;
      // 156m 얼음 도랑(148..164m)은 도약 시야를 위해 비워둠
      if (Math.abs(dist - 156) < 9.5) continue;
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist;
      if (isNearTreasureOrHearth(x, z, 9.0)) continue;
      pinePlacements.push({
        x,
        z,
        scale: 1.05 + rng() * 0.95,
        rotY: rng() * Math.PI * 2,
        tiltX: (rng() - 0.5) * 0.07,
        tiltZ: (rng() - 0.5) * 0.07,
      });
    }

    const { trunkGeom, foliageGeom, snowGeom } = createLayeredPineGeometries(THREE);
    const needleMat = new THREE.MeshStandardMaterial({
      color: 0x2c4a3e,
      roughness: 0.88,
      metalness: 0.0,
    });
    const pineSnowMat = mats.snowCap;

    const pCount = pinePlacements.length;
    this.pineTrunks = new THREE.InstancedMesh(trunkGeom, mats.wood, pCount);
    this.pineFoliage = new THREE.InstancedMesh(foliageGeom, needleMat, pCount);
    this.pineSnow = new THREE.InstancedMesh(snowGeom, pineSnowMat, pCount);

    this.pineTrunks.castShadow = false;
    this.pineTrunks.receiveShadow = true;
    this.pineFoliage.castShadow = true;
    this.pineFoliage.receiveShadow = true;
    this.pineSnow.castShadow = false;
    this.pineSnow.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    for (let i = 0; i < pCount; i++) {
      const p = pinePlacements[i];
      const gy = getGroundElevation(p.x, p.z);
      dummy.position.set(p.x, gy - 0.15, p.z);
      dummy.rotation.set(p.tiltX, p.rotY, p.tiltZ);
      dummy.scale.set(p.scale, p.scale * (0.94 + rng() * 0.22), p.scale);
      dummy.updateMatrix();
      this.pineTrunks.setMatrixAt(i, dummy.matrix);
      this.pineFoliage.setMatrixAt(i, dummy.matrix);
      this.pineSnow.setMatrixAt(i, dummy.matrix);

      // 나무마다 미묘한 침엽수 초록 톤 변주 (회화적 자연미)
      const tint = 0.86 + rng() * 0.28;
      col.setRGB(0.17 * tint, 0.31 * tint, 0.25 * tint);
      this.pineFoliage.setColorAt(i, col);
    }
    this.pineTrunks.instanceMatrix.needsUpdate = true;
    this.pineFoliage.instanceMatrix.needsUpdate = true;
    this.pineSnow.instanceMatrix.needsUpdate = true;
    if (this.pineFoliage.instanceColor) this.pineFoliage.instanceColor.needsUpdate = true;

    scene.add(this.pineTrunks, this.pineFoliage, this.pineSnow);

    // 2) 설원 바위 & 알프스 계곡 절벽 능선 (Top-Snow 셰이더)
    const rockPlacements = [];
    // 근경/중경 설원 바위 군집 (반경 22 ~ 105m)
    for (let i = 0; i < 46; i++) {
      const ang = (i / 46) * Math.PI * 2 + (rng() - 0.5) * 0.16;
      const dist = 24 + rng() * 80;
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist;
      if (Math.abs(x) < 11 && z > -22 && z < 22) continue;
      if (isNearTreasureOrHearth(x, z, 8.5)) continue;
      rockPlacements.push({
        x,
        z,
        sx: 1.8 + rng() * 3.2,
        sy: 1.2 + rng() * 2.6,
        sz: 1.6 + rng() * 3.0,
        rotY: rng() * Math.PI * 2,
      });
    }
    // 원경 알프스 계곡 절벽 능선 링 (반경 142 ~ 196m, 1인칭 시야에서 계곡 프레이밍)
    for (let i = 0; i < 64; i++) {
      const ang = (i / 64) * Math.PI * 2 + (rng() - 0.5) * 0.08;
      // Zone 2/3 개척을 막지 않도록 일정 간격으로 탁 트인 협곡 통로 유지
      if (i % 4 === 0) continue;
      const dist = 166 + rng() * 28;
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist;
      if (isNearTreasureOrHearth(x, z, 14.0)) continue;
      rockPlacements.push({
        x,
        z,
        sx: 9.0 + rng() * 11.0,
        sy: 11.0 + rng() * 19.0,
        sz: 7.5 + rng() * 10.0,
        rotY: ang + (rng() - 0.5) * 0.5,
      });
    }

    const rockGeom = createAlpineRockGeometry(THREE);
    const rockMat = createTopSnowRockMaterial(THREE);
    const rCount = rockPlacements.length;
    this.rocksMesh = new THREE.InstancedMesh(rockGeom, rockMat, rCount);
    this.rocksMesh.castShadow = false;
    this.rocksMesh.receiveShadow = true;
    for (let i = 0; i < rCount; i++) {
      const rk = rockPlacements[i];
      const gy = getGroundElevation(rk.x, rk.z);
      dummy.position.set(rk.x, gy - rk.sy * 0.25, rk.z);
      dummy.rotation.set(0, rk.rotY, 0);
      dummy.scale.set(rk.sx, rk.sy, rk.sz);
      dummy.updateMatrix();
      this.rocksMesh.setMatrixAt(i, dummy.matrix);
    }
    this.rocksMesh.instanceMatrix.needsUpdate = true;
    scene.add(this.rocksMesh);

    // 3) 공기 중에 아주 느리게 흩날리는 은은한 눈가루 파티클 (플레이어 추종 랩핑 박스)
    this.snowCount = 420;
    this.snowSpan = 42;
    this.snowHeight = 18;
    this._snowOffsets = new Float32Array(this.snowCount * 3);
    this._snowPhases = new Float32Array(this.snowCount);
    const snowPositions = new Float32Array(this.snowCount * 3);
    for (let i = 0; i < this.snowCount; i++) {
      this._snowOffsets[i * 3] = (rng() - 0.5) * this.snowSpan;
      this._snowOffsets[i * 3 + 1] = rng() * this.snowHeight;
      this._snowOffsets[i * 3 + 2] = (rng() - 0.5) * this.snowSpan;
      this._snowPhases[i] = rng() * Math.PI * 2;
      snowPositions[i * 3] = this._snowOffsets[i * 3];
      snowPositions[i * 3 + 1] = this._snowOffsets[i * 3 + 1];
      snowPositions[i * 3 + 2] = this._snowOffsets[i * 3 + 2];
    }

    const snowPartGeom = new THREE.BufferGeometry();
    snowPartGeom.setAttribute('position', new THREE.BufferAttribute(snowPositions, 3));
    const snowPartMat = new THREE.PointsMaterial({
      size: 0.16,
      map: createSnowflakeTexture(THREE),
      color: 0xdcebf7,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.ambientSnow = new THREE.Points(snowPartGeom, snowPartMat);
    this.ambientSnow.frustumCulled = false;
    scene.add(this.ambientSnow);
    this.qualityScale = 1.0;
  }

  setQuality(quality = 'high') {
    this.qualityScale = quality === 'low' ? 0.38 : quality === 'medium' ? 0.7 : 1.0;
    this.ambientSnow.geometry.setDrawRange(0, Math.floor(this.snowCount * this.qualityScale));
  }

  update(dt, elapsedSec, playerX, playerY, playerZ) {
    const pos = this.ambientSnow.geometry.attributes.position.array;
    const activeN = Math.floor(this.snowCount * this.qualityScale);
    const half = this.snowSpan * 0.5;
    const maxH = this.snowHeight;

    for (let i = 0; i < activeN; i++) {
      const idx = i * 3;
      const ph = this._snowPhases[i];
      // 아주 느리게 낙하하며 부드럽게 횡으로 흔들림
      this._snowOffsets[idx] += Math.sin(elapsedSec * 0.45 + ph) * 0.28 * dt;
      this._snowOffsets[idx + 1] -= (0.48 + (ph % 0.35)) * dt;
      this._snowOffsets[idx + 2] += Math.cos(elapsedSec * 0.38 + ph * 1.3) * 0.22 * dt;

      if (this._snowOffsets[idx + 1] < -1.5) this._snowOffsets[idx + 1] += maxH;
      // 플레이어 중심 42m 박스 내 랩핑
      let rx = ((this._snowOffsets[idx] - playerX + half) % this.snowSpan + this.snowSpan) % this.snowSpan - half;
      let rz = ((this._snowOffsets[idx + 2] - playerZ + half) % this.snowSpan + this.snowSpan) % this.snowSpan - half;

      pos[idx] = playerX + rx;
      pos[idx + 1] = playerY - 1.5 + this._snowOffsets[idx + 1];
      pos[idx + 2] = playerZ + rz;
    }
    this.ambientSnow.geometry.attributes.position.needsUpdate = true;
  }
}
