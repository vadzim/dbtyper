#!/bin/sh
# Reruns the named gate jobs: scripts/gate-only.sh JOB [JOB…]
[ $# -gt 0 ] || { echo "usage: scripts/gate-only.sh JOB [JOB…]" >&2; exit 2; }
GATE_ONLY=$(IFS=,; echo "$*")
export GATE_ONLY
exec npm run gate
