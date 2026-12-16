# Profiles: making a version for a specific insurer

A **profile** is a data file describing one insurer. The engine and screens are shared, so improvements to the core reach every insurer, and a spin-off is mostly numbers.

## Using a profile
Open the game with `?profile=<name>`, for example `index.html?profile=motor-specialist`, or pick one under Settings. Each profile keeps its own saved game and past games.

## Making one
1. Create `js/profiles/<name>.js`. Easiest is to copy `motor-specialist.js` (overrides only) or `default.js` (everything).
2. Add `<script src="js/profiles/<name>.js"></script>` to `index.html`, before `js/config.js`.
3. Run `node tests/run-all.js`. It tests every profile file automatically.

```js
NS.profiles.acme = {
  extends: 'default',                       // start from another profile (default if omitted)
  label: 'Acme Mutual',                     // shown in the menu
  company: { name: 'Acme Mutual Insurance plc' },
  equity0: 310, shares0: 250,
  products: {
    home: null,                              // null removes something
    motor: { policies0: 520000, price0: 590 } // objects merge; only listed fields change
  }
};
```
Merge rules: objects merge, arrays are replaced whole, `null` deletes.

## What a profile controls
| Section | Fields |
|---|---|
| Company | `company.name`, `start`, `shares0`, `equity0`, `subDebt`, `subDebtRate`, `otherLiab0`, `taxRate`, valuation (`coe`, `growth`) |
| `products.<key>` | volumes and price (`policies0`, `price0`, `ret0`), price sensitivity (`elNB`, `elRet`), claims (`attrFreq`, `attrSev`, `largeFreq`, `largeMean`, `largeSigma`, `aggNoise`, `lae`), inflation (`inflMean`, `inflVol`), costs (`acqNew`, `acqRen`, `mktBase`, `ohPerPolicy`, `levy`), capital (`sigmaPrem`, `sigmaRes`), `season` (12 monthly factors), `payout` (how claims are paid over time), `perils` (list of peril ids) |
| `productOrder` | order of products in menus (optional) |
| `perils` | weather and catastrophe perils: `meanPP`, `sigma`, `zq`, monthly `prob`, naming |
| `appetite`, `reins`, `invest` | underwriting appetite options (`vol`, `cost` multipliers), reinsurance options and pricing (a `limOptions` entry of 0 means no catastrophe cover), investment strategies (`spread`, `vol`, `riskCharge`, plus `crash` and `crashProb`: the size and monthly chance of a market crash, 0 for none) |
| `handling` | claims-handling lever: `leakMax`, `leakSlope` (claims leakage when under-spending), `laeExp` (extra loss-adjustment cost), `retPerStep` (retention gain) |
| `marketing` | `maxLift`, `slope`: diminishing returns on marketing spend |
| `valuation` | `growthWeight`, `growthClamp`: how much 12-month policy growth lifts the price-to-book ratio |
| `equityRaise` | `cost`, `delay` (months before cash arrives), `baseDiscount`, `discountSlope`, `discountRefCov`, `maxDiscount`, `cooldown` (months) |
| `fca` | conduct score: `startScore`, `decay`, `fairValueFloor` and `fairValueWeight` (thin loss ratio), `handlingFloor` and `handlingWeight` (under-spent handling), `reviewScore` and `reviewCostPM`, `enforceScore` and `enforceProb`, `scoreAfterFine`, fine and redress sizes, operational incident chance and size |
| `solvency`, `scoring` | PRA thresholds; game-over rule; `scoring.terms` (game lengths offered, years), `defaultTerm`, `grades` (annualised return thresholds, highest first), `belowGrade` |
| `rating` | financial-strength rating: `startScore`, `smooth`, `margin`, `covWeight`, `covLow`/`covHigh`, `volGood`/`volBad`, `volAssumed`, and `grades` (best first: `label`, `min` score, `vol` multiplier on new business, `rol` multiplier on reinsurance prices) |
| `pra` | dividend assessment: `divFloor`, `divStress` (own funds after a dividend must stay above `(divFloor + divStress)` x SCR) |
| `reserving` | `rangeZ`: width of the actuarial range in standard deviations |
| `correlation`, `catHardening` | `correlation.inflation` = share of each line's inflation shock that is common to all lines; `catHardening.slope` and `cap` = how far a weather loss firms up that line's market price |
| `expansion` | a line the player may launch once: `product` (a key under `products`, dormant until launched), `fromMonth`, `toMonth`, `startShare`, `setupCost`, `rampMonths`, `rampBoost`, `headline`, `blurb`. Remove with `expansion: null` (and remove the product too) |
| product `perilScale`, `cededPerils`, `ohFixed` | per-line scale on each peril's loss per policy; perils that an industry scheme (Flood Re) can take; share of overhead that does not shrink with volume (default 0.6) |
| peril `scheme` | industry scheme such as Flood Re: `label`, `levels` (list of `{ label, cede }`), `default` (index of the standard level, already in market prices), `load` (premium over expected loss moved) |
| peril `zmax` | caps the severity draw (in standard deviations) so one catastrophe cannot dominate |

`version` is the profile's data version. Raise it when a change would make old saves invalid; saves with a different version are discarded.

Product keys become screen names, so they cannot be `overview`, `claims`, `reins`, `invest`, `finance`, `risk`, `past`, `help` or `board`.

## Calibrating to a real insurer
Public sources are enough for a credible version: the annual report (premiums by line, claims, expenses, combined ratios), the **Solvency and Financial Condition Report** (SCR breakdown, reserves by line, reinsurance programme, own funds), and market data from the ABI and FCA. Work in this order:
1. Policies and average premium per line (`policies0`, `price0`), then total GWP against the annual report.
2. Loss ratio and expense ratio per line: tune `attrFreq`, `attrSev`, `acqNew`, `ohPerPolicy`, `mktBase` until the default-settings combined ratio matches reported history.
3. Reserves: tune `payout` until opening reserves match the balance sheet.
4. Capital: tune `equity0` and `sigmaPrem` / `sigmaRes` until the opening coverage matches the SFCR.
5. Reinsurance: set the real quota share and catastrophe layers in `reins`.
Check with `node tests/run-tests.js --profile=<name>` and `node tests/sweep.js --profile=<name>`. For the game to feel right, aim for a do-nothing player earning a modest return (the default profile targets about +30% over 10 years) with tight appetite and high handling spend only slightly better.

## Confidentiality
Everything in `js/profiles/` is shipped to the browser. On a public GitHub Pages site it is public. For non-public figures keep the profile in a private repository or local copy, or scale and disguise the numbers.

## Current limits
- Every insurer buys the same kinds of reinsurance (quota share and catastrophe excess of loss); line-specific excess of loss for motor large losses is not modelled yet.
- Channels (direct, broker, price-comparison) are one blended acquisition cost per line.
- Investment shocks are not linked to the underwriting cycle.
- The reserve triangle is paid, annual and gross only.
