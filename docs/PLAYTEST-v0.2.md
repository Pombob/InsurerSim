# Playtest report: Insurer Sim v0.2 (default profile)

> **Applied in v0.3.** The balance patch, equity-raise rules, stricter FCA and fixed game term below were implemented in commits "v0.3 (1/5)" to "(5/5)". See `docs/DECISIONS.md` decisions 12 to 16 for what changed and the new calibration table.

Date: 16 Dec 2026. Method: ten bot "players" each play full 10-year games (120 months) using only what the screens show, then a 250-seed batch per style and a random search over 400 static strategies. Nothing in the repo was changed; every fix below was tested on a scratch copy.

Reproduce: `node tests/playthrough.js` (ten narrated games), `node tests/playthrough.js --seeds=250` (batch), `node tests/search.js --configs=400 --seeds=50` (which lever settings win).

## 1. The ten playthroughs

| # | Style | 10-year total return | What happened |
|---|---|---|---|
| 1 | Steady Steph (defaults, small dividends) | +120% | Four loss years in a row (2030-33, combined ratio 110-114%) from the market cycle, then a +36% ROE recovery. Never needed to act, which is why it felt passive. |
| 2 | Growth Gary (cut prices, broad appetite, growth assets) | +7% | Book nearly doubled to 2.8m policies, coverage dipped to 101%, three equity raises, combined ratio 103-123%. Punished, but survivable. |
| 3 | Margin Maya (+3% price, handling 1.1x) | +82% | Combined ratio 90-107%; book shrank slowly 1.42m to 1.15m. |
| 4 | Dividend Dave (£25m a quarter from day one) | -27% | Paid out more than he earned, coverage fell to 46%, seven raises, share price collapsed to 4p through dilution. Also met a £404m flood. |
| 5 | Reactive Rita (prices to the break-even indicator) | -1% | Chased margin in a soft market and shrank to 0.73m policies (expense ratio 28%) while sitting on 260% coverage. |
| 6 | Reinsurance Rob (max cover, cautious assets) | +11% | Coverage never below 215%, ROE about 5%: safe and dull. |
| 7 | Naked Nick (no reinsurance, no reserve margin, growth assets) | -72% | Three raises, coverage down to 104%, adverse reserve development every year. |
| 8 | Cycle Cat (grows in hard markets, shrinks in soft) | +120% | Best of the "active" styles. |
| 9 | Random Randy | game over, month 65 | PRA resolution: random play is fatal, as it should be. |
| 10 | Exploiter Eve (+5% price, tight appetite, handling 1.3x, set once) | +136% | Best result, with no decisions after day one. |

## 2. What works

- Sensible play almost never ends the game (about 1% of sensible 10-year games), random play usually does (30 of 40). Losses are possible without being constant: 90% of sensible games include a loss-making year, 44% touch the amber zone (coverage below 120%), 84% contain a year with £25m+ of net catastrophe loss.
- Realistic outputs: combined ratio percentiles (5/25/50/75/95) of 92/97/101/106/114, expense ratio 22-25%, underwriting cycle about 5.6 years with ±9.5% swings, claims inflation 5% motor / 4% home.
- Single-lever risk is priced sensibly: growth assets end 37 of 100 games (default: 4) and dividends of £15-30m a quarter end 31-44 of 60 (default: 3), without a better average return; reinsurance trades return for survival (no cover: 11 game overs per 100, heavy cover: 2).
- The price lever has a proper interior optimum (best around +2% to +6% vs market, collapse at +10%).

## 3. Problems, ranked, with the tested fix

Statistical note: total return has a standard deviation of about 70 points across seeds, so with 250 games per style a gap under about 10 points is noise. (My first 40-seed run showed Gary at -7%; the 250-seed run says -27%.)

| # | Problem | Evidence | Tested fix | Result |
|---|---|---|---|---|
| 1 | **Tight appetite is a free lunch.** | One lever, 10 years: 103% vs 54% default, zero game overs. Random search: tight 68 / standard 42 / broad 7. | Tight: volume 0.85 to 0.80, claims cost factor 0.95 to 0.975. Broad: volume 1.15 to 1.20, cost 1.06 to 1.045. | Tight 63% alone; random search 31 / 22 / 0 (tight still best but no longer dominant, broad is a gamble). |
| 2 | **Claims handling 1.3x is a free lunch, and under-investing is free.** | 92% vs 54% default; handling 0.8 was no worse than default (FCA only bites at 0.7 or below). | Leakage benefit 0.06 to 0.055, handling cost exponent 0.8 to 1.0, and make the FCA under-investment trigger stronger (weight 12 to 20-30). | Handling now peaks around 1.15-1.3 and 0.8 is clearly bad. |
| 3 | **A set-and-forget strategy beats every active one.** | Exploiter Eve 92% vs Cycle Cat 71%, Steph 65%, Maya 54%, Rita 46%. Best-minus-worst of the sensible styles: 60 points. | Fixes 1 and 2 together. | Eve 47%, Steph 48%, Cat 54%, Maya 48%: spread 36 points. |
| 4 | **Reckless play pays because rescue is free.** | Raising equity costs a flat 3%, is instant, and has no limit. No-reinsurance, no-reserve-margin, growth assets: 77% vs 65% for defaults. | Announce-then-wait: funds arrive three months later, issued at a 5% to 25% discount depending on how weak coverage was when announced; six-month cooldown. Growth-asset crash size doubled (-8% to -16%). | Naked Nick 77% to about 35%; Dave 36% to 18%. Reinsurance now roughly neutral up to a 30% quota share instead of strictly negative. |
| 5 | **FCA and Consumer Duty never fire.** | 0 fines in 2,500 games. Only a sustained claims-handling index of 0.7 or below ever triggered one. | Fair-value floor 0.60 to 0.66 with weight 0.15 to 0.5, under-investment weight up (see 2). | Fines now appear for under-investing and for pushing prices very high (about 10 in 100 games). 0.8 handling triggers a fine in every game at weight 30, so use about 20. |
| 6 | **Marketing spend does not pay.** | Random search: 0.7x marketing beats 1.0x and 1.3x by 5-7 points. | Marketing effect cap 0.25 to 0.6 (tanh scale). | Spend now roughly break-even across 0.7-1.3x, so it becomes a real choice. |
| 7 | **Profit is mostly investment luck.** | Annual investment income sd £52m vs underwriting result sd £40m; correlation of investment income with profit 0.81. | Scale monthly portfolio noise by 0.6, keep the rare crash events. | Spread of outcomes for the default style falls from sd 72 to 63 points. |
| 8 | **Catastrophe tail is too fat.** | £404m flood and £845m storm on a £300m home book (scaled to the whole UK market at roughly a 3% share, £12-26bn). 1-in-200 should be about £150m. | Cap event severity at the 1-in-200 quantile + 0.6 sigma. | No change in averages; removes the single-event "you lose" cases. |

Side effects to decide on: all fixes together lower the average outcome of a default player (about 65% to 48% over 10 years) and raise game overs among poor players, because several fixes remove free money. If you want the average player to stay near +60%, lift base profitability (target combined ratio about 98% instead of 100%).

## 4. Other realism and fun gaps (not tested)

- **No finish line.** The game is open-ended. Add a fixed term (for example 5 years, with "play on") and a year-by-year scorecard.
- **The pricing indicator is perfect.** The break-even shown on screen uses the true claims inflation and true risk mix, so pricing is a solved puzzle. Show an estimate with error that narrows with data, or let players buy better analytics.
- **Do-nothing is exactly flat.** Policy numbers stay at exactly 1.50m at market price: the profile's `growth` setting is not used. Add market growth, a market-share metric and a franchise term in the valuation.
- **Mean ROE is 6.6%, below the 10% cost of equity.** The default insurer destroys value on average. Probably set base margin higher.
- **Motor has no events.** All named events are home weather. Add used-car price spikes, PPO/discount-rate changes, a fraud ring, a whiplash-reform shock, FOS rulings.
- **Quiet middle years.** Add a scheduled "results day" with analyst expectations, regulator letters, a Dec renewal broker quote, competitor entry/exit, and yearly objectives so there are choices between the disasters.
- **Excess capital has no use.** Coverage of 200-280% (Rob, Rita) earns nothing; the only way to use it is dividends.

## 5. Decisions needed from you

1. Apply the tested balance patch as v0.3 (all of section 3, or a subset)?
2. Target difficulty: should a do-nothing player average about +50% over 10 years, or about +30%?
3. Fixed game length: 5 years, 10 years, or choose at start?
4. How strict should the FCA be (fines in about 1 in 10 games for aggressive pricing, or rarer)?
