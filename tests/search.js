/* Random search over static strategies: which lever settings win on average? Tests for dominant strategies.
 *   node tests/search.js [--configs=300] [--seeds=60] [--months=120] */
'use strict';
const { E, C, NS } = require('./load.js');
const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith('--' + n + '=')); return a ? Number(a.split('=')[1]) : d; };
const NC = arg('configs', 300), SEEDS = arg('seeds', 60), MONTHS = arg('months', 120);
const KEYS = C.keys, pick = (a, r) => a[Math.floor(r() * a.length)];
let st = 12345; const rnd = () => { st = (st * 1664525 + 1013904223) >>> 0; return st / 4294967296; };
const space = { price: [-4, -2, 0, 2, 4, 6, 8], appetite: ['tight', 'standard', 'broad'], marketing: [0.7, 1, 1.3], handling: [0.8, 1, 1.15, 1.3], invest: ['cautious', 'balanced', 'growth'],
  qs: C.reins.qsOptions, ret: C.reins.retOptions, lim: C.reins.limOptions, prudence: [0, 0.03, 0.06], dividend: [0, 10, 20] };
function game(cfg, seed) {
  const s = E.newGame(seed), p = s.policy;
  KEYS.forEach((k) => { p[k].priceVsMkt = cfg.price; p[k].appetite = cfg.appetite; p[k].marketing = cfg.marketing; p[k].handling = cfg.handling; });
  p.invest = cfg.invest; p.reins = { qs: cfg.qs, ret: cfg.ret, lim: cfg.lim }; p.prudence = cfg.prudence;
  let last = -99;
  for (let i = 0; i < MONTHS && !s.over; i++) {
    if (s.date.m % 3 === 2) p.dividendQ = (s.cap.cov > 1.6 ? cfg.dividend : 0);
    if (s.cap.cov < Number(process.env.RESC || 1.12) && s.t - last >= 9 && !s.pendingRaise) { E.raiseCapital(s, Math.max(30, Math.ceil((1.45 * s.cap.scr - s.cap.own) / 0.97 / 10) * 10)); last = s.t; }
    E.step(s);
  }
  return E.tsr(s) * 100;
}
const res = [];
for (let c = 0; c < NC; c++) {
  const cfg = {}; Object.keys(space).forEach((k) => { cfg[k] = pick(space[k], rnd); });
  let t = 0, over = 0; const v = [];
  for (let i = 0; i < SEEDS; i++) { const x = game(cfg, 9000 + i); v.push(x); t += x; }
  res.push({ cfg, mean: t / SEEDS });
}
res.sort((a, b) => b.mean - a.mean);
const m = res.map((r) => r.mean), avg = m.reduce((a, b) => a + b, 0) / m.length;
console.log('configs', NC, 'seeds', SEEDS, '| mean TSR of all configs', avg.toFixed(0), '| best', res[0].mean.toFixed(0), 'worst', res[res.length - 1].mean.toFixed(0));
console.log('\nTop 6:'); res.slice(0, 6).forEach((r) => console.log(r.mean.toFixed(0).padStart(5), JSON.stringify(r.cfg)));
console.log('\nMarginal mean TSR by lever setting (higher = better on average, other levers random):');
Object.keys(space).forEach((k) => {
  const row = space[k].map((v) => { const g = res.filter((r) => r.cfg[k] === v); return String(v) + ': ' + (g.length ? (g.reduce((a, r) => a + r.mean, 0) / g.length).toFixed(0) : '-'); });
  console.log(k.padEnd(10), row.join('   '));
});
