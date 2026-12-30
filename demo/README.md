# The demos

## The README's film

`web/` has a small shop in three versions (`shop.mjs`): before a change,
after it, with what it broke, and fixed. `web/record.sh` asks shotbox about
them, and `web/film.mjs` films the answers on `web/stage.html`:

- `collect.mjs`: `sweep`, `taps`, and `shoot` with `beforeAfter`
- `buy.toml`: `shotbox walk` in Chrome, Firefox and an Android phone
- `findings.toml`: `shotbox replay`, on that phone
- `shotbox check` on `sketchpad.py`

What it shows as found is read from their results, and it stops if one
of them didn't find what the film says. The finger is drawn for the film.

```
npm install && npx playwright install chromium
demo/web/record.sh OUT-DIR
```

writes `OUT-DIR/demo.mp4` and `demo.gif`, in about six minutes. It needs
ffmpeg, GTK 4, and [targets](../docs/targets.md) named `chrome`, `firefox` and
`phone`. `node demo/web/film.mjs OUT-DIR/got OUT-DIR tap` films just that
scene again.

## The clips in the docs

Six, each a sealed session with a terminal, beside a small GTK 4 app in the
first five, played by its `.play` script:

- `a11y.play`: `a11y lint` and `a11y contrast` find Sketchpad's
  (`sketchpad.py`) unnamed button and faint text, and `a11y speak` hears
  Orca say just "button" for it; `fix.diff` fixes both, both checks
  pass, and Orca says "Delete button".
- `pictures.play`: `shoot --tree` before and after the fix, and
  `compare` marks the pixels that changed and names the label they're in.
- `sound.play`: `record` what `player.py` plays, with a stall in it, and
  `listen` finds the gap. The MP4 keeps the sound.
- `flicker.play`: `flicker --save` finds `viewer.py`'s strip, and shows
  its frames.
- `pad.play`: `pad` drives `game.py` with a virtual gamepad.
- `mutate.play`: `mutate` runs `checkout.test.mjs` with its Pay button
  moved, which it fails (BRITTLE: it clicks where Pay was drawn), and
  with the price changed, which it passes (BLIND: it never checks it).

To record them again, with shotbox, PyGObject with GTK 4, libadwaita and
VTE, Orca, xdotool, ImageMagick, ffmpeg and Node on PATH, and Playwright's
Chromium as above:

```
demo/record.sh OUT-DIR
```

which writes `OUT-DIR/NAME.mp4` and `NAME.gif` for each, or with a name after
it, just that one's. `docs/clips/` has the GIFs, and the sound's MP4.
