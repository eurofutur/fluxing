#!/usr/bin/env bash
# Fluxing: the systemd units that put the shim back after a Fluxer update, for
# systems without pacman (deb, rpm). A path unit watches resources/app.asar of
# every install in dirs.list and starts apply.sh when the package manager
# replaces it.
# Usage: units.sh write|remove [--list FILE] [--user] [--name NAME]
#   write   (re)writes the units from the list and turns them on; with an empty
#           list, same as remove
#   --user  units of the current user instead of the system (used by the tests)
set -euo pipefail

HERE="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
LIST="$HERE/dirs.list"
NAME=fluxing-shim
UNIT_DIR=/etc/systemd/system
SYSTEMCTL=(systemctl)
WANTED_BY=multi-user.target

ACTION="${1:-}"
[ "$#" -gt 0 ] && shift
while [ "$#" -gt 0 ]; do
	case "$1" in
		--list) LIST="$2"; shift ;;
		--name) NAME="$2"; shift ;;
		--user)
			UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
			SYSTEMCTL=(systemctl --user)
			WANTED_BY=default.target
			;;
		*) echo "fluxing: unknown option: $1" >&2; exit 2 ;;
	esac
	shift
done

remove_units() {
	"${SYSTEMCTL[@]}" disable --now "$NAME.path" >/dev/null 2>&1 || true
	rm -f "$UNIT_DIR/$NAME.path" "$UNIT_DIR/$NAME.service"
	"${SYSTEMCTL[@]}" daemon-reload >/dev/null 2>&1 || true
}

write_units() {
	local dir
	install -d -m 0755 "$UNIT_DIR"
	{
		printf '# Fluxing: watches the Fluxer app archive.\n'
		printf '[Unit]\nDescription=Fluxing: watch the Fluxer app archive\n\n[Path]\n'
		while IFS= read -r dir; do
			[ -n "$dir" ] && printf 'PathChanged=%s/resources/app.asar\n' "$dir"
		done <"$LIST"
		printf 'Unit=%s.service\n\n[Install]\nWantedBy=%s\n' "$NAME" "$WANTED_BY"
	} >"$UNIT_DIR/$NAME.path"
	{
		printf '# Fluxing: puts the shim back after a Fluxer package update.\n'
		printf '[Unit]\nDescription=Fluxing: put the shim back after a Fluxer update\n'
		# A second start follows each change the script makes itself, and finds nothing to do.
		printf 'StartLimitIntervalSec=60\nStartLimitBurst=20\n\n'
		printf '[Service]\nType=oneshot\nExecStart=%s/apply.sh --settle --list %s\n' "$HERE" "$LIST"
	} >"$UNIT_DIR/$NAME.service"
	"${SYSTEMCTL[@]}" daemon-reload
	"${SYSTEMCTL[@]}" enable "$NAME.path" >/dev/null 2>&1
	# restart, not start: a path unit that already runs keeps its old list otherwise.
	"${SYSTEMCTL[@]}" restart "$NAME.path"
}

case "$ACTION" in
	write)
		if [ -s "$LIST" ]; then write_units; else remove_units; fi
		;;
	remove) remove_units ;;
	*) echo "usage: units.sh write|remove [--list FILE] [--user] [--name NAME]" >&2; exit 2 ;;
esac
