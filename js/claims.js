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


  /* ---------- reserve triangle and actuarial range ----------
   * s.tri[k] = [ { ay, cum: [paid to the end of each development year], cur: paid so far, err: actuary's estimation error } ], one row per accident year.
   * The "actuaries" estimate each completed accident year's ultimate cost by chain ladder on the paid triangle, using development factors from the
   * triangle where there is data and the expected payout pattern where there is not. Their estimate carries an error that shrinks as years develop,
   * and the range around it is wide enough to cover the truth about 80% of the time. */
  const ayOf = (acc) => C.start.year + Math.floor((acc + C.start.month) / 12);
  const avgC = (cfg, j) => { // share of an accident year's ultimate paid by the end of development year j (accident months weighted by their seasonal claims)
    const pat = cfg.pattern;
    let a = 0, w = 0;
    for (let m = 0; m < 12; m++) { a += cfg.season[m] * pat[Math.min(12 * j + (11 - m), pat.length - 1)]; w += cfg.season[m]; }
    return a / w;
  };
  const sdFrac = (cfg, j) => cfg.sigmaRes * (1 - avgC(cfg, j)); // estimation error as a share of ultimate

  function addRow(s, k, ay) {
    const row = { ay, cum: [], cur: 0, err: 0 };
    s.tri[k].push(row);
    return row;
  }
  function rowFor(s, k, ay) { return s.tri[k].find((r) => r.ay === ay) || addRow(s, k, ay); }

  function seedTriangle(s, k) {
    const cfg = C.products[k], pat = cfg.pattern, len = pat.length, y0 = C.start.year;
    s.tri[k] = [];
    const first = y0 - Math.floor((len - 1) / 12);
    for (let ay = first; ay < y0; ay++) {
      const row = addRow(s, k, ay);
      for (let Y = ay; Y < y0; Y++) {
        let cum = 0;
        s.cohorts[k].forEach((co) => {
          if (ayOf(co.acc) !== ay) return;
          const m = (((co.acc + C.start.month) % 12) + 12) % 12;
          cum += (co.trueCore + co.trueCat) * pat[Math.min(12 * (Y - ay) + (11 - m), len - 1)];
        });
        row.cum.push(cum);
      }
      s.cohorts[k].forEach((co) => { if (ayOf(co.acc) === ay) row.cur += co.paid; });
      row.err = R.normal(s.rng) * sdFrac(cfg, row.cum.length - 1);
    }
    addRow(s, k, y0);
  }

  /** Development factors: from the triangle where it has data (credibility grows with the number of years observed), else the expected pattern. */
  function factors(s, k) {
    const cfg = C.products[k], pat = cfg.pattern, J = Math.ceil(pat.length / 12) + 1, rows = s.tri[k], out = [];
    for (let j = 0; j < J; j++) {
      const prior = avgC(cfg, j + 1) / avgC(cfg, j);
      let a = 0, b = 0, n = 0;
      rows.forEach((r) => { if (r.cum.length > j + 1) { a += r.cum[j + 1]; b += r.cum[j]; n++; } });
      const z = Math.min(1, n / 3);
      out.push({ j, prior, obs: n ? a / b : null, n, f: n ? z * (a / b) + (1 - z) * prior : prior });
    }
    return out;
  }

  /** Booked reserves against the actuarial central estimate and range, for accident years that have finished. */
  function reserveView(s, k) {
    const cfg = C.products[k], rows = s.tri[k], fs = factors(s, k), z = C.reserving.rangeZ;
    let central = 0, varSum = 0, booked = 0, bookedNow = 0;
    const out = rows.map((r) => {
      const d = r.cum.length - 1;
      let ult = null, res = 0;
      if (d >= 0) {
        let cdf = 1;
        for (let j = d; j < fs.length; j++) cdf *= fs[j].f;
        ult = r.cum[d] * cdf * (1 + r.err);
        res = Math.max(0, ult - r.cur);
        central += res; varSum += Math.pow(sdFrac(cfg, d) * ult, 2);
      }
      let bk = 0;
      s.cohorts[k].forEach((co) => { if (ayOf(co.acc) === r.ay) bk += co.booked - co.paid; });
      if (d >= 0) booked += bk; else bookedNow += bk;
      return { ay: r.ay, cum: r.cum, cur: r.cur, ult, reserve: res, booked: bk, complete: d >= 0 };
    });
    const sd = Math.sqrt(varSum);
    return { rows: out, factors: fs, central, low: Math.max(0, central - z * sd), high: central + z * sd, booked, bookedCurrent: bookedNow,
      position: booked < central - z * sd ? 'below' : booked > central + z * sd ? 'above' : 'inside' };
  }

  NS.modules.claims = {
    reserveView,
    id: 'claims',

    init(s) {
      s.cohorts = {}; s.tri = {};
      KEYS.forEach((k) => {
        s.cohorts[k] = [];
        if (C.dormant.indexOf(k) >= 0) { s.tri[k] = []; return; }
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
            qs: H().qsOf(s, k), catRec: 0,
          });
        }
        seedTriangle(s, k);
      });
    },

    step(s, ctx) {
      const month = s.date.m, r = s.rng;
      const Hh = H();
      ctx.cl = { events: [], catGross: 0, catRec: 0, reinst: 0, cededInc: 0, cededRes: 0, grossInc: 0, paid: 0, grossRes: 0, lae: 0 };

      // Weather: each peril either happens this month or not, once for the whole market, and hits every line that lists it
      // (so one storm costs home, motor and commercial property together). The catastrophe cover then applies to the whole event.
      const catLoss = {}, catRecBy = {};
      KEYS.forEach((k) => { catLoss[k] = 0; catRecBy[k] = 0; });
      // One weather event of peril pk at severity z (standard-normal units), hitting every live line that lists the peril.
      const emit = (pk, z, name, scripted) => {
        const pe = C.perils[pk], hit = KEYS.filter((k) => H().isLive(s, k) && C.products[k].perils.indexOf(pk) >= 0);
        if (!hit.length) return;
        const sev = Math.exp(pe.sigma * z - 0.5 * pe.sigma * pe.sigma) / 1e6;
        const lines = {};
        let total = 0;
        hit.forEach((k) => {
          const cfg = C.products[k];
          lines[k] = s.prod[k].policies * H().perilPP(cfg, pk, H().cedeFor(s, cfg, pk)) * s.market.infl[k].idx * sev;
          total += lines[k];
        });
        const afterQS = KEYS.reduce((a, k) => a + (lines[k] || 0) * (1 - H().qsOf(s, k)), 0);
        const rc = NS.modules.reinsurance.recovery(s, total, afterQS);
        ctx.cl.events.push({ peril: pk, name, gross: total, net: afterQS - rc.rec, rec: rc.rec, lines, scripted: !!scripted });
        ctx.cl.reinst += rc.reinst;
        hit.forEach((k) => { catLoss[k] += lines[k]; catRecBy[k] += total > 0 ? rc.rec * lines[k] / total : 0; });
      };
      Object.keys(C.perils).forEach((pk) => {
        const pe = C.perils[pk], hit = KEYS.filter((k) => H().isLive(s, k) && C.products[k].perils.indexOf(pk) >= 0);
        if (!hit.length || R.next(r) >= pe.prob[month]) return;
        const z = Math.min(R.normal(r), pe.zmax === undefined ? Infinity : pe.zmax);
        const nf = pe.nameFormat;
        // (the name is drawn after the severity, as before; the order of random draws is unchanged)
        emit(pk, z, nf.prefix + nf.pool[Math.floor(R.next(r) * nf.pool.length)]);
      });
      ((ctx.scen && ctx.scen.events) || []).forEach((ev) => emit(ev.peril, ev.z, ev.name, true)); // scripted events (a stress test) use no random numbers

      KEYS.forEach((k) => {
        if (!H().isLive(s, k)) { ctx.cl[k] = { inc: 0, incNew: 0, incDev: 0, paid: 0, res: 0, cInc: 0, cRes: 0, lae: 0, catGross: 0, catRec: 0 }; return; }
        const cfg = C.products[k], P = s.prod[k], pol = s.policy[k], inf = s.market.infl[k];
        const h = pol.handling, expo = P.policies, lk = Hh.leak(h);
        const attrBase = cfg.attrFreq * cfg.attrSev * cfg.season[month];
        const largeBase = cfg.largeFreq * cfg.largeMean;
        const per = (idx, mix) => expo / 12 / 1e6 * lk * idx * mix;

        const priorCore = per(inf.assumed, P.mixPrior) * (attrBase + largeBase);
        const trueAttr = per(inf.idx, P.mix) * H().surgeMult(s, k) * attrBase * Math.exp(cfg.aggNoise * R.normal(r) - 0.5 * cfg.aggNoise * cfg.aggNoise);
        const nLarge = R.poisson(r, expo / 12 * cfg.largeFreq * P.mix);
        const trueLarge = R.sumLognormal(r, nLarge, cfg.largeMean * inf.idx * lk, cfg.largeSigma) / 1e6;

        const catGross = catLoss[k], catRec = catRecBy[k];

        s.cohorts[k].push({
          acc: s.t, age: 0, priorCore, trueCore: trueAttr + trueLarge, trueCat: catGross,
          paid: 0, booked: 0, qs: H().qsOf(s, k), catRec,
        });

        // Develop every cohort one step.
        const pat = cfg.pattern, len = pat.length, pru = s.policy.prudence;
        let inc = 0, incNew = 0, paid = 0, res = 0, cInc = 0, cRes = 0;
        const keep = [];
        s.cohorts[k].forEach((co) => {
          const c = pat[Math.min(co.age, len - 1)];
          const U = co.trueCore + co.trueCat;
          const paidCum = U * c;
          paid += paidCum - co.paid; rowFor(s, k, ayOf(co.acc)).cur += paidCum - co.paid; co.paid = paidCum;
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
        if (month === 11) { // year end: every accident year that has started adds a development year, and the actuaries refresh their estimate
          const y = s.date.y;
          rowFor(s, k, y);
          const J = Math.ceil(cfg.pattern.length / 12) + 1;
          s.tri[k] = s.tri[k].filter((r) => r.ay >= y - J);
          s.tri[k].forEach((r) => {
            if (r.ay + r.cum.length === y && r.cum.length <= J) { r.cum.push(r.cur); r.err = R.normal(s.rng) * sdFrac(cfg, r.cum.length - 1); }
          });
          rowFor(s, k, y + 1);
        }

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
