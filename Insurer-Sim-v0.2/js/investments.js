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
      if (st.vol > 0.03 && R.next(s.rng) < 0.012) {
        ret -= 0.08 * (st.vol / 0.10);
        stress = true;
        ctx.notes.push('Markets sold off sharply; your investment portfolio fell in value.');
      }
      ctx.inv = { ret, income: assets * ret, assets, stress };
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
