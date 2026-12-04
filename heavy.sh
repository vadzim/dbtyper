#!/bin/sh
# dbtyper heavy-command gate: 2 slots, lowest priority (thermal-guard service handles overheating, 2026-12-02).
# Usage: ~/work/dbtyper/heavy <cmd> [args...]. Slot 2 is tried first without waiting; otherwise wait on slot 1.
exec 9>"$HOME/.cache/dbtyper-heavy-2.lock"
if flock -n 9; then nice -n 19 "$@"; exit $?; fi
exec 9>&-
exec flock "$HOME/.cache/dbtyper-heavy.lock" nice -n 19 "$@"
