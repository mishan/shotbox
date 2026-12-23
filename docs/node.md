# Node

`node/` is a small package for browser checks with Playwright, from the
pieces several projects had copied between them:

```js
import { serve, checks, pageErrors, layout, launch, until, gif, sealed,
         dress, film, frames, steady, accessible, mutated } from 'shotbox';
```

- `serve(dir, port = 0)`: a static server on localhost that serves ES
  modules with the right type; port 0 picks a free one.
  `shotbox-serve [DIR] [PORT] [PAGE]` runs it by hand (port 8080) and
  prints the address of PAGE, for a site whose page isn't at its top:
  `"demo": "shotbox-serve . 8080 demo/"` in a project's scripts.
- `checks()`: `check(cond, what)` and `skip(what)` print `ok`, `FAIL` or
  `skip` lines; `done()` prints the tally and returns the exit status.
- `pageErrors(page)`: every uncaught exception and `console.error`.
- `layout(page, { touch, kinds, ignore })`: what's cut off, covered, off
  the side, overlapping, too small, broken, squeezed, spilled or faint in the
  page as it stands: [Layout](#layout).
- `launch(cmd, args)`: a program in its own process group, with `kill()`
  that reaches its children and `why()` that says how it ended and what it
  printed. `until(test, ms)` polls.
- `gif(film, out, { width, fps, from, colors, dither })`: a Playwright
  recording, or a directory from `frames()`, as a GIF, via ffmpeg, with its own palette. `from` cuts that
  many seconds off the start, `colors` caps the palette, and `dither` is
  ffmpeg's (`none` for flat pages with something moving on them).
- `sealed({ pass, env })`: an environment for a headless browser that
  nothing of yours gets into, as a session's but with no display.
  Otherwise Chromium's fonts come through your `~/.config/fontconfig` and
  `~/.local/share/fonts`, and your pictures aren't anybody else's. Give
  its `env` to `chromium.launch({ env })` and `close()` it afterwards.
  `pass` (a list of names) and `env` (an object) do what `--pass` and
  `--env` do.
- `dress(page, { hold })`: a pointer and captions for a recording, since
  a browser records neither its cursor nor a key pressed. A dot follows
  the mouse and shrinks while a button is down; `caption(text)` shows a
  caption at the bottom for `hold` ms (1300). Both come back after a
  reload; `remove()` takes them out for a still.
- `film(page)`: where the loop starts in a recording. Call it right after
  `newPage()`, `start()` when the loop begins, and `end()` closes the
  context and resolves to the video, for `gif(video, out, { from:
  reel.from })`. Playwright writes a frame only when the page repaints.

- `frames(page, { dir, fps, epoch, seed })`: a recording made a frame
  at a time that comes out the same each run, where `recordVideo` races
  the page and never does. The page's time stands still and moves a
  frame's worth between screenshots: timers, `Date`,
  `requestAnimationFrame`, CSS transitions and animations, and a seeded
  `Math.random`. Launch Chromium with `args: steady`, and call it before
  the page's first navigation. `run(ms)` lets page time pass unrecorded,
  `start()` starts keeping frames, `hold(ms)` stands in for
  `waitForTimeout` and `move(x, y, ms)` for `mouse.move({ steps })`;
  other input lands between frames. `end()` says where they are, for
  `gif(dir, out, { fps })`. Runs match frame for frame, give or take a
  few pixels one level apart; what is real-time and not a timer (a
  fetch, a worker, an iframe loading) is not stood still, though a
  frame that navigates is let load and paint before time moves on.

- `accessible`: Chromium's launch options for `shotbox run --a11y`,
  `chromium.launch({ ...accessible })`: headed, since a headless browser
  isn't on the bus, and without LCD text, whose tinted glyphs `shotbox
  a11y contrast` would measure low. And its pages' options,
  `browser.newPage({ ...accessible })` (or `newContext`): with
  `prefers-reduced-motion: reduce`, so a page that honors it holds still
  to be measured. Playwright's pages emulate no preference unless told,
  which a launch option can't change. To check the motion,
  `{ ...accessible, reducedMotion: 'no-preference' }`.
- `mutated(context)`: in a run of `shotbox mutate`, that run's change
  to the context's pages, and the proof it was made; anywhere else,
  nothing. Before the first page loads: [Mutation testing](mutate.md).

```js
const context = await browser.newContext({ recordVideo: { dir } });
const page = await context.newPage();
const reel = film(page);
await page.goto(url);
const dressing = await dress(page);
reel.start();
await page.mouse.move(400, 300, { steps: 24 });
await dressing.caption('Alt  Enter');
await page.keyboard.press('Alt+Enter');
await gif(await reel.end(), 'demo.gif', { from: reel.from });
```

It has TypeScript declarations, written by hand beside each module and
checked by `npm run types`. `dress`, `film`, `layout` and `pageErrors` take
Playwright's `Page`, so they want Playwright's own types installed.

## Layout

```js
const { findings, notes } = await layout(page, {
    touch: 44,
    ignore: [{ selector: '.ticker', kind: 'cut', reason: 'it scrolls by' }],
});
for (const f of findings)
    console.log(`${f.selector} "${f.name}": ${f.detail}`);
t.check(findings.length === 0, 'nothing wrong with the layout');
```

Each finding is `{ id, kind, selector, name, box, detail }`, and `by`, the
other element, where there are two. `id` is the kind, for some how (`cut
across`), and the selectors, so
the same fault has the same one at another width and in another run, as
long as the page's elements are the same; `selector` is Playwright's
(`>>` goes into a shadow root); `box` is in the viewport, as
`boundingBox()` is. `name` never has what's typed in a field.

| Kind | What it finds | What it lets be |
|---|---|---|
| `cut` | text cut off by its box, one it's in, or a shape; a column or button pushed wholly out of its box; the words of a submit button, a placeholder or a select's choice; an ellipsis or clamp with the rest nowhere; a word broken in two; a picture (with `alt`) cut on one side | a scroller, a carousel, a ticker, a closed panel; an ellipsis whose link, `title`, `aria-label` or whole text elsewhere on the page gives the rest, or a button that says more (neither excuses a price), or a clamp beside a link or a button that opens it; a preview with an `aria-expanded` button beside it; an address, a code or a drop cap broken; a picture cropped evenly |
| `covered` | a control that a press at its middle doesn't reach, text with something drawn over it, the end of a page under a fixed bar, the focus behind a bar; under a status message or a dialog that came by itself too | what scrolls out from under it; an open menu, popover or modal dialog, a dialog with the focus, what an `aria-expanded` button says it controls; a control's label, or a clear input laid over its drawing |
| `outside` | what makes the page scroll sideways; what's past an edge nothing scrolls to; a fixed box that doesn't fit the screen | what's in a scroller; what's put wholly off the side by its position or a transform (a drawer, a skip link) |
| `overlap` | two texts, a text's own lines, or two controls, in one place; words pushed onto a picture's edge | words within a picture or put there by their position, tight lines, a faint word behind others, a button on a card or in a field, a row of faces, turned text |
| `small` | a control with less than `touch` px (24) either way for a finger, its label and `::after` counted | WCAG 2.2's exceptions: a link or button in a line of text or wrapped to the next, the browser's own check box and, at 24 px and under, room round it |
| `broken` | a picture that didn't load, a link or button that draws nothing, text such as `undefined`, `NaN`, `[object Object]` or `{{name}}` | `undefined` and `NaN` in code, and in the prose of a page that has code; "an undefined ..."; a swatch, or a link laid over its card |
| `squeezed` | a column so narrow that it breaks every few letters | lines broken by hand, scripts written without spaces |
| `contrast` | text under WCAG's ratio for its size, by [axe-core](https://github.com/dequelabs/axe-core) | what's disabled |
| `spilled` | text, a control or a picture past the edge of a card, a button or anything else with a border or a color of its own | a badge or a face set over the edge by its position or margin; what floats |

All of them leave out what's hidden, `inert` or for screen readers only,
and what's behind an open modal dialog. Of what's `aria-hidden` they look
at the words, which are still there to see. `kinds` measures
only some. An `ignore` needs a `selector` (CSS, matched against the element
or the one in `by`), a `kind` and a `reason`; one that ignores nothing is
itself a finding, of kind `ignore`.

`notes` is what it can't tell, in the same form, so that no finding isn't
taken for all well: pictures still to load, animations still to end, an
iframe, which it doesn't look into (give `layout` the frame,
`page.frame(...)`), and how much is out of view.

It changes nothing: it doesn't scroll, focus, or add to the page. So what
covers what, and how much of a control a finger reaches, are asked of the
browser only in the viewport, but for bars at the end of the page; the rest
is measured by its boxes. Scroll and call it again, or open the page in a
tall viewport. Let what's moving finish first; what never stops, a ticker
say, is let be where it goes, but not a thing that pulses. A page of 3,000
elements takes about 0.5 s, and 1 s with all of it in view; more with
thousands of findings.

It can't see: something drawn over text with `pointer-events: none`; a
closed shadow root; a CSS background that didn't load; a list cut between
two rows.

`contrast` needs axe-core, which is optional: `npm install --save-dev
axe-core`. Without it a note says contrast wasn't measured. What axe isn't
sure of is a note too, and only with a ratio under the limit: a lone letter,
say, but not words on a picture, which have none. Axe takes a page with no
background for white, even in a dark `color-scheme`, and doesn't reckon
with a `filter`; `shotbox a11y contrast` measures the pixels. For names,
roles, labels, `alt` and ARIA, use axe-core itself.

`npm install --save-dev shotbox`. Its `package.json` is at the top of the
repository, since npm installs from the top of a git repository and
nowhere else, so `"shotbox": "github:mishan/shotbox"` in `devDependencies`
works too, or `"file:../shotbox"` for a checkout beside yours.
