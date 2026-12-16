/*
 * Reinsurance module: quota share (cedes a % of premium and claims) and a catastrophe excess-of-loss layer.
 * Terms are chosen in the December renewal window and take effect on 1 January.
 */
(function (root) {
  'use strict';
  const NS = root.InsurerSim, R = NS.R, C = NS.Config;
  NS.modules = NS.modules || {};

  /** Ceded share for each scheme peril, from the chosen level indexes (Flood Re). */
  const schemeCedes = (levels) => {
    const out = {};
    Object.keys(C.perils).forEach((pk) => {
      const sc = C.perils[pk].scheme;
      if (sc) out[pk] = sc.levels[levels && levels[pk] !== undefined ? levels[pk] : sc.default].cede;
    });
    return out;
  };

  const rolFor = (s, ret, lim) => C.reins.rolBase * C.reins.retFactor[ret] * C.reins.limFactor[lim] * s.market.rolIdx * (s.rating ? C.rating.grades[s.rating.idx].rol : 1); // a weaker rating makes cover dearer

  /** Catastrophe limit in force: the annual layer plus any emergency top-up bought this year. */
  const limNow = (s) => s.rein.active.lim + (s.rein.topUp ? s.rein.topUp.lim : 0);

  /** One-off price of an emergency top-up of `lim` (£m): today's market rate on line, with no discount for the part of the year already gone, times the emergency mark-up. */
  const topUpPrice = (s, lim) => lim * rolFor(s, s.rein.active.ret, C.reins.limOptions.filter((x) => x > 0)[0] || 100) * C.emergency.topUp.priceMult;

  NS.modules.reinsurance = {
    id: 'reinsurance',
    rolFor, schemeCedes, limNow, topUpPrice,

    /** Indicative annual premium (positive) or saving (negative) against the standard level, and the expected gross annual loss it applies to, for ceding `cede` of peril pk. */
    schemeIndication(s, pk, cede) {
      const pe = C.perils[pk], cede0 = pe.scheme.levels[pe.scheme.default].cede;
      let expLoss = 0;
      C.keys.forEach((k) => {
        const cfg = C.products[k];
        if (!NS.helpers.isLive(s, k) || (cfg.cededPerils || []).indexOf(pk) < 0) return;
        const pp = NS.helpers.perilPP(cfg, pk, 0) * s.prod[k].policies * s.market.infl[k].idx / 1e6;
        expLoss += pp * pe.prob.reduce((a, b) => a + b, 0);
      });
      return { cost: (cede - cede0) * expLoss * (1 + pe.scheme.load), expLoss };
    },

    init(s) {
      const r = C.reins;
      const upr = C.keys.reduce((a, k) => a + s.prod[k].upr, 0);
      s.rein = {
        active: { qs: r.qs0, ret: r.ret0, lim: r.lim0, rol: rolFor(s, r.ret0, r.lim0), scheme: schemeCedes(null) },
        riUPR: C.keys.reduce((a, k) => a + NS.helpers.qsOf(null, k) * s.prod[k].upr, 0),
        recYTD: 0,
      };
    },

    /** Called in January (and at the very start): pending choices become the live contract. */
    renew(s) {
      const p = s.policy.reins;
      s.rein.active = { qs: p.qs, ret: p.ret, lim: p.lim, rol: rolFor(s, p.ret, p.lim), scheme: schemeCedes(p.scheme) };
      s.rein.recYTD = 0;
      s.rein.topUp = null; // emergency cover lasts for the calendar year it was bought in
    },

    /** Recovery on one gross catastrophe event, after the quota share. */
    recovery(s, grossLoss, afterQS) {
      const a = s.rein.active;
      const net = afterQS === undefined ? grossLoss * (1 - a.qs) : afterQS; // afterQS: the loss left after each line's quota share
      const lim = limNow(s);
      const cap = Math.max(0, 2 * lim - s.rein.recYTD); // one reinstatement
      const rec = Math.min(lim, Math.max(0, net - a.ret), cap);
      s.rein.recYTD += rec;
      // A big market loss hardens next year's reinsurance prices.
      s.market.rolIdx += 0.05 * Math.min(4, grossLoss / (2 * a.ret));
      return { rec, reinst: rec * a.rol };
    },

    step(s, ctx) {
      const a = s.rein.active;
      const written = C.keys.reduce((a, k) => a + ctx.u[k].written, 0);
      const earned = C.keys.reduce((a, k) => a + ctx.u[k].earned, 0);
      // Share of unearned premium ceded: lines with their own fixed cession keep it; the account-wide quota share takes up the rest of the ceded balance.
      const H = NS.helpers;
      let fixedUPR = 0, varUPR = 0;
      C.keys.forEach((k) => { const u = s.prod[k].upr - (ctx.u[k].written - ctx.u[k].earned); if (C.products[k].qsFixed !== undefined) fixedUPR += C.products[k].qsFixed * u; else varUPR += u; });
      const rhoVar = varUPR > 0 ? Math.min(1, Math.max(0, (s.rein.riUPR - fixedUPR) / varUPR)) : 0;
      const rhoBy = {};
      let cededEarned = 0, cededWritten = 0;
      C.keys.forEach((k) => {
        rhoBy[k] = C.products[k].qsFixed !== undefined ? C.products[k].qsFixed : rhoVar;
        cededEarned += rhoBy[k] * ctx.u[k].earned;
        cededWritten += H.qsOf(s, k) * ctx.u[k].written;
      });
      const rho = earned > 0 ? cededEarned / earned : 0;
      s.rein.riUPR += cededWritten - cededEarned;
      // Industry-scheme premium (Flood Re): the cost of ceding more (or the saving from ceding less) than the standard level, which is already priced into the market.
      let schemeCost = 0;
      C.keys.forEach((k) => {
        if (!NS.helpers.isLive(s, k)) return;
        const cfg = C.products[k];
        (cfg.cededPerils || []).forEach((pk) => {
          const pe = C.perils[pk];
          if (!pe.scheme) return;
          const cede0 = pe.scheme.levels[pe.scheme.default].cede;
          const exp = s.prod[k].policies * NS.helpers.perilPP(cfg, pk, 0) * pe.prob[s.date.m] * s.market.infl[k].idx / 1e6; // expected gross loss this month
          schemeCost += (a.scheme[pk] - cede0) * exp * (1 + pe.scheme.load);
        });
      });
      ctx.re = {
        schemeCost, rhoBy,
        cededWritten, cededEarned,
        commission: C.reins.qsCommission * cededEarned,
        catPrem: a.lim * a.rol / 12,
        topUpPrem: s.rein.topUpDue || 0, // the one-off premium for an emergency top-up bought since the last close
        reinsLoss: (ctx.scen && ctx.scen.reinsLoss) || 0, // recoveries written off after a reinsurance dispute (scripted)
        reinstPrem: ctx.cl.reinst,
      };
      s.rein.topUpDue = 0;
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
