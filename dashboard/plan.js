/* plan.js: the farm plan behind every row and what it costs. main.ts writes these steps into board.json; the page
   reruns plan() and verdict() when the deposit, drop share or horizon moves. Gas: USD per transaction, mid-Nov 2026. */
(function (root) {
  'use strict';
  const GAS = { Ethereum: 0.9, Arbitrum: 0.03, Base: 0.02, Optimism: 0.03, Polygon: 0.01, Binance: 0.05, Solana: 0.003, Avalanche: 0.04,
    'Hyperliquid L1': 0.01, Sui: 0.01, Aptos: 0.005, Bitcoin: 1.5, Monad: 0.01, Sonic: 0.01, Plasma: 0.01, Mantle: 0.02, Linea: 0.03,
    'zkSync Era': 0.03, Berachain: 0.02, Sei: 0.01, Starknet: 0.03, Ripple: 0.001, Stellar: 0.001, Algorand: 0.002, Celo: 0.01, Ink: 0.02,
    Flare: 0.01, Hemi: 0.03, Arc: 0.01, 'Robinhood Chain': 0.02, Bittensor: 0.01, CORE: 0.02, Pharos: 0.01, BSquared: 0.02 }; // other chains: OTHER_GAS
  const OTHER_GAS = 0.25, TBILL = 0.04, WAGE = 25, CEX_FEE = 1;
  const money = (v) => (Math.abs(v) >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e3 ? `$${(v / 1e3).toFixed(v >= 1e4 ? 0 : 1)}K` : `$${v.toFixed(2)}`);
  // the cheapest of the protocol's three main chains (DefiLlama lists them largest first)
  const cheapest = (chains) => (chains || []).slice(0, 3).map((c) => [c, GAS[c] ?? OTHER_GAS]).sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1))[0] || ['Ethereum', GAS.Ethereum];
  // plan size: 0.02% of the protocol's TVL in $500 steps, $1K to $100K, so no plan is a big share of any pool
  const sizeOf = (row, s) => (s.deposit === 'plan' ? Math.min(1e5, Math.max(1000, Math.round((row.tvl * 0.0002) / 500) * 500)) : s.deposit);

  // the plan: ten steps, each with what it costs in dollars and how long it takes by hand
  function plan(row, s, exitDrop) {
    const kind = KIND[row.cat] || 'other', b = BOOK[kind], [chain, gas] = cheapest(row.chains), D = money(sizeOf(row, s)), N = row.name;
    const fill = (t) => t.replace(/\{D\}/g, D).replace(/\{N\}/g, N), tx = (n) => n * gas, exitAt = row.tvl * (1 + exitDrop);
    const kyc = kind === 'rwa', cut = `${(exitDrop * 100).toFixed(0)}%`;
    // each step: [tag, the one line the narrow detail view shows whole, what board.json's full step adds, cost, minutes]
    return [
      ['Wallet', `New ${chain} wallet for this farm only; $5 gas from an exchange`, `, kept apart from every other ${N} position`, CEX_FEE, 15],
      ['Check', kyc ? 'Match contracts to docs, then clear its KYC list (1-3 days)' : 'Open it from DefiLlama, match contracts to docs, no DM links',
        `: defillama.com/protocol/${row.slug}${kyc ? '; KYC takes ID and proof of address' : ''}; never sign from a link sent in a DM`, 0, kyc ? 40 : 10],
      ['Fund', `Move ${D} to ${chain}: exchange withdrawal, else canonical bridge`, ` (allow 2-20 minutes), as ${b[0]}`, CEX_FEE + tx(chain === 'Ethereum' ? 0 : 1), 15],
      ['Test', 'Deposit $100, withdraw $50: prove the way out works first', ', before the full amount goes in', tx(3), 10],
      ['Core', fill(b[1]), `; ${b[6]}`, tx(b[2]), 15],
      ['Deepen', fill(b[3]), `, ${b[7]}`, tx(b[4]), 15],
      ['Cadence', `Claim or compound once a week for ${s.weeks} weeks: steady use`, ', so the wallet shows more than one deposit', tx(s.weeks), 8 * s.weeks],
      ['Exit rule', `Out if TVL prints below ${money(exitAt)} (${cut}) or withdrawals pause`,
        `: ${cut} from today's ${money(row.tvl)} is a week worse than 95% of this snapshot's protocols; watch for ${b[5]}`, 0, 2 * s.weeks],
      ['Ledger', 'Log date, hash, asset, amount and $ value of every transaction', ': a drop may ask the wallet to prove its history, and many places tax it as income on arrival', 0, 20],
      ['Exit', `Rule fires or week ${s.weeks} ends: withdraw all to a cold wallet`, ' or back to the exchange', tx(2) + CEX_FEE, 15],
    ].map(([tag, short, more, cost, min], i) => ({ tag, short, text: short + more + '.', cost, min, n: i + 1, chain, gas, kind }));
  }

  // the economics: what the drop is worth to this deposit, net of every fee, against a T-bill and your time.
  // drop = implied value × drop share × deposit ÷ (TVL + deposit): the deposit's share of the pool earns that share of the drop
  function verdict(row, s, exitDrop) {
    const steps = plan(row, s, exitDrop), fees = steps.reduce((a, x) => a + x.cost, 0), hours = steps.reduce((a, x) => a + x.min, 0) / 60;
    const dep = sizeOf(row, s), dropOf = (share, d) => row.implied * share * d / (row.tvl + d);
    const drop = dropOf(s.share, dep), net = drop - fees, carry = dep * TBILL * s.weeks / 52, perHour = net / hours;
    // FARM: net beats the same money in a T-bill and pays at least WAGE an hour; MARGINAL: fees covered; SKIP: not even that
    const call = net > carry && perHour >= WAGE ? 'farm' : net > 0 ? 'marginal' : 'skip';
    const shares = [s.share / 2, s.share, s.share * 2], deps = [1000, 3000, dep, dep * 3].filter((v, i, a) => a.indexOf(v) === i).sort((x, y) => x - y);
    return { steps, fees, hours, drop, net, carry, perHour, call, chain: steps[0].chain, deposit: dep,
      breakShare: (fees * (row.tvl + dep)) / (row.implied * dep), breakOdds: row.odds * fees / Math.max(drop, 1e-9), exitAt: row.tvl * (1 + exitDrop),
      grid: { shares, deps, net: shares.map((sh) => deps.map((d) => dropOf(sh, d) - fees)) } };
  }

  // the steps as board.json carries them: one string each, cost and time written in
  const lines = (row, s, exitDrop) => plan(row, s, exitDrop).map((st) => `${st.n}. ${st.tag}: ${st.text} Cost ${st.cost ? '$' + st.cost.toFixed(2) : 'free'}; ${st.min} min by hand.`);

  // the plan book: category -> kind; per kind the asset, core and deepen steps (with tx counts) and the main risk
  const KIND = { Lending: 'lend', 'CDP Manager': 'vault', CDP: 'cdp', Dexs: 'lp', 'Liquidity Manager': 'lp', Derivatives: 'perps', Options: 'perps',
    'Prediction Market': 'bets', RWA: 'rwa', 'RWA Lending': 'rwa', 'Basis Trading': 'basis', 'Staking Pool': 'stake', Restaking: 'stake',
    Chain: 'chain', Launchpad: 'launch', 'Risk Curators': 'vault', 'Onchain Capital Allocator': 'vault', Yield: 'vault', 'Yield Aggregator': 'vault',
    Farm: 'vault', Indexes: 'vault', 'Leveraged Farming': 'vault' };
  // [asset, core, tx, deepen, tx, main risk, why core, why deepen]: the page's one-line step is the core or deepen line,
  // board.json's full step adds its why
  const BOOK = {
    lend: ['USDC', 'Supply {D} USDC to its top stable market, unborrowed', 2, 'If borrowing scores: borrow 20% once, resupply, no loop', 3,
      'a bad-debt event in one of its listed markets', 'points accrue with no liquidation risk', 'in another stablecoin, so price moves cannot liquidate it'],
    cdp: ['ETH', 'Deposit {D} collateral, mint at a 300%+ collateral ratio', 3, 'Park the minted stablecoin in its own savings module', 2,
      'liquidation if the collateral falls by two thirds', 'far from liquidation', 'so both sides of the position count'],
    lp: ['USDC + the pair asset', 'Add {D} wide-range liquidity to its deepest pair', 3, 'Route 3 swaps of about $50 through it in week one', 3,
      'impermanent loss on the volatile side of the pair', 'a stablecoin or major pair that stays in range for weeks', 'so the wallet shows trading as well as liquidity'],
    perps: ['USDC', '{D} margin, 2 round trips a week on majors at 1-2x', 2, 'Rest a limit order a few days a week: maker volume', 2,
      'liquidation and funding costs on any open position', 'sized so fees stay near 0.05% of the deposit a week', 'which venues often weight above taker volume'],
    bets: ['USDC', 'Hold 3-5 small positions from {D}, at most 10% each', 3, 'Provide liquidity or rest orders on one market', 2,
      'markets resolving against you', 'on liquid markets only', 'which venues of this kind usually reward'],
    rwa: ['USDC', 'Once whitelisted, subscribe {D} USDC to its main product', 2, 'Post the product token where it lists a points boost', 2,
      'redemption gates and issuer risk: read the offering terms', 'hold the token in this wallet', 'in a money market or pool, one only'],
    basis: ['USDC', 'Mint its delta-neutral dollar with {D}, stake it', 3, 'Post the staked receipt where it lists a multiplier', 2,
      'funding turning negative for weeks', 'in the wrapper that earns points', 'one deployment only'],
    stake: ['the asset it stakes', 'Stake {D} through its own app, keep the receipt', 2, 'Restake the receipt only where it lists a boost', 2,
      'slashing and unbonding delays', 'the receipt token stays in this wallet', 'never through a third party it does not name'],
    chain: ['ETH or USDC', 'Bridge {D} in; one swap and one lending supply', 4, 'Come back weekly and use one more app each time', 2,
      'a young bridge: send a test amount first', 'through its canonical bridge, on two of its main apps', 'so the activity spreads across the chain'],
    launch: ['the staking asset', 'Stake {D} in its launch pool for sale tickets', 2, 'Join one sale with a small ticket, never a full one', 2,
      'sale tokens that list below their price', 'tickets earn allocation in its upcoming sales', 'enough to show participation'],
    vault: ['USDC', 'Deposit {D} USDC into its largest vault', 2, 'Post the receipt where it lists a points boost', 2,
      'strategy risk stacked on the protocols beneath the vault', 'note whether the receipt keeps earning points when moved', 'in one money market or pool, never looped'],
  };
  BOOK.other = BOOK.vault;

  root.Farm = { plan, verdict, lines, money, sizeOf, GAS, TBILL, WAGE, DEFAULT: { deposit: 'plan', share: 0.07, weeks: 12 } };
})(typeof window !== 'undefined' ? window : globalThis);
