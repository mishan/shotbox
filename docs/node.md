# Node

`node/` is a small package for browser checks with Playwright, from the
pieces several projects had copied between them:

```js
import { serve, checks, pageErrors, layout, launch, until, gif, sealed,
         dress, film, frames, steady, accessible, mutated, sweep, taps, checkFlow } from 'shotbox';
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
- `sweep(context, pages, options)`: that for every page at every width, theme
  and text size, against the last release's list: [Sweep](#sweep).
- `checkFlow(flow, { shots, draft })`: a feature's screens and the ways
  between them, checked against their pictures: [Flows](#flows).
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
- `taps(page, options)`: taps a page as a person on a phone does, and says
  what became of each tap: [Taps](#taps).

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
checked by `npm run types`. `dress`, `film`, `layout`, `pageErrors` and `taps` take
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
across`), and the selectors, so the same fault has the same one at another
width and in another run, as long as the page's elements are the same;
`selector` is Playwright's (`>>` goes into a shadow root, and `css:light=`
keeps out of one); `box` is in the viewport, as `boundingBox()` is. Neither
`name` nor `detail` ever has what's typed in a field.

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

## Sweep

```js
const { fresh, text } = await sweep(context, [
    { name: 'home', url: '/' },
    { name: 'menu', url: '/', open: (page) => page.click('#menu') },
    { name: 'sign-in', url: '/login', context: guest },
], {
    widths: [320, 390, 768, 1280], themes: ['light', 'dark'], textSizes: [100, 200],
    groups: { "a row's photo": '.row img' },
    out: 'sweep', known: 'layout-known.json', save: process.argv.includes('--save'),
});
console.log(text);
process.exitCode = fresh.length ? 1 : 0;
```

A CommonJS project, such as Playwright tests in TypeScript with no
`"type": "module"`, imports it from `shotbox/sweep`.

It loads each page in each combination, waits for fonts and for animations
that end, calls `layout` at the top and at the end of the page (after
`open`, only as it stands), and says each fault once, with its pages,
widths, themes and text sizes. `textSizes` is the browser's own text size,
in percent, which text in `rem` follows and text in `px` doesn't; it needs
Chromium. `touch`, `kinds` and `ignore` are `layout`'s, and a page can have
an `ignore` of its own; an ignore is a fault only where it ignored nothing
on any page, and a page's own, nothing on that page.

**The same thing on each page.** `groups` names CSS selectors whose size,
height, text size and gap to what comes next should be the same on every
page at one width. A page where they differ among themselves is left out of
that comparison, and so is the size of what has words in it. A difference
is a fault of kind `differs`: `size 120 x 120 px on home; 48 x 48 px on
pet`. A group that's on no page is a fault too.

**Only what's new.** `known` is a JSON file with one line a fault and page.
`fresh` has what isn't in it; the rest is a number in `text`. `save: true`
writes it anew, which is for after a release, and goes in the repository.
A fault keeps its line in another row of a list (but not in a `nav`), at
another width and with other words, so one that spreads to another row or
width isn't new. A difference has a line for each two pages, with what they
measure, so one that grows is new. A page that answers with an error, goes
to another address or whose `open` throws is always new (kind `page`), and
while there is one `save` leaves the file as it was and nothing of that
page is counted as gone. Without the file, and
without `save`, it throws.

`out` gets `report.txt`, `report.json` and `crops`, a picture of each fault
no bigger than 480 by 320. `notes` are `layout`'s, and never fail anything.

## Taps

```js
const context = await browser.newContext({ ...devices['Pixel 7'] });
...
const { wrong, text } = await taps(page, {
    target: (n) => n <= 8 ? `#pet-${n - 1} button` : null,
    count: 20,
    key: (el) => el.closest('li').id,
    request: (req, tap) => req.url().endsWith(`/buy/${tap.key}`),
    answered: (tap) => `#${tap.key} button:disabled`,
});
t.check(wrong.length === 0, text);
```

```
8 taps in 8.9 s: 4 answered, 1 late, 1 ignored, 2 covered
  tap 4, ignored: "Buy now!" (pet-3): a click reached it, and no request of its own left in 5000 ms
  tap 5, late: "Buy now!" (pet-4): its request left 1398 ms after the tap
  tap 6, covered: "Buy now!" (pet-5): "Bought pet-1" lay over it at the click
  tap 7, covered: "Buy now!" (pet-6): "Bought pet-1" lay over it at the click
slowest to be sent: 1398 ms (tap 5), 7 ms (tap 8), 5 ms (tap 1)
slowest to be answered: 1567 ms (tap 5), 166 ms (tap 2), 141 ms (tap 3)
covered by #toast "Bought pet-1": taps 6, 7
```

It needs Chromium and a context with `hasTouch`. Before each tap it looks
for the target anew, as a person looks again, and scrolls to it if it's out
of view; the finger comes down `reach` ms later where the target was, and
is lifted `press` ms after that, by the browser's own touch input. `pace`
is from one tap's lift to the next one's touch. All three are a number or
`[least, most]`, and with the same `seed` a run has the same places and
times. `delay` adds that many ms to what the network answers, in place of
any throttling of your own.

- `target`: a selector, a locator, or a function of the tap's number that
  gives one; the first that's visible is tapped. A function's `null` ends
  the run, and a run that taps nothing throws.
- `key(element)`: runs in the page, so it uses nothing from outside itself,
  and tells the target from others like it: its row's id, say. Without one
  they're told apart by their words and attributes.
- `request(req, tap)`: whether a request is that tap's own, `true` or
  `false`. `tap` has the target's `key`, `name` and `selector`, and `n`. One
  that doesn't look at `tap` would take the page's own traffic for a tap's,
  so it leaves a tap `unclear`, but for the only tap a page has had, with
  `answered`, where no such request left before the click.
- `answered(tap)`: what shows on the page once that tap is answered: a CSS
  selector, `{ selector, text }` where only the words tell, or `{ gone,
  still }`, what's gone and what still shows, since on a blank page
  everything is gone. It's read in the page as the click comes, which a
  locator can't be. Name what that tap changes, not a message that any
  would show.

A tap is fine only if everything given to tell by agrees, wasn't there
before the click, and couldn't be another tap's. Give both `request` and
`answered`: with only one, a page that says "Sold" and isn't, or sends and
never says, passes. An answer is looked at again 250 ms after the request is
over, so one that's taken back is not an answer; the next finger waits for
that look, so a tap can come up to 0.3 s later than its `pace`. A tap in
an earlier run on the same page counts as another tap.

| Outcome | |
|---|---|
| `answered` | a click reached it, its request left within `late` ms (1000) and was answered whole, under 400, and the page showed the answer after the click, and kept it |
| `sent` | the same without `answered`: its request was answered whole, under 400, by the address it was sent to |
| `late` | as those two, but its request left later than that |
| `unanswered` | its request left, and it failed, or no whole answer or none on the page came in `wait` ms (20000) |
| `ignored` | a click reached it, and no request of its own or no answer came of it |
| `swallowed` | the finger was on it, and no click came, or it was drawn anew under the finger and nothing came of it |
| `covered` | the finger or the click met something that lay over it, or another control in it |
| `moved` | they met something else, since it had moved, gone, or become another thing |
| `missing` | there was nothing to aim at, so no tap was made |
| `unclear` | it can't be told; `why` says why |

`wrong` is every tap but the `answered` and `sent`, with the `unclear`, so a
doubt fails a check too. Each tap has its `outcome` and `why`; `look`,
`down`, `up` and `click`, with what was under the finger at each, what had
become of the target and how far it had moved; its `requests`, with how long
after the lift each left; and `answeredMs`. `counts`, `covers` and `text`
sum them up. No name is what's typed in a field, and a request's address is
without its query; `key` is what you make it.

**What it can't tell.** A request or an answer that another tap could have
caused is said to be neither's: going by their order would give a lost tap
the next one's. So of two taps on one thing on a page, or on two that look
the same where neither a `key` nor what you gave tells them apart, the
second is `unclear`, and so is the first if its evidence came after the
second. Two answers are one if one message shows both, as "Bought pet-10"
does "Bought pet-1". Runs with different `key` functions can't be told
apart; a new page forgets them all.

These are `unclear` too: a click that arrives with neither `request` nor
`answered` given; a target whose words changed under the finger; a page that
sends or shows something before the click, as the finger comes down or, on
`pointerup` or `touchend`, as it's lifted (one that then keeps the click back
and clicks for itself, as FastClick did, comes out `swallowed` where
`answered` is all there is); a page that was left before the tap was settled;
and what a service worker answered, which may never have been sent
(`serviceWorkers: 'block'` in the context keeps them out).

A request counts only if it's known to have left after the click. The browser
times both, on one clock and to the microsecond, so one sent on `mouseup`,
just before the click, isn't taken for the click's, and Playwright's
`page.clock` changes nothing. A new document, from a link, a form or
`location`, is asked for before the browser times it, so what counts is
whether the page asked before the click. On a page that has a
`console.timeStamp` of its own the click's time isn't known, and every tap
whose `request` was sent is `unclear`: go by `answered` alone. So is one on a
page that sends from a click listener of its own on the window, for the
capture phase, added before `taps()` began: that runs before the click is
timed. A request counts for a fine only once its reply's own times prove
which of the browser's it was. When a worker's request left isn't known, nor
when one from a frame that has a process of its own did, so a tap that sends
only from those is always `unclear` with a `request`.

What it doesn't notice:

- a page that by itself sends the very request or shows the very answer asked
  for just after the click, or whose own traffic, which a `request` that
  doesn't look at `tap` would take, first leaves then;
- what a page starts before the click, as on `pointerup` or `touchend`, and
  that leaves after it: by a timer, an `await`, a lazy image, a style's
  background, a meta refresh, or a message to a frame or a worker;
- an answer that's taken back after the second look, or that blinks between
  two; or one that's drawn out of view or under something;
- a tap that does what it's for and another's work too;
- with no `request`, a page that shows an answer and is wrong, or sends more
  than 250 ms after it, and takes it back;
- without a `key`, one element used again for another row with the same words.

It doesn't see a web socket's messages or a new tab, looks for an answer in
the document and in the shadow roots of its targets, and refuses a target in
an iframe. It has one finger, and waits for a page that's busy before it
looks for the next target. A page that doesn't answer for `wait` ms, or
crashes, ends the run, with a note, and that tap is `unclear`, or if its
click had come, `ignored` or `unanswered`.

What Chromium does with a page that changes under a finger, Safari may not:
here a click goes to what's under the finger as it's lifted, even if it
wasn't there when it came down. Chromium also holds a page's timers back as
a finger comes down, so a redraw often lands between the lift and the
click: see `click`, not only `up`.

**What it costs the page.** Four passive listeners on the window, for pointer
events and clicks, which prevent, stop and delay nothing, and are taken out
at the end; nothing is added to the document or the window. On a page of
3,000 elements each took about 0.1 ms. The look before a tap reads the words
of everything of the target's kind: about 1 ms with a `key`, and up to about
12 ms without one on a page with thousands of buttons. While
taps wait for an answer, the page is asked for all of theirs every 50 ms,
which is also how exact `answeredMs` is. A page could notice only by having
replaced `addEventListener` or `console.timeStamp`.

`npm install --save-dev shotbox`. Its `package.json` is at the top of the
repository, since npm installs from the top of a git repository and
nowhere else, so `"shotbox": "github:mishan/shotbox"` in `devDependencies`
works too, or `"file:../shotbox"` for a checkout beside yours.

## Flows

A flow file names a feature's screens, what leads from each to the next,
and where people come in. `shotbox-flows` checks it against folders of
pictures, so it can't drift from them unnoticed:

```
shotbox-flows signup.yaml --shots shots --shots mockup=design/signup --check
shotbox-flows signup.yaml --shots shots --out flows-out/signup
```

It prints a count and then a finding a line, `file:line:column: code:
message`, with the picture's path first where it's about a picture, and exits 0, 1 on any error, or 2 where it couldn't check. With
`--draft`, screens still without their pictures are warnings. `checkFlow`
(also `shotbox/flows`) is the same in Node, and needs no browser. It reads YAML with the `yaml` package, so a
checkout used as `"file:../shotbox"` needs `npm ci` of its own for it.

With `--out`, or as `flows(browser, flow, { shots, out, version, date })`,
it also writes a page: a diagram, and a card for every screen with its
picture, its ways out and in, and links to its other views. At 1100 px and
wider the diagram shows every screen, the cards are a grid with the phone's
and the wide picture side by side, and the page opens on its Canvas tab: the
screens' pictures on a surface to pan and zoom, opened where people begin,
where a click or Tab selects a screen and a second click or Enter opens it. `out` gets `index.html`,
`flow-pictures/` and `flow-thumbs/` (WebP, made by the browser), each replaced, and nothing else there is
touched: an `index.html` flows didn't write is refused. One run at a time may
write an `out`. The folder can be zipped or served as it is, and the page
needs a script only for the canvas. A run that fails while reading or writing leaves no page; one
refused before that, or that can't start Chromium, leaves the last one, so go
by the exit status. Each screen's card, and its box where the diagram draws it
alone, has `data-screen="<id>"`, the same in every run, for whatever files
notes by screen. The command launches the Chromium of the Playwright in the
folder it's run in, which measures the diagram's text.

The format, every check and how pictures are found by name are in the
design, [flows-design.md](flows-design.md), sections 4, 6 and 8. A
`--shots` folder either has a `views.json`, a list of each view's page,
width, theme, text size and file, or is a hand-made one with pictures named
`<screen>-<width>-<light|dark>[-text<percent>].png` (or `.webp`, `.jpg`).
