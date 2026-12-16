/*
 * Rating module: a financial-strength rating, as an agency would set it. It rewards high solvency coverage and steady earnings
 * (so reinsurance, which smooths results, protects it). A weaker rating costs new business (brokers and partners avoid it) and makes
 * reinsurance dearer at renewal. The score moves slowly toward its target, so one bad month cannot flip the grade.
 */
(function (root) {
  'use strict';
  const NS = root.InsurerSim, C = NS.Config, R = NS.R;
  NS.modules = NS.modules || {};

  /** Rating grade index for a score, with hysteresis: it takes `margin` points past a boundary to move one grade. */
  function gradeFor(score, idx) {
    const G = C.rating.grades, m = C.rating.margin;
    let i = idx;
    while (i > 0 && score >= G[i - 1].min + m) i--; // upgrade (grades are listed best first)
    while (i < G.length - 1 && score < G[i].min - m) i++; // downgrade
    return i;
  }

  function targetScore(cov, volRatio) {
    const c = C.rating;
    const covPart = R.clamp((cov - c.covLow) / (c.covHigh - c.covLow), 0, 1);
    const volPart = R.clamp((c.volBad - volRatio) / (c.volBad - c.volGood), 0, 1);
    return 100 * (c.covWeight * covPart + (1 - c.covWeight) * volPart);
  }

  NS.modules.rating = {
    id: 'rating',
    gradeFor, targetScore,

    init(s) {
      const score = C.rating.startScore;
      s.rating = { score, idx: gradeFor(score, C.rating.grades.length - 1), since: 0 };
    },

    step(s, ctx) {
      const rt = s.rating, f = s.fin;
      const vol = f.profitQ.length >= 12 ? f.volRatio : C.rating.volAssumed; // early on, assume typical volatility
      rt.score += C.rating.smooth * (targetScore(s.cap.cov, vol) - rt.score);
      const idx = gradeFor(rt.score, rt.idx);
      if (idx !== rt.idx) {
        const G = C.rating.grades;
        ctx.notes.push('Rating agency ' + (idx < rt.idx ? 'upgrade' : 'downgrade') + ': financial strength ' + (idx < rt.idx ? 'raised' : 'cut') + ' from ' + G[rt.idx].label + ' to ' + G[idx].label +
          (idx > rt.idx ? '. Brokers and partners will send less new business and reinsurers will charge more at the next renewal.' : '. Expect more new business and cheaper reinsurance.'));
        rt.idx = idx; rt.since = s.t;
      }
      ctx.rating = { score: rt.score, grade: C.rating.grades[rt.idx].label };
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
