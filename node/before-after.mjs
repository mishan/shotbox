/*
 * Copyright (C) 2026 Misha Nasledov <misha@nasledov.com>
 *
 * SPDX-License-Identifier: MIT
 */

/*
 * before-after.mjs -- two runs of shoot() as one page for a person: what
 * changed first, by how much, and the rest as a number.
 *
 *     const { changed, text } = await beforeAfter(browser, 'before', 'after', {
 *         out: 'before-after', title: 'Larger photos in lists',
 *         versions: ['main, 1a2b3c4', 'larger-photos, 5d6e7f8'], date: 'January 5, 2026',
 *     });
 */

import fs from 'node:fs/promises';
import path from 'node:path';

import { reportHtml } from './before-after-html.mjs';
import { compare, smaller } from './compare-page.mjs';
import { nameOf } from './shoot.mjs';

/* Places shown in a view. A page with more is another page. */
const PLACES = 30;
const AT_ONCE = 4;

const read = async (dir) =>
{
    const { time, views } = JSON.parse(await fs.readFile(path.join(dir, 'views.json'), 'utf8'));
    return { time, views: new Map(views.map((v) => [nameOf(v), { ...v, dir }])) };
};

export async function beforeAfter (browser, before, after, {
    out, title = 'Before and after', versions = ['', ''], date = '',
} = {})
{
    if (!out)
        throw new TypeError('beforeAfter: say where the page goes (out)');
    /* Its pictures would be cleared away before they're read. */
    if ([before, after].some((dir) => path.resolve(dir) === path.resolve(out)))
        throw new TypeError(`beforeAfter: ${out} is one of the runs it compares`);
    const start = Date.now(), runs = [await read(before), await read(after)];
    const names = [...new Set([...runs[1].views.keys(), ...runs[0].views.keys()])];
    if (!names.length)
        throw new Error('beforeAfter: no views in either run');

    await fs.rm(path.join(out, 'index.html'), { force: true });
    await fs.rm(path.join(out, 'pictures'), { recursive: true, force: true });
    await fs.mkdir(path.join(out, 'pictures'), { recursive: true });

    let bytes = 0;
    const one = async (tab, name, n) =>
    {
        const sides = runs.map((r) => r.views.get(name)), known = sides[1] ?? sides[0];
        const failed = sides.map((v) => v ? v.failed : 'not in this run');
        const { page, width, theme, textSize } = known;
        const view = { page, width, theme, textSize, failed, pictures: [null, null], pixels: 0, share: 0, places: [], more: 0,
            masks: [...new Map(sides.flatMap((v) => v?.masks ?? []).map((m) => [m.selector, m])).values()].map(({ selector, reason }) => ({ selector, reason,
                counts: sides.map((v) => v?.masks.find((m) => m.selector === selector)?.boxes.length ?? 0) })),
            notes: sides.flatMap((v, s) => (v?.notes ?? []).map((note) => ({ side: s, note }))) };

        const pngs = await Promise.all(sides.map((v) => v && !v.failed ? fs.readFile(path.join(v.dir, v.file)) : null));
        const save = async (png, side) =>
        {
            const { type, data } = await tab.evaluate(smaller, png.toString('base64'));
            const file = `pictures/${n + 1}-${side}.${type}`, body = Buffer.from(data, 'base64');
            await fs.writeFile(path.join(out, file), body);
            bytes += body.length;
            return file;
        };
        /* Its size, from the PNG's own header. */
        view.heights = pngs.map((png) => png?.readUInt32BE(20) ?? 0);
        view.widths = pngs.map((png) => png?.readUInt32BE(16) ?? 0);

        if (pngs[0] && pngs[1] && !pngs[0].equals(pngs[1]))
        {
            const [a, b] = pngs.map((png, s) => ({ png: png.toString('base64'), masks: sides[s].masks.flatMap((m) => m.boxes) }));
            const { pixels, places, more } = await tab.evaluate(compare, { before: a, after: b, most: PLACES,
                cut: sides.some((v) => v.cut) });
            Object.assign(view, { pixels, places, more, share: pixels / (width * known.height) });
        }
        if (failed.some(Boolean) || view.pixels)
            for (const [s, png] of pngs.entries())
                view.pictures[s] = png && await save(png, ['before', 'after'][s]);
        else
            view.pictures.fill(await save(pngs[1], 'same'));
        return view;
    };

    const views = [], todo = names.entries(), context = await browser.newContext();
    try
    {
        await Promise.all(Array.from({ length: AT_ONCE }, async () =>
        {
            const tab = await context.newPage();
            for (const [n, name] of todo)
                views[n] = await one(tab, name, n);
        }));
    }
    finally
    {
        await context.close();
    }

    const missing = views.filter((v) => v.failed.some(Boolean)), drawn = views.filter((v) => !v.failed.some(Boolean));
    /* A thing that's masked on one side and isn't there on the other would
       otherwise be a change nobody is told of. */
    const differs = (v) => v.pixels || v.masks.some((m) => m.counts[0] !== m.counts[1]);
    const changed = drawn.filter(differs).sort((a, b) => Math.round(1000 * b.share) - Math.round(1000 * a.share)), same = drawn.filter((v) => !differs(v));
    const pages = (list) => new Set(list.map((v) => v.page)).size;

    await fs.writeFile(path.join(out, 'index.html'),
        reportHtml({ title, versions, date, changed, same, missing, bytes, pages: pages(views), times: runs.map((r) => r.time) }));

    const text = [
        `${pages(changed)} of ${pages(views)} pages changed, in ${changed.length} of ${views.length} views; ${missing.length} not drawn on both sides`,
        ...missing.map((v) => `  ${nameOf(v)}: ${v.failed.map((f, s) => f && `${['before', 'after'][s]}: ${f}`).filter(Boolean).join('; ')}`),
        ...changed.map((v) => `  ${nameOf(v)}: ${Math.ceil(100 * v.share)}% of a screen${v.places.length ? `, most at ${v.places[0].x}, ${v.places[0].after.y}` : ', what is masked'}`),
        ...views.flatMap((v) => v.notes.map(({ side, note }) => `  ${nameOf(v)}: ${['before', 'after'][side]}: ${note}`)),
    ].join('\n');
    return { changed, same, missing, bytes, ms: Date.now() - start, index: path.join(out, 'index.html'), text };
}
