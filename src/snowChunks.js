/**
 * SNOWBOUND HEARTH — 10,000,000 m² 희소 청크 설원 스트리밍 + 4단계 해빙 지면 셰이더
 *
 * - 보존된 Sparse Chunk 엔진(0~80m NEAR 1m, 80~200m MID 4m, 치마 skirt, dirtyChunks 점진 리빌드) 100% 유지
 * - 각 정점에 해빙 진행도 aMelt (0.0=완전 눈 ~ 1.0=완전 해빙) 속성 전달 + 0.12~0.18m 음각 해빙 단차
 * - MeshStandardMaterial.onBeforeCompile 기반 4단계 자연스러운 재질 전환:
 *   1) 0.00~0.25 깊은 설원: 절차적 눈 요철 노멀 + 시야각 스파클 하이라이트 + 청량한 푸른 그림자(#E8F2FA)
 *   2) 0.25~0.50 녹는 가장자리 림: 파인 음영 AO + 젖은 얼음/슬러시 경계(#A7BACB, roughness 0.25)
 *   3) 0.50~0.80 축축한 흙 & 자갈: 촉촉한 알프스 갈색 흙 + 마른 풀 + 자갈 노이즈
 *   4) 0.80~1.00 해동된 대지: 따뜻한 갈색 흙 + 자연스럽게 블렌딩되는 초록 이끼 패치
 *   전환 구간과 흙 색은 BALANCE.thawShader (v72)
 */

import * as THREE from 'three';
import { BALANCE, getInitialSnowDepthAt, getTerrainSurfaceOffset, getThawBlendBand } from './data/balance.js?v=78';
import { getGroundElevation } from './config.js?v=78';
import { loadTiledTexture } from './art/textureLibrary.js?v=78';

const glsl = (v) => Number(v).toFixed(4);
const glslVec3 = (c) => `vec3(${c.map(glsl).join(', ')})`;
/** 단계 전환 가중치: smoothstep(from, to, mOrg) */
const glslBand = (stage) => {
  const { from, to } = getThawBlendBand(stage);
  return `smoothstep(${glsl(from)}, ${glsl(to)}, mOrg)`;
};

const NEAR = 0;
const MID = 1;

/**
 * 4단계 해빙 설원 지면 커스텀 PBR 머티리얼 생성 (MeshStandardMaterial + onBeforeCompile)
 * - Bloom 임계값(0.85) 이하의 물리적 눈 알베도로 눈부심 방지
 * - PCFSoftShadowMap, RoomEnvironment IBL, 동적 용암 PointLight, FogExp2 전부 자동 연동
 */
export function createSteampunkSnowMaterial(threeLib = THREE) {
  const mat = new threeLib.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.78,
    metalness: 0.02,
  });

  // v69: 열기 구체 궤적 그을음 맵 (SnowballView가 실제 텍스처로 교체). 기본값은 '그을음 없음'
  const blank = new threeLib.DataTexture(new Uint8Array(4), 1, 1);
  blank.needsUpdate = true;
  mat.userData.scorch = {
    uScorchMap: { value: blank },
    uScorchWindow: { value: new threeLib.Vector3(0, 0, 1) },
    uSizzleTime: { value: 0 },
  };

  // v77: 노출된 흙 그림. 다 읽기 전에는 1x1 텍스처와 섞는 비율 0으로 원래 흙 색만 보인다
  mat.userData.soil = { uSoilMap: { value: blank }, uSoilMix: { value: 0 } };
  loadTiledTexture(threeLib, 'thawed_soil', (tex) => {
    mat.userData.soil.uSoilMap.value = tex;
    mat.userData.soil.uSoilMix.value = 1;
  });

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, mat.userData.scorch, mat.userData.soil);
    shader.uniforms.uSunDir = { value: new threeLib.Vector3(24, 25, 20).normalize() };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        attribute float aMelt;
        varying float vMelt;
        varying vec3 vTerrainWorldPos;
        varying vec3 vTerrainWorldNorm;
        `
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        vMelt = aMelt;
        vec4 tWp = modelMatrix * vec4(transformed, 1.0);
        vTerrainWorldPos = tWp.xyz;
        vTerrainWorldNorm = normalize(mat3(modelMatrix) * objectNormal);
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform vec3 uSunDir;
        uniform sampler2D uScorchMap;
        uniform sampler2D uSoilMap;
        uniform float uSoilMix;
        uniform vec3 uScorchWindow;
        uniform float uSizzleTime;
        varying float vMelt;
        varying vec3 vTerrainWorldPos;
        varying vec3 vTerrainWorldNorm;

        float stHash21(vec2 p) {
          p = fract(p * vec2(234.34, 435.345));
          p += dot(p, p + 34.23);
          return fract(p.x * p.y);
        }

        float stNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(stHash21(i), stHash21(i + vec2(1.0, 0.0)), u.x),
            mix(stHash21(i + vec2(0.0, 1.0)), stHash21(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        float stFbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 3; i++) {
            v += a * stNoise(p);
            p = p * 2.07 + vec2(13.7, 29.3);
            a *= 0.5;
          }
          return v;
        }

        // 자갈/돌멩이 보로노이 셀 거리 (젖은 흙 단계에서 흩뿌려진 자갈 디테일 생성)
        vec2 stPebbleCell(vec2 p) {
          vec2 n = floor(p);
          vec2 f = fract(p);
          float md = 8.0;
          float id = 0.0;
          for (int j = -1; j <= 1; j++) {
            for (int i = -1; i <= 1; i++) {
              vec2 g = vec2(float(i), float(j));
              vec2 o = vec2(stHash21(n + g), stHash21(n + g + 19.7));
              vec2 r = g + o * 0.82 - f;
              float d = dot(r, r);
              if (d < md) {
                md = d;
                id = stHash21(n + g + 41.3);
              }
            }
          }
          return vec2(sqrt(md), id);
        }
        `
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        vec2 wp = vTerrainWorldPos.xz;
        float m = clamp(vMelt, 0.0, 1.0);

        // 다중 스케일 회화적 월드 노이즈 (청크 경계 이음매 0%)
        float nDrift = stFbm(wp * 0.14);
        float nFine = stNoise(wp * 1.45);
        float nMicro = stNoise(wp * 4.8 + vec2(3.1, -5.7));
        float nMoss = stFbm(wp * 0.22 + vec2(7.3, -4.1));
        vec2 peb = stPebbleCell(wp * 4.2 + vec2(nFine - 0.5, nMicro - 0.5) * 0.85);
        float pebbleMask = (1.0 - smoothstep(0.08, 0.22, peb.x + (nMicro - 0.5) * 0.08)) * step(0.56, peb.y);

        // 4단계 경계에도 미세한 회화적 노이즈를 섞어 직선/동심원 기계적 느낌 제거
        float mOrg = clamp(m + ((nFine - 0.5) * 0.6 + (nMicro - 0.5) * 0.4) * ${glsl(BALANCE.thawShader.edgeNoise)} * smoothstep(0.04, 0.2, m) * (1.0 - smoothstep(0.86, 0.99, m)), 0.0, 1.0);

        // 1) 깊은 설원 (0.00 ~ 0.25): HDR Bloom 임계값(1.15) 적용으로 화사한 겨울 오후 설원 + 청량한 블루 그림자 정상화
        vec3 snowLight = vec3(0.64, 0.70, 0.78);
        vec3 snowCool = vec3(0.36, 0.45, 0.58);
        float slopeShade = clamp(1.0 - vTerrainWorldNorm.y, 0.0, 1.0);
        vec3 colSnow = mix(snowLight, snowCool, clamp(nDrift * 0.45 + slopeShade * 1.45, 0.0, 1.0));

        // 시야각 기반 미세 눈 스파클 하이라이트 (2cm 미세 눈 결정 반짝임 — 사각 패치 없음)
        vec3 viewDirW = normalize(cameraPosition - vTerrainWorldPos);
        vec2 sparkGrid = floor(wp * 42.0);
        float sparkSeed = stHash21(sparkGrid);
        vec3 sparkRandN = normalize(vec3(
          stHash21(sparkGrid + 3.1) - 0.5,
          1.35,
          stHash21(sparkGrid + 11.7) - 0.5
        ));
        vec3 halfV = normalize(uSunDir + viewDirW);
        float glint = pow(max(0.0, dot(sparkRandN, halfV)), 72.0) * step(0.90, sparkSeed);
        float distFade = 1.0 - smoothstep(4.0, 15.0, length(cameraPosition - vTerrainWorldPos));
        float snowOnly = 1.0 - smoothstep(0.18, 0.34, mOrg);
        colSnow += vec3(0.22, 0.25, 0.30) * glint * distFade * snowOnly;

        // 2) 녹아내리는 가장자리 림 (0.25 ~ 0.50): c2b325c 젖은 눈 테두리 + 패인 음영 AO
        vec3 colSlush = mix(vec3(0.24, 0.33, 0.44), vec3(0.38, 0.47, 0.58), nFine);
        float rimBand = smoothstep(0.18, 0.38, mOrg) * (1.0 - smoothstep(0.42, 0.60, mOrg));
        float rimAO = 1.0 - ${glsl(BALANCE.thawShader.rimAO)} * rimBand;

        // 3) 축축한 흙 & 자갈 (0.50 ~ 0.80): 촉촉한 갈색 흙 + 불규칙한 미세 자갈 질감
        vec3 colWetSoil = mix(${glslVec3(BALANCE.thawShader.wetDark)}, ${glslVec3(BALANCE.thawShader.wetLight)}, nFine * 0.55 + nDrift * 0.30 + nMicro * 0.15);
        vec3 colPebble = mix(vec3(0.18, 0.17, 0.15), vec3(0.32, 0.30, 0.27), peb.y);
        float dryGrass = smoothstep(0.40, 0.72, nMoss * 0.7 + nFine * 0.3);
        colWetSoil = mix(colWetSoil, ${glslVec3(BALANCE.thawShader.dryGrass)} * (0.8 + nMicro * 0.4), dryGrass * ${glsl(BALANCE.thawShader.dryGrassMix)});
        colWetSoil = mix(colWetSoil, colPebble, pebbleMask * 0.58);

        // 4) 해동된 대지 (0.80 ~ 1.00): 생동감 있는 따뜻한 갈색 대지 + 초록 이끼 패치
        vec3 colWarmSoil = mix(${glslVec3(BALANCE.thawShader.warmDark)}, ${glslVec3(BALANCE.thawShader.warmLight)}, nFine * 0.50 + nDrift * 0.35 + nMicro * 0.15);
        float mossPatch = smoothstep(0.32, 0.68, nMoss * 0.72 + nFine * 0.28);
        colWarmSoil = mix(colWarmSoil, colPebble * 1.08, pebbleMask * 0.38 * (1.0 - mossPatch));
        vec3 colMoss = mix(vec3(0.11, 0.19, 0.065), vec3(0.22, 0.33, 0.115), nFine * 0.65 + nMicro * 0.35);
        vec3 colThawed = mix(colWarmSoil, colMoss, mossPatch * 0.82);

        // v77) 흙 그림: 크기와 방향이 다른 두 겹을 섞어 반복 무늬를 숨긴다
        vec2 soilUv = wp * ${glsl(BALANCE.thawShader.soilMap.tilesPerM)};
        vec3 soilA = texture2D(uSoilMap, soilUv).rgb;
        vec3 soilB = texture2D(uSoilMap, mat2(0.62, 0.48, -0.48, 0.62) * soilUv + vec2(0.37, 0.71)).rgb;
        vec3 soilTex = mix(soilA, soilB, smoothstep(0.38, 0.62, nMoss));
        vec3 soilCol = soilTex * ${glsl(BALANCE.thawShader.soilMap.gain)};
        colWetSoil = mix(colWetSoil, soilCol * 0.78, uSoilMix * ${glsl(BALANCE.thawShader.soilMap.wetMix)});
        colThawed = mix(colThawed, soilCol, uSoilMix * ${glsl(BALANCE.thawShader.soilMap.warmMix)});

        // 4단계 매끄러운 연속 블렌딩
        vec3 terrainCol = colSnow;
        terrainCol = mix(terrainCol, colSlush, ${glslBand('slush')});
        terrainCol = mix(terrainCol, colWetSoil, ${glslBand('wetSoil')});
        terrainCol = mix(terrainCol, colThawed, ${glslBand('thawed')});
        terrainCol *= rimAO;

        // v69) 열기 구체 궤적: 녹은 슬러시 띠 -> 젖은 진흙 -> 까맣게 그을린 바닥
        vec2 scorchOff = abs(wp - uScorchWindow.xy) / uScorchWindow.z;
        float scorchIn = 1.0 - smoothstep(0.40, 0.48, max(scorchOff.x, scorchOff.y));
        vec2 scorchTap = texture2D(uScorchMap, wp / uScorchWindow.z).rg * scorchIn;
        float scorchRaw = scorchTap.r;
        float trailHeat = scorchTap.g;
        // v70) 갓 지나간 자리: 아지랑이로 경계가 일렁이고, 슬러시 림에 거품이 일었다 터진다
        float boil = 0.5;
        float bubble = 0.0;
        if (trailHeat > 0.004) {
          float spin = uSizzleTime * 6.2831853 / ${glsl(BALANCE.scorchTrail.timeWrapSec)};
          vec2 spinA = 2.2 * vec2(cos(spin * 9.0), sin(spin * 9.0));
          vec2 spinB = 1.7 * vec2(sin(spin * 13.0), cos(spin * 13.0));
          vec2 shimmer = vec2(stNoise(wp * 6.5 + spinA), stNoise(wp * 6.5 + 17.3 + spinB)) - 0.5;
          scorchRaw = texture2D(uScorchMap, (wp + shimmer * ${glsl(BALANCE.scorchTrail.rimWobbleM * 2)} * trailHeat) / uScorchWindow.z).r * scorchIn;
          boil = stNoise(wp * 15.0 + spinB * 2.0 - spinA);
          vec2 bubP = wp * ${glsl(BALANCE.scorchTrail.bubblesPerM)};
          vec2 bubI = floor(bubP);
          float bubH = stHash21(bubI + 2.7);
          vec2 bubC = 0.32 + 0.36 * vec2(stHash21(bubI + 5.1), stHash21(bubI + 8.9));
          float bubLife = fract(uSizzleTime * floor(54.0 + bubH * 66.0) / ${glsl(BALANCE.scorchTrail.timeWrapSec)} + bubH * 7.0);
          float bubR = mix(0.05, 0.30, bubLife);
          bubble = (1.0 - smoothstep(bubR * 0.7, bubR, length(fract(bubP) - bubC))) * (1.0 - smoothstep(0.84, 0.92, bubLife)) * step(0.3, bubH);
        }
        float rimOnly = 1.0 - smoothstep(0.45, 0.85, scorchRaw);
        float scorchEdge = scorchRaw + ((nMicro - 0.5) * 0.30 + (nFine - 0.5) * 0.16) * smoothstep(0.02, 0.25, scorchRaw) * (1.0 - smoothstep(0.80, 1.0, scorchRaw));
        // 처음엔 덜 녹은 슬러시로 시작해, 식는 동안 녹은 경계가 바깥으로 번져 나간다
        scorchEdge += trailHeat * rimOnly * ((boil - 0.5) * 0.22 - ${glsl(BALANCE.scorchTrail.rimCrawl)}) * smoothstep(0.02, 0.2, scorchRaw);
        float hotRim = trailHeat * smoothstep(0.015, 0.10, scorchRaw) * (1.0 - smoothstep(0.46, 0.74, scorchEdge));
        float trailSlush = smoothstep(0.10, 0.26, scorchEdge);
        float trailMud = smoothstep(0.34, 0.52, scorchEdge);
        float trailChar = smoothstep(0.60, 0.84, scorchEdge);
        float charGrain = stNoise(wp * 11.0 + vec2(5.2, 1.7));
        vec3 colTrailSlush = mix(vec3(0.16, 0.21, 0.27), vec3(0.29, 0.36, 0.44), nMicro);
        // v72) 맨땅 위의 궤적은 뜨거운 동안만 슬러시가 끓고, 식으면 젖은 흙으로 스며든다
        float slushKeep = mix(1.0, clamp(max(trailHeat * 1.6, ${glsl(BALANCE.thawShader.coldRimKeep)}), 0.0, 1.0), ${glslBand('wetSoil')});
        colTrailSlush = mix(colWetSoil * 0.82, colTrailSlush, slushKeep);
        vec3 colTrailMud = mix(${glslVec3(BALANCE.thawShader.mudDark)}, ${glslVec3(BALANCE.thawShader.mudLight)}, nMicro * 0.6 + nFine * 0.4);
        vec3 colTrailChar = mix(${glslVec3(BALANCE.thawShader.charDark)}, ${glslVec3(BALANCE.thawShader.charLight)}, charGrain * 0.7 + nFine * 0.3);
        terrainCol = mix(terrainCol, colTrailSlush, trailSlush * 0.9);
        terrainCol = mix(terrainCol, colTrailMud, trailMud);
        terrainCol = mix(terrainCol, colTrailChar, trailChar * 0.92);
        terrainCol = mix(terrainCol, colTrailSlush * 0.9, hotRim * 0.55);
        terrainCol += vec3(0.24, 0.28, 0.33) * hotRim * (bubble * 0.75 + pow(boil, 4.0) * 1.5);
        terrainCol += vec3(0.15, 0.042, 0.008) * trailHeat * trailMud * (1.0 - trailChar * 0.92) * boil;
        // v78) 이미 풀이 돋은 땅은 흙으로 돌아가지 않고, 공이 지나간 동안만 은은히 달아오른다
        terrainCol += vec3(0.16, 0.052, 0.012) * trailHeat * (1.0 - trailMud) * (0.45 + 0.55 * boil);

        diffuseColor.rgb = terrainCol;
        `
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
        #include <roughnessmap_fragment>
        // 단계별 물리 거칠기 전환: 눈(0.84) -> 젖은 슬러시(0.46, 화로 반사 눈부심 방지) -> 축축한 흙(0.52) -> 해동된 이끼/흙(0.78)
        float rSnow = 0.84;
        float rSlush = 0.46;
        float rWet = 0.52;
        float rThaw = mix(0.74, 0.86, mossPatch);
        float dynRough = rSnow;
        dynRough = mix(dynRough, rSlush, ${glslBand('slush')});
        dynRough = mix(dynRough, rWet, ${glslBand('wetSoil')});
        dynRough = mix(dynRough, rThaw, ${glslBand('thawed')});
        // 궤적: 슬러시와 고인 물은 번들거리고, 마른 숯은 거칠다
        float puddle = smoothstep(0.62, 0.78, nFine * 0.6 + nDrift * 0.4);
        dynRough = mix(dynRough, mix(rWet, 0.26, slushKeep), trailSlush);
        dynRough = mix(dynRough, 0.50, trailMud);
        dynRough = mix(dynRough, mix(0.94, 0.34, puddle), trailChar);
        dynRough = mix(dynRough, ${glsl(BALANCE.scorchTrail.rimRoughness)}, clamp(hotRim * 1.4, 0.0, 1.0));
        roughnessFactor = clamp(dynRough, ${glsl(BALANCE.scorchTrail.rimRoughness)}, 0.95);
        `
      )
      .replace(
        '#include <lights_physical_fragment>',
        /* glsl */ `
        #include <lights_physical_fragment>
        // 마른 숯은 빛을 되비추지 않는다 (물 고인 곳만 반사 유지)
        material.specularColor *= 1.0 - 0.8 * trailChar * (1.0 - puddle);
        `
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `
        #include <normal_fragment_maps>
        // 절차적 미세 요철(눈 언덕 리플 / 회화적 흙·이끼 질감)을 프래그먼트 노멀에 부드럽게 주입
        float soilRelief = stFbm(wp * 1.35) * 0.62 + nMicro * 0.28 + pebbleMask * 0.14 * (1.0 - mossPatch)
          + dot(soilTex, vec3(0.3333)) * uSoilMix * ${glsl(BALANCE.thawShader.soilMap.relief)};
        float hBump = mix(
          stFbm(wp * 0.42) * 0.55 + nFine * 0.18,
          soilRelief,
          ${glslBand('relief')}
        );
        // 궤적은 가운데가 파이고 안쪽은 거친 숯 요철이 드러난다
        hBump += (charGrain * 0.07 + nMicro * 0.08) * trailMud * (1.0 - puddle) - smoothstep(0.08, 0.75, scorchEdge) * 0.85;
        hBump += hotRim * (bubble * 0.10 + boil * 0.07);
        vec3 dPosX = dFdx(vViewPosition);
        vec3 dPosY = dFdy(vViewPosition);
        float dHx = dFdx(hBump);
        float dHy = dFdy(hBump);
        float bumpAmt = mix(0.20, 0.28, smoothstep(0.40, 0.70, mOrg)) * (1.0 - smoothstep(28.0, 88.0, length(vViewPosition)));
        vec3 surfGrad = cross(normal, dPosY) * dHx + cross(dPosX, normal) * dHy;
        float det = dot(dPosX, cross(normal, dPosY));
        if (abs(det) > 1e-6) {
          normal = normalize(normal - sign(det) * surfGrad * (bumpAmt / max(abs(det), 1e-4)));
        }
        `
      );
  };

  return mat;
}

/** 고정 크기 격자 + 네 변 치마 인덱스 + aMelt 정점 속성 */
function createChunkGeometry(segs, size) {
  const side = segs + 1;
  const gridCount = side * side;
  const count = gridCount + side * 4;
  const pos = new Float32Array(count * 3);
  const step = size / segs;
  for (let j = 0; j < side; j++) {
    for (let i = 0; i < side; i++) {
      const v = (j * side + i) * 3;
      pos[v] = i * step;
      pos[v + 2] = j * step;
    }
  }
  const edges = [
    (k) => k, (k) => segs * side + k, (k) => k * side, (k) => k * side + segs,
  ];
  edges.forEach((at, e) => {
    for (let k = 0; k < side; k++) {
      const src = at(k);
      const dst = gridCount + e * side + k;
      pos[dst * 3] = pos[src * 3];
      pos[dst * 3 + 2] = pos[src * 3 + 2];
    }
  });

  const index = [];
  for (let j = 0; j < segs; j++) {
    for (let i = 0; i < segs; i++) {
      const a = j * side + i;
      const b = a + 1;
      const c = a + side;
      const d = c + 1;
      index.push(a, c, b, b, c, d);
    }
  }
  edges.forEach((at, e) => {
    for (let k = 0; k < segs; k++) {
      const t0 = at(k);
      const t1 = at(k + 1);
      const b0 = gridCount + e * side + k;
      const b1 = b0 + 1;
      index.push(t0, b0, t1, t1, b0, b1, t0, t1, b0, t1, b1, b0);
    }
  });

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geom.setAttribute('aMelt', new THREE.BufferAttribute(new Float32Array(count), 1));
  geom.setIndex(index);
  geom.boundingSphere = new THREE.Sphere();
  geom.userData = { segs, side, gridCount, edges };
  return geom;
}

export class SnowChunkStreamer {
  constructor(scene, field, material) {
    const w = BALANCE.world;
    this.scene = scene;
    this.field = field;
    this.material = material;
    this.chunkSize = w.chunkSizeM;
    this.segs = [w.nearLodSegments, w.midLodSegments];
    this.pools = [[], []];
    this.active = new Map();
    this.rebuildQueue = new Set();
    this.lastEval = { x: Infinity, z: Infinity };
    this.revision = -1;
    this.stats = { builds: 0, active: 0, pooled: 0 };

    const maxSide = Math.max(...this.segs) + 5;
    this._raw = new Float32Array(maxSide * maxSide);
    this._smooth = new Float32Array(maxSide * maxSide);
    this._height = new Float32Array(maxSide * maxSide);
    this._melt = new Float32Array(maxSide * maxSide);
  }

  _acquire(lod) {
    const pool = this.pools[lod];
    let mesh = pool.pop();
    if (!mesh) {
      mesh = new THREE.Mesh(createChunkGeometry(this.segs[lod], this.chunkSize), this.material);
      mesh.matrixAutoUpdate = false;
      mesh.castShadow = lod === NEAR;
      mesh.receiveShadow = true;
      mesh.userData.lod = lod;
      this.scene.add(mesh);
    }
    mesh.visible = true;
    return mesh;
  }

  _release(entry) {
    this.rebuildQueue.delete(entry.key);
    const pool = this.pools[entry.lod];
    if (pool.length >= BALANCE.world.maxPooledPerLod) {
      this.scene.remove(entry.mesh);
      entry.mesh.geometry.dispose();
      return;
    }
    entry.mesh.visible = false;
    pool.push(entry.mesh);
  }

  _evaluate(vx, vz) {
    const { chunkSize, active, rebuildQueue } = this;
    const w = BALANCE.world;
    const nearR = w.nearLodRadiusM;
    const viewR = w.viewRadiusM;
    const span = Math.ceil((viewR + chunkSize) / chunkSize);
    const vcx = Math.floor(vx / chunkSize);
    const vcz = Math.floor(vz / chunkSize);
    const halfWorld = this.field.worldSize / 2;
    const minC = Math.floor(-halfWorld / chunkSize);
    const maxC = Math.floor((halfWorld - 0.001) / chunkSize);
    const wanted = new Map();

    for (let dz = -span; dz <= span; dz++) {
      const cz = vcz + dz;
      if (cz < minC || cz > maxC) continue;
      for (let dx = -span; dx <= span; dx++) {
        const cx = vcx + dx;
        if (cx < minC || cx > maxC) continue;
        const dist = Math.hypot((cx + 0.5) * chunkSize - vx, (cz + 0.5) * chunkSize - vz);
        if (dist > viewR + chunkSize * 0.72) continue;
        const lod = dist <= nearR ? NEAR : MID;
        wanted.set(this.field.key(cx, cz), { cx, cz, lod });
      }
    }

    for (const [key, entry] of active) {
      const want = wanted.get(key);
      if (!want || want.lod !== entry.lod) {
        this._release(entry);
        active.delete(key);
      }
    }
    for (const [key, spec] of wanted) {
      if (active.has(key)) continue;
      const mesh = this._acquire(spec.lod);
      mesh.position.set(spec.cx * chunkSize, 0, spec.cz * chunkSize);
      mesh.updateMatrix();
      const entry = { key, cx: spec.cx, cz: spec.cz, lod: spec.lod, mesh, builtAt: -Infinity };
      active.set(key, entry);
      rebuildQueue.add(key);
    }
  }

  update(vx, vz, budgetOverride) {
    const field = this.field;
    if (field.revision !== this.revision) {
      this.revision = field.revision;
      for (const key of this.active.keys()) this.rebuildQueue.add(key);
    }
    if (Math.hypot(vx - this.lastEval.x, vz - this.lastEval.z) > 2) {
      this.lastEval = { x: vx, z: vz };
      this._evaluate(vx, vz);
    }
    for (const key of field.dirtyChunks) {
      if (this.active.has(key)) this.rebuildQueue.add(key);
    }
    field.dirtyChunks.clear();

    let budget = budgetOverride ?? BALANCE.world.chunkRebuildsPerFrame;
    const now = performance.now();
    const minMs = budgetOverride === undefined ? BALANCE.world.chunkRebuildMinSec * 1000 : 0;
    for (const key of this.rebuildQueue) {
      if (budget <= 0) break;
      const entry = this.active.get(key);
      if (entry && now - entry.builtAt < minMs) continue;
      this.rebuildQueue.delete(key);
      if (!entry) continue;
      budget--;
      this._build(entry);
    }
    this.stats.active = this.active.size;
    this.stats.pooled = this.pools[NEAR].length + this.pools[MID].length;
  }

  markAllDirty() {
    this.revision = -1;
  }

  /**
   * 눈 깊이 -> 해빙 진행도(meltFactor: 0.0~1.0) 및 단일 원본 시각 적설 높이/음각 변위 (balance.js getTerrainSurfaceOffset)
   */
  _computeHeightAndMelt(dRaw, dSmooth, x, z) {
    const initD = getInitialSnowDepthAt(x, z);
    const { lift, meltFactor } = getTerrainSurfaceOffset(dSmooth, initD, dRaw);
    return { lift, meltFactor };
  }

  _build(entry) {
    const { field, chunkSize } = this;
    const geom = entry.mesh.geometry;
    const { segs, side, gridCount, edges } = geom.userData;
    const stepS = field.n / segs;
    const stepM = chunkSize / segs;
    const ix0 = entry.cx * field.n;
    const iz0 = entry.cz * field.n;
    const x0 = entry.cx * chunkSize;
    const z0 = entry.cz * chunkSize;
    const smoothOn = stepS === 1;
    const pad = smoothOn ? 2 : 1;
    const w = side + pad * 2;
    const raw = this._raw;
    const sm = this._smooth;
    const h = this._height;
    const mArr = this._melt;

    for (let j = 0; j < w; j++) {
      for (let i = 0; i < w; i++) {
        raw[j * w + i] = field.depthAt(ix0 + (i - pad) * stepS, iz0 + (j - pad) * stepS);
      }
    }
    const inner = smoothOn ? 1 : 0;
    for (let j = inner; j < w - inner; j++) {
      for (let i = inner; i < w - inner; i++) {
        const k = j * w + i;
        if (!smoothOn) {
          sm[k] = raw[k];
          continue;
        }
        sm[k] = raw[k] * 0.44
          + (raw[k - w] + raw[k + w] + raw[k - 1] + raw[k + 1]) * 0.1
          + (raw[k - w - 1] + raw[k - w + 1] + raw[k + w - 1] + raw[k + w + 1]) * 0.04;
      }
    }

    const pos = geom.attributes.position.array;
    const meltAttr = geom.attributes.aMelt.array;
    const nor = geom.attributes.normal.array;
    let minY = Infinity;
    let maxY = -Infinity;

    for (let j = inner; j < w - inner; j++) {
      for (let i = inner; i < w - inner; i++) {
        const k = j * w + i;
        const x = x0 + (i - pad) * stepM;
        const z = z0 + (j - pad) * stepM;
        const ground = getGroundElevation(x, z);
        const { lift, meltFactor } = this._computeHeightAndMelt(raw[k], sm[k], x, z);
        h[k] = ground + lift;
        mArr[k] = meltFactor;

        const gi = i - pad;
        const gj = j - pad;
        if (gi < 0 || gj < 0 || gi >= side || gj >= side) continue;
        const v = gj * side + gi;
        pos[v * 3 + 1] = h[k];
        meltAttr[v] = meltFactor;
        if (h[k] < minY) minY = h[k];
        if (h[k] > maxY) maxY = h[k];
      }
    }

    for (let gj = 0; gj < side; gj++) {
      for (let gi = 0; gi < side; gi++) {
        const k = (gj + pad) * w + (gi + pad);
        const nx = h[k - 1] - h[k + 1];
        const ny = 2 * stepM;
        const nz = h[k - w] - h[k + w];
        const len = Math.hypot(nx, ny, nz) || 1;
        const v = (gj * side + gi) * 3;
        nor[v] = nx / len;
        nor[v + 1] = ny / len;
        nor[v + 2] = nz / len;
      }
    }

    const skirt = BALANCE.world.skirtDepthM;
    edges.forEach((at, e) => {
      for (let k = 0; k < side; k++) {
        const sIdx = at(k);
        const dIdx = gridCount + e * side + k;
        const s = sIdx * 3;
        const d = dIdx * 3;
        pos[d + 1] = pos[s + 1] - skirt;
        meltAttr[dIdx] = meltAttr[sIdx];
        nor[d] = nor[s];
        nor[d + 1] = nor[s + 1];
        nor[d + 2] = nor[s + 2];
      }
    });

    geom.attributes.position.needsUpdate = true;
    geom.attributes.aMelt.needsUpdate = true;
    geom.attributes.normal.needsUpdate = true;
    const half = chunkSize * 0.5;
    const lowY = minY - skirt;
    geom.boundingSphere.center.set(half, (lowY + maxY) * 0.5, half);
    geom.boundingSphere.radius = Math.hypot(half, half, (maxY - lowY) * 0.5);
    entry.builtAt = performance.now();
    this.stats.builds++;
  }

  dispose() {
    for (const entry of this.active.values()) this._release(entry);
    this.active.clear();
    for (const pool of this.pools) {
      for (const mesh of pool) {
        this.scene.remove(mesh);
        mesh.geometry.dispose();
      }
      pool.length = 0;
    }
  }
}
