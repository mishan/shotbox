/*
 * Copyright (C) 2026 Misha Nasledov <misha@nasledov.com>
 *
 * SPDX-License-Identifier: MIT
 */

/* film.mjs GOT OUT-DIR [SCENE...]: demo.mp4 and demo.gif from what record.sh gathered in GOT. Every
   result on the screen is read from there. */
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { chromium } from 'playwright';
import { frames, serve, steady } from '../../node/index.mjs';
import { shop } from './shop.mjs';

const run = promisify(execFile), here = import.meta.dirname, FPS = 20;
const [got, out, ...only] = process.argv.slice(2);
const json = async (file) => JSON.parse(await fs.readFile(path.join(got, file), 'utf8'));
const results = await json('results.json');
const walks = await Promise.all(['chrome', 'firefox', 'phone'].map(async (name) => ({ name, ...await json(`walk-${name}/results.json`).then((w) => ({ steps: w.steps, ...w.targets[0] })) })));
const replay = await json('replay-phone/results.json');
const check = (await fs.readFile(path.join(got, 'check.txt'), 'utf8')).split('\n');

const must = (thing, what) => { if (!thing) throw new Error(`film: ${what}: record it again`); return thing; };
const cut = must(results.sweep.faults.find((f) => f.kind === 'cut'), 'sweep found nothing cut off');
const faint = must(results.sweep.faults.find((f) => f.kind === 'contrast'), 'sweep found nothing faint');
const covered = must(results.taps.taps.find((t) => t.outcome === 'covered'), 'the tap was not covered');
const fixed = must(replay.findings[0].on.find((o) => o.answer === 'fixed'), 'replay did not find it fixed');
const noName = must(check.find((l) => l.startsWith('name ')), 'check found every button named');

await fs.cp(path.join(here, 'stage.html'), path.join(got, 'stage.html'));
await fs.cp(path.join(here, '../../docs/logo.png'), path.join(got, 'logo.png'));
const site = await serve(got), base = `http://127.0.0.1:${site.address().port}/`, before = await shop('before'), after = await shop('after');
const browser = await chromium.launch({ args: [...steady] });
const page = await (await browser.newContext({ viewport: { width: 960, height: 600 } })).newPage();
const dir = path.join(out, 'frames');
await fs.rm(dir, { recursive: true, force: true });
const film = await frames(page, { dir, fps: FPS });
await page.goto(`${base}stage.html`);

const put = (id, html) => page.evaluate(([i, h]) => { document.getElementById(i).innerHTML = h; }, [id, html]);
const add = (selector, name) => page.evaluate(([s, n]) => document.querySelectorAll(s).forEach((e) => e.classList.add(n)), [selector, name]);
const say = (code, words) => put('caption', `${code ? `<code>${code}</code>` : ''}<span>${words}</span>`);
const show = (id) => page.evaluate((i) => document.querySelectorAll('section').forEach((s) => s.classList.toggle('on', s.id === i)), id);
const framed = (url, w, h, scale, at, kind = '', more = '') => `<div class="frame ${kind}" style="left:${at[0]}px;top:${at[1]}px;width:${w * scale + (kind ? 14 : 0)}px;height:${h * scale + (kind ? 14 : 0)}px">${[url].flat().map((u, i) => `<iframe src="${u}" class="v${i}" style="width:${w}px;height:${h}px;transform:scale(${scale});${i ? 'opacity:0' : ''}"></iframe>`).join('')}${more}</div>`;

const scenes = {
    async change ()
    {
        const both = [`${before.url}/`, `${after.url}/`];
        await put('change', framed(both, 390, 760, 0.6, [60, 22], 'phone') + framed(both, 960, 760, 0.6, [340, 28]));
        await film.run(600);
        film.start();
        await say('', 'A shop ships a small change: larger photos');
        await show('change');
        await film.hold(1300);
        await page.evaluate(() => document.querySelectorAll('#change .v1').forEach((e) => { e.style.opacity = 1; }));
        await film.hold(2000);
    },
    async look ()
    {
        const card = (f, words, top) => `<div class="card" style="left:40px;right:40px;top:${top}px"><img src="sweep/crops/${path.basename(f.crop)}" style="width:330px" alt=""><div><div class="bad">${words}</div><small>${f.where.includes('px') ? f.where : `${f.where} px`}</small></div></div>`;
        await put('look', `<div style="position:absolute;left:40px;top:28px"><b>${results.sweep.views} views</b> of 2 pages: 4 widths, light and dark</div>`
            + card(cut, 'Words cut off', 90) + card(faint, `Too faint: ${faint.detail.match(/[\d.]+:1/)?.[0] ?? ''}`, 300));
        await say('sweep()', 'every page, every width, both themes');
        await show('look');
        await film.hold(900);
        await add('#look .card:nth-of-type(2)', 'in');
        await film.hold(2100);
        await add('#look .card:nth-of-type(3)', 'in');
        await film.hold(3000);
    },
    async tap ()
    {
        await put('tap', framed(`${after.url}/order`, 390, 760, 0.64, [130, 6], 'phone')
            + '<div class="card" id="verdict" style="left:450px;top:190px;width:460px;display:block"></div><div id="finger" style="left:330px;top:640px"></div>');
        await say('taps()', 'what became of each tap');
        await show('tap');
        const finger = async (x, y, ms, from) =>
        {
            const n = Math.round(ms * FPS / 1000);
            for (let i = 1; i <= n; i++)
            {
                await page.evaluate(([a, b]) => Object.assign(document.getElementById('finger').style, { left: `${a}px`, top: `${b}px` }), [from[0] + (x - from[0]) * i / n, from[1] + (y - from[1]) * i / n]);
                await film.hold(1000 / FPS);
            }
        };
        await finger(262, 460, 850, [330, 640]);
        await add('#finger', 'down');
        await film.hold(500);
        await page.evaluate(() => document.getElementById('finger').classList.remove('down'));
        await put('verdict', `<div>Tap on ${covered.target.name}: <span class="bad">${covered.outcome}</span></div><div>${covered.why.replace('lay over', '<br>lay over')}</div>`);
        await add('#verdict', 'in');
        await film.hold(3600);
    },
    async compare ()
    {
        await put('compare', framed('before-after/index.html', 1000, 800, 0.9, [30, 14]));
        await film.run(200);
        const report = page.frames().find((f) => f.url().includes('before-after'));
        await report.evaluate(() =>
        {
            for (const value of ['whole', 'slide'])
                document.querySelector(`input[value=${value}]`).click();
            document.querySelector('select').selectedIndex = 1;
            document.querySelector('select').dispatchEvent(new Event('change', { bubbles: true }));
            scrollTo(0, document.querySelector('h2').getBoundingClientRect().top + scrollY - 60);
        });
        await film.run(200);
        await say('beforeAfter()', 'what the change did to every screen');
        await show('compare');
        const n = 5.6 * FPS;
        for (let i = 0; i < n; i++)
        {
            await report.evaluate((v) => { const r = document.querySelector('input[type=range]'); r.value = v; r.dispatchEvent(new Event('input', { bubbles: true })); },
                50 + 45 * Math.cos(i / n * Math.PI * 3));
            await film.hold(1000 / FPS);
        }
    },
    async walk ()
    {
        const at = { chrome: [36, 320, 200], firefox: [386, 320, 200], phone: [736, 188, 400] };
        const called = { chrome: 'Chrome', firefox: 'Firefox', phone: 'Android' };
        await put('walk', walks.map(({ name }) => `<div class="device" id="on-${name}" style="left:${at[name][0]}px;width:${at[name][1]}px"><div class="frame ${name === 'phone' ? 'phone' : ''}" style="width:${at[name][1]}px;height:${at[name][2]}px"><img alt=""></div><b>${called[name]}</b><div class="how">&nbsp;</div></div>`).join('') + '<div id="step" style="position:absolute;left:36px;top:360px;font-size:40px;font-weight:bold"></div>');
        await say('shotbox walk', 'the same steps in each browser');
        for (const i of walks[0].results.keys())
        {
            await put('step', `${i + 1}. ${walks[0].steps[i]}`);
            for (const w of walks)
                await page.evaluate(([name, src, good, text]) =>
                {
                    const d = document.getElementById(`on-${name}`), how = d.querySelector('.how');
                    d.querySelector('img').src = src;
                    how.textContent = text;
                    how.className = `how ${good ? 'good' : 'bad'}`;
                    return d.querySelector('img').decode();
                }, [w.name, `walk-${w.name}/${w.results[i].picture}`, w.results[i].result === 'works', w.results[i].result]);
            await show('walk');
            await film.hold(i === 2 ? 3400 : 1500);
        }
    },
    async replay ()
    {
        const shot = (side, words, kind, left) => `<div class="card ${side}" style="left:${left}px;top:14px;width:400px;height:484px;gap:18px;padding:14px"><img src="replay-phone/${fixed[side].picture}" alt="" style="height:452px"><div><div class="${kind}">${words}</div><small>${fixed[side].showed} of ${fixed[side].tries} tries</small></div></div>`;
        await put('replay', shot('before', 'It was there', 'bad', 60) + shot('now', fixed.answer, 'good', 500));
        await say('shotbox replay', 'is it fixed? On the same phone');
        await show('replay');
        await add('#replay .before', 'in');
        await film.hold(1700);
        await add('#replay .now', 'in');
        await film.hold(3400);
    },
    async program ()
    {
        let [, x, y, w, h] = noName.match(/@(\d+),(\d+) (\d+)x(\d+)/).map(Number);
        /* GTK can be some px off about where things are; check measures by how much. */
        const off = check.join(' ').match(/found (\d+),(\d+) px from/) ?? [0, 0, 0];
        x += Number(off[1]);
        y += Number(off[2]);
        await put('program', `<div class="frame" style="left:110px;top:14px;width:224px;height:480px"><img src="pad.png" alt=""><div style="position:absolute;left:${x - 5}px;top:${y - 5}px;width:${w + 10}px;height:${h + 10}px;border:4px solid #d3261a;border-radius:8px"></div></div>`
            + `<div class="card" style="left:390px;top:170px;width:510px;display:block"><div class="bad">${noName.split(': ').at(-1)}</div><small>A screen reader says just "button"</small></div>`);
        await say('shotbox check', 'and programs with a window');
        await show('program');
        await film.hold(900);
        await add('#program .card', 'in');
        await film.hold(3400);
    },
    async end ()
    {
        await put('end', '<img src="logo.png" alt="" style="position:absolute;left:120px;top:150px;width:200px"><div style="position:absolute;left:380px;top:150px"><b style="font-size:56px">shotbox</b><br><code style="font:24px DejaVu Sans Mono;color:#8fe39a;line-height:1.9">pipx install shotbox<br>npm install shotbox</code></div>');
        await say('', 'Eyes, ears and hands on real programs and web pages');
        await show('end');
        await film.hold(3000);
    },
};

if (only.length)
    film.start();
for (const name of only.length ? only : Object.keys(scenes))
{
    const from = film.count;
    await scenes[name]();
    console.log(`${name}: frames ${from} to ${film.count}`);
}
await film.end();
await browser.close();
for (const s of [before, after])
    s.close();
site.closeAllConnections();
site.close();

const mp4 = path.join(out, 'demo.mp4');
await run('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', path.join(dir, '%05d.png'), '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4]);
await run('ffmpeg', ['-v', 'error', '-y', '-i', mp4, '-lavfi', 'fps=10,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', path.join(out, 'demo.gif')]);
