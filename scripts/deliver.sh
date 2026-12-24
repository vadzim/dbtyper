#!/usr/bin/env bash
# Delivers the current branch to the integration branch (#418): under one lock, fetch, check out the integration branch
# (detached), merge the feature branch into it with `--no-ff` (always a merge commit, never a fast-forward of plain
# commits, never a rebase), run `npm run test:fast` (plus the test files the merge touches and DELIVER_TESTS) on that merge commit, and push exactly that commit
# only when it exited 0 and printed `fast: ok ...`. The full `npm run gate` is the test loop's, not the delivery's. The lock keeps the integration branch from moving between the test and the push;
# if the push is rejected anyway, merge the integration branch into the feature branch, and run the script again.
# Run it from the clean worktree of the feature branch; the worktree returns to that branch when the script ends.
#   bash scripts/deliver.sh ["merge commit message"]
# Env: DELIVER_TARGET (default sqlite-pg/main-track), DELIVER_LOCK (default ~/.cache/dbtyper-deliver.lock),
#      DELIVER_DRY=1 (do everything but the push), DELIVER_TESTS (extra files for test:fast; the touched test/**/*.ts are found by the script).
set -euo pipefail

target="${DELIVER_TARGET:-sqlite-pg/main-track}"
lock="${DELIVER_LOCK:-${XDG_CACHE_HOME:-$HOME/.cache}/dbtyper-deliver.lock}"
if [ -z "${DELIVER_LOCKED:-}" ]; then
	mkdir -p "$(dirname "$lock")"
	DELIVER_LOCKED=1 exec flock "$lock" bash "$0" "$@"
fi

feature="$(git symbolic-ref --short HEAD)"
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
	echo "deliver: the worktree has uncommitted changes; commit them first" >&2
	exit 2
fi
git fetch -q origin
trap 'git checkout -q "$feature"' EXIT
git checkout -q --detach "origin/$target"
git merge --no-ff -m "${1:-Merge $feature}" "$feature"

export GATE_BASE="origin/$target"
mkdir -p .logs
# The merge may bring a newer lockfile than this worktree's node_modules was installed from.
if ! git diff --quiet "$feature" HEAD -- ':(glob)**/package-lock.json'; then
	echo "deliver: npm ci (lockfile changed)"
	npm ci >.logs/deliver-ci.log 2>&1 || { tail -20 .logs/deliver-ci.log >&2; exit 1; }
fi
# Every test file the merge adds or changes (tests and helpers, not *.skip.ts) is type-checked by test:fast.
touched="$(git diff --name-only --diff-filter=AM HEAD^1 HEAD -- ':(glob)test/**/*.ts' ':(exclude,glob)test/**/*.skip.ts' | tr '\n' ' ')"
fast_rc=0
# shellcheck disable=SC2086
npm run --silent test:fast -- $touched ${DELIVER_TESTS:-} >.logs/deliver-fast.log 2>&1 || fast_rc=$?
cat .logs/deliver-fast.log
final="$(sed -n '$p' .logs/deliver-fast.log)"
if [ "$fast_rc" -ne 0 ] || [[ "$final" != "fast: ok "* ]]; then
	exit 1
fi

git fetch -q origin
if [ "$(git rev-parse "origin/$target")" != "$(git rev-parse HEAD^1)" ]; then
	echo "deliver: origin/$target moved during the tests; run the script again" >&2
	exit 3
fi
if [ -n "${DELIVER_DRY:-}" ]; then
	echo "deliver: dry run, not pushing $(git rev-parse --short HEAD)"
else
	git push origin "HEAD:$target"
	echo "deliver: pushed $(git rev-parse --short HEAD) to $target"
fi
echo "$final"
