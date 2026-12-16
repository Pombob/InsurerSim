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
      s.reg = { fcaScore: C.fca.startScore, complaints: 100, fairValueFloor: C.fca.fairValueFloor, lrTTM: null, fines: 0, incidents: 0, review: false };
    },

    step(s, ctx) {
      const g = s.reg, r = s.rng, F = C.fca;
      const hAvg = C.keys.reduce((a, k) => a + s.policy[k].handling, 0) / C.keys.length;
      g.complaints = 100 * Math.pow(hAvg, -1.5);
      g.lrTTM = lossRatioTTM(s);

      let pts = 0;
      if (g.lrTTM !== null) pts += Math.max(0, (F.fairValueFloor - g.lrTTM) * 100) * F.fairValueWeight; // poor value for customers
      pts += Math.max(0, F.handlingFloor - hAvg) * F.handlingWeight; // under-investing in claims handling
      g.fcaScore = R.clamp(g.fcaScore * F.decay + pts, 0, 100);

      let cost = 0;
      ctx.reg = { cost: 0, notes: [] };
      if (g.fcaScore > F.reviewScore) {
        cost += F.reviewCostPM; // supervision and remediation work
        if (!g.review) { g.review = true; ctx.notes.push('The FCA has opened a review of your conduct (score ' + g.fcaScore.toFixed(0) + '/100): fair value and claims handling are under scrutiny, and supervision costs rise.'); }
      } else if (g.review && g.fcaScore < F.reviewScore - 10) { g.review = false; ctx.notes.push('The FCA has closed its review.'); }
      if (g.fcaScore > F.enforceScore && R.next(r) < F.enforceProb) {
        const fine = F.fineMin + F.fineRange * R.next(r), redress = F.redressMin + F.redressRange * R.next(r);
        cost += fine + redress;
        g.fines += fine; g.fcaScore = F.scoreAfterFine;
        ctx.notes.push('FCA enforcement outcome: fine £' + fine.toFixed(1) + 'm plus customer redress £' + redress.toFixed(1) + 'm (Consumer Duty failings).');
      }
      if (R.next(r) < F.incidentProb) {
        const inc = F.incidentMin + F.incidentRange * R.next(r);
        cost += inc; g.incidents += 1;
        ctx.notes.push('Operational incident (systems outage / cyber event) cost £' + inc.toFixed(1) + 'm.');
      }
      if (ctx.scen && ctx.scen.opLoss > 0) { // a scripted operational loss (a cyber outage in a stress test)
        cost += ctx.scen.opLoss; g.incidents += 1;
        ctx.notes.push('Operational loss from the outage: £' + ctx.scen.opLoss.toFixed(1) + 'm of recovery work, overtime and lost business.');
      }
      ctx.reg.cost = cost;
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
