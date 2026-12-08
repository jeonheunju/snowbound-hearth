/**
 * 하단 중앙 화염관 & 폭염 아크 HUD.
 * 손그림 한 장(assets/ui/hearth_hud.png)을 불 꺼진 바탕 / 불 켜진 그림 / 꼭대기 불꽃으로 나눠 겹쳐 보여줌.
 * 좌표는 모두 그림을 1000x1000으로 본 값
 */

import { VERSION } from '../config.js?v=27';
import { getTopFlameRatio } from '../data/balance.js?v=27';

const SIZE = 1000;
const TEXTURE_SIZE = 640; // 화면 240px, 고해상도 모니터까지 충분한 크기

// 유리관 안쪽 윤곽 (아래쪽 무쇠 이빨은 제외)
const TUBE_PATH = 'M500 204L505 225L520 242L532 255L538 286L550 280L561 267L571 280L579 300L581 320L577 345L572 362'
  + 'V660Q572 690 562 703Q550 722 532 728L518 730L512 715H490L482 730L467 728Q450 720 438 703Q428 690 428 660'
  + 'V362L424 347L420 322L422 302L430 285L439 268L450 275L465 281L474 282L470 260L474 242L485 222L497 211Z';
// 유리관 위 무쇠 아치의 바깥 윤곽. 이 바깥쪽이 꼭대기 불꽃
const ARCH_PATH = 'M402 312V292L407 275L420 255L430 241L440 232L445 244L451 250L455 230L465 210L480 187L497 174L514 168'
  + 'L515 182L520 200L532 217L544 230L551 246L555 237L557 223L570 232L582 246L592 262L600 292V312Z';
const TUBE = { top: 212, bottom: 718, left: 420, right: 580 };
const TICKS = { first: 316, gap: 18.35, count: 21, majorEvery: 5 };
const ARC = { x: 500, y: 554, r: 358, half: 16, capHalf: 13, capY: 735, endY: 686, startX: 72 };
const ARC_TICKS = { first: 16.8, gap: 3.45, count: 15 };
const SOCKET = { x: 500, y: 906, r: 48 };
const ENCLOSED_GAP = { x: 500, y: 825 }; // 받침대와 소켓 사이에 갇힌 배경

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const mix = (a, b, t) => a + (b - a) * t;
const heatToY = (ratio) => mix(TUBE.bottom, TUBE.top, clamp01(ratio));

function makeCanvas(size = SIZE) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  return canvas;
}

/** 윤곽 안쪽을 채운 마스크. strokeWidth를 주면 윤곽선 둘레 띠만 */
function rasterizePath(d, strokeWidth = 0) {
  const ctx = makeCanvas().getContext('2d', { willReadFrequently: true });
  ctx.lineWidth = strokeWidth;
  if (strokeWidth > 0) ctx.stroke(new Path2D(d));
  else ctx.fill(new Path2D(d));
  return ctx.getImageData(0, 0, SIZE, SIZE).data;
}

/** 모서리가 흰 배경이면 바깥에서 이어진 흰색만 지움 (그림 안쪽의 눈은 그대로) */
function clearWhiteBackground(px) {
  const isWhite = (p) => px[p * 4 + 3] > 250 && px[p * 4] > 235 && px[p * 4 + 1] > 235 && px[p * 4 + 2] > 235;
  const last = SIZE - 1;
  const corners = [0, last, last * SIZE, last * SIZE + last];
  if (!corners.every(isWhite)) return;
  const stack = [...corners, ENCLOSED_GAP.y * SIZE + ENCLOSED_GAP.x];
  while (stack.length > 0) {
    const p = stack.pop();
    if (!isWhite(p)) continue;
    px[p * 4 + 3] = 0;
    const x = p % SIZE;
    if (x > 0) stack.push(p - 1);
    if (x < last) stack.push(p + 1);
    if (p >= SIZE) stack.push(p - SIZE);
    if (p < SIZE * last) stack.push(p + SIZE);
  }
}

/** 그림 바깥에 흩어진 옅은 얼룩과 우하단 표식 제거 */
function clearStrayPixels(px) {
  for (let p = 0; p < SIZE * SIZE; p++) {
    const x = p % SIZE;
    if (px[p * 4 + 3] < 24 || x < 118 || x > 882) px[p * 4 + 3] = 0;
  }
}

/** 꼭대기 불꽃 픽셀인지. 기둥 위 눈은 바깥이 높고 안쪽이 낮은 비탈이라, 그 선 위의 난색만 불꽃 */
function isTopFlame(px, i, x, y, archAlpha, archEdgeAlpha) {
  if (y >= 300 || px[i + 3] === 0) return false;
  const [r, g, b] = [px[i], px[i + 1], px[i + 2]];
  if (archAlpha > 127) return archEdgeAlpha > 0 && r > 165 && g > 112 && r - b > 85; // 아치 윤곽에 번진 노란 불빛
  if (y < 276) return true;
  const snowLine = 295 - 0.42 * Math.max(0, Math.abs(x - 501) - 99);
  return y < snowLine && r > 140 && r - b > 40;
}

/** 아크 홈 안의 위치. t: 0 = 소켓 쪽, 1 = 팔 끝. depth: -1 안쪽 벽 ~ 1 바깥 벽 */
function getArcSpot(x, y) {
  const dx = Math.abs(x - ARC.x);
  const dy = y - ARC.y;
  if (dx < ARC.startX - 4 || y < ARC.endY - 2) return null;
  const offset = Math.hypot(dx, dy) - ARC.r;
  if (Math.abs(offset) > (y < ARC.capY ? ARC.capHalf : ARC.half)) return null;
  const startAngle = Math.asin(ARC.startX / ARC.r);
  const endAngle = Math.atan2(Math.sqrt(ARC.r ** 2 - (ARC.endY - ARC.y) ** 2), ARC.endY - ARC.y);
  return { t: clamp01((Math.atan2(dx, dy) - startAngle) / (endAngle - startAngle)), depth: offset / ARC.half };
}

/** 그림에 새겨진 아크 눈금 자리: 바닥에서 각도 first + gap * n, 네 칸마다와 끝은 긴 눈금 */
function isArcTick(x, y) {
  const dx = Math.abs(x - ARC.x);
  const dy = y - ARC.y;
  const angle = (Math.atan2(dx, dy) * 180) / Math.PI;
  const { first, gap, count } = ARC_TICKS;
  const n = Math.round((angle - first) / gap);
  if (n < 0 || n >= count) return false;
  const r = Math.hypot(dx, dy);
  const isLong = n % 4 === 3 || n === count - 1;
  const halfWidth = isLong ? 2.4 : 1.7;
  return r < ARC.r + (isLong ? 8 : -5) && Math.abs(angle - first - gap * n) * (Math.PI / 180) * r < halfWidth;
}

/** 원본 한 장 -> { base: 식은 상태, lit: 100% 타는 상태, flame: 꼭대기 불꽃 } */
function splitLayers(image) {
  const ctx = makeCanvas().getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, SIZE, SIZE);
  const source = ctx.getImageData(0, 0, SIZE, SIZE);
  clearWhiteBackground(source.data);
  clearStrayPixels(source.data);
  const src = source.data;
  const base = new ImageData(new Uint8ClampedArray(src), SIZE, SIZE);
  const lit = new ImageData(new Uint8ClampedArray(src), SIZE, SIZE);
  const flame = new ImageData(SIZE, SIZE);
  const tube = rasterizePath(TUBE_PATH);
  const arch = rasterizePath(ARCH_PATH);
  const archEdge = rasterizePath(ARCH_PATH, 10);
  const at = (x, y) => (Math.round(y) * SIZE + Math.round(x)) * 4;
  const lum = (i) => 0.3 * src[i] + 0.59 * src[i + 1] + 0.11 * src[i + 2];
  const put = (img, i, r, g, b, k = 1) => {
    img.data[i] = mix(img.data[i], r, k);
    img.data[i + 1] = mix(img.data[i + 1], g, k);
    img.data[i + 2] = mix(img.data[i + 2], b, k);
  };
  // 식은 유리/홈: 밝기 20%, 채도 18%
  const putCold = (i, k) => {
    const l = lum(i);
    put(base, i, 0.2 * mix(l, src[i], 0.18) + 8, 0.2 * mix(l, src[i + 1], 0.18) + 8, 0.2 * mix(l, src[i + 2], 0.18) + 10, k);
  };

  // 아크: 그림 속 왼팔이 더 길게 타고 있어 양팔 모두 왼팔을 씀. 어두운 위쪽은 같은 붉은빛으로 밝힘
  const bins = Array.from({ length: 41 }, () => ({ sum: 0, n: 0 }));
  for (let y = ARC.endY - 2; y < 935; y++) {
    for (let x = 140; x < ARC.x; x++) {
      const spot = getArcSpot(x, y);
      if (!spot || spot.depth < 0.1 || spot.depth > 0.6) continue;
      const bin = bins[Math.round(spot.t * 40)];
      bin.sum += lum(at(x, y));
      bin.n += 1;
    }
  }
  const arcLum = bins.map((b) => (b.n ? b.sum / b.n : 90));

  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = at(x, y);
      if (isTopFlame(src, i, x, y, arch[i + 3], archEdge[i + 3])) {
        for (let c = 0; c < 4; c++) flame.data[i + c] = src[i + c];
        base.data[i + 3] = 0;
        lit.data[i + 3] = 0;
        continue;
      }
      if (tube[i + 3] > 0) {
        const k = tube[i + 3] / 255;
        putCold(i, k);
        // 그림의 불은 관의 60%까지만 차 있어, 그 위는 불 몸통(y 425~)을 뒤집어 늘려 채움
        const above = clamp01((425 - y) / 40);
        if (above > 0) {
          const j = at(500 + (x - 500) * 0.5, 428 + (428 - Math.min(428, y)) * 0.55);
          const hot = 0.4 * clamp01((425 - y) / 200);
          put(lit, i, mix(src[j], 255, hot), mix(src[j + 1], 205, hot), mix(src[j + 2], 95, hot), k * above);
        }
        continue;
      }
      const spot = y >= ARC.endY - 2 && y < 940 ? getArcSpot(x, y) : null;
      if (!spot) continue;
      const edge = clamp01((1 - Math.abs(spot.depth)) * 6);
      const j = at(x < ARC.x ? x : 2 * ARC.x - x, y);
      const local = arcLum[Math.round(spot.t * 40)];
      const gain = Math.max(1, mix(165, 120, spot.t) / local);
      put(lit, i, src[j] * gain, src[j + 1] * gain, src[j + 2] * gain, edge);
      putCold(i, edge);
      if (isArcTick(x, y)) put(base, i, 176, 126, 70, edge); // 어두운 홈에서도 보이게 황동색으로
    }
  }

  // 유리관 눈금: 식은 관에는 위쪽의 밝은 눈금을, 타는 관에는 아래쪽의 어두운 눈금을 그대로 옮겨 그림
  for (let n = 0; n < TICKS.count; n++) {
    const isMajor = n % TICKS.majorEvery === 0;
    const y0 = TICKS.first + TICKS.gap * n;
    const bright = TICKS.first + (isMajor ? 0 : TICKS.gap * 2);
    const half = isMajor ? 4 : 3;
    for (let dy = -half; dy <= half; dy++) {
      for (let x = n < 3 ? 425 : 430; x <= (isMajor ? 457 : 445); x++) {
        for (const [tx, sx] of [[x, Math.max(430, x)], [SIZE - x, SIZE - Math.max(430, x)]]) {
          const i = at(tx, y0 + dy);
          const b = at(sx, bright + dy);
          if (src[b] > 150 && src[b + 1] > 90) put(base, i, src[b] * 0.8, src[b + 1] * 0.8, src[b + 2] * 0.8);
          if (n <= TICKS.majorEvery && Math.abs(dy) < half) put(lit, i, 92, 34, 18, 0.9);
        }
      }
    }
  }

  const toUrl = (img) => {
    ctx.putImageData(img, 0, 0);
    const out = makeCanvas(TEXTURE_SIZE);
    const outCtx = out.getContext('2d');
    outCtx.imageSmoothingQuality = 'high';
    outCtx.drawImage(ctx.canvas, 0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
    return out.toDataURL('image/png');
  };
  return { base: toUrl(base), lit: toUrl(lit), flame: toUrl(flame) };
}

/** 소켓에서 팔 끝까지 (side: -1 왼팔, 1 오른팔) */
function arcArmPath(side) {
  const pointY = (dx) => ARC.y + Math.sqrt(ARC.r ** 2 - dx ** 2);
  const endX = Math.sqrt(ARC.r ** 2 - (ARC.endY - ARC.y) ** 2);
  return `M${ARC.x + side * ARC.startX} ${pointY(ARC.startX)}A${ARC.r} ${ARC.r} 0 0 ${side < 0 ? 1 : 0} ${ARC.x + side * endX} ${ARC.endY}`;
}

const fullImage = (name) => `<image data-tex="${name}" width="${SIZE}" height="${SIZE}"/>`;
const tubeRect = `x="${TUBE.left}" width="${TUBE.right - TUBE.left}"`;

const MARKUP = `
  <defs>
    <clipPath id="hh-tube"><path d="${TUBE_PATH}"/></clipPath>
    <clipPath id="hh-target"><rect data-el="targetClip" ${tubeRect} height="600"/></clipPath>
    <clipPath id="hh-heat"><path data-el="heatClip"/></clipPath>
    <mask id="hh-arc" maskUnits="userSpaceOnUse" x="0" y="0" width="${SIZE}" height="${SIZE}">
      ${[-1, 1].map((side) => `<path class="hh-arm" d="${arcArmPath(side)}" pathLength="100"/>`).join('')}
    </mask>
    <pattern id="hh-hatch" width="22" height="22" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="7" height="22" fill="#ffd488" fill-opacity="0.34"/>
    </pattern>
  </defs>
  <g data-el="topFlame" class="hh-top-flame">${fullImage('flame')}</g>
  ${fullImage('base')}
  <g clip-path="url(#hh-tube)">
    <g data-el="target" class="hh-target">
      <g clip-path="url(#hh-target)">
        <g opacity="0.42">${fullImage('lit')}</g>
        <rect ${tubeRect} y="200" height="540" fill="url(#hh-hatch)"/>
      </g>
      <path data-el="targetLine" class="hh-target-line" d="M${TUBE.left} 0H${TUBE.right}"/>
    </g>
    <g data-el="heat" class="hh-heat">
      <g clip-path="url(#hh-heat)">${fullImage('lit')}</g>
      <path data-el="surfaceGlow" class="hh-surface-glow"/>
      <path data-el="surface" class="hh-surface"/>
    </g>
  </g>
  <g data-el="wave" class="hh-wave"><g mask="url(#hh-arc)">${fullImage('lit')}</g></g>
  <circle class="hh-socket" cx="${SOCKET.x}" cy="${SOCKET.y}" r="${SOCKET.r}"/>
  <text data-el="heatText" class="hh-text hh-heat-text" x="500" y="747"></text>
  <text data-el="areaText" class="hh-text hh-area-text" x="500" y="803"></text>
  <text data-el="waveText" class="hh-text hh-wave-text" x="${SOCKET.x}" y="${SOCKET.y}"></text>`;

export class HearthHud {
  constructor(svg) {
    this.svg = svg;
    svg.setAttribute('viewBox', `0 0 ${SIZE} ${SIZE}`);
    svg.innerHTML = MARKUP;
    this.el = {};
    svg.querySelectorAll('[data-el]').forEach((node) => { this.el[node.dataset.el] = node; });
    this.arms = svg.querySelectorAll('.hh-arm');
    this.heat = 0;
    this.target = 0;
    this.wave = 0;
    this.lastAt = 0;

    const image = new Image();
    image.onload = () => {
      const urls = splitLayers(image);
      svg.querySelectorAll('[data-tex]').forEach((node) => node.setAttribute('href', urls[node.dataset.tex]));
    };
    image.src = `./assets/ui/hearth_hud.png?v=${VERSION}`;
  }

  update({ currentHeat, targetHeat, waveRatio, isWaveReady, isWaveLocked, isOverburn, areaM2 }) {
    const now = performance.now();
    const follow = 1 - Math.exp(-0.014 * Math.min(100, now - this.lastAt));
    this.lastAt = now;
    this.heat += (currentHeat - this.heat) * follow;
    this.target += (targetHeat - this.target) * follow;
    this.wave += (waveRatio - this.wave) * follow;
    const { el } = this;

    // 일렁이는 수면: 가운데가 조금 솟은 불결
    const y = heatToY(this.heat);
    const t = now / 1000;
    let surface = '';
    for (let x = TUBE.left; x <= TUBE.right; x += 8) {
      const wobble = 5 * Math.sin(x * 0.07 + t * 5.2) + 4 * Math.sin(x * 0.13 - t * 7.1);
      surface += `${surface ? 'L' : 'M'}${x} ${(y + wobble).toFixed(1)}`;
    }
    el.heatClip.setAttribute('d', `${surface}V760H${TUBE.left}Z`);
    el.surface.setAttribute('d', surface);
    el.surfaceGlow.setAttribute('d', surface);
    el.heat.style.opacity = clamp01(this.heat * 40).toFixed(2); // 완전히 꺼지면 수면선도 숨김

    const targetY = heatToY(this.target).toFixed(1);
    el.targetClip.setAttribute('y', targetY);
    el.targetLine.setAttribute('transform', `translate(0 ${targetY})`);

    const rise = getTopFlameRatio(this.heat);
    el.topFlame.style.opacity = clamp01(rise * 1.6).toFixed(3);
    el.topFlame.style.transform = `skewX(${(1.6 * Math.sin(t * 3.7)).toFixed(2)}deg) scale(${mix(0.86, 1, rise).toFixed(3)}, ${(mix(0.45, 1, rise) * (1 + 0.035 * Math.sin(t * 8.3))).toFixed(3)})`;

    const offset = (100 * (1 - clamp01(this.wave))).toFixed(2);
    this.arms.forEach((arm) => { arm.style.strokeDashoffset = offset; });

    const { classList } = this.svg;
    classList.toggle('has-target', targetHeat > currentHeat + 0.02);
    classList.toggle('is-overburn', isOverburn);
    classList.toggle('is-wave-ready', isWaveReady);
    el.heatText.textContent = `${Math.round(currentHeat * 100)}%`;
    el.areaText.textContent = `${areaM2.toLocaleString()} m²`;
    el.waveText.textContent = isWaveLocked ? '' : isWaveReady ? 'Q' : `${Math.floor(waveRatio * 100)}%`;
  }

  /** 풀무 1회: 관 속 불이 번쩍 */
  flashHeat(pumpCount) {
    this.el.heat.animate([{ filter: `brightness(${1.3 + 0.08 * pumpCount})` }, { filter: 'brightness(1)' }], { duration: 260, easing: 'ease-out' });
  }

  /** 송진 파열로 폭염 게이지가 톡 차오름 */
  flashWave() {
    this.el.wave.animate([{ filter: 'brightness(1.9)' }, { filter: 'brightness(1)' }], { duration: 340, easing: 'ease-out' });
  }
}
