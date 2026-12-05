// Mintwatch, a token launch radar for make.fun's token-radar-01 (Node 22, standard library only).
//
// Reads the sealed DefiLlama snapshot (/input/snapshot.json, or --input <file|dir>), runs the one model file the
// dashboard also runs (dashboard/model.js, here inside node:vm), prices every protocol that records no token,
// attaches a costed farm plan to each row (dashboard/plan.js), and writes:
//   /output/board.json   the ranked board the gate reads (rank 1 = highest implied value)
//   /output/data.js      the snapshot and this run's board, so the page can refit and compare row by row
//   /output/dashboard/   the page, copied as is;  /output/screenshots/  the three shots (board, detail, filtered)
//   /output/dossier.json written last with the kit's buildDossier, byte for byte what the scorer rebuilds
// Outside the grader: MAKEFUN_OUTPUT_DIR=out node main.ts --input <kit>/input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}
function fail(msg: string): never {
  process.stderr.write(`mintwatch: ${msg}\n`);
  process.exit(1);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) fail(`no snapshot at ${inputFile}: pass --input <snapshot.json|dir> or mount /input`);
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const snapshotText = readFileSync(inputFile, 'utf8');
const snapshot = JSON.parse(snapshotText);

// the same two files the browser loads, run in one context: whatever the page shows comes from this code
const ctx: Record<string, unknown> = {};
vm.createContext(ctx);
for (const file of ['model.js', 'plan.js']) vm.runInContext(readFileSync(join(here, 'dashboard', file), 'utf8'), ctx, { filename: file });
const { Mintwatch, Farm } = ctx as { Mintwatch: any; Farm: any };

const radar = Mintwatch.radar(snapshot);
const settings = Farm.DEFAULT;
const rows = radar.rows.map((w: any) => {
  const v = Farm.verdict(w, settings, radar.exitDrop);
  return {
    slug: w.slug,
    name: w.name,
    rank: w.rank,
    implied_value_usd: w.value,
    farm_steps: Farm.lines(w, settings, radar.exitDrop),
    tier: w.lane,
    category: w.cat,
    tvl_usd: w.tvl,
    change_7d: w.g7,
    no_token_years: Math.round(w.age * 100) / 100,
    launch_value_usd: Math.round(w.launch),
    launch_odds: Math.round(w.odds * 1000) / 1000,
    rank_range: [w.rlo, w.rhi],
    verdict: v.call,
    net_usd: Math.round(v.net * 100) / 100,
  };
});

// the gate's own rules, checked before anything is written
const watch = new Set<string>(snapshot.watchlist);
const known = new Set<string>(snapshot.protocols.map((p: any) => p.slug));
rows.forEach((r: any, i: number) => {
  if (r.rank !== i + 1) fail(`rank ${r.rank} at position ${i + 1}`);
  if (i > 0 && r.implied_value_usd > rows[i - 1].implied_value_usd) fail(`value rises at rank ${r.rank}`);
  if (!known.has(r.slug)) fail(`unknown slug ${r.slug}`);
  if (!Number.isInteger(r.implied_value_usd) || r.implied_value_usd < 1) fail(`bad value at ${r.slug}`);
  if (r.farm_steps.length < 3 || r.farm_steps.length > 12 || r.farm_steps.some((s: string) => s.trim().length < 20 || s.trim().length > 600)) fail(`farm steps of ${r.slug}`);
  watch.delete(r.slug);
});
if (watch.size) fail(`watchlist not covered: ${[...watch].join(', ')}`);
if (rows.length < 100 || rows.length > 4000) fail(`${rows.length} rows`);

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ model: 'radar-v3', as_of: radar.asOf, checksum: radar.checksum, rows })}\n`);
const board = radar.rows.map((w: any) => [w.slug, w.rank, w.value]);
writeFileSync(join(out, 'data.js'), `window.MW_DATA = {"board": ${JSON.stringify(board)}, "checksum": "${radar.checksum}", "snapshot": ${snapshotText.trim()}};\n`);

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const names: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.') || !statSync(join(from, name)).isFile()) continue;
    copyFileSync(join(from, name), join(to, name));
    names.push(name);
  }
  return names;
}
const pages = copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3 || shots.length > 4) fail(`screenshots/ holds ${shots.length} images: hand in 3 or 4`);

// each shot as the intake takes it: PNG or JPEG, at most 512 KiB, long side <= 1440 px and short side >= 800 px
function pixels(buf: Buffer): [number, number] | null {
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  for (let i = 2; buf[0] === 0xff && buf[1] === 0xd8 && i + 9 < buf.length; i += 2 + buf.readUInt16BE(i + 2)) {
    const m = buf[i + 1]!;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
  }
  return null;
}
for (const name of shots) {
  const buf = readFileSync(join(out, 'screenshots', name));
  const wh = pixels(buf);
  if (!wh) fail(`screenshots/${name} is not a PNG or JPEG`);
  if (buf.length > 524_288) fail(`screenshots/${name} is ${buf.length} bytes, over 512 KiB`);
  if (Math.max(...wh) > 1440 || Math.min(...wh) < 800) fail(`screenshots/${name} is ${wh[0]}x${wh[1]}: long side <= 1440, short side >= 800`);
}

const dossier = buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: { max: 4, max_bytes: 524_288 }, dashboard: { max_files: 400, max_bytes: 4_194_304 } });
writeFileSync(join(out, 'dossier.json'), dossier);
// the judge reads the page's source from this text: a cut there would hide the model, so say so loudly
const text: string = JSON.parse(new TextDecoder().decode(dossier)).text;
if (text.includes('[Cut at ')) process.stderr.write(`mintwatch: warning, the dossier text was cut at ${TEXT_MAX_BYTES} bytes\n`);
if (Buffer.byteLength(dossier) > 1_572_864) fail(`dossier.json is ${Buffer.byteLength(dossier)} bytes, over 1.5 MiB`);

const farmable = rows.filter((r: any) => r.verdict === 'farm').length;
process.stdout.write(
  `mintwatch: ${snapshot.protocols.length} protocols, ${rows.length} pre-token rows ranked (${snapshot.watchlist.length} watchlist), ${farmable} worth farming at the default plan\n` +
    `mintwatch: value terms [${radar.value.use.join(', ')}], odds terms [${radar.odds.use.join(', ')}], checksum ${radar.checksum}\n` +
    `mintwatch: wrote board.json, data.js, dashboard/ (${pages.length} files), screenshots/ (${shots.length}) and dossier.json (${Buffer.byteLength(dossier)} bytes, text ${Buffer.byteLength(text)} of ${TEXT_MAX_BYTES}) to ${out}\n`,
);
