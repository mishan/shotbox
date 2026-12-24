/*
 * Copyright (C) 2026 Misha Nasledov <misha@nasledov.com>
 *
 * SPDX-License-Identifier: MIT
 */

/*
 * flows.mjs -- a flow file, the screens of a feature and the ways between
 * them, checked against their pictures. No browser and no session.
 *
 *     const { errors, text } = await checkFlow('docs/flows/signup.yaml', { shots: 'shots' });
 */

import fs from 'node:fs/promises';

import { readShots, sourcesOf } from './flows/shots.mjs';

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const line = ({ code, level, where, message }) => `${where ? `${where}: ` : ''}${code}: ${message}${level === 'warning' ? ' (warning)' : ''}`;

export async function checkFlow (flow, { shots, draft = false } = {})
{
    const labels = sourcesOf(shots).map((s) => s.label);
    /* Loaded on use: the index imports this, and a linked checkout of
       shotbox has no `yaml' until it installs its own. */
    const [{ check }, { readFlow }] = await Promise.all([import('./flows/check.mjs'), import('./flows/model.mjs')]);
    const model = typeof flow === 'string' ? readFlow(await fs.readFile(flow, 'utf8'), flow) : readFlow(flow);
    const { errors, warnings, screens, arrows, inferred } = model.flow
        ? check(model, await readShots(shots, model.flow.sources), { labels, draft })
        /* What a flow of the wrong shape names can't be followed. */
        : { errors: model.findings.map((f) => ({ ...f, level: 'error' })), warnings: [], screens: 0, arrows: 0, inferred: 0 };

    const found = `${count(errors.length, 'error')}, ${count(warnings.length, 'warning')}`;
    const text = [
        model.flow ? `${count(screens, 'screen')}, ${count(arrows, 'arrow')} (${inferred} inferred): ${found}`
            : `${found}; nothing else was checked`,
        ...errors.map(line),
        ...warnings.map(line),
    ].join('\n');
    return { errors, warnings, screens, arrows, text };
}
