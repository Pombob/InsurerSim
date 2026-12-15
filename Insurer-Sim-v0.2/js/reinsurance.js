/*
 * Reinsurance module: quota share (cedes a % of premium and claims) and a catastrophe excess-of-loss layer.
 * Terms are chosen in the December renewal window and take effect on 1 January.
 */
(function (root) {
  'use strict';
  const NS = root.InsurerSim, R = NS.R, C = NS.Config;
  NS.modules = NS.modules || {};

  const rolFor = (s, ret, lim) => C.reins.rolBase * C.reins.retFactor[ret] * C.reins.limFactor[lim] * s.market.rolIdx;

  NS.modules.reinsurance = {
    id: 'reinsurance',
    rolFor,

    init(s) {
      const r = C.reins;
      const upr = C.keys.reduce((a, k) => a + s.prod[k].upr, 0);
      s.rein = {
        active: { qs: r.qs0, ret: r.ret0, lim: r.lim0, rol: rolFor(s, r.ret0, r.lim0) },
        riUPR: r.qs0 * upr,
        recYTD: 0,
      };
    },

    /** Called in January (and at the very start): pending choices become the live contract. */
    renew(s) {
      const p = s.policy.reins;
      s.rein.active = { qs: p.qs, ret: p.ret, lim: p.lim, rol: rolFor(s, p.ret, p.lim) };
      s.rein.recYTD = 0;
    },

    /** Recovery on one gross catastrophe event, after the quota share. */
    recovery(s, grossLoss) {
      const a = s.rein.active;
      const net = grossLoss * (1 - a.qs);
      const cap = Math.max(0, 2 * a.lim - s.rein.recYTD); // one reinstatement
      const rec = Math.min(a.lim, Math.max(0, net - a.ret), cap);
      s.rein.recYTD += rec;
      // A big market loss hardens next year's reinsurance prices.
      s.market.rolIdx += 0.05 * Math.min(4, grossLoss / (2 * a.ret));
      return { rec, reinst: rec * a.rol };
    },

    step(s, ctx) {
      const a = s.rein.active;
      const written = C.keys.reduce((a, k) => a + ctx.u[k].written, 0);
      const earned = C.keys.reduce((a, k) => a + ctx.u[k].earned, 0);
      const uprNow = C.keys.reduce((a, k) => a + s.prod[k].upr, 0);
      const uprPrev = uprNow - (written - earned);
      const rho = uprPrev > 0 ? s.rein.riUPR / uprPrev : 0;
      const cededEarned = rho * earned;
      const cededWritten = a.qs * written;
      s.rein.riUPR += cededWritten - cededEarned;
      ctx.re = {
        cededWritten, cededEarned,
        commission: C.reins.qsCommission * cededEarned,
        catPrem: a.lim * a.rol / 12,
        reinstPrem: ctx.cl.reinst,
      };
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
