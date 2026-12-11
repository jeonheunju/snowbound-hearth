#!/bin/sh
# 지정한 커밋의 게임 파일만 모아 Vercel(https://snowbound-hearth.vercel.app)에 배포합니다.
# 이 PC에 로그인된 Vercel CLI를 쓰므로 토큰이 필요 없습니다.
# 사용: sh scripts/deploy-vercel.sh [커밋, 기본 HEAD]
set -e
REV="${1:-HEAD}"
REPO="$(git rev-parse --show-toplevel)"
OUT="$(mktemp -d)"
git -C "$REPO" archive "$REV" index.html style.css src assets | tar -x -C "$OUT"
rm -f "$OUT/assets/models/beaver_raw.glb"
export VERCEL_ORG_ID=team_Jf49ZqslzWbMvAwnOQtZwKfH
export VERCEL_PROJECT_ID=prj_FfdHd8btLYEnMO1Ghstan9i6ICDl
cd "$OUT"
npx --yes vercel@latest deploy --prod --yes
cd /
rm -rf "$OUT"
