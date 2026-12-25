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
    }));
    const flow = parse(await fs.readFile(FIXTURE, 'utf8'));
    for (const g of flow.groups)
    {
        for (const { id } of [g, ...g.screens])
            assert.ok(got.ids.includes(id), `nothing is ${id}`);
        assert.ok(got.links.includes(`#${g.id}`), `nothing leads to ${g.id}`);
    }
    for (const link of [...got.links, ...got.images])
        if (link.startsWith('#'))
            assert.ok(got.ids.includes(link.slice(1)), `${link} lands nowhere`);
        else
            await fs.access(path.join(out, link));
    /* One picture a card, the phone's, and the other views by a link. */
    assert.equal(got.images.length, 10);
    assert.ok(got.images.every((src) => src.endsWith('-390-light.png')), got.images.join());
    for (const other of ['pictures/book-1280-dark.png', 'pictures/book-390-light-text200.png', 'pictures/branch-1280-light.png'])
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
        if (file !== 'pictures')
            assert.ok((await fs.readFile(path.join(a.out, file))).equals(await fs.readFile(path.join(b.out, file))), file);
});

test('a flow with an error leaves no page, not even the last run\'s, and only its own entries are replaced', { skip: why }, async () =>
{
    const out = await folder();
    await fs.writeFile(path.join(out, 'mine.txt'), 'kept');
    await write(FIXTURE, { out });
    await fs.writeFile(path.join(out, 'pictures/stale.png'), png);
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
    await fs.mkdir(path.join(dir, 'pictures'), { recursive: true });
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
    assert.deepEqual((await listing(out)).filter((f) => !f.startsWith('pictures/')), ['index.html', 'pictures']);
    assert.equal((await listing(path.join(out, 'pictures'))).length, 2);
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
        const { findings } = await layout(page, { touch: 44, ignore: ['small', 'covered', 'overlap'].map((kind) =>
            ({ selector: '.drawing *', kind, reason: 'the lists below have the links' })) });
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

const cli = (...args) => new Promise((done) => execFile(process.execPath, [path.join(root, 'node/flows-cli.mjs'), ...args],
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
