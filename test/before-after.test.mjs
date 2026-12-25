/*
 * Copyright (C) 2026 Misha Nasledov <misha@nasledov.com>
 *
 * SPDX-License-Identifier: MIT
 */

/*
 * shoot() and beforeAfter(), in Playwright's Chromium, on pages answered
 * from here. Without Chromium they skip, saying so.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';

import { beforeAfter, layout, sealed, shoot } from '../node/index.mjs';
import { compare } from '../node/compare-page.mjs';
import { doubtsOf } from '../node/verdict.mjs';

let chromium = null, why = false;

try
{
    ({ chromium } = await import('playwright'));
    await fs.access(chromium.executablePath());
}
catch (e)
{
    why = `no Playwright Chromium (${e.message.split('\n')[0]})`;
}

let seal, browser, dir, runs = 0;

before(async () =>
{
    if (why)
        return;
    seal = await sealed();
    browser = await chromium.launch({ env: seal.env });
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'shotbox-before-after-'));
});

after(async () =>
{
    await browser?.close();
    await seal?.close();
    if (dir)
        await fs.rm(dir, { recursive: true });
});

/* `site' is each page's body by its name, or a function giving it anew each
   time, or what to answer instead. */
const run = async (site, options = {}, names = Object.keys(site), more = {}, set = () => {}) =>
{
    const context = await browser.newContext({ baseURL: 'https://site.test' }), out = options.out ?? path.join(dir, `run-${++runs}`);

    try
    {
        set(context);
        await context.route('**/*', async (r) =>
        {
            const page = site[decodeURIComponent(new URL(r.request().url()).pathname.slice(1))] ?? { status: 404, body: 'Not here' };
            const it = typeof page === 'function' ? await page() : page;
            if (it === 'cut')
                return r.abort('connectionreset');
            return r.fulfill(typeof it === 'string' ? { contentType: 'text/html', body: `<!doctype html><html lang="en"><title>t</title>
                <style>body { margin: 20px; font: 16px/1.4 sans-serif; color: #222; background: #fff }</style>${it}` } : it);
        });
        return { out, ...await shoot(context, names.map((name) => ({ name, url: `/${encodeURIComponent(name)}`, ...more[name] })), { widths: [390], ...options, out }) };
    }
    finally
    {
        await context.close();
    }
};
/* The same, a few pages at a time and each few in a context of its own, as one
   run: a view is mostly waiting. */
const spread = async (site, options, names, more) =>
{
    const few = await Promise.all(Array.from({ length: Math.ceil(names.length / 3) }, (_, n) => run(site, options, names.slice(3 * n, 3 * n + 3), more)));
    const out = path.join(dir, `run-${++runs}`), views = [];
    await fs.mkdir(path.join(out, 'pictures'), { recursive: true });
    const lists = await Promise.all(few.map(async (r) => JSON.parse(await fs.readFile(path.join(r.out, 'views.json'), 'utf8'))));
    for (const [n, list] of lists.entries())
    {
        const at = (it) => ({ ...it, file: it.file?.replace('pictures', `pictures/${n}`) ?? null });
        await fs.rename(path.join(few[n].out, 'pictures'), path.join(out, 'pictures', `${n}`));
        views.push(...list.views.map((v) => ({ ...at(v), windows: v.windows.map(at) })));
    }
    await fs.writeFile(path.join(out, 'views.json'), JSON.stringify({ ...lists[0], views }));
    return { out, views };
};
const join = (a, b, options = {}) => beforeAfter(browser, a.out, b.out, { out: path.join(dir, `page-${++runs}`), ...options });
const both = async (was, is, options = {}, more = {}) =>
{
    const names = [...new Set([...Object.keys(is), ...Object.keys(was)])];
    return join(...await Promise.all([was, is].map((site) => run(site, options, names, more))), more.join);
};
const words = (n, from = 0) => Array.from({ length: n }, (_, i) => `<p>Line ${from + i} of ${(from + i) * 7919}</p>`).join('');
const photo = (n) => `<i style="display:block;width:${n}px;height:${n}px;background:teal"></i>`;
const opened = async (result, options, use) =>
{
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, ...options });
    try
    {
        const page = await context.newPage(), wrong = [];
        page.on('console', (m) => wrong.push(m.text()));
        page.on('pageerror', (e) => wrong.push(e.message));
        page.on('request', (r) => { if (!r.url().startsWith(pathToFileURL(path.dirname(result.index)).href)) wrong.push(r.url()); });
        await page.goto(pathToFileURL(result.index).href);
        await use(page);
        assert.deepEqual(wrong, []);
    }
    finally
    {
        await context.close();
    }
};

test('before-after: each kind of change is found, the most changed first, and only those', { skip: why }, async () =>
{
    const button = (style) => `${words(3)}<button style="${style}">Save</button>${words(3, 9)}`;
    const { changed, same, missing } = await both(
        { same: words(5), letter: `${words(4)}<p>We read it all</p>${words(4, 9)}`, color: button('background:#ccc'), resized: photo(48) + words(3), moved: button(''), gone: words(2) },
        { same: words(5), letter: `${words(4)}<p>We reed it all</p>${words(4, 9)}`, color: button('background:#cce'), resized: photo(200) + words(3), moved: button('margin-left:200px'), new: words(2) });

    assert.equal(changed[0].page, 'resized');
    assert.equal(changed.at(-1).page, 'letter');
    assert.deepEqual(changed.map((v) => v.page).sort(), ['color', 'letter', 'moved', 'resized']);
    assert.deepEqual(same.map((v) => v.page), ['same']);
    assert.deepEqual(missing.map((v) => [v.page, ...v.failed]), [['new', 'answered 404', null], ['gone', null, 'answered 404']]);

    const letter = changed.at(-1).places;
    assert.equal(letter.length, 1);
    assert.ok(letter[0].width <= 24 && letter[0].after.height <= 24, JSON.stringify(letter));
    assert.equal(changed.find((v) => v.page === 'moved').places.length, 2, 'where it was, and where it is');
});

test('before-after: what only moved down isn\'t changed', { skip: why }, async () =>
{
    const card = '<div style="height:61.3px;margin:10px 0;background:gold">The fair</div>';
    for (const [was, is, kind] of [[words(30), card + words(30), 'after'], [words(9) + card + words(30, 9), words(39), 'before']])
    {
        const { changed: [{ places, share }] } = await both({ a: was }, { a: is });
        assert.equal(places.length, 1, JSON.stringify(places));
        const other = kind === 'after' ? 'before' : 'after';
        assert.ok(places[0][kind].height > 55 && places[0][kind].height < 90 && places[0][other].height < 17, JSON.stringify(places));
        assert.ok(share < 0.15);
    }
    /* With no row that's only once to go by. */
    const alike = (n) => '<p>One like another</p>'.repeat(n);
    const { changed: [{ places }] } = await both({ a: alike(30) }, { a: alike(5) + card + alike(12) + card.replace('gold', 'teal') + alike(13) });
    assert.equal(places.length, 2, JSON.stringify(places));
    /* A pixel more is a change if it's all there is. */
    const { changed } = await both({ a: words(9) }, { a: words(9).replace('<p>Line 5', '<p style="margin-top:17px">Line 5') });
    assert.deepEqual(changed.map((v) => [v.pixels, v.places.length]), [[390, 1]]);
});

test('before-after: what isn\'t lined up is not lost', { skip: why }, async () =>
{
    const card = '<div style="height:30px">The fair</div>', foot = '<p style="position:absolute;top:856px">The end</p>', lines = words(18).replaceAll('</p>', ' and more of it here</p>');
    const wide = '<div style="width:600px;height:20px;background:linear-gradient(90deg, #fff 390px, red 390px)"></div>';
    const { changed } = await both({ foot: lines + foot, wide: words(3) + wide.replace('600', '300') + words(3) }, { foot: card + lines, wide: words(3) + wide + words(3) });
    const places = (name) => changed.find((v) => v.page === name)?.places ?? [];

    assert.equal(places('foot').filter((p) => p.before.y > 800).length, 1, 'gone from where the page is pushed down');
    assert.ok(places('wide').some((p) => p.x + p.width > 600), 'a page that has come to scroll sideways');
});

test('compare: every pixel that differs is in a place, and the same picture has none', { skip: why }, async () =>
{
    const page = await browser.newPage();
    const picture = (edits, seed) => page.evaluate(async ([edits, seed]) =>
    {
        const at = new OffscreenCanvas(200, 600).getContext('2d');
        at.fillStyle = '#fff';
        at.fillRect(0, 0, 200, 600);
        for (let n = 0; n < 40; n++)
        {
            at.fillStyle = `rgb(${n * 5}, ${seed}, 90)`;
            at.fillRect(n * 37 % 170, n * 15, 30, 8);
        }
        for (const [x, y, w, h] of edits)
        {
            at.fillStyle = '#f0f';
            at.fillRect(x, y, w, h);
        }
        const url = await (await at.canvas.convertToBlob()).arrayBuffer();
        return btoa(String.fromCharCode(...new Uint8Array(url)));
    }, [edits, seed]);
    let n = 7;
    const random = (most) => (n = n * 48271 % 0x7fffffff) % most;

    for (let c = 0; c < 25; c++)
    {
        const edits = Array.from({ length: 1 + random(5) }, () => [random(180), random(580), 1 + random(20), 1 + random(20)]);
        const before = { png: await picture([], c), masks: [] }, after = { png: await picture(edits, c), masks: [] };
        const { places, pixels } = await page.evaluate(compare, { before, after, most: 99 });
        assert.equal(places.reduce((sum, p) => sum + p.pixels, 0), pixels);
        for (const [x, y, w, h] of edits)
            assert.ok(places.some((p) => p.x <= x && p.x + p.width >= x + w && p.after.y <= y && p.after.y + p.after.height >= y + h),
                `${JSON.stringify([x, y, w, h])} in ${JSON.stringify(places)}`);
        assert.equal((await page.evaluate(compare, { before: after, after, most: 99 })).pixels, 0);
        const masks = edits.map(([x, y, width, height]) => ({ x, y, width, height }));
        assert.equal((await page.evaluate(compare, { before, after: { ...after, masks }, most: 99 })).pixels, 0, 'masked on one side');
    }
    await page.close();
});

test('before-after: two runs of one build have no changes, however slow its server', { skip: why }, async () =>
{
    let n = 0;
    const film = `<video autoplay muted loop></video><script>(async () =>
        {
            const c = Object.assign(document.createElement('canvas'), { width: 60, height: 60 }), at = c.getContext('2d'), parts = [];
            const paint = (color) => { at.fillStyle = color; at.fillRect(0, 0, 60, 60); };
            paint('red');
            const tape = new MediaRecorder(c.captureStream(30), { mimeType: 'video/webm' });
            tape.ondataavailable = (e) => parts.push(e.data);
            tape.onstop = () => { document.querySelector('video').src = URL.createObjectURL(new Blob(parts)); };
            tape.start();
            for (let i = 0; i < 40; i++)
            {
                await new Promise(requestAnimationFrame);
                paint(i < 10 ? 'red' : i % 2 ? 'blue' : 'lime');
            }
            tape.stop();
        })()</script>`;
    const site = {
        clock: '<p></p><script>const tell = () => { document.querySelector("p").textContent = new Date().toISOString(); }; tell(); setInterval(tell, 70)</script>',
        dice: '<p></p><script>document.querySelector("p").textContent = Math.random()</script>',
        spin: '<style>@keyframes s { to { transform: rotate(1turn) } } i { display: block; width: 50px; height: 9px; background: red; animation: s 1.7s infinite linear }</style><i></i><input autofocus>',
        svg: '<svg width="99" height="20"><rect width="9" height="9"><animate attributeName="x" from="0" to="90" dur="1.3s" repeatCount="indefinite"/></rect></svg>',
        film,
        slides: '<p>Slide 0</p><script>let n = 0; setInterval(() => { document.querySelector("p").textContent = `Slide ${++n % 5}`; }, 20000)</script>',
        lazy: '<div style="height:3000px"></div><p>More</p><script>new IntersectionObserver(([e]) => { if (e.isIntersecting) fetch("/picture").then(() => { document.querySelector("p").textContent = "Here"; }); }).observe(document.querySelector("p"))</script>',
        late: '<p>Wait</p><script>fetch("/picture").then(() => { document.querySelector("p").textContent = "Here"; })</script>',
        server: () => `<p>Drawn ${process.hrtime.bigint()}</p><b class="who" style="display:inline-block;width:90px">${n}</b>`,
    };
    const pages = Object.keys(site), more = { server: { mask: [{ selector: 'p', reason: 'the server\'s time' }] },
        film: { open: (page) => page.waitForFunction(() => document.querySelector('video').currentTime > 0) } };
    const slowly = (all) => Object.fromEntries(Object.entries(all).map(([name, it]) => [name, async () =>
    {
        await new Promise((ok) => setTimeout(ok, [20, 350, 120][n++ % 3]));
        return typeof it === 'function' ? it() : it;
    }]));
    const go = (o, m) => spread(slowly({ ...site, picture: { contentType: 'text/plain', body: 'here' } }), o, pages, m);

    const options = { themes: ['light', 'dark'], mask: [{ selector: '.who', reason: 'who is on' }] };
    const { same, text } = await join(...await Promise.all([go(options, more), go(options, more)]));
    assert.equal(same.length, pages.length * 2, text);

    /* They do differ, left alone. */
    const loose = await join(...await Promise.all([go({ time: null }, { film: more.film }), go({ time: null }, { film: more.film })]));
    assert.deepEqual([...new Set(loose.changed.map((v) => v.page))].sort(), ['clock', 'server']);
    assert.deepEqual([...new Set(loose.doubted.map((v) => v.page))].sort(), ['clock', 'server']);
});

/* Each thing that can't be known, on a page that looks the same in both runs:
   what's before, what's after if it's another, the page's own options, and how
   it's told. */
const shell = '<body style="margin:0;height:100vh;overflow:hidden"><main id="list" style="height:100%;overflow-y:auto">';
const who = (style, more = '') => `<b class="who" style="position:absolute;top:50px;left:9px;width:60px;height:20px;${style}">Ann</b>${more}`;
const DOUBTS = {
    'a stream': ['<script>fetch("/never")</script>', null, {}, /^a stream: still waiting for \/never/],
    'one call after another': ['<script>setInterval(() => fetch("/fine"), 150)</script>', null, {}, /still waiting for \/fine/],
    'a call every so often': ['<script>setInterval(() => fetch("/fine"), 700)</script>', null, {}, /still waiting for \/fine/],
    'a frame with no page yet': ['<iframe src="/never"></iframe>', null, {}, /nothing is known of a frame/],
    'a picture asked for as it\'s opened': ['<p>Here</p>', null, { open: (page) => page.evaluate(() => { document.body.append(Object.assign(new Image(), { src: '/never' })); }) }, /still waiting for \/never/],
    'a picture not there': ['<img src="/none.png" alt="">', null, {}, /failed: \/none\.png \(404\)/],
    'a picture that\'s none': ['<img src="data:image/png;base64,AAAA" alt="None">', null, {}, /failed: data:image\/png;base64,AAAA \(no picture\)/],
    'a background not there': ['<p style="background:url(/none.png)">Here</p>', null, {}, /failed: \/none\.png \(404\)/],
    'a font not there': ['<style>@font-face { font-family: f; src: url(/none.woff) } p { font-family: f }</style><p>Here</p>', null, {}, /failed: \/none\.woff \(404\)/],
    'a style not there': ['<link rel="stylesheet" href="/none.css"><p>Here</p>', null, {}, /failed: \/none\.css \(404\)/],
    'a call cut off': ['<script>fetch("/cut").catch(() => {})</script>', null, {}, /failed: \/cut \(net::ERR_/],
    'a script that threw': ['<p>Here</p><script>undefined.name</script>', null, {}, /an error in its script: Cannot read/],
    'still loading': ['<p aria-busy="true">Wait</p>', null, {}, /it says it is still loading p/],
    'moving': [`<p>0</p><script>new Worker(URL.createObjectURL(new Blob(['let n = 0; setInterval(() => postMessage(++n), 40)']))).onmessage = (e) => { document.querySelector('p').textContent = e.data; }</script>`, null, {}, /still moving: \d+ x \d+ px at \d+,\d+/],
    'an app in a fixed frame': [`${shell}${words(60)}</main>`, `${shell}${words(59)}</main>`, {}, /only what shows was compared of main#list/],
    'a row that goes sideways': ['<div class="tabs" style="overflow-x:auto;white-space:nowrap"><p style="width:900px">Tabs</p></div>', null, {}, /compared of div\.tabs/],
    'a box in a shadow root': ['<x-list></x-list><script>document.querySelector("x-list").attachShadow({ mode: "open" }).innerHTML = "<ol style=\'height:50px;overflow:auto\'><li style=\'height:200px\'>One</ol>"</script>', null, {}, /compared of ol/],
    'a frame': [`<iframe srcdoc="${words(20)}"></iframe>`, null, {}, /compared of a frame/],
    'a page longer than a picture': ['<div style="height:17000px"></div>', null, {}, /only its first 16000 px were compared of 17040/],
    'a mask that moved': [who('left:9px'), who('left:15px'), {}, /masked on one side only: 70 x 24 px at 7,48/],
    'a mask that moved down': [who(''), who('top:300px'), {}, /masked on one side only: 64 x 274 px at 7,48/],
    'a mask that grew': [who(''), who('width:90px'), {}, /masked on one side only: 30 x 24 px at 71,48/],
    'a mask that\'s gone': [who(''), '<p></p>', {}, /masked on one side only: 64 x 24 px at 7,48/],
    'where it was opened to': ['<p>Here</p><script>const to = "/one"</script>', '<p>Here</p><script>const to = "/two"</script>', { open: (page) => page.evaluate('history.pushState(0, "", to)') }, /it ended at \/one before, and at \/two after/],
};

test('before-after: whatever can\'t be known of a page is told, and isn\'t called the same', { skip: why }, async () =>
{
    const names = ['fine', ...Object.keys(DOUBTS)], more = Object.fromEntries(Object.entries(DOUBTS).map(([k, [, , m]]) => [k, m]));
    const site = (side) => ({ fine: words(3), never: () => new Promise(() => {}), cut: 'cut', ...Object.fromEntries(Object.entries(DOUBTS).map(([k, d]) => [k, d[side] ?? d[0]])) });
    const mask = [{ selector: '.who', reason: 'who is on' }];
    const result = await join(await spread(site(0), { mask }, names, more), await spread(site(1), { mask }, names, more));

    assert.deepEqual(result.same.map((v) => v.page), ['fine'], result.text);
    assert.deepEqual([result.changed.map((v) => v.page).filter((name) => name !== 'moving'), result.missing], [[], []], result.text);
    assert.match(result.text, new RegExp(`; ${names.length - 1} can't be vouched for`));
    await opened(result, {}, async (page) =>
    {
        assert.match(await page.locator('header').innerText(), new RegExp(`${result.changed.length ? `1 of ${names.length} pages changed` : 'Nothing changed in 1 view of 1 page'}, ${names.length - 1} pages can't be vouched for`));
        await page.getByText(/^\d+ pages can't be vouched for$/).last().click();
        const told = Object.fromEntries(await page.locator('.bad li').evaluateAll((all) => all.map((e) => [e.querySelector('b').textContent, e.textContent])));
        for (const [name, [, , , how]] of Object.entries(DOUBTS))
            assert.match(told[name] ?? '', how, name);
        /* Two that differ only under a mask are both there to look at. */
        for (const [name, count] of [['a mask that grew', 2], ['a frame', 1]])
            assert.equal(await page.locator('.bad li').filter({ hasText: `${name}:` }).locator('a').count(), count);
    });
});

/* Pages that aren't the same in both runs once they're finished, and look it
   until then: the page by its run, its options, and the doubt that says so if it
   isn't waited for and told as a change. */
const write = (side) => `document.querySelector('p').textContent = 'Here in ${side}'`;
/* A page that does something to `what' as it comes in sight and goes. */
const near = (what, does) => (side) => `<div style="height:1500px"></div>${what(side)}<div style="height:1500px"></div>
    <script>const e = document.currentScript.previousElementSibling.previousElementSibling; new IntersectionObserver(([{ isIntersecting: on }]) => { ${does(side)} }).observe(e)</script>`;
const sale = (does) => near((side) => `<h2>Sale in ${side}</h2>`, () => does);
/* One that tells something only from down the page. */
const scrolled = (when, side, style = '') => `<div style="height:1500px"></div><h2 style="${style}">Soon</h2><div style="height:1500px"></div>
    <script>const tell = () => { document.querySelector('h2').textContent = scrollY > 700 && scrollY < 1500 ? 'Sale in ${side}' : 'Soon'; }; onscroll = () => { ${when}; }</script>`;
const TWICE = /not the same twice in one run: /, STUCK = /^(the page didn't answer in 30 s|Timeout 30000ms exceeded\.)$/;
const UNFINISHED = {
    'told by what comes after a refusal': [(side) => `<p>Loading</p><script>fetch('/api/me').then(() => { ${write(side)}; })</script>`, {}, null],
    'busy in a box that scrolls': [() => '<div class="feed" aria-busy="true" style="height:50px;overflow:auto"><p style="height:90px">Loading</p></div>', {}, 'it says it is still loading div.feed'],
    'in a box named much as another': [() => ['feed', 'feeds-old'].map((name) => `<div class="${name}" style="height:50px;overflow:auto"><p style="height:90px">One</p></div>`).join(''), {}, 'only what shows was compared of div.feeds-old'],
    'a timer after a timer\'s call': [(side) => `<p>Loading</p><script>setTimeout(() => fetch('/fine').then(() => setTimeout(() => { ${write(side)}; }, 50)), 2000)</script>`, {}, null],
    'a timer after a timer': [(side) => `<p>Loading</p><script>setTimeout(() => setTimeout(() => { ${write(side)}; }, 900), 2000)</script>`, {}, null],
    'calls and timers in turn': [(side) => `<p>Loading</p><script>const turn = (n) => fetch('/fine').then(() => setTimeout(() => { if (n) turn(n - 1); else { ${write(side)}; } }, 300)); setTimeout(turn, 2000, 3)</script>`, {}, null],
    'a frame level with a mask': [(side) => `<div class="ad" style="width:340px;height:300px">Ad</div><div style="height:700px"></div><iframe style="display:block;height:100px" srcdoc="${words(20).replace('of 150', `of ${side}`)}"></iframe><div style="height:2000px"></div>`,
        { open: (page) => page.evaluate(() => scrollTo(0, 950)), mask: [{ selector: '.ad', reason: 'an ad' }] }, 'only what shows was compared of a frame'],
    'a frame beside a mask': [(side) => `<div class="ad" style="width:340px;height:300px">Ad</div><iframe style="position:absolute;left:1020px;top:50px;width:200px;height:100px" srcdoc="${words(20).replace('of 150', `of ${side}`)}"></iframe><div style="width:3000px;height:10px"></div>`,
        { open: (page) => page.evaluate(() => scrollTo(980, 0)), mask: [{ selector: '.ad', reason: 'an ad' }] }, 'only what shows was compared of a frame'],
    'a picture that never comes': ['<p>Here</p><img src="/never" alt="">', {}, 'still waiting for /never'],
    'a frame that never comes': ['<p>Here</p><iframe src="/never"></iframe>', {}, 'still waiting for /never'],
    'faded out but in view': [sale('e.style.opacity = +on'), {}, null],
    'hidden but in view': [sale('e.style.visibility = on ? "" : "hidden"'), {}, null],
    'hidden a while after': [sale('if (on) e.style.opacity = 1; else setTimeout(() => { e.style.opacity = 0; }, 400)'), {}, null],
    'there only in view': [(side) => `<div style="height:1500px"></div><section style="height:200px"></section><div style="height:1500px"></div>
        <script>const at = document.querySelector('section'); new IntersectionObserver(([e]) => { at.innerHTML = e.isIntersecting ? '<h2>Sale in ${side}</h2>' : ''; }).observe(at)</script>`, {}, null],
    'told by a service worker': [(side) => `<p>Loading</p><script>navigator.serviceWorker.onmessage = () => { ${write(side)}; }; navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).then((r) => r.active.postMessage(0))</script>`, {}, TWICE],
    'a task put off': [(side) => `<p>Loading</p><script>scheduler.postTask(() => { ${write(side)}; }, { delay: 3000 })</script>`, {}, TWICE],
    'a worker\'s timer': [(side) => `<p>Loading</p><script>new Worker(URL.createObjectURL(new Blob(['setTimeout(() => postMessage(0), 3000)']))).onmessage = () => { ${write(side)}; }</script>`, {}, TWICE],
    'timers set out of turn': [(side) => `<p>Loading</p><script>setTimeout(() => { ${write(side)}; }, 8000); setTimeout(() => { document.querySelector('p').textContent = 'Wait'; }, 4000)</script>`, {}, null],
    'timers out of turn, and a slow picture': [(side) => `<p>Loading</p><img src="/slow" alt=""><script>setTimeout(() => { ${write(side)}; }, 8000); setTimeout(() => { document.querySelector('p').textContent = 'Wait'; }, 4000)</script>`, {}, null],
    'busy all over': [() => '<p>Loading</p><script>document.documentElement.ariaBusy = "true"</script>', {}, 'it says it is still loading html'],
    'gone at the first scroll': [(side) => `<h2>Only at first, in ${side}</h2><div style="height:3000px"></div><script>addEventListener('scroll', () => document.querySelector('h2')?.remove())</script>`, {}, 'gone by the picture: h2'],
    'gone a while after the first scroll': [(side) => `<h2>Only at first, in ${side}</h2><div style="height:3000px"></div><script>addEventListener('scroll', () => setTimeout(() => document.querySelector('h2')?.remove(), 400))</script>`, {}, 'gone by the picture: h2'],
    'a mask that grew, as gray as the page': [(side) => `<body style="background:#888"><i class="who" style="display:block;height:20px;width:${side === 'one' ? 50 : 150}px"></i>`, {}, 'masked in other places on either side'],
    'masked elsewhere the second time': [() => { let times = 0; return () => `<b class="who" style="display:block;width:${times++ ? 90 : 60}px">Ann</b>`; }, {}, 'not the same twice in one run: where it was masked'],
    'other words in view, on a page that was opened': [(side) => `<div style="height:1500px"></div><h2>Soon</h2><div style="height:1500px"></div>
        <script>const h = document.querySelector('h2'); new IntersectionObserver(([e]) => { h.textContent = e.isIntersecting ? 'Sale in ${side}' : 'Soon'; }).observe(h)</script>`, { open: async () => {} }, null],
    'asked for in view, on a page that was opened': [() => `<div style="height:1500px"></div><img alt="" width="50" height="50"><script>const i = document.querySelector('img'); new IntersectionObserver(([e]) => { if (e.isIntersecting) i.src = '/slow'; }).observe(i)</script>`, { open: async () => {} }, null],
    'in view, where a timer made the page that long': [(side) => `<main></main><script>setTimeout(() => { document.querySelector('main').innerHTML = '<div style="height:1500px"></div><h2 style="opacity:0">Sale in ${side}</h2><div style="height:1500px"></div>'; const h = document.querySelector('h2'); new IntersectionObserver(([e]) => { h.style.opacity = +e.isIntersecting; }).observe(h); }, 9000)</script>`, {}, null],
    'in view to the side': [(side) => `<div style="width:1500px;height:9px"></div><h2 style="position:absolute;left:1000px">Sale in ${side}</h2><script>const h = document.querySelector('h2'); new IntersectionObserver(([e]) => { h.style.opacity = +e.isIntersecting; }).observe(h)</script>`, {}, null],
    'under a bar at the foot': [(side) => `${words(60)}<p style="position:absolute;top:860px">Sale in ${side}</p><nav style="position:fixed;bottom:0;left:0;width:100%;height:60px;background:#ccc">Home</nav>`, {}, null],
    'under a bar that comes with a scroll': [(side) => `<div style="height:3000px"></div><p style="position:absolute;top:790px">Sale in ${side}</p><nav hidden style="position:fixed;top:0;left:0;width:100%;height:90px;background:#ccc">Home</nav><footer style="position:fixed;bottom:0;left:0;width:100%;height:120px;background:#ccc">Foot</footer>
        <script>onscroll = () => { document.querySelector('nav').hidden = !scrollY; }</script>`, {}, null],
    'drawn as it\'s scrolled to': [near((side) => `<canvas width="200" height="50"></canvas>`, (side) => `const at = e.getContext('2d'); at.clearRect(0, 0, 200, 50); if (on) at.fillText('Sale in ${side}', 9, 20)`), {}, null],
    'as long as it\'s scrolled to': [near(() => '<div style="height:9px;background:teal"></div>', (side) => `e.style.width = on ? '${side === 'one' ? 60 : 90}px' : '30px'`), {}, null],
    'of another color in view': [near(() => '<div style="height:90px"></div>', (side) => `e.style.background = on ? '${side === 'one' ? 'teal' : 'gold'}' : ''`), {}, null],
    'typed in view': [near(() => '<input>', (side) => `e.value = on ? 'Sale in ${side}' : ''`), {}, null],
    'told in a frame in view': [near(() => '<iframe srcdoc="<p>Soon</p>"></iframe>', (side) => `const p = e.contentDocument?.querySelector('p'); if (p) p.textContent = on ? 'Sale in ${side}' : 'Soon'`), {}, null],
    'told in a closed shadow root in view': [near(() => '<div style="height:50px"></div>', (side) => `e.root ??= e.attachShadow({ mode: 'closed' }); e.root.innerHTML = on ? '<p>Sale in ${side}</p>' : ''`), {}, null],
    'told a frame after a scroll': [(side) => scrolled('requestAnimationFrame(tell)', side), {}, null],
    'told once a scroll has ended': [(side) => scrolled('clearTimeout(window.late); window.late = setTimeout(tell, 500)', side), {}, null],
    'told by a call after a scroll': [(side) => scrolled("fetch('/soon').then(() => setTimeout(tell, 500))", side), {}, null],
    'told by what stays in the window': [(side) => scrolled('tell()', side, 'position:fixed;top:0'), {}, null],
    'told by what never stops moving': [(side) => `<style>@keyframes s { to { transform: translateX(20px) } }</style>${scrolled('tell()', side, 'animation:s 1.3s linear infinite')}`, {}, null],
    'told by what blinks': [(side) => `<style>@keyframes b { 50% { opacity: 1 } }</style><p>Here</p><h2 style="opacity:0;animation:b 1.3s infinite">Sale in ${side}</h2>`, {}, null],
    'told in a box that blinks': [(side) => `<style>@keyframes b { 50%, 70% { visibility: visible } }</style><p>Here</p><div style="visibility:hidden;animation:b 1.3s steps(1) infinite"><h2>Sale in ${side}</h2></div>`, {}, null],
    'one of the slides that take turns': [(side) => `<style>@keyframes b { 0%, 20%, 30%, 100% { opacity: 0 } 25% { opacity: 1 } }</style><p>Here</p><h2 style="opacity:0;animation:b 9s infinite">Sale in ${side}</h2>`, {}, null],
    'told by what blinks in a frame': [(side) => `<p>Here</p><iframe srcdoc="<style>@keyframes b { 50% { opacity: 1 } } h2 { opacity: 0; animation: b 9s infinite }</style><h2>Sale in ${side}</h2>"></iframe>`, {}, null],
    'told by what passes by': [(side) => `<style>@keyframes b { from { opacity: 1; transform: translateX(-400px) } to { opacity: 1; transform: translateX(400px) } }</style><p>Here</p><h2 style="opacity:0;animation:b 9s linear infinite">Sale in ${side}</h2>`, {}, null],
    'told by what blinks where none can reach': [(side) => `<p>Here</p><div></div><script>document.querySelector('div').attachShadow({ mode: 'closed' }).innerHTML = '<style>@keyframes b { 50% { opacity: 1 } } h2 { opacity: 0; animation: b 1.3s infinite }</style><h2>Sale in ${side}</h2>'</script>`, {}, null],
    'nothing at all': [() => '<div style="height:300px"></div>', {}, 'nothing shows on it'],
    'still loading further down': [() => '<div style="height:1500px"></div><p>Soon</p><div style="height:1500px"></div><script>onscroll = () => { document.querySelector("p").ariaBusy = `${scrollY > 700 && scrollY < 1500}`; }</script>', {}, 'it says it is still loading p'],
    'stuck in a timer': [(side) => `<p>${side}</p><script>setTimeout(() => { for (;;) {} }, 58000)</script>`, {}, STUCK],
    'stuck as it loads': [(side) => `<p>${side}</p><script>for (;;) {}</script>`, {}, STUCK],
};

test('before-after: a page that isn\'t finished is never the same, whatever else about it is taken', { skip: why }, async () =>
{
    const table = [...Object.entries(UNFINISHED), ...Object.entries(DOUBTS).map(([name, [was, is, more, how]]) => [name, [(side) => side === 'two' ? is ?? was : was, more, how]])];
    const pages = { fine: words(1), soon: async () => { await new Promise((ok) => setTimeout(ok, 700)); return words(1); }, never: () => new Promise(() => {}), cut: 'cut', 'api/me': async () => { await new Promise((ok) => setTimeout(ok, 3000)); return { status: 401, body: '' }; },
        'sw.js': { contentType: 'text/javascript', body: 'onmessage = (e) => e.waitUntil(fetch("/slow").then(() => e.source.postMessage(0)))' } };
    const mask = [{ selector: '.who', reason: 'who is on' }], wrong = [];
    const slow = async (side) => { await new Promise((ok) => setTimeout(ok, 2500)); return { contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><rect width="9" height="9" fill="${side === 'one' ? 'teal' : 'gold'}"/></svg>` }; };
    const go = async ([name, [page, more, about]], accept) =>
    {
        const [a, b] = await Promise.all(['one', 'two'].map((side) => run({ ...pages, slow: () => slow(side), [name]: typeof page === 'string' ? page : page(side) }, { mask, accept }, about === STUCK ? [name, 'fine'] : [name], { [name]: more })));
        const stuck = about === STUCK;
        const result = await join(a, b), lines = [...new Set([...a.views, ...b.views].flatMap(doubtsOf))];
        const mine = (line) => about && (typeof about === 'string' ? line === about : about.test(`${name}: ${line}`));
        const told = stuck ? result.missing.some((v) => v.failed.every((how) => STUCK.test(how)))
            : result.changed.length || result.doubted.some((v) => v.doubts.some(({ doubt }) => mine(doubt)));
        /* What's drawn after one that's stuck is drawn in a tab of its own. */
        if (`${result.same.map((v) => v.page)}` !== (stuck ? 'fine' : '') || result.missing.length !== +stuck || !told)
            wrong.push(`${name}, with ${accept.map((d) => d.doubt)}: ${result.text}`);
        return { others: lines.filter((line) => !mine(line)), own: lines.filter(mine) };
    };
    const todo = table.values();
    await Promise.all(Array.from({ length: 5 }, async () =>
    {
        for (const row of todo)
        {
            const { others, own } = await go(row, []);
            /* A part of the line of its own doubt isn't that line. */
            const parts = [...own, ...others].flatMap((line) => [line.slice(0, -1), line.slice(1), line.split(' ').at(-1), line.split(' ').at(-2)]).filter((part) => part && !own.includes(part));
            /* Nor is one that would take its failing leave not to wait. */
            const calls = row[1][2] ? [] : [/fine/, /api.me/];
            await go(row, [...others, ...parts, ...calls].map((doubt) => ({ doubt, reason: 'not that' })));
        }
    }));
    assert.deepEqual(wrong, []);
});

/* What's on any site, and moves, comes with a scroll or covers what's under it,
   none of it a change or in doubt. */
const bar = (style) => `<nav style="position:fixed;left:0;width:100%;height:60px;background:#ccc;${style}">Home</nav>`;
const ORDINARY = {
    'short': words(3),
    'long': words(150),
    'a bar on top': `${bar('top:0')}<main style="padding-top:60px">${words(60)}</main>`,
    'a bar at the foot': `<main style="padding-bottom:60px">${words(60)}</main>${bar('bottom:0')}`,
    'both bars': `${bar('top:0')}${words(60)}${bar('bottom:0')}`,
    'a bar that sticks': `<h1>Shop</h1><nav style="position:sticky;top:0;background:#ccc">Home</nav>${words(60)}`,
    'headings that stick': [0, 20, 40].map((n) => `<section><h2 style="position:sticky;top:0;background:#fff">From ${n}</h2>${words(20, n)}</section>`).join(''),
    'a table\'s head that sticks': `<table><thead style="position:sticky;top:0;background:#fff"><tr><th>Line</thead>${Array.from({ length: 90 }, (_, n) => `<tr><td>${n * 7919}`).join('')}</table>`,
    'a column at the side': `<div style="display:grid;grid-template-columns:100px 1fr"><aside style="position:sticky;top:0;height:500px">Contents</aside><main>${words(60)}</main></div>`,
    'a bar that hides going down': `${bar('top:0')}${words(90)}<script>let was = 0; onscroll = () => { document.querySelector('nav').style.transform = scrollY > was ? 'translateY(-100%)' : ''; was = scrollY; }</script>`,
    'a bar that shrinks': `${bar('top:0;transition:height .3s')}${words(60)}<script>onscroll = () => { document.querySelector('nav').style.height = scrollY > 50 ? '40px' : '60px'; }</script>`,
    'a way back up': `${words(60)}<button style="position:fixed;right:9px;bottom:9px" hidden>Up</button><script>onscroll = () => { document.querySelector('button').hidden = scrollY < 400; }</script>`,
    'how far it\'s read': `<i style="position:fixed;top:0;left:0;height:4px;background:teal"></i>${words(60)}<script>onscroll = () => requestAnimationFrame(() => { document.querySelector('i').style.width = 100 * scrollY / (document.documentElement.scrollHeight - innerHeight) + '%'; })</script>`,
    'which part is read': `<nav style="position:sticky;top:0;background:#fff"><a>One</a> <a>Two</a></nav><section>${words(30)}</section><section>${words(30, 30)}</section><script>const a = document.querySelectorAll('a'); document.querySelectorAll('section').forEach((s, n) => new IntersectionObserver(([e]) => { a[n].style.fontWeight = e.isIntersecting ? 700 : 400; }, { rootMargin: '-50% 0px' }).observe(s))</script>`,
    'parts that come in': `<style>section { opacity: 0; transition: opacity .4s } .in { opacity: 1 }</style>${[0, 20, 40].map((n) => `<section>${words(20, n)}</section>`).join('')}<script>const o = new IntersectionObserver((all) => all.forEach((e) => { if (e.isIntersecting) e.target.classList.add('in'); })); document.querySelectorAll('section').forEach((s) => o.observe(s))</script>`,
    'more as it\'s scrolled': `<main>${words(30)}</main><footer>Wait</footer><script>let n = 1; const o = new IntersectionObserver(async ([e]) => { if (!e.isIntersecting || n > 3) return; await fetch('/soon'); document.querySelector('main').insertAdjacentHTML('beforeend', Array.from({ length: 30 }, (_, i) => '<p>More ' + n + ', ' + i + '</p>').join('')); if (++n > 3) document.querySelector('footer').textContent = 'The end'; o.disconnect(); o.observe(document.querySelector('footer')); }); o.observe(document.querySelector('footer'))</script>`,
    'a call at each place': `${words(400)}<script>onscroll = () => { fetch('/soon'); }</script>`,
    'only the rows in sight': `<main style="position:relative;height:9000px"></main><script>const main = document.querySelector('main'), draw = () => { const from = Math.max(0, Math.floor(scrollY / 30) - 3); main.innerHTML = Array.from({ length: 40 }, (_, i) => from + i).filter((n) => n < 300).map((n) => '<p style="position:absolute;margin:0;top:' + 30 * n + 'px">Row ' + n + '</p>').join(''); }; addEventListener('scroll', () => requestAnimationFrame(draw)); draw()</script>`,
    'pictures as they come near': `${words(40)}${'<img loading="lazy" src="/red" alt="" width="50" height="50"><br>'.repeat(20)}`,
    'a count kept of what\'s read': `${words(60)}<script>onscroll = () => { clearTimeout(window.late); window.late = setTimeout(() => fetch('/fine?at=' + scrollY), 200); }</script>`,
    'a wheel that turns': `<style>@keyframes s { to { transform: rotate(1turn) } } i { display: block; width: 50px; height: 9px; background: red; animation: s .9s infinite linear }</style><i></i>${words(60)}`,
    'gray rows that shine': `<style>@keyframes s { from { background-position: 200% 0 } to { background-position: -200% 0 } } div { height: 30px; margin: 9px; background: linear-gradient(90deg, #eee, #fff, #eee) 0 0 / 200% 100%; animation: s 1.5s infinite }</style>${'<div></div>'.repeat(50)}<p>Soon</p>`,
    'a dot that pulses': `<style>@keyframes s { to { opacity: .3 } } i { position: fixed; bottom: 9px; right: 9px; width: 20px; height: 20px; background: red; animation: s 1.1s infinite alternate }</style><i></i>${words(60)}`,
    'words that pass by': `<style>@keyframes s { to { transform: translateX(-100%) } } p { white-space: nowrap } .by { overflow: hidden }</style><div class="by"><p style="animation:s 20s linear infinite">${'News as it comes. '.repeat(30)}</p></div>${words(50)}`,
    'slides that take turns': `<style>@keyframes s { 0%, 30% { opacity: 1 } 35%, 95% { opacity: 0 } } b { position: absolute; opacity: 0; animation: s 9s infinite }</style>${[0, 3, 6].map((n) => `<b style="animation-delay:-${n}s">Slide ${n}</b>`).join('')}<div style="height:99px"></div>${words(50)}`,
    'slides by a timer': `<h2>Slide 0</h2>${words(60)}<script>let n = 0; setInterval(() => { document.querySelector('h2').textContent = 'Slide ' + ++n % 4; }, 4000)</script>`,
    'a clock': `<nav style="position:fixed;top:0">Now</nav>${words(60)}<script>setInterval(() => { document.querySelector('nav').textContent = new Date().toISOString(); }, 100)</script>`,
    'drawn frame by frame': `<canvas width="300" height="100"></canvas>${words(50)}<script>const at = document.querySelector('canvas').getContext('2d'); const draw = (t) => { at.clearRect(0, 0, 300, 100); at.fillRect(150 + 90 * Math.sin(Date.now() / 700), 30, 30, 30); requestAnimationFrame(draw); }; draw()</script>`,
    'a page at a time': `<style>html { scroll-snap-type: y mandatory; scroll-behavior: smooth } section { height: 100vh; scroll-snap-align: start }</style>${bar('top:0')}${[1, 2, 3, 4].map((n) => `<section><h2 style="padding-top:70px">Part ${n}</h2></section>`).join('')}`,
    'moved by the scroll itself': `<style>@keyframes s { from { opacity: 0; transform: translateY(30px) } } h2 { animation: s linear both; animation-timeline: view(); animation-range: entry }</style>${[0, 20, 40].map((n) => `<h2>From ${n}</h2>${words(20, n)}`).join('')}`,
    'a picture behind that lags': `<div style="height:300px;overflow:hidden"><div class="back" style="height:500px;background:linear-gradient(teal, gold)"></div></div>${words(60)}<script>onscroll = () => { document.querySelector('.back').style.transform = 'translateY(' + scrollY / 3 + 'px)'; }</script>`,
    'a box over it all': `${words(60)}<div style="position:fixed;inset:0;background:#0008"></div><div role="dialog" aria-modal="true" style="position:fixed;inset:10% 20px;background:#fff">Sure?</div>`,
    'cookies to agree to': `${words(60)}<div style="position:fixed;bottom:0;left:0;right:0;height:300px;background:#fff">We keep some</div>`,
    'wider than the window': `<table>${Array.from({ length: 30 }, (_, n) => `<tr>${Array.from({ length: 20 }, (_, i) => `<td>${n * i * 7919}`).join('')}`).join('')}</table>`,
    'text of another size in view': `${words(30)}<h2 style="transition:font-size .3s">Big</h2>${words(30)}<script>new IntersectionObserver(([e]) => { e.target.style.fontSize = e.isIntersecting ? '40px' : '20px'; }).observe(document.querySelector('h2'))</script>`,
};

test('before-after: an ordinary page that\'s the same is said to be, each time', { skip: why }, async () =>
{
    const red = { contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"><circle r="50" fill="red"/></svg>' };
    const site = { ...ORDINARY, fine: words(1), soon: async () => { await new Promise((ok) => setTimeout(ok, 700)); return words(1); }, red }, names = Object.keys(ORDINARY), two = () => Promise.all([0, 1].map(() => spread(site, {}, names)));
    const [first, ...others] = [...await two(), ...await two()];
    for (const again of others)
    {
        const { same, text } = await join(first, again);
        assert.deepEqual(same.map((v) => v.page).sort(), [...names].sort(), text);
    }
});

/* Everything a run says of a view, each left out, emptied or made other, on one
   side and on both. */
const amiss = (view) =>
{
    const at = (v, [key, ...rest], to) => { const it = Array.isArray(v) ? [...v] : { ...v }; if (rest.length) it[key] = at(v[key], rest, to); else if (to === undefined) delete it[key]; else it[key] = to; return it; };
    const other = (v) => Array.isArray(v) ? [...v, 'a doubt'] : typeof v === 'string' ? `${v}x` : typeof v === 'number' ? v + 1 : typeof v === 'boolean' ? !v : v ? {} : 'a doubt';
    const keys = [...Object.keys(view).filter((key) => !['page', 'width', 'theme', 'textSize'].includes(key)).map((key) => [key]),
        ...Object.keys(view.checks).map((name) => ['checks', name]), ['masks', 0, 'selector'], ['masks', 0, 'boxes'], ['masks', 0, 'boxes', 0, 'width'], ['masks', 0, 'boxes', 0, 'x'], ['windows', 0, 'file'], ['windows', 0, 'boxes'], ['windows', 0, 'y']];
    return keys.flatMap((key) =>
    {
        const was = key.reduce((v, k) => v[k], view), told = `${key.join('.')}`;
        return [['without', undefined], ['no', null], ['another', other(was)]].filter(([, to]) => to !== was)
            .flatMap(([how, to]) => [[1, 0], [0, 1], [1, 1]].map((sides) => [`${how} ${told} ${sides}`, sides.map((s) => s ? at(view, key, to) : view)]))
            /* What was accepted is only for the page to tell; and a window or
               an end that's another is another on both sides alike. */
            .filter(([name]) => !/^another accepted|^another (height|path|cut|masks\.0\..*|windows\.0\.y) 1,1$|masks\.0\.boxes\.0\..* 1,1$|masks\.0\.selector 1,1$/.test(name));
    });
};

test('before-after: nothing is the same but by every check of either side', { skip: why }, async () =>
{
    const page = { a: `<b class="who">Ann</b>${words(3)}` }, mask = [{ selector: '.who', reason: 'who is on' }];
    const [a, b] = await Promise.all([run(page, { mask }), run(page, { mask })]);
    assert.deepEqual((await join(a, b)).same.map((v) => v.page), ['a']);

    const said = await Promise.all([a, b].map(async (r) => JSON.parse(await fs.readFile(path.join(r.out, 'views.json'), 'utf8'))));
    const cases = amiss(said[0].views[0]);
    assert.ok(cases.length > 100);
    const pictures = { empty: () => Buffer.alloc(0), half: (png) => png.subarray(0, png.length / 2), other: () => Buffer.from('GIF89a') };
    const outs = await Promise.all(said.map(async (list, s) =>
    {
        const out = path.join(dir, `amiss-${s}`), png = await fs.readFile(path.join([a, b][s].out, list.views[0].file));
        await fs.cp(path.join([a, b][s].out, 'pictures'), path.join(out, 'pictures'), { recursive: true });
        const views = [...cases.map(([name, sides]) => ({ ...sides[s], page: name })), { ...list.views[0], page: 'whole' }];
        for (const [how, make] of Object.entries(pictures))
            for (const sides of [[1, 0], [0, 1], [1, 1]])
            {
                const file = `pictures/${how}-${sides}.png`;
                await fs.writeFile(path.join(out, file), sides[s] ? make(png) : png);
                views.push({ ...list.views[0], page: `${how} picture ${sides}`, file });
            }
        await fs.writeFile(path.join(out, 'views.json'), JSON.stringify({ ...list, views }));
        return { out };
    }));
    const result = await join(...outs);
    assert.deepEqual(result.same.map((v) => v.page), ['whole']);
    assert.equal(result.changed.length, 0);
});

/* `context' with the `n'th thing its pages answer lost on the way. */
const losing = (n) =>
{
    let count = 0;
    const lost = async (answer) =>
    {
        const it = await answer;
        return it !== undefined && ++count === n ? undefined : it;
    };
    const wrap = (it) =>
    {
        for (const how of ['evaluate', 'evaluateAll', 'evaluateHandle', 'screenshot'])
            if (it?.[how])
            {
                const does = it[how].bind(it);
                it[how] = async (...all) => { const got = await lost(does(...all)); return how === 'evaluateHandle' ? wrap(got) : got; };
            }
        return it;
    };
    return { count: () => count, set: (context) =>
    {
        const open = context.newPage.bind(context);
        context.newPage = async () =>
        {
            const page = wrap(await open()), find = page.locator.bind(page);
            page.locator = (...all) => wrap(find(...all));
            return page;
        };
    } };
};

test('before-after: nothing is the same with any answer of a page lost', { skip: why }, async () =>
{
    /* A level apart, which no eye sees, so the pictures are compared. */
    const page = (color) => ({ a: `<b class="who" style="display:block;color:#eee">Ann</b><p style="color:${color}">Here</p><div style="height:1200px"></div>` });
    const options = { mask: [{ selector: '.who', reason: 'who is on' }] }, all = losing(0);
    const [a, b] = await Promise.all([run(page('#222'), options, undefined, {}, all.set), run(page('#232323'), options)]);
    assert.deepEqual((await join(a, b)).same.length, 1);
    assert.ok(all.count() > 20, `${all.count()}`);

    const wrong = [], todo = Array.from({ length: all.count() }, (_, n) => n + 1).values();
    await Promise.all(Array.from({ length: 8 }, async () =>
    {
        for (const n of todo)
        {
            const it = losing(n), r = await run(page('#222'), options, undefined, {}, it.set), twin = { out: `${r.out}-twin` };
            await fs.cp(r.out, twin.out, { recursive: true });
            for (const pair of [[r, b], [b, r], [r, twin]])
                if ((await join(...pair)).same.length)
                    wrong.push(`${n} of ${all.count()}: ${r.text}`);
        }
    }));
    assert.deepEqual(wrong, []);

    const joined = losing(0), by = (it) => ({ newContext: async () => { const context = await browser.newContext(); it.set(context); return context; } });
    await beforeAfter(by(joined), a.out, b.out, { out: path.join(dir, 'answers') });
    assert.ok(joined.count() >= 3);
    for (let n = 1; n <= joined.count(); n++)
        assert.equal((await beforeAfter(by(losing(n)), a.out, b.out, { out: path.join(dir, `answers-${n}`) })).same.length, 0, `answer ${n}`);
});

test('before-after: a page over the size limit is a doubt in a finished report', { skip: why }, async () =>
{
    const tall = `<div style="height:15000px;background:linear-gradient(red, blue)"></div>${words(200)}`, wide = '<div style="width:20000px;height:50px;background:linear-gradient(90deg, red, blue)"></div>';
    const site = { grew: [words(20), tall], shrank: [tall, words(20)], tall: [tall, tall], wide: [wide, wide], widened: [words(3), wide], fine: [words(3), words(3)] };
    const [a, b] = await Promise.all([0, 1].map((side) => run(Object.fromEntries(Object.entries(site).map(([name, pages]) => [name, pages[side]])))));
    const result = await join(a, b), names = (list) => list.map((v) => v.page).sort();
    assert.deepEqual(names(result.same), ['fine'], result.text);
    assert.deepEqual(names([...result.doubted, ...result.missing]), ['grew', 'shrank', 'tall', 'wide', 'widened'], result.text);
    assert.ok(names(result.changed).includes('grew') && names(result.changed).includes('shrank'), result.text);
    assert.ok(await fs.stat(result.index));
});

test('before-after: a change that\'s only in the window is shown from where it was seen', { skip: why }, async () =>
{
    const [was, is] = ['one', 'two'].map((side) => ({ a: scrolled('tell()', side), b: words(3) }));
    const result = await both(was, is), [view] = result.changed;
    assert.deepEqual([result.changed.length, result.same.length, view.heights], [1, 1, [900, 900]]);
    assert.ok(view.stop.y > 700 && view.stop.y < 1500, JSON.stringify(view.stop));
    assert.match(result.text, new RegExp(`of the window, scrolled to 0,${view.stop.y}`));
    await opened(result, {}, async (page) =>
        assert.match(await page.locator('section.page').innerText(), new RegExp(`The picture of the whole page is the same\\. This is the window scrolled ${view.stop.y} px down\\.`)));
});

test('shoot: what a page does as it\'s left isn\'t the next one\'s doing', { skip: why }, async () =>
{
    const leaves = `<p>Here</p><script>addEventListener('pagehide', () => { fetch('/none', { keepalive: true }); }); setInterval(() => fetch('/none').catch(() => {}), 40)</script>`;
    const { views } = await run({ a: leaves, b: words(2), c: leaves, d: words(2) }, { time: null });
    assert.deepEqual(views.map((v) => doubtsOf(v).length > 0), [true, false, true, false], JSON.stringify(views.map(doubtsOf)));
});

test('before-after: a doubt the caller takes is listed with why, and nothing waits for it', { skip: why }, async () =>
{
    const accept = [{ doubt: 'still waiting for /never', reason: 'news <as> it comes' }, { doubt: /compared of main#list\b/g, reason: 'the list has pages of its own' }, { doubt: 'nav', reason: 'no longer' }, { doubt: /for \/news/, reason: 'waited for all the same' }];
    const site = { a: `<script>fetch("/never")</script>${shell}${words(60)}</main>`, b: '<p>Here</p><script>fetch("/never"); undefined.name</script>', c: '<p>Here</p><script>fetch("/news")</script>', never: () => new Promise(() => {}), news: () => new Promise(() => {}) };
    const [first, second] = await Promise.all([0, 1].map(() => run(site, { accept }, ['a', 'b', 'c']))), result = await join(first, second);

    assert.deepEqual(first.views.map((v) => doubtsOf(v).filter((d) => d.startsWith('still busy'))), [[], [], ['still busy with the network after 5 s']]);
    assert.deepEqual([result.same.map((v) => v.page), result.doubted.map((v) => [v.page, v.doubts.length])], [['a'], [['b', 1], ['c', 1]]], result.text);
    await opened(result, {}, async (page) =>
    {
        const last = await page.locator('main > details').last().innerText();
        assert.match(last, /\/never: news <as> it comes \(in 2 views\)/);
        assert.match(last, /main#list.*: the list has pages of its own \(in 1 view\)/);
        assert.match(last, /nav: no longer \(there was no such doubt\)/);
    });
});

test('before-after: a changed page in doubt says so on its card', { skip: why }, async () =>
{
    const bad = '<img src="/none.png" alt="">';
    const result = await both({ a: words(3), b: words(3) }, { a: words(4) + bad, b: words(4) });
    assert.deepEqual([result.changed.length, result.doubted.map((v) => v.page)], [2, ['a']]);
    await opened(result, {}, async (page) =>
    {
        assert.match(await page.locator('header').innerText(), /2 of 2 pages changed, 1 page can't be vouched for/);
        assert.deepEqual(await page.locator('section.page').evaluateAll((all) => all.map((e) => /In doubt: after, failed: \/none\.png/.test(e.innerText))), result.changed.map((v) => v.page === 'a'));
    });
});

test('shoot: draws what comes with a scroll, and what was opened as it is', { skip: why }, async () =>
{
    const reveal = '<div style="height:3000px"></div><p>Low</p><script>onscroll = () => { document.body.dataset.at = scrollY; document.querySelector("p").style.background = "red"; }</script>';
    const menu = '<button onclick="this.nextElementSibling.hidden = false">Menu</button><nav hidden style="background:red">Items</nav><div style="height:3000px"></div><script>onscroll = () => { document.querySelector("nav").hidden = true; }</script>';
    /* What's far down a page that isn't scrolled, and what comes late. */
    const far = '<div style="height:14000px"></div><img loading="lazy" src="/red" alt="" width="50" height="50">', late = '<p>Wait</p><script>fetch("/red").then(() => { document.querySelector("p").textContent = "Here"; })</script>';
    const red = () => new Promise((ok) => setTimeout(() => ok({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"><circle r="50" fill="red"/></svg>' }), 450));
    const calm = '<p>Here</p><script>if (matchMedia("(prefers-reduced-motion: reduce)").matches) document.querySelector("p").style.background = "red"</script>';
    /* What stays once it has come, a way back up that only follows the window,
       and a picture's place taken by the picture. */
    const once = `${sale('e.style.opacity = +(on || e.style.opacity === "1")')('one')}<button style="position:fixed;bottom:0;visibility:hidden">Up</button>
        <h3>Wait</h3><script>addEventListener('scroll', () => { document.querySelector('button').style.visibility = scrollY ? 'visible' : 'hidden'; if (!scrollY) document.querySelector('h3')?.replaceWith('Here'); })</script>`;
    const site = { reveal, menu, far, late, calm, once, red }, more = { menu: { open: (page) => page.click('button') }, far: { open: async () => {} } };
    const { out, views } = await spread(site, {}, ['reveal', 'menu', 'far', 'late', 'calm', 'once'], more);
    const plain = await spread({ once, reveal: reveal.replace('"red"', '""'), menu: menu.replace('background:red', ''), far: far.replace('src="/red"', ''), late: '<p>Here</p>', calm: '<p>Here</p>' }, {}, ['reveal', 'menu', 'far', 'late', 'calm', 'once'], more);

    assert.deepEqual(views.map((v) => [v.failed, ...doubtsOf(v)]), [[null], [null], [null], [null], [null], [null]]);
    assert.deepEqual((await join({ out }, plain)).changed.map((v) => v.page).sort(), ['calm', 'far', 'menu', 'reveal']);
});

test('shoot: a page longer than the window is drawn at its text size', { skip: why }, async () =>
{
    const page = (size) => ({ a: `<style>html { font-size: ${size} } body { font-size: 1rem }</style><b class="who">Ann</b>${words(60)}<p style="height:10vh;background:teal">Low</p>` });
    const mask = [{ selector: '.who', reason: 'who is on' }];
    const [large, pixels] = await Promise.all([run(page('medium'), { mask, textSizes: [200] }), run(page('32px'), { mask })]);
    const [a, b] = await Promise.all([large, pixels].map((r) => fs.readFile(path.join(r.out, r.views[0].file ?? 'views.json'))));
    assert.ok(a.readUInt32BE(20) > 4000);
    assert.ok(a.equals(b), large.text);
});

test('before-after: a page that couldn\'t be drawn is said at the top', { skip: why }, async () =>
{
    const leaves = (ms) => `<p>Here</p><script>fetch("/x").then(() => setTimeout(() => { location = "/_login"; }, ${ms}))</script>`;
    const a = await run({ fine: words(2), down: { status: 500, body: '' }, moved: '<script>history.replaceState(0, "", "/login")</script>', old: words(2), opened: leaves(300), later: leaves(3000), _login: words(1) }, {}, ['fine', 'down', 'moved', 'old', 'opened', 'later'], { opened: { open: async () => {} } });
    const b = await run({ fine: words(2), down: words(2), moved: words(1), opened: words(2), later: words(2), shut: words(2) }, {}, undefined, { shut: { open: async () => { throw new Error('\x1b[2mno <menu>\nat all'); } } });
    const result = await join(a, b);

    assert.deepEqual(Object.fromEntries(result.missing.map((v) => [v.page, v.failed])), {
        down: ['answered 500', null], moved: ['went to /login', null], opened: ['went to /_login', null], later: ['went to /_login', null], shut: ['not in this run', 'no <menu>'], old: [null, 'not in this run'] });
    assert.match(result.text, /^0 of 7 pages changed, in 0 of 7 views; 6 not drawn on both sides/);
    await opened(result, {}, async (page) =>
    {
        const first = page.locator('main > *').first();
        assert.match(await first.innerText(), /^Not drawn on both sides/);
        assert.match(await first.innerText(), /shut: before: not in this run; after: no <menu>/);
        assert.equal(await first.locator('a').count(), 5);
        assert.match(await page.locator('header').innerText(), /Nothing changed in 1 view of 1 page, 6 not drawn/);
    });
});

test('before-after: what\'s masked is on the card, and an idle mask is said', { skip: why }, async () =>
{
    const mask = [{ selector: '.who', reason: 'who is <on>' }, { selector: '.busy', reason: 'only on a page in doubt' }, { selector: '.old', reason: 'long gone' }];
    const busy = '<b class="busy">Ann</b><p aria-busy="true">Wait</p>';
    const result = await both({ a: `<b class="who">Ann</b>${words(2)}`, busy }, { a: `<b class="who">Ann</b>${words(3)}`, busy }, { mask });

    assert.deepEqual(result.doubted.map((v) => v.page), ['busy']);
    await opened(result, {}, async (page) =>
    {
        assert.match(await page.locator('section.page').innerText(), /Masked: \.who \(1\), who is <on>\./);
        const left = await page.locator('main > details').last().innerText();
        assert.match(left, /\.old: long gone \(nothing anywhere matches it\)/);
        assert.match(left, /\.busy: only on a page in doubt \(up to 1 in a view, in 1 view\)/);
    });
});

test('before-after: a row more or less is let go only where it\'s background', { skip: why }, async () =>
{
    const page = (rule) => `${words(9)}<hr style="border:0;margin:0 -20px;height:${rule}px;background:red">${words(9, 9)}`;
    const { changed: [view] } = await both({ a: page(1) }, { a: `<div style="height:60px;background:gold"></div>${page(2)}` });
    assert.deepEqual([view.places.length, view.rounding.length], [1, 1], JSON.stringify(view));
});

test('before-after: a long page is cut, and what\'s pushed off its end isn\'t gone', { skip: why }, async () =>
{
    const { changed, text } = await both({ a: words(700) }, { a: '<h1>New here</h1>' + words(700) });
    assert.equal(changed[0].places.length, 1);
    assert.match(text, /after: only its first 16000 px were compared of \d+/);
});

test('before-after: words from the app or the caller are only words', { skip: why }, async () =>
{
    const bad = '</script><img src="http://evil.test/x" onerror="document.title = \'got in\'">&amp;';
    const site = (n) => ({ [bad]: words(n) });
    const result = await both(site(2), site(3), { mask: [{ selector: 'p:nth-child(99)', reason: bad }] },
        { join: { title: bad, versions: [bad, bad], date: bad } });

    await opened(result, {}, async (page) =>
    {
        assert.equal(await page.title(), bad);
        assert.deepEqual(await page.locator('h1, h2, dd, main li').evaluateAll((all) => all.map((e) => e.textContent.includes('<img src'))), [true, true, true, true, true, true]);
        assert.equal(await page.locator('img[src*=evil], [onerror]').count(), 0);
        assert.equal(await page.locator('img').count(), 2);
    });
});

test('before-after: the pictures are only pixels, exact or smaller', { skip: why }, async () =>
{
    const noise = '<canvas width="300" height="300"></canvas><script>const at = document.querySelector("canvas").getContext("2d"), d = at.createImageData(300, 300); for (let i = 0; i < d.data.length; i++) d.data[i] = i % 4 === 3 ? 255 : 128 + 60 * Math.random(); at.putImageData(d, 0, 0)</script>';
    const result = await both({ flat: photo(48), photo: noise }, { flat: photo(90), photo: noise });
    const out = path.dirname(result.index), kinds = {};

    assert.deepEqual((await fs.readdir(path.join(out, 'pictures'))).sort(), ['1-after.webp', '1-before.webp', '2-same.webp']);
    assert.deepEqual((await fs.readdir(out)).sort(), ['index.html', 'pictures']);
    for (const file of await fs.readdir(path.join(out, 'pictures')))
    {
        const body = await fs.readFile(path.join(out, 'pictures', file)), chunks = [];
        assert.equal(body.readUInt32LE(4), body.length - 8);
        for (let at = 12; at < body.length; at += 8 + body.readUInt32LE(at + 4) + body.readUInt32LE(at + 4) % 2)
            chunks.push(body.toString('latin1', at, at + 4));
        kinds[file] = chunks;
    }
    assert.deepEqual(kinds, { '1-after.webp': ['VP8L'], '1-before.webp': ['VP8L'], '2-same.webp': ['VP8 '] });
    await opened(result, {}, async (page) => assert.deepEqual(await page.locator('img').evaluateAll((all) => Promise.all(all.map((i) => i.decode().then(() => i.naturalWidth)))), [390, 390]));
});

test('before-after: flips by a tap, a swipe and the keyboard, in the same place', { skip: why }, async () =>
{
    const button = (color) => `${words(20)}<button style="background:${color}">Save</button>${words(9)}<b style="background:${color}">Two</b>${words(9)}`;
    const result = await both({ a: button('#ccc') }, { a: button('#f00') }, { widths: [390, 1280] });

    await opened(result, { hasTouch: true, isMobile: true }, async (page) =>
    {
        const shown = () => page.locator('.side:not([hidden]) img').evaluateAll((all) => all.map((i) => i.alt.split(':')[0]));
        const stage = page.locator('.stage'), box = await stage.boundingBox();
        await page.evaluate(() =>
        {
            window.said = [];
            new MutationObserver((all) => all.forEach((m) => window.said.push(m.target.textContent))).observe(document.body, { subtree: true, childList: true });
        });
        const said = () => page.evaluate(() => { const live = [...document.querySelectorAll('[role=status], [aria-live]')].map((e) => e.textContent); return [live, window.said.filter((t) => live.includes(t)).length]; });
        for (const side of await page.locator('.side').all())
            assert.ok((await side.locator('b').boundingBox()).y + (await side.locator('b').boundingBox()).height <= (await side.locator('.win').boundingBox()).y, 'its name is over none of it');
        assert.deepEqual(await shown(), ['After']);
        await stage.tap();
        assert.deepEqual(await shown(), ['Before']);
        assert.deepEqual(await stage.boundingBox(), box);

        const chrome = await page.context().newCDPSession(page), y = box.y + 80;
        const swipe = async (...xs) =>
        {
            for (const [n, x] of xs.entries())
                await chrome.send('Input.dispatchTouchEvent', { type: n ? 'touchMove' : 'touchStart', touchPoints: [{ x, y }] });
            await chrome.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        };
        await swipe(300, 250, 150);
        assert.deepEqual(await shown(), ['After']);
        await swipe(300, 250, 150);
        assert.deepEqual(await shown(), ['After'], 'the same way again');
        await swipe(100, 180, 250);
        assert.deepEqual(await shown(), ['Before']);

        await page.getByRole('button', { name: 'After: a' }).press('Enter');
        assert.deepEqual(await shown(), ['After']);
        assert.equal(await page.getByRole('button', { name: 'After', pressed: true }).count(), 1);
        assert.deepEqual(await said(), [[''], 0], 'a button that is pressed says so itself');
        await page.getByRole('button', { name: 'Next change: a' }).press('Enter');
        assert.deepEqual(await said(), [[`2 of 2: ${await page.locator('section.page > p').nth(1).innerText()}`], 1]);
        assert.match(await page.locator('.hand').innerText(), /2 of 2/);

        await page.getByRole('radio', { name: 'Flip' }).press('ArrowRight');
        assert.deepEqual(await shown(), ['Before', 'After']);
        const clip = () => page.locator('.side.after').evaluate((e) => e.style.clipPath);
        const was = await clip();
        await page.getByRole('slider').press('ArrowRight');
        assert.notEqual(await clip(), was);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    });
    await opened(result, { viewport: { width: 1280, height: 900 } }, async (page) =>
    {
        const [a, b] = await page.locator('.win').evaluateAll((all) => all.map((e) => e.getBoundingClientRect().toJSON()));
        assert.ok(b.left >= a.right && a.top === b.top, 'side by side');
        await page.getByRole('radio', { name: 'Slider' }).check();
        const box = await page.locator('.stage').boundingBox(), at = () => page.locator('.side.after').evaluate((e) => e.style.clipPath);
        const to = (part) => page.mouse.move(box.x + part * box.width, box.y + 50), first = await at();
        await to(0.3);
        await page.mouse.down();
        await to(0.6);
        const left = await at();
        assert.notEqual(left, first);
        await page.mouse.up();
        await to(0.9);
        assert.equal(await at(), left, 'let go of');
        await page.getByRole('radio', { name: 'Side by side' }).check();
        /* Made narrow, there's no room for that. */
        await page.setViewportSize({ width: 390, height: 844 });
        await page.locator('.side.before[hidden]').waitFor({ state: 'attached' });
    });
});

test('before-after: without scripts, each view\'s pictures are a link away', { skip: why }, async () =>
{
    const result = await both({ a: words(3), b: words(3) }, { a: words(4), b: words(3) }, { widths: [390, 800] });
    await opened(result, { javaScriptEnabled: false }, async (page) =>
        assert.deepEqual(await page.locator('section.page a').evaluateAll((all) => all.map((e) => e.getAttribute('href'))),
            ['pictures/1-before.webp', 'pictures/1-after.webp', 'pictures/2-before.webp', 'pictures/2-after.webp']));
});

test('before-after: the page itself has nothing cut, small, faint or unnamed', { skip: why }, async () =>
{
    const axe = createRequire(import.meta.url)('axe-core').source;
    const site = (n) => ({ a: words(n), b: words(2 * n), c: words(3 * n), d: words(4 * n), same: words(2), ...n > 3 ? { new: words(2) } : {} });
    const result = await both(site(3), { ...site(4), odd: '<img src="/none.png" alt="">', b: `${words(8)}<img src="/none.png" alt="">` }, { accept: [{ doubt: '/other', reason: 'the other' }], themes: ['light', 'dark'], mask: [{ selector: 'p:first-child', reason: 'the first' }] });

    for (const width of [390, 1280])
        for (const colorScheme of ['light', 'dark'])
            await opened(result, { viewport: { width, height: 900 }, colorScheme, bypassCSP: true }, async (page) =>
            {
                for (const s of await page.locator('summary').all())
                    if (!await s.evaluate((e) => e.parentElement.open))
                        await s.click();
                const { findings } = await layout(page, { ignore: [{ selector: '.win img', kind: 'cut', reason: 'only the part that changed is shown' }] });
                assert.deepEqual(findings.map((f) => [f.id, f.name, f.detail]), []);
                await page.evaluate(axe);
                for (const how of await page.locator('input[name=how]:visible').all())
                {
                    await how.check();
                    assert.deepEqual(await page.evaluate(async () => (await window.axe.run()).violations.map((v) => [v.id, v.nodes[0].html])), []);
                }
            });
});

test('before-after: refuses what can\'t work, and keeps no half of a run', { skip: why }, async () =>
{
    await assert.rejects(run({ a: words(1) }, { mask: [{ selector: 'p' }] }), /mask needs a selector and a reason/);
    await assert.rejects(run({ a: words(1) }, { time: 'noon' }), /no such time: noon/);
    await assert.rejects(run({ a: words(1) }, { widths: [] }), /shoot: widths is empty/);

    const a = await run({ a: words(1) }), b = await run({ a: words(1) });
    /* Nothing that was there is touched, whosever it is. */
    const full = path.join(dir, 'full'), kept = path.join(full, 'pictures', 'run'), all = async () => (await fs.readdir(full, { recursive: true })).sort();
    await fs.cp(a.out, kept, { recursive: true });
    const there = await all();
    for (const act of [() => join({ out: kept }, b, { out: full }), () => join(b, { out: kept }, { out: full }), () => join(a, b, { out: kept }), () => run({ a: words(1) }, { out: full })])
        await assert.rejects(act(), /has something in it/);
    assert.deepEqual(await all(), there);

    await assert.rejects(join(a, a), /is both runs/);
    for (const [what, options] of [['accept', { accept: [{ doubt: 'a', reason: 'b' }] }], ['time', { time: '2026-01-02T12:00:00Z' }], ['height', { height: 800 }]])
        await assert.rejects(join(a, await run({ a: words(1) }, options)), new RegExp(`the runs differ in ${what}: `));

    /* What one run doesn't say of itself isn't known to be the other's. */
    const said = JSON.parse(await fs.readFile(path.join(a.out, 'views.json'), 'utf8')), odd = path.join(dir, 'odd');
    for (const browser of [null, undefined])
    {
        await fs.mkdir(odd, { recursive: true });
        await fs.writeFile(path.join(odd, 'views.json'), JSON.stringify({ ...said, settings: { ...said.settings, browser } }));
        for (const pair of [[a, { out: odd }], [{ out: odd }, a]])
            await assert.rejects(join(...pair), /the runs differ in browser: /);
    }

    const [odder, oddest] = ['odder', 'oddest'].map((name) => path.join(dir, name));
    for (const what of ['height', 'browser', 'time'])
    {
        const { [what]: _, ...settings } = said.settings;
        for (const out of [odder, oddest])
        {
            await fs.mkdir(out, { recursive: true });
            await fs.writeFile(path.join(out, 'views.json'), JSON.stringify({ ...said, settings }));
        }
        await assert.rejects(join({ out: odder }, { out: oddest }), new RegExp(`neither run says its ${what}`));
    }

    /* As a run that's killed would leave it. */
    let half;
    const out = path.join(dir, 'half');
    await run({ a: words(1) }, { out }, ['a'], { a: { open: async () => { half = await join({ out }, b).catch((e) => e.message); } } });
    assert.match(half, /ENOENT.*views\.json/);
});
