/**
 * SNOWBOUND HEARTH — Shared World Landmark & Near-Rock Colliders (THREE-free, Pure Math)
 *
 * - Node.js Headless QA(test/qa.mjs)와 브라우저 Three.js(environment.js / player.js / game.js / contraptions.js)가
 *   100% 동일한 랜드마크 OBB/원형 콜라이더 및 근거리 바위 좌표를 공유한다.
 * - 거점 Outpost 01(벙커 해치·투입구·해동로·자재 랙·격납고·작업대·무전기), 옛 폐광 좌/우 바위 기둥 & 후면 암벽, 산림 관리소, 원경 산문 협곡 기둥/접지 바위/빙벽,
 *   계곡 목교 양쪽 난간 기둥(중앙 통행로는 개방!), 근거리 알프스 바위(반경 23~105m)를 포함한다.
 */

import { OUTPOST, WORLD } from '../config.js?v=74';
import { TREASURE_LAYOUT } from '../entities/buriedTreasures.js?v=74';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const LANDMARK_EXCLUSIONS = Object.freeze([
  { pos: WORLD.bridgePos, r: 5.5 },
  { pos: WORLD.minePos, r: 6.5 },
  { pos: WORLD.outpostPos, r: 5.5 },
  { pos: WORLD.gatePos, r: 12.0 },
]);

/** 거점과 중앙 활동 공간(r < 19.5m) + 북쪽 시야 통로 + 랜드마크 + 18개 매립 보물 이격 판정 */
export function isBlockedScenerySpot(x, z, minTreasureDist = 8.0) {
  if (Math.hypot(x, z) < 19.5) return true;
  if (Math.abs(x) < 6.5 && z < 12 && z > -56) return true;
  for (let i = 0; i < LANDMARK_EXCLUSIONS.length; i++) {
    const lm = LANDMARK_EXCLUSIONS[i];
    if (Math.hypot(x - lm.pos.x, z - lm.pos.z) < lm.r) return true;
  }
  for (let i = 0; i < TREASURE_LAYOUT.length; i++) {
    const t = TREASURE_LAYOUT[i];
    if (Math.hypot(x - t.x, z - t.z) < minTreasureDist) return true;
  }
  return false;
}

/** 거점 바닥(격납고·해동로·벙커 앞) 안인지. 고철 더미와 코스 장치는 여기에 놓지 않는다 */
export function isOnOutpostFloor(x, z, margin = 0) {
  return [...OUTPOST.floors, OUTPOST.hatch].some(
    (f) => Math.abs(x - f.x) < f.w * 0.5 + margin && Math.abs(z - f.z) < f.d * 0.5 + margin
  );
}

let _cachedNearRocks = null;

/** 결정론적 근거리 설원 바위(반경 23~105m) 배치 목록 — environment.js 렌더링과 콜라이더가 100% 공유 */
export function getNearRockPlacements() {
  if (_cachedNearRocks) return _cachedNearRocks;
  const rng = mulberry32(20261288);
  const list = [];
  for (let i = 0; i < 48; i++) {
    const ang = (i / 48) * Math.PI * 2 + (rng() - 0.5) * 0.16;
    const dist = 23 + rng() * 82;
    const x = Math.cos(ang) * dist;
    const z = Math.sin(ang) * dist;
    if (isBlockedScenerySpot(x, z, 8.5)) continue;
    list.push({
      x,
      z,
      sx: 1.7 + rng() * 3.0,
      sy: 1.2 + rng() * 2.4,
      sz: 1.6 + rng() * 2.8,
      rotY: rng() * Math.PI * 2,
    });
  }
  _cachedNearRocks = Object.freeze(list);
  return _cachedNearRocks;
}

function makeObb(id, x, z, width, depth, yaw = 0) {
  const halfW = width * 0.5;
  const halfD = depth * 0.5;
  return {
    kind: 'obb',
    id,
    x,
    z,
    halfW,
    halfD,
    yaw,
    cosY: Math.cos(yaw),
    sinY: Math.sin(yaw),
    boundR: Math.hypot(halfW, halfD),
  };
}

function makeCircle(id, x, z, radius) {
  return {
    kind: 'circle',
    id,
    x,
    z,
    radius,
    boundR: radius,
  };
}

function localToWorld(ox, oz, yaw, lx, lz) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  // Three.js Y회전 규약: x' = lx * cos(y) + lz * sin(y), z' = -lx * sin(y) + lz * cos(y)
  return {
    x: ox + lx * c + lz * s,
    z: oz - lx * s + lz * c,
  };
}

let _cachedColliders = null;

/**
 * 거점과 랜드마크의 통과 불가 구조물 + 근거리 알프스 바위 공용 콜라이더 목록 반환
 */
export function getLandmarkColliders() {
  if (_cachedColliders) return _cachedColliders;

  const cols = [];

  // 1) Outpost 01 기계·작업대 (보일러 몸통은 화로 반경 hearth.colliderRadiusM 이 맡는다)
  for (const id of ['hatch', 'hopper', 'pipe', 'furnace', 'rack', 'survivor', 'workshop', 'crane', 'radio']) {
    const s = OUTPOST[id];
    cols.push(makeObb(`outpost01_${id}`, s.x, s.z, s.w, s.d, 0));
  }

  // 2) 격납고: 좌우 벽과 네 기둥만 막고 앞뒤는 열어 둔다
  const hg = OUTPOST.hangar;
  for (const side of [-1, 1]) {
    const wx = hg.x + side * hg.w * 0.5;
    const name = side < 0 ? 'left' : 'right';
    cols.push(makeObb(`outpost01_wall_${name}`, wx, hg.z, hg.wallThickM, hg.d, 0));
    for (const end of [-1, 1]) {
      cols.push(makeObb(`outpost01_post_${name}_${end < 0 ? 'rear' : 'front'}`, wx, hg.z + end * hg.d * 0.5, hg.postM, hg.postM, 0));
    }
  }

  // 3) 계곡 목교 (bridgePos): 중앙 통행로 개방, 양쪽 난간 기둥(x = ±2.05)만 얇게 막음
  cols.push(makeObb('bridge_rail_left', WORLD.bridgePos.x - 2.05, WORLD.bridgePos.z, 0.34, 4.4, 0));
  cols.push(makeObb('bridge_rail_right', WORLD.bridgePos.x + 2.05, WORLD.bridgePos.z, 0.34, 4.4, 0));

  // 4) 옛 폐광 입구 (minePos, yaw 0.55): 좌/우 바위 기둥 & 후면 암벽만 막고 정면 철길 입구는 노출
  const mineYaw = 0.55;
  const mineL = localToWorld(WORLD.minePos.x, WORLD.minePos.z, mineYaw, -1.5, 0.0);
  const mineR = localToWorld(WORLD.minePos.x, WORLD.minePos.z, mineYaw, 1.5, 0.0);
  const mineBack = localToWorld(WORLD.minePos.x, WORLD.minePos.z, mineYaw, 0.0, -0.75);
  cols.push(makeCircle('mine_rock_left', mineL.x, mineL.z, 1.45));
  cols.push(makeCircle('mine_rock_right', mineR.x, mineR.z, 1.45));
  cols.push(makeObb('mine_rear_wall', mineBack.x, mineBack.z, 4.2, 1.4, mineYaw));

  // 5) 산림 관리소 (outpostPos, yaw -0.58, 3.4 x 3.0m 회전 OBB)
  cols.push(makeObb('outpost', WORLD.outpostPos.x, WORLD.outpostPos.z, 3.4, 3.0, -0.58));

  // 6) 원경 산문 협곡 (gatePos): 좌/우 거대 기둥 + 양옆 접지 바위 + 중앙 만년설 빙벽
  cols.push(makeObb('gate_pillar_left', WORLD.gatePos.x - 7.2, WORLD.gatePos.z, 5.4, 5.4, 0));
  cols.push(makeObb('gate_pillar_right', WORLD.gatePos.x + 7.2, WORLD.gatePos.z, 5.4, 5.4, 0));
  cols.push(makeCircle('gate_flank_left', WORLD.gatePos.x - 11.4, WORLD.gatePos.z + 0.4, 4.2));
  cols.push(makeCircle('gate_flank_right', WORLD.gatePos.x + 11.4, WORLD.gatePos.z + 0.4, 4.2));
  cols.push(makeObb('gate_ice_wall', WORLD.gatePos.x, WORLD.gatePos.z + 0.2, 9.6, 3.2, 0));

  // 7) 근거리 알프스 바위(반경 23~105m) 원형 콜라이더
  const nearRocks = getNearRockPlacements();
  for (let i = 0; i < nearRocks.length; i++) {
    const rk = nearRocks[i];
    cols.push(makeCircle(`rock_${i}`, rk.x, rk.z, Math.max(rk.sx, rk.sz) * 0.78));
  }

  _cachedColliders = Object.freeze(cols);
  return _cachedColliders;
}

/**
 * 2D 원(cx, cz, radius)과 단일 OBB/원형 콜라이더의 침투량·외곽 법선 계산
 * 충돌이 없으면 null 반환.
 */
export function resolveCircleAgainstCollider(cx, cz, radius, col) {
  const dx = cx - col.x;
  const dz = cz - col.z;
  const maxD = col.boundR + radius;
  if (dx * dx + dz * dz >= maxD * maxD) return null;

  if (col.kind === 'circle') {
    const dist = Math.hypot(dx, dz);
    const minDist = col.radius + radius;
    if (dist >= minDist) return null;
    const nx = dist > 1e-5 ? dx / dist : 0;
    const nz = dist > 1e-5 ? dz / dist : 1;
    const pen = minDist - dist;
    return { pushX: nx * pen, pushZ: nz * pen, nx, nz, pen, collider: col };
  }

  // OBB: 월드 상대 좌표를 로컬 좌표로 역회전 (R_y(-yaw))
  const lx = dx * col.cosY - dz * col.sinY;
  const lz = dx * col.sinY + dz * col.cosY;

  const clampedX = Math.max(-col.halfW, Math.min(col.halfW, lx));
  const clampedZ = Math.max(-col.halfD, Math.min(col.halfD, lz));
  const diffX = lx - clampedX;
  const diffZ = lz - clampedZ;
  const distSq = diffX * diffX + diffZ * diffZ;

  let localNx, localNz, pen;
  if (distSq > 1e-10) {
    if (distSq >= radius * radius) return null;
    const dist = Math.sqrt(distSq);
    localNx = diffX / dist;
    localNz = diffZ / dist;
    pen = radius - dist;
  } else {
    // 원 중심이 OBB 내부에 들어간 경우 가장 가까운 면으로 밀어냄
    const penX = col.halfW - Math.abs(lx) + radius;
    const penZ = col.halfD - Math.abs(lz) + radius;
    if (penX < penZ) {
      localNx = lx >= 0 ? 1 : -1;
      localNz = 0;
      pen = penX;
    } else {
      localNx = 0;
      localNz = lz >= 0 ? 1 : -1;
      pen = penZ;
    }
  }

  // 로컬 법선을 월드 좌표로 정회전 (R_y(+yaw))
  const nx = localNx * col.cosY + localNz * col.sinY;
  const nz = -localNx * col.sinY + localNz * col.cosY;
  return { pushX: nx * pen, pushZ: nz * pen, nx, nz, pen, collider: col };
}

/** 랜드마크/근거리 바위와 겹치는 첫 콜라이더 반환 (장치 배치 차단·이동 사전 체크용) */
export function findBlockingLandmark(cx, cz, radius) {
  const cols = getLandmarkColliders();
  for (let i = 0; i < cols.length; i++) {
    const hit = resolveCircleAgainstCollider(cx, cz, radius, cols[i]);
    if (hit) return hit;
  }
  return null;
}

/**
 * 원형 엔티티(플레이어/눈덩이)를 모든 랜드마크·바위 외곽으로 부드럽게 분리.
 * 반환: { x, z, hits } (hits: 충돌한 법선·콜라이더 배열)
 */
export function resolveCircleAgainstLandmarks(x, z, radius) {
  const cols = getLandmarkColliders();
  let cx = x;
  let cz = z;
  const hits = [];

  for (let pass = 0; pass < 2; pass++) {
    let moved = false;
    for (let i = 0; i < cols.length; i++) {
      const hit = resolveCircleAgainstCollider(cx, cz, radius, cols[i]);
      if (!hit) continue;
      cx += hit.pushX;
      cz += hit.pushZ;
      hits.push(hit);
      moved = true;
    }
    if (!moved) break;
  }
  return { x: cx, z: cz, hits };
}
