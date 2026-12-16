/*
 * DEFAULT PROFILE: the data that describes one insurer. Copy this file to make a spin-off, change the numbers,
 * and load it with ?profile=<name> in the URL. A profile can also be a small file that only lists overrides:
 *     NS.profiles.myinsurer = { extends: 'default', company: { name: 'My Insurer plc' }, products: { home: null } };
 * (null removes something; objects merge; arrays are replaced). See docs/PROFILES.md.
 * Money is in £ millions unless a name says "PP" (per policy, in £).
 */
(function (root) {
  'use strict';
  const NS = (root.InsurerSim = root.InsurerSim || {});

  NS.profiles = NS.profiles || {};

  NS.profiles.default = {
    label: 'Wrenfield Insurance (default)',
    description: 'Mid-sized UK motor and home insurer, sold mostly through price-comparison sites.',
    version: 3,
    start: { year: 2027, month: 0 }, // Jan 2027
    company: { name: 'Wrenfield Insurance plc' },
    channels: 'mostly through price-comparison websites', // wording for the help screen

    // Size of the dials the player sees (£m): dividend per quarter (maximum, step) and the equity-raise box (starting amount, step).
    limits: { dividendMax: 60, dividendStep: 5, raiseDefault: 50, raiseStep: 10 },
    // policyDefaults: where the player's settings start, if not the standard ones: { dividendQ (£m a quarter), targetSolvency }.
    policyDefaults: {},

    taxRate: 0.25,
    shares0: 300, // millions
    equity0: 430,
    subDebt: 60,
    subDebtRate: 0.065,
    otherLiab0: 30,
    coe: 0.10, // cost of equity for valuation
    growth: 0.03,

    products: {
      motor: {
        key: 'motor', name: 'Motor',
        // price0 (motor 548, home 323) was 560 / 330 at v0.2 and 552 / 325 at v0.3: market pricing sits about 2.1% closer to cost, so a player who changes nothing earns about +30% over 10 years
        // (v0.4: weather now hardens the market and lifts the rating, so prices came down again).
        policies0: 600000, price0: 548, ret0: 0.78, elNB: 6.0, elRet: 1.6,
        attrFreq: 0.075, attrSev: 4220, largeFreq: 0.0004, largeMean: 275000, largeSigma: 1.0,
        aggNoise: 0.035, lae: 0.065,
        inflMean: 0.05, inflVol: 0.028,
        acqNew: 62, acqRen: 11, mktBase: 0.9, ohPerPolicy: 50, levy: 0.008,
        sigmaPrem: 0.09, sigmaRes: 0.095,
        season: [1.08, 1.02, 1.0, 0.97, 0.95, 0.94, 0.95, 0.96, 0.99, 1.03, 1.05, 1.06],
        payout: { head: [0.06, 0.14, 0.22, 0.29, 0.35, 0.41, 0.46, 0.51, 0.55, 0.59, 0.62, 0.65], len: 60, residual: 0.02 },
        perils: ['wind', 'flood'], perilScale: { wind: 0.2, flood: 0.45 }, // weather damage to parked cars: a fraction of the home loss per policy
      },
      home: {
        key: 'home', name: 'Home',
        policies0: 900000, price0: 323, ret0: 0.84, elNB: 4.0, elRet: 1.1,
        attrFreq: 0.12, attrSev: 1500, largeFreq: 0.0006, largeMean: 75000, largeSigma: 1.1,
        aggNoise: 0.03, lae: 0.08,
        inflMean: 0.04, inflVol: 0.025,
        acqNew: 48, acqRen: 8, mktBase: 0.6, ohPerPolicy: 30, levy: 0.008,
        sigmaPrem: 0.10, sigmaRes: 0.10,
        season: [1.2, 1.1, 1.0, 0.92, 0.9, 0.9, 0.92, 0.92, 0.95, 1.0, 1.04, 1.15],
        payout: { head: [0.30, 0.52, 0.67, 0.77, 0.84, 0.89, 0.92, 0.945, 0.96, 0.97, 0.98, 0.987], len: 36, residual: 0.02 },
        perils: ['wind', 'flood'], // which weather perils hit this book (ids from `perils` below)
        cededPerils: ['flood'], // perils eligible for the industry scheme (Flood Re) set out under `perils`
      },
      sme: {
        key: 'sme', name: 'SME property',
        // Dormant until launched (see `expansion`). Priced near market; broker-sold, so acquisition and overhead costs are high.
        policies0: 70000, price0: 1180, ret0: 0.85, elNB: 3.0, elRet: 0.9,
        attrFreq: 0.08, attrSev: 5000, largeFreq: 0.0035, largeMean: 62000, largeSigma: 1.3,
        aggNoise: 0.05, lae: 0.085,
        inflMean: 0.045, inflVol: 0.028,
        acqNew: 220, acqRen: 95, mktBase: 0.15, ohPerPolicy: 195, ohFixed: 0.3, levy: 0.008, // ohFixed = share of overhead that does not shrink with volume (default 0.6)
        sigmaPrem: 0.12, sigmaRes: 0.12,
        season: [1.1, 1.05, 1.0, 0.95, 0.93, 0.93, 0.95, 0.95, 0.97, 1.0, 1.03, 1.1],
        payout: { head: [0.14, 0.30, 0.43, 0.54, 0.63, 0.70, 0.76, 0.81, 0.85, 0.88, 0.90, 0.92], len: 48, residual: 0.02 },
        perils: ['wind', 'flood'], perilScale: { wind: 3.0, flood: 2.4 }, // business premises: a storm costs far more per policy than at home; Flood Re does not cover commercial property
      },
    },

    // Expansion: a line the player may launch once, in the window fromMonth..toMonth (months since the start; 24 = January of year 3).
    // The product itself sits under `products` and stays dormant (no policies, costs or claims) until launched. startShare = share of its
    // policies0 on day one (it then grows toward policies0 at market prices); setupCost (£m) is spread over the first 12 months;
    // for rampMonths after launch, new business gets a launch push of up to +rampBoost (fading to nothing).
    expansion: {
      product: 'sme', fromMonth: 24, toMonth: 36, startShare: 0.3, setupCost: 10, rampMonths: 36, rampBoost: 2.0,
      headline: 'Expand into SME commercial property',
      blurb: 'Shops, offices and light-industrial units insured through brokers. Bigger premiums, a bigger and more varied loss history, and room to grow, but it shares storms and floods with your home book, so a bad winter hurts both at once. Your capital requirement will rise before the premium does.',
    },

    // Weather perils hitting the home book. meanPP = mean loss per policy per event (£).
    perils: {
      wind: {
        label: 'Windstorm', meanPP: 14, sigma: 1.38, zq: 2.35, zmax: 2.95, // zmax caps severity at about a 1-in-1000 event
        prob: [0.09, 0.07, 0.06, 0.02, 0.01, 0.01, 0.01, 0.01, 0.03, 0.06, 0.08, 0.09],
        nameFormat: { prefix: 'Storm ', pool: ['Alder', 'Birch', 'Cedar', 'Dunnock', 'Elm', 'Fieldfare', 'Gorse', 'Hazel', 'Ivy', 'Juniper', 'Kestrel',
          'Linden', 'Maple', 'Nuthatch', 'Oak', 'Plover', 'Quince', 'Rowan', 'Sorrel', 'Thrush', 'Umber', 'Vervain', 'Willow', 'Yarrow', 'Zephyr'] },
      },
      flood: {
        label: 'Flooding', meanPP: 22, sigma: 1.33, zq: 2.28, zmax: 2.88, // gross of Flood Re
        // Flood Re: the share of eligible home flood losses ceded to the industry scheme. The market already prices in the standard level (index `default`);
        // ceding more costs extra premium, ceding less saves it, at (1 + load) times the expected loss moved.
        scheme: { label: 'Flood Re', default: 2, load: 0.3, levels: [
          { label: 'Cede much less', cede: 0.10 }, { label: 'Cede less', cede: 0.22 }, { label: 'Standard', cede: 0.35 },
          { label: 'Cede more', cede: 0.48 }, { label: 'Cede much more', cede: 0.60 }] },
        prob: [0.07, 0.05, 0.04, 0.02, 0.01, 0.01, 0.01, 0.01, 0.02, 0.05, 0.07, 0.08],
        nameFormat: { prefix: 'Flooding, ', pool: ['Severn Valley', 'Humber', 'Thames Valley', 'Cumbria', 'Somerset Levels', 'Yorkshire Dales', 'Lincolnshire', 'South Wales'] },
      },
    },

    // Correlations. inflation = share of each line's monthly claims-inflation shock that is common to the whole market (0 = independent).
    // catHardening: after a weather loss on a line, competitors' prices drift up by min(cap, slope * loss / annual premium) in the underwriting cycle.
    correlation: { inflation: 0.5 },
    catHardening: { slope: 0.01, cap: 0.004 },

    // Underwriting appetite: vol scales new-business volume, cost scales the claims cost of the book.
    // v0.3: tight costs more volume for less benefit, broad is a fairer gamble (see docs/PLAYTEST-v0.2.md).
    appetite: {
      tight: { label: 'Tight', vol: 0.80, cost: 0.975 },
      standard: { label: 'Standard', vol: 1.0, cost: 1.0 },
      broad: { label: 'Broad', vol: 1.20, cost: 1.045 },
    },

    // Claims handling spend h (1 = base). Leakage falls by leakMax * tanh(leakSlope * (h - 1)); handling expenses grow as h ^ laeExp;
    // retention rises by retPerStep for each +1.00 of h.
    handling: { leakMax: 0.055, leakSlope: 2, laeExp: 1.0, retPerStep: 0.05 },

    // Marketing: new business is multiplied by 1 + maxLift * tanh(slope * (marketing - 1)).
    marketing: { maxLift: 0.6, slope: 1.5 },

    // Valuation: price-to-book also moves with 12-month policy growth: + growthWeight * clamp(growth, -growthClamp, +growthClamp),
    // and falls by volWeight * (earnings volatility - volRef) when earnings are lumpy (volatility = sd of monthly profit, annualised, over equity; 24-month window).
    valuation: { growthWeight: 1.5, growthClamp: 0.3, volWeight: 3, volRef: 0.05 },

    reins: {
      qsCommission: 0.175,
      rolBase: 0.045,
      retOptions: [15, 25, 40], retFactor: { 15: 1.45, 25: 1.0, 40: 0.72 },
      limOptions: [0, 100, 150, 200], limFactor: { 0: 0, 100: 1.0, 150: 0.9, 200: 0.82 }, // a limit of 0 means no catastrophe cover at all
      qsOptions: [0, 0.1, 0.15, 0.2, 0.3, 0.4],
      qs0: 0.15, ret0: 25, lim0: 100,
    },

    invest: {
      // vol = annual month-to-month noise in returns. crash / crashProb = size and monthly chance of a sharp sell-off (a fall of `crash` in the portfolio).
      // shockBeta = how much of a scripted market fall (see `scenario`) the portfolio takes: 1 = the 'balanced' portfolio.
      cautious: { label: 'Cautious (gilts & short credit)', spread: 0.004, vol: 0.0072, riskCharge: 0.06, crash: 0, crashProb: 0, shockBeta: 0.4 },
      balanced: { label: 'Balanced (credit-heavy)', spread: 0.014, vol: 0.024, riskCharge: 0.14, crash: 0.04, crashProb: 0.012, shockBeta: 1 },
      growth: { label: 'Growth (credit + equities)', spread: 0.026, vol: 0.06, riskCharge: 0.24, crash: 0.09, crashProb: 0.012, shockBeta: 2.2 },
    },

    // Reserving: the actuaries' range around their chain-ladder estimate is +/- rangeZ standard deviations (1.6 gives a range that held the true cost about 80% of the time in testing).
    reserving: { rangeZ: 1.6 },

    // Financial-strength rating (best grade first). Score (0-100) moves toward a target built from solvency coverage (covLow..covHigh) and earnings volatility
    // (volGood..volBad), weighted covWeight / 1 - covWeight. `vol` multiplies new business, `rol` multiplies reinsurance prices. A grade changes only `margin` points past its boundary.
    rating: {
      startScore: 60, smooth: 0.12, margin: 2, covWeight: 0.6, covLow: 1.0, covHigh: 2.0, volGood: 0.03, volBad: 0.12, volAssumed: 0.06,
      grades: [
        { label: 'A+', min: 75, vol: 1.05, rol: 0.93 }, { label: 'A', min: 58, vol: 1.0, rol: 1.0 }, { label: 'A-', min: 44, vol: 0.93, rol: 1.08 },
        { label: 'BBB+', min: 30, vol: 0.84, rol: 1.2 }, { label: 'BBB', min: 0, vol: 0.72, rol: 1.35 }],
    },

    // Dividends: declaredAhead = the dividend paid at a quarter end is the one set at the previous quarter end (so a change bites a quarter later).
    dividend: { declaredAhead: false },

    // Emergency management actions, off unless a profile switches them on.
    //   topUp: extra catastrophe limit (£m, one of `limits`) bought mid-year for the rest of the calendar year at today's market rate on line times `priceMult`
    //          (a one-off premium); available only after a scripted inject has happened when afterInject is true.
    //   dividendSuspend: cancels the declared dividend at once and bars dividends for lockMonths; it costs the share price `pricePenalty` (markets read it as distress).
    emergency: {
      topUp: { enabled: false, limits: [50, 100], priceMult: 3, afterInject: true },
      dividendSuspend: { enabled: false, lockMonths: 9, pricePenalty: 0.05 },
    },

    // Scenario (optional, none here): scripted shocks at fixed months. See docs/PROFILES.md and js/scenario.js.
    //   scenario: { title, brief, injects: [ { id, at, title, text, effects: { inflation, bankRate, assetShock, reinsHarden, recoveryHaircut, reinsCredit: { mult, months },
    //     opLoss, claimsSurge: { lines, uplift, months }, nbMult: { mult, months }, event: { peril, z, name } } } ] }

    // PRA dividend assessment: a quarter-end dividend is capped so that own funds after paying still cover (divFloor + divStress) x SCR.
    // divStress is the cushion for a bad year the PRA expects you to keep on top of the amber line.
    pra: { divFloor: 1.25, divStress: 0.20 },

    // Raising equity: announced now, funds arrive `delay` months later, issued at a discount that widens when coverage is weak.
    // discount = min(maxDiscount, baseDiscount + discountSlope * max(0, discountRefCov - coverage at announcement)). `cost` is fees; `cooldown` = months between raises.
    equityRaise: { cost: 0.03, delay: 3, baseDiscount: 0.05, discountSlope: 0.5, discountRefCov: 1.3, maxDiscount: 0.25, cooldown: 6 },

    // FCA / Consumer Duty. The conduct score (0-100) decays by `decay` each month and gains points when
    //   gross claims paid / premium (12 months) is below fairValueFloor: (floor - ratio) * 100 * fairValueWeight, and
    //   average claims-handling spend is below handlingFloor: (floor - spend) * handlingWeight.
    // Above reviewScore the FCA opens a review (extra supervision cost); above enforceScore there is a monthly chance of enforcement.
    fca: {
      startScore: 20, decay: 0.97,
      fairValueFloor: 0.70, fairValueWeight: 0.8,
      handlingFloor: 0.95, handlingWeight: 30,
      reviewScore: 50, reviewCostPM: 0.4,
      enforceScore: 65, enforceProb: 0.08, scoreAfterFine: 35,
      fineMin: 4, fineRange: 8, redressMin: 8, redressRange: 20, // £m
      incidentProb: 0.004, incidentMin: 3, incidentRange: 9, // operational incidents (outage, cyber), £m
    },

    solvency: {
      amber: 1.20, // dividends blocked below this
      red: 1.00, // recovery plan
      resolution: 0.90, // game over after two months below
      corr: 0.25,
      opRisk: 0.03,
      defaultTarget: 1.5,
    },

    // terms = game lengths offered (years); the final grade uses annualised total shareholder return, highest threshold first.
    scoring: {
      gameOverMonthsBelow: 2,
      terms: [5, 10], defaultTerm: 5,
      grades: [[0.07, 'Outstanding'], [0.045, 'Strong'], [0.025, 'Solid'], [0, 'Modest']], belowGrade: 'Shareholders lost money',
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
