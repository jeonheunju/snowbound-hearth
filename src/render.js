/**
 * SNOWBOUND HEARTH — Three.js WebGL2 Matte Low-Poly Renderer
 * Reference: docs/03_ART_VISUAL_AND_AUDIO_SPEC.md, docs/04_ARCHITECTURE_AND_QA_SPEC.md
 */

import * as THREE from 'three';
import { PALETTE, WORLD, getGroundElevation } from './config.js?v=2';
import {
  getSplitPieces,
  getCritAngleWindowRad,
  isCriticalSplit,
  getHearthStageSpec,
  getTotalHeatRadius,
  getMagnetRadius,
} from './data/balance.js?v=2';

/**
 * 부채꼴 기둥(Wedge Segment) BufferGeometry 생성
 * 외곽 껍질과 밝은 절단 속살을 버텍스 컬러로 구분해 단일 매트 재질로 렌더링
 */
function createWedgeGeometry(pieceCount, radius = 0.44, height = 0.56) {
  const thetaLength = (Math.PI * 2) / pieceCount;
  const arcSegs = Math.max(2, Math.round(12 / pieceCount));
  const positions = [];
  const colors = [];

  const barkCol = new THREE.Color(PALETTE.pineBark);
  const innerCol = new THREE.Color(PALETTE.woodInner);
  const topCol = new THREE.Color(0xe2b67d);

  const halfH = height * 0.5;
  // 무게중심을 부채꼴 안쪽으로 살짝 이동해 회전이 자연스럽게 보이도록 보정
  const cx = Math.cos(thetaLength * 0.5) * radius * 0.38;
  const cz = Math.sin(thetaLength * 0.5) * radius * 0.38;

  const pushTri = (ax, ay, az, bx, by, bz, dx, dy, dz, col) => {
    positions.push(ax - cx, ay, az - cz, bx - cx, by, bz - cz, dx - cx, dy, dz - cz);
    for (let i = 0; i < 3; i++) {
      colors.push(col.r, col.g, col.b);
    }
  };

  for (let i = 0; i < arcSegs; i++) {
    const a0 = (thetaLength * i) / arcSegs;
    const a1 = (thetaLength * (i + 1)) / arcSegs;
    const x0 = Math.cos(a0) * radius;
    const z0 = Math.sin(a0) * radius;
    const x1 = Math.cos(a1) * radius;
    const z1 = Math.sin(a1) * radius;

    // Top cap (CCW looking from +Y)
    pushTri(0, halfH, 0, x1, halfH, z1, x0, halfH, z0, topCol);
    // Bottom cap
    pushTri(0, -halfH, 0, x0, -halfH, z0, x1, -halfH, z1, innerCol);
    // Outer curved bark quad
    pushTri(x0, -halfH, z0, x0, halfH, z0, x1, halfH, z1, barkCol);
    pushTri(x0, -halfH, z0, x1, halfH, z1, x1, -halfH, z1, barkCol);
  }

  // Side split face 1 (angle = 0)
  const sx0 = radius;
  const sz0 = 0;
  pushTri(0, -halfH, 0, 0, halfH, 0, sx0, halfH, sz0, innerCol);
  pushTri(0, -halfH, 0, sx0, halfH, sz0, sx0, -halfH, sz0, innerCol);

  // Side split face 2 (angle = thetaLength)
  const sx1 = Math.cos(thetaLength) * radius;
  const sz1 = Math.sin(thetaLength) * radius;
  pushTri(0, -halfH, 0, sx1, halfH, sz1, 0, halfH, 0, innerCol);
  pushTri(0, -halfH, 0, sx1, -halfH, sz1, sx1, halfH, sz1, innerCol);

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geom.computeVertexNormals();
  return geom;
}

export class GameRenderer {
  constructor(canvas, game) {
    this.canvas = canvas;
    this.game = game;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(PALETTE.fogColor, PALETTE.fogDensity);

    this.camera = new THREE.PerspectiveCamera(
      WORLD.camera.fov,
      window.innerWidth / window.innerHeight,
      WORLD.camera.near,
      WORLD.camera.far
    );
    this.baseCamPos = new THREE.Vector3(WORLD.camera.pos.x, WORLD.camera.pos.y, WORLD.camera.pos.z);
    this.baseLookAt = new THREE.Vector3(WORLD.camera.lookAt.x, WORLD.camera.lookAt.y, WORLD.camera.lookAt.z);
    this.camera.position.copy(this.baseCamPos);
    this.camera.lookAt(this.baseLookAt);

    this.shakeTimer = 0;
    this.shakeIntensity = 0;
    this.normalAccumSec = 0;
    this.steamAccumSec = 0;
    this.emberAccumSec = 0;

    // Raycasting helpers
    this.raycaster = new THREE.Raycaster();
    this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.15);
    this.logTopPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.16);
    this.pointerWorld = new THREE.Vector3(WORLD.blockPos.x, 0.15, WORLD.blockPos.z);

    this._initSkyAndLights();
    this._initTerrainAndSnowMesh();
    this._initEnvironmentScenery();
    this._initHearthStages();
    this._initChoppingStation();
    this._initYardPropMeshes();
    this._initWoodPiecePool();
    this._initParticlePool();
    this._initFeedbackRings();

    // 최초 1회 SnowGrid 버텍스 동기화
    this.syncSnowMesh(true);
  }

  _matteMat(color, opts = {}) {
    return new THREE.MeshStandardMaterial({
      color,
      roughness: opts.roughness ?? 0.9,
      metalness: opts.metalness ?? 0.06,
      flatShading: opts.flatShading ?? true,
      vertexColors: opts.vertexColors ?? false,
      emissive: opts.emissive ?? 0x000000,
      emissiveIntensity: opts.emissiveIntensity ?? 0,
      transparent: opts.transparent ?? false,
      opacity: opts.opacity ?? 1.0,
      side: opts.side ?? THREE.FrontSide,
    });
  }

  _initSkyAndLights() {
    // Gradient Sky Dome (#C8B8A6 horizon -> #52657A zenith)
    const skyGeom = new THREE.SphereGeometry(135, 24, 16);
    const pos = skyGeom.attributes.position;
    const skyColors = new Float32Array(pos.count * 3);
    const horizonCol = new THREE.Color(PALETTE.skyHorizon);
    const zenithCol = new THREE.Color(PALETTE.skyZenith);
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const yRatio = Math.max(0, Math.min(1, (pos.getY(i) + 8) / 78));
      tmp.copy(horizonCol).lerp(zenithCol, Math.pow(yRatio, 0.72));
      skyColors[i * 3] = tmp.r;
      skyColors[i * 3 + 1] = tmp.g;
      skyColors[i * 3 + 2] = tmp.b;
    }
    skyGeom.setAttribute('color', new THREE.BufferAttribute(skyColors, 3));
    const skyMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      fog: false,
    });
    this.scene.add(new THREE.Mesh(skyGeom, skyMat));

    // Auxiliary Hemisphere Light
    const hemi = new THREE.HemisphereLight(PALETTE.hemiSky, PALETTE.hemiGround, 0.68);
    this.scene.add(hemi);

    // Main Winter Sun Directional Light
    this.sunLight = new THREE.DirectionalLight(PALETTE.sunColor, 1.4);
    this.sunLight.position.set(16, 21, 14);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 75;
    const d = 22;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0006;
    this.scene.add(this.sunLight);

    // Dynamic Warm Hearth PointLight
    this.hearthLight = new THREE.PointLight(PALETTE.hearthPointLight, 3.6, 16, 1.5);
    this.hearthLight.position.set(WORLD.hearthPos.x, 1.35, WORLD.hearthPos.z);
    this.hearthLight.castShadow = true;
    this.hearthLight.shadow.bias = -0.001;
    this.scene.add(this.hearthLight);
  }

  _initTerrainAndSnowMesh() {
    const segs = WORLD.gridSegments;
    const size = WORLD.fieldSize;

    // 1. 해빙 후 드러나는 어두운 산장 흙바닥 메시 (#2B211A ~ #3E2F23)
    const soilGeom = new THREE.PlaneGeometry(size, size, segs, segs);
    soilGeom.rotateX(-Math.PI * 0.5);
    const sPos = soilGeom.attributes.position;
    const sColors = new Float32Array(sPos.count * 3);
    const darkSoil = new THREE.Color(PALETTE.thawedSoilDark);
    const midSoil = new THREE.Color(PALETTE.thawedSoilMid);
    const cTmp = new THREE.Color();

    for (let i = 0; i < sPos.count; i++) {
      const x = sPos.getX(i);
      const z = sPos.getZ(i);
      const gy = getGroundElevation(x, z);
      sPos.setY(i, gy);

      const n = 0.5 + 0.5 * Math.sin(x * 0.9 + z * 0.7) * Math.cos(x * 0.4 - z * 0.8);
      cTmp.copy(darkSoil).lerp(midSoil, n);
      sColors[i * 3] = cTmp.r;
      sColors[i * 3 + 1] = cTmp.g;
      sColors[i * 3 + 2] = cTmp.b;
    }
    soilGeom.setAttribute('color', new THREE.BufferAttribute(sColors, 3));
    soilGeom.computeVertexNormals();

    const soilMesh = new THREE.Mesh(
      soilGeom,
      this._matteMat(0xffffff, { roughness: 0.95, metalness: 0.04, vertexColors: true })
    );
    soilMesh.receiveShadow = true;
    this.scene.add(soilMesh);

    // 2. 실시간 96x96 SnowGrid 높이맵 메시
    this.snowGeom = new THREE.PlaneGeometry(size, size, segs, segs);
    this.snowGeom.rotateX(-Math.PI * 0.5);
    const snowCount = this.snowGeom.attributes.position.count;
    this.snowGroundBaseY = new Float32Array(snowCount);

    for (let i = 0; i < snowCount; i++) {
      const x = this.snowGeom.attributes.position.getX(i);
      const z = this.snowGeom.attributes.position.getZ(i);
      this.snowGroundBaseY[i] = getGroundElevation(x, z);
    }

    const snowColors = new Float32Array(snowCount * 3);
    this.snowGeom.setAttribute('color', new THREE.BufferAttribute(snowColors, 3));

    const snowMat = this._matteMat(0xffffff, {
      roughness: 0.88,
      metalness: 0.05,
      vertexColors: true,
    });
    this.snowMesh = new THREE.Mesh(this.snowGeom, snowMat);
    this.snowMesh.castShadow = true;
    this.snowMesh.receiveShadow = true;
    this.scene.add(this.snowMesh);
  }

  /**
   * SnowGridModel 데이터를 3D 버텍스 높이 및 색상으로 동기화
   */
  syncSnowMesh(forceNormals = false) {
    const grid = this.game.snowGrid;
    if (!grid.anyDirty && !forceNormals) return;

    const posAttr = this.snowGeom.attributes.position;
    const colAttr = this.snowGeom.attributes.color;
    const snowSun = new THREE.Color(PALETTE.snowSun);
    const snowShadow = new THREE.Color(PALETTE.snowShadow);
    const wetEdge = new THREE.Color(PALETTE.snowWetEdge);
    const tmp = new THREE.Color();

    const indices = forceNormals ? null : grid.dirtyIndices;
    const total = posAttr.count;
    const updateOne = (i) => {
      const d = grid.depth[i];
      const baseY = this.snowGroundBaseY[i];
      if (d <= 0.004) {
        posAttr.setY(i, baseY - 0.08);
        colAttr.setXYZ(i, wetEdge.r * 0.65, wetEdge.g * 0.65, wetEdge.b * 0.65);
      } else {
        posAttr.setY(i, baseY + d);
        if (d < 0.22) {
          const t = d / 0.22;
          tmp.copy(wetEdge).lerp(snowSun, t);
        } else {
          const shade = Math.min(1, (d - 0.22) / 3.8);
          tmp.copy(snowSun).lerp(snowShadow, shade * 0.35);
        }
        colAttr.setXYZ(i, tmp.r, tmp.g, tmp.b);
      }
    };

    if (!indices || indices.length === 0 || forceNormals) {
      for (let i = 0; i < total; i++) updateOne(i);
    } else {
      for (let k = 0; k < indices.length; k++) {
        updateOne(indices[k]);
      }
    }

    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    grid.anyDirty = false;

    if (forceNormals) {
      this.snowGeom.computeVertexNormals();
    }
  }

  _initEnvironmentScenery() {
    this.sceneryGroup = new THREE.Group();
    this.scene.add(this.sceneryGroup);

    // 1. 좌측 뒤편 눈에 파묻힌 산장(Cabin) 실루엣 + 따뜻한 창문 불빛
    const cabin = new THREE.Group();
    cabin.position.set(WORLD.cabinPos.x, getGroundElevation(WORLD.cabinPos.x, WORLD.cabinPos.z), WORLD.cabinPos.z);
    cabin.rotation.y = 0.34;

    const wallMat = this._matteMat(0x463224, { roughness: 0.93 });
    const roofSnowMat = this._matteMat(PALETTE.snowSun, { roughness: 0.87 });
    const stoneChimneyMat = this._matteMat(PALETTE.graniteStone, { roughness: 0.92 });
    const warmWindowMat = this._matteMat(0xffbe55, {
      emissive: 0xff9422,
      emissiveIntensity: 1.6,
      roughness: 0.4,
    });

    const body = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.5, 3.6), wallMat);
    body.position.y = 1.25;
    body.castShadow = true;
    body.receiveShadow = true;
    cabin.add(body);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(3.4, 1.9, 4), roofSnowMat);
    roof.position.y = 3.35;
    roof.rotation.y = Math.PI * 0.25;
    roof.castShadow = true;
    cabin.add(roof);

    const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.65, 2.8, 0.65), stoneChimneyMat);
    chimney.position.set(1.2, 3.1, -0.7);
    chimney.castShadow = true;
    cabin.add(chimney);

    const win = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.72), warmWindowMat);
    win.position.set(0.6, 1.45, 1.82);
    cabin.add(win);

    this.sceneryGroup.add(cabin);

    // 2. 설산 침엽수 군락 (앞마당 시야를 가리지 않는 좌우 비탈 및 후방 배치)
    const trunkMat = this._matteMat(PALETTE.pineBark, { roughness: 0.94 });
    const pineMat = this._matteMat(PALETTE.pineNeedles, { roughness: 0.9 });
    const snowCapMat = this._matteMat(PALETTE.snowSun, { roughness: 0.88 });

    const treeCoords = [
      [-8.5, 1.8, 1.0], [-9.8, -2.5, 1.25], [-7.2, -8.4, 1.15], [-4.0, -10.5, 1.05],
      [5.8, -4.6, 1.0], [7.8, -1.2, 1.2], [8.6, 2.8, 0.95], [6.4, -9.2, 1.3],
      [-2.2, -14.5, 1.35], [2.6, -15.2, 1.25], [-8.8, -15.0, 1.4], [9.4, -14.0, 1.35],
      [-5.6, -22.0, 1.5], [5.5, -23.0, 1.5], [-11.5, -9.5, 1.3], [11.2, -7.8, 1.25],
    ];

    for (const [tx, tz, scale] of treeCoords) {
      const tree = new THREE.Group();
      const gy = getGroundElevation(tx, tz);
      tree.position.set(tx, gy, tz);
      tree.scale.setScalar(scale);

      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 1.4, 7), trunkMat);
      trunk.position.y = 0.7;
      trunk.castShadow = true;
      tree.add(trunk);

      for (let tier = 0; tier < 3; tier++) {
        const coneR = 1.25 - tier * 0.28;
        const coneH = 1.45 - tier * 0.18;
        const foliage = new THREE.Mesh(new THREE.ConeGeometry(coneR, coneH, 7), pineMat);
        foliage.position.y = 1.55 + tier * 0.85;
        foliage.castShadow = true;
        foliage.receiveShadow = true;
        tree.add(foliage);

        const snowCap = new THREE.Mesh(new THREE.ConeGeometry(coneR * 0.84, coneH * 0.42, 7), snowCapMat);
        snowCap.position.y = 1.55 + tier * 0.85 + coneH * 0.3;
        tree.add(snowCap);
      }
      this.sceneryGroup.add(tree);
    }

    // 3. 원경 북쪽 산문(Mountain Gate) 만년설 협곡 기둥 & 빙벽 실루엣
    const gateGroup = new THREE.Group();
    gateGroup.position.set(0, getGroundElevation(0, -34), -34);

    const pillarMat = this._matteMat(0x505a66, { roughness: 0.92 });
    const iceWallMat = this._matteMat(0xa8cbe8, { roughness: 0.65, metalness: 0.12 });

    const leftPillar = new THREE.Mesh(new THREE.BoxGeometry(4.5, 13, 4.5), pillarMat);
    leftPillar.position.set(-6.2, 5.5, 0);
    gateGroup.add(leftPillar);

    const rightPillar = new THREE.Mesh(new THREE.BoxGeometry(4.5, 13, 4.5), pillarMat);
    rightPillar.position.set(6.2, 5.5, 0);
    gateGroup.add(rightPillar);

    const arch = new THREE.Mesh(new THREE.BoxGeometry(17.5, 2.4, 4.8), pillarMat);
    arch.position.set(0, 12.2, 0);
    gateGroup.add(arch);

    const iceWall = new THREE.Mesh(new THREE.BoxGeometry(8.4, 10.5, 2.8), iceWallMat);
    iceWall.position.set(0, 5.0, 0.2);
    gateGroup.add(iceWall);

    this.sceneryGroup.add(gateGroup);
  }

  _initHearthStages() {
    this.hearthRoot = new THREE.Group();
    this.hearthRoot.position.set(WORLD.hearthPos.x, 0.02, WORLD.hearthPos.z);
    this.scene.add(this.hearthRoot);

    const charWoodMat = this._matteMat(0x2a1d17, { roughness: 0.95 });
    const stoneMat = this._matteMat(PALETTE.graniteStone, { roughness: 0.91 });
    const castIronMat = this._matteMat(0x2c3137, { roughness: 0.84, metalness: 0.16 });
    const copperMat = this._matteMat(0x9e5834, { roughness: 0.84, metalness: 0.16 });
    const moltenMat = this._matteMat(PALETTE.fireMid, {
      emissive: PALETTE.fireMid,
      emissiveIntensity: 2.1,
      roughness: 0.4,
    });

    // 불꽃 코어 메시 (모든 열원 단계에서 크기·강도 연동)
    this.flameGroup = new THREE.Group();
    const coreFlameMat = this._matteMat(PALETTE.fireCore, {
      emissive: PALETTE.fireMid,
      emissiveIntensity: 2.2,
      roughness: 0.5,
    });
    const outerFlameMat = this._matteMat(PALETTE.fireOuter, {
      emissive: PALETTE.fireOuter,
      emissiveIntensity: 1.5,
      roughness: 0.6,
    });

    this.flameOuter = new THREE.Mesh(new THREE.ConeGeometry(0.46, 1.05, 6), outerFlameMat);
    this.flameOuter.position.y = 0.55;
    this.flameGroup.add(this.flameOuter);

    this.flameCore = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.72, 6), coreFlameMat);
    this.flameCore.position.y = 0.46;
    this.flameGroup.add(this.flameCore);
    this.hearthRoot.add(this.flameGroup);

    this.stageMeshes = {};

    // Stage 1: 작은 모닥불 (엇갈린 잔가지 더미 + 숯불 바닥)
    const s1 = new THREE.Group();
    for (let i = 0; i < 6; i++) {
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 1.15, 6), charWoodMat);
      const ang = (i / 6) * Math.PI * 2;
      stick.position.set(Math.cos(ang) * 0.22, 0.18, Math.sin(ang) * 0.22);
      stick.rotation.z = 0.95;
      stick.rotation.y = ang;
      stick.castShadow = true;
      s1.add(stick);
    }
    this.stageMeshes[1] = s1;
    this.hearthRoot.add(s1);

    // Stage 2: 돌 화덕 (모닥불 둘레 둥근 화강암 돌담)
    const s2 = new THREE.Group();
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.26, 0), stoneMat);
      rock.position.set(Math.cos(ang) * 0.82, 0.2, Math.sin(ang) * 0.82);
      rock.scale.set(1.15, 0.85 + (i % 3) * 0.18, 1.05);
      rock.rotation.y = ang;
      rock.castShadow = true;
      rock.receiveShadow = true;
      s2.add(rock);
    }
    s2.visible = false;
    this.stageMeshes[2] = s2;
    this.hearthRoot.add(s2);

    // Stage 3: 주철 난로 (검은 무쇠 원통 본체 + 연통 + 붉은 화구)
    const s3 = new THREE.Group();
    const stoveBody = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.88, 1.35, 10), castIronMat);
    stoveBody.position.y = 0.68;
    stoveBody.castShadow = true;
    s3.add(stoveBody);
    const stovePipe = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 2.4, 8), castIronMat);
    stovePipe.position.set(-0.25, 2.2, -0.25);
    stovePipe.castShadow = true;
    s3.add(stovePipe);
    const fireboxGlow = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.45, 0.2), moltenMat);
    fireboxGlow.position.set(0.35, 0.58, 0.72);
    fireboxGlow.rotation.y = 0.45;
    s3.add(fireboxGlow);
    s3.visible = false;
    this.stageMeshes[3] = s3;
    this.hearthRoot.add(s3);

    // Stage 4: 야외 단조 용광로 (벽돌/무쇠 돔 + 용탕 도가니 + 모루)
    const s4 = new THREE.Group();
    const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.25, 1.85, 10), stoneMat);
    dome.position.y = 0.92;
    dome.castShadow = true;
    s4.add(dome);
    const crucible = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.3, 0.48, 8), moltenMat);
    crucible.position.set(1.15, 0.32, 0.55);
    s4.add(crucible);
    const anvilBase = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.45, 0.36), castIronMat);
    anvilBase.position.set(-1.35, 0.24, 0.75);
    anvilBase.castShadow = true;
    s4.add(anvilBase);
    s4.visible = false;
    this.stageMeshes[4] = s4;
    this.hearthRoot.add(s4);

    // Stage 5: 산업용 증기 보일러 용광로 (대형 압력 탱크 + 구리 파이프라인)
    const s5 = new THREE.Group();
    const boilerTank = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.2, 2.6, 12), castIronMat);
    boilerTank.position.y = 1.3;
    boilerTank.castShadow = true;
    s5.add(boilerTank);
    const pipeRing = new THREE.Mesh(new THREE.TorusGeometry(1.22, 0.11, 6, 14), copperMat);
    pipeRing.rotation.x = Math.PI * 0.5;
    pipeRing.position.y = 1.65;
    s5.add(pipeRing);
    s5.visible = false;
    this.stageMeshes[5] = s5;
    this.hearthRoot.add(s5);

    this.lastRenderedStage = 1;
  }

  _initChoppingStation() {
    this.blockRoot = new THREE.Group();
    this.blockRoot.position.set(WORLD.blockPos.x, 0, WORLD.blockPos.z);
    this.scene.add(this.blockRoot);

    // 모탕(Chopping Block) 본체 + 무쇠 테두리 링
    const stumpBarkMat = this._matteMat(PALETTE.choppingStump, { roughness: 0.93 });
    const stumpTopMat = this._matteMat(0xc49358, { roughness: 0.89 });
    const ironBandMat = this._matteMat(0x3a4046, { roughness: 0.84, metalness: 0.16 });

    const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.82, 0.62, 14), [
      stumpBarkMat,
      stumpTopMat,
      stumpBarkMat,
    ]);
    stump.position.y = 0.31;
    stump.castShadow = true;
    stump.receiveShadow = true;
    this.blockRoot.add(stump);

    const band = new THREE.Mesh(new THREE.TorusGeometry(0.74, 0.045, 6, 16), ironBandMat);
    band.rotation.x = Math.PI * 0.5;
    band.position.y = 0.48;
    this.blockRoot.add(band);

    // 모탕 위에 올라오는 현재 통나무(14각 원통)
    this.logGroup = new THREE.Group();
    this.logGroup.position.y = 0.62;
    this.blockRoot.add(this.logGroup);

    this.logBarkMat = this._matteMat(PALETTE.pineBark, { roughness: 0.92 });
    this.logGoldenBarkMat = this._matteMat(0x6b4718, {
      roughness: 0.84,
      emissive: PALETTE.goldenResin,
      emissiveIntensity: 0.35,
    });
    this.logTopMat = this._matteMat(PALETTE.woodInner, { roughness: 0.86 });

    this.activeLogMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.46, 0.56, 14), [
      this.logBarkMat,
      this.logTopMat,
      this.logTopMat,
    ]);
    this.activeLogMesh.position.y = 0.28;
    this.activeLogMesh.castShadow = true;
    this.activeLogMesh.receiveShadow = true;
    this.logGroup.add(this.activeLogMesh);

    // 윗면 나이테 장식 링
    const ringMat = new THREE.MeshBasicMaterial({ color: PALETTE.woodRing, transparent: true, opacity: 0.45 });
    const ring1 = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.185, 18), ringMat);
    ring1.rotation.x = -Math.PI * 0.5;
    ring1.position.y = 0.563;
    this.logGroup.add(ring1);

    const ring2 = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.325, 18), ringMat);
    ring2.rotation.x = -Math.PI * 0.5;
    ring2.position.y = 0.563;
    this.logGroup.add(ring2);

    // 나무결 가이드 라인 & 황금 옹이 포인트
    this.grainGuideGroup = new THREE.Group();
    this.grainGuideGroup.position.y = 0.568;
    this.logGroup.add(this.grainGuideGroup);

    const grainSeamMat = new THREE.MeshBasicMaterial({
      color: PALETTE.goldenResin,
      transparent: true,
      opacity: 0.88,
    });
    this.grainBar = new THREE.Mesh(new THREE.PlaneGeometry(0.88, 0.055), grainSeamMat);
    this.grainBar.rotation.x = -Math.PI * 0.5;
    this.grainGuideGroup.add(this.grainBar);

    // 황금 옹이 2개 (결 양끝 포인트)
    const knotGeom = new THREE.CircleGeometry(0.065, 10);
    const knotMat = new THREE.MeshBasicMaterial({ color: 0xffe169 });
    const knotA = new THREE.Mesh(knotGeom, knotMat);
    knotA.rotation.x = -Math.PI * 0.5;
    knotA.position.set(0.33, 0.002, 0);
    const knotB = knotA.clone();
    knotB.position.set(-0.33, 0.002, 0);
    this.grainGuideGroup.add(knotA, knotB);

    // 결 허용 각도 부채꼴 표시 (양쪽 대칭 섹터)
    this.critSectorMat = new THREE.MeshBasicMaterial({
      color: PALETTE.goldenResin,
      transparent: true,
      opacity: 0.18,
      side: THREE.DoubleSide,
    });
    this.critSectorA = new THREE.Mesh(new THREE.BufferGeometry(), this.critSectorMat);
    this.critSectorA.rotation.x = -Math.PI * 0.5;
    this.critSectorB = new THREE.Mesh(new THREE.BufferGeometry(), this.critSectorMat);
    this.critSectorB.rotation.x = -Math.PI * 0.5;
    this.grainGuideGroup.add(this.critSectorA, this.critSectorB);
    this._lastCritWindowRad = -1;

    // 조준 절단 예정선 (분할 수에 따라 1개 / 십자 2개 / 피자 3~4개 직선 표시)
    this.aimGuideGroup = new THREE.Group();
    this.aimGuideGroup.position.y = 0.573;
    this.logGroup.add(this.aimGuideGroup);

    this.aimLineMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
    });
    this.aimLines = [];
    for (let i = 0; i < 8; i++) {
      const line = new THREE.Mesh(new THREE.PlaneGeometry(0.94, 0.032), this.aimLineMat);
      line.rotation.x = -Math.PI * 0.5;
      line.visible = false;
      this.aimGuideGroup.add(line);
      this.aimLines.push(line);
    }

    // 타격 시 내려찍는 3D 도끼 연출 프롭
    this.axePivot = new THREE.Group();
    this.axePivot.position.set(0.55, 1.35, 0.45);
    this.blockRoot.add(this.axePivot);

    const handleMat = this._matteMat(0x7c5333, { roughness: 0.88 });
    const bladeMat = this._matteMat(PALETTE.steelRefined, { roughness: 0.78, metalness: 0.16 });
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.042, 0.92, 7), handleMat);
    handle.position.y = 0.35;
    this.axePivot.add(handle);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.07), bladeMat);
    head.position.set(-0.08, 0.74, 0);
    this.axePivot.add(head);

    this.axeSwingTimer = 0;
  }

  _updateCritSectorGeometry(windowRad) {
    if (Math.abs(windowRad - this._lastCritWindowRad) < 0.001) return;
    this._lastCritWindowRad = windowRad;

    this.critSectorA.geometry.dispose();
    this.critSectorB.geometry.dispose();
    this.critSectorA.geometry = new THREE.CircleGeometry(0.44, 12, -windowRad * 0.5, windowRad);
    this.critSectorB.geometry = new THREE.CircleGeometry(0.44, 12, Math.PI - windowRad * 0.5, windowRad);
  }

  _initYardPropMeshes() {
    this.propMeshes = new Map();
    const stoneMat = this._matteMat(PALETTE.graniteStone, { roughness: 0.9 });
    const scrapMat = this._matteMat(PALETTE.scrapRust, { roughness: 0.85, metalness: 0.15 });
    const markerMat = new THREE.MeshBasicMaterial({
      color: PALETTE.goldenResin,
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
    });

    for (const prop of this.game.yardProps) {
      const grp = new THREE.Group();
      const gy = getGroundElevation(prop.x, prop.z);
      grp.position.set(prop.x, gy + 0.02, prop.z);
      grp.userData.propId = prop.id;

      if (prop.kind === 'stone') {
        for (let k = 0; k < 3; k++) {
          const r = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22 - k * 0.03, 0), stoneMat);
          r.position.set((k - 1) * 0.18, 0.14, (k % 2) * 0.14);
          r.castShadow = true;
          grp.add(r);
        }
      } else {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.16, 0.24), scrapMat);
        beam.position.y = 0.12;
        beam.rotation.set(0.2, 0.6, -0.25);
        beam.castShadow = true;
        const gear = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 8), scrapMat);
        gear.position.set(0.12, 0.18, 0.12);
        gear.rotation.x = 0.9;
        grp.add(beam, gear);
      }

      const ring = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.42, 16), markerMat.clone());
      ring.rotation.x = -Math.PI * 0.5;
      ring.position.y = 0.03;
      grp.add(ring);
      grp.userData.ring = ring;

      this.scene.add(grp);
      this.propMeshes.set(prop.id, grp);
    }
  }

  _initWoodPiecePool() {
    // 사전 생성된 부채꼴 기하학 캐시 (런타임 new Mesh 원천 차단)
    this.wedgeGeometries = {
      2: createWedgeGeometry(2),
      4: createWedgeGeometry(4),
      6: createWedgeGeometry(6),
      8: createWedgeGeometry(8),
      12: createWedgeGeometry(12),
      16: createWedgeGeometry(16),
    };

    this.pieceNormalMat = this._matteMat(0xffffff, {
      roughness: 0.88,
      metalness: 0.05,
      vertexColors: true,
    });
    this.pieceCritMat = this._matteMat(0xffe7b8, {
      roughness: 0.82,
      metalness: 0.08,
      vertexColors: true,
      emissive: PALETTE.goldenResin,
      emissiveIntensity: 0.42,
    });

    this.woodPoolMeshes = [];
    for (let i = 0; i < WORLD.pools.maxWoodPieces; i++) {
      const mesh = new THREE.Mesh(this.wedgeGeometries[4], this.pieceNormalMat);
      mesh.castShadow = true;
      mesh.visible = false;
      this.scene.add(mesh);
      this.woodPoolMeshes.push(mesh);
    }
  }

  _initParticlePool() {
    // 단일 InstancedMesh (최대 600개) — 나무 파편, 황금 스파크, 불티/연기, 수증기 통합 처리
    const maxP = WORLD.pools.maxParticles;
    const geom = new THREE.DodecahedronGeometry(0.085, 0);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.particleInstanced = new THREE.InstancedMesh(geom, mat, maxP);
    this.particleInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    this.particles = [];
    const dummy = new THREE.Object3D();
    dummy.scale.setScalar(0);
    dummy.updateMatrix();
    const white = new THREE.Color(0xffffff);

    for (let i = 0; i < maxP; i++) {
      this.particleInstanced.setMatrixAt(i, dummy.matrix);
      this.particleInstanced.setColorAt(i, white);
      this.particles.push({
        active: false,
        x: 0, y: 0, z: 0,
        vx: 0, vy: 0, vz: 0,
        gravity: 0,
        scale: 0.1,
        life: 0,
        maxLife: 1,
        color: new THREE.Color(0xffffff),
      });
    }
    this.particleCursor = 0;
    this.scene.add(this.particleInstanced);
    this._pDummy = dummy;
  }

  spawnParticle(opts) {
    const p = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % this.particles.length;

    p.active = true;
    p.x = opts.x;
    p.y = opts.y;
    p.z = opts.z;
    p.vx = opts.vx ?? 0;
    p.vy = opts.vy ?? 1;
    p.vz = opts.vz ?? 0;
    p.gravity = opts.gravity ?? -9.8;
    p.scale = opts.scale ?? 1.0;
    p.life = 0;
    p.maxLife = opts.maxLife ?? 0.7;
    p.color.setHex(opts.color ?? 0xffffff);
  }

  _initFeedbackRings() {
    // 1. 커서 자석 오라 링
    const magMat = new THREE.MeshBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.26,
      side: THREE.DoubleSide,
    });
    this.magnetRing = new THREE.Mesh(new THREE.RingGeometry(0.94, 1.0, 32), magMat);
    this.magnetRing.rotation.x = -Math.PI * 0.5;
    this.magnetRing.position.y = 0.08;
    this.scene.add(this.magnetRing);

    // 2. 열원 현재 해빙 반경 은은한 가이드 링
    const heatRingMat = new THREE.MeshBasicMaterial({
      color: PALETTE.fireMid,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
    });
    this.heatRadiusRing = new THREE.Mesh(new THREE.RingGeometry(0.985, 1.0, 48), heatRingMat);
    this.heatRadiusRing.rotation.x = -Math.PI * 0.5;
    this.heatRadiusRing.position.set(WORLD.hearthPos.x, 0.06, WORLD.hearthPos.z);
    this.scene.add(this.heatRadiusRing);

    // 3. 폭염 파동(Heat Wave) 발사 시 퍼져 나가는 열기 충격파 링
    this.shockwaveMat = new THREE.MeshBasicMaterial({
      color: PALETTE.fireMid,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
    });
    this.shockwaveMesh = new THREE.Mesh(new THREE.RingGeometry(0.75, 1.0, 40), this.shockwaveMat);
    this.shockwaveMesh.rotation.x = -Math.PI * 0.5;
    this.shockwaveMesh.position.set(WORLD.hearthPos.x, 0.22, WORLD.hearthPos.z);
    this.shockwaveMesh.visible = false;
    this.scene.add(this.shockwaveMesh);
    this.shockwaveAnim = { active: false, progress: 0, maxRadius: 8 };
  }

  /**
   * 화면 좌표를 월드 지면 좌표 및 모탕 위 절단 각도로 변환
   */
  updatePointerFromClient(clientX, clientY) {
    const ndc = new THREE.Vector2(
      (clientX / window.innerWidth) * 2 - 1,
      -(clientY / window.innerHeight) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.camera);

    const groundHit = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(this.groundPlane, groundHit)) {
      this.pointerWorld.copy(groundHit);
    }

    const logTopHit = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(this.logTopPlane, logTopHit)) {
      const dx = logTopHit.x - WORLD.blockPos.x;
      const dz = logTopHit.z - WORLD.blockPos.z;
      const angle = Math.atan2(dz, dx);
      this.game.setAimAngle(angle);
    }
    return this.pointerWorld;
  }

  /**
   * 클릭 위치가 모탕 근처인지 혹은 해빙된 앞마당 오브젝트 위인지 판별
   */
  pickActionTarget(clientX, clientY) {
    this.updatePointerFromClient(clientX, clientY);

    // 1. 앞마당 돌무더기/고철 클릭 체크
    for (const prop of this.game.yardProps) {
      if (prop.collected) continue;
      const depth = this.game.snowGrid.getDepthAtWorld(prop.x, prop.z);
      if (depth <= prop.revealDepth) {
        const d = Math.hypot(this.pointerWorld.x - prop.x, this.pointerWorld.z - prop.z);
        if (d <= 0.95) {
          return { type: 'prop', propId: prop.id };
        }
      }
    }

    // 2. 모탕 타격 체크 (모탕 중심 주변 넉넉한 조작 반경 허용)
    const distToBlock = Math.hypot(
      this.pointerWorld.x - WORLD.blockPos.x,
      this.pointerWorld.z - WORLD.blockPos.z
    );
    if (distToBlock <= 2.8) {
      return { type: 'chop' };
    }

    return { type: 'ground' };
  }

  triggerScreenShake(intensity = 0.12) {
    this.shakeTimer = WORLD.camera.shakeDecaySec;
    this.shakeIntensity = intensity;
  }

  handleGameEvent(ev) {
    if (ev.type === 'log_hit') {
      this.axeSwingTimer = 0.16;
      this.triggerScreenShake(0.06);
      for (let i = 0; i < 8; i++) {
        this.spawnParticle({
          x: WORLD.blockPos.x,
          y: 1.15,
          z: WORLD.blockPos.z,
          vx: (Math.random() - 0.5) * 3.5,
          vy: 1.8 + Math.random() * 2.2,
          vz: (Math.random() - 0.5) * 3.5,
          gravity: -12,
          scale: 0.7,
          maxLife: 0.45,
          color: PALETTE.woodInner,
        });
      }
    } else if (ev.type === 'log_split') {
      this.axeSwingTimer = 0.22;
      this.triggerScreenShake(ev.isCrit ? 0.16 : 0.09);

      // 톱밥/나무껍질 파편 + 크리티컬 시 황금 송진 스파크 폭발
      const chipCount = ev.isCrit ? 26 : 14;
      for (let i = 0; i < chipCount; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = (1.8 + Math.random() * 4.2) * (ev.isCrit ? 1.35 : 1.0);
        const isSpark = ev.isCrit && i % 2 === 0;
        this.spawnParticle({
          x: WORLD.blockPos.x,
          y: 1.12,
          z: WORLD.blockPos.z,
          vx: Math.cos(ang) * spd,
          vy: 2.2 + Math.random() * 3.4,
          vz: Math.sin(ang) * spd,
          gravity: isSpark ? -6.5 : -13.5,
          scale: isSpark ? 0.95 : 0.75,
          maxLife: isSpark ? 0.75 : 0.55,
          color: isSpark ? PALETTE.goldenResin : (i % 3 === 0 ? PALETTE.pineBark : PALETTE.woodInner),
        });
      }
    } else if (ev.type === 'piece_stoked') {
      for (let i = 0; i < 5; i++) {
        this.spawnParticle({
          x: WORLD.hearthPos.x + (Math.random() - 0.5) * 0.4,
          y: 0.75,
          z: WORLD.hearthPos.z + (Math.random() - 0.5) * 0.4,
          vx: (Math.random() - 0.5) * 1.4,
          vy: 2.4 + Math.random() * 2.5,
          vz: (Math.random() - 0.5) * 1.4,
          gravity: 1.5,
          scale: ev.isCrit ? 0.9 : 0.65,
          maxLife: 0.65,
          color: ev.isCrit ? PALETTE.goldenResin : PALETTE.fireMid,
        });
      }
    } else if (ev.type === 'heat_wave_triggered') {
      this.triggerScreenShake(0.2);
      this.shockwaveAnim.active = true;
      this.shockwaveAnim.progress = 0;
      this.shockwaveAnim.maxRadius = ev.radius;
      this.shockwaveMesh.visible = true;
    } else if (ev.type === 'hearth_rebuilt') {
      this.triggerScreenShake(0.18);
      for (let i = 0; i < 28; i++) {
        const ang = (i / 28) * Math.PI * 2;
        this.spawnParticle({
          x: WORLD.hearthPos.x + Math.cos(ang) * 0.8,
          y: 0.8,
          z: WORLD.hearthPos.z + Math.sin(ang) * 0.8,
          vx: Math.cos(ang) * 3.2,
          vy: 2.8 + Math.random() * 2.5,
          vz: Math.sin(ang) * 3.2,
          gravity: -7.5,
          scale: 1.0,
          maxLife: 0.85,
          color: PALETTE.fireCore,
        });
      }
    }
  }

  render(dt) {
    const state = this.game.state;
    const clampedDt = Math.min(0.1, Math.max(0, dt));

    // 1. SnowGrid 부분 업데이트 및 0.25초 주기 법선 재계산 스로틀링
    this.normalAccumSec += clampedDt;
    const recomputeNormals = this.normalAccumSec >= WORLD.pools.normalUpdateIntervalSec;
    if (recomputeNormals) this.normalAccumSec = 0;
    this.syncSnowMesh(false);
    if (recomputeNormals) {
      this.snowGeom.computeVertexNormals();
    }

    // 2. 열원 단계 외형 & 불꽃·점광원 맥동 연출
    const stage = state.hearth.stage;
    if (stage !== this.lastRenderedStage) {
      for (let s = 1; s <= 5; s++) {
        if (this.stageMeshes[s]) {
          this.stageMeshes[s].visible = s === stage || (stage === 2 && s === 1);
        }
      }
      this.lastRenderedStage = stage;
    }

    const stageSpec = getHearthStageSpec(stage);
    const fuelRatio = Math.min(1, Math.max(0, state.hearth.currentFuel / stageSpec.maxFuel));
    const isWave = state.hearth.heatWaveTimer > 0;
    const pulse = 1 + 0.09 * Math.sin(state.elapsedSec * 11.5) + 0.05 * Math.cos(state.elapsedSec * 17.3);
    const flameScale = (0.65 + 0.65 * fuelRatio + (stage - 1) * 0.18) * (isWave ? 1.45 : 1.0) * pulse;
    this.flameGroup.scale.set(flameScale, flameScale, flameScale);
    this.flameGroup.visible = stage <= 2;

    const rTotal = getTotalHeatRadius(stage, state.upgrades.heat_radius, isWave);
    this.hearthLight.intensity = (2.8 + fuelRatio * 2.8 + stage * 0.65) * (isWave ? 1.65 : 1.0) * pulse;
    this.hearthLight.distance = Math.max(12, rTotal * 2.1);
    this.heatRadiusRing.scale.setScalar(rTotal);

    // 화로 불티 & 해빙 경계선 수증기 주기적 생성
    this.emberAccumSec += clampedDt;
    if (this.emberAccumSec >= 0.08) {
      this.emberAccumSec = 0;
      this.spawnParticle({
        x: WORLD.hearthPos.x + (Math.random() - 0.5) * 0.45,
        y: stage >= 3 ? 2.6 : 0.9,
        z: WORLD.hearthPos.z + (Math.random() - 0.5) * 0.45,
        vx: (Math.random() - 0.5) * 0.5,
        vy: 1.5 + Math.random() * 1.4,
        vz: (Math.random() - 0.5) * 0.5,
        gravity: 0.4,
        scale: stage >= 3 ? 1.15 : 0.6,
        maxLife: 0.95,
        color: stage >= 3 ? 0xcfd8e3 : PALETTE.fireMid,
      });
    }

    this.steamAccumSec += clampedDt;
    if (this.steamAccumSec >= 0.14) {
      this.steamAccumSec = 0;
      const ang = Math.random() * Math.PI * 2;
      const sx = WORLD.hearthPos.x + Math.cos(ang) * (rTotal * (0.72 + Math.random() * 0.25));
      const sz = WORLD.hearthPos.z + Math.sin(ang) * (rTotal * (0.72 + Math.random() * 0.25));
      if (this.game.snowGrid.getDepthAtWorld(sx, sz) > 0.02) {
        this.spawnParticle({
          x: sx,
          y: getGroundElevation(sx, sz) + 0.25,
          z: sz,
          vx: (Math.random() - 0.5) * 0.35,
          vy: 0.85 + Math.random() * 0.55,
          vz: (Math.random() - 0.5) * 0.35,
          gravity: 0.2,
          scale: 1.1,
          maxLife: 0.9,
          color: 0xdce6f2,
        });
      }
    }

    // 3. 모탕 위 통나무 & 나무결 가이드 & 조준 절단선 갱신
    const block = state.choppingBlock;
    this.logGroup.visible = block.hasLog;
    if (block.hasLog) {
      const tierScale = 1 + (block.logTier - 1) * 0.11 + (block.isGoldenGiant ? 0.16 : 0);
      this.logGroup.scale.set(tierScale, 1.0, tierScale);
      this.activeLogMesh.material[0] = block.isGoldenGiant ? this.logGoldenBarkMat : this.logBarkMat;

      this.grainGuideGroup.rotation.y = -block.grainAngle;
      const critWindowRad = getCritAngleWindowRad(state.upgrades.crit_mastery);
      this._updateCritSectorGeometry(critWindowRad);

      const pieceCount = getSplitPieces(this.game.getActiveSplitLevel());
      const lineCount = Math.min(this.aimLines.length, Math.max(1, Math.floor(pieceCount / 2)));
      const critReady = isCriticalSplit(block.aimAngle, block.grainAngle, state.upgrades.crit_mastery);

      this.aimLineMat.color.setHex(critReady ? PALETTE.goldenResin : 0xffffff);
      this.aimLineMat.opacity = critReady ? 0.98 : 0.72;

      for (let i = 0; i < this.aimLines.length; i++) {
        const line = this.aimLines[i];
        if (i < lineCount) {
          line.visible = true;
          line.rotation.z = block.aimAngle + (Math.PI * i) / lineCount;
        } else {
          line.visible = false;
        }
      }
    }

    // 도끼 타격 스윙 애니메이션
    if (this.axeSwingTimer > 0) {
      this.axeSwingTimer = Math.max(0, this.axeSwingTimer - clampedDt);
      const t = this.axeSwingTimer / 0.22;
      this.axePivot.rotation.z = Math.sin(t * Math.PI) * 1.15;
    } else {
      this.axePivot.rotation.z = 0.18 + Math.sin(state.elapsedSec * 2.2) * 0.03;
    }

    // 4. 풀링된 바닥 장작 부채꼴 조각 동기화
    const pieces = this.game.woodPieces;
    for (let i = 0; i < this.woodPoolMeshes.length; i++) {
      const mesh = this.woodPoolMeshes[i];
      if (i < pieces.length) {
        const p = pieces[i];
        const geomKey = this.wedgeGeometries[p.pieceCount] ? p.pieceCount : 16;
        if (mesh.geometry !== this.wedgeGeometries[geomKey]) {
          mesh.geometry = this.wedgeGeometries[geomKey];
        }
        mesh.material = p.isCrit || p.isGolden ? this.pieceCritMat : this.pieceNormalMat;
        mesh.visible = true;
        const gy = getGroundElevation(p.x, p.z);
        mesh.position.set(p.x, gy + p.y, p.z);
        mesh.rotation.set(p.rotX, -p.midAngle + p.rotY * 0.25, p.rotZ);
      } else {
        mesh.visible = false;
      }
    }

    // 5. 앞마당 해빙 오브젝트(돌무더기/고철) 노출 갱신
    for (const prop of this.game.yardProps) {
      const grp = this.propMeshes.get(prop.id);
      if (!grp) continue;
      if (prop.collected) {
        grp.visible = false;
        continue;
      }
      const snowD = this.game.snowGrid.getDepthAtWorld(prop.x, prop.z);
      grp.visible = snowD < 0.65;
      const revealed = snowD <= prop.revealDepth;
      if (grp.userData.ring) {
        grp.userData.ring.visible = revealed;
        grp.userData.ring.scale.setScalar(1 + 0.1 * Math.sin(state.elapsedSec * 6));
      }
    }

    // 6. 커서 자석 오라 링 & 폭염 충격파 링 갱신
    const magR = getMagnetRadius(state.upgrades.magnet_radius);
    const pgy = getGroundElevation(this.pointerWorld.x, this.pointerWorld.z);
    this.magnetRing.position.set(this.pointerWorld.x, pgy + 0.08, this.pointerWorld.z);
    this.magnetRing.scale.setScalar(magR);

    if (this.shockwaveAnim.active) {
      this.shockwaveAnim.progress += clampedDt * 1.45;
      if (this.shockwaveAnim.progress >= 1) {
        this.shockwaveAnim.active = false;
        this.shockwaveMesh.visible = false;
      } else {
        const pr = this.shockwaveAnim.progress;
        this.shockwaveMesh.scale.setScalar(0.8 + pr * this.shockwaveAnim.maxRadius);
        this.shockwaveMat.opacity = (1 - pr) * 0.72;
      }
    }

    // 7. InstancedMesh 파티클 업데이트
    let anyParticleUpdated = false;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyParticleUpdated = true;
      p.life += clampedDt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this._pDummy.scale.setScalar(0);
        this._pDummy.updateMatrix();
        this.particleInstanced.setMatrixAt(i, this._pDummy.matrix);
        continue;
      }
      p.vy += p.gravity * clampedDt;
      p.x += p.vx * clampedDt;
      p.y += p.vy * clampedDt;
      p.z += p.vz * clampedDt;

      const lifeRatio = 1 - p.life / p.maxLife;
      this._pDummy.position.set(p.x, p.y, p.z);
      this._pDummy.rotation.set(p.life * 6, p.life * 4, 0);
      this._pDummy.scale.setScalar(p.scale * lifeRatio);
      this._pDummy.updateMatrix();
      this.particleInstanced.setMatrixAt(i, this._pDummy.matrix);
      this.particleInstanced.setColorAt(i, p.color);
    }
    if (anyParticleUpdated) {
      this.particleInstanced.instanceMatrix.needsUpdate = true;
      if (this.particleInstanced.instanceColor) {
        this.particleInstanced.instanceColor.needsUpdate = true;
      }
    }

    // 8. 카메라 미세 임팩트 흔들림(Screen Shake, 0.12s 감쇠, 줌/PIP 없음)
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - clampedDt);
      const ratio = this.shakeTimer / WORLD.camera.shakeDecaySec;
      const amp = this.shakeIntensity * ratio;
      this.camera.position.set(
        this.baseCamPos.x + (Math.random() - 0.5) * amp,
        this.baseCamPos.y + (Math.random() - 0.5) * amp,
        this.baseCamPos.z + (Math.random() - 0.5) * amp * 0.5
      );
    } else {
      this.camera.position.copy(this.baseCamPos);
    }
    this.camera.lookAt(this.baseLookAt);

    this.renderer.render(this.scene, this.camera);
  }

  onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }
}
