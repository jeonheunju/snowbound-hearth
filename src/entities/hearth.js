/**
 * SNOWBOUND HEARTH — Restored c2b325c Central Hearth (GLB Stone Firepit + GLSL Stylized Roaring Flame + Warm Glow)
 *
 * [c2b325c 초기 중앙 화로 시각 복원 — 기능은 신규 '열기 눈덩이 소환 거점([E])'으로 유지]
 * - 원작 assets/models/hearth_stage2.glb 석조 화덕(로딩 전에는 원작 12개 화강암 원형 화덕 폴백 즉시 표시)
 * - 원작 붉게 달아오른 바닥 숯불 엠버 층(emberBedGroup)
 * - 원작 GLSL 스타일라이즈드 활활 타오르는 화염(4방위 교차 외부 화염 셸 + 2개 내부 백황 코어 + 10개 마름모 상승 불티)
 * - 따뜻한 주황 웜라이트(PointLight #ff6b1a) + 화로 열기 충전 영역 링(4.0m)
 */

import { BALANCE } from '../data/balance.js?v=61';
import { PALETTE, VERSION, WORLD, getGroundElevation } from '../config.js?v=61';

export function isNearHearth(x, z, range = BALANCE.hearth.summonRangeM) {
  return Math.hypot(x - WORLD.hearthPos.x, z - WORLD.hearthPos.z) <= range;
}

/** c2b325c 초기 중앙 화로 3D 뷰 (GLB 석조 화덕 + 원작 GLSL 활활 화염 + 숯불 엠버 + 웜라이트) */
export class HearthView {
  constructor(THREE, scene, GLTFLoader = null) {
    this.THREE = THREE;
    this.scene = scene;
    this.group = new THREE.Group();

    const hx = WORLD.hearthPos.x;
    const hz = WORLD.hearthPos.z;
    const gy = getGroundElevation(hx, hz);
    this.group.position.set(hx, gy + 0.02, hz);

    const matteMat = (color, opts = {}) =>
      new THREE.MeshStandardMaterial({
        color,
        roughness: opts.roughness ?? 0.9,
        metalness: opts.metalness ?? 0.06,
        flatShading: true,
        emissive: opts.emissive ?? 0x000000,
        emissiveIntensity: opts.emissiveIntensity ?? 0,
      });

    // 1) 원작 석조 화덕 호스트 (즉시 12개 화강암 링 + 탄 장작 폴백 표시 -> GLB 로드 완료 시 원작 메시로 자동 교체)
    this.hearthModelHost = new THREE.Group();
    const stoneMat = matteMat(PALETTE.graniteStone, { roughness: 0.91 });
    const charWoodMat = matteMat(0x2a1d17, { roughness: 0.95 });

    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 0), stoneMat);
      rock.position.set(Math.cos(ang) * 0.86, 0.21, Math.sin(ang) * 0.86);
      rock.scale.set(1.15, 0.85 + (i % 3) * 0.18, 1.05);
      rock.rotation.y = ang;
      rock.castShadow = true;
      rock.receiveShadow = true;
      this.hearthModelHost.add(rock);
    }
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.072, 0.62, 6), charWoodMat);
      stick.position.set(Math.cos(ang) * 0.36, 0.11, Math.sin(ang) * 0.36);
      stick.rotation.set(0, -ang, 1.36);
      stick.castShadow = true;
      this.hearthModelHost.add(stick);
    }
    this.group.add(this.hearthModelHost);

    // 2) c2b325c 붉게 달아오른 바닥 숯불 엠버 층
    this.emberMats = [];
    this.emberBedGroup = new THREE.Group();
    const emberSpecs = [
      [0.0, 0.11, 0.0, 0.24, 0xff4d12],
      [-0.20, 0.10, 0.14, 0.17, 0xff6b1a],
      [0.21, 0.10, -0.12, 0.18, 0xff4d12],
      [-0.12, 0.13, -0.19, 0.16, 0xffb703],
      [0.15, 0.11, 0.20, 0.15, 0xff6b1a],
    ];
    for (const [ex, ey, ez, er, ecol] of emberSpecs) {
      const mat = matteMat(0x2d140c, {
        emissive: ecol,
        emissiveIntensity: 1.9,
        roughness: 0.78,
      });
      const chunk = new THREE.Mesh(new THREE.DodecahedronGeometry(er, 0), mat);
      chunk.position.set(ex, ey, ez);
      chunk.scale.set(1.25, 0.55, 1.1);
      chunk.rotation.set(ex * 3, ez * 4, ex + ez);
      this.emberBedGroup.add(chunk);
      this.emberMats.push(mat);
    }
    this.group.add(this.emberBedGroup);

    // 3) c2b325c GLSL 스타일라이즈드 활활 타오르는 화염 + 마름모 상승 불티 시스템
    this._createStylizedFlameSystem(THREE);

    // 4) 원작 hearth_stage2.glb 비동기 로드 (브라우저에서 GLTFLoader 전달 시 적용)
    if (GLTFLoader) {
      this._loadRestoredHearthGlb(THREE, GLTFLoader);
    }

    // 5) 따뜻한 화로 열기 충전 영역 은은한 황금 바닥 링 (4.0m)
    const auraMat = new THREE.MeshBasicMaterial({
      color: 0xff9a3c,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.auraRing = new THREE.Mesh(
      new THREE.RingGeometry(BALANCE.hearth.warmRadiusM - 0.08, BALANCE.hearth.warmRadiusM, 48),
      auraMat
    );
    this.auraRing.rotation.x = -Math.PI * 0.5;
    this.auraRing.position.y = 0.04;
    this.group.add(this.auraRing);

    // 6) c2b325c 따뜻한 주황 화로 PointLight (#ff6b1a)
    this.light = new THREE.PointLight(PALETTE.hearthPointLight, 6.2, 22, 1.45);
    this.light.position.set(0, 1.35, 0);
    this.group.add(this.light);

    this.scene.add(this.group);
    this._emberAccum = 0;
  }

  _loadRestoredHearthGlb(THREE, GLTFLoader) {
    const loader = new GLTFLoader();
    loader.load(
      `./assets/models/hearth_stage2.glb?v=${VERSION}`,
      (gltf) => {
        const root = gltf.scene;
        const rawBox = new THREE.Box3().setFromObject(root);
        const rawSize = new THREE.Vector3();
        rawBox.getSize(rawSize);
        const factor = 2.25 / Math.max(0.01, Math.max(rawSize.x, rawSize.z));
        root.scale.setScalar(factor);
        root.updateMatrixWorld(true);

        const scaledBox = new THREE.Box3().setFromObject(root);
        const scaledCenter = new THREE.Vector3();
        scaledBox.getCenter(scaledCenter);
        root.position.set(-scaledCenter.x, -scaledBox.min.y, -scaledCenter.z);

        root.traverse((obj) => {
          if (!obj.isMesh) return;
          obj.castShadow = true;
          obj.receiveShadow = true;
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const mat of mats) {
            if (!mat) continue;
            mat.flatShading = true;
            mat.normalMap = null;
            mat.roughness = 0.86;
            mat.metalness = 0.06;
            mat.needsUpdate = true;
          }
        });

        while (this.hearthModelHost.children.length > 0) {
          this.hearthModelHost.remove(this.hearthModelHost.children[0]);
        }
        this.hearthModelHost.add(root);
      },
      undefined,
      () => {
        // 폴백 12석조 화덕 유지
      }
    );
  }

  _createStylizedFlameSystem(THREE) {
    this.flameGroup = new THREE.Group();
    this.flameGroup.position.set(0, 0.24, 0);
    this.flameGroup.scale.set(1.26, 1.32, 1.26);
    this.flameShaders = [];
    this.flameSparks = [];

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
        float stretch = 0.84 + 0.34 * uIntensity + 0.08 * sin(t * 2.8 + h * 2.0);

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
          vec3 banded = floor(col * 6.0 + 0.5) / 6.0;
          col = mix(col, banded, 0.34);
        }

        // HDR Bloom 임계값(1.15)에서도 중앙 화로 활활 화염이 따뜻한 후광을 띠도록 발광 부스트 보정
        float lumBoost = uIsCore > 0.5 ? (1.65 + 0.35 * uIntensity) : (1.22 + 0.28 * uIntensity);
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
          uSpeed: { value: 1.05 },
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

    // 4개 방위 교차 외부 화염 셸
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

    // 스타일라이즈드 마름모 상승 불티 10개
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

    this.group.add(this.flameGroup);
  }

  update(dt, elapsedSec, spawnParticle) {
    const pulse = 1 + 0.12 * Math.sin(elapsedSec * 9.4) + 0.06 * Math.cos(elapsedSec * 16.2);

    // 숯불 엠버 맥동
    for (let i = 0; i < this.emberMats.length; i++) {
      this.emberMats[i].emissiveIntensity = (1.7 + 0.3 * Math.sin(elapsedSec * 5.2 + i)) * pulse;
    }

    // GLSL 활활 화염 셰이더 업데이트
    for (let i = 0; i < this.flameShaders.length; i++) {
      const u = this.flameShaders[i].uniforms;
      u.uTime.value = elapsedSec;
      u.uIntensity.value = 0.96 + 0.14 * Math.sin(elapsedSec * 4.5 + i);
    }

    // 마름모 상승 불티 모션
    for (let i = 0; i < this.flameSparks.length; i++) {
      const sp = this.flameSparks[i];
      const life = ((elapsedSec * sp.speed * 1.05 + sp.phase / (Math.PI * 2)) % 1.0);
      const swirl = sp.angle + life * 3.8 + elapsedSec * 1.4;
      const rad = 0.44 * sp.radiusScale * (0.35 + life * 0.85);
      sp.mesh.position.set(
        Math.cos(swirl) * rad,
        0.18 + life * 0.95,
        Math.sin(swirl) * rad
      );
      sp.mesh.rotation.y = elapsedSec * 3.2 + sp.phase;
      sp.mesh.rotation.z = Math.sin(elapsedSec * 2.5 + sp.phase) * 0.35;
      const sScale = Math.sin(life * Math.PI) * 1.15;
      sp.mesh.scale.set(sScale, sScale * 1.65, sScale);
      sp.mat.opacity = Math.max(0, Math.sin(life * Math.PI) * 0.95);
    }

    // c2b325c 흔들리는 주황 웜라이트
    this.light.position.set(
      Math.sin(elapsedSec * 13.7) * 0.04,
      1.30 + Math.cos(elapsedSec * 19.1) * 0.04,
      Math.cos(elapsedSec * 11.3) * 0.04
    );
    this.light.intensity = 6.2 * pulse;

    // 불티 & 은은한 화로 연기 파티클
    if (spawnParticle) {
      this._emberAccum += dt;
      if (this._emberAccum >= 0.085) {
        this._emberAccum = 0;
        const ang = Math.random() * Math.PI * 2;
        const r = Math.random() * 0.42;
        spawnParticle({
          x: WORLD.hearthPos.x + Math.cos(ang) * r,
          y: this.group.position.y + 0.65,
          z: WORLD.hearthPos.z + Math.sin(ang) * r,
          vx: (Math.random() - 0.5) * 0.55,
          vy: 1.5 + Math.random() * 1.4,
          vz: (Math.random() - 0.5) * 0.55,
          gravity: 0.35,
          scale: 0.36 + Math.random() * 0.24,
          maxLife: 0.9,
          color: Math.random() < 0.45 ? PALETTE.fireCore : PALETTE.fireMid,
        });
        if (Math.random() < 0.42) {
          spawnParticle({
            x: WORLD.hearthPos.x + (Math.random() - 0.5) * 0.36,
            y: this.group.position.y + 1.15,
            z: WORLD.hearthPos.z + (Math.random() - 0.5) * 0.36,
            vx: (Math.random() - 0.5) * 0.35,
            vy: 1.05 + Math.random() * 0.55,
            vz: (Math.random() - 0.5) * 0.35,
            gravity: 0.16,
            scale: 0.95 + Math.random() * 0.45,
            maxLife: 1.25,
            color: 0xc2ccd6,
          });
        }
      }
    }
  }
}
