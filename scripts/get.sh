#!/usr/bin/env bash
# Fluxing, one-line install. Unofficial, not affiliated with Fluxer.
#
#   curl -fsSL https://raw.githubusercontent.com/eurofutur/fluxing/main/scripts/get.sh | bash -s -- fluxer-multiguild
#
# Arguments: extension ids from the catalog (loader/catalog-2.json), or GitHub
# repositories as owner/name. Each one is cloned (with Fluxing as a submodule)
# into ~/.local/share/fluxing/src/<name> and its install script is run; run the
# same line again to update. Without an argument, Fluxing alone is installed,
# and the extensions are then installed from Settings › Extensions.
#
# An id installs the version the catalog names, and only when its files have
# the digest the catalog names: the reviewed release, nothing else. An
# owner/name is not reviewed: Fluxing installs it but does not run it, except
# in developer mode (FLUXING_DEV=<id> in the environment of Fluxer).
# Options (--dry-run, --all, a Fluxer directory…) are passed to the install
# script; see fluxing/scripts/install.sh.
#
#   curl -fsSL https://raw.githubusercontent.com/eurofutur/fluxing/main/scripts/get.sh | bash -s -- --uninstall
#
# removes Fluxing, every extension and their settings, and puts the original
# app back (fluxing/scripts/uninstall.sh, from a temporary clone).
#
# Needs git. The install and uninstall scripts ask for sudo themselves when the
# shim must be put in place or removed.
set -euo pipefail

CATALOG_REPO="${FLUXING_REPO:-eurofutur/fluxing}"
CATALOG_REF="${FLUXING_REF:-main}"
SRC_DIR="${FLUXING_SRC_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/fluxing/src}"
REPO_PATTERN='^[A-Za-z0-9-]{1,39}/[A-Za-z0-9._-]{1,100}$'
ID_PATTERN='^[a-z0-9][a-z0-9-]{0,63}$'

fail() {
	printf 'get.sh: %s\n' "$*" >&2
	exit 1
}

command -v git >/dev/null 2>&1 || fail "git is needed (install it, then run this line again)."
command -v curl >/dev/null 2>&1 || fail "curl is needed."

targets=()
options=()
uninstall=0
for arg in "$@"; do
	case "$arg" in
		--uninstall) uninstall=1 ;;
		-*) options+=("$arg") ;;
		*) targets+=("$arg") ;;
	esac
done

# The catalog, flattened: one {…} per line. Entries are flat objects.
catalog() {
	curl -fsSL "https://raw.githubusercontent.com/$CATALOG_REPO/$CATALOG_REF/loader/catalog-2.json" | tr -d '\n\t ' | grep -o '{[^{}]*}'
}

# One field of the catalog entry of an id ("" when there is none).
catalog_field() {
	catalog | grep -F "\"id\":\"$1\"" | grep -o "\"$2\":\"[^\"]*\"" | head -n 1 | cut -d'"' -f4 || true
}

# The digest of an extension folder, as loader/common/digest.cjs computes it:
# one "sha256  name" line for manifest.json and each listed file, sorted by name.
digest_of() {
	local dir="$1" files
	files="$(tr -d '\n\t ' <"$dir/manifest.json" | grep -o '"files":\[[^]]*\]' | grep -o '"[^"]*"' | tail -n +2 | tr -d '"')"
	(cd "$dir" && printf '%s\n' manifest.json $files | LC_ALL=C sort | xargs -d '\n' sha256sum | sha256sum | cut -d' ' -f1)
}

# The repository of an id (from the catalog) or of an owner/name.
repo_of() {
	local target="$1" repo
	if [[ "$target" =~ $REPO_PATTERN ]]; then
		printf '%s' "$target"
		return 0
	fi
	[[ "$target" =~ $ID_PATTERN ]] || fail "not an extension id nor an owner/name repository: $target"
	repo="$(catalog | grep -F "\"id\":\"$target\"" | grep -o '"repo":"[^"]*"' | head -n 1 | cut -d'"' -f4 || true)"
	[ -n "$repo" ] || fail "no extension named $target in the catalog of $CATALOG_REPO. Give its repository as owner/name."
	[[ "$repo" =~ $REPO_PATTERN ]] || fail "bad repository in the catalog for $target: $repo"
	printf '%s' "$repo"
}

# Clones or updates https://github.com/$1 into $SRC_DIR/<name>, with submodules; prints the directory.
# With a tag as $2, the clone is put on that tag.
fetch() {
	local repo="$1" ref="${2:+refs/tags/$2}" dir
	dir="$SRC_DIR/${repo##*/}"
	mkdir -p "$SRC_DIR"
	if [ -d "$dir/.git" ]; then
		printf 'Updating %s in %s\n' "$repo" "$dir" >&2
	else
		printf 'Cloning %s into %s\n' "$repo" "$dir" >&2
		git clone -q --no-checkout "https://github.com/$repo.git" "$dir"
	fi
	# A clone made by this script: it follows the repository exactly, even when its history was rewritten.
	git -C "$dir" fetch -q origin "${ref:-HEAD}"
	git -C "$dir" reset -q --hard FETCH_HEAD
	git -C "$dir" submodule sync -q --recursive
	git -C "$dir" submodule update -q --init --recursive --force
	[ -f "$dir/scripts/install.sh" ] || fail "no scripts/install.sh in $repo"
	printf '%s' "$dir"
}

# The install scripts show a menu and ask for sudo: they must talk to the terminal, not to the pipe this script came from.
run_install() {
	local dir="$1"
	shift
	if (exec </dev/tty) 2>/dev/null; then
		bash "$dir/scripts/install.sh" "$@" </dev/tty
	else
		bash "$dir/scripts/install.sh" "$@"
	fi
}

# The uninstaller removes ~/.local/share/fluxing, where the clones are kept: it runs from a temporary clone.
if [ "$uninstall" -eq 1 ]; then
	[ "${#targets[@]}" -eq 0 ] || fail "--uninstall takes no extension name (to remove one extension, use Settings › Extensions or its scripts/uninstall.sh)."
	tmp="$(mktemp -d)"
	trap 'rm -rf "$tmp"' EXIT
	printf 'Downloading the Fluxing uninstaller\n' >&2
	git clone -q --depth 1 "https://github.com/$CATALOG_REPO.git" "$tmp/fluxing"
	status=0
	if (exec </dev/tty) 2>/dev/null; then
		bash "$tmp/fluxing/scripts/uninstall.sh" "${options[@]+"${options[@]}"}" </dev/tty || status=$?
	else
		bash "$tmp/fluxing/scripts/uninstall.sh" "${options[@]+"${options[@]}"}" || status=$?
	fi
	[ "$status" -eq 4 ] && exit 0
	exit "$status"
fi

if [ "${#targets[@]}" -eq 0 ]; then
	dir="$(fetch "$CATALOG_REPO")"
	status=0
	run_install "$dir" "${options[@]+"${options[@]}"}" || status=$?
	# 4: cancelled in the menu, nothing was changed (the install script said so).
	[ "$status" -eq 4 ] && exit 0
	[ "$status" -eq 0 ] || exit "$status"
	printf '\nFluxing is installed. Extensions: Settings › Extensions in Fluxer.\n'
	exit 0
fi

for target in "${targets[@]}"; do
	repo="$(repo_of "$target")"
	if [[ "$target" =~ $REPO_PATTERN ]]; then
		dir="$(fetch "$repo")"
		printf 'Note: %s is not in the catalog, so nobody reviewed it. Fluxing installs it but does not run it,\n' "$repo" >&2
		printf 'except in developer mode: start Fluxer with FLUXING_DEV=<its id> in the environment.\n' >&2
	else
		# From the catalog: the reviewed version, and only with the reviewed files.
		version="$(catalog_field "$target" version)"
		wanted="$(catalog_field "$target" sha256)"
		[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] && [[ "$wanted" =~ ^[0-9a-f]{64}$ ]] || fail "the catalog names no reviewed version for $target."
		dir="$(fetch "$repo" "v$version")"
		found="$(digest_of "$dir/extension")"
		[ "$found" = "$wanted" ] || fail "$target v$version is not the reviewed release (its files differ from the catalog). Nothing was installed."
		printf '%s v%s: the files are the reviewed ones\n' "$target" "$version" >&2
	fi
	status=0
	run_install "$dir" "${options[@]+"${options[@]}"}" || status=$?
	[ "$status" -eq 4 ] && exit 0
	[ "$status" -eq 0 ] || exit "$status"
done
