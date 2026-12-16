/*
 * Engine: wires the modules together and advances the simulation one month at a time.
 * To add a module (e.g. a new product or a new risk), write a file that registers NS.modules.<id>
 * with init(state) and step(state, ctx), then add its id to ORDER below.
 * Pure logic only: no DOM, so it runs in Node for testing.
 */
(function (root) {
  'use strict';
  const NS = root.InsurerSim, R = NS.R, C = NS.Config;

  const ORDER = ['scenario', 'market', 'underwriting', 'claims', 'reinsurance', 'investments', 'regulation', 'finance', 'capital', 'rating'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function defaultPolicy() {
    const p = {
      prudence: 0.03,
      reins: { qs: C.reins.qs0, ret: C.reins.ret0, lim: C.reins.lim0 },
      invest: 'balanced',
      dividendQ: 0,
      targetSolvency: C.solvency.defaultTarget,
    };
    p.reins.scheme = {}; // industry scheme levels (Flood Re): index into the peril's scheme.levels
    Object.keys(C.perils).forEach((pk) => { if (C.perils[pk].scheme) p.reins.scheme[pk] = C.perils[pk].scheme.default; });
    C.keys.forEach((k) => { p[k] = { priceVsMkt: 0, appetite: 'standard', marketing: 1, handling: 1 }; });
    const d = C.policyDefaults || {}; // a profile may open with a different stance, such as a dividend already being paid
    if (d.dividendQ !== undefined) p.dividendQ = d.dividendQ;
    if (d.targetSolvency !== undefined) p.targetSolvency = d.targetSolvency;
    return p;
  }

  const label = (d) => MONTHS[d.m] + ' ' + d.y;
  /** Build {product: value} from a function of the product key. */
  const byKey = (fn) => { const o = {}; C.keys.forEach((k) => { o[k] = fn(k); }); return o; };

  const Engine = {
    ORDER, MONTHS, label,

    /** Start a game. termYears: game length in years (the profile offers 5 or 10); 0 means open-ended, which the test tools use. */
    newGame(seed, termYears) {
      if (seed === undefined || seed === null) seed = Math.floor(Math.random() * 2147483647);
      if (termYears === undefined || termYears === null) termYears = C.scoring.defaultTerm;
      const s = {
        version: C.version, profile: C.profileName, seed, rng: R.make(seed), t: 0, term: Math.round(Number(termYears) * 12) || 0,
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
      if (s.pendingRaise && s.t >= s.pendingRaise.due) { // the announced equity raise completes
        s.raises = (s.raises || 0) + 1;
        const pr = s.pendingRaise, f = s.fin, issue = f.price * (1 - pr.disc), net = pr.amount * (1 - C.equityRaise.cost);
        f.shares += pr.amount / issue;
        f.equity += net;
        s.pendingRaise = null;
        ctx.notes.push('Equity raise completed: £' + pr.amount.toFixed(0) + 'm at £' + issue.toFixed(2) + ' a share (' + (pr.disc * 100).toFixed(0) + '% below the market price), £' + net.toFixed(1) + 'm after costs.');
      }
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
      if (!s.over && s.term > 0 && s.t >= s.term) {
        s.over = { completed: true, reason: 'Term complete', detail: 'Your ' + (s.term / 12) + '-year term as chief executive has ended.' };
      }
      return rec;
    },

    /** The calendar date (year, month index) of month number t since the start. */
    dateAt(s, t) { const m0 = C.start.month + t; return { y: C.start.year + Math.floor(m0 / 12), m: m0 % 12 }; },

    /** Notices from scripted injects wait for the player; a new run clears them. */
    ackNotices(s) { if (s.scen) s.scen.unseen = []; },

    /** What the emergency actions allow right now (they are off unless the profile enables them). */
    emergencyStatus(s) {
      const em = C.emergency, S = NS.helpers.scenState(s);
      const injected = S.fired.length > 0, year = s.date.y;
      const top = { enabled: !!em.topUp.enabled, available: false, reason: '', options: [], bought: s.rein.topUp || null };
      if (top.enabled) {
        if (s.over) top.reason = 'The game has ended.';
        else if (em.topUp.afterInject && !injected) top.reason = 'Reinsurers will only quote emergency cover once something has happened.';
        else if (s.rein.topUp) top.reason = 'You have already bought emergency cover this year.';
        else { top.available = true; top.options = em.topUp.limits.map((lim) => ({ lim, price: NS.modules.reinsurance.topUpPrice(s, lim) })); }
      }
      const lockLeft = s.divLockUntil !== undefined ? Math.max(0, s.divLockUntil - s.t) : 0;
      const div = { enabled: !!em.dividendSuspend.enabled, available: false, reason: '', lockLeft, lockMonths: em.dividendSuspend.lockMonths, penalty: em.dividendSuspend.pricePenalty };
      if (div.enabled) {
        if (s.over) div.reason = 'The game has ended.';
        else if (lockLeft > 0) div.reason = 'Dividends are already suspended for ' + lockLeft + ' more month' + (lockLeft > 1 ? 's' : '') + '.';
        else div.available = true;
      }
      return { top, div, year };
    },

    /** Buy emergency catastrophe cover (£m of extra limit) for the rest of the calendar year. Returns { ok, message }. */
    buyTopUp(s, lim) {
      const st = Engine.emergencyStatus(s).top;
      if (!st.enabled) return { ok: false, message: 'Emergency cover is not available in this game.' };
      if (!st.available) return { ok: false, message: st.reason };
      const opt = st.options.find((o) => o.lim === lim);
      if (!opt) return { ok: false, message: 'That amount is not on offer.' };
      s.rein.topUp = { lim, price: opt.price, t: s.t };
      s.rein.topUpDue = opt.price; // charged at the next monthly close
      s.log.push({ t: s.t, label: label(s.date), text: 'Bought £' + lim + 'm of emergency catastrophe cover for the rest of ' + s.date.y + ' for £' + opt.price.toFixed(1) + 'm.' });
      return { ok: true, message: 'Bought £' + lim + 'm of emergency cover for £' + opt.price.toFixed(1) + 'm, payable at the next close. It runs to the end of the year.' };
    },

    /** Suspend dividends at once: the declared dividend is cancelled, none can be paid for lockMonths, and the share price carries a distress discount meanwhile. */
    suspendDividend(s) {
      const st = Engine.emergencyStatus(s).div;
      if (!st.enabled) return { ok: false, message: 'Suspending the dividend is not an option in this game.' };
      if (!st.available) return { ok: false, message: st.reason };
      s.divLockUntil = s.t + st.lockMonths; s.policy.dividendQ = 0; s.divDeclared = 0;
      s.log.push({ t: s.t, label: label(s.date), text: 'Suspended the dividend for ' + st.lockMonths + ' months.' });
      return { ok: true, message: 'Dividend suspended for ' + st.lockMonths + ' months. Investors will mark the share price down by about ' + (st.penalty * 100).toFixed(0) + '% while it lasts.' };
    },

    /** Is the reinsurance renewal window open? At the very start, and while December is the next month to play. */
    reinWindowOpen(s) { return s.t === 0 || s.date.m === 11; },

    /**
     * How many months a run should cover. mode: '1' next month, 'q' to quarter end, 'y' to year end.
     * A run that would carry on through December stops with December still to play, so the reinsurance window is never skipped.
     */
    runMonths(s, mode) {
      const m = s.date.m;
      let n = mode === '1' ? 1 : mode === 'q' ? 3 - (m % 3) : 12 - m;
      if (m < 11 && m + n > 11) n = 11 - m;
      if (C.scenario) { // a run also stops after any month that brings a scripted inject, so the player can respond before it carries on
        const S = NS.helpers.scenState(s);
        const due = C.scenario.injects.filter((i) => S.fired.indexOf(i.id) < 0 && i.at >= s.t && i.at < s.t + n).map((i) => i.at);
        if (due.length) n = Math.min(n, Math.min.apply(null, due) - s.t + 1);
      }
      if (s.term > 0) n = Math.min(n, s.term - s.t);
      return Math.max(1, n);
    },

    /** The expansion on offer, if any: its status ('early', 'open', 'launched' or 'lapsed') and what it would involve. */
    expansionOffer(s) {
      const ex = C.expansion;
      if (!ex) return null;
      const P = s.prod[ex.product], cfg = C.products[ex.product];
      const status = P.live ? 'launched' : s.t < ex.fromMonth ? 'early' : s.t < ex.toMonth ? 'open' : 'lapsed';
      const gwp = cfg.policies0 * cfg.price0 / 1e6;
      // Rough capital need at full size: premium and reserve risk, before diversification with the other lines.
      const capital = 3 * Math.sqrt(Math.pow(cfg.sigmaPrem * gwp, 2) + Math.pow(cfg.sigmaRes * 0.6 * gwp, 2));
      return { status, product: ex.product, name: cfg.name, headline: ex.headline, blurb: ex.blurb, gwp, startGwp: ex.startShare * gwp, setupCost: ex.setupCost, capital,
        opensIn: Math.max(0, ex.fromMonth - s.t), closesIn: Math.max(0, ex.toMonth - s.t), perils: cfg.perils };
    },

    /** Launch the expansion line (once, inside its window). Returns { ok, message }. */
    launchLine(s) {
      const o = Engine.expansionOffer(s);
      if (!o) return { ok: false, message: 'There is no new line on offer.' };
      if (s.over) return { ok: false, message: 'The game has ended.' };
      if (o.status === 'launched') return { ok: false, message: o.name + ' is already running.' };
      if (o.status !== 'open') return { ok: false, message: o.status === 'early' ? 'The opportunity opens in ' + o.opensIn + ' months.' : 'The window for this opportunity has closed.' };
      const ex = C.expansion, cfg = C.products[ex.product], P = s.prod[ex.product], inf = s.market.infl[ex.product];
      P.live = true;
      P.policies = ex.startShare * cfg.policies0;
      P.pf = s.market.price[ex.product];
      P.upr = 0.5 * P.policies * P.pf / 1e6;
      P.mix = 1; P.mixPrior = 1; P.retention = cfg.ret0; P.setupLeft = 12; P.launchedAt = s.t;
      inf.assumed = inf.idx; // the actuaries start from the cost levels of the day
      s.tri[ex.product] = [];
      s.log.push({ t: s.t, label: label(s.date), text: 'Launched ' + cfg.name + ' with ' + Math.round(P.policies).toLocaleString('en-GB') + ' policies; set-up costs of £' + ex.setupCost.toFixed(0) + 'm over the first year.' });
      return { ok: true, message: 'Launched ' + cfg.name + '. Set its prices and appetite under its own tab.' };
    },

    /** Total shareholder return since the start of the game. */
    tsr(s) { return (s.fin.price + s.fin.cumDivPS) / s.fin.price0 - 1; },

    /** Terms a raise would get today: discount (wider when coverage is weak), delay, costs and any cooldown or pending raise. */
    raiseQuote(s) {
      const q = C.equityRaise, cov = s.cap ? s.cap.cov : 1.7;
      const since = s.lastRaise === undefined ? Infinity : s.t - s.lastRaise;
      return {
        disc: Math.min(q.maxDiscount, q.baseDiscount + q.discountSlope * Math.max(0, q.discountRefCov - cov)),
        delay: q.delay, cost: q.cost, cov,
        cooldownLeft: Math.max(0, q.cooldown - since),
        pending: s.pendingRaise || null,
      };
    },

    /**
     * Announce a raise of new equity. It is not instant: the money arrives `delay` months later (see step), issued at a discount to the
     * share price that widens when coverage is weak at the time of announcement. Returns { ok, message }.
     */
    raiseCapital(s, amount) {
      amount = Math.max(0, Number(amount) || 0);
      if (!amount) return { ok: false, message: 'Enter an amount to raise.' };
      if (s.over) return { ok: false, message: 'The game has ended.' };
      const q = Engine.raiseQuote(s);
      if (q.pending) return { ok: false, message: 'A raise of £' + q.pending.amount.toFixed(0) + 'm is already on its way.' };
      if (q.cooldownLeft > 0) return { ok: false, message: 'Investors need time: you can raise again in ' + q.cooldownLeft + ' month' + (q.cooldownLeft > 1 ? 's' : '') + '.' };
      s.pendingRaise = { amount, due: s.t + q.delay, disc: q.disc, announced: s.t };
      s.lastRaise = s.t;
      s.log.push({ t: s.t, label: label(s.date), text: 'Announced a £' + amount.toFixed(0) + 'm equity raise at a ' + (q.disc * 100).toFixed(0) + '% discount; funds arrive in ' + q.delay + ' months.' });
      return { ok: true, message: 'Announced a £' + amount.toFixed(0) + 'm raise at a ' + (q.disc * 100).toFixed(0) + '% discount. Funds arrive in ' + q.delay + ' months.' };
    },

    summary(s) {
      const f = s.fin;
      return {
        seed: s.seed, profile: s.profile || 'default', started: s.started, months: s.t, end: label(s.date), term: s.term / 12,
        tsr: Engine.tsr(s), price: f.price, price0: f.price0, equity: f.equity, cov: s.cap.cov,
        cumDivPS: f.cumDivPS, completed: !!(s.over && s.over.completed), over: s.over && !s.over.completed ? s.over.reason : null,
        profit: s.history.reduce((a, h) => a + h.profit, 0),
      };
    },

    /** End-of-game report: headline return, grade and the year-by-year story. */
    scorecard(s) {
      const H = s.history, f = s.fin, n = Math.max(1, H.length), tsr = Engine.tsr(s);
      const annual = Math.pow(Math.max(0.0001, 1 + tsr), 12 / n) - 1;
      const failed = !!(s.over && !s.over.completed);
      let grade = C.scoring.belowGrade;
      C.scoring.grades.some((g) => { if (annual >= g[0]) { grade = g[1]; return true; } return false; });
      if (failed) grade = 'Game over';
      const years = [];
      for (let y = 0; y * 12 < H.length; y++) {
        const h = H.slice(y * 12, y * 12 + 12), sum = (fn) => h.reduce((a, x) => a + fn(x), 0), nep = sum((x) => x.nep);
        const eq0 = y === 0 ? C.equity0 : H[y * 12 - 1].equity;
        years.push({ year: h[0].y, profit: sum((x) => x.profit), cr: nep > 0 ? sum((x) => x.cr * x.nep) / nep : 0, roe: sum((x) => x.profit) / eq0, div: sum((x) => x.div), cov: h[h.length - 1].cov, months: h.length });
      }
      const nepAll = H.reduce((a, x) => a + x.nep, 0);
      const best = years.reduce((a, y) => (!a || y.profit > a.profit ? y : a), null), worst = years.reduce((a, y) => (!a || y.profit < a.profit ? y : a), null);
      let stress = null;
      if (C.scenario) {
        const S = NS.helpers.scenState(s);
        if (S.firstAt !== null && H.length > S.firstAt) {
          const win = H.slice(S.firstAt), low = win.reduce((a, x) => (x.cov < a.cov ? x : a), win[0]);
          stress = { title: C.scenario.title || 'Stress test', from: win[0].label, covBefore: S.firstAt > 0 ? H[S.firstAt - 1].cov : null, minCov: low.cov, minLabel: low.label,
            injects: S.hist.map((h) => ({ title: h.title, label: Engine.label(Engine.dateAt(s, h.t)) })), passed: !(s.over && !s.over.completed) && low.cov >= C.solvency.red,
            floorBreached: low.cov < C.solvency.red };
        }
      }
      return {
        stress, months: H.length, tsr, annual, grade, failed, completed: !!(s.over && s.over.completed), price: f.price, price0: f.price0, divPS: f.cumDivPS,
        profit: H.reduce((a, x) => a + x.profit, 0), avgCR: nepAll > 0 ? H.reduce((a, x) => a + x.cr * x.nep, 0) / nepAll : 0,
        avgROE: years.length ? years.reduce((a, y) => a + y.roe, 0) / years.length : 0, minCov: H.reduce((a, x) => Math.min(a, x.cov), 9),
        amberMonths: H.filter((x) => x.cov < C.solvency.amber).length, raises: s.raises || 0, fines: s.reg.fines, incidents: s.reg.incidents,
        best, worst, years,
      };
    },
  };

  NS.Engine = Engine;
})(typeof globalThis !== 'undefined' ? globalThis : this);
