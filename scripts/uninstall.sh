#!/usr/bin/env bash
# Fluxing uninstaller. Unofficial, not affiliated with Fluxer.
# Usage: scripts/uninstall.sh [--all] [--dry-run] [FLUXER_DIR...]
#          In a terminal, a menu lets you choose the Fluxer installs to remove
#          Fluxing from (Up/Down: move, Space: select, Enter: confirm); --all
#          skips it. The original app is put back in each one chosen. When no
#          install keeps Fluxing, Fluxing, every extension and their settings go.
#        scripts/uninstall.sh --extension ID   removes one extension; Fluxing goes too when no extension is left
set -euo pipefail

HERE="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
ROOT="$(dirname "$HERE")"
SYSTEM_DIR="/usr/local/lib/fluxing"
HOOK="/etc/pacman.d/hooks/fluxing.hook"
LEGACY_SYSTEM_DIR="/usr/local/lib/fluxer-multiguild"
LEGACY_HOOK="/etc/pacman.d/hooks/fluxer-multiguild.hook"
DEFAULT_DIRS=(/usr/lib/fluxer /opt/fluxer /opt/Fluxer /opt/fluxer-bin /usr/lib/fluxer-canary /opt/fluxer-canary /opt/fluxer-canary-bin)
SHIM_MARKERS='fluxing-shim-v1|fluxer-multiguild-shim-v1'
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
STATE_HOME="${XDG_STATE_HOME:-$HOME/.local/state}"
CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
FLUXING_DIR="$DATA_HOME/fluxing"
LEGACY_PLUGIN_DIR="$DATA_HOME/fluxer-multiguild"

say() { printf '%s\n' "$*"; }
fail() { printf 'fluxing: %s\n' "$*" >&2; exit 1; }

has_shim() {
	[ -f "$1/resources/app.asar" ] && [ "$(stat -c %s "$1/resources/app.asar")" -lt 262144 ] && grep -aqE "$SHIM_MARKERS" "$1/resources/app.asar"
}
has_current_shim() {
	cmp -s "$1/resources/app.asar" "$ROOT/shim/app.asar"
}

# Drops the given directories from a dirs.list, and their lines from a pacman hook.
forget_dirs() {
	local list="$1" hook="$2"
	shift 2
	local dir
	for dir in "$@"; do
		if [ -f "$list" ]; then grep -vxF -- "$dir" "$list" >"$list.tmp" || true; mv -f "$list.tmp" "$list"; fi
		if [ -f "$hook" ]; then grep -vxF -- "Target = ${dir#/}/resources/app.asar" "$hook" >"$hook.tmp" || true; mv -f "$hook.tmp" "$hook"; fi
	done
}

# Puts the original app back in the given installs (as root when needed).
remove_shims() {
	local list
	list="$(mktemp)"
	printf '%s\n' "$@" >"$list"
	"$ROOT/system/apply.sh" --remove --list "$list" || true
	rm -f "$list"
}

if [ "${1:-}" = "--system" ]; then
	# Root part. With directories: only those. Without: every install Fluxing knows.
	shift
	[ "$(id -u)" -eq 0 ] || fail "--system must run as root."
	if [ "$#" -gt 0 ]; then
		remove_shims "$@"
		forget_dirs "$SYSTEM_DIR/dirs.list" "$HOOK" "$@"
		forget_dirs "$LEGACY_SYSTEM_DIR/dirs.list" "$LEGACY_HOOK" "$@"
	else
		[ -x "$SYSTEM_DIR/apply.sh" ] && "$SYSTEM_DIR/apply.sh" --remove
		[ -x "$LEGACY_SYSTEM_DIR/apply.sh" ] && "$LEGACY_SYSTEM_DIR/apply.sh" --remove
		rm -f "$SYSTEM_DIR/dirs.list" "$LEGACY_SYSTEM_DIR/dirs.list"
	fi
	# The systemd units (systems without pacman) follow the list: rewritten, or removed with an empty one.
	if [ -x "$SYSTEM_DIR/units.sh" ] && [ -f /etc/systemd/system/fluxing-shim.path ]; then
		if [ -s "$SYSTEM_DIR/dirs.list" ]; then "$SYSTEM_DIR/units.sh" write; else "$SYSTEM_DIR/units.sh" remove; fi
	fi
	# Nothing left to keep up to date: the hook and the helper files go.
	if [ ! -s "$SYSTEM_DIR/dirs.list" ]; then rm -f "$HOOK"; rm -rf "$SYSTEM_DIR"; fi
	if [ ! -s "$LEGACY_SYSTEM_DIR/dirs.list" ]; then rm -f "$LEGACY_HOOK"; rm -rf "$LEGACY_SYSTEM_DIR"; fi
	exit 0
fi

[ "$(id -u)" -ne 0 ] || fail "run the uninstall script as your normal user; it asks for sudo itself."

remove_extension() {
	local id="$1"
	case "$id" in '' | *[!a-z0-9-]*) echo "fluxing: bad extension id: $id" >&2; exit 1 ;; esac
	rm -rf "$FLUXING_DIR/extensions/$id" "$FLUXING_DIR/extensions/$id.old" "$FLUXING_DIR/extensions/$id.new"
	rm -f "$CONFIG_HOME"/fluxer*/"$id.json"
	echo "Extension $id removed."
}

# Removes Fluxing's own files: loader, extensions, logs, settings.
remove_everything() {
	local id
	for id in $(find "$FLUXING_DIR/extensions" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' 2>/dev/null); do
		id="${id%.old}"
		rm -f "$CONFIG_HOME"/fluxer*/"${id%.new}.json"
	done
	rm -rf "$FLUXING_DIR" "$STATE_HOME/fluxing" "$STATE_HOME/fluxer-multiguild"
	if [ -L "$LEGACY_PLUGIN_DIR" ]; then rm -f "$LEGACY_PLUGIN_DIR"; else rm -rf "$LEGACY_PLUGIN_DIR"; fi
	rm -f "$CONFIG_HOME"/fluxer*/fluxing.json "$CONFIG_HOME"/fluxer*/fluxing.loading "$CONFIG_HOME"/fluxer*/fluxer-multiguild.json "$CONFIG_HOME"/fluxer*/fluxer-multiguild.loading
}

choose_all=0
dry_run=0
args=()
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
	choose_all=1
fi
while [ "$#" -gt 0 ]; do
	case "$1" in
		--all) choose_all=1 ;;
		--dry-run | -n) dry_run=1 ;;
		-*) fail "unknown option: $1" ;;
		*) args+=("$1") ;;
	esac
	shift
done

# --- Banner: "UNINSTALL" in red over "FLUXING" in blue ---
banner() {
	local red='' blue='' dim='' bold='' reset=''
	if [ -t 1 ] && [ -z "${NO_COLOR:-}" ] && [ "${TERM:-dumb}" != "dumb" ]; then
		red=$'\033[38;5;203m' blue=$'\033[38;5;63m' dim=$'\033[90m' bold=$'\033[1m' reset=$'\033[0m'
	fi
	case "${LC_ALL:-${LC_CTYPE:-${LANG:-}}}" in
		*UTF-8* | *utf8* | *UTF8* | *utf-8*)
			printf '%s' "$red"
			printf '%s\n' \
				' ██    ██ ███    ██ ██ ███    ██ ███████ ████████  █████  ██      ██      ' \
				' ██    ██ ████   ██ ██ ████   ██ ██         ██    ██   ██ ██      ██      ' \
				' ██    ██ ██ ██  ██ ██ ██ ██  ██ ███████    ██    ███████ ██      ██      ' \
				' ██    ██ ██  ██ ██ ██ ██  ██ ██      ██    ██    ██   ██ ██      ██      ' \
				'  ██████  ██   ████ ██ ██   ████ ███████    ██    ██   ██ ███████ ███████ '
			printf '%s' "$blue"
			printf '%s\n' \
				' ███████ ██      ██    ██ ██   ██ ██ ███    ██  ██████ ' \
				' ██      ██      ██    ██  ██ ██  ██ ████   ██ ██      ' \
				' █████   ██      ██    ██   ███   ██ ██ ██  ██ ██   ███' \
				' ██      ██      ██    ██  ██ ██  ██ ██  ██ ██ ██    ██' \
				' ██      ███████  ██████  ██   ██ ██ ██   ████  ██████ '
			printf '%s' "$reset"
			;;
		*) printf '%s UNINSTALL %s%s FLUXING %s\n' "$red$bold" "$reset" "$blue$bold" "$reset" ;;
	esac
	printf ' %sunofficial extensions for Fluxer%s\n\n' "$dim" "$reset"
}

# --- The installs that have Fluxing ---
found=()
if [ "${#args[@]}" -gt 0 ]; then
	candidates=("${args[@]}")
else
	candidates=("${DEFAULT_DIRS[@]}")
	for list in "$SYSTEM_DIR/dirs.list" "$FLUXING_DIR/system/dirs.list" "$LEGACY_SYSTEM_DIR/dirs.list"; do
		[ -f "$list" ] || continue
		while IFS= read -r dir; do [ -n "$dir" ] && candidates+=("$dir"); done <"$list"
	done
fi
for dir in "${candidates[@]}"; do
	dir="$(readlink -f "$dir" 2>/dev/null || true)"
	[ -n "$dir" ] && has_shim "$dir" || continue
	known=0
	for other in "${found[@]}"; do [ "$other" = "$dir" ] && known=1; done
	[ "$known" -eq 1 ] || found+=("$dir")
done

banner
# shellcheck source=menu.sh
. "$HERE/menu.sh"

dirs=("${found[@]}")
if [ "${#found[@]}" -gt 0 ] && [ "$choose_all" -eq 0 ] && [ -t 0 ] && [ -t 1 ]; then
	choose_dirs "Where do you want to remove Fluxing from?"
	if [ "${#dirs[@]}" -eq 0 ]; then
		say "Nothing selected. Nothing was changed."
		exit 0
	fi
fi

# The installs that keep Fluxing: Fluxing's own files stay for them.
keep=()
for dir in "${found[@]}"; do
	chosen=0
	for picked_dir in "${dirs[@]}"; do [ "$picked_dir" = "$dir" ] && chosen=1; done
	[ "$chosen" -eq 1 ] || keep+=("$dir")
done
need_root=0
if [ -e "$SYSTEM_DIR" ] || [ -e "$HOOK" ] || [ -e "$LEGACY_SYSTEM_DIR" ] || [ -e "$LEGACY_HOOK" ]; then need_root=1; fi
for dir in "${dirs[@]}"; do [ -w "$dir/resources" ] || need_root=1; done

if [ "$dry_run" -eq 1 ]; then
	say "Dry run: nothing is changed. A real run would do this:"
	[ "${#found[@]}" -gt 0 ] || say "  - no Fluxer install has the shim"
	for dir in "${dirs[@]}"; do say "  - $dir: put the original app back"; done
	for dir in "${keep[@]}"; do say "  - $dir: not selected; Fluxing stays there"; done
	[ "$need_root" -eq 0 ] || say "  - ask for sudo once (the Fluxer install directory belongs to root)"
	if [ "${#keep[@]}" -eq 0 ]; then
		say "  - remove $FLUXING_DIR (Fluxing, every extension), the logs and the settings"
	else
		say "  - keep Fluxing's files and settings (still used by the installs above)"
	fi
	exit 0
fi

# 1. The original app back in the installs chosen.
if [ "${#dirs[@]}" -gt 0 ]; then
	if [ "$need_root" -eq 1 ]; then
		say "The original app goes back into the Fluxer install directory: root is needed once."
		if ! sudo "$HERE/uninstall.sh" --system "${dirs[@]}"; then
			say "Could not get root. Run: sudo $HERE/uninstall.sh --system ${dirs[*]}" >&2
			exit 3
		fi
	else
		remove_shims "${dirs[@]}"
	fi
	forget_dirs "$FLUXING_DIR/system/dirs.list" /dev/null "${dirs[@]}"
fi

# 2. Fluxing's own files, when no install keeps it.
if [ "${#keep[@]}" -gt 0 ]; then
	say ""
	say "Fluxing removed from: $(for dir in "${dirs[@]}"; do printf '%s ' "$(label_of "$dir")"; done)"
	say "Fluxing stays in: $(for dir in "${keep[@]}"; do printf '%s ' "$(label_of "$dir")"; done)"
	say "Restart Fluxer."
	exit 0
fi
remove_everything
say ""
say "Fluxing removed. Restart Fluxer."
