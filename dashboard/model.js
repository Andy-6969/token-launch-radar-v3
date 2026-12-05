/* model.js, radar-v3: main.ts runs this file (node:vm) to write board.json; the page runs it again to refit in the
   browser and compare row by row. Every coefficient is fitted on the snapshot; no protocol is named in the code. */
(function (root) {
  'use strict';
  const YEAR = 365.25 * 864e5;
  const VENUES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
  const VALUE_TERMS = ['size', 'category', 'age', 'growth', 'chains', 'control'];
  const ODDS_TERMS = ['age', 'size', 'growth', 'category', 'chains', 'control'];
  const LAM = { value: 32, odds: 8 }; // ridge on category effects, in pseudo-observations, picked by leave-one-out
  const REFITS = 200;
  const OFFLIST = 0.5; // assumed, not fitted: DefiLlama files these under a parent the snapshot does not name

  // ---------- small numerics ----------
  const sum = (a) => a.reduce((s, v) => s + v, 0);
  const med = (a) => quant(a, 0.5);
  function quant(a, q) { const s = a.slice().sort((x, y) => x - y); const i = (s.length - 1) * q, lo = Math.floor(i); return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo); }
  const sig = (z) => 1 / (1 + Math.exp(-z));
  const dot = (b, x) => { let s = 0; for (let i = 0; i < b.length; i++) s += b[i] * x[i]; return s; };
  function rng(seed) { // mulberry32: the seeded draw behind every refit, identical in node and the browser
    return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function solve(A, v) { // Cholesky; the ridge keeps A positive definite
    const n = v.length, L = A.map((r) => r.slice()), z = [], x = [];
    for (let j = 0; j < n; j++) {
      let d = L[j][j]; for (let k = 0; k < j; k++) d -= L[j][k] * L[j][k];
      d = Math.sqrt(Math.max(d, 1e-12)); L[j][j] = d;
      for (let i = j + 1; i < n; i++) { let s = L[i][j]; for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k]; L[i][j] = s / d; }
    }
    for (let i = 0; i < n; i++) { let s = v[i]; for (let k = 0; k < i; k++) s -= L[i][k] * z[k]; z[i] = s / L[i][i]; }
    for (let i = n - 1; i >= 0; i--) { let s = z[i]; for (let k = i + 1; k < n; k++) s -= L[k][i] * x[k]; x[i] = s / L[i][i]; }
    return x;
  }
  function wls(X, y, w, pen) {
    const p = pen.length, A = pen.map((d, i) => { const r = new Array(p).fill(0); r[i] = d; return r; }), v = new Array(p).fill(0);
    for (let i = 0; i < X.length; i++) {
      const x = X[i], wi = w[i];
      for (let a = 0; a < p; a++) { const wa = wi * x[a]; if (wa === 0) continue; v[a] += wa * y[i]; for (let b = 0; b <= a; b++) A[a][b] += wa * x[b]; }
    }
    for (let a = 0; a < p; a++) for (let b = 0; b < a; b++) A[b][a] = A[a][b];
    return solve(A, v);
  }
  function huber(X, y, pen) { // robust line: a few bad caps cannot drag the curve
    let w = y.map(() => 1), b = wls(X, y, w, pen);
    for (let it = 0; it < 10; it++) {
      const r = y.map((v, i) => v - dot(b, X[i])), c = 1.345 * 1.4826 * Math.max(med(r.map(Math.abs)), 1e-6);
      w = r.map((v) => (Math.abs(v) <= c ? 1 : c / Math.abs(v)));
      b = wls(X, y, w, pen);
    }
    return b;
  }
  function logit(X, y, pen) { // ridge logistic regression by IRLS
    let b = pen.map(() => 0);
    for (let it = 0; it < 12; it++) {
      const eta = X.map((x) => dot(b, x)), p = eta.map(sig), w = p.map((q) => Math.max(q * (1 - q), 1e-6));
      b = wls(X, eta.map((e, i) => e + (y[i] - p[i]) / w[i]), w, pen);
    }
    return b;
  }

  // ---------- the snapshot, sorted into lanes ----------
  function asideWhy(p) { // the house list's own rules for a no-token protocol it never ranks
    const c = p.category;
    if (c === 'Bridge' || c === 'Canonical Bridge') return 'bridge';
    if (c === 'Liquid Staking' || c === 'Liquid Restaking' || c === 'Restaked BTC') return 'staking';
    if (c === 'CEX' || VENUES.some((v) => p.name.startsWith(v))) return 'exchange';
    if (/\s(v\d+(\.\d+)*|\d+\.\d+)$/i.test(p.name) || /\b(wrapped|staked|staking)\b/i.test(p.name)) return 'versioned';
    return null;
  }
  function laneOf(p, watch, floor) {
    if (p.gecko_id || p.symbol) return p.mcap_usd > 0 ? 'priced' : 'recorded';
    if (watch.has(p.slug)) return 'watch';
    const why = asideWhy(p);
    if (why) return 'aside-' + why;
    return p.tvl_usd >= floor ? 'offlist' : 'early';
  }
  function unitOf(members, asOf) { // one protocol, or every protocol sharing one token
    const tvl = sum(members.map((m) => m.tvl_usd)), top = members.reduce((a, m) => (m.tvl_usd > a.tvl_usd ? m : a));
    const dated = members.filter((m) => m.listed_at).map((m) => Date.parse(m.listed_at));
    const gm = members.filter((m) => m.change_7d != null);
    const g = gm.length ? sum(gm.map((m) => m.tvl_usd * m.change_7d)) / sum(gm.map((m) => m.tvl_usd)) / 100 : 0;
    const chains = new Set(members.flatMap((m) => m.chains || [])).size || 1;
    return { name: top.name, slug: top.slug, cat: top.category || 'Other', tvl, lnT: Math.log(tvl / 1e8), listed: dated.length ? Math.min(...dated) : null,
      age: dated.length ? (asOf - Math.min(...dated)) / YEAR : null, g: Math.max(-0.5, Math.min(0.5, g)), chains, size: members.length };
  }

  // ---------- design rows ----------
  function catsOf(U) { const n = {}; for (const u of U) n[u.cat] = (n[u.cat] || 0) + 1; return Object.keys(n).filter((c) => n[c] >= 3).sort(); }
  function xOf(u, use, cats, ref) {
    const x = [1];
    for (const t of use) {
      if (t === 'size') x.push(u.lnT);
      else if (t === 'age') x.push(u.age - ref);
      else if (t === 'growth') x.push(u.g);
      else if (t === 'chains') x.push(Math.log(u.chains));
      else if (t === 'control') x.push(u.ctl);
      else for (const c of cats) x.push(u.cat === c ? 1 : 0);
    }
    return x;
  }
  const penOf = (kind, use, cats) => [0].concat(...use.map((t) => (t === 'category' ? cats.map(() => LAM[kind]) : [1e-4])));
  function fit(kind, U, use, ref) {
    const cats = use.includes('category') ? catsOf(U) : [];
    const X = U.map((u) => xOf(u, use, cats, ref)), pen = penOf(kind, use, cats);
    const b = kind === 'value' ? huber(X, U.map((u) => u.y), pen) : logit(X, U.map((u) => u.tok), pen);
    const cont = [0], cat0 = []; let i = 1;
    for (const t of use) { if (t === 'category') { cat0.push(i); i += cats.length; } else cont.push(i++); }
    return { use, cats, b, ref, cont, cat0: cat0.length ? cat0[0] : -1, at: (u) => dot(b, xOf(u, use, cats, ref)) };
  }

  // ---------- held-out tests ----------
  function split(U) { // walk-forward: units listed earlier price the ones listed later (the newest third)
    const d = U.filter((u) => u.listed != null).sort((a, b) => a.listed - b.listed || (a.slug < b.slug ? -1 : 1));
    const cut = d[Math.floor(d.length * 2 / 3)].listed;
    return { train: U.filter((u) => u.listed == null || u.listed < cut), test: U.filter((u) => u.listed != null && u.listed >= cut), cut };
  }
  function looValue(U, use, ref) { return U.map((u, i) => u.y - fit('value', U.filter((_, j) => j !== i), use, ref).at(u)); }
  function wfValue(U, use, ref) { const s = split(U), f = fit('value', s.train, use, ref); return s.test.map((u) => u.y - f.at(u)); }
  const miss = (r) => Math.exp(med(r.map(Math.abs)));
  function brier(U, pred) { let b = 0, hit = 0; U.forEach((u, i) => { b += (pred[i] - u.tok) ** 2; hit += (pred[i] >= 0.5) === (u.tok === 1) ? 1 : 0; }); return { brier: b / U.length, right: hit / U.length }; }
  function foldOdds(U, use, ref) { // ten-fold
    const pred = new Array(U.length);
    for (let k = 0; k < 10; k++) { const f = fit('odds', U.filter((_, i) => i % 10 !== k), use, ref); U.forEach((u, i) => { if (i % 10 === k) pred[i] = sig(f.at(u)); }); }
    return brier(U, pred);
  }
  function wfOdds(U, use, ref) { const s = split(U), f = fit('odds', s.train, use, ref); return brier(s.test, s.test.map((u) => sig(f.at(u)))); }
  function select(kind, U, terms, ref) { // a term stays only if it lowers the held-out error in both tests
    const score = kind === 'value'
      ? (use) => { const a = looValue(U, use, ref), b = wfValue(U, use, ref); return { a: miss(a), b: miss(b), loo: a }; }
      : (use) => { const a = foldOdds(U, use, ref), b = wfOdds(U, use, ref); return { a: a.brier, b: b.brier, ra: a.right, rb: b.right }; };
    let use = [], best = score(use);
    const steps = [Object.assign({ term: 'base', kept: true }, best)];
    for (const t of terms) {
      const s = score(use.concat(t)), kept = t !== 'control' && s.a < best.a && s.b < best.b;
      steps.push(Object.assign({ term: t, kept }, s));
      if (kept) { use = use.concat(t); best = s; }
    }
    return { use, steps, best };
  }

  // ---------- the radar ----------
  function radar(snap) {
    const asOf = Date.parse(snap.as_of + 'T00:00:00Z'), watch = new Set(snap.watchlist), floor = snap.floor_usd;
    const lanes = {}, fam = new Map(), subjects = [];
    for (const p of snap.protocols) {
      const lane = laneOf(p, watch, floor);
      lanes[lane] = (lanes[lane] || 0) + 1;
      if (p.gecko_id || p.symbol) { const k = p.gecko_id || 'sym:' + p.symbol; if (!fam.has(k)) fam.set(k, []); fam.get(k).push(p); }
      else if (lane === 'watch' || lane === 'early' || lane === 'offlist') subjects.push(Object.assign(unitOf([p], asOf), { lane, p }));
    }
    const fams = [...fam.keys()].sort().map((k) => { const m = fam.get(k), u = unitOf(m, asOf), pr = m.find((x) => x.mcap_usd > 0);
      return Object.assign(u, { tok: 1, cap: pr ? pr.mcap_usd : null, sym: pr ? pr.symbol : m[0].symbol }); });
    const priced = fams.filter((u) => u.cap > 0);
    const ageRef = med(priced.filter((u) => u.age != null).map((u) => u.age));
    priced.forEach((u, i) => { if (u.age == null) u.age = ageRef; u.y = Math.log(u.cap / u.tvl); u.ctl = priced[(i * 7 + 3) % priced.length].g; });
    // odds peers: every token family and every pre-token protocol DefiLlama dates
    const units = fams.concat(subjects.map((s) => Object.assign({}, s, { tok: 0 }))).filter((u) => u.age != null).sort((a, b) => (a.slug < b.slug ? -1 : 1));
    units.forEach((u, i) => { u.ctl = units[(i * 7 + 3) % units.length].g; });
    const oddsRef = med(units.map((u) => u.age)), ageEnd = quant(units.map((u) => u.age), 0.9);
    const subjAge = med(subjects.filter((s) => s.age != null).map((s) => s.age));
    subjects.forEach((s, i) => { s.ageKnown = s.age != null; if (s.age == null) s.age = subjAge; s.ctl = subjects[(i * 7 + 3) % subjects.length].g; });

    const V = select('value', priced, VALUE_TERMS, ageRef), O = select('odds', units, ODDS_TERMS, oddsRef);
    const vf = fit('value', priced, V.use, ageRef), of = fit('odds', units, O.use, oddsRef);
    const r = V.best.loo, q = [0.1, 0.25, 0.75, 0.9].map((x) => quant(r, x));
    const oddsAt = (f, s, age) => { const F = sig(f.at(Object.assign({}, s, { age }))), E = sig(f.at(Object.assign({}, s, { age: Math.max(ageEnd, age) })));
      return O.use.includes('age') ? Math.min(0.99, Math.max(0.01, (E - F) / (1 - F))) : F; };
    const price = (f, g, s) => { const launch = Math.exp(f.at(s)) * s.tvl * (s.lane === 'offlist' ? OFFLIST : 1); const odds = oddsAt(g, s, s.age); return { launch, odds, implied: launch * odds }; };

    // calibration: is the printed range honest? (leave-one-out, and walk-forward with ranges cut from older tokens alone)
    const cover = (res, lo, hi) => res.filter((v) => v >= lo && v <= hi).length / res.length;
    const looIn = (a, b) => r.filter((v, i) => { const o = r.filter((_, j) => j !== i); return v >= quant(o, a) && v <= quant(o, b); }).length / r.length;
    const sp = split(priced), rt = looValue(sp.train, V.use, ageRef), rw = wfValue(priced, V.use, ageRef);
    const calib = { loo50: looIn(0.25, 0.75), loo80: looIn(0.1, 0.9), wf50: cover(rw, quant(rt, 0.25), quant(rt, 0.75)), wf80: cover(rw, quant(rt, 0.1), quant(rt, 0.9)),
      loo3: cover(r, -Math.log(3), Math.log(3)), wf3: cover(rw, -Math.log(3), Math.log(3)), nTest: rw.length, cut: new Date(sp.cut).toISOString().slice(0, 10) };

    // the board: every pre-token protocol, priced
    const rows = subjects.map((s) => {
      const pr = price(vf, of, s);
      const at = (d) => price(vf, of, Object.assign({}, s, d)).implied / pr.implied - 1;
      const near = priced.map((u) => ({ u, d: Math.abs(u.lnT - s.lnT) + (u.cat === s.cat ? 0 : 1.2) })).sort((a, b) => a.d - b.d || (a.u.slug < b.u.slug ? -1 : 1)).slice(0, 6)
        .map(({ u }) => ({ name: u.name, sym: u.sym, cat: u.cat, tvl: u.tvl, cap: u.cap, model: Math.exp(vf.at(u)) * u.tvl }));
      return { slug: s.slug, name: s.name, cat: s.cat, chains: s.p.chains || [], lane: s.lane, tvl: s.tvl, g7: s.p.change_7d, age: s.age, ageKnown: s.ageKnown, listed: s.p.listed_at,
        launch: pr.launch, odds: pr.odds, implied: pr.implied, band: q.map((x) => Math.exp(x) * pr.implied), launchBand: q.map((x) => Math.exp(x) * pr.launch),
        F: sig(of.at(s)), E: sig(of.at(Object.assign({}, s, { age: Math.max(ageEnd, s.age) }))), moves: { tvl: at({ tvl: s.tvl * 1.1, lnT: s.lnT + Math.log(1.1) }), age: at({ age: s.age + 0.5 }), growth: at({ g: Math.min(0.5, s.g + 0.1) }) }, near, s };
    });
    rows.sort((a, b) => b.implied - a.implied || (a.slug < b.slug ? -1 : 1));
    rows.forEach((w, i) => { w.rank = i + 1; w.value = Math.max(1, Math.round(w.implied)); });

    // bootstrap: refit both models on resampled peers; each row's rank range and each coefficient's spread
    const draw = rng(20261114), ranks = rows.map(() => []), coefV = [], coefO = [];
    for (let k = 0; k < REFITS; k++) {
      const bp = priced.map(() => priced[Math.floor(draw() * priced.length)]), bu = units.map(() => units[Math.floor(draw() * units.length)]);
      const f = fit('value', bp, V.use, ageRef), g = fit('odds', bu, O.use, oddsRef);
      coefV.push(f.cont.map((j) => f.b[j])); coefO.push(g.cont.map((j) => g.b[j]));
      const iv = rows.map((w) => price(f, g, w.s).implied), order = iv.map((v, i) => i).sort((a, b) => iv[b] - iv[a] || a - b);
      order.forEach((ri, pos) => ranks[ri].push(pos + 1));
    }
    rows.forEach((w, i) => { w.rlo = Math.round(quant(ranks[i], 0.1)); w.rhi = Math.round(quant(ranks[i], 0.9)); delete w.s; });
    const spread = (C) => C[0].map((_, j) => { const m = sum(C.map((c) => c[j])) / C.length; return Math.sqrt(sum(C.map((c) => (c[j] - m) ** 2)) / (C.length - 1)); });
    const named = (use) => ['base'].concat(use.filter((t) => t !== 'category'));
    const catFx = (f) => (f.cat0 < 0 ? [] : f.cats.map((c, i) => ({ cat: c, fx: Math.exp(f.b[f.cat0 + i]) })));
    const contOf = (f) => f.cont.map((j) => f.b[j]);

    return {
      asOf: snap.as_of, floor, n: snap.protocols.length, watch: snap.watchlist.length, lanes, rows,
      value: { use: V.use, steps: V.steps.map(({ loo, ...s }) => s), coef: contOf(vf), names: named(V.use), se: spread(coefV), cats: catFx(vf), q, n: priced.length, ref: ageRef, flatMiss: V.steps[0].a, flatWf: V.steps[0].b },
      odds: { use: O.use, steps: O.steps, coef: contOf(of), names: named(O.use), se: spread(coefO), cats: catFx(of), n: units.length, tok: units.filter((u) => u.tok).length, ref: oddsRef, ageEnd },
      calib, offlist: OFFLIST, refits: REFITS, lam: LAM, checksum: checksum(rows),
      peers: priced.map((u) => ({ tvl: u.tvl, cap: u.cap, fit: Math.exp(vf.at(u)) * u.tvl })),
      // share of peers that record a token, by years DefiLlama has listed them: the data, and the fitted odds
      ageBins: [0, 0.5, 1, 1.5, 2, 2.5, 3, 4].map((lo, i, a) => { const hi = a[i + 1] ?? 99, b = units.filter((u) => u.age >= lo && u.age < hi);
        return { lo, hi, n: b.length, tok: b.filter((u) => u.tok).length / Math.max(1, b.length), fit: sum(b.map((u) => sig(of.at(u)))) / Math.max(1, b.length) }; }),
      // the exit trigger every farm plan uses: a week worse than 95% of the snapshot's protocols had
      exitDrop: quant(snap.protocols.filter((p) => p.change_7d != null).map((p) => p.change_7d / 100), 0.05),
    };
  }

  // FNV-1a over "slug:rank:value|": main.ts stores it in board.json, the page recomputes it from its own refit
  function checksum(rows) {
    let h = 0x811c9dc5;
    for (const w of rows) for (const ch of `${w.slug}:${w.rank}:${w.value}|`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16).padStart(8, '0');
  }

  root.Mintwatch = { radar, checksum, laneOf, asideWhy, quant };
})(typeof window !== 'undefined' ? window : globalThis);
