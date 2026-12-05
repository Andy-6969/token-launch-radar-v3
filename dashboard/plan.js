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
    const kyc = kind === 'rwa';
    return [
      { tag: 'Wallet', text: `Make a fresh wallet on ${chain} for ${N} alone and withdraw about $5 of ${chain}'s gas token to it from an exchange.`, cost: CEX_FEE, min: 15 },
      { tag: 'Check', text: `Open ${N} from its DefiLlama page (defillama.com/protocol/${row.slug}); match each contract you will approve against its docs${kyc ? ', then finish its KYC whitelist (ID and proof of address, 1-3 days to clear)' : ''}. Never sign from a link sent in a DM.`, cost: 0, min: kyc ? 40 : 10 },
      { tag: 'Fund', text: `Move ${D} of ${b[0]} to ${chain}: a direct exchange withdrawal where one exists, otherwise the canonical bridge (allow 2-20 minutes).`, cost: CEX_FEE + tx(chain === 'Ethereum' ? 0 : 1), min: 15 },
      { tag: 'Test', text: `Deposit $100 first and withdraw $50 of it, to prove the exit path works before the full amount goes in.`, cost: tx(3), min: 10 },
      { tag: 'Core', text: fill(b[1]), cost: tx(b[2]), min: 15 },
      { tag: 'Deepen', text: fill(b[3]), cost: tx(b[4]), min: 15 },
      { tag: 'Cadence', text: `Touch the position once a week for ${s.weeks} weeks (claim, compound or top up), so the wallet shows steady use rather than one deposit.`, cost: tx(s.weeks), min: 8 * s.weeks },
      { tag: 'Exit rule', text: `Withdraw if ${N}'s TVL prints below ${money(exitAt)} (${(exitDrop * 100).toFixed(0)}% from today's ${money(row.tvl)}, a week worse than 95% of this snapshot's protocols), if withdrawals pause, or if ${b[5]} shows up.`, cost: 0, min: 2 * s.weeks },
      { tag: 'Ledger', text: `Log every transaction from the first one: date, hash, asset, amount and dollar value. A drop may ask the wallet to prove its history, and many places tax it as income on arrival.`, cost: 0, min: 20 },
      { tag: 'Exit', text: `When the rule fires or the ${s.weeks}-week horizon ends, withdraw in full and send the funds back to the exchange or a cold wallet.`, cost: tx(2) + CEX_FEE, min: 15 },
    ].map((st, i) => Object.assign(st, { n: i + 1, chain, gas, kind }));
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
  const BOOK = {
    lend: ['USDC', 'Supply {D} USDC to {N}\'s largest stablecoin market and leave it unborrowed: points accrue with no liquidation risk.', 2,
      'If {N} scores borrowing too, borrow 20% of the deposit in another stablecoin and resupply it once; never loop a second time.', 3, 'a bad-debt event in one of its listed markets'],
    cdp: ['ETH', 'Deposit {D} of collateral and mint {N}\'s stablecoin at a 300%+ collateral ratio, far from liquidation.', 3,
      'Park the minted stablecoin in {N}\'s own savings or stability module so both sides of the position count.', 2, 'liquidation if the collateral falls by two thirds'],
    lp: ['USDC + the pair asset', 'Add {D} of liquidity to {N}\'s deepest stablecoin or major pair, with a wide range so it stays in range for weeks.', 3,
      'Route 3 swaps of about $50 through {N} in the first week, so the wallet shows trading as well as liquidity.', 3, 'impermanent loss on the volatile side of the pair'],
    perps: ['USDC', 'Deposit {D} USDC as margin and make 2 round trips a week on majors at 1-2x leverage, sized so fees stay near 0.05% of the deposit a week.', 2,
      'Keep a resting limit order on the book for a few days each week; maker volume is often weighted above taker.', 2, 'liquidation and funding costs on any open position'],
    bets: ['USDC', 'Deposit {D} USDC and hold 3 to 5 small positions on liquid markets, no more than 10% of the deposit each.', 3,
      'Provide liquidity on one market or place resting orders, which venues of this kind usually reward.', 2, 'markets resolving against you'],
    rwa: ['USDC', 'Subscribe {D} USDC to {N}\'s main tokenized product once whitelisted, and hold the token in the same wallet.', 2,
      'Post the product token where {N} lists a points boost (a money market or pool), one deployment only.', 2, 'redemption gates and issuer risk: read the offering terms'],
    basis: ['USDC', 'Mint {N}\'s delta-neutral dollar with {D} USDC and stake it in the wrapper that earns points.', 3,
      'Post the staked receipt where {N} lists a points multiplier, one deployment only.', 2, 'funding turning negative for weeks'],
    stake: ['the asset it stakes', 'Stake {D} worth of the asset {N} takes through its own app, and keep the receipt token in the wallet.', 2,
      'Delegate or restake the receipt only where {N} itself lists a boost.', 2, 'slashing and unbonding delays'],
    chain: ['ETH or USDC', 'Bridge {D} to {N} through its canonical bridge and use two of its main apps: one swap, one lending supply.', 4,
      'Return weekly and use one more app each time, so the activity spreads across the chain.', 2, 'a young bridge: send a test amount first'],
    launch: ['the staking asset', 'Stake {D} in {N}\'s launch pool to earn allocation tickets for its upcoming sales.', 2,
      'Join one sale with a small ticket to show participation; never chase a full allocation.', 2, 'sale tokens that list below their price'],
    vault: ['USDC', 'Deposit {D} USDC into {N}\'s largest vault; note whether the receipt token keeps earning points when moved.', 2,
      'Post the vault receipt where {N} lists a points boost (a money market or pool), one deployment only and never looped.', 2, 'strategy risk stacked on the protocols beneath the vault'],
  };
  BOOK.other = BOOK.vault;

  root.Farm = { plan, verdict, lines, money, sizeOf, GAS, TBILL, WAGE, DEFAULT: { deposit: 'plan', share: 0.07, weeks: 12 } };
})(typeof window !== 'undefined' ? window : globalThis);
