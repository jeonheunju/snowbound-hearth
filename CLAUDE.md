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

1. 화로 불똥(v68): 중앙 화로와 설치한 재점화 화로에서 불똥이 저절로 튀어나와 2.4~5.5m 안에 떨어지고 `R_MIN` 눈덩이로 뭉친다 (`CORE_THROWN` → `CORE_FORMING` → `FREE_ROLLING`). 활성 수가 한도 미만일 때만 나온다. 화로 곁 `[E]`로 직접 꺼낼 수도 있다. 주머니 `[F]` 투척은 폐기했으니 되살리지 않는다.
2. 맨손으로 시작 → 굴릴수록 무거워지고 느려짐 → 최대치(`isMaxed`)에 닿으면 자동으로 손에서 놓임 → 좌클릭 주먹 연타로 파쇄 → 파편(`ShatterFragment`)이 흩어져 눈을 녹임 → 2~3분 안에 화석 발굴(망치 해금 55개) → 강화소에서 `unlockThermalHammer` → 망치 날리기·리바운드 오버차지·우클릭 압력 폭발·음파 탐지.
3. 눈 75% 이상 해빙 → 화석 흙무덤 `EXPOSED` → 좌클릭/[E] → 삽→곡괭이→증기 드릴 자동 스왑, 3~5회 발굴 (3구역 약 190개, 6티어).
4. 이중 재화
   - 현금(`cash`): 해빙 면적(m²) 수당. 눈덩이·이동·망치 체급, 장치 2레벨 이상.
   - 화석(`fossils`): 발굴 획득. 망치 해금, 발굴 도구·탐지기 강화, 장치 4종 최초 1레벨.
5. 코스 장치 4종: 분열 게이트, 점프 램프, 재점화 회수 화로, 자동 사출기 (철거 시 100% 환급).

그 밖에: 시각 적설 높이는 `getVisualSnowHeight` / `getTerrainSurfaceOffset` 단일 원본, 충돌은 `src/data/worldColliders.js`, 제자리 마우스 흔들기 성장 차단, `mousedown` 즉시 망치 스윙, 업그레이드 21종, 화석 도감, 절차적 사운드 `src/audio/sfx.js`.

### v66~v68 수식 (전부 `src/data/balance.js`)

- 밀기 힘(`maxSnowballSize`) 하나로 한계 크기·최고 속도·가속이 같이 정해진다: `getPushCapacity` → `getBallPushSpeedFactor`(한계 반지름에서 정확히 0) → `getMaxBallRadius`(부하 1.0 지점 역산). 최대 크기를 따로 적지 않는다.
- 굴리기 속도 = `getRollPushSpeedFactor` = 최고 속도 상한 × 탄력(`player.rollMomentum`, `stepRollMomentum`) × 크기 감속. 손동작도 같은 탄력을 쓴다(`getRollStroke`, `getRollStrokeScale`).
- `R_MIN`은 0.24. 발사력·해빙 깊이·장치 수식은 `refRadiusM`(0.45)을 기준으로 한다. `R_MIN`으로 바꾸면 밸런스가 틀어진다.
- 불똥 수치는 `BALANCE.ember`. `ball.emberSource`가 있으면 아직 건드리지 않은 불똥이고, 재점화 화로는 이를 빨아들이지 않는다. 기다리는 불똥은 전체 한도의 1/4까지만, 가까운 화로끼리 나눠 쌓인다(`getEmberWaitingCap`). 이 몫을 늘리면 자동 사출기 연쇄가 막힌다.
- 망치로 날린 움직이는 최대치 공은 리바운드, 멈춘 최대치 공만 파쇄 타격.

### 열기 구체 겉모습 (v69)

- 컨셉은 "불똥이 눈을 녹여 삼키며 커지는 용암 암석 구체"다. 하얀 눈덩이 질감·눈가루 이펙트로 되돌리지 않는다. 색·거칠기·요철 수치는 `BALANCE.thermalBoulder`.
- `src/art/magmaRock.js`(순수 JS) 필드 하나에서 지오메트리와 텍스처를 같이 만든다. 그래서 용암 틈과 파인 골짜기가 맞는다. 한쪽만 고치지 않는다.
- 용암 밝기는 `emissiveIntensity`를 `clampEmissiveIntensity`에 통과시켜 정하고, 셰이더는 색과 맥동만 맡는다.
- 그을음 궤적(`src/scorchTrail.js`)은 플레이어 주변 약 100m 창의 시각 전용 격자다. 해빙 깊이·면적 정산과 무관하고 저장되지 않는다.

### 굴리기 무게감·지글거림 (v70)

- 무게감은 `PlayerController.rollFeel`(덜컹거림 `bump/tilt`, 버티기 `effort/heave`) 하나를 카메라와 손(`viewmodel`)이 같이 쓴다. 수치는 `BALANCE.rollFeel`, 무게 비율은 `getRollStrain`(= 크기 감속에서 역산, 한계 크기에서 1).
- 그을음 격자는 칸마다 [그을음, 열기] 두 값(RG 텍스처)이다. 열기는 `heatCoolSec` 동안 식고, 지면 셰이더가 그동안만 림을 부글거리게 한다. 셰이더 시간은 `timeWrapSec` 주기로 감기므로 새 움직임도 그 주기의 정수배로 만든다.
- 증기 잔상(`ThermalWake`)은 기존 수증기 풀 128개의 빈 칸만 쓴다. 풀을 늘리지 않는다.
- 굴리기 소리는 `getRollSoundMix`가 정하고, 입력은 구체가 새로 녹인 면적 속도(m²/s)다.
- 작은 구체 시야 보정은 `getSmallBallClearance` 하나로 공 거리·짚는 자리·손 각도를 같이 움직인다.

### 잔설 정리 강화·해빙 지면 (v72)

- 잔설 열전도(`edgeMeltConduction`): `GameSimulation._updateEdgeMelt`가 0.25초마다 반경 42m의 덜 녹은 청크만 모아 프레임당 `cellsPerFrame`칸씩 훑는다(`snowField.conductChunk`). 이웃 조건을 4/8보다 낮추면 눈밭의 직선 경계(3/8)가 저절로 무너지므로 `ratioMin` 0.5를 지킨다.
- 파편 잔설 유도(`shatterSeeking`): 파쇄 순간 `_pickSeekTargets`가 목표를 정하고 `getShatterSeekLaunch` 포물선으로 쏜다. 나머지 파편은 360° 산개.
- 밸런스 시뮬의 `EDGE_MELT_SHARE`는 실제 게임 로직을 봇으로 돌려 잰 값이다. 열전도 수치를 바꾸면 다시 잰다.
- 해빙 단계 전환 구간과 흙 색은 `BALANCE.thawShader`. 이미 녹은 땅 위 궤적의 슬러시 고리는 뜨거운 동안만 보인다.

## 폴더 구조

```
index.html, style.css
src/
  config.js            VERSION
  game.js              GameSimulation + 게임 조립
  snowChunks.js, snowField.js, scorchTrail.js
  data/                balance.js, worldColliders.js
  core/                player.js, renderer.js
  entities/            snowball, hammer, hearth, fossilMounds, buriedTreasures,
                       contraptions, environment, thawFoliage, viewmodel
  systems/buildMode.js
  ui/                  topHud, upgradeShop, menu, frameImage
  audio/sfx.js         art/steampunkMaterials.js, magmaRock.js
test/                  qa.mjs, balance-sim.mjs
scripts/               dev-server.mjs, deploy-vercel.sh, pre-push-hook.sh, install-deploy-hook.sh
assets/                models/hearth_stage2.glb, ui/ui_top_center_hud.png
```

## Git · 배포

- 원격: `origin` (GitHub), 브랜치 `main`.
- 이 PC에는 `pre-push` 훅이 설치돼 있어 **`main`을 푸시하면 https://snowbound-hearth.vercel.app 에 바로 배포된다**. 업데이트를 마치고 QA·밸런스 시뮬이 모두 PASS면 커밋하고 바로 푸시한다 (사용자 지시, 2026-12-13). 배포 기록: `.git/vercel-deploy.log`.

## 알아둘 것

- 버전 이력이 한 번 거꾸로 갔다 (v64 커밋 다음이 v59 커밋). `?v=59`~`?v=64`는 이전에 다른 내용으로 쓰인 적이 있다. 그래서 60~64를 건너뛰고 65로 올렸다 (사용자 결정, 2026-12-13). 그 뒤로는 +1.
- 테스트가 하나라도 FAIL이면 푸시하지 않고 먼저 보고한다 (푸시 = 실서비스 배포).
- 남아 있는 `crystal` 이름은 UI의 CSS 클래스/ID, 옛 주석, `game.js`의 구버전 세이브 변환 코드다. 세이브 변환 코드는 유지한다.
