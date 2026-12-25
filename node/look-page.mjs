/*
 * Copyright (C) 2026 Misha Nasledov <misha@nasledov.com>
 *
 * SPDX-License-Identifier: MIT
 */

/*
 * look-page.mjs -- what shows on a page, at rest and from every place it
 * can be scrolled to. It runs in the page, so it uses nothing from outside
 * itself, and remembers what it saw from one call to the next.
 */

export const eyes = () =>
{
    const walk = (root) => [...root.querySelectorAll('*')].flatMap((e) => e.shadowRoot ? [e, ...walk(e.shadowRoot)] : e);
    const name = (e) => `${e.localName}${e.id && `#${e.id}`}${[...e.classList].slice(0, 2).map((c) => `.${c}`).join('')}`;
    const shows = (e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    /* What's in the same place of the window wherever the page is scrolled to
       isn't of a place on the page. */
    const stays = (e) => e && (getComputedStyle(e).position === 'fixed' || stays(e.parentElement ?? e.getRootNode().host));
    const endless = (e) => e.getAnimations().some((a) => a.effect?.getTiming().iterations === Infinity);
    const drawn = (e) => e.matches('img, svg, canvas, video');
    const texts = (e) => [...e.childNodes].filter((n) => n.nodeType === 3 && n.data.trim());
    const own = (e) => `${texts(e).map((n) => n.data.trim()).join(' ')}${e.currentSrc ?? ''}`;
    const leaf = (e) => drawn(e) || texts(e).length > 0;
    const place = (r) => ({ x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height });
    const spotsOf = (e) => (drawn(e) ? [e.getBoundingClientRect()] : texts(e).flatMap((n) =>
    {
        const range = document.createRange();
        range.selectNodeContents(n);
        return [...range.getClientRects()];
    })).map((r) => ({ ...place(r), text: own(e) }));
    const meet = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
    const within = (r, masks) => masks.some((m) => m.x <= r.x && m.y <= r.y && m.x + m.width >= r.x + r.width && m.y + m.height >= r.y + r.height);
    /* Three frames, for what a scroll sets off to show. The page's own clock
       may be stopped and its timers with it, but not an observer. */
    const frames = async () =>
    {
        for (let n = 0; n < 3; n++)
            await new Promise((ok) => new IntersectionObserver((_, o) => { o.disconnect(); ok(); }).observe(document.documentElement));
    };
    const here = () => walk(document).filter((e) =>
    {
        const r = e.getBoundingClientRect();
        return r.width && r.height && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && shows(e);
    });

    const seen = new Map();
    let rest = null;
    const note = () =>
    {
        for (const e of here())
            if (!seen.has(e) && leaf(e) && !stays(e) && !endless(e))
                seen.set(e, place(e.getBoundingClientRect()));
    };

    return {
        /* Pictures asked for only once they're near, and what shows itself only
           as it's scrolled to. What reduced motion and Playwright leave moving
           is put at its start. */
        async wake (scroll)
        {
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
            note();
            if (!scroll)
                return;
            const was = scrollY, end = document.documentElement.scrollHeight;
            for (let y = innerHeight; y < end; y += innerHeight)
            {
                scrollTo({ top: y, behavior: 'instant' });
                await frames();
                note();
            }
            scrollTo({ top: was, behavior: 'instant' });
            await frames();
        },

        /* What the picture has, taken now: what's told later is against it. */
        rest ()
        {
            const all = walk(document), shown = all.filter(shows);
            rest = { all: new Set(all), shown: new Map(shown.map((e) => [e, own(e)])), spots: shown.filter(leaf).flatMap(spotsOf) };
        },

        /* What in the picture says the page isn't whole, or unfinished. `masks'
           are boxes that aren't looked at. */
        async inspect ({ masks, inner })
        {
            const found = [], top = document.documentElement, PART = 'only what shows was compared of';
            /* A page is drawn whole, a frame as big as it is. */
            if (inner && (top.scrollHeight > innerHeight + 1 || top.scrollWidth > innerWidth + 1))
                found.push([PART, 'a frame']);

            for (const e of walk(document))
            {
                const r = e.getBoundingClientRect();
                if (e.ariaBusy === 'true' && e.checkVisibility({ visibilityProperty: true }) && !within(place(r), masks))
                    found.push(['it says it is still loading', name(e)]);
                if (!r.width || !r.height || !e.checkVisibility({ visibilityProperty: true }) || within(place(r), masks))
                    continue;
                const { overflowX, overflowY } = getComputedStyle(e), scrolls = /auto|scroll/;
                /* A body's own scrolling is its page's, unless <html> has some. */
                if (e !== top && (e !== document.body || getComputedStyle(top).overflow !== 'visible')
                    && (e.scrollHeight > e.clientHeight + 1 && scrolls.test(overflowY) || e.scrollWidth > e.clientWidth + 1 && scrolls.test(overflowX)))
                    found.push([PART, inner ? `${name(e)} in a frame` : name(e)]);
                if (e.localName === 'img' && (e.currentSrc || e.src))
                {
                    if (!e.complete)
                        found.push(['not loaded', e.currentSrc || e.src]);
                    else if (!await e.decode().then(() => true, () => false))
                        found.push(['failed', e.currentSrc || e.src]);
                }
            }
            return found;
        },

        /* What shows from some place on the page and isn't in the picture, and
           what showed once and has gone with nothing in its place. Every place
           is looked from, as far as `most' px. */
        async scan ({ masks, most })
        {
            const found = new Set(), was = [scrollX, scrollY], top = document.documentElement;
            const compare = () =>
            {
                for (const e of here())
                {
                    const text = own(e), at = place(e.getBoundingClientRect());
                    if (rest.shown.has(e) ? rest.shown.get(e) === text
                        : rest.all.has(e) ? !leaf(e) && rest.all.has(e.parentElement) && !rest.shown.has(e.parentElement)
                            : !leaf(e) || spotsOf(e).every((s) => rest.spots.some((o) => o.text === s.text && meet(o, s))))
                        continue;
                    if (!within(at, masks) && !stays(e) && !endless(e))
                        found.add(name(e));
                }
            };
            const lines = [];
            for (let x = 0; x < Math.min(top.scrollWidth, most); x += innerWidth)
                for (let to = 0; to < Math.min(top.scrollHeight, most) - 1;)
                {
                    scrollTo({ left: x, top: to, behavior: 'instant' });
                    await frames();
                    compare();
                    const next = scrollY + innerHeight;
                    if (scrollY > to + 1 || next <= to || scrollX + innerWidth < Math.min(x + innerWidth, top.scrollWidth) - 1)
                    {
                        lines.push(['it could not be scrolled to', `${x},${to}`]);
                        break;
                    }
                    to = next;
                }
            scrollTo({ left: was[0], top: was[1], behavior: 'instant' });
            for (const [e, r] of seen)
                if (!rest.shown.has(e) && !found.has(name(e)) && !within(r, masks) && !rest.spots.some((s) => meet(s, r)))
                    lines.push(['gone by the picture:', name(e)]);
            return [...[...found].map((what) => ['shown only while in view:', what]), ...lines];
        },
    };
};
