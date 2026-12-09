"""
비버 3D 모델 생성: 참조 그림 -> 무료 Hugging Face Space(Image-to-3D) -> assets/models/beaver.glb

사용법 (프로젝트 루트에서):
    pip install gradio_client
    python scripts/gen_beaver_glb.py path/to/beaver_input.png [--only trellis] [--seed 1]

- API 키 없이도 동작함 (Hugging Face ZeroGPU 익명 무료 할당량).
  할당량이 모자라면 무료 HF 계정 토큰을 .env의 HF_TOKEN에 넣으면 됨 (.env는 커밋 금지, .env.example 참고).
- 후보를 순서대로 시도하고, 할당량 초과·서버 오류면 다음 후보로 넘어감.
- 받은 GLB는 scripts/normalize_glb.py로 크기·원점을 게임 규격에 맞춤.
"""

import argparse
import os
import shutil
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_RAW = ROOT / 'assets' / 'models' / 'beaver_raw.glb'


def load_env_token():
    token = os.environ.get('HF_TOKEN')
    env_file = ROOT / '.env'
    if not token and env_file.exists():
        for line in env_file.read_text(encoding='utf8').splitlines():
            if line.strip().startswith('HF_TOKEN='):
                token = line.split('=', 1)[1].strip().strip('"\'') or None
    return token


def first_glb(result):
    """Space마다 반환 모양이 달라서 결과 안에서 .glb 경로를 찾음"""
    stack = [result]
    while stack:
        item = stack.pop()
        if isinstance(item, str) and item.lower().endswith('.glb') and os.path.exists(item):
            return item
        if isinstance(item, dict):
            stack.extend(item.values())
        elif isinstance(item, (list, tuple)):
            stack.extend(item)
    return None


def run_trellis(client, image, seed, texture=1024):
    from gradio_client import handle_file
    client.predict(api_name='/start_session')
    return client.predict(
        image=handle_file(image), multiimages=[], seed=seed,
        ss_guidance_strength=7.5, ss_sampling_steps=12,
        slat_guidance_strength=3.0, slat_sampling_steps=12,
        multiimage_algo='stochastic', mesh_simplify=0.95, texture_size=texture,
        api_name='/generate_and_extract_glb',
    )


def run_trellis2(client, image, seed, texture=1024):
    from gradio_client import handle_file
    client.predict(api_name='/start_session')
    return client.predict(image=handle_file(image), seed=seed, resolution='512', api_name='/generate_glb')


def run_hunyuan(client, image, seed, texture=1024):
    from gradio_client import handle_file
    return client.predict(
        caption=None, image=handle_file(image), mv_image_front=None, mv_image_back=None,
        mv_image_left=None, mv_image_right=None, steps=30, guidance_scale=5.0, seed=seed,
        octree_resolution=256, check_box_rembg=True, num_chunks=8000, randomize_seed=False,
        api_name='/generation_all',
    )


def run_sf3d(client, image, seed, texture=1024):
    from gradio_client import handle_file
    return client.predict(
        input_image=handle_file(image), foreground_ratio=0.85, remesh_option='None',
        vertex_count=-1, texture_size=texture, api_name='/run_button',
    )


CANDIDATES = [
    ('trellis', 'trellis-community/TRELLIS', run_trellis),
    ('trellis2', 'microsoft/TRELLIS.2', run_trellis2),
    ('hunyuan', 'tencent/Hunyuan3D-2', run_hunyuan),
    ('sf3d', 'stabilityai/stable-fast-3d', run_sf3d),
]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('image')
    ap.add_argument('--only', help='trellis | trellis2 | hunyuan | sf3d')
    ap.add_argument('--seed', type=int, default=1)
    ap.add_argument('--texture', type=int, default=2048, help='텍스처 한 변 픽셀 (512~2048)')
    ap.add_argument('--out', default=str(OUT_RAW))
    args = ap.parse_args()

    from gradio_client import Client
    token = load_env_token()
    print('HF_TOKEN:', '있음' if token else '없음 (익명 무료 할당량 사용)')
    for key, space, fn in CANDIDATES:
        if args.only and key != args.only:
            continue
        started = time.time()
        print(f'[{key}] {space} 시도…', flush=True)
        try:
            client = Client(space, token=token, verbose=False) if token else Client(space, verbose=False)
            glb = first_glb(fn(client, args.image, args.seed, args.texture))
            if not glb:
                print(f'[{key}] 결과에 GLB가 없음')
                continue
            Path(args.out).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(glb, args.out)
            print(f'[{key}] 완료 {time.time() - started:.0f}s -> {args.out} ({os.path.getsize(args.out):,} bytes)')
            return 0
        except Exception as exc:  # 할당량 초과·대기열·서버 오류면 다음 후보로
            print(f'[{key}] 실패 {time.time() - started:.0f}s: {str(exc)[:300]}')
    print('모든 무료 후보가 실패했습니다. README의 수동 대안을 참고하세요.')
    return 1


if __name__ == '__main__':
    sys.exit(main())
