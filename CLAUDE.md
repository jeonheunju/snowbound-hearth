# SNOWBOUND HEARTH — 개발 지침

Three.js + Vanilla JavaScript(ESM) 1인칭 3D 웹 게임. 목표는 스팀 30분 데모.
화풍은 따뜻한 황혼 스팀펑크 주조소 + 알프스 계곡 (ACESFilmic, RoomEnvironment IBL, HDR UnrealBloomPass threshold 약 1.15).
사용자에게는 쉬운 한국어로 설명한다.

`README.md`와 `docs/`는 폐기된 v2(벌목·장작) 기획이다. 현재 게임의 근거로 쓰지 않는다. 기준은 이 문서와 `src/`, `test/`다.

## 절대 규칙

1. **원본 수식 원칙**: 크기·열기·비용·보상·타수·높이·배율 등 모든 밸런스·물리 수치는 사전 계산한 고정 숫자로 하드코딩하지 않는다. 반드시 `src/data/balance.js`의 원본 수식 함수로 선언하고 호출한다.
2. **ESM 캐시 버스팅**: 소스를 수정할 때마다 프로젝트의 모든 `?v=N`을 일괄 +1로 통일한다. `src/config.js`의 `VERSION`, `index.html`, `src/`, `test/`(QA의 버전 검사 포함)가 모두 같아야 한다.
3. **Node Headless QA 호환**: `src/data/balance.js`, `src/data/worldColliders.js`, 시뮬레이션 코어는 DOM/WebGL 없이 실행되는 순수 JS 경계를 유지한다.
4. **폐기 요소 재유입 금지**: 벌목/나무 HP, 비버 AI, 블리자드 생존 페널티, 증기 결정(Steam Crystal / crystals), 만화 집중선(`#comic-speedlines`).
5. **완료 검증**: 코드를 바꾼 뒤에는 항상 QA와 밸런스 시뮬을 실행해 PASS를 확인하고 보고한다.

## 절대 훼손 금지 자산

- 10,000,000 m² 희소 청크 설원 지형·해빙 엔진: `src/snowChunks.js`
- 상단 중앙 기계식 롤러 카운터 HUD: 10,000,000 m² 차감식, 소수점 5자리 황동 명판, 하단 진행도 바 없음

## 명령어

```
node test/qa.mjs           # npm run qa
node test/balance-sim.mjs  # npm run sim
npm start                  # http://localhost:4173
```

## 코어 루프

1. 열탄 투척: `[F]` 탭/홀드 차지(또는 화로 `[E]`) → 눈밭 착지·증기 → 열기 눈덩이 (`CORE_THROWN` → `CORE_FORMING` → `FREE_ROLLING`).
2. 맨손(굴리기/밀기만)으로 시작 → 2~3분 안에 화석 3~4개 발굴 → 강화소에서 `unlockThermalHammer` → 망치 날리기·리바운드 오버차지·우클릭 압력 폭발·음파 탐지.
3. 눈 75% 이상 해빙 → 화석 흙무덤 `EXPOSED` → 좌클릭/[E] → 삽→곡괭이→증기 드릴 자동 스왑, 3~5회 발굴 (3구역 약 190개, 6티어).
4. 이중 재화
   - 현금(`cash`): 해빙 면적(m²) 수당. 눈덩이·이동·망치 체급, 장치 2레벨 이상.
   - 화석(`fossils`): 발굴 획득. 망치 해금, 발굴 도구·탐지기 강화, 장치 4종 최초 1레벨.
5. 코스 장치 4종: 분열 게이트, 점프 램프, 재점화 회수 화로, 자동 사출기 (철거 시 100% 환급).

그 밖에: 시각 적설 높이는 `getVisualSnowHeight` / `getTerrainSurfaceOffset` 단일 원본, 충돌은 `src/data/worldColliders.js`, 제자리 마우스 흔들기 성장 차단, `mousedown` 즉시 망치 스윙, 업그레이드 19종, 화석 도감, 절차적 사운드 `src/audio/sfx.js`.

## 폴더 구조

```
index.html, style.css
src/
  config.js            VERSION
  game.js              GameSimulation + 게임 조립
  snowChunks.js, snowField.js
  data/                balance.js, worldColliders.js
  core/                player.js, renderer.js
  entities/            snowball, hammer, hearth, fossilMounds, buriedTreasures,
                       contraptions, environment, thawFoliage, viewmodel
  systems/buildMode.js
  ui/                  topHud, upgradeShop, menu, frameImage
  audio/sfx.js         art/steampunkMaterials.js
test/                  qa.mjs, balance-sim.mjs
scripts/               dev-server.mjs, deploy-vercel.sh, pre-push-hook.sh, install-deploy-hook.sh
assets/                models/hearth_stage2.glb, ui/ui_top_center_hud.png
```

## Git · 배포

- 원격: `origin` (GitHub), 브랜치 `main`.
- 이 PC에는 `pre-push` 훅이 설치돼 있어 **`main`을 푸시하면 https://snowbound-hearth.vercel.app 에 바로 배포된다**. 사용자가 요청하기 전에는 푸시하지 않는다. 배포 기록: `.git/vercel-deploy.log`.

## 알아둘 것

- 버전 이력이 한 번 거꾸로 갔다 (v64 커밋 다음이 v59 커밋). `?v=59`~`?v=64`는 이전에 다른 내용으로 쓰인 적이 있다. 그래서 60~64를 건너뛰고 65로 올렸다 (사용자 결정, 2026-12-13). 그 뒤로는 +1.
- 커밋과 푸시는 사용자가 따로 지시할 때만 한다.
- 남아 있는 `crystal` 이름은 UI의 CSS 클래스/ID, 옛 주석, `game.js`의 구버전 세이브 변환 코드다. 세이브 변환 코드는 유지한다.
