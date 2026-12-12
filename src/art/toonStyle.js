/**
 * SNOWBOUND HEARTH — Phase 4 Style 3 Art Pipeline: Toon Shading & Comic Ink Outlines
 *
 * - 공유 4단계 셀 셰이딩 DataTexture(NearestFilter) 기반 MeshToonMaterial 팩토리
 * - 공유 검정 BackSide 머티리얼을 사용한 Inverted Hull 굵은 잉크 외곽선 (지오메트리 공유로 메모리 0 추가)
 */

const _cache = new WeakMap();

function getCache(THREE) {
  let c = _cache.get(THREE);
  if (c) return c;

  // 4단계 툰 셀 셰이딩 그라데이션 맵 (날카로운 코믹 명암 계단)
  const bands = new Uint8Array([
    86, 86, 98, 255,
    148, 152, 166, 255,
    218, 222, 232, 255,
    255, 255, 255, 255,
  ]);
  const gradientMap = new THREE.DataTexture(bands, 4, 1, THREE.RGBAFormat);
  gradientMap.minFilter = THREE.NearestFilter;
  gradientMap.magFilter = THREE.NearestFilter;
  gradientMap.generateMipmaps = false;
  gradientMap.needsUpdate = true;

  // 공유 Inverted Hull 잉크 검정 외곽선 머티리얼
  const inkOutlineMat = new THREE.MeshBasicMaterial({
    color: 0x10131a,
    side: THREE.BackSide,
  });
  inkOutlineMat.userData.shared = true;

  c = { gradientMap, inkOutlineMat };
  _cache.set(THREE, c);
  return c;
}

export function getToonGradientMap(THREE) {
  return getCache(THREE).gradientMap;
}

export function getInkOutlineMaterial(THREE) {
  return getCache(THREE).inkOutlineMat;
}

/** Style 3 툰 셰이딩 머티리얼 생성 */
export function createToonMaterial(THREE, color, opts = {}) {
  const matOpts = {
    color,
    gradientMap: getToonGradientMap(THREE),
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    transparent: Boolean(opts.transparent),
    opacity: opts.opacity ?? 1.0,
    side: opts.side ?? THREE.FrontSide,
    depthWrite: opts.depthWrite ?? !opts.transparent,
  };
  if (opts.map) matOpts.map = opts.map;
  if (opts.emissiveMap) matOpts.emissiveMap = opts.emissiveMap;
  if (opts.bumpMap) {
    matOpts.bumpMap = opts.bumpMap;
    matOpts.bumpScale = opts.bumpScale ?? 0.04;
  }
  if (opts.vertexColors) matOpts.vertexColors = true;
  return new THREE.MeshToonMaterial(matOpts);
}

/**
 * 단일 메쉬에 Inverted Hull 검정 외곽선 자식 추가.
 * 원본 BufferGeometry를 공유하므로 GPU 버퍼 복제가 발생하지 않는다.
 */
export function addInkOutline(THREE, mesh, thickness = 1.055) {
  if (!mesh || !mesh.isMesh || !mesh.geometry) return null;
  if (mesh.userData.noOutline || mesh.userData.isOutline) return null;
  const outline = new THREE.Mesh(mesh.geometry, getInkOutlineMaterial(THREE));
  outline.scale.setScalar(thickness);
  outline.castShadow = false;
  outline.receiveShadow = false;
  outline.userData.isOutline = true;
  mesh.add(outline);
  return outline;
}

/** 그룹 내부의 불투명 주요 솔리드 메쉬들에 일괄적으로 굵은 잉크 외곽선 부착 */
export function applyInkOutlines(THREE, root, thickness = 1.055) {
  const targets = [];
  root.traverse((obj) => {
    if (!obj.isMesh || obj.userData.isOutline || obj.userData.noOutline) return;
    if (obj.material?.transparent && (obj.material.opacity ?? 1) < 0.92) return;
    if ((obj.material?.emissiveIntensity ?? 0) >= 1.4) return;
    if (obj.geometry?.type === 'RingGeometry' || obj.geometry?.type === 'CircleGeometry') return;
    targets.push(obj);
  });
  for (const m of targets) {
    addInkOutline(THREE, m, thickness);
  }
  return root;
}
