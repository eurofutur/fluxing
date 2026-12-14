#!/usr/bin/env bash
# Fluxing: puts the shim in place for every listed Fluxer install.
# Idempotent. Run as root when the install directory is not writable.
# Usage: apply.sh [--remove] [--settle] [--list FILE]
#   --settle  for the systemd unit, which runs while the package manager is
#             still working: waits until app.asar is there and no longer
#             grows, and never deletes the kept original.
# Also takes over an install made by fluxer-multiguild 1.0, which kept the
# original app in resources/fluxer-multiguild instead of resources/fluxing.
set -euo pipefail

HERE="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
SHIM="$HERE/app.asar"
LIST="$HERE/dirs.list"
MODE=apply
SETTLE=0
while [ "$#" -gt 0 ]; do
	case "$1" in
		--remove) MODE=remove ;;
		--settle) SETTLE=1 ;;
		--list) LIST="$2"; shift ;;
		*) echo "fluxing: unknown option: $1" >&2; exit 2 ;;
	esac
	shift
done

# A shim is a small archive that carries one of the known markers.
is_shim() {
	[ -f "$1" ] && [ "$(stat -c %s "$1")" -lt 262144 ] && grep -aqE 'fluxing-shim-v1|fluxer-multiguild-shim-v1' "$1"
}

# Waits until FILE exists and has the same size twice in a row (one minute at most).
settled() {
	local file="$1" last=-1 size tries=0
	while [ "$tries" -lt 60 ]; do
		size="$(stat -c %s "$file" 2>/dev/null || echo -1)"
		if [ "$size" -ge 0 ] && [ "$size" = "$last" ]; then return 0; fi
		last="$size"
		sleep "${FLUXING_SETTLE_SECONDS:-1}"
		tries=$((tries + 1))
	done
	return 1
}

apply_one() {
	local res="$1/resources" keep="$1/resources/fluxing" old="$1/resources/fluxer-multiguild"
	if [ "$SETTLE" -eq 1 ]; then
		# The file may be missing or half written for a moment: wait, and touch nothing if it does not come.
		settled "$res/app.asar" || return 0
	elif [ ! -e "$res/app.asar" ]; then
		# The package was removed: drop what we left behind.
		rm -rf "$keep" "$old"
		return 0
	fi
	# fluxer-multiguild 1.0: its copy of the original moves to the new place first.
	if [ -f "$old/app.asar" ] && ! is_shim "$old/app.asar" && [ ! -f "$keep/app.asar" ]; then
		mkdir -p "$keep"
		mv -f "$old/app.asar" "$keep/app.asar"
	fi
	rm -rf "$old"
	if ! is_shim "$res/app.asar"; then
		# A new original (first install, or the package was updated).
		mkdir -p "$keep"
		mv -f "$res/app.asar" "$keep/app.asar"
	elif [ ! -f "$keep/app.asar" ]; then
		echo "fluxing: $1 has the shim but the original app.asar is missing; reinstall the Fluxer package." >&2
		return 1
	fi
	# Written only when something differs: a second run changes no file (the
	# systemd unit watches app.asar and would start again and again).
	if [ "$(readlink "$keep/app.asar.unpacked" 2>/dev/null)" != ../app.asar.unpacked ]; then
		ln -sfn ../app.asar.unpacked "$keep/app.asar.unpacked"
	fi
	if ! cmp -s "$SHIM" "$res/app.asar"; then
		install -m 0644 "$SHIM" "$res/app.asar"
		echo "fluxing: shim applied in $1"
	fi
}

remove_one() {
	local res="$1/resources" keep="$1/resources/fluxing" old="$1/resources/fluxer-multiguild"
	if is_shim "$res/app.asar"; then
		local saved=""
		if [ -f "$keep/app.asar" ]; then saved="$keep/app.asar"; elif [ -f "$old/app.asar" ]; then saved="$old/app.asar"; fi
		if [ -n "$saved" ]; then
			mv -f "$saved" "$res/app.asar"
			echo "fluxing: original app restored in $1"
		fi
	fi
	rm -rf "$keep" "$old"
}

[ -f "$LIST" ] || { echo "fluxing: $LIST not found" >&2; exit 1; }
status=0
while IFS= read -r dir; do
	[ -n "$dir" ] || continue
	[ -d "$dir/resources" ] || continue
	if [ "$MODE" = remove ]; then remove_one "$dir" || status=1; else apply_one "$dir" || status=1; fi
done <"$LIST"
exit "$status"
