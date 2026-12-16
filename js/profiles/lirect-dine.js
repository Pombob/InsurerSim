/*
 * LIRECT DINE GROUP: a fictional analogue of a large UK personal-lines insurer, scaled to the published 2024 results of a real one
 * (Direct Line Group, before its acquisition by Aviva). Everything here is a made-up name and rounded public data; no brand names are used.
 *
 * What is matched to the public figures (financial year 2024, ongoing operations), and where it sits in this file:
 *   - gross written premium and fees £3.73bn: motor £2.70bn (of which the mobility-scheme partnership about £1.15bn), home £637m, rescue £133m, commercial £262m
 *   - in-force policies 8.8m: motor 3.83m (own brands 2.93m, mobility scheme 0.90m), home 2.46m, rescue 1.78m, commercial 0.76m
 *   - motor net insurance margin about 1% and non-motor about 9% (group combined operating ratio 96.4%); normal-weather assumption about £62-70m a year
 *   - solvency coverage about 195% after the dividend (own funds about £2.3bn against a requirement of about £1.2bn), a Tier 2 bond of £260m, 1.3bn shares
 *   - invested assets about £5.4bn, yielding about 4%
 *   - reinsurance: a catastrophe cover with a £100m retention, a 10% whole-account quota share that leaves out the mobility scheme, and an 80% quota share on the mobility scheme
 * Simplifications: equity is Tier 1 own funds (so goodwill and intangibles are already deducted); the Tier 1 notes' coupon is blended into subDebtRate; the partial internal
 * model is replaced by the game's cut-down standard formula; the takeover is not modelled.
 * Do not add figures here that come from non-public sources: this file ships to the browser.
 */
(function (root) {
  'use strict';
  const NS = (root.InsurerSim = root.InsurerSim || {});
  NS.profiles = NS.profiles || {};

  NS.profiles['lirect-dine'] = {
    extends: 'default',
    label: 'Lirect Dine Group (large personal-lines insurer)',
    description: 'A £3.7bn UK personal-lines insurer in a turnaround year: motor sold direct and through comparison sites, a price-insensitive mobility-scheme partnership, home, rescue and small-business cover. Margins are thin and the book is big.',
    version: 1,
    start: { year: 2025, month: 0 },
    company: { name: 'Lirect Dine Group plc' },
    channels: 'sold direct, through price-comparison websites and through a partnership with a disability-vehicle scheme',

    // £m. Equity is Tier 1 own funds; the Tier 2 bond is £260m; the rate blends its coupon with the coupon on the Tier 1 notes.
    shares0: 1300, equity0: 2000, subDebt: 260, subDebtRate: 0.08, otherLiab0: 700,
    limits: { dividendMax: 120, dividendStep: 10, raiseDefault: 250, raiseStep: 50 },
    policyDefaults: { dividendQ: 20, targetSolvency: 1.75 }, // about 7p a share a year on 1.3bn shares, and the 175% target the real group quoted
    solvency: { defaultTarget: 1.75 },

    productOrder: ['motor', 'mobility', 'home', 'rescue', 'commercial'],
    expansion: null,
    products: {
      sme: null,
      motor: {
        name: 'Motor',
        // Own brands, sold direct and through comparison sites. Average premium about £530.
        policies0: 2927000, price0: 531, ret0: 0.80, elNB: 6.0, elRet: 1.6,
        attrFreq: 0.075, attrSev: 3625, largeFreq: 0.0004, largeMean: 275000, largeSigma: 1.0,
        aggNoise: 0.035, lae: 0.065,
        inflMean: 0.05, inflVol: 0.028,
        acqNew: 70, acqRen: 12, mktBase: 3.9, ohPerPolicy: 70, levy: 0.008,
        sigmaPrem: 0.09, sigmaRes: 0.095,
        perils: ['wind', 'flood'], perilScale: { wind: 0.2, flood: 0.45 },
      },
      mobility: {
        name: 'Mobility scheme',
        // A partnership book for a national disability-vehicle scheme: premiums are set by contract, customers do not shop around, and 80% is reinsured on separate terms.
        // The price can only be nudged (+/-4%): the partner would otherwise re-tender.
        policies0: 904000, price0: 1267, ret0: 0.93, elNB: 0.4, elRet: 0.25,
        priceRange: [-4, 4], priceNote: 'This book is priced under contract with the scheme partner, so you can only move it a few per cent either way. Customers barely react to price; the partner does.',
        attrFreq: 0.09, attrSev: 9600, largeFreq: 0.0006, largeMean: 300000, largeSigma: 1.0,
        aggNoise: 0.03, lae: 0.055,
        inflMean: 0.05, inflVol: 0.028,
        acqNew: 25, acqRen: 5, mktBase: 0.3, ohPerPolicy: 95, levy: 0.008,
        sigmaPrem: 0.09, sigmaRes: 0.095,
        season: [1.08, 1.02, 1.0, 0.97, 0.95, 0.94, 0.95, 0.96, 0.99, 1.03, 1.05, 1.06],
        payout: { head: [0.06, 0.14, 0.22, 0.29, 0.35, 0.41, 0.46, 0.51, 0.55, 0.59, 0.62, 0.65], len: 60, residual: 0.02 },
        perils: ['wind', 'flood'], perilScale: { wind: 0.2, flood: 0.45 },
        qsFixed: 0.8,
      },
      home: {
        name: 'Home',
        policies0: 2461000, price0: 259, ret0: 0.85, elNB: 4.0, elRet: 1.1,
        attrFreq: 0.12, attrSev: 950, largeFreq: 0.0006, largeMean: 75000, largeSigma: 1.1,
        aggNoise: 0.03, lae: 0.08,
        inflMean: 0.04, inflVol: 0.025,
        acqNew: 40, acqRen: 7, mktBase: 2.0, ohPerPolicy: 28, levy: 0.008,
        sigmaPrem: 0.10, sigmaRes: 0.10,
      },
      rescue: {
        key: 'rescue', name: 'Rescue',
        // Roadside assistance: lots of small policies, quick claims, a thin price.
        policies0: 1780000, price0: 75, ret0: 0.72, elNB: 4.0, elRet: 1.3,
        attrFreq: 0.30, attrSev: 133, largeFreq: 0.0002, largeMean: 2500, largeSigma: 0.8,
        aggNoise: 0.03, lae: 0.05,
        inflMean: 0.035, inflVol: 0.02,
        acqNew: 16, acqRen: 3, mktBase: 0.5, ohPerPolicy: 14, levy: 0.008,
        sigmaPrem: 0.08, sigmaRes: 0.06,
        season: [1.12, 1.05, 1.0, 0.95, 0.93, 0.92, 0.95, 0.95, 0.97, 1.02, 1.05, 1.09],
        payout: { head: [0.75, 0.93, 0.98, 0.995], len: 6, residual: 0.001 },
        perils: [],
      },
      commercial: {
        key: 'commercial', name: 'Commercial',
        // Small-business and landlord cover sold direct and through comparison sites. Premiums about £350.
        policies0: 755000, price0: 347, ret0: 0.82, elNB: 3.0, elRet: 0.9,
        attrFreq: 0.08, attrSev: 1250, largeFreq: 0.0015, largeMean: 40000, largeSigma: 1.2,
        aggNoise: 0.04, lae: 0.08,
        inflMean: 0.045, inflVol: 0.028,
        acqNew: 80, acqRen: 25, mktBase: 1.0, ohPerPolicy: 55, levy: 0.008,
        sigmaPrem: 0.11, sigmaRes: 0.11,
        season: [1.1, 1.05, 1.0, 0.95, 0.93, 0.93, 0.95, 0.95, 0.97, 1.0, 1.03, 1.1],
        payout: { head: [0.18, 0.34, 0.47, 0.57, 0.65, 0.72, 0.77, 0.82, 0.86, 0.89, 0.91, 0.93], len: 48, residual: 0.02 },
        perils: ['wind', 'flood'], perilScale: { wind: 3.0, flood: 3.0 },
      },
    },

    // About £60-70m of normal weather a year across the group, and a 1-in-200 event of about £0.5bn gross.
    perils: { wind: { meanPP: 9 }, flood: { meanPP: 13.5 } },

    reins: {
      retOptions: [75, 100, 150], retFactor: { 75: 1.3, 100: 1.0, 150: 0.75 },
      limOptions: [0, 200, 300, 400], limFactor: { 0: 0, 200: 1.0, 300: 0.9, 400: 0.82 },
      qsOptions: [0, 0.05, 0.1, 0.15, 0.2, 0.3],
      qs0: 0.1, ret0: 100, lim0: 400,
    },

    // The real portfolio is short-dated and matched to its liabilities, so it earns less than the default insurer's: about 4%.
    invest: {
      cautious: { label: 'Cautious (gilts, cash & short credit)', spread: 0.0, vol: 0.006, riskCharge: 0.03 },
      balanced: { label: 'Matched (investment-grade credit)', spread: 0.003, vol: 0.018, riskCharge: 0.055 },
      growth: { label: 'Growth (credit + equities)', spread: 0.015, vol: 0.05, riskCharge: 0.16 },
    },

    fca: { reviewCostPM: 1.2, fineMin: 10, fineRange: 25, redressMin: 25, redressRange: 70, incidentMin: 8, incidentRange: 28 },
    equityRaise: { cooldown: 6 },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
