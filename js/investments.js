/* Investments module: returns on the asset portfolio, depending on Bank Rate and the chosen strategy. */
(function (root) {
  'use strict';
  const NS = root.InsurerSim, R = NS.R, C = NS.Config;
  NS.modules = NS.modules || {};

  NS.modules.investments = {
    id: 'investments',

    step(s, ctx) {
      const st = C.invest[s.policy.invest];
      const assets = Math.max(0, s.fin.investments);
      let ret = (s.market.bankRate + st.spread) / 12 + (st.vol / Math.sqrt(12)) * R.normal(s.rng);
      let stress = false;
      if (st.crashProb > 0 && R.next(s.rng) < st.crashProb) {
        ret -= st.crash;
        stress = true;
        ctx.notes.push('Markets sold off sharply; your investment portfolio fell in value.');
      }
      const shock = ctx.scen ? ctx.scen.assetShock : 0; // a scripted market fall (see scenario.js), felt more by riskier portfolios
      if (shock) {
        ret -= shock * (st.shockBeta === undefined ? 1 : st.shockBeta);
        stress = true;
        ctx.notes.push('Market stress: bond spreads widened and share prices fell; your portfolio lost value.');
      }
      ctx.inv = { ret, income: assets * ret, assets, stress };
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
