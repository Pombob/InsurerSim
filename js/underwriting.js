/* Underwriting module: price setting vs the market, volumes, retention, premiums written/earned, distribution costs. */
(function (root) {
  'use strict';
  const NS = root.InsurerSim, R = NS.R, C = NS.Config;
  const KEYS = C.keys;
  NS.modules = NS.modules || {};

  // Claims-handling spend h (1 = base). More spend cuts leakage with diminishing returns.
  const leak = (h) => 1 - C.handling.leakMax * Math.tanh(C.handling.leakSlope * (h - 1));
  const laeRate = (cfg, h) => cfg.lae * Math.pow(h, C.handling.laeExp);
  /** Expected indemnity cost per policy per year at inflation index idx and book mix quality. */
  const costPP = (cfg, idx, mix, h) => (cfg.attrFreq * cfg.attrSev + cfg.largeFreq * cfg.largeMean) * idx * mix * leak(h);

  /** Mean loss per policy per event of peril pk on a product: the peril's base, scaled for the line (perilScale), with any ceded share removed. */
  const perilScale = (cfg, pk) => (cfg.perilScale && cfg.perilScale[pk] !== undefined ? cfg.perilScale[pk] : 1);
  const perilPP = (cfg, pk, cede) => C.perils[pk].meanPP * perilScale(cfg, pk) * (1 - (cede || 0));

  /** Share of a peril's losses ceded to an industry scheme (Flood Re) on this product: the player's chosen level once terms are live, else the profile default. */
  const cedeFor = (s, cfg, pk) => {
    const pe = C.perils[pk];
    if (!pe.scheme || (cfg.cededPerils || []).indexOf(pk) < 0) return 0;
    const act = s && s.rein && s.rein.active && s.rein.active.scheme;
    return act && act[pk] !== undefined ? act[pk] : pe.scheme.levels[pe.scheme.default].cede;
  };
  const isLive = (s, k) => !s.prod || !s.prod[k] || s.prod[k].live !== false;
  /** Share of a line's premium and claims ceded under quota share: the line's own fixed cession (products[k].qsFixed, e.g. a partnership book reinsured on separate terms), else the account-wide quota share the player chooses. */
  const qsOf = (s, k) => { const f = C.products[k].qsFixed; return f !== undefined ? f : (s && s.rein && s.rein.active ? s.rein.active.qs : C.reins.qs0); };

  /** New lines get a launch push in new business that fades over rampMonths. */
  const launchPush = (s, P) => (P.launchedAt === undefined ? 1 : 1 + C.expansion.rampBoost * Math.max(0, 1 - (s.t - P.launchedAt) / C.expansion.rampMonths));
  const ratingVol = (s) => (s.rating ? C.rating.grades[s.rating.idx].vol : 1);

  NS.helpers = { leak, laeRate, costPP, perilScale, perilPP, cedeFor, isLive, qsOf, ayOf: (acc) => C.start.year + Math.floor((acc + C.start.month) / 12) };

  NS.modules.underwriting = {
    id: 'underwriting',

    init(s) {
      s.prod = {};
      KEYS.forEach((k) => {
        const cfg = C.products[k], live = C.dormant.indexOf(k) < 0;
        s.prod[k] = {
          live, policies: live ? cfg.policies0 : 0, pf: cfg.price0,
          upr: live ? 0.5 * cfg.policies0 * cfg.price0 / 1e6 : 0,
          mix: 1, mixPrior: 1,
          retention: cfg.ret0,
        };
      });
    },

    step(s, ctx) {
      ctx.u = {};
      KEYS.forEach((k) => {
        const cfg = C.products[k], P = s.prod[k], pol = s.policy[k], m = s.market;
        const Mk = m.price[k];
        if (!P.live) { // a line that has not been launched: nothing written, nothing spent
          ctx.u[k] = { price: Mk, market: Mk, rel: 1, ret: cfg.ret0, nb: 0, lapses: 0, written: 0, earned: 0, policies: 0, acq: 0, mkt: 0, oh: 0, levy: 0 };
          return;
        }
        const pr = cfg.priceRange || [-15, 15]; // a contract book can limit how far its price may move from the market line
        const price = Mk * (1 + R.clamp(pol.priceVsMkt, pr[0], pr[1]) / 100);
        const rel = price / Mk;
        const app = C.appetite[pol.appetite];
        const h = pol.handling;

        const ret = R.clamp(cfg.ret0 - cfg.elRet * (rel - 1) + C.handling.retPerStep * (h - 1), 0.40, 0.95);
        const start = P.policies;
        const renewing = start / 12;
        const retained = renewing * ret;
        const lapses = renewing - retained;

        const nb0 = cfg.policies0 * (1 - cfg.ret0) / 12;
        const mktMult = 1 + C.marketing.maxLift * Math.tanh(C.marketing.slope * (pol.marketing - 1));
        const nb = nb0 * Math.pow(1 / rel, cfg.elNB) * app.vol * mktMult * ratingVol(s) * launchPush(s, P) * NS.helpers.nbMult(s) * (1 + 0.03 * R.normal(s.rng));

        P.policies = start - lapses + nb;
        P.retention = ret;

        // Risk quality: cheaper-than-market prices attract worse risks (adverse selection).
        const adverse = 0.6 * Math.max(0, 1 - rel);
        P.mix += (app.cost * (1 + adverse) - P.mix) / 12;
        P.mixPrior += (P.mix - P.mixPrior) * 0.05; // the actuaries only slowly notice

        const written = (retained + nb) * price / 1e6;
        const earned = start * P.pf / 12 / 1e6;
        P.pf += (price - P.pf) * Math.min(1, (renewing + nb) / start);
        P.upr += written - earned;

        ctx.u[k] = {
          price, market: Mk, rel, ret, nb, lapses, written, earned, policies: P.policies,
          acq: (nb * cfg.acqNew + retained * cfg.acqRen) / 1e6,
          mkt: cfg.mktBase * pol.marketing,
          oh: ((cfg.ohFixed === undefined ? 0.6 : cfg.ohFixed) + (1 - (cfg.ohFixed === undefined ? 0.6 : cfg.ohFixed)) * P.policies / cfg.policies0) * cfg.policies0 * cfg.ohPerPolicy * m.costIdx / 12 / 1e6 + (P.setupLeft > 0 ? C.expansion.setupCost / 12 : 0),
          levy: cfg.levy * written,
        };
        if (P.setupLeft > 0) P.setupLeft -= 1;
      });
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
