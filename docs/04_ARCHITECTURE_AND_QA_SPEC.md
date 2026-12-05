# [코드 아키텍처 · 최적화 · 자동 QA 명세서] SNOWBOUND HEARTH

본 문서는 *SNOWBOUND HEARTH*의 클린 ESM 모듈 구조, WebGL2 성능 최적화 전략, 그리고 `test/qa.mjs` 및 `test/balance-sim.mjs` 자동 검증 규격을 정의한다.

---

## 1. 프로젝트 디렉토리 & 모듈 책임 분리

```text
snowbound-hearth/
├── index.html               # 엔트리 HTML (Three.js ESM importmap, Boxless HUD 마운트)
├── style.css                # 초미니멀 HUD 및 3탭 단조 드로어 스타일
├── src/
│   ├── main.js              # 초기화, requestAnimationFrame 루프, 입력 바인딩
│   ├── config.js            # 카메라, 월드 좌표, 구역 경계, 색상 팔레트 상수
│   ├── game.js              # 핵심 게임 상태(State), 틱 업데이트, 충돌/분할/해빙/블리자드 로직
│   ├── render.js            # Three.js 씬, SnowGrid 버텍스 갱신, 분할 조각 물리, 파티클 풀
│   ├── ui.js                # HUD 수치 바인딩, 3탭 업그레이드 모달, 유물 3택/설비 지정 UI
│   ├── audio.js             # WebAudio 절차적 효과음 엔진
│   └── data/
│       ├── balance.js       # BALANCE 파라미터 + 모든 원본 수식 순수 함수 (Single Source of Truth)
│       └── upgrades.js      # 3탭 업그레이드 정의, 열원 5단계 개축 데이터, 유물 데이터
└── test/
    ├── qa.mjs               # Playwright/헤드리스 브라우저 기반 런타임 에러 및 핵심 루프 E2E 테스트
    └── balance-sim.mjs      # 120~180분 플레이타임 경제·해빙 페이싱 시뮬레이터
```

---

## 2. 핵심 데이터 구조 및 상태 설계 (`src/game.js`)

```javascript
export function createInitialState() {
  return {
    version: '0.1.0',
    elapsedSec: 0,
    // 자원 3종 (+ 강철 주괴)
    resources: {
      firewood: 0,
      resin: 0,
      scrap: 0,
      steel: 0,
    },
    // 열원 상태
    hearth: {
      stage: 1,              // 1: 모닥불 ~ 5: 증기 보일러
      currentFuel: 35,       // 시작 시 기본 불씨 보유
      overdriveGauge: 0,     // 0 ~ 100
      heatWaveTimer: 0,      // > 0 이면 폭염 발동 중
      beacons: [],           // { id, x, z, radius }
    },
    // 현재 모탕 위 통나무 상태
    choppingBlock: {
      logTier: 1,            // 1: 소나무 ~ 4: 거대 황금 고목
      isGoldenGiant: false,
      hp: 10,
      maxHp: 10,
      grainAngle: 0.4,       // 라디안 기준 나무결 각도
      aimAngle: 0.4,         // 현재 마우스 조준 각도
    },
    // 설산 해빙 및 구역 상태
    world: {
      unlockedZone: 1,       // 1 ~ 4
      thawRatio: 0,          // 0.0 ~ 1.0 (1.0 도달 시 산문 탈출 엔딩)
      blizzardTimer: 240,    // 다음 블리자드까지 남은 시간(초)
      blizzardActive: false,
      dozerTargetZone: 3,    // 플레이어가 지정한 불도저 작업 구역
    },
    // 업그레이드 레벨 맵
    upgrades: {
      axe_power: 0,
      split_tier: 0,
      crit_mastery: 0,
      magnet_radius: 0,
      heat_output: 0,
      heat_radius: 0,
      overdrive_charge: 0,
      beacon_cap: 0,
      tree_regrow: 0,
      auto_wedge: 0,
      auto_cart: 0,
      dozer_power: 0,
    },
    relics: [],
  };
}
```

---

## 3. Three.js 성능 최적화 & 안정성 규칙 (`src/render.js`)

1. **`SnowGrid` 버텍스 부분 업데이트:**
   - `96 × 96 = 9,216` 버텍스의 높이(`position.y`)와 색상(`color`)은 **해빙 반경 및 불도저 이동 경로 내부 셀만 Dirty Flag로 갱신**하고, 변경이 발생한 프레임에만 `geometry.attributes.position.needsUpdate = true`를 호출한다.
   - 법선 재계산(`computeVertexNormals`)은 매 프레임 호출하지 않고 `0.25초` 주기로 스로틀링해 60FPS를 안정적으로 유지한다.
2. **오브젝트 풀링 (GC 스파이크 방지):**
   - 모탕에서 쪼개져 튀어나가는 장작 조각(최대 120개)과 파티클(최대 600개)은 초기화 시 `InstancedMesh` 또는 고정 배열 풀로 미리 할당해 런타임 `new THREE.Mesh()` 및 메모리 누수를 원천 차단한다.
3. **ESM 버전 동기화:**
   - `index.html` 및 모든 `src/**/*.js` 내부의 로컬 `import` 경로에는 동일한 캐시 버스팅 쿼리(`?v=1`)를 유지하며, 파일 수정 시 전체 파일의 쿼리 버전을 일괄 갱신한다.

---

## 4. 자동 검증 스크립트 명세 (`test/`)

### 4.1 `test/qa.mjs` (기능 및 무결성 검증)
Milestone 2 완료 시점에 작성하며 다음 항목을 자동 검증한다:
1. 페이지 로드 시 `console.error` 및 `pageerror` **0건** 확인.
2. 모탕 클릭/드래그 입력 시 통나무 분할 발생 및 `firewood` 증가 확인.
3. 커서 이동(자석 흡입) 시 장작이 열원으로 투입되어 `hearth.currentFuel` 상승 및 주변 `SnowGrid` 해빙 진행률(`thawRatio`) 증가 확인.
4. 3탭 업그레이드 UI 오픈, 구매 가능 항목 클릭 시 자원 차감 및 레벨 반영 확인.
5. `localStorage` 저장 후 새로고침 시 상태 복원 무결성 확인.

### 4.2 `test/balance-sim.mjs` (120~180분 페이싱 검증)
`src/data/balance.js`의 순수 수식만을 `import`하여 헤드리스 고속 시뮬레이션을 수행한다:
- **검증 조건:**
  - 일반적인 플레이어 행동 패턴(초당 0.4회 분할 타격, 결 크리티컬 적중률 45%, 자원이 모이는 즉시 효율 순으로 업그레이드 구매)을 모사했을 때:
    - **Zone 2 진입:** `25 ~ 35분` 이내
    - **Stage 4 단조 용광로 개축:** `70 ~ 90분` 이내
    - **산문 만년설 빙벽 100% 해빙(엔딩):** `120 ~ 180분` 범위 내 도달 여부 출력 및 이탈 시 경고 반환.
