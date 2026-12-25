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
import { isDeepStrictEqual } from 'node:util';

import { compare } from './compare-page.mjs';
import { network, sum } from './doubts.mjs';
import { SEED } from './frames.mjs';
import { eyes } from './look-page.mjs';
import { CHECKS, doubtsOf, LOOKS } from './verdict.mjs';
import { checkPages, enlarge, enlarged, fresh, load, sizeIs, tabs, views as viewsOf, why, within } from './visit.mjs';

/* A WebP's side is 16,383 at most. */
const TALLEST = 16000;
const TRIES = 5, TRY_MS = 200;
/* Enough for what a scroll or a timer asks for to be asked. */
const ASKED_MS = 100;
/* For what a timer's call sets once it's answered, a stopped clock goes the
   last of the way in steps: always as many, so that it says the same in each
   run. */
const STEPS = 6, STEP_MS = 500;
/* The rest of the way it goes so far at a time, each timer in its turn, but
   for a page whose timers take longer than so long over it: from there on, as
   in the last hop on any page, those due within one go off once, and together. */
const RUN_MS = 3000, IN_TURN_MS = 3000, HOP_MS = 1000;
/* How much longer the second look at a page takes. What the page's clock
   doesn't hold, such as a worker's timer, comes at another point in it. */
const LINGER_MS = 3000;
/* From when a page's clock starts to when its picture is taken: longer than
   a page takes to load, or its clock would be past it. */
const LOAD_MS = 60000;

export const nameOf = (v) => `${v.page} at ${v.width} px, ${v.theme}, ${v.textSize}% text`;

/* The frames that show, but for those under a mask, which is measured from the
   top of the page and not of the window. */
const framesIn = async (page, masks) =>
{
    const shown = [], [left, top] = await within(page.evaluate(() => [scrollX, scrollY]));
    for (const f of page.frames().slice(1))
    {
        const r = await within(f.frameElement().then((e) => e.boundingBox()));
        if (r?.width && r.height && !masks.some((m) => m.x <= r.x + left && m.y <= r.y + top && m.x + m.width >= r.x + left + r.width && m.y + m.height >= r.y + top + r.height))
            shown.push(f);
    }
    return shown;
};

/* A frame still waiting for its page answers nothing, ever. */
const FRAME_MS = 1000;
const NOTHING = 'nothing is known of';
const inFrame = (answer) => Promise.race([answer, new Promise((ok) => setTimeout(ok, FRAME_MS, null))]);

/* A browser draws only what's new, and may leave a letter's last edge out where
   another was before. A layer of its own and back has it all drawn again. */
const afresh = async (page, take) =>
{
    const sheet = await within(page.evaluateHandle(() =>
    {
        const s = new CSSStyleSheet();
        s.replaceSync(':root { will-change: opacity }');
        document.adoptedStyleSheets.push(s);
        return s;
    }));
    const drawn = await take();
    await within(page.evaluate((s) =>
    {
        const rest = document.adoptedStyleSheets.filter((o) => o !== s);
        if (rest.length === document.adoptedStyleSheets.length)
            throw new Error('it was not drawn afresh');
        document.adoptedStyleSheets = rest;
    }, sheet));
    if (!drawn)
        throw new Error('it was not drawn afresh');
};

/* What's of the network, though a page's own pictures tell it. */
const PICTURE = /^(failed|not loaded)$/;

/* A letter's ink reaches a little past its box. */
const ROUND = 2;
const boxes = (page, selector) => within(page.locator(selector).evaluateAll((all, round) =>
    all.filter((e) => e.checkVisibility()).map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height).map((r) =>
    {
        /* A part of a pixel is drawn as a whole one. */
        const x = Math.floor(r.left + scrollX) - round, y = Math.floor(r.top + scrollY) - round;
        return { x, y, width: Math.ceil(r.right + scrollX) + round - x, height: Math.ceil(r.bottom + scrollY) + round - y };
    }), ROUND));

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
    let agent = null;
    await fresh('shoot', out);

    const open = tabs(textSizes, async (page) =>
    {
        await page.addInitScript(SEED, 0x5eed);
        await page.emulateMedia({ reducedMotion: 'reduce' });
        return network(page, accept);
    });

    /* What differs between two pictures, to be told as `kind'. */
    const apart = async (of, kind, before, after) =>
    {
        const page = await within(of.newPage());
        try
        {
            const { places } = await within(page.evaluate(compare, { before, after, most: 3 }));
            return places.map((p) => [kind, `${p.width} x ${p.after.height} px at ${p.x},${p.after.y}`]);
        }
        finally
        {
            await within(page.close());
        }
    };
    const side = (png, masks) => ({ png: png.toString('base64'), masks });

    const picture = async (of, tab, view, masks, check) =>
    {
        const { page } = tab;
        const tall = await within(page.evaluate(() => Math.max(document.documentElement.scrollHeight, innerHeight)));
        const wide = await within(page.evaluate(() => Math.max(document.documentElement.scrollWidth, innerWidth)));
        const shot = (style) => within(page.screenshot({ fullPage: true, scale: 'css', animations: 'disabled', caret: 'hide', style,
            clip: { x: 0, y: 0, width: Math.min(wide, TALLEST), height: Math.min(tall, TALLEST) },
            mask: masks.map((m) => page.locator(m.selector)), maskColor: '#888' }));
        /* For a picture of more than the window Chromium puts the text size
           back to 100%. It's set again until that's taken, and a page drawn at
           another size is left blank, so that none such is taken for it. */
        const none = tab.chrome && view.textSize !== 100 && (tall > view.height || wide > view.width) ? await shot(':root { display: none !important }') : null;
        const take = async () =>
        {
            if (!none)
                return shot();
            for (let n = 0; n < TRIES; n++)
            {
                let done = false;
                const taken = shot(`@media ${sizeIs(view).map((q) => `not all and ${q}`).join(', ')} { :root { display: none !important } }`).finally(() => { done = true; });
                taken.catch(() => {});
                while (!done)
                    await enlarge(tab, view);
                const png = await taken;
                await enlarge(tab, view);
                if (!none.equals(png))
                    return png;
            }
            throw new Error(`its text didn't stay at ${view.textSize}%`);
        };
        view.cut = tall > TALLEST;
        await check('whole', () => [[tall, ''], [wide, ' across']].filter(([px]) => !(px <= TALLEST))
            .map(([px, way]) => [`only its first ${TALLEST} px${way} were compared of`, `${px}`]));

        await afresh(page, take);
        let last = await take(), older;
        await check('still', async () =>
        {
            for (let n = 0; n < TRIES; n++)
            {
                await new Promise((ok) => setTimeout(ok, TRY_MS));
                [older, last] = [last, await take()];
                if (last.equals(older))
                    return [];
            }
            return apart(of, 'still moving:', side(older, []), side(last, []));
        });
        await check('size', async () =>
        {
            await enlarged(tab, view);
            const [asked, is] = [[wide, tall].map((px) => Math.min(px, TALLEST)), [16, 20].map((at) => last.readUInt32BE(at))];
            return asked[0] === is[0] && asked[1] === is[1] && is[0] >= view.width && is[1] >= view.height ? []
                : [['its picture is of another size:', `${is[0]} x ${is[1]} px`]];
        });
        return last;
    };

    /* The page's clock to `time' and stopped there, by way of all it has set
       for the time between. */
    const pass = async (of, page, net) =>
    {
        const stop = until - STEPS * STEP_MS, start = Date.now();
        /* A time gone by stops it where it is. What it says to that is no fault. */
        const past = (e) => { if (!/to the past/.test(e.message)) throw e; };
        await within(of.clock.pauseAt(until - LOAD_MS).catch(past));
        let left = stop - await within(page.evaluate(() => Date.now()));
        if (!(left >= 0))
            throw new Error(`took over ${(LOAD_MS - STEPS * STEP_MS) / 1000} s to load`);
        for (; left > HOP_MS; left -= RUN_MS)
        {
            if (Date.now() - start > IN_TURN_MS)
                break;
            await within(of.clock.runFor(Math.min(RUN_MS, left - HOP_MS)));
        }
        /* The odd part first, as an interval goes on from the last whole one. */
        while (left > HOP_MS)
        {
            left -= left % HOP_MS || HOP_MS;
            await within(of.clock.pauseAt(stop - left).catch(past));
        }
        /* A frame's clock may be off the page's by a little. */
        await within(of.clock.pauseAt(stop).catch(past));
        await net.quiet(ASKED_MS);
        for (let n = 0; n < STEPS; n++)
        {
            net.asked();
            await within(of.clock.runFor(STEP_MS));
            await net.quiet(ASKED_MS / 2);
        }
    };

    const look = async (view, p, linger) =>
    {
        const of = p.context ?? context, tab = await open.of(of), { page, more: net } = tab, checks = {};
        const check = async (name, how) => { checks[name] = await how(); };

        net.clear();
        if (until !== null)
        {
            await within(of.clock.install({ time: until - LOAD_MS }));
            await within(of.clock.resume());
        }
        const arrived = await load(tab, p, view, height, () => net.quiet());
        const eyesOf = (frame, scroll) => within(frame.evaluateHandle(eyes).then(async (e) => { await e.evaluate((e, scroll) => e.wake(scroll), scroll); return e; }));
        let see = await eyesOf(page, !p.open);
        for (const f of page.frames().slice(1))
            await inFrame(eyesOf(f, false));
        if (linger)
            await new Promise((ok) => setTimeout(ok, linger));
        await net.quiet(ASKED_MS);
        if (until !== null)
            await pass(of, page, net);

        const masks = [...mask, ...p.mask ?? []], covered = [], asked = net.asked();
        net.mark(until === null ? [] : asked);
        const png = await picture(of, tab, view, masks, check);
        await check('clock', async () =>
        {
            const now = until === null ? null : await within(page.evaluate(() => Date.now()));
            return now === until ? [] : [['its clock was off by', `${now - until} ms`]];
        });
        await check('masks', async () =>
        {
            for (const { selector, reason } of masks)
                covered.push({ selector, reason, boxes: await boxes(page, selector) });
            return covered.every((m) => Array.isArray(m.boxes)) ? [] : null;
        });
        const hidden = covered.flatMap((m) => m.boxes);
        arrived();

        /* It saw the page as it was opened, and that may have led to another. */
        const lost = await within(see.evaluate((e) => e.rest())).then(() => [], async () =>
        {
            see = await within(page.evaluateHandle(eyes));
            await within(see.evaluate((e) => e.rest()));
            return [[NOTHING, 'what showed before the page left for another']];
        });
        const parts = [];
        await check('contents', async () =>
        {
            const found = await within(see.evaluate((e, o) => e.inspect(o), { masks: hidden, inner: false }));
            parts.push(...found);
            return found.filter(([kind]) => !PICTURE.test(kind));
        });
        await check('frames', async () =>
        {
            const found = [];
            for (const f of await framesIn(page, hidden))
                found.push(...await inFrame(f.evaluateHandle(eyes).then((e) => e.evaluate((e, o) => e.inspect(o), { masks: [], inner: true }))) ?? [[NOTHING, 'a frame']]);
            parts.push(...found);
            return found.filter(([kind]) => !PICTURE.test(kind));
        });
        await check('network', () => net.doubts({ broken: parts.filter(([kind]) => kind === 'failed').map(([, url]) => url),
            unloaded: parts.filter(([kind]) => kind === 'not loaded').map(([, url]) => url) }));
        /* After those, or a page that left meanwhile would be taken for this one. */
        await check('address', () => { arrived(); return []; });
        const at = new URL(page.url()).pathname;
        /* Last, as it may close what was opened. */
        await check('scroll', async () =>
        {
            const before = net.ever();
            const found = await within(see.evaluate((e, o) => e.scan(o), { masks: hidden, most: TALLEST }));
            return [...lost, ...found, ...net.ever().filter((what) => !before.includes(what)).map((what) => ['asked for only as it was scrolled:', what])];
        });
        if (!context.browser())
            agent ??= await within(page.evaluate(() => navigator.userAgent));
        return { of, png, masks: covered, hidden, checks, path: at };
    };

    const visit = async (view, p) =>
    {
        const TWICE = 'not the same twice in one run:', first = await look(view, p, 0), again = await look(view, p, LINGER_MS);
        const checks = Object.fromEntries(LOOKS.filter((name) => [first, again].every((l) => Array.isArray(l.checks[name])))
            .map((name) => [name, [first, again].flatMap((l) => l.checks[name])]));
        const alike = isDeepStrictEqual(first.hidden, again.hidden);
        checks.twice = [
            ...alike ? [] : [[TWICE, 'where it was masked']],
            ...alike && first.png.equals(again.png) ? [] : await apart(first.of, TWICE, ...[first, again].map((l) => side(l.png, l.hidden))),
            ...first.path === again.path ? [] : [[TWICE, `${first.path}, and then ${again.path}`]]];

        const taken = new Set();
        view.checks = Object.fromEntries(CHECKS.filter((name) => checks[name]).map((name) =>
        {
            const { lines, used } = sum(checks[name], accept);
            used.forEach((by) => taken.add(by));
            return [name, lines];
        }));
        view.masks = first.masks;
        view.doubts = doubtsOf(view);
        view.accepted = [...taken].map(({ doubt }) => `${doubt}`);
        view.path = first.path;
        view.file = `pictures/${views.length}.png`;
        await fs.writeFile(path.join(out, view.file), first.png);
    };

    try
    {
        for (const [p, at] of viewsOf(pages, { widths, themes, textSizes }))
        {
            const view = { ...at, height, file: null, failed: null, cut: false, masks: [], doubts: [], checks: {}, accepted: [], path: null };
            views.push(view);
            await visit(view, p).catch(async (e) =>
            {
                view.failed = why(e).replace(/^page\.goto: /, '').replace(/ at https?:\S+$/, '') || 'failed';
                await open.drop(p.context ?? context);
            });
        }
    }
    finally
    {
        await open.close();
        if (until !== null)
            for (const of of new Set([context, ...pages.flatMap((p) => p.context ?? [])]))
                await within(of.clock.resume()).catch(() => {});
    }
    const browser = context.browser();
    await fs.writeFile(list, `${JSON.stringify({
        settings: { time: until === null ? null : new Date(until).toISOString(), height, browser: browser ? `${browser.browserType().name()} ${browser.version()}` : agent ?? 'not known' },
        accept: accept.map(({ doubt, reason }) => ({ doubt: `${doubt}`, reason })), views }, null, 1)}\n`);

    const failed = views.filter((v) => v.failed), unsure = views.filter((v) => v.doubts.length), ms = Date.now() - start;
    const text = [
        `${views.length - failed.length} of ${views.length} views drawn in ${Math.round(ms / 1000)} s${unsure.length ? `, ${unsure.length} in doubt` : ''}`,
        ...failed.map((v) => `  ${nameOf(v)}: ${v.failed}`),
        ...views.flatMap((v) => v.doubts.map((n) => `  ${nameOf(v)}: ${n}`)),
    ].join('\n');
    return { views, failed, ms, text };
}
