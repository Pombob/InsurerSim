/* Shared loader for the Node tests: loads the engine files (and every profile in js/profiles/) into globalThis.InsurerSim.
 * Choose the profile with --profile=name or the PROFILE environment variable. */
'use strict';
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', 'js');
const arg = process.argv.find((a) => a.startsWith('--profile='));
const profile = arg ? arg.split('=')[1] : (process.env.PROFILE || 'default');
globalThis.InsurerSimProfile = profile;

require(path.join(root, 'rng.js'));
const profiles = fs.readdirSync(path.join(root, 'profiles')).filter((f) => f.endsWith('.js')).sort((a, b) => (a === 'default.js' ? -1 : b === 'default.js' ? 1 : a.localeCompare(b)));
profiles.forEach((f) => require(path.join(root, 'profiles', f)));
['config', 'market', 'underwriting', 'scenario', 'reinsurance', 'claims', 'investments', 'regulation', 'finance', 'capital', 'rating', 'engine']
  .forEach((f) => require(path.join(root, f + '.js')));

module.exports = { NS: globalThis.InsurerSim, E: globalThis.InsurerSim.Engine, C: globalThis.InsurerSim.Config, profile, profileFiles: profiles.map((f) => f.replace(/\.js$/, '')) };
