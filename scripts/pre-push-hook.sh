#!/bin/sh
# git pre-push 훅: main을 푸시하면 그 커밋을 백그라운드로 Vercel에 배포합니다.
# 설치: sh scripts/install-deploy-hook.sh
REPO="$(git rev-parse --show-toplevel)"
LOG="$(git rev-parse --git-dir)/vercel-deploy.log"
while read local_ref local_sha remote_ref remote_sha; do
  if [ "$remote_ref" = "refs/heads/main" ] && [ "$local_sha" != "0000000000000000000000000000000000000000" ]; then
    echo "[vercel] $local_sha 배포 시작 (기록: $LOG)"
    ( echo "== $(date) $local_sha"; sh "$REPO/scripts/deploy-vercel.sh" "$local_sha" ) >> "$LOG" 2>&1 &
  fi
done
exit 0
