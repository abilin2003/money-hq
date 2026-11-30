// The financial scenario simulator (quality audit). Made-up data only.
//
// A scenario is a seeded, reproducible sequence of everyday money events (purchases, refunds, salary, moves,
// card repayments, IOUs, edits, deletions, typed-in balances...). Each event is recorded twice:
//   1. as the rows Money HQ itself saves (same shapes as src/lib/data.js writes), which the app's real code
//      then adds up (balances, net worth, spending, IOUs), and
//   2. in a deliberately simple reference ledger kept here, which never calls the app's code.
// The tests compare the two. A mismatch is a bug in one of them, and the seed reproduces it exactly.
//
// Scale: MHQ_SCENARIOS (scenarios per group, default 50), MHQ_SEED (base seed), MHQ_ONLY (run one, e.g. "C-17").
import { addDays } from '../../../src/lib/dates.js';

export const PER_GROUP = Math.max(1, Number(process.env.MHQ_SCENARIOS || 50));
export const BASE_SEED = Number(process.env.MHQ_SEED || 20261130);
const ONLY = process.env.MHQ_ONLY || '';

// The scenario ids to run for a group: "A-0" .. "A-49" (or just MHQ_ONLY).
export function scenarioIds(group, count = PER_GROUP) {
  const ids = Array.from({ length: count }, (_, i) => `${group}-${i}`);
  return ONLY ? ids.filter((id) => id === ONLY) : ids;
}

// ---------------------------------------------------------------- deterministic randomness (mulberry32)
const hash = (s) => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
export function rng(id) {
  let a = (hash(id) ^ BASE_SEED) >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
  return {
    next, int,
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    chance: (p) => next() < p,
    // Realistic amounts: mostly small, sometimes large, always whole pence. Includes odd pennies and round pounds.
    pence: (lo = 1, hi = 20000) => { const r = next(); const v = r < 0.6 ? int(lo, Math.min(hi, 2500)) : r < 0.9 ? int(lo, Math.min(hi, 15000)) : int(lo, hi); return next() < 0.15 ? Math.max(lo, Math.round(v / 100) * 100) : v; },
    date: (from, days) => addDays(from, int(0, days)),
  };
}

// ---------------------------------------------------------------- the synthetic world
export const ACCOUNTS = [
  { id: 'bank', name: 'Test Bank', type: 'current', institution: 'Test Bank', is_active: true },
  { id: 'spend', name: 'Test Spending', type: 'current', institution: 'Test Pay', is_active: true },
  { id: 'sav', name: 'Test Savings', type: 'savings', institution: 'Test Savings Co', is_active: true },
  { id: 'isa', name: 'Test ISA', type: 'isa', institution: 'Test Invest', is_active: true },
  { id: 'card', name: 'Test Card', type: 'credit_card', institution: 'Test Card', is_active: true },
  { id: 'pen', name: 'Test Pension', type: 'pension', institution: null, is_active: true },
];
export const BUCKETS = [
  { id: 'b-ess', name: 'Essentials' }, { id: 'b-gro', name: 'Groceries' }, { id: 'b-fun', name: 'Fun' }, { id: 'b-fuel', name: 'Fuel' },
];
export const CATEGORIES = [
  { id: 'c-bills', name: 'Bills', bucket_id: 'b-ess', is_active: true },
  { id: 'c-subs', name: 'Subscriptions', bucket_id: 'b-ess', is_active: true },
  { id: 'c-gro', name: 'Groceries', bucket_id: 'b-gro', is_active: true },
  { id: 'c-coffee', name: 'Coffee', bucket_id: 'b-fun', is_active: true },
  { id: 'c-eat', name: 'Eating out', bucket_id: 'b-fun', is_active: true },
  { id: 'c-shop', name: 'Shopping', bucket_id: 'b-fun', is_active: true },
  { id: 'c-fuel', name: 'Fuel', bucket_id: 'b-fuel', is_active: true },
];
export const SHOPS = { 'c-bills': ['Test Energy', 'Test Water'], 'c-subs': ['Test Stream', 'Test Music'], 'c-gro': ['Test Mart', 'Test Grocer', 'Test Mart Express'], 'c-coffee': ['Test Coffee', 'Test Coffee Co'], 'c-eat': ['Test Diner', 'Test Pizza'], 'c-shop': ['Test Store', 'Test Shop & Co'], 'c-fuel': ['Test Fuel Station'] };
export const SPENDING = ['bank', 'spend', 'card'];
export const DEBIT = ['bank', 'spend'];
const bucketOfCat = Object.fromEntries(CATEGORIES.map((c) => [c.id, BUCKETS.find((b) => b.id === c.bucket_id).name]));
export const catName = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.name]));

// A world: Money HQ's rows (txs, splits, snapshots) plus the reference ledger (events).
export function world({ start = '2026-01-01', accounts = ACCOUNTS } = {}) {
  const w = { start, accounts, txs: [], splits: [], snapshots: [], people: [], events: [], n: 0 };
  const id = (p) => `${p}-${++w.n}`;
  const acc = (aid) => w.accounts.find((a) => a.id === aid);
  const row = (t) => ({ status: 'reviewed', archived: false, source: 'manual', note: null, tag: null, cycle_date: null, category_id: null, transfer_pair_id: null, from_savings: false, fund_id: null, bank: null, ...t, fingerprint: t.fingerprint || `manual|${t.id}` });
  // Event effects on the reference ledger: { acc: pence } asset change (a card's "asset" is minus what's owed).
  const ev = (e) => { w.events.push(e); return e; };

  // Opening balances, typed in on the day before the scenario starts (cards: what you owe, positive).
  w.open = (aid, pence) => {
    w.snapshots.push({ id: id('snap'), account_id: aid, date: addDays(start, -1), balance_pence: acc(aid).type === 'credit_card' ? pence : pence });
    ev({ type: 'open', acc: aid, date: addDays(start, -1), asset: acc(aid).type === 'credit_card' ? -pence : pence });
  };
  w.spend = (aid, date, pence, cat, more = {}) => {
    const t = row({ id: id('tx'), account_id: aid, date, amount_pence: -pence, kind: 'spend', category_id: cat, raw_description: more.desc || SHOPS[cat]?.[0] || 'Test Shop', ...more.row });
    w.txs.push(t);
    ev({ type: 'spend', txId: t.id, acc: aid, date, cycleDate: t.cycle_date, asset: -pence, cost: pence, bucket: bucketOfCat[cat], fromSavings: Boolean(t.from_savings), pending: t.status === 'needs_review' });
    return t;
  };
  w.refund = (aid, date, pence, cat) => {
    const t = row({ id: id('tx'), account_id: aid, date, amount_pence: pence, kind: 'refund', category_id: cat, raw_description: `${SHOPS[cat]?.[0] || 'Test Shop'} refund` });
    w.txs.push(t);
    ev({ type: 'refund', txId: t.id, acc: aid, date, asset: pence, cost: -pence, bucket: bucketOfCat[cat] });
    return t;
  };
  w.income = (aid, date, pence, desc = 'Test Employer salary') => {
    const t = row({ id: id('tx'), account_id: aid, date, amount_pence: pence, kind: 'income', raw_description: desc });
    w.txs.push(t);
    ev({ type: 'income', txId: t.id, acc: aid, date, asset: pence, income: pence });
    return t;
  };
  // A move between your accounts: both halves, linked (exactly as addTransfer saves it).
  w.transfer = (from, to, date, pence, desc = 'Move') => {
    const o = row({ id: id('tx'), account_id: from, date, amount_pence: -pence, kind: 'transfer', raw_description: desc });
    const i = row({ id: id('tx'), account_id: to, date, amount_pence: pence, kind: 'transfer', raw_description: desc });
    o.transfer_pair_id = i.id; i.transfer_pair_id = o.id;
    w.txs.push(o, i);
    ev({ type: 'transfer', txIds: [o.id, i.id], from, to, date, pence });
    return [o, i];
  };
  // Only one side of a move recorded (e.g. only one statement imported so far).
  w.halfTransfer = (aid, date, signedPence, desc) => {
    const t = row({ id: id('tx'), account_id: aid, date, amount_pence: signedPence, kind: 'transfer', raw_description: desc, source: 'import:list' });
    w.txs.push(t);
    ev({ type: 'half', txId: t.id, acc: aid, date, asset: signedPence });
    return t;
  };
  w.saved = (aid, date, pence) => { // money set aside for savings, recorded on the current account only
    const t = row({ id: id('tx'), account_id: aid, date, amount_pence: -pence, kind: 'saved', raw_description: 'To savings' });
    w.txs.push(t);
    ev({ type: 'saved', txId: t.id, acc: aid, date, asset: -pence, saved: pence });
    return t;
  };
  // A purchase with IOUs, as add_purchase_with_ious saves it (one purchase for the whole amount, one IOU each).
  w.person = (name) => { let p = w.people.find((x) => x.name === name); if (!p) { p = { id: id('person'), name }; w.people.push(p); } return p; };
  w.iouPurchase = (aid, date, total, cat, ious) => {
    const t = w.spend(aid, date, total, cat);
    const mine = total - ious.reduce((a, x) => a + x.amount_pence, 0);
    const e = w.events.find((x) => x.txId === t.id);
    e.cost = mine;
    for (const x of ious) {
      const s = { id: id('split'), transaction_id: t.id, person_id: w.person(x.name).id, amount_pence: x.amount_pence, settled_by_transaction_id: null, due_date: null, note: null };
      w.splits.push(s);
      ev({ type: 'lent', txId: t.id, person: x.name, date, owed: x.amount_pence });
    }
    return t;
  };
  // Typed-in balance that matches the reference on that date (the bank and Money HQ agree).
  w.truthOn = (aid, date) => w.events.filter((e) => e.date <= date).reduce((a, e) => a + effectOn(e, aid), 0);
  w.verify = (aid, date) => {
    const v = w.truthOn(aid, date);
    const s = { id: id('snap'), account_id: aid, date, balance_pence: acc(aid).type === 'credit_card' ? -v : v };
    w.snapshots = [...w.snapshots.filter((x) => !(x.account_id === aid && x.date === date)), s];
    return s;
  };
  // Removing a transaction (both halves of a move), and the reference forgets it.
  w.remove = (txId) => {
    const t = w.txs.find((x) => x.id === txId);
    const ids = new Set([txId, t?.transfer_pair_id].filter(Boolean));
    w.txs = w.txs.filter((x) => !ids.has(x.id));
    w.events = w.events.filter((e) => !(ids.has(e.txId) || (e.txIds || []).some((x) => ids.has(x))));
  };
  // Editing a purchase or refund: amount, date and/or category. The reference event follows.
  w.edit = (txId, { pence, date, cat }) => {
    const t = w.txs.find((x) => x.id === txId);
    const e = w.events.find((x) => x.txId === txId && ['spend', 'refund', 'income'].includes(x.type));
    if (!t || !e) return;
    if (pence !== undefined) { const sign = Math.sign(t.amount_pence); t.amount_pence = sign * pence; e.asset = sign * pence; if (e.type === 'spend') e.cost = pence; else if (e.type === 'refund') e.cost = -pence; else e.income = pence; }
    if (date !== undefined) { t.date = date; e.date = date; }
    if (cat !== undefined && e.type !== 'income') { t.category_id = cat; e.bucket = bucketOfCat[cat]; }
  };
  return w;
}

// ---------------------------------------------------------------- the reference ledger (never uses app code)
export function effectOn(e, aid) {
  if (e.pending) return 0;
  if (e.type === 'transfer') return (e.from === aid ? -e.pence : 0) + (e.to === aid ? e.pence : 0);
  return e.acc === aid ? e.asset || 0 : 0;
}
export const truthOf = (w, aid) => w.events.reduce((a, e) => a + effectOn(e, aid), 0);
// What friends still owe you, per person: what you lent minus what they paid back.
export function owedRef(w) {
  const out = {};
  for (const e of w.events) {
    if (e.type === 'lent') out[e.person] = (out[e.person] || 0) + e.owed;
    if (e.type === 'repaid') out[e.person] = (out[e.person] || 0) - e.pence;
  }
  return out;
}
// Spending in a date range, by bucket, using the date a line counts towards (its cycle date if set).
export function spendRef(w, from = '0000-01-01', to = '9999-12-31') {
  const out = { byBucket: {}, netSpent: 0, fromSavings: 0, income: 0, saved: 0 };
  for (const e of w.events) {
    if (e.pending) continue;
    const d = e.cycleDate || e.date;
    if (d < from || d > to) continue;
    if (e.type === 'income') out.income += e.income;
    if (e.type === 'saved') out.saved += e.saved;
    if (e.cost === undefined) continue;
    if (e.fromSavings) { out.fromSavings += e.cost; continue; }
    out.netSpent += e.cost;
    if (e.bucket) out.byBucket[e.bucket] = (out.byBucket[e.bucket] || 0) + e.cost;
  }
  for (const k of Object.keys(out.byBucket)) if (out.byBucket[k] === 0) delete out.byBucket[k];
  return out;
}
// Enriched rows, the way loadEverything gives them to every page (names joined in).
export function enriched(w) {
  return w.txs.map((t) => {
    const a = w.accounts.find((x) => x.id === t.account_id);
    const c = CATEGORIES.find((x) => x.id === t.category_id);
    const b = c ? BUCKETS.find((x) => x.id === c.bucket_id) : null;
    return { ...t, accountType: a?.type || null, accountName: a?.name || 'Unknown account', account: a?.name, category: c?.name || null, bucket: b?.name || null };
  });
}
export const nonZero = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== 0));
