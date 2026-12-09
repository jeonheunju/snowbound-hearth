# 비버 3D 모델 (assets/models/beaver.glb) 다시 만들기

1. `pip install gradio_client pillow numpy`
2. 참조 그림(배경 제거, 정사각 여백)을 준비
3. `python scripts/gen_beaver_glb.py beaver_input.png` -> `assets/models/beaver_raw.glb`
   - 후보 순서: trellis-community/TRELLIS -> microsoft/TRELLIS.2 -> tencent/Hunyuan3D-2 -> stabilityai/stable-fast-3d
   - 키 없이 Hugging Face ZeroGPU 익명 무료 할당량 사용 (하루 몇 분 분량, 한 번 생성 약 40초~2분).
     부족하면 무료 HF 계정 토큰을 `.env`의 `HF_TOKEN`에 넣으면 할당량이 늘어남.
4. `python scripts/normalize_glb.py assets/models/beaver_raw.glb assets/models/beaver.glb --height 0.6`
   - 키 0.6m, 발바닥 가운데 = 원점(바닥 y=0), 앞 = +Z, 위 = +Y

## 모든 무료 API가 실패할 때 (수동)
- https://huggingface.co/spaces/trellis-community/TRELLIS 웹 화면에 그림을 올리고 "Extract GLB" -> 내려받기
- Tripo(https://www.tripo3d.ai) / Meshy(https://www.meshy.ai) 무료 크레딧으로 Image to 3D -> GLB 내려받기
- 받은 파일을 `assets/models/beaver_raw.glb`로 두고 4단계 실행
