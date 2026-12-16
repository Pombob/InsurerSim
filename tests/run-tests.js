/* Run with:  node tests/run-tests.js [--profile=name]             calibration report
 *            node tests/run-tests.js --check [--profile=name]     assertions (exit code 1 on failure)
 *            node tests/run-all.js                                 assertions for every profile      */
'use strict';
const { NS, E, C, profile } = require('./load.js');

const pct = (x, d = 1) => (x * 100).toFixed(d) + '%';
const m1 = (x) => x.toFixed(1);
const f1 = m1;
const mean = (x) => x.reduce((p, q) => p + q, 0) / x.length;
const isDefault = profile === 'default';

function runGame(seed, months, tweak) {
  const s = E.newGame(seed, 0);
  if (tweak) tweak(s);
  for (let i = 0; i < months && !s.over; i++) E.step(s);
  return s;
}
const eachKey = (fn) => C.keys.forEach(fn);

function yearTable(s) {
  const rows = [];
  for (let y = 0; y * 12 < s.history.length; y++) {
    const h = s.history.slice(y * 12, y * 12 + 12);
    const sum = (f) => h.reduce((a, x) => a + f(x), 0);
    const earned = sum((x) => x.earned), nep = sum((x) => x.nep);
    rows.push({
      year: h[0].y, gwp: sum((x) => x.gwp), lr: sum((x) => x.grossInc) / earned,
      cr: (sum((x) => x.netInc) + sum((x) => x.expenses) + sum((x) => x.reinsCost)) / nep,
      dev: sum((x) => x.devPrior), cat: sum((x) => x.catGross), inv: sum((x) => x.invIncome),
      profit: sum((x) => x.profit), equity: h[h.length - 1].equity, cov: h[h.length - 1].cov,
      price: h[h.length - 1].price, pol: C.keys.map((k) => Math.round(h[h.length - 1].policies[k] / 1000) + 'k').join('/'),
    });
  }
  return rows;
}

if (process.argv.includes('--check')) {
  let fail = 0;
  const ok = (c, msg) => { if (!c) { fail++; console.error('FAIL [' + profile + ']:', msg); } else console.log('ok   [' + profile + ']:', msg); };

  const s0 = E.newGame(1, 0);
  ok(s0.cap.cov > 1.4 && s0.cap.cov < 2.2, 'opening Solvency UK coverage is realistic (' + pct(s0.cap.cov, 0) + ')');
  ok(s0.fin.investments > 100, 'opening investments positive (£' + m1(s0.fin.investments) + 'm)');
  ok(C.keys.every((k) => s0.prod[k] && s0.policy[k] && (C.dormant.indexOf(k) >= 0 || s0.cohorts[k].length > 0)), 'every product has state, policy and (if running) opening reserves (' + C.keys.join(', ') + ')');

  const a = runGame(7, 36), b = runGame(7, 36);
  ok(JSON.stringify(a.history.map((h) => h.profit)) === JSON.stringify(b.history.map((h) => h.profit)), 'same seed gives identical game');

  const ratios = [], profits = [], covs = [];
  let finite = true;
  for (let seed = 1; seed <= 30; seed++) {
    const s = runGame(seed, 60);
    const t = yearTable(s);
    ratios.push(mean(t.map((y) => y.cr)));
    profits.push(mean(t.map((y) => y.profit)));
    covs.push(s.cap.cov);
    if (!Number.isFinite(s.fin.equity) || !Number.isFinite(s.cap.cov)) finite = false;
  }
  ok(finite, 'all numbers stay finite over 30 games x 5 years');
  if (isDefault) {
    ok(mean(ratios) > 0.93 && mean(ratios) < 1.06, 'average combined ratio near 100% on default policy (' + pct(mean(ratios)) + ')');
    ok(mean(profits) > 10 && mean(profits) < 120, 'average annual profit sensible (£' + m1(mean(profits)) + 'm)');
    ok(mean(covs) > 1.2, 'default policy usually stays solvent (mean coverage ' + pct(mean(covs), 0) + ')');
  } else {
    ok(mean(ratios) > 0.85 && mean(ratios) < 1.20, 'average combined ratio in a plausible band (' + pct(mean(ratios)) + ')');
    ok(mean(covs) > 1.0, 'profile is playable: mean coverage ' + pct(mean(covs), 0));
  }

  // Underpricing should hurt
  const cheap = [], base = [];
  for (let seed = 1; seed <= 20; seed++) {
    base.push(runGame(seed, 36).fin.equity);
    cheap.push(runGame(seed, 36, (s) => eachKey((k) => { s.policy[k].priceVsMkt = -12; })).fin.equity);
  }
  ok(mean(cheap) < mean(base), 'cutting price 12% below market lowers equity on average');

  // Reinsurance chosen in the December window takes effect on 1 January
  const rs = E.newGame(3, 0);
  for (let i = 0; i < 11; i++) E.step(rs);
  const newTerms = { qs: 0.3, ret: C.reins.retOptions[C.reins.retOptions.length - 1], lim: C.reins.limOptions[C.reins.limOptions.length - 1] };
  rs.policy.reins = newTerms;
  const before = JSON.stringify(rs.rein.active);
  E.step(rs);
  ok(JSON.stringify(rs.rein.active) === before, 'reinsurance terms do not change during the year');
  E.step(rs);
  ok(rs.rein.active.qs === 0.3 && rs.rein.active.lim === newTerms.lim, 'new reinsurance terms start on 1 January');

  // Save / resume gives the same future
  const sv = runGame(11, 18);
  const copy = JSON.parse(JSON.stringify(sv));
  for (let i = 0; i < 12; i++) { E.step(sv); E.step(copy); }
  ok(sv.fin.equity === copy.fin.equity && sv.cap.cov === copy.cap.cov, 'a saved and reloaded game continues identically');

  // Raising equity is announce-then-wait, discounted, and limited
  const rg = runGame(5, 6);
  const sh0 = rg.fin.shares, eq0 = rg.fin.equity;
  const weak = JSON.parse(JSON.stringify(rg)); weak.cap.cov = 1.0;
  ok(E.raiseQuote(weak).disc > E.raiseQuote(rg).disc, 'equity raise discount widens when coverage is weak (' + pct(E.raiseQuote(rg).disc, 0) + ' now, ' + pct(E.raiseQuote(weak).disc, 0) + ' at 100% coverage)');
  ok(E.raiseCapital(rg, 100).ok, 'an equity raise can be announced');
  ok(rg.fin.shares === sh0 && rg.fin.equity === eq0, 'an announced raise does not arrive immediately');
  ok(!E.raiseCapital(rg, 50).ok, 'a second raise is refused while one is pending');
  const rc = JSON.parse(JSON.stringify(rg));
  for (let i = 0; i <= C.equityRaise.delay; i++) { E.step(rg); E.step(rc); }
  ok(rg.fin.shares > sh0 && !rg.pendingRaise, 'the raise completes after the delay and issues new shares');
  ok(rg.fin.shares === rc.fin.shares && rg.fin.equity === rc.fin.equity, 'a save made while a raise is pending continues identically');
  ok(!E.raiseCapital(rg, 50).ok, 'the cooldown stops an immediate second raise');

  // Correlations: one weather event hits every exposed line; claims inflation moves together across lines
  {
    let events = 0, shared = 0;
    const dx = {}, last = {};
    C.keys.forEach((k) => { dx[k] = []; });
    for (let seed = 1; seed <= 6; seed++) {
      const g = E.newGame(seed, 0);
      C.keys.forEach((k) => { last[k] = g.market.infl[k].rate; });
      for (let i = 0; i < 120 && !g.over; i++) {
        E.step(g);
        g.last.events.forEach((e) => {
          events++;
          const exposed = C.keys.filter((k) => C.dormant.indexOf(k) < 0 && C.products[k].perils.indexOf(e.peril) >= 0);
          if (exposed.every((k) => e.lines[k] > 0)) shared++;
        });
        C.keys.forEach((k) => { dx[k].push(g.market.infl[k].rate - last[k]); last[k] = g.market.infl[k].rate; });
      }
    }
    ok(events > 0 && shared === events, 'every weather event hits all the lines exposed to that peril (' + shared + ' of ' + events + ' events)');
    if (C.keys.length >= 2) {
      const a = dx[C.keys[0]], b = dx[C.keys[1]], ma = mean(a), mb = mean(b);
      const cov = mean(a.map((x, i) => (x - ma) * (b[i] - mb))), corr = cov / Math.sqrt(mean(a.map((x) => (x - ma) * (x - ma))) * mean(b.map((x) => (x - mb) * (x - mb))));
      ok(corr > 0.2, 'claims inflation moves together across lines (correlation of monthly changes ' + corr.toFixed(2) + ')');
    }
  }

  // Flood Re: ceding more cuts the flood loss on eligible lines and costs extra premium; ceding less does the opposite
  const schemePerils = Object.keys(C.perils).filter((pk) => C.perils[pk].scheme);
  const pkS = schemePerils.find((pk) => C.keys.some((k) => (C.products[k].cededPerils || []).indexOf(pk) >= 0));
  if (pkS) {
    const pk = pkS, sc = C.perils[pk].scheme, k0 = C.keys.find((k) => (C.products[k].cededPerils || []).indexOf(pk) >= 0);
    const at = (lvl, seed) => { const g = E.newGame(seed, 0); g.policy.reins.scheme[pk] = lvl; return g; };
    let ratioOk = true, costLo = 0, costHi = 0, costMid = 0, seen = 0, lo, hi;
    for (let seed = 11; seed <= 16; seed++) {
    lo = at(0, seed); hi = at(sc.levels.length - 1, seed); const mid = at(sc.default, seed);
    for (let i = 0; i < 36 && !lo.over && !hi.over && !mid.over; i++) {
      E.step(lo); E.step(hi); E.step(mid);
      costLo += lo.last.detail.re.schemeCost; costHi += hi.last.detail.re.schemeCost; costMid += mid.last.detail.re.schemeCost;
      lo.last.events.forEach((e, j) => {
        const eh = hi.last.events[j];
        if (e.peril !== pk || !eh || eh.name !== e.name) return; // once volumes differ the random streams drift apart, so only compare the same event
        seen++;
        const perPol = (g, ev) => ev.lines[k0] / (g.prod[k0].policies * g.market.infl[k0].idx); // loss per policy, so volume differences do not matter
        ratioOk = ratioOk && Math.abs(perPol(hi, eh) / perPol(lo, e) - (1 - sc.levels[sc.levels.length - 1].cede) / (1 - sc.levels[0].cede)) < 1e-9;
      });
    }
    }
    ok(Math.abs(costMid) < 1e-9, 'the standard Flood Re level has no extra premium');
    ok(costHi > 0 && costLo < 0, 'ceding more costs premium and ceding less saves it (£' + costHi.toFixed(1) + 'm and £' + costLo.toFixed(1) + 'm over three years)');
    ok(seen > 0 && ratioOk, 'the same flood is smaller on an eligible line when more is ceded (' + seen + ' floods compared)');
    ok(hi.cap.parts.cat < lo.cap.parts.cat, 'ceding more lowers the catastrophe capital requirement');
  }

  // Reserve triangle: it starts populated, adds a development year each December, and the actuarial range is sensible
  {
    const g = E.newGame(5, 0), cv = NS.modules.claims.reserveView;
    const k = C.keys[0], v0 = cv(g, k);
    ok(v0.rows.some((r) => r.cum.length > 1) && v0.central > 0 && v0.low < v0.central && v0.high > v0.central, 'the opening triangle has history and an actuarial range (' + f1(v0.low) + ' to ' + f1(v0.high) + ', central ' + f1(v0.central) + ')');
    const len0 = g.tri[k].find((r) => r.ay === C.start.year - 1).cum.length;
    for (let i = 0; i < 12; i++) E.step(g);
    ok(g.tri[k].find((r) => r.ay === C.start.year - 1).cum.length === len0 + 1, 'the triangle gains a development year at each year end');
    const done = g.tri[k].find((r) => r.ay === C.start.year);
    ok(done && done.cum.length === 1 && Math.abs(done.cum[0] - done.cur) < 1e-6, 'a new accident year is added and its first year-end value equals paid to date');
    let inside = 0, n = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const h = E.newGame(seed, 0);
      for (let i = 0; i < 36; i++) E.step(h);
      C.keys.forEach((kk) => { const v = cv(h, kk); let tru = 0; h.cohorts[kk].forEach((co) => { if (v.rows.some((r) => r.complete && r.ay === NS.helpers.ayOf(co.acc))) tru += co.trueCore + co.trueCat - co.paid; }); n++; if (tru >= v.low && tru <= v.high) inside++; });
    }
    ok(inside / n > 0.65, 'the true unpaid cost falls inside the actuarial range most of the time (' + inside + ' of ' + n + ')');
  }

  // Expansion: a dormant line costs nothing until launched, can be launched once inside its window, then behaves like any other line
  if (C.expansion) {
    const ex = C.expansion, xk = ex.product, g = E.newGame(7, 0);
    const o0 = E.expansionOffer(g);
    ok(o0.status === 'early' && !g.prod[xk].live && g.prod[xk].policies === 0, 'the new line is dormant at the start (' + o0.name + ')');
    ok(!E.launchLine(g).ok, 'the new line cannot be launched before its window');
    for (let i = 0; i < ex.fromMonth; i++) { E.step(g); }
    ok(g.history.every((h) => h.written[xk] === 0 && h.policies[xk] === 0 && h.incBy[xk] === 0), 'a dormant line writes no premium and has no claims');
    ok(E.expansionOffer(g).status === 'open', 'the offer opens at the start of year 3');
    const before = g.cap.scr, gwpBefore = g.last.gwp;
    const r = E.launchLine(g);
    ok(r.ok && g.prod[xk].live && Math.abs(g.prod[xk].policies - ex.startShare * C.products[xk].policies0) < 1e-6, 'launching starts the line at its starting share of volume');
    ok(!E.launchLine(g).ok, 'it cannot be launched twice');
    const copy = JSON.parse(JSON.stringify(g));
    for (let i = 0; i < 24; i++) { E.step(g); E.step(copy); }
    ok(g.history[g.history.length - 1].written[xk] > 0 && g.cap.scr > before * 1.02, 'once launched it writes premium and adds to the capital requirement (SCR £' + before.toFixed(0) + 'm to £' + g.cap.scr.toFixed(0) + 'm)');
    ok(g.fin.equity === copy.fin.equity && g.t === copy.t, 'a game saved after launching resumes identically');
    const lateG = E.newGame(7, 0);
    for (let i = 0; i < ex.toMonth; i++) E.step(lateG);
    ok(E.expansionOffer(lateG).status === 'lapsed' && !E.launchLine(lateG).ok, 'the offer lapses if it is not taken');
  }

  // PRA dividend assessment: a big dividend is cut back to what the capital test allows, with an explanation
  {
    let cut = 0, cutNoted = 0, paid = 0, minAfter = 9;
    for (let seed = 1; seed <= 8; seed++) {
      const g = E.newGame(seed, 0); const DV = C.limits.dividendMax; g.policy.dividendQ = DV;
      for (let i = 0; i < 36 && !g.over; i++) {
        const head = g.cap.headroom;
        E.step(g);
        if ([2, 5, 8, 11].indexOf(g.last.m) >= 0 && g.last.cov >= C.solvency.amber) {
          if (g.last.div < DV - 1e-6) { cut++; if (g.last.notes.some((n) => n.indexOf('PRA dividend assessment') === 0 || n.indexOf('Dividend of') === 0)) cutNoted++; }
          paid += g.last.div; minAfter = Math.min(minAfter, g.last.div - (head + g.last.profit));
        }
      }
    }
    ok(cut > 0 && cutNoted === cut, 'an oversized dividend is cut back and explained (' + cutNoted + ' of ' + cut + ' cuts carried a note)');
    ok(minAfter <= 1e-6, 'a dividend never exceeds the room the PRA test allows');
    ok(paid > 0, 'dividends are still paid when the test allows them (£' + paid.toFixed(0) + 'm across 8 games)');
  }

  // Rating: strong coverage and steady earnings score higher; a weaker rating costs volume and makes cover dearer
  {
    const RM = NS.modules.rating, rt = C.rating;
    ok(RM.targetScore(2.0, 0.03) > RM.targetScore(1.3, 0.03) && RM.targetScore(1.7, 0.03) > RM.targetScore(1.7, 0.12), 'the rating score rises with coverage and falls with earnings volatility');
    ok(RM.gradeFor(rt.grades[1].min - 1, 1) === 1 && RM.gradeFor(rt.grades[1].min - rt.margin - 1, 1) === 2, 'a rating moves only after crossing a boundary by the margin');
    const good = E.newGame(3, 0), bad = E.newGame(3, 0);
    good.rating.idx = 0; bad.rating.idx = rt.grades.length - 1;
    const rolGood = NS.modules.reinsurance.rolFor(good, 25, 100), rolBad = NS.modules.reinsurance.rolFor(bad, 25, 100);
    E.step(good); E.step(bad);
    const nbGood = C.keys.reduce((a, k) => a + good.last.detail.u[k].nb, 0), nbBad = C.keys.reduce((a, k) => a + bad.last.detail.u[k].nb, 0);
    ok(nbBad < nbGood * 0.9, 'a weak rating costs new business (' + Math.round(nbBad) + ' vs ' + Math.round(nbGood) + ' policies in a month)');
    ok(rolBad > rolGood, 'a weak rating makes catastrophe cover dearer');
  }

  // The reinsurance renewal window is never skipped: runs stop with December still to play
  {
    const wg = E.newGame(2, 0);
    let paused = 0, n0 = 0;
    for (let guard = 0; guard < 40 && n0 < 36 && !wg.over; guard++) {
      const mode = guard % 2 ? 'q' : 'y', n = E.runMonths(wg, mode);
      for (let i = 0; i < n && !wg.over; i++) { E.step(wg); n0++; }
      if (wg.date.m === 11) { paused++; ok(E.reinWindowOpen(wg), 'the run stopped with the reinsurance window open (' + wg.date.y + ')'); }
    }
    ok(paused >= 3, 'three years of mixed quarter and year runs each stop in December (' + paused + ' stops)');
    const jan = E.newGame(2, 0);
    ok(E.runMonths(jan, 'y') === 11, 'a year run from January stops with December to play');
    ok(E.runMonths(E.newGame(2, 5), 'y') === 11, 'a year run is shortened to 11 months in a 5-year game');
  }

  // Fixed game term: a 5-year game stops after 60 months with a scorecard; 0 means open-ended (test tools)
  const tg = E.newGame(4, 5);
  let tn = 0; while (!tg.over && tn < 200) { E.step(tg); tn++; }
  ok(tn === 60 && tg.over && tg.over.completed, 'a 5-year game completes after exactly 60 months (' + tn + ')');
  ok(E.step(tg) === null && tg.history.length === 60, 'no further months can be run after the term ends');
  const sc = E.scorecard(tg);
  ok(!sc.failed && sc.completed && sc.years.length === 5 && typeof sc.grade === 'string', 'the final scorecard covers five years and carries a grade (' + sc.grade + ', ' + pct(sc.annual) + ' a year)');
  const tg10 = E.newGame(4, 10);
  for (let i = 0; i < 119 && !tg10.over; i++) E.step(tg10);
  ok(!tg10.over || !tg10.over.completed, 'a 10-year game is still running after 119 months');
  const open_ = E.newGame(4, 0);
  for (let i = 0; i < 70; i++) E.step(open_);
  ok(!open_.over, 'a game with term 0 is open-ended');

  // Calibration guard (default profile): a player who changes nothing should earn a modest return over 10 years.
  // Forty games have a standard error of about 11 points, so the band is wide; node tests/sweep.js --seeds=300 gives the precise figure.
  if (isDefault) {
    const rs = []; let gameOvers = 0;
    for (let seed = 1; seed <= 40; seed++) { const g = runGame(seed, 120); rs.push(E.tsr(g)); if (g.over && !g.over.completed) gameOvers++; }
    const mtsr = mean(rs);
    ok(mtsr > -0.05 && mtsr < 0.70, 'do-nothing play averages a modest 10-year return (' + pct(mtsr, 0) + ', target about 30%)');
    ok(gameOvers <= 8, 'do-nothing play rarely ends in game over (' + gameOvers + ' of 40)');
  }

  // FCA: starving claims handling gets you fined; ordinary play does not
  let finedLow = 0, finedBase = 0;
  for (let seed = 1; seed <= 10; seed++) {
    if (runGame(seed, 120, (s) => eachKey((k) => { s.policy[k].handling = 0.75; })).reg.fines > 0) finedLow++;
    if (runGame(seed, 120).reg.fines > 0) finedBase++;
  }
  ok(finedLow >= 8, 'under-investing in claims handling (0.75x) draws an FCA fine (' + finedLow + ' of 10 games)');
  ok(finedBase === 0, 'default play is not fined by the FCA (' + finedBase + ' of 10 games)');

  // Lines with their own fixed quota share (qsFixed) keep it whatever the account-wide quota share is; price ranges limit the price lever
  const fixedKeys = C.keys.filter((k) => C.products[k].qsFixed !== undefined && C.dormant.indexOf(k) < 0);
  if (fixedKeys.length) {
    const g = E.newGame(5, 0);
    g.policy.reins.qs = 0;
    for (let i = 0; i < 14 && !g.over; i++) E.step(g);
    const rest = C.keys.filter((k) => fixedKeys.indexOf(k) < 0 && C.dormant.indexOf(k) < 0);
    ok(fixedKeys.every((k) => g.cohorts[k].every((co) => co.age > 13 ? true : co.qs === C.products[k].qsFixed)), 'a fixed-cession line keeps its own quota share when the account-wide share is set to 0 (' + fixedKeys.join(', ') + ')');
    ok(rest.every((k) => g.cohorts[k].filter((co) => co.age < 12).every((co) => co.qs === 0)), 'the other lines follow the account-wide quota share');
    const d = g.last.detail.re;
    const ceded = fixedKeys.reduce((a, k) => a + C.products[k].qsFixed * g.last.written[k], 0);
    ok(Math.abs(d.cededWritten - ceded) < 1e-6, 'ceded premium is the fixed cessions only when the account-wide share is nil (£' + d.cededWritten.toFixed(1) + 'm a month)');
    const ev = C.keys.filter((k) => C.products[k].priceRange);
    ev.forEach((k) => {
      const lo = E.newGame(2, 0), hi = E.newGame(2, 0);
      lo.policy[k].priceVsMkt = 15; hi.policy[k].priceVsMkt = C.products[k].priceRange[1];
      E.step(lo); E.step(hi);
      ok(Math.abs(lo.last.priceRel[k] - hi.last.priceRel[k]) < 1e-9, k + ' price cannot be set beyond its contract range (+' + C.products[k].priceRange[1] + '%)');
    });
  }

  // A reckless strategy can end in regulatory intervention
  let over = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const g = runGame(seed, 120, (s0b) => {
      eachKey((k) => { s0b.policy[k].priceVsMkt = -15; s0b.policy[k].appetite = 'broad'; });
      s0b.policy.invest = 'growth'; s0b.policy.prudence = 0; s0b.policy.reins = { qs: 0, ret: C.reins.retOptions[C.reins.retOptions.length - 1], lim: C.reins.limOptions[0] };
    });
    if (g.over && !g.over.completed) over++;
  }
  ok(over > 0, 'reckless play can trigger PRA intervention (' + over + ' of 20 games)');
  process.exit(fail ? 1 : 0);
} else {
  const s0 = E.newGame(1, 0);
  console.log('PROFILE', profile, '| products:', C.keys.join(', '), '| opening GWP £' + m1(C.openingGWP) + 'm');
  console.log('OPENING  cov', pct(s0.cap.cov, 0), ' SCR', m1(s0.cap.scr), ' own', m1(s0.cap.own), ' investments', m1(s0.fin.investments),
    ' grossRes', m1(s0.fin.grossRes), ' riRes', m1(s0.fin.riRes), ' upr', m1(s0.fin.upr), ' riUPR', m1(s0.fin.riUPR));
  [1, 2, 3, 4, 5].forEach((seed) => {
    const s = runGame(seed, 60);
    console.log('\nSeed', seed, s.over ? '  GAME OVER: ' + s.over.reason : '');
    yearTable(s).forEach((r) => console.log(
      r.year, ' GWP', m1(r.gwp).padStart(6), ' LR', pct(r.lr).padStart(6), ' CR', pct(r.cr).padStart(6),
      ' dev', m1(r.dev).padStart(6), ' cat', m1(r.cat).padStart(6), ' inv', m1(r.inv).padStart(5), ' prof', m1(r.profit).padStart(6),
      ' eq', m1(r.equity).padStart(6), ' cov', pct(r.cov, 0).padStart(5), ' px', r.price.toFixed(2), ' pol', r.pol));
  });
}
