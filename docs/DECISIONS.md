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

10. **Profiles (v0.2).** All insurer-specific data moved into `js/profiles/`; the engine and screens loop over the profile's product list, so any number of products works and spin-offs are data files. Verified behaviour-neutral: 12 seeds x 60 months gave identical results before and after. Example profiles have changed since: see decisions 26 to 30. Saves are per profile.
11. **Single repository, many profiles** is the recommended route for spin-offs. A separate fork per insurer is only worth it when an insurer needs bespoke logic.

12. **v0.3 balance patch (from `docs/PLAYTEST-v0.2.md`).** All numbers live in `js/profiles/default.js`.
    - *Levers made to cost something:* tight appetite loses more volume (0.80x) for a modest cost saving; broad appetite adds cost; claims-handling spend now has a leakage curve and extra expense (`handling`); marketing has diminishing returns (`marketing`); catastrophe severity is capped (`perils.<id>.zmax`) so one draw cannot end the game on its own.
    - *Valuation* rewards growth as well as return on equity (`valuation.growthWeight`).
    - *Investments:* balanced and growth portfolios now carry a rare market crash (`crash`, `crashProb`), so the higher yield is paid for with tail risk. Cautious has none.
13. **Equity raise is announce-then-wait.** Three months' delay, a discount that widens as coverage falls, a 3% cost, and a six-month cooldown (`equityRaise`). The free rescue made reckless play pay; it no longer does.
14. **Stricter FCA** (player asked for "err on the side of stricter"). A conduct score builds from thin fair value (loss ratio below 70%) and under-spent claims handling (below 0.95x), decays 3% a month, triggers a costly review above 50 and enforcement (fine plus redress) above 65. Operational incidents are a small random extra. Measured over 100 games: default play 0% fined, handling 0.85x or lower 100% fined, "price +5%, tight, handling 1.3x" 41% fined. Everything is in `fca`.
15. **Fixed game length: 5 or 10 years**, chosen at the start (default 5). The game ends with a scorecard and a grade on annualised shareholder return. The leaderboard is per term. Test tools use term 0 (open-ended).
16. **Calibration target changed (player decision):** a player who changes nothing should earn about **+30% over 10 years**, down from about +50%, to punish passive play. Achieved by setting market prices about 1.5% closer to cost (motor 560 to 552, home 330 to 325) and sizing the investment crash. Profile `version` is now 2, so old saves are discarded.

17. **v0.4: reinsurance window is never skipped.** A run that would carry on through December stops with December still to play (`Engine.runMonths`). Terms chosen then start on 1 January.
18. **v0.4: correlations.** One weather event per peril per month hits every line that lists it (home, SME property and now lightly motor), and the catastrophe cover applies to the whole event, not line by line. A share of each line's claims-inflation shock is common to the market (`correlation.inflation`). A big weather loss on a line firms up competitor prices for a few months (`catHardening`). The catastrophe capital requirement sums each peril across lines before combining perils. Not done: investment shocks linked to the cycle (you chose not to).
19. **v0.4: underwriting is the bigger swing factor.** Target: sd of annual underwriting result about 1.25x the sd of annual investment income on default settings. Reached by calming the balanced portfolio (`vol` 0.03 to 0.024) and raising claims-inflation volatility. `node tests/volatility.js` measures it (now about 1.2).
20. **v0.4: Flood Re ceding level.** Five levels, chosen in the reinsurance window, fixed for the year (`perils.flood.scheme`, product `cededPerils`). Ceding more shrinks flood losses on eligible home policies and the capital they need, but costs premium at (1 + load) times the expected loss moved; ceding less does the opposite. The standard level is already in the market price, so it adds nothing. Flood Re is a small lever: the flood tail is small next to wind.
21. **v0.4: reinsurance is rewarded through rating and valuation.** A financial-strength rating (`js/rating.js`, A+ to BBB) is set from solvency coverage and earnings volatility. A weak rating cuts new business and raises reinsurance prices. Separately the price-to-book falls when 24-month earnings are lumpy (`valuation.volWeight`). Reinsurance smooths results, so it protects both. A cat limit of 0 (no catastrophe cover) is now allowed.
22. **v0.4: PRA dividend assessment.** At each quarter end the dividend is capped at own funds above (`pra.divFloor` + `pra.divStress`) x SCR, so coverage stays above 145% after a bad year. Cuts are explained in the event log. The Risk screen shows the room. You rejected a scrutiny score and a payout-ratio cap for now.
23. **v0.4: reserve triangles and an actuarial range.** Paid triangle per line by accident year, chain-ladder estimate for finished years with the expected pattern filling gaps, and a range (`reserving.rangeZ`) tested to contain the true cost about 80% of the time. The estimate has its own error so it is a guide, not an oracle.
24. **v0.4: year-3 expansion into SME commercial property.** A dormant product in the profile (`expansion`, `products.sme`) is offered from January of year 3 for 12 months, marked "On your desk". You can launch it once: it starts at 30% of full volume with a launch push, set-up cost £10m, shares wind and flood with home, and adds capital before profit. Over 10 years launching adds about 9 points of return with about twice the game-over rate; over 5 years it is roughly neutral.
25. **v0.4: recalibration.** Do-nothing play kept at about +30% over 10 years (market prices: motor 548, home 323). Weather severity widened (sigma wind 1.38, flood 1.33) so that going without reinsurance ends about a quarter of games, as you asked (25-30%). Volume growth in the share price now counts volume at constant prices, so a new, larger-ticket line counts for what it is.

26. **v0.5: the two demo profiles are gone** (player decision). `motor-specialist` and `three-lines-demo` were deleted, so there is no one-product test fixture any more; the single-product code paths are only exercised by what the tests build by hand. Replaced by `lirect-dine` and `dygist`.
27. **v0.5: Lirect Dine Group** (`js/profiles/lirect-dine.js`) is an analogue of a large UK personal-lines insurer scaled to its published 2024 results: five lines (motor own brands, a price-insensitive mobility-scheme partnership, home, rescue, commercial), GWP £3.73bn, 8.8m policies, solvency about 195%, invested assets about £5.5bn, a £100m cat retention, a 10% whole-account quota share that excludes the partnership line, and an 80% fixed quota share on it (`qsFixed`). Real brand names are not used. Equity is Tier 1 own funds (intangibles already out); the Tier 1 notes' coupon is blended into `subDebtRate`. Start date January 2025. The takeover is not modelled. Calibrated to the published margins, not to the +30% do-nothing target, so a passive player earns a normal-equity return (about +47% over 5 years): see open questions.
28. **v0.5: mechanics added for Lirect Dine Group.** `qsFixed` (per-line quota share), `priceRange` (the partner line can only be moved +/-4%, otherwise its low elasticity would be a free lunch), `limits` (dividend and raise dial sizes for a £2bn firm) and `policyDefaults` (it opens with a dividend and a 175% target). The default profile's results are bit-for-bit unchanged (checked over 12 seeds x 120 months).
29. **v0.5: scripted scenarios.** `js/scenario.js` runs injects at fixed months from profile data; effects are listed in `docs/PROFILES.md`. A run stops after any month with an inject and the notice waits on the overview until the next run. Scripted events draw no random numbers, so the random stream of every other profile is unchanged. Scenario state (`s.scen`) is created lazily so older saves still load.
30. **v0.5: Wrenfield under stress** (`js/profiles/dygist.js`), modelled on the Bank of England's 2026 insurance stress test (DyGIST) and announced from day one. Three years: prepare, stress in May of year 2, recover. Five injects over three months: market downturn (May), earthquake and hurricane as two separate reinsurance-market shocks (June: prices harden by +35% and +25%, 5% of ceded reserves written off, reinsurers' credit charge doubled for 15 months), then a cyber outage hitting repair supply chains and Windstorm Nevis (July: about £146m gross, a 1-in-150 loss for this book, home and motor together). Real scale is the game's own, not market-share scaled. The player knows the kinds of event but not the order or size.
31. **v0.5: two emergency actions**, available to any profile that enables them (`emergency`). (a) Emergency cat cover: extra limit above the same retention for the rest of the calendar year, one-off premium at today's rate on line times 3, offered only after a scripted inject. It is the lifeline for an unprepared firm (no reinsurance ends 91% of stress games; buying cover after the first events saves most of them) and a poor deal for a prepared one (about -4 points). (b) Dividend suspension: cancels the declared dividend, bars dividends for nine months, and discounts the share price by 5% while it lasts. To give it a purpose beyond setting the slider to zero, dividends in the stress profile are declared a quarter ahead (`dividend.declaredAhead`).
32. **v0.5: stress-test scoring.** Scored as usual on shareholder return, but the grade bands start lower (a few per cent a year lost through a stress test is a good result) and the scorecard adds the lowest coverage from the first event on, with pass or fail against the 100% line. Share-price valuation does most of the damage (price-to-book falls from about 0.94 to 0.74 as earnings turn negative and volatile); equity itself falls only about 10%.

### Calibration at v0.5 (100 seeds)
| Profile | Strategy | Result |
|---|---|---|
| Lirect Dine Group, 5 years | do nothing | TSR +47%, average profit about £216m a year, no game overs, 191% coverage at the end |
| | price -5% | +6%, 11 of 100 game overs |
| | tight appetite / handling 1.3x | +43% / +50% |
| | no reinsurance | +42%, 1 game over (the book is large against its cat exposure) |
| | growth investments / heavy reinsurance | +33% / +26% |
| Wrenfield under stress, 3 years | do nothing | TSR -28%, no game overs, lowest coverage median 129% |
| | prepared (cautious assets, more cat cover and quota share, no dividend) | about -18%, lowest coverage median about 200% |
| | no reinsurance | 91 of 100 game overs; with a £100m emergency top-up after the earthquake 14 of 60 |
| | growth assets and a £30m dividend | 11-16% game overs |
| | price -5% | 46 of 100 game overs |
| Default (Wrenfield) | unchanged from v0.4 | do-nothing about +30% over 10 years |

## Calibration at v0.4 (400 seeds, no human reaction, `node tests/sweep.js --seeds=400 --months=120`)

| Scenario | 10-year total return | Game overs |
|---|---|---|
| default (do-nothing) | 29% | 19/400 |
| price +5% vs market | 38% | 0/400 |
| price +10% vs market | 16% | 78/400 |
| price -5% vs market | -45% | 360/400 |
| tight appetite | 43% | 2/400 |
| broad appetite | -11% | 135/400 |
| claims handling 1.3x | 44% | 26/400 |
| claims handling 0.8x | -9% | 66/400 |
| no reinsurance (no quota share, no cat cover) | 21% | 100/400 (25%) |
| no cat cover, keep quota share | 31% | 50/400 |
| cat cover only, no quota share | 35% | 42/400 |
| heavy reinsurance | 25% | 3/400 |
| Flood Re: cede much less / much more | 35% / 29% | 18 / 21 of 400 |
| cautious / growth investments | 33% / 25% | 14 / 65 of 400 |
| dividend £15m / £30m a quarter | 15% / 16% | 96 / 102 of 400 |

Five-year do-nothing return is about 4%. Ten bot styles (250 seeds, 10 years): sensible styles -3 to 42, reckless styles (Gary, Randy) negative. Random search over 500 static strategies found no dominant lever; no cat cover looks slightly better on average over a decade but fails far more often.

## Open questions and tuning ideas
- **Lirect Dine Group is forgiving.** Matching the published margins gives a do-nothing return of about +47% over five years and +104% over ten, against +4% and +30% for Wrenfield, and no single lever (including having no reinsurance) ends many games. DLG's real 2023 pain was motor claims inflation and reserve strengthening. Options: add a scripted motor-inflation shock in year 2 using the new scenario module, widen its claims-inflation volatility, or raise the cost of equity in the profile.
- **Stress test:** every strategy loses money for shareholders (best about -16%), mainly because the valuation penalises lumpy earnings for two years. Options: scale the severity down, give the stress profile its own valuation weights, or score on coverage and survival first with return as a tie-break.
- **Emergency cover and foresight.** A player who remembers the briefing knows a UK windstorm is coming and can buy cover just before it. Randomising the order of the last two injects (from the seed) would fix that; so would a waiting period.
- **Stress profile does not model:** reinsurer credit downgrades beyond a higher SCR credit charge, group support, or the PRA's requirement of no new reinsurance during the exercise (the emergency cover deliberately breaks that).
- **No one-product profile now.** The single-product code paths have no regular test.

- **Still the best levers:** tight appetite (+14 points) and claims handling 1.3x (+15) beat default with few game overs. Acceptable (they trade volume and cost) but watch them.
- **Cat cover is slightly negative in expected value** over a decade (about -2 points) and the quota share costs about 6. You pay for safety and rating. If it feels too punishing, give the rating more weight or shave the cat XL rate.
- **Flood Re is a small lever.** Ceding much less gains a few points with little extra game-over risk. Could give flood a heavier tail, or make eligibility depend on the book's flood-prone share.
- **Pricing indicator is a perfect oracle.** The market-price signal tells the player exactly where to price. Add noise or a lag, or make it an analytics purchase.
- **Do-nothing flat volumes:** the profile `growth` parameter is unused, so a passive book never grows or shrinks with the market.
- **Expansion only once.** A second line or a choice between lines could follow; so could exiting a line.
- **Dividends** are capped by the PRA test only. A payout-ratio view or supervisory scrutiny score are on the shelf.
- **Reserving:** the triangle is paid only, annual, gross, with a chain-ladder estimate. Incurred triangles, net of reinsurance and a reserve-risk SCR view are next if wanted.
- **Not added by choice:** more events (motor shocks, pandemic, FOS and Consumer Duty reviews) and investment shocks linked to the cycle.
- **More products and channels:** pet, travel, direct vs PCW vs broker.
- **Customers and pricing sophistication:** segments, data and analytics spend, telematics.
- **Balance sheet:** full ledger, deferred acquisition costs, IFRS 17 view, risk margin.
- **Multiplayer leaderboard** needs a small backend.
- **Tailored real-insurer version:** needs real segment mix, expense base, reinsurance programme and reserve triangles as profile inputs (keep non-public numbers out of this public repo).

## History: v0.1 calibration and findings (superseded)

At v0.1 default play gave a combined ratio of about 100%, profit about £35m a year and a 5-year return of about 23%. Findings that led to v0.3: tight appetite, higher handling spend and above-market pricing were free lunches; reckless play was rescued by free capital raises; the FCA never fired. See `docs/PLAYTEST-v0.2.md`.
