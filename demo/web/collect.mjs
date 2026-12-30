/*
 * Copyright (C) 2026 Misha Nasledov <misha@nasledov.com>
 *
 * SPDX-License-Identifier: MIT
 */

/* collect.mjs OUT-DIR: what sweep, taps and beforeAfter say of the demo's shop, for the film to show. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { beforeAfter, shoot, sweep, taps } from '../../node/index.mjs';
import { shop } from './shop.mjs';

const out = path.resolve(process.argv[2]);
await fs.mkdir(out, { recursive: true });
const pages = [{ name: 'mugs', url: '/' }, { name: 'order', url: '/order' }];
const views = { widths: [320, 390, 768, 1280], themes: ['light', 'dark'] };
const browser = await chromium.launch();
const before = await shop('before'), after = await shop('after');
try
{
    const context = (site, more) => browser.newContext({ baseURL: site.url, ...more });
    const tap = async () =>
    {
        const page = await (await context(after, { viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true })).newPage();
        await page.goto('/order');
        return taps(page, {
            target: (n) => n > 1 ? null : '#buy', reach: 1000, press: 80,
            request: (req) => req.url().endsWith('/buy'), answered: () => ({ selector: '#said', text: 'Thank you' }),
        });
    };
    /* By itself: the finger's timing is what it measures. */
    const tapped = await tap();
    const [swept] = await Promise.all([
        context(after).then((c) => sweep(c, pages, { ...views, out: path.join(out, 'sweep') })),
        ...[['before', before], ['after', after]].map(async ([name, site]) =>
            shoot(await context(site), pages, { widths: [390, 1280], out: path.join(out, name) })),
    ]);
    const compared = await beforeAfter(browser, path.join(out, 'before'), path.join(out, 'after'), {
        out: path.join(out, 'before-after'), title: 'Mug shop: larger photos', versions: ['before', 'after'], date: 'December 29, 2026',
    });
    await fs.writeFile(path.join(out, 'results.json'), JSON.stringify({ sweep: swept, taps: tapped, compared }, null, 1));
    console.log([swept.text, tapped.text, compared.text].join('\n\n'));
}
finally
{
    await browser.close();
    before.close();
    after.close();
}
