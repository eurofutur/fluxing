# Fluxing: the menu of the install and uninstall scripts. Sourced, not run.
# Needs, from the script that sources it: the array "found" (Fluxer install
# directories), the functions has_shim and has_current_shim, and say.
# choose_dirs QUESTION shows the menu and fills the array "dirs". Nothing is
# selected at first. Enter selects the row under the cursor while nothing is
# selected, and confirms once something is, so it never ends with nothing.
# q cancels: the script exits with code 4 (nothing was changed).

# --- Menu ---
# Up/Down (or k/j) to move, Space to select, a for all, Enter to select then confirm, q to cancel.
# Reads the keyboard from the terminal and fills the "dirs" array.

# The name shown for an install: "Stable", "Canary", or the directory name.
label_of() {
	if [ -x "$1/fluxer-canary" ]; then
		printf 'Canary'
	elif [ -x "$1/fluxer" ]; then
		printf 'Stable'
	else
		basename "$1"
	fi
}

# The icon file of an install (a PNG from the system icon theme), or nothing.
icon_of() {
	local name size file
	if [ -x "$1/fluxer-canary" ]; then name='fluxer-canary'; elif [ -x "$1/fluxer" ]; then name='fluxer'; else return 0; fi
	for size in 64x64 48x48 128x128 256x256 32x32 512x512; do
		for file in "/usr/share/icons/hicolor/$size/apps/$name.png" "$HOME/.local/share/icons/hicolor/$size/apps/$name.png"; do
			if [ -r "$file" ] && [ "$(stat -Lc %s "$file")" -le 200000 ]; then
				printf '%s' "$file"
				return 0
			fi
		done
	done
	if [ -r "/usr/share/pixmaps/$name.png" ]; then printf '%s' "/usr/share/pixmaps/$name.png"; fi
}

# How the terminal can show pictures: "kitty" (kitty, Ghostty, Konsole),
# "iterm" (WezTerm, iTerm2) or "none". FLUXING_IMAGES overrides it.
image_mode() {
	case "${FLUXING_IMAGES:-${FLUXER_MULTIGUILD_IMAGES:-}}" in
		kitty | iterm | none) printf '%s' "${FLUXING_IMAGES:-$FLUXER_MULTIGUILD_IMAGES}"; return 0 ;;
		0 | no | off) printf 'none'; return 0 ;;
	esac
	command -v base64 >/dev/null 2>&1 || { printf 'none'; return 0; }
	# A terminal multiplexer or a remote shell does not pass pictures reliably.
	if [ -n "${TMUX:-}" ] || [ -n "${STY:-}" ] || [ -n "${SSH_TTY:-}" ]; then printf 'none'; return 0; fi
	if [ -n "${KITTY_WINDOW_ID:-}" ] || [ -n "${GHOSTTY_RESOURCES_DIR:-}" ] || [ -n "${KONSOLE_VERSION:-}" ]; then printf 'kitty'; return 0; fi
	case "${TERM:-}" in xterm-kitty | xterm-ghostty) printf 'kitty'; return 0 ;; esac
	case "${TERM_PROGRAM:-}" in WezTerm | iTerm.app) printf 'iterm'; return 0 ;; esac
	printf 'none'
}

choose_dirs() {
	local question="$1"
	local count="${#found[@]}" cursor=0 key rest i id data more first images any names=''
	local -a picked=() labels=() icons=()
	local bold='' dim='' cyan='' green='' reset='' on='[x]' off='[ ]' point='>' ask='?' ok='*'
	for i in "${!found[@]}"; do
		picked[i]=0
		labels[i]="$(label_of "${found[i]}")"
		icons[i]="$(icon_of "${found[i]}")"
	done
	exec 3<>/dev/tty
	if [ -z "${NO_COLOR:-}" ] && [ "${TERM:-dumb}" != "dumb" ]; then
		bold=$'\033[1m' dim=$'\033[90m' cyan=$'\033[36m' green=$'\033[32m' reset=$'\033[0m'
	fi
	case "${LC_ALL:-${LC_CTYPE:-${LANG:-}}}" in
		*UTF-8* | *utf8* | *UTF8* | *utf-8*) on='◉' off='◯' point='❯' ask='◆' ok='✔' ;;
	esac
	# Pictures: sent to the terminal once, then placed on each row.
	images="$(image_mode)"
	if [ "$images" = "kitty" ]; then
		for i in "${!found[@]}"; do
			[ -n "${icons[i]}" ] || continue
			id=$((7340 + i))
			data="$(base64 -w0 "${icons[i]}")"
			first=1
			while [ -n "$data" ]; do
				rest="${data:0:4096}"
				data="${data:4096}"
				if [ -n "$data" ]; then more=1; else more=0; fi
				if [ "$first" -eq 1 ]; then
					printf '\033_Ga=t,f=100,i=%d,q=2,m=%d;%s\033\\' "$id" "$more" "$rest" >&3
					first=0
				else
					printf '\033_Gm=%d;%s\033\\' "$more" "$rest" >&3
				fi
			done
		done
	fi
	forget_images() {
		[ "$images" = "kitty" ] || return 0
		for i in "${!found[@]}"; do printf '\033_Ga=d,d=I,i=%d,q=2\033\\' $((7340 + i)) >&3; done
	}
	printf '%s%s%s %s%s%s\n' "$cyan" "$ask" "$reset" "$bold" "$question" "$reset" >&3
	printf '\033[?25l' >&3
	trap 'printf "\033[?25h" >/dev/tty' EXIT
	while :; do
		for i in "${!found[@]}"; do
			printf '\r\033[K' >&3
			if [ "$i" -eq "$cursor" ]; then printf ' %s%s%s ' "$cyan" "$point" "$reset" >&3; else printf '   ' >&3; fi
			if [ "${picked[i]}" -eq 1 ]; then printf '%s%s%s ' "$green" "$on" "$reset" >&3; else printf '%s%s%s ' "$dim" "$off" "$reset" >&3; fi
			if [ "$images" = "kitty" ] && [ -n "${icons[i]}" ]; then
				printf '\033_Ga=p,i=%d,p=1,c=2,r=1,C=1,q=2\033\\   ' $((7340 + i)) >&3
			elif [ "$images" = "iterm" ] && [ -n "${icons[i]}" ]; then
				printf '\033]1337;File=inline=1;width=2;height=1;preserveAspectRatio=1:%s\a ' "$(base64 -w0 "${icons[i]}")" >&3
			fi
			if [ "$i" -eq "$cursor" ]; then printf '%s%s%s' "$bold" "${labels[i]}" "$reset" >&3; else printf '%s' "${labels[i]}" >&3; fi
			printf '  %s%s%s' "$dim" "${found[i]}" "$reset" >&3
			if has_current_shim "${found[i]}"; then
				printf '  %s%s Fluxing installed%s' "$green" "$ok" "$reset" >&3
			elif has_shim "${found[i]}"; then
				printf '  %s%s older version installed%s' "$green" "$ok" "$reset" >&3
			fi
			printf '\n' >&3
		done
		printf '\r\033[K   %s↑↓ move · space select · a all · enter select, then confirm · q cancel%s\n' "$dim" "$reset" >&3
		IFS= read -rsn1 key <&3 || key='q'
		case "$key" in
			$'\033')
				rest=''
				IFS= read -rsn2 -t 0.2 rest <&3 || true
				case "$rest" in
					'[A' | 'OA') cursor=$(((cursor + count - 1) % count)) ;;
					'[B' | 'OB') cursor=$(((cursor + 1) % count)) ;;
				esac
				;;
			k) cursor=$(((cursor + count - 1) % count)) ;;
			j) cursor=$(((cursor + 1) % count)) ;;
			' ') picked[cursor]=$((1 - picked[cursor])) ;;
			a) for i in "${!found[@]}"; do picked[i]=1; done ;;
			'')
				# Nothing selected yet: Enter selects the row under the cursor; once something is, it confirms.
				any=0
				for i in "${!found[@]}"; do [ "${picked[i]}" -eq 0 ] || any=1; done
				if [ "$any" -eq 1 ]; then break; fi
				picked[cursor]=1
				;;
			q)
				forget_images
				printf '\033[?25h' >&3
				say "Cancelled. Nothing was changed."
				exit 4
				;;
		esac
		printf '\033[%dA' "$((count + 1))" >&3
	done
	# Fold the menu into one line that gives the answer.
	forget_images
	dirs=()
	for i in "${!found[@]}"; do
		if [ "${picked[i]}" -eq 1 ]; then
			dirs+=("${found[i]}")
			names="${names:+$names, }${labels[i]}"
		fi
	done
	printf '\033[%dA\r\033[J' "$((count + 2))" >&3
	printf '%s%s%s %s%s%s %s%s%s\n' "$green" "$ok" "$reset" "$bold" "$question" "$reset" "$cyan" "${names:-nowhere}" "$reset" >&3
	printf '\033[?25h' >&3
	trap - EXIT
	exec 3>&-
}
