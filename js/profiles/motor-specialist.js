/*
 * EXAMPLE SPIN-OFF 1: a motor-only specialist. Shows the "overrides only" style: extend the default,
 * remove a product with null, and change just the numbers that differ.
 */
(function (root) {
  'use strict';
  const NS = (root.InsurerSim = root.InsurerSim || {});
  NS.profiles = NS.profiles || {};

  NS.profiles['motor-specialist'] = {
    extends: 'default',
    label: 'Brightway Motor (demo: motor-only specialist)',
    description: 'A smaller motor-only insurer that leans heavily on comparison sites. Only light weather damage to parked cars, so reinsurance matters less.',
    company: { name: 'Brightway Motor Insurance plc' },

    equity0: 230, shares0: 200, subDebt: 40, otherLiab0: 18,
    expansion: null, // no new line to launch
    products: {
      home: null, // remove the home book entirely
      sme: null, // and the commercial property line it could expand into
      motor: { policies0: 450000, price0: 545, elNB: 7.0, mktBase: 1.1, ohPerPolicy: 42 },
    },
    // This insurer can choose to buy no catastrophe cover at all.
    reins: { limOptions: [0, 100, 150], limFactor: { 0: 0 }, ret0: 40, lim0: 0, qs0: 0.1 },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
