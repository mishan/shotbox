/*
 * Copyright (C) 2026 Misha Nasledov <misha@nasledov.com>
 *
 * SPDX-License-Identifier: MIT
 */

/*
 * flows.mjs -- a flow file, the screens of a feature and the ways between
 * them, checked against their pictures and written as a page.
 *
 *     const { errors, text } = await checkFlow('docs/flows/signup.yaml', { shots: 'shots' });
 *     await flows(browser, 'docs/flows/signup.yaml', { shots: 'shots', out: 'flows-out/signup' });
 *
 * No session, and no browser of its own: checkFlow() needs none, and flows()
 * measures text in the one it is given.
 */

import fs from 'node:fs/promises';
import path from 'node:path';

import { readShots, sourcesOf } from './flows/shots.mjs';

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const line = ({ code, level, where, message }) => `${where ? `${where}: ` : ''}${code}: ${message}${level === 'warning' ? ' (warning)' : ''}`;

const examine = async (flow, shots, draft) =>
{
    const labels = sourcesOf(shots).map((s) => s.label);
    /* Loaded on use: the index imports this, and a linked checkout of
       shotbox has no `yaml' until it installs its own. */
    const [{ check }, { readFlow }] = await Promise.all([import('./flows/check.mjs'), import('./flows/model.mjs')]);
    const model = typeof flow === 'string' ? readFlow(await fs.readFile(flow, 'utf8'), flow) : readFlow(flow);
    const { errors, warnings, screens, arrows, inferred, pictures } = model.flow
        ? check(model, await readShots(shots, model.flow.sources), { labels, draft })
        /* What a flow of the wrong shape names can't be followed. */
        : { errors: model.findings.map((f) => ({ ...f, level: 'error' })), warnings: [], screens: 0, arrows: 0, inferred: 0 };

    const found = `${count(errors.length, 'error')}, ${count(warnings.length, 'warning')}`;
    const summary = `${count(screens, 'screen')}, ${count(arrows, 'arrow')} (${inferred} inferred)`;
    const text = [
        model.flow ? `${summary}: ${found}` : `${found}; nothing else was checked`,
        ...errors.map(line),
        ...warnings.map(line),
    ].join('\n');
    return { flow: model.flow, pictures, labels, summary, result: { errors, warnings, screens, arrows, text } };
};

export async function checkFlow (flow, { shots, draft = false } = {})
{
    return (await examine(flow, shots, draft)).result;
}

/* Where `p' is, links followed, whether or not it's there yet. */
const real = async (p) =>
{
    try
    {
        return await fs.realpath(p);
    }
    catch (e)
    {
        if (e.code !== 'ENOENT' || path.dirname(p) === p)
            throw e;
        return path.join(await real(path.dirname(p)), path.basename(p));
    }
};
const within = (a, b) =>
{
    const way = path.relative(b, a);
    return way !== '..' && !way.startsWith(`..${path.sep}`) && !path.isAbsolute(way);
};

export async function flows (browser, flow, { shots, draft = false, out, version, date } = {})
{
    const started = Date.now();
    if (typeof out !== 'string' || !out)
        throw new TypeError('flows: say where the page goes (out)');
    const at = await real(path.resolve(out));
    for (const { dir } of sourcesOf(shots))
    {
        if (typeof dir !== 'string')
            throw new TypeError('flows: a page needs its pictures, so each source is a folder');
        const source = await real(path.resolve(dir));
        if (within(at, source) || within(source, at))
            throw new TypeError(`flows: out ${out} is, holds or is inside the source ${dir}`);
    }
    const { flow: model, pictures, labels, summary, result } = await examine(flow, shots, draft);

    const index = path.join(at, 'index.html'), copies = path.join(at, 'pictures');
    /* First, so that no earlier page stands for a run that failed. */
    await fs.rm(index, { force: true });
    if (result.errors.length)
        return { ...result, index: null, bytes: 0, ms: Date.now() - started };

    await fs.rm(copies, { recursive: true, force: true });
    await fs.mkdir(copies, { recursive: true });
    let bytes = 0;
    const taken = new Set(), copied = new Map();
    for (const [screen, found] of pictures)
        copied.set(screen, await Promise.all(found.map(async (p) =>
        {
            /* A views.json may say anything for a theme. */
            const stem = `${p.name}-${p.width}-${p.theme}${p.textSize === 100 ? '' : `-text${p.textSize}`}`.replace(/[^a-z0-9-]+/g, '_');
            let file = stem + path.extname(p.path).toLowerCase();
            for (let n = 2; taken.has(file); n++)
                file = `${stem}_${n}${path.extname(p.path).toLowerCase()}`;
            taken.add(file);
            const body = await fs.readFile(p.path);
            await fs.writeFile(path.join(copies, file), body);
            bytes += body.length;
            return { ...p, width: Number(p.width), href: `pictures/${file}` };
        })));

    /* They load dagre, which is why they're loaded here. */
    const [{ layouts, measurer }, { svg }, { render }] = await Promise.all(
        [import('./flows/layout.mjs'), import('./flows/svg.mjs'), import('./flows/doc.mjs')]);
    const ruler = await measurer(browser);
    let overview;
    try
    {
        ({ overview } = await layouts(model, { measure: ruler.measure, kinds: ['overview'] }));
    }
    finally
    {
        await ruler.close();
    }
    const page = render({ flow: model, pictures: copied, labels, drawing: svg(overview), width: overview.width, summary, version, date });
    /* Last, so that a folder without it is visibly unfinished. */
    await fs.writeFile(index, page);
    return { ...result, index: path.join(out, 'index.html'), bytes: bytes + Buffer.byteLength(page), ms: Date.now() - started };
}
