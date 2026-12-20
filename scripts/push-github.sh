#!/usr/bin/env bash
# Publish projects/ai-chatroom from the AI_Work monorepo to the public GitHub repo.
# The monorepo history keeps the owner's real commit email, so the split history is
# rewritten to the GitHub noreply address before pushing. The rewrite is deterministic,
# so each run produces the same commits as the last one and the push stays fast-forward.
#
# Usage (from anywhere inside AI_Work):  bash projects/ai-chatroom/scripts/push-github.sh [--force]
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

PREFIX=projects/ai-chatroom
REMOTE=ai-chatroom
BRANCH=ai-chatroom-publish
PRIVATE_EMAIL=366991572+ksy8624@users.noreply.github.com
PUBLIC_EMAIL=366991572+ksy8624@users.noreply.github.com

sha=$(git subtree split --prefix="$PREFIX")
git branch -f "$BRANCH" "$sha"
FILTER_BRANCH_SQUELCH_WARNING=1 git filter-branch -f --env-filter "
  [ \"\$GIT_AUTHOR_EMAIL\" = \"$PRIVATE_EMAIL\" ] && export GIT_AUTHOR_EMAIL=\"$PUBLIC_EMAIL\"
  [ \"\$GIT_COMMITTER_EMAIL\" = \"$PRIVATE_EMAIL\" ] && export GIT_COMMITTER_EMAIL=\"$PUBLIC_EMAIL\"
  true" "$BRANCH" >/dev/null

if git log "$BRANCH" --format='%ae%n%ce%n%b' | grep -qi "$PRIVATE_EMAIL"; then
  echo "private email still present; not pushing" >&2; exit 1
fi

git push ${1:-} "$REMOTE" "$BRANCH:main"
git branch -D "$BRANCH" >/dev/null
git update-ref -d "refs/original/refs/heads/$BRANCH" 2>/dev/null || true
echo "pushed $(git rev-parse --short "$sha") (monorepo split) to $REMOTE/main"
