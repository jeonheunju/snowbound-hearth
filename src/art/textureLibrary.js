/**
 * SNOWBOUND HEARTH — 그림 파일 텍스처 로더 (assets/textures, assets/decals)
 *
 * - 파일은 한 번만 읽고 캐시한다. 같은 그림은 반복 수가 달라도 GPU에 한 번만 올라간다.
 * - 다 읽기 전이나 파일이 없을 때는 넘겨받은 대체 그림(캔버스)이 그대로 보인다.
 *   재질은 처음부터 같은 텍스처 객체를 들고 있고 속 그림만 바뀌므로, 복제한 재질도 따로 손댈 것이 없다.
 * - 브라우저 전용. 시뮬레이션 코어에서 부르지 않는다.
 */

import { VERSION } from '../config.js?v=77';

const TEXTURE_DIR = 'assets/textures';
const DECAL_DIR = 'assets/decals';
const ANISOTROPY = 4;

const _files = new Map();   // 경로 -> Promise<Source | null>
const _tiled = new Map();   // 이름·반복 수 -> Texture

function loadSource(THREE, path) {
  if (!_files.has(path)) {
    _files.set(path, new Promise((resolve) => {
      new THREE.TextureLoader().load(`./${path}?v=${VERSION}`, (tex) => resolve(tex.source), undefined, () => {
        console.warn(`그림을 불러오지 못해 기본 무늬를 씁니다: ${path}`);
        resolve(null);
      });
    }));
  }
  return _files.get(path);
}

/** 텍스처의 속 그림을 바꾼다. 크기가 달라지므로 GPU 메모리를 새로 잡게 한다 */
function swapSource(tex, source) {
  tex.dispose();
  tex.source = source;
  tex.needsUpdate = true;
}

/**
 * 이음매 없이 반복되는 재질 텍스처 (cast_iron, weathered_brass, frosted_brick, thawed_soil)
 * @param fallback 다 읽기 전에 보일 텍스처 (그림만 빌려 쓴다)
 */
export function getTiledTexture(THREE, name, rx = 1, ry = rx, fallback = null) {
  const key = `${name}|${rx}|${ry}`;
  let tex = _tiled.get(key);
  if (tex) return tex;
  tex = fallback ? fallback.clone() : new THREE.Texture(); // DataTexture는 그림 파일로 바꿔 끼울 수 없다
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = ANISOTROPY;
  if (fallback) tex.needsUpdate = true;
  _tiled.set(key, tex);
  loadSource(THREE, `${TEXTURE_DIR}/${name}.webp`).then((source) => {
    if (source) swapSource(tex, source);
  });
  return tex;
}

/** 재질에 그대로 펼쳐 넣는 map + bumpMap 한 벌 */
export function getTiledMaps(THREE, name, bumpScale, rx = 1, ry = rx, fallback = null) {
  const map = getTiledTexture(THREE, name, rx, ry, fallback);
  return { map, bumpMap: map, bumpScale };
}

/** 지형 셰이더용 텍스처. 다 읽히면 onReady(texture)를 부르고, 파일이 없으면 부르지 않는다 */
export function loadTiledTexture(THREE, name, onReady) {
  loadSource(THREE, `${TEXTURE_DIR}/${name}.webp`).then((source) => {
    if (source) onReady(getTiledTexture(THREE, name));
  });
}

/** 판에 붙이는 그림 한 장. 다 읽힌 뒤에만 onReady(texture)를 부른다 */
export function loadDecal(THREE, name, onReady) {
  loadSource(THREE, `${DECAL_DIR}/${name}.webp`).then((source) => {
    if (!source) return;
    const tex = new THREE.Texture();
    tex.source = source;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = ANISOTROPY;
    tex.needsUpdate = true;
    onReady(tex);
  });
}
