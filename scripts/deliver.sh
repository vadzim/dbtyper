#!/usr/bin/env bash
# Delivers the current branch to the integration branch (#418): under one lock, fetch, merge the integration branch
# in (no fast-forward, never a rebase), run `npm run gate`, and push HEAD only when the gate printed `gate: ok ...`.
# The lock keeps the integration branch from moving between the gate and the push. If the push is rejected (it moved
# anyway) nothing is lost: run the script again. Run it from the clean worktree of the branch to deliver.
#   bash scripts/deliver.sh ["merge commit message"]
# Env: DELIVER_TARGET (default sqlite-pg/main-track), DELIVER_LOCK (default ~/.cache/dbtyper-deliver.lock),
#      DELIVER_DRY=1 (do everything but the push), GATE_WRAP / GATE_BASE / GATE_ALL (see docs/TESTING.md).
set -euo pipefail

target="${DELIVER_TARGET:-sqlite-pg/main-track}"
lock="${DELIVER_LOCK:-${XDG_CACHE_HOME:-$HOME/.cache}/dbtyper-deliver.lock}"
if [ -z "${DELIVER_LOCKED:-}" ]; then
	mkdir -p "$(dirname "$lock")"
	DELIVER_LOCKED=1 exec flock "$lock" bash "$0" "$@"
fi

if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
	echo "deliver: the worktree has uncommitted changes; commit them first" >&2
	exit 2
fi
git fetch -q origin
export GATE_BASE="origin/$target"
git merge --no-ff -m "${1:-Merge origin/$target}" "origin/$target"

mkdir -p .logs
npm run --silent gate | tee .logs/deliver-gate.log
final="$(tail -n 1 .logs/deliver-gate.log)"
case "$final" in
"gate: ok "*) ;;
*) exit 1 ;;
esac

git fetch -q origin
if [ "$(git rev-parse "origin/$target")" != "$(git merge-base "origin/$target" HEAD)" ]; then
	echo "deliver: origin/$target moved during the gate; run the script again" >&2
	exit 3
fi
if [ -n "${DELIVER_DRY:-}" ]; then
	echo "deliver: dry run, not pushing $(git rev-parse --short HEAD)"
else
	git push origin "HEAD:$target"
	echo "deliver: pushed $(git rev-parse --short HEAD) to $target"
fi
echo "$final"
