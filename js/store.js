/* Browser storage: current game, past games and the local leaderboard. Everything stays in this browser (localStorage). */
(function (root) {
  'use strict';
  const NS = (root.InsurerSim = root.InsurerSim || {});
  // Saves are kept per profile; the default profile keeps the original key names so earlier saves still load.
  const sfx = () => (NS.Config.profileName === 'default' ? '' : '.' + NS.Config.profileName);
  const K = { get cur() { return 'wrenfield.insurersim.v1.current' + sfx(); }, get past() { return 'wrenfield.insurersim.v1.past' + sfx(); }, settings: 'wrenfield.insurersim.v1.settings' };

  const read = (k) => { try { const v = root.localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } };
  const write = (k, v) => { try { root.localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };

  const Store = {
    saveCurrent(s) { return write(K.cur, s); },
    loadCurrent() {
      const s = read(K.cur);
      return s && s.version === NS.Config.version && (s.profile || 'default') === NS.Config.profileName && s.fin && s.history ? s : null;
    },
    clearCurrent() { try { root.localStorage.removeItem(K.cur); } catch (e) { /* ignore */ } },

    past() { return read(K.past) || []; },
    addPast(summary) {
      const list = Store.past();
      list.push(summary);
      write(K.past, list.slice(-50));
    },
    /** Game length (years) chosen for the next new game; remembered across games. */
    termPref() {
      const v = read(K.settings), t = v && v.term, terms = NS.Config.scoring.terms;
      return terms.indexOf(t) >= 0 ? t : NS.Config.scoring.defaultTerm;
    },
    setTermPref(years) { write(K.settings, { term: years }); },
    clearAll() { Store.clearCurrent(); try { root.localStorage.removeItem(K.past); } catch (e) { /* ignore */ } },

    /** Top scores for one game length. Only finished games count: a completed term or a game over (not games abandoned part-way). */
    leaderboard(term, current) {
      const rows = Store.past().map((p) => Object.assign({ current: false }, p));
      if (current) rows.push(Object.assign({ current: true }, current));
      return rows.filter((r) => r.term === term && r.months >= 12 && (r.completed || r.over || r.current)).sort((a, b) => b.tsr - a.tsr).slice(0, 10);
    },

    exportRun(s) {
      const copy = {
        summary: NS.Engine.summary(s), seed: s.seed, policy: s.policy, log: s.log,
        history: s.history.map((h) => { const c = Object.assign({}, h); delete c.detail; return c; }),
      };
      const blob = new Blob([JSON.stringify(copy, null, 1)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'insurer-sim-run-seed' + s.seed + '.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    },
  };

  NS.Store = Store;
})(typeof globalThis !== 'undefined' ? globalThis : this);
