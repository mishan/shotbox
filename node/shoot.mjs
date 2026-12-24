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
import { SEED } from './frames.mjs';
import { checkPages, load, tabs, views as viewsOf, why } from './visit.mjs';

/* A WebP's side is 16,383 at most. */
const TALLEST = 16000;
const TRIES = 5, TRY_MS = 200;
/* What a page still asks for once it's loaded; one that listens to its
   server never stops. */
const QUIET_MS = 2000;
const PICTURES_MS = 5000;
/* From when a page's clock starts to when its picture is taken: longer than
   a page takes to load, or its clock would be past it. */
const LOAD_MS = 60000;

export const nameOf = (v) => `${v.page} at ${v.width} px, ${v.theme}, ${v.textSize}% text`;

/* Pictures asked for only once they're near, and what shows itself only as
   it's scrolled to. Says how many pictures never came. */
const wake = (page, scroll) => page.evaluate(async ([scroll, most]) =>
{
    const late = new Promise((ok) => setTimeout(ok, most));
    const frame = () => Promise.race([late, new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))]);

    for (const i of document.querySelectorAll('img[loading="lazy"]'))
        i.loading = 'eager';
    for (const v of document.querySelectorAll('video'))
    {
        v.pause();
        v.currentTime = 0;
    }
    if (scroll)
    {
        const was = scrollY, end = document.documentElement.scrollHeight;
        for (let y = innerHeight; y < end; y += innerHeight)
        {
            scrollTo({ top: y, behavior: 'instant' });
            await frame();
        }
        scrollTo({ top: was, behavior: 'instant' });
        await frame();
    }
    const pictures = [...document.images].filter((i) => i.getClientRects().length);
    await Promise.race([late, Promise.all(pictures.map((i) => i.decode().catch(() => {})))]);
    return pictures.filter((i) => !i.complete).length;
}, [scroll, PICTURES_MS]);

const boxes = (page, selector) => page.locator(selector).evaluateAll((all) =>
    all.filter((e) => e.checkVisibility()).map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height).map((r) =>
    {
        /* A part of a pixel is drawn as a whole one. */
        const x = Math.floor(r.left + scrollX), y = Math.floor(r.top + scrollY);
        return { x, y, width: Math.ceil(r.right + scrollX) - x, height: Math.ceil(r.bottom + scrollY) - y };
    }));

export async function shoot (context, pages, {
    out, widths = [390, 1280], height = 900, themes = ['light'], textSizes = [100],
    mask = [], time = '2026-01-01T12:00:00Z',
} = {})
{
    checkPages('shoot', context, pages, textSizes, { widths, themes });
    if (!out)
        throw new TypeError('shoot: say where the pictures go (out)');
    for (const m of [...mask, ...pages.flatMap((p) => p.mask ?? [])])
        if (!m.selector || !m.reason?.trim())
            throw new TypeError(`shoot: a mask needs a selector and a reason: ${JSON.stringify(m)}`);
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
    });

    const picture = async (of, page, view, masks) =>
    {
        const tall = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, innerHeight));
        const wide = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, innerWidth));
        const take = () => page.screenshot({ fullPage: true, scale: 'css', animations: 'disabled', caret: 'hide',
            clip: { x: 0, y: 0, width: wide, height: Math.min(tall, TALLEST) },
            mask: masks.map((m) => page.locator(m.selector)), maskColor: '#888' });
        view.cut = tall > TALLEST;
        if (view.cut)
            view.notes.push(`only its first ${TALLEST} px of ${tall} are shown and compared`);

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
                view.notes.push(`still moving at ${places.map((p) => `${p.x}, ${p.after.y} (${p.width} x ${p.after.height} px)`).join('; ')}`);
        }
        finally
        {
            await other.close();
        }
        return last;
    };

    const visit = async (view, p) =>
    {
        const of = p.context ?? context, tab = await open.of(of), { page } = tab;

        if (until !== null)
        {
            await of.clock.install({ time: until - LOAD_MS });
            await of.clock.resume();
        }
        await load(tab, p, view, height);
        await page.waitForLoadState('networkidle', { timeout: QUIET_MS }).catch(() => {});
        const missing = await wake(page, !p.open);
        if (missing)
            view.notes.push(`${missing} ${missing === 1 ? 'picture' : 'pictures'} not loaded`);
        if (until !== null)
            await of.clock.pauseAt(until);

        const masks = [...mask, ...p.mask ?? []];
        const png = await picture(of, page, view, masks);
        for (const { selector, reason } of masks)
            view.masks.push({ selector, reason, boxes: await boxes(page, selector) });
        view.file = `pictures/${views.length}.png`;
        await fs.writeFile(path.join(out, view.file), png);
    };

    try
    {
        for (const [p, at] of viewsOf(pages, { widths, themes, textSizes }))
        {
            const view = { ...at, height, file: null, failed: null, cut: false, masks: [], notes: [] };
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
    await fs.writeFile(list, `${JSON.stringify({ time: until === null ? null : new Date(until).toISOString(), views }, null, 1)}\n`);

    const failed = views.filter((v) => v.failed), ms = Date.now() - start;
    const text = [
        `${views.length - failed.length} of ${views.length} views drawn in ${Math.round(ms / 1000)} s`,
        ...failed.map((v) => `  ${nameOf(v)}: ${v.failed}`),
        ...views.flatMap((v) => v.notes.map((n) => `  ${nameOf(v)}: ${n}`)),
    ].join('\n');
    return { views, failed, ms, text };
}
