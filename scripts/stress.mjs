// The deep financial stress test: the seeded scenarios in tests/unit/scenarios, many more of them.
//   npm run test:stress                      400 scenarios per group, a new seed each day
//   npm run test:stress -- --per 2000        more of them
//   npm run test:stress -- --seed 777        a particular seed (to repeat a run exactly)
//   npm run test:stress -- --seed 777 --only C-73   replay one scenario
// Writes a machine-readable report to test-results/stress.json and prints a short summary: the number run,
// passed and failed, and for each failure the command that replays it. Made-up data only; nothing is
// connected to any database.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const per = arg('per', '400');
const seed = arg('seed', new Date().toISOString().slice(0, 10).replace(/-/g, ''));
const only = arg('only', '');
fs.mkdirSync('test-results', { recursive: true });
const out = 'test-results/stress.json';

console.log(`Stress test: ${per} scenarios per group, seed ${seed}${only ? `, only ${only}` : ''}…`);
const started = Date.now();
spawnSync('npx', ['vitest', 'run', 'tests/unit/scenarios', '--reporter=json', `--outputFile=${out}`], {
  stdio: ['ignore', 'ignore', 'inherit'], shell: process.platform === 'win32',
  env: { ...process.env, MHQ_SCENARIOS: per, MHQ_SEED: seed, MHQ_ONLY: only },
});
if (!fs.existsSync(out)) { console.error('No report was written: see the errors above.'); process.exit(2); }
const report = JSON.parse(fs.readFileSync(out, 'utf8'));
const failed = report.testResults.flatMap((f) => f.assertionResults.filter((a) => a.status === 'failed').map((a) => ({ id: a.title, why: (a.failureMessages[0] || '').split('\n')[0].slice(0, 240) })));
const byGroup = {};
for (const f of report.testResults) for (const a of f.assertionResults) { const g = a.ancestorTitles[0]?.split(':')[0] || 'other'; byGroup[g] = (byGroup[g] || 0) + 1; }
const summary = { seed, perGroup: Number(per), ran: report.numTotalTests - report.numPendingTests, passed: report.numPassedTests, failed: report.numFailedTests, seconds: Math.round((Date.now() - started) / 1000), byGroup, failures: failed };
fs.writeFileSync('test-results/stress-summary.json', JSON.stringify(summary, null, 2));
console.log(`Ran ${summary.ran} scenarios in ${summary.seconds}s: ${summary.passed} passed, ${summary.failed} failed.`);
for (const f of failed.slice(0, 20)) console.log(`  ✗ ${f.id}: ${f.why}\n    replay: npm run test:stress -- --seed ${seed} --per ${per} --only ${f.id}`);
process.exit(summary.failed ? 1 : 0);
