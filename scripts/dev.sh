#!/usr/bin/env bash
# Run the full frontend dev stack in one terminal: console, member, the mock
# server, and a watch build of every workspace package. Package changes get
# picked up by the apps automatically, no manual rebuild/restart needed.
set -uo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WEB_DIR="$ROOT_DIR/web"

pids=()

# Recursively kill a process and its descendants, by PID (not process group) —
# pnpm detaches its script child into its own process group, so a plain
# `kill 0` / process-group signal never reaches vite.
kill_tree() {
	local pid="$1" child
	for child in $(pgrep -P "$pid" 2>/dev/null); do
		kill_tree "$child"
	done
	kill "$pid" 2>/dev/null
}

cleanup() {
	trap - EXIT INT TERM
	echo
	echo "Stopping dev stack..."
	for pid in ${pids[@]+"${pids[@]}"}; do
		kill_tree "$pid"
	done
}
trap cleanup EXIT INT TERM

# label, ANSI color, working dir, command...
run() {
	local label="$1" color="$2" dir="$3"
	shift 3
	(
		cd "$dir"
		exec "$@"
	) > >(while IFS= read -r line; do printf '%b[%s]%b %s\n' "$color" "$label" $'\033[0m' "$line"; done) 2>&1 &
	pids+=("$!")
}

MAGENTA=$'\033[0;35m'
YELLOW=$'\033[0;33m'
GREEN=$'\033[0;32m'
BLUE=$'\033[0;34m'

run "packages"    "$MAGENTA" "$WEB_DIR" pnpm exec tsc --build --watch --preserveWatchOutput
run "mock-server" "$YELLOW"  "$WEB_DIR" pnpm --filter mock-server dev
run "console"     "$GREEN"   "$WEB_DIR" pnpm --filter console dev -- --port 5173 --strictPort
run "member"      "$BLUE"    "$WEB_DIR" pnpm --filter member dev -- --port 5174 --strictPort

wait
