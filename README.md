# Insurer Sim

A browser simulation of running a UK general insurer (motor and home). You set prices against the price-comparison sites, manage claims handling and reserving, buy reinsurance, choose an investment strategy and keep enough capital for the PRA and FCA. Each month the market moves, claims arrive and the numbers update.

Three insurers ship: Wrenfield (the default), Lirect Dine Group (a large five-line insurer scaled to public 2024 figures) and Wrenfield under stress (a three-year game with a scripted regulator stress test). Pick one under Settings.

A game lasts a fixed 5 or 10 years (chosen at the start; the stress test is fixed at 3) and ends with a scorecard graded on annualised total shareholder return. Raising capital takes three months and costs a discount, so plan ahead. Reinsurance terms (including how much flood risk you cede to Flood Re) are chosen each December, and in January of year 3 you can expand into a new line.

It is a static site: no build step, no server, no dependencies. Saves live in the browser (`localStorage`).

## Play locally

Open `index.html` in a browser. Or serve the folder: `python3 -m http.server` and visit http://localhost:8000.

## Put it on GitHub Pages (about 5 minutes, no command line)

1. On github.com click **New repository**, name it (for example `insurer-sim`), keep it **Public**, and create it.
2. Click **uploading an existing file**, drag in everything from this folder (including the `js`, `css`, `docs` and `tests` folders and the hidden `.nojekyll` file), then **Commit changes**.
3. Go to **Settings, Pages**. Under *Build and deployment* choose **Deploy from a branch**, branch `main`, folder `/ (root)`, and Save.
4. After a minute your game is live at `https://<your-username>.github.io/insurer-sim/`.

Updating later: edit or re-upload files in the repository and the site rebuilds itself.

## How it is organised

The engine is separate from the screens, and each part of the insurer is its own module so you can change one without breaking the rest.

| File | Responsibility |
|---|---|
| `js/profiles/*.js` | **Data for an insurer**: products, claims experience, perils, reinsurance, capital. `default.js` is the full reference; others override it |
| `js/config.js` | Loads the active profile (`?profile=name`) and validates it |
| `js/scenario.js` | Scripted shocks from profile data (a regulator's stress test); does nothing unless the profile has a `scenario` |
| `js/market.js` | Underwriting cycle, claims inflation, Bank Rate, reinsurance market |
| `js/underwriting.js` | Pricing vs market, volumes, retention, premiums, distribution costs |
| `js/claims.js` | Claims generation, weather events, reserving and reserve development |
| `js/reinsurance.js` | Quota share and catastrophe excess of loss |
| `js/investments.js` | Portfolio returns |
| `js/regulation.js` | FCA conduct risk, Consumer Duty fair value, operational incidents |
| `js/finance.js` | P&L, tax, dividends, balance sheet, share price |
| `js/capital.js` | Simplified Solvency UK SCR, PRA status and the dividend assessment |
| `js/rating.js` | Financial-strength rating (affects new business and reinsurance prices) |
| `js/engine.js` | Runs the modules in order each month |
| `js/store.js`, `js/ui.js` | Saving, and all screens |

## Spin-off versions for a specific insurer

Copy `js/profiles/lirect-dine.js` (overrides only), change the numbers, add its script tag to `index.html`, and open `index.html?profile=yourname`. The core game stays shared. The worked example that ships with the game is a large five-line personal-lines insurer scaled to public figures (Lirect Dine Group). Full guide, including how to calibrate to a real insurer's public accounts: `docs/PROFILES.md`.

## Working on it with Claude Code

`CLAUDE.md` explains the architecture and the rules to follow. In VS Code: clone the repo, open the folder, run `claude`, and ask for changes. Run `node tests/run-all.js` before committing.

## Adding a module

To add a module (a new risk or behaviour), create `js/yourmodule.js` that registers `NS.modules.yourmodule = { init(s), step(s, ctx) }`, add its id to `ORDER` in `js/engine.js`, and add the script tag to `index.html`.

## Tests

`node tests/run-all.js` runs the assertions for every profile (realistic opening position, deterministic seeds, save and resume, reinsurance timing, pricing effects, game over reachable).
`node tests/run-tests.js [--profile=name]` prints a calibration report over several seeds.
`node tests/sweep.js [--profile=name]` shows how much each decision (price, appetite, reinsurance, dividends and so on) changes results. Use it after any tuning.

## Known simplifications

Premiums are ex-IPT; tax is symmetrical; there is no full double-entry ledger (equity is rolled forward and invested assets balance it); the SCR is a cut-down standard formula; the leaderboard is local to each browser. See `docs/DECISIONS.md` for decisions and open questions.
