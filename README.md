# SNOWBOUND HEARTH (눈에 갇힌 화로)

폭설로 고립된 산장 앞마당에서 모탕 위 통나무를 결에 맞춰 쪼개고, 열원을 **작은 모닥불 → 돌 화덕 → 주철 난로 → 야외 단조 용광로 → 산업용 증기 보일러**까지 5단계로 개축하며 설산 만년설 빙벽을 녹여 탈출하는 **3D 물리·방치형 생존 인크리멘탈 게임**입니다.

---

## 기획 문서 세트 (`docs/`)

공동 기획 및 아키텍처 기준 문서가 `docs/` 디렉토리에 포함되어 있습니다.

- [`docs/01_GAME_DESIGN_AND_AGY_SPEC.md`](docs/01_GAME_DESIGN_AND_AGY_SPEC.md) — 코어 루프, 열원 5단계, 4대 재미 장치, 마일스톤 로드맵
- [`docs/02_BALANCE_AND_FORMULAS.md`](docs/02_BALANCE_AND_FORMULAS.md) — 원본 수식(Single Source of Truth), 120~180분 페이싱 곡선, 업그레이드 테이블
- [`docs/03_ART_VISUAL_AND_AUDIO_SPEC.md`](docs/03_ART_VISUAL_AND_AUDIO_SPEC.md) — 매트 로우폴리 질감, 조명·안개, WebAudio 절차적 사운드, 초미니멀 Boxless HUD
- [`docs/04_ARCHITECTURE_AND_QA_SPEC.md`](docs/04_ARCHITECTURE_AND_QA_SPEC.md) — ESM 폴더 구조, 상태 설계, `SnowGrid` 최적화, 자동 QA 명세

### 확정된 기획 세부 규칙 (공동 작업 기준)
1. **단일 수식 기준**: 모든 수치는 `docs/02_BALANCE_AND_FORMULAS.md` 및 `src/data/balance.js` 순수 함수를 단일 진실 공급원(Single Source of Truth)으로 사용합니다.
2. **Stage 2 돌 화덕 개축 조건**: 별도 돌 재화를 HUD에 추가하지 않고, 앞마당 눈이 녹을 때 드러나는 **주변 돌무더기 오브젝트 클릭 수집 + 장작 60개 누적**으로 개축합니다.
3. **장작 흡수 및 타격 조작**: 마우스로 절단 각도를 조준하고 클릭(또는 짧은 드래그) 1회로 타격합니다. 쪼개진 조각을 커서 자석으로 흡수해 열원에 넣으면 **열원 연료(`currentFuel`) 충전과 장작 재화(`firewood`) 적립이 동시에** 이루어집니다.
4. **복합 재화 업그레이드 & 폭염 파동**: `고철 / 강철`, `장작 / 송진` 표기 업그레이드는 초반 기본 재화만 소모하다가 중반 티어(최대 레벨 절반 이상)부터 상위 재화를 함께 요구합니다. 폭염 파동(`Heat Wave`)은 100% 충전 후 `[SPACE]` 또는 하단 게이지 클릭으로 커서 방향에 수동 발사합니다.

---

## 로컬 실행 방법

별도 번들러 설치 없이 Node.js(v18+)만 있으면 바로 실행할 수 있습니다.

```bash
npm start
# 브라우저에서 http://localhost:4173 접속
```

## 마일스톤 진행 현황

- [x] **Milestone 1 (30초 코어 장난감)**: 모탕 위 통나무 스폰 + 단면 결 가이드 + 클릭/드래그 2/4/6/8등분 3D 메시 분할 + 결 크리티컬(황금 송진) + 커서 자석 흡입 + 모닥불 투입 + `96×96 SnowGrid` 실시간 해빙 루프 + 절차적 사운드
- [ ] **Milestone 2**: 열원 5단계 외형 교체 · 고철 채굴 & 강철 제련 · 3탭 업그레이드 · 1~4구역 및 매몰 오브젝트
- [ ] **Milestone 3**: 산악 블리자드 · 화톳불 비콘 · 자동화 설비(자동 쐐기/수레/불도저) · 후반 능동 컨트롤
- [ ] **Milestone 4**: 다층 오디오 고도화 · `qa.mjs` & `balance-sim.mjs` 120~180분 검증 · 세이브/옵션 마감
