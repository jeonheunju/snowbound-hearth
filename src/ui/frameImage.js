/**
 * 손그림 UI 이미지(assets/ui) 공용 로더.
 * 배경이 투명하지 않은 그림은 바깥 배경만 지우고, 불러오지 못하면 대체 그림 없이 오류 문구를 띄움
 */

import { VERSION } from '../config.js?v=38';

/** 네 모서리가 모두 흰색이거나 모두 검정이면 바깥에서 이어진 같은 색만 지움 (테두리 안쪽의 눈은 그대로) */
export function clearOuterBackground(px, width, height, extraSeeds = []) {
  const isWhite = (i) => px[i] > 238 && px[i + 1] > 238 && px[i + 2] > 238;
  const isBlack = (i) => px[i] < 18 && px[i + 1] < 18 && px[i + 2] < 18;
  const corners = [0, width - 1, (height - 1) * width, height * width - 1];
  const isBackground = [isWhite, isBlack].find((test) => corners.every((p) => px[p * 4 + 3] > 250 && test(p * 4)));
  if (!isBackground) return false;
  const stack = [...corners, ...extraSeeds];
  while (stack.length > 0) {
    const p = stack.pop();
    if (px[p * 4 + 3] === 0 || !isBackground(p * 4)) continue;
    px[p * 4 + 3] = 0;
    const x = p % width;
    if (x > 0) stack.push(p - 1);
    if (x < width - 1) stack.push(p + 1);
    if (p >= width) stack.push(p - width);
    if (p < width * (height - 1)) stack.push(p + width);
  }
  return true;
}

/** 우하단 구석의 작은 표식 제거. 모든 액자에서 테두리가 닿지 않는 자리 */
function clearCornerMark(px, width, height) {
  let hasMark = false;
  for (let y = Math.ceil(height * 0.84); y < height; y++) {
    for (let x = Math.ceil(width * (y > height * 0.91 ? 0.935 : 0.962)); x < width; x++) {
      const i = (y * width + x) * 4 + 3;
      hasMark ||= px[i] > 0;
      px[i] = 0;
    }
  }
  return hasMark;
}

function showImageError(path) {
  let box = document.getElementById('ui-image-error');
  if (!box) {
    box = document.createElement('div');
    box.id = 'ui-image-error';
    box.setAttribute('role', 'alert');
    document.body.appendChild(box);
  }
  const line = document.createElement('p');
  line.textContent = `UI 그림을 불러오지 못했습니다: ${path}`;
  box.appendChild(line);
}

export function loadUiImage(fileName, onLoad) {
  const path = `assets/ui/${fileName}`;
  const image = new Image();
  image.onload = () => onLoad(image);
  image.onerror = () => showImageError(path);
  image.src = `./${path}?v=${VERSION}`;
}

/** <img data-ui-frame="파일명">을 모두 채움 */
export function loadUiFrames() {
  document.querySelectorAll('[data-ui-frame]').forEach((el) => {
    loadUiImage(el.dataset.uiFrame, (image) => {
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(image, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const hadBackground = clearOuterBackground(data.data, canvas.width, canvas.height);
      const hadMark = !el.dataset.uiFrame.startsWith('icons/') && clearCornerMark(data.data, canvas.width, canvas.height);
      if (hadBackground || hadMark) ctx.putImageData(data, 0, 0);
      el.src = hadBackground || hadMark ? canvas.toDataURL('image/png') : image.src;
    });
  });
}
