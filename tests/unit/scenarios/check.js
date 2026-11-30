// The checks every ledger scenario runs: Money HQ's real calculations against the reference ledger in sim.js.
import { expect } from 'vitest';
import { allBalances, trackedNetWorth, liveGroups } from '../../../src/lib/balances.js';
import { summarise } from '../../../src/lib/summary.js';
import { splitTotals, peopleBalances } from '../../../src/lib/analytics.js';
import { spendLines, total, fromPay } from '../../../src/lib/explore.js';
import { effectOn, owedRef, spendRef, enriched, nonZero } from './sim.js';

// The reference balance: the latest typed-in balance, plus every recorded event after its date (the spec's rule:
// a typed-in balance already includes everything up to and including its day).
export function refBalance(w, aid) {
  const acc = w.accounts.find((a) => a.id === aid);
  const snaps = w.snapshots.filter((s) => s.account_id === aid).sort((a, b) => a.date.localeCompare(b.date));
  const last = snaps[snaps.length - 1];
  if (!last) return null;
  const base = acc.type === 'credit_card' ? -last.balance_pence : last.balance_pence;
  return base + w.events.filter((e) => e.date > last.date).reduce((a, e) => a + effectOn(e, aid), 0);
}

// Everything that must agree, at `today`. Returns the figures for further checks.
export function checkWorld(w, today, { label = '' } = {}) {
  const txs = enriched(w);
  const rows = allBalances(w.accounts, w.snapshots, txs, today);
  const app = Object.fromEntries(rows.map((r) => [r.account.id, r.value]));
  const ref = Object.fromEntries(w.accounts.map((a) => [a.id, refBalance(w, a.id)]));
  const diff = Object.fromEntries(Object.keys(ref).filter((k) => app[k] !== ref[k]).map((k) => [k, `app ${app[k]} vs reference ${ref[k]}`]));
  if (Object.keys(diff).length && process.env.MHQ_TRACE) console.log(JSON.stringify({ snapshots: w.snapshots.filter((x) => diff[x.account_id]), txs: w.txs.filter((t) => diff[t.account_id] || /CARD/.test(t.raw_description)).map((t) => [t.date, t.account_id, t.kind, t.amount_pence, t.transfer_pair_id ? 'paired' : '', t.raw_description]) }, null, 0));
  expect(diff, `${label} balances that disagree (asset value; a card is minus what you owe)`).toEqual({});

  // IOUs: what's still open, per person and in total.
  const open = w.splits.filter((s) => !s.settled_by_transaction_id);
  const owed = nonZero(owedRef(w));
  const byPerson = {};
  for (const s of open) { const n = w.people.find((p) => p.id === s.person_id).name; byPerson[n] = (byPerson[n] || 0) + s.amount_pence; }
  expect(nonZero(byPerson), `${label} open IOUs per person`).toEqual(owed);
  const txById = Object.fromEntries(txs.map((t) => [t.id, t]));
  const pb = peopleBalances(w.splits, w.people, txById);
  expect(nonZero(Object.fromEntries(pb.map((p) => [p.name, p.owed]))), `${label} IOUs page`).toEqual(owed);
  const owedTotal = Object.values(owed).reduce((a, v) => a + v, 0);

  // Net worth: every balance plus money owed to you.
  const nw = trackedNetWorth(rows, owedTotal);
  const refNw = Object.values(ref).reduce((a, v) => a + (v || 0), 0) + owedTotal;
  expect(nw.total, `${label} net worth`).toBe(refNw);
  const g = liveGroups(rows);
  expect(g.assets - g.liabilities + owedTotal, `${label} Wealth groups add up to net worth`).toBe(refNw);

  // Spending: all time, by bucket, and the explorer's lines add back up to the same figures.
  const splits = splitTotals(w.splits);
  const settled = new Set(w.splits.map((s) => s.settled_by_transaction_id).filter(Boolean));
  const s = summarise(txs, splits, settled);
  const r = spendRef(w);
  expect(nonZero(s.byBucket), `${label} spending by bucket`).toEqual(r.byBucket);
  expect(s.netSpent, `${label} spent from pay`).toBe(r.netSpent);
  expect(s.fromSavings, `${label} spent from savings`).toBe(r.fromSavings);
  expect(s.income, `${label} income (moves, refunds and paybacks are never income)`).toBe(r.income);
  const lines = spendLines(txs, splits, settled);
  expect(total(fromPay(lines)), `${label} explorer lines add up to spent from pay`).toBe(s.netSpent);
  return { txs, rows, app, ref, nw, s, owedTotal };
}

// Net worth only changes through income, spending (your share) and money that left without a second side.
export function checkConservation(w, before, after, label = '') {
  const r = spendRef(w);
  const halves = w.events.filter((e) => ['half', 'growth', 'correction'].includes(e.type) && !e.pending).reduce((a, e) => a + e.asset, 0);
  expect(after - before, `${label} net worth change = income - spending - saved + other`).toBe(r.income - r.netSpent - r.fromSavings - r.saved + halves);
}
