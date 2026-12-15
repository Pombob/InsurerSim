/* Seeded random numbers. State lives in a plain object so a game can be saved and resumed exactly. */
(function (root) {
  'use strict';
  const NS = (root.InsurerSim = root.InsurerSim || {});

  const R = {
    make(seed) { return { a: (seed >>> 0) || 1 }; },

    next(r) {
      r.a = (r.a + 0x6D2B79F5) | 0;
      let t = Math.imul(r.a ^ (r.a >>> 15), 1 | r.a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },

    normal(r) {
      let u = 0;
      while (u === 0) u = R.next(r);
      const v = R.next(r);
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },

    poisson(r, lam) {
      if (lam <= 0) return 0;
      if (lam > 30) return Math.max(0, Math.round(lam + Math.sqrt(lam) * R.normal(r)));
      const L = Math.exp(-lam);
      let k = 0, p = 1;
      do { k++; p *= R.next(r); } while (p > L);
      return k - 1;
    },

    /** Lognormal draw with a given MEAN (not median) and log-sd sigma. */
    lognormalMean(r, mean, sigma) {
      return mean * Math.exp(sigma * R.normal(r) - 0.5 * sigma * sigma);
    },

    /** Sum of n lognormal draws (normal approximation when n is large, to keep it fast). */
    sumLognormal(r, n, mean, sigma) {
      if (n <= 0) return 0;
      if (n <= 12) {
        let t = 0;
        for (let i = 0; i < n; i++) t += R.lognormalMean(r, mean, sigma);
        return t;
      }
      const cv = Math.sqrt(Math.exp(sigma * sigma) - 1);
      return Math.max(0, n * mean + Math.sqrt(n) * mean * cv * R.normal(r));
    },

    clamp(x, lo, hi) { return Math.min(hi, Math.max(lo, x)); },
  };

  NS.R = R;
})(typeof globalThis !== 'undefined' ? globalThis : this);
