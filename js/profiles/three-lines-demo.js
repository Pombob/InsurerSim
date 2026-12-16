/*
 * EXAMPLE SPIN-OFF 2: adds a third product (pet insurance) to the default motor and home books.
 * Shows that a new line is just data: copy a product block, change the numbers, and every screen,
 * the claims engine and the capital calculation pick it up.
 */
(function (root) {
  'use strict';
  const NS = (root.InsurerSim = root.InsurerSim || {});
  NS.profiles = NS.profiles || {};

  NS.profiles['three-lines-demo'] = {
    extends: 'default',
    label: 'Wrenfield Three Lines (demo: adds pet insurance)',
    description: 'The default insurer plus a fast-growing, short-tail pet book with high claims inflation.',
    equity0: 470,
    productOrder: ['motor', 'home', 'pet'],
    products: {
      pet: {
        name: 'Pet',
        policies0: 250000, price0: 400, ret0: 0.80, elNB: 4.5, elRet: 1.2,
        attrFreq: 0.35, attrSev: 700, largeFreq: 0.01, largeMean: 3500, largeSigma: 0.8,
        aggNoise: 0.03, lae: 0.07,
        inflMean: 0.07, inflVol: 0.025,
        acqNew: 55, acqRen: 9, mktBase: 0.35, ohPerPolicy: 45, levy: 0.008,
        sigmaPrem: 0.10, sigmaRes: 0.10,
        season: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
        payout: { head: [0.35, 0.58, 0.72, 0.80, 0.86, 0.90, 0.93, 0.95, 0.96, 0.97, 0.98, 0.985], len: 24, residual: 0.02 },
        perils: [],
      },
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
