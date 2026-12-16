/*
 * Regulation module: FCA conduct risk (Consumer Duty fair value, claims handling, complaints) and operational incidents.
 * Prudential (PRA / Solvency UK) rules live in capital.js.
 * Note there is no price-walking lever by design: renewal prices follow new-business prices, as the FCA's 2022 rules require.
 */
(function (root) {
  'use strict';
  const NS = root.InsurerSim, R = NS.R, C = NS.Config;
  NS.modules = NS.modules || {};

  /** Gross claims / gross earned premium over up to the last 12 months (null if no history yet). */
  function lossRatioTTM(s) {
    const h = s.history.slice(-12);
    if (h.length < 3) return null;
    let inc = 0, earned = 0;
    h.forEach((x) => { inc += x.grossInc; earned += x.earned; });
    return earned > 0 ? inc / earned : null;
  }

  NS.modules.regulation = {
    id: 'regulation',
    lossRatioTTM,

    init(s) {
      s.reg = { fcaScore: 20, complaints: 100, fairValueFloor: 0.55, lrTTM: null, fines: 0, incidents: 0 };
    },

    step(s, ctx) {
      const g = s.reg, r = s.rng;
      const hAvg = C.keys.reduce((a, k) => a + s.policy[k].handling, 0) / C.keys.length;
      g.complaints = 100 * Math.pow(hAvg, -1.5);
      g.lrTTM = lossRatioTTM(s);

      let pts = 0;
      if (g.lrTTM !== null) pts += Math.max(0, (0.60 - g.lrTTM) * 100) * 0.15; // poor value for customers
      pts += Math.max(0, 0.9 - hAvg) * 12; // under-investing in claims handling
      g.fcaScore = R.clamp(g.fcaScore * 0.97 + pts, 0, 100);

      let cost = 0;
      ctx.reg = { cost: 0, notes: [] };
      if (g.fcaScore > 65 && R.next(r) < 0.05) {
        const fine = 4 + 8 * R.next(r), redress = 8 + 20 * R.next(r);
        cost += fine + redress;
        g.fines += fine; g.fcaScore = 35;
        ctx.notes.push('FCA enforcement outcome: fine £' + fine.toFixed(1) + 'm plus customer redress £' + redress.toFixed(1) + 'm (Consumer Duty failings).');
      }
      if (R.next(r) < 0.004) {
        const inc = 3 + 9 * R.next(r);
        cost += inc; g.incidents += 1;
        ctx.notes.push('Operational incident (systems outage / cyber event) cost £' + inc.toFixed(1) + 'm.');
      }
      ctx.reg.cost = cost;
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
