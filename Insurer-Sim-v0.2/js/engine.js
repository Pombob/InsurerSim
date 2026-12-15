/*
 * Engine: wires the modules together and advances the simulation one month at a time.
 * To add a module (e.g. a new product or a new risk), write a file that registers NS.modules.<id>
 * with init(state) and step(state, ctx), then add its id to ORDER below.
 * Pure logic only: no DOM, so it runs in Node for testing.
 */
(function (root) {
  'use strict';
  const NS = root.InsurerSim, R = NS.R, C = NS.Config;

  const ORDER = ['market', 'underwriting', 'claims', 'reinsurance', 'investments', 'regulation', 'finance', 'capital'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function defaultPolicy() {
    const p = {
      prudence: 0.03,
      reins: { qs: C.reins.qs0, ret: C.reins.ret0, lim: C.reins.lim0 },
      invest: 'balanced',
      dividendQ: 0,
      targetSolvency: C.solvency.defaultTarget,
    };
    C.keys.forEach((k) => { p[k] = { priceVsMkt: 0, appetite: 'standard', marketing: 1, handling: 1 }; });
    return p;
  }

  const label = (d) => MONTHS[d.m] + ' ' + d.y;
  /** Build {product: value} from a function of the product key. */
  const byKey = (fn) => { const o = {}; C.keys.forEach((k) => { o[k] = fn(k); }); return o; };

  const Engine = {
    ORDER, MONTHS, label,

    newGame(seed) {
      if (seed === undefined || seed === null) seed = Math.floor(Math.random() * 2147483647);
      const s = {
        version: C.version, profile: C.profileName, seed, rng: R.make(seed), t: 0,
        date: { y: C.start.year, m: C.start.month },
        policy: defaultPolicy(), over: null, log: [], history: [], last: null,
        started: new Date().toISOString(),
      };
      ORDER.forEach((id) => { const m = NS.modules[id]; if (m.init) m.init(s); });
      // Run the capital calculation once on the opening position so the first screen is meaningful.
      NS.modules.capital.openingPosition(s);
      return s;
    },

    /** Advance one month. Returns the monthly record. */
    step(s) {
      if (s.over) return null;
      const ctx = { notes: [] };
      if (s.date.m === 0) NS.modules.reinsurance.renew(s); // 1 January: new reinsurance terms start (also at game start)
      ORDER.forEach((id) => NS.modules[id].step(s, ctx));

      const cap = s.cap, f = s.fin, u = ctx.u, cl = ctx.cl, fin = ctx.fin;
      const rec = {
        t: s.t, label: label(s.date), y: s.date.y, m: s.date.m,
        gwp: fin.written, earned: fin.earned, nep: fin.nep, grossInc: cl.grossInc, netInc: fin.netInc, paid: cl.paid,
        expenses: fin.expenses, reinsCost: fin.reinsCost, uw: fin.uw, invIncome: fin.invIncome, interest: fin.interest,
        regCost: fin.regCost, pretax: fin.pretax, tax: fin.tax, profit: fin.profit, div: fin.div,
        lr: fin.earned > 0 ? cl.grossInc / fin.earned : 0,
        cr: fin.nep > 0 ? (fin.netInc + fin.expenses + fin.reinsCost) / fin.nep : 0,
        er: fin.nep > 0 ? fin.expenses / fin.nep : 0,
        devPrior: C.keys.reduce((a, k) => a + cl[k].incDev, 0),
        catGross: cl.catGross, catRec: cl.catRec, events: cl.events,
        equity: f.equity, investments: f.investments, grossRes: f.grossRes, upr: f.upr,
        scr: cap.scr, own: cap.own, cov: cap.cov, price: f.price, bankRate: s.market.bankRate,
        policies: byKey((k) => u[k].policies),
        priceRel: byKey((k) => u[k].rel),
        ret: byKey((k) => u[k].ret),
        nb: byKey((k) => u[k].nb),
        lapses: byKey((k) => u[k].lapses),
        written: byKey((k) => u[k].written),
        earnedBy: byKey((k) => u[k].earned),
        incBy: byKey((k) => cl[k].inc),
        notes: ctx.notes,
        detail: { u, cl, re: ctx.re, fin, inv: ctx.inv },
      };
      if (s.history.length) delete s.history[s.history.length - 1].detail; // keep saves small: only the latest month keeps its breakdown
      s.history.push(rec);
      s.last = rec;
      ctx.notes.forEach((n) => s.log.push({ t: s.t, label: rec.label, text: n }));
      cl.events.forEach((e) => s.log.push({ t: s.t, label: rec.label, text: e.name + ': gross loss £' + e.gross.toFixed(1) + 'm, net of reinsurance £' + e.net.toFixed(1) + 'm.' }));

      s.t += 1;
      s.date.m += 1; if (s.date.m > 11) { s.date.m = 0; s.date.y += 1; }
      return rec;
    },

    /** Total shareholder return since the start of the game. */
    tsr(s) { return (s.fin.price + s.fin.cumDivPS) / s.fin.price0 - 1; },

    /** Raise new equity at the current share price (3% costs). */
    raiseCapital(s, amount) {
      amount = Math.max(0, Number(amount) || 0);
      if (!amount) return;
      const net = amount * 0.97;
      s.fin.shares += amount / s.fin.price;
      s.fin.equity += net;
      s.fin.investments += net;
      s.log.push({ t: s.t, label: label(s.date), text: 'Raised £' + amount.toFixed(0) + 'm of new equity (net £' + net.toFixed(1) + 'm after costs).' });
      s.cap.own += net; s.cap.cov = s.cap.own / s.cap.scr;
    },

    summary(s) {
      const f = s.fin;
      return {
        seed: s.seed, profile: s.profile || 'default', started: s.started, months: s.t, end: label(s.date),
        tsr: Engine.tsr(s), price: f.price, price0: f.price0, equity: f.equity, cov: s.cap.cov,
        cumDivPS: f.cumDivPS, over: s.over ? s.over.reason : null,
        profit: s.history.reduce((a, h) => a + h.profit, 0),
      };
    },
  };

  NS.Engine = Engine;
})(typeof globalThis !== 'undefined' ? globalThis : this);
