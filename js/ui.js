/* UI: renders each screen from the simulation state and wires up the controls. No simulation logic lives here. */
(function () {
  'use strict';
  const NS = window.InsurerSim, E = NS.Engine, C = NS.Config, St = NS.Store, H = NS.helpers;
  const KEYS = C.keys;
  const LK = () => KEYS.filter((k) => H.isLive(app.s, k)); // lines that are running (a line not yet launched is hidden)
  const app = { s: null, view: 'overview', running: false, timer: null, left: 0, mode: 'q', speed: 300, status: 'Ready. Set your policy, then run a quarter.' };
  const $ = (sel) => document.querySelector(sel);

  /* ---------- formatting ---------- */
  const f1 = (x, d = 1) => Number(x).toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });
  const money = (x, d = 1) => { const a = Math.abs(x), sg = x < 0 ? '−' : ''; return a >= 1000 ? sg + '£' + f1(a / 1000, 2) + 'bn' : sg + '£' + f1(a, d) + 'm'; };
  const pct = (x, d = 1) => f1(x * 100, d) + '%';
  const num = (n) => Math.round(n).toLocaleString('en-GB');
  const signed = (x, d = 1) => (x > 0 ? '+' : x < 0 ? '−' : '') + f1(Math.abs(x), d);
  const FM = {
    sign: (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1) + '%',
    m1: (v) => '£' + Number(v).toFixed(1) + 'm', m0: (v) => '£' + Number(v).toFixed(0) + 'm',
    x: (v) => Number(v).toFixed(2) + '×', pc1: (v) => (v * 100).toFixed(1) + '%', pc0: (v) => (v * 100).toFixed(0) + '%',
  };
  const getP = (o, p) => p.split('.').reduce((a, k) => a[k], o);
  const setP = (o, p, v) => { const ks = p.split('.'), last = ks.pop(); ks.reduce((a, k) => a[k], o)[last] = v; };

  /* ---------- control builders ---------- */
  function slider(path, label, min, max, step, fmt, hint, disabled) {
    const v = getP(app.s.policy, path);
    return '<label class="ctl"><span class="ctl-l">' + label + '</span><output>' + FM[fmt](v) + '</output>' +
      '<input type="range" data-path="' + path + '" data-fmt="' + fmt + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + v + '"' + (disabled ? ' disabled' : '') + '>' +
      (hint ? '<span class="hint">' + hint + '</span>' : '') + '</label>';
  }
  function select(path, label, opts, hint, disabled, isNum) {
    const v = getP(app.s.policy, path);
    return '<label class="ctl"><span class="ctl-l">' + label + '</span><span></span>' +
      '<select data-path="' + path + '" data-num="' + (isNum ? 1 : 0) + '"' + (disabled ? ' disabled' : '') + '>' +
      opts.map((o) => '<option value="' + o[0] + '"' + (String(o[0]) === String(v) ? ' selected' : '') + '>' + o[1] + '</option>').join('') +
      '</select>' + (hint ? '<span class="hint">' + hint + '</span>' : '') + '</label>';
  }
  function meter(label, valueText, frac, opts) {
    opts = opts || {};
    const w = Math.max(0, Math.min(1, frac)) * 100;
    return '<div class="meter"><div class="row"><span>' + label + '</span><b>' + valueText + '</b></div><div class="track"><div class="fill ' + (opts.tone || '') + '" style="width:' + w + '%"></div>' +
      (opts.tick !== undefined ? '<div class="tick" style="left:' + Math.min(100, opts.tick * 100) + '%" title="' + (opts.tickLabel || '') + '"></div>' : '') + '</div>' +
      (opts.note ? '<div class="muted small">' + opts.note + '</div>' : '') + '</div>';
  }
  function spark(vals, title, fmt) {
    fmt = fmt || money;
    let body;
    if (vals.length < 2) body = '<div class="muted small">Awaiting two months</div>';
    else {
      const w = 240, h = 56, min = Math.min.apply(null, vals), max = Math.max.apply(null, vals), rng = (max - min) || 1;
      const pts = vals.map((v, i) => (2 + (i / (vals.length - 1)) * (w - 4)).toFixed(1) + ',' + (h - 4 - ((v - min) / rng) * (h - 10) + 2).toFixed(1)).join(' ');
      body = '<svg class="spark" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none" role="img" aria-label="' + title + '"><polyline fill="none" stroke="#0f766e" stroke-width="2" vector-effect="non-scaling-stroke" points="' + pts + '"/></svg>' +
        '<div class="spark-r"><span>' + fmt(min) + '</span><span>' + fmt(max) + '</span></div>';
    }
    return '<div><div class="chart-t">' + title + '</div>' + body + '</div>';
  }

  /* ---------- aggregation ---------- */
  function agg(rows) {
    const z = (f) => rows.reduce((a, x) => a + f(x), 0);
    return { n: rows.length, gwp: z((x) => x.gwp), nep: z((x) => x.nep), netInc: z((x) => x.netInc), dev: z((x) => x.devPrior), exp: z((x) => x.expenses), re: z((x) => x.reinsCost),
      uw: z((x) => x.uw), inv: z((x) => x.invIncome), int: z((x) => x.interest), reg: z((x) => x.regCost), pbt: z((x) => x.pretax), tax: z((x) => x.tax), profit: z((x) => x.profit),
      earned: z((x) => x.earned), grossInc: z((x) => x.grossInc), paid: z((x) => x.paid), div: z((x) => x.div) };
  }
  const crOf = (a) => (a.nep ? (a.netInc + a.exp + a.re) / a.nep : 0);
  const sameQuarter = (r, L) => r.y === L.y && Math.floor(r.m / 3) === Math.floor(L.m / 3);

  function breakEven(s, k) {
    const cfg = C.products[k], P = s.prod[k], pol = s.policy[k], inf = s.market.infl[k];
    const lae = 1 + H.laeRate(cfg, pol.handling);
    let cost = H.costPP(cfg, inf.idx, P.mix, pol.handling) * lae;
    if (cfg.perils.length) {
      let cat = 0;
      cfg.perils.forEach((p) => { cat += C.perils[p].meanPP * C.perils[p].prob.reduce((a, b) => a + b, 0); });
      cost += cat * inf.idx * lae;
    }
    const oh = (0.6 + 0.4 * P.policies / cfg.policies0) * cfg.ohPerPolicy * s.market.costIdx;
    const acq = cfg.acqNew * (1 - P.retention) + cfg.acqRen * P.retention;
    const mkt = cfg.mktBase * pol.marketing * 12 * 1e6 / P.policies;
    return (cost + oh + acq + mkt) / (1 - cfg.levy);
  }
  const reinWindow = (s) => E.reinWindowOpen(s);
  const cohortRes = (s, k) => s.cohorts[k].reduce((a, c) => a + c.booked - c.paid, 0);

  /* ---------- alerts for "On your desk" ---------- */
  function alerts(s) {
    const out = [];
    if (C.scenario) {
      const S = NS.helpers.scenState(s), sc = C.scenario, first = Math.min.apply(null, sc.injects.map((i) => i.at)), last = Math.max.apply(null, sc.injects.map((i) => i.at));
      const wait = first - s.t, d0 = E.dateAt(s, first);
      if (wait > 0) out.push({ href: '#/risk', cls: 'bad', t: sc.title + ' begins in ' + wait + ' month' + (wait > 1 ? 's' : '') + ' (' + E.MONTHS[d0.m] + ' ' + d0.y + ')', b: sc.brief });
      else if (S.fired.length < sc.injects.length) out.push({ href: '#/risk', cls: 'bad', t: sc.title + ' under way', b: S.fired.length + ' of ' + sc.injects.length + ' events have landed. More are coming: check your reinsurance cover, capital and dividend.' });
      else if (s.t <= last + 6) out.push({ href: '#/risk', cls: '', t: sc.title + ' complete', b: 'All ' + sc.injects.length + ' events have landed. Rebuild coverage and watch reinsurance prices at the next renewal.' });
    }
    const em = E.emergencyStatus(s);
    if (em.top.available && !s.rein.topUp) out.push({ href: '#/reins', cls: 'bad', t: 'Emergency catastrophe cover is on offer', b: 'Reinsurers will quote extra cover for the rest of the year, at a high price. See Reinsurance.' });
    if (reinWindow(s)) out.push({ href: '#/reins', cls: '', t: 'Reinsurance renewal window is open', b: 'Terms chosen now take effect on 1 January and then stay fixed for the year.' });
    LK().forEach((k) => {
      const cfg = C.products[k], price = s.market.price[k] * (1 + s.policy[k].priceVsMkt / 100), ind = breakEven(s, k) / price;
      if (ind > 1.06) out.push({ href: '#/' + k, cls: 'bad', t: cfg.name + ' price looks inadequate', b: 'Indicated cost is ' + pct(ind, 0) + ' of your premium before investment income. Consider raising price.' });
      else if (ind < 0.88) out.push({ href: '#/' + k, cls: 'good', t: cfg.name + ' margin is wide', b: 'Indicated cost is only ' + pct(ind, 0) + ' of premium. You could cut price to win share.' });
    });
    const ox = E.expansionOffer(s);
    if (ox && ox.status === 'open') out.push({ href: '#/expand', cls: 'good', t: 'New line on offer: ' + ox.name, b: 'A one-off chance to expand. The window closes in ' + ox.closesIn + ' months.' });
    if (s.cap.cov < s.policy.targetSolvency) out.push({ href: '#/risk', cls: 'bad', t: 'Solvency coverage is below your ' + pct(s.policy.targetSolvency, 0) + ' target', b: 'Currently ' + pct(s.cap.cov, 0) + '. Reinsure more, reduce risk or raise capital (a raise takes ' + C.equityRaise.delay + ' months to arrive).' });
    if (s.reg.fcaScore > C.fca.reviewScore - 10) out.push({ href: '#/risk', cls: 'bad', t: s.reg.review ? 'The FCA is reviewing your conduct' : 'FCA conduct risk is rising', b: 'Score ' + f1(s.reg.fcaScore, 0) + '/100. Check fair value (claims paid ÷ premium) and claims-handling spend.' });
    LK().forEach((k) => { const r = s.market.infl[k].rate; if (r > C.products[k].inflMean + 0.02) out.push({ href: '#/' + k, cls: 'bad', t: C.products[k].name + ' claims inflation is running at ' + pct(r, 1), b: 'Competitors lag cost increases. Pricing ahead of the market protects margin.' }); });
    if (!out.length) out.push({ href: '#/finance', cls: 'good', t: 'Nothing urgent', b: 'Run the next quarter, or review finance and capital.' });
    return out.slice(0, C.scenario ? 5 : 4);
  }

  /* ---------- end of game, and choosing a term ---------- */
  const termYears = (s) => (s.term ? s.term / 12 : 0);
  const endTitle = (s) => (s.over.completed ? 'Term complete' : 'Game over: ' + s.over.reason);

  function termChooser(s) {
    if (s.t > 0) return '';
    const cur = termYears(s);
    if (C.scoring.terms.length === 1) return '<div class="panel"><div class="eyebrow">Before you start</div><h2>' + cur + '-year term</h2><p class="muted">' + (C.scenario ? 'This scenario runs for ' + cur + ' years. ' + C.scenario.brief : 'This game runs for ' + cur + ' years.') + '</p></div>';
    return '<div class="panel"><div class="eyebrow">Before you start</div><h2>How long is your term?</h2><p class="muted">A fixed term gives the game a finish line and a final scorecard. Choose before the first month closes.</p><div class="termpick">' +
      C.scoring.terms.map((y) => '<button class="btn' + (y === cur ? ' btn-primary' : '') + '" data-term="' + y + '">' + y + ' years' + (y === cur ? ' ✓' : '') + '</button>').join(' ') + '</div></div>';
  }

  function scorecard(s) {
    const c = E.scorecard(s), failed = c.failed;
    const yrs = c.years.map((y) => '<tr><td>' + y.year + '</td><td>' + money(y.profit) + '</td><td>' + pct(y.cr) + '</td><td>' + pct(y.roe, 0) + '</td><td>' + money(y.div) + '</td><td>' + pct(y.cov, 0) + '</td></tr>').join('');
    return '<div class="banner"><b>' + endTitle(s) + '.</b> ' + s.over.detail + ' Final total shareholder return: <b>' + signed(c.tsr * 100) + '%</b> (' + signed(c.annual * 100) + '% a year). Start a new game from the top right.</div>' +
      '<div class="panel"><div class="head"><div><div class="eyebrow">Final scorecard</div><h1>' + c.grade + '</h1></div></div>' +
      '<div class="grid g4">' +
      '<div class="kpi"><div class="l">Total return</div><div class="v">' + signed(c.tsr * 100) + '%</div><div class="n">' + signed(c.annual * 100) + '% a year over ' + f1(c.months / 12, 1) + ' years</div></div>' +
      '<div class="kpi"><div class="l">Share price</div><div class="v">£' + f1(c.price, 2) + '</div><div class="n">from £' + f1(c.price0, 2) + ', plus £' + f1(c.divPS, 2) + ' a share in dividends</div></div>' +
      '<div class="kpi"><div class="l">Average combined ratio</div><div class="v">' + pct(c.avgCR) + '</div><div class="n">Average return on equity ' + pct(c.avgROE, 0) + '</div></div>' +
      '<div class="kpi"><div class="l">Lowest solvency coverage</div><div class="v">' + pct(c.minCov, 0) + '</div><div class="n">' + c.amberMonths + ' month' + (c.amberMonths === 1 ? '' : 's') + ' below the PRA amber line</div></div></div>' +
      (c.stress ? '<div style="margin-top:12px"><div class="' + (c.stress.passed ? 'lock" style="background:#dcfae6;color:#067647' : 'banner') + '"><b>' + c.stress.title + ': ' + (c.stress.passed ? 'passed' : 'failed') + '.</b> Coverage was ' + (c.stress.covBefore ? pct(c.stress.covBefore, 0) : '—') + ' before the first event and fell to <b>' + pct(c.stress.minCov, 0) + '</b> at its lowest (' + c.stress.minLabel + '). ' + (c.stress.floorBreached ? 'It dropped below 100% of the capital requirement.' : 'It never dropped below the 100% line.') + '</div></div>' : '') +
      '<p class="muted small" style="margin-top:12px">' + c.raises + ' equity raise' + (c.raises === 1 ? '' : 's') + ' · ' + money(c.fines) + ' of FCA fines · ' + c.incidents + ' operational incident' + (c.incidents === 1 ? '' : 's') + (c.best && c.worst ? ' · best year ' + c.best.year + ' (' + money(c.best.profit) + '), worst ' + c.worst.year + ' (' + money(c.worst.profit) + ')' : '') + '</p>' +
      '<div class="table-wrap"><table><tr><th>Year</th><th>Profit</th><th>Combined ratio</th><th>Return on equity</th><th>Dividends</th><th>Coverage at year end</th></tr>' + yrs + '</table></div></div>';
  }

  /** Notices from scripted events, shown until the next run. */
  function noticeBanner(s) {
    const u = s.scen && s.scen.unseen && s.scen.unseen.length ? s.scen.unseen : null;
    if (!u) return '';
    return '<div class="banner"><b>' + (C.scenario ? C.scenario.title : 'Alert') + ': ' + u.map((x) => x.title).join(' and ') + '.</b>' +
      u.map((x) => '<p style="margin:6px 0 0"><b>' + x.title + '.</b> ' + x.text + '</p>').join('') +
      '<p class="muted small" style="margin:8px 0 0">The run has paused so you can respond: check <a href="#/reins">reinsurance</a>, <a href="#/finance">capital and dividends</a> and <a href="#/risk">your solvency position</a>. Notices clear when you run again.</p></div>';
  }

  /* ---------- views ---------- */
  const views = {};

  views.overview = function (s) {
    const L = s.last, rows = s.history, f = s.fin;
    const q = L ? rows.filter((r) => sameQuarter(r, L)) : [], ttm = rows.slice(-12), aq = agg(q), at = agg(ttm);
    const open = C.openingGWP;
    const gwpAnn = ttm.length ? at.gwp * 12 / ttm.length : open;
    const a = s.rein.active, cap = s.cap;
    const last24 = rows.slice(-24);
    const over = s.over ? scorecard(s) : termChooser(s);
    const L1 = s.last ? s.last.detail : null;
    const closeRows = L1 ? [
      ['Net earned premium', L1.fin.nep], ['Net claims incurred', -L1.fin.netInc], ['Expenses (net of commission)', -L1.fin.expenses], ['Reinsurance costs', -L1.fin.reinsCost],
      ['Underwriting result', L1.fin.uw, 1], ['Investment income', L1.fin.invIncome], ['Interest and other costs', -(L1.fin.interest + L1.fin.regCost)], ['Profit after tax', L1.fin.profit, 1],
    ] : [];
    const notes = L ? L.notes.concat(L.events.map((e) => e.name + ': gross £' + f1(e.gross) + 'm, net £' + f1(e.net) + 'm')) : [];
    const qEnd = [2, 5, 8, 11].indexOf(s.date.m) >= 0;
    const queued = [];
    if (qEnd && s.policy.dividendQ > 0) queued.push('Dividend of £' + f1(s.policy.dividendQ, 0) + 'm payable at this quarter end if solvency allows.');
    if (s.date.m === 0) queued.push('1 January: reinsurance terms reset.');
    if (s.pendingRaise) queued.push('Equity raise of £' + f1(s.pendingRaise.amount, 0) + 'm arrives in ' + Math.max(0, s.pendingRaise.due - s.t) + ' month(s).');
    return over +
      '<div class="panel"><h2>On your desk</h2><div class="desk">' + alerts(s).map((x) => '<a class="' + x.cls + '" href="' + x.href + '"><b>' + x.t + '</b><span>' + x.b + '</span></a>').join('') + '</div></div>' +  
      '<div class="panel"><div class="head"><div><div class="eyebrow">' + C.company.name + '</div><h1>Insurer overview</h1><div class="muted">' + (L ? 'Latest close: ' + L.label : 'Opening position') + '</div></div>' +
      '<span class="pill ' + cap.status.key + '">' + cap.status.label + ' · rated ' + C.rating.grades[s.rating.idx].label + '</span></div>' +
      '<div class="grid g4">' +
      '<div class="kpi"><div class="l">Quarter profit</div><div class="v">' + money(aq.profit) + '</div><div class="n">' + (q.length ? q.length + ' month' + (q.length > 1 ? 's' : '') + ' closed this quarter' : 'No months closed') + '</div></div>' +
      '<div class="kpi"><div class="l">Combined ratio</div><div class="v">' + (ttm.length ? pct(crOf(at)) : '—') + '</div><div class="n">Net, ' + (ttm.length ? 'last ' + ttm.length + ' month' + (ttm.length > 1 ? 's' : '') : 'no months yet') + ' (below 100% = underwriting profit)</div></div>' +
      '<div class="kpi"><div class="l">Return on equity</div><div class="v">' + (ttm.length ? pct(at.profit * 12 / ttm.length / f.equity) : '—') + '</div><div class="n">Annualised, after tax</div></div>' +
      '<div class="kpi"><div class="l">Share price</div><div class="v">£' + f1(f.price, 3) + '</div><div class="n">' + signed(E.tsr(s) * 100) + '% total return since opening</div></div></div>' +
      '<div class="grid g4" style="margin-top:14px">' +
      '<a class="card" href="#/' + KEYS[0] + '"><h3>Underwriting ↗</h3><div class="v">' + money(gwpAnn) + '</div><div class="n">Gross written premium, annualised</div><div class="n">' + KEYS.map((k) => num(s.prod[k].policies) + ' ' + C.products[k].name.toLowerCase()).join(' · ') + ' policies</div></a>' +
      '<a class="card" href="#/claims"><h3>Claims &amp; reserving ↗</h3><div class="v">' + money(f.grossRes) + '</div><div class="n">Gross claims reserves incl. IBNR</div><div class="n">' + money(L ? L.paid : 0) + ' paid last month</div></a>' +
      '<a class="card" href="#/reins"><h3>Reinsurance ↗</h3><div class="v">' + pct(a.qs, 0) + ' quota share</div><div class="n">Cat XL £' + a.lim + 'm excess of £' + a.ret + 'm</div><div class="n">Renews 1 January</div></a>' +
      '<a class="card" href="#/finance"><h3>Finance &amp; capital ↗</h3><div class="v">' + money(cap.own) + '</div><div class="n">Own funds vs SCR of ' + money(cap.scr) + '</div><div class="n">' + money(f.investments) + ' invested</div></a></div></div>' +
      '<div class="panel"><div class="head"><h2>Capital &amp; risk</h2><a href="#/risk">Risk &amp; regulatory →</a></div><div class="grid g2"><div>' +
      meter('Solvency UK coverage', pct(cap.cov, 0), cap.cov / 2.5, { tick: s.policy.targetSolvency / 2.5, tickLabel: 'Your target', tone: cap.cov < C.solvency.amber ? 'bad' : cap.cov < s.policy.targetSolvency ? 'warn' : '', note: 'Target ' + pct(s.policy.targetSolvency, 0) + ' · PRA amber below ' + pct(C.solvency.amber, 0) }) +
      meter('1-in-200 storm, net of reinsurance, vs own funds', pct((cap.parts.cat || 0) / cap.own, 0), (cap.parts.cat || 0) / cap.own / 0.5, { note: 'About ' + money(cap.parts.cat || 0) + ' after quota share and cat cover' }) +
      '</div><div>' +
      meter('Assets ÷ gross claims reserves', f1(f.investments / Math.max(1, f.grossRes), 1) + '×', f.investments / Math.max(1, f.grossRes) / 6, { note: 'Liquidity cushion for claims payments' }) +
      meter('FCA conduct risk score', f1(s.reg.fcaScore, 0) + ' / 100', s.reg.fcaScore / 100, { tone: s.reg.fcaScore > C.fca.enforceScore ? 'bad' : s.reg.fcaScore > C.fca.reviewScore - 10 ? 'warn' : '', tick: C.fca.enforceScore / 100, tickLabel: 'Enforcement risk', note: 'Fair value, complaints and claims handling' + (s.reg.review ? ' · FCA review open' : '') }) +
      '</div></div></div>' +
      '<div class="panel"><div class="head"><h2>Recent months</h2><span class="muted small">Independent scales · last ' + Math.min(24, rows.length) + ' months</span></div><div class="grid g3">' +
      spark(last24.map((r) => r.profit), 'Monthly profit after tax') + spark(last24.map((r) => r.cr), 'Monthly combined ratio', (v) => pct(v, 0)) +
      spark(last24.map((r) => KEYS.reduce((a, k) => a + r.policies[k], 0)), 'Policies in force', num) + spark(last24.map((r) => r.equity), 'Shareholders’ equity') +
      spark(last24.map((r) => r.cov), 'Solvency coverage', (v) => pct(v, 0)) + spark(last24.map((r) => r.price), 'Share price', (v) => '£' + f1(v, 2)) + '</div></div>' +
      '<div class="grid g2"><div class="panel"><h2>Latest monthly close</h2>' + (L1
        ? '<table>' + closeRows.map((r) => '<tr' + (r[2] ? ' class="tot"' : '') + '><td>' + r[0] + '</td><td>' + money(r[1]) + '</td></tr>').join('') + '</table>' +
          (notes.length ? '<h3 style="margin-top:14px">What happened</h3><ul class="log">' + notes.map((n) => '<li>' + n + '</li>').join('') + '</ul>' : '')
        : '<p class="muted">No monthly results yet.</p>') + '</div>' +
      '<div class="panel"><h2>Next monthly close</h2>' + (queued.length ? '<ul class="log">' + queued.map((n) => '<li>' + n + '</li>').join('') + '</ul>' : '<p class="muted">Nothing special queued. Pricing, claims handling and investment settings apply immediately.</p>') + '</div></div>';
  };

  function product(s, k) {
    const cfg = C.products[k], P = s.prod[k], pol = s.policy[k], m = s.market;
    const mk = m.price[k], price = mk * (1 + pol.priceVsMkt / 100), rel = price / mk;
    const be = breakEven(s, k), ind = be / price;
    const rank = Math.max(1, Math.min(20, Math.round(11 + 80 * (rel - 1))));
    const L = s.last ? s.last.detail.u[k] : null;
    const rows = s.history.slice(-24);
    const tabs = '<div class="tabs">' + LK().map((x) => '<a href="#/' + x + '" class="' + (x === k ? 'on' : '') + '">' + C.products[x].name + '</a>').join('') + '</div>';
    return tabs +
      '<div class="grid g2"><div class="panel"><div class="eyebrow">Operate</div><h2>' + cfg.name + ' decisions</h2>' +
      slider(k + '.priceVsMkt', 'Price vs market average', (cfg.priceRange || [-15, 15])[0], (cfg.priceRange || [-15, 15])[1], 0.5, 'sign', cfg.priceNote || 'Applies to new and renewing customers alike. Price-walking is banned, so renewals cannot be charged more than new customers.') +
      select(k + '.appetite', 'Underwriting appetite', [['tight', 'Tight: fewer, better risks'], ['standard', 'Standard'], ['broad', 'Broad: more volume, worse risks']], 'Broad appetite adds volume but also claims cost.') +
      slider(k + '.marketing', 'Marketing & PCW investment', 0.5, 2, 0.1, 'x', '1.00× is £' + f1(cfg.mktBase, 1) + 'm a month. Returns diminish, and extra volume only pays if your prices are adequate.') +
      slider(k + '.handling', 'Claims handling investment', 0.7, 1.4, 0.05, 'x', 'Better handling cuts leakage and improves retention and complaints, at a cost. Under-investing raises FCA risk.') +
      '</div><div class="panel"><div class="eyebrow">Position</div><h2>' + cfg.name + ' market position</h2><table>' +
      '<tr><td>Your average price</td><td>£' + f1(price, 0) + '</td></tr>' +
      '<tr><td>Market average price</td><td>£' + f1(mk, 0) + '</td></tr>' +
      '<tr><td>Typical comparison-site rank</td><td>~' + rank + ' of 20</td></tr>' +
      '<tr><td>Indicative break-even premium</td><td>£' + f1(be, 0) + '</td></tr>' +
      '<tr class="tot"><td>Indicated cost ÷ premium</td><td>' + pct(ind, 0) + '</td></tr>' +
      '<tr><td>Policies in force</td><td>' + num(P.policies) + '</td></tr>' +
      '<tr><td>Renewal rate</td><td>' + (L ? pct(L.ret, 1) : pct(cfg.ret0, 1)) + '</td></tr>' +
      '<tr><td>New customers last month</td><td>' + (L ? num(L.nb) : '—') + '</td></tr>' +
      '<tr><td>Customers lost last month</td><td>' + (L ? num(L.lapses) : '—') + '</td></tr>' +
      '<tr><td>Claims inflation (annual)</td><td>' + pct(m.infl[k].rate, 1) + '</td></tr></table>' +
      '<p class="muted small">Break-even is an estimate from your own cost model. It excludes investment income (roughly 5-8 points of premium) and true claims costs only emerge as claims develop.</p></div></div>' +
      '<div class="panel"><h2>' + cfg.name + ' trends</h2><div class="grid g3">' +
      spark(rows.map((r) => r.policies[k]), 'Policies in force', num) +
      spark(rows.map((r) => r.priceRel[k]), 'Your price relative to market', (v) => f1(v, 3) + '×') +
      spark(rows.map((r) => r.incBy[k] / r.earnedBy[k]), 'Gross loss ratio (monthly)', (v) => pct(v, 0)) + '</div></div>';
  }
  KEYS.forEach((k) => { views[k] = (s) => (H.isLive(s, k) ? product(s, k) : views.expand(s)); });

  function reservePanel(s, k) {
    const v = NS.modules.claims.reserveView(s, k), cols = Math.max.apply(null, v.rows.map((r) => r.cum.length).concat([1]));
    const rows = v.rows.filter((r) => r.cum.length > 0 || r.cur > 0).slice(-6);
    const pos = { below: ['red', 'Below the range: expect strengthening'], inside: ['ok', 'Inside the range'], above: ['watch', 'Above the range: prudent, releases likely'] }[v.position];
    return '<h3>' + C.products[k].name + '</h3>' +
      '<div class="grid g3"><div><div class="muted small">Booked unpaid, finished years</div><div class="big">' + money(v.booked, 0) + '</div></div>' +
      '<div><div class="muted small">Actuaries’ central estimate</div><div class="big">' + money(v.central, 0) + '</div><div class="muted small">Range ' + money(v.low, 0) + ' to ' + money(v.high, 0) + '</div></div>' +
      '<div><div class="muted small">Your position</div><div><span class="pill ' + pos[0] + '">' + pos[1] + '</span></div><div class="muted small">' + signed((v.booked / Math.max(1, v.central) - 1) * 100) + '% against central</div></div></div>' +
      '<div class="table-wrap"><table><tr><th>Accident year</th>' + Array.from({ length: cols }, (_, j) => '<th>End yr ' + (j + 1) + '</th>').join('') + '<th>Paid to date</th><th>Est. ultimate</th><th>Booked unpaid</th></tr>' +
      rows.map((r) => '<tr><td>' + r.ay + (r.complete ? '' : ' (in progress)') + '</td>' + Array.from({ length: cols }, (_, j) => '<td>' + (r.cum[j] !== undefined ? f1(r.cum[j], 0) : '') + '</td>').join('') +
        '<td>' + f1(r.cur, 0) + '</td><td>' + (r.ult === null ? '—' : f1(r.ult, 0)) + '</td><td>' + f1(r.booked, 0) + '</td></tr>').join('') + '</table></div>';
  }

  views.claims = function (s) {
    const L = s.last, rows = s.history, ttm = rows.slice(-12), at = agg(ttm);
    const evs = [];
    for (let i = rows.length - 1; i >= 0 && evs.length < 8; i--) rows[i].events.forEach((e) => evs.push({ label: rows[i].label, e }));
    const dev = L ? L.detail.cl : null;
    return '<div class="panel"><div class="eyebrow">Operate</div><h1>Claims &amp; reserving</h1>' +
      '<p class="muted">Each month of accidents is booked at your actuaries’ best estimate. The true cost emerges slowly as claims are paid, so reserves can later be released or need strengthening.</p>' +
      slider('prudence', 'Reserving prudence', 0, 0.1, 0.005, 'pc1', 'Margin added to unpaid claims above best estimate. More prudence lowers profit today but cushions against bad surprises.') + '</div>' +
      '<div class="grid g2"><div class="panel"><h2>Reserves by product</h2><div class="table-wrap"><table><tr><th>Product</th><th>Gross reserves</th><th>Paid last month</th><th>Incurred last month</th><th>Prior-period movement</th></tr>' +
      LK().map((k) => '<tr><td>' + C.products[k].name + '</td><td>' + money(cohortRes(s, k)) + '</td><td>' + (dev ? money(dev[k].paid) : '—') + '</td><td>' + (dev ? money(dev[k].inc) : '—') + '</td><td>' + (dev ? signed(dev[k].incDev) + 'm' : '—') + '</td></tr>').join('') +
      '<tr class="tot"><td>Total</td><td>' + money(s.fin.grossRes) + '</td><td>' + (L ? money(L.paid) : '—') + '</td><td>' + (L ? money(L.grossInc) : '—') + '</td><td>' + (L ? signed(L.devPrior) + 'm' : '—') + '</td></tr></table></div>' +
      '<p class="muted small">Prior-period movement: positive means reserves for earlier months were strengthened (bad news); negative means a release.</p></div>' +
      '<div class="panel"><h2>Last 12 months</h2><table>' +
      '<tr><td>Gross claims incurred</td><td>' + (ttm.length ? money(at.grossInc) : '—') + '</td></tr>' +
      '<tr><td>Gross loss ratio</td><td>' + (ttm.length ? pct(at.grossInc / at.earned) : '—') + '</td></tr>' +
      '<tr><td>Claims paid</td><td>' + (ttm.length ? money(at.paid) : '—') + '</td></tr>' +
      '<tr><td>Net prior-period movement</td><td>' + (ttm.length ? signed(at.dev) + 'm' : '—') + '</td></tr></table>' +
      spark(rows.slice(-24).map((r) => r.devPrior), 'Prior-period reserve movement (monthly)') + '</div></div>' +
      '<div class="panel"><h2>Reserve triangles &amp; the actuaries’ range</h2>' +
      '<p class="muted small">Each row is an accident year; each column is how much of it had been paid by the end of each year after. The actuaries project the finished years to their final cost (chain ladder) and give a range, so you can judge whether your booked reserves look thin, fair or generous. The central estimate carries an error of its own, so treat the range as a guide, not the truth.</p>' +
      LK().filter((k) => s.tri && s.tri[k]).map((k) => reservePanel(s, k)).join('') + '</div>' +
      '<div class="panel"><h2>Weather &amp; catastrophe events</h2>' + (evs.length
        ? '<div class="table-wrap"><table><tr><th>When</th><th>Event</th><th>Lines hit</th><th>Gross loss</th><th>Reinsurance recovery</th><th>Net to you</th></tr>' + evs.map((x) => '<tr><td>' + x.label + '</td><td>' + x.e.name + '</td><td>' + Object.keys(x.e.lines || {}).filter((k) => x.e.lines[k] > 0).map((k) => C.products[k].name + ' ' + money(x.e.lines[k])).join(', ') + '</td><td>' + money(x.e.gross) + '</td><td>' + money(x.e.rec) + '</td><td>' + money(x.e.net) + '</td></tr>').join('') + '</table></div>'
        : '<p class="muted">' + (C.hasPerils ? 'No storms, floods or other catastrophe events yet. Winter is the dangerous season for property books.' : 'This profile has no catastrophe perils.') + '</p>') + '</div>';
  };

  views.expand = function (s) {
    const o = E.expansionOffer(s);
    if (!o) return '<div class="panel"><div class="eyebrow">Operate</div><h1>New line of business</h1><p class="muted">This insurer has no new line on offer.</p></div>';
    const exposed = C.keys.filter((k) => k !== o.product && H.isLive(s, k) && C.products[k].perils.some((p) => o.perils.indexOf(p) >= 0)).map((k) => C.products[k].name.toLowerCase());
    const head = '<div class="panel"><div class="eyebrow">Operate</div><h1>' + o.headline + '</h1>';
    if (o.status === 'launched') return head + '<p>' + o.name + ' is running. Manage it from its own tab.</p><p><a class="btn btn-primary" href="#/' + o.product + '">Go to ' + o.name + '</a></p></div>';
    if (o.status === 'lapsed') return head + '<p class="muted">The window for this opportunity has closed. Another chance may come in a future game.</p></div>';
    return head + '<p>' + o.blurb + '</p>' +
      (o.status === 'early' ? '<div class="lock">This opportunity opens in ' + o.opensIn + ' months (January of year 3).</div>' : '<div class="lock" style="background:#dcfae6;color:#067647">Open for ' + o.closesIn + ' more months. You can launch once; after that it stays.</div>') + '</div>' +
      '<div class="grid g2"><div class="panel"><h2>What it involves</h2><table>' +
      '<tr><td>Premium at full size</td><td>' + money(o.gwp, 0) + ' a year (you start at about ' + money(o.startGwp, 0) + ')</td></tr>' +
      '<tr><td>Set-up cost</td><td>' + money(o.setupCost, 0) + ' over the first year</td></tr>' +
      '<tr><td>Extra capital at full size</td><td>about ' + money(o.capital, 0) + ' before diversification</td></tr>' +
      '<tr><td>Weather exposure</td><td>' + (o.perils.length ? o.perils.map((p) => C.perils[p].label.toLowerCase()).join(' and ') : 'none') + '</td></tr>' +
      '<tr><td>Your capital now</td><td>' + pct(s.cap.cov, 0) + ' coverage, ' + money(s.cap.headroom, 0) + ' of room for dividends</td></tr></table></div>' +
      '<div class="panel"><h2>What to weigh</h2><ul>' +
      '<li><b>Growth:</b> a new line grows the book and the share price rewards it, and it gets a launch push in its first three years.</li>' +
      '<li><b>Diversification:</b> a different line of business lowers the capital charged per pound of premium across the whole firm.</li>' +
      (exposed.length ? '<li><b>But shared weather:</b> it is hit by the same storms and floods as your ' + exposed.join(' and ') + ' book, so one bad winter hits both, and your catastrophe cover has to stretch further.</li>' : '') +
      '<li><b>Risk:</b> it starts below full size, so costs bite at first, and the capital arrives before the profit.</li></ul>' +
      (o.status === 'open' ? '<p><button class="btn btn-primary" data-act="launch">Launch ' + o.name + '</button></p><p class="muted small">Or ignore this: the window closes by itself and nothing else changes.</p>' : '') + '</div></div>';
  };

  views.reins = function (s) {
    const open = reinWindow(s), p = s.policy.reins, a = s.rein.active, rm = NS.modules.reinsurance;
    const quote = rm.rolFor(s, p.ret, p.lim);
    const L = s.last ? s.last.detail.re : null;
    return '<div class="panel"><div class="eyebrow">Operate</div><h1>Reinsurance</h1>' +
      (open ? '<div class="lock" style="background:#dcfae6;color:#067647">Renewal window open. Changes take effect on 1 January' + (s.t === 0 ? ' (immediately, as the game starts).' : '.') + '</div>'
        : '<div class="lock">Terms are fixed until the December renewal window. You can review them but not change them.</div>') + '</div>' +
      '<div class="grid g2"><div class="panel"><h2>Next year’s programme</h2>' +
      select('reins.qs', 'Quota share', C.reins.qsOptions.map((v) => [v, pct(v, 0) + ' of all premium and claims ceded']), 'Frees up capital and smooths results, but gives away profit and investment income. Ceding commission is ' + pct(C.reins.qsCommission, 1) + '.', !open, true) +
      select('reins.ret', 'Catastrophe retention', C.reins.retOptions.map((v) => [v, '£' + v + 'm per event']), 'Storm and flood losses below this are yours.', !open, true) +
      select('reins.lim', 'Catastrophe limit', C.reins.limOptions.map((v) => [v, '£' + v + 'm of cover']), 'Cover above the retention, with one reinstatement.', !open, true) +
      Object.keys(C.perils).filter((pk) => C.perils[pk].scheme && C.keys.some((k) => (C.products[k].cededPerils || []).indexOf(pk) >= 0)).map((pk) => {
        const sc = C.perils[pk].scheme, ind = rm.schemeIndication(s, pk, sc.levels[p.scheme[pk]].cede);
        return select('reins.scheme.' + pk, sc.label + ' ceding', sc.levels.map((l, i) => [i, l.label + ' (' + pct(l.cede, 0) + ' of eligible ' + C.perils[pk].label.toLowerCase() + ' losses)']),
          'Standard is ' + pct(sc.levels[sc.default].cede, 0) + '. Ceding more shrinks your ' + C.perils[pk].label.toLowerCase() + ' tail and the capital it needs, but costs premium: ' +
          (Math.abs(ind.cost) < 0.005 ? 'the standard level adds nothing to the market price.' : ind.cost > 0 ? 'about ' + money(ind.cost, 1) + ' a year more than standard.' : 'about ' + money(-ind.cost, 1) + ' a year less than standard, for more risk.'), !open, true);
      }).join('') +
      '<table><tr><td>Indicative cat XL rate on line</td><td>' + pct(quote, 2) + '</td></tr><tr><td>Indicative annual cat XL premium</td><td>' + money(quote * p.lim, 2) + '</td></tr>' +
      '<tr><td>Reinsurance market tightness</td><td>' + f1(s.market.rolIdx, 2) + '× (rises after big losses)</td></tr></table></div>' +
      '<div class="panel"><h2>Current contract</h2><table>' +
      '<tr><td>Quota share</td><td>' + pct(a.qs, 0) + '</td></tr><tr><td>Cat XL</td><td>£' + a.lim + 'm excess of £' + a.ret + 'm</td></tr>' +
      Object.keys(a.scheme || {}).filter((pk) => C.keys.some((k) => (C.products[k].cededPerils || []).indexOf(pk) >= 0)).map((pk) => '<tr><td>' + C.perils[pk].scheme.label + ' ceded</td><td>' + pct(a.scheme[pk], 0) + ' of eligible losses</td></tr>').join('') +
      (s.rein.topUp ? '<tr><td>Emergency top-up</td><td>£' + s.rein.topUp.lim + 'm extra limit to the end of ' + E.dateAt(s, s.rein.topUp.t).y + ' (cost ' + money(s.rein.topUp.price, 1) + ')</td></tr>' : '') +
      '<tr><td>Rate on line (locked)</td><td>' + pct(a.rol, 2) + '</td></tr><tr><td>Annual cat XL premium</td><td>' + money(a.lim * a.rol, 2) + '</td></tr>' +
      '<tr><td>Cat recoveries this year</td><td>' + money(s.rein.recYTD) + ' of ' + money(2 * a.lim, 0) + ' aggregate cap</td></tr>' +
      '<tr><td>Premium ceded last month</td><td>' + (L ? money(L.cededEarned, 2) : '—') + '</td></tr>' +
      '<tr><td>Ceding commission last month</td><td>' + (L ? money(L.commission, 2) : '—') + '</td></tr></table>' +
      '<p class="muted small">Quota share also cedes a share of your claims reserves. Reinsurers carry counterparty credit risk in your solvency calculation.</p></div></div>' + emergencyPanel(s);
  };

  /** Emergency catastrophe cover: bought mid-year, priced dearly. Shown only where the profile switches it on. */
  function emergencyPanel(s) {
    const st = E.emergencyStatus(s).top;
    if (!st.enabled) return '';
    return '<div class="panel"><div class="eyebrow">Emergency action</div><h2>Emergency catastrophe cover</h2>' +
      '<p class="muted">Extra limit above the same retention for the rest of ' + s.date.y + ', bought outside the renewal window. Reinsurers charge today’s market rate on line (' + f1(s.market.rolIdx, 2) + '× normal) times ' + f1(C.emergency.topUp.priceMult, 1) + ', as a one-off premium, and cover only events that happen after you buy.</p>' +
      (st.available
        ? '<div>' + st.options.map((o) => '<button class="btn" data-act="topup" data-lim="' + o.lim + '">Buy £' + o.lim + 'm for ' + money(o.price, 1) + '</button>').join(' ') + '</div>'
        : '<div class="lock">' + (st.bought ? 'You have £' + st.bought.lim + 'm of emergency cover in force until the end of the year.' : st.reason) + '</div>') + '</div>';
  }

  views.invest = function (s) {
    const st = C.invest[s.policy.invest], L = s.last, rows = s.history, f = s.fin;
    const ytd = L ? agg(rows.filter((r) => r.y === L.y)) : agg([]);
    return '<div class="panel"><div class="eyebrow">Operate</div><h1>Investments</h1>' +
      '<p class="muted">Your float (premiums held until claims are paid, plus shareholders’ capital) is invested. Riskier portfolios earn more on average, swing more, and need more regulatory capital.</p></div>' +
      '<div class="grid g2"><div class="panel"><h2>Strategy</h2>' +
      select('invest', 'Portfolio', Object.keys(C.invest).map((k) => [k, C.invest[k].label]), 'Expected yield ' + pct(s.market.bankRate + st.spread, 1) + ' a year, typical swing about ' + pct(st.vol, 1) + ' a year' + (st.crashProb > 0 ? ', plus about a ' + pct(1 - Math.pow(1 - st.crashProb, 12), 0) + ' chance each year of a sharp sell-off costing around ' + pct(st.crash, 0) + ' of the portfolio.' : ', with no sell-off risk.')) +
      '<table><tr><td>Solvency capital charge on assets</td><td>' + pct(st.riskCharge, 0) + ' (' + money(Math.max(0, f.investments) * st.riskCharge) + ')</td></tr></table></div>' +
      '<div class="panel"><h2>Portfolio</h2><table><tr><td>Invested assets</td><td>' + money(f.investments) + '</td></tr>' +
      '<tr><td>Bank Rate</td><td>' + pct(s.market.bankRate, 2) + '</td></tr>' +
      '<tr><td>Investment income last month</td><td>' + (L ? money(L.invIncome) : '—') + '</td></tr>' +
      '<tr><td>Investment income this year</td><td>' + money(ytd.inv) + '</td></tr></table>' +
      spark(rows.slice(-24).map((r) => r.invIncome), 'Monthly investment income') + '</div></div>';
  };

  function plTable(cols) {
    const defs = [['Gross written premium', 'gwp', 1], ['Net earned premium', 'nep', 1], ['Net claims incurred', 'netInc', -1], ['Expenses, net of ceding commission', 'exp', -1], ['Reinsurance costs (cat XL)', 're', -1],
      ['Underwriting result', 'uw', 1, 'tot'], ['Investment income', 'inv', 1], ['Interest on subordinated debt', 'int', -1], ['Regulatory & operational costs', 'reg', -1],
      ['Profit before tax', 'pbt', 1, 'tot'], ['Tax', 'tax', -1], ['Profit after tax', 'profit', 1, 'tot']];
    return '<div class="table-wrap"><table><tr><th></th>' + cols.map((c) => '<th>' + c.name + '</th>').join('') + '</tr>' +
      defs.map((d) => '<tr' + (d[3] ? ' class="tot"' : '') + '><td>' + d[0] + '</td>' + cols.map((c) => '<td>' + (c.a.n ? money(c.a[d[1]] * d[2]) : '—') + '</td>').join('') + '</tr>').join('') +
      '<tr><td>Combined ratio (net)</td>' + cols.map((c) => '<td>' + (c.a.n ? pct(crOf(c.a)) : '—') + '</td>').join('') + '</tr></table></div>';
  }

  function raiseBox(s) {
    const q = E.raiseQuote(s), pr = q.pending, blocked = !!pr || q.cooldownLeft > 0 || !!s.over;
    let note;
    if (pr) note = 'Pending: £' + f1(pr.amount, 0) + 'm announced, arriving in ' + Math.max(0, pr.due - s.t) + ' month' + (pr.due - s.t === 1 ? '' : 's') + ' at a ' + pct(pr.disc, 0) + ' discount to the share price.';
    else if (q.cooldownLeft > 0) note = 'You raised recently. Investors need ' + q.cooldownLeft + ' more month' + (q.cooldownLeft > 1 ? 's' : '') + ' before another raise.';
    else note = 'Today’s terms: funds arrive in ' + q.delay + ' months, issued at a ' + pct(q.disc, 0) + ' discount to the share price (it widens when coverage is weak: coverage is ' + pct(q.cov, 0) + ' now), plus ' + pct(q.cost, 0) + ' costs. Raise before you are in trouble, not after.';
    return '<label class="ctl"><span class="ctl-l">Raise new equity</span><span></span><input type="number" id="raise-amt" min="0" step="' + C.limits.raiseStep + '" value="' + C.limits.raiseDefault + '"' + (blocked ? ' disabled' : '') + '><span class="hint">' + note + '</span></label>' +
      '<button class="btn btn-primary" id="btn-raise"' + (blocked ? ' disabled' : '') + '>Announce equity raise</button>';
  }

  views.finance = function (s) {
    const L = s.last, rows = s.history, f = s.fin;
    const cols = L ? [
      { name: 'Last month', a: agg([L]) },
      { name: 'This quarter', a: agg(rows.filter((r) => sameQuarter(r, L))) },
      { name: 'This year', a: agg(rows.filter((r) => r.y === L.y)) },
      { name: 'Last 12 months', a: agg(rows.slice(-12)) }] : [{ name: 'Last month', a: agg([]) }, { name: 'This quarter', a: agg([]) }, { name: 'This year', a: agg([]) }, { name: 'Last 12 months', a: agg([]) }];
    const ta = f.investments + f.riRes + f.riUPR, liab = f.grossRes + f.upr + f.otherLiab + C.subDebt;
    const ytd = L ? agg(rows.filter((r) => r.y === L.y)).div : 0;
    return '<div class="panel"><div class="eyebrow">Oversight</div><h1>Finance &amp; capital</h1><h2>Profit &amp; loss</h2>' + plTable(cols) + '</div>' +
      '<div class="grid g2"><div class="panel"><h2>Balance sheet</h2><table>' +
      '<tr><td>Invested assets</td><td>' + money(f.investments) + '</td></tr><tr><td>Reinsurers’ share of claims reserves</td><td>' + money(f.riRes) + '</td></tr><tr><td>Reinsurers’ share of unearned premium</td><td>' + money(f.riUPR) + '</td></tr>' +
      '<tr class="tot"><td>Total assets</td><td>' + money(ta) + '</td></tr>' +
      '<tr><td>Gross claims reserves</td><td>' + money(f.grossRes) + '</td></tr><tr><td>Unearned premium reserve</td><td>' + money(f.upr) + '</td></tr><tr><td>Other liabilities</td><td>' + money(f.otherLiab) + '</td></tr><tr><td>Subordinated debt (Tier 2)</td><td>' + money(C.subDebt) + '</td></tr>' +
      '<tr class="tot"><td>Shareholders’ equity</td><td>' + money(ta - liab) + '</td></tr></table>' +
      '<p class="muted small">Book value per share £' + f1(f.equity / f.shares, 3) + ' · ' + f1(f.shares, 1) + 'm shares · dividends paid this year ' + money(ytd) + '.</p></div>' +
      '<div class="panel"><h2>Capital decisions</h2>' +
      slider('dividendQ', 'Dividend per quarter', 0, C.limits.dividendMax, C.limits.dividendStep, 'm0', '' + (C.dividend.declaredAhead ? 'Declared now, paid at the next quarter end after this one' : 'Paid at each quarter end') + ' if the PRA agrees: it must leave coverage above ' + pct(C.pra.divFloor + C.pra.divStress, 0) + ' after a bad year. Right now the PRA would allow up to ' + money(s.cap.headroom || 0, 0) + ' in total. Shareholders like dividends, regulators like buffers.') +
      slider('targetSolvency', 'Your solvency target', 1.2, 2.2, 0.05, 'pc0', 'Your own risk appetite. The PRA expects you to stay well above 100%.') +
      dividendSuspendBox(s) + raiseBox(s) + '</div></div>';
  };

  function dividendSuspendBox(s) {
    const st = E.emergencyStatus(s).div;
    if (!st.enabled) return '';
    return '<div class="ctl" style="display:block"><span class="ctl-l">Suspend the dividend</span>' +
      '<p class="muted small">' + (C.dividend.declaredAhead ? 'Dividends are declared a quarter ahead, so the slider above only changes the payment after next. ' : '') +
      'Suspending cancels the declared dividend now and bars dividends for ' + st.lockMonths + ' months. Investors read it as distress: the share price carries about a ' + pct(st.penalty, 0) + ' discount while it lasts.</p>' +
      (st.available ? '<button class="btn" data-act="suspend">Suspend dividends for ' + st.lockMonths + ' months</button>' : '<div class="lock">' + st.reason + '</div>') + '</div>';
  }

  views.risk = function (s) {
    const c = s.cap, p = c.parts, g = s.reg;
    const comps = [['Premium & reserve', p.premRes, 'a'], ['Catastrophe (net)', p.cat, ''], ['Market (investments)', p.market, 'g'], ['Reinsurer credit', p.credit, ''], ['Operational', p.op, '']];
    const mx = Math.max.apply(null, comps.map((x) => x[1]).concat([1]));
    const tax = C.taxRate;
    const catHit = p.cat;
    const stress1 = (c.own - catHit * (1 - tax)) / c.scr;
    const mktHit = Math.max(0, s.fin.investments) * C.invest[s.policy.invest].riskCharge;
    const stress2 = (c.own - mktHit * (1 - tax)) / c.scr;
    const lr = g.lrTTM;
    return '<div class="panel"><div class="head"><div><div class="eyebrow">Oversight</div><h1>Risk &amp; regulatory</h1></div><span class="pill ' + c.status.key + '">' + c.status.label + '</span></div>' +
      '<div class="grid g3"><div><div class="muted small">Solvency UK coverage</div><div class="big">' + pct(c.cov, 0) + '</div><div class="muted small">Own funds ' + money(c.own) + ' ÷ SCR ' + money(c.scr) + '</div></div>' +
      '<div><div class="muted small">Stress: 1-in-200 storm or flood</div><div class="big">' + pct(stress1, 0) + '</div><div class="muted small">Coverage afterwards (after tax relief)</div></div>' +
      '<div><div class="muted small">Stress: investment sell-off</div><div class="big">' + pct(stress2, 0) + '</div><div class="muted small">Coverage after a ' + pct(C.invest[s.policy.invest].riskCharge, 0) + ' fall</div></div></div></div>' +
      '<div class="grid g2"><div class="panel"><h2>PRA dividend assessment</h2>' +
      '<p class="muted small">Before any dividend the PRA asks: after paying, and after a bad year (a loss of ' + pct(C.pra.divStress, 0) + ' of the SCR), would you still be above ' + pct(C.pra.divFloor, 0) + '? Dividends are cut back to whatever passes that test.</p>' +
      '<table><tr><td>Own funds</td><td>' + money(c.own, 0) + '</td></tr><tr><td>Level the PRA wants to protect (' + pct(C.pra.divFloor + C.pra.divStress, 0) + ' of SCR)</td><td>' + money((C.pra.divFloor + C.pra.divStress) * c.scr, 0) + '</td></tr>' +
      '<tr class="tot"><td>Room for dividends now</td><td>' + money(c.headroom, 0) + '</td></tr>' +
      '<tr><td>Dividend you have planned</td><td>' + money(s.policy.dividendQ, 0) + ' a quarter' + (s.policy.dividendQ > c.headroom ? ' ⚠ above the room available' : '') + '</td></tr></table></div>' +
      '<div class="panel"><h2>Financial-strength rating</h2><div class="big">' + C.rating.grades[s.rating.idx].label + '</div>' +
      '<p class="muted small">Set from solvency coverage and how steady your earnings are (' + pct(s.fin.volRatio || 0, 1) + ' volatility against equity). Reinsurance smooths results and so protects the rating. The rating affects new business (' + f1(C.rating.grades[s.rating.idx].vol, 2) + '× normal) and reinsurance prices (' + f1(C.rating.grades[s.rating.idx].rol, 2) + '× normal).</p>' +
      '<table>' + C.rating.grades.map((g, i) => '<tr' + (i === s.rating.idx ? ' class="tot"' : '') + '><td>' + g.label + (i === s.rating.idx ? ' (you)' : '') + '</td><td>from a score of ' + g.min + '</td></tr>').join('') + '</table>' +
      '<p class="muted small">Your score: ' + f1(s.rating.score, 0) + ' / 100.</p></div></div>' +
      '<div class="grid g2"><div class="panel"><h2>What drives your capital requirement</h2><div class="bars">' + comps.map((x) => '<div class="b"><span>' + x[0] + '</span><div><div class="bar ' + x[2] + '" style="width:' + (x[1] / mx * 100).toFixed(0) + '%"></div></div><span class="num">' + money(x[1], 0) + '</span></div>').join('') + '</div>' +
      '<p class="muted small">Simplified standard-formula approach. Components combine with diversification, so the SCR (' + money(c.scr, 0) + ') is less than their sum.</p>' +
      '<table><tr><td>Amber (distributions blocked) below</td><td>' + pct(C.solvency.amber, 0) + '</td></tr><tr><td>Recovery plan below</td><td>' + pct(C.solvency.red, 0) + '</td></tr><tr><td>Resolution (two months) below</td><td>' + pct(C.solvency.resolution, 0) + '</td></tr></table></div>' +
      '<div class="panel"><h2>FCA &amp; Consumer Duty</h2>' +
      meter('Conduct risk score', f1(g.fcaScore, 0) + ' / 100', g.fcaScore / 100, { tone: g.fcaScore > C.fca.enforceScore ? 'bad' : g.fcaScore > C.fca.reviewScore - 10 ? 'warn' : '', tick: C.fca.enforceScore / 100, tickLabel: 'Enforcement risk', note: 'Above ' + C.fca.reviewScore + ' the FCA opens a review; above ' + C.fca.enforceScore + ' it can fine you' + (g.review ? ' · review open now' : '') }) +
      '<table><tr><td>Fair value: claims paid ÷ premium (12m)</td><td>' + (lr === null ? '—' : pct(lr, 0)) + (lr !== null && lr < g.fairValueFloor ? ' ⚠ below ' + pct(g.fairValueFloor, 0) : '') + '</td></tr>' +
      '<tr><td>Complaints index (100 = baseline)</td><td>' + f1(g.complaints, 0) + '</td></tr><tr><td>Fines and redress to date</td><td>' + money(g.fines) + '</td></tr>' +
      '<tr><td>Price walking</td><td>Banned (renewal = new business price)</td></tr></table>' +
      '<p class="muted small">Consumer Duty fair value: if less than ' + pct(g.fairValueFloor, 0) + ' of premium goes back out in claims for long, the FCA will say customers are overcharged. Skimping on claims handling (below ' + pct(C.fca.handlingFloor, 0) + ' of base spend) raises complaints and conduct risk too.</p></div></div>' +
      '<div class="panel"><h2>Event log</h2>' + (s.log.length ? '<ul class="log">' + s.log.slice(-12).reverse().map((l) => '<li><b>' + l.label + '</b> ' + l.text + '</li>').join('') + '</ul>' : '<p class="muted">Nothing has happened yet.</p>') + '</div>';
  };

  views.past = function (s) {
    const list = St.past().slice().reverse();
    return '<div class="panel"><div class="eyebrow">Review</div><h1>Past games</h1>' + (list.length
      ? '<div class="table-wrap"><table><tr><th>Finished</th><th>Seed</th><th>Term</th><th>Months</th><th>Total return</th><th>Final price</th><th>Coverage</th><th>Outcome</th></tr>' +
        list.map((p) => '<tr><td>' + p.end + '</td><td>' + p.seed + '</td><td>' + (p.term ? p.term + ' yr' : '—') + '</td><td>' + p.months + '</td><td>' + signed(p.tsr * 100) + '%</td><td>£' + f1(p.price, 2) + '</td><td>' + pct(p.cov, 0) + '</td><td>' + (p.over || (p.completed ? 'Term complete' : 'Retired')) + '</td></tr>').join('') + '</table></div>'
      : '<p class="muted">No finished games yet. Starting a new game records the one you are leaving.</p>') + '</div>';
  };

  views.board = function (s) {
    const board = (term) => {
      const cur = termYears(s) === term && s.t >= 12 ? Object.assign(E.summary(s), { end: E.label(s.date) + ' (current)' }) : null;
      const rows = St.leaderboard(term, cur);
      return '<h2>' + term + '-year games</h2>' + (rows.length
        ? '<table><tr><th>#</th><th>Game</th><th>Months</th><th>Total return</th><th>Outcome</th></tr>' + rows.map((r, i) => '<tr><td>' + (i + 1) + '</td><td>' + (r.current ? 'This game' : 'Seed ' + r.seed) + '</td><td>' + r.months + '</td><td>' + signed(r.tsr * 100) + '%</td><td>' + (r.over || (r.completed ? 'Term complete' : 'In progress')) + '</td></tr>').join('') + '</table>'
        : '<p class="muted">No finished ' + term + '-year games yet.</p>');
    };
    return '<div class="panel"><div class="eyebrow">Review</div><h1>Leaderboard</h1><p class="muted">Ranked by total shareholder return (share price change plus dividends). Each game length has its own table because a longer term is not comparable. Only completed terms and game overs count; abandoned games do not. Scores are stored in this browser only.</p>' +
      C.scoring.terms.map(board).join('') + '</div>';
  };

  views.help = function () {
    return '<div class="panel"><div class="eyebrow">Review</div><h1>How to play</h1>' +
      '<p>You run <b>' + C.company.name + '</b>, a UK general insurer selling ' + C.keys.filter((k) => C.dormant.indexOf(k) < 0).map((k) => C.products[k].name.toLowerCase()).join(' and ') + ' insurance (' + (C.channels || 'mostly through price-comparison websites') + '). Each month the market moves, customers shop around, claims arrive, and your finances and capital update. Your goal is the best total shareholder return without breaching regulatory capital. ' + (C.scoring.terms.length > 1 ? 'You choose a fixed term (' + C.scoring.terms.join(' or ') + ' years) before you start' : 'The term is fixed at ' + C.scoring.terms[0] + ' years') + ', and a final scorecard grades the result.</p>' + (C.scenario ? '<p><b>' + C.scenario.title + '.</b> ' + C.scenario.brief + ' When an event lands the run pauses, with the notice on your overview screen.</p>' : '') + (C.emergency.topUp.enabled || C.emergency.dividendSuspend.enabled ? '<p><b>Emergency actions.</b> ' + (C.emergency.topUp.enabled ? 'On the Reinsurance screen you can buy emergency catastrophe cover once something has gone wrong, at a high price. ' : '') + (C.emergency.dividendSuspend.enabled ? 'On Finance &amp; capital you can suspend the dividend at once, which keeps cash in but tells investors you are worried.' : '') + '</p>' : '') +
      '<h2>Each month</h2><ul><li><b>Price</b> against the market. Cheap wins customers but risks losses; dear loses them.</li><li><b>Claims</b> arrive, and are paid over months or years. Reserves are best estimates that can prove wrong.</li>' + (C.hasPerils ? '<li><b>Weather</b> hits property books (' + KEYS.filter((k) => C.products[k].perils.length).map((k) => C.products[k].name.toLowerCase()).join(', ') + '), mostly Oct to Mar.</li>' : '') + '<li><b>Reinsurance</b> is set once a year in the December renewal window.</li><li><b>Capital</b> is checked against a Solvency UK style requirement, and raising equity takes ' + C.equityRaise.delay + ' months.</li></ul>' +
      '<h2>Things worth knowing</h2><ul><li>Your <b>financial-strength rating</b> follows solvency coverage and how steady your earnings are. Reinsurance smooths results, which protects the rating, and a weak rating costs new business and makes cover dearer.</li><li>The <b>PRA assesses every dividend</b>: it must leave coverage above ' + pct(C.pra.divFloor + C.pra.divStress, 0) + ' even after a bad year, so a big dividend can be cut back.</li><li>Reinsurance terms, including how much flood risk you cede to <b>Flood Re</b>, are set each December. Runs stop in December so you never miss the window.</li><li>The Claims screen shows a <b>reserve triangle</b> and the actuaries’ range for each line, to help judge your reserves.</li>' + (C.expansion ? '<li>In January of year 3 you may be offered a <b>new line of business</b> (see On your desk). It adds growth and diversification, but shares your weather risk and needs capital first.</li>' : '') + '<li><li>The market runs in <b>cycles</b>: soft markets squeeze everyone, hard markets reward discipline.</li><li><b>Claims inflation</b> hits you before competitors reprice. Price ahead of it.</li><li>Cheap prices attract <b>adverse selection</b>, with worse risks on average.</li><li>The FCA bans <b>price walking</b>, so renewal prices equal new-business prices.</li><li>Reserves for recent months are estimates. Adverse development shows up in later months.</li><li>The PRA blocks dividends below ' + pct(C.solvency.amber, 0) + ' coverage and takes control if you stay below ' + pct(C.solvency.resolution, 0) + ' for two months.</li></ul>' +
      '<h2>Simplifications</h2><p class="muted">This is a learning prototype. Premiums are ex-IPT, tax is symmetrical, equity is rolled forward from profit with investments as the balancing item, and the SCR uses a cut-down standard formula. It is not an actuarial or regulatory model.</p>' +
      '<h2>Saving</h2><p class="muted">Your game saves automatically in this browser after every month. Use “Export run” to download the data as JSON.</p></div>';
  };

  /* ---------- rendering ---------- */
  const navGroups = () => {
    const ox = E.expansionOffer(app.s);
    return [['OVERVIEW', [['overview', 'Insurer']]],
      ['OPERATE', LK().map((k) => [k, C.products[k].name]).concat(ox && ox.status === 'open' ? [['expand', 'New line ●']] : []).concat([['claims', 'Claims & reserving'], ['reins', 'Reinsurance'], ['invest', 'Investments']])],
      ['OVERSIGHT', [['finance', 'Finance & capital'], ['risk', 'Risk & regulatory']]], ['REVIEW', [['past', 'Past games'], ['help', 'Help'], ['board', 'Leaderboard']]]];
  };

  function renderNav() {
    $('#nav').innerHTML = navGroups().map((g) => '<span class="grp">' + g[0] + '</span>' + g[1].map((n) => '<a href="#/' + n[0] + '" class="' + (app.view === n[0] ? 'on' : '') + '">' + n[1] + '</a>').join('')).join('');
  }
  function renderRun() {
    const s = app.s, ty = termYears(s), yr = Math.min(s.date.y - C.start.year + 1, ty || 999), q = Math.floor(s.date.m / 3) + 1;
    $('#runbar').innerHTML = '<div class="when"><b>' + (s.over && s.over.completed ? 'Term complete · ' + ty + ' years' : 'Year ' + yr + (ty ? ' of ' + ty : '') + ' · Q' + q) + '</b><span class="muted small">' + E.label(s.date) + '</span></div>' +
      '<button class="btn" id="btn-pause"' + (app.running ? '' : ' disabled') + '>❚❚ Pause</button>' +
      '<select id="mode" aria-label="How far to run"><option value="1"' + (app.mode === '1' ? ' selected' : '') + '>Next month</option><option value="q"' + (app.mode === 'q' ? ' selected' : '') + '>To quarter end</option><option value="y"' + (app.mode === 'y' ? ' selected' : '') + '>To year end</option></select>' +
      '<button class="btn btn-primary" id="btn-run"' + (app.running || s.over ? ' disabled' : '') + '>▶ Run</button><div class="status">' + app.status + '</div>';
  }
  function renderView(keepScroll) {
    const y = window.scrollY;
    const v = views[app.view] || views.overview;
    $('#view').innerHTML = noticeBanner(app.s) + v(app.s);
    if (keepScroll) window.scrollTo(0, y);
  }
  function renderAll(keepScroll) { renderNav(); renderRun(); renderView(keepScroll); }

  /* ---------- running ---------- */
  function monthsFor(mode) { return E.runMonths(app.s, mode); }
  function recordIfOver() {
    const s = app.s;
    if (s.over && !s.recorded) { s.recorded = true; St.addPast(E.summary(s)); }
  }
  function stop(msg) {
    app.running = false; clearTimeout(app.timer);
    if (msg) app.status = msg;
    St.saveCurrent(app.s); recordIfOver(); renderRun();
  }
  function tick() {
    if (!app.running) return;
    const s = app.s;
    if (s.over) { stop(endTitle(s) + '.'); return; }
    const rec = E.step(s);
    app.left -= 1;
    app.status = 'Closed ' + rec.label + ': profit ' + money(rec.profit) + ', combined ratio ' + pct(rec.cr, 0) + '.';
    St.saveCurrent(s);
    renderAll(true);
    if (s.over) { stop(endTitle(s) + '.'); renderView(true); return; }
    if (s.scen && s.scen.unseen.length) { location.hash = '#/overview'; app.view = 'overview'; stop('Paused: ' + s.scen.unseen.map((x) => x.title).join(' and ') + '. Respond if you need to, then run on.'); renderNav(); renderView(false); window.scrollTo(0, 0); return; }
    if (app.left <= 0) { stop(app.status + (s.date.m === 11 ? ' Paused for the reinsurance renewal window: terms chosen now start on 1 January.' : ' Run complete.')); return; }
    app.timer = setTimeout(tick, app.speed);
  }
  function run() { if (app.running || app.s.over) return; E.ackNotices(app.s); app.left = monthsFor(app.mode); app.running = true; renderRun(); tick(); }

  function newGame(confirmFirst) {
    const s = app.s;
    if (confirmFirst && s && s.t > 0 && !s.over && !window.confirm('Start a new game? Your current game will be saved to Past games.')) return;
    if (s && s.t > 0 && !s.recorded) { s.recorded = true; St.addPast(E.summary(s)); }
    stop();
    app.s = E.newGame(undefined, St.termPref());
    app.status = 'New game. Set your policy, then run a quarter.';
    St.saveCurrent(app.s);
    location.hash = '#/overview'; app.view = 'overview';
    renderAll(false);
  }

  /* ---------- events ---------- */
  function route() {
    const v = (location.hash.replace(/^#\/?/, '') || 'overview');
    app.view = views[v] ? v : 'overview';
    renderNav(); renderView(false); window.scrollTo(0, 0);
  }
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.matches && t.matches('input[type=range][data-path]')) {
      const v = parseFloat(t.value);
      setP(app.s.policy, t.dataset.path, v);
      const out = t.closest('label').querySelector('output');
      if (out) out.textContent = FM[t.dataset.fmt](v);
    }
  });
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches && t.matches('[data-path]')) {
      let v = t.value;
      if (t.dataset.num === '1' || t.type === 'range') v = parseFloat(v);
      setP(app.s.policy, t.dataset.path, v);
      St.saveCurrent(app.s);
      renderView(true);
    } else if (t.id === 'mode') app.mode = t.value;
    else if (t.id === 'speed') app.speed = parseInt(t.value, 10);
  });
  document.addEventListener('click', (e) => {
    const t = e.target.closest ? e.target.closest('button') : null;
    if (!t) { const m = $('#settings-menu'); if (m && !e.target.closest('.menu')) m.hidden = true; return; }
    if (t.dataset && t.dataset.term) {
      const y = parseInt(t.dataset.term, 10);
      if (app.s.t === 0 && C.scoring.terms.indexOf(y) >= 0) { app.s.term = y * 12; St.setTermPref(y); St.saveCurrent(app.s); renderAll(true); }
    }
    else if (t.dataset && t.dataset.act === 'launch') {
      const r = E.launchLine(app.s);
      app.status = r.message; St.saveCurrent(app.s);
      if (r.ok) { const o = E.expansionOffer(app.s); location.hash = '#/' + o.product; }
      renderAll(false);
    }
    else if (t.dataset && t.dataset.act === 'topup') {
      const r = E.buyTopUp(app.s, parseFloat(t.dataset.lim));
      app.status = r.message; St.saveCurrent(app.s); renderAll(true);
    }
    else if (t.dataset && t.dataset.act === 'suspend') {
      const r = E.suspendDividend(app.s);
      app.status = r.message; St.saveCurrent(app.s); renderAll(true);
    }
    else if (t.id === 'btn-run') run();
    else if (t.id === 'btn-pause') { stop('Paused.'); renderView(true); }
    else if (t.id === 'btn-new') newGame(true);
    else if (t.id === 'btn-export') St.exportRun(app.s);
    else if (t.id === 'btn-settings') { const m = $('#settings-menu'); m.hidden = !m.hidden; t.setAttribute('aria-expanded', String(!m.hidden)); }
    else if (t.id === 'btn-clear') { if (window.confirm('Erase the saved game, past games and leaderboard in this browser?')) { St.clearAll(); stop(); app.s = E.newGame(undefined, St.termPref()); St.saveCurrent(app.s); app.status = 'All saved data erased. New game started.'; renderAll(false); } }
    else if (t.id === 'btn-raise') { const v = parseFloat($('#raise-amt').value); if (v > 0) { const r = E.raiseCapital(app.s, v); St.saveCurrent(app.s); app.status = r.message; renderAll(true); } }
  });
  window.addEventListener('hashchange', route);

  /* ---------- start ---------- */
  function initProfileMenu() {
    const sel = $('#profile');
    if (!sel) return;
    sel.innerHTML = Object.keys(NS.profiles).filter((n) => !NS.profiles[n].hidden).map((n) =>
      '<option value="' + n + '"' + (n === C.profileName ? ' selected' : '') + '>' + (NS.profiles[n].label || n) + '</option>').join('');
    sel.addEventListener('change', () => { location.search = sel.value === 'default' ? '' : '?profile=' + encodeURIComponent(sel.value); });
  }

  function init() {
    document.title = C.profileName === 'default' ? 'Insurer Sim' : C.company.name + ' · Insurer Sim';
    initProfileMenu();
    app.s = St.loadCurrent();
    const resumed = !!app.s;
    if (!app.s) { app.s = E.newGame(undefined, St.termPref()); St.saveCurrent(app.s); }
    if (C.profileMissing) app.status = 'Profile "' + C.profileMissing + '" was not found, so the default profile is loaded.';
    else if (resumed) app.status = 'Game resumed from your last session (' + E.label(app.s.date) + ').';
    app.speed = parseInt($('#speed').value, 10);
    route(); renderRun();
  }
  init();
})();
