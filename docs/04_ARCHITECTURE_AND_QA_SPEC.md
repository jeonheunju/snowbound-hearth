# [v2 코드 아키텍처 · 리빌드 가이드 · 자동 QA 명세서] SNOWBOUND HEARTH

본 문서는 기존 v1 코드(`src/*.js`)에서 **그대로 살릴 자산과 전면 교체할 모듈**을 명확히 구분하고, 1인칭 WASD 물리 인크리멘탈 아키텍처와 QA 검증 기준을 정의한다.

---

## 1. 기존 저장소 코드 리빌드 매핑 (Keep vs Replace)

| 파일 | 처리 방침 | 핵심 변경 내용 |
| :--- | :---: | :--- |
| **`src/data/balance.js`** | **확장 유지** | 기존 열원 5단계·해빙 수식 유지 + 이동 속도, 깊은 눈 차단 임계값(`0.72m`), 운반 용량(`C_trunk`, `C_wood`), 벌목/토막 체력 수식 추가 |
| **`src/data/upgrades.js`** | **확장 유지** | 기존 3탭 구조 유지 + 1번 탭에 `haul_capacity`(운반/바구니), `boot_speed`(설원 기동) 추가 및 복합 재화 전환 로직 반영 |
| **`src/audio.js`** | **확장 유지** | 기존 도끼·크리티컬·불길·모루 합성 유지 + 눈/흙 발소리(`playFootstep`), 나무 쓰러짐(`playTreeFall`), 들기/놓기 사운드 추가 |
| **`src/config.js`** | **전면 개편** | 고정 `WORLD.camera` 제거 → `PLAYER` 파라미터(눈높이 `1.68m`, 반경 `0.42m`, 점프/중력, 인터랙션 사거리 `3.4m`) 및 1~4구역 지형/나무 배치 설정으로 교체 |
| **`src/main.js`** | **전면 개편** | 포인터 드래그 슬라이스 제거 → `PointerLock` 시점 회전, `WASD`/`Shift`/`Space`/`E`/`Q`/`B`/`TAB` 입력 상태 관리, 좌클릭 홀드 스윙 바인딩 |
| **`src/game.js`** | **전면 개편** | 고정 모탕 스폰 제거 → `player`(위치·시선·속도·운반 인벤토리), `trees[]`(서 있는 나무), `trunks[]`(쓰러진 원목), `rounds[]`(토막), `woodPieces[]`(땔감), `worldProps[]`(돌·고철·가스통·보급상자) 실물 엔티티 관리 |
| **`src/render.js`** | **대폭 개편** | 기존 `createWedgeGeometry`, `SnowGrid` 96×96 높이맵, 매트 `PALETTE`·조명·안개는 **재활용**하되, 1인칭 카메라 동기화 + 오른손 도끼/운반 뷰모델 + 서 있는 나무/쓰러짐/원목/토막 메시 + 크로스헤어 레이캐스트 하이라이트 추가 |
| **`src/ui.js`** | **부분 개편** | 기존 Boxless 좌상단·3탭 드로어 유지 + 화면 중앙 크로스헤어 & 컨텍스트 프롬프트, 우하단 운반 적재량 HUD, PointerLock 진입 오버레이 추가 |

---

## 2. 핵심 1인칭 상태 구조 (`src/game.js`)

```javascript
export function createInitialState() {
  return {
    version: '0.2.0-fps',
    elapsedSec: 0,
    resources: { firewood: 0, resin: 0, scrap: 0, steel: 0 },

    // 1인칭 플레이어 상태
    player: {
      x: 0.4, y: 0, z: 3.4,        // 초기 스폰: 모닥불 앞마당
      vx: 0, vy: 0, vz: 0,
      yaw: Math.PI, pitch: -0.08,  // 모닥불·설산 방향을 바라봄
      onGround: true,
      carryTrunks: [],             // 어깨에 멘 원목 배열 ({ tier })
      carryFirewood: [],           // 팔/바구니에 안은 땔감 배열 ({ tier, fuel, isCrit })
      swingCooldown: 0,
      targetInfo: null,            // 크로스헤어가 조준 중인 대상 정보 (UI 프롬프트용)
    },

    // 열원 5단계 상태
    hearth: {
      stage: 1,
      currentFuel: 35,
      overdriveGauge: 0,
      heatWaveTimer: 0,
      yardStonesCollected: 0,      // Stage 2 개축 조건 (0/3)
      beacons: [],                 // { id, x, z, radius }
    },

    // 월드 실물 엔티티 (Milestone 1 핵심)
    entities: {
      trees: [],       // { id, x, z, tier, hp, maxHp, state: 'standing'|'falling', fallProgress, fallDir }
      trunks: [],      // { id, x, z, rotY, tier, roundsLeft, hp, maxHp }
      rounds: [],      // { id, x, z, tier, hp, maxHp, grainAngle, onBlock }
      woodPieces: [],  // { id, x, y, z, vx, vy, vz, tier, fuel, isCrit, state: 'ground'|'tossed' }
      props: [],       // { id, type: 'stone'|'scrap'|'canister'|'crate', x, z, hp, maxHp, revealed, collected }
    },

    world: {
      unlockedZone: 1,
      thawRatio: 0,
      blizzardTimer: 240,
      blizzardActive: false,
      dozerTargetZone: 3,
    },

    upgrades: {
      axe_power: 0, split_tier: 0, haul_capacity: 0, boot_speed: 0, charge_mastery: 0,
      heat_output: 0, heat_radius: 0, overdrive_charge: 0, beacon_cap: 0,
      tree_regrow: 0, auto_wedge: 0, auto_cart: 0, dozer_power: 0,
    },
    relics: [],
  };
}
```

---

## 3. 1인칭 물리 이동 & 상호작용 규칙 (`PlayerController`)

1. **이동 및 깊은 눈 충돌 처리:**
   - 매 프레임 `WASD` 입력을 플레이어 `yaw` 기준 전/후/좌/우 벡터로 변환한다.
   - 다음 예정 위치 `(nx, nz)`의 `SnowGrid` 적설 깊이 `snowDepth`를 조회한다:
     - `snowDepth >= 0.72m`이면 해당 축 이동을 막고(X/Z 축 분리 슬라이딩 충돌 처리로 벽에 부드럽게 미끄러짐), 크로스헤어 하단에 `"눈이 너무 깊습니다 — 화력을 높여 녹이세요"` 힌트를 1초간 표시한다.
     - `0.18m < snowDepth < 0.72m`이면 `getSnowSpeedMultiplier(snowDepth)`로 속도를 감속한다.
   - 지면 고도는 `getGroundElevation(x, z) + Math.min(snowDepth, 0.35)`를 부드럽게 추적하며 `Space` 점프와 중력을 적용한다.
2. **크로스헤어 레이캐스트 (`reach = 3.4m`):**
   - 매 프레임 카메라 정중앙(`NDC (0, 0)`)에서 사거리 `3.4m` 레이캐스트를 수행해 가장 가까운 상호작용 대상을 찾는다.
   - 우선순위: `열원(땔감 소지 시 투입)` > `모탕(원목/토막 배치 및 분할)` > `쓰러진 원목/토막/땔감` > `서 있는 나무` > `노출된 돌/고철/가스통/보급상자`.
   - 모탕 위가 아니더라도 바닥에 있는 토막을 조준하고 `[좌클릭]`하면 분할이 가능하되, **모탕 위에 올려 분할하면 결 크리티컬 보너스 확률/배율(+25%)**이 붙도록 해 모탕의 존재 의의를 살린다.

---

## 4. ESM 캐시 & 자동 검증 명세 (`test/`)

1. **ESM 캐시 버전 통일:**
   - 리빌드 시 `index.html` 및 모든 `src/**/*.js`의 `import` 쿼리 버전을 `?v=3`으로 일괄 갱신한다.
2. **`test/qa.mjs` (1인칭 E2E 검증 기준):**
   - 로드 시 `console.error` / `pageerror` **0건**.
   - 프로그래밍 API(`window.__SNOWBOUND__.game`) 또는 키보드 시뮬레이션으로:
     1. `WASD` 이동 시 `player.x / player.z` 좌표 변화 및 깊은 눈벽(`>= 0.72m`) 차단 확인.
     2. 서 있는 나무 타격 → 쓰러져 `trunks` 생성 → `[E]` 원목 들기/놓기 → 토막 내기(`rounds`) → 땔감 분할(`woodPieces`) → `[E]` 땔감 들기 → 열원 투입 시 `currentFuel`과 `resources.firewood` 동시 증가 확인.
     3. 연료 증가 후 `SnowGrid` 해빙 반경 확장 및 `thawRatio` 증가 확인.
     4. `[TAB]` 드로어 열기/구매 및 `localStorage` 저장·복원 확인.
3. **`test/balance-sim.mjs`:**
   - 1인칭 이동·운반·벌목·분할·투입 사이클 시간을 반영한 시뮬레이터로 `Zone 2 (25~35분)`, `Stage 4 용광로 (70~90분)`, `100% 산문 탈출 (120~180분)` 페이싱을 검증한다.
