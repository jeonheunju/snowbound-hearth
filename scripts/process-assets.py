"""
원본 PNG(assets/**/*.png, git 제외) -> 게임이 읽는 WebP 변환기.  실행: python scripts/process-assets.py

- 재질 텍스처: 우하단 워터마크를 같은 그림의 닮은 조각으로 덮고, 네 변이 이어지도록 가장자리를 섞어 1024x1024
- 데칼 512x512 · 스냅샷 가로 800 · 키아트 1920x1080
- 아이콘 시트 3장: 황동 프레임 외곽선을 픽셀에서 찾아 256x256 아이콘 18장
좌표는 모두 그림에서 잰 값으로 계산한다.
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent / 'assets'
TEXTURES = ['cast_iron', 'weathered_brass', 'frosted_brick', 'thawed_soil']
DECALS = ['outpost01_sign', 'blueprint_sheet']
STORY = ['log_bunker_seal', 'log_outpost_before', 'log_buried_machines', 'log_bridge_convoy']
SHEETS = {
    'ch1_machines_sheet': ['heat_stake', 'hand_sled', 'clockwork_pinger', 'scrap_sweeper', 'spring_kicker', 'relay_valve'],
    'frozen_parts_sheet': ['frozen_bolts', 'frozen_gear', 'frozen_pipe', 'frozen_valve', 'frozen_coil', 'frozen_core'],
    'survivor_gear_sheet': ['thermal_hammer', 'meltwater_tank', 'excavation_shovel', 'thermal_gloves', 'heat_core', 'sprint_boots'],
}


# 주철 원본은 거의 검정이라 게임 조명 아래에서 무늬가 묻힌다. 밝기를 이만큼 올린다
GAIN = {'cast_iron': 1.5}


def load(folder, name):
    path = ROOT / folder / f'{name}.png'
    if not path.exists():
        print(f'없음, 건너뜀: {path.relative_to(ROOT)}')
        return None
    return Image.open(path).convert('RGB')


def save(img, folder, name, quality=84):
    path = ROOT / folder / f'{name}.webp'
    img.save(path, 'WEBP', quality=quality, method=6)
    print(f'{path.relative_to(ROOT)}  {img.size[0]}x{img.size[1]}  {path.stat().st_size / 1024:.0f} KB')


def feather(h, w, edge):
    """가운데 1, 가장자리 0 으로 부드럽게 떨어지는 가중치"""
    ramp = lambda n: np.clip(np.minimum(np.arange(n) + 0.5, n - np.arange(n) - 0.5) / edge, 0, 1)
    m = np.minimum.outer(ramp(h), ramp(w))
    return (m * m * (3 - 2 * m))[..., None]


def remove_corner_mark(a):
    """우하단 표식 자리를, 둘레 무늬가 가장 닮은 다른 자리의 조각으로 덮는다"""
    h, w = a.shape[:2]
    half = round(min(h, w) * 0.05)
    cy, cx = round(h * 0.9406), round(w * 0.9406)
    edge = half // 3
    y0, x0 = cy - half, cx - half
    size = half * 2
    weight = feather(size, size, edge)
    ring = weight[..., 0] < 0.6
    target = a[y0:y0 + size, x0:x0 + size]
    best = None
    step = max(2, round(w / 512))
    for y in range(0, h - size, step):
        for x in range(0, w - size, step):
            if y + size > y0 - edge and x + size > x0 - edge:
                continue
            cand = a[y:y + size:8, x:x + size:8]
            score = np.abs(cand - target[::8, ::8])[ring[::8, ::8]].mean()
            if best is None or score < best[0]:
                best = (score, y, x)
    _, y, x = best
    a[y0:y0 + size, x0:x0 + size] = target * (1 - weight) + a[y:y + size, x:x + size] * weight
    return a


def make_seamless(a, band):
    """마주 보는 변을 band 폭만큼 겹쳐 섞어 반복해도 이음매가 없게 한다"""
    for axis in (0, 1):
        a = np.moveaxis(a, axis, 0)
        n = a.shape[0] - band
        t = ((np.arange(band) + 0.5) / band)[:, None, None]
        t = t * t * (3 - 2 * t)
        out = a[:n].copy()
        out[:band] = a[:band] * t + a[n:] * (1 - t)
        a = np.moveaxis(out, 0, axis)
    return a


def frame_bounds(a):
    """칸 안 황동 프레임의 바깥 경계 [x0, y0, x1, y1)

    황동색 픽셀이 한 줄의 10% 이상을 차지하는 첫/마지막 줄. 구석의 회색 표식은 황동색이 아니라 빠진다.
    """
    r, b = a[..., 0], a[..., 2]
    brass = (r > 90) & (r - b > 28)
    ys = np.flatnonzero(brass.mean(axis=1) > 0.1)
    xs = np.flatnonzero(brass.mean(axis=0) > 0.1)
    return xs[0], ys[0], xs[-1] + 1, ys[-1] + 1


def rounded_mask(size, radius_ratio=0.11):
    """프레임의 둥근 모서리 밖(어두운 배경과 표식)을 투명하게 한다"""
    k = 4
    mask = Image.new('L', (size * k, size * k), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size * k - 1, size * k - 1), round(size * k * radius_ratio), fill=255)
    return mask.resize((size, size), Image.LANCZOS)


def crop_icons(sheet, names):
    img = load('icons', sheet)
    if img is None:
        return
    a = np.asarray(img).astype(np.int16)
    h, w = a.shape[:2]
    for i, name in enumerate(names):
        row, col = divmod(i, 3)
        cy0, cy1 = round(h * row / 2), round(h * (row + 1) / 2)
        cx0, cx1 = round(w * col / 3), round(w * (col + 1) / 3)
        x0, y0, x1, y1 = frame_bounds(a[cy0:cy1, cx0:cx1])
        print(f'  {name}: frame {x1 - x0}x{y1 - y0}')
        icon = img.resize((256, 256), Image.LANCZOS, box=(cx0 + x0, cy0 + y0, cx0 + x1, cy0 + y1))
        icon.putalpha(rounded_mask(256))
        save(icon, 'icons', name, 86)


def main():
    for name in TEXTURES:
        img = load('textures', name)
        if img is None:
            continue
        a = remove_corner_mark(np.asarray(img).astype(np.float32))
        a = make_seamless(a, round(a.shape[0] * 0.06)) * GAIN.get(name, 1)
        out = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).resize((1024, 1024), Image.LANCZOS)
        save(out, 'textures', name)
    for name in DECALS:
        img = load('decals', name)
        if img:
            save(img.resize((512, 512), Image.LANCZOS), 'decals', name, 88)
    for name in STORY:
        img = load('story', name)
        if img:
            save(img.resize((800, round(img.height * 800 / img.width)), Image.LANCZOS), 'story', name, 80)
    img = load('keyart', 'key_art_main')
    if img:
        scale = max(1920 / img.width, 1080 / img.height)
        w, h = 1920 / scale, 1080 / scale
        left, top = (img.width - w) / 2, (img.height - h) / 2
        save(img.resize((1920, 1080), Image.LANCZOS, box=(left, top, left + w, top + h)), 'keyart', 'key_art_main', 84)
    for sheet, names in SHEETS.items():
        crop_icons(sheet, names)


if __name__ == '__main__':
    main()
