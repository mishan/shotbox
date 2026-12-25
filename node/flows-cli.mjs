#!/usr/bin/env node
/*
 * Copyright (C) 2026 Misha Nasledov <misha@nasledov.com>
 *
 * SPDX-License-Identifier: MIT
 */

/*
 * flows-cli.mjs -- shotbox-flows. Exit 0 when clean, 1 on any error in the
 * flow, 2 where it couldn't be checked.
 */

import { parseArgs } from 'node:util';

import { checkFlow } from './flows.mjs';

const USAGE = 'usage: shotbox-flows FLOW.yaml --shots [LABEL=]DIR ... --check [--draft]';

try
{
    const { values, positionals } = parseArgs({ allowPositionals: true, options: {
        shots: { type: 'string', multiple: true }, check: { type: 'boolean' },
        draft: { type: 'boolean' }, help: { type: 'boolean' },
    } });
    if (values.help)
        console.log(USAGE);
    else
    {
        if (positionals.length !== 1 || !values.shots || !values.check)
            throw new TypeError(USAGE);
        const shots = values.shots.map((s) =>
        {
            const [, label = 'built', dir] = /^(?:([\w-]+)=)?(.*)$/s.exec(s);
            return { label, dir };
        });
        const { errors, text } = await checkFlow(positionals[0], { shots, draft: values.draft });
        console.log(text);
        process.exitCode = errors.length ? 1 : 0;
    }
}
catch (e)
{
    console.error(`shotbox-flows: ${e.message}`);
    process.exitCode = 2;
}
