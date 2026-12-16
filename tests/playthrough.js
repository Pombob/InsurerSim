/* Bot playthroughs: ten "player styles" each play full games headlessly, so we can judge balance, fun and realism.
 *   node tests/playthrough.js [--profile=name] [--months=120] [--out=file.json] [--seeds=N]  (N>1 = statistical batch per style)
 * Each bot only uses information a player can see on screen (last month's figures, market price, break-even indicator,
 * solvency status) and only the levers on the screens. Add a style by adding an entry to STYLES. */
'use strict';
const { E, C, NS, profile } = require('./load.js');
const fs = require('fs');
const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith('--' + n + '=')); return a ? a.split('=')[1] : d; };
const MONTHS = Number(arg('months', 120));
const SEEDS = Number(arg('seeds', 1));
const OUT = arg('out', null);
const H = NS.helpers;
const KEYS = C.keys;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/** Same indicator the product screen shows to players: cost + expenses per policy, grossed up for levy. */
function breakEven(s, k) {
  const cfg = C.products[k], P = s.prod[k], pol = s.policy[k], inf = s.market.infl[k];
  const lae = 1 + H.laeRate(cfg, pol.handling);
  let cost = H.costPP(cfg, inf.idx, P.mix, pol.handling) * lae;
  if (cfg.perils.length) { let cat = 0; cfg.perils.forEach((p) => { cat += C.perils[p].meanPP * C.perils[p].prob.reduce((a, b) => a + b, 0); }); cost += cat * inf.idx * lae; }
  const oh = (0.6 + 0.4 * P.policies / cfg.policies0) * cfg.ohPerPolicy * s.market.costIdx;
  const acq = cfg.acqNew * (1 - P.retention) + cfg.acqRen * P.retention;
  const mkt = cfg.mktBase * pol.marketing * 12 * 1e6 / P.policies;
  return (cost + oh + acq + mkt) / (1 - cfg.levy);
}
const ttm = (s, f) => s.history.slice(-12).reduce((a, h) => a + f(h), 0);
const ttmCR = (s) => { const h = s.history.slice(-12); if (h.length < 6) return null; const n = h.reduce((a, x) => a + x.nep, 0); return n > 0 ? h.reduce((a, x) => a + x.cr * x.nep, 0) / n : null; };
const setAll = (s, f, v) => KEYS.forEach((k) => { s.policy[k][f] = v; });
const maxLim = C.reins.limOptions[C.reins.limOptions.length - 1], minLim = C.reins.limOptions[0];

/** Raise equity when the meter drops towards amber, like a careful human would. Funds take months to arrive, so it acts early (default trigger 125% coverage). */
function rescue(s, st, target) {
  if (s.cap.cov < Number(process.env.RESC || 1.25) && !s.pendingRaise) {
    const need = Math.max(30, (target * s.cap.scr - s.cap.own) / 0.97);
    if (E.raiseCapital(s, Math.ceil(need / 10) * 10).ok) st.raises = (st.raises || 0) + 1;
  }
}

// --- the styles. Each gets (s, st) at the start of every month and may change s.policy (quarterly; reinsurance in December).
const quarterly = (s) => s.date.m % 3 === 0;
const STYLES = {
  'Steady Steph (defaults, modest dividends)': {
    rescue: true,
    decide(s, st) {
      if (s.t === 0) { s.policy.invest = 'balanced'; }
      if (quarterly(s)) { const ok = s.cap.cov > 1.7 && s.history.length >= 12 && ttm(s, (h) => h.profit) > 0; s.policy.dividendQ = ok ? 10 : 0; }
    },
  },
  'Growth Gary (cut prices, broad, growth assets)': {
    rescue: true,
    decide(s) {
      if (s.t === 0) { setAll(s, 'priceVsMkt', -4); setAll(s, 'appetite', 'broad'); setAll(s, 'marketing', 1.4); s.policy.invest = 'growth'; s.policy.reins = { qs: 0, ret: 40, lim: minLim }; }
    },
  },
  'Margin Maya (price discipline +3%, handling 1.1)': {
    rescue: true,
    decide(s) {
      if (s.t === 0) { setAll(s, 'priceVsMkt', 3); setAll(s, 'handling', 1.1); s.policy.invest = 'cautious'; }
      if (quarterly(s) && s.cap.cov > 1.6 && s.history.length >= 12 && ttm(s, (h) => h.profit) > 0) s.policy.dividendQ = 15;
    },
  },
  'Dividend Dave (25m a quarter from day one)': {
    rescue: true,
    decide(s) { if (s.t === 0) s.policy.dividendQ = 25; },
  },
  'Reactive Rita (steers on combined ratio and solvency)': {
    rescue: true,
    decide(s) {
      if (!quarterly(s) || s.history.length < 6) return;
      const cr = ttmCR(s), cov = s.cap.cov;
      KEYS.forEach((k) => {
        const p = s.policy[k], ind = breakEven(s, k) / (s.market.price[k] * (1 + p.priceVsMkt / 100)); // indicated cost ÷ premium
        // aim for indicated ratio about 0.97
        p.priceVsMkt = clamp(p.priceVsMkt + clamp((ind - 0.97) * 60, -2.5, 2.5), -8, 12);
        p.appetite = cov < 1.35 ? 'tight' : cov > 1.8 && cr !== null && cr < 0.98 ? 'broad' : 'standard';
      });
      s.policy.dividendQ = cov > 1.65 && cr !== null && cr < 1 ? 10 : 0;
      if (s.date.m === 9) { s.policy.reins = { qs: cov < 1.4 ? 0.2 : 0.1, ret: 25, lim: C.reins.limOptions[1] || minLim }; }
    },
  },
  'Reinsurance Rob (max cover, cautious, 6% prudence)': {
    rescue: true,
    decide(s) { if (s.t === 0) { s.policy.reins = { qs: 0.3, ret: 15, lim: maxLim }; s.policy.invest = 'cautious'; s.policy.prudence = 0.06; } },
  },
  'Naked Nick (no reinsurance, no prudence, growth assets)': {
    rescue: true,
    decide(s) { if (s.t === 0) { s.policy.reins = { qs: 0, ret: 40, lim: minLim }; s.policy.invest = 'growth'; s.policy.prudence = 0; } },
  },
  'Cycle Cat (grows in hard markets, shrinks in soft)': {
    rescue: true,
    decide(s) {
      if (!quarterly(s)) return;
      KEYS.forEach((k) => {
        const A = s.market.cycle[k].A, p = s.policy[k];
        if (A > 1.06) { p.priceVsMkt = -2; p.appetite = 'broad'; p.marketing = 1.4; }
        else if (A < 0.96) { p.priceVsMkt = 4; p.appetite = 'tight'; p.marketing = 0.7; }
        else { p.priceVsMkt = 0; p.appetite = 'standard'; p.marketing = 1; }
      });
      if (s.cap.cov > 1.7) s.policy.dividendQ = 10; else s.policy.dividendQ = 0;
    },
  },
  'Random Randy (random settings each quarter)': {
    rescue: false,
    decide(s) {
      const r = s.rng; // uses the game rng: fine for a bot
      const R = NS.R;
      if (quarterly(s)) {
        KEYS.forEach((k) => { const p = s.policy[k]; p.priceVsMkt = Math.round((R.next(r) * 12 - 6) * 2) / 2; p.appetite = ['tight', 'standard', 'broad'][Math.floor(R.next(r) * 3)]; p.marketing = 0.6 + R.next(r) * 0.9; p.handling = 0.8 + R.next(r) * 0.5; });
        s.policy.invest = ['cautious', 'balanced', 'growth'][Math.floor(R.next(r) * 3)];
        s.policy.dividendQ = [0, 10, 20][Math.floor(R.next(r) * 3)];
      }
      if (s.date.m === 11 || s.t === 0) s.policy.reins = { qs: C.reins.qsOptions[Math.floor(R.next(r) * C.reins.qsOptions.length)], ret: C.reins.retOptions[Math.floor(R.next(r) * C.reins.retOptions.length)], lim: C.reins.limOptions[Math.floor(R.next(r) * C.reins.limOptions.length)] };
    },
  },
  'Exploiter Eve (the sweep "free lunches": +5% price, tight, handling 1.3)': {
    rescue: true,
    decide(s) {
      if (s.t === 0) { setAll(s, 'priceVsMkt', 5); setAll(s, 'appetite', 'tight'); setAll(s, 'handling', 1.3); s.policy.invest = 'balanced'; }
      if (quarterly(s) && s.cap.cov > 1.6 && s.history.length >= 12 && ttm(s, (h) => h.profit) > 0) s.policy.dividendQ = 20;
    },
  },
};

function play(styleName, seed, months) {
  const style = STYLES[styleName];
  const s = E.newGame(seed, 0), st = {};
  const events = [], ann = [];
  let amberM = 0, redM = 0, minCov = 9, divBlocked = 0, fines = 0, incidents = 0, selloffs = 0;
  for (let i = 0; i < months && !s.over; i++) {
    style.decide(s, st);
    if (style.rescue) rescue(s, st, 1.45);
    const rec = E.step(s);
    if (!rec) break;
    minCov = Math.min(minCov, rec.cov);
    if (s.cap.status.key === 'amber') amberM++; if (s.cap.status.key === 'red') redM++;
    rec.events.forEach((e) => events.push({ t: rec.t, label: rec.label, name: e.name, gross: e.gross, net: e.net }));
    rec.notes.forEach((n) => { if (/withheld/.test(n)) divBlocked++; if (/FCA enforcement/.test(n)) fines++; if (/Operational incident/.test(n)) incidents++; if (/sold off/.test(n)) selloffs++; });
  }
  // yearly table
  const H = s.history;
  for (let y = 0; y * 12 < H.length; y++) {
    const h = H.slice(y * 12, y * 12 + 12);
    const sum = (f) => h.reduce((a, x) => a + f(x), 0);
    const nep = sum((x) => x.nep), earned = sum((x) => x.earned);
    ann.push({ y: h[0].y, gwp: sum((x) => x.gwp), profit: sum((x) => x.profit), cr: sum((x) => x.cr * x.nep) / nep, lr: sum((x) => x.grossInc) / earned,
      er: sum((x) => x.expenses) / nep, dev: sum((x) => x.devPrior), cat: sum((x) => x.catGross), catNet: sum((x) => x.catGross - x.catRec),
      inv: sum((x) => x.invIncome), div: sum((x) => x.div), cov: h[h.length - 1].cov, price: h[h.length - 1].price, equity: h[h.length - 1].equity,
      pol: KEYS.reduce((a, k) => a + h[h.length - 1].policies[k], 0), roe: sum((x) => x.profit) / h[0].equity });
  }
  const fin = s.fin;
  return { style: styleName, seed, months: s.t, over: s.over && !s.over.completed ? s.over.reason : null, tsr: E.tsr(s), price: fin.price, price0: fin.price0, cumDivPS: fin.cumDivPS, equity: fin.equity,
    minCov, amberM, redM, divBlocked, fines, incidents, selloffs, raises: st.raises || 0, events, ann,
    priceSeries: H.map((h) => h.price), covSeries: H.map((h) => h.cov), gwpSeries: H.map((h) => h.gwp) };
}

module.exports = { STYLES, play };

if (require.main === module) {
  const names = Object.keys(STYLES);
  if (SEEDS === 1) {
    const out = names.map((n, i) => play(n, 1000 + 17 * i + 3, MONTHS));
    if (OUT) fs.writeFileSync(OUT, JSON.stringify(out));
    out.forEach((g, i) => {
      console.log('\n#' + (i + 1) + ' ' + g.style + '  [seed ' + g.seed + ']  months=' + g.months + (g.over ? '  GAME OVER: ' + g.over : ''));
      console.log('   TSR ' + (g.tsr * 100).toFixed(0) + '%  price £' + g.price.toFixed(2) + ' (from ' + g.price0.toFixed(2) + ')  min coverage ' + (g.minCov * 100).toFixed(0) + '%  amber ' + g.amberM + 'm red ' + g.redM + 'm  raises ' + g.raises + '  fines ' + g.fines + '  blocked div ' + g.divBlocked);
      console.log('   yr   GWP   profit   CR    LR    ER   resDev  cat(g/n)  cov   pol(m)  ROE');
      g.ann.forEach((a) => console.log('   ' + a.y + ' ' + a.gwp.toFixed(0).padStart(5) + a.profit.toFixed(0).padStart(8) + (a.cr * 100).toFixed(1).padStart(7) + (a.lr * 100).toFixed(1).padStart(6) + (a.er * 100).toFixed(1).padStart(6) + a.dev.toFixed(0).padStart(7) + (a.cat.toFixed(0) + '/' + a.catNet.toFixed(0)).padStart(10) + (a.cov * 100).toFixed(0).padStart(6) + '%' + (a.pol / 1e6).toFixed(2).padStart(7) + (a.roe * 100).toFixed(0).padStart(6) + '%'));
    });
  } else {
    const rows = [];
    names.forEach((n) => { for (let i = 0; i < SEEDS; i++) rows.push(play(n, 5000 + i, MONTHS)); });
    if (OUT) fs.writeFileSync(OUT, JSON.stringify(rows.map((g) => Object.assign({}, g, { priceSeries: undefined, covSeries: undefined, gwpSeries: undefined, events: g.events.length }))));
    console.log('style'.padEnd(72) + 'TSR mean  median  p10   p90   overs  minCov  amberM  fines');
    names.forEach((n) => {
      const g = rows.filter((x) => x.style === n), t = g.map((x) => x.tsr * 100).sort((a, b) => a - b), q = (p) => t[Math.floor(p * (t.length - 1))];
      console.log(n.padEnd(72) + (t.reduce((a, b) => a + b, 0) / t.length).toFixed(0).padStart(6) + q(0.5).toFixed(0).padStart(8) + q(0.1).toFixed(0).padStart(6) + q(0.9).toFixed(0).padStart(6) + (g.filter((x) => x.over).length + '/' + g.length).padStart(8) + (g.reduce((a, x) => a + x.minCov, 0) / g.length * 100).toFixed(0).padStart(7) + '%' + (g.reduce((a, x) => a + x.amberM, 0) / g.length).toFixed(1).padStart(7) + (g.reduce((a, x) => a + x.fines, 0) / g.length).toFixed(1).padStart(7));
    });
  }
}
