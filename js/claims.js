/*
 * Claims & reserving module.
 *
 * Each month of accidents becomes a "cohort" with a hidden TRUE ultimate cost. Insurers don't know it yet:
 * the booked ultimate starts at the actuaries' expectation (using lagging inflation/mix assumptions) and moves
 * toward the truth as claims are paid. Moves flow through the P&L as reserve releases or strengthening.
 */
(function (root) {
  'use strict';
  const NS = root.InsurerSim, R = NS.R, C = NS.Config;
  const KEYS = C.keys;
  NS.modules = NS.modules || {};
  const H = () => NS.helpers;

  function expectedCatMonthly(cfg, k, expo, idx, month, s) {
    if (!cfg.perils.length) return 0;
    let t = 0;
    cfg.perils.forEach((p) => { t += H().perilPP(cfg, p, H().cedeFor(s, cfg, p)) * C.perils[p].prob[month]; });
    return expo * t * idx / 1e6;
  }

  NS.modules.claims = {
    id: 'claims',

    init(s) {
      s.cohorts = {};
      KEYS.forEach((k) => {
        s.cohorts[k] = [];
        const cfg = C.products[k], len = cfg.pattern.length;
        for (let a = 1; a < len; a++) {
          const month = (((C.start.month - a) % 12) + 12) % 12;
          const idx = Math.pow(1 + cfg.inflMean, -a / 12);
          const core = cfg.policies0 / 12 / 1e6 * idx *
            (cfg.attrFreq * cfg.attrSev * cfg.season[month] + cfg.largeFreq * cfg.largeMean);
          const cat = expectedCatMonthly(cfg, k, cfg.policies0, idx, month, s);
          const U = core + cat, c = cfg.pattern[a - 1];
          s.cohorts[k].push({
            acc: -a, age: a, priorCore: core, trueCore: core, trueCat: cat,
            paid: U * c, booked: U * (1 + s.policy.prudence * (1 - c)),
            qs: C.reins.qs0, catRec: 0,
          });
        }
      });
    },

    step(s, ctx) {
      const month = s.date.m, r = s.rng;
      const Hh = H();
      ctx.cl = { events: [], catGross: 0, catRec: 0, reinst: 0, cededInc: 0, cededRes: 0, grossInc: 0, paid: 0, grossRes: 0, lae: 0 };
      const act = s.rein.active;

      // Weather: each peril either happens this month or not, once for the whole market, and hits every line that lists it
      // (so one storm costs home, motor and commercial property together). The catastrophe cover then applies to the whole event.
      const catLoss = {}, catRecBy = {};
      KEYS.forEach((k) => { catLoss[k] = 0; catRecBy[k] = 0; });
      Object.keys(C.perils).forEach((pk) => {
        const pe = C.perils[pk], hit = KEYS.filter((k) => H().isLive(s, k) && C.products[k].perils.indexOf(pk) >= 0);
        if (!hit.length || R.next(r) >= pe.prob[month]) return;
        const z = Math.min(R.normal(r), pe.zmax === undefined ? Infinity : pe.zmax);
        const sev = Math.exp(pe.sigma * z - 0.5 * pe.sigma * pe.sigma) / 1e6;
        const lines = {};
        let total = 0;
        hit.forEach((k) => {
          const cfg = C.products[k];
          lines[k] = s.prod[k].policies * H().perilPP(cfg, pk, H().cedeFor(s, cfg, pk)) * s.market.infl[k].idx * sev;
          total += lines[k];
        });
        const rc = NS.modules.reinsurance.recovery(s, total);
        const nf = pe.nameFormat;
        const name = nf.prefix + nf.pool[Math.floor(R.next(r) * nf.pool.length)];
        ctx.cl.events.push({ peril: pk, name, gross: total, net: total * (1 - act.qs) - rc.rec, rec: rc.rec, lines });
        ctx.cl.reinst += rc.reinst;
        hit.forEach((k) => { catLoss[k] += lines[k]; catRecBy[k] += total > 0 ? rc.rec * lines[k] / total : 0; });
      });

      KEYS.forEach((k) => {
        if (!H().isLive(s, k)) { ctx.cl[k] = { inc: 0, incNew: 0, incDev: 0, paid: 0, res: 0, cInc: 0, cRes: 0, lae: 0, catGross: 0, catRec: 0 }; return; }
        const cfg = C.products[k], P = s.prod[k], pol = s.policy[k], inf = s.market.infl[k];
        const h = pol.handling, expo = P.policies, lk = Hh.leak(h);
        const attrBase = cfg.attrFreq * cfg.attrSev * cfg.season[month];
        const largeBase = cfg.largeFreq * cfg.largeMean;
        const per = (idx, mix) => expo / 12 / 1e6 * lk * idx * mix;

        const priorCore = per(inf.assumed, P.mixPrior) * (attrBase + largeBase);
        const trueAttr = per(inf.idx, P.mix) * attrBase * Math.exp(cfg.aggNoise * R.normal(r) - 0.5 * cfg.aggNoise * cfg.aggNoise);
        const nLarge = R.poisson(r, expo / 12 * cfg.largeFreq * P.mix);
        const trueLarge = R.sumLognormal(r, nLarge, cfg.largeMean * inf.idx * lk, cfg.largeSigma) / 1e6;

        const catGross = catLoss[k], catRec = catRecBy[k];

        s.cohorts[k].push({
          acc: s.t, age: 0, priorCore, trueCore: trueAttr + trueLarge, trueCat: catGross,
          paid: 0, booked: 0, qs: act.qs, catRec,
        });

        // Develop every cohort one step.
        const pat = cfg.pattern, len = pat.length, pru = s.policy.prudence;
        let inc = 0, incNew = 0, paid = 0, res = 0, cInc = 0, cRes = 0;
        const keep = [];
        s.cohorts[k].forEach((co) => {
          const c = pat[Math.min(co.age, len - 1)];
          const U = co.trueCore + co.trueCat;
          const paidCum = U * c;
          paid += paidCum - co.paid; co.paid = paidCum;
          const est = co.priorCore + c * (co.trueCore - co.priorCore) + co.trueCat;
          const booked = est * (1 + pru * (1 - c));
          const d = booked - co.booked; co.booked = booked;
          inc += d; cInc += d * co.qs;
          if (co.age === 0) { incNew += d; cInc += co.catRec; }
          const rs = booked - paidCum;
          res += rs; cRes += rs * co.qs + co.catRec * (1 - c);
          co.age += 1;
          if (c < 1) keep.push(co);
        });
        s.cohorts[k] = keep;

        const lae = inc * Hh.laeRate(cfg, h);
        ctx.cl[k] = { inc, incNew, incDev: inc - incNew, paid, res, cInc, cRes, lae, catGross, catRec };
        if (catGross > 0) { // a big weather loss firms up competitors' prices over the following months
          const prem = Math.max(1, P.policies * P.pf / 1e6);
          s.market.cycle[k].v += Math.min(C.catHardening.cap, C.catHardening.slope * catGross / prem);
        }
        ctx.cl.catGross += catGross; ctx.cl.catRec += catRec;
        ctx.cl.cededInc += cInc; ctx.cl.cededRes += cRes;
        ctx.cl.grossInc += inc; ctx.cl.paid += paid; ctx.cl.grossRes += res; ctx.cl.lae += lae;
      });
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
