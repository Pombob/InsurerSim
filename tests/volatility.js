/* Run with:  node tests/volatility.js [--profile=name] [--seeds=200] [--years=10]
 * Compares how much underwriting profit and investment income swing from year to year (standard deviation of annual £m, pooled across seeds).
 * Calibration target (v0.4): underwriting is about 1.25x as volatile as investment income on default settings. */
const { E, C } = require('./load.js');
const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith('--' + n + '=')); return a ? Number(a.split('=')[1]) : d; };
const seeds = arg('seeds', 200), years = arg('years', 10);
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) * (x - m)))); };
const uwY = [], invY = [], pretaxY = [];
for (let seed = 1; seed <= seeds; seed++) {
  const s = E.newGame(seed, 0);
  for (let i = 0; i < years * 12 && !s.over; i++) E.step(s);
  if (s.over) continue; // only complete games, so a failed game cannot distort the spread
  for (let y = 0; y < years; y++) {
    const h = s.history.slice(y * 12, y * 12 + 12), sum = (f) => h.reduce((a, x) => a + f(x), 0);
    uwY.push(sum((x) => x.uw)); invY.push(sum((x) => x.invIncome)); pretaxY.push(sum((x) => x.pretax));
  }
}
console.log('profile ' + C.profileName + ': ' + uwY.length / years + ' complete games of ' + seeds);
console.log('annual underwriting result   mean £' + mean(uwY).toFixed(1) + 'm  sd £' + sd(uwY).toFixed(1) + 'm');
console.log('annual investment income     mean £' + mean(invY).toFixed(1) + 'm  sd £' + sd(invY).toFixed(1) + 'm');
console.log('underwriting sd / investment sd = ' + (sd(uwY) / sd(invY)).toFixed(2) + '   (target about 1.25)');
