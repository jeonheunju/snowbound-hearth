/**
 * SNOWBOUND HEARTH — Restored c2b325c Forest, Cozy Alpine Landmarks, Mountain Gate Canyon & Snowfall
 *
 * [c2b325c 초기 배경 시각 레이어 선택 복원 — 벌목/나무 HP/비버/블리자드 로직 0%]
 * - 다수종 원작 스타일 숲(InstancedMesh 배치):
 *   1) 3단 패싯 눈 덮인 소나무 (pineBark #4b3427, pineNeedles #273c2c + 눈 모자, 수관 하단 Y>=2.75m 시야 개방)
 *   2) 흰 수피 자작나무 (birchBark #dfd9cc + 검은 가로 띠 + birchLeaves #869458 수관 + 눈 모자)
 *   3) 굵은 가지 참나무 (oakBark #38281e + 넓은 oakLeaves #3c4f2d 수관 + 눈 모자)
 * - 원작 6대 설산 랜드마크 (스폰 반경 18m 밖으로 보정 배치해 중앙 눈덩이 활동 공간 100% 개방):
 *   * 따뜻한 불빛 창문의 통나무 산장(Cabin), 장작 창고(Woodshed), 계곡 목교(Timber Bridge),
 *     옛 폐광 입구 & 철길(Old Mine), 산림 관리소(Ranger Outpost), 원경 산문 협곡 & 만년설 빙벽(Mountain Gate)
 * - Top-Snow 알프스 화강암 바위/절벽 능선 + 플레이어 주변 느리게 흩날리는 공기 중 눈가루 파티클
 */

import { PALETTE, WORLD, getGroundElevation } from '../config.js?v=59';
import { getSteampunkMaterials } from '../art/steampunkMaterials.js?v=59';
import { TREASURE_LAYOUT } from './buriedTreasures.js?v=59';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 여러 BufferGeometry를 단일 비인덱스 BufferGeometry로 병합 */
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

/** c2b325c 스타일 매트/패싯 머티리얼 헬퍼 (Bloom 임계값 이하 자연 반사) */
function makeMatteMat(THREE, color, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: opts.roughness ?? 0.9,
    metalness: opts.metalness ?? 0.05,
    flatShading: opts.flatShading ?? true,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1.0,
    side: opts.side ?? THREE.FrontSide,
  });
}

/** c2b325c 원작 3단 패싯 소나무 지오메트리 세트 (수관 하단 Y>=2.65m로 1인칭 시야 확보) */
function createRestoredPineGeometries(THREE) {
  const trunkH = 3.55;
  const trunkGeom = new THREE.CylinderGeometry(0.14, 0.28, trunkH, 7);
  trunkGeom.translate(0, trunkH * 0.5, 0);

  const foliageParts = [];
  const snowParts = [];
  const canopyBaseY = 2.65;

  for (let t = 0; t < 3; t++) {
    const r = 1.38 - t * 0.25;
    const h = 1.62 - t * 0.16;
    const coneY = canopyBaseY + h * 0.5 + t * 0.80;

    const cone = new THREE.ConeGeometry(r, h, 7);
    cone.rotateY(t * 0.42);
    cone.translate(0, coneY, 0);
    foliageParts.push(cone);

    const cap = new THREE.ConeGeometry(r * 0.84, h * 0.44, 7);
    cap.rotateY(t * 0.42);
    cap.translate(0, coneY + h * 0.29, 0);
    snowParts.push(cap);
  }

  return {
    trunkGeom,
    foliageGeom: mergeGeometriesSimple(THREE, foliageParts),
    snowGeom: mergeGeometriesSimple(THREE, snowParts),
  };
}

/** c2b325c 원작 흰 수피 자작나무 지오메트리 세트 (줄무늬 + Dodecahedron 수관 + 눈 모자) */
function createRestoredBirchGeometries(THREE) {
  const trunkH = 4.15;
  const trunkTopR = 0.12;
  const trunkBotR = 0.21;
  const trunkGeom = new THREE.CylinderGeometry(trunkTopR, trunkBotR, trunkH, 7);
  trunkGeom.translate(0, trunkH * 0.5, 0);

  const markParts = [];
  for (let b = 0; b < 6; b++) {
    const tFrac = 0.12 + b * 0.12;
    const markY = trunkH * tFrac;
    const markR = trunkBotR + (trunkTopR - trunkBotR) * tFrac;
    const mark = new THREE.CylinderGeometry(markR * 1.06, markR * 1.06, 0.072, 7);
    mark.rotateZ((b % 2 === 0 ? 1 : -1) * 0.05);
    mark.translate(0, markY, 0);
    markParts.push(mark);
  }

  const canopyBaseY = 3.05;
  const clusters = [
    [0, canopyBaseY + 0.95, 0, 0.92],
    [-0.48, canopyBaseY + 0.55, 0.25, 0.70],
    [0.46, canopyBaseY + 0.62, -0.22, 0.68],
    [0.18, canopyBaseY + 0.58, 0.45, 0.64],
    [-0.16, canopyBaseY + 1.40, -0.1, 0.64],
  ];

  const leafParts = [];
  const snowParts = [];
  for (const [cx, cy, cz, cr] of clusters) {
    const crown = new THREE.DodecahedronGeometry(cr, 0);
    crown.scale(1.05, 0.82, 1.05);
    crown.translate(cx, cy, cz);
    leafParts.push(crown);

    const cap = new THREE.DodecahedronGeometry(cr * 0.70, 0);
    cap.scale(1.02, 0.40, 1.02);
    cap.translate(cx, cy + cr * 0.42, cz);
    snowParts.push(cap);
  }

  return {
    trunkGeom,
    markGeom: mergeGeometriesSimple(THREE, markParts),
    foliageGeom: mergeGeometriesSimple(THREE, leafParts),
    snowGeom: mergeGeometriesSimple(THREE, snowParts),
  };
}

/** c2b325c 원작 참나무 지오메트리 세트 (굵은 기둥 + 3갈래 가지 + 넓은 수관 + 눈 모자) */
function createRestoredOakGeometries(THREE) {
  const trunkH = 3.55;
  const trunkParts = [];
  const mainTrunk = new THREE.CylinderGeometry(0.18, 0.30, trunkH, 7);
  mainTrunk.translate(0, trunkH * 0.5, 0);
  trunkParts.push(mainTrunk);

  const canopyBaseY = 2.95;
  for (let br = 0; br < 3; br++) {
    const ang = (br / 3) * Math.PI * 2 + 0.35;
    const limb = new THREE.CylinderGeometry(0.085, 0.14, 1.25, 6);
    limb.rotateZ(-Math.cos(ang) * 0.62);
    limb.rotateX(Math.sin(ang) * 0.62);
    limb.translate(Math.cos(ang) * 0.44, canopyBaseY - 0.12, Math.sin(ang) * 0.44);
    trunkParts.push(limb);
  }

  const clusters = [
    [0, canopyBaseY + 0.88, 0, 1.08],
    [-0.78, canopyBaseY + 0.58, 0.28, 0.86],
    [0.82, canopyBaseY + 0.60, -0.25, 0.84],
    [0.24, canopyBaseY + 0.55, 0.78, 0.82],
    [-0.22, canopyBaseY + 0.56, -0.76, 0.82],
    [0.05, canopyBaseY + 1.40, 0.04, 0.80],
  ];

  const leafParts = [];
  const snowParts = [];
  for (const [cx, cy, cz, cr] of clusters) {
    const crown = new THREE.DodecahedronGeometry(cr, 0);
    crown.scale(1.15, 0.76, 1.15);
    crown.translate(cx, cy, cz);
    leafParts.push(crown);

    const cap = new THREE.DodecahedronGeometry(cr * 0.74, 0);
    cap.scale(1.08, 0.36, 1.08);
    cap.translate(cx, cy + cr * 0.38, cz);
    snowParts.push(cap);
  }

  return {
    trunkGeom: mergeGeometriesSimple(THREE, trunkParts),
    foliageGeom: mergeGeometriesSimple(THREE, leafParts),
    snowGeom: mergeGeometriesSimple(THREE, snowParts),
  };
}

/** 각지고 묵직한 알프스 설원 바위/절벽 능선 지오메트리 */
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
    const widthBias = y < 0 ? 1.18 : 0.88;
    const flatTop = y > 0.55 ? 0.55 + (y - 0.55) * 0.45 : y;
    pos.setXYZ(i, x * fac * widthBias, (flatTop + 0.65) * 0.88, z * fac * widthBias);
  }
  geom.computeVertexNormals();
  return geom;
}

/** 월드 노멀 Y 기반 상단 적설(Top-Snow) 알프스 화강암 바위 머티리얼 */
function createTopSnowRockMaterial(THREE) {
  const mats = getSteampunkMaterials(THREE);
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: mats.textures.stoneTex.map,
    bumpMap: mats.textures.stoneTex.bumpMap,
    bumpScale: 0.05,
    roughness: 0.90,
    metalness: 0.04,
    flatShading: true,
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
        vec3 rockTint = mix(vec3(0.17, 0.19, 0.22), vec3(0.30, 0.32, 0.35), rn);
        vec3 rockBase = diffuseColor.rgb * rockTint * 1.38;
        float snowMask = smoothstep(0.46, 0.72, vRockWorldNorm.y + (rn - 0.5) * 0.24);
        vec3 snowTop = mix(vec3(0.42, 0.50, 0.60), vec3(0.64, 0.70, 0.78), rn);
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
  g.addColorStop(0.0, 'rgba(244, 250, 255, 0.90)');
  g.addColorStop(0.45, 'rgba(220, 236, 250, 0.48)');
  g.addColorStop(1.0, 'rgba(205, 226, 245, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const LANDMARK_EXCLUSIONS = [
  { pos: WORLD.cabinPos, r: 6.2 },
  { pos: WORLD.woodshedPos, r: 4.5 },
  { pos: WORLD.bridgePos, r: 5.5 },
  { pos: WORLD.minePos, r: 6.5 },
  { pos: WORLD.outpostPos, r: 5.5 },
  { pos: WORLD.gatePos, r: 12.0 },
];

/** 중앙 18m 활동 공간(r < 19.5m) + 18개 매립 보물 + 6개 랜드마크 충돌 회피 */
function isBlockedScenerySpot(x, z, minTreasureDist = 8.0) {
  if (Math.hypot(x, z) < 19.5) return true;
  // 북쪽 산문 협곡 & 목교 시야 중심선 통로(x = -6..+6, z = -54..+12)는 탁 트이게 보존
  if (Math.abs(x) < 6.5 && z < 12 && z > -56) return true;
  for (const lm of LANDMARK_EXCLUSIONS) {
    if (Math.hypot(x - lm.pos.x, z - lm.pos.z) < lm.r) return true;
  }
  for (const t of TREASURE_LAYOUT) {
    if (Math.hypot(x - t.x, z - t.z) < minTreasureDist) return true;
  }
  return false;
}

/**
 * c2b325c 초기 설산 6대 랜드마크 생성 (시각 배경 전용, 벌목/상호작용 로직 없음)
 */
function buildRestoredLandmarks(THREE, scene, roofSnowMat) {
  const group = new THREE.Group();
  const wallMat = makeMatteMat(THREE, 0x463224, { roughness: 0.93 });
  const stoneChimneyMat = makeMatteMat(THREE, PALETTE.graniteStone, { roughness: 0.92 });
  const warmWindowMat = makeMatteMat(THREE, 0xffbe55, {
    emissive: 0xff9422,
    emissiveIntensity: 1.9,
    roughness: 0.35,
  });
  const timberMat = makeMatteMat(THREE, 0x523926, { roughness: 0.92 });
  const darkRoofMat = makeMatteMat(THREE, 0x3a2c22, { roughness: 0.92 });
  const railIronMat = makeMatteMat(THREE, 0x56616c, { roughness: 0.82, metalness: 0.18 });

  // 1) 따뜻한 창문 불빛의 통나무 산장 (Log Cabin — 중앙 화로를 향해 배치)
  const cabin = new THREE.Group();
  cabin.position.set(WORLD.cabinPos.x, getGroundElevation(WORLD.cabinPos.x, WORLD.cabinPos.z), WORLD.cabinPos.z);
  cabin.rotation.y = Math.atan2(-WORLD.cabinPos.x, -WORLD.cabinPos.z);

  const body = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.7, 3.6), wallMat);
  body.position.y = 1.35;
  body.castShadow = true;
  body.receiveShadow = true;
  cabin.add(body);

  const roof = new THREE.Mesh(new THREE.ConeGeometry(3.4, 1.9, 4), roofSnowMat);
  roof.position.y = 3.6;
  roof.rotation.y = Math.PI * 0.25;
  roof.castShadow = true;
  cabin.add(roof);

  const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.65, 2.9, 0.65), stoneChimneyMat);
  chimney.position.set(1.2, 3.2, -0.7);
  chimney.castShadow = true;
  cabin.add(chimney);

  const win = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.82), warmWindowMat);
  win.position.set(0.7, 1.5, 1.82);
  cabin.add(win);
  const win2 = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.72), warmWindowMat);
  win2.position.set(-0.85, 1.48, 1.82);
  cabin.add(win2);
  group.add(cabin);

  // 2) 장작 창고 (Woodshed — 산장 옆 아늑한 보조 구조물)
  const woodshed = new THREE.Group();
  woodshed.position.set(WORLD.woodshedPos.x, getGroundElevation(WORLD.woodshedPos.x, WORLD.woodshedPos.z), WORLD.woodshedPos.z);
  woodshed.rotation.y = 0.85;
  for (const [px, pz] of [[-1.1, -0.8], [1.1, -0.8], [-1.1, 0.8], [1.1, 0.8]]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.9, 0.16), timberMat);
    post.position.set(px, 0.95, pz);
    post.castShadow = true;
    woodshed.add(post);
  }
  const shedRoof = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.16, 2.1), darkRoofMat);
  shedRoof.position.set(0, 1.95, 0);
  shedRoof.rotation.x = 0.16;
  shedRoof.castShadow = true;
  const shedSnow = new THREE.Mesh(new THREE.BoxGeometry(2.74, 0.12, 2.14), roofSnowMat);
  shedSnow.position.set(0, 2.08, 0);
  shedSnow.rotation.x = 0.16;
  woodshed.add(shedRoof, shedSnow);
  group.add(woodshed);

  // 3) 계곡 목교 (Timber Bridge — 북쪽 협곡 길목)
  const bridge = new THREE.Group();
  bridge.position.set(WORLD.bridgePos.x, getGroundElevation(WORLD.bridgePos.x, WORLD.bridgePos.z), WORLD.bridgePos.z);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.18, 4.6), timberMat);
  deck.position.y = 0.12;
  deck.receiveShadow = true;
  bridge.add(deck);
  for (const sx of [-1.95, 1.95]) {
    for (const sz of [-1.8, 0, 1.8]) {
      const bp = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.05, 0.16), timberMat);
      bp.position.set(sx, 0.56, sz);
      bp.castShadow = true;
      bridge.add(bp);
    }
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 4.0), timberMat);
    rail.position.set(sx, 0.98, 0);
    bridge.add(rail);
  }
  group.add(bridge);

  // 4) 옛 폐광 입구 & 철길 (Old Mine Portal & Rails)
  const mine = new THREE.Group();
  mine.position.set(WORLD.minePos.x, getGroundElevation(WORLD.minePos.x, WORLD.minePos.z), WORLD.minePos.z);
  mine.rotation.y = 0.55;
  const rockArchMat = makeMatteMat(THREE, 0x4b5159, { roughness: 0.93 });
  const caveVoidMat = makeMatteMat(THREE, 0x16191e, { roughness: 0.98 });
  const rockLeft = new THREE.Mesh(new THREE.DodecahedronGeometry(1.6, 0), rockArchMat);
  rockLeft.position.set(-1.5, 1.2, 0);
  const rockRight = new THREE.Mesh(new THREE.DodecahedronGeometry(1.6, 0), rockArchMat);
  rockRight.position.set(1.5, 1.2, 0);
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.1, 1.8), rockArchMat);
  lintel.position.set(0, 2.55, 0);
  const portalVoid = new THREE.Mesh(new THREE.BoxGeometry(2.1, 2.1, 1.2), caveVoidMat);
  portalVoid.position.set(0, 1.05, -0.2);
  mine.add(rockLeft, rockRight, lintel, portalVoid);
  for (const rx of [-0.45, 0.45]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 4.8), railIronMat);
    rail.position.set(rx, 0.06, 2.2);
    mine.add(rail);
  }
  group.add(mine);

  // 5) 산림 관리소 (Ranger Outpost)
  const outpost = new THREE.Group();
  outpost.position.set(WORLD.outpostPos.x, getGroundElevation(WORLD.outpostPos.x, WORLD.outpostPos.z), WORLD.outpostPos.z);
  outpost.rotation.y = -0.58;
  const opBody = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.1, 2.8), wallMat);
  opBody.position.y = 1.05;
  opBody.castShadow = true;
  const opRoof = new THREE.Mesh(new THREE.ConeGeometry(2.6, 1.4, 4), roofSnowMat);
  opRoof.position.y = 2.75;
  opRoof.rotation.y = Math.PI * 0.25;
  const opWin = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.62), warmWindowMat);
  opWin.position.set(0, 1.18, 1.42);
  outpost.add(opBody, opRoof, opWin);
  group.add(outpost);

  // 6) 원경 산문 협곡 & 만년설 빙벽 (Mountain Gate Canyon — 북쪽 지평선 상징 비스타)
  const gateGroup = new THREE.Group();
  gateGroup.position.set(WORLD.gatePos.x, getGroundElevation(WORLD.gatePos.x, WORLD.gatePos.z), WORLD.gatePos.z);
  const pillarMat = makeMatteMat(THREE, 0x505a66, { roughness: 0.92 });
  const gateIceWallMat = makeMatteMat(THREE, 0x8fb5d4, {
    roughness: 0.58,
    metalness: 0.12,
    transparent: true,
    opacity: 0.88,
  });

  const leftPillar = new THREE.Mesh(new THREE.BoxGeometry(5.2, 15.5, 5.2), pillarMat);
  leftPillar.position.set(-7.2, 6.8, 0);
  const rightPillar = new THREE.Mesh(new THREE.BoxGeometry(5.2, 15.5, 5.2), pillarMat);
  rightPillar.position.set(7.2, 6.8, 0);
  const arch = new THREE.Mesh(new THREE.BoxGeometry(20.0, 2.8, 5.4), pillarMat);
  arch.position.set(0, 14.5, 0);
  const archSnow = new THREE.Mesh(new THREE.BoxGeometry(20.2, 0.55, 5.5), roofSnowMat);
  archSnow.position.set(0, 16.1, 0);
  const gateIceWall = new THREE.Mesh(new THREE.BoxGeometry(9.6, 12.4, 3.0), gateIceWallMat);
  gateIceWall.position.set(0, 6.0, 0.2);

  // 기둥 양옆 자연스러운 설산 암벽 접지 바위(평지 위 박스 절단감 제거)
  for (const side of [-1, 1]) {
    const flankRock = new THREE.Mesh(new THREE.DodecahedronGeometry(4.4, 0), pillarMat);
    flankRock.position.set(side * 11.4, 2.6, 0.4);
    flankRock.scale.set(1.25, 0.95, 1.05);
    const flankSnow = new THREE.Mesh(new THREE.DodecahedronGeometry(3.2, 0), roofSnowMat);
    flankSnow.position.set(side * 11.4, 5.2, 0.5);
    flankSnow.scale.set(1.15, 0.42, 0.95);
    gateGroup.add(flankRock, flankSnow);
  }

  gateGroup.add(leftPillar, rightPillar, arch, archSnow, gateIceWall);
  group.add(gateGroup);

  scene.add(group);
  return group;
}

/**
 * 복원된 c2b325c 초기 설산 환경 뷰:
 * - 다수종 숲(소나무 + 자작나무 + 참나무, InstancedMesh 배치, 중앙 18m 완전 개방)
 * - 6대 설산 랜드마크(산장·창고·목교·폐광·산림 관리소·원경 산문 협곡)
 * - Top-Snow 알프스 바위 & 계곡 절벽 능선
 * - 은은하게 흩날리는 공기 중 눈가루 파티클
 */
export class ValleyEnvironmentView {
  constructor(THREE, scene) {
    this.THREE = THREE;
    this.scene = scene;
    const rng = mulberry32(202612);

    // HDR Bloom 임계값(1.15) 하에서 설원과 자연스럽게 어우러지는 밝은 적설 재질
    const snowCapMat = makeMatteMat(THREE, 0xdce8f4, { roughness: 0.88, metalness: 0.02 });

    // 1) c2b325c 6대 설산 랜드마크 복원 (중앙 18m 외곽 배치)
    this.landmarks = buildRestoredLandmarks(THREE, scene, snowCapMat);

    // 2) c2b325c 다수종 숲 배치 (소나무 68% + 자작나무 18% + 참나무 14%, 중앙 18m 완전 개방)
    const pineSpots = [];
    const birchSpots = [];
    const oakSpots = [];

    const pushTree = (x, z, scale) => {
      const spRoll = rng();
      const spot = {
        x,
        z,
        scale,
        rotY: rng() * Math.PI * 2,
        tiltX: (rng() - 0.5) * 0.055,
        tiltZ: (rng() - 0.5) * 0.055,
      };
      if (spRoll < 0.68) pineSpots.push(spot);
      else if (spRoll < 0.86) birchSpots.push(spot);
      else oakSpots.push(spot);
    };

    // 앞마당 분지 외곽 숲띠 (반경 20.5 ~ 78m — 중앙 18m는 완벽하게 열려 있음)
    for (let i = 0; i < 126; i++) {
      const ang = (i / 126) * Math.PI * 2 + (rng() - 0.5) * 0.14;
      const dist = 20.5 + rng() * 57;
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist;
      if (isBlockedScenerySpot(x, z, 8.0)) continue;
      pushTree(x, z, 0.88 + rng() * 0.62);
    }

    // Zone 2 소나무 협곡 능선 & 빙하 경사로 양옆 (반경 82 ~ 186m)
    for (let i = 0; i < 145; i++) {
      const ang = (i / 145) * Math.PI * 2 + (rng() - 0.5) * 0.1;
      const dist = 82 + rng() * 104;
      if (Math.abs(dist - 156) < 9.5) continue; // 얼음 도랑 도약 시야 보존
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist;
      if (isBlockedScenerySpot(x, z, 9.0)) continue;
      pushTree(x, z, 1.05 + rng() * 0.85);
    }

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    // 2-A) 원작 3단 패싯 소나무 InstancedMesh
    const pineGeoms = createRestoredPineGeometries(THREE);
    const pineBarkMat = makeMatteMat(THREE, PALETTE.pineBark, { roughness: 0.94 });
    const pineNeedleMat = makeMatteMat(THREE, 0xffffff, { roughness: 0.90 });
    this.pineTrunks = new THREE.InstancedMesh(pineGeoms.trunkGeom, pineBarkMat, pineSpots.length);
    this.pineFoliage = new THREE.InstancedMesh(pineGeoms.foliageGeom, pineNeedleMat, pineSpots.length);
    this.pineSnow = new THREE.InstancedMesh(pineGeoms.snowGeom, snowCapMat, pineSpots.length);
    this.pineTrunks.receiveShadow = true;
    this.pineFoliage.castShadow = true;
    this.pineFoliage.receiveShadow = true;
    this.pineSnow.receiveShadow = true;

    const basePine = new THREE.Color(PALETTE.pineNeedles);
    for (let i = 0; i < pineSpots.length; i++) {
      const p = pineSpots[i];
      const gy = getGroundElevation(p.x, p.z);
      dummy.position.set(p.x, gy - 0.12, p.z);
      dummy.rotation.set(p.tiltX, p.rotY, p.tiltZ);
      dummy.scale.set(p.scale, p.scale * (0.94 + rng() * 0.2), p.scale);
      dummy.updateMatrix();
      this.pineTrunks.setMatrixAt(i, dummy.matrix);
      this.pineFoliage.setMatrixAt(i, dummy.matrix);
      this.pineSnow.setMatrixAt(i, dummy.matrix);

      const tint = 0.88 + rng() * 0.26;
      col.copy(basePine).multiplyScalar(tint);
      this.pineFoliage.setColorAt(i, col);
    }
    this.pineTrunks.instanceMatrix.needsUpdate = true;
    this.pineFoliage.instanceMatrix.needsUpdate = true;
    this.pineSnow.instanceMatrix.needsUpdate = true;
    if (this.pineFoliage.instanceColor) this.pineFoliage.instanceColor.needsUpdate = true;
    scene.add(this.pineTrunks, this.pineFoliage, this.pineSnow);

    // 2-B) 원작 흰 수피 자작나무 InstancedMesh
    if (birchSpots.length > 0) {
      const birchGeoms = createRestoredBirchGeometries(THREE);
      const birchBarkMat = makeMatteMat(THREE, 0xbab3a6, { roughness: 0.90 });
      const birchMarkMat = makeMatteMat(THREE, PALETTE.birchMarking, { roughness: 0.95 });
      const birchLeafMat = makeMatteMat(THREE, PALETTE.birchLeaves, { roughness: 0.90 });
      this.birchTrunks = new THREE.InstancedMesh(birchGeoms.trunkGeom, birchBarkMat, birchSpots.length);
      this.birchMarks = new THREE.InstancedMesh(birchGeoms.markGeom, birchMarkMat, birchSpots.length);
      this.birchFoliage = new THREE.InstancedMesh(birchGeoms.foliageGeom, birchLeafMat, birchSpots.length);
      this.birchSnow = new THREE.InstancedMesh(birchGeoms.snowGeom, snowCapMat, birchSpots.length);
      this.birchFoliage.castShadow = true;
      this.birchFoliage.receiveShadow = true;

      for (let i = 0; i < birchSpots.length; i++) {
        const p = birchSpots[i];
        const gy = getGroundElevation(p.x, p.z);
        dummy.position.set(p.x, gy - 0.1, p.z);
        dummy.rotation.set(p.tiltX, p.rotY, p.tiltZ);
        dummy.scale.setScalar(p.scale);
        dummy.updateMatrix();
        this.birchTrunks.setMatrixAt(i, dummy.matrix);
        this.birchMarks.setMatrixAt(i, dummy.matrix);
        this.birchFoliage.setMatrixAt(i, dummy.matrix);
        this.birchSnow.setMatrixAt(i, dummy.matrix);
      }
      this.birchTrunks.instanceMatrix.needsUpdate = true;
      this.birchMarks.instanceMatrix.needsUpdate = true;
      this.birchFoliage.instanceMatrix.needsUpdate = true;
      this.birchSnow.instanceMatrix.needsUpdate = true;
      scene.add(this.birchTrunks, this.birchMarks, this.birchFoliage, this.birchSnow);
    }

    // 2-C) 원작 참나무 InstancedMesh
    if (oakSpots.length > 0) {
      const oakGeoms = createRestoredOakGeometries(THREE);
      const oakBarkMat = makeMatteMat(THREE, PALETTE.oakBark, { roughness: 0.94 });
      const oakLeafMat = makeMatteMat(THREE, PALETTE.oakLeaves, { roughness: 0.90 });
      this.oakTrunks = new THREE.InstancedMesh(oakGeoms.trunkGeom, oakBarkMat, oakSpots.length);
      this.oakFoliage = new THREE.InstancedMesh(oakGeoms.foliageGeom, oakLeafMat, oakSpots.length);
      this.oakSnow = new THREE.InstancedMesh(oakGeoms.snowGeom, snowCapMat, oakSpots.length);
      this.oakFoliage.castShadow = true;
      this.oakFoliage.receiveShadow = true;

      for (let i = 0; i < oakSpots.length; i++) {
        const p = oakSpots[i];
        const gy = getGroundElevation(p.x, p.z);
        dummy.position.set(p.x, gy - 0.12, p.z);
        dummy.rotation.set(p.tiltX, p.rotY, p.tiltZ);
        dummy.scale.setScalar(p.scale);
        dummy.updateMatrix();
        this.oakTrunks.setMatrixAt(i, dummy.matrix);
        this.oakFoliage.setMatrixAt(i, dummy.matrix);
        this.oakSnow.setMatrixAt(i, dummy.matrix);
      }
      this.oakTrunks.instanceMatrix.needsUpdate = true;
      this.oakFoliage.instanceMatrix.needsUpdate = true;
      this.oakSnow.instanceMatrix.needsUpdate = true;
      scene.add(this.oakTrunks, this.oakFoliage, this.oakSnow);
    }

    // 3) 알프스 설원 바위 & 계곡 절벽 능선 (Top-Snow 셰이더, 중앙 18m 완전 개방)
    const rockPlacements = [];
    for (let i = 0; i < 48; i++) {
      const ang = (i / 48) * Math.PI * 2 + (rng() - 0.5) * 0.16;
      const dist = 23 + rng() * 82;
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist;
      if (isBlockedScenerySpot(x, z, 8.5)) continue;
      rockPlacements.push({
        x,
        z,
        sx: 1.7 + rng() * 3.0,
        sy: 1.2 + rng() * 2.4,
        sz: 1.6 + rng() * 2.8,
        rotY: rng() * Math.PI * 2,
      });
    }
    // 원경 알프스 계곡 절벽 능선 링 (반경 155 ~ 196m)
    for (let i = 0; i < 64; i++) {
      const ang = (i / 64) * Math.PI * 2 + (rng() - 0.5) * 0.08;
      if (i % 4 === 0) continue;
      const dist = 162 + rng() * 30;
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist;
      if (isBlockedScenerySpot(x, z, 14.0)) continue;
      rockPlacements.push({
        x,
        z,
        sx: 9.0 + rng() * 11.0,
        sy: 11.5 + rng() * 19.5,
        sz: 7.5 + rng() * 10.0,
        rotY: ang + (rng() - 0.5) * 0.5,
      });
    }

    const rockGeom = createAlpineRockGeometry(THREE);
    const rockMat = createTopSnowRockMaterial(THREE);
    this.rocksMesh = new THREE.InstancedMesh(rockGeom, rockMat, rockPlacements.length);
    this.rocksMesh.castShadow = false;
    this.rocksMesh.receiveShadow = true;
    for (let i = 0; i < rockPlacements.length; i++) {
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

    // 4) 공기 중에 아주 느리게 흩날리는 은은한 눈가루 파티클 (1드로우콜 Points)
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
      opacity: 0.66,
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
      this._snowOffsets[idx] += Math.sin(elapsedSec * 0.45 + ph) * 0.28 * dt;
      this._snowOffsets[idx + 1] -= (0.48 + (ph % 0.35)) * dt;
      this._snowOffsets[idx + 2] += Math.cos(elapsedSec * 0.38 + ph * 1.3) * 0.22 * dt;

      if (this._snowOffsets[idx + 1] < -1.5) this._snowOffsets[idx + 1] += maxH;
      const rx = ((this._snowOffsets[idx] - playerX + half) % this.snowSpan + this.snowSpan) % this.snowSpan - half;
      const rz = ((this._snowOffsets[idx + 2] - playerZ + half) % this.snowSpan + this.snowSpan) % this.snowSpan - half;

      pos[idx] = playerX + rx;
      pos[idx + 1] = playerY - 1.5 + this._snowOffsets[idx + 1];
      pos[idx + 2] = playerZ + rz;
    }
    this.ambientSnow.geometry.attributes.position.needsUpdate = true;
  }
}
