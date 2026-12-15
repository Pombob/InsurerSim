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

## Calibration at v0.1 (30 seeds, default settings)

Combined ratio about 100%, profit about £35m a year, opening solvency coverage 175%, GWP about £630m, 600k motor and 900k home policies.

## Open questions and tuning ideas

**Balance findings from `node tests/sweep.js` (default profile, 30 seeds x 5 years). Decide after playing:**

| Scenario | Avg profit | Total return | Game overs |
|---|---|---|---|
| default | £34m | 23% | 0/30 |
| price +5% vs market | £41m | 30% | 0/30 |
| price +10% vs market | £41m | 33% | 0/30 |
| tight appetite | £48m | 43% | 0/30 |
| claims handling 1.3x | £42m | 35% | 0/30 |
| growth investments | £40m | 33% | 5/30 |
| dividend £30m/quarter | £25m | 25% | 13/30 |

- **Three levers look like free lunches:** tight appetite, higher claims-handling spend, and pricing above market all beat default with no game overs. Each needs a real cost (tight appetite should cost more volume and fixed-cost absorption; handling spend should hit expenses harder; high prices should lose share faster, or trigger fair-value scrutiny).
- **Broad appetite and price cuts** are punished hard (price -5%: 12 of 30 games end). Check that growth feels risky rather than hopeless.
- Pricing is too forgiving above market (volume barely falls from +5% to +10%).

- **Pricing is too forgiving at +5%.** Raising prices about 5% above market beats the default on average. Is the volume response (elasticity 6 for motor) too weak at the top end, or is "price discipline wins" the lesson we want?
- **Reinsurance trade-off.** Heavy cover lowers returns but nothing else yet rewards it. Should rating agencies or bad-year volatility matter more? Cat XL expected-loss ratio is deliberately generous.
- **Dividend lever** is easy to abuse early; consider a payout-ratio view and an explicit PRA dividend assessment.
- **Investment risk** pays well on average. Add interest-rate and credit-spread shocks and duration matching.
- **Reserving:** add a visible reserve triangle and actuarial "range" so players can judge adequacy, not just set a margin.
- **Events:** add motor events (used-car price spikes, PPO changes, fraud rings), a pandemic-style demand shock, and regulatory shocks (FOS rulings, Consumer Duty reviews).
- **More products and channels:** pet, travel, commercial; direct vs PCW vs broker, with different commission structures.
- **Customers and pricing sophistication:** segments, data and analytics spend, telematics.
- **Balance sheet:** full ledger, deferred acquisition costs, IFRS 17 view alongside Solvency UK, risk margin.
- **Multiplayer / shared leaderboard** needs a small backend (for example a free serverless function and database).
- **Tailored real-insurer version:** needs real segment mix, expense base, reinsurance programme and reserve triangles as inputs in `config.js`.
