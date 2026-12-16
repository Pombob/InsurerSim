/*
 * WRENFIELD UNDER STRESS: the default insurer with a three-year term and a regulator's stress test in the middle of it, modelled on the
 * Bank of England's 2026 insurance stress test (the PRA's "DyGIST"). It keeps the five ideas of the real exercise that matter to a small
 * motor and home insurer: a market downturn, a UK windstorm, a cyber outage that hits the repair supply chain, and two big overseas
 * catastrophes that test the reinsurance market (a price hardening, disputed recoveries and reinsurers' credit). The scale is the game's own,
 * not the PRA's: the windstorm is about a 1-in-150 loss for this book, not a market-share share of the real £12-16bn market loss.
 *
 * Year 1 is for preparing, the stress arrives in May of year 2 (months 16-18), year 3 is for recovering. Two extra actions are switched on:
 * emergency catastrophe cover after the first inject, and an instant dividend suspension.
 * (The scenario block is data: copy it to build another stress test. See docs/PROFILES.md.)
 */
(function (root) {
  'use strict';
  const NS = (root.InsurerSim = root.InsurerSim || {});
  NS.profiles = NS.profiles || {};

  NS.profiles.dygist = {
    extends: 'default',
    label: 'Wrenfield under stress (PRA stress test)',
    description: 'Three years: prepare, survive a regulator’s stress test in May of year 2, and recover. Scored on shareholder return, with your lowest solvency coverage reported.',
    expansion: null,
    products: { sme: null },
    // Surviving matters more than shining here, so the grades start lower: a company that loses a few per cent a year through a stress test has done well.
    scoring: { terms: [3], defaultTerm: 3, grades: [[0, 'Outstanding'], [-0.05, 'Strong'], [-0.09, 'Solid'], [-0.13, 'Modest']], belowGrade: 'Shareholders lost heavily' },
    dividend: { declaredAhead: true },
    policyDefaults: { dividendQ: 5 },
    emergency: { topUp: { enabled: true }, dividendSuspend: { enabled: true } },

    scenario: {
      title: 'PRA stress test',
      brief: 'The PRA has told you its insurance stress test runs from May of year 2. Expect a sharp market downturn, a severe UK windstorm, a cyber outage that disrupts repairs, and two huge overseas catastrophes that shake the reinsurance market. You know the kinds of events but not their order or size. Prepare in year 1; reinsurance terms for year 2 are chosen in the December window.',
      injects: [
        { id: 'market', at: 16, title: 'Market downturn',
          text: 'Swap rates jump by about two percentage points, credit spreads widen and share prices fall. Claims inflation will run well above plan for the next three years, and competitors will be slow to reprice.',
          effects: { inflation: 0.05, bankRate: 0.012, assetShock: 0.03 } },
        { id: 'quake', at: 17, title: 'Pacific Northwest earthquake',
          text: 'A magnitude 9 earthquake strikes the north-west of the United States. It is not your loss, but it is the global reinsurance market’s: reinsurers raise prices sharply and query some of the recoveries you had booked, so part of your reinsurance asset is written off.',
          effects: { reinsHarden: 0.35, recoveryHaircut: 0.05 } },
        { id: 'hurricane', at: 17, title: 'Hurricane Taurus',
          text: 'A category 5 hurricane hits Miami. Reinsurers’ credit ratings are cut by one to three notches, so every pound you are owed by a reinsurer now needs more capital behind it, and reinsurance gets dearer again.',
          effects: { reinsHarden: 0.25, reinsCredit: { mult: 2.0, months: 15 } } },
        { id: 'cyber', at: 18, title: 'Cyber outage',
          text: 'A poisoned software update takes down a platform used across manufacturing and repair for about ten days. Your repair network and parts suppliers are disrupted: claims cost more for a few months, new business stalls and the clean-up costs money. Share prices fall a little further.',
          effects: { opLoss: 0.015, claimsSurge: { lines: ['motor', 'home'], uplift: 0.10, months: 3 }, nbMult: { mult: 0.8, months: 2 }, assetShock: 0.005 } },
        { id: 'nevis', at: 18, title: 'Windstorm Nevis',
          text: 'A severe windstorm with gusts above 100mph crosses London and the Midlands: roughly a 1-in-150 loss for your book, hitting home and motor together.',
          effects: { event: { peril: 'wind', z: 2.32, name: 'Windstorm Nevis' } } },
      ],
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
