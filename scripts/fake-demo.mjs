// Money HQ with made-up data, to try things safely: starts the fake database (tests/e2e/fake-supabase.mjs) and
// the app pointed at it, never at your real Supabase project, then fills the fake with a few months of synthetic
// activity. Sign in with the test user shown below. Nothing you do here touches your real data, and everything
// is forgotten when you stop it (Ctrl+C).
// Run: npm run demo:fake   then open http://127.0.0.1:5176
import { spawn } from 'node:child_process';
import { TEST_USER, IDS } from '../tests/e2e/seed.mjs';

const FAKE = 'http://127.0.0.1:54329';
const APP_PORT = 5176;
const run = (cmd, args, env = {}) => spawn(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, ...env } });

const fake = run('node', ['tests/e2e/fake-supabase.mjs', '54329']);
const app = run('npx', ['vite', '--port', String(APP_PORT), '--strictPort', '--host', '127.0.0.1'], { VITE_SUPABASE_URL: FAKE, VITE_SUPABASE_PUBLISHABLE_KEY: 'fake-publishable-key-local-tests-only' });
const stop = () => { fake.kill(); app.kill(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

// Three months of made-up everyday life (fictional names: shops are grouped by their first word): salary, shopping, fuel, a card, a move to savings and an IOU.
const day = (n) => { const d = new Date(); d.setUTCDate(d.getUTCDate() - n); return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(d); };
const id = (n) => `64000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function demo() {
  const tx = [];
  let n = 0;
  const add = (account_id, ago, amount_pence, raw_description, more = {}) => { const i = id(++n); tx.push({ id: i, account_id, date: day(ago), amount_pence, raw_description, kind: 'spend', status: 'reviewed', source: 'manual', fingerprint: `manual|${i}`, ...more }); return i; };
  for (let ago = 1; ago < 90; ago++) {
    if (ago % 30 === 10) add(IDS.bank, ago, 210000, 'Northwind Ltd salary', { kind: 'income' });
    if (ago % 3 === 0) add(IDS.spend, ago, -(1200 + ((ago * 137) % 4000)), 'Greenleaf Supermarket', { category_id: IDS.catGroceries });
    if (ago % 7 === 0) add(IDS.card, ago, -(3500 + ((ago * 53) % 2500)), 'Roadstar Fuel', { category_id: IDS.catFuel });
    if (ago % 5 === 0) add(IDS.card, ago, -(450 + ((ago * 31) % 900)), 'Bean There Coffee', { category_id: IDS.catEating });
    if (ago % 30 === 2) add(IDS.bank, ago, -1599, 'Streamly subscription', { category_id: IDS.catBills });
  }
  const buy = add(IDS.bank, 6, -9000, 'Arena concert tickets', { category_id: IDS.catEating });
  const o = id(++n); const i = id(++n);
  tx.push({ id: o, account_id: IDS.bank, date: day(4), amount_pence: -50000, raw_description: 'To ISA', kind: 'transfer', status: 'reviewed', source: 'manual', fingerprint: `manual|${o}`, transfer_pair_id: i });
  tx.push({ id: i, account_id: IDS.isa, date: day(4), amount_pence: 50000, raw_description: 'To ISA', kind: 'transfer', status: 'reviewed', source: 'manual', fingerprint: `manual|${i}`, transfer_pair_id: o });
  add(IDS.bank, 2, -2350, 'ZQX MERCHANT 42', { status: 'needs_review', source: 'import:ulster', fingerprint: 'demo|pending|1' });
  return { transactions: tx, people: [{ id: '74000000-0000-4000-8000-000000000001', name: 'Sam (made up)' }], splits: [{ transaction_id: buy, person_id: '74000000-0000-4000-8000-000000000001', amount_pence: 4500 }] };
}

for (let tries = 0; tries < 50; tries++) {
  try {
    const ok = await fetch(`${FAKE}/__test/whoami`);
    if (ok.ok) break;
  } catch { /* not up yet */ }
  await new Promise((r) => setTimeout(r, 200));
}
await fetch(`${FAKE}/__test/seed`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(demo()) });
console.log(`\nMoney HQ with made-up data: http://127.0.0.1:${APP_PORT}\nSign in as ${TEST_USER.email} / ${TEST_USER.password} (a fake, local-only test user).\nNothing here touches your real data. Ctrl+C to stop.\n`);
