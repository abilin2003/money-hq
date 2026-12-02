// Read-only reconciliation of one account (Stage A1): why its balance is what it is. You sign in here, in your
// own terminal (the password is hidden and not saved); it only READS your data (no inserts, updates or deletes),
// signs out at the end, and prints dates, counts and totals only: no shop names, notes or account numbers.
// It uses the same code as Overview, Wealth and the account page (src/lib/balances.js) and also works the figure
// out separately, so the two can be compared.
// Usage: npm run reconcile -- "Ulster"            (part of the account's name; default "Ulster")
import fs from 'node:fs';
import { ask, PromptError } from './lib/prompt.mjs';
import { createClient } from '@supabase/supabase-js';
import { accountBalance } from '../src/lib/balances.js';
import { afterSnapshot } from '../src/lib/position.js';

const env = Object.fromEntries((fs.existsSync('.env.local') ? fs.readFileSync('.env.local', 'utf8') : '').split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')]));
const url = process.env.RECONCILE_URL || env.VITE_SUPABASE_URL;
const key = process.env.RECONCILE_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key || /secret|service_role/i.test(key)) { console.error('Needs .env.local with the app’s address and publishable key.'); process.exit(2); }
const nameLike = (process.argv[2] || 'Ulster').toLowerCase();
const since = process.argv[3] || '2026-12-01';
const gbp = (p) => `${p < 0 ? '−' : ''}£${(Math.abs(p) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const londonToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
const londonTime = (iso) => (iso ? new Date(iso).toLocaleString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'not recorded');

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
let email; let password;
try {
  email = process.env.RECONCILE_EMAIL || await ask('Money HQ email: ');
  password = process.env.RECONCILE_PASSWORD || await ask('Money HQ password (hidden, not saved): ', { hidden: true });
} catch (err) {
  console.error(err instanceof PromptError ? err.message : `Couldn’t read your answer: ${err.message}`);
  process.exit(err?.message === 'Cancelled.' ? 130 : 2);
}
if (!email || !password) { console.error('An email and a password are both needed. Nothing was read.'); process.exit(2); }
const { error: signInError } = await db.auth.signInWithPassword({ email, password });
if (signInError) { console.error(`Couldn’t sign in: ${signInError.message}`); process.exit(1); }
try {
  const accounts = (await db.from('accounts').select('id, name, type, institution, is_active')).data || [];
  const acc = accounts.filter((a) => a.name.toLowerCase().includes(nameLike));
  if (acc.length !== 1) { console.error(`Found ${acc.length} accounts matching “${nameLike}”. Be more specific.`); process.exit(1); }
  const a = acc[0];
  const snaps = (await db.from('balance_snapshots').select('account_id, date, balance_pence, updated_at').eq('account_id', a.id)).data || [];
  const cols = 'id, date, amount_pence, kind, status, archived, account_id, transfer_pair_id, after_balance_at, created_at, source';
  const txs = [];
  for (let from = 0; ; from += 1000) { const page = (await db.from('transactions').select(cols).eq('account_id', a.id).order('id').range(from, from + 999)).data || []; txs.push(...page); if (page.length < 1000) break; }
  const last = [...snaps].sort((x, y) => x.date.localeCompare(y.date)).pop();
  console.log(`\nAccount: ${a.name} (${a.type}). Today: ${londonToday}.`);
  if (!last) { console.log('No typed-in balance: Money HQ shows this account as "not entered".'); process.exit(0); }
  console.log(`Latest verified balance: ${gbp(last.balance_pence)} dated ${last.date}, saved ${londonTime(last.updated_at)}.`);

  // Each line's reason, worked out here step by step (not with the app's code).
  const reason = (t) => t.archived ? 'not counted: archived (old app history)'
    : t.status === 'needs_review' ? 'not counted: waiting in the review inbox'
      : t.date > last.date ? 'counted: dated after the verified balance'
        : t.date === last.date && t.after_balance_at && Date.parse(t.after_balance_at) >= Date.parse(last.updated_at) ? 'counted: same day, answered “after I checked”'
          : t.date === last.date ? 'not counted: same day as the verified balance (taken as already in it)'
            : 'not counted: dated before the verified balance (already in it)';
  const show = (list, title) => {
    console.log(`\n${title}: ${list.length} line(s), total ${gbp(list.reduce((s, t) => s + t.amount_pence, 0))}`);
    if (!list.length) return;
    const dates = list.map((t) => t.date).sort();
    console.log(`  dated ${dates[0]} to ${dates[dates.length - 1]}; kinds: ${[...new Set(list.map((t) => t.kind))].join(', ')}; linked moves: ${list.filter((t) => t.transfer_pair_id).length}`);
    const groups = {};
    for (const t of list) { const r = reason(t); (groups[r] ||= []).push(t); }
    for (const [r, g] of Object.entries(groups).sort()) console.log(`  ${r}: ${g.length}, ${gbp(g.reduce((s, t) => s + t.amount_pence, 0))}`);
    const byDay = {};
    for (const t of list) { const k = `${t.date} ${reason(t).startsWith('counted') ? 'counted' : 'not counted'}`; byDay[k] = (byDay[k] || 0) + 1; }
    console.log(`  per day: ${Object.entries(byDay).sort().map(([k, n]) => `${k} ×${n}`).join('; ')}`);
  };
  show(txs.filter((t) => t.created_at >= since), `Entered since ${since}`);

  const counted = txs.filter((t) => reason(t).startsWith('counted'));
  const sign = ['credit_card', 'loan'].includes(a.type) ? -1 : 1;
  const expected = last.balance_pence + sign * counted.reduce((s, t) => s + t.amount_pence, 0);
  const appRow = accountBalance(a, snaps, txs, londonToday);
  const appAfter = txs.filter((t) => !t.archived && t.status !== 'needs_review' && afterSnapshot(t, last));
  console.log(`\nAll lines counted on top of the verified balance: ${counted.length}, ${gbp(counted.reduce((s, t) => s + t.amount_pence, 0))}`);
  console.log(`Expected balance (worked out separately): ${gbp(expected)}`);
  console.log(`Money HQ's balance (same code as Overview, Wealth and the account page): ${gbp(appRow.pence)} (${appRow.status}); lines it counts: ${appAfter.length}`);
  console.log(expected === appRow.pence ? 'MATCH: Money HQ shows exactly the expected figure.' : `DIFFERENCE: ${gbp(appRow.pence - expected)}. Please share this summary.`);
} finally {
  await db.auth.signOut();
}
