/* Market module: underwriting cycle, claims inflation, interest rates, reinsurance market, price-comparison prices. */
(function (root) {
  'use strict';
  const NS = root.InsurerSim, R = NS.R, C = NS.Config;
  const KEYS = C.keys;
  NS.modules = NS.modules || {};

  NS.modules.market = {
    id: 'market',

    init(s) {
      s.market = { bankRate: 0.0375, rolIdx: 1, costIdx: 1, cycle: {}, infl: {}, price: {} };
      KEYS.forEach((k) => {
        const cfg = C.products[k];
        s.market.cycle[k] = { A: 1.0, v: 0 };
        const lag0 = 1 / (1 + 0.69 * cfg.inflMean); // competitors normally trail claims costs by ~8 months
        s.market.infl[k] = { rate: cfg.inflMean, idx: 1, lag: lag0, lag0, assumed: 1 };
        s.market.price[k] = cfg.price0;
      });
    },

    step(s) {
      const m = s.market, r = s.rng;
      const zc = R.normal(r);
      const zi = R.normal(r), rhoI = C.correlation.inflation; // part of every line's inflation shock is shared across the whole market
      KEYS.forEach((k) => {
        const cfg = C.products[k], cy = m.cycle[k], inf = m.infl[k];
        // Claims inflation: mean-reverting annual rate.
        inf.rate = R.clamp(inf.rate + 0.06 * (cfg.inflMean - inf.rate) + 0.25 * cfg.inflVol * (Math.sqrt(rhoI) * zi + Math.sqrt(1 - rhoI) * R.normal(r)), -0.02, 0.2);
        inf.idx *= Math.pow(1 + inf.rate, 1 / 12);
        inf.lag += 0.12 * (inf.idx - inf.lag); // competitors reprice with a delay
        inf.assumed += 0.07 * (inf.idx - inf.assumed); // reserving/pricing assumptions lag too
        // Underwriting cycle: oscillator, pushed up when prices lag claims costs.
        // Only a surprise (gap above what normal inflation would create) pushes the market harder.
        const gap = inf.idx / inf.lag - 1 - 0.69 * cfg.inflMean;
        cy.v = 0.93 * cy.v - 0.010 * (cy.A - 1) + 0.08 * gap + 0.0035 * (0.6 * zc + 0.8 * R.normal(r));
        cy.A = R.clamp(cy.A + cy.v, 0.82, 1.22);
        m.price[k] = cfg.price0 * (inf.lag / inf.lag0) * cy.A;
      });
      m.bankRate = R.clamp(m.bankRate + 0.03 * (0.0325 - m.bankRate) + 0.0006 * R.normal(r), 0.005, 0.08);
      m.rolIdx = 1 + (m.rolIdx - 1) * 0.97;
      m.costIdx *= Math.pow(1.03, 1 / 12);
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
