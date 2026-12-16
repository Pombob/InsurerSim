/* Strategy sensitivity sweep: how much do individual decisions change outcomes?
 *   node tests/sweep.js [--profile=name] [--seeds=40] [--months=60]
 * Use it after any tuning change to see whether the game still rewards sensible play and punishes reckless play.
 * Add a scenario by adding a line to SCENARIOS. */
'use strict';
const { E, C, profile } = require('./load.js');
const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith('--' + n + '=')); return a ? Number(a.split('=')[1]) : d; };
const SEEDS = arg('seeds', 40), MONTHS = arg('months', 60);

const all = (p, fn) => C.keys.forEach((k) => fn(p[k]));
const maxLim = C.reins.limOptions[C.reins.limOptions.length - 1], maxRet = C.reins.retOptions[C.reins.retOptions.length - 1], minRet = C.reins.retOptions[0];
const SCENARIOS = {
  'default': () => {},
  'price +5% vs market': (p) => all(p, (x) => { x.priceVsMkt = 5; }),
  'price +10% vs market': (p) => all(p, (x) => { x.priceVsMkt = 10; }),
  'price -5% vs market': (p) => all(p, (x) => { x.priceVsMkt = -5; }),
  'tight appetite': (p) => all(p, (x) => { x.appetite = 'tight'; }),
  'broad appetite': (p) => all(p, (x) => { x.appetite = 'broad'; }),
  'heavy marketing (1.5x)': (p) => all(p, (x) => { x.marketing = 1.5; }),
  'claims handling 1.3x': (p) => all(p, (x) => { x.handling = 1.3; }),
  'claims handling 0.8x': (p) => all(p, (x) => { x.handling = 0.8; }),
  'no reinsurance': (p) => { Object.assign(p.reins, { qs: 0, ret: maxRet, lim: C.reins.limOptions[0] }); },
  'no cat cover (keeps quota share)': (p) => { Object.assign(p.reins, { ret: maxRet, lim: C.reins.limOptions[0] }); },
  'cat cover only (no quota share)': (p) => { p.reins.qs = 0; },
  'heavy reinsurance': (p) => { Object.assign(p.reins, { qs: C.reins.qsOptions[C.reins.qsOptions.length - 1], ret: minRet, lim: maxLim }); },
  'Flood Re: cede much less': (p) => { Object.keys(p.reins.scheme).forEach((k) => { p.reins.scheme[k] = 0; }); },
  'Flood Re: cede much more': (p) => { Object.keys(p.reins.scheme).forEach((k) => { p.reins.scheme[k] = C.perils[k].scheme.levels.length - 1; }); },
  'cautious investments': (p) => { p.invest = 'cautious'; },
  'growth investments': (p) => { p.invest = 'growth'; },
  'reserving prudence 8%': (p) => { p.prudence = 0.08; },
  'reserving prudence 0%': (p) => { p.prudence = 0; },
  'dividend 25% of max': (p) => { p.dividendQ = 0.25 * C.limits.dividendMax; },
  'dividend 50% of max': (p) => { p.dividendQ = 0.5 * C.limits.dividendMax; },
};

function run(tweak) {
  let eq = 0, tsr = 0, cov = 0, over = 0, profit = 0, minCov = 9;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const s = E.newGame(seed, 0);
    tweak(s.policy);
    for (let i = 0; i < MONTHS && !s.over; i++) E.step(s);
    eq += s.fin.equity; tsr += E.tsr(s); cov += s.cap.cov; if (s.over && !s.over.completed) over++;
    profit += s.history.reduce((a, h) => a + h.profit, 0) / (s.history.length / 12);
    minCov = Math.min(minCov, s.cap.cov);
  }
  const n = SEEDS;
  return { equity: eq / n, tsr: tsr / n, cov: cov / n, over, profit: profit / n };
}

console.log('PROFILE ' + profile + ' | products: ' + C.keys.filter((k) => C.dormant.indexOf(k) < 0).join(', ') + ' | ' + SEEDS + ' seeds x ' + MONTHS + ' months\n');
console.log('scenario'.padEnd(26) + 'equity £m'.padStart(10) + 'avg profit'.padStart(12) + 'TSR'.padStart(8) + 'coverage'.padStart(10) + 'game overs'.padStart(12));
Object.keys(SCENARIOS).forEach((name) => {
  const r = run(SCENARIOS[name]);
  console.log(name.padEnd(26) + r.equity.toFixed(0).padStart(10) + ('£' + r.profit.toFixed(0) + 'm').padStart(12) + (r.tsr * 100).toFixed(0).padStart(7) + '%' + (r.cov * 100).toFixed(0).padStart(9) + '%' + (r.over + '/' + SEEDS).padStart(12));
});
