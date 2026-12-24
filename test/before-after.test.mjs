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
const run = async (site, options = {}, names = Object.keys(site), more = {}) =>
{
    const context = await browser.newContext({ baseURL: 'http://site.test' }), out = options.out ?? path.join(dir, `run-${++runs}`);

    try
    {
        await context.route('**/*', async (r) =>
        {
            const page = site[decodeURIComponent(new URL(r.request().url()).pathname.slice(1))] ?? { status: 404, body: 'Not here' };
            const it = typeof page === 'function' ? await page() : page;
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
const join = (a, b, options = {}) => beforeAfter(browser, a.out, b.out, { out: path.join(dir, `page-${++runs}`), ...options });
const both = async (was, is, options = {}, more = {}) =>
{
    const names = [...new Set([...Object.keys(is), ...Object.keys(was)])];
    return join(await run(was, options, names, more), await run(is, options, names, more), more.join);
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

test('before-after: two runs of one build have no changes', { skip: why }, async () =>
{
    let n = 0;
    const slow = (r) => new Promise((ok) => setTimeout(() => ok(r), 40 * (n++ % 3)));
    const picture = { contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"><circle r="50" fill="red"/></svg>' };
    const site = {
        clock: '<p></p><script>const tell = () => { document.querySelector("p").textContent = new Date().toISOString(); }; tell(); setInterval(tell, 70)</script>',
        dice: '<p></p><script>document.querySelector("p").textContent = Math.random()</script>',
        spin: '<style>@keyframes s { to { transform: rotate(1turn) } } i { display: block; width: 50px; height: 9px; background: red; animation: s 1.7s infinite linear }</style><i></i><input autofocus>',
        slides: '<p></p><script>let n = 0; setInterval(() => { document.querySelector("p").textContent = `Slide ${++n % 5}`; }, 5000)</script>',
        lazy: `<div style="height:5000px"></div><img loading="lazy" src="/picture" alt=""><b hidden>Seen</b><script>new IntersectionObserver(([e]) => { if (e.isIntersecting) document.querySelector("b").hidden = false; }).observe(document.querySelector("img"))</script>`,
        late: '<p>Wait</p><script>fetch("/picture").then(() => { document.querySelector("p").textContent = "Here"; })</script>',
        server: () => `<p>Drawn ${process.hrtime.bigint()}</p><span class="who" style="display:inline-block;padding:0 ${n++ % 7}px">${n}</span>`,
    };
    const pages = Object.keys(site), more = { server: { mask: [{ selector: 'p', reason: 'the server\'s time' }] } };
    const options = { themes: ['light', 'dark'], mask: [{ selector: '.who', reason: 'who is on' }] };
    const go = (o, m) => run({ ...site, picture: () => picture }, { ...options, ...o }, pages, m);
    await slow();

    const { changed, same, missing } = await join(await go({}, more), await go({}, more));
    assert.deepEqual([changed.map((v) => [v.page, v.places]), missing], [[], []]);
    assert.equal(same.length, pages.length * 2);

    /* They do differ, left alone. */
    const alone = { time: null, mask: [], themes: ['light'] };
    const loose = await join(await go(alone), await go(alone));
    assert.deepEqual([...new Set(loose.changed.map((v) => v.page))].sort(), ['clock', 'server']);
    assert.match(loose.text, /clock at 390 px.*: still moving at \d+, \d+/);
    assert.doesNotMatch(loose.text, /spin.*still moving/);
});

test('shoot: draws what comes with a scroll, and what was opened as it is', { skip: why }, async () =>
{
    const reveal = '<div style="height:3000px"></div><p>Low</p><script>onscroll = () => { document.body.dataset.at = scrollY; document.querySelector("p").style.background = "red"; }</script>';
    const menu = '<button onclick="this.nextElementSibling.hidden = false">Menu</button><nav hidden style="background:red">Items</nav><div style="height:3000px"></div><script>onscroll = () => { document.querySelector("nav").hidden = true; }</script>';
    /* What's far down a page that isn't scrolled, and what comes late. */
    const far = '<div style="height:14000px"></div><img loading="lazy" src="/red" alt="" width="50" height="50">', late = '<p>Wait</p><script>fetch("/red").then(() => { document.querySelector("p").textContent = "Here"; })</script>';
    const red = () => new Promise((ok) => setTimeout(() => ok({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"><circle r="50" fill="red"/></svg>' }), 450));
    const site = { reveal, menu, far, late, red }, more = { menu: { open: (page) => page.click('button') }, far: { open: async () => {} } };
    const { out, views } = await run(site, {}, ['reveal', 'menu', 'far', 'late'], more);
    const plain = await run({ reveal: reveal.replace('"red"', '""'), menu: menu.replace('background:red', ''), far: far.replace('src="/red"', ''), late: '<p>Here</p>' }, {}, ['reveal', 'menu', 'far', 'late'], more);

    assert.deepEqual(views.map((v) => [v.failed, ...v.notes]), [[null], [null], [null], [null]]);
    assert.deepEqual((await join({ out }, plain)).changed.map((v) => v.page).sort(), ['far', 'menu', 'reveal']);
});

test('before-after: a page that couldn\'t be drawn is said at the top', { skip: why }, async () =>
{
    const a = await run({ fine: words(2), down: { status: 500, body: '' }, moved: '<script>history.replaceState(0, "", "/login")</script>', old: words(2) });
    const b = await run({ fine: words(2), down: words(2), moved: words(1), shut: words(2) }, {}, undefined, { shut: { open: async () => { throw new Error('\x1b[2mno <menu>\nat all'); } } });
    const result = await join(a, b);

    assert.deepEqual(Object.fromEntries(result.missing.map((v) => [v.page, v.failed])), {
        down: ['answered 500', null], moved: ['went to /login', null], shut: ['not in this run', 'no <menu>'], old: [null, 'not in this run'] });
    assert.match(result.text, /^0 of 5 pages changed, in 0 of 5 views; 4 not drawn on both sides/);
    await opened(result, {}, async (page) =>
    {
        const first = page.locator('main > *').first();
        assert.match(await first.innerText(), /^Not drawn on both sides/);
        assert.match(await first.innerText(), /shut: before: not in this run; after: no <menu>/);
        assert.equal(await first.locator('a').count(), 3);
        assert.match(await page.locator('header').innerText(), /Nothing changed in 1 view of 1 page, 4 not drawn/);
    });
});

test('before-after: a masked thing that\'s gone is a change, and an idle mask is said', { skip: why }, async () =>
{
    const mask = [{ selector: '.who', reason: 'who is <on>' }, { selector: '.old', reason: 'long gone' }];
    const result = await both({ a: `${words(2)}<b class="who" style="position:fixed;top:0;right:0">Ann</b>` }, { a: words(2) }, { mask });

    assert.deepEqual(result.changed.map((v) => v.masks[0].counts), [[1, 0]]);
    await opened(result, {}, async (page) =>
    {
        assert.match(await page.locator('section.page').innerText(), /Masked: \.who \(1 before, 0 after\), who is <on>\./);
        assert.match(await page.locator('main > details').last().innerText(), /\.old: long gone \(nothing anywhere matches it\)/);
    });
});

test('before-after: a long page is cut, and what\'s pushed off its end isn\'t gone', { skip: why }, async () =>
{
    const { changed, text } = await both({ a: words(700) }, { a: '<h1>New here</h1>' + words(700) });
    assert.equal(changed[0].places.length, 1);
    assert.match(text, /after: only its first 16000 px of \d+ are shown and compared/);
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
    await opened(result, {}, async (page) => assert.ok(await page.locator('img').evaluateAll((all) => all.every((i) => i.decode().then(() => i.naturalWidth === 390)))));
});

test('before-after: flips by a tap, a swipe and the keyboard, in the same place', { skip: why }, async () =>
{
    const button = (color) => `${words(20)}<button style="background:${color}">Save</button>${words(9)}<b style="background:${color}">Two</b>${words(9)}`;
    const result = await both({ a: button('#ccc') }, { a: button('#f00') }, { widths: [390, 1280] });

    await opened(result, { hasTouch: true, isMobile: true }, async (page) =>
    {
        const shown = () => page.locator('.side:not([hidden]) img').evaluateAll((all) => all.map((i) => i.alt.split(':')[0]));
        const stage = page.locator('.stage'), box = await stage.boundingBox();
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

        await page.getByRole('button', { name: 'After' }).press('Enter');
        assert.deepEqual(await shown(), ['After']);
        assert.equal(await page.getByRole('button', { name: 'After', pressed: true }).count(), 1);
        await page.getByRole('button', { name: 'Next change' }).press('Enter');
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
        /* Made narrow, there's no room for that. */
        await page.setViewportSize({ width: 390, height: 844 });
        await page.locator('.side.before[hidden]').waitFor({ state: 'attached' });
    });
});

test('before-after: the page itself has nothing cut, small, faint or unnamed', { skip: why }, async () =>
{
    const axe = createRequire(import.meta.url)('axe-core').source;
    const site = (n) => ({ a: words(n), b: words(2 * n), c: words(3 * n), d: words(4 * n), same: words(2), ...n > 3 ? { new: words(2) } : {} });
    const result = await both(site(3), site(4), { themes: ['light', 'dark'], mask: [{ selector: 'p:first-child', reason: 'the first' }] });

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

    const a = await run({ a: words(1) });
    await assert.rejects(beforeAfter(browser, a.out, a.out, { out: a.out }), /one of the runs/);
    assert.ok(await fs.stat(path.join(a.out, a.views[0].file)));

    /* As a run that's killed would leave it. */
    let half;
    await run({ a: words(1) }, { out: a.out }, ['a'], { a: { open: async () => { half = await join(a, a).catch((e) => e.message); } } });
    assert.match(half, /ENOENT.*views\.json/);
});
