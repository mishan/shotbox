/*
 * Copyright (C) 2026 Misha Nasledov <misha@nasledov.com>
 *
 * SPDX-License-Identifier: MIT
 */

/* The demo's shop, in three versions: `before`, `after` a small change that breaks things, and `fixed`. */
import { createServer } from 'node:http';

const mugs = [['Moss', '#7d9a6b'], ['Clay', '#c4744f'], ['Night', '#4b5a8a'], ['Oat', '#d3bb8d']];
const mug = (color) => `<svg viewBox="0 0 120 90" aria-hidden="true"><path d="M82 32h10a14 14 0 0 1 0 28H82" fill="none" stroke="${color}" stroke-width="7"/><rect x="32" y="20" width="52" height="54" rx="8" fill="${color}"/></svg>`;

const css = {
    before: `.mug svg { height: 90px } .left { color: light-dark(#5c5c5c, #b9b9b9) }`,
    after: `.mug svg { height: 130px } .left { color: light-dark(#5c5c5c, #55585e) }
        .mug button { font-size: 21px; white-space: nowrap; overflow: hidden }`,
};
css.fixed = `.mug svg { height: 130px } .left { color: light-dark(#5c5c5c, #b9b9b9) }`;

const news = {
    before: '',
    after: `<div id="news" role="status">New: larger photos!</div>`,
};
news.fixed = news.after.replace('id="news"', 'id="news" class="top"');

const page = (version, title, main) => `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} - Mug shop</title><link rel="icon" href="data:,">
<style>
:root { color-scheme: light dark; font: 17px/1.4 system-ui, sans-serif }
body { margin: 0; background: light-dark(#faf8f5, #17191d); color: light-dark(#222, #eee) }
header { padding: 14px 18px; font-weight: bold; font-size: 20px; background: light-dark(#efe9df, #22252b) }
main { padding: 16px 18px 110px; max-width: 900px; margin: auto }
h1 { font-size: 24px; margin: 4px 0 14px }
.mugs { display: grid; gap: 14px; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)) }
.mug { background: light-dark(#fff, #22252b); border-radius: 12px; padding: 12px; min-width: 0 }
.mug svg { display: block; width: 100% } .mug p { margin: 4px 0 }
button { display: block; box-sizing: border-box; width: 100%; min-height: 48px; padding: 10px; border: 0; border-radius: 10px; font: bold 17px system-ui, sans-serif; text-align: center; background: #5b3fd1; color: #fff }
.order { max-width: 420px } .order svg { height: 150px; width: 100% }
@media (max-width: 600px) { .bar { position: fixed; left: 18px; right: 18px; bottom: 18px } }
#news { position: fixed; z-index: 1; left: 12px; right: 12px; bottom: 12px; padding: 22px 18px; border-radius: 12px; background: #f5b83d; color: #1c1c1c; font-weight: bold; transform: translateY(150%); transition: transform .25s }
#news.up { transform: none }
#news.top { position: static; transform: none; border-radius: 0; padding: 10px 18px }
@media (min-width: 601px) { #news:not(.top) { left: auto; width: 260px } }
${css[version]}
</style><header>Mug shop</header>${news[version]}<main>${main}</main>
<script>if (window.news) setTimeout(() => news.classList.add('up'), 400)</script></html>`;

const pages = {
    '/': (v) => page(v, 'Mugs', `<h1>Mugs</h1><div class="mugs">${mugs.map(([name, color], i) => `<div class="mug">${mug(color)}<p><b>${name}</b></p><p class="left">Only ${i + 2} left</p><button onclick="location = '/order'">Add to basket</button></div>`).join('')}</div>`),
    '/order': (v) => page(v, 'Your order', `<div class="order"><h1>Your order</h1>${mug(mugs[0][1])}<p><b>Moss mug</b>, $18</p><p id="said" role="status"></p><div class="bar"><button id="buy">Buy now</button></div></div>
<script>buy.onclick = async () => { await fetch('/buy', { method: 'POST' }); said.textContent = 'Thank you! It is on its way.' }</script>`),
};

/** Serves a version on 127.0.0.1: { url, close }. */
export async function shop (version, port = 0)
{
    if (!css[version])
        throw new Error(`no version ${version}`);
    const made = new Map(Object.entries(pages).map(([at, make]) => [at, make(version)]));
    const server = createServer((req, res) =>
    {
        const html = made.get(req.url);
        res.writeHead(html || req.url === '/buy' ? 200 : 404, { 'content-type': 'text/html' });
        res.end(html ?? 'ok');
    });
    await new Promise((resolve, reject) => server.on('error', reject).listen(port, '127.0.0.1', resolve));
    return { url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } };
}
