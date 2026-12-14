#!/usr/bin/env bash
# Fluxing installer. Unofficial, not affiliated with Fluxer.
# Usage: scripts/install.sh [--all] [--dry-run] [--extension EXT_DIR]... [FLUXER_DIR...]
#   FLUXER_DIR: a Fluxer install directory (the one that contains "resources/").
#   Without directories, the usual Linux locations are searched.
#   --extension EXT_DIR: also install the extension in EXT_DIR (a folder with a
#   manifest.json). An extension repository calls this script that way.
#   Fluxing itself (loader and shim) is installed only when it is missing or
#   older than this copy; --force-fluxing installs it anyway.
#   In a terminal, a menu lets you choose among the installs found
#   (Up/Down: move, Space: select, Enter: select, then confirm; q: cancel,
#   exit code 4). Nothing is selected at first. --all skips the menu.
#   The menu shows the app icons if the terminal can (kitty, Ghostty, Konsole,
#   WezTerm). FLUXING_IMAGES=none turns them off.
#   Without a terminal (run from another script), every install found is used.
#   --dry-run shows the menu and what would be done, and changes nothing.
set -euo pipefail

HERE="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
ROOT="$(dirname "$HERE")"
SYSTEM_DIR="/usr/local/lib/fluxing"
HOOK="/etc/pacman.d/hooks/fluxing.hook"
# Left by fluxer-multiguild 1.0, replaced by Fluxing.
LEGACY_SYSTEM_DIR="/usr/local/lib/fluxer-multiguild"
LEGACY_HOOK="/etc/pacman.d/hooks/fluxer-multiguild.hook"
DEFAULT_DIRS=(/usr/lib/fluxer /opt/fluxer /opt/Fluxer /opt/fluxer-bin /usr/lib/fluxer-canary /opt/fluxer-canary /opt/fluxer-canary-bin)
SHIM_MARKERS='fluxing-shim-v1|fluxer-multiguild-shim-v1'

say() { printf '%s\n' "$*"; }
fail() { printf 'fluxing: %s\n' "$*" >&2; exit 1; }

[ "$(uname -s)" = "Linux" ] || fail "this script is for Linux. On Windows, run scripts\install.ps1 (see the README)."

if [ "${1:-}" = "--system" ]; then
	# Root part: shim + what puts it back after a Fluxer update (a pacman hook,
	# or systemd units where there is no pacman). Called by the user part through sudo.
	shift
	[ "$(id -u)" -eq 0 ] || fail "--system must run as root."
	install -d -m 0755 "$SYSTEM_DIR"
	install -m 0755 "$ROOT/system/apply.sh" "$SYSTEM_DIR/apply.sh"
	install -m 0755 "$ROOT/system/units.sh" "$SYSTEM_DIR/units.sh"
	# An install that was chosen before and is not chosen now gets its original app back.
	if [ -f "$SYSTEM_DIR/dirs.list" ]; then "$SYSTEM_DIR/apply.sh" --remove >/dev/null; fi
	install -m 0644 "$ROOT/shim/app.asar" "$SYSTEM_DIR/app.asar"
	printf '%s\n' "$@" >"$SYSTEM_DIR/dirs.list"
	# fluxer-multiguild 1.0: the installs it had that are not chosen now get their original back.
	if [ -f "$LEGACY_SYSTEM_DIR/dirs.list" ]; then
		grep -vxF -f "$SYSTEM_DIR/dirs.list" "$LEGACY_SYSTEM_DIR/dirs.list" >"$SYSTEM_DIR/legacy.list" || true
		"$SYSTEM_DIR/apply.sh" --remove --list "$SYSTEM_DIR/legacy.list" >/dev/null || true
		rm -f "$SYSTEM_DIR/legacy.list"
	fi
	"$SYSTEM_DIR/apply.sh"
	rm -rf "$LEGACY_SYSTEM_DIR"
	rm -f "$LEGACY_HOOK"
	if command -v pacman >/dev/null 2>&1; then
		install -d -m 0755 "$(dirname "$HOOK")"
		{
			printf '# Fluxing: puts the shim back after a Fluxer package update.\n'
			printf '[Trigger]\nOperation = Install\nOperation = Upgrade\nOperation = Remove\nType = Path\n'
			for dir in "$@"; do printf 'Target = %s/resources/app.asar\n' "${dir#/}"; done
			printf '\n[Action]\nDescription = Re-applying the Fluxing shim...\nWhen = PostTransaction\nExec = %s/apply.sh\n' "$SYSTEM_DIR"
		} >"$HOOK"
		say "fluxing: pacman hook installed ($HOOK)"
	elif [ -d /run/systemd/system ]; then
		# No pacman: systemd watches the app archive instead (deb, rpm).
		"$SYSTEM_DIR/units.sh" write
		say "fluxing: systemd unit installed (fluxing-shim.path)"
	else
		say "fluxing: no pacman and no systemd here. After a Fluxer package update, run the install script again."
	fi
	exit 0
fi

[ "$(id -u)" -ne 0 ] || fail "run the install script as your normal user; it asks for sudo itself."

# 1. Options.
choose_all=0
dry_run=0
force_fluxing=0
args=()
extensions=()
while [ "$#" -gt 0 ]; do
	case "$1" in
		--all) choose_all=1 ;;
		--dry-run | -n) dry_run=1 ;;
		--force-fluxing) force_fluxing=1 ;;
		--extension)
			[ "$#" -ge 2 ] || fail "--extension needs a directory"
			extensions+=("$(readlink -f "$2")")
			shift
			;;
		-*) fail "unknown option: $1" ;;
		*) args+=("$1") ;;
	esac
	shift
done

# 2. Find the Fluxer installs.
found=()
if [ "${#args[@]}" -gt 0 ]; then candidates=("${args[@]}"); else candidates=("${DEFAULT_DIRS[@]}"); fi
for dir in "${candidates[@]}"; do
	dir="$(readlink -f "$dir" 2>/dev/null || true)"
	[ -n "$dir" ] || continue
	if [ -f "$dir/resources/app.asar" ]; then found+=("$dir"); fi
done
[ "${#found[@]}" -gt 0 ] || fail "no Fluxer install found. Pass its directory: scripts/install.sh /path/to/fluxer"

# A Node runtime for the manifest helper: Node, or else the Fluxer binary itself.
run_node() {
	if command -v node >/dev/null 2>&1; then
		node "$@"
		return
	fi
	local dir exe
	for dir in "${found[@]}"; do
		for exe in "$dir"/fluxer "$dir"/fluxer-canary "$dir"/Fluxer; do
			if [ -x "$exe" ]; then
				ELECTRON_RUN_AS_NODE=1 "$exe" "$@"
				return
			fi
		done
	done
	fail "no Node runtime found (install Node.js, or pass the Fluxer directory)."
}

has_shim() {
	[ "$(stat -c %s "$1/resources/app.asar")" -lt 262144 ] && grep -aqE "$SHIM_MARKERS" "$1/resources/app.asar"
}
has_current_shim() {
	cmp -s "$1/resources/app.asar" "$ROOT/shim/app.asar"
}

DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
FLUXING_DIR="$DATA_HOME/fluxing"
LEGACY_PLUGIN_DIR="$DATA_HOME/fluxer-multiguild"

# What is bundled here, what is installed.
IFS=$'\t' read -r _ bundled_version _ loader_files < <(run_node "$ROOT/tools/manifest.cjs" read "$ROOT/loader") || fail "the bundled loader is broken"
installed_version=""
if [ -f "$FLUXING_DIR/loader/manifest.json" ]; then
	IFS=$'\t' read -r _ installed_version _ _ < <(run_node "$ROOT/tools/manifest.cjs" read "$FLUXING_DIR/loader" 2>/dev/null) || installed_version=""
fi
update_loader=1
if [ -n "$installed_version" ] && [ "$force_fluxing" -eq 0 ]; then
	[ "$(run_node "$ROOT/tools/manifest.cjs" compare "$bundled_version" "$installed_version")" = "1" ] || update_loader=0
fi
ext_ids=()
ext_versions=()
ext_names=()
ext_files=()
for ext in "${extensions[@]}"; do
	IFS=$'\t' read -r id version name files < <(run_node "$ROOT/tools/manifest.cjs" read "$ext") || fail "bad extension in $ext"
	ext_ids+=("$id")
	ext_versions+=("$version")
	ext_names+=("$name")
	ext_files+=("$files")
done

# --- Banner ---
banner() {
	local blue='' dim='' bold='' reset=''
	if [ -t 1 ] && [ -z "${NO_COLOR:-}" ] && [ "${TERM:-dumb}" != "dumb" ]; then
		blue=$'\033[38;5;63m' dim=$'\033[90m' bold=$'\033[1m' reset=$'\033[0m'
	fi
	case "${LC_ALL:-${LC_CTYPE:-${LANG:-}}}" in
		*UTF-8* | *utf8* | *UTF8* | *utf-8*)
			printf '%s' "$blue"
			printf '%s\n' \
				' ███████ ██      ██    ██ ██   ██ ██ ███    ██  ██████ ' \
				' ██      ██      ██    ██  ██ ██  ██ ████   ██ ██      ' \
				' █████   ██      ██    ██   ███   ██ ██ ██  ██ ██   ███' \
				' ██      ██      ██    ██  ██ ██  ██ ██  ██ ██ ██    ██' \
				' ██      ███████  ██████  ██   ██ ██ ██   ████  ██████ '
			printf '%s' "$reset"
			;;
		*) printf '%s FLUXING %s\n' "$blue$bold" "$reset" ;;
	esac
	printf ' %sunofficial extensions for Fluxer · v%s%s\n' "$dim" "$bundled_version" "$reset"
	local i arrow='->'
	case "${LC_ALL:-${LC_CTYPE:-${LANG:-}}}" in *UTF-8* | *utf8* | *UTF8* | *utf-8*) arrow='→' ;; esac
	for i in "${!ext_ids[@]}"; do
		printf '\n %s%s%s %s%s%s %sv%s%s' "$blue" "$arrow" "$reset" "$bold" "${ext_names[i]}" "$reset" "$dim" "${ext_versions[i]}" "$reset"
	done
	[ "${#ext_ids[@]}" -eq 0 ] || printf '\n'
	printf '\n'
}
banner

# --- Menu (scripts/menu.sh) ---
# shellcheck source=menu.sh
. "$HERE/menu.sh"

dirs=("${found[@]}")
if [ "$choose_all" -eq 0 ] && [ -t 0 ] && [ -t 1 ]; then
	choose_dirs "Where do you want Fluxing?"
	if [ "${#dirs[@]}" -eq 0 ] && [ "$dry_run" -eq 0 ]; then
		say "Nothing selected. Nothing was changed. To remove Fluxing, run scripts/uninstall.sh"
		exit 0
	fi
fi

# The shim step runs when a chosen install lacks the current shim, when an
# install that has a shim is no longer chosen, or when fluxer-multiguild 1.0 is
# still there. Otherwise no root is needed at all.
shim_step=0
legacy=0
if [ -e "$LEGACY_SYSTEM_DIR" ] || [ -e "$LEGACY_HOOK" ]; then legacy=1; shim_step=1; fi
[ -e "$LEGACY_PLUGIN_DIR" ] && legacy=1
for dir in "${found[@]}"; do
	chosen=0
	for picked_dir in "${dirs[@]}"; do [ "$picked_dir" = "$dir" ] && chosen=1; done
	if [ "$chosen" -eq 1 ]; then has_current_shim "$dir" || shim_step=1; else has_shim "$dir" && shim_step=1; fi
done
need_root=0
for dir in "${found[@]}"; do [ -w "$dir/resources" ] || need_root=1; done

if [ "$dry_run" -eq 1 ]; then
	say "Dry run: nothing is changed. A real run would do this:"
	if [ "$update_loader" -eq 1 ]; then
		say "  - install Fluxing $bundled_version in $FLUXING_DIR/loader${installed_version:+ (replaces $installed_version)}"
	else
		say "  - keep Fluxing $installed_version (not older than this copy, $bundled_version)"
	fi
	for i in "${!ext_ids[@]}"; do say "  - install the extension ${ext_ids[i]} ${ext_versions[i]} in $FLUXING_DIR/extensions/${ext_ids[i]}"; done
	if [ "$shim_step" -eq 1 ]; then
		for dir in "${found[@]}"; do
			chosen=0
			for picked_dir in "${dirs[@]}"; do [ "$picked_dir" = "$dir" ] && chosen=1; done
			if [ "$chosen" -eq 1 ]; then
				if has_current_shim "$dir"; then say "  - $dir: the shim is current; put it again"
				elif has_shim "$dir"; then say "  - $dir: replace the older shim (the original app moves to resources/fluxing/app.asar)"
				else say "  - $dir: move resources/app.asar to resources/fluxing/app.asar, put the shim in its place"; fi
			elif has_shim "$dir"; then
				say "  - $dir: not selected; put the original app back"
			else
				say "  - $dir: not selected; leave it untouched"
			fi
		done
		if [ "$legacy" -eq 1 ]; then say "  - remove what fluxer-multiguild 1.0 left ($LEGACY_PLUGIN_DIR, $LEGACY_SYSTEM_DIR, $LEGACY_HOOK)"; fi
		if [ "$need_root" -eq 1 ]; then
			say "  - ask for sudo once (the Fluxer install directory belongs to root)"
			if command -v pacman >/dev/null 2>&1; then say "  - write the pacman hook $HOOK and the helper files in $SYSTEM_DIR"
			elif [ -d /run/systemd/system ]; then say "  - write the systemd units fluxing-shim.path and fluxing-shim.service, and the helper files in $SYSTEM_DIR"; fi
		else
			say "  - no root needed; helper files go to $FLUXING_DIR/system"
		fi
	else
		say "  - the shim is already current everywhere: no root needed"
	fi
	say "  - run the doctor"
	exit 0
fi

say "Installing for:"
printf '  %s\n' "${dirs[@]}"

# 3. User part: loader and extensions (no root).
install -d -m 0755 "$FLUXING_DIR" "$FLUXING_DIR/extensions"
if [ "$update_loader" -eq 1 ]; then
	rm -rf "$FLUXING_DIR/loader.new"
	install -d -m 0755 "$FLUXING_DIR/loader.new"
	for file in manifest.json $loader_files; do install -D -m 0644 "$ROOT/loader/$file" "$FLUXING_DIR/loader.new/$file"; done
	rm -rf "$FLUXING_DIR/loader.old"
	if [ -d "$FLUXING_DIR/loader" ]; then mv "$FLUXING_DIR/loader" "$FLUXING_DIR/loader.old"; fi
	mv "$FLUXING_DIR/loader.new" "$FLUXING_DIR/loader"
	say "Fluxing $bundled_version installed in $FLUXING_DIR"
else
	say "Fluxing $installed_version is already installed (this copy: $bundled_version)"
fi
for i in "${!ext_ids[@]}"; do
	target="$FLUXING_DIR/extensions/${ext_ids[i]}"
	if [ -L "$target" ]; then
		say "Extension ${ext_ids[i]} is a symlink (development setup), left as is"
		continue
	fi
	rm -rf "$target.new"
	install -d -m 0755 "$target.new"
	for file in manifest.json ${ext_files[i]}; do install -D -m 0644 "${extensions[i]}/$file" "$target.new/$file"; done
	rm -rf "$target.old"
	if [ -d "$target" ]; then mv "$target" "$target.old"; fi
	mv "$target.new" "$target"
	say "Extension ${ext_names[i]} ${ext_versions[i]} installed"
	say "  Fluxing runs it when its catalog names this exact release. While you write it: FLUXING_DEV=${ext_ids[i]} in the environment of Fluxer."
done

# 4. System part: shim (+ pacman hook). Needs root unless the installs are yours.
if [ "$shim_step" -eq 1 ]; then
	if [ "$need_root" -eq 0 ]; then
		# Installs you own (not from a system package): no root and no package hook.
		USER_SYSTEM_DIR="$FLUXING_DIR/system"
		install -d -m 0755 "$USER_SYSTEM_DIR"
		install -m 0755 "$ROOT/system/apply.sh" "$USER_SYSTEM_DIR/apply.sh"
		if [ -f "$USER_SYSTEM_DIR/dirs.list" ]; then "$USER_SYSTEM_DIR/apply.sh" --remove >/dev/null; fi
		install -m 0644 "$ROOT/shim/app.asar" "$USER_SYSTEM_DIR/app.asar"
		printf '%s\n' "${dirs[@]}" >"$USER_SYSTEM_DIR/dirs.list"
		"$USER_SYSTEM_DIR/apply.sh"
		say "No package hook for this kind of install: after a Fluxer update, run the install script again."
	else
		say "The shim goes into the Fluxer install directory: root is needed once."
		if ! sudo "$HERE/install.sh" --system "${dirs[@]}"; then
			say ""
			say "Could not get root. Run this command yourself, then run the doctor:"
			say "  sudo $HERE/install.sh --system ${dirs[*]}"
			exit 3
		fi
	fi
fi

# 5. fluxer-multiguild 1.0 kept its files here; Fluxing replaces them once
#    every chosen install has the Fluxing shim (the old shim still loads them).
all_current=1
for dir in "${dirs[@]}"; do has_current_shim "$dir" || all_current=0; done
if [ "$all_current" -eq 1 ] && [ -d "$LEGACY_PLUGIN_DIR" ] && [ ! -L "$LEGACY_PLUGIN_DIR" ]; then
	rm -rf "$LEGACY_PLUGIN_DIR"
	say "Removed the files of fluxer-multiguild 1.0 ($LEGACY_PLUGIN_DIR)"
fi

say ""
"$HERE/doctor.sh" "${dirs[@]}" || true
say ""
say "Done. Quit Fluxer completely (tray icon > Quit) and start it again."
