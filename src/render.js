/**
 * SNOWBOUND HEARTH v2 — First-Person Three.js WebGL2 Matte Low-Poly Renderer
 * Reference: docs/03_ART_VISUAL_AND_AUDIO_SPEC.md, docs/04_ARCHITECTURE_AND_QA_SPEC.md
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BeaverView } from './beaverView.js?v=48';
import { VERSION, PALETTE, PLAYER, WORLD, getGroundElevation } from './config.js?v=48';
import {
  BALANCE,
  SNOW_BARRIER_DEPTH,
  getSplitPieces,
  getHearthHeat,
  getHeatRatio,
  getMeltSteamRate,
  getRedHotGlow,
  stepIronHeat,
  getHearthStageSpec,
  getOxygenDevice,
  getSmolderingLogs,
  getWoodTraits,
  getAxeVisualTier,
  getAxeSwingProfile,
  getImpactHitstopSec,
  getTrunkCuts,
  getTreeNotchY,
  getTreeSpeciesSpec,
  isTreeCreaking,
  TRUNK_LENGTH,
} from './data/balance.js?v=48';

/**
 * 부채꼴 기둥(Wedge Segment) BufferGeometry 생성 (v1 자산 재활용)
 */
export function createWedgeGeometry(pieceCount, radius = 0.42, height = 0.52) {
  const thetaLength = (Math.PI * 2) / pieceCount;
  const arcSegs = Math.max(2, Math.round(12 / pieceCount));
  const positions = [];
  const colors = [];

  const barkCol = new THREE.Color(PALETTE.pineBark);
  const innerCol = new THREE.Color(PALETTE.woodInner);
  const topCol = new THREE.Color(0xe2b67d);

  const halfH = height * 0.5;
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

    pushTri(0, halfH, 0, x1, halfH, z1, x0, halfH, z0, topCol);
    pushTri(0, -halfH, 0, x0, -halfH, z0, x1, -halfH, z1, innerCol);
    pushTri(x0, -halfH, z0, x0, halfH, z0, x1, halfH, z1, barkCol);
    pushTri(x0, -halfH, z0, x1, halfH, z1, x1, -halfH, z1, barkCol);
  }

  const sx0 = radius;
  const sz0 = 0;
  pushTri(0, -halfH, 0, 0, halfH, 0, sx0, halfH, sz0, innerCol);
  pushTri(0, -halfH, 0, sx0, halfH, sz0, sx0, -halfH, sz0, innerCol);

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

// 수종별 파편 색: 껍질 / 속살 / 톱밥
const AXE_BUTT_Y = -0.14; // 자루 맨 아래 끝 (도끼 로컬 좌표)
const AXE_HEAD_Y = 0.44;
const AXE_GRIP_Y = -0.075; // 왼손이 쥔 자루 하단 끝 (도끼 로컬 좌표)
const SPECIES_CHIPS = {
  pine: [PALETTE.pineBark, PALETTE.woodInner, 0xf2d3a2],
  birch: [PALETTE.birchBark, 0xe8cf9f, 0xf6e8cc],
  oak: [PALETTE.oakBark, 0xb98350, 0xd9b07a],
  deadwood: [PALETTE.deadwoodBark, 0xcdb894, 0xe6d8bb],
  charred: [PALETTE.charredBark, 0x2c241e, 0x3d342d],
  ironwood: [PALETTE.ironwoodBark, 0x8ba3b8, PALETTE.frostCrystal],
};

// 열원 단계별 화구: 잉걸불 층 위치·크기, 장작 크기, 불기둥이 솟는 곳 (모두 hearthRoot 기준)
const BOILER = BALANCE.hearth.boilerScale; // 5단계 보일러는 모델·화구·연기 위치를 모두 이 배율로
const FIREBOX_LAYOUT = {
  1: { bed: [0, 0, 0], bedScale: [1, 1, 1], logScale: 1, top: [0, 0.35, 0] },
  2: { bed: [0, 0.04, 0], bedScale: [1.7, 1, 1.7], logScale: 1.12, top: [0, 0.4, 0] },
  3: { bed: [0, 0.71, 0.3], bedScale: [0.68, 0.55, 0.68], logScale: 0.64, top: [0, 2.86, 0] },
  4: { bed: [0, 1.08, 0], bedScale: [1.12, 0.8, 1.12], logScale: 0.92, top: [0, 1.3, 0] },
  5: { bed: [0, 0.36 * BOILER, 0.62 * BOILER], bedScale: [1.35 * BOILER, 0.8 * BOILER, 1.5 * BOILER], logScale: 1.05 * BOILER, top: [0, 4.5 * BOILER, 0] },
};
// 무쇠가 달아오르는 자리 [중심 xyz, 절반 크기 xyz, 번지는 거리] (hearthRoot 기준): 화구 테두리, 하단 철판, 연통 밑동
const RED_HOT_SPOTS = {
  3: [[0, 0.96, 0.62, 0.29, 0.27, 0.05, 0.2], [0, 0.56, 0, 0.5, 0.03, 0.6, 0.15], [0, 1.82, 0, 0.14, 0.06, 0.14, 0.45]],
  4: [[0, 1.1, 0, 0.45, 0.04, 0.45, 0.32], [0, 1.0, 0.6, 0.3, 0.02, 0.1, 0.25], [0, 2.35, 0, 0.2, 0.1, 0.2, 0.4]],
  5: [[0, 0.69, 1.22, 0.54, 0.35, 0.06, 0.24], [0, 0, 0.6, 1.3, 0.06, 0.8, 0.24], [0, 3.78, 0, 0.3, 0.06, 0.3, 0.45]].map((spot) => spot.map((v) => v * BOILER)),
};
const HEAT_POINT_COUNT = 900;
const LOG_LENGTH = 0.62;
const LOG_THICK = 0.13;

/** 장작 i번째 슬롯의 위치와 방향(장작 축). 1단계는 원뿔형, 나머지는 층층이 교차 */
function getFireLogSlot(stage, i) {
  const layout = FIREBOX_LAYOUT[stage];
  const s = layout.logScale;
  if (stage === 1) {
    const ang = i * 2.4; // 황금각: 몇 개만 있어도 사방에 고르게 섬
    const lean = 0.62 + (i % 3) * 0.07;
    const r = 0.21 + (i % 3) * 0.035;
    return {
      pos: [Math.cos(ang) * r, 0.31, Math.sin(ang) * r],
      axis: [-Math.cos(ang) * Math.sin(lean), Math.cos(lean), -Math.sin(ang) * Math.sin(lean)],
    };
  }
  const perLayer = stage === 5 ? 4 : 3;
  const layer = Math.floor(i / perLayer);
  const k = [0, -1, 1, 2][i % perLayer] - (perLayer === 4 ? 0.5 : 0);
  const gap = (stage === 5 ? 0.2 : 0.17) * s;
  // 정면에서 길이가 보이도록 첫 층은 가로로 눕힘
  const a = (layer % 2 === 0 ? 0 : Math.PI * 0.5) + Math.sin(i * 12.9) * 0.14 + (stage === 3 ? 0 : 0.25);
  const dir = [Math.cos(a), Math.sin(a)];
  return {
    pos: [
      layout.bed[0] - dir[1] * k * gap,
      layout.bed[1] + 0.12 * layout.bedScale[1] + LOG_THICK * s * (0.5 + layer * 0.92),
      layout.bed[2] + dir[0] * k * gap,
    ],
    axis: [dir[0], Math.sin(i * 7.3) * 0.06, dir[1]],
  };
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
    this.renderer.toneMappingExposure = 1.28;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(PALETTE.fogColor, PALETTE.fogDensity);

    this.camera = new THREE.PerspectiveCamera(
      PLAYER.fov || 76,
      window.innerWidth / window.innerHeight,
      0.08,
      180
    );
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    // 1인칭 타격 & 보행 피드백 상태
    this.walkBobPhase = 0;
    this.swingAnim = {
      active: false,
      elapsed: 0,
      duration: getAxeSwingProfile(0).totalDuration,
      hitstopTimer: 0,
      isGlance: false,
      mode: 'overhead_strike',
      profile: getAxeSwingProfile(0),
    };
    this.pitchKick = 0;
    this.rollKick = 0;
    this.cameraTrauma = 0;
    this.shakeTime = 0;
    this.shakeStrength = 1.0;
    this.reduceFlash = false;
    this.fovPunch = 0;
    // 모탕 작업 모드: 시점 전환 진행도와 양손 도끼 자세
    this.workDip = 0;
    this.workRise = { pitch: 0, y: 0 };       // 충전하며 몸이 펴진 정도
    this.workPress = { t: Infinity, weight: 0 }; // 임팩트에 카메라가 아래로 눌렸다 복귀
    this.workNudge = 0;                       // 너무 빨리 뗐을 때 도끼가 들썩이는 남은 시간
    this.workBlend = 0;
    this.workYaw = 0;
    this.workLook = { yaw: 0, pitch: 0 };
    this.workLift = 0;  // 도끼를 들어 올린 정도 (충전 0~1)
    this.workReady = 0; // 0 = 대기 자세, 1 = 양손으로 쥐고 든 자세
    this.chopCam = { pitch: 0, y: 0 }; // 원목 토막내기의 체중 이동
    this.vertBlend = 0; // 0 = 대기 자세, 1 = 수직 강타 리그
    this.vertShoulders = new THREE.Vector3();
    this.vertSlide = 0; // 오른손이 자루 끝으로 미끄러진 정도
    this.pendingBursts = []; // 박힌 날이 빠질 때 터지는 톱밥 { t, run }
    this.workStrike = null; // { grade, t, impactAt, fromLift, tipY }
    this.focusZoom = 0;
    this._fallAxis = new THREE.Vector3();
    this._worldDt = 0;
    this.flyingFibers = []; // 막타에 끊어져 날아가는 섬유 가닥
    // 나무에 박힌 도끼: phase 'stuck' | 'pull' | 'release' | null
    this.fellAxe = { phase: null, t: 0, treeId: null, tug: null }; // tug: { t, n, need, side } 연타 잡아당김
    this.fellRoll = 0;
    this.fellYaw = 0;
    this.fellBlend = 0; // 0 = 대기 자세, 1 = 수평 스윙 자세
    this.stuckZoom = 0;
    this.splittingRounds = []; // 분할 직후 결 따라 벌어지는 중인 토막 메시
    this._baseFov = PLAYER.fov || 76;
    this._lastFov = this._baseFov;
    this._fpsSamples = 60;
    this.hearthFlareTimer = 0;
    this.feverParticleAccum = 0;
    this.fireboxDoorPivots = {};
    this.normalAccumSec = 0;
    this.steamAccumSec = 0;
    this.emberAccumSec = 0;
    this.elWorldFloatLayer = document.getElementById('world-float-layer');
    this.worldFloaters = [];
    this._projVec = new THREE.Vector3();
    this._tmpVec = new THREE.Vector3();
    this._overburnBlend = 0;
    this._fireHeat = 0;   // 화면 속 불꽃이 따라가는 화력
    this._draftBlend = 0; // 풀무질로 세진 바람
    this._rareFireBlend = 0;
    this._overburnFlameBlue = new THREE.Color(0xdcf4ff);
    this._overburnFlameGold = new THREE.Color(0xfff6b8);
    this._overburnLightCol = new THREE.Color(0xe6f6ff);
    this._hearthLightBaseCol = new THREE.Color(PALETTE.hearthPointLight);
    this._tmpColA = new THREE.Color();
    this._sharedResources = new Set();
    this.fireboxLiningMats = [];
    this.smolderSmokeAccum = 0;
    this.valveSteamAccum = 0;
    this.oxygenOpen = 0;
    this._logCol = new THREE.Color();
    this._logUp = new THREE.Vector3(0, 1, 0);
    this._logAxis = new THREE.Vector3();
    this.hearthGlbLoaded = {};
    this.hearthGlbEmissiveMats = {};
    this.axeGlbLoaded = {};
    this.axeGlbGroups = {};
    this.axeGlbMaterials = {};
    this.flameShaders = [];
    this.flameSparks = [];

    this._initSkyAndLights();
    this._initTerrainAndSnowMesh();
    this._initStaticScenery();
    this._initHearthStages();
    this._loadHearthGlbModels();
    this.beaverView = new BeaverView(this);
    this._initChoppingBlockBase();
    this._initFirstPersonViewmodels();
    this._initEntityContainers();
    this._initWoodPiecePool();
    this._initParticlePool();
    this._initShockwave();

    this.syncSnowMesh(true);
    this.syncCameraAndViewmodels(0);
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
    this.scene.add(
      new THREE.Mesh(
        skyGeom,
        new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false })
      )
    );

    this.scene.add(new THREE.HemisphereLight(PALETTE.hemiSky, PALETTE.hemiGround, 1.3));

    this.sunLight = new THREE.DirectionalLight(PALETTE.sunColor, 1.85);
    this.sunLight.position.set(18, 19, 15);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 82;
    const d = 26;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0006;
    this.sunLight.shadow.intensity = 0.74; // 그림자를 완전 검정이 아닌 눈 반사광이 섞인 푸른 회색으로
    this.sunLight.shadow.radius = 3;
    this.scene.add(this.sunLight);

    // 그림자 뒤편을 부드럽게 살려주는 황혼 보조 림라이트 (그림자 없음)
    this.rimLight = new THREE.DirectionalLight(0xffbe88, 0.52);
    this.rimLight.position.set(-14, 11, -16);
    this.scene.add(this.rimLight);

    this.hearthLight = new THREE.PointLight(PALETTE.hearthPointLight, 4.2, 20, 1.45);
    this.hearthLight.position.set(WORLD.hearthPos.x, 1.35, WORLD.hearthPos.z);
    this.hearthLight.castShadow = true;
    this.hearthLight.shadow.bias = -0.001;
    this.hearthLight.shadow.intensity = 0.55; // 화로 불빛 그림자가 앞마당을 검게 뒤덮지 않게
    this.scene.add(this.hearthLight);
  }

  _initTerrainAndSnowMesh() {
    const segs = WORLD.gridSegments;
    const size = WORLD.fieldSize;

    // 1. 해빙 후 드러나는 젖은 어두운 흙바닥 (#2B211A ~ #3E2F23)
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
      sPos.setY(i, getGroundElevation(x, z));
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

    // 2. 실시간 96x96 SnowGrid 높이맵 (0.72m 이상 깊은 눈벽은 1인칭 시점에서 허리~가슴 높이로 솟아보임)
    this.snowGeom = new THREE.PlaneGeometry(size, size, segs, segs);
    this.snowGeom.rotateX(-Math.PI * 0.5);
    const snowCount = this.snowGeom.attributes.position.count;
    this.snowGroundBaseY = new Float32Array(snowCount);
    for (let i = 0; i < snowCount; i++) {
      const x = this.snowGeom.attributes.position.getX(i);
      const z = this.snowGeom.attributes.position.getZ(i);
      this.snowGroundBaseY[i] = getGroundElevation(x, z);
    }

    this.snowGeom.setAttribute('color', new THREE.BufferAttribute(new Float32Array(snowCount * 3), 3));
    this._snowVisitStamp = new Uint32Array(snowCount);
    this._snowStampId = 0;
    this.snowMesh = new THREE.Mesh(
      this.snowGeom,
      this._matteMat(0xffffff, { roughness: 0.88, metalness: 0.05, vertexColors: true })
    );
    this.snowMesh.castShadow = true;
    this.snowMesh.receiveShadow = true;
    this.scene.add(this.snowMesh);

    this._initThawedGroundDetails();
  }

  _initThawedGroundDetails() {
    // 해빙 후 드러나는 지면에 자갈·솔잎·젖은 땅 패치를 경량 InstancedMesh로 배치
    const hash = (seed) => {
      const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
      return s - Math.floor(s);
    };
    const isBlockedPropSpot = (x, z) => {
      if (Math.hypot(x - WORLD.hearthPos.x, z - WORLD.hearthPos.z) < 1.35) return true;
      if (Math.hypot(x - WORLD.cabinPos.x, z - WORLD.cabinPos.z) < 2.75) return true;
      if (Math.hypot(x - WORLD.blockPos.x, z - WORLD.blockPos.z) < 1.05) return true;
      if (Math.hypot(x - WORLD.anvilPos.x, z - WORLD.anvilPos.z) < 1.35) return true;
      return false;
    };

    const dummy = new THREE.Object3D();
    const colorTmp = new THREE.Color();

    const sampleDetailRadius = (ratio, minInner, innerSpan, midStart, midSpan, outerStart, outerSpan, u) => {
      if (ratio < 0.15) return minInner + Math.sqrt(u) * innerSpan;
      if (ratio < 0.40) return midStart + Math.sqrt(u) * midSpan;
      return outerStart + Math.sqrt(u) * outerSpan;
    };

    // 1) 작은 자갈/돌멩이 (260개 — 초기 해빙 반경 & 앞마당 포함 전 구역 분배)
    const pebbleCount = 260;
    const pebbleGeom = new THREE.DodecahedronGeometry(0.095, 0);
    const pebbleMat = this._matteMat(0xffffff, { roughness: 0.94, metalness: 0.04 });
    const pebbleInst = new THREE.InstancedMesh(pebbleGeom, pebbleMat, pebbleCount);
    pebbleInst.receiveShadow = true;
    let placed = 0;
    let cursor = 1;
    while (placed < pebbleCount && cursor < 3000) {
      const r = sampleDetailRadius(placed / pebbleCount, 1.4, 2.4, 3.5, 5.8, 9.0, 26.0, hash(cursor * 3 + 1));
      const ang = hash(cursor * 3 + 2) * Math.PI * 2;
      const x = Math.cos(ang) * r;
      const z = Math.sin(ang) * r;
      cursor++;
      if (isBlockedPropSpot(x, z)) continue;
      const gy = getGroundElevation(x, z);
      const sx = 0.72 + hash(cursor * 5 + 1) * 0.95;
      const sy = 0.38 + hash(cursor * 5 + 2) * 0.34;
      const sz = 0.72 + hash(cursor * 5 + 3) * 0.95;
      dummy.position.set(x, gy + 0.025, z);
      dummy.rotation.set(hash(cursor * 7) * 0.4, hash(cursor * 7 + 1) * Math.PI * 2, hash(cursor * 7 + 2) * 0.4);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      pebbleInst.setMatrixAt(placed, dummy.matrix);
      const tone = hash(cursor * 11);
      colorTmp.setHex(tone < 0.34 ? 0x73777c : (tone < 0.68 ? 0x5c4f43 : 0x86817a));
      pebbleInst.setColorAt(placed, colorTmp);
      placed++;
    }
    pebbleInst.count = placed;
    pebbleInst.instanceMatrix.needsUpdate = true;
    if (pebbleInst.instanceColor) pebbleInst.instanceColor.needsUpdate = true;
    this.scene.add(pebbleInst);

    // 2) 떨어진 솔잎/잔가지 (300개)
    const needleCount = 300;
    const needleGeom = new THREE.BoxGeometry(0.32, 0.028, 0.065);
    const needleMat = this._matteMat(0xffffff, { roughness: 0.95, metalness: 0.02 });
    const needleInst = new THREE.InstancedMesh(needleGeom, needleMat, needleCount);
    placed = 0;
    cursor = 3000;
    while (placed < needleCount && cursor < 7000) {
      const r = sampleDetailRadius(placed / needleCount, 1.45, 2.35, 3.5, 5.8, 9.0, 26.0, hash(cursor * 3 + 1));
      const ang = hash(cursor * 3 + 2) * Math.PI * 2;
      const x = Math.cos(ang) * r;
      const z = Math.sin(ang) * r;
      cursor++;
      if (isBlockedPropSpot(x, z)) continue;
      const gy = getGroundElevation(x, z);
      dummy.position.set(x, gy + 0.018, z);
      dummy.rotation.set(0.03 * (hash(cursor) - 0.5), hash(cursor * 7 + 1) * Math.PI * 2, 0.03 * (hash(cursor + 3) - 0.5));
      dummy.scale.set(0.75 + hash(cursor * 5) * 0.9, 1, 0.75 + hash(cursor * 5 + 1) * 0.6);
      dummy.updateMatrix();
      needleInst.setMatrixAt(placed, dummy.matrix);
      const tone = hash(cursor * 13);
      colorTmp.setHex(tone < 0.45 ? 0x6b4d33 : (tone < 0.8 ? 0x425233 : 0x7a6345));
      needleInst.setColorAt(placed, colorTmp);
      placed++;
    }
    needleInst.count = placed;
    needleInst.instanceMatrix.needsUpdate = true;
    if (needleInst.instanceColor) needleInst.instanceColor.needsUpdate = true;
    this.scene.add(needleInst);

    // 3) 젖은 흙 얼룩 패치 (110개)
    const patchCount = 110;
    const patchGeom = new THREE.CircleGeometry(0.68, 8);
    patchGeom.rotateX(-Math.PI * 0.5);
    const patchMat = this._matteMat(0x1e150f, {
      roughness: 0.42,
      metalness: 0.08,
      transparent: true,
      opacity: 0.62,
    });
    patchMat.depthWrite = false;
    const patchInst = new THREE.InstancedMesh(patchGeom, patchMat, patchCount);
    placed = 0;
    cursor = 7000;
    while (placed < patchCount && cursor < 10500) {
      const r = sampleDetailRadius(placed / patchCount, 1.45, 2.35, 3.5, 5.8, 9.0, 23.0, hash(cursor * 3 + 1));
      const ang = hash(cursor * 3 + 2) * Math.PI * 2;
      const x = Math.cos(ang) * r;
      const z = Math.sin(ang) * r;
      cursor++;
      if (isBlockedPropSpot(x, z)) continue;
      const gy = getGroundElevation(x, z);
      dummy.position.set(x, gy + 0.022, z);
      dummy.rotation.set(0, hash(cursor * 7 + 1) * Math.PI * 2, 0);
      dummy.scale.set(0.75 + hash(cursor * 5) * 1.15, 1, 0.7 + hash(cursor * 5 + 2) * 1.05);
      dummy.updateMatrix();
      patchInst.setMatrixAt(placed, dummy.matrix);
      placed++;
    }
    patchInst.count = placed;
    patchInst.instanceMatrix.needsUpdate = true;
    this.scene.add(patchInst);
  }

  syncSnowMesh(forceNormals = false) {
    const grid = this.game.snowGrid;
    if (!grid.anyDirty && !forceNormals) return;

    const posAttr = this.snowGeom.attributes.position;
    const colAttr = this.snowGeom.attributes.color;
    const snowSun = new THREE.Color(PALETTE.snowSun);
    const snowShadow = new THREE.Color(PALETTE.snowShadow);
    const wallTint = new THREE.Color(PALETTE.snowWallTint);
    const wetEdge = new THREE.Color(PALETTE.snowWetEdge);
    const tmp = new THREE.Color();

    const indices = forceNormals || grid.dirtyIndices.length > 2000 ? null : grid.dirtyIndices;
    const total = posAttr.count;
    const cols = grid.cols;
    const rows = grid.rows;

    const smoothstep = (edge0, edge1, x) => {
      const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
      return t * t * (3 - 2 * t);
    };

    const updateOne = (i) => {
      const dRaw = grid.depth[i];
      const dSmooth = grid.getSmoothedDepthAtIndex(i);
      const baseY = this.snowGroundBaseY[i];
      if (dRaw <= 0.01 && dSmooth <= 0.025) {
        posAttr.setY(i, baseY - 0.1);
        colAttr.setXYZ(i, wetEdge.r * 0.6, wetEdge.g * 0.6, wetEdge.b * 0.6);
      } else {
        // 1-pass 가중 스무딩 + 연속 보간으로 해빙 경계 눈벽을 둥근 설원 둔덕 형태로 완화
        const wallScale = 1.0 + 0.42 * smoothstep(0.45, 1.05, dSmooth);
        const edgeDip = dSmooth < 0.16 ? (1 - dSmooth / 0.16) * -0.07 : 0;
        const visualHeight = dSmooth * wallScale + edgeDip;
        posAttr.setY(i, baseY + visualHeight);
        if (dSmooth < 0.22) {
          tmp.copy(wetEdge).lerp(snowSun, Math.min(1, dSmooth / 0.22));
        } else if (dSmooth < SNOW_BARRIER_DEPTH) {
          tmp.copy(snowSun);
        } else {
          const wallShade = Math.min(1, (dSmooth - SNOW_BARRIER_DEPTH) / 3.5);
          tmp.copy(wallTint).lerp(snowShadow, wallShade * 0.36);
        }
        colAttr.setXYZ(i, tmp.r, tmp.g, tmp.b);
      }
    };

    if (!indices || indices.length === 0) {
      for (let i = 0; i < total; i++) updateOne(i);
    } else {
      this._snowStampId = (this._snowStampId + 1) >>> 0;
      if (this._snowStampId === 0) {
        this._snowVisitStamp.fill(0);
        this._snowStampId = 1;
      }
      const stamp = this._snowStampId;
      for (let k = 0; k < indices.length; k++) {
        const idx = indices[k];
        const r0 = Math.floor(idx / cols);
        const c0 = idx % cols;
        for (let dr = -1; dr <= 1; dr++) {
          const rr = r0 + dr;
          if (rr < 0 || rr >= rows) continue;
          const rowOff = rr * cols;
          for (let dc = -1; dc <= 1; dc++) {
            const cc = c0 + dc;
            if (cc < 0 || cc >= cols) continue;
            const ni = rowOff + cc;
            if (this._snowVisitStamp[ni] !== stamp) {
              this._snowVisitStamp[ni] = stamp;
              updateOne(ni);
            }
          }
        }
      }
    }

    grid.dirtyIndices.length = 0;
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    grid.anyDirty = false;

    if (forceNormals) {
      this.snowGeom.computeVertexNormals();
    }
  }

  _initStaticScenery() {
    // 1. 산장 (Cabin)
    const cabin = new THREE.Group();
    cabin.position.set(WORLD.cabinPos.x, getGroundElevation(WORLD.cabinPos.x, WORLD.cabinPos.z), WORLD.cabinPos.z);
    cabin.rotation.y = Math.PI;

    const wallMat = this._matteMat(0x463224, { roughness: 0.93 });
    const roofSnowMat = this._matteMat(PALETTE.snowSun, { roughness: 0.87 });
    const stoneChimneyMat = this._matteMat(PALETTE.graniteStone, { roughness: 0.92 });
    const warmWindowMat = this._matteMat(0xffbe55, {
      emissive: 0xff9422,
      emissiveIntensity: 1.6,
      roughness: 0.4,
    });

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

    const win = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.78), warmWindowMat);
    win.position.set(0.7, 1.5, 1.82);
    cabin.add(win);

    this.scene.add(cabin);

    // 2. Zone 1~4 설산 랜드마크 (장작 창고, 계곡 목교, 옛 폐광 입구, 산림 관리소)
    const timberMat = this._matteMat(0x523926, { roughness: 0.92 });
    const darkRoofMat = this._matteMat(0x3a2c22, { roughness: 0.92 });
    const railIronMat = this._matteMat(0x56616c, { roughness: 0.82, metalness: 0.16 });

    // Zone 1 장작 창고 (Woodshed)
    const woodshed = new THREE.Group();
    woodshed.position.set(WORLD.woodshedPos.x, getGroundElevation(WORLD.woodshedPos.x, WORLD.woodshedPos.z), WORLD.woodshedPos.z);
    woodshed.rotation.y = -0.32;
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
    this.scene.add(woodshed);

    // Zone 2 계곡 목교 (Timber Bridge / Posts)
    const bridge = new THREE.Group();
    bridge.position.set(WORLD.bridgePos.x, getGroundElevation(WORLD.bridgePos.x, WORLD.bridgePos.z), WORLD.bridgePos.z);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.18, 4.2), timberMat);
    deck.position.y = 0.12;
    deck.receiveShadow = true;
    bridge.add(deck);
    for (const sx of [-1.55, 1.55]) {
      for (const sz of [-1.6, 0, 1.6]) {
        const bp = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.05, 0.16), timberMat);
        bp.position.set(sx, 0.56, sz);
        bp.castShadow = true;
        bridge.add(bp);
      }
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 3.6), timberMat);
      rail.position.set(sx, 0.98, 0);
      bridge.add(rail);
    }
    this.scene.add(bridge);

    // Zone 3 옛 폐광 입구 & 철길 (Old Mine Portal & Rails)
    const mine = new THREE.Group();
    mine.position.set(WORLD.minePos.x, getGroundElevation(WORLD.minePos.x, WORLD.minePos.z), WORLD.minePos.z);
    mine.rotation.y = 0.42;
    const rockArchMat = this._matteMat(0x4b5159, { roughness: 0.93 });
    const caveVoidMat = this._matteMat(0x16191e, { roughness: 0.98 });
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
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 4.6), railIronMat);
      rail.position.set(rx, 0.06, 2.1);
      mine.add(rail);
    }
    this.scene.add(mine);

    // Zone 3 산림 관리소 폐허 (Ranger Outpost)
    const outpost = new THREE.Group();
    outpost.position.set(WORLD.outpostPos.x, getGroundElevation(WORLD.outpostPos.x, WORLD.outpostPos.z), WORLD.outpostPos.z);
    outpost.rotation.y = -0.45;
    const opBody = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.1, 2.8), wallMat);
    opBody.position.y = 1.05;
    opBody.castShadow = true;
    const opRoof = new THREE.Mesh(new THREE.ConeGeometry(2.6, 1.4, 4), roofSnowMat);
    opRoof.position.y = 2.75;
    opRoof.rotation.y = Math.PI * 0.25;
    outpost.add(opBody, opRoof);
    this.scene.add(outpost);

    // 3. 원경 산문 협곡 & 동적 만년설 빙벽 (Zone 4 해빙 연동)
    const gateGroup = new THREE.Group();
    gateGroup.position.set(WORLD.gatePos.x, getGroundElevation(WORLD.gatePos.x, WORLD.gatePos.z), WORLD.gatePos.z);

    const pillarMat = this._matteMat(0x505a66, { roughness: 0.92 });
    this.gateIceWallMat = this._matteMat(0xa8cbe8, {
      roughness: 0.62,
      metalness: 0.12,
      transparent: true,
      opacity: 0.92,
    });

    const leftPillar = new THREE.Mesh(new THREE.BoxGeometry(4.8, 14, 4.8), pillarMat);
    leftPillar.position.set(-6.5, 6.0, 0);
    gateGroup.add(leftPillar);

    const rightPillar = new THREE.Mesh(new THREE.BoxGeometry(4.8, 14, 4.8), pillarMat);
    rightPillar.position.set(6.5, 6.0, 0);
    gateGroup.add(rightPillar);

    const arch = new THREE.Mesh(new THREE.BoxGeometry(18.5, 2.6, 5.0), pillarMat);
    arch.position.set(0, 13.0, 0);
    gateGroup.add(arch);

    this.gateIceWallMesh = new THREE.Mesh(new THREE.BoxGeometry(8.8, 11.2, 3.0), this.gateIceWallMat);
    this.gateIceWallMesh.position.set(0, 5.4, 0.2);
    gateGroup.add(this.gateIceWallMesh);

    this.scene.add(gateGroup);
  }

  _initHearthStages() {
    this.hearthRoot = new THREE.Group();
    this.hearthRoot.position.set(WORLD.hearthPos.x, getGroundElevation(WORLD.hearthPos.x, WORLD.hearthPos.z) + 0.02, WORLD.hearthPos.z);
    this.scene.add(this.hearthRoot);

    const charWoodMat = this._matteMat(0x2a1d17, { roughness: 0.95 });
    const stoneMat = this._matteMat(PALETTE.graniteStone, { roughness: 0.91 });
    const castIronMat = this._matteMat(0x2c3137, { roughness: 0.84, metalness: 0.16 });
    const copperMat = this._matteMat(0x9e5834, { roughness: 0.84, metalness: 0.16 });
    this._initHeatPoints();
    this.ironHeat = getHeatRatio(this.game.state.hearth);
    this.redHotParts = [];
    this._redHotColor = { value: new THREE.Color(0) };
    const hotIron = {};
    for (const s of [3, 4, 5]) hotIron[s] = this._makeRedHot(s, castIronMat.clone());
    const moltenMat = this._matteMat(PALETTE.fireMid, {
      emissive: PALETTE.fireMid,
      emissiveIntensity: 2.1,
      roughness: 0.4,
    });
    this.moltenMat = moltenMat;
    this._moltenBaseCol = new THREE.Color(PALETTE.fireMid);
    this._moltenBaseEmissive = new THREE.Color(PALETTE.fireMid);

    // 붉게 달아오른 바닥 숯불 엠버 층
    this.emberBedGroup = new THREE.Group();
    this.emberMats = [];
    this._emberBaseEmissives = [];
    const emberSpecs = [
      [0.0, 0.09, 0.0, 0.22, 0xff4d12],
      [-0.18, 0.08, 0.12, 0.16, 0xff6b1a],
      [0.19, 0.08, -0.1, 0.17, 0xff4d12],
      [-0.1, 0.11, -0.17, 0.15, 0xffb703],
      [0.13, 0.1, 0.18, 0.14, 0xff6b1a],
    ];
    for (const [ex, ey, ez, er, ecol] of emberSpecs) {
      const mat = this._matteMat(0x2d140c, {
        emissive: ecol,
        emissiveIntensity: 1.5,
        roughness: 0.78,
      });
      const chunk = new THREE.Mesh(new THREE.DodecahedronGeometry(er, 0), mat);
      chunk.position.set(ex, ey, ez);
      chunk.scale.set(1.25, 0.55, 1.1);
      chunk.rotation.set(ex * 3, ez * 4, ex + ez);
      this.emberBedGroup.add(chunk);
      this.emberMats.push(mat);
      this._emberBaseEmissives.push(new THREE.Color(ecol));
    }
    this.hearthRoot.add(this.emberBedGroup);

    // 전 단계(Stage 1~5) 공용 GLSL 스타일라이즈드 활활 타오르는 화염 + 다이아몬드 불티 시스템
    this._createStylizedFlameSystem();

    this.stageMeshes = {};

    const s1 = new THREE.Group();
    for (let i = 0; i < 6; i++) {
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.065, 0.5, 6), charWoodMat);
      const ang = (i / 6) * Math.PI * 2;
      stick.position.set(Math.cos(ang) * 0.4, 0.07, Math.sin(ang) * 0.4);
      stick.rotation.set(0, -ang, 1.42);
      stick.castShadow = true;
      s1.add(stick);
    }
    this.stageMeshes[1] = s1;
    this.hearthRoot.add(s1);

    const s2 = new THREE.Group();
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.26, 0), stoneMat);
      rock.position.set(Math.cos(ang) * 0.82, 0.2, Math.sin(ang) * 0.82);
      rock.scale.set(1.15, 0.85 + (i % 3) * 0.18, 1.05);
      rock.rotation.y = ang;
      rock.castShadow = true;
      s2.add(rock);
    }
    s2.visible = false;
    this.stageMeshes[2] = s2;
    this.hearthRoot.add(s2);

    // Stage 3: 주철 난로 (다리 4개 + 무쇠 본체 + 격자 화구 + 연통)
    const s3 = new THREE.Group();
    for (const [lx, lz] of [[-0.52, -0.52], [0.52, -0.52], [-0.52, 0.52], [0.52, 0.52]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.28, 0.14), hotIron[3]);
      leg.position.set(lx, 0.14, lz);
      s3.add(leg);
    }
    const stoveBody = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.86, 1.32, 10), hotIron[3]);
    stoveBody.position.y = 0.86;
    stoveBody.castShadow = true;
    const stoveCap = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.78, 0.28, 10), hotIron[3]);
    stoveCap.position.y = 1.62;
    const stovePipe = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 2.5, 8), hotIron[3]);
    stovePipe.position.set(-0.24, 2.45, -0.24);
    stovePipe.castShadow = true;
    const fireboxGlow = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.42, 0.18), moltenMat);
    fireboxGlow.position.set(0.32, 0.76, 0.74);
    fireboxGlow.rotation.y = 0.4;
    const door3Pivot = new THREE.Group();
    door3Pivot.position.set(0.03, 0.76, 0.87);
    const door3Panel = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.44, 0.06), hotIron[3]);
    door3Panel.position.set(0.32, 0, 0);
    const door3Handle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.08), copperMat);
    door3Handle.position.set(0.56, 0, 0.04);
    door3Pivot.add(door3Panel, door3Handle);
    door3Pivot.rotation.y = 0.4;
    this.fireboxDoorPivots[3] = { pivot: door3Pivot, baseRotY: 0.4 };
    s3.add(stoveBody, stoveCap, stovePipe, fireboxGlow, door3Pivot);
    s3.visible = false;
    this.stageMeshes[3] = s3;
    this.hearthRoot.add(s3);

    // Stage 4: 야외 단조 용광로 (벽돌/석재 돔 + 용탕 도가니 + 개폐형 화구 문)
    const s4 = new THREE.Group();
    const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.28, 1.95, 10), stoneMat);
    dome.position.y = 0.98;
    dome.castShadow = true;
    const domeChimney = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.52, 1.3, 8), stoneMat);
    domeChimney.position.y = 2.45;
    domeChimney.castShadow = true;
    const furnaceMouth = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.56, 0.28), moltenMat);
    furnaceMouth.position.set(0.45, 0.65, 1.02);
    furnaceMouth.rotation.y = 0.42;
    const door4Pivot = new THREE.Group();
    door4Pivot.position.set(0.09, 0.65, 1.18);
    const door4Panel = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.58, 0.07), hotIron[4]);
    door4Panel.position.set(0.38, 0, 0);
    const door4Handle = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.18, 0.09), copperMat);
    door4Handle.position.set(0.66, 0, 0.04);
    door4Pivot.add(door4Panel, door4Handle);
    door4Pivot.rotation.y = 0.42;
    this.fireboxDoorPivots[4] = { pivot: door4Pivot, baseRotY: 0.42 };
    const crucible = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.3, 0.48, 8), moltenMat);
    crucible.position.set(1.18, 0.32, 0.55);
    s4.add(dome, domeChimney, furnaceMouth, door4Pivot, crucible);
    s4.visible = false;
    this.stageMeshes[4] = s4;
    this.hearthRoot.add(s4);

    // 전 단계 상시 노출 3D '강화소(나무 지붕/작업대 + 무쇠 모루 + 도구 거치대 + 랜턴 불빛)' (WORLD.anvilPos)
    const anvilGy = getGroundElevation(WORLD.anvilPos.x, WORLD.anvilPos.z);
    this.anvilGroup = new THREE.Group();
    this.anvilGroup.position.set(WORLD.anvilPos.x, anvilGy, WORLD.anvilPos.z);
    this.anvilGroup.rotation.y = 0.42;

    const benchTimberMat = this._matteMat(0x5c3e2a, { roughness: 0.91 });
    const benchTopMat = this._matteMat(0x7c5333, { roughness: 0.87 });
    const rackWoodMat = this._matteMat(0x472f20, { roughness: 0.93 });
    const roofTimberMat = this._matteMat(0x4e3525, { roughness: 0.92 });
    const roofSnowCapMat = this._matteMat(PALETTE.snowSun, { roughness: 0.88 });
    const lanternGlowMat = this._matteMat(PALETTE.goldenResin, {
      roughness: 0.25,
      emissive: PALETTE.goldenResin,
      emissiveIntensity: 1.85,
    });

    // 1) 나무 기둥 4개 + 지붕 + 눈 덮인 처마
    for (const [px, pz] of [[-0.92, -0.66], [0.92, -0.66], [-0.92, 0.66], [0.92, 0.66]]) {
      const h = pz < 0 ? 2.15 : 2.35;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, h, 0.12), rackWoodMat);
      post.position.set(px, h * 0.5, pz);
      post.castShadow = true;
      this.anvilGroup.add(post);
    }
    const roofGroup = new THREE.Group();
    roofGroup.position.set(0, 2.28, 0);
    roofGroup.rotation.x = 0.14;
    const roofBoard = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.14, 1.72), roofTimberMat);
    roofBoard.castShadow = true;
    const roofSnow = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.08, 1.56), roofSnowCapMat);
    roofSnow.position.y = 0.1;
    roofGroup.add(roofBoard, roofSnow);
    this.anvilGroup.add(roofGroup);

    // 2) 중앙 목재 작업대 (좌측)
    const tableTop = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.12, 0.68), benchTopMat);
    tableTop.position.set(-0.3, 0.78, -0.14);
    tableTop.castShadow = true;
    tableTop.receiveShadow = true;
    this.anvilGroup.add(tableTop);
    for (const [lx, lz] of [[-0.78, -0.4], [0.18, -0.4], [-0.78, 0.12], [0.18, 0.12]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.74, 0.1), benchTimberMat);
      leg.position.set(lx, 0.37, lz);
      leg.castShadow = true;
      this.anvilGroup.add(leg);
    }
    const blueprint = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.02, 0.32), this._matteMat(0xdce6f2));
    blueprint.position.set(-0.42, 0.85, -0.12);
    blueprint.rotation.y = 0.18;
    const tongs = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, 0.08), castIronMat);
    tongs.position.set(-0.02, 0.86, -0.05);
    tongs.rotation.y = -0.35;
    this.anvilGroup.add(blueprint, tongs);

    // 3) 뒷면 도구 거치대 & 여분 도끼
    const rackBar = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.08, 0.08), rackWoodMat);
    rackBar.position.set(0, 1.52, -0.62);
    const spareAxeHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.68, 6), benchTopMat);
    spareAxeHandle.position.set(-0.42, 1.38, -0.56);
    spareAxeHandle.rotation.z = 0.18;
    const spareAxeHead = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.11, 0.04), castIronMat);
    spareAxeHead.position.set(-0.49, 1.62, -0.56);
    this.anvilGroup.add(rackBar, spareAxeHandle, spareAxeHead);

    // 4) 우측 전면 무쇠 모루 & 망치
    const anvilSubGroup = new THREE.Group();
    anvilSubGroup.position.set(0.56, 0, 0.22);
    const anvilStump = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, 0.48, 10), charWoodMat);
    anvilStump.position.y = 0.24;
    anvilStump.castShadow = true;
    const anvilBody = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.22, 0.32), castIronMat);
    anvilBody.position.y = 0.59;
    anvilBody.castShadow = true;
    const anvilHorn = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.32, 6), castIronMat);
    anvilHorn.rotation.z = Math.PI * 0.5;
    anvilHorn.position.set(-0.42, 0.61, 0);
    const hammerHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.42, 6), this._matteMat(0x7c5333));
    hammerHandle.position.set(0.12, 0.76, 0.06);
    hammerHandle.rotation.z = 0.85;
    const hammerHead = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.1), castIronMat);
    hammerHead.position.set(-0.04, 0.84, 0.06);
    anvilSubGroup.add(anvilStump, anvilBody, anvilHorn, hammerHandle, hammerHead);
    this.anvilGroup.add(anvilSubGroup);

    // 5) 처마 앞 작은 랜턴 & 따뜻한 안내 점광원
    const lanternChain = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.28, 5), castIronMat);
    lanternChain.position.set(-0.82, 2.08, 0.68);
    const lanternCap = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.1, 6), castIronMat);
    lanternCap.position.set(-0.82, 1.94, 0.68);
    const lanternGlass = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.18, 0.14), lanternGlowMat);
    lanternGlass.position.set(-0.82, 1.82, 0.68);
    const forgeLight = new THREE.PointLight(PALETTE.goldenResin, 1.45, 7.5, 1.8);
    forgeLight.position.set(-0.82, 1.78, 0.68);
    this.anvilGroup.add(lanternChain, lanternCap, lanternGlass, forgeLight);

    this.anvilGroup.visible = true;
    this.scene.add(this.anvilGroup);

    // Stage 5: 산업용 증기 보일러 용광로 (압력 탱크 + 구리 파이프라인 + 압력계 + 붉은 화구)
    const s5 = new THREE.Group();
    const boilerTank = new THREE.Group();
    const mouthHalf = 0.46; // 화구가 뚫린 앞면의 반각 (rad)
    for (const [y0, y1, open] of [[0, 0.34, false], [0.34, 1.04, true], [1.04, 2.75, false]]) {
      const radiusAt = (y) => 1.24 - (0.06 * y) / 2.75;
      const ring = new THREE.Mesh(
        open
          ? new THREE.CylinderGeometry(radiusAt(y1), radiusAt(y0), y1 - y0, 12, 1, true, mouthHalf, Math.PI * 2 - mouthHalf * 2)
          : new THREE.CylinderGeometry(radiusAt(y1), radiusAt(y0), y1 - y0, 12),
        hotIron[5]
      );
      ring.position.y = (y0 + y1) * 0.5;
      ring.castShadow = true;
      boilerTank.add(ring);
    }
    const boilerStack = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.34, 0.95, 8), hotIron[5]);
    boilerStack.position.y = 4.1;
    boilerStack.castShadow = true;
    const boilerDome = new THREE.Mesh(new THREE.SphereGeometry(1.18, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), hotIron[5]);
    boilerDome.position.y = 2.75;
    const pipeRing = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.11, 6, 14), copperMat);
    pipeRing.rotation.x = Math.PI * 0.5;
    pipeRing.position.y = 1.65;
    const pipeSide = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 2.4, 8), copperMat);
    pipeSide.position.set(1.22, 1.4, 0.25);
    const gauge = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.1, 10), this._matteMat(0xfff3b0, { emissive: 0xffb703, emissiveIntensity: 0.5 }));
    gauge.rotation.x = Math.PI * 0.5;
    gauge.position.set(0.3, 2.15, 1.18);
    s5.add(
      boilerTank, boilerDome, boilerStack, pipeRing, pipeSide, gauge,
      this._buildFirebox(5, { width: 1.04, height: 0.66, depth: 1.25, x: 0, y: 0.36, z: 1.2 }, hotIron[5], copperMat)
    );
    s5.scale.setScalar(BOILER);
    s5.visible = false;
    this.stageMeshes[5] = s5;
    this.hearthRoot.add(s5);

    // heat_radius 업그레이드 진화용 복사열 반사판 (화구 문 180° 반대편인 열원 뒤편 -Z 쪽 배치)
    this.heatReflectorGroup = new THREE.Group();
    this.heatReflectorGroup.rotation.y = 0.34;
    this.reflectorPanels = [];
    const reflectorMats = [0x8f5635, 0xa9683f, 0xc07d4e].map((color) => {
      const mat = this._matteMat(color, { roughness: 0.46, metalness: 0.3 });
      mat.side = THREE.DoubleSide;
      return mat;
    });
    // 위로 갈수록 화덕 쪽으로 오므라드는 세 단 (아래 반지름, 위 반지름)
    const reflectorTiers = [[1.56, 1.6], [1.6, 1.55], [1.55, 1.43]];
    const buildReflector = (midAngle, arc) => {
      const panel = new THREE.Group();
      reflectorTiers.forEach(([rBottom, rTop], i) => {
        const sheet = new THREE.Mesh(
          new THREE.CylinderGeometry(rTop, rBottom, 0.19, 10, 1, true, midAngle - arc * 0.5, arc),
          reflectorMats[i]
        );
        sheet.position.y = 0.27 + i * 0.2;
        sheet.castShadow = true;
        panel.add(sheet);
      });
      for (const side of [-1, 1]) {
        const a = midAngle + side * arc * 0.4;
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.78, 0.05), castIronMat);
        post.position.set(Math.sin(a) * 1.64, 0.38, Math.cos(a) * 1.64);
        post.rotation.y = a;
        const foot = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, 0.36), castIronMat);
        foot.position.set(Math.sin(a) * 1.7, 0.03, Math.cos(a) * 1.7);
        foot.rotation.y = a;
        panel.add(post, foot);
      }
      panel.visible = false;
      return panel;
    };
    // Lv6: 윗단을 감싸는 무쇠 테두리
    const reflectorRim = new THREE.Mesh(new THREE.TorusGeometry(1.43, 0.026, 5, 28, 2.4), castIronMat);
    reflectorRim.rotation.set(-Math.PI * 0.5, 0, Math.PI * 0.5 - 1.2);
    reflectorRim.position.y = 0.77;
    reflectorRim.visible = false;
    this.reflectorPanels.push(
      buildReflector(Math.PI, 0.86),
      buildReflector(Math.PI + 0.82, 0.74),
      buildReflector(Math.PI - 0.82, 0.74),
      reflectorRim
    );
    this.heatReflectorGroup.add(...this.reflectorPanels);
    this.hearthRoot.add(this.heatReflectorGroup);

    // 1~2단계 열원 옆 저폴리 풀무(Bellows) 오브젝트 (화덕 좌측 -X, 송풍 노즐이 열원 중심을 향함)
    const bOff = WORLD.bellowsOffset || { x: -1.38, z: 0.38 };
    this.bellowsGroup = new THREE.Group();
    this.bellowsGroup.position.set(bOff.x, 0, bOff.z);
    this.bellowsGroup.rotation.y = Math.atan2(bOff.z, -bOff.x);

    const bellowsWoodMat = this._matteMat(0x6e472b, { roughness: 0.88 });
    const bellowsLeatherMat = this._matteMat(0x522e22, { roughness: 0.92 });
    const bellowsBrassMat = copperMat;

    // 목재 받침대 다리 2쌍 + 크래들
    for (const [lx, lz] of [[-0.22, -0.18], [-0.22, 0.18], [0.16, -0.16], [0.16, 0.16]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.44, 0.08), bellowsWoodMat);
      leg.position.set(lx, 0.22, lz);
      leg.castShadow = true;
      this.bellowsGroup.add(leg);
    }
    const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.07, 0.42), bellowsWoodMat);
    crossBeam.position.set(-0.03, 0.39, 0);
    crossBeam.castShadow = true;
    this.bellowsGroup.add(crossBeam);

    // 송풍 노즐 (+X 열원 방향)
    const nozzleCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.14, 8), bellowsBrassMat);
    nozzleCollar.rotation.z = -Math.PI * 0.5;
    nozzleCollar.position.set(0.28, 0.48, 0);
    const nozzlePipe = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.068, 0.36, 8), castIronMat);
    nozzlePipe.rotation.z = -Math.PI * 0.5;
    nozzlePipe.position.set(0.50, 0.48, 0);
    nozzlePipe.castShadow = true;
    this.bellowsGroup.add(nozzleCollar, nozzlePipe);

    // 하부 고정 목판 패들
    const lowerPaddle = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.055, 0.38), bellowsWoodMat);
    lowerPaddle.position.set(-0.04, 0.45, 0);
    lowerPaddle.castShadow = true;
    const lowerHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.24, 6), bellowsWoodMat);
    lowerHandle.rotation.z = Math.PI * 0.5;
    lowerHandle.position.set(-0.42, 0.45, 0);
    this.bellowsGroup.add(lowerPaddle, lowerHandle);

    // 주름 가죽 아코디언 백 (상/하 패들 사이 압축·팽창)
    this.bellowsBag = new THREE.Group();
    this.bellowsBag.position.set(-0.04, 0.48, 0);
    for (let i = 0; i < 3; i++) {
      const rScale = 0.92 + (i % 2) * 0.12;
      const pleat = new THREE.Mesh(new THREE.CylinderGeometry(0.18 * rScale, 0.21 * rScale, 0.095, 7), bellowsLeatherMat);
      pleat.position.y = 0.05 + i * 0.085;
      pleat.scale.set(1.26, 1.0, 0.92);
      pleat.castShadow = true;
      this.bellowsBag.add(pleat);
    }
    this.bellowsGroup.add(this.bellowsBag);

    // 상부 힌지 피벗 (노즐 쪽 힌지를 축으로 상판 패들이 아래로 눌렸다 펴짐)
    this.bellowsTopPivot = new THREE.Group();
    this.bellowsTopPivot.position.set(0.24, 0.74, 0);
    const upperPaddle = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.06, 0.40), bellowsWoodMat);
    upperPaddle.position.set(-0.28, 0.02, 0);
    upperPaddle.castShadow = true;
    const upperStrip = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.025, 0.10), bellowsBrassMat);
    upperStrip.position.set(-0.27, 0.06, 0);
    const upperHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.038, 0.28, 6), bellowsWoodMat);
    upperHandle.rotation.z = Math.PI * 0.5;
    upperHandle.position.set(-0.68, 0.03, 0);
    const handleGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.14, 6), bellowsBrassMat);
    handleGrip.rotation.z = Math.PI * 0.5;
    handleGrip.position.set(-0.74, 0.03, 0);
    this.bellowsTopPivot.add(upperPaddle, upperStrip, upperHandle, handleGrip);
    this.bellowsGroup.add(this.bellowsTopPivot);

    this.hearthRoot.add(this.bellowsGroup);
    this._initOxygenDevices(bOff, castIronMat, copperMat);
    this._initFireLogs();

    this.lastRenderedStage = 1;

    // 열원 해빙 반경 지면 표시 링
    this.heatRadiusRing = new THREE.Mesh(
      new THREE.RingGeometry(0.985, 1.0, 48),
      new THREE.MeshBasicMaterial({ color: PALETTE.fireMid, transparent: true, opacity: 0.2, side: THREE.DoubleSide })
    );
    this.heatRadiusRing.rotation.x = -Math.PI * 0.5;
    this.heatRadiusRing.position.set(WORLD.hearthPos.x, 0.08, WORLD.hearthPos.z);
    this.scene.add(this.heatRadiusRing);
  }

  _createStylizedFlameSystem() {
    this.flameGroup = new THREE.Group();
    this.flameShaders = [];
    this.flameSparks = [];

    this.stageFlameConfigs = {
      1: { pos: [0, 0.16, 0], scale: [0.95, 1.0, 0.95], sparksY: 0.45, sparksSpread: 0.34 },
      2: { pos: [0, 0.24, 0], scale: [1.24, 1.28, 1.24], sparksY: 0.55, sparksSpread: 0.44 },
      3: { pos: [0, 0.76, 0.3], scale: [0.5, 0.36, 0.4], sparksY: 0.72, sparksSpread: 0.16 },
      4: { pos: [0, 0.86, 0], scale: [1.26, 1.36, 1.26], sparksY: 1.38, sparksSpread: 0.38 },
      5: { pos: [0, 0.42, 0.62], scale: [0.95, 0.46, 0.7], sparksY: 0.75, sparksSpread: 0.24 },
    };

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
        float stretch = 0.82 + 0.36 * uIntensity + 0.08 * sin(t * 2.8 + h * 2.0);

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
      uniform float uHeatWave;
      uniform float uOverburn;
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

        // 뾰족하게 모이는 물방울형 실루엣 + 위로 타오르며 갈라지는 불꽃 혀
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
          // 스타일라이즈드 로우폴리 감성을 살리는 은은한 셀 컬러 밴딩
          vec3 banded = floor(col * 6.0 + 0.5) / 6.0;
          col = mix(col, banded, 0.34);
        }

        // 풀무 백열 연소 시 청백 / 고온 백황 전환
        vec3 obTarget = uIsCore > 0.5 ? vec3(0.86, 0.96, 1.0) : mix(vec3(1.0, 0.96, 0.72), vec3(0.74, 0.92, 1.0), heat);
        col = mix(col, obTarget, clamp(uOverburn, 0.0, 1.0) * 0.85);

        float lumBoost = 1.15 + 0.42 * uIntensity + 0.38 * uHeatWave + 0.32 * uOverburn;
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
          uSpeed: { value: 1.0 },
          uHeatWave: { value: 0.0 },
          uOverburn: { value: 0.0 },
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

    // 4개 방위 교차 외부 화염 셸 (NormalBlending -> 밝은 설원 위에서도 선명한 주황/붉은 불길 유지)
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

    // 스타일라이즈드 다이아몬드(마름모) 상승 불티 10개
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

    this.hearthRoot.add(this.flameGroup);

    const column = new THREE.Group();
    const columnGeom = new THREE.PlaneGeometry(0.8, 1, 4, 12);
    columnGeom.translate(0, 0.5, 0);
    for (let i = 0; i < 3; i++) {
      const sheet = new THREE.Mesh(columnGeom, makeFlameMaterial(4.4 + i * 1.9, false));
      sheet.rotation.y = (i * Math.PI) / 3;
      column.add(sheet);
    }
    column.visible = false;
    this.hearthRoot.add(column);
    this.fireColumn = { group: column, t: 1, size: 0 };
  }

  /**
   * 재질을 적열 대상으로 등록. 모델이 통짜 메시라 열점과의 거리로 픽셀마다 달아오르는 정도를 정하고,
   * 밝은 돌이나 눈은 빼고 어두운 무쇠만 빛나게 함
   */
  _makeRedHot(stage, mat) {
    const spots = RED_HOT_SPOTS[stage];
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uHotCenter = { value: spots.map((s) => new THREE.Vector4(s[0], s[1], s[2], s[6])) };
      shader.uniforms.uHotHalf = { value: spots.map((s) => new THREE.Vector3(s[3], s[4], s[5])) };
      shader.uniforms.uHotColor = this._redHotColor;
      shader.uniforms.uHearthPos = { value: this.hearthRoot.position };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uHearthPos;\nvarying vec3 vHeatPos;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvHeatPos = (modelMatrix * vec4(transformed, 1.0)).xyz - uHearthPos;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec4 uHotCenter[3];\nuniform vec3 uHotHalf[3];\nuniform vec3 uHotColor;\nvarying vec3 vHeatPos;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float hot = 0.0;
          for (int i = 0; i < 3; i++) {
            vec3 gap = max(abs(vHeatPos - uHotCenter[i].xyz) - uHotHalf[i], 0.0);
            hot = max(hot, 1.0 - smoothstep(0.0, 1.0, length(gap) / uHotCenter[i].w));
          }
          hot *= 1.0 - smoothstep(0.12, 0.4, dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)));
          // 가장자리로 갈수록 노란 기가 먼저 빠져 검붉게 식고, 면의 방향에 따라 밝기가 달라 쇠의 굴곡이 남음
          float facet = 0.35 + 0.65 * clamp(normal.z * 0.6 + normal.y * 0.5, 0.0, 1.0);
          totalEmissiveRadiance += uHotColor * vec3(hot, hot * hot, hot * hot) * hot * facet;`);
    };
    this.redHotParts.push(mat);
    return mat;
  }

  _updateRedHot(dt, heatRatio, isOverburn, stage) {
    const cfg = BALANCE.heatFx.redHot;
    this.ironHeat = stepIronHeat(this.ironHeat, heatRatio, isOverburn, dt);
    const { warm, bright, intensity } = getRedHotGlow(this.ironHeat);
    // 최대 적열일 때의 맥동. 화구 조명도 같은 값을 곱해 한 덩어리로 숨 쉬듯 보이게 함
    const isIron = stage >= cfg.fromStage;
    this.redHotPulse = isIron ? 1 + cfg.pulse * bright * Math.sin(this.game.state.elapsedSec * cfg.pulseHz * Math.PI * 2) : 1;
    this._redHotColor.value.setHex(cfg.darkColor)
      .lerp(this._logCol.setHex(cfg.hotColor), warm)
      .lerp(this._logCol.setHex(cfg.maxColor), bright)
      .multiplyScalar(intensity * this.redHotPulse);
  }

  /** 반투명 수증기와 불티를 함께 그리는 점 파티클 (드로우콜 1회, 움직임은 GPU에서 계산) */
  _initHeatPoints() {
    const geom = new THREE.BufferGeometry();
    const attr = (size) => new THREE.BufferAttribute(new Float32Array(HEAT_POINT_COUNT * size), size).setUsage(THREE.DynamicDrawUsage);
    geom.setAttribute('position', attr(3));
    geom.setAttribute('aVel', attr(3));
    geom.setAttribute('aInfo', attr(4)); // 태어난 시각, 수명, 크기(m), 종류(0 수증기, 1 주황 불티, 2 백금색 불티)
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uScale: { value: 600 } },
      vertexShader: `
        uniform float uTime;
        uniform float uScale;
        attribute vec3 aVel;
        attribute vec4 aInfo;
        varying float vAlpha;
        varying float vKind;
        varying float vSeed;
        void main() {
          float t = uTime - aInfo.x;
          float k = aInfo.y > 0.0 ? t / aInfo.y : 1.0;
          float seed = aInfo.x * 37.0 + float(gl_VertexID);
          vKind = aInfo.w;
          vSeed = mod(seed, 50.0) + k * 1.2;
          vec3 p = position;
          float size = aInfo.z;
          if (vKind < 0.5) {
            p += aVel * t;
            p.x += sin(t * 1.7 + seed) * 0.16 * k;
            p.z += cos(t * 1.3 + seed) * 0.16 * k;
            size *= 0.4 + 0.9 * k;
          } else {
            p += aVel * (1.0 - exp(-1.3 * t)) / 1.3;
            p.x += sin(t * 5.0 + seed) * 0.22 * k;
            p.z += cos(t * 4.3 + seed) * 0.22 * k;
            size *= 1.0 - 0.6 * k;
          }
          vec4 mv = viewMatrix * vec4(p, 1.0);
          float camDist = max(0.1, -mv.z);
          // 눈앞의 수증기가 화면을 하얗게 덮지 않게 함
          vAlpha = vKind < 0.5
            ? smoothstep(0.0, 0.25, k) * (1.0 - smoothstep(0.45, 1.0, k)) * smoothstep(0.7, 2.2, camDist)
            : 1.0 - smoothstep(0.55, 1.0, k);
          gl_Position = k < 0.0 || k >= 1.0 ? vec4(0.0, 0.0, 2.0, 1.0) : projectionMatrix * mv;
          gl_PointSize = k >= 1.0 ? 0.0 : max(vKind < 0.5 ? 1.0 : 2.0, size * uScale / camDist);
        }`,
      fragmentShader: `
        varying float vAlpha;
        varying float vKind;
        varying float vSeed;
        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = smoothstep(0.0, 1.0, fract(p));
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
        }
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          if (r > 1.0) discard;
          if (vKind < 0.5) {
            // 노이즈로 가장자리를 흐트러뜨려 동그란 점이 아닌 김 덩어리로 보이게 함
            vec2 uv = gl_PointCoord * vec2(3.2, 2.2) + vec2(vSeed, vSeed * 0.7);
            float wisp = smoothstep(0.28, 0.8, noise(uv) * 0.65 + noise(uv * 2.3) * 0.35);
            gl_FragColor = vec4(0.97, 0.98, 1.0, vAlpha * 0.42 * wisp * (1.0 - smoothstep(0.2, 1.0, r)));
            return;
          }
          vec3 edge = vKind < 1.5 ? vec3(1.0, 0.36, 0.05) : vec3(1.0, 0.68, 0.2);
          vec3 core = vKind < 1.5 ? vec3(1.0, 0.82, 0.4) : vec3(1.0, 0.98, 0.88);
          gl_FragColor = vec4(mix(core, edge, smoothstep(0.15, 0.6, r)), vAlpha * (1.0 - smoothstep(0.55, 1.0, r)));
        }`,
      transparent: true,
      depthWrite: false,
    });
    this.heatPoints = new THREE.Points(geom, mat);
    this.heatPoints.frustumCulled = false;
    this.heatPointCursor = 0;
    this.sparkJets = [];
    this.scene.add(this.heatPoints);
  }

  _spawnHeatPoint(x, y, z, vx, vy, vz, life, size, kind, delay = 0) {
    const i = this.heatPointCursor;
    this.heatPointCursor = (i + 1) % HEAT_POINT_COUNT;
    const { position, aVel, aInfo } = this.heatPoints.geometry.attributes;
    position.setXYZ(i, x, y, z);
    aVel.setXYZ(i, vx, vy, vz);
    aInfo.setXYZW(i, this.heatPoints.material.uniforms.uTime.value + delay, life, size, kind);
    position.needsUpdate = aVel.needsUpdate = aInfo.needsUpdate = true;
  }

  /** 연통(또는 화구) 위로 일정 시간 뿜어 올리는 불티 기둥 */
  _shootSparks(spec, kind) {
    this.sparkJets.push({ spec, kind, t: 0, emitted: 0 });
  }

  _updateHeatPoints(dt, heatRatio, isOverburn, radius) {
    const { uTime, uScale } = this.heatPoints.material.uniforms;
    uTime.value += dt;
    uScale.value = this.renderer.domElement.height * 0.5 * this.camera.projectionMatrix.elements[5];

    const { x: hx, y: hy, z: hz } = this.hearthRoot.position;
    const [tx, ty, tz] = FIREBOX_LAYOUT[this.game.state.hearth.stage].top;
    for (const jet of this.sparkJets) {
      jet.t += dt;
      const { count, sec, speedMin, speedMax } = jet.spec;
      const due = Math.floor(count * Math.min(1, jet.t / sec));
      for (; jet.emitted < due; jet.emitted++) {
        const ang = Math.random() * Math.PI * 2;
        const out = Math.random() * 0.9;
        this._spawnHeatPoint(
          hx + tx + Math.cos(ang) * out * 0.14, hy + ty, hz + tz + Math.sin(ang) * out * 0.14,
          Math.cos(ang) * out, speedMin + Math.random() * (speedMax - speedMin), Math.sin(ang) * out,
          0.8 + Math.random() * 1.0, 0.05 + Math.random() * 0.06, jet.kind === 2 && Math.random() < 0.4 ? 1 : jet.kind
        );
      }
    }
    this.sparkJets = this.sparkJets.filter((jet) => jet.t < jet.spec.sec);

    // 실제로 녹고 있는 눈 경계에서 피어오르는 수증기
    const { points, intervalSec } = getMeltSteamRate(heatRatio, isOverburn);
    this.steamAccumSec += dt;
    if (this.steamAccumSec < intervalSec) return;
    this.steamAccumSec = 0;
    const { riseMin, riseMax } = BALANCE.heatFx.steam;
    for (let i = 0; i < points; i++) {
      const edge = this.game.snowGrid.findMeltEdge(WORLD.hearthPos.x, WORLD.hearthPos.z, radius, ((i + Math.random()) / points) * Math.PI * 2);
      if (!edge) continue;
      const y = getGroundElevation(edge.x, edge.z) + edge.depth;
      for (let puff = 0; puff < 3; puff++) {
        const life = 1.8 + Math.random() * 0.9;
        const rise = riseMin + Math.random() * (riseMax - riseMin);
        this._spawnHeatPoint(
          edge.x + (Math.random() - 0.5) * 0.5, y, edge.z + (Math.random() - 0.5) * 0.5,
          (Math.random() - 0.5) * 0.2, rise / life, (Math.random() - 0.5) * 0.2,
          life, 0.8 + Math.random() * 0.5, 0, puff * 0.28
        );
      }
    }
  }

  /**
   * 모델에 통째로 붙어 있는 장작·불꽃·창살 조각을 걷어내 실제 장작이 들어갈 자리를 만듦.
   * 3단계는 뚫린 자리에 화구 내부와 여닫이 창살 문을 끼움
   */
  _openGlbFirebox(stage, root, hostGroup) {
    const isCut = {
      2: (x, y, z) => y > 0.09 && Math.hypot(x, z) < 0.64,
      3: (x, y, z) => z > 0.35 && Math.abs(x) < 0.275 && y > 0.7 && y < 1.21,
      4: (x, y, z) => y > 1.1 && y < 1.62 && Math.hypot(x, z) < 0.47,
    }[stage];
    const centroid = new THREE.Vector3();
    const v = new THREE.Vector3();
    this.hearthRoot.updateMatrixWorld(true);
    const toHearth = new THREE.Matrix4().copy(this.hearthRoot.matrixWorld).invert();
    root.traverse((obj) => {
      if (!obj.isMesh) return;
      const geom = obj.geometry;
      const matrix = new THREE.Matrix4().multiplyMatrices(toHearth, obj.matrixWorld);
      const count = geom.index ? geom.index.count : geom.attributes.position.count;
      const kept = [];
      for (let i = 0; i < count; i += 3) {
        const tri = [0, 1, 2].map((k) => (geom.index ? geom.index.getX(i + k) : i + k));
        centroid.set(0, 0, 0);
        for (const vi of tri) centroid.add(v.fromBufferAttribute(geom.attributes.position, vi));
        centroid.multiplyScalar(1 / 3).applyMatrix4(matrix);
        if (!isCut(centroid.x, centroid.y, centroid.z)) kept.push(...tri);
      }
      geom.setIndex(kept);
    });
    delete this.fireboxDoorPivots[stage];
    if (stage === 3) {
      const iron = this._makeRedHot(3, this._matteMat(0x2c3137, { roughness: 0.84, metalness: 0.16 }));
      const copper = this._matteMat(0x9e5834, { roughness: 0.84, metalness: 0.16 });
      hostGroup.add(this._buildFirebox(3, { width: 0.56, height: 0.52, depth: 0.66, x: 0, y: 0.7, z: 0.575 }, iron, copper));
    }
  }

  /** 앞이 트인 화구: 달아오른 내벽 + 테두리 + 경첩 달린 창살 문 (x, y = 입구 아래 중앙, z = 입구 앞면) */
  _buildFirebox(stage, { width: w, height: h, depth: d, x, y, z }, ironMat, handleMat) {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    const liningMat = this._matteMat(0x3a1c12, { emissive: 0xff4a14, emissiveIntensity: 0.4, roughness: 0.95 });
    this.fireboxLiningMats.push(liningMat);
    const addBox = (parent, sx, sy, sz, px, py, pz, mat = ironMat) => {
      const box = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
      box.position.set(px, py, pz);
      parent.add(box);
    };
    addBox(group, w, 0.02, d, 0, 0, -d * 0.5, liningMat);
    addBox(group, w, 0.02, d, 0, h, -d * 0.5, liningMat);
    addBox(group, w, h, 0.02, 0, h * 0.5, -d, liningMat);
    for (const side of [-1, 1]) addBox(group, 0.02, h, d, side * w * 0.5, h * 0.5, -d * 0.5, liningMat);

    const rim = 0.07;
    for (const side of [-1, 1]) addBox(group, rim, h + rim, 0.14, side * (w * 0.5 + 0.02), h * 0.5, 0);
    addBox(group, w + rim, rim, 0.14, 0, h + 0.01, 0);
    addBox(group, w + rim, rim, 0.14, 0, -0.01, 0);

    const pivot = new THREE.Group();
    pivot.position.set(-w * 0.5, 0, 0.09);
    for (const px of [0.02, w - 0.02]) addBox(pivot, 0.045, h, 0.04, px, h * 0.5, 0);
    for (const py of [0.02, h * 0.55, h - 0.02]) addBox(pivot, w, 0.04, 0.035, w * 0.5, py, 0);
    const bars = Math.round(w / 0.12);
    for (let i = 1; i < bars; i++) addBox(pivot, 0.024, h, 0.024, (w * i) / bars, h * 0.5, 0);
    addBox(pivot, 0.05, 0.13, 0.07, w - 0.02, h * 0.5, 0.05, handleMat);
    group.add(pivot);
    this.fireboxDoorPivots[stage] = { pivot, baseRotY: 0, openRotY: -2.0 };
    return group;
  }

  /** 화구 속 장작 오브젝트 풀 (12개). 장작마다 타는 정도가 달라 머티리얼을 따로 가짐 */
  _initFireLogs() {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#242424';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = '#ffffff';
    // 숯이 갈라진 틈: 길이 방향 금 + 짧은 가로 금
    for (let i = 0; i < 26; i++) {
      const isLong = i < 9;
      let px = isLong ? (i / 9) * size + Math.random() * 6 : Math.random() * size;
      let py = isLong ? 0 : Math.random() * size;
      ctx.lineWidth = 1 + Math.random() * 2;
      ctx.beginPath();
      ctx.moveTo(px, py);
      for (let k = 0; k < (isLong ? 9 : 3); k++) {
        px += isLong ? (Math.random() - 0.5) * 12 : 7 + Math.random() * 5;
        py += isLong ? size / 8 : (Math.random() - 0.5) * 10;
        ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    const crackMap = new THREE.CanvasTexture(canvas);
    crackMap.colorSpace = THREE.SRGBColorSpace;
    for (const mat of this.emberMats) mat.emissiveMap = crackMap;

    // 쪼갠 장작: 어두운 껍질 면 + 밝은 속살 면
    const geom = new THREE.CylinderGeometry(LOG_THICK * 0.56, LOG_THICK * 0.62, LOG_LENGTH, 5).toNonIndexed();
    const pos = geom.attributes.position;
    const tint = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i += 3) {
      const mz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
      const isBark = mz < -LOG_THICK * 0.12;
      for (let k = 0; k < 3; k++) tint.set(isBark ? [0.5, 0.42, 0.36] : [1, 1, 1], (i + k) * 3);
    }
    geom.setAttribute('color', new THREE.BufferAttribute(tint, 3));
    geom.computeVertexNormals();

    this.fireLogs = Array.from({ length: BALANCE.combustion.maxLogs }, () => {
      const mat = this._matteMat(0xffffff, { roughness: 0.92, vertexColors: true });
      mat.emissiveMap = crackMap;
      const mesh = new THREE.Mesh(geom, mat);
      mesh.castShadow = true;
      mesh.visible = false;
      this.hearthRoot.add(mesh);
      return {
        mesh,
        logId: 0,
        slotKey: '',
        t: 1,
        fromPos: new THREE.Vector3(),
        fromQuat: new THREE.Quaternion(),
        toPos: new THREE.Vector3(),
        toQuat: new THREE.Quaternion(),
      };
    });
  }

  /** burnProgress에 따른 색: 생목 -> 숯(붉은 틈) -> 잉걸불 -> 재 */
  _paintFireLog(mesh, log, flicker) {
    const { smolder, char, ember } = BALANCE.combustion.phases;
    const phase = (from, to) => Math.min(1, Math.max(0, (log.burn - from) / (to - from)));
    const charring = phase(smolder, smolder + (char - smolder) * 0.35);
    const glowing = phase(smolder, char);
    const embering = phase(char, char + (ember - char) * 0.4);
    const ashing = phase(ember, 1);
    const { color, emissive } = mesh.material;
    const wood = (SPECIES_CHIPS[log.species] || SPECIES_CHIPS.pine)[1];
    color.setHex(wood)
      .lerp(this._logCol.setHex(0x14100e), Math.max(0.3 * phase(0, smolder), charring))
      .lerp(this._logCol.setHex(0xa03410), embering)
      .lerp(this._logCol.setHex(0x2b2826), ashing);
    // 생목은 어두운 화구 안에서도 보이도록 나무색으로 살짝 밝힘
    emissive.setHex(wood)
      .lerp(this._logCol.setHex(0xff2c08), phase(smolder * 0.6, smolder + 0.05))
      .lerp(this._logCol.setHex(0xff5a14), embering);
    let heat = 0.35 + (0.5 * charring + 1.3 * glowing + 9 * embering) * flicker;
    if (getWoodTraits(log.species).glowPower) {
      const hot = phase(0, smolder * 0.5);
      emissive.lerp(this._logCol.setHex(log.species === 'ironwood' ? 0x9fdcff : 0xfff0c8), hot * 0.85);
      heat += 2.2 * hot;
    }
    mesh.material.emissiveIntensity = heat * (1 - 0.96 * ashing);
    mesh.scale.setScalar(FIREBOX_LAYOUT[this.game.state.hearth.stage].logScale * (1 - 0.82 * ashing));
  }

  _syncFireLogs(dt) {
    const { hearth } = this.game.state;
    const { stage, logs } = hearth;
    const free = this.fireLogs.filter((item) => !logs.some((l) => l.id === item.logId));
    for (const item of free) {
      item.logId = 0;
      item.mesh.visible = false;
    }
    logs.forEach((log, slot) => {
      let item = this.fireLogs.find((f) => f.logId === log.id);
      const isNew = !item;
      if (isNew) {
        item = free.pop();
        item.logId = log.id;
        const feed = this.game.getHearthFeedTarget(stage);
        item.mesh.position.set(feed.x, feed.y + 0.1, feed.z).sub(this.hearthRoot.position);
        item.mesh.rotation.set(Math.random() * 6, Math.random() * 6, 0);
        item.mesh.visible = true;
      }
      const slotKey = `${stage}:${slot}`;
      if (isNew || item.slotKey !== slotKey) {
        item.slotKey = slotKey;
        const { pos, axis } = getFireLogSlot(stage, slot);
        item.fromPos.copy(item.mesh.position);
        item.fromQuat.copy(item.mesh.quaternion);
        item.toPos.set(...pos);
        item.toQuat.setFromUnitVectors(this._logUp, this._logAxis.set(...axis).normalize());
        item.t = isNew && log.age > 0.5 ? 1 : 0; // 불러온 게임의 장작은 이미 놓인 상태로
      }
      item.t = Math.min(1, item.t + dt / 0.2);
      const fall = item.t * item.t;
      item.mesh.position.lerpVectors(item.fromPos, item.toPos, fall);
      item.mesh.quaternion.slerpQuaternions(item.fromQuat, item.toQuat, fall);
      this._paintFireLog(item.mesh, log, 0.88 + 0.16 * Math.sin(this.game.state.elapsedSec * 5.3 + log.id * 2.1));
    });

    // 착화 대기 중인 장작의 흰 연기 (화구 앞 + 연통)
    let smoke = 0;
    for (const log of getSmolderingLogs(hearth)) {
      smoke += (getWoodTraits(log.species).smokeMult ?? 1) * (1 - 0.6 * log.ignite);
    }
    this.smolderSmokeAccum += Math.min(60, smoke * 14) * dt;
    const { bed, top } = FIREBOX_LAYOUT[stage];
    const hasChimney = stage === 3 || stage === 5;
    while (this.smolderSmokeAccum >= 1) {
      this.smolderSmokeAccum -= 1;
      const fromChimney = hasChimney && Math.random() < 0.7;
      const mouthZ = hasChimney ? (stage === 5 ? 1.35 * BOILER : 0.68) : bed[2];
      this.spawnParticle({
        x: this.hearthRoot.position.x + (Math.random() - 0.5) * (hasChimney ? 0.22 : 0.5),
        y: this.hearthRoot.position.y + (fromChimney ? top[1] : bed[1] + 0.45 + Math.random() * 0.15),
        z: this.hearthRoot.position.z + (fromChimney ? 0 : mouthZ) + (Math.random() - 0.5) * (hasChimney ? 0.1 : 0.5),
        vx: 0.15 + (Math.random() - 0.5) * 0.45,
        vy: 1.0 + Math.random() * 0.8,
        vz: (Math.random() - 0.5) * 0.4,
        gravity: 0.15,
        scale: (fromChimney || !hasChimney ? 0.55 : 0.35) + Math.random() * 0.5,
        maxLife: 1.5 + Math.random() * 0.6,
        color: Math.random() < 0.5 ? 0xf7fafd : 0xe3eaf1,
        isSmoke: true,
      });
    }
  }

  /** 화구(또는 연통) 위로 솟는 불기둥. size 1 = 백열 연소, 작을수록 짧고 낮음 */
  _shootFireColumn(size) {
    if (size < this.fireColumn.size && this.fireColumn.t < 1) return;
    this.fireColumn.size = size;
    this.fireColumn.t = 0;
  }

  _updateFireColumn(dt) {
    const col = this.fireColumn;
    const { stage } = this.game.state.hearth;
    col.t = Math.min(1, col.t + dt / (0.35 + 0.75 * col.size));
    col.group.visible = col.t < 1;
    if (!col.group.visible) return;
    const rise = Math.min(1, col.t / 0.16);
    const fade = 1 - Math.pow(Math.max(0, (col.t - 0.35) / 0.65), 2);
    col.group.position.set(...FIREBOX_LAYOUT[stage].top);
    const width = (stage === 3 ? 0.8 : 1.15) * (0.5 + 0.5 * col.size) * fade;
    col.group.scale.set(width, Math.max(0.01, 2.6 * col.size * rise * (0.35 + 0.65 * fade)), width);
  }

  /** 3단계 통풍구 댐퍼, 4~5단계 증기 송풍 밸브 (1~2단계 풀무와 같은 자리) */
  _initOxygenDevices(offset, ironMat, brassMat) {
    const place = () => {
      const group = new THREE.Group();
      group.position.set(offset.x, 0, offset.z);
      group.rotation.y = Math.atan2(offset.z, -offset.x); // +X가 열원 쪽
      group.visible = false;
      this.hearthRoot.add(group);
      return group;
    };
    const add = (parent, geom, mat, x, y, z, rz = 0) => {
      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.set(x, y, z);
      mesh.rotation.z = rz;
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const redMat = this._matteMat(0xa8321f, { roughness: 0.7, metalness: 0.1 });

    this.damperGroup = place();
    add(this.damperGroup, new THREE.BoxGeometry(0.3, 0.07, 0.34), ironMat, 0, 0.035, 0);
    add(this.damperGroup, new THREE.BoxGeometry(0.16, 0.5, 0.18), ironMat, 0, 0.3, 0);
    add(this.damperGroup, new THREE.BoxGeometry(0.34, 0.3, 0.3), ironMat, 0.02, 0.66, 0);
    add(this.damperGroup, new THREE.CylinderGeometry(0.11, 0.11, 0.8, 8), ironMat, 0.55, 0.66, 0, Math.PI * 0.5);
    add(this.damperGroup, new THREE.CylinderGeometry(0.14, 0.14, 0.06, 8), brassMat, 0.24, 0.66, 0, Math.PI * 0.5);
    // 바깥쪽 흡기구: 레버를 당기면 덮개가 들리고 안쪽 불빛이 보임
    this.damperGlowMat = this._matteMat(0x24100a, { emissive: 0xff5a14, emissiveIntensity: 1 });
    add(this.damperGroup, new THREE.BoxGeometry(0.02, 0.22, 0.22), this.damperGlowMat, -0.15, 0.66, 0);
    this.damperFlap = new THREE.Group();
    this.damperFlap.position.set(-0.17, 0.79, 0);
    add(this.damperFlap, new THREE.BoxGeometry(0.03, 0.26, 0.26), brassMat, 0, -0.13, 0);
    this.damperLever = new THREE.Group();
    this.damperLever.position.set(0.02, 0.74, 0.19);
    add(this.damperLever, new THREE.BoxGeometry(0.035, 0.46, 0.035), ironMat, 0, 0.23, 0);
    add(this.damperLever, new THREE.SphereGeometry(0.06, 8, 6), redMat, 0, 0.48, 0);
    this.damperGroup.add(this.damperFlap, this.damperLever);

    this.valveGroup = place();
    add(this.valveGroup, new THREE.CylinderGeometry(0.17, 0.2, 0.08, 8), ironMat, 0, 0.04, 0);
    add(this.valveGroup, new THREE.CylinderGeometry(0.085, 0.085, 0.82, 8), brassMat, 0, 0.45, 0);
    add(this.valveGroup, new THREE.SphereGeometry(0.15, 8, 6), brassMat, 0, 0.82, 0);
    add(this.valveGroup, new THREE.CylinderGeometry(0.07, 0.07, 0.75, 8), brassMat, 0.4, 0.66, 0, Math.PI * 0.5);
    add(this.valveGroup, new THREE.CylinderGeometry(0.04, 0.055, 0.22, 8), ironMat, 0, 1.02, 0);
    this.valveWheel = new THREE.Group();
    this.valveWheel.position.set(-0.24, 0.82, 0);
    add(this.valveWheel, new THREE.TorusGeometry(0.17, 0.025, 6, 14), redMat, 0, 0, 0).rotation.y = Math.PI * 0.5;
    for (let i = 0; i < 2; i++) {
      add(this.valveWheel, new THREE.BoxGeometry(0.025, 0.32, 0.03), redMat, 0, 0, 0).rotation.x = i * Math.PI * 0.5;
    }
    add(this.valveWheel, new THREE.CylinderGeometry(0.03, 0.03, 0.16, 6), ironMat, 0.06, 0, 0, Math.PI * 0.5);
    this.valveGroup.add(this.valveWheel);
  }

  _syncOxygenDevice(dt) {
    const { hearth } = this.game.state;
    const { id } = getOxygenDevice(hearth.stage);
    this.bellowsGroup.visible = id === 'bellows';
    this.damperGroup.visible = id === 'damper';
    this.valveGroup.visible = id === 'valve';
    const animLeft = hearth.bellowsAnimTimer / BALANCE.hearth.bellowsPumpAnimSec;
    // 앞쪽 40%에 꾹 눌러 짜내고, 나머지 동안 천천히 다시 부풂
    const stroke = 1 - animLeft;
    const squeeze = stroke < 0.4 ? 1 - Math.pow(1 - stroke / 0.4, 3) : 0.5 + 0.5 * Math.cos(((stroke - 0.4) / 0.6) * Math.PI);
    this.bellowsTopPivot.rotation.z = -0.44 * squeeze;
    this.bellowsBag.scale.set(1 + 0.1 * squeeze, 1 - 0.58 * squeeze, 1 + 0.18 * squeeze);

    // 조작할 때마다 한 칸씩, 백열 연소 중에는 활짝 열림
    const open = hearth.bellowsTimer > 0 ? 1 : hearth.bellowsPumps / BALANCE.hearth.bellowsPumpsToFill;
    this.oxygenOpen += (open - this.oxygenOpen) * Math.min(1, dt * (open > this.oxygenOpen ? 26 : 5));
    this.damperLever.rotation.z = -0.55 + 1.3 * this.oxygenOpen + 0.12 * squeeze;
    this.damperFlap.rotation.z = -1.35 * this.oxygenOpen;
    this.damperGlowMat.emissiveIntensity = 0.3 + 2.6 * this.oxygenOpen;
    this.valveWheel.rotation.x = -Math.PI * 2 * this.oxygenOpen;
    if (id === 'valve' && hearth.bellowsTimer > 0) this._emitValveSteam(dt * 16);
  }

  _emitValveSteam(amount) {
    this.valveSteamAccum += amount;
    for (; this.valveSteamAccum >= 1; this.valveSteamAccum--) {
      this.spawnParticle({
        x: this.hearthRoot.position.x + this.valveGroup.position.x,
        y: this.hearthRoot.position.y + 1.15,
        z: this.hearthRoot.position.z + this.valveGroup.position.z,
        vx: (Math.random() - 0.5) * 0.7,
        vy: 2.6 + Math.random() * 1.6,
        vz: (Math.random() - 0.5) * 0.7,
        gravity: -1.6,
        scale: 0.5 + Math.random() * 0.6,
        maxLife: 0.6,
        color: 0xf4f9fd,
      });
    }
  }

  _loadHearthGlbModels() {
    const loader = new GLTFLoader();
    const specs = [
      { stage: 2, url: `./assets/models/hearth_stage2.glb?v=${VERSION}`, targetWidth: 2.15, roughness: 0.86, metallic: 0.06 },
      { stage: 3, url: `./assets/models/hearth_stage3.glb?v=${VERSION}`, targetHeight: 3.05, roughness: 0.68, metallic: 0.26 },
      { stage: 4, url: `./assets/models/hearth_stage4.glb?v=${VERSION}`, targetHeight: 3.00, roughness: 0.86, metallic: 0.06 },
    ];

    for (const spec of specs) {
      loader.load(
        spec.url,
        (gltf) => {
          const root = gltf.scene;
          const rawBox = new THREE.Box3().setFromObject(root);
          const rawSize = new THREE.Vector3();
          rawBox.getSize(rawSize);

          const factor = spec.targetHeight
            ? spec.targetHeight / Math.max(0.01, rawSize.y)
            : spec.targetWidth / Math.max(0.01, Math.max(rawSize.x, rawSize.z));
          root.scale.setScalar(factor);
          root.updateMatrixWorld(true);

          const scaledBox = new THREE.Box3().setFromObject(root);
          const scaledCenter = new THREE.Vector3();
          scaledBox.getCenter(scaledCenter);
          root.position.set(-scaledCenter.x, -scaledBox.min.y, -scaledCenter.z);

          const emissives = [];
          root.traverse((obj) => {
            if (!obj.isMesh) return;
            obj.castShadow = true;
            obj.receiveShadow = true;
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const mat of mats) {
              if (!mat) continue;
              // 스타일라이즈드 매트/패싯 게임 셰이딩 적용
              mat.flatShading = true;
              mat.normalMap = null;
              mat.roughness = spec.roughness;
              mat.metalness = spec.metallic;
              if (RED_HOT_SPOTS[spec.stage]) this._makeRedHot(spec.stage, mat);
              if (mat.emissiveMap || (mat.emissive && mat.emissive.getHex() > 0)) {
                emissives.push({
                  mat,
                  baseColor: mat.emissive ? mat.emissive.clone() : new THREE.Color(0xff7a1a),
                  baseIntensity: mat.emissiveIntensity ?? 1.0,
                });
              }
              mat.needsUpdate = true;
            }
          });

          const hostGroup = this.stageMeshes[spec.stage];
          if (hostGroup) {
            while (hostGroup.children.length > 0) {
              hostGroup.remove(hostGroup.children[0]);
            }
            hostGroup.add(root);
            this._openGlbFirebox(spec.stage, root, hostGroup);
          }

          this.hearthGlbLoaded[spec.stage] = true;
          this.hearthGlbEmissiveMats[spec.stage] = emissives;
          this.lastRenderedStage = -1;
        },
        undefined,
        () => {
          // 폴백 프로시저럴 메시 유지
        }
      );
    }
  }

  _initChoppingBlockBase() {
    const gy = getGroundElevation(WORLD.blockPos.x, WORLD.blockPos.z);
    const block = new THREE.Group();
    block.position.set(WORLD.blockPos.x, gy, WORLD.blockPos.z);

    const stumpBarkMat = this._matteMat(PALETTE.choppingStump, { roughness: 0.93 });
    const stumpTopMat = this._matteMat(0xc49358, { roughness: 0.89 });
    const ironBandMat = this._matteMat(0x3a4046, { roughness: 0.84, metalness: 0.16 });

    const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.78, 0.62, 14), [
      stumpBarkMat,
      stumpTopMat,
      stumpBarkMat,
    ]);
    stump.position.y = 0.31;
    stump.castShadow = true;
    stump.receiveShadow = true;
    block.add(stump);

    const band = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.045, 6, 16), ironBandMat);
    band.rotation.x = Math.PI * 0.5;
    band.position.y = 0.48;
    block.add(band);

    // split_tier 업그레이드 진화용 모탕 무쇠 쐐기 장치 (3단계)
    const wedgeLv1 = new THREE.Group();
    for (const ang of [0, Math.PI * 0.5]) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, 1.48), ironBandMat);
      blade.position.y = 0.63;
      blade.rotation.y = ang;
      wedgeLv1.add(blade);
    }
    wedgeLv1.visible = false;

    const wedgeLv2 = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 1.62), ironBandMat);
      arm.position.y = 0.63;
      arm.rotation.y = (i / 3) * Math.PI;
      wedgeLv2.add(arm);
    }
    wedgeLv2.visible = false;

    const wedgeLv3 = new THREE.Group();
    const ringTop = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.05, 6, 20), ironBandMat);
    ringTop.rotation.x = Math.PI * 0.5;
    ringTop.position.y = 0.64;
    const archLeft = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.48, 0.08), ironBandMat);
    archLeft.position.set(-0.76, 0.72, 0);
    const archRight = archLeft.clone();
    archRight.position.set(0.76, 0.72, 0);
    wedgeLv3.add(ringTop, archLeft, archRight);
    wedgeLv3.visible = false;

    block.add(wedgeLv1, wedgeLv2, wedgeLv3);
    this.blockWedgeStages = [wedgeLv1, wedgeLv2, wedgeLv3];

    this.scene.add(block);
  }

  /** 주먹 쥔 장갑 + 소매. 소매는 _aimArm이 매 프레임 어깨까지 늘임 */
  _buildReachArm(side, gloveMat, cuffMat, sleeveMat) {
    const arm = new THREE.Group();
    const fist = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.078, 0.088), gloveMat);
    const thumb = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.036, 0.06), gloveMat);
    thumb.position.set(-side * 0.048, 0.012, -0.012);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.053, 0.05, 8), cuffMat);
    cuff.rotation.x = Math.PI * 0.5;
    cuff.position.z = 0.062;
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.042, 1, 8), sleeveMat);
    sleeve.rotation.x = Math.PI * 0.5;
    arm.add(fist, thumb, cuff, sleeve);
    arm.visible = false;
    this.camera.add(arm);
    return { side, arm, sleeve };
  }

  /**
   * 1인칭 양손 도끼 + 오른쪽 어깨 원목/토막 운반 + 왼손 땔감 다발 뷰모델
   */
  _initFirstPersonViewmodels() {
    const gloveMat = this._matteMat(0x704e34, { roughness: 0.90 });
    const cuffMat = this._matteMat(0xdce4ec, { roughness: 0.94 });
    const sleeveMat = this._matteMat(0x3f5266, { roughness: 0.92 });

    // 1인칭 뷰모델 전용 소프트 보조광 (근거리 1.4m만 비춰 월드 설원에 영향 없이 손·도끼 디테일 확보)
    this.viewmodelLight = new THREE.PointLight(0xf0f6ff, 0.9, 1.4, 1.4);
    this.viewmodelLight.position.set(-0.08, 0.22, -0.10);
    this.camera.add(this.viewmodelLight);

    // 1. 우측 하단 도끼 뷰모델 (날이 정면 -Z 타격 방향을 정확히 향하도록 교정)
    this.axeViewGroup = new THREE.Group();
    this.axeBaseScale = 0.82;
    this.axeDepth = 1;
    this.axeViewGroup.scale.setScalar(this.axeBaseScale);
    this.camera.add(this.axeViewGroup);

    this._initChopRig();
    this._initOverheadRig();

    const handleMat = this._matteMat(0x7c5333, { roughness: 0.88 });
    this.axeBladeMat = this._matteMat(PALETTE.steelRefined, { roughness: 0.82, metalness: 0.14 });
    this.axeIronMat = this._matteMat(0x98aab8, { roughness: 0.72, metalness: 0.22 });
    this.axeSteelMat = this._matteMat(0xc4d6e8, { roughness: 0.62, metalness: 0.28 });
    this.axeForgedMat = this._matteMat(0xffa94d, {
      roughness: 0.48,
      metalness: 0.28,
      emissive: 0xff6b1a,
      emissiveIntensity: 0.68,
    });
    this.axeFeverMat = this._matteMat(0xffe066, {
      roughness: 0.35,
      metalness: 0.24,
      emissive: 0xff5a00,
      emissiveIntensity: 1.45,
    });

    // 양손 그립 (도끼·모탕 작업 공용)과 어깨 운반용 양손
    this.workArms = [-1, 1].map((side) => this._buildReachArm(side, gloveMat, cuffMat, sleeveMat));
    this.carryArms = [-1, 1].map((side) => this._buildReachArm(side, gloveMat, cuffMat, sleeveMat));
    this.leftGrip = 1; // 왼손이 자루를 잡은 정도 (땔감을 안고 있으면 0)

    // GLB 로드 전 폴백용 프로시저럴 도끼 그룹
    this.proceduralAxeGroup = new THREE.Group();
    this.axeViewGroup.add(this.proceduralAxeGroup);

    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.62, 7), handleMat);
    handle.position.set(0, 0.18, 0);
    this.proceduralAxeGroup.add(handle);

    this.axeBandMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.09, 7), this.axeSteelMat);
    this.axeBandMesh.position.set(0, 0.35, 0);
    this.axeBandMesh.visible = false;
    this.proceduralAxeGroup.add(this.axeBandMesh);

    // 도끼 머리 몸통 + 정면(-Z)을 향한 얇고 날카로운 날끝
    this.axeHeadMesh = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.105, 0.13), this.axeBladeMat);
    this.axeHeadMesh.position.set(0, 0.44, -0.045);
    this.proceduralAxeGroup.add(this.axeHeadMesh);

    this.axeEdgeMesh = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.132, 0.072), this.axeBladeMat);
    this.axeEdgeMesh.position.set(0, 0.44, -0.125);
    this.proceduralAxeGroup.add(this.axeEdgeMesh);

    const axePoll = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.082, 0.052), handleMat);
    axePoll.position.set(0, 0.44, 0.042);
    this.proceduralAxeGroup.add(axePoll);

    // 2단 양날 쐐기 장식 (분할/도끼 업그레이드 또는 Stage 4+ 시 후면 +Z 방향 확장)
    this.axeWingMesh = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.10, 0.095), this.axeSteelMat);
    this.axeWingMesh.position.set(0, 0.44, 0.095);
    this.axeWingMesh.visible = false;
    this.proceduralAxeGroup.add(this.axeWingMesh);

    // 스타일라이즈드 4단계 GLB 도끼 컨테이너
    this.axeGlbContainer = new THREE.Group();
    this.axeViewGroup.add(this.axeGlbContainer);
    this._loadAxeGlbModels();

    // 2. 오른쪽 어깨에 짊어진 원목/토막 (최대 3개 + 밧줄 + 개수 꼬리표)
    const ropeMat = this._matteMat(0x9c7b52, { roughness: 0.92 });
    this.shoulderLoad = new THREE.Group();
    this.shoulderLoad.visible = false;
    this.shoulderLift = 0;
    this.shoulderKey = '';
    const shoulder = BALANCE.carry.shoulder;
    const innerMat = this._matteMat(PALETTE.woodInner, { roughness: 0.86 });
    const logGeom = new THREE.CylinderGeometry(shoulder.logRadius * 0.94, shoulder.logRadius, 1, 10);
    this.shoulderLogs = Array.from({ length: shoulder.maxVisibleLogs }, () => {
      const log = new THREE.Mesh(logGeom, [innerMat, innerMat, innerMat]);
      log.rotation.x = -Math.PI * 0.5;
      this.shoulderLoad.add(log);
      return log;
    });
    // 적재 개수별로 통나무 바깥을 감싸는 밧줄
    this.shoulderRopes = [1, 2, 3].map((count) => {
      const spots = this._getShoulderSlots(count);
      const points = [];
      for (let i = 0; i < 36; i++) {
        const a = (i / 36) * Math.PI * 2;
        const nx = Math.cos(a);
        const ny = Math.sin(a);
        const [cx, cy] = spots.reduce((best, s) => (s[0] * nx + s[1] * ny > best[0] * nx + best[1] * ny ? s : best));
        points.push(new THREE.Vector3(cx + nx * (shoulder.logRadius + 0.006), cy + ny * (shoulder.logRadius + 0.006), 0));
      }
      const geom = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, true, 'centripetal'), 72, 0.011, 5, true);
      const bind = new THREE.Group();
      for (const z of [0, 0.028]) {
        const rope = new THREE.Mesh(geom, ropeMat);
        rope.position.z = z;
        bind.add(rope);
      }
      this.shoulderLoad.add(bind);
      return bind;
    });
    const tagCanvas = document.createElement('canvas');
    tagCanvas.width = 128;
    tagCanvas.height = 80;
    this.shoulderTag = new THREE.Mesh(
      new THREE.PlaneGeometry(0.115, 0.072),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(tagCanvas), fog: false })
    );
    this.shoulderTag.material.map.colorSpace = THREE.SRGBColorSpace;
    this.shoulderLoad.add(this.shoulderTag);
    this.camera.add(this.shoulderLoad);

    // 3. 좌측 팔 땔감 다발 뷰모델 (carry_wood — 최대 6조각 시각적 누적 + haul_capacity 밧줄 진화)
    this.bundleViewGroup = new THREE.Group();
    this.bundleViewGroup.position.set(-0.44, -0.41, -0.54);
    this.bundleViewGroup.rotation.set(0.25, 0.45, -0.18);
    this.bundleViewGroup.scale.setScalar(0.82);
    this.bundleWedgeMeshes = [];
    const bundleGeom = createWedgeGeometry(4, 0.14, 0.36);
    const bundleMat = this._matteMat(0xffffff, { roughness: 0.88, vertexColors: true });

    const offsets = [
      [0, 0, 0],
      [-0.08, 0.04, 0.02],
      [0.08, 0.04, -0.02],
      [-0.04, 0.1, 0.04],
      [0.06, 0.11, 0.02],
      [0, 0.16, -0.02],
    ];
    for (const [ox, oy, oz] of offsets) {
      const m = new THREE.Mesh(bundleGeom, bundleMat);
      m.position.set(ox, oy, oz);
      m.rotation.x = Math.PI * 0.5;
      m.visible = false;
      this.bundleViewGroup.add(m);
      this.bundleWedgeMeshes.push(m);
    }
    this.bundleRopeMesh = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.018, 6, 12), ropeMat);
    this.bundleRopeMesh.position.set(0, 0.06, 0);
    this.bundleRopeMesh.visible = false;
    this.bundleViewGroup.add(this.bundleRopeMesh);
    this.bundleViewGroup.visible = false;
    this.camera.add(this.bundleViewGroup);

  }

  /**
   * 벌목 전용 중첩 피벗. axeAlignGroup의 카메라 좌표 자세를 도끼에 그대로 옮김 (_fellRigPose)
   * camera > chopRigRoot > swingPlanePivot(z) > armArcPivot(y) > gripPivot(y) > axeAlignGroup
   */
  _initChopRig() {
    const { gripPos, headReachM } = BALANCE.chop.felling.rig;
    const names = ['chopRigRoot', 'swingPlanePivot', 'armArcPivot', 'gripPivot', 'axeAlignGroup'];
    let parent = this.camera;
    for (const name of names) {
      const node = new THREE.Group();
      node.name = name;
      parent.add(node);
      this[name] = node;
      parent = node;
    }
    this.gripPivot.position.set(gripPos.x, gripPos.y, gripPos.z);
    // 도끼 원본은 자루 +Y, 날 -Z, 넓은 면 ±X → 자루 -Z(전방), 날 -X(왼쪽), 넓은 면 ±Y(하늘·땅)
    this.axeAlignGroup.rotation.set(-Math.PI / 2, 0, -Math.PI / 2, 'ZXY');
    this.axeAlignQuat = this.axeAlignGroup.quaternion.clone();
    const scale = headReachM / (AXE_HEAD_Y - AXE_BUTT_Y);
    this.axeAlignGroup.scale.setScalar(scale);
    this.axeAlignGroup.position.set(0, 0, AXE_BUTT_Y * scale); // 자루 끝이 gripPivot 원점
  }

  /**
   * 원목 토막내기·모탕 쪼개기 전용 중첩 피벗 (벌목 리그와 별개)
   * camera > verticalChopRigRoot > cutLeanPivot(z) > overheadArcPivot(x) > verticalGripPivot(x) > verticalAxeAlignGroup
   */
  _initOverheadRig() {
    const { gripPos, headReachM } = BALANCE.chop.overheadRig;
    const names = ['verticalChopRigRoot', 'cutLeanPivot', 'overheadArcPivot', 'verticalGripPivot', 'verticalAxeAlignGroup'];
    let parent = this.camera;
    for (const name of names) {
      const node = new THREE.Group();
      node.name = name;
      parent.add(node);
      this[name] = node;
      parent = node;
    }
    this.verticalGripPivot.position.set(gripPos.x, gripPos.y, gripPos.z);
    // 도끼 원본은 자루 +Y, 날 -Z, 넓은 면 ±X → 자루 -Z(전방), 날 -Y(아래), 넓은 면 ±X(좌우)
    this.verticalAxeAlignGroup.rotation.x = -Math.PI / 2;
    const scale = headReachM / (AXE_HEAD_Y - AXE_BUTT_Y);
    this.verticalAxeAlignGroup.scale.setScalar(scale);
    this.verticalAxeAlignGroup.position.z = AXE_BUTT_Y * scale; // 자루 끝이 verticalGripPivot 원점
  }

  _loadAxeGlbModels() {
    const loader = new GLTFLoader();
    const specs = [
      { tier: 0, url: `./assets/models/axe_tier0.glb?v=${VERSION}`, targetHeight: 0.66, gripYFrac: 0.24, roughness: 0.80, metallic: 0.04, emissiveBase: 0 },
      { tier: 1, url: `./assets/models/axe_tier1.glb?v=${VERSION}`, targetHeight: 0.70, gripYFrac: 0.22, roughness: 0.76, metallic: 0.05, emissiveBase: 0 },
      { tier: 2, url: `./assets/models/axe_tier2.glb?v=${VERSION}`, targetHeight: 0.72, gripYFrac: 0.22, roughness: 0.72, metallic: 0.06, emissiveBase: 1.25 },
      { tier: 3, url: `./assets/models/axe_tier3.glb?v=${VERSION}`, targetHeight: 0.74, gripYFrac: 0.23, roughness: 0.68, metallic: 0.05, emissiveBase: 1.85 },
    ];

    for (const spec of specs) {
      loader.load(
        spec.url,
        (gltf) => {
          const root = gltf.scene;
          const rawBox = new THREE.Box3().setFromObject(root);
          const rawSize = new THREE.Vector3();
          rawBox.getSize(rawSize);

          const factor = spec.targetHeight / Math.max(0.01, rawSize.y);
          root.scale.setScalar(factor);
          root.updateMatrixWorld(true);
          root.position.set(0, -spec.gripYFrac * spec.targetHeight + 0.02, 0);

          const matEntries = [];
          root.traverse((obj) => {
            if (!obj.isMesh) return;
            obj.castShadow = false;
            obj.receiveShadow = false;
            obj.frustumCulled = false;
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const mat of mats) {
              if (!mat) continue;
              mat.flatShading = true;
              mat.normalMap = null;
              mat.roughness = spec.roughness;
              mat.metalness = spec.metallic;
              const hasEmissiveMap = Boolean(mat.emissiveMap);
              if (hasEmissiveMap) {
                mat.emissiveIntensity = spec.emissiveBase;
              }
              mat.needsUpdate = true;
              matEntries.push({
                mat,
                hasEmissiveMap,
                baseEmissiveColor: mat.emissive ? mat.emissive.clone() : new THREE.Color(0x000000),
                emissiveBase: spec.emissiveBase,
              });
            }
          });

          const tierGroup = new THREE.Group();
          tierGroup.visible = false;
          tierGroup.add(root);
          this.axeGlbContainer.add(tierGroup);

          this.axeGlbGroups[spec.tier] = tierGroup;
          this.axeGlbMaterials[spec.tier] = matEntries;
          this.axeGlbLoaded[spec.tier] = true;
        },
        undefined,
        (err) => {
          console.warn(`Failed to load axe tier ${spec.tier} GLB (${spec.url}):`, err);
        }
      );
    }
  }

  _initEntityContainers() {
    this.treeMeshMap = new Map();
    this.trunkMeshMap = new Map();
    this.roundMeshMap = new Map();
    this.propMeshMap = new Map();
    this.beaconMeshMap = new Map();
    this.shardMeshMap = new Map();
    this.shardStoneGeom = new THREE.DodecahedronGeometry(0.11, 0);
    this.shardScrapGeom = new THREE.BoxGeometry(0.14, 0.08, 0.12);
    this.matNotchCut = this._matteMat(0x28180c, { roughness: 0.96 });
    this.matFiber = new THREE.MeshBasicMaterial({ color: 0xffe0a8 }); // 그늘진 홈 안에서도 밝게 보이도록 조명 제외

    // 공유 머티리얼
    this.matBark = this._matteMat(PALETTE.pineBark, { roughness: 0.94 });
    this.matTrunkVertexColor = this._matteMat(0xffffff, { roughness: 0.94, vertexColors: true, flatShading: true });
    this.matGuideRingAimed = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    this.matGuideRing = new THREE.MeshBasicMaterial({
      color: 0xffe066,
      transparent: true,
      opacity: 0.5,
      side: THREE.DoubleSide,
    });
    this._woodInnerColor = new THREE.Color(PALETTE.woodInner);
    this.matBarkGolden = this._matteMat(0x2e1f16, { roughness: 0.94 });
    this.matBarkBirch = this._matteMat(PALETTE.birchBark, { roughness: 0.88 });
    this.matBirchMark = this._matteMat(PALETTE.birchMarking, { roughness: 0.95 });
    this.matBarkOak = this._matteMat(PALETTE.oakBark, { roughness: 0.95 });
    this.matBarkDeadwood = this._matteMat(PALETTE.deadwoodBark, { roughness: 0.96 });
    this.matBarkCharred = this._matteMat(PALETTE.charredBark, { roughness: 0.98 });
    this.matCharredVein = new THREE.MeshBasicMaterial({ color: PALETTE.charredVein });
    const metalBark = { roughness: 0.34, metalness: 0.45, emissive: 0x16222e, emissiveIntensity: 0.6 };
    this.matBarkIronwood = this._matteMat(PALETTE.ironwoodBark, metalBark);
    this.matTrunkMetal = this._matteMat(0xffffff, { ...metalBark, vertexColors: true, flatShading: true });
    this.matIronwoodNeedles = this._matteMat(PALETTE.ironwoodNeedles, { roughness: 0.6, emissive: 0x14222c });
    this.matFrost = this._matteMat(PALETTE.frostCrystal, {
      roughness: 0.2,
      emissive: PALETTE.frostCrystal,
      emissiveIntensity: 0.35,
      flatShading: true,
    });
    this.rareLootGeom = new THREE.OctahedronGeometry(0.15, 0);
    this.rareBeamGeom = new THREE.CylinderGeometry(0.035, 0.09, 1.5, 8, 1, true).translate(0, 0.75, 0);
    this.matGoldenResinGlow = this._matteMat(PALETTE.goldenResin, {
      roughness: 0.35,
      emissive: PALETTE.goldenResin,
      emissiveIntensity: 1.45,
    });
    this.matPine = this._matteMat(PALETTE.pineNeedles, { roughness: 0.9 });
    this.matPineAncient = this._matteMat(0x1f3a27, { roughness: 0.88 });
    this.matPineGolden = this._matteMat(PALETTE.pineNeedlesGolden, {
      roughness: 0.84,
      emissive: 0x6b4f00,
      emissiveIntensity: 0.3,
    });
    this.matLeavesBirch = this._matteMat(PALETTE.birchLeaves, { roughness: 0.89 });
    this.matLeavesOak = this._matteMat(PALETTE.oakLeaves, { roughness: 0.91 });
    this.matSnowCap = this._matteMat(PALETTE.snowSun, { roughness: 0.88 });
    this.matWoodInner = this._matteMat(PALETTE.woodInner, { roughness: 0.86 });
    this.matSplitInner = this._matteMat(PALETTE.woodInner, { roughness: 0.86, side: THREE.DoubleSide });
    this.matCrackSeam = this._matteMat(0x140b06, { roughness: 0.98 });
    this.matStone = this._matteMat(PALETTE.graniteStone, { roughness: 0.91 });
    this.matScrap = this._matteMat(PALETTE.scrapRust, { roughness: 0.78, metalness: 0.22 });
    this.matScrapShiny = this._matteMat(0x8899aa, {
      roughness: 0.52,
      metalness: 0.34,
      emissive: 0x8ec5ff,
      emissiveIntensity: 0.35,
    });
    this.matScrapSparkle = this._matteMat(0xdcf0ff, {
      roughness: 0.3,
      emissive: 0xb6e0ff,
      emissiveIntensity: 1.4,
    });
    this.matCanister = this._matteMat(PALETTE.canisterRed, { roughness: 0.82, metalness: 0.14 });
    this.matCanisterBand = this._matteMat(PALETTE.goldenResin, { roughness: 0.78 });

    for (const res of [
      this.shardStoneGeom,
      this.shardScrapGeom,
      this.matNotchCut,
      this.matBark,
      this.matTrunkVertexColor,
      this.matGuideRing,
      this.matBarkGolden,
      this.matBarkBirch,
      this.matBirchMark,
      this.matBarkOak,
      this.matBarkDeadwood,
      this.matBarkCharred,
      this.matCharredVein,
      this.matBarkIronwood,
      this.matTrunkMetal,
      this.matIronwoodNeedles,
      this.matFrost,
      this.matGuideRingAimed,
      this.matGoldenResinGlow,
      this.matPine,
      this.matPineAncient,
      this.matPineGolden,
      this.matLeavesBirch,
      this.matLeavesOak,
      this.matSnowCap,
      this.matWoodInner,
      this.matSplitInner,
      this.matCrackSeam,
      this.matStone,
      this.matScrap,
      this.matScrapShiny,
      this.matScrapSparkle,
      this.matCanister,
      this.matCanisterBand,
    ]) {
      if (res) this._sharedResources.add(res);
    }
  }

  _getBarkMaterial(entity) {
    if (entity?.isGoldenGiant) return this.matBarkGolden;
    const sp = entity?.species || 'pine';
    if (sp === 'birch') return this.matBarkBirch;
    if (sp === 'oak') return this.matBarkOak;
    if (sp === 'deadwood') return this.matBarkDeadwood;
    if (sp === 'charred') return this.matBarkCharred;
    if (sp === 'ironwood') return this.matBarkIronwood;
    return this.matBark;
  }

  addCameraTrauma(amount) {
    this.cameraTrauma = Math.min(1, Math.max(0, this.cameraTrauma + amount));
  }

  setShakeStrength(ratio) {
    this.shakeStrength = Math.max(0, Math.min(1, Number(ratio) || 0));
    return this.shakeStrength;
  }

  _disposeObject(obj) {
    if (!obj) return;
    this.scene.remove(obj);
    obj.traverse((child) => {
      if (child.geometry && !this._sharedResources.has(child.geometry)) {
        child.geometry.dispose();
      }
      if (child.material) {
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const m of mats) {
          if (m && !this._sharedResources.has(m)) {
            m.dispose();
          }
        }
      }
    });
  }

  _initWoodPiecePool() {
    this.wedgeGeometries = {
      2: createWedgeGeometry(2),
      3: createWedgeGeometry(3),
      4: createWedgeGeometry(4),
      5: createWedgeGeometry(5),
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
    this.pieceCharcoalMat = this._matteMat(0x4a2a1a, {
      roughness: 0.92,
      metalness: 0.04,
      vertexColors: true,
      emissive: PALETTE.fireMid,
      emissiveIntensity: 0.72,
    });

    this.woodPoolMeshes = [];
    for (let i = 0; i < WORLD.pools.maxWoodPieces; i++) {
      const mesh = new THREE.Mesh(this.wedgeGeometries[4], this.pieceNormalMat);
      mesh.castShadow = true;
      mesh.visible = false;
      mesh.scale.setScalar(BALANCE.chop.pieceVisualScale);
      this.scene.add(mesh);
      this.woodPoolMeshes.push(mesh);
    }
  }

  _initParticlePool() {
    const maxP = WORLD.pools.maxParticles;
    const geom = new THREE.DodecahedronGeometry(0.085, 0);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.particleInstanced = new THREE.InstancedMesh(geom, mat, maxP);
    // 경계 구가 최초 1회(원점)만 계산되어 모닥불이 화면 밖이면 모든 파티클이 사라지므로 컬링 해제
    this.particleInstanced.frustumCulled = false;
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

  _initShockwave() {
    this.shockwaveMat = new THREE.MeshBasicMaterial({
      color: PALETTE.fireMid,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
    });
    this.shockwaveMesh = new THREE.Mesh(new THREE.RingGeometry(0.75, 1.0, 40), this.shockwaveMat);
    this.shockwaveMesh.rotation.x = -Math.PI * 0.5;
    this.shockwaveMesh.position.set(WORLD.hearthPos.x, 0.25, WORLD.hearthPos.z);
    this.shockwaveMesh.visible = false;
    this.scene.add(this.shockwaveMesh);
    this.shockwaveAnim = { active: false, progress: 0, maxRadius: 8 };

    // [Q] 폭염 파동 부채꼴 화염 열풍 콘
    this.heatConeMat = new THREE.MeshBasicMaterial({
      color: 0xff8c24,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.heatConeMesh = new THREE.Mesh(new THREE.CircleGeometry(1.0, 24, -0.68, 1.36), this.heatConeMat);
    this.heatConeMesh.rotation.x = -Math.PI * 0.5;
    this.heatConeMesh.position.set(WORLD.hearthPos.x, 0.34, WORLD.hearthPos.z);
    this.heatConeMesh.visible = false;
    this.scene.add(this.heatConeMesh);
    this.heatConeAnim = { active: false, progress: 0, maxRadius: 10, dirAngle: 0 };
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
    p.isSmoke = Boolean(opts.isSmoke);
    p.color.setHex(opts.color ?? 0xffffff);
  }

  _createTreeMesh(tree) {
    const root = new THREE.Group();
    const gy = getGroundElevation(tree.x, tree.z);
    root.position.set(tree.x, gy, tree.z);

    const species = tree.species || 'pine';
    const scale = 1.15 + (tree.tier - 1) * 0.35 + (tree.isGoldenGiant ? 0.3 : 0);
    const barkMat = this._getBarkMaterial(tree);

    // 밑동 그루터기 (벌목 후에도 남으며 도끼로 추가 제거 가능)
    const stumpRTop = (species === 'oak' ? 0.31 : (species === 'birch' ? 0.18 : 0.24)) * scale;
    const stumpRBot = (species === 'oak' ? 0.42 : (species === 'birch' ? 0.24 : 0.34)) * scale;
    const stump = new THREE.Mesh(
      new THREE.CylinderGeometry(stumpRTop, stumpRBot, 0.42, 8),
      [barkMat, this.matWoodInner, barkMat]
    );
    stump.position.y = 0.21;
    stump.castShadow = true;
    stump.receiveShadow = true;
    root.add(stump);
    root.userData.stumpMesh = stump;

    // 쓰러지는 상부 나무 그룹 (Pivot y = 0.38)
    const upperPivot = new THREE.Group();
    upperPivot.position.y = 0.38;

    let trunkTopR = 0.14 * scale;
    let trunkBotR = 0.25 * scale;
    let trunkH = 4.7 * scale;
    if (species === 'birch') {
      trunkTopR = 0.105 * scale;
      trunkBotR = 0.17 * scale;
      trunkH = 4.9 * scale;
    } else if (species === 'oak') {
      trunkTopR = 0.22 * scale;
      trunkBotR = 0.36 * scale;
      trunkH = 3.8 * scale;
    } else if (species === 'deadwood') {
      trunkTopR = 0.11 * scale;
      trunkBotR = 0.22 * scale;
      trunkH = 4.1 * scale;
    } else if (species === 'charred') {
      trunkTopR = 0.1 * scale;
      trunkBotR = 0.26 * scale;
      trunkH = 3.5 * scale;
    } else if (species === 'ironwood') {
      trunkTopR = 0.17 * scale;
      trunkBotR = 0.28 * scale;
    }

    const trunkGeom = new THREE.CylinderGeometry(trunkTopR, trunkBotR, trunkH, 16, 14);
    const trunkPos = trunkGeom.attributes.position;
    // 높이 분할을 도끼 홈 주변에 몰아 첫 타부터 날카로운 V자가 파이게 함 (아래 -> 위)
    const notchLocalY = BALANCE.chop.treeNotchHeight - 0.38;
    const rowHeights = [0, ...[-0.24, -0.14, -0.08, 0, 0.08, 0.14, 0.24, 0.36].map((o) => notchLocalY + o)];
    const lastRow = rowHeights[rowHeights.length - 1];
    for (let k = 1; k <= 6; k++) rowHeights.push(lastRow + ((trunkH - lastRow) * k) / 6);
    for (let row = 0; row <= 14; row++) {
      const h = rowHeights[14 - row];
      const radius = trunkBotR + (trunkTopR - trunkBotR) * (h / trunkH);
      for (let col = 0; col <= 16; col++) {
        const vi = row * 17 + col;
        const ang = (col / 16) * Math.PI * 2;
        trunkPos.setXYZ(vi, Math.sin(ang) * radius, h - trunkH * 0.5, Math.cos(ang) * radius);
      }
    }
    const basePos = new Float32Array(trunkPos.array);
    const barkColor = barkMat.color;
    const trunkColors = new Float32Array(trunkPos.count * 3);
    for (let i = 0; i < trunkPos.count; i++) {
      trunkColors[i * 3] = barkColor.r;
      trunkColors[i * 3 + 1] = barkColor.g;
      trunkColors[i * 3 + 2] = barkColor.b;
    }
    trunkGeom.setAttribute('color', new THREE.BufferAttribute(trunkColors, 3));
    const trunk = new THREE.Mesh(trunkGeom, species === 'ironwood' ? this.matTrunkMetal : this.matTrunkVertexColor);
    trunk.position.y = trunkH * 0.5;
    trunk.castShadow = true;
    trunk.userData.basePos = basePos;
    trunk.userData.baseBarkRGB = [barkColor.r, barkColor.g, barkColor.b];
    trunk.userData.trunkH = trunkH;
    trunk.userData.lastNotchDmg = -1;
    root.userData.trunkR = trunkBotR;
    trunk.userData.lastNotchDir = 0;
    upperPivot.add(trunk);
    root.userData.trunkMesh = trunk;

    // 모든 수종의 잎/수관 하단 높이를 월드 Y >= 3.1m 이상으로 유지해 플레이어 시야 확보 (눈높이 1.68m)
    if (species === 'birch' && !tree.isGoldenGiant) {
      // 흰 수피 위 검은 가로 줄무늬 밴드 7개
      for (let b = 0; b < 7; b++) {
        const tFrac = 0.1 + b * 0.115;
        const markY = trunkH * tFrac;
        const markR = trunkBotR + (trunkTopR - trunkBotR) * tFrac;
        const mark = new THREE.Mesh(
          new THREE.CylinderGeometry(markR * 1.05, markR * 1.05, 0.068 * scale, 8),
          this.matBirchMark
        );
        mark.position.y = markY;
        mark.rotation.z = (b % 2 === 0 ? 1 : -1) * 0.05;
        upperPivot.add(mark);
      }

      const canopyBaseY = Math.max(3.15, 2.75 * scale);
      const birchClusters = [
        [0, canopyBaseY + 0.95 * scale, 0, 0.88 * scale],
        [-0.48 * scale, canopyBaseY + 0.55 * scale, 0.25 * scale, 0.68 * scale],
        [0.46 * scale, canopyBaseY + 0.62 * scale, -0.22 * scale, 0.66 * scale],
        [0.18 * scale, canopyBaseY + 0.58 * scale, 0.45 * scale, 0.62 * scale],
        [-0.16 * scale, canopyBaseY + 1.38 * scale, -0.1 * scale, 0.62 * scale],
      ];
      for (const [cx, cy, cz, cr] of birchClusters) {
        const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(cr, 0), this.matLeavesBirch);
        crown.position.set(cx, cy, cz);
        crown.scale.set(1.05, 0.82, 1.05);
        crown.castShadow = true;
        upperPivot.add(crown);

        const cap = new THREE.Mesh(new THREE.DodecahedronGeometry(cr * 0.68, 0), this.matSnowCap);
        cap.position.set(cx, cy + cr * 0.42, cz);
        cap.scale.set(1.0, 0.4, 1.0);
        upperPivot.add(cap);
      }
    } else if (species === 'oak' && !tree.isGoldenGiant) {
      // 굵은 참나무 상단 가지 + 넓고 높은 둥근 수관
      const canopyBaseY = Math.max(3.05, 2.65 * scale);
      for (let br = 0; br < 3; br++) {
        const ang = (br / 3) * Math.PI * 2 + 0.35;
        const limb = new THREE.Mesh(
          new THREE.CylinderGeometry(0.085 * scale, 0.14 * scale, 1.25 * scale, 6),
          barkMat
        );
        limb.position.set(Math.cos(ang) * 0.44 * scale, canopyBaseY - 0.15 * scale, Math.sin(ang) * 0.44 * scale);
        limb.rotation.z = -Math.cos(ang) * 0.62;
        limb.rotation.x = Math.sin(ang) * 0.62;
        limb.castShadow = true;
        upperPivot.add(limb);
      }

      const oakClusters = [
        [0, canopyBaseY + 0.88 * scale, 0, 1.05 * scale],
        [-0.78 * scale, canopyBaseY + 0.58 * scale, 0.28 * scale, 0.84 * scale],
        [0.82 * scale, canopyBaseY + 0.6 * scale, -0.25 * scale, 0.82 * scale],
        [0.24 * scale, canopyBaseY + 0.55 * scale, 0.78 * scale, 0.8 * scale],
        [-0.22 * scale, canopyBaseY + 0.56 * scale, -0.76 * scale, 0.8 * scale],
        [0.05 * scale, canopyBaseY + 1.38 * scale, 0.04 * scale, 0.78 * scale],
      ];
      for (const [cx, cy, cz, cr] of oakClusters) {
        const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(cr, 0), this.matLeavesOak);
        crown.position.set(cx, cy, cz);
        crown.scale.set(1.15, 0.76, 1.15);
        crown.castShadow = true;
        upperPivot.add(crown);

        const cap = new THREE.Mesh(new THREE.DodecahedronGeometry(cr * 0.74, 0), this.matSnowCap);
        cap.position.set(cx, cy + cr * 0.38, cz);
        cap.scale.set(1.08, 0.35, 1.08);
        upperPivot.add(cap);
      }
    } else if (species === 'deadwood' && !tree.isGoldenGiant) {
      // 잎 없이 마르고 앙상한 회갈색 가지
      trunk.rotation.z = 0.045;
      for (let br = 0; br < 5; br++) {
        const ang = (br / 5) * Math.PI * 2 + 0.4;
        const len = (0.78 + (br % 2) * 0.34) * scale;
        const branch = new THREE.Mesh(
          new THREE.CylinderGeometry(0.032 * scale, 0.075 * scale, len, 6),
          barkMat
        );
        const by = (2.15 + br * 0.32) * scale;
        branch.position.set(Math.cos(ang) * len * 0.35, by, Math.sin(ang) * len * 0.35);
        branch.rotation.z = -Math.cos(ang) * (0.68 + (br % 2) * 0.16);
        branch.rotation.x = Math.sin(ang) * (0.68 + (br % 2) * 0.16);
        branch.castShadow = true;
        upperPivot.add(branch);
      }
    } else if (species === 'charred') {
      this._decorateCharredTree(root, upperPivot, { scale, trunkTopR, trunkBotR, trunkH });
    } else {
      // Pine & 서리 철목 & 거대 황금 고목: 첫 침엽 콘 바닥이 항상 Y >= 3.1m 이상에 위치
      const isIronwood = species === 'ironwood';
      const needleMat = isIronwood ? this.matIronwoodNeedles : (tree.isGoldenGiant ? this.matPineAncient : this.matPine);
      if (isIronwood) this._decorateIronwood(root, upperPivot, { trunkTopR, trunkBotR, trunkH });
      const tierLayers = tree.isGoldenGiant ? 4 : 3;
      const canopyBaseLocalY = Math.max(2.75, 2.48 * scale);
      for (let t = 0; t < tierLayers; t++) {
        const r = (1.28 - t * 0.24) * scale;
        const h = (1.52 - t * 0.15) * scale;
        const coneY = canopyBaseLocalY + h * 0.5 + t * 0.76 * scale;
        const cone = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), needleMat);
        cone.position.y = coneY;
        cone.castShadow = true;
        upperPivot.add(cone);

        const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.82, h * 0.42, 7), isIronwood ? this.matFrost : this.matSnowCap);
        cap.position.y = coneY + h * 0.3;
        upperPivot.add(cap);
      }
    }

    if (tree.isGoldenGiant) {
      // 짙은 고목 줄기 위 빛나는 황금 송진 링 3개 + 송진 옹이 결정 4개
      for (let i = 0; i < 3; i++) {
        const ringY = (0.62 + i * 0.72) * scale;
        const ringR = (0.24 - i * 0.025) * scale;
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(ringR, 0.032 * scale, 6, 14),
          this.matGoldenResinGlow
        );
        ring.rotation.x = Math.PI * 0.5;
        ring.rotation.y = i * 0.4;
        ring.position.y = ringY;
        upperPivot.add(ring);
      }
      for (let k = 0; k < 4; k++) {
        const ang = (k / 4) * Math.PI * 2 + 0.4;
        const knot = new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.095 * scale, 0),
          this.matGoldenResinGlow
        );
        knot.position.set(
          Math.cos(ang) * 0.23 * scale,
          (0.45 + k * 0.52) * scale,
          Math.sin(ang) * 0.23 * scale
        );
        upperPivot.add(knot);
      }
    }

    root.add(upperPivot);
    root.userData.upperPivot = upperPivot;

    // 해빙토 자연 재생 새싹 (stump/cleared 상태에서 regrowProgress > 0.22 시 돋아남)
    const saplingPivot = new THREE.Group();
    saplingPivot.position.set(0.32, 0.02, 0.12);
    const sapStem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, 0.45, 5), barkMat);
    sapStem.position.y = 0.22;
    const sapLeafMat = species === 'birch' ? this.matLeavesBirch : (species === 'oak' ? this.matLeavesOak : this.matPine);
    const isBare = species === 'deadwood' || species === 'charred';
    const sapLeaves = isBare
      ? new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.045, 0.35, 5), barkMat)
      : new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.75, 6), sapLeafMat);
    sapLeaves.position.y = isBare ? 0.45 : 0.62;
    saplingPivot.add(sapStem, sapLeaves);
    saplingPivot.visible = false;
    root.add(saplingPivot);
    root.userData.saplingPivot = saplingPivot;

    this.scene.add(root);
    return root;
  }

  /** 벼락 맞은 탄화목: 부러진 우듬지·짧은 가지와 붉게 달아오른 숯맥 */
  _decorateCharredTree(root, upperPivot, { scale, trunkTopR, trunkBotR, trunkH }) {
    for (let i = 0; i < 3; i++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(trunkTopR * 0.6, (0.9 - i * 0.22) * scale, 4), this.matBarkCharred);
      const ang = i * 2.1;
      spike.position.set(Math.cos(ang) * trunkTopR * 0.45, trunkH + (0.4 - i * 0.1) * scale, Math.sin(ang) * trunkTopR * 0.45);
      spike.rotation.z = -Math.cos(ang) * 0.14;
      spike.castShadow = true;
      upperPivot.add(spike);
    }
    for (let i = 0; i < 4; i++) {
      const ang = i * 1.7 + 0.5;
      const len = (0.6 + (i % 2) * 0.35) * scale;
      const limb = new THREE.Mesh(new THREE.ConeGeometry(0.075 * scale, len, 5), this.matBarkCharred);
      limb.position.set(Math.cos(ang) * len * 0.4, (2.0 + i * 0.32) * scale, Math.sin(ang) * len * 0.4);
      limb.rotation.set(Math.sin(ang) * 0.95, 0, -Math.cos(ang) * 0.95);
      limb.castShadow = true;
      upperPivot.add(limb);
    }
    // 줄기를 타고 지그재그로 갈라진 숯맥. 도끼 홈 아래쪽은 첫 타격에 떨어져 나감
    const lowVeins = new THREE.Group();
    upperPivot.add(lowVeins);
    root.userData.lowDecor = lowVeins;
    const at = (ang, y) => {
      const r = (trunkBotR + (trunkTopR - trunkBotR) * (y / trunkH)) * 0.985;
      return new THREE.Vector3(Math.cos(ang) * r, y, Math.sin(ang) * r);
    };
    for (let v = 0; v < 5; v++) {
      let ang = (v / 5) * Math.PI * 2 + 0.3;
      let y = 0.15 + (v % 2) * 0.25;
      for (let k = 0; k < 11 && y < trunkH * 0.92; k++) {
        const from = at(ang, y);
        ang += (k % 2 ? 1 : -1) * (0.16 + ((v * 7 + k * 3) % 5) * 0.05);
        y += 0.2 + ((v * 3 + k * 5) % 4) * 0.07;
        const span = at(ang, y).sub(from);
        const vein = new THREE.Mesh(new THREE.BoxGeometry(0.02 + (k % 3) * 0.008, span.length() * 1.04, 0.03), this.matCharredVein);
        vein.position.copy(from).addScaledVector(span, 0.5);
        vein.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, span.normalize());
        (from.y < 1.45 ? lowVeins : upperPivot).add(vein);
      }
    }
  }

  /** 서리 철목: 줄기와 밑동에 돋은 서리 결정 */
  _decorateIronwood(root, upperPivot, { trunkTopR, trunkBotR, trunkH }) {
    const low = new THREE.Group();
    upperPivot.add(low);
    root.userData.lowDecor = low;
    for (let i = 0; i < 20; i++) {
      const ang = i * 2.4;
      const y = 0.1 + i * 0.15;
      const size = 0.05 + ((i * 7) % 5) * 0.014;
      const crystal = new THREE.Mesh(new THREE.ConeGeometry(size, size * 4.2, 5), this.matFrost);
      const r = trunkBotR + (trunkTopR - trunkBotR) * (y / trunkH);
      crystal.position.set(Math.cos(ang) * (r + size), y, Math.sin(ang) * (r + size));
      crystal.quaternion.setFromUnitVectors(
        THREE.Object3D.DEFAULT_UP,
        new THREE.Vector3(Math.cos(ang), 0.9, Math.sin(ang)).normalize()
      );
      (y < 1.45 ? low : upperPivot).add(crystal);
    }
  }

  /**
   * 서 있는 나무 원기둥 버텍스를 타격 방향에서 안쪽으로 V자 쐐기 모양으로 실제 변형하고 속살(#D9A76A)을 노출
   */
  _updateTrunkVNotch(trunkMesh, damageRatio, hitDir = 0, severed = false, notchY = BALANCE.chop.treeNotchHeight) {
    if (!trunkMesh || !trunkMesh.userData.basePos) return;
    const dmg = Math.max(0, Math.min(0.95, damageRatio || 0));
    const dir = hitDir || 0;
    if (
      trunkMesh.userData.severed === severed &&
      Math.abs((trunkMesh.userData.lastNotchDmg ?? -1) - dmg) < 0.015 &&
      Math.abs((trunkMesh.userData.lastNotchDir ?? 0) - dir) < 0.05
    ) {
      return;
    }
    trunkMesh.userData.severed = severed;
    trunkMesh.userData.lastNotchDmg = dmg;
    trunkMesh.userData.lastNotchDir = dir;

    const geom = trunkMesh.geometry;
    const posAttr = geom.attributes.position;
    const colAttr = geom.attributes.color;
    const basePos = trunkMesh.userData.basePos;
    const [br, bg, bb] = trunkMesh.userData.baseBarkRGB;
    const trunkH = trunkMesh.userData.trunkH || 4.0;
    const innerR = this._woodInnerColor.r * 1.35;
    const innerG = this._woodInnerColor.g * 1.35;
    const innerB = this._woodInnerColor.b * 1.35;

    if (dmg <= 0.01) {
      posAttr.array.set(basePos);
      for (let i = 0; i < posAttr.count; i++) {
        colAttr.setXYZ(i, br, bg, bb);
      }
      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
      geom.computeVertexNormals();
      return;
    }

    const baseNotchY = -trunkH * 0.5 + (BALANCE.chop.treeNotchHeight - 0.38);
    const notchCenterY = -trunkH * 0.5 + (notchY - 0.38);
    // 윗면은 비스듬히 크게, 아랫면은 평평한 턱으로 파임 (사선 베기 + 수평 베기)
    const upBand = 0.09 + dmg * 0.17;
    const downBand = 0.06 + dmg * 0.05;
    const notchShift = notchY - BALANCE.chop.treeNotchHeight;
    const faceX = -Math.cos(dir);
    const faceZ = -Math.sin(dir);

    for (let i = 0; i < posAttr.count; i++) {
      const bx = basePos[i * 3];
      // 부러진 뒤에는 홈 아래쪽을 잘라냄 (아랫부분은 그루터기로 남음)
      const rawY = basePos[i * 3 + 1];
      // 홈 주변에 몰아둔 높이 분할을 실제 홈 높이로 함께 이동
      const shiftedY = Math.abs(rawY - baseNotchY) < 0.37 ? rawY + notchShift : rawY;
      const by = severed ? Math.max(notchCenterY, shiftedY) : shiftedY;
      const bz = basePos[i * 3 + 2];
      const dy = Math.abs(by - notchCenterY);
      const rad = Math.hypot(bx, bz);
      const halfBandY = by >= notchCenterY ? upBand : downBand;

      if (dy < halfBandY && rad > 0.001) {
        const dot = (bx * faceX + bz * faceZ) / rad;
        if (dot > -0.15) {
          const yWeight = 1 - dy / halfBandY;
          const angWeight = Math.min(1, Math.max(0, (dot + 0.15) / 1.15));
          const vProfile = Math.pow(yWeight, 0.85) * Math.pow(angWeight, 0.75);
          const carve = Math.min(0.88, (0.22 + dmg * 0.68) * vProfile);
          const scaleR = Math.max(0.12, 1 - carve);
          posAttr.setXYZ(i, bx * scaleR, by, bz * scaleR);
          const woodMix = Math.min(1, vProfile * (1.3 + dmg * 1.2));
          colAttr.setXYZ(
            i,
            br + (innerR - br) * woodMix,
            bg + (innerG - bg) * woodMix,
            bb + (innerB - bb) * woodMix
          );
          continue;
        }
      }
      posAttr.setXYZ(i, bx, by, bz);
      colAttr.setXYZ(i, br, bg, bb);
    }

    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    geom.computeVertexNormals();
  }

  /** 홈에서 끊어진 윗부분을 홈 안쪽(힌지)을 축으로 dir 쪽으로 기울임 */
  _poseSeveredTree(mesh, dir, tilt, notchY) {
    const pivot = mesh.userData.upperPivot;
    const hingeR = mesh.userData.trunkR * 0.6;
    const hx = Math.cos(dir) * hingeR;
    const hz = Math.sin(dir) * hingeR;
    this._fallAxis.set(Math.sin(dir), 0, -Math.cos(dir));
    pivot.quaternion.setFromAxisAngle(this._fallAxis, tilt);
    pivot.position.set(-hx, 0.38 - notchY, -hz).applyQuaternion(pivot.quaternion);
    pivot.position.x += hx;
    pivot.position.y += notchY;
    pivot.position.z += hz;
  }

  /** 그루터기와 기울어진 윗기둥 사이를 잇는 섬유 가닥 (기울수록 길고 가늘게 팽팽해짐) */
  _updateTreeFibers(mesh, dir, notchY, tension) {
    const { strips } = BALANCE.chop.felling.creak;
    if (!mesh.userData.fibers) {
      mesh.userData.fibers = Array.from({ length: strips }, (_, i) => {
        const strip = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 4), this.matFiber);
        strip.userData.depth = 0.46 + (((i * 3) % strips) / strips) * 0.42;
        strip.userData.thick = 0.013 + (i % 3) * 0.005;
        mesh.add(strip);
        return strip;
      });
    }
    const radius = mesh.userData.trunkR * 0.9; // 그루터기 윗면 밖으로 삐져나오지 않게
    const pivot = mesh.userData.upperPivot;
    mesh.userData.fibers.forEach((strip, i) => {
      const depth = strip.userData.depth;
      const side = (i / (strips - 1) - 0.5) * 1.5 * radius * Math.sqrt(1 - depth * depth);
      const px = -Math.cos(dir) * depth * radius - Math.sin(dir) * side;
      const pz = -Math.sin(dir) * depth * radius + Math.cos(dir) * side;
      const low = new THREE.Vector3(px, notchY - 0.015, pz);
      const span = new THREE.Vector3(px * 0.9, notchY - 0.34 + depth * 0.22, pz * 0.9)
        .applyQuaternion(pivot.quaternion)
        .add(pivot.position)
        .sub(low);
      const length = span.length();
      strip.position.copy(low).addScaledVector(span, 0.5);
      if (i % 2) span.negate(); // 위아래로 번갈아 뾰족하게
      strip.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, span.normalize());
      const thick = strip.userData.thick * (1.35 - 0.5 * tension);
      strip.scale.set(thick, length, thick);
    });
  }

  _clearTreeFibers(mesh) {
    for (const strip of mesh.userData.fibers || []) {
      strip.geometry.dispose();
      mesh.remove(strip);
    }
    mesh.userData.fibers = null;
  }

  /** 막타: 팽팽하던 섬유 가닥이 끊어져 사방으로 튕겨 나감 */
  _snapTreeFibers(mesh) {
    for (const strip of mesh.userData.fibers) {
      this.scene.attach(strip);
      const ang = Math.random() * Math.PI * 2;
      const speed = 1.6 + Math.random() * 2.4;
      this.flyingFibers.push({
        strip,
        life: 0.8,
        vel: new THREE.Vector3(Math.cos(ang) * speed, 1.8 + Math.random() * 2.2, Math.sin(ang) * speed),
        spin: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(34),
      });
    }
    mesh.userData.fibers = null;
  }

  _updateFlyingFibers(dt) {
    this.flyingFibers = this.flyingFibers.filter((f) => {
      f.life -= dt;
      if (f.life <= 0) {
        f.strip.geometry.dispose();
        this.scene.remove(f.strip);
        return false;
      }
      f.vel.y -= 9.8 * dt;
      f.strip.position.addScaledVector(f.vel, dt);
      f.strip.rotation.x += f.spin.x * dt;
      f.strip.rotation.y += f.spin.y * dt;
      f.strip.rotation.z += f.spin.z * dt;
      return true;
    });
  }

  /** 전조: 윗부분이 쓰러질 방향으로 기우뚱하며 섬유 가닥에 매달려 버팀 */
  _updateCreakingTree(tree, mesh) {
    const { hpRatio, leanMinDeg, leanMaxDeg } = BALANCE.chop.felling.creak;
    const hpFrac = tree.hp / Math.max(1, tree.maxHp);
    const targetLean = ((leanMinDeg + (leanMaxDeg - leanMinDeg) * (1 - hpFrac / hpRatio)) * Math.PI) / 180;
    const prevLean = mesh.userData.creakLean || 0;
    const lean = prevLean + (targetLean - prevLean) * Math.min(1, this._worldDt * 3.2);
    mesh.userData.creakLean = lean;
    const tension = lean / targetLean;
    const decay = Math.min(1, (tree.hitFlash || 0) / 0.36);
    const sway = Math.sin((1 - decay) * Math.PI * 4.5) * 0.02 * decay;
    const dir = tree.hitDir || 0;
    const notchY = getTreeNotchY(tree);
    const radius = mesh.userData.trunkR;
    this._poseSeveredTree(mesh, dir, lean + sway, notchY);
    this._updateTrunkVNotch(mesh.userData.trunkMesh, 1 - hpFrac, dir, true, notchY);
    this._updateTreeFibers(mesh, dir, notchY, tension);

    // 기우는 동안은 톱밥이 우수수, 멈춘 뒤에는 가끔씩
    mesh.userData.dustAccum = (mesh.userData.dustAccum || 0) + this._worldDt * (tension < 0.97 ? 30 : 5);
    while (mesh.userData.dustAccum >= 1) {
      mesh.userData.dustAccum -= 1;
      const side = (Math.random() - 0.5) * 1.4 * radius;
      this.spawnParticle({
        x: tree.x - Math.cos(dir) * radius * 0.9 - Math.sin(dir) * side,
        y: mesh.position.y + notchY + 0.05,
        z: tree.z - Math.sin(dir) * radius * 0.9 + Math.cos(dir) * side,
        vx: -Math.cos(dir) * 0.25,
        vy: 0,
        vz: -Math.sin(dir) * 0.25,
        gravity: -3.2,
        scale: 0.16 + Math.random() * 0.12,
        maxLife: 0.7,
        color: 0xf2d3a2,
      });
    }
  }

  _createTrunkMesh(trunk) {
    const grp = new THREE.Group();
    const scale = 1 + (trunk.tier - 1) * 0.16;
    const barkMat = this._getBarkMaterial(trunk);
    const { length, offsets: cutOffsets } = getTrunkCuts(trunk);
    // 절단선마다 고리 7줄을 몰아넣어 _carveLogCuts에서 V자로 파냄
    const rows = [
      { x: -length * 0.5 },
      ...cutOffsets.flatMap((x, cut) => [-1, -0.94, -0.5, 0, 0.5, 0.94, 1].map((frac) => ({ x, cut, frac }))),
      { x: length * 0.5 },
    ];
    const geom = new THREE.CylinderGeometry(0.26 * scale, 0.29 * scale, length, 20, rows.length - 1);
    geom.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geom.attributes.position.count * 3).fill(1), 3));
    const cyl = new THREE.Mesh(geom, [
      trunk.species === 'ironwood' ? this.matTrunkMetal : this.matTrunkVertexColor,
      this.matWoodInner,
      this.matWoodInner,
    ]);
    cyl.rotation.z = Math.PI * 0.5;
    cyl.position.y = 0.26 * scale;
    cyl.castShadow = true;
    cyl.receiveShadow = true;
    grp.add(cyl);
    grp.userData.log = { geom, rows, length, scale, barkColor: barkMat.color, carved: null };

    // 토막낼 절단 가이드 링
    const cutRings = [];
    for (const cx of cutOffsets) {
      const guideRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.288 * scale, 0.017, 6, 14),
        this.matGuideRing
      );
      guideRing.rotation.y = Math.PI * 0.5;
      guideRing.position.set(cx, 0.26 * scale, 0);
      grp.add(guideRing);
      cutRings.push(guideRing);
    }
    grp.userData.cutRings = cutRings;

    if (trunk.isGoldenGiant) {
      for (const xOff of [-0.52, 0.48]) {
        if (Math.abs(xOff) > length * 0.5 - 0.08) continue;
        const resinBand = new THREE.Mesh(
          new THREE.TorusGeometry(0.285 * scale, 0.03 * scale, 6, 14),
          this.matGoldenResinGlow
        );
        resinBand.rotation.y = Math.PI * 0.5;
        resinBand.position.set(xOff, 0.26 * scale, 0);
        grp.add(resinBand);
      }
    }

    const gy = getGroundElevation(trunk.x, trunk.z);
    grp.position.set(trunk.x, gy, trunk.z);
    grp.rotation.y = -trunk.rotY;
    this.scene.add(grp);
    return grp;
  }

  /** 절단선별 피해량만큼 원목 윗면을 축과 수직인 V자로 파내고 속살을 드러냄 */
  _carveLogCuts(log, damageRatios) {
    const key = damageRatios.map((d) => d.toFixed(2)).join();
    if (log.carved === key) return;
    log.carved = key;
    const { position, color } = log.geom.attributes;
    log.rows.forEach((row, ri) => {
      const dmg = row.cut == null ? 0 : damageRatios[row.cut];
      const x = row.x + (row.frac || 0) * (0.07 + 0.12 * dmg);
      const radius = (0.26 + 0.03 * (x / log.length + 0.5)) * log.scale;
      const depth = dmg > 0.02 ? radius * (0.35 + 1.4 * dmg) * (1 - Math.abs(row.frac || 0)) : 0;
      for (let col = 0; col <= 20; col++) {
        const ang = (col / 20) * Math.PI * 2;
        const up = Math.sin(ang) * radius;
        const floor = radius - depth;
        const cutAway = depth > 0 && up > floor;
        const vi = ri * 21 + col;
        // 원기둥은 눕혀져 있어 로컬 +X가 위, 로컬 -Y가 원목 축 방향
        position.setXYZ(vi, cutAway ? floor : up, -x, Math.cos(ang) * radius);
        const c = cutAway ? this._woodInnerColor : log.barkColor;
        const shade = cutAway && row.frac === 0 ? 0.55 : 1; // 홈 바닥은 그늘지게
        color.setXYZ(vi, c.r * shade, c.g * shade, c.b * shade);
      }
    });
    position.needsUpdate = true;
    color.needsUpdate = true;
  }

  _createRoundMesh(round) {
    const grp = new THREE.Group();
    const scale = 1 + (round.tier - 1) * 0.12;
    const rTop = 0.42 * scale;
    const rBot = 0.44 * scale;
    const h = 0.52;
    const outerMat = this._getBarkMaterial(round);

    const splitPivot = new THREE.Group();
    splitPivot.rotation.y = round.grainAngle;
    grp.add(splitPivot);

    const buildHalfGroup = (flipHalf) => {
      const holder = new THREE.Group();
      const inner = new THREE.Group();
      if (flipHalf) inner.rotation.y = Math.PI;
      holder.add(inner);

      const halfGeom = new THREE.CylinderGeometry(rTop, rBot, h, 7, 1, false, 0, Math.PI);
      const halfCyl = new THREE.Mesh(halfGeom, [outerMat, this.matWoodInner, this.matWoodInner]);
      halfCyl.position.y = h * 0.5;
      halfCyl.castShadow = true;
      halfCyl.receiveShadow = true;
      inner.add(halfCyl);

      const innerFace = new THREE.Mesh(new THREE.PlaneGeometry(rBot * 2, h), this.matSplitInner);
      innerFace.rotation.y = Math.PI * 0.5;
      innerFace.position.y = h * 0.5;
      inner.add(innerFace);

      if (round.isGoldenGiant) {
        const resinArc = new THREE.Mesh(
          new THREE.TorusGeometry(rBot * 0.99, 0.028 * scale, 5, 10, Math.PI),
          this.matGoldenResinGlow
        );
        resinArc.rotation.x = Math.PI * 0.5;
        resinArc.rotation.z = -Math.PI * 0.5;
        resinArc.position.y = h * 0.5;
        inner.add(resinArc);
      }

      splitPivot.add(holder);
      return holder;
    };

    const halfA = buildHalfGroup(false);
    const halfB = buildHalfGroup(true);

    // 타격 시 절단선을 따라 깊어지는 짙은 균열(Crack/Fissure)
    const crackGroup = new THREE.Group();
    const crackTop = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.018, rBot * 1.96), this.matCrackSeam);
    crackTop.position.y = h + 0.004;
    const crackFront = new THREE.Mesh(new THREE.BoxGeometry(0.026, h, 0.03), this.matCrackSeam);
    crackFront.position.set(0, h * 0.5, rBot * 0.96);
    const crackBack = new THREE.Mesh(new THREE.BoxGeometry(0.026, h, 0.03), this.matCrackSeam);
    crackBack.position.set(0, h * 0.5, -rBot * 0.96);
    crackGroup.add(crackTop, crackFront, crackBack);
    crackGroup.visible = false;
    splitPivot.add(crackGroup);

    grp.userData.splitPivot = splitPivot;
    grp.userData.halfA = halfA;
    grp.userData.halfB = halfB;
    grp.userData.crackGroup = crackGroup;

    this.scene.add(grp);
    return grp;
  }

  _createPropMesh(prop) {
    const grp = new THREE.Group();
    const gy = getGroundElevation(prop.x, prop.z);
    grp.position.set(prop.x, gy, prop.z);

    if (prop.type === 'stone') {
      for (let i = 0; i < 3; i++) {
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24 - i * 0.03, 0), this.matStone);
        rock.position.set((i - 1) * 0.18, 0.16, (i % 2) * 0.14);
        rock.castShadow = true;
        grp.add(rock);
      }
    } else if (prop.type === 'scrap') {
      const variant = prop.variant || 'debris';
      if (variant === 'minecart') {
        const tub = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.36, 0.54), this.matScrap);
        tub.position.y = 0.30;
        tub.castShadow = true;
        const rim = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.06, 0.60), this.matScrapShiny);
        rim.position.y = 0.48;
        grp.add(tub, rim);
        for (const [wx, wz] of [[-0.28, -0.26], [0.28, -0.26], [-0.28, 0.26], [0.28, 0.26]]) {
          const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 8), this.matScrapShiny);
          wheel.rotation.x = Math.PI * 0.5;
          wheel.position.set(wx, 0.11, wz);
          grp.add(wheel);
        }
      } else if (variant === 'rebar') {
        const chunk = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 0), this.matStone);
        chunk.position.set(-0.08, 0.16, 0.04);
        chunk.castShadow = true;
        grp.add(chunk);
        for (let i = 0; i < 5; i++) {
          const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.78, 6), this.matScrapShiny);
          rod.position.set((i - 2) * 0.08, 0.24 + (i % 2) * 0.06, ((i % 3) - 1) * 0.06);
          rod.rotation.set(0.35 + i * 0.12, i * 0.4, 1.05 - i * 0.15);
          rod.castShadow = true;
          grp.add(rod);
        }
      } else if (variant === 'drum') {
        const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.27, 0.66, 10), this.matScrap);
        drum.position.set(0, 0.24, 0);
        drum.rotation.set(0.22, 0.4, 1.12);
        drum.castShadow = true;
        const band = new THREE.Mesh(new THREE.CylinderGeometry(0.275, 0.275, 0.10, 10), this.matScrapShiny);
        band.position.copy(drum.position);
        band.rotation.copy(drum.rotation);
        grp.add(drum, band);
      } else {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.18, 0.26), this.matScrap);
        beam.position.y = 0.16;
        beam.rotation.set(0.2, 0.5, -0.22);
        beam.castShadow = true;
        const gear = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.09, 8), this.matScrapShiny);
        gear.position.set(0.14, 0.24, 0.12);
        gear.rotation.x = 0.85;
        grp.add(beam, gear);
      }
      const sparkle = new THREE.Mesh(new THREE.OctahedronGeometry(0.095, 0), this.matScrapSparkle);
      sparkle.position.set(0, 0.66, 0);
      grp.add(sparkle);
      grp.userData.sparkle = sparkle;
    } else if (prop.type === 'crate') {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(0.72, 0.48, 0.54),
        this._matteMat(0x7c5634, { roughness: 0.86 })
      );
      box.position.y = 0.24;
      box.castShadow = true;
      const strap1 = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 0.56), this.matCanisterBand);
      strap1.position.set(-0.2, 0.24, 0);
      const strap2 = strap1.clone();
      strap2.position.set(0.2, 0.24, 0);
      const lockBadge = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.14, 0.08),
        this._matteMat(0xffe169, { emissive: PALETTE.goldenResin, emissiveIntensity: 0.9 })
      );
      lockBadge.position.set(0, 0.28, 0.27);
      grp.add(box, strap1, strap2, lockBadge);
    } else {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.65, 10), this.matCanister);
      body.position.y = 0.34;
      body.castShadow = true;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.23, 0.12, 10), this.matCanisterBand);
      band.position.y = 0.42;
      grp.add(body, band);
    }

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.4, 0.46, 16),
      new THREE.MeshBasicMaterial({ color: PALETTE.goldenResin, transparent: true, opacity: 0.7, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI * 0.5;
    ring.position.y = 0.05;
    grp.add(ring);
    grp.userData.ring = ring;

    this.scene.add(grp);
    return grp;
  }

  _getSnowSurfaceY(x, z) {
    const gy = getGroundElevation(x, z);
    const d = Math.max(0, this.game.snowGrid.getDepthAtWorld(x, z));
    if (d <= 0.01) return gy;
    const wallScale = d >= SNOW_BARRIER_DEPTH ? 1.42 : 1.0;
    return gy + d * wallScale;
  }

  _beginRoundSplit(roundId, yaw) {
    const mesh = this.roundMeshMap.get(roundId);
    if (!mesh) return;
    this.roundMeshMap.delete(roundId);
    mesh.userData.crackGroup.visible = false;
    mesh.visible = true;
    mesh.userData.splitPivot.rotation.y = yaw;
    mesh.rotation.set(0, 0, 0);
    mesh.position.set(
      WORLD.blockPos.x,
      getGroundElevation(WORLD.blockPos.x, WORLD.blockPos.z) + 0.62,
      WORLD.blockPos.z
    );
    this.splittingRounds.push({ mesh, elapsed: 0 });
  }

  /** 도끼가 박힌 토막을 결 따라 벌림. 월드 시간 기준이라 히트스톱 동안은 살짝 갈라진 채 멈춤 */
  _updateSplittingRounds(worldDt) {
    for (let i = this.splittingRounds.length - 1; i >= 0; i--) {
      const s = this.splittingRounds[i];
      s.elapsed += worldDt;
      const u = s.elapsed / BALANCE.chop.splitOpenSec;
      if (u >= 1) {
        this._disposeObject(s.mesh);
        this.splittingRounds.splice(i, 1);
        continue;
      }
      const { halfA, halfB } = s.mesh.userData;
      const sep = 0.015 + 0.055 * u;
      halfA.position.x = sep;
      halfB.position.x = -sep;
      halfA.rotation.z = -0.22 * u;
      halfB.rotation.z = 0.22 * u;
    }
  }

  _syncDynamicEntities() {
    const ents = this.game.state.entities;
    const p = this.game.state.player;

    // 1. Trees
    const activeTreeIds = new Set();
    for (const tree of ents.trees) {
      activeTreeIds.add(tree.id);
      let mesh = this.treeMeshMap.get(tree.id);
      if (!mesh) {
        mesh = this._createTreeMesh(tree);
        this.treeMeshMap.set(tree.id, mesh);
      }

      const pivot = mesh.userData.upperPivot;
      const sapling = mesh.userData.saplingPivot;
      const trunkMesh = mesh.userData.trunkMesh;
      const stumpMesh = mesh.userData.stumpMesh;
      if (mesh.userData.lowDecor) mesh.userData.lowDecor.visible = tree.state === 'standing' && tree.hp >= tree.maxHp;
      if (tree.species === 'charred' && tree.state === 'standing') this._emitCharredSmoke(tree, mesh);
      if (stumpMesh) {
        stumpMesh.visible = tree.state !== 'cleared';
        // 서 있는 동안은 줄기에 가려진 밑동, 부러지면 홈 높이까지 남는 그루터기
        const stumpH = tree.state === 'standing' && !isTreeCreaking(tree) ? 0.42 : getTreeNotchY(tree);
        stumpMesh.scale.y = stumpH / 0.42;
        stumpMesh.position.y = stumpH * 0.5;
        if (tree.state === 'stump' && tree.hitFlash > 0) {
          const decay = Math.min(1, tree.hitFlash / 0.24);
          const osc = Math.sin((1 - decay) * Math.PI * 3.5) * 0.08 * decay;
          stumpMesh.rotation.set(osc, 0, -osc);
        } else {
          stumpMesh.rotation.set(0, 0, 0);
        }
      }
      if (isTreeCreaking(tree)) {
        pivot.visible = true;
        if (sapling) sapling.visible = false;
        this._updateCreakingTree(tree, mesh);
      } else if (tree.state === 'standing') {
        pivot.visible = true;
        mesh.userData.creakLean = 0;
        this._clearTreeFibers(mesh);
        pivot.position.set(0, 0.38, 0);
        if (sapling) sapling.visible = false;
        if (tree.hitFlash > 0) {
          const decay = Math.min(1, tree.hitFlash / 0.36);
          const osc = Math.sin((1 - decay) * Math.PI * 4.5) * 0.095 * decay;
          const hDir = tree.hitDir || 0;
          pivot.rotation.set(Math.sin(hDir) * osc, 0, -Math.cos(hDir) * osc);
        } else {
          pivot.rotation.set(0, 0, 0);
        }
        if (trunkMesh) {
          const treeDmg = Math.min(1, Math.max(0, 1 - tree.hp / Math.max(1, tree.maxHp)));
          this._updateTrunkVNotch(trunkMesh, treeDmg, tree.hitDir || 0, false, getTreeNotchY(tree));
        }
      } else if (tree.state === 'falling') {
        pivot.visible = true;
        if (sapling) sapling.visible = false;
        // 정적 동안 미세하게 기울며 버티다가, 홈을 축으로 점점 빠르게 쓰러짐
        const holdMax = BALANCE.chop.treeFallHoldSec;
        const lean = (mesh.userData.creakLean || 0) + 0.035 * (1 - Math.min(1, (tree.fallHoldSec || 0) / holdMax));
        const tilt = lean + Math.pow(Math.min(1, tree.fallProgress), 2.6) * (Math.PI * 0.48 - lean);
        const notchY = getTreeNotchY(tree);
        if (mesh.userData.fibers) this._snapTreeFibers(mesh);
        this._poseSeveredTree(mesh, tree.fallDir, tilt, notchY);
        if (trunkMesh) this._updateTrunkVNotch(trunkMesh, 0.95, tree.hitDir || 0, true, notchY);
      } else {
        pivot.visible = false;
        if (trunkMesh) {
          this._updateTrunkVNotch(trunkMesh, 0, 0);
        }
        if (sapling) {
          const prog = tree.regrowProgress || 0;
          sapling.visible = prog > 0.22;
          if (sapling.visible) {
            const s = 0.25 + prog * 0.95;
            sapling.scale.set(s, s, s);
          }
        }
      }
    }

    // 2. Trunks
    const activeTrunkIds = new Set();
    for (const trunk of ents.trunks) {
      activeTrunkIds.add(trunk.id);
      let mesh = this.trunkMeshMap.get(trunk.id);
      if (!mesh) {
        mesh = this._createTrunkMesh(trunk);
        this.trunkMeshMap.set(trunk.id, mesh);
      }
      const surfY = this._getSnowSurfaceY(trunk.x, trunk.z);
      const flashShake = (trunk.hitFlash || 0) > 0
        ? Math.sin((trunk.hitFlash / 0.24) * Math.PI * 3) * 0.035
        : 0;
      mesh.position.set(trunk.x, surfY + Math.abs(flashShake) + this._getDropHeight(trunk), trunk.z);
      mesh.rotation.y = -trunk.rotY;
      mesh.rotation.z = flashShake * 0.8;

      if (mesh.userData.cutRings) {
        const { cutHp } = getTrunkCuts(trunk);
        const aimed = this.game.aimedCut;
        this._carveLogCuts(mesh.userData.log, mesh.userData.cutRings.map((_, i) => Math.min(1, (trunk.cutDamage?.[i] || 0) / cutHp)));
        mesh.userData.cutRings.forEach((ring, i) => {
          // 지금 치면 잘릴 절단선만 밝고 굵게
          const isAimed = aimed?.trunkId === trunk.id && aimed.cutIndex === i;
          ring.material = isAimed ? this.matGuideRingAimed : this.matGuideRing;
          // 홈이 파인 뒤에는 V자가 가려지지 않게 얇게
          ring.scale.set(isAimed ? 1.06 : 1, isAimed ? 1.06 : 1, isAimed && !trunk.cutDamage?.[i] ? 2.2 : 0.8);
        });
      }
    }
    for (const [id, mesh] of this.trunkMeshMap) {
      if (!activeTrunkIds.has(id)) {
        this._disposeObject(mesh);
        this.trunkMeshMap.delete(id);
      }
    }

    // 3. Rounds
    const activeRoundIds = new Set();
    const { refillTimer, refillFrom } = this.game.state.blockWork;
    for (const round of ents.rounds) {
      activeRoundIds.add(round.id);
      let mesh = this.roundMeshMap.get(round.id);
      if (!mesh) {
        mesh = this._createRoundMesh(round);
        this.roundMeshMap.set(round.id, mesh);
      }
      const rx = round.onBlock ? WORLD.blockPos.x : round.x;
      const rz = round.onBlock ? WORLD.blockPos.z : round.z;
      const gy = getGroundElevation(rx, rz);
      const bounceOffset = round.y !== undefined ? Math.max(0, round.y - gy) : 0;
      const baseY = round.onBlock ? gy + 0.62 : this._getSnowSurfaceY(rx, rz) + bounceOffset + 0.02;
      const hopY = round.popAnim > 0 && round.onBlock ? Math.sin(Math.min(1, round.popAnim) * Math.PI) * 0.24 : 0;
      mesh.position.set(rx, baseY + hopY + this._getDropHeight(round), rz);
      mesh.userData.splitPivot.rotation.y = round.grainAngle;
      if (round.onBlock && refillFrom) {
        // 대기 자리에서 포물선으로 날아올라 모탕 정중앙에 '탁'
        const k = 1 - refillTimer / BALANCE.chop.blockWork.refillHopSec;
        const fromY = this._getSnowSurfaceY(refillFrom.x, refillFrom.z);
        mesh.position.set(
          refillFrom.x + (rx - refillFrom.x) * k,
          fromY + (baseY - fromY) * k + Math.sin(k * Math.PI) * 0.42,
          refillFrom.z + (rz - refillFrom.z) * k
        );
      }
      mesh.rotation.y = round.onBlock ? 0 : -(round.layYaw || 0);
      mesh.rotation.z = round.onBlock ? 0 : (round.rollAngle || 0);
      // 누워 있는 동안 옆면이 땅에 파묻히지 않게 들어 올림
      if (round.layYaw != null && !round.onBlock) mesh.position.y += Math.abs(Math.sin(round.rollAngle)) * 0.3;
      // 앞 토막이 벌어지는 동안 다음 토막이 겹쳐 보이지 않게 함
      mesh.visible = !(round.onBlock && (this.splittingRounds.length > 0 || round.popAnim > 1));

      const dmgRatio = Math.min(1, Math.max(0, 1 - round.hp / Math.max(1, round.maxHp)));
      const { halfA, halfB, crackGroup } = mesh.userData;
      if (crackGroup && halfA && halfB) {
        if (dmgRatio > 0.01) {
          crackGroup.visible = true;
          crackGroup.scale.x = 0.6 + dmgRatio * 2.4;
          const sep = dmgRatio * 0.042;
          const tilt = dmgRatio * 0.085;
          halfA.position.x = sep;
          halfA.rotation.z = -tilt;
          halfB.position.x = -sep;
          halfB.rotation.z = tilt;
        } else {
          crackGroup.visible = false;
          halfA.position.x = 0;
          halfA.rotation.z = 0;
          halfB.position.x = 0;
          halfB.rotation.z = 0;
        }
      }

    }
    for (const [id, mesh] of this.roundMeshMap) {
      if (!activeRoundIds.has(id)) {
        this._disposeObject(mesh);
        this.roundMeshMap.delete(id);
      }
    }

    // 4. WoodPieces Pool
    const wps = ents.woodPieces;
    for (let i = 0; i < this.woodPoolMeshes.length; i++) {
      const mesh = this.woodPoolMeshes[i];
      if (i < wps.length) {
        const wp = wps[i];
        if ((wp.state === 'tossed' && wp.tossT < 0) || wp.holdSec > 0) {
          mesh.visible = false;
          continue;
        }
        const gk = this.wedgeGeometries[wp.pieceCount] ? wp.pieceCount : 16;
        if (mesh.geometry !== this.wedgeGeometries[gk]) {
          mesh.geometry = this.wedgeGeometries[gk];
        }
        mesh.material = wp.isCharcoal
          ? this.pieceCharcoalMat
          : (wp.isCrit || wp.isGolden ? this.pieceCritMat : this.pieceNormalMat);
        mesh.visible = true;
        // 화구로 던진 장작은 쌓이는 장작 크기에 맞춰 작아짐
        mesh.scale.setScalar(BALANCE.chop.pieceVisualScale * (wp.state === 'tossed' ? 1 - 0.4 * wp.tossT : 1));
        mesh.position.set(wp.x, wp.y, wp.z);
        mesh.rotation.set(wp.rotX, wp.rotY, wp.rotZ);
      } else {
        mesh.visible = false;
      }
    }

    // 5. Props
    for (const prop of ents.props) {
      let mesh = this.propMeshMap.get(prop.id);
      if (!mesh) {
        mesh = this._createPropMesh(prop);
        this.propMeshMap.set(prop.id, mesh);
      }
      if (prop.collected) {
        mesh.visible = false;
        continue;
      }
      const snowD = this.game.snowGrid.getDepthAtWorld(prop.x, prop.z);
      mesh.visible = snowD < 0.78;
      mesh.scale.setScalar(1 - Math.pow((prop.popAnim || 0) / BALANCE.scrapVein.popSec, 2));
      const gyProp = getGroundElevation(prop.x, prop.z);
      const shake = prop.hitFlash > 0 ? Math.sin(prop.hitFlash * 55) * 0.06 : 0;
      mesh.position.set(prop.x + shake, gyProp, prop.z - shake * 0.7);
      mesh.rotation.z = shake * 1.2;
      if (mesh.userData.ring) {
        mesh.userData.ring.visible = prop.revealed;
        mesh.userData.ring.scale.setScalar(1 + 0.08 * Math.sin(this.game.state.elapsedSec * 5));
      }
      if (mesh.userData.sparkle) {
        mesh.userData.sparkle.visible = prop.revealed;
        if (prop.revealed) {
          const pulse = 0.72 + 0.35 * Math.sin(this.game.state.elapsedSec * 4.5 + prop.id);
          mesh.userData.sparkle.scale.setScalar(pulse);
          mesh.userData.sparkle.rotation.y = this.game.state.elapsedSec * 2.2 + prop.id;
          mesh.userData.sparkle.position.y = 0.64 + 0.06 * Math.sin(this.game.state.elapsedSec * 3.5 + prop.id);
        }
      }
    }

    // 5-1. Mineral Shards (깨진 돌/고철 파편)
    const shards = ents.mineralShards || [];
    const activeShardIds = new Set();
    for (const sh of shards) {
      activeShardIds.add(sh.id);
      let mesh = this.shardMeshMap.get(sh.id);
      if (!mesh && sh.propType === 'rare') {
        const color = BALANCE.rareItems[sh.itemId].color;
        mesh = new THREE.Group();
        mesh.userData.gem = new THREE.Mesh(this.rareLootGeom, new THREE.MeshBasicMaterial({ color }));
        const glow = { color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
        mesh.userData.halo = new THREE.Mesh(this.rareLootGeom, new THREE.MeshBasicMaterial({ ...glow, opacity: 0.3 }));
        mesh.userData.beam = new THREE.Mesh(this.rareBeamGeom, new THREE.MeshBasicMaterial({ ...glow, opacity: 0.4, side: THREE.DoubleSide }));
        mesh.add(mesh.userData.gem, mesh.userData.halo, mesh.userData.beam);
        this.scene.add(mesh);
        this.shardMeshMap.set(sh.id, mesh);
      }
      if (mesh?.userData.gem) {
        const { gem, halo, beam } = mesh.userData;
        const t = this.game.state.elapsedSec;
        mesh.position.set(sh.x, sh.y + (sh.state === 'ground' ? 0.06 * Math.sin(t * 4) : 0), sh.z);
        gem.rotation.y = halo.rotation.y = t * 3;
        halo.scale.setScalar(1.7 + 0.25 * Math.sin(t * 6));
        beam.visible = sh.state === 'ground';
        continue;
      }
      if (!mesh) {
        const geom = sh.propType === 'scrap' ? this.shardScrapGeom : this.shardStoneGeom;
        const mat = sh.propType === 'scrap' ? this.matScrap : this.matStone;
        mesh = new THREE.Mesh(geom, mat);
        mesh.castShadow = true;
        this.scene.add(mesh);
        this.shardMeshMap.set(sh.id, mesh);
      }
      mesh.position.set(sh.x, sh.y, sh.z);
      mesh.rotation.set(sh.rotX, sh.rotY, 0);
    }
    for (const [id, mesh] of this.shardMeshMap) {
      if (!activeShardIds.has(id)) {
        if (mesh.userData.gem) mesh.children.forEach((child) => child.material.dispose());
        this.scene.remove(mesh);
        this.shardMeshMap.delete(id);
      }
    }

    // 6. Beacons
    const activeBeaconIds = new Set();
    for (const b of this.game.state.hearth.beacons) {
      activeBeaconIds.add(b.id);
      if (!this.beaconMeshMap.has(b.id)) {
        const grp = new THREE.Group();
        const gy = getGroundElevation(b.x, b.z);
        grp.position.set(b.x, gy, b.z);
        const brazier = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.2, 0.45, 7), this.matScrap);
        brazier.position.y = 0.25;
        const flame = new THREE.Mesh(
          new THREE.ConeGeometry(0.24, 0.55, 6),
          this._matteMat(PALETTE.fireMid, { emissive: PALETTE.fireMid, emissiveIntensity: 2.0 })
        );
        flame.position.y = 0.65;
        const light = new THREE.PointLight(PALETTE.hearthPointLight, 1.8, b.radius * 1.4, 1.6);
        light.position.y = 0.9;
        grp.add(brazier, flame, light);
        this.scene.add(grp);
        this.beaconMeshMap.set(b.id, grp);
      }
    }
    for (const [id, grp] of this.beaconMeshMap) {
      if (!activeBeaconIds.has(id)) {
        this.scene.remove(grp);
        this.beaconMeshMap.delete(id);
      }
    }
  }

  /** 탄화목에서 은은하게 피어오르는 연기와 가끔 튀는 불티 */
  _emitCharredSmoke(tree, mesh) {
    const p = this.game.state.player;
    if (Math.hypot(tree.x - p.x, tree.z - p.z) > 32) return;
    mesh.userData.smokeAccum = (mesh.userData.smokeAccum || 0) + (this._worldDt || 0) * 4;
    if (mesh.userData.smokeAccum < 1) return;
    mesh.userData.smokeAccum = 0;
    const isEmber = Math.random() < 0.25;
    const ang = Math.random() * Math.PI * 2;
    this.spawnParticle({
      x: tree.x + Math.cos(ang) * 0.26,
      y: mesh.position.y + 1.4 + Math.random() * 3.2,
      z: tree.z + Math.sin(ang) * 0.26,
      vx: 0.12 + Math.random() * 0.1,
      vy: 0.5 + Math.random() * 0.35,
      vz: (Math.random() - 0.5) * 0.15,
      gravity: 0.1,
      scale: isEmber ? 0.22 : 0.7 + Math.random() * 0.5,
      maxLife: isEmber ? 0.9 : 2.2,
      color: isEmber ? PALETTE.fireMid : 0x6a6f76,
    });
  }

  /** 희귀 수종 타격: 탄화목은 숯가루 폭발, 철목은 서리 파편과 불꽃 */
  _spawnRareWoodBurst(species, x, y, z, outX, outZ, power = 1) {
    if (species !== 'charred' && species !== 'ironwood') return;
    const isCharred = species === 'charred';
    for (let i = 0; i < 36 * power; i++) {
      const ang = Math.random() * Math.PI * 2;
      const isSpark = i % 4 === 0;
      const isDust = isCharred && !isSpark;
      const spd = (isDust ? 0.6 : 1.8) + Math.random() * (isDust ? 1.8 : 3);
      this.spawnParticle({
        x,
        y: y + (Math.random() - 0.5) * 0.2,
        z,
        vx: outX * 0.7 + Math.cos(ang) * spd,
        vy: (isDust ? 0.4 : 1.6) + Math.random() * 2,
        vz: outZ * 0.7 + Math.sin(ang) * spd,
        gravity: isDust ? -0.8 : -9,
        scale: isSpark ? 0.28 : (isDust ? 0.25 + Math.random() * 0.5 : 0.35 + Math.random() * 0.5),
        maxLife: isDust ? 0.8 + Math.random() * 0.35 : 0.5,
        color: isCharred
          ? (isSpark ? PALETTE.fireMid : (i % 3 ? 0x1c1815 : 0x332d29))
          : (isSpark ? 0xffe9a8 : (i % 2 ? PALETTE.frostCrystal : 0xf2fbff)),
      });
    }
  }

  /** 절단선에서 튕겨 나가는 굵은 쐐기 조각 (dirX, dirZ = 날아가는 방향) */
  _spawnWedgeChip(x, y, z, dirX, dirZ, mat) {
    const strip = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.2 + Math.random() * 0.1, 3), mat);
    strip.scale.set(1, 1, 0.6);
    strip.position.set(x + dirX * 0.1, y + 0.08, z + dirZ * 0.1);
    strip.rotation.set(Math.PI * 0.5, Math.random() * 3, 0);
    const speed = 1.9 + Math.random() * 0.9;
    this.scene.add(strip);
    this.flyingFibers.push({
      strip,
      life: 0.85,
      vel: new THREE.Vector3(dirX * speed + (Math.random() - 0.5) * 0.6, 2.7 + Math.random() * 0.8, dirZ * speed + (Math.random() - 0.5) * 0.6),
      spin: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(26),
    });
  }

  /** 원목 절단 타격 파편: 사선 베기는 날이 움직인 반대쪽으로, 수직 베기는 양쪽으로 */
  _burstAfterEmbed(run) {
    this.pendingBursts.push({ t: BALANCE.chop.swing.embedSec, run });
  }

  _updatePendingBursts(worldDt) {
    for (const burst of this.pendingBursts) burst.t -= worldDt;
    const due = this.pendingBursts.filter((b) => b.t <= 0);
    this.pendingBursts = this.pendingBursts.filter((b) => b.t > 0);
    for (const { run } of due) run();
  }

  _spawnCutWedges(ev) {
    const { logYaw, side } = ev.cut;
    const { yaw } = this.game.state.player;
    const ax = Math.cos(logYaw);
    const az = Math.sin(logYaw);
    const right = -Math.cos(yaw) * ax + Math.sin(yaw) * az >= 0 ? 1 : -1; // 화면 오른쪽에 해당하는 원목 축 방향
    const mat = ev.species === 'charred' ? this.matBarkCharred : (ev.species === 'ironwood' ? this.matBarkIronwood : this.matWoodInner);
    const dirs = side ? [-side, -side] : [1, -1];
    for (const d of dirs) this._spawnWedgeChip(ev.x, ev.y, ev.z, ax * right * d, az * right * d, mat);
  }

  /** 타격 진동으로 가지 위 눈이 후두둑 떨어짐 */
  _spawnBranchSnow(x, z, count) {
    const gy = getGroundElevation(x, z);
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = 0.45 + Math.random() * 0.85;
      this.spawnParticle({
        x: x + Math.cos(ang) * rad,
        y: gy + 2.9 + Math.random() * 0.9,
        z: z + Math.sin(ang) * rad,
        vx: Math.cos(ang) * 0.3,
        vy: -0.4 - Math.random() * 1.6,
        vz: Math.sin(ang) * 0.3,
        gravity: -5.5,
        scale: 0.35 + Math.random() * 0.45,
        maxLife: 1.0 + Math.random() * 0.25,
        color: i % 3 === 0 ? PALETTE.snowSun : 0xf4f9ff,
      });
    }
  }

  _spawnWoodImpactParticles(x, y, z, opts = {}) {
    const outX = opts.outX || 0;
    const outZ = opts.outZ || 0;
    const scaleBoost = opts.isCrit ? 1.25 : 1.0;
    const sizeMul = opts.sizeMul ?? 1.0;
    const [barkColor, woodColor, dustColor] = SPECIES_CHIPS[opts.species] || SPECIES_CHIPS.pine;

    // 1) 중력으로 묵직하게 튀어 오르는 굵은 나무 조각
    const chunkCount = opts.chunkCount ?? 9;
    for (let i = 0; i < chunkCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (1.6 + Math.random() * 2.8) * scaleBoost;
      this.spawnParticle({
        x: x + (Math.random() - 0.5) * 0.16,
        y,
        z: z + (Math.random() - 0.5) * 0.16,
        vx: outX + Math.cos(ang) * spd,
        vy: (2.2 + Math.random() * 2.4) * scaleBoost,
        vz: outZ + Math.sin(ang) * spd,
        gravity: -14.5,
        scale: (0.92 + Math.random() * 0.42) * sizeMul,
        maxLife: 0.52,
        color: i % 3 === 0 ? barkColor : woodColor,
      });
    }

    // 2) 공기 중으로 천천히 흩날리는 자잘한 톱밥
    const sawdustCount = (opts.sawdustCount ?? 12) * getTreeSpeciesSpec(opts.species).dustMult;
    for (let i = 0; i < sawdustCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.2 + Math.random() * 2.6;
      this.spawnParticle({
        x: x + (Math.random() - 0.5) * 0.22,
        y: y + (Math.random() - 0.5) * 0.14,
        z: z + (Math.random() - 0.5) * 0.22,
        vx: outX * 0.6 + Math.cos(ang) * spd,
        vy: 0.9 + Math.random() * 1.9,
        vz: outZ * 0.6 + Math.sin(ang) * spd,
        gravity: -2.6,
        scale: (0.30 + Math.random() * 0.18) * sizeMul,
        maxLife: 0.68,
        color: i % 2 === 0 ? dustColor : woodColor,
      });
    }

    // 3) 타격 충격으로 눈/바닥 표면에서 튀어 오르는 눈발
    const snowSurfY = this._getSnowSurfaceY(x, z);
    const snowCount = opts.snowCount ?? 10;
    for (let i = 0; i < snowCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.6 + Math.random() * 2.4;
      const sx = x + Math.cos(ang) * (0.28 + Math.random() * 0.42);
      const sz = z + Math.sin(ang) * (0.28 + Math.random() * 0.42);
      this.spawnParticle({
        x: sx,
        y: Math.max(snowSurfY, this._getSnowSurfaceY(sx, sz)) + 0.14,
        z: sz,
        vx: Math.cos(ang) * spd,
        vy: 1.7 + Math.random() * 2.1,
        vz: Math.sin(ang) * spd,
        gravity: -7.5,
        scale: 0.62 + Math.random() * 0.34,
        maxLife: 0.54,
        color: i % 2 === 0 ? PALETTE.snowSun : 0xf4f9ff,
      });
    }

    // 도끼 Tier 1+ (철/양손 도끼 이상): 주변 바닥 눈발 충격파 추가 분출
    if ((opts.shockwaveRadius || 0) > 0) {
      const ringCount = 14;
      const rad = opts.shockwaveRadius * 0.55;
      for (let i = 0; i < ringCount; i++) {
        const ang = (i / ringCount) * Math.PI * 2 + Math.random() * 0.2;
        const spd = 2.4 + Math.random() * 2.4;
        const rx = x + Math.cos(ang) * rad * 0.55;
        const rz = z + Math.sin(ang) * rad * 0.55;
        this.spawnParticle({
          x: rx,
          y: this._getSnowSurfaceY(rx, rz) + 0.16,
          z: rz,
          vx: Math.cos(ang) * spd,
          vy: 1.9 + Math.random() * 2.0,
          vz: Math.sin(ang) * spd,
          gravity: -6.8,
          scale: 0.72 + Math.random() * 0.3,
          maxLife: 0.58,
          color: 0xeef6ff,
        });
      }
    }

    // 도끼 Tier 2+ (강철/화염 도끼 또는 화염 피버): 붉은 불티·연기 폭발
    if (opts.fireSparks) {
      for (let i = 0; i < 12; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 1.8 + Math.random() * 3.4;
        const isSmoke = i >= 8;
        this.spawnParticle({
          x,
          y,
          z,
          vx: outX * 0.5 + Math.cos(ang) * spd,
          vy: isSmoke ? 1.4 + Math.random() * 1.2 : 1.9 + Math.random() * 2.6,
          vz: outZ * 0.5 + Math.sin(ang) * spd,
          gravity: isSmoke ? 0.5 : -6.2,
          scale: isSmoke ? 0.85 : 0.62,
          maxLife: isSmoke ? 0.68 : 0.48,
          color: isSmoke ? 0x565e68 : (i % 2 === 0 ? PALETTE.fireCore : PALETTE.fireMid),
        });
      }
    }
  }

  handleGameEvent(ev) {
    if (ev.type === 'beaver_rescued') return this.beaverView.onRescued(ev);
    if (ev.type === 'beaver_gnaw') return this.beaverView.onGnaw(ev);
    if (ev.type === 'beaver_woken') return this.beaverView.onWoken(ev);
    if (ev.type === 'beaver_fed') return this.beaverView.onFed(ev);
    if (ev.type === 'axe_swing_start') {
      const prof = ev.profile || getAxeSwingProfile(this.game.state.upgrades.axe_power);
      this.swingAnim.active = true;
      this.swingAnim.elapsed = 0;
      this.swingAnim.duration = Math.max(0.24, ev.duration || prof.totalDuration);
      this.swingAnim.profile = prof;
      this.swingAnim.mode = ev.mode || 'overhead_strike';
      this.fellAxe = {
        phase: null,
        cut: ev.cut || null,
        t: 0,
        treeId: ev.treeId ?? null,
      };
      this.swingAnim.hitstopTimer = 0;
      this.swingAnim.isGlance = false;
    } else if (ev.type === 'block_charge_abort') {
      this.workNudge = BALANCE.chop.blockWork.abortLiftSec;
    } else if (ev.type === 'block_strike_start') {
      this.workStrike = {
        grade: ev.grade,
        t: 0,
        impactAt: ev.impactDelay,
        recoverSec: ev.recoverSec,
        fromLift: this.workLift,
        fromReady: this.workReady,
        tipY: 1.14,
      };
    } else if (ev.strikeGrade) {
      this._playBlockStrikeImpact(ev);
      return;
    } else if ((ev.hitstopSec != null || ev.type === 'axe_bounce') && (ev.type === 'axe_whiff' || ev.type === 'axe_hit' || ev.type === 'axe_bounce' || ev.type === 'tree_falling' || ev.type === 'trunk_bucked' || ev.type === 'round_split' || ev.type === 'prop_broken' || ev.type === 'stump_cleared')) {
      // 플레이어가 직접 친 타격만 (도미노 충격·자동 쐐기는 손에 든 도끼를 움직이지 않음)
      const prof = this.swingAnim.profile || getAxeSwingProfile(this.game.state.upgrades.axe_power);
      if (!this.swingAnim.active) {
        this.swingAnim.active = true;
        this.swingAnim.profile = prof;
        this.swingAnim.duration = prof.totalDuration;
        this.swingAnim.mode = ev.kind === 'tree' || ev.type === 'tree_falling' ? 'horizontal_chop' : 'overhead_strike';
      }
      // 정확히 도끼 날이 꽂히는 Strike 종료 프레임으로 스냅 후 0.04초 히트스톱 고정
      this.swingAnim.elapsed = prof.impactDelaySec;
      this.swingAnim.isGlance = Boolean(ev.isGlance || ev.type === 'axe_bounce');
      const traumaMult = ev.cameraTraumaMult || 1.0;

      if (ev.type === 'axe_hit' || ev.type === 'tree_falling' || ev.type === 'trunk_bucked' || ev.type === 'round_split' || ev.type === 'prop_broken' || ev.type === 'stump_cleared') {
        this.swingAnim.hitstopTimer = getImpactHitstopSec(ev) || (ev.isGlance
          ? (ev.glanceHitstopSec || prof.glanceHitstopSec || 0.02)
          : (ev.hitstopSec || prof.hitstopSec || 0.04));
        this.pitchKick = (ev.isCrit ? -0.055 : (ev.isGlance ? -0.018 : -0.036)) * Math.min(1.35, traumaMult);
        if (ev.kind === 'tree' || ev.type === 'tree_falling') {
          // 체중이 왼쪽으로 실리며 튕김 (카메라 rotation.z는 +가 왼쪽 기울임)
          this.fellRoll = -BALANCE.chop.felling.impactRollRad;
          this.fellYaw = 0;
        } else {
          this.rollKick = (ev.isCrit ? 1 : -1) * (ev.isCrit ? 0.022 : 0.012);
        }
        if (ev.stuck) {
          this.fellAxe.phase = 'stuck';
          this.fellAxe.t = 0;
          this.fellAxe.tug = null;
        }
        const recoil = getTreeSpeciesSpec(ev.species).recoilMult;
        this.pitchKick *= recoil;
        if (ev.cut?.side) this.rollKick = -ev.cut.side * 0.016;
        const traumaAmt = recoil * (ev.isCrit
          ? 0.34
          : ev.type === 'tree_falling' ? BALANCE.chop.fellTrauma
          : (ev.type === 'trunk_bucked' || ev.type === 'prop_broken' ? 0.28 : (ev.isGlance ? 0.1 : 0.18))) * traumaMult;
        this.addCameraTrauma(traumaAmt);
        if (ev.isCrit || ev.type === 'tree_falling' || ev.type === 'prop_broken') {
          this.fovPunch = Math.max(this.fovPunch, ev.type === 'tree_falling' ? 3.4 : (ev.isCrit ? 2.8 : 2.0));
        }
      } else if (ev.type === 'axe_bounce') {
        this.swingAnim.hitstopTimer = 0.025;
        this.pitchKick = 0.02;
        this.rollKick = -0.014;
        this.addCameraTrauma(0.12);
      }
      // 내려찍기의 침하는 _updateChopCam이 스윙에 맞춰 만듦
      if (ev.cut) this.pitchKick = 0;
    }

    if (ev.type === 'axe_tug') {
      // 연타 한 번: 좌우 번갈아 비틀며 몸쪽으로 홱 잡아당김. 횟수가 쌓일수록 더 크게
      const prev = this.fellAxe.tug;
      this.fellAxe.tug = { t: 0, n: ev.count, need: ev.need, side: prev ? -prev.side : 1 };
      const k = ev.count / ev.need;
      this.pitchKick = 0.014 + 0.012 * k;
      this.rollKick = this.fellAxe.tug.side * (0.01 + 0.01 * k);
      this.addCameraTrauma(0.07 + 0.07 * k);
      const dirX = Math.cos(ev.hitDir || 0);
      const dirZ = Math.sin(ev.hitDir || 0);
      for (let i = 0; i < 4 + ev.count; i++) {
        const side = (Math.random() - 0.5) * 2;
        const out = 0.8 + Math.random() * 1.2;
        this.spawnParticle({
          x: ev.x - dirX * 0.3,
          y: ev.y + (Math.random() - 0.3) * 0.1,
          z: ev.z - dirZ * 0.3,
          vx: -dirX * out - dirZ * side,
          vy: 0.8 + Math.random() * 1.6,
          vz: -dirZ * out + dirX * side,
          gravity: -11,
          scale: 0.45 + Math.random() * 0.35,
          maxLife: 0.45,
          color: i % 2 === 0 ? PALETTE.woodInner : PALETTE.pineBark,
        });
      }
    }

    if (ev.type === 'axe_pulled' || ev.type === 'axe_released') {
      this.fellAxe.tug = null;
      this.fellAxe.phase = ev.type === 'axe_pulled' ? 'pull' : 'release';
      this.fellAxe.t = 0;
      this.swingAnim.active = false;
    }

    if (ev.type === 'axe_pulled') {
      const dirX = Math.cos(ev.hitDir || 0);
      const dirZ = Math.sin(ev.hitDir || 0);
      this.pitchKick = 0.03;
      this.addCameraTrauma(0.16);
      // 뜯겨 나오는 굵은 껍질 조각
      for (let i = 0; i < 12; i++) {
        const side = (Math.random() - 0.5) * 2.6;
        const out = 1.2 + Math.random() * 1.8;
        this.spawnParticle({
          x: ev.x - dirX * 0.3,
          y: ev.y + (Math.random() - 0.3) * 0.14,
          z: ev.z - dirZ * 0.3,
          vx: -dirX * out - dirZ * side,
          vy: 1.2 + Math.random() * 2.2,
          vz: -dirZ * out + dirX * side,
          gravity: -11,
          scale: 0.75 + Math.random() * 0.5,
          maxLife: 0.6,
          color: i % 3 === 0 ? PALETTE.woodInner : PALETTE.pineBark,
        });
      }
    } else if (ev.type === 'axe_hit') {
      const isMineral = ev.kind === 'stone' || ev.kind === 'scrap';
      if (isMineral) {
        for (let i = 0; i < 12; i++) {
          const sparkBoost = i % 2 === 0 ? 1.35 : 1.0;
          this.spawnParticle({
            x: ev.x,
            y: ev.y,
            z: ev.z,
            vx: (Math.random() - 0.5) * 4.4 * sparkBoost,
            vy: 2.2 + Math.random() * 2.5,
            vz: (Math.random() - 0.5) * 4.4 * sparkBoost,
            gravity: -12,
            scale: 0.74,
            maxLife: 0.48,
            color: i % 2 === 0 ? 0xffd166 : (ev.kind === 'scrap' ? PALETTE.scrapRust : PALETTE.graniteStone),
          });
        }
      } else {
        const isWoodSplit = ev.kind === 'round' || ev.kind === 'trunk';
        const outX = ev.kind === 'tree' ? -Math.cos(ev.hitDir || 0) * 1.5 : 0;
        const outZ = ev.kind === 'tree' ? -Math.sin(ev.hitDir || 0) * 1.5 : 0;
        // 나무 중심이 아니라 도끼가 맞은 면에서 파편이 튐
        const faceOff = ev.kind === 'tree' ? 0.3 : 0;
        if (ev.kind === 'tree') this._spawnBranchSnow(ev.x, ev.z, ev.domino ? 22 : 14);
        const burst = () => this._spawnWoodImpactParticles(ev.x - Math.cos(ev.hitDir || 0) * faceOff, ev.y, ev.z - Math.sin(ev.hitDir || 0) * faceOff, {
          outX,
          outZ,
          isCrit: Boolean(ev.isCrit),
          chunkCount: isWoodSplit ? 9 : (ev.kind === 'tree' ? 10 : 6),
          sawdustCount: isWoodSplit ? 14 : 11,
          species: ev.species,
          snowCount: ev.domino ? 14 : 7,
          shockwaveRadius: ev.shockwaveRadius || 0,
          fireSparks: Boolean(ev.fireSparks),
        });
        if (ev.cut) this._burstAfterEmbed(() => { burst(); this._spawnCutWedges(ev); });
        else burst();
        this._spawnRareWoodBurst(ev.species, ev.x - Math.cos(ev.hitDir || 0) * faceOff, ev.y, ev.z - Math.sin(ev.hitDir || 0) * faceOff, outX, outZ);
      }
    } else if (ev.type === 'tree_falling' && ev.hitstopSec != null) {
      const dirX = Math.cos(ev.hitDir || 0);
      const dirZ = Math.sin(ev.hitDir || 0);
      this._spawnBranchSnow(ev.x, ev.z, 26);
      this._spawnWoodImpactParticles(ev.x - dirX * 0.3, ev.y, ev.z - dirZ * 0.3, {
        outX: -dirX * 1.8,
        outZ: -dirZ * 1.8,
        chunkCount: 16,
        sawdustCount: 18,
        species: ev.species,
        snowCount: 8,
        shockwaveRadius: ev.shockwaveRadius || 0,
        fireSparks: Boolean(ev.fireSparks),
      });
      this._spawnRareWoodBurst(ev.species, ev.x - dirX * 0.3, ev.y, ev.z - dirZ * 0.3, -dirX * 1.8, -dirZ * 1.8, 1.5);
    } else if (ev.type === 'load_landed') {
      this._playLoadLanded(ev);
    } else if (ev.type === 'tree_landed') {
      // 나무 쓰러짐 착지 순간: 묵직한 카메라 진동 + 궤적을 따른 대규모 바닥 눈발·먼지 폭발
      const { trauma, nearM, farM, farMult } = BALANCE.chop.landShake;
      const viewer = this.game.state.player;
      const far = Math.min(1, Math.max(0, (Math.hypot(ev.x - viewer.x, ev.z - viewer.z) - nearM) / (farM - nearM)));
      const near = 1 - far * (1 - farMult);
      this.pitchKick = -0.07 * near;
      this.addCameraTrauma(trauma * near);
      this.fovPunch = Math.max(this.fovPunch, 3 * near);
      const fCos = Math.cos(ev.fallDir || 0);
      const fSin = Math.sin(ev.fallDir || 0);
      for (let i = 0; i < 36; i++) {
        const along = (Math.random() - 0.35) * 3.8;
        const px = ev.x + fCos * along + (Math.random() - 0.5) * 1.6;
        const pz = ev.z + fSin * along + (Math.random() - 0.5) * 1.6;
        const ang = Math.random() * Math.PI * 2;
        const spd = 2.0 + Math.random() * 4.2;
        const isDust = i >= 26;
        this.spawnParticle({
          x: px,
          y: this._getSnowSurfaceY(px, pz) + 0.16,
          z: pz,
          vx: Math.cos(ang) * spd,
          vy: isDust ? 1.2 + Math.random() * 1.6 : 2.1 + Math.random() * 2.8,
          vz: Math.sin(ang) * spd,
          gravity: isDust ? -1.8 : -7.5,
          scale: isDust ? 1.05 + Math.random() * 0.45 : 0.72 + Math.random() * 0.45,
          maxLife: isDust ? 0.92 : 0.68,
          color: isDust ? 0x9aa3ad : (i % 2 === 0 ? PALETTE.snowSun : 0xf4f9ff),
        });
      }
    } else if (ev.type === 'trunk_bucked') {
      this._burstAfterEmbed(() => {
        this._spawnWoodImpactParticles(ev.x, ev.y, ev.z, {
          isCrit: false,
          chunkCount: 12,
          sawdustCount: 16,
          species: ev.species,
          snowCount: 10,
          shockwaveRadius: ev.shockwaveRadius || 0,
          fireSparks: Boolean(ev.fireSparks),
        });
        this._spawnRareWoodBurst(ev.species, ev.x, ev.y, ev.z, 0, 0);
        this._spawnCutWedges(ev);
      });
      if (ev.cut.motion === 'cleave') this.fovPunch = -3;
    } else if (ev.type === 'rare_dropped') {
      const color = new THREE.Color(BALANCE.rareItems[ev.itemId].color).getHex();
      for (let i = 0; i < 18; i++) {
        const ang = (i / 18) * Math.PI * 2;
        this.spawnParticle({
          x: ev.x,
          y: ev.y,
          z: ev.z,
          vx: Math.cos(ang) * 1.8,
          vy: 2.4 + Math.random() * 1.6,
          vz: Math.sin(ang) * 1.8,
          gravity: -5,
          scale: 0.4,
          maxLife: 0.8,
          color,
        });
      }
    } else if (ev.type === 'kindling_used') {
      this.hearthFlareTimer = BALANCE.hearth.flareDurationSec;
    } else if (ev.type === 'stump_cleared') {
      const isResin = ev.dropType === 'resin';
      this._spawnWoodImpactParticles(ev.x, ev.y, ev.z, {
        isCrit: isResin,
        chunkCount: 10,
        sawdustCount: 10,
        snowCount: 8,
        shockwaveRadius: ev.shockwaveRadius || 0,
        fireSparks: Boolean(ev.fireSparks),
      });
      if (isResin) {
        for (let i = 0; i < 10; i++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 1.6 + Math.random() * 2.6;
          this.spawnParticle({
            x: ev.x,
            y: ev.y,
            z: ev.z,
            vx: Math.cos(ang) * spd,
            vy: 2.4 + Math.random() * 2.2,
            vz: Math.sin(ang) * spd,
            gravity: -7.5,
            scale: 0.88,
            maxLife: 0.62,
            color: PALETTE.goldenResin,
          });
        }
      }
    } else if (ev.type === 'prop_broken') {
      const isScrap = ev.propType === 'scrap';
      for (let i = 0; i < 18; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 2.0 + Math.random() * 3.8;
        this.spawnParticle({
          x: ev.x,
          y: ev.y,
          z: ev.z,
          vx: Math.cos(ang) * spd,
          vy: 2.4 + Math.random() * 2.8,
          vz: Math.sin(ang) * spd,
          gravity: -13,
          scale: i % 2 === 0 ? 0.82 : 0.62,
          maxLife: 0.55,
          color: i % 2 === 0 ? 0xffd166 : (isScrap ? PALETTE.scrapRust : PALETTE.graniteStone),
        });
      }
    } else if (ev.type === 'round_split') {
      if (ev.roundId != null) {
        // 직접 쪼갠 순간은 시야를 좁혀 파고드는 느낌 (자동 쐐기는 화면을 흔들지 않음)
        this.addCameraTrauma(0.24 * (ev.cameraTraumaMult || 1.0));
        this.fovPunch = -2.0;
        this._beginRoundSplit(ev.roundId, this.game.state.player.yaw);
      }
      this._spawnWoodImpactParticles(ev.x, ev.y, ev.z, {
        chunkCount: 9,
        sawdustCount: 12,
        snowCount: 9,
        species: ev.species,
        shockwaveRadius: ev.shockwaveRadius || 0,
        fireSparks: Boolean(ev.fireSparks),
      });
    } else if (ev.type === 'block_round_refilled') {
      this.workDip = 0.018;
      const gy = getGroundElevation(ev.x, ev.z);
      for (let i = 0; i < 10; i++) {
        const ang = (i / 10) * Math.PI * 2;
        this.spawnParticle({
          x: ev.x + Math.cos(ang) * 0.4,
          y: gy + 0.66,
          z: ev.z + Math.sin(ang) * 0.4,
          vx: Math.cos(ang) * 1.3,
          vy: 0.5 + Math.random() * 0.5,
          vz: Math.sin(ang) * 1.3,
          gravity: -4,
          scale: 0.26,
          maxLife: 0.3,
          color: i % 2 ? PALETTE.woodInner : 0xf4f9ff,
        });
      }
    } else if (ev.type === 'piece_stoked') {
      this.hearthFlareTimer = BALANCE.hearth.flareDurationSec;
      const hGy = getGroundElevation(WORLD.hearthPos.x, WORLD.hearthPos.z);
      const stg = this.game.state.hearth.stage;
      for (let i = 0; i < 14; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 0.6 + Math.random() * 2.2;
        this.spawnParticle({
          x: WORLD.hearthPos.x + (Math.random() - 0.5) * 0.5,
          y: hGy + (stg === 4 ? 1.3 : stg === 3 ? 0.95 : 0.75),
          z: WORLD.hearthPos.z + (stg === 3 || stg === 5 ? 0.72 : 0) + (Math.random() - 0.5) * 0.4,
          vx: Math.cos(ang) * spd,
          vy: 2.6 + Math.random() * 3.0,
          vz: Math.sin(ang) * spd,
          gravity: 1.2,
          scale: ev.isCrit ? 1.05 : 0.72,
          maxLife: 0.75,
          color: ev.isCrit ? PALETTE.goldenResin : (i % 2 === 0 ? PALETTE.fireCore : PALETTE.fireMid),
        });
      }
      if (stg >= 3) {
        for (let i = 0; i < 8; i++) {
          this.spawnParticle({
            x: WORLD.hearthPos.x + (Math.random() - 0.5) * 0.4,
            y: hGy + (stg >= 5 ? 4.55 : 3.05),
            z: WORLD.hearthPos.z + (Math.random() - 0.5) * 0.4,
            vx: (Math.random() - 0.5) * 1.1,
            vy: 2.4 + Math.random() * 1.8,
            vz: (Math.random() - 0.5) * 1.1,
            gravity: 0.35,
            scale: 1.1,
            maxLife: 1.1,
            color: i % 2 === 0 ? PALETTE.fireMid : 0x8f9aa6,
          });
        }
      }
      this._floatHearthText(`+${ev.firewoodGain} 장작`, ev.isCrit);
    } else if (ev.type === 'resin_pop') {
      this._shootFireColumn(0.38);
      this.hearthFlareTimer = Math.max(this.hearthFlareTimer, BALANCE.hearth.flareDurationSec * 0.6);
      this._shootSparks(BALANCE.heatFx.sparks.pine, 1);
      const p = this.game.state.player;
      if ((ev.deviceCut > 0 || ev.waveGain > 0) && Math.hypot(p.x - WORLD.hearthPos.x, p.z - WORLD.hearthPos.z) < 9) {
        this._floatHearthText(`타닥! 쿨타임 -${BALANCE.combustion.traits.pine.basePopCdReduce}초`, true);
      }
    } else if (ev.type === 'bellows_pumped') {
      if (ev.device === 'valve') this._emitValveSteam(ev.triggered ? 30 : 12);
      const hGy = getGroundElevation(WORLD.hearthPos.x, WORLD.hearthPos.z);
      const bOff = WORLD.bellowsOffset || { x: -1.38, z: 0.38 };
      const nozzleX = WORLD.hearthPos.x + bOff.x * 0.56;
      const nozzleZ = WORLD.hearthPos.z + bOff.z * 0.56;
      const toFireX = -bOff.x;
      const toFireZ = -bOff.z;
      const invLen = 1 / Math.max(0.01, Math.hypot(toFireX, toFireZ));
      const nx = toFireX * invLen;
      const nz = toFireZ * invLen;
      const count = ev.triggered ? 26 : 8 + ev.pumpCount * 2;
      for (let i = 0; i < count; i++) {
        const spd = (2.6 + Math.random() * 2.4) * (ev.triggered ? 1.35 : 1.0);
        this.spawnParticle({
          x: nozzleX + (Math.random() - 0.5) * 0.14,
          y: hGy + 0.50 + (Math.random() - 0.5) * 0.12,
          z: nozzleZ + (Math.random() - 0.5) * 0.14,
          vx: nx * spd + (Math.random() - 0.5) * 0.65,
          vy: 0.55 + Math.random() * 1.15,
          vz: nz * spd + (Math.random() - 0.5) * 0.65,
          gravity: 0.35,
          scale: ev.triggered ? 0.92 : 0.62,
          maxLife: ev.triggered ? 0.65 : 0.45,
          color: ev.triggered
            ? (i % 2 === 0 ? 0xdcf4ff : 0xfff6b8)
            : (i % 3 === 0 ? 0xdce6f2 : 0xfff3b0),
        });
      }
      this.pitchKick = Math.min(this.pitchKick, -0.02 - 0.002 * ev.pumpCount);
      if (!ev.triggered) {
        // 펌핑할 때마다 불길과 불티가 한 단계씩 커짐 (마지막 회차는 백열 연소 불기둥이 대신함)
        const { pump } = BALANCE.heatFx.sparks;
        const boost = pump.speedPerPump * ev.pumpCount;
        this._shootSparks({
          count: pump.count + pump.countPerPump * ev.pumpCount,
          sec: pump.sec,
          speedMin: pump.speedMin + boost,
          speedMax: pump.speedMax + boost,
        }, 1);
        this._shootFireColumn(0.16 + 0.07 * ev.pumpCount);
        this.hearthFlareTimer = BALANCE.hearth.flareDurationSec * (0.4 + 0.1 * ev.pumpCount);
      }
    } else if (ev.type === 'bellows_overburn_start') {
      this.hearthFlareTimer = BALANCE.hearth.flareDurationSec * 1.4;
      this._shootFireColumn(1);
      this._shootSparks(BALANCE.heatFx.sparks.overburn, 2);
      const { bed } = FIREBOX_LAYOUT[this.game.state.hearth.stage];
      this._flashAt(this.hearthRoot.position.x + bed[0], this.hearthRoot.position.y + bed[1] + 0.3, this.hearthRoot.position.z + bed[2]);
      // 떠 있던 흰 연기가 불길에 빨려 올라가며 순식간에 걷힘
      for (const pt of this.particles) {
        if (!pt.active || !pt.isSmoke) continue;
        pt.vy += 6;
        pt.maxLife = Math.min(pt.maxLife, pt.life + 0.2);
      }
      this.addCameraTrauma(0.36);
      this.fovPunch = Math.max(this.fovPunch, 3.2);
      const hGy = getGroundElevation(WORLD.hearthPos.x, WORLD.hearthPos.z);
      for (let i = 0; i < 28; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 1.0 + Math.random() * 2.8;
        this.spawnParticle({
          x: WORLD.hearthPos.x + (Math.random() - 0.5) * 0.45,
          y: hGy + 0.65 + Math.random() * 0.45,
          z: WORLD.hearthPos.z + (Math.random() - 0.5) * 0.45,
          vx: Math.cos(ang) * spd,
          vy: 3.4 + Math.random() * 3.6,
          vz: Math.sin(ang) * spd,
          gravity: 0.85,
          scale: 0.85 + Math.random() * 0.4,
          maxLife: 0.88,
          color: i % 2 === 0 ? 0xdcf4ff : 0xfff6b8,
        });
      }
    } else if (ev.type === 'firebox_closed') {
      const hGy = getGroundElevation(WORLD.hearthPos.x, WORLD.hearthPos.z);
      const chimY = ev.stage >= 5 ? 4.55 * BOILER : ev.stage >= 3 ? 3.05 : 0.9;
      for (let i = 0; i < 16; i++) {
        this.spawnParticle({
          x: WORLD.hearthPos.x + (Math.random() - 0.5) * 0.38,
          y: hGy + chimY,
          z: WORLD.hearthPos.z + (Math.random() - 0.5) * 0.38,
          vx: (Math.random() - 0.5) * 1.4,
          vy: 2.2 + Math.random() * 2.0,
          vz: (Math.random() - 0.5) * 1.4,
          gravity: 0.25,
          scale: i % 3 === 0 ? 0.85 : 1.35,
          maxLife: 1.25,
          color: i % 3 === 0 ? PALETTE.fireMid : 0x5c6670,
        });
      }
    } else if (ev.type === 'heat_wave_triggered') {
      this.pitchKick = -0.075;
      this.addCameraTrauma(0.76);
      this.fovPunch = Math.max(this.fovPunch, 6.5);
      this.shockwaveAnim.active = true;
      this.shockwaveAnim.progress = 0;
      this.shockwaveAnim.maxRadius = ev.radius * 1.25;
      const sx = ev.originX ?? WORLD.hearthPos.x;
      const sz = ev.originZ ?? WORLD.hearthPos.z;
      const sGy = getGroundElevation(sx, sz);
      this.shockwaveMesh.position.set(sx, sGy + 0.35, sz);
      this.shockwaveMesh.visible = true;

      // 부채꼴 화염 열풍 콘 전개
      if (this.heatConeMesh) {
        this.heatConeAnim.active = true;
        this.heatConeAnim.progress = 0;
        this.heatConeAnim.maxRadius = ev.radius * 1.15;
        this.heatConeAnim.dirAngle = ev.dirAngle ?? 0;
        this.heatConeMesh.position.set(sx, sGy + 0.36, sz);
        this.heatConeMesh.rotation.z = -(ev.dirAngle ?? 0);
        this.heatConeMesh.visible = true;
      }

      // 지면 대량 수증기 폭발
      for (let i = 0; i < 54; i++) {
        const ang = Math.random() * Math.PI * 2;
        const rDist = 1.2 + Math.random() * (ev.radius * 0.65);
        const spd = 2.0 + Math.random() * 3.8;
        this.spawnParticle({
          x: sx + Math.cos(ang) * rDist,
          y: sGy + 0.28,
          z: sz + Math.sin(ang) * rDist,
          vx: Math.cos(ang) * spd,
          vy: 1.8 + Math.random() * 2.8,
          vz: Math.sin(ang) * spd,
          gravity: 0.35,
          scale: 1.35 + Math.random() * 0.6,
          maxLife: 1.05,
          color: i % 3 === 0 ? 0xf2f7fc : 0xdce6f2,
        });
      }

      // 부채꼴 화염 열풍 불티 분사
      const dir = ev.dirAngle ?? 0;
      for (let i = 0; i < 45; i++) {
        const spread = dir + (Math.random() - 0.5) * 1.25;
        const spd = 6.5 + Math.random() * 7.5;
        this.spawnParticle({
          x: sx + Math.cos(spread) * 0.6,
          y: sGy + 0.55 + Math.random() * 0.4,
          z: sz + Math.sin(spread) * 0.6,
          vx: Math.cos(spread) * spd,
          vy: 0.8 + Math.random() * 2.2,
          vz: Math.sin(spread) * spd,
          gravity: -2.2,
          scale: 1.05 + Math.random() * 0.45,
          maxLife: 0.82,
          color: i % 2 === 0 ? PALETTE.fireCore : PALETTE.fireMid,
        });
      }
    } else if (ev.type === 'canister_exploded') {
      this.pitchKick = -0.07;
      this.addCameraTrauma(0.82);
      this.fovPunch = Math.max(this.fovPunch, 6.5);
      this.shockwaveAnim.active = true;
      this.shockwaveAnim.progress = 0;
      this.shockwaveAnim.maxRadius = ev.radius;
      const sx = ev.x ?? WORLD.hearthPos.x;
      const sz = ev.z ?? WORLD.hearthPos.z;
      this.shockwaveMesh.position.set(sx, getGroundElevation(sx, sz) + 0.35, sz);
      this.shockwaveMesh.visible = true;
    } else if (ev.type === 'steel_smelted') {
      this.pitchKick = -0.04;
      this.addCameraTrauma(0.24);
      const agy = getGroundElevation(WORLD.anvilPos.x, WORLD.anvilPos.z);
      for (let i = 0; i < 20; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 1.6 + Math.random() * 3.4;
        this.spawnParticle({
          x: WORLD.anvilPos.x,
          y: agy + 0.75,
          z: WORLD.anvilPos.z,
          vx: Math.cos(ang) * spd,
          vy: 2.0 + Math.random() * 2.6,
          vz: Math.sin(ang) * spd,
          gravity: -11,
          scale: 0.72,
          maxLife: 0.6,
          color: i % 2 === 0 ? 0xffd166 : PALETTE.fireMid,
        });
      }
    } else if (ev.type === 'hearth_rebuilt') {
      this.pitchKick = -0.05;
      this.addCameraTrauma(0.65);
      this.fovPunch = Math.max(this.fovPunch, 5.0);
      const gy = getGroundElevation(WORLD.hearthPos.x, WORLD.hearthPos.z);
      for (let i = 0; i < 28; i++) {
        const ang = (i / 28) * Math.PI * 2;
        this.spawnParticle({
          x: WORLD.hearthPos.x + Math.cos(ang) * 0.8,
          y: gy + 0.8,
          z: WORLD.hearthPos.z + Math.sin(ang) * 0.8,
          vx: Math.cos(ang) * 3.2,
          vy: 2.8 + Math.random() * 2.4,
          vz: Math.sin(ang) * 3.2,
          gravity: -7.5,
          scale: 1.0,
          maxLife: 0.85,
          color: PALETTE.fireCore,
        });
      }
    } else if (ev.type === 'game_reset') {
      for (const map of [
        this.treeMeshMap,
        this.trunkMeshMap,
        this.roundMeshMap,
        this.propMeshMap,
        this.beaconMeshMap,
        this.shardMeshMap,
      ]) {
        for (const obj of map.values()) {
          this._disposeObject(obj);
        }
        map.clear();
      }
      for (const f of this.worldFloaters) {
        f.el.remove();
      }
      this.worldFloaters.length = 0;
      this.hearthFlareTimer = 0;
      this.workBlend = 0;
      this.workStrike = null;
      this.pendingBursts.length = 0;
      this.cameraTrauma = 0;
      this.fovPunch = 0;
      this.fellAxe.phase = null;
      this.lastRenderedStage = -1;
      this.shockwaveAnim.active = false;
      this.shockwaveMesh.visible = false;
      if (this.heatConeAnim) this.heatConeAnim.active = false;
      if (this.heatConeMesh) this.heatConeMesh.visible = false;
      this.syncSnowMesh(true);
    }
  }

  /** 벌목 스윙의 체중 이동: 백스윙에 오른쪽으로 기울며 틀고, 강타에 왼쪽으로 튕긴 뒤 복원 */
  _updateFellRoll(dt) {
    const { active, mode, hitstopTimer } = this.swingAnim;
    if (active && hitstopTimer > 0) return;
    const { name, u } = this._getSwingPhase();
    if (active && mode === 'horizontal_chop' && (name === 'lift' || name === 'strike')) {
      const { windupRollRad, impactRollRad, windupYawRad } = BALANCE.chop.felling;
      const wound = 1 - Math.pow(1 - (name === 'lift' ? u : 1), 3);
      const hit = name === 'strike' ? u * u * u : 0;
      // 카메라 rotation은 z +가 왼쪽 기울임, y +가 왼쪽 회전이라 부호를 뒤집음
      this.fellRoll = -(windupRollRad * wound + (impactRollRad - windupRollRad) * hit);
      this.fellYaw = -windupYawRad * wound * (1 - hit);
      return;
    }
    const ease = Math.min(1, dt * 10);
    this.fellRoll -= this.fellRoll * ease;
    this.fellYaw -= this.fellYaw * ease;
    if (Math.abs(this.fellRoll) < 0.0003) this.fellRoll = 0;
    if (Math.abs(this.fellYaw) < 0.0003) this.fellYaw = 0;
  }

  /** 원목 토막내기의 체중 이동: 들어 올리며 몸이 펴지고, 내려찍으며 침하했다가 뽑으면서 복귀 */
  _updateChopCam(dt) {
    const cam = this.chopCam;
    const { active, mode } = this.swingAnim;
    if (!active || mode === 'horizontal_chop') {
      const ease = Math.min(1, dt * 14);
      cam.pitch -= cam.pitch * ease;
      cam.y -= cam.y * ease;
      return;
    }
    const spec = BALANCE.chop.swing.camera;
    const { name, u } = this._getSwingPhase();
    const raised = name === 'lift' ? 1 - Math.pow(1 - u, 3) : (name === 'strike' ? 1 - u * u * u : 0);
    const sunk = name === 'lift' ? 0 : (name === 'strike' ? u * u * u : (name === 'bite' ? 1 : 1 - u * u * (3 - 2 * u)));
    cam.pitch = spec.raisePitchRad * raised + spec.impactPitchRad * sunk;
    cam.y = spec.raiseM * raised - spec.impactDropM * sunk;
  }

  /** 날 방향(blade)과 자루 방향(handle)으로 도끼 자세를 만들고 날끝을 tip 위치에 둠 (카메라 좌표) */
  _axePose(tip, handle, blade, scale = this.axeBaseScale) {
    const y = handle.clone().normalize();
    const z = blade.clone().negate();
    z.addScaledVector(y, -z.dot(y)).normalize();
    const x = new THREE.Vector3().crossVectors(y, z);
    const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    const pos = new THREE.Vector3(0, 0.44, -0.15).multiplyScalar(scale).applyQuaternion(quat).negate().add(tip);
    return { pos, quat, scale };
  }

  _setGripPose(a, b = a, u = 0, depth = 1) {
    const scale = this.axeBaseScale * depth;
    const { quaternion, position } = this.axeViewGroup;
    quaternion.slerpQuaternions(a.quat, b.quat, u);
    position.set(0, -AXE_GRIP_Y, 0).multiplyScalar(scale).applyQuaternion(quaternion);
    position.addScaledVector(a.grip, (1 - u) * depth).addScaledVector(b.grip, u * depth);
    this.axeViewGroup.scale.setScalar(scale);
    this.axeDepth = depth;
  }

  _axeRestPose(bobX, bobY) {
    return {
      grip: new THREE.Vector3(0.2 + bobX, -0.36 + bobY, -0.6),
      quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(0.1, 0.42, -0.3)),
    };
  }

  /** 4구간 스윙에서 지금 어디인지: lift(감기) → strike(0~1) → bite(박힘) → back(회수) */
  _getSwingPhase() {
    const { elapsed, hitstopTimer, profile, duration } = this.swingAnim;
    const strikeStart = profile.windupSec + profile.apexHoldSec;
    const strikeEnd = strikeStart + profile.strikeSec;
    const recoilEnd = strikeEnd + profile.recoilSec;
    if (hitstopTimer > 0) return { name: 'bite', u: 0 };
    if (elapsed < strikeStart) return { name: 'lift', u: Math.min(1, elapsed / profile.windupSec) };
    if (elapsed < strikeEnd) return { name: 'strike', u: (elapsed - strikeStart) / profile.strikeSec };
    if (elapsed < recoilEnd) return { name: 'bite', u: (elapsed - strikeEnd) / profile.recoilSec };
    return { name: 'back', u: Math.min(1, (elapsed - recoilEnd) / Math.max(0.01, duration - recoilEnd)) };
  }

  _poseHandAxe(dt, bobX, bobY) {
    const rest = this._axeRestPose(bobX, bobY);
    const { phase } = this.fellAxe;
    const inTree = phase === 'stuck' || phase === 'pull' || phase === 'release';
    this.fellBlend = 0;
    this.vertBlend = 0;
    if (!inTree && !this.swingAnim.active) {
      this._setGripPose(rest);
      return;
    }
    this.camera.updateMatrixWorld();
    if (inTree || this.swingAnim.mode === 'horizontal_chop') this._poseFellingAxe(dt, rest);
    else this._poseOverheadAxe(rest);
  }

  /** 피벗 각도를 넣고 도끼의 카메라 좌표 자세를 읽음. pull은 자루 방향으로 뽑힌 정도(0~1) */
  _fellRigPose(arm, wrist, pull = 0, twist = 0) {
    const { gripPos, pullM } = BALANCE.chop.felling.rig;
    this.swingPlanePivot.rotation.z = 0; // 항상 완전 수평
    this.armArcPivot.rotation.y = arm;
    this.gripPivot.rotation.y = wrist;
    // 자루가 향한 방향의 반대쪽으로 당김 (gripPivot의 +Z)
    this.gripPivot.position.set(gripPos.x + Math.sin(wrist) * pullM * pull, gripPos.y, gripPos.z + Math.cos(wrist) * pullM * pull);
    this.axeAlignGroup.quaternion.copy(this.axeAlignQuat);
    if (twist) this.axeAlignGroup.rotateY(twist);
    const m = new THREE.Matrix4();
    for (const node of [this.chopRigRoot, this.swingPlanePivot, this.armArcPivot, this.gripPivot, this.axeAlignGroup]) {
      node.updateMatrix();
      m.multiply(node.matrix);
    }
    const pose = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() };
    const scale = new THREE.Vector3();
    m.decompose(pose.pos, pose.quat, scale);
    pose.scale = scale.x;
    return pose;
  }

  /**
   * chopRigRoot를 몸통 기준(고개를 숙여도 지면과 수평)으로 놓고, 임팩트 자세의 날끝이 나무 홈을 향하게 맞춤.
   * 반환값은 카메라 기준 확대율: 화면 모습은 그대로 두고 날끝만 실제 홈 깊이에 닿게 함
   */
  _aimChopRig(target) {
    const { rig } = BALANCE.chop.felling;
    const up = THREE.Object3D.DEFAULT_UP;
    const root = this.chopRigRoot;
    const pitch = Math.max(rig.bodyPitch.min, Math.min(rig.bodyPitch.max, this.camera.rotation.x));
    this.chopBody = this.chopBody || new THREE.Quaternion();
    this.chopBody.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -pitch);
    const goal = target.clone().applyQuaternion(this.chopBody.clone().invert());

    root.position.set(rig.rootPos.x, rig.rootPos.y, rig.rootPos.z);
    root.quaternion.identity();
    const impact = this._fellRigPose(rig.armImpactRad, rig.wristSnapRad);
    const tip = new THREE.Vector3(0, AXE_HEAD_Y, -0.15).multiplyScalar(impact.scale).applyQuaternion(impact.quat).add(impact.pos);
    const heading = (v) => Math.atan2(-v.x, -v.z);
    const turn = heading(goal) - heading(tip);
    const yaw = Math.max(-rig.maxAimYawRad, Math.min(rig.maxAimYawRad, Math.atan2(Math.sin(turn), Math.cos(turn))));
    const aimedTip = tip.clone().applyAxisAngle(up, yaw);
    const lift = (Math.hypot(tip.x, tip.z) * goal.y) / Math.max(0.3, Math.hypot(goal.x, goal.z)) - tip.y;

    root.quaternion.setFromAxisAngle(up, yaw + rig.biteYawRad);
    root.position.applyQuaternion(root.quaternion);
    // 몸을 더 튼 만큼 옆으로 옮겨 날끝은 같은 곳에 둠
    root.position.add(aimedTip).sub(tip.applyQuaternion(root.quaternion));
    const dy = Math.max(rig.aimLift.min, Math.min(rig.aimLift.max, lift));
    root.position.y += dy;
    aimedTip.y += dy;
    root.position.applyQuaternion(this.chopBody);
    root.quaternion.premultiply(this.chopBody);
    this.chopAim = { pos: root.position.clone(), quat: root.quaternion.clone() };
    return Math.max(0.8, Math.min(rig.maxReachM, goal.length()) / aimedTip.length());
  }

  /**
   * 서 있는 나무 횡베기: 자루를 눕혀 오른쪽 어깨 뒤까지 감았다가 홈에 꽂고, 박힌 채 멈춘 뒤 자루 방향으로 뽑음.
   * 스윙 면은 항상 지면과 수평
   */
  _poseFellingAxe(dt, rest) {
    const fell = this.fellAxe;
    const { rig, stick, swing } = BALANCE.chop.felling;
    const target = new THREE.Vector3(0, -0.3, -0.95);
    const tree = this.game.state.entities.trees.find((t) => t.id === fell.treeId);
    const mesh = tree && this.treeMeshMap.get(tree.id);
    if (mesh) {
      const p = this.game.state.player;
      const dir = Math.atan2(tree.z - p.z, tree.x - p.x);
      const face = mesh.userData.trunkR * 0.72;
      const local = this.camera.worldToLocal(new THREE.Vector3(
        tree.x - Math.cos(dir) * face,
        mesh.position.y + getTreeNotchY(tree) + 0.03,
        tree.z - Math.sin(dir) * face
      ));
      if (local.z < -0.35) target.copy(local);
    }
    const depth = this._aimChopRig(target);
    const idle = {
      pos: new THREE.Vector3(0, -AXE_GRIP_Y, 0).multiplyScalar(this.axeBaseScale).applyQuaternion(rest.quat).add(rest.grip),
      quat: rest.quat,
      scale: this.axeBaseScale,
    };
    const smooth = (u) => u * u * (3 - 2 * u);
    // blend: 대기 → 수평 자세, reach: 홈 깊이까지 늘어난 정도
    const apply = (pose, blend, reach) => {
      this._blendAxePose(idle, pose, blend);
      this.axeDepth = 1 + (depth - 1) * reach;
      this.axeViewGroup.position.multiplyScalar(this.axeDepth);
      this.axeViewGroup.scale.multiplyScalar(this.axeDepth);
      this.fellBlend = blend;
    };
    // 백스윙은 몸 정면 기준, 강타하면서 홈을 겨눈 자세로 옮겨 감 (w: 0 → 1)
    const turnRoot = (w) => {
      const { rootPos, coilPos } = rig;
      const coil = new THREE.Vector3(rootPos.x + coilPos.x, rootPos.y + coilPos.y, rootPos.z + coilPos.z);
      this.chopRigRoot.position.lerpVectors(coil.applyQuaternion(this.chopBody), this.chopAim.pos, w);
      this.chopRigRoot.quaternion.slerpQuaternions(this.chopBody, this.chopAim.quat, w);
    };
    const embedded = (arm = 0, pull = 0, twist = 0) => this._fellRigPose(rig.armImpactRad + arm, rig.wristSnapRad, pull, twist);
    // 앞부분은 비틀며 자루 방향으로 뽑고, 나머지는 대기 자세로 복귀
    const recover = (u, pullFrac) => {
      const k = Math.min(1, u / pullFrac);
      const back = smooth(Math.max(0, (u - pullFrac) / (1 - pullFrac)));
      const from = fell.lastPull || 0;
      apply(embedded(0, from + (1 - from) * smooth(k), Math.sin(k * Math.PI * 2) * rig.pullTwistRad), 1 - back, 1 - back);
    };
    fell.t += dt;

    if (fell.phase === 'stuck') {
      const tug = fell.tug;
      if (tug) {
        // 연타: 홱 당겼다(0~35%) 다시 박힌 자리로 반쯤 되돌아감. 쌓인 만큼 조금씩 빠져나와 있음
        tug.t += dt;
        const k = tug.n / tug.need;
        const u = Math.min(1, tug.t / stick.tugSec);
        const jerk = u < 0.35 ? smooth(u / 0.35) : 1 - smooth((u - 0.35) / 0.65) * 0.75;
        const pull = 0.12 + 0.3 * k + jerk * (0.35 + 0.25 * k);
        const twist = tug.side * jerk * (stick.twistDeg * Math.PI) / 180;
        const arm = -jerk * rig.trembleRad * 6 + Math.sin(tug.t * 70) * rig.trembleRad * (1 - u);
        fell.lastPull = pull;
        apply(embedded(arm, pull, twist), 1, 1);
        return;
      }
      fell.lastPull = 0;
      apply(embedded(Math.sin(fell.t * 90) * rig.trembleRad * Math.max(0, 1 - fell.t / 0.18)), 1, 1);
      return;
    }
    if (fell.phase === 'pull' || fell.phase === 'release') {
      const isPull = fell.phase === 'pull';
      const twistPart = isPull ? 0.4 : 0;
      const u = Math.min(1, fell.t / (isPull ? stick.pullSec : stick.slowReleaseSec));
      if (u < twistPart) {
        // 연타로 빠져나와 있던 만큼에서 이어서 비틂
        apply(embedded(0, fell.lastPull || 0, (Math.sin((u / twistPart) * Math.PI * 2) * stick.twistDeg * Math.PI) / 180), 1, 1);
      } else {
        recover((u - twistPart) / (1 - twistPart), swing.pullFrac);
      }
      if (u >= 1) {
        fell.phase = null;
        fell.lastPull = 0;
      }
      return;
    }

    const { name, u } = this._getSwingPhase();
    if (name === 'lift') {
      const k = 1 - Math.pow(1 - u, 3);
      turnRoot(0);
      apply(this._fellRigPose(rig.armBackRad * k, rig.wristCockRad * k), k, 0);
    } else if (name === 'strike') {
      turnRoot(u * u * u);
      const snap = smooth(Math.max(0, (u - rig.wristSnapFrom) / (1 - rig.wristSnapFrom)));
      apply(this._fellRigPose(
        rig.armBackRad + (rig.armImpactRad - rig.armBackRad) * u * u * u,
        rig.wristCockRad + (rig.wristSnapRad - rig.wristCockRad) * snap
      ), 1, u * u * u);
    } else if (name === 'bite') {
      // 히트스톱 동안 완전히 정지, 이후 박힌 채 미세하게 떨림
      apply(embedded(this.swingAnim.hitstopTimer > 0 ? 0 : Math.sin(u * Math.PI * 4) * rig.trembleRad), 1, 1);
    } else {
      recover(u, swing.pullFrac);
    }
  }

  /** 피벗 각도를 넣고 도끼의 카메라 좌표 자세를 읽음. pull은 자루 방향으로 당긴 거리 (m) */
  _overheadRigPose(arc, wrist, lean = 0, pull = 0) {
    const { gripPos } = BALANCE.chop.overheadRig;
    this.cutLeanPivot.rotation.z = lean;
    this.overheadArcPivot.rotation.x = arc;
    this.verticalGripPivot.rotation.x = wrist;
    this.verticalGripPivot.position.set(gripPos.x, gripPos.y - Math.sin(wrist) * pull, gripPos.z + Math.cos(wrist) * pull);
    const m = new THREE.Matrix4();
    for (const node of [this.verticalChopRigRoot, this.cutLeanPivot, this.overheadArcPivot, this.verticalGripPivot, this.verticalAxeAlignGroup]) {
      node.updateMatrix();
      m.multiply(node.matrix);
    }
    const pose = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() };
    const scale = new THREE.Vector3();
    m.decompose(pose.pos, pose.quat, scale);
    pose.scale = scale.x;
    return pose;
  }

  /**
   * 임팩트 자세를 정함: 고개 각도와 상관없이 자루는 지면과 수평, 날은 아래, 날끝은 target을 향한 시선 위.
   * depth는 카메라 기준 확대율 (화면 모습은 그대로, 날끝만 실제 대상에 닿음)
   */
  _aimOverheadRig(target, spec, lean = 0) {
    const root = this.verticalChopRigRoot;
    const xAxis = new THREE.Vector3(1, 0, 0);
    const up = THREE.Object3D.DEFAULT_UP;
    const body = this.camera.quaternion.clone().invert()
      .multiply(new THREE.Quaternion().setFromAxisAngle(up, this.camera.rotation.y));
    const goal = target.clone().applyQuaternion(body.clone().invert());
    const heading = Math.atan2(-goal.x, -goal.z) + spec.approachYawRad;
    root.position.set(0, 0, 0);
    root.quaternion.setFromAxisAngle(up, heading)
      .multiply(new THREE.Quaternion().setFromAxisAngle(xAxis, -(spec.arcImpactRad + spec.wristImpactRad)));
    const impact = this._overheadRigPose(spec.arcImpactRad, spec.wristImpactRad, lean);
    const tip = new THREE.Vector3(0, AXE_HEAD_Y, -0.15).multiplyScalar(impact.scale).applyQuaternion(impact.quat).add(impact.pos);
    const dist = goal.length();
    root.position.copy(goal).multiplyScalar(spec.tipDistM / dist).sub(tip).applyQuaternion(body);
    root.quaternion.premultiply(body);
    return {
      pos: root.position.clone(),
      quat: root.quaternion.clone(),
      depth: Math.max(0.8, Math.min(BALANCE.chop.overheadRig.maxReachM, dist) / spec.tipDistM),
    };
  }

  /** 회전축을 들어 올린 자리(w=0)에서 겨눈 자리(w=1)로 옮김. coil은 정점에 가까운 정도 */
  _turnOverheadRoot(aim, w, coil, lean = 0) {
    const { rootPos, gripPos, raiseOffset: { from, to } } = BALANCE.chop.overheadRig;
    const root = this.verticalChopRigRoot;
    // 회전면이 기울어도 쥔 손은 화면 가운데에 남김
    root.position.set(rootPos.x - Math.sin(lean) * gripPos.z, rootPos.y + from.y + (to.y - from.y) * coil, rootPos.z + from.z + (to.z - from.z) * coil);
    root.quaternion.identity();
    this.vertShoulders.set(rootPos.x, rootPos.y, rootPos.z); // 어깨는 내밀지 않음
    if (!aim) return;
    this.vertShoulders.lerp(aim.pos, w);
    root.position.lerp(aim.pos, w);
    root.quaternion.slerp(aim.quat, w);
  }

  /** blend: 대기 → 리그 자세, reach: 실제 대상 깊이까지 늘어난 정도, slide: 오른손이 모인 정도 */
  _applyOverheadPose(idle, pose, blend, depth = 1, slide = 0) {
    this._blendAxePose(idle, pose, blend);
    this.axeDepth = depth;
    this.axeViewGroup.position.multiplyScalar(depth);
    this.axeViewGroup.scale.multiplyScalar(depth);
    this.vertBlend = blend;
    this.vertSlide = slide;
  }

  /** 강타 구간 u(0~1)의 자세: 어깨가 t^3으로 떨어지고 손목이 뒤늦게 채찍처럼 펴짐 */
  _strikeOverhead(idle, aim, spec, from, u, lean = 0) {
    const rig = BALANCE.chop.overheadRig;
    const smooth = (k) => k * k * (3 - 2 * k);
    const after = (start) => smooth(Math.max(0, (u - start) / (1 - start)));
    const fall = u * u * u;
    this._turnOverheadRoot(aim, fall, from.coil, lean);
    const pose = this._overheadRigPose(
      from.arc + (spec.arcImpactRad - from.arc) * fall,
      from.wrist + (spec.wristImpactRad - from.wrist) * after(rig.wristSnapFrom),
      lean
    );
    this._applyOverheadPose(idle, pose, from.blend + (1 - from.blend) * u, 1 + (aim.depth - 1) * fall, after(rig.slideFrom));
  }

  /**
   * 내려찍기 (원목·그루터기·바위·허공): 머리 위로 넘겼다가 자루가 수평이 되도록 꽂고, 박힌 채 멈춘 뒤 위로 뽑음.
   * 사선 V-컷은 회전면만 좌우로 번갈아 기울임
   */
  _poseOverheadAxe(rest) {
    const { cut } = this.fellAxe;
    const rig = BALANCE.chop.overheadRig;
    const spec = rig.log;
    const look = Math.min(-rig.minAimDownRad, this.camera.rotation.x) - this.camera.rotation.x;
    const target = new THREE.Vector3(0, Math.sin(look), -Math.cos(look)).multiplyScalar(spec.tipDistM);
    let lean = 0;
    if (cut) {
      const bite = cut.motion === 'cleave' ? 0.24 : 0.06 + cut.damageRatio * 0.2;
      target.copy(this.camera.worldToLocal(new THREE.Vector3(cut.x, cut.y - bite, cut.z)));
      lean = spec.leanRad * cut.side;
    }
    const aim = this._aimOverheadRig(target, spec, lean);
    const idle = {
      pos: new THREE.Vector3(0, -AXE_GRIP_Y, 0).multiplyScalar(this.axeBaseScale).applyQuaternion(rest.quat).add(rest.grip),
      quat: rest.quat,
      scale: this.axeBaseScale,
    };
    const smooth = (u) => u * u * (3 - 2 * u);
    const mix = ([a, b], k) => a + (b - a) * k;
    const { name, u } = this._getSwingPhase();
    if (name === 'lift') {
      const k = 1 - Math.pow(1 - u, 3);
      this._turnOverheadRoot(null, 0, k * spec.coil, lean * k);
      this._applyOverheadPose(idle, this._overheadRigPose(mix(spec.arcRad, k), mix(spec.wristRad, k), lean * k), k);
    } else if (name === 'strike') {
      this._strikeOverhead(idle, aim, spec, { arc: spec.arcRad[1], wrist: spec.wristRad[1], coil: spec.coil, blend: 1 }, u, lean);
    } else {
      const k = name === 'back' ? u : 0;
      const pry = smooth(Math.min(1, k / spec.pullFrac));
      const back = smooth(Math.max(0, (k - spec.pullFrac) / (1 - spec.pullFrac)));
      this._turnOverheadRoot(aim, 1, 0);
      const pose = this._overheadRigPose(spec.arcImpactRad + spec.pryRad * pry, spec.wristImpactRad, lean);
      this._applyOverheadPose(idle, pose, 1 - back, 1 + (aim.depth - 1) * (1 - back), 1 - back);
    }
  }

  /** 작업 모드 강타의 임팩트 프레임: 도끼 자세 고정 + 판정별 파편·섬광·카메라 */
  _playBlockStrikeImpact(ev) {
    const spec = BALANCE.chop.blockWork;
    const grade = ev.strikeGrade;
    const isPerfect = grade === 'perfect';
    const isSplit = ev.type === 'round_split';
    const { debrisMult, weight } = spec.grades[grade];

    const strike = this.workStrike;
    if (strike) {
      strike.t = strike.impactAt;
      // 쪼개지면 날이 모탕 윗면(0.62)까지 파고들고, 아니면 토막에 얕게 박힘
      strike.tipY = isSplit ? 0.58 : 1.06 - ev.damageRatio * 0.12;
      strike.isSplit = isSplit;
    }
    if (isSplit) this._beginRoundSplit(ev.roundId, this.workYaw);
    this.workPress = { t: 0, weight: Math.min(1, weight) };
    this.addCameraTrauma((isPerfect ? spec.perfectTrauma : 0.26 * weight) * Math.min(1.35, ev.cameraTraumaMult || 1));
    if (isPerfect) this.fovPunch = spec.perfectFovPunchDeg;

    // 1겹: 나무 파편 + 톱밥. 카메라가 가까워 갈라지는 장면을 가리지 않게 작게
    this._spawnWoodImpactParticles(ev.x, ev.y, ev.z, {
      sizeMul: 0.45,
      chunkCount: Math.round(9 * debrisMult),
      sawdustCount: Math.round(12 * debrisMult),
      snowCount: isSplit ? Math.round(6 * debrisMult) : 0,
      species: ev.species,
      shockwaveRadius: isSplit && grade !== 'over' ? ev.shockwaveRadius : 0,
      fireSparks: ev.fireSparks && grade !== 'over',
    });
    if (!isPerfect) return;

    this._flashAt(ev.x, ev.y - 0.1, ev.z);
    // 2겹: 좌우로 낮고 빠르게 찢겨 나가는 나뭇결 가시
    const woodColors = SPECIES_CHIPS[ev.species] || SPECIES_CHIPS.pine;
    for (let i = 0; i < 18; i++) {
      const ang = this.workYaw + (i % 2 ? 1 : -1) * (1.57 + (Math.random() - 0.7) * 0.7);
      const spd = 4.2 + Math.random() * 3.2;
      this.spawnParticle({
        x: ev.x,
        y: ev.y - 0.15 - Math.random() * 0.25,
        z: ev.z,
        vx: Math.sin(ang) * spd,
        vy: 0.5 + Math.random() * 1.4,
        vz: Math.cos(ang) * spd,
        gravity: -9,
        scale: 0.2 + Math.random() * 0.16,
        maxLife: 0.36,
        color: woodColors[i % 2],
      });
    }
    // 3겹: 백열에서 황금빛으로 솟구치는 송진 불티
    for (let i = 0; i < 16; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.8 + Math.random() * 1.8;
      this.spawnParticle({
        x: ev.x,
        y: ev.y,
        z: ev.z,
        vx: Math.cos(ang) * spd + Math.sin(this.workYaw) * 0.8,
        vy: 2.4 + Math.random() * 2.2,
        vz: Math.sin(ang) * spd + Math.cos(this.workYaw) * 0.8,
        gravity: -7,
        scale: 0.18 + Math.random() * 0.14,
        maxLife: 0.6,
        color: i % 3 === 0 ? 0xffffff : PALETTE.goldenResin,
      });
    }
  }

  /** 백열 섬광 (조명을 추가하지 않고 빛 번짐 스프라이트 한 장으로 처리) */
  _floatHearthText(text, isCrit) {
    if (!this.elWorldFloatLayer) return;
    if (this.worldFloaters.length >= 24) this.worldFloaters.shift().el.remove();
    const el = document.createElement('div');
    el.className = `world-float-text${isCrit ? ' is-crit' : ''}`;
    el.textContent = text;
    this.elWorldFloatLayer.appendChild(el);
    this.worldFloaters.push({
      el,
      x: WORLD.hearthPos.x + (Math.random() - 0.5) * 0.45,
      y: getGroundElevation(WORLD.hearthPos.x, WORLD.hearthPos.z) + 1.25,
      z: WORLD.hearthPos.z + (Math.random() - 0.5) * 0.45,
      life: 0,
      maxLife: 0.95,
    });
  }

  _flashAt(x, y, z) {
    if (!this.strikeFlash) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 128;
      const ctx = canvas.getContext('2d');
      const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.25, 'rgba(255,244,205,0.75)');
      grad.addColorStop(1, 'rgba(255,190,80,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);
      this.strikeFlash = new THREE.Sprite(new THREE.SpriteMaterial({
        map: new THREE.CanvasTexture(canvas),
        blending: THREE.AdditiveBlending,
        depthTest: false,
        depthWrite: false,
        fog: false,
        transparent: true,
      }));
      this.scene.add(this.strikeFlash);
    }
    this.strikeFlash.position.set(x, y, z);
    this.strikeFlash.material.opacity = this.reduceFlash ? 0.25 : 1;
    this.strikeFlash.visible = true;
  }

  /**
   * 모탕 작업 자세: 게이지만큼 머리 위·뒤로 넘겨 들고, 떼면 자루가 수평이 되도록 화면 정중앙에 수직 강타.
   * strike 시간은 월드 시간을 따라가므로 히트스톱 동안 날이 박힌 채 멈춤
   */
  _poseBlockWorkAxe(dt) {
    const work = this.game.state.blockWork;
    const { charge: chargeSpec, grades } = BALANCE.chop.blockWork;
    const spec = BALANCE.chop.overheadRig.block;
    const v = (x, y, z) => new THREE.Vector3(x, y, z);
    const smooth = (u) => u * u * (3 - 2 * u);
    const mix = ([a, b], k) => a + (b - a) * k;
    const breath = Math.sin(this.game.state.elapsedSec * 2.2) * 0.006;
    const rest = this._axePose(v(0.34, -0.05 + breath, -0.84), v(0.52, 0.6, -0.16), v(-0.35, 0.1, -1));
    const raise = (lift, blend, sag = 0) => {
      this._turnOverheadRoot(null, 0, lift);
      this._applyOverheadPose(rest, this._overheadRigPose(mix(spec.arcRad, lift) - sag, mix(spec.wristRad, lift)), blend);
    };

    const strike = this.workStrike;
    if (!strike) {
      const { charge } = work;
      const ready = charge ? smooth(Math.min(1, charge.t / chargeSpec.gripSec)) : (this.workNudge > 0 ? 0.3 : 0);
      this.workNudge = Math.max(0, this.workNudge - dt);
      this.workReady += (ready - this.workReady) * Math.min(1, dt * (charge ? 30 : 10));
      this.workLift += ((charge?.p || 0) - this.workLift) * Math.min(1, dt * (charge ? 40 : 10));
      let sag = charge ? spec.overDroopRad * 0.4 * Math.min(1, charge.overSec / chargeSpec.overSec) : 0;
      if (charge && charge.p >= spec.tremorFrom) sag += Math.sin(charge.t * 95) * spec.tremorRad; // 버티는 근력 떨림
      raise(this.workLift, this.workReady, sag);
      return;
    }

    strike.t += this._worldDt;
    const { raiseSec, strikeSec, embedSec, minLift } = grades[strike.grade];
    const isOver = strike.grade === 'over';
    const top = Math.max(strike.fromLift, minLift);
    const droop = isOver ? spec.overDroopRad : 0; // 정점에서 힘이 빠지며 처짐
    if (strike.t < raiseSec) {
      const k = smooth(strike.t / raiseSec);
      raise(strike.fromLift + (top - strike.fromLift) * k, strike.fromReady + (1 - strike.fromReady) * k, droop * (0.4 + 0.6 * k));
      return;
    }
    this.camera.updateMatrixWorld();
    const side = isOver && !strike.isSplit ? 0.17 : 0; // 힘 빠진 강타는 토막 오른쪽에 비껴 박힘
    const fx = Math.sin(this.workYaw);
    const fz = Math.cos(this.workYaw);
    const aim = this._aimOverheadRig(this.camera.worldToLocal(v(
      WORLD.blockPos.x - fz * side - fx * 0.05,
      getGroundElevation(WORLD.blockPos.x, WORLD.blockPos.z) + strike.tipY,
      WORLD.blockPos.z + fx * side - fz * 0.05
    )), spec);
    if (strike.t < strike.impactAt) {
      const from = { arc: mix(spec.arcRad, top) - droop, wrist: mix(spec.wristRad, top), coil: top, blend: 1 };
      this._strikeOverhead(rest, aim, spec, from, Math.max(0, (strike.t - raiseSec) / strikeSec));
      return;
    }
    // 박힌 채 완전히 정지 -> 살짝 뒤로 당겨 뽑음 -> 대기 자세
    const u = Math.min(1, Math.max(0, (strike.t - strike.impactAt - embedSec) / (strike.recoverSec - embedSec)));
    const pull = smooth(Math.min(1, u / spec.pullFrac));
    const back = smooth(Math.max(0, (u - spec.pullFrac) / (1 - spec.pullFrac)));
    this._turnOverheadRoot(aim, 1, 0);
    const pose = this._overheadRigPose(spec.arcImpactRad, spec.wristImpactRad, 0, spec.pullM * pull);
    this._applyOverheadPose(rest, pose, 1 - back, 1 + (aim.depth - 1) * (1 - back), 1 - back);
    this.workLift = 0;
    this.workReady = 0;
    if (u >= 1) this.workStrike = null;
  }

  /** 팔을 hand 위치에 놓고 소매를 shoulder까지 늘임. 주먹은 grasp 방향 막대를 감아쥠 */
  _aimArm({ arm, sleeve }, hand, shoulder, grasp, scale) {
    arm.position.copy(hand);
    const z = shoulder.clone().sub(hand);
    const len = z.length();
    z.divideScalar(len);
    const x = new THREE.Vector3().crossVectors(grasp, z).normalize();
    const y = new THREE.Vector3().crossVectors(z, x);
    arm.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    arm.scale.setScalar(scale);
    const sleeveLen = Math.max(0.05, len / scale - 0.08);
    sleeve.scale.y = sleeveLen;
    sleeve.position.z = 0.08 + sleeveLen * 0.5;
  }

  /** 손에서 shoulder 쪽으로 고정 길이만큼 떨어진 소매 끝. 화면 안에 보이면 안 보일 때까지만 몸 쪽으로 돌림 */
  _getFixedElbow(hand, shoulder, side) {
    const { armLengthM, elbowFlare, highHandM, sleeveRadiusM } = BALANCE.chop.overheadRig;
    const dir = shoulder.clone().sub(hand).normalize();
    const tanY = Math.tan((this.camera.fov * Math.PI) / 360);
    // 화면 경계를 가장 빨리 벗어나는 방향: 손이 낮으면 아래로, 머리 위로 들면 옆으로
    const up = Math.max(0, Math.min(1, hand.y / highHandM - 1));
    const tuck = new THREE.Vector3(side * elbowFlare, -1, tanY).normalize()
      .lerp(new THREE.Vector3(side, -elbowFlare, tanY * this.camera.aspect).normalize(), up).normalize();
    const at = (s) => dir.clone().lerp(tuck, s).setLength(armLengthM).add(hand);
    const isHidden = ({ x, y, z }) => Math.abs(x) - sleeveRadiusM > -z * tanY * this.camera.aspect
      || Math.abs(y) - sleeveRadiusM > -z * tanY;
    if (isHidden(at(0))) return at(0);
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 7; i++) {
      const mid = (lo + hi) / 2;
      if (isHidden(at(mid))) hi = mid;
      else lo = mid;
    }
    return at(hi);
  }

  /** 두 손을 자루에 붙임. 왼손이 자루 끝, 오른손이 그 위. 땔감을 안고 쉴 때는 왼손을 뗌 */
  _syncAxeArms(visible, isBlockWork, leftBusy, dt) {
    const leftTarget = leftBusy && !isBlockWork ? 0 : 1;
    this.leftGrip += (leftTarget - this.leftGrip) * Math.min(1, dt * 18);
    this.axeViewGroup.updateMatrix();
    const grasp = new THREE.Vector3(0, 1, 0).applyQuaternion(this.axeViewGroup.quaternion);
    const depth = this.axeDepth;
    const overhead = BALANCE.chop.overheadRig;
    const vert = this.vertBlend;
    const toHandleY = (m) => AXE_BUTT_Y + (m * (AXE_HEAD_Y - AXE_BUTT_Y)) / overhead.headReachM;
    const { rig } = BALANCE.chop.felling;
    const fell = isBlockWork ? 0 : this.fellBlend;
    for (const reach of this.workArms) {
      const { side, arm } = reach;
      arm.visible = visible && (side > 0 || isBlockWork || this.leftGrip > 0.05);
      if (!arm.visible) continue;
      const baseGripY = side < 0 ? AXE_GRIP_Y : (isBlockWork ? 0.045 : 0.075);
      const fellGripY = AXE_BUTT_Y + ((side < 0 ? rig.leftHandM : rig.rightHandM) * (AXE_HEAD_Y - AXE_BUTT_Y)) / rig.headReachM;
      let gripY = baseGripY + (fellGripY - baseGripY) * fell;
      const vertGripY = toHandleY(side < 0
        ? overhead.leftHandM
        : overhead.rightHandM + (overhead.rightHandSlideM - overhead.rightHandM) * this.vertSlide);
      gripY += (vertGripY - gripY) * vert;
      // 도끼만 대상 깊이까지 확대되고 팔은 손 거리에 남아, 내려다봐도 소매가 땅에 묻히지 않음
      const hand = new THREE.Vector3(0, gripY, 0.004).applyMatrix4(this.axeViewGroup.matrix).divideScalar(depth);
      const raised = Math.max(0, hand.y + 0.35);
      const shoulder = new THREE.Vector3(side * (0.36 + raised * 0.75), -0.82, -0.16);
      if (fell > 0) {
        // 횡베기는 몸통에 고정된 양쪽 어깨에서 뻗음
        shoulder.lerp(new THREE.Vector3(side * rig.shoulder.x, rig.shoulder.y, rig.shoulder.z).applyQuaternion(this.chopBody), fell);
      }
      if (vert > 0) {
        // 내려찍기는 어깨가 팔 회전을 일부만 따라 오르내림
        const { x, y, z } = overhead.shoulder;
        const anchor = new THREE.Vector3(side * x, y, z)
          .applyAxisAngle(new THREE.Vector3(1, 0, 0), this.overheadArcPivot.rotation.x * overhead.shoulderFollow)
          .applyQuaternion(this.verticalChopRigRoot.quaternion)
          .add(this.vertShoulders);
        shoulder.lerp(anchor, vert);
      }
      // 팔 길이는 상수: 어깨 쪽은 방향만 정하고 소매를 늘이지 않음
      if (isBlockWork || vert > 0) shoulder.copy(this._getFixedElbow(hand, shoulder, side));
      if (side < 0 && !isBlockWork) hand.lerp(shoulder, (1 - this.leftGrip) * 0.6);
      this._aimArm(reach, hand, shoulder, grasp, this.axeViewGroup.scale.x / depth);
    }
  }

  /** 어깨 위 통나무 단면 배치 [x, y]: 1개 / 나란히 2개 / 아래 2 + 위 1 */
  _getShoulderSlots(count) {
    const r = BALANCE.carry.shoulder.logRadius;
    if (count <= 1) return [[0, 0]];
    const low = [[0, 0], [r * 2, 0]];
    return count === 2 ? low : [...low, [r, r * Math.sqrt(3)]];
  }

  /** 오른쪽 어깨에 원목/토막을 짊어지고 양손으로 받친 자세 */
  _syncShoulderLoad(visible, dt) {
    const spec = BALANCE.carry.shoulder;
    const p = this.game.state.player;
    const isTrunk = p.carryTrunks.length > 0;
    const items = isTrunk ? p.carryTrunks : (p.carryRounds || []);
    const shown = Math.min(spec.maxVisibleLogs, items.length);
    const group = this.shoulderLoad;
    group.visible = visible && shown > 0;
    for (const { arm } of this.carryArms) arm.visible = group.visible;
    if (!group.visible) {
      this.shoulderLift = 0;
      this.shoulderKey = '';
      return;
    }

    const haulLv = this.game.state.upgrades.haul_capacity || 0;
    const key = `${isTrunk}:${items.length}`;
    if (key !== this.shoulderKey) {
      // 하나 더 얹을 때도 어깨가 한 번 눌렸다 올라옴
      if (this.shoulderKey) this.shoulderLift = Math.min(this.shoulderLift, 0.6);
      this.shoulderKey = key;
      if (items.length > spec.maxVisibleLogs) this._drawShoulderTag(items.length);
    }
    const slots = this._getShoulderSlots(shown);
    this.shoulderLogs.forEach((log, i) => {
      log.visible = i < shown;
      if (!log.visible) return;
      const item = items[i];
      const length = isTrunk
        ? (spec.logVisualLength * (item.length || TRUNK_LENGTH)) / TRUNK_LENGTH
        : spec.roundVisualLength;
      const front = [0, 0.05, 0.025][i];
      log.material[0] = this._getBarkMaterial(item);
      log.scale.y = length;
      log.position.set(slots[i][0], slots[i][1], front + length * 0.5);
    });
    this.shoulderRopes.forEach((rope, i) => {
      rope.visible = i + 1 === shown && (shown > 1 || haulLv >= spec.bindHaulLevel);
      rope.position.z = isTrunk ? 0.1 : 0.14;
    });
    this.shoulderTag.visible = items.length > spec.maxVisibleLogs;

    // 느린 호흡 + 발을 디딜 때마다 짐이 한 박자 눌리는 흔들림
    this.shoulderLift = Math.min(1, this.shoulderLift + dt / spec.liftSec);
    const drop = Math.pow(1 - this.shoulderLift, 2);
    const walk = p.onGround ? Math.min(1, Math.hypot(p.vx, p.vz) / 3) : 0;
    const breath = Math.sin(this.game.state.elapsedSec * Math.PI * 2 * spec.breathHz) * spec.breathM;
    const sway = Math.sin(this.walkBobPhase);
    const step = Math.pow(Math.abs(Math.cos(this.walkBobPhase)), 3);
    group.position.set(
      spec.x + sway * spec.swayM * walk,
      spec.y + breath - step * spec.stepDropM * walk - drop * 0.3,
      spec.frontZ
    );
    group.rotation.set(0.07 + breath + drop * 0.35, 0.1, ((-sway * walk * spec.rollDeg) * Math.PI) / 180);
    if (shown === spec.maxVisibleLogs) {
      // 삼각 묶음은 위 통나무가 시야를 가리지 않게 조금 낮고 바깥쪽으로
      group.position.x += 0.02;
      group.position.y -= 0.05;
    }
    group.updateMatrix();
    this.shoulderTag.position.set(-0.045, 0.15, 0.15);
    this.shoulderTag.quaternion.copy(group.quaternion).invert();

    // 오른손은 앞쪽 끝을 아래에서, 왼손은 몸 앞을 가로질러 안쪽 옆면을 받침
    const r = spec.logRadius;
    const along = new THREE.Vector3(0, 0, 1).applyQuaternion(group.quaternion);
    for (const reach of this.carryArms) {
      const isLeft = reach.side < 0;
      const hand = new THREE.Vector3(isLeft ? -r * 1.05 : -r * 0.75, isLeft ? r * 0.05 : -r * 0.8, isLeft ? 0.29 : 0.02).applyMatrix4(group.matrix);
      const shoulder = isLeft ? new THREE.Vector3(-0.3, -0.72, -0.14) : new THREE.Vector3(0.42, -0.86, -0.2);
      this._aimArm(reach, hand, shoulder, along, 0.86);
    }
  }

  /** 어깨에서 내려놓은 짐이 가속하며 떨어지는 동안의 높이 */
  _getDropHeight(log) {
    if (!(log.dropSec > 0)) return 0;
    const { fallM, fallSec } = BALANCE.carry.drop;
    const t = 1 - log.dropSec / fallSec;
    return fallM * (1 - t * t);
  }

  /** 짐이 땅을 때리는 순간: 화면 눌림 + 통나무 길이를 따라 양옆으로 퍼지는 눈먼지 */
  _playLoadLanded({ count, spots }) {
    const { trauma, traumaPerExtra } = BALANCE.carry.drop;
    this.addCameraTrauma(trauma + traumaPerExtra * (count - 1));
    this.pitchKick = -0.035;
    const perLog = Math.max(14, Math.round(54 / count));
    for (const spot of spots) {
      const c = Math.cos(spot.rotY);
      const s = Math.sin(spot.rotY);
      for (let i = 0; i < perLog; i++) {
        const along = (Math.random() - 0.5) * spot.length;
        const ang = Math.random() * Math.PI * 2;
        const out = spot.length ? (i % 2 ? 1 : -1) * (1.2 + Math.random() * 1.6) : 0;
        const spread = spot.length ? 0.4 : 1.9;
        const x = spot.x + c * along;
        const z = spot.z + s * along;
        const isDust = i % 3 === 0;
        this.spawnParticle({
          x,
          y: this._getSnowSurfaceY(x, z) + 0.08,
          z,
          vx: -s * out + Math.cos(ang) * spread,
          vy: isDust ? 0.5 + Math.random() * 0.6 : 1 + Math.random() * 1.2,
          vz: c * out + Math.sin(ang) * spread,
          gravity: isDust ? -0.8 : -6,
          scale: isDust ? 0.95 + Math.random() * 0.45 : 0.45 + Math.random() * 0.35,
          maxLife: isDust ? 0.7 : 0.45,
          color: isDust ? 0xdfe7ef : PALETTE.snowSun,
        });
      }
    }
  }

  /** 4개 이상 짊어졌을 때 묶음 앞에 매단 나무 꼬리표 */
  _drawShoulderTag(count) {
    const { map } = this.shoulderTag.material;
    const ctx = map.image.getContext('2d');
    ctx.fillStyle = '#4a3220';
    ctx.fillRect(0, 0, 128, 80);
    ctx.fillStyle = '#e6c795';
    ctx.fillRect(6, 6, 116, 68);
    ctx.fillStyle = '#3a2412';
    ctx.font = '900 52px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`×${count}`, 64, 43);
    map.needsUpdate = true;
  }

  _blendAxePose(a, b, u) {
    this.axeViewGroup.position.lerpVectors(a.pos, b.pos, u);
    this.axeViewGroup.quaternion.slerpQuaternions(a.quat, b.quat, u);
    this.axeViewGroup.scale.setScalar(a.scale + (b.scale - a.scale) * u);
  }

  syncCameraAndViewmodels(dt) {
    const p = this.game.state.player;
    const speedHoriz = Math.hypot(p.vx, p.vz);
    const { shoulder } = BALANCE.carry;
    const isLoaded = p.carryTrunks.length > 0 || (p.carryRounds?.length || 0) > 0;

    if (p.onGround && speedHoriz > 0.2) {
      this.walkBobPhase += dt * (speedHoriz * 1.85) * (isLoaded ? shoulder.strideRateMult : 1);
    }

    const bobAmp = isLoaded ? shoulder.strideAmpMult : 1;
    const bobY = p.onGround ? Math.sin(this.walkBobPhase * 2) * Math.min(0.032, speedHoriz * 0.005) * bobAmp : 0;
    const bobX = p.onGround ? Math.cos(this.walkBobPhase) * Math.min(0.025, speedHoriz * 0.004) : 0;

    if (this.pitchKick !== 0) {
      this.pitchKick += (0 - this.pitchKick) * Math.min(1, dt * 16);
      if (Math.abs(this.pitchKick) < 0.0005) this.pitchKick = 0;
    }
    if (this.rollKick !== 0) {
      this.rollKick += (0 - this.rollKick) * Math.min(1, dt * 14);
      if (Math.abs(this.rollKick) < 0.0004) this.rollKick = 0;
    }

    this._updateFellRoll(dt);
    this._updateChopCam(dt);
    const zoomTarget = this.fellAxe.phase === 'stuck' ? -4 : 0;
    this.stuckZoom += (zoomTarget - this.stuckZoom) * Math.min(1, dt * 12);

    // game-feel: 트라우마^2 기반 비선형 카메라 셰이크 + FOV 펀치/질주 팽창
    let shakeOffX = 0;
    let shakeOffY = 0;
    let shakeRoll = 0;
    if (this.cameraTrauma > 0) {
      this.cameraTrauma = Math.max(0, this.cameraTrauma - 1.65 * dt);
      const shake = this.cameraTrauma * this.cameraTrauma * this.shakeStrength;
      if (shake > 0.0001) {
        this.shakeTime += dt * 32.0;
        shakeOffX = 0.055 * shake * Math.sin(this.shakeTime * 1.7);
        shakeOffY = 0.045 * shake * Math.sin(this.shakeTime * 2.3);
        shakeRoll = 0.032 * shake * Math.sin(this.shakeTime * 1.1);
      }
    }
    if (this.fovPunch !== 0) {
      this.fovPunch += (0 - this.fovPunch) * Math.min(1, dt * 12);
      if (Math.abs(this.fovPunch) < 0.02) this.fovPunch = 0;
    }
    this.workDip += (0 - this.workDip) * Math.min(1, dt * 11);
    if (this.strikeFlash?.visible) {
      const mat = this.strikeFlash.material;
      mat.opacity -= dt * 8;
      this.strikeFlash.scale.setScalar(1.9 - Math.max(0, mat.opacity) * 0.7);
      this.strikeFlash.visible = mat.opacity > 0;
    }
    const work = this.game.state.blockWork;
    const workSpec = BALANCE.chop.blockWork;
    const focusTarget = work.charge?.p > workSpec.charge.focusFrom ? workSpec.charge.focusFovDeg : 0;
    this.focusZoom += (focusTarget - this.focusZoom) * Math.min(1, dt * 14);
    const sprintFovBonus = p.onGround && speedHoriz > 5.4 ? 3.5 : 0;
    const targetFov = this._baseFov + this.fovPunch * this.shakeStrength + this.stuckZoom + this.focusZoom + sprintFovBonus;
    if (Math.abs(targetFov - this._lastFov) > 0.05) {
      this._lastFov = targetFov;
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }

    // 1인칭 <-> 모탕 스탠딩 작업 시점 0.25초 보간
    const blendStep = dt / workSpec.camera.enterSec;
    this.workBlend = Math.min(1, Math.max(0, this.workBlend + (work.active ? blendStep : -blendStep)));
    if (work.active) this.workYaw = work.yaw;
    else this.workStrike = null;
    const { chargePitchRad, chargeRiseM, impactPitchRad, impactDropM, dipPressSec, dipHoldSec, dipReleaseSec } = workSpec.camera;
    const strikeSpec = this.workStrike && workSpec.grades[this.workStrike.grade];
    if (!strikeSpec) {
      const rise = work.charge ? this.workReady : 0;
      const ease = Math.min(1, dt * 20);
      this.workRise.pitch += ((chargePitchRad[0] + (chargePitchRad[1] - chargePitchRad[0]) * this.workLift) * rise - this.workRise.pitch) * ease;
      this.workRise.y += (chargeRiseM * this.workLift * rise - this.workRise.y) * ease;
    }
    const fallen = strikeSpec ? Math.min(1, Math.max(0, (this.workStrike.t - strikeSpec.raiseSec) / strikeSpec.strikeSec)) : 0;
    if (fallen >= 1) this.workRise.pitch = this.workRise.y = 0;
    const raised = 1 - fallen * fallen * fallen;
    this.workPress.t += dt;
    const release = Math.min(1, Math.max(0, (this.workPress.t - dipPressSec - dipHoldSec) / dipReleaseSec));
    const pressed = this.workPress.weight * Math.min(1, this.workPress.t / dipPressSec) * (1 - release * release * (3 - 2 * release));
    const workPitch = (this.workRise.pitch * raised + impactPitchRad * pressed) * this.shakeStrength;
    const workRiseY = (this.workRise.y * raised - impactDropM * pressed) * this.shakeStrength;
    const lookRate = Math.min(1, dt * 12);
    this.workLook.yaw += (work.lookYaw - this.workLook.yaw) * lookRate;
    this.workLook.pitch += (work.lookPitch - this.workLook.pitch) * lookRate;

    const fpsX = p.x + shakeOffX;
    const fpsY = p.y + PLAYER.eyeHeight + bobY + shakeOffY + this.chopCam.y * this.shakeStrength;
    const fpsZ = p.z;
    const fpsRotY = p.yaw - Math.PI + this.fellYaw * this.shakeStrength;
    // 흔들림 강도 설정은 타격 반동(킥·기울임·시야 펀치)에도 똑같이 적용
    const pitchKick = this.pitchKick * this.shakeStrength;
    const fpsRotX = p.pitch + pitchKick + this.chopCam.pitch * this.shakeStrength;
    const fpsRotZ = (this.rollKick + this.fellRoll) * this.shakeStrength + shakeRoll;

    if (this.workBlend > 0) {
      const cam = workSpec.camera;
      const b = this.workBlend * this.workBlend * (3 - 2 * this.workBlend);
      const fx = Math.sin(this.workYaw);
      const fz = Math.cos(this.workYaw);
      // 시선을 돌리면 머리도 살짝 따라 움직여 입체감이 생김
      const maxLook = (cam.parallaxDeg * Math.PI) / 180;
      const shift = (this.workLook.yaw / maxLook) * cam.parallaxShiftM + shakeOffX * 0.6;
      const workX = WORLD.blockPos.x - fx * cam.backM - fz * shift;
      const workY = getGroundElevation(WORLD.blockPos.x, WORLD.blockPos.z) + 0.62 + cam.heightM
        + shakeOffY * 0.6 - this.workDip * this.shakeStrength + workRiseY + (this.workLook.pitch / maxLook) * cam.parallaxShiftM * 0.5;
      const workZ = WORLD.blockPos.z - fz * cam.backM + fx * shift;
      this.camera.position.set(
        fpsX + (workX - fpsX) * b,
        fpsY + (workY - fpsY) * b,
        fpsZ + (workZ - fpsZ) * b
      );
      const workRotY = this.workYaw - Math.PI + this.workLook.yaw;
      const workRotX = (-cam.pitchDeg * Math.PI) / 180 + this.workLook.pitch + pitchKick + workPitch;
      const yawDiff = Math.atan2(Math.sin(workRotY - fpsRotY), Math.cos(workRotY - fpsRotY));
      this.camera.rotation.y = fpsRotY + yawDiff * b;
      this.camera.rotation.x = fpsRotX + (workRotX - fpsRotX) * b;
      this.camera.rotation.z = fpsRotZ * (1 - b) + shakeRoll * 0.6 * b;
    } else {
      this.camera.position.set(fpsX, fpsY, fpsZ);
      this.camera.rotation.y = fpsRotY;
      this.camera.rotation.x = fpsRotX;
      this.camera.rotation.z = fpsRotZ;
    }

    // 도끼 스윙 시간 진행 (자세는 _poseHandAxe)
    if (this.swingAnim.active) {
      if (this.swingAnim.hitstopTimer > 0) {
        this.swingAnim.hitstopTimer -= dt;
      } else {
        this.swingAnim.elapsed += dt;
        if (this.swingAnim.elapsed >= this.swingAnim.duration) {
          this.swingAnim.active = false;
          this.swingAnim.elapsed = 0;
        }
      }
    }

    // 1인칭 뷰모델 상태 머신 ('axe' | 'carry_log' | 'carry_wood')
    const vmState = p.viewmodelState || (
      p.carryTrunks.length > 0 || (p.carryRounds?.length || 0) > 0
        ? 'carry_log'
        : (p.carryFirewood.length > 0 ? 'carry_wood' : 'axe')
    );

    const hideForWork = this.workBlend > 0.25;
    const showAxe = vmState !== 'carry_log';
    this.axeViewGroup.visible = showAxe;
    if (showAxe) {
      if (hideForWork) this._poseBlockWorkAxe(dt);
      else this._poseHandAxe(dt, bobX * 0.7, bobY * 0.8);
    }
    const leftBusy = vmState === 'carry_wood' && !this.swingAnim.active && !this.fellAxe.phase;
    this._syncAxeArms(showAxe, hideForWork, leftBusy, dt);

    // 강화 단계별 도끼 4단계 외형 진화 + 8초 화염 도끼 피버
    const st = this.game.state;
    const axeTier = getAxeVisualTier(st.upgrades.axe_power);
    const isFever = (p.flameAxeFeverTimer || 0) > 0;
    const hasGlb = Boolean(this.axeGlbLoaded[axeTier] && this.axeGlbGroups[axeTier]);

    if (this.proceduralAxeGroup) {
      this.proceduralAxeGroup.visible = !hasGlb;
    }
    for (let t = 0; t <= 3; t++) {
      const grp = this.axeGlbGroups[t];
      if (grp) grp.visible = hasGlb && t === axeTier;
    }

    if (hasGlb) {
      const matEntries = this.axeGlbMaterials[axeTier] || [];
      for (const entry of matEntries) {
        if (entry.hasEmissiveMap) {
          entry.mat.emissiveIntensity = isFever
            ? Math.max(2.1, entry.emissiveBase * 1.9) + 0.45 * Math.sin(st.elapsedSec * 14.0)
            : entry.emissiveBase + 0.22 * Math.sin(st.elapsedSec * 4.0);
        } else if (isFever) {
          entry.mat.emissive.setHex(0xff5a00);
          entry.mat.emissiveIntensity = 0.52 + 0.18 * Math.sin(st.elapsedSec * 14.0);
        } else {
          entry.mat.emissive.copy(entry.baseEmissiveColor);
          entry.mat.emissiveIntensity = 0;
        }
      }
    } else {
      let bladeMat = this.axeBladeMat;
      if (isFever) {
        bladeMat = this.axeFeverMat;
      } else if (axeTier >= 3 || st.hearth.stage >= 5) {
        bladeMat = this.axeForgedMat;
      } else if (axeTier >= 2 || st.hearth.stage >= 4) {
        bladeMat = this.axeSteelMat;
      } else if (axeTier >= 1) {
        bladeMat = this.axeIronMat;
      }
      const headScale = 1 + axeTier * 0.08 + (isFever ? 0.06 : 0);
      this.axeHeadMesh.scale.setScalar(headScale);
      if (this.axeEdgeMesh) this.axeEdgeMesh.scale.setScalar(headScale);
      this.axeHeadMesh.material = bladeMat;
      if (this.axeEdgeMesh) this.axeEdgeMesh.material = bladeMat;
      if (this.axeBandMesh) {
        this.axeBandMesh.visible = axeTier >= 1;
        this.axeBandMesh.material = bladeMat;
      }
      if (this.axeWingMesh) {
        this.axeWingMesh.visible = axeTier >= 2 || st.upgrades.split_tier >= 2 || st.hearth.stage >= 4;
        this.axeWingMesh.material = bladeMat;
      }
    }

    // 화염 도끼 피버 중 날 주변 불꽃 파티클 방출
    if (isFever && showAxe) {
      this.feverParticleAccum += dt;
      if (this.feverParticleAccum >= 0.045) {
        this.feverParticleAccum = 0;
        const tipWorld = this._tmpVec.set(0, 0.46, -0.14);
        this.axeViewGroup.localToWorld(tipWorld);
        this.spawnParticle({
          x: tipWorld.x + (Math.random() - 0.5) * 0.06,
          y: tipWorld.y + (Math.random() - 0.5) * 0.06,
          z: tipWorld.z + (Math.random() - 0.5) * 0.06,
          vx: (Math.random() - 0.5) * 0.7,
          vy: 0.9 + Math.random() * 0.9,
          vz: (Math.random() - 0.5) * 0.7,
          gravity: 0.4,
          scale: 0.42,
          maxLife: 0.34,
          color: Math.random() < 0.5 ? PALETTE.fireCore : PALETTE.fireMid,
        });
      }
    }

    const haulLv = st.upgrades.haul_capacity || 0;
    this._syncShoulderLoad(!hideForWork && vmState === 'carry_log', dt);

    // 땔감 다발 뷰모델 (carry_wood 상태 전용 + haul_capacity 크기·밧줄 진화)
    const woodCnt = !hideForWork && vmState === 'carry_wood' ? p.carryFirewood.length : 0;
    this.bundleViewGroup.visible = woodCnt > 0;
    if (woodCnt > 0) {
      const bundleScale = 0.82 + Math.min(0.32, haulLv * 0.05);
      this.bundleViewGroup.scale.setScalar(bundleScale);
      this.bundleViewGroup.position.set(-0.44 + bobX * 0.7, -0.41 + bobY * 0.8, -0.54);
      if (this.bundleRopeMesh) this.bundleRopeMesh.visible = haulLv >= 2;
      for (let i = 0; i < this.bundleWedgeMeshes.length; i++) {
        this.bundleWedgeMeshes[i].visible = i < woodCnt;
      }
    }
  }

  render(dt, worldDt = dt) {
    const clampedDt = Math.min(0.1, Math.max(0, dt));
    this._worldDt = Math.min(0.1, Math.max(0, worldDt));
    // 히트스톱 중 파티클은 완전히 멈추지 않고 20% 속도로 흘러 한 점에 뭉치지 않게 함
    const particleDt = Math.min(clampedDt, Math.max(0, worldDt) + (clampedDt - Math.min(clampedDt, worldDt)) * 0.2);
    if (dt > 0.0005) {
      const instFps = Math.min(240, 1 / dt);
      this._fpsSamples = this._fpsSamples * 0.9 + instFps * 0.1;
    }
    const state = this.game.state;
    this._updatePendingBursts(this._worldDt);

    // 1. SnowGrid 부분 업데이트 & 법선 스로틀링
    this.normalAccumSec += clampedDt;
    const recomputeNormals = this.normalAccumSec >= WORLD.pools.normalUpdateIntervalSec;
    if (recomputeNormals) this.normalAccumSec = 0;
    this.syncSnowMesh(false);
    if (recomputeNormals) {
      this.snowGeom.computeVertexNormals();
    }

    // 2. 열원 단계 외형 & 모루 · 산문 빙벽 · 불꽃·점광원 맥동
    const stage = state.hearth.stage;
    if (stage !== this.lastRenderedStage) {
      const s2HasGlb = Boolean(this.hearthGlbLoaded?.[2]);
      for (let s = 1; s <= 5; s++) {
        if (this.stageMeshes[s]) {
          this.stageMeshes[s].visible = s === stage || (stage === 2 && s === 1 && !s2HasGlb);
        }
      }
      this.lastRenderedStage = stage;
    }
    if (this.anvilGroup) {
      this.anvilGroup.visible = true;
    }

    // Stage 3~5 화구 문(Firebox Door) 개폐 각도 보간
    const doorOpen = (state.hearth.fireboxDoorTimer || 0) > 0;
    for (const sKey of [3, 4, 5]) {
      const dInfo = this.fireboxDoorPivots[sKey];
      if (!dInfo) continue;
      const targetRot = doorOpen && stage === sKey ? (dInfo.openRotY ?? dInfo.baseRotY - 1.45) : dInfo.baseRotY;
      dInfo.pivot.rotation.y += (targetRot - dInfo.pivot.rotation.y) * Math.min(1, clampedDt * 16);
    }

    // heat_radius 업그레이드 복사열 반사판 3D 진화
    if (this.reflectorPanels) {
      const hrLv = state.upgrades.heat_radius || 0;
      this.reflectorPanels[0].visible = hrLv >= 1;
      this.reflectorPanels[1].visible = hrLv >= 3;
      this.reflectorPanels[2].visible = hrLv >= 3;
      this.reflectorPanels[3].visible = hrLv >= 6;
    }

    // split_tier 업그레이드 모탕 쐐기 장치 3D 진화
    if (this.blockWedgeStages) {
      const spLv = state.upgrades.split_tier || 0;
      this.blockWedgeStages[0].visible = spLv >= 1;
      this.blockWedgeStages[1].visible = spLv >= 2;
      this.blockWedgeStages[2].visible = spLv >= 3;
    }

    if (this.gateIceWallMesh && this.gateIceWallMat) {
      const iceRatio = state.world.gateIceRatio ?? 1.0;
      this.gateIceWallMesh.visible = iceRatio > 0.08;
      if (this.gateIceWallMesh.visible) {
        const sy = Math.max(0.08, iceRatio);
        this.gateIceWallMesh.scale.set(1, sy, 1);
        this.gateIceWallMesh.position.y = 5.4 * sy;
        this.gateIceWallMat.opacity = 0.25 + 0.68 * iceRatio;
      }
    }

    if (this.hearthFlareTimer > 0) {
      this.hearthFlareTimer = Math.max(0, this.hearthFlareTimer - clampedDt);
    }
    const flareNorm = (this.reduceFlash ? 0.3 : 1) * this.hearthFlareTimer / Math.max(0.01, BALANCE.hearth.flareDurationSec);
    const flareScale = 1 + (BALANCE.hearth.flareFlameScale - 1) * Math.sin(flareNorm * Math.PI * 0.5);

    const stageSpec = getHearthStageSpec(stage);
    const { fuel: heatFuel, radius: rTotal } = getHearthHeat(state);
    const heatNow = Math.min(1, heatFuel / stageSpec.maxFuel);
    this._fireHeat += (heatNow - this._fireHeat) * Math.min(1, clampedDt * 16);
    const fuelRatio = this._fireHeat;
    const isWave = state.hearth.heatWaveTimer > 0;
    const isOverburn = (state.hearth.bellowsTimer || 0) > 0;
    const targetOverburn = isOverburn ? 1 : 0;
    this._overburnBlend += (targetOverburn - this._overburnBlend) * Math.min(1, clampedDt * 8.5);
    const ob = this._overburnBlend;
    const tSec = state.elapsedSec;
    const pulse = 1 + 0.08 * Math.sin(tSec * 11.5) + 0.05 * Math.cos(tSec * 17.3);

    const heatRatio = getHeatRatio(state.hearth);
    this._updateRedHot(this._worldDt, heatRatio, isOverburn, stage);

    this._syncOxygenDevice(clampedDt);
    this._syncFireLogs(clampedDt);
    this._updateFireColumn(clampedDt);

    // 희귀 장작이 타는 동안 화구가 청백색으로 달아오름
    const hasRareFire = state.hearth.logs.some((l) => l.ignite > 0.15 && getWoodTraits(l.species).glowPower);
    this._rareFireBlend += ((hasRareFire ? 0.75 : 0) - this._rareFireBlend) * Math.min(1, clampedDt * 4);
    const whiteHot = Math.max(ob, this._rareFireBlend);

    // 스타일라이즈드 GLSL 활활 타오르는 불꽃 (Stage 1~5 공용) + 다이아몬드 불티 + GLB 숯불 발광 맥동
    const doorSurge = doorOpen && stage >= 3 ? 0.35 : 0;
    const draft = state.hearth.bellowsPumps / BALANCE.hearth.bellowsPumpsToFill;
    this._draftBlend += (draft - this._draftBlend) * Math.min(1, clampedDt * (draft > this._draftBlend ? 16 : 4));
    const overburnScale = 1 + 0.24 * Math.max(ob, this._draftBlend);
    const spreadScale = (0.76 + 0.42 * fuelRatio) * (isWave ? 1.24 : 1.0) * flareScale * overburnScale * (1 + doorSurge * 0.4);
    const heightScale = Math.min(1.42, (0.64 + 0.46 * fuelRatio + doorSurge) * (isWave ? 1.18 : 1.0) * overburnScale) * flareScale;

    this.flameGroup.visible = true;
    const layout = FIREBOX_LAYOUT[stage];
    this.emberBedGroup.position.set(...layout.bed);
    this.emberBedGroup.scale.set(...layout.bedScale);
    const liningHeat = (0.12 + 0.5 * fuelRatio + 0.06 * Math.sin(tSec * 7.1) + 0.5 * flareNorm) * (1 + 1.2 * whiteHot);
    for (const mat of this.fireboxLiningMats) {
      mat.emissiveIntensity = liningHeat;
      mat.emissive.setHex(0xff4a14).lerp(this._overburnFlameGold, whiteHot * 0.6);
    }

    if (this.moltenMat && this._moltenBaseCol && this._moltenBaseEmissive) {
      this.moltenMat.color.copy(this._moltenBaseCol).lerp(this._overburnFlameGold, ob);
      this.moltenMat.emissive.copy(this._moltenBaseEmissive).lerp(this._overburnFlameBlue, ob * 0.85);
      this.moltenMat.emissiveIntensity = 2.1 * (1 + 0.85 * ob);
    }

    // 참나무 잔열이 남아 있으면 바닥 잉걸불이 더 밝음
    const afterglow = state.hearth.oakAfterglowTimer > 0 ? 0.6 : 0;
    for (let i = 0; i < this.emberMats.length; i++) {
      const mat = this.emberMats[i];
      const targetEm = i % 2 === 0 ? this._overburnFlameBlue : this._overburnFlameGold;
      mat.emissive.copy(this._emberBaseEmissives[i]).lerp(targetEm, whiteHot);
      mat.emissiveIntensity = (1.6 + 1.6 * fuelRatio + 1.6 * afterglow + 0.25 * Math.sin(tSec * 6.5 + i)) * (isWave ? 1.4 : 1.0) * (1 + 0.5 * flareNorm) * (1 + 0.65 * whiteHot);
    }

    // GLB 화로 내부 숯불/화구 emissive 반응
    const glbEms = this.hearthGlbEmissiveMats?.[stage];
    if (glbEms && glbEms.length > 0) {
      const glbPulse = (0.78 + 0.55 * fuelRatio + 0.14 * Math.sin(tSec * 7.8)) * (isWave ? 1.35 : 1.0) * (1 + 0.55 * flareNorm + doorSurge) * (1 + 0.55 * ob);
      for (let i = 0; i < glbEms.length; i++) {
        const item = glbEms[i];
        item.mat.emissive.copy(item.baseColor).lerp(this._overburnFlameGold, ob * 0.65);
        item.mat.emissiveIntensity = item.baseIntensity * glbPulse;
      }
    }

    // 단계별 GLSL 불꽃 배치 & 셰이더 유니폼 갱신
    const cfg = this.stageFlameConfigs?.[stage] || this.stageFlameConfigs[1];
    this.flameGroup.position.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);
    this.flameGroup.scale.set(
      cfg.scale[0] * spreadScale,
      cfg.scale[1] * heightScale,
      cfg.scale[2] * spreadScale
    );

    const flameIntensity = Math.min(2.0, 0.55 + 0.65 * fuelRatio + 0.45 * flareNorm + doorSurge + (isWave ? 0.35 : 0));
    const flameSpeed = 0.95 + 0.45 * fuelRatio + 0.55 * ob + (isWave ? 0.35 : 0);
    for (let i = 0; i < this.flameShaders.length; i++) {
      const u = this.flameShaders[i].uniforms;
      u.uTime.value = tSec;
      u.uIntensity.value = flameIntensity;
      u.uSpeed.value = flameSpeed;
      u.uHeatWave.value = isWave ? 1.0 : 0.0;
      u.uOverburn.value = whiteHot;
    }

    // 다이아몬드 상승 불티 모션
    for (let i = 0; i < this.flameSparks.length; i++) {
      const sp = this.flameSparks[i];
      const life = ((tSec * sp.speed * (0.85 + 0.4 * fuelRatio + 0.6 * ob) + sp.phase / (Math.PI * 2)) % 1.0);
      const swirl = sp.angle + life * 3.8 + tSec * 1.4;
      const rad = cfg.sparksSpread * sp.radiusScale * (0.35 + life * 0.85);
      sp.mesh.position.set(
        Math.cos(swirl) * rad,
        0.18 + life * cfg.sparksY * 1.45,
        Math.sin(swirl) * rad
      );
      sp.mesh.rotation.y = tSec * 3.2 + sp.phase;
      sp.mesh.rotation.z = Math.sin(tSec * 2.5 + sp.phase) * 0.35;
      const sScale = Math.sin(life * Math.PI) * (0.85 + 0.45 * fuelRatio + 0.3 * ob);
      sp.mesh.scale.set(sScale, sScale * 1.65, sScale);
      sp.mat.opacity = Math.max(0, Math.sin(life * Math.PI) * 0.95);
      if (ob > 0.05) {
        sp.mat.color.setHex(i % 2 === 0 ? 0xdcf4ff : 0xfff6b8);
      } else {
        sp.mat.color.setHex(i % 2 === 0 ? PALETTE.fireCore : PALETTE.fireMid);
      }
    }

    const lightSway = Math.sin(tSec * 13.7) * 0.04;
    this.hearthLight.position.set(
      WORLD.hearthPos.x + lightSway,
      1.25 + Math.cos(tSec * 19.1) * 0.04,
      WORLD.hearthPos.z + Math.cos(tSec * 11.3) * 0.04
    );
    this.hearthLight.color.copy(this._hearthLightBaseCol).lerp(this._overburnLightCol, whiteHot * 0.9);
    this.hearthLight.intensity = (3.4 + fuelRatio * 3.4 + stage * 0.7) * (isWave ? 1.55 : 1.0) * pulse * (1 + 0.85 * flareNorm + doorSurge * 0.5) * (1 + 0.55 * ob) * this.redHotPulse;
    this.hearthLight.distance = Math.max(15, rTotal * 2.25);
    this.heatRadiusRing.scale.setScalar(rTotal);

    // 3. 불티, 은은한 연기, 해빙 경계선 수증기 파티클 (백열 연소 시 상승 속도 2배 + 청백색 스파크)
    this.emberAccumSec += clampedDt;
    const baseEmberInterval = Math.max(0.045, 0.11 - fuelRatio * 0.055);
    const emberInterval = isOverburn ? baseEmberInterval * 0.48 : baseEmberInterval;
    const emberRiseMult = isOverburn ? BALANCE.hearth.bellowsEmberSpeedMult : 1.0;
    if (this.emberAccumSec >= emberInterval) {
      this.emberAccumSec = 0;
      const hGy = getGroundElevation(WORLD.hearthPos.x, WORLD.hearthPos.z);
      const emberColor = isOverburn
        ? (Math.random() < 0.55 ? 0xdcf4ff : 0xfff6b8)
        : (stage >= 3 ? 0xcfd8e3 : (Math.random() < 0.3 ? PALETTE.goldenResin : PALETTE.fireMid));
      this.spawnParticle({
        x: WORLD.hearthPos.x + (Math.random() - 0.5) * 0.52,
        y: hGy + (stage >= 5 ? 4.5 * BOILER : stage >= 3 ? 2.6 : 0.45 + Math.random() * 0.35),
        z: WORLD.hearthPos.z + (Math.random() - 0.5) * 0.52,
        vx: (Math.random() - 0.5) * (isOverburn ? 0.95 : 0.65),
        vy: (1.4 + Math.random() * 1.5) * emberRiseMult,
        vz: (Math.random() - 0.5) * (isOverburn ? 0.95 : 0.65),
        gravity: 0.45 * emberRiseMult,
        scale: stage >= 3 ? 1.15 : (isOverburn ? 0.72 : 0.58),
        maxLife: isOverburn ? 0.78 : 0.95,
        color: emberColor,
      });
      // 열원 상단 연기 / Stage 5 증기 배출
      if (Math.random() < (stage >= 5 ? 0.72 : 0.48)) {
        this.spawnParticle({
          x: WORLD.hearthPos.x + (Math.random() - 0.5) * 0.4,
          y: hGy + (stage >= 5 ? 4.5 * BOILER : stage >= 3 ? 2.9 : 0.95),
          z: WORLD.hearthPos.z + (Math.random() - 0.5) * 0.4,
          vx: (Math.random() - 0.5) * (stage >= 5 ? 1.1 : 0.35),
          vy: (stage >= 5 ? 1.65 : 1.05) + Math.random() * 0.65,
          vz: (Math.random() - 0.5) * (stage >= 5 ? 1.1 : 0.35),
          gravity: 0.18,
          scale: (stage >= 5 ? 1.45 : 0.95) + fuelRatio * 0.35,
          maxLife: 1.25,
          color: stage >= 5 ? 0xf2f7fc : 0xc2ccd6,
        });
      }
    }

    this._updateHeatPoints(particleDt, heatRatio, isOverburn, rTotal);

    // 4. 월드 동적 엔티티 및 1인칭 카메라/뷰모델 동기화
    this._updateSplittingRounds(Math.max(0, worldDt));
    this._updateFlyingFibers(Math.max(0, worldDt));
    this._syncDynamicEntities();
    this.beaverView.update(Math.max(0, worldDt));
    this.syncCameraAndViewmodels(clampedDt);

    // 5. 폭염/폭발 충격파 링 & 부채꼴 화염 열풍 갱신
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
    if (this.heatConeAnim && this.heatConeAnim.active) {
      this.heatConeAnim.progress += clampedDt * 1.35;
      if (this.heatConeAnim.progress >= 1) {
        this.heatConeAnim.active = false;
        this.heatConeMesh.visible = false;
      } else {
        const pr = this.heatConeAnim.progress;
        this.heatConeMesh.scale.setScalar(0.6 + pr * this.heatConeAnim.maxRadius);
        this.heatConeMat.opacity = (1 - pr) * 0.52;
      }
    }

    // 6. InstancedMesh 파티클 갱신
    let anyParticleUpdated = false;
    for (let i = 0; i < this.particles.length; i++) {
      const pt = this.particles[i];
      if (!pt.active) continue;
      anyParticleUpdated = true;
      pt.life += particleDt;
      if (pt.life >= pt.maxLife) {
        pt.active = false;
        this._pDummy.scale.setScalar(0);
        this._pDummy.updateMatrix();
        this.particleInstanced.setMatrixAt(i, this._pDummy.matrix);
        continue;
      }
      pt.vy += pt.gravity * particleDt;
      pt.x += pt.vx * particleDt;
      pt.y += pt.vy * particleDt;
      pt.z += pt.vz * particleDt;

      const lifeRatio = 1 - pt.life / pt.maxLife;
      this._pDummy.position.set(pt.x, pt.y, pt.z);
      this._pDummy.rotation.set(pt.life * 6, pt.life * 4, 0);
      this._pDummy.scale.setScalar(pt.scale * lifeRatio);
      this._pDummy.updateMatrix();
      this.particleInstanced.setMatrixAt(i, this._pDummy.matrix);
      this.particleInstanced.setColorAt(i, pt.color);
    }
    if (anyParticleUpdated) {
      this.particleInstanced.instanceMatrix.needsUpdate = true;
      if (this.particleInstanced.instanceColor) {
        this.particleInstanced.instanceColor.needsUpdate = true;
      }
    }

    // 7. 열원 상단 3D 월드 연동 플로팅 텍스트 투영 업데이트
    if (this.worldFloaters.length > 0) {
      this.camera.updateMatrixWorld();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      for (let i = this.worldFloaters.length - 1; i >= 0; i--) {
        const f = this.worldFloaters[i];
        f.life += clampedDt;
        if (f.life >= f.maxLife) {
          f.el.remove();
          this.worldFloaters.splice(i, 1);
          continue;
        }
        f.y += clampedDt * 0.85;
        this._projVec.set(f.x, f.y, f.z).project(this.camera);
        if (this._projVec.z > 1) {
          f.el.style.display = 'none';
          continue;
        }
        const sx = (this._projVec.x * 0.5 + 0.5) * vw;
        const sy = (-this._projVec.y * 0.5 + 0.5) * vh;
        const alpha = 1 - Math.pow(f.life / f.maxLife, 1.8);
        f.el.style.display = 'block';
        f.el.style.opacity = alpha.toFixed(3);
        f.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
      }
    }

    this.renderer.render(this.scene, this.camera);
  }

  getDiagnostics() {
    let activeParticles = 0;
    for (let i = 0; i < this.particles.length; i++) {
      if (this.particles[i].active) activeParticles++;
    }
    const info = this.renderer.info;
    const ents = this.game.state.entities;
    return {
      fps: Math.round(this._fpsSamples),
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      activeParticles,
      trauma: Number(this.cameraTrauma.toFixed(3)),
      shakeStrength: this.shakeStrength,
      fov: Number(this.camera.fov.toFixed(1)),
      axeGlbLoaded: { ...this.axeGlbLoaded },
      entities: {
        trees: ents.trees.length,
        trunks: ents.trunks.length,
        rounds: ents.rounds.length,
        woodPieces: ents.woodPieces.length,
        props: ents.props.length,
      },
    };
  }

  onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }
}
