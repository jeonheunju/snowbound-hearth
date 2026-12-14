/**
 * SNOWBOUND HEARTH — Ch.1 라디오 블랙박스 기록 7편 (순수 데이터)
 *
 * - lines: 자막 바에 뜨는 2~3줄. 해금 조건은 GameSimulation._updateBlackbox 에 있다.
 * - photoPath: 단말기 기록 보관함에서 함께 보여 주는 현장 사진 (없으면 글만). 여기서는 경로 문자열만 갖는다.
 * - clue: 아직 못 찾았을 때 단말기가 알려 주는 짧은 안내. target이 있으면 방향과 거리를 붙인다.
 */

export const BLACKBOX_LOGS = Object.freeze([
  {
    id: 'log_01_wake',
    title: '기상',
    photoPath: 'assets/story/log_bunker_seal.webp',
    lines: ['…치직. 여기는 제1 지열 대피소. 벙커 해치 개방 확인.', '보일러는 아직 살아 있다. 불똥을 굴려 주변 눈부터 치워 주기 바란다.'],
    clue: '주파수를 맞추는 중. 잠시 기다린다',
    target: null,
  },
  {
    id: 'log_02_first_deposit',
    title: '해빙 계획',
    photoPath: 'assets/story/log_outpost_before.webp',
    lines: ['보일러 압력 상승 확인. 대동결 직전에 세운 ‘해빙 계획’의 첫 번째 장비다.', '설계대로라면 눈 녹인 물만으로 계속 돌아간다. 그 말이 맞았군.'],
    clue: '눈을 녹여 모은 물을 보일러에 붓는다',
    target: 'boiler',
  },
  {
    id: 'log_03_first_thaw',
    title: '눈 아래의 것들',
    photoPath: 'assets/story/log_buried_machines.webp',
    lines: ['녹여 보니 멀쩡한 부품이다. 이 눈 밑에 전부 그대로 묻혀 있다는 뜻이다.', '서두를 것 없다. 하나씩 캐서, 하나씩 녹이면 된다.'],
    clue: '얼어붙은 부품을 캐서 해동로에 넣는다',
    target: 'furnace',
  },
  {
    id: 'log_04_hammer',
    title: '표준 해빙 해머',
    lines: ['정비공 표준 지급품, 해빙 해머. 복구 기록 남긴다.', '손잡이가 좀 탔지만 열은 잘 돈다. 이제 맨손으로 때릴 일은 없겠다.'],
    clue: '고철을 모아 생존자 정비대에서 열기 망치를 되살린다',
    target: 'survivor',
  },
  {
    id: 'log_06_bridge_clue',
    title: '보급대의 마지막 무전',
    photoPath: 'assets/story/log_bridge_convoy.webp',
    lines: ['…들리나. 여기는 철도 보급대. 목교는 건넜다. 선로가 눈에 묻혀 더는 못 간다.', '짐은 두고 간다. 누구든 길을 열면, 가져다 써라.'],
    clue: '목교 쪽에서 끊긴 무전이 잡힌다',
    target: 'bridge',
  },
  {
    id: 'log_07_ch1_cleared',
    title: '정비 구역 확보',
    lines: ['제1 정비 구역, 해빙 완료. 이 근처는 이제 우리 땅이다.', '잠깐. 협곡 쪽에서 약한 신호가 잡힌다. 자동 송신이 아니다… 사람 목소리다.'],
    clue: '정비 구역의 눈을 마저 녹인다',
    target: null,
  },
  {
    id: 'log_05_first_machine',
    title: '첫 번째 기계',
    photoPath: 'assets/story/log_buried_machines.webp',
    lines: ['소형 장비 1호, 작동 확인. 별것 아닌 도구지만 시작은 늘 이런 것부터다.', '하나씩 되살리다 보면 전초기지도 넓어지겠지.'],
    clue: '기계 공학대에서 소형 기계를 하나 만든다',
    target: 'workshop',
  },
]);

export const BLACKBOX_LOG_IDS = Object.freeze(BLACKBOX_LOGS.map((l) => l.id).sort());
const LOG_BY_ID = new Map(BLACKBOX_LOGS.map((l) => [l.id, l]));

export function getBlackboxLog(id) {
  return LOG_BY_ID.get(id) || null;
}

/** 아직 못 찾은 첫 기록 (위 배열 순서). 모두 찾았으면 null */
export function getNextBlackboxLog(unlocked) {
  return BLACKBOX_LOGS.find((l) => !unlocked.includes(l.id)) || null;
}

const COMPASS = ['북쪽', '북동쪽', '동쪽', '남동쪽', '남쪽', '남서쪽', '서쪽', '북서쪽'];

/** 월드 방향 -> 8방위 이름 (북쪽 = -Z, 동쪽 = +X) */
export function getCompassLabel(dx, dz) {
  const a = Math.atan2(dx, -dz);
  return COMPASS[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8];
}
