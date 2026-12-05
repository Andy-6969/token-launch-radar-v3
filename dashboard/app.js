/* app.js: the Mintwatch page. It refits the model on the snapshot (model.js), checks that refit against the board
   main.ts wrote (data.js), then renders the board, a detail view for every protocol and the held-out evidence. */
(function () {
  'use strict';
  const D = window.MW_DATA, M = window.Mintwatch, F = window.Farm, $ = (s) => document.querySelector(s);
  const t0 = performance.now(), R = M.radar(D.snapshot), fitMs = performance.now() - t0, rows = R.rows;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const money = F.money, pct = (v, d = 0) => `${(v * 100).toFixed(d)}%`, x2 = (v) => `×${v.toFixed(2)}`;
  const yrs = (a) => (a < 1 ? `${Math.round(a * 365)} d` : `${a.toFixed(1)} yr`), sgn = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(1)}%`;
  const med = (a) => M.quant(a, 0.5), TERM = { base: 'flat', size: 'TVL size', category: 'category', age: 'no-token age', growth: '7-day growth', chains: 'chain count', control: 'placebo' };
  const LANE = { watch: 'Watchlist', early: 'Early', offlist: 'Off-list' };

  // ---------- integrity: the refit in this browser against main.ts's board.json ----------
  const same = rows.filter((w, i) => D.board[i] && D.board[i][0] === w.slug && D.board[i][1] === w.rank && D.board[i][2] === w.value).length;
  const ledger = Object.values(R.lanes).reduce((a, b) => a + b, 0), sum = M.checksum(rows);
  const watchIn = D.snapshot.watchlist.filter((s) => rows.some((w) => w.slug === s)).length;
  const ordered = rows.every((w, i) => w.rank === i + 1 && (i === 0 || w.value <= rows[i - 1].value));
  const CHECKS = [
    [same === D.board.length && same === rows.length, `page refit = board.json: ${same} of ${D.board.length} rows, same slug, rank and value`],
    [sum === D.checksum, `checksum ${sum} = main.ts`], [ordered, `ranks 1–${rows.length} in order, values never rise`],
    [watchIn === R.watch, `watchlist ${watchIn} of ${R.watch} ranked`], [ledger === R.n, `ledger ${ledger} of ${R.n} protocols, one lane each`],
    [!R.value.steps.concat(R.odds.steps).some((s) => s.term === 'control' && s.kept), 'placebo term rejected in both models'],
  ];

  // ---------- state: filters, plan inputs, sort ----------
  const S0 = { v: 'all', t: 'all', q: '', cat: '', chain: '', dep: 'plan', share: 0.07, wk: 12, sort: 'rank', dir: 1 };
  let S = Object.assign({}, S0);
  const plan = () => ({ deposit: S.dep, share: S.share, weeks: S.wk });
  const enrich = () => rows.map((w) => Object.assign({ v: F.verdict(w, plan(), R.exitDrop) }, w));
  const KEY = { rank: (w) => w.rank, name: (w) => w.name.toLowerCase(), tvl: (w) => w.tvl, g7: (w) => (w.g7 == null ? -1e9 : w.g7), age: (w) => w.age,
    odds: (w) => w.odds, launch: (w) => w.launch, implied: (w) => w.implied, net: (w) => w.v.net, nph: (w) => w.v.perHour };
  function shown(all) {
    const q = S.q.trim().toLowerCase();
    const r = all.filter((w) => (S.v === 'all' || w.v.call === S.v) && (S.t === 'all' || w.lane === S.t) && (!S.cat || w.cat === S.cat) &&
      (!S.chain || w.chains.includes(S.chain)) && (!q || `${w.name} ${w.cat} ${w.chains.join(' ')}`.toLowerCase().includes(q)));
    const k = KEY[S.sort];
    return r.sort((a, b) => { const x = k(a), y = k(b); return x < y ? -S.dir : x > y ? S.dir : a.rank - b.rank; });
  }
  const tally = (all, f) => all.reduce((c, w) => ((c[f(w)] = (c[f(w)] || 0) + 1), c), {});

  // ---------- pieces ----------
  function header(route) {
    $('#top').innerHTML = `<svg class="mark" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="14" fill="none" stroke="#7d93f0" stroke-width="2"/><circle cx="16" cy="16" r="7.5" fill="none" stroke="#7d93f0" stroke-width="1.5"/><path d="M16 16 L28.1 9 A14 14 0 0 1 30 16 Z" fill="#3fd0b6"/><circle cx="23" cy="11.5" r="2" fill="#fff"/></svg>
      <h1>Mintwatch<span>pre-token launch radar</span></h1><nav><a href="#/board" class="${route === 'board' ? 'on' : ''}">Board</a><a href="#/evidence" class="${route === 'evidence' ? 'on' : ''}">Evidence</a></nav>
      <div class="meta">DefiLlama snapshot <b>${R.asOf}</b> · ${R.n} protocols · ${rows.length} record no token<br>model <b>radar-v3</b>, refitted in this browser in ${(fitMs / 1000).toFixed(1)} s · checksum <b>${sum}</b></div>`;
  }
  const lastKept = (st) => st.filter((s) => s.kept).pop();
  function kpis(all) {
    const V = R.value, O = R.odds, C = R.calib, vb = V.steps[0], vk = lastKept(V.steps), ob = O.steps[0], ok = lastKept(O.steps), c = tally(all, (w) => w.v.call);
    const cards = [
      ['Is every watchlist protocol ranked?', `${watchIn}<small> / ${R.watch}</small>`, `+${rows.length - R.watch} more with no token: ${R.lanes.early} early below the $50M floor, ${R.lanes.offlist} off-list`],
      ['How far off is the value, held out?', `${x2(vk.b)}<small> vs ${x2(vb.b)} flat</small>`, `walk-forward miss on ${C.nTest} tokens listed since ${C.cut}; leave-one-out ${x2(vk.a)} vs ${x2(vb.a)}`],
      ['Do launch odds beat the base rate?', `${ok.b.toFixed(3)}<small> vs ${ob.b.toFixed(3)}</small>`, `walk-forward Brier, lower is better, ${pct(ok.rb)} called right; ten-fold ${ok.a.toFixed(3)} vs ${ob.a.toFixed(3)}`],
      ['Is the printed range honest?', `${pct(C.wf50)} · ${pct(C.wf80)}`, `of later-listed caps inside P25–P75 · P10–P90, stated 50% · 80%`],
      ['Which inputs earned a place?', `${V.use.length} of 6 · ${O.use.length} of 6`, `value: ${V.use.map((t) => TERM[t]).join(', ')} · odds: ${O.use.map((t) => TERM[t]).join(', ')}`],
      ['Worth farming at plan size?', `${c.farm || 0}<small> of ${all.length}</small>`, `net of fees beats a 4% T-bill and $25/h; ${c.marginal || 0} marginal, ${c.skip || 0} skip`],
    ];
    return `<section class="kpis">${cards.map(([q, a, why]) => `<div class="card kpi"><div class="q">${q}</div><div class="a">${a}</div><div class="why">${why}</div></div>`).join('')}</section>`;
  }
  const coef = (t) => R.value.coef[R.value.names.indexOf(t)];
  function formula() {
    const mv = (k) => sgn(med(rows.map((w) => w.moves[k])));
    return `<section class="formula"><div class="card"><h2>How every value is made <small>one formula for all ${rows.length} rows, fitted on this snapshot</small></h2>
      <div class="eq"><b>Implied value</b> = <em>launch value</em> × <em>launch odds</em></div>
      <p class="read"><em>Launch value</em> = TVL × ${Math.exp(coef('base')).toFixed(3)} × (TVL / $100M)<sup>${coef('size').toFixed(2)}</sup> × category, fitted on ${R.value.n} traded tokens. <em>Launch odds</em> = how often look-alike peers (${R.odds.n}, ${R.odds.tok} with a token) recorded one after running this long with none.</p></div>
      <div class="card"><h2>The brief's three figures <small>median effect on a row's implied value</small></h2><div class="three">
      <div><b>TVL +10% → ${mv('tvl')}</b>bigger pools price higher, less than in proportion, and launch more often</div>
      <div><b>No token 6 more months → ${mv('age')}</b>each year without one leaves fewer look-alike peers still to launch</div>
      <div><b>7-day growth +10 pts → ${mv('growth')}</b>fast growers look like peers that never recorded a token</div></div></div></section>`;
  }
  const LEDGER = [['watch', 'Ranked · watchlist', '#2a46c9'], ['early', 'Ranked · early, below the floor', '#0d7d77'], ['offlist', 'Ranked · off-list, parent recorded', '#7146b8'],
    ['priced', 'Token trades · priced peer', '#d08a1e'], ['recorded', 'Token recorded · no usable cap', '#cdb98d'], ['aside-bridge', 'Set aside · bridge', '#8d93a1'],
    ['aside-staking', 'Set aside · liquid staking', '#a9aebb'], ['aside-exchange', 'Set aside · exchange', '#c3c7d0'], ['aside-versioned', 'Set aside · versioned or wrapped', '#dadde3']];
  function ledgerCard() {
    return `<section class="card ledger"><h2>Protocol accounting <small>all ${R.n} protocols, one lane each: ${rows.length} ranked pre-token, ${R.lanes.priced + R.lanes.recorded} record a token, the rest set aside by the house list's rules</small></h2>
      <div class="bar">${LEDGER.map(([k, , c]) => `<span style="flex:${R.lanes[k] || 0};background:${c}" title="${k}"></span>`).join('')}</div>
      <div class="legend">${LEDGER.map(([k, l, c]) => `<span><i style="background:${c}"></i>${l} <b>${R.lanes[k] || 0}</b></span>`).join('')}</div>
      <div class="checks">${CHECKS.map(([ok, t]) => `<span class="${ok ? 'ok' : 'bad'}">${ok ? '✓' : '✗'} ${esc(t)}</span>`).join('')}</div></section>`;
  }
  const seg = (k, opts) => `<div class="seg">${opts.map(([v, l, n]) => `<button data-k="${k}" data-val="${v}" class="${S[k] === v ? 'on' : ''}">${l}${n != null ? `<b>${n}</b>` : ''}</button>`).join('')}</div>`;
  function controls() {
    const cats = [...new Set(rows.map((w) => w.cat))].sort(), chains = [...new Set(rows.flatMap((w) => w.chains))].sort();
    const opt = (v, l, cur) => `<option value="${esc(v)}"${String(cur) === String(v) ? ' selected' : ''}>${esc(l)}</option>`;
    return `<div class="controls"><span id="segs"></span>
      <select id="dep" aria-label="Deposit">${[['plan', 'Plan size: 0.02% of TVL'], [1000, '$1K each'], [3000, '$3K each'], [10000, '$10K each'], [30000, '$30K each'], [100000, '$100K each']].map(([v, l]) => opt(v, l, S.dep)).join('')}</select>
      <label class="sl">Drop share <input id="share" type="range" min="0.02" max="0.2" step="0.005" value="${S.share}"><b id="shareV">${pct(S.share, 1)}</b></label>
      <label class="sl">Horizon <input id="wk" type="range" min="4" max="26" step="1" value="${S.wk}"><b id="wkV">${S.wk} wk</b></label></div>
      <div class="controls"><input id="q" type="search" placeholder="Search name, chain, category" value="${esc(S.q)}">
      <select id="cat" aria-label="Category">${opt('', 'All categories', S.cat)}${cats.map((c) => opt(c, c, S.cat)).join('')}</select>
      <select id="chain" aria-label="Chain">${opt('', 'All chains', S.chain)}${chains.map((c) => opt(c, c, S.chain)).join('')}</select>
      <button class="btn" id="reset">Reset</button><button class="btn" id="csv">CSV</button><button class="btn" id="json">JSON</button><span class="status" id="note"></span></div>`;
  }
  const pos = (v) => Math.max(0, Math.min(100, ((Math.log10(Math.max(v, 1)) - 5) / 4) * 100)); // $100K..$1B, log
  const COLS = [['rank', '# · range', 'l'], ['name', 'Protocol', 'l'], ['tvl', 'TVL'], ['g7', '7D'], ['age', 'No token for'], ['odds', 'Launch odds'], ['launch', 'If it launches'], ['implied', 'Implied value · P25–P75'], ['net', 'Verdict · net of fees'], ['nph', 'Net / hour']];
  function tr(w) {
    const v = w.v, g = w.g7 == null ? '—' : Math.abs(w.g7) < 0.05 ? '0.0%' : `<span class="${w.g7 > 0 ? 'up' : 'dn'}">${w.g7 > 0 ? '+' : '−'}${Math.abs(w.g7).toFixed(1)}%</span>`;
    const more = w.chains.length > 1 ? ` +${w.chains.length - 1}` : '';
    return `<tr data-slug="${esc(w.slug)}"><td class="l"><span class="rk">${w.rank}</span><span class="rr">${w.rlo}–${w.rhi}</span></td>
      <td class="l"><span class="nm">${esc(w.name)}</span><span class="tag t-${w.lane}">${LANE[w.lane]}</span><span class="sub">${esc(w.cat)} · ${esc(w.chains[0] || '—')}${more}</span></td>
      <td>${money(w.tvl)}</td><td>${g}</td><td>${w.ageKnown ? yrs(w.age) : '<span class="sub">unlisted</span>'}</td>
      <td><span class="odds">${pct(w.odds)}<i><s style="width:${(w.odds * 100).toFixed(0)}%"></s></i></span></td><td>${money(w.launch)}</td>
      <td class="iv"><b>${money(w.implied)}</b> <span class="sub" style="display:inline">${money(w.band[1])}–${money(w.band[2])}</span><span class="rng"><s style="left:${pos(w.band[1])}%;right:${100 - pos(w.band[2])}%"></s><u style="left:${pos(w.implied)}%"></u></span></td>
      <td><span class="chip v-${v.call}">${v.call.toUpperCase()} ${v.net >= 0 ? '' : '−'}${money(Math.abs(v.net))}</span><span class="net">${money(v.drop)} drop − ${money(v.fees)} fees · T-bill ${money(v.carry)}</span></td>
      <td class="${v.perHour >= 0 ? '' : 'dn'}"><b>${v.perHour >= 0 ? '' : '−'}${money(Math.abs(v.perHour))}</b></td></tr>`;
  }
  let last = [];
  function table() {
    const all = enrich(), r = shown(all), c = tally(all, (w) => w.v.call), t = tally(all, (w) => w.lane);
    last = r;
    $('#segs').innerHTML = seg('v', [['all', 'All', all.length], ['farm', 'Farm', c.farm || 0], ['marginal', 'Marginal', c.marginal || 0], ['skip', 'Skip', c.skip || 0]]) + ' ' +
      seg('t', [['all', 'All tiers'], ['watch', 'Watchlist', t.watch], ['early', 'Early', t.early], ['offlist', 'Off-list', t.offlist]]);
    const book = r.reduce((a, w) => ({ dep: a.dep + w.v.deposit, fees: a.fees + w.v.fees, net: a.net + w.v.net, h: a.h + w.v.hours }), { dep: 0, fees: 0, net: 0, h: 0 });
    const sorted = S.sort === 'rank' ? 'sorted by rank' : `sorted by ${COLS.find((x) => x[0] === S.sort)[1].toLowerCase()}, ${S.dir < 0 ? 'high to low' : 'low to high'}`;
    $('#note').innerHTML = `${S.v !== 'all' ? `Filtered to <b>${S.v.toUpperCase()}</b> verdicts · ` : ''}${sorted}`;
    $('#stat').innerHTML = `<b>${r.length}</b> of ${all.length} rows · ${money(r.reduce((a, w) => a + w.tvl, 0))} TVL · ${money(r.reduce((a, w) => a + w.implied, 0))} implied · plan book: ${money(book.dep)} deposited, ${money(book.fees)} fees, <b>${book.net < 0 ? '−' : ''}${money(Math.abs(book.net))} net</b> for ${book.h.toFixed(0)} h · drop share ${pct(S.share, 1)}, ${S.wk} weeks`;
    $('#rows').innerHTML = `<table><thead><tr>${COLS.map(([k, l, a]) => `<th data-sort="${k}" class="${a || ''}"${S.sort === k ? ` aria-sort="${S.dir < 0 ? 'descending' : 'ascending'}"` : ''}>${l}${S.sort === k ? (S.dir < 0 ? ' ↓' : ' ↑') : ''}</th>`).join('')}</tr></thead><tbody>${r.map(tr).join('')}</tbody></table>`;
  }
  function board() {
    $('#view').innerHTML = kpis(enrich()) + formula() + ledgerCard() + evidenceCards(false) + controls() + '<p class="status" id="stat"></p><div class="tbl" id="rows"></div>';
    table();
  }

  // ---------- detail ----------
  function detail(slug) {
    const w = enrich().find((x) => x.slug === slug);
    if (!w) return board();
    const v = w.v, base = Math.exp(coef('base')), size = Math.exp(coef('size') * Math.log(w.tvl / 1e8)), off = w.lane === 'offlist' ? R.offlist : 1;
    const cat = w.launch / (w.tvl * base * size * off), mb = D.board[w.rank - 1], V = R.value;
    const notUsed = V.steps.filter((s) => s.term !== 'base' && !s.kept).map((s) => `${TERM[s.term]} (${x2(s.a)}, ${x2(s.b)})`).join('; ');
    const wf = [
      ['TVL', `DefiLlama, ${R.asOf}`, money(w.tvl)],
      ['Base multiple', `fitted on ${V.n} traded tokens at $100M of TVL; a flat multiple alone misses ${x2(V.flatMiss)} leave-one-out, ${x2(V.flatWf)} walk-forward`, x2(base)],
      ['Size curve', `(${money(w.tvl)} / $100M)^${coef('size').toFixed(2)}: held-out miss falls to ${x2(V.steps[1].a)} and ${x2(V.steps[1].b)}`, x2(size)],
      ['Category · ' + esc(w.cat), V.use.includes('category') ? `shrunk by ${R.lam.value} pseudo-observations; kept on both tests` : 'tested, not kept', x2(cat)],
    ].concat(off < 1 ? [['Off-list share', 'DefiLlama files it under a parent; assumed, not fitted', x2(off)]] : []);
    const steps = v.steps.map((s) => `<li><span class="n">${s.n}</span><div><span class="tg">${s.tag}</span>${esc(s.text)}<span class="ct">COST ${s.cost ? '$' + s.cost.toFixed(2) : 'free'}</span><span class="ct">TIME ${s.min} min</span></div></li>`).join('');
    const grid = v.grid.shares.map((sh, i) => `<tr><td class="l">${pct(sh, 1)}</td>${v.grid.deps.map((d, j) => `<td class="${sh === S.share && d === v.deposit ? 'on' : ''} ${v.grid.net[i][j] < 0 ? 'dn' : ''}">${money(v.grid.net[i][j])}</td>`).join('')}</tr>`).join('');
    $('#view').innerHTML = `<p class="crumb"><a href="#/board">← Board</a> / ${esc(w.name)}</p><div class="detail"><div class="col">
      <div class="card who"><span class="rkl">#${w.rank} of ${rows.length} by implied value · rank ${w.rlo}–${w.rhi} across ${R.refits} bootstrap refits</span><h3>${esc(w.name)}</h3>
        <span class="tag t-${w.lane}" style="margin:0">${LANE[w.lane]}</span><span class="chip v-${v.call}" style="margin-left:6px">${v.call.toUpperCase()}</span><span class="sub" style="display:inline;margin-left:8px">${esc(w.cat)} · ${w.chains.map(esc).join(', ')}</span>
        <div class="facts"><div><span>TVL</span><b>${money(w.tvl)}</b></div><div><span>7-day change</span><b class="${(w.g7 || 0) >= 0 ? 'up' : 'dn'}">${w.g7 == null ? '—' : sgn(w.g7 / 100)}</b></div><div><span>Listed since</span><b>${w.listed || 'not dated'}</b></div><div><span>No token for</span><b>${yrs(w.age)}</b></div></div></div>
      <div class="card wf"><h2>How the figure is made</h2>${wf.map(([a, b, c]) => `<div><b>${a}</b><span class="x">${c}</span><small>${b}</small></div>`).join('')}
        <div><b class="tot">= Value if a token launches</b><span class="x tot">${money(w.launch)}</span><small>P25–P75 ${money(w.launchBand[1])}–${money(w.launchBand[2])}, from leave-one-out misses</small></div>
        <div><b>Launch odds</b><span class="x">×${w.odds.toFixed(2)}</span><small>look-alike peers: ${pct(w.F)} record a token by its age (${yrs(w.age)}), ${pct(w.E)} by ${R.odds.ageEnd.toFixed(1)} yr, so (${pct(w.E)} − ${pct(w.F)}) ÷ (100% − ${pct(w.F)}); Brier ${lastKept(R.odds.steps).b.toFixed(3)} vs ${R.odds.steps[0].b.toFixed(3)} base rate, walk-forward</small></div>
        <div><b class="tot">= Implied value</b><span class="x tot">${money(w.implied)}</span><small>P25–P75 ${money(w.band[1])}–${money(w.band[2])} · P10–P90 ${money(w.band[0])}–${money(w.band[3])}</small></div>
        <p class="read">Tested, not used in the value: ${notUsed || 'none'}.</p></div>
      <div class="card"><h2>Nearest priced peers <small>their tokens trade; the curve is fitted on them</small></h2><table class="mini"><thead><tr><th class="l">Token</th><th class="l">Category</th><th>TVL</th><th>Market cap</th><th>Cap / TVL</th><th>Model / cap</th></tr></thead><tbody>
        ${w.near.map((p) => `<tr><td class="l">${esc(p.name)} <span class="sub" style="display:inline">${esc(p.sym || '')}</span></td><td class="l">${esc(p.cat)}</td><td>${money(p.tvl)}</td><td>${money(p.cap)}</td><td>${x2(p.cap / p.tvl)}</td><td>${x2(p.model / p.cap)}</td></tr>`).join('')}</tbody></table></div>
      <div class="card"><h2>Where it sits on the size curve <small>gold: ${R.value.n} traded tokens at their cap · rings: pre-token rows if they launch</small></h2>${scatter(w)}</div></div>
      <div class="col"><div class="card"><h2>Implied value · a model estimate, not a forecast</h2><div class="big">${money(w.implied)} <small style="font-size:16px;color:var(--soft)">$${w.value.toLocaleString('en-US')}</small></div>
        <div class="facts"><div><span>If a token launches</span><b>${money(w.launch)}</b></div><div><span>Launch odds</span><b>${pct(w.odds)}</b></div><div><span>P25–P75</span><b>${money(w.band[1])}–${money(w.band[2])}</b></div><div><span>P10–P90</span><b>${money(w.band[0])}–${money(w.band[3])}</b></div></div>
        <p class="${mb && mb[0] === w.slug && mb[2] === w.value ? 'ok' : 'bad'}" style="display:inline-block;margin:8px 0 0">${mb && mb[2] === w.value ? '✓' : '✗'} Recomputed in this browser = board.json row #${w.rank} ($${(mb ? mb[2] : 0).toLocaleString('en-US')}). DefiLlama records no token for it, which is not proof it has none.</p></div>
      <div class="card"><h2>What moves this value <small>the brief's three figures, this row</small></h2><div class="three"><div><b>TVL +10% → ${sgn(w.moves.tvl)}</b>size curve and odds</div><div><b>6 more months, no token → ${sgn(w.moves.age)}</b>launch odds fall with age</div><div><b>7-day growth +10 pts → ${sgn(w.moves.growth)}</b>through the odds</div></div></div>
      <div class="card"><h2>Farm verdict <span class="chip v-${v.call}">${v.call.toUpperCase()}</span> <small>${money(v.deposit)} deposit · ${pct(S.share, 1)} drop share · ${S.wk} weeks</small></h2>
        <div class="say"><b>${v.call.toUpperCase()}:</b> ${money(v.deposit)} for ${S.wk} weeks buys a modelled drop of ${money(v.drop)} for ${money(v.fees)} of fees and ${v.hours.toFixed(1)} h of work, ${money(v.net)} net (${money(v.perHour)} an hour), against ${money(v.carry)} from the same money in a 4% T-bill.</div>
        <div class="tiles"><div><span>At risk</span><b>${money(v.deposit)}</b></div><div><span>Fees, all steps</span><b>${money(v.fees)}</b></div><div><span>Modelled drop</span><b>${money(v.drop)}</b></div><div><span>Net of fees</span><b class="${v.net >= 0 ? 'up' : 'dn'}">${money(v.net)}</b></div><div><span>Hands-on</span><b>${v.hours.toFixed(1)} h</b></div><div><span>Net per hour</span><b>${money(v.perHour)}</b></div></div>
        <div class="two"><div><h2>Net by drop share × deposit</h2><table class="mini grid"><thead><tr><th class="l">Share</th>${v.grid.deps.map((d) => `<th>${money(d)}</th>`).join('')}</tr></thead><tbody>${grid}</tbody></table></div>
        <div><h2>Benchmarks</h2><table class="mini"><tbody><tr><td class="l">Same money in a 4% T-bill</td><td>${money(v.carry)}</td></tr><tr><td class="l">Fees covered above a drop share of</td><td>${pct(v.breakShare, 2)}</td></tr><tr><td class="l">Fees covered while launch odds stay above</td><td>${pct(v.breakOdds, 1)}</td></tr><tr><td class="l">Exit if TVL prints below</td><td>${money(v.exitAt)}</td></tr><tr><td class="l">Gas on ${esc(v.chain)}, per transaction</td><td>$${v.steps[0].gas.toFixed(3)}</td></tr></tbody></table></div></div>
        <p class="read">Drop = implied value × drop share × deposit ÷ (TVL + deposit). FARM: net beats the T-bill and $25 an hour; MARGINAL: fees covered; SKIP: fees exceed the drop.</p></div>
      <div class="card"><h2>Farm plan · ${v.steps.length} steps <small>${money(v.fees)} and ${v.hours.toFixed(1)} h in all, on ${esc(v.chain)}</small></h2><ol class="steps">${steps}</ol></div></div></div>`;
    scrollTo(0, 0);
  }

  // ---------- evidence ----------
  function scatter(hi) { // traded tokens, the fitted curve, every pre-token row as a ring; `hi` is circled in the detail view
    const W = 430, H = 250, P = 34, lx = (v) => P + ((Math.log10(v) - 6.5) / 4) * (W - P - 8), ly = (v) => H - 22 - ((Math.log10(Math.max(v, 1e4)) - 4) / 7) * (H - 34);
    const line = [3e6, 1e7, 1e8, 1e9, 1e10].map((t) => `${lx(t).toFixed(1)},${ly(Math.exp(coef('base') + coef('size') * Math.log(t / 1e8)) * t).toFixed(1)}`).join(' ');
    const dots = R.peers.map((p) => `<circle cx="${lx(Math.max(p.tvl, 4e6)).toFixed(1)}" cy="${ly(p.cap).toFixed(1)}" r="2.6" fill="#d08a1e" fill-opacity=".75"/>`).join('');
    const pre = rows.map((w) => `<circle cx="${lx(Math.max(w.tvl, 4e6)).toFixed(1)}" cy="${ly(w.launch).toFixed(1)}" r="2" fill="none" stroke="#2a46c9"/>`).join('');
    const lab = (v) => '$' + ['100K', '1M', '10M', '100M', '1B', '10B', '100B'][Math.round(Math.log10(v)) - 5];
    const ax = [1e7, 1e8, 1e9, 1e10].map((t) => `<text x="${lx(t)}" y="${H - 6}" text-anchor="middle">TVL ${lab(t)}</text>`).join('') + [1e5, 1e7, 1e9, 1e11].map((c) => `<text x="2" y="${ly(c) + 4}">${lab(c)}</text>`).join('');
    const me = hi ? `<circle cx="${lx(Math.max(hi.tvl, 4e6))}" cy="${ly(hi.launch)}" r="7" fill="#b42330" stroke="#fff" stroke-width="2"/><text x="${lx(Math.max(hi.tvl, 4e6)) - 8}" y="${ly(hi.launch) - 14}" text-anchor="end" style="fill:#b42330;font-weight:700;paint-order:stroke;stroke:#fff;stroke-width:4px">${esc(hi.name)}</text>` : '';
    return `<svg viewBox="0 0 ${W} ${H}" width="100%">${ax}<polyline points="${line}" fill="none" stroke="#151821" stroke-width="2"/>${dots}${pre}${me}</svg>`;
  }
  function ageChart() {
    const B = R.ageBins, W = 430, H = 200, bw = (W - 40) / B.length, y = (v) => H - 24 - v * (H - 40);
    return `<svg viewBox="0 0 ${W} ${H}" width="100%">${B.map((b, i) => `<rect x="${32 + i * bw + 4}" y="${y(b.tok)}" width="${bw - 8}" height="${H - 24 - y(b.tok)}" fill="#cdd5f6"/><text x="${32 + i * bw + bw / 2}" y="${H - 8}" text-anchor="middle">${b.lo}${b.hi < 99 ? '–' + b.hi : '+'} y</text><text x="${32 + i * bw + bw / 2}" y="${y(b.tok) - 4}" text-anchor="middle">${pct(b.tok)}</text>`).join('')}
      <polyline points="${B.map((b, i) => `${32 + i * bw + bw / 2},${y(b.fit).toFixed(1)}`).join(' ')}" fill="none" stroke="#0d7d77" stroke-width="2.5"/>${[0, 0.5, 1].map((v) => `<text x="0" y="${y(v) + 4}">${pct(v)}</text>`).join('')}</svg>`;
  }
  // the held-out evidence, shown on the board and again, with charts, on the Evidence page
  const verdictOf = (s) => (s.term === 'base' ? '<span class="drop">baseline</span>' : s.term === 'control' ? '<span class="must">must not help</span>' : s.kept ? '<span class="kept">kept</span>' : '<span class="drop">not kept</span>');
  const terms = (X, head, cell) => `<table class="mini"><thead><tr><th class="l">Term, added in order</th><th>${head[0]}</th><th>${head[1]}</th><th></th></tr></thead><tbody>${X.steps.map((s) => `<tr><td class="l">${s.term === 'base' ? '' : '+ '}${TERM[s.term]}</td>${cell(s)}<td>${verdictOf(s)}</td></tr>`).join('')}</tbody></table>`;
  function evidenceCards(charts, extra = '') {
    const V = R.value, O = R.odds, C = R.calib, se = (X, i) => `${X.coef[i].toFixed(3)} ± ${X.se[i].toFixed(3)}`, cats = V.cats.slice().sort((a, b) => b.fx - a.fx);
    return `<section class="ev"><div class="card"><h2>Value if a token launches <small>typical miss, ${V.n} traded tokens</small></h2>${terms(V, ['Leave-one-out', 'Walk-forward'], (s) => `<td>${x2(s.a)}</td><td>${x2(s.b)}</td>`)}
        <p class="read">Miss = median factor between a held-out token's real cap and the model's; walk-forward prices the ${C.nTest} tokens listed since ${C.cut} from older ones only.</p>${charts ? scatter() + '<p class="read">Dots: traded tokens at their cap. Line: the fitted curve. Rings: each pre-token row if it launches.</p>' : ''}</div>
      <div class="card"><h2>Launch odds <small>Brier score (share called right), ${O.n} dated peers, ${O.tok} with a token</small></h2>${terms(O, ['Ten-fold', 'Walk-forward'], (s) => `<td>${s.a.toFixed(3)} (${pct(s.ra)})</td><td>${s.b.toFixed(3)} (${pct(s.rb)})</td>`)}
        ${charts ? ageChart() + '<p class="read">Bars: share of peers listed that long that record a token. Line: the fitted odds for the same peers.</p>' : '<p class="read">A term is kept only if it lowers the error in both tests; the placebo must never help.</p>'}</div>
      <div class="card"><h2>Is the printed range honest?</h2><table class="mini"><thead><tr><th class="l">Share of real caps</th><th>Leave-one-out</th><th>Walk-forward</th></tr></thead><tbody>
        <tr><td class="l">within ×3 of the model</td><td>${pct(C.loo3)}</td><td>${pct(C.wf3)}</td></tr><tr><td class="l">inside P25–P75, stated 50%</td><td>${pct(C.loo50)}</td><td>${pct(C.wf50)}</td></tr><tr><td class="l">inside P10–P90, stated 80%</td><td>${pct(C.loo80)}</td><td>${pct(C.wf80)}</td></tr></tbody></table>
        <p class="read"><b>Fitted, ± s.e. over ${R.refits} bootstrap refits.</b> Value, log slope: ${V.names.slice(1).map((n) => `${TERM[n]} ${se(V, V.names.indexOf(n))}`).join('; ')}. Odds, logit: ${O.names.slice(1).map((n) => `${TERM[n]} ${se(O, O.names.indexOf(n))}`).join('; ')}.</p>
        ${charts ? `<p class="read">Category effects on value, shrunk: ${cats.slice(0, 3).map((c) => `${esc(c.cat)} ${x2(c.fx)}`).join(', ')} … ${cats.slice(-2).map((c) => `${esc(c.cat)} ${x2(c.fx)}`).join(', ')}.</p>` : ''}
        <p class="read"><b>Reading it.</b> Size and category price a token; age, growth and chain count do not price a cap better held-out, so the value leaves them out. Age, size, growth and category do tell which peers record a token, so they enter through the odds. Nothing here says when, or whether, any token launches.</p>${extra}</div></section>`;
  }
  function evidence() { // the same tables with their charts, plus how stable the top of the order is
    const top = rows.slice(0, 15).map((w) => `<tr><td class="l">${w.rank}. ${esc(w.name)}</td><td>${w.rlo}–${w.rhi}</td><td>${money(w.implied)}</td><td>${money(w.band[1])}–${money(w.band[2])}</td></tr>`).join('');
    $('#view').innerHTML = evidenceCards(true, `<h2 style="margin-top:10px">How stable is the order? <small>rank P10–P90 over ${R.refits} refits</small></h2><table class="mini"><thead><tr><th class="l">Protocol</th><th>Rank range</th><th>Implied</th><th>P25–P75</th></tr></thead><tbody>${top}</tbody></table>`);
  }

  // ---------- routing and events ----------
  function route() {
    const [path, qs] = location.hash.slice(1).split('?'), p = new URLSearchParams(qs || '');
    for (const [k, v] of p) if (k in S0) S[k] = typeof S0[k] === 'number' || (k === 'dep' && v !== 'plan') ? Number(v) : v;
    const name = (path || '/board').split('/')[1] || 'board';
    header(name === 'p' ? 'board' : name);
    if (name === 'p') detail(decodeURIComponent(path.split('/')[2] || ''));
    else if (name === 'evidence') evidence();
    else board();
    document.body.dataset.ready = '1';
  }
  function save(kind, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = `mintwatch-${R.asOf}.${kind}`; a.click(); }
  const view = $('#view');
  view.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-k]'), th = e.target.closest('th[data-sort]'), tr0 = e.target.closest('tr[data-slug]');
    if (b) { S[b.dataset.k] = b.dataset.val; table(); }
    else if (th && th.closest('#rows')) { const k = th.dataset.sort; S.dir = S.sort === k ? -S.dir : k === 'rank' || k === 'name' ? 1 : -1; S.sort = k; table(); }
    else if (tr0) location.hash = `#/p/${encodeURIComponent(tr0.dataset.slug)}`;
    else if (e.target.id === 'reset') { S = Object.assign({}, S0); board(); }
    else if (e.target.id === 'csv') save('csv', ['rank,slug,name,tier,category,tvl_usd,launch_odds,launch_value_usd,implied_value_usd,verdict,net_usd'].concat(last.map((w) => [w.rank, w.slug, `"${w.name}"`, w.lane, `"${w.cat}"`, Math.round(w.tvl), w.odds.toFixed(3), Math.round(w.launch), w.value, w.v.call, w.v.net.toFixed(2)].join(','))).join('\n'), 'text/csv');
    else if (e.target.id === 'json') save('json', JSON.stringify(last.map((w) => ({ rank: w.rank, slug: w.slug, implied_value_usd: w.value, verdict: w.v.call, farm_steps: w.v.steps.map((s) => s.text) })), null, 1), 'application/json');
  });
  view.addEventListener('input', (e) => {
    const id = e.target.id;
    if (id === 'q') S.q = e.target.value;
    else if (id === 'share') { S.share = Number(e.target.value); $('#shareV').textContent = pct(S.share, 1); }
    else if (id === 'wk') { S.wk = Number(e.target.value); $('#wkV').textContent = `${S.wk} wk`; }
    else if (id === 'dep') S.dep = e.target.value === 'plan' ? 'plan' : Number(e.target.value);
    else if (id === 'cat' || id === 'chain') S[id] = e.target.value;
    else return;
    table();
  });
  addEventListener('hashchange', route);
  route();
})();
