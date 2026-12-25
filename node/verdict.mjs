/*
 * Copyright (C) 2026 Misha Nasledov <misha@nasledov.com>
 *
 * SPDX-License-Identifier: MIT
 */

/*
 * verdict.mjs -- what two runs say of one view, and the only place that says
 * "same". That takes knowing: each check was made on both sides and found
 * nothing, and the two pictures are of one size, masked in the same places and
 * without a pixel's difference. What isn't known is a doubt.
 */

import { isDeepStrictEqual } from 'node:util';

/* What shoot() looks at in each view, both times it looks at it. */
export const LOOKS = ['address', 'network', 'clock', 'still', 'whole', 'size', 'masks', 'contents', 'frames', 'scroll'];
export const CHECKS = [...LOOKS, 'twice'];

/* A view's doubts, by its checks: one that wasn't made is one too. */
export const doubtsOf = (view) => [...new Set(CHECKS.flatMap((name) =>
    Array.isArray(view.checks?.[name]) ? view.checks[name].map(String) : [`it wasn't looked at: ${name}`]))];

/* What else a view that was drawn says of itself. */
const KNOWN = {
    height: Number.isInteger,
    cut: (it) => typeof it === 'boolean',
    masks: (it) => Array.isArray(it) && it.every((m) => Array.isArray(m.boxes)),
    accepted: Array.isArray,
    path: (it) => typeof it === 'string',
};

const boxes = (view) => view.masks.map(({ selector, boxes }) => [selector, boxes]);

/* `sides' are the view in either run, or undefined; `found' what compare() says
   of the pictures, and their `sizes'. */
export const verdict = (sides, found) =>
{
    const failed = sides.map((v) => !v ? 'not in this run' : v.failed || (v.failed === null && v.file ? null : 'nothing says it was drawn'));
    const each = sides.map((v, s) => failed[s] ? [] : [...new Set([...doubtsOf(v), ...Array.isArray(v.doubts) ? v.doubts : ['nothing is known of its doubts'],
        ...Object.keys(KNOWN).filter((key) => !KNOWN[key](v[key])).map((key) => `nothing is known of its ${key}`)])]);
    const doubts = [...new Set(each.flat())].map((doubt) => ({ side: each[0].includes(doubt) && each[1].includes(doubt) ? null : +!each[0].includes(doubt), doubt }));
    if (failed.some(Boolean))
        return { kind: 'missing', failed, doubts };

    const [a, b] = sides, told = [], pixels = found?.pixels;
    if (a.path !== b.path)
        told.push(`it ended at ${a.path} before, and at ${b.path} after`);
    if (a.height !== b.height)
        told.push(`the window was ${a.height} px high before, and ${b.height} after`);
    if (a.cut !== b.cut)
        told.push('cut short on one side only');
    if (!Number.isInteger(pixels) || pixels < 0)
        told.push(`the pictures couldn't be compared${found?.why ? `: ${found.why}` : ''}`);
    if (Array.isArray(a.masks) && Array.isArray(b.masks))
    {
        const [was, is] = sides.map((v) => v.masks.map((m) => m.selector));
        told.push(...[...new Set([...was, ...is])].filter((s) => !was.includes(s) || !is.includes(s)).map((s) => `masked in one run only: ${s}`));
        if (found?.masked)
            told.push(`masked on one side only: ${found.masked.width} x ${found.masked.height} px at ${found.masked.x},${found.masked.y}`);
        /* On a page that changed, what's masked may well have moved with it. */
        else if (!pixels && !told.some((t) => t.startsWith('masked')) && !isDeepStrictEqual(boxes(a), boxes(b)))
            told.push('masked in other places on either side');
    }
    if (!pixels && (!found?.sizes?.[0] || !isDeepStrictEqual(found.sizes[0], found.sizes[1])))
        told.push(`the pictures are of other sizes: ${found?.sizes?.map((s) => s.join(' x ')).join(', ')}`);
    doubts.push(...told.map((doubt) => ({ side: null, doubt })));
    return { kind: pixels > 0 ? 'changed' : doubts.length ? 'doubted' : 'same', failed, doubts };
};
