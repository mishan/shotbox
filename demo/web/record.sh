#!/bin/sh
# record.sh OUT-DIR: the README's demo, demo.mp4 and demo.gif, from what
# shotbox says of the shop in shop.mjs and of Sketchpad. It needs targets named
# chrome, firefox and phone (docs/targets.md); PHONE is a command to run what
# uses the phone under, if it's shared.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$1"
out=$(realpath "$1")
got=$out/got
shotbox=$here/../../bin/shotbox
[ ! -e "$got" ] || { echo "record.sh: $got is there already" >&2; exit 2; }
trap 'kill $shops' EXIT
node "$here/serve.mjs" & shops=$!

node "$here/collect.mjs" "$got"
for on in chrome firefox; do
  "$shotbox" walk "$here/buy.toml" --on $on --build after --out "$got/walk-$on"
done
# A copy: replay keeps its proofs beside the file.
cp "$here/findings.toml" "$got/"
# The walk is broken on the phone, which is what the film is about.
${PHONE-} sh -euc '
  "$1" walk "$2/buy.toml" --on phone --build after --out "$3/walk-phone" || [ $? = 1 ]
  "$1" replay "$3/findings.toml" --prove --site http://localhost:8471 --build after --on phone
  "$1" replay "$3/findings.toml" --site http://localhost:8472 --build fixed --on phone --out "$3/replay-phone"
' sh "$shotbox" "$here" "$got"

"$shotbox" check --window Sketchpad -- python3 "$here/../sketchpad.py" >"$got/check.txt" || [ $? = 1 ]
"$shotbox" shoot "$got/pad.png" --screen 224x480 --window Sketchpad -- python3 "$here/../sketchpad.py"
node "$here/film.mjs" "$got" "$out"
