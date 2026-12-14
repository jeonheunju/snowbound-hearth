# SNOWBOUND HEARTH — 개발 지침

Three.js + Vanilla JavaScript(ESM) 1인칭 3D 웹 게임. 목표는 스팀 30분 데모.
화풍은 따뜻한 황혼 스팀펑크 주조소 + 알프스 계곡 (ACESFilmic, RoomEnvironment IBL, HDR UnrealBloomPass threshold 약 1.15).
사용자에게는 쉬운 한국어로 설명한다.

`README.md`와 `docs/`는 폐기된 v2(벌목·장작) 기획이다. 현재 게임의 근거로 쓰지 않는다. 기준은 이 문서와 `src/`, `test/`다.

## 절대 규칙

1. **원본 수식 원칙**: 크기·열기·비용·보상·타수·높이·배율 등 모든 밸런스·물리 수치는 사전 계산한 고정 숫자로 하드코딩하지 않는다. 반드시 `src/data/balance.js`의 원본 수식 함수로 선언하고 호출한다.
2. **ESM 캐시 버스팅**: 소스를 수정할 때마다 프로젝트의 모든 `?v=N`을 일괄 +1로 통일한다. `src/config.js`의 `VERSION`, `index.html`, `src/`, `test/`(QA의 버전 검사 포함)가 모두 같아야 한다.
3. **Node Headless QA 호환**: `src/data/balance.js`, `src/data/worldColliders.js`, 시뮬레이션 코어는 DOM/WebGL 없이 실행되는 순수 JS 경계를 유지한다.
4. **폐기 요소 재유입 금지**: 벌목/나무 HP, 비버 AI, 블리자드 생존 페널티, 증기 결정(Steam Crystal / crystals), 현금(`$`, cash)·화석(fossils)·화석 도감(v73에서 폐기), 만화 집중선(`#comic-speedlines`).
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

1. 열탄 배출대(v78): 공은 거점 보일러 앞 배출대에서만, 재가열 시간마다 저절로 나온다. 클릭·`[E]`로 공을 만드는 길은 없고 되살리지 않는다. 출구 → 받침 착지 → `CORE_FORMING` → `FREE_ROLLING`(`R_MIN`). 주머니 `[F]` 투척도 폐기.
2. [E]/좌홀드로 굴려 키우고, 좌클릭으로 금을 내 깨뜨려(파쇄) 둘레를 녹인다. 이동은 굴리기, 주먹·망치는 균열·파쇄·리바운드(오버차지) 몫이다. 망치 해금 뒤 우클릭은 압력 폭발.
3. 눈 75% 이상 해빙 → 동결 고철 더미 `EXPOSED` → 좌클릭/[E] → 삽→곡괭이→증기 드릴 자동 스왑, 3~5회 발굴 (3구역 약 210개, 6티어).
4. 자원 (v73)
   - 융해수(`portableWater`, L): 눈을 녹이면 휴대 탱크에 쌓인다. 보일러 앞 `[E]`로 비우면 증기 동력(`steamPower`, ⚡)이 된다. 눈덩이·이동·망치 체급과 기계 성능 강화에 쓴다.
   - 동결 부품(`carriedFrozenChunks`): 발굴하면 손에 든다(Lv0 1개, 넘치면 `droppedChunks`로 바닥에). 해동로 앞 `[E]`로 해동로(`furnaceState`, 한 번에 1개)에 넣으면 고철(`scrap`, ⚙️)과 부품(`parts`)이 나온다. 고철은 망치 해금, 발굴 도구·운반 강화, 소형 기계의 설계도와 제작에 쓴다.
5. Ch.1 소형 기계 6종 (v75~v76): 핫바 `[1]~[6]` = 열기 말뚝, 간이 화물 썰매, 태엽식 탐지 핀, 자석 고철 수거기, 스프링 투석 발판, 중계 증기 말뚝. 거점 기계 공학대에서 고철로 만들고, 설치·회수(`[X]`/`[RMB]`)는 무료다. 설치 중 `[Q]/[E]/[R]`로 돌린다.
   코스 장치 4종(분열 게이트, 점프 램프, 재점화 회수 화로, 자동 사출기)과 자석·탐지 강화·원격 오버드라이브는 Ch.2 몫으로 숨겼다.

그 밖에: 시각 적설 높이는 `getVisualSnowHeight` / `getTerrainSurfaceOffset` 단일 원본, 충돌은 `src/data/worldColliders.js`, 제자리 마우스 흔들기 성장 차단, `mousedown` 즉시 망치 스윙, 절차적 사운드 `src/audio/sfx.js`.

### v66~v68 수식 (전부 `src/data/balance.js`)

- 밀기 힘(`maxBallSize`) 하나로 한계 크기·최고 속도·가속이 같이 정해진다: `getPushCapacity` → `getBallPushSpeedFactor`(최대 크기에서도 `minSpeedFactor` 보장) → `getMaxBallRadius`(밀기 힘 역산). 최대 크기를 따로 적지 않는다.
- 굴리기 속도 = `getRollPushSpeedFactor` = 최고 속도 상한 × 탄력(`player.rollMomentum`, `stepRollMomentum`) × 크기 감속. 손동작도 같은 탄력을 쓴다(`getRollStroke`, `getRollStrokeScale`).
- `R_MIN`은 0.24. 발사력·해빙 깊이·장치 수식은 `refRadiusM`(0.45)을 기준으로 한다. `R_MIN`으로 바꾸면 밸런스가 틀어진다.
- `ball.emberSource`가 있으면 아직 건드리지 않은 열탄이고, 재점화 화로는 이를 빨아들이지 않는다.
- 움직이는 공을 망치로 때리면 리바운드(오버차지), 멈춘 공은 균열만 쌓인다.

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

### 융해수·해동·HUD (v73, 대동결 개편 1/4)

- 녹인 면적의 정산은 `GameSimulation._collectMeltwater` 한 곳만 지난다. 새 해빙 수단도 이 함수를 부른다. `steamPower`를 직접 올리지 않는다.
- 첫 탱크는 실제 게임 로직을 봇으로 돌려 30초 안팎에 차도록 `BALANCE.water.baseLitersPerM2`를 맞췄다(v78 봇 1회 25초, 밸런스 시뮬 33초). 굴리기·파쇄 해빙 수치를 바꾸면 다시 잰다.
- `[E]` 순서: 굴리기 해제 → 발굴 → 바라보는 거점 작업대(배출·해동·강화·무전기) → 소형 기계(태엽·썰매) → 덩어리 줍기 → 눈덩이 잡기. 과압이면 굴리던 중에도 보일러 앞 `[E]`가 배출을 먼저 한다. 화면 안내(`_updateTargetPrompt`)도 같은 순서를 지킨다.
- HUD 휴대 칸은 `getSledInfo()`로 썰매 적재량도 보여 준다.
- 구역별 해빙 면적은 `snowField.zoneMeltedM2`에 쌓이고 목표는 `zones[].meltGoalM2`. 온도계는 `getValleyTemperatureC(녹인 면적, 복구한 설비 수)`이다. `world.restoredMachines`는 앞으로 나올 지열 설비용이며 소형 기계는 올리지 않는다.
- 밸런스 시뮬은 탱크 용량·거점 왕복·해동 1칸까지 계산한다. 강화 비용은 이 수입에 맞춘 값이라 물 수치를 바꾸면 같이 본다.
- 세이브는 `v: 5`. v3~4 세이브는 `BALANCE.legacySave` 환산으로 옮긴다.

### 거점 Outpost 01 · 블랙박스 (v74, 대동결 개편 2/4)

- 통나무 산장과 장작 창고는 폐기했다. 되살리지 않는다. `WORLD.outpostPos`는 북동쪽 산림 관리소이며 거점과 다르다.
- 거점 배치는 `BALANCE.outpost.layout` 한 곳(`config.js`의 `OUTPOST`). 3D 뷰와 충돌(`outpost01_*`)이 같은 값을 읽는다. 보일러 몸통만 `hearth.colliderRadiusM` 원으로 막는다.
- `layout.floors` 위에는 눈이 거의 없고 고철 더미·코스 장치·풀이 놓이지 않는다(`isOnOutpostFloor`). 거점이 선 반경 16m 안은 평지다.
- 작업대 선택은 `_findStation()`: 거리(`getStationRangeM`)와 바라보는 방향(`getStationAimScore`). 정비대·공학대 `[E]`는 `station_opened` 이벤트를 보내고 전용 화면이 열린다.
- 해동 시간은 `getThawDurationSec(종류, 해동로 강화, 온도 보너스)`. 해동로 강화는 `upgrades.furnaceSpeed`.
- 움직이지 않는 구조물은 `PartBatch`로 재질별 메시 하나로 합친다. 랙 자재는 InstancedMesh이고 표시 수는 `getRackDisplayCounts`(상한 있음).
- 블랙박스 해금 조건은 `_getReadyBlackboxIds()`. 상태만 보고 판단하며 `state.blackboxLogs`에 한 번만 들어간다. 5편(첫 기계)은 소형 기계를 처음 만들면 풀린다(`stats.totalCrafted`).
- `assets/models/hearth_stage2.glb`(옛 석조 화덕)는 이제 불러오지 않는다.

### 거점 2분할 강화소 · Ch.1 소형 기계 (v75, 대동결 개편 3/4)

- 강화와 제작은 작업대 앞에서만 한다. 화면은 `purchaseAtStation(작업대, id)`와 `craftMachine(종류)`만 부르고, 둘 다 거리를 검사한다. 필드의 `[Tab]`은 안내와 보유 자원 요약만 띄운다. 원격 구매를 되살리지 않는다.
- 강화 정의(`UPGRADE_DEFS`)의 `station`이 파는 곳, `tab`이 정비대 탭, `machine`이 기계 전용, `chapter`가 열리는 챕터다. `chapter > BALANCE.chapter`면 `isUpgradeAvailable`이 거짓이라 살 수 없고, 세이브를 불러올 때 값을 돌려준다. 설치돼 있던 코스 장치와 새 한도를 넘는 레벨도 환급한다.
- 이름이 바뀐 강화는 `RENAMED_UPGRADES`로 옛 세이브를 읽는다 (`lavaCoreHeat` → `coreHeat` 등).
- 코스 장치 엔진(`contraptions.js`)과 관련 수식은 Ch.2를 위해 남겨 두었고 QA 6·8·12절이 계속 검사한다.
- 시뮬레이션은 `Ch1MachineManager`(보유 수 `owned`, 설치 목록 `items`), 모델과 연출은 `ch1MachineViews.js`. 새 기계는 `CH1_MACHINES`, `BALANCE.machines`, 설계도와 전용 강화 3종, `BUILDERS` 모델을 채우면 핫바·공학대 화면에 저절로 나온다.
- 열기 말뚝이 녹인 눈은 융해수로 담지 않는다. 지열 바닥은 둘레가 60% 이상 녹은 뒤 데워지고(`warmth`), 겹쳐도 배율은 더해지지 않는다.
- 썰매는 밧줄 길이(`ropeM`)를 지키며 끌려온다. 장애물에 걸려 `snagM`만큼 더 벌어지면 손잡이를 놓친다. 짐이 실린 썰매는 회수할 수 없다. 해동로 `furnaceReachM` 안에 세우면 짐칸에서 바로 넣는다.
- 탐지 핀의 균열(`getFractureLevelAt`)은 태엽이 도는 동안만 발굴 타수를 줄인다. 필요 타수는 `scrapMounds.getRequiredHits` 한 곳에서 정한다.

### 소형 기계 4~6번 · 사운드 · Ch.1 밸런스 (v76, 대동결 개편 4/4)

- 수거기(`scrap_sweeper`): 범위 안의 덩어리를 쟁반 둘레로 끌어오고 `chunk.swept`를 남긴다. 해동 보상의 압축 배율은 이 표시를 보고 `getThawScrap`이 붙인다(저장됨). 곁에서 흙무덤을 다 파내면 `getSweeperDust`만큼 가루를 더 준다. 충격파는 망치·주먹 스윙이 수거기를 조준했을 때 `strikeSweeper`가 내고, `snowField.clearThinSnow`로 얇은 눈만 턴다.
- 투석 발판(`spring_kicker`): 올라온 공을 풀에 돌려주고 갈래 수만큼 새 공을 쏜다(`ball.kicked`). 착탄은 `game._landKickedBall`. 미리보기 포물선은 `getKickerArcPoint`이며 실제 비행과 같은 중력·공기 저항을 쓴다. 비행 물리를 바꾸면 같이 맞춘다.
- 중계 말뚝(`relay_valve`): `_linkRelays`가 보일러(id 0)에서 시작해 사거리 안의 말뚝을 가까운 순서로 잇는다. 연결은 저장하지 않고 설치·회수·강화 때 다시 계산한다. 정산은 보일러와 같은 `_settleTank`를 쓰고 가압 보너스만 다르다. 방열 통로가 녹인 눈은 융해수로 담지 않는다.
- 사운드는 전부 `sfx.js`의 WebAudio 합성이다. 완료음 `playBuildAssemble`은 강화 때는 `onPurchased`, 기계 제작 때는 `machine_crafted` 이벤트에서 한 번씩 울린다.
- 1구역 흙무덤(`spawnCountZ1` 54)은 기계 6종과 핵심 강화 값에 맞춘 수다. 설계도 값이나 보상을 바꾸면 밸런스 시뮬의 "다 캐지 않아도 완주" 항목을 본다.
- 밸런스 시뮬의 기준은 Ch.1 완주(1구역 8,000 m² + 기계 6종 + 기계별 핵심 강화 1단계)다. 평균 14.7분(구역 목표 13.9분), 캐주얼 15.4분. 첫 망치 2.2분, 첫 말뚝 3.8분. 사람의 손놀림 가정은 시뮬 파일 위쪽 상수에 모여 있다. 250,000 m²는 Ch.1 장비로 30분 안에 닿지 않는다.

### 그림 에셋 연결 (v77)

- 원본 PNG는 `assets/{textures,decals,icons,story,keyart}/*.png`에 있고 git에는 올리지 않는다(약 125 MB, 이 PC에만 있음). 게임은 `python scripts/process-assets.py`(PIL·numpy)가 만든 같은 이름의 `.webp`만 읽는다. 원본을 바꾸면 이 스크립트를 다시 돌린다.
- `src/art/textureLibrary.js`가 그림 텍스처를 읽고 캐시한다(브라우저 전용). 재질은 처음부터 같은 텍스처 객체를 들고 있고 다 읽힌 뒤 속 그림만 바뀐다. `DataTexture`는 이렇게 바꿔 끼울 수 없다(검게 나온다).
- 주철·벽돌 재질의 `userData.tileM`은 그림 한 장이 덮는 실제 크기(m)다. `PartBatch`의 `box`·`cyl`이 이 값으로 부품 크기에 맞는 UV를 만든다. 구리는 황동 그림에 색만 입힌다.
- 노출된 흙은 `snowChunks.js`가 `thawed_soil`을 두 겹(크기·방향이 다름)으로 섞는다. 수치는 `BALANCE.thawShader.soilMap`. 눈 구간은 건드리지 않는다.
- 아이콘은 `src/ui/icons.js`의 `ICON_IMAGES`(18장), `UPGRADE_ICON_IMAGE`(정비대 강화 → 장비 그림), `iconHtml`. 기계와 동결 부품은 id가 곧 파일 이름이다. 그림이 없으면 기존 SVG가 나타난다. 기계 전용 강화 카드는 SVG를 쓴다.
- 라디오 단말기 `[E]`는 기록 보관함 화면(`radioArchiveUi.js`)을 연다. 하단 자막 바(`radioLog.js`)는 기록이 풀릴 때만 뜬다.
- 시작 화면은 `titleScreen.js`. 열려 있는 동안 시뮬레이션과 3D 그리기를 쉬고, 시작하면 요소를 지운다.

## 폴더 구조

```
index.html, style.css
src/
  config.js            VERSION
  game.js              GameSimulation + 게임 조립
  snowChunks.js, snowField.js, scorchTrail.js
  data/                balance.js, worldColliders.js, blackboxLogs.js
  core/                player.js, renderer.js
  entities/            snowball, hammer, hearth, scrapMounds, buriedTreasures,
                       contraptions, environment, thawFoliage, viewmodel,
                       baseStations(거점 동작), outpostStructures(거점 구조물),
                       ch1Machines(소형 기계 시뮬), ch1MachineViews(모델·연출)
  systems/buildMode.js
  ui/                  topHud, stationPanel(공통), playerStationUi, machineStationUi, icons,
                       menu, titleScreen, radioLog(자막), radioArchiveUi(기록 보관함), frameImage
  audio/sfx.js         art/steampunkMaterials.js, textureLibrary.js, magmaRock.js, partBatch.js
test/                  qa.mjs, balance-sim.mjs
scripts/               dev-server.mjs, process-assets.py(그림 변환), deploy-vercel.sh, pre-push-hook.sh, install-deploy-hook.sh
assets/                models/hearth_stage2.glb, ui/ui_top_center_hud.png,
                       textures/, decals/, icons/, story/, keyart/ (.webp)
```

## v78 리밸런싱 규칙

- 배출대: `BALANCE.ballDispenser`, `getBallSpawnIntervalSec`(강화 `ballSpawnSpeed`), `getSnowballMaxActive`(Lv0 2개). 한도는 원본 열탄(`generation 0`)만 센다(`pool.getCoreCount`). 한도면 타이머가 멈추고 깨지면 이어서 돈다. 화면과 3D 고리는 `getDispenserStatus()` 하나를 읽는다.
- 속도: 크기 70%까지 완만, 그 뒤 급격(`heavyCurvePow`), 최대 크기에서도 `minSpeedFactor`. 타격 추진(`getStrikeNudgeSpeed`)은 같은 공을 굴리는 속도의 `impulseRollCap`을 넘지 못한다. **항상 굴리기 > 주먹질**.
- 파쇄·폭발 범위는 `getBurstReachScale(압력 폭발, 열기 망치)` 배율 하나로 줄이고 키운다(기본 0.5).
- 지면 단계는 눈 → 흙 → 풀 한 방향이다. `isGroundThawed`인 칸에는 그을음을 찍지 않고, 처음 찍힌 그을음도 `sootFadeSec` 동안 사라진다.
- 탱크: 100~130%는 과압(`getTankPressure`): 이동·밀기 감속, 안전 밸브 김, 가장자리 비네트, 보일러 방향 배지. 130%면 굴리기·타격·녹이기를 막는다. 그때 이미 날아가던 파편의 물은 `resources.waterReserve`에 남겨 다음 배출에 함께 정산한다(유실 0). 플레이어가 눈을 녹이는 새 수단은 `meltForTank`를 거친다.

## Git · 배포

- 원격: `origin` (GitHub), 브랜치 `main`.
- 이 PC에는 `pre-push` 훅이 설치돼 있어 **`main`을 푸시하면 https://snowbound-hearth.vercel.app 에 바로 배포된다**. 업데이트를 마치고 QA·밸런스 시뮬이 모두 PASS면 커밋하고 묻지 않고 바로 푸시한다 (사용자 지시, 2026-12-13, 2026-12-14 "업데이트할 때마다 자동으로 무조건" 재확인). 배포 기록: `.git/vercel-deploy.log`.

## 알아둘 것

- 버전 이력이 한 번 거꾸로 갔다 (v64 커밋 다음이 v59 커밋). `?v=59`~`?v=64`는 이전에 다른 내용으로 쓰인 적이 있다. 그래서 60~64를 건너뛰고 65로 올렸다 (사용자 결정, 2026-12-13). 그 뒤로는 +1.
- 테스트가 하나라도 FAIL이면 푸시하지 않고 먼저 보고한다 (푸시 = 실서비스 배포).
- 남아 있는 `cash`·`fossils`·`crystals` 이름은 `game.js`와 `balance.js`의 구버전 세이브 변환 코드뿐이다. 이 코드는 유지한다.
