#!/bin/sh
# 이 PC에 main 푸시 시 Vercel 자동 배포 훅을 설치합니다. (먼저 npx vercel login 필요)
HOOKS="$(git rev-parse --git-path hooks)"
cp "$(git rev-parse --show-toplevel)/scripts/pre-push-hook.sh" "$HOOKS/pre-push"
chmod +x "$HOOKS/pre-push"
echo "설치 완료: $HOOKS/pre-push"
