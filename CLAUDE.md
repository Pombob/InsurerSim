# CLAUDE.md: guide for working on Insurer Sim

A static browser simulation of a UK general insurer. Plain HTML, CSS and classic `<script>` JavaScript. No build step, no dependencies, no framework. It must keep working by double-clicking `index.html` (so: no ES modules, no fetch of local files, no CDN).

## Commands
- `node tests/run-all.js`: assertion suite for every profile. Run before every commit. Must pass.
- `node tests/run-tests.js [--profile=name]`: calibration report (year-by-year tables for 5 seeds).
- `node tests/run-tests.js --check [--profile=name]`: assertions for one profile.
- `node tests/sweep.js [--profile=name] [--seeds=40] [--months=60]`: how much each decision matters. Run after any tuning change and compare.
- Play locally: open `index.html`, or `python3 -m http.server` then http://localhost:8000. Another insurer: `?profile=lirect-dine`.

## Architecture (read this before editing)
- `js/profiles/*.js` hold DATA describing an insurer (products, volumes, claims experience, perils, reinsurance options, capital thresholds). `default.js` is the full reference. Other profiles extend it and list only differences. See `docs/PROFILES.md`.
- `js/config.js` merges the active profile into `NS.Config` and derives `Config.keys` (product keys, in order), built payout patterns, `openingGWP`. It validates profiles and throws clear errors.
- `js/*.js` modules (`scenario`, `market`, `underwriting`, `claims`, `reinsurance`, `investments`, `regulation`, `finance`, `capital`, `rating`) each register `NS.modules.<id> = { init(s), step(s, ctx) }`. `js/engine.js` runs them in `ORDER` every month. They talk only through the state `s` and the per-month scratch object `ctx` (`ctx.u`, `ctx.cl`, `ctx.re`, `ctx.inv`, `ctx.reg`, `ctx.fin`).
- `js/ui.js` only renders state and edits `s.policy`. No simulation logic in the UI. `js/store.js` handles `localStorage` (saves are per profile).
- `tests/load.js` loads everything in Node. The engine must stay free of DOM and browser APIs.

## Rules
1. **Never hard-code a product** (`'motor'`, `'home'`) outside a profile. Loop over `C.keys`. Product-specific behaviour belongs in profile data (for example a product's `perils` list).
2. **Determinism.** All randomness comes from `s.rng` via `NS.R`. Never use `Math.random` or the clock inside `step`. The same seed and decisions must give identical results. Changing the ORDER or number of random draws changes every game: if you do that deliberately, say so and re-run the sweep.
3. **State must stay JSON-serialisable** (saves are `JSON.stringify(s)`). No functions, Maps, Dates or class instances in `s`. There is a test for save and resume.
4. **Units:** money is £ millions unless a name ends in `PP` (per policy, £). Rates are fractions (0.05 = 5%).
5. **Numbers belong in a profile**, not in module code. If you add a tunable constant, put it in `default.js` and document it in `docs/PROFILES.md`.
6. **Adding a module:** new file in `js/`, register `NS.modules.x`, add to `ORDER` in `engine.js`, add a `<script>` tag in `index.html` and to the list in `tests/load.js`. Add a test.
7. **Adding a profile:** new file in `js/profiles/`, add its `<script>` tag to `index.html`. `tests/run-all.js` picks it up automatically. A profile with `hidden: true` is left out of the profile menu.
8. **After any behaviour change:** run `node tests/run-all.js`, run `node tests/sweep.js`, update `docs/DECISIONS.md` (decisions made, open questions), and say in your summary what moved.
9. Keep wording original and in British English. Don't copy text, code or design from other simulators.

## Profiles that ship
- `default` (Wrenfield): the calibration reference below. Keep its results unchanged unless you mean to change them: a regression check is to run a few seeds for 120 months before and after and diff the equity, coverage and price.
- `lirect-dine` (v0.5): a five-line insurer scaled to public 2024 figures (checks in `tests/run-tests.js` hold the published GWP, policy count, solvency and invested assets). Margins match the real turnaround year, so its do-nothing return is higher than Wrenfield's: that is deliberate.
- `dygist` (v0.5): Wrenfield with a three-year term and a scripted stress test (`scenario` block in the profile; `js/scenario.js`). A do-nothing player should survive, going without reinsurance should usually end the game, and the emergency actions should be a lifeline for the unprepared and a poor deal for the prepared.
- There is no one-product profile any more.

## Calibration targets (default profile, v0.4)
Opening Solvency UK coverage about 175%, combined ratio about 102-104% over a long run, profit about £20-25m a year. A player who changes nothing earns about +30% total shareholder return over 10 years (about +4% over 5) with about 5% game overs. Going without any reinsurance ends about a quarter of 10-year games. Reckless play (price cuts, broad appetite, big dividends, growth assets without capital) often ends in failure. No single lever should beat default by much more than 20 points. Underwriting profit should be about 1.25x as volatile as investment income (`node tests/volatility.js`). `tests/run-tests.js` has guards for do-nothing return, game overs, correlations, Flood Re, rating, PRA dividends, reserve ranges and the expansion. Open balance issues are in `docs/DECISIONS.md`. The playtest bots (`tests/playthrough.js`, `tests/search.js`) are described in `docs/PLAYTEST-v0.2.md`.

## Known simplifications
Premiums ex-IPT; symmetrical tax; equity rolled forward with invested assets as the balancing item (no double-entry ledger); cut-down standard-formula SCR; a line not yet launched is a dormant product (`s.prod[k].live` false; use `NS.helpers.isLive`); the leaderboard is local to the browser.
