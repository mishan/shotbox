/*
 * Copyright (C) 2026 Misha Nasledov <misha@nasledov.com>
 *
 * SPDX-License-Identifier: MIT
 */

/*
 * shoot.mjs -- a picture of each page at each width, theme and text size,
 * the same each run, for beforeAfter() to compare with another run's.
 *
 *     const context = await browser.newContext({ baseURL });
 *     const { failed, text } = await shoot(context, [
 *         { name: 'home', url: '/' },
 *         { name: 'menu', url: '/', open: (page) => page.click('#menu') },
 *     ], { out: 'after', widths: [390, 1280], themes: ['light', 'dark'],
 *          mask: [{ selector: '.online', reason: 'who is on just now' }] });
 */

import fs from 'node:fs/promises';
import path from 'node:path';

import { compare } from './compare-page.mjs';
import { inspect, network, sum } from './doubts.mjs';
import { SEED } from './frames.mjs';
import { checkPages, load, tabs, views as viewsOf, why } from './visit.mjs';

/* A WebP's side is 16,383 at most. */
const TALLEST = 16000;
const TRIES = 5, TRY_MS = 200;
/* Enough for what a scroll or a timer asks for to be asked. */
const ASKED_MS = 100;
/* A stopped clock's timers go off once as it's put on. For what they set in
   their turn, or once a call they made is answered, it goes the last of the
   way in steps: always as many, so that it says the same in each run. */
const STEPS = 6, STEP_MS = 500;
/* From when a page's clock starts to when its picture is taken: longer than
   a page takes to load, or its clock would be past it. */
const LOAD_MS = 60000;

export const nameOf = (v) => `${v.page} at ${v.width} px, ${v.theme}, ${v.textSize}% text`;

/* Pictures asked for only once they're near, and what shows itself only as
   it's scrolled to. What reduced motion and Playwright leave moving is put at
   its start. */
const wake = (frame, scroll) => frame.evaluate(async (scroll) =>
{
    const next = () => Promise.race([new Promise((ok) => setTimeout(ok, 500)), new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))]);

    for (const i of document.querySelectorAll('img[loading="lazy"]'))
        i.loading = 'eager';
    for (const v of document.querySelectorAll('video'))
    {
        v.pause();
        v.currentTime = 0;
    }
    for (const s of document.querySelectorAll('svg'))
    {
        s.pauseAnimations();
        s.setCurrentTime(0);
    }
    if (scroll)
    {
        const was = scrollY, end = document.documentElement.scrollHeight;
        for (let y = innerHeight; y < end; y += innerHeight)
        {
            scrollTo({ top: y, behavior: 'instant' });
            await next();
        }
        scrollTo({ top: was, behavior: 'instant' });
        await next();
    }
}, scroll);

/* The frames that show, but for those under a mask, which is measured from the
   top of the page and not of the window. */
const framesIn = async (page, masks) =>
{
    const shown = [], [left, top] = await page.evaluate(() => [scrollX, scrollY]);
    for (const f of page.frames().slice(1))
    {
        const r = await (await f.frameElement()).boundingBox();
        if (r?.width && r.height && !masks.some((m) => m.x <= r.x + left && m.y <= r.y + top && m.x + m.width >= r.x + left + r.width && m.y + m.height >= r.y + top + r.height))
            shown.push(f);
    }
    return shown;
};

/* A frame still waiting for its page answers nothing, ever. */
const FRAME_MS = 1000;
const inFrame = (answer) => Promise.race([answer, new Promise((ok) => setTimeout(ok, FRAME_MS, null))]);

/* A letter's ink reaches a little past its box. */
const ROUND = 2;
const boxes = (page, selector) => page.locator(selector).evaluateAll((all, round) =>
    all.filter((e) => e.checkVisibility()).map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height).map((r) =>
    {
        /* A part of a pixel is drawn as a whole one. */
        const x = Math.floor(r.left + scrollX) - round, y = Math.floor(r.top + scrollY) - round;
        return { x, y, width: Math.ceil(r.right + scrollX) + round - x, height: Math.ceil(r.bottom + scrollY) + round - y };
    }), ROUND);

export async function shoot (context, pages, {
    out, widths = [390, 1280], height = 900, themes = ['light'], textSizes = [100],
    mask = [], accept = [], time = '2026-01-01T12:00:00Z',
} = {})
{
    checkPages('shoot', context, pages, textSizes, { widths, themes });
    if (!out)
        throw new TypeError('shoot: say where the pictures go (out)');
    for (const m of [...mask, ...pages.flatMap((p) => p.mask ?? [])])
        if (!m.selector || !m.reason?.trim())
            throw new TypeError(`shoot: a mask needs a selector and a reason: ${JSON.stringify(m)}`);
    for (const a of accept)
        if (!a.doubt || !a.reason?.trim())
            throw new TypeError(`shoot: a doubt to accept needs its words and a reason: ${JSON.stringify(a)}`);
    const until = time === null ? null : new Date(time).getTime();
    if (Number.isNaN(until))
        throw new TypeError(`shoot: no such time: ${time}`);

    const start = Date.now(), views = [], list = path.join(out, 'views.json');
    /* First, or a run that's cut short would leave the last one's. */
    await fs.rm(list, { force: true });
    await fs.rm(path.join(out, 'pictures'), { recursive: true, force: true });
    await fs.mkdir(path.join(out, 'pictures'), { recursive: true });

    const open = tabs(textSizes, async (page) =>
    {
        await page.addInitScript(SEED, 0x5eed);
        await page.emulateMedia({ reducedMotion: 'reduce' });
        return network(page, accept);
    });

    const picture = async (of, page, view, masks, doubts) =>
    {
        const tall = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, innerHeight));
        const wide = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, innerWidth));
        const take = () => page.screenshot({ fullPage: true, scale: 'css', animations: 'disabled', caret: 'hide',
            clip: { x: 0, y: 0, width: wide, height: Math.min(tall, TALLEST) },
            mask: masks.map((m) => page.locator(m.selector)), maskColor: '#888' });
        view.cut = tall > TALLEST;
        if (view.cut)
            doubts.push([`only its first ${TALLEST} px were compared of`, `${tall}`]);

        let last = await take(), older;
        for (let n = 0; n < TRIES; n++)
        {
            await new Promise((ok) => setTimeout(ok, TRY_MS));
            [older, last] = [last, await take()];
            if (last.equals(older))
                return last;
        }
        const other = await of.newPage();
        try
        {
            const [before, after] = [older, last].map((png) => ({ png: png.toString('base64'), masks: [] }));
            const { places } = await other.evaluate(compare, { before, after, most: 3 });
            if (places.length)
                doubts.push(...places.map((p) => ['still moving:', `${p.width} x ${p.after.height} px at ${p.x},${p.after.y}`]));
        }
        finally
        {
            await other.close();
        }
        return last;
    };

    const visit = async (view, p) =>
    {
        const of = p.context ?? context, tab = await open.of(of), { page, more: net } = tab, doubts = [];

        net.clear();
        if (until !== null)
        {
            await of.clock.install({ time: until - LOAD_MS });
            await of.clock.resume();
        }
        const arrived = await load(tab, p, view, height, () => net.quiet());
        await wake(page, !p.open);
        for (const f of page.frames().slice(1))
            await inFrame(wake(f, false));
        await net.quiet(ASKED_MS);
        if (until !== null)
        {
            await of.clock.pauseAt(until - STEPS * STEP_MS);
            await net.quiet(ASKED_MS);
            for (let n = 0; n < STEPS; n++)
            {
                net.asked();
                await of.clock.runFor(STEP_MS);
                await net.quiet(ASKED_MS / 2);
            }
        }

        const masks = [...mask, ...p.mask ?? []];
        net.mark(until === null ? [] : net.asked());
        const png = await picture(of, page, view, masks, doubts);
        for (const { selector, reason } of masks)
            view.masks.push({ selector, reason, boxes: await boxes(page, selector) });
        const hidden = view.masks.flatMap((m) => m.boxes), seen = await page.evaluate(inspect, { masks: hidden, inner: false });
        for (const f of await framesIn(page, hidden))
            seen.push(...await inFrame(f.evaluate(inspect, { masks: [], inner: true })) ?? [['nothing is known of', 'a frame']]);
        /* Last, or a page that left meanwhile would be taken for this one. */
        arrived();
        const { lines, used } = sum([...doubts, ...net.doubts(seen)], accept);
        view.doubts = lines;
        view.accepted = [...used].map(({ doubt }) => `${doubt}`);
        view.path = new URL(page.url()).pathname;
        view.file = `pictures/${views.length}.png`;
        await fs.writeFile(path.join(out, view.file), png);
    };

    try
    {
        for (const [p, at] of viewsOf(pages, { widths, themes, textSizes }))
        {
            const view = { ...at, height, file: null, failed: null, cut: false, masks: [], doubts: [], accepted: [], path: null };
            views.push(view);
            await visit(view, p).catch((e) => { view.failed = why(e).replace(/^page\.goto: /, '').replace(/ at https?:\S+$/, '') || 'failed'; });
        }
    }
    finally
    {
        await open.close();
        if (until !== null)
            for (const of of new Set([context, ...pages.flatMap((p) => p.context ?? [])]))
                await of.clock.resume().catch(() => {});
    }
    const browser = context.browser();
    await fs.writeFile(list, `${JSON.stringify({
        settings: { time: until === null ? null : new Date(until).toISOString(), height, browser: browser && `${browser.browserType().name()} ${browser.version()}` },
        accept: accept.map(({ doubt, reason }) => ({ doubt: `${doubt}`, reason })), views }, null, 1)}\n`);

    const failed = views.filter((v) => v.failed), unsure = views.filter((v) => v.doubts.length), ms = Date.now() - start;
    const text = [
        `${views.length - failed.length} of ${views.length} views drawn in ${Math.round(ms / 1000)} s${unsure.length ? `, ${unsure.length} in doubt` : ''}`,
        ...failed.map((v) => `  ${nameOf(v)}: ${v.failed}`),
        ...views.flatMap((v) => v.doubts.map((n) => `  ${nameOf(v)}: ${n}`)),
    ].join('\n');
    return { views, failed, ms, text };
}
