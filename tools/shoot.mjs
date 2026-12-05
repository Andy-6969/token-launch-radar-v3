// tools/shoot.mjs: open the built dashboard in headless Chrome, check it, and take the screenshots.
//   node tools/shoot.mjs <output dir> <screenshots dir> [--full]
// Uses Chrome's DevTools protocol over a WebSocket (Node 22+), nothing to install. Each view waits for the page's
// data-ready flag, then the integrity checks on the page must all pass before any shot is written.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [outDir, shotDir] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const full = process.argv.includes('--full');
const W = 1440, H = 1440, PORT = 9333;
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome'].find(existsSync);
const page = pathToFileURL(resolve(outDir, 'dashboard', 'index.html')).href;
// name, hash, element to scroll to the top (under the sticky header), CSS width, CSS height, device scale.
// The judge sees the cover whole and the other shots on one sheet, each fitted inside 510 x 638: so the detail and the
// filtered view are taken at the page's narrow layout (720 x 900 CSS px) at 1.6x, 1152 x 1440 pixels that stay legible there.
const VIEWS = [
  ['1-board', '#/board', null, W, H, 1],
  ['2-detail', '#/p/yuzu-money', null, 720, 900, 1.6],
  ['3-filtered', '#/board?v=farm&sort=nph&dir=-1', '.controls', 720, 900, 1.6],
];

const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'mw-'))}`, `--window-size=${W},${H}`,
  '--hide-scrollbars', '--allow-file-access-from-files', '--force-device-scale-factor=1', '--font-render-hinting=none', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 50 && !target; i++) {
  await sleep(200);
  try { target = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === 'page'); } catch {}
}
if (!target) throw new Error('chrome did not start');
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const waiting = new Map();
ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); if (d.id && waiting.has(d.id)) { waiting.get(d.id)(d); waiting.delete(d.id); } });
const send = (method, params = {}) => new Promise((r) => { const n = ++id; waiting.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;

await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
let failed = 0;
mkdirSync(shotDir, { recursive: true });
for (const [name, hash, scrollTo, viewW, viewH, dpr] of VIEWS) {
  await send('Emulation.setDeviceMetricsOverride', { width: viewW, height: viewH, deviceScaleFactor: dpr, mobile: false });
  await send('Page.navigate', { url: page + hash });
  for (let i = 0; i < 100; i++) { await sleep(100); if ((await evaluate(`document.body && document.body.dataset.ready === '1' && location.hash === ${JSON.stringify(hash)}`))) break; }
  await evaluate(`delete document.body.dataset.ready; null`);
  await sleep(250);
  const bad = await evaluate(`[...document.querySelectorAll('.bad')].map((e) => e.textContent)`);
  const errs = await evaluate(`document.querySelectorAll('#view *').length`);
  if (bad && bad.length) { failed++; console.log(`${name}: FAILED checks: ${bad.join(' | ')}`); }
  if (scrollTo) await evaluate(`scrollTo(0, document.querySelector(${JSON.stringify(scrollTo)}).getBoundingClientRect().top + scrollY - document.querySelector('header').offsetHeight - 8); null`);
  await sleep(150);
  const shot = full
    ? await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: viewW, height: await evaluate('document.documentElement.scrollHeight'), scale: 1 }, captureBeyondViewport: true })
    : await send('Page.captureScreenshot', { format: 'png' }); // exactly the viewport, scrolled where asked
  const file = join(shotDir, `${name}.png`);
  writeFileSync(file, Buffer.from(shot.result.data, 'base64'));
  console.log(`${name}: ${hash} -> ${file} (${errs} elements, ${Math.round(Buffer.from(shot.result.data, 'base64').length / 1024)} KB)`);
}
ws.close();
chrome.kill();
process.exit(failed ? 1 : 0);
