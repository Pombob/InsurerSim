/* Runs the assertion suite once for every profile in js/profiles/.  Usage: node tests/run-all.js */
'use strict';
const { spawnSync } = require('child_process');
const path = require('path');
const { profileFiles } = require('./load.js');
let failed = [];
profileFiles.forEach((p) => {
  const r = spawnSync(process.execPath, [path.join(__dirname, 'run-tests.js'), '--check', '--profile=' + p], { encoding: 'utf8' });
  const lines = (r.stdout + r.stderr).split('\n').filter(Boolean);
  const bad = lines.filter((l) => l.startsWith('FAIL'));
  console.log((r.status === 0 ? 'PASS' : 'FAIL') + '  ' + p + '  (' + lines.filter((l) => l.startsWith('ok')).length + ' checks passed)');
  bad.forEach((l) => console.log('      ' + l));
  if (r.status !== 0) failed.push(p);
});
console.log(failed.length ? '\nFailed profiles: ' + failed.join(', ') : '\nAll profiles pass.');
process.exit(failed.length ? 1 : 0);
