/*
 * Copyright (C) 2026 Misha Nasledov <misha@nasledov.com>
 *
 * SPDX-License-Identifier: MIT
 */

/*
 * doubts.mjs -- why a picture may not be of the whole page, finished. Two
 * pictures that are the same say nothing if either is in doubt, so whatever
 * shoot() can't tell is one of these, and none is dropped but by the caller's
 * own `accept'.
 */

/* How long nothing is asked for before a page is taken to be done, and how
   long a view is waited for in all. */
const QUIET_MS = 500;
const MOST_MS = 5000;

/* Which of `accept' takes a doubt: a string is the whole of one, or it would
   take others that happen to have it in them. */
const taken = (accept, line) => accept.find(({ doubt }) => typeof doubt === 'string' ? line === doubt : new RegExp(doubt).test(line));
const WAITING = 'still waiting for';

/* What a page asked for, by the address it's told by: without its query, which
   may be anybody's, and without the page's own host. One isn't waited for only
   where `accept' has the whole line saying it's waited for: what takes its
   failing, or a RegExp, says nothing of not waiting. */
export const network = (page, accept) =>
{
    const out = new Map(), failed = new Map(), errors = new Set();
    let during = null, last = 0, left = MOST_MS, asked = new Set(), spent = false;
    const name = (url) =>
    {
        const at = URL.canParse(url) ? new URL(url) : null, here = URL.canParse(page.url()) ? new URL(page.url()) : null;
        return !at || at.protocol === 'data:' ? url.slice(0, 40) : `${at.host === here?.host ? '' : at.origin}${at.pathname}`;
    };
    const known = (what) => accept.some(({ doubt }) => doubt === `${WAITING} ${what}`);
    const stir = (what) =>
    {
        if (!known(what))
            last = Date.now();
    };
    const over = (r) =>
    {
        stir(name(r.url()));
        return out.delete(r);
    };

    page.on('request', (r) =>
    {
        /* A page doesn't wait for a ping. */
        if (r.resourceType() === 'ping')
            return;
        stir(name(r.url()));
        out.set(r, name(r.url()));
        asked.add(name(r.url()));
        during?.add(name(r.url()));
    });
    page.on('response', (r) =>
    {
        if (out.has(r.request()) && r.status() >= 400)
            failed.set(name(r.url()), `${r.status()}`);
    });
    page.on('requestfinished', over);
    page.on('requestfailed', (r) =>
    {
        const { errorText = 'failed' } = r.failure() ?? {};
        /* One the page itself gave up isn't missed. */
        if (over(r) && !/abort|cancel/i.test(errorText))
            failed.set(name(r.url()), errorText);
    });
    page.on('pageerror', (e) => errors.add(String(e?.message ?? e).split('\n')[0].slice(0, 200)));

    return {
        /* What's known of it by now, and of the pictures `seen' in it. */
        doubts (seen)
        {
            for (const [kind, url] of seen)
                if (kind === 'failed' && !failed.has(name(url)))
                    failed.set(name(url), 'no picture');
            return [
                ...[...during, ...seen.filter(([kind]) => kind === 'not loaded').map(([, url]) => name(url))].map((what) => [WAITING, what]),
                ...spent ? [['still busy with the network', `after ${MOST_MS / 1000} s`]] : [],
                ...[...failed].map(([what, how]) => ['failed:', `${what} (${how})`]),
                ...[...errors].map((what) => ['an error in its script:', what]),
                ...seen.filter(([kind]) => !/^(failed|not loaded)$/.test(kind)),
            ];
        },
        clear ()
        {
            [out, failed, errors, asked].forEach((s) => s.clear());
            during = null;
            left = MOST_MS;
            spent = false;
        },
        /* Until nothing's asked for, or for so long. */
        async quiet (still = QUIET_MS)
        {
            const start = Date.now(), done = () => [...out.values()].every(known) && Date.now() - last >= still;
            last = start;
            while (!done() && Date.now() - start < left + still)
                await new Promise((ok) => setTimeout(ok, 25));
            /* What comes after isn't waited for, even if it's asked for later. */
            spent ||= !done();
            /* To see that it's still is no wait. */
            left -= Math.max(0, Date.now() - start - still);
        },
        /* What's been asked for since the last call. */
        asked ()
        {
            const all = asked;
            asked = new Set();
            return all;
        },
        /* What's out from here on, however briefly, and what's `still' being
           asked for: a picture taken in the meantime may be from before it
           came. */
        mark (still) { during = new Set([...still, ...out.values()]); },
    };
};

/* In a page or a frame: what's in it that its picture doesn't show, or shows
   unfinished. `masks' are boxes that aren't looked at, and `seen' is what wake()
   saw. */
export const inspect = async ({ masks, inner, seen = new Map() }) =>
{
    const found = [], all = [];
    const walk = (root) =>
    {
        for (const e of root.querySelectorAll('*'))
        {
            all.push(e);
            if (e.shadowRoot)
                walk(e.shadowRoot);
        }
    };
    const name = (e) => `${e.localName}${e.id && `#${e.id}`}${[...e.classList].slice(0, 2).map((c) => `.${c}`).join('')}`;
    const masked = (x, y, r) => masks.some((m) => m.x <= x && m.y <= y && m.x + m.width >= x + r.width && m.y + m.height >= y + r.height);
    walk(document);

    /* A page is drawn whole, a frame as big as it is. */
    const top = document.documentElement, PART = 'only what shows was compared of';
    all.shift();
    if (inner && (top.scrollHeight > innerHeight + 1 || top.scrollWidth > innerWidth + 1))
        found.push([PART, 'a frame']);

    for (const e of all)
    {
        const r = e.getBoundingClientRect(), x = r.left + scrollX, y = r.top + scrollY;
        if (!r.width || !r.height || !e.checkVisibility({ visibilityProperty: true })
            || masked(x, y, r))
            continue;
        const { overflowX, overflowY } = getComputedStyle(e), scrolls = /auto|scroll/;
        /* A body's own scrolling is its page's, unless <html> has some. */
        if ((e !== document.body || getComputedStyle(top).overflow !== 'visible')
            && (e.scrollHeight > e.clientHeight + 1 && scrolls.test(overflowY) || e.scrollWidth > e.clientWidth + 1 && scrolls.test(overflowX)))
            found.push([PART, inner ? `${name(e)} in a frame` : name(e)]);
        if (e.ariaBusy === 'true')
            found.push(['it says it is still loading', name(e)]);
        if (e.localName === 'img' && (e.currentSrc || e.src))
        {
            if (!e.complete)
                found.push(['not loaded', e.currentSrc || e.src]);
            else if (!await e.decode().then(() => true, () => false))
                found.push(['failed', e.currentSrc || e.src]);
        }
    }

    /* What went as it was left, with nothing in its place: a list that has
       only the rows near the window, or a part that fades out again. */
    const shows = (e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    const spots = seen.size ? all.filter((e) => (e.matches('img, svg, canvas, video') || [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim())) && shows(e))
        .map((e) => e.getBoundingClientRect()).map((r) => ({ x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height })) : [];
    for (const [e, { x, y, width, height, text }] of seen)
        if (e.isConnected ? !shows(e) && !(seen.has(e.parentElement) && !shows(e.parentElement))
            : text && !spots.some((s) => s.x < x + width && s.x + s.width > x && s.y < y + height && s.y + s.height > y))
            if (!masked(x, y, { width, height }))
                found.push(['shown only while in view:', name(e)]);
    return found;
};

/* A view's doubts, a line each so that one can be taken by its line, less those
   the caller takes, and which of `accept' took them. */
export const sum = (doubts, accept) =>
{
    const lines = new Set(), used = new Set();
    for (const doubt of doubts)
    {
        const line = doubt.join(' '), by = taken(accept, line);
        if (by)
            used.add(by);
        else
            lines.add(line);
    }
    return { lines: [...lines], used };
};
