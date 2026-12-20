#!/usr/bin/env bash
# Publish projects/ai-chatroom from the AI_Work monorepo to the public GitHub repo.
# The monorepo history keeps the owner's real commit email, so the split history is
# rewritten to the GitHub noreply address before pushing. The rewrite is deterministic,
# so each run produces the same commits as the last one and the push stays fast-forward.
#
# Usage (from anywhere inside AI_Work):  bash projects/ai-chatroom/scripts/push-github.sh [--force]
# DRY_RUN=1 shows the rewritten commits without pushing.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

PREFIX=projects/ai-chatroom
REMOTE=ai-chatroom
BRANCH=ai-chatroom-publish
PRIVATE_EMAIL=$(git config user.email)   # the monorepo commit email; never written to a file
PUBLIC_EMAIL=366991572+ksy8624@users.noreply.github.com

[ -n "$PRIVATE_EMAIL" ] || { echo "git user.email is not set" >&2; exit 1; }
sha=$(git subtree split --prefix="$PREFIX")
url=$(git remote get-url "$REMOTE")

# Rewrite in a throwaway clone so the monorepo's working tree and refs are never touched.
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
git branch -f "$BRANCH" "$sha"
git clone -q --no-local --single-branch --branch "$BRANCH" . "$tmp/r"
git branch -D "$BRANCH" >/dev/null
cd "$tmp/r"
FILTER_BRANCH_SQUELCH_WARNING=1 git filter-branch -f --env-filter "
  [ \"\$GIT_AUTHOR_EMAIL\" = \"$PRIVATE_EMAIL\" ] && export GIT_AUTHOR_EMAIL=\"$PUBLIC_EMAIL\"
  [ \"\$GIT_COMMITTER_EMAIL\" = \"$PRIVATE_EMAIL\" ] && export GIT_COMMITTER_EMAIL=\"$PUBLIC_EMAIL\"
  true" --tree-filter "
  grep -rlF --exclude-dir=.git '$PRIVATE_EMAIL' . | while read -r f; do sed -i 's/$PRIVATE_EMAIL/$PUBLIC_EMAIL/g' \"\$f\"; done
  true" "$BRANCH" >/dev/null

if git log "$BRANCH" -p --format='%ae%n%ce%n%B' | grep -qiF "$PRIVATE_EMAIL"; then
  echo "private email still present; not pushing" >&2; exit 1
fi
[ "${DRY_RUN:-}" = 1 ] && { git log "$BRANCH" --format='%h %ae %ce %s'; echo "dry run: not pushed"; exit 0; }

git push ${1:-} "$url" "$BRANCH:main"
echo "pushed $(git rev-parse --short "$BRANCH") (monorepo split ${sha:0:7}) to $REMOTE/main"
