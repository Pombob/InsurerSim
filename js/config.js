/*
 * Config loader. Builds NS.Config from the active PROFILE (see js/profiles/ and docs/PROFILES.md).
 *
 * Which profile: ?profile=name in the URL (browser), or globalThis.InsurerSimProfile (tests). Default: 'default'.
 * A profile may say `extends: 'other'` and list only what differs. Merge rules: objects merge, arrays are replaced,
 * and null deletes (for example `products: { home: null }` removes the home book).
 *
 * Everything else in the engine reads NS.Config. No product names are hard-coded anywhere: modules loop over Config.keys.
 */
(function (root) {
  'use strict';
  const NS = (root.InsurerSim = root.InsurerSim || {});
  NS.profiles = NS.profiles || {};

  const RESERVED = ['overview', 'claims', 'reins', 'invest', 'finance', 'risk', 'past', 'help', 'board', 'expand'];
  const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);

  /** Cumulative % of a month's claims paid by development month (age 0 = end of accident month). */
  function buildPattern(head, len, residual) {
    const cum = head.slice();
    const n = len - head.length;
    const k = 1 - Math.pow(residual, 1 / n);
    let c = head[head.length - 1];
    for (let i = 0; i < n; i++) { c += (1 - c) * k; cum.push(c); }
    cum[len - 1] = 1;
    return cum;
  }

  function clone(x) {
    if (Array.isArray(x)) return x.map(clone);
    if (isObj(x)) { const o = {}; Object.keys(x).forEach((k) => { o[k] = clone(x[k]); }); return o; }
    return x;
  }

  function merge(base, over) {
    const out = clone(base);
    Object.keys(over).forEach((k) => {
      const o = over[k];
      if (o === null) delete out[k];
      else if (isObj(o) && isObj(out[k])) out[k] = merge(out[k], o);
      else out[k] = clone(o);
    });
    return out;
  }

  function resolve(name, seen) {
    seen = seen || [];
    const p = NS.profiles[name];
    if (!p) throw new Error('Unknown profile "' + name + '". Available: ' + Object.keys(NS.profiles).join(', '));
    if (seen.indexOf(name) >= 0) throw new Error('Profile "extends" loop: ' + seen.concat(name).join(' > '));
    const own = Object.assign({}, p); delete own.extends;
    if (name === 'default' && !p.extends) return clone(own);
    return merge(resolve(p.extends || 'default', seen.concat(name)), own);
  }

  function activeName() {
    if (root.InsurerSimProfile) return root.InsurerSimProfile;
    try {
      if (root.location && root.location.search) {
        const p = new URLSearchParams(root.location.search).get('profile');
        if (p) return p;
      }
    } catch (e) { /* ignore */ }
    return 'default';
  }

  function build() {
    let name = activeName(), missing = null;
    if (!NS.profiles[name]) { missing = name; name = 'default'; }
    const cfg = resolve(name);
    cfg.profileName = name;
    cfg.profileMissing = missing;

    // Product order: profile's productOrder first (ignoring removed products), then any others.
    const ord = (cfg.productOrder || []).filter((k) => cfg.products[k]);
    cfg.keys = ord.concat(Object.keys(cfg.products).filter((k) => ord.indexOf(k) < 0));
    if (!cfg.keys.length) throw new Error('Profile "' + name + '" has no products.');

    const need = ['name', 'policies0', 'price0', 'ret0', 'elNB', 'elRet', 'attrFreq', 'attrSev', 'largeFreq', 'largeMean', 'largeSigma', 'aggNoise', 'lae',
      'inflMean', 'inflVol', 'acqNew', 'acqRen', 'mktBase', 'ohPerPolicy', 'levy', 'sigmaPrem', 'sigmaRes', 'season', 'payout'];
    cfg.keys.forEach((k) => {
      const p = cfg.products[k];
      if (RESERVED.indexOf(k) >= 0) throw new Error('Product key "' + k + '" is reserved for a screen name.');
      need.forEach((f) => { if (p[f] === undefined) throw new Error('Product "' + k + '" is missing "' + f + '".'); });
      if (p.season.length !== 12) throw new Error('Product "' + k + '" season needs 12 values.');
      p.key = k;
      if (p.priceRange && (!Array.isArray(p.priceRange) || p.priceRange.length !== 2 || p.priceRange[0] > 0 || p.priceRange[1] < 0)) throw new Error('Product "' + k + '": priceRange must be [low, high] percentages around 0, for example [-5, 5].');
      if (p.qsFixed !== undefined && (typeof p.qsFixed !== 'number' || p.qsFixed < 0 || p.qsFixed >= 1)) throw new Error('Product "' + k + '": qsFixed must be a share between 0 and 1.');
      p.perils = p.perils || [];
      p.perils.forEach((pk) => { if (!cfg.perils || !cfg.perils[pk]) throw new Error('Product "' + k + '" uses unknown peril "' + pk + '".'); });
      p.pattern = buildPattern(p.payout.head, p.payout.len, p.payout.residual);
    });
    Object.keys(cfg.perils || {}).forEach((pk) => {
      const sc = cfg.perils[pk].scheme;
      if (!sc) return;
      if (!Array.isArray(sc.levels) || sc.levels.length < 2 || typeof sc.default !== 'number' || !sc.levels[sc.default] || typeof sc.load !== 'number') throw new Error('Profile "' + name + '": perils.' + pk + '.scheme needs levels (a list of { label, cede }), default (an index into levels) and load.');
      sc.levels.forEach((l) => { if (typeof l.cede !== 'number' || l.cede < 0 || l.cede >= 1) throw new Error('Profile "' + name + '": perils.' + pk + '.scheme.levels need cede between 0 and 1.'); });
    });
    cfg.keys.forEach((k) => (cfg.products[k].cededPerils || []).forEach((pk) => {
      if (cfg.products[k].perils.indexOf(pk) < 0 || !cfg.perils[pk].scheme) throw new Error('Product "' + k + '": cededPerils "' + pk + '" must be one of its perils and have a scheme.');
    }));
    const sections = { correlation: ['inflation'], catHardening: ['slope', 'cap'], handling: ['leakMax', 'leakSlope', 'laeExp', 'retPerStep'], marketing: ['maxLift', 'slope'], valuation: ['growthWeight', 'growthClamp', 'volWeight', 'volRef'], pra: ['divFloor', 'divStress'], reserving: ['rangeZ'],
      rating: ['startScore', 'smooth', 'margin', 'covWeight', 'covLow', 'covHigh', 'volGood', 'volBad', 'volAssumed'],
      fca: ['startScore', 'decay', 'fairValueFloor', 'fairValueWeight', 'handlingFloor', 'handlingWeight', 'reviewScore', 'reviewCostPM', 'enforceScore', 'enforceProb', 'scoreAfterFine', 'fineMin', 'fineRange', 'redressMin', 'redressRange', 'incidentProb', 'incidentMin', 'incidentRange'],
      equityRaise: ['cost', 'delay', 'baseDiscount', 'discountSlope', 'discountRefCov', 'maxDiscount', 'cooldown'] };
    Object.keys(sections).forEach((sec) => {
      if (!cfg[sec]) throw new Error('Profile "' + name + '" is missing the "' + sec + '" section (copy it from default.js).');
      sections[sec].forEach((f) => { if (typeof cfg[sec][f] !== 'number') throw new Error('Profile "' + name + '": ' + sec + '.' + f + ' must be a number.'); });
    });
    if (!Array.isArray(cfg.rating.grades) || cfg.rating.grades.length < 2 || cfg.rating.grades[cfg.rating.grades.length - 1].min !== 0) throw new Error('Profile "' + name + '": rating.grades must list grades best first, each with label, min, vol and rol, and end with min 0.');
    if (!Array.isArray(cfg.scoring.terms) || !cfg.scoring.terms.length || cfg.scoring.terms.indexOf(cfg.scoring.defaultTerm) < 0) throw new Error('Profile "' + name + '": scoring.terms must list the game lengths in years and include scoring.defaultTerm.');
    Object.keys(cfg.invest).forEach((k) => {
      ['spread', 'vol', 'riskCharge', 'crash', 'crashProb'].forEach((f) => { if (typeof cfg.invest[k][f] !== 'number') throw new Error('Profile "' + name + '": invest.' + k + '.' + f + ' must be a number.'); });
    });
    ['dividendMax', 'dividendStep', 'raiseDefault', 'raiseStep'].forEach((f) => { if (!cfg.limits || typeof cfg.limits[f] !== 'number') throw new Error('Profile "' + name + '": limits.' + f + ' must be a number.'); });
    if (!cfg.dividend || typeof cfg.dividend.declaredAhead !== 'boolean') throw new Error('Profile "' + name + '": dividend.declaredAhead must be true or false.');
    const em = cfg.emergency;
    if (!em || !em.topUp || !em.dividendSuspend) throw new Error('Profile "' + name + '": the "emergency" section needs topUp and dividendSuspend (copy it from default.js).');
    if (!Array.isArray(em.topUp.limits) || !em.topUp.limits.length || typeof em.topUp.priceMult !== 'number') throw new Error('Profile "' + name + '": emergency.topUp needs limits (a list of £m) and priceMult.');
    ['lockMonths', 'pricePenalty'].forEach((f) => { if (typeof em.dividendSuspend[f] !== 'number') throw new Error('Profile "' + name + '": emergency.dividendSuspend.' + f + ' must be a number.'); });
    if (cfg.scenario) {
      const sc = cfg.scenario, known = ['inflation', 'bankRate', 'assetShock', 'reinsHarden', 'recoveryHaircut', 'reinsCredit', 'opLoss', 'claimsSurge', 'nbMult', 'event'];
      if (!Array.isArray(sc.injects) || !sc.injects.length) throw new Error('Profile "' + name + '": scenario.injects must list at least one inject.');
      const ids = [];
      sc.injects.forEach((inj) => {
        if (!inj.id || ids.indexOf(inj.id) >= 0) throw new Error('Profile "' + name + '": every scenario inject needs its own id.');
        ids.push(inj.id);
        if (typeof inj.at !== 'number' || inj.at < 0 || Math.round(inj.at) !== inj.at) throw new Error('Profile "' + name + '": inject "' + inj.id + '" needs "at" as a whole number of months since the start.');
        if (!inj.title || !inj.text) throw new Error('Profile "' + name + '": inject "' + inj.id + '" needs a title and text.');
        const e = inj.effects || {};
        Object.keys(e).forEach((f) => { if (known.indexOf(f) < 0) throw new Error('Profile "' + name + '": inject "' + inj.id + '" has an unknown effect "' + f + '". Known: ' + known.join(', ') + '.'); });
        if (e.event && (!cfg.perils[e.event.peril] || typeof e.event.z !== 'number' || !e.event.name)) throw new Error('Profile "' + name + '": inject "' + inj.id + '" event needs a known peril, z and name.');
        if (e.claimsSurge && (!Array.isArray(e.claimsSurge.lines) || e.claimsSurge.lines.some((k) => !cfg.products[k]))) throw new Error('Profile "' + name + '": inject "' + inj.id + '" claimsSurge.lines must be product keys.');
      });
    }
    cfg.dormant = [];
    if (cfg.expansion) {
      const ex = cfg.expansion;
      if (!cfg.products[ex.product]) throw new Error('Profile "' + name + '": expansion.product "' + ex.product + '" is not one of the products.');
      ['fromMonth', 'toMonth', 'startShare', 'setupCost', 'rampMonths', 'rampBoost'].forEach((f) => { if (typeof ex[f] !== 'number') throw new Error('Profile "' + name + '": expansion.' + f + ' must be a number.'); });
      if (cfg.keys.length < 2) throw new Error('Profile "' + name + '": an expansion needs at least one other product to start with.');
      cfg.dormant = [ex.product];
    }
    cfg.openingGWP = cfg.keys.filter((k) => cfg.dormant.indexOf(k) < 0).reduce((a, k) => a + cfg.products[k].policies0 * cfg.products[k].price0, 0) / 1e6;
    cfg.hasPerils = cfg.keys.some((k) => cfg.products[k].perils.length > 0);
    return cfg;
  }

  NS.util = { buildPattern, merge };
  NS.Config = build();
})(typeof globalThis !== 'undefined' ? globalThis : this);
