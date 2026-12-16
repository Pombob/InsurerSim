/*
 * Finance module: monthly P&L, tax, dividends, balance sheet and share price.
 * Simplification: equity is rolled forward from profit, and invested assets are the balancing item
 * (equity + liabilities - reinsurance assets), rather than a full double-entry ledger.
 */
(function (root) {
  'use strict';
  const NS = root.InsurerSim, R = NS.R, C = NS.Config;
  const KEYS = C.keys;
  NS.modules = NS.modules || {};

  function reservesNow(s) {
    let gross = 0, ceded = 0;
    KEYS.forEach((k) => {
      const pat = C.products[k].pattern;
      s.cohorts[k].forEach((co) => {
        const rs = co.booked - co.paid;
        const c = pat[Math.max(0, Math.min(co.age - 1, pat.length - 1))];
        gross += rs; ceded += rs * co.qs + co.catRec * (1 - c);
      });
    });
    return { gross, ceded };
  }

  function rebalance(s) {
    const f = s.fin;
    f.upr = KEYS.reduce((a, k) => a + s.prod[k].upr, 0);
    f.riUPR = s.rein.riUPR;
    f.investments = f.equity + C.subDebt + f.grossRes + f.upr + f.otherLiab - f.riRes - f.riUPR;
  }

  NS.modules.finance = {
    id: 'finance',
    reservesNow,

    init(s) {
      const rs = reservesNow(s);
      s.fin = {
        equity: C.equity0, shares: C.shares0, cumDivPS: 0, otherLiab: C.otherLiab0,
        grossRes: rs.gross, riRes: rs.ceded, upr: 0, riUPR: 0, investments: 0,
        nepQ: {}, profitQ: [],
      };
      KEYS.forEach((k) => { s.fin.nepQ[k] = []; });
      s.divDeclared = s.policy.dividendQ;
      rebalance(s);
      s.fin.price0 = s.fin.price = s.fin.equity / s.fin.shares;
      KEYS.forEach((k) => {
        const cfg = C.products[k];
        const m = C.dormant.indexOf(k) >= 0 ? 0 : cfg.policies0 * cfg.price0 / 12 / 1e6 * (1 - NS.helpers.qsOf(null, k));
        for (let i = 0; i < 12; i++) s.fin.nepQ[k].push(m);
      });
    },

    step(s, ctx) {
      const f = s.fin, u = ctx.u, cl = ctx.cl, re = ctx.re, inv = ctx.inv, month = s.date.m, r = s.rng;
      const sum = (field) => KEYS.reduce((a, k) => a + u[k][field], 0);
      const earned = sum('earned');
      const written = sum('written');
      const nep = earned - re.cededEarned;
      const netInc = cl.grossInc - cl.cededInc;
      const acq = sum('acq'), mkt = sum('mkt');
      const oh = sum('oh'), levy = sum('levy');
      const expenses = acq + mkt + oh + levy + cl.lae - re.commission;
      const reinsCost = re.catPrem + re.reinstPrem + re.schemeCost + re.topUpPrem + re.reinsLoss;
      const uw = nep - netInc - expenses - reinsCost;
      const interest = C.subDebt * C.subDebtRate / 12;
      const pretax = uw + inv.income - interest - ctx.reg.cost;
      const tax = pretax * C.taxRate;
      const profit = pretax - tax;

      // Dividends at quarter end, if the PRA would be comfortable: coverage must stay above amber now, and above floor + stress after paying.
      let div = 0;
      const qEnd = [2, 5, 8, 11].indexOf(month) >= 0;
      const locked = s.divLockUntil !== undefined && s.t < s.divLockUntil; // dividends suspended by management (see Engine.suspendDividend)
      // With declaredAhead the dividend paid is the one set a quarter earlier, so a change only bites a quarter later.
      const lagged = C.dividend.declaredAhead;
      const due = lagged ? (s.divDeclared === undefined ? s.policy.dividendQ : s.divDeclared) : s.policy.dividendQ;
      if (qEnd && locked) {
        if (due > 0 || s.policy.dividendQ > 0) ctx.notes.push('Dividends are suspended until ' + NS.Engine.label(NS.Engine.dateAt(s, s.divLockUntil)) + ': nothing was paid this quarter.');
      } else if (qEnd && due > 0) {
        const cov = s.cap ? s.cap.cov : 9, req = due;
        const allowed = s.cap && s.cap.headroom !== undefined ? Math.max(0, s.cap.headroom + profit) : req;
        if (cov < C.solvency.amber) ctx.notes.push('Dividend of £' + req.toFixed(0) + 'm withheld: Solvency UK coverage is below the ' + (C.solvency.amber * 100).toFixed(0) + '% the PRA expects before distributions.');
        else {
          div = Math.min(req, allowed, Math.max(0, f.equity + profit));
          if (div < req - 1e-9) ctx.notes.push('PRA dividend assessment: you asked to pay £' + req.toFixed(0) + 'm but only £' + div.toFixed(0) + 'm was allowed. After the payment and a bad year the PRA wants coverage to stay above ' + ((C.pra.divFloor + C.pra.divStress) * 100).toFixed(0) + '%.');
        }
      }
      if (qEnd) s.divDeclared = locked ? 0 : s.policy.dividendQ; // declared now, for payment at the next quarter end
      f.equity += profit - div;
      f.cumDivPS += div / f.shares;

      f.grossRes = cl.grossRes; f.riRes = cl.cededRes;
      f.otherLiab = C.otherLiab0 * Math.max(0.5, earned * 12 / C.openingGWP);
      rebalance(s);

      KEYS.forEach((k) => { f.nepQ[k].push(u[k].earned * (1 - re.rhoBy[k])); f.nepQ[k].shift(); });

      // Share price: moves toward book value x justified price-to-book (from return on equity).
      f.profitQ.push(profit); if (f.profitQ.length > 24) f.profitQ.shift();
      // Trailing 24-month return on equity; early on, missing months are padded with a typical 9% so one month cannot swing the price.
      const padMonths = 24 - f.profitQ.length;
      const roe = (f.profitQ.reduce((a, b) => a + b, 0) + padMonths * f.equity * 0.09 / 12) / 24 * 12 / f.equity;
      // Franchise value: a growing book is worth more than a shrinking one, all else equal.
      let gterm = 0;
      if (s.history.length >= 12) {
        const pol = (h) => KEYS.reduce((a, k) => a + h.policies[k] * C.products[k].price0, 0); // volume at constant prices, so a new, larger-ticket line counts for what it is
        const g = pol(s.history[s.history.length - 1]) / pol(s.history[s.history.length - 12]) - 1;
        gterm = C.valuation.growthWeight * R.clamp(g, -C.valuation.growthClamp, C.valuation.growthClamp);
      }
      // Earnings volatility: how far monthly profit swings (annualised) relative to equity. Investors pay less for lumpy earnings, and so do rating agencies.
      let volRatio = 0;
      if (f.profitQ.length >= 12) {
        const mu = f.profitQ.reduce((a, b) => a + b, 0) / f.profitQ.length;
        const sdm = Math.sqrt(f.profitQ.reduce((a, b) => a + (b - mu) * (b - mu), 0) / f.profitQ.length);
        volRatio = sdm * Math.sqrt(12) / Math.max(1, f.equity);
      }
      f.volRatio = volRatio;
      const volPen = C.valuation.volWeight * Math.max(0, volRatio - C.valuation.volRef);
      const pb = R.clamp(1 + 2 * (roe - C.coe) + gterm - volPen, 0.7, 1.6);
      const cov = s.cap ? s.cap.cov : 1.7;
      const solvPen = R.clamp(0.7 + (cov - 1.0), 0.5, 1);
      const sigPen = s.divLockUntil !== undefined && s.t < s.divLockUntil ? C.emergency.dividendSuspend.pricePenalty : 0; // a suspended dividend reads as distress
      const target = pb * solvPen * (1 - sigPen) * f.equity / f.shares;
      f.price = Math.max(0.01, f.price + 0.18 * (target - f.price) + 0.012 * f.price * R.normal(r));

      ctx.fin = { earned, written, nep, netInc, expenses, reinsCost, uw, invIncome: inv.income, interest, regCost: ctx.reg.cost, pretax, tax, profit, div, roe, pb, volRatio,
        acq, mkt, oh, levy, lae: cl.lae, commission: re.commission };
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
