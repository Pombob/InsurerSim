# Decisions and open questions

## Decisions made (prototype v0.1)

1. **Static browser app, no backend.** Hosts free on GitHub Pages; saves in `localStorage`. Trade-off: leaderboard is per browser.
2. **Monthly time step, quarterly/annual run modes.** Reinsurance renews 1 January and is chosen in December. Dividends at quarter ends.
3. **Two products: motor and home.** Motor is long-tail (60-month payment pattern, large bodily-injury losses). Home is short-tail with windstorm and flood perils (Flood Re reduces flood losses by 35%).
4. **Hidden true claims cost.** Each accident month has a true ultimate. Booked reserves start at the actuaries' expectation (using lagging inflation and risk-mix assumptions) and converge as claims are paid. Surprises appear as reserve strengthening or release.
5. **One price lever per product (price vs market average).** No price-walking lever, to reflect the FCA's 2022 renewal-pricing rules.
6. **Competitor prices lag claims inflation by about 8 months**, with an oscillating underwriting cycle on top.
7. **Capital:** simplified Solvency UK. SCR from premium and reserve risk, net catastrophe 1-in-200, market, counterparty and operational risk, with diversification. PRA states: amber below 120% (dividends blocked), red below 100%, resolution (game over) after two months below 90%.
8. **Score:** total shareholder return (price change plus dividends). Share price follows book value times a price-to-book derived from 24-month return on equity.
9. **Original implementation.** Mechanics, wording and design are written from scratch; the bank simulation that inspired it was used only for its general structure (overview, operate, oversight, review).

10. **Profiles (v0.2).** All insurer-specific data moved into `js/profiles/`; the engine and screens loop over the profile's product list, so any number of products works and spin-offs are data files. Verified behaviour-neutral: 12 seeds x 60 months gave identical results before and after. Two example profiles ship (motor-only, three products). Saves are per profile.
11. **Single repository, many profiles** is the recommended route for spin-offs. A separate fork per insurer is only worth it when an insurer needs bespoke logic.

12. **v0.3 balance patch (from `docs/PLAYTEST-v0.2.md`).** All numbers live in `js/profiles/default.js`.
    - *Levers made to cost something:* tight appetite loses more volume (0.80x) for a modest cost saving; broad appetite adds cost; claims-handling spend now has a leakage curve and extra expense (`handling`); marketing has diminishing returns (`marketing`); catastrophe severity is capped (`perils.<id>.zmax`) so one draw cannot end the game on its own.
    - *Valuation* rewards growth as well as return on equity (`valuation.growthWeight`).
    - *Investments:* balanced and growth portfolios now carry a rare market crash (`crash`, `crashProb`), so the higher yield is paid for with tail risk. Cautious has none.
13. **Equity raise is announce-then-wait.** Three months' delay, a discount that widens as coverage falls, a 3% cost, and a six-month cooldown (`equityRaise`). The free rescue made reckless play pay; it no longer does.
14. **Stricter FCA** (player asked for "err on the side of stricter"). A conduct score builds from thin fair value (loss ratio below 70%) and under-spent claims handling (below 0.95x), decays 3% a month, triggers a costly review above 50 and enforcement (fine plus redress) above 65. Operational incidents are a small random extra. Measured over 100 games: default play 0% fined, handling 0.85x or lower 100% fined, "price +5%, tight, handling 1.3x" 41% fined. Everything is in `fca`.
15. **Fixed game length: 5 or 10 years**, chosen at the start (default 5). The game ends with a scorecard and a grade on annualised shareholder return. The leaderboard is per term. Test tools use term 0 (open-ended).
16. **Calibration target changed (player decision):** a player who changes nothing should earn about **+30% over 10 years**, down from about +50%, to punish passive play. Achieved by setting market prices about 1.5% closer to cost (motor 560 to 552, home 330 to 325) and sizing the investment crash. Profile `version` is now 2, so old saves are discarded.

## Calibration at v0.3 (300 seeds, no human reaction, `node tests/sweep.js --seeds=300 --months=120`)

| Scenario | 10-year total return | Game overs |
|---|---|---|
| default (do-nothing) | 33% | 13/300 |
| price +5% vs market | 33% | 0/300 |
| price +10% vs market | 12% | 89/300 |
| price -5% vs market | -35% | 253/300 |
| tight appetite | 43% | 1/300 |
| broad appetite | -1% | 93/300 |
| claims handling 1.3x | 54% | 10/300 |
| claims handling 0.8x | 1% | 45/300 |
| no reinsurance | 37% | 33/300 |
| heavy reinsurance | 17% | 8/300 |
| cautious / growth investments | 32% / 33% | 2 / 80 of 300 |
| dividend £15m / £30m a quarter | 15% / 8% | 180 / 221 of 300 |

Five-year do-nothing return is about 7%. Ten bot styles (250 seeds, 10 years, with rescue raises): sensible styles 14% to 47%, reckless styles (Gary, Randy) at or below zero. Spread of sensible styles narrowed from about 60 points (v0.2) to about 35.

Luck matters: total return has a standard deviation of about 70 points across seeds, so one game says little about skill and differences under about 10 points between strategies are noise at 250 seeds.

## Open questions and tuning ideas

- **Still the best two levers:** tight appetite and claims handling 1.3x beat default by 10 to 20 points with almost no game overs. Acceptable for now (they trade away volume and cost money) but watch them.
- **Pricing indicator is a perfect oracle.** The market-price signal tells the player exactly where to price. Add noise or a lag, or make it an analytics purchase.
- **Reinsurance** is roughly neutral up to a 30% quota share; cat XL is generous. Should rating pressure or volatility reward it?
- **Do-nothing flat volumes:** the profile `growth` parameter is unused, so a passive book never grows or shrinks with the market.
- **Luck vs skill:** investment returns are as volatile as underwriting. Is that the game we want? Consider interest-rate scenarios the player can see coming.
- **Dividend lever** is easy to abuse early; consider a payout-ratio view and a PRA dividend assessment.
- **Reserving:** add a visible reserve triangle and an actuarial range.
- **Events:** motor events (used-car price spikes, PPO changes, fraud rings), a pandemic-style demand shock, FOS and Consumer Duty reviews, a results-day announcement.
- **More products and channels:** pet, travel, commercial; direct vs PCW vs broker.
- **Customers and pricing sophistication:** segments, data and analytics spend, telematics.
- **Balance sheet:** full ledger, deferred acquisition costs, IFRS 17 view, risk margin.
- **Correlated perils** across products; multiplayer leaderboard needs a small backend.
- **Tailored real-insurer version:** needs real segment mix, expense base, reinsurance programme and reserve triangles as profile inputs (keep non-public numbers out of this public repo).

## History: v0.1 calibration and findings (superseded)

At v0.1 default play gave a combined ratio of about 100%, profit about £35m a year and a 5-year return of about 23%. Findings that led to v0.3: tight appetite, higher handling spend and above-market pricing were free lunches; reckless play was rescued by free capital raises; the FCA never fired. See `docs/PLAYTEST-v0.2.md`.
