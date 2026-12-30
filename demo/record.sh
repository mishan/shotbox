#!/bin/sh
# record.sh OUT-DIR [SCENE]: the clips in the docs, OUT-DIR/NAME.mp4 and .gif,
# one from each NAME.play; with SCENE, just that one. The README's film is
# web/record.sh.
set -eu
demo=$(cd "$(dirname "$0")" && pwd)
out=$(realpath "$1")
only=${2-}
[ -z "$only" ] || [ -f "$demo/$only.play" ] || { echo "record.sh: no $only.play" >&2; exit 2; }
[ -d "$demo/../node_modules/playwright" ] || { echo "record.sh: npm install first" >&2; exit 2; }
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# scene NAME [SESSION-OPTION...]: plays NAME.play into $work/NAME.mp4,
# its terminal COLS columns wide (83) at x AT (224, beside the app), with
# MODULES as its node_modules if given.
scene() {
  name=$1
  shift
  [ -z "$only" ] || [ "$only" = "$name" ] || return 0
  shotbox run --screen 890x480 --seed "$demo" --identity demo@sketchpad \
    --env OUT="$work/$name.mp4" --env SCENE="$name" "$@" -- sh -c '
    cd
    [ -z "${MODULES-}" ] || ln -s "$MODULES" node_modules
    shotbox term --size ${COLS:-83}x28 --font "Monospace 10" --scheme scheme.json --log term.log \
      -- bash --rcfile "$HOME/bashrc" &
    shotbox wait window shotbox-term
    # No window manager: put the terminal beside the app, which maps at 0,0.
    xdotool search --name "^shotbox-term$" windowmove ${AT:-224} 0
    shotbox play "$SCENE.play" >/dev/null'
}
clock=--clock=2026-10-01T09:00:00
scene a11y --a11y $clock
scene pictures $clock
# No --clock: under it, record's ffmpeg can't read the sound server.
scene sound --audio
scene flicker --env SHOW_AT=+0+240 --env SHOW_SIZE=224x240 $clock
scene pad --gamepads 1 $clock
# The test's imports: this checkout as shotbox, and its Playwright (npm
# install). Its browsers' path is passed in: --identity leaves it out, as
# it has the user's name in it.
mkdir "$work/node_modules"
ln -s "$demo/.." "$work/node_modules/shotbox"
ln -s "$demo/../node_modules/playwright" "$work/node_modules"
scene mutate --env MODULES="$work/node_modules" --env COLS=110 --env AT=0 $clock \
  --env PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-${XDG_CACHE_HOME:-$HOME/.cache}/ms-playwright}"

for clip in "$work"/*.mp4; do
  cp "$clip" "$out/"
  ffmpeg -v error -y -i "$clip" -lavfi "fps=8,split[a][b];\
[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle" \
    "$out/$(basename "$clip" .mp4).gif"
done
