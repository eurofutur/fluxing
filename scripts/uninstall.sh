#!/usr/bin/env bash
# Fluxing uninstaller.
# Usage: scripts/uninstall.sh                 removes Fluxing, every extension, and puts the original app back
#        scripts/uninstall.sh --extension ID  removes one extension; Fluxing goes too when no extension is left
set -euo pipefail

HERE="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
ROOT="$(dirname "$HERE")"
SYSTEM_DIR="/usr/local/lib/fluxing"
HOOK="/etc/pacman.d/hooks/fluxing.hook"
LEGACY_SYSTEM_DIR="/usr/local/lib/fluxer-multiguild"
LEGACY_HOOK="/etc/pacman.d/hooks/fluxer-multiguild.hook"
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
STATE_HOME="${XDG_STATE_HOME:-$HOME/.local/state}"
CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
FLUXING_DIR="$DATA_HOME/fluxing"
LEGACY_PLUGIN_DIR="$DATA_HOME/fluxer-multiguild"

if [ "${1:-}" = "--system" ]; then
	[ "$(id -u)" -eq 0 ] || { echo "fluxing: --system must run as root." >&2; exit 1; }
	[ -x "$SYSTEM_DIR/apply.sh" ] && "$SYSTEM_DIR/apply.sh" --remove
	[ -x "$LEGACY_SYSTEM_DIR/apply.sh" ] && "$LEGACY_SYSTEM_DIR/apply.sh" --remove
	rm -f "$HOOK" "$LEGACY_HOOK"
	rm -rf "$SYSTEM_DIR" "$LEGACY_SYSTEM_DIR"
	exit 0
fi

remove_extension() {
	local id="$1"
	case "$id" in '' | *[!a-z0-9-]*) echo "fluxing: bad extension id: $id" >&2; exit 1 ;; esac
	rm -rf "$FLUXING_DIR/extensions/$id" "$FLUXING_DIR/extensions/$id.old" "$FLUXING_DIR/extensions/$id.new"
	rm -f "$CONFIG_HOME"/fluxer*/"$id.json"
	echo "Extension $id removed."
}

if [ "${1:-}" = "--extension" ]; then
	shift
	while [ "$#" -gt 0 ]; do
		[ "$1" = "--extension" ] || remove_extension "$1"
		shift
	done
	left="$(find "$FLUXING_DIR/extensions" -mindepth 1 -maxdepth 1 -type d ! -name '*.old' ! -name '*.new' 2>/dev/null | wc -l)"
	if [ "$left" -gt 0 ]; then
		echo "Fluxing stays: $left other extension(s) installed. Restart Fluxer."
		exit 0
	fi
	echo "No extension left: removing Fluxing too."
fi

for apply in "$FLUXING_DIR/system/apply.sh" "$LEGACY_PLUGIN_DIR/system/apply.sh"; do
	if [ -x "$apply" ]; then "$apply" --remove; fi
done
if [ -e "$SYSTEM_DIR" ] || [ -e "$HOOK" ] || [ -e "$LEGACY_SYSTEM_DIR" ] || [ -e "$LEGACY_HOOK" ]; then
	if ! sudo "$HERE/uninstall.sh" --system; then
		echo "Could not get root. Run: sudo $HERE/uninstall.sh --system" >&2
		exit 3
	fi
fi
for id in $(find "$FLUXING_DIR/extensions" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' 2>/dev/null); do
	id="${id%.old}"
	rm -f "$CONFIG_HOME"/fluxer*/"${id%.new}.json"
done
rm -rf "$FLUXING_DIR" "$STATE_HOME/fluxing" "$STATE_HOME/fluxer-multiguild"
if [ -L "$LEGACY_PLUGIN_DIR" ]; then rm -f "$LEGACY_PLUGIN_DIR"; else rm -rf "$LEGACY_PLUGIN_DIR"; fi
rm -f "$CONFIG_HOME"/fluxer*/fluxing.json "$CONFIG_HOME"/fluxer*/fluxing.loading "$CONFIG_HOME"/fluxer*/fluxer-multiguild.json "$CONFIG_HOME"/fluxer*/fluxer-multiguild.loading
echo "Fluxing removed. Restart Fluxer."
