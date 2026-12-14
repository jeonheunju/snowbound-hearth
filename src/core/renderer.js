/**
 * SNOWBOUND HEARTH — Restored c2b325c Warm Dusk-Winter Renderer, Sky Dome, 3-Point Lighting, IBL & Controlled Bloom
 *
 * [c2b325c 초기 배경 복원 요소]
 * - ACESFilmicToneMapping + PCFSoftShadowMap (shadow.intensity 0.74, radius 3, bias -0.0006)
 * - 따뜻한 석양 살구빛 지평선(#dfcab4) -> 아늑한 겨울 슬레이트 하늘(#5f768f) 그라데이션(pow(y, 0.72)) 스카이돔 + 은은한 황혼 구름
 * - c2b325c 3점 황혼 라이팅: 청백/따뜻한 흙 반사 반구광(#b4cde4/#7a6a5e) + 따뜻한 햇빛 주광(#ffe4b5) + 황혼 보조 림라이트(#ffbe88)
 * - c2b325c 연무 안개(FogExp2 #b8c6d4)
 * - 금속(망치·장치) 입체감을 살리는 RoomEnvironment IBL + 발광 오브젝트(화로 불꽃·용암 눈덩이·망치 슬릿)만 은은히 빛나는 UnrealBloomPass
 */

import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { BALANCE } from '../data/balance.js?v=78';
import { PALETTE, PLAYER } from '../config.js?v=78';

/** c2b325c 원작 스카이돔 색감(#dfcab4 -> #5f768f, pow(yRatio, 0.72)) + 은은한 겨울 황혼 구름 */
function createRestoredSkyDome(THREE, sunDirNormalized) {
  const skyUniforms = {
    uHorizon: { value: new THREE.Color(PALETTE.skyHorizon) },
    uZenith: { value: new THREE.Color(PALETTE.skyZenith) },
    uSunDir: { value: sunDirNormalized.clone() },
    uSunColor: { value: new THREE.Color(PALETTE.sunColor) },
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
        // c2b325c 원본 수식: yRatio = clamp((y + 8/135) / (78/135), 0, 1), mix(horizon, zenith, pow(yRatio, 0.72))
        float yRatio = clamp((dir.y + 0.06) / 0.58, 0.0, 1.0);
        vec3 col = mix(uHorizon, uZenith, pow(yRatio, 0.72));

        // 부드러운 황혼 구름 결 (맑은 겨울 하늘 톤 복원 + Bloom 임계값 아래로 상한 클램프)
        if (dir.y > 0.02) {
          vec2 cloudUv = dir.xz / (dir.y + 0.28) * 1.05 + vec2(uTime * 0.005, -uTime * 0.003);
          float c1 = fbm(cloudUv);
          float c2 = fbm(cloudUv * 2.1 + vec2(4.2, 1.9));
          float cloudMask = smoothstep(0.54, 0.82, c1 * 0.72 + c2 * 0.28)
            * smoothstep(0.03, 0.20, dir.y)
            * (1.0 - smoothstep(0.62, 0.96, dir.y));
          vec3 cloudTint = mix(vec3(0.84, 0.87, 0.92), vec3(0.98, 0.90, 0.80), smoothstep(-0.1, 0.75, dot(dir, uSunDir)));
          col = mix(col, cloudTint, cloudMask * 0.36);
        }

        // 따뜻한 겨울 석양 산란광
        float sunDot = max(0.0, dot(dir, normalize(uSunDir)));
        col += uSunColor * pow(sunDot, 9.0) * 0.16;
        col += uSunColor * pow(sunDot, 120.0) * 0.28;

        // 살구빛 석양 지평선(#dfcab4)과 겨울 슬레이트 하늘(#5f768f) 대비를 살리되 Bloom 임계값은 절대 넘지 않게 상한 클램핑
        gl_FragColor = vec4(min(col * 0.96, vec3(1.08)), 1.0);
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
 * c2b325c 원작 분위기 복원 렌더러 + 3점 황혼 라이팅 + 스카이돔 + IBL + 제어된 Bloom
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
  renderer.toneMappingExposure = BALANCE.render.exposure;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(PALETTE.fogColor, PALETTE.fogDensity);

  // 금속 뷰모델·코스 장치가 어둡게 죽지 않도록 은은한 RoomEnvironment IBL 적용
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.50;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(
    PLAYER.fov,
    w / h,
    0.06,
    BALANCE.world.viewRadiusM + 36
  );
  camera.rotation.order = 'YXZ';
  scene.add(camera);

  // c2b325c 3점 황혼-겨울 라이팅 복원
  // 1) 반구광: 겨울 청백 하늘(#b4cde4) + 따뜻한 흙 반사광(#7a6a5e) -> 그림자가 차갑게 검어지지 않고 아늑함 유지
  const hemi = new THREE.HemisphereLight(PALETTE.hemiSky, PALETTE.hemiGround, 1.22);
  scene.add(hemi);

  // 2) 주광: 따뜻한 겨울 석양 햇빛(#ffe4b5), 부드러운 그림자(intensity 0.74, radius 3)
  const sunOffset = new THREE.Vector3(24, 25, 20);
  const sunDir = sunOffset.clone().normalize();
  const sun = new THREE.DirectionalLight(PALETTE.sunColor, 1.85);
  sun.position.copy(sunOffset);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 115;
  const d = 36;
  sun.shadow.camera.left = -d;
  sun.shadow.camera.right = d;
  sun.shadow.camera.top = d;
  sun.shadow.camera.bottom = -d;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.028;
  sun.shadow.intensity = 0.74;
  sun.shadow.radius = 3;
  scene.add(sun);
  scene.add(sun.target);

  // 3) 황혼 보조 림라이트 (#ffbe88, 0.52) -> 소나무·거점·보일러·망치 실루엣에 따뜻한 역광 윤곽 부여
  const rimLight = new THREE.DirectionalLight(PALETTE.rimColor, 0.52);
  rimLight.position.set(-18, 13, -20);
  scene.add(rimLight);

  // c2b325c 원작 색감 스카이돔 (#dfcab4 -> #5f768f)
  const { dome: skyDome, uniforms: skyUniforms } = createRestoredSkyDome(THREE, sunDir);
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
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5))),
    BALANCE.render.bloomStrength,  // HDR 발광체(용암 균열·화로 불꽃·망치 슬릿·분열 열선)만 발광
    BALANCE.render.bloomRadius,
    BALANCE.render.bloomThreshold  // 이 값 이상의 HDR 영역만 Bloom -> 설원·하늘 번짐 및 중첩 화이트아웃 완화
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
