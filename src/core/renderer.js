/**
 * SNOWBOUND HEARTH — Hand-Painted Warm Steampunk Renderer, IBL, Bloom Post-Processing, Sky Dome & 3-Point Lighting
 *
 * - ACESFilmicToneMapping (exposure 1.12) + PCFSoftShadowMap
 * - RoomEnvironment + PMREMGenerator IBL 환경맵 (environmentIntensity 0.65) -> 주철·황동·구리 금속 반사
 * - EffectComposer (HalfFloat HDR + 4× MSAA) + RenderPass + UnrealBloomPass(threshold 0.85, strength 0.55, radius 0.45) + OutputPass
 * - 3점 라이팅(따뜻한 오후 주광 #FFF1D6 + 청백 반구광 #B8D8F8/#6F7F94 + 차가운 림 필) + GLSL 알프스 스카이돔 셰이더
 */

import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { BALANCE } from '../data/balance.js?v=55';
import { PALETTE, PLAYER } from '../config.js?v=55';

/** 커스텀 GLSL 겨울 오후 스카이돔 (지평선 #D8E6F2 -> 중천 #8CB4DC -> 천정 #4A78A8 + 은은한 구름 노이즈 + 태양 헤일로) */
function createSkyDomeShaderMesh(THREE, sunDirNormalized) {
  const skyUniforms = {
    uHorizon: { value: new THREE.Color(PALETTE.skyHorizon) },
    uMid: { value: new THREE.Color(PALETTE.skyMid) },
    uZenith: { value: new THREE.Color(PALETTE.skyZenith) },
    uSunDir: { value: sunDirNormalized.clone() },
    uSunColor: { value: new THREE.Color(0xfff1d6) },
    uTime: { value: 0 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uHorizon;
      uniform vec3 uMid;
      uniform vec3 uZenith;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uTime;
      varying vec3 vWorldDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise2(p);
          p = p * 2.03 + vec2(17.1, 31.7);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);

        // 지평선(#D8E6F2) -> 중천(#8CB4DC) -> 천정(#4A78A8)
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.36, h));
        col = mix(col, uZenith, smoothstep(0.30, 0.92, h));

        // 은은한 회화적 겨울 구름 노이즈 (Bloom 임계값 0.85 이하 유지)
        if (dir.y > 0.02) {
          vec2 cloudUv = dir.xz / (dir.y + 0.24) * 1.15 + vec2(uTime * 0.006, -uTime * 0.0035);
          float c1 = fbm(cloudUv);
          float c2 = fbm(cloudUv * 2.1 + vec2(4.2, 1.9));
          float cloudMask = smoothstep(0.50, 0.78, c1 * 0.72 + c2 * 0.28) * smoothstep(0.02, 0.22, dir.y) * (1.0 - smoothstep(0.65, 0.98, dir.y));
          vec3 cloudCol = mix(vec3(0.76, 0.82, 0.89), vec3(0.84, 0.83, 0.81), smoothstep(-0.2, 0.7, dot(dir, uSunDir)));
          col = mix(col, cloudCol, cloudMask * 0.55);
        }

        // 따뜻한 겨울 오후 태양 헤일로 (부드러운 대기 산란)
        float sunDot = max(0.0, dot(dir, normalize(uSunDir)));
        col += uSunColor * pow(sunDot, 10.0) * 0.18;
        col += uSunColor * pow(sunDot, 160.0) * 0.45;

        // 하늘 전체 밝기를 Bloom 임계값(0.85) 이하로 제어해 흰 구름 번짐 원천 차단
        gl_FragColor = vec4(col * 0.68, 1.0);
      }
    `,
  });

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(BALANCE.world.viewRadiusM + 18, 28, 18),
    mat
  );
  dome.frustumCulled = false;
  return { dome, uniforms: skyUniforms };
}

/**
 * 스타일 1(손그림 스팀펑크) 렌더러 + IBL + Bloom Composer + 3점 라이팅 + 스카이돔 일괄 생성
 */
export function createSteampunkRenderer(THREE, canvas) {
  const w = window.innerWidth;
  const h = window.innerHeight;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(w, h);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(PALETTE.fogColor, PALETTE.fogDensity);

  // RoomEnvironment + PMREMGenerator로 금속(주철·황동·구리) IBL 환경맵 생성
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.65;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(
    PLAYER.fov,
    w / h,
    0.06,
    BALANCE.world.viewRadiusM + 36
  );
  camera.rotation.order = 'YXZ';
  scene.add(camera);

  // 3점 라이팅: 따뜻한 겨울 오후 주광(#FFF1D6) + 청백 반구광(#B8D8F8/#6F7F94) + 차가운 림 필
  const hemi = new THREE.HemisphereLight(PALETTE.hemiSky, PALETTE.hemiGround, 0.85);
  scene.add(hemi);

  const sunOffset = new THREE.Vector3(38, 26, 28);
  const sunDir = sunOffset.clone().normalize();
  const sun = new THREE.DirectionalLight(PALETTE.sunColor, 2.1);
  sun.position.copy(sunOffset);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1536, 1536);
  sun.shadow.camera.near = 6;
  sun.shadow.camera.far = 140;
  sun.shadow.camera.left = -42;
  sun.shadow.camera.right = 42;
  sun.shadow.camera.top = 42;
  sun.shadow.camera.bottom = -42;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.035;
  scene.add(sun);
  scene.add(sun.target);

  // 3점 라이팅 차가운 후방 림라이트 (실루엣 입체감 강화)
  const rimLight = new THREE.DirectionalLight(0xa4ccf2, 0.42);
  rimLight.position.set(-32, 18, -26);
  scene.add(rimLight);

  // 커스텀 GLSL 스카이돔
  const { dome: skyDome, uniforms: skyUniforms } = createSkyDomeShaderMesh(THREE, sunDir);
  scene.add(skyDome);

  // EffectComposer (HalfFloat HDR + MSAA) + RenderPass + UnrealBloomPass + OutputPass
  const dpr = renderer.getPixelRatio();
  const renderTarget = new THREE.WebGLRenderTarget(
    Math.max(1, Math.floor(w * dpr)),
    Math.max(1, Math.floor(h * dpr)),
    {
      type: THREE.HalfFloatType,
      samples: 4,
    }
  );
  const composer = new EffectComposer(renderer, renderTarget);
  const renderPass = new RenderPass(scene, camera);
  // 하프 해상도 Bloom 패스 -> 50FPS+ 확보하면서 부드러운 필름형 발광 구현
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5))),
    0.55, // strength
    0.45, // radius
    0.85  // threshold
  );
  const outputPass = new OutputPass();

  composer.addPass(renderPass);
  composer.addPass(bloomPass);
  composer.addPass(outputPass);

  function resize(width, height) {
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
    composer.setSize(width, height);
    bloomPass.setSize(Math.max(1, Math.floor(width * 0.5)), Math.max(1, Math.floor(height * 0.5)));
  }

  function updateSkyAndSun(playerX, playerZ, elapsedSec) {
    skyDome.position.set(playerX, 0, playerZ);
    skyUniforms.uTime.value = elapsedSec;
    sun.position.set(playerX + sunOffset.x, sunOffset.y, playerZ + sunOffset.z);
    sun.target.position.set(playerX, 0, playerZ);
    sun.target.updateMatrixWorld();
  }

  function render() {
    composer.render();
  }

  return {
    renderer,
    scene,
    camera,
    sun,
    hemi,
    rimLight,
    skyDome,
    composer,
    bloomPass,
    envTex,
    resize,
    updateSkyAndSun,
    render,
  };
}
