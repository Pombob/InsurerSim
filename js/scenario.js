/*
 * Scenario module: scripted shocks ("injects") that a profile can schedule at fixed months, such as a regulator's stress test.
 * Nothing happens unless the profile has a `scenario` block (see docs/PROFILES.md), so other profiles are unaffected and draw no random numbers here.
 *
 * Each inject has an `at` month (months since the start) and `effects`. When its month starts, the module applies the one-off parts straight away
 * (claims inflation, Bank Rate, reinsurance prices, a write-down of reinsurance recoveries) and records the timed parts in s.scen, which the other modules read:
 *   assetShock -> investments   opLoss -> regulation   event -> claims (a forced weather event)   claimsSurge -> claims   nbMult -> underwriting   credit -> capital
 * Notices wait in s.scen.unseen until the player's next run, and the engine stops a run after a month that contains an inject.
 */
(function (root) {
  'use strict';
  const NS = root.InsurerSim, C = NS.Config;
  NS.modules = NS.modules || {};

  const blank = () => ({ fired: [], unseen: [], hist: [], surge: [], nb: [], credit: null, firstAt: null });
  /** The scenario state, created on first use so that saves from before the module existed still load. */
  const state = (s) => s.scen || (s.scen = blank());

  /** Multiplier on new business from timed effects (a systems outage, say). */
  const nbMult = (s) => (s.scen ? s.scen.nb.reduce((a, x) => (x.until > s.t ? a * x.mult : a), 1) : 1);
  /** Multiplier on a line's new claims from timed effects (disrupted repair supply chains, say). */
  const surgeMult = (s, k) => (s.scen ? s.scen.surge.reduce((a, x) => (x.until > s.t && x.lines.indexOf(k) >= 0 ? a * (1 + x.uplift) : a), 1) : 1);
  /** Multiplier on the credit-risk charge for reinsurers (downgrades). */
  const creditMult = (s) => (s.scen && s.scen.credit && s.scen.credit.until > s.t ? s.scen.credit.mult : 1);
  Object.assign(NS.helpers, { scenState: state, nbMult, surgeMult, creditMult });

  function apply(s, ctx, S, inj) {
    const e = inj.effects || {}, out = ctx.scen;
    if (e.inflation) C.keys.forEach((k) => { if (NS.helpers.isLive(s, k)) s.market.infl[k].rate += e.inflation; });
    if (e.bankRate) s.market.bankRate += e.bankRate;
    if (e.assetShock) out.assetShock += e.assetShock;
    if (e.reinsHarden) s.market.rolIdx += e.reinsHarden;
    if (e.recoveryHaircut) {
      out.reinsLoss += e.recoveryHaircut * Math.max(0, s.fin.riRes); // ceded reserves that turn out not to be collectable
      C.keys.forEach((k) => s.cohorts[k].forEach((co) => { co.qs *= 1 - e.recoveryHaircut; co.catRec *= 1 - e.recoveryHaircut; }));
    }
    if (e.reinsCredit) S.credit = { until: s.t + e.reinsCredit.months, mult: e.reinsCredit.mult };
    if (e.opLoss) out.opLoss += e.opLoss * C.openingGWP;
    if (e.claimsSurge) S.surge.push({ until: s.t + e.claimsSurge.months, lines: e.claimsSurge.lines, uplift: e.claimsSurge.uplift });
    if (e.nbMult) S.nb.push({ until: s.t + e.nbMult.months, mult: e.nbMult.mult });
    if (e.event) out.events.push(e.event);
    if (S.firstAt === null) S.firstAt = s.t;
    S.fired.push(inj.id);
    S.hist.push({ t: s.t, id: inj.id, title: inj.title });
    S.unseen.push({ id: inj.id, title: inj.title, text: inj.text });
    ctx.notes.push((C.scenario.title || 'Scenario') + ': ' + inj.title + '. ' + inj.text);
  }

  NS.modules.scenario = {
    id: 'scenario',
    state,

    init(s) { s.scen = blank(); },

    step(s, ctx) {
      const S = state(s);
      ctx.scen = { assetShock: 0, opLoss: 0, reinsLoss: 0, events: [] };
      S.surge = S.surge.filter((x) => x.until > s.t);
      S.nb = S.nb.filter((x) => x.until > s.t);
      if (S.credit && S.credit.until <= s.t) S.credit = null;
      const sc = C.scenario;
      if (!sc) return;
      sc.injects.forEach((inj) => { if (inj.at === s.t && S.fired.indexOf(inj.id) < 0) apply(s, ctx, S, inj); });
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
