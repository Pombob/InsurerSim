/*
 * Capital module: a simplified Solvency UK (standard-formula style) Solvency Capital Requirement.
 * Components: premium & reserve risk, catastrophe risk, market risk, counterparty risk, operational risk.
 */
(function (root) {
  'use strict';
  const NS = root.InsurerSim, R = NS.R, C = NS.Config;
  const KEYS = C.keys;
  NS.modules = NS.modules || {};
  const H = () => NS.helpers;

  function compute(s, cl) {
    const f = s.fin, a = s.rein.active, rho = C.solvency.corr;
    const lob = {};
    KEYS.forEach((k) => {
      const cfg = C.products[k];
      const nep12 = f.nepQ[k].reduce((x, y) => x + y, 0);
      const Vp = Math.max(nep12, f.nepQ[k][11] * 12);
      const Vr = Math.max(0, cl[k].res - cl[k].cRes);
      const sp = cfg.sigmaPrem * Vp, sr = cfg.sigmaRes * Vr;
      lob[k] = 3 * Math.sqrt(sp * sp + sr * sr + sp * sr);
    });
    const L = KEYS.map((k) => lob[k]);
    let ss = 0, cross = 0;
    L.forEach((x) => { ss += x * x; });
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) cross += 2 * 0.5 * L[i] * L[j]; // 50% correlation between lines
    const prem = Math.sqrt(ss + cross);

    // 1-in-200 event for each peril, summed across every line it hits (one storm hits all lines at once), then perils combined as independent
    const byPeril = {}, byPerilNet = {};
    KEYS.forEach((k) => {
      const cfg = C.products[k];
      cfg.perils.forEach((pk) => {
        const pe = C.perils[pk];
        const e = s.prod[k].policies * H().perilPP(cfg, pk, H().cedeFor(s, cfg, pk)) * s.market.infl[k].idx * Math.exp(pe.sigma * pe.zq - 0.5 * pe.sigma * pe.sigma) / 1e6;
        byPeril[pk] = (byPeril[pk] || 0) + e;
        byPerilNet[pk] = (byPerilNet[pk] || 0) + e * (1 - H().qsOf(s, k));
      });
    });
    let g2 = 0, n2 = 0;
    Object.keys(byPeril).forEach((pk) => { g2 += byPeril[pk] * byPeril[pk]; n2 += byPerilNet[pk] * byPerilNet[pk]; });
    const gross200 = Math.sqrt(g2);
    const net = Math.sqrt(n2); // after each line's quota share
    const lim = NS.modules.reinsurance.limNow(s); // includes any emergency top-up bought this year
    const rec = Math.min(lim, Math.max(0, net - a.ret));
    const cat = net - rec + rec * a.rol;

    const nl = Math.sqrt(prem * prem + cat * cat + 2 * rho * prem * cat);
    const mk = Math.max(0, f.investments) * C.invest[s.policy.invest].riskCharge;
    const cr = 0.05 * H().creditMult(s) * (f.riRes + f.riUPR) + 0.02 * lim; // a downgrade of reinsurers raises the first term
    const bscr = Math.sqrt(mk * mk + cr * cr + nl * nl + 2 * rho * (mk * cr + mk * nl + cr * nl));
    const ceded = f.upr > 0 ? s.rein.riUPR / f.upr : 0;
    const grossEarned12 = KEYS.reduce((a, k) => a + f.nepQ[k][11], 0) * 12 / Math.max(0.5, 1 - ceded);
    const op = C.solvency.opRisk * grossEarned12;
    const scr = bscr + op;
    const own = f.equity + Math.min(C.subDebt, 0.5 * scr);
    // PRA dividend assessment: own funds above (floor + stress) x SCR can be paid out without leaving the firm short after a bad year.
    const headroom = Math.max(0, own - (C.pra.divFloor + C.pra.divStress) * scr);
    return { scr, own, cov: own / scr, headroom, parts: { premRes: prem, cat, market: mk, credit: cr, op, nl, bscr, lob, gross200, net200: net } };
  }

  function statusOf(cov, target) {
    if (cov < C.solvency.resolution) return { key: 'resolution', label: 'PRA resolution' };
    if (cov < C.solvency.red) return { key: 'red', label: 'Below SCR: recovery plan required' };
    if (cov < C.solvency.amber) return { key: 'amber', label: 'Amber: distributions blocked' };
    if (cov < target) return { key: 'watch', label: 'Below your own target' };
    return { key: 'ok', label: 'Comfortably capitalised' };
  }

  NS.modules.capital = {
    id: 'capital',
    compute,

    /** Opening SCR from the seeded reserves, before any month has been run. */
    openingPosition(s) {
      const cl = {};
      KEYS.forEach((k) => {
        const pat = C.products[k].pattern;
        let res = 0, cRes = 0;
        s.cohorts[k].forEach((co) => {
          const rs = co.booked - co.paid;
          res += rs; cRes += rs * co.qs;
        });
        cl[k] = { res, cRes };
      });
      const r = compute(s, cl);
      s.cap = Object.assign(r, { status: statusOf(r.cov, s.policy.targetSolvency), monthsBelow: 0 });
    },

    init(s) {
      // Initial coverage uses steady-state reserves; computed once the first month closes, so seed with a placeholder.
      s.cap = { scr: 0, own: 0, cov: 1.7, parts: {}, status: { key: 'ok', label: 'Comfortably capitalised' }, monthsBelow: 0 };
    },

    step(s, ctx) {
      const res = compute(s, ctx.cl);
      const prev = s.cap;
      s.cap = Object.assign(res, {
        status: statusOf(res.cov, s.policy.targetSolvency),
        monthsBelow: res.cov < C.solvency.resolution ? (prev.monthsBelow || 0) + 1 : 0,
      });
      if (s.cap.status.key === 'red' && prev.status.key !== 'red') ctx.notes.push('Solvency UK coverage fell below 100%: the PRA will require a recovery plan.');
      if (s.cap.status.key === 'amber' && prev.status.key === 'ok') ctx.notes.push('Solvency coverage has dropped below 120%: dividends are blocked until it recovers.');
      if (s.cap.monthsBelow >= C.scoring.gameOverMonthsBelow) s.over = { reason: 'PRA resolution', detail: 'Solvency UK coverage stayed below 90%. The PRA has taken control of the firm.' };
      if (s.fin.equity <= 0 || s.fin.investments <= 0) s.over = { reason: 'Insolvent', detail: 'Liabilities now exceed assets.' };
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
