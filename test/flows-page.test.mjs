/*
 * Copyright (C) 2026 Misha Nasledov <misha@nasledov.com>
 *
 * SPDX-License-Identifier: MIT
 */

/*
 * The page flows() writes from a flow and its pictures, as Chromium has it.
 */

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { parse, stringify } from 'yaml';

import { pageErrors } from '../node/errors.mjs';
import { flows } from '../node/flows.mjs';
import { render } from '../node/flows/doc.mjs';
import { layout } from '../node/layout.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE = path.join(root, 'test/fixtures/flows/library.yaml');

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

let tmp, browser, png, shots;
const folder = () => fs.mkdtemp(path.join(tmp, 'd-'));
const pictures = async (names, dir) =>
{
    dir ??= await folder();
    for (const name of names)
        await fs.writeFile(path.join(dir, `${name}.png`), png);
    return dir;
};
const variants = (name, widths = [390, 1280]) => widths.flatMap((w) => [`${name}-${w}-light`, `${name}-${w}-dark`]);
const SCREENS = ['signed-out', 'search', 'help-holds', 'book', 'placed', 'waiting', 'refused', 'ready'];

before(async () =>
{
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'shotbox-flows-page-'));
    if (why)
        return;
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 390, height: 1500 } });
    await page.setContent('<body style="background: #cdd">');
    png = await page.screenshot();
    await page.close();
    shots = [
        { label: 'built', dir: await pictures([...SCREENS.flatMap((s) => variants(s)), ...variants('help-small', [390]), 'book-390-light-text200']) },
        { label: 'mockup', dir: await pictures(variants('m-pick')) },
    ];
});
after(async () =>
{
    await browser?.close();
    await fs.rm(tmp, { recursive: true, force: true });
});

const write = async (flow = FIXTURE, more = {}) =>
{
    const out = more.out ?? await folder();
    const got = await flows(browser, flow, { shots, ...more, out });
    return { out, ...got };
};

/* The page open at `width', with what it asked for and what it complained of. */
const open = async (out, { width = 390, colorScheme = 'light' } = {}) =>
{
    const page = await browser.newPage({ viewport: { width, height: 844 }, colorScheme });
    const errors = pageErrors(page), asked = [];
    page.on('request', (r) => asked.push(path.basename(new URL(r.url()).pathname)));
    await page.goto(pathToFileURL(path.join(out, 'index.html')).href);
    return { page, errors, asked };
};

const listing = async (dir) => (await fs.readdir(dir, { recursive: true })).sort();

test('every link on the page lands, and every screen and group has a place', { skip: why }, async () =>
{
    const { out, errors, index, bytes } = await write();
    assert.deepEqual(errors, []);
    assert.equal(index, path.join(out, 'index.html'));
    assert.ok(bytes > (await fs.stat(index)).size, `${bytes}`);
    const { page, errors: complaints } = await open(out);
    const got = await page.evaluate(() => ({
        ids: [...document.querySelectorAll('[id]')].map((e) => e.id),
        links: [...document.querySelectorAll('a')].map((a) => a.getAttribute('href')),
        images: [...document.querySelectorAll('img')].map((i) => i.getAttribute('src')),
        /* What a comment on the page is filed under, by screen. */
        cards: [...document.querySelectorAll('article')].map((a) => [a.id, a.dataset.screen]),
        boxes: [...document.querySelectorAll('.drawing [data-screen]')].map((b) => [b.dataset.id, b.dataset.screen]),
    }));
    const flow = parse(await fs.readFile(FIXTURE, 'utf8'));
    for (const g of flow.groups)
    {
        for (const { id } of [g, ...g.screens])
            assert.ok(got.ids.includes(id), `nothing is ${id}`);
        assert.ok(got.links.includes(`#${g.id}`), `nothing leads to ${g.id}`);
    }
    assert.deepEqual(got.cards, flow.groups.flatMap((g) => g.screens.map((s) => [s.id, s.id])));
    assert.deepEqual(got.boxes, flow.overview.map((id) => [id, id]).sort((a, b) => got.boxes.findIndex((x) => x[0] === a[0]) - got.boxes.findIndex((x) => x[0] === b[0])));
    for (const link of [...got.links, ...got.images])
        if (link.startsWith('#'))
            assert.ok(got.ids.includes(link.slice(1)), `${link} lands nowhere`);
        else
            await fs.access(path.join(out, link));
    /* One picture a card, the phone's, and the other views by a link. */
    assert.equal(got.images.length, 10);
    assert.ok(got.images.every((src) => src.endsWith('-390-light.png')), got.images.join());
    for (const other of ['flow-pictures/book-1280-dark.png', 'flow-pictures/book-390-light-text200.png', 'flow-pictures/branch-1280-light.png'])
        assert.ok(got.links.includes(other), other);
    assert.deepEqual(complaints, []);
    await page.close();
});

test('a card says the ways out, where people come from, and why there is no picture or way on', { skip: why }, async () =>
{
    const { out } = await write(FIXTURE, { version: 'main at abc123', date: '2026-01-02' });
    const { page } = await open(out);
    const text = (id) => page.locator(`[id="${id}"]`).innerText();
    const has = (all, ...parts) => parts.forEach((p) => assert.ok(all.includes(p), `${p} is not in:\n${all}`));
    has(await text('placed'), 'A librarian must approve it', 'Waiting for a librarian', 'Comes from', 'A book', 'Place a hold', '(inferred)');
    has(await text('refused'), 'Nothing to press; How holds work says why');
    has(await text('receipt'), 'paper, not a screen');
    has(await text('help-phone'), 'Shown on phones only', 'Back to searching');
    has(await text('branch'), '(mockup)');
    has(await page.locator('header').innerText(), 'main at abc123', '2026-01-02', 'A librarian may have to approve it.');
    has(await page.locator('body').innerText(), 'Should Hold refused offer a waiting list?');
    await page.close();
});

test('the same flow and pictures give the same folder, byte for byte', { skip: why }, async () =>
{
    const [a, b] = [await write(), await write()];
    assert.deepEqual(await listing(a.out), await listing(b.out));
    for (const file of await listing(a.out))
        if (file !== 'flow-pictures')
            assert.ok((await fs.readFile(path.join(a.out, file))).equals(await fs.readFile(path.join(b.out, file))), file);
});

test('a flow with an error leaves no page, not even the last run\'s, and only its own entries are replaced', { skip: why }, async () =>
{
    const out = await folder();
    await fs.writeFile(path.join(out, 'mine.txt'), 'kept');
    await write(FIXTURE, { out });
    await fs.writeFile(path.join(out, 'flow-pictures/stale.png'), png);
    await write(FIXTURE, { out });
    assert.deepEqual((await listing(out)).filter((f) => f === 'mine.txt' || f.endsWith('stale.png')), ['mine.txt']);
    const flow = parse(await fs.readFile(FIXTURE, 'utf8'));
    for (const broken of [{ ...flow, title: 4 }, { ...flow, start: [{ to: 'nowhere', say: 'x' }] }])
    {
        await write(FIXTURE, { out });
        const got = await write(broken, { out });
        assert.ok(got.errors.length);
        assert.equal(got.index, null);
        await assert.rejects(fs.access(path.join(out, 'index.html')));
    }
});

test('an out that is, holds or is inside a source is refused, and nothing is touched', { skip: why }, async () =>
{
    const home = await folder(), dir = path.join(home, 'shots');
    await fs.mkdir(path.join(dir, 'flow-pictures'), { recursive: true });
    await pictures(['index'], dir);
    await fs.writeFile(path.join(home, 'index.html'), 'mine');
    await fs.symlink(dir, path.join(home, 'link'));
    const had = await listing(home);
    for (const out of [dir, home, path.join(dir, 'out'), path.join(home, 'link'), path.join(home, 'link/new/deep')])
        await assert.rejects(write(FIXTURE, { shots: dir, out }), /out .* source/, out);
    assert.deepEqual(await listing(home), had);
    await assert.rejects(flows(browser, FIXTURE, { shots }), /out/);
    await assert.rejects(write(FIXTURE, { shots: [{ label: 'built', pictures: [] }] }), /folder/);
});

test('every text in the flow is shown as it is, and runs nothing', { skip: why }, async () =>
{
    const hostile = '<script>x</script>"\'&[[';
    const flow = { title: hostile, about: hostile, questions: [hostile], start: [{ to: 'a', say: hostile }], groups: [
        { id: 'g', title: hostile, about: hostile, screens: [
            { id: 'a', title: hostile, about: hostile, go: [{ to: 'b', say: hostile }, { to: 'c', say: 'x', short: hostile }] },
            { id: 'b', title: 'B', end: hostile },
            { id: 'c', title: 'C', noShot: hostile, end: 'x' }] }] };
    const { out, errors } = await write(flow, { shots: await pictures(['a-390-light', 'b-390-light']), version: hostile, date: hostile });
    assert.deepEqual(errors, []);
    const { page, errors: complaints } = await open(out);
    assert.equal(await page.locator('script').count(), 0);
    assert.equal(await page.title(), hostile);
    for (const where of ['header', '#g', '#a', '#b', '#c'])
        assert.ok((await page.locator(where).innerText()).includes(hostile), where);
    assert.deepEqual(complaints, []);
    await page.close();
});

test('a shoot() folder: its doubts are on the card, its height shapes the thumbnail, and a theme is no path', { skip: why }, async () =>
{
    const dir = await pictures(['one', 'two']);
    const view = (file, more) => ({ page: 'a', width: 390, theme: 'light', textSize: 100, file, ...more });
    await fs.writeFile(path.join(dir, 'views.json'), JSON.stringify({ views: [
        view('one.png', { height: 780, doubts: ['still moving'] }), view('two.png', { theme: '/../../../escaped' })] }));
    const flow = { title: 'T', start: [{ to: 'a', say: 'x' }], groups: [{ id: 'g', title: 'G', screens: [{ id: 'a', title: 'A', end: 'x' }] }] };
    const { out, errors } = await write(flow, { shots: dir, out: path.join(await folder(), 'deep/out') });
    assert.deepEqual(errors, []);
    assert.deepEqual((await listing(out)).filter((f) => !f.startsWith('flow-pictures/')), ['flow-pictures', 'index.html']);
    assert.equal((await listing(path.join(out, 'flow-pictures'))).length, 2);
    await assert.rejects(fs.access(path.join(out, '../escaped.png')));
    const { page } = await open(out);
    assert.ok((await page.locator('#a').innerText()).includes('still moving'));
    const box = await page.locator('#a img').boundingBox();
    assert.ok(Math.abs(box.width / box.height - 390 / 780) < 0.01, JSON.stringify(box));
    await page.close();
});

test('on a phone: nothing off the side or too small to tap, in light or dark, and only phone pictures are asked for', { skip: why }, async () =>
{
    const { out } = await write();
    for (const colorScheme of ['light', 'dark'])
    {
        const { page, errors, asked } = await open(out, { colorScheme });
        assert.equal(await page.evaluate(() => document.scrollingElement.scrollWidth), 390);
        /* The diagram is a picture first: a tag lies on its box, and shrunk to a phone its links
           are under 44 px, so the contents and cards below have them again. */
        const { findings } = await layout(page, { touch: 44, ignore: [
            { selector: '.drawing *', kind: 'small', reason: 'the lists below have the links' },
            ...['covered', 'overlap'].map((kind) => ({ selector: '.drawing .stub', kind, reason: 'a tag lies on its box' }))] });
        assert.deepEqual(findings.map((f) => f.detail), []);
        /* Down the page, for the pictures that wait to be seen. */
        for (const image of await page.locator('img').all())
            await image.scrollIntoViewIfNeeded();
        await page.waitForLoadState('networkidle');
        assert.ok(asked.some((f) => f.endsWith('-390-light.png')), asked.join());
        assert.deepEqual(asked.filter((f) => f.endsWith('.png') && !f.endsWith('-390-light.png')), []);
        assert.deepEqual(errors, []);
        await page.close();
    }
});

test('a diagram wider than the phone scrolls by itself, its text still 11 px', { skip: why }, async () =>
{
    const ids = ['b', 'c', 'd', 'e', 'f', 'h'];
    const flow = { title: 'T', start: [{ to: 'a', say: 'x' }], overview: ['a', ...ids], groups: [{ id: 'g', title: 'G', screens: [
        { id: 'a', title: 'A', noShot: 'x', go: ids.map((to) => ({ to, say: `Choose the one called ${to}` })) },
        ...ids.map((id) => ({ id, title: `Screen ${id}`, noShot: 'x', end: 'x' }))] }] };
    const { out } = await write(flow, { shots: await folder() });
    const { page } = await open(out);
    const got = await page.evaluate(() =>
    {
        const drawing = document.querySelector('.drawing'), svg = drawing.querySelector('svg');
        return { page: document.scrollingElement.scrollWidth, scrolls: drawing.scrollWidth > drawing.clientWidth,
            text: 12 * svg.getBoundingClientRect().width / svg.viewBox.baseVal.width };
    });
    assert.deepEqual([got.page, got.scrolls], [390, true], JSON.stringify(got));
    assert.ok(got.text >= 11, `${got.text}`);
    await page.close();
    /* Past the column of text, the diagram takes the window. */
    const { page: wide } = await open(out, { width: 1366 });
    const across = await wide.evaluate(() => [document.querySelector('.drawing').getBoundingClientRect().width,
        document.querySelector('article').getBoundingClientRect().width, document.scrollingElement.scrollWidth]);
    assert.ok(across[0] > 1300 && across[1] <= 640 && across[2] === 1366, `${across}`);
    await wide.close();
});

/* A flow of one group, its screens given; each ends where it is. */
const one = (screens, more = {}) => ({ title: 'T', start: screens.map((s) => ({ to: s.id, say: 'x' })),
    groups: [{ id: 'g', title: 'G', /* A screen with ways out has no end. */
        screens: screens.map((s) => ({ title: s.id.toUpperCase(), ...s.go ? {} : { end: 'x' }, ...s })) }], ...more });
const views = async (list) =>
{
    const dir = await folder();
    for (const v of list)
        await fs.writeFile(path.join(dir, v.file), png);
    await fs.writeFile(path.join(dir, 'views.json'), JSON.stringify({ views: list.map((v) => ({ page: 'a', width: 390, theme: 'light', textSize: 100, ...v })) }));
    return dir;
};

test('an out with a person\'s own page or pictures is safe: only ours are replaced, and never over the flow', { skip: why }, async () =>
{
    const out = await folder(), dir = await pictures(['a-390-light']), flow = one([{ id: 'a' }]);
    await fs.mkdir(path.join(out, 'pictures'));
    await fs.writeFile(path.join(out, 'pictures/holiday.png'), png);
    await write(flow, { shots: dir, out });
    await write(flow, { shots: dir, out });
    await fs.access(path.join(out, 'pictures/holiday.png'));

    await fs.writeFile(path.join(out, 'index.html'), '<!doctype html><title>mine</title>');
    await assert.rejects(write(flow, { shots: dir, out }), /index\.html is not a page flows wrote/);
    assert.equal(await fs.readFile(path.join(out, 'index.html'), 'utf8'), '<!doctype html><title>mine</title>');
    await fs.rm(path.join(out, 'index.html'));

    const file = path.join(out, 'flow-pictures/flow.yaml');
    await fs.writeFile(file, stringify(flow));
    await assert.rejects(write(file, { shots: dir, out }), /flow file/);
    await fs.access(file);

    /* Read through a link and `..', it's still the same file. */
    const home = await folder();
    await fs.mkdir(path.join(out, 'sub'));
    await fs.symlink(path.join(out, 'sub'), path.join(home, 'link'));
    await assert.rejects(write(`${home}/link/../flow-pictures/flow.yaml`, { shots: dir, out }), /flow file/);
    await fs.access(file);

    const source = path.join(out, 'flow-pictures/source');
    await fs.mkdir(path.join(source, 'sub'), { recursive: true });
    await pictures(['a-390-light'], source);
    await fs.symlink(path.join(source, 'sub'), path.join(home, 'deep'));
    await assert.rejects(write(flow, { shots: `${home}/deep/..`, out }), /out .* source/);
    await fs.access(path.join(source, 'a-390-light.png'));

    await fs.writeFile(path.join(out, '.index.html.part'), 'mine');
    await write(flow, { shots: dir, out });
    assert.equal(await fs.readFile(path.join(out, '.index.html.part'), 'utf8'), 'mine');
});

test('a run that cannot finish leaves no page, old or half written', { skip: why }, async (t) =>
{
    const dir = await pictures(['a-390-light']), flow = one([{ id: 'a' }]);
    const broken = await folder();
    await fs.writeFile(path.join(broken, 'views.json'), '{');
    for (const [what, file, from] of [['a broken views.json', flow, broken], ['a missing flow file', path.join(dir, 'absent.yaml'), dir]])
    {
        const { out } = await write(flow, { shots: dir });
        await assert.rejects(write(file, { shots: from, out }), what);
        await assert.rejects(fs.access(path.join(out, 'index.html')), what);
    }

    const { out } = await write(flow, { shots: dir });
    const real = fs.writeFile;
    t.mock.method(fs, 'writeFile', async (to, body, ...more) =>
    {
        if (!String(body).startsWith('<!doctype'))
            return real(to, body, ...more);
        await real(to, body.slice(0, body.length / 2), ...more);
        throw new Error('the disk is full');
    });
    await assert.rejects(write(flow, { shots: dir, out }), /disk is full/);
    assert.deepEqual(await listing(out), ['flow-pictures', 'flow-pictures/a-390-light.png']);
});

test('a views.json naming what is no picture gives no page', { skip: why }, async () =>
{
    const got = await write(one([{ id: 'a' }]), { shots: await views([{ file: 'x."onload=alert(1)' }]) });
    assert.deepEqual(got.errors.map((e) => e.code), ['bad-shot-file'], got.text);
    assert.equal(got.index, null);
});

test('doubts, version and date of the wrong type are said plainly', { skip: why }, async () =>
{
    const flow = one([{ id: 'a' }]), dir = await pictures(['a-390-light']);
    for (const [more, said] of [
        [{ shots: await views([{ file: 'a.png', doubts: 'moving' }]) }, /views\.json: .*doubts/],
        [{ shots: await views([{ file: 'a.png', doubts: [4] }]) }, /views\.json: .*doubts/],
        [{ shots: dir, version: 4 }, /flows: version is text/],
        [{ shots: dir, date: new Date(0) }, /flows: date is text/],
    ])
        await assert.rejects(write(flow, more), said);
});

test('a href is escaped, whatever a picture is called', () =>
{
    const picture = { width: 390, theme: 'light', textSize: 100, source: 'built', doubts: [], href: 'flow-pictures/"><b>' };
    const html = render({ flow: one([{ id: 'a' }]), pictures: new Map([['a', [picture, { ...picture, theme: 'dark' }]]]),
        labels: ['built'], drawing: '', width: 100, summary: '', warnings: [] });
    assert.doesNotMatch(html, /"><b>/);
});

test('the card\'s picture is the phone\'s, else the narrowest, as a number', { skip: why }, async () =>
{
    const flow = one([{ id: 'a', widths: [800, 1280] }], { pictures: { expect: { widths: [390, 800, 1280] } } });
    const { out, errors } = await write(flow, { shots: await pictures(['a-800-light', 'a-1280-light']) });
    assert.deepEqual(errors, []);
    const { page } = await open(out);
    assert.equal(await page.locator('#a img').getAttribute('src'), 'flow-pictures/a-800-light.png');
    await page.close();
});

test('a card starts with its heading, folds its ways in after five, and the page lists its warnings', { skip: why }, async () =>
{
    const many = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ id: `m${n}`, noShot: 'x', go: [{ to: 'a', say: `From ${n}`, by: n % 2 ? 'other' : 'user', inferred: n === 1 }] }));
    const { out, errors, warnings } = await write(one([{ id: 'a' }, ...many, { id: 'late' }]), { shots: await pictures(['a-390-light']), draft: true });
    assert.deepEqual(errors, []);
    assert.deepEqual(warnings.map((w) => w.code), ['no-shot']);
    const { page } = await open(out);
    assert.equal(await page.locator('#a > :first-child').evaluate((e) => e.tagName), 'H3');
    /* Start, then the seven: five shown, three folded. */
    assert.equal(await page.locator('#a > ul > li').count(), 5);
    assert.equal(await page.locator('#a > details > summary').innerText(), '3 more');
    assert.equal(await page.locator('#a details li').count(), 3);
    const text = await page.locator('body').innerText();
    for (const said of ['dashed line: someone else', 'dotted line: inferred', 'no-shot: late has no picture named late'])
        assert.ok(text.includes(said), said);
    assert.ok(!text.includes(tmp), 'a path of this machine is on the page');
    await page.close();
});

test('two views that would take one file name each have their own', { skip: why }, async () =>
{
    const { out, errors } = await write(one([{ id: 'a' }]), { shots: await views(
        [{ file: 'one.png' }, { file: 'two.png', theme: 'a/b' }, { file: 'three.png', theme: 'a?b' }]) });
    assert.deepEqual(errors, []);
    assert.deepEqual(await listing(path.join(out, 'flow-pictures')), ['a-390-a_b.png', 'a-390-a_b_2.png', 'a-390-light.png']);
});

test('a hostile title on every screen adds no element', { skip: why }, async () =>
{
    const flow = parse(await fs.readFile(FIXTURE, 'utf8'));
    const count = async () =>
    {
        const { out, errors } = await write(flow);
        assert.deepEqual(errors, []);
        const { page } = await open(out);
        const n = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => !e.closest('.drawing')).length);
        await page.close();
        return n;
    };
    const plain = await count();
    for (const g of flow.groups)
        for (const it of [g, ...g.screens])
            it.title = '</title></h3><img src=x><a href="#y">"\'&';
    assert.equal(await count(), plain);
});

test('the page\'s policy lets in its own style and pictures, and nothing else', { skip: why }, async () =>
{
    const { out } = await write();
    const { page, errors } = await open(out);
    const got = await page.evaluate(async () =>
    {
        const script = document.createElement('script'), style = document.createElement('style'), image = new Image();
        script.textContent = 'window.ran = true';
        style.textContent = 'body { display: none }';
        document.body.append(script, style);
        image.src = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
        await image.decode().catch(() => {});
        return [window.ran === true, getComputedStyle(document.body).display, image.naturalWidth,
            getComputedStyle(document.querySelector('article')).borderRadius];
    });
    assert.deepEqual(got, [false, 'block', 0, '8px']);
    assert.equal(errors.length, 3, errors.join('\n'));
    await page.close();
});

test('dark is dark, and the reader\'s text size is kept', { skip: why }, async () =>
{
    const { out } = await write();
    const seen = [];
    for (const colorScheme of ['light', 'dark'])
    {
        const { page } = await open(out, { colorScheme });
        seen.push(await page.evaluate(() => [document.body, document.querySelector('article.problem'), document.querySelector('.drawing rect')]
            .map((e) => `${getComputedStyle(e).backgroundColor} ${getComputedStyle(e).fill} ${getComputedStyle(e).color}`)));
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Page.enable');
        await cdp.send('Page.setFontSizes', { fontSizes: { standard: 24 } });
        await page.reload();
        assert.equal(await page.evaluate(() => getComputedStyle(document.body).fontSize), '24px', colorScheme);
        await page.close();
    }
    for (const [n, light] of seen[0].entries())
        assert.notEqual(light, seen[1][n], `${n}`);
});

const cli = (...args) => cliIn(undefined, ...args);
const cliIn = (cwd, ...args) => new Promise((done) => execFile(process.execPath, [path.join(root, 'node/flows-cli.mjs'), ...args], { cwd },
    (error, stdout, stderr) => done({ code: error?.code ?? 0, stdout, stderr })));

test('the command writes the page: 0 when clean, 1 on an error, 2 where it cannot', { skip: why }, async () =>
{
    const args = shots.flatMap((s) => ['--shots', `${s.label}=${s.dir}`]), out = await folder();
    const clean = await cli(FIXTURE, ...args, '--out', out, '--version', 'v9');
    assert.equal(clean.code, 0, clean.stderr);
    assert.ok((await fs.readFile(path.join(out, 'index.html'), 'utf8')).includes('v9'));
    const bad = await cli(FIXTURE, '--shots', shots[0].dir, '--out', out);
    assert.equal(bad.code, 1, bad.stderr);
    await assert.rejects(fs.access(path.join(out, 'index.html')));
    for (const [more, said] of [[[...args, '--out', out, '--check'], /usage/], [args, /usage/], [[...args, '--out', shots[0].dir], /source/]])
    {
        const got = await cli(FIXTURE, ...more);
        assert.equal(got.code, 2, more.join(' '));
        assert.match(got.stderr, said);
    }
});

test('the command takes the Playwright of the project it is run in', async () =>
{
    const project = await folder(), own = path.join(project, 'node_modules/playwright');
    await fs.mkdir(own, { recursive: true });
    await fs.writeFile(path.join(own, 'index.js'), 'exports.chromium = { launch: async () => { throw new Error("the project\'s own"); } };');
    const got = await cliIn(project, FIXTURE, '--shots', project, '--out', path.join(project, 'out'));
    assert.equal(got.code, 2, got.stderr);
    assert.match(got.stderr, /the project's own/);
});
