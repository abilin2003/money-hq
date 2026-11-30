// Planned vs actual vs verified. Pure functions in whole pence.
//   verified:  a balance you typed in, recent, with nothing imported after it
//   estimated: a balance you typed in, moved on by the transactions imported since
//   unknown:   no balance typed in yet (Money HQ never guesses one)
import { dayDiff } from './dates.js';
import { normKey } from './text.js';

const FRESH_DAYS = 3;

// Does a line count on top of a typed-in balance? Lines dated after the balance's day always do. Lines dated ON
// that day are taken to be in it (the bank's figure already showed them), unless you said, when you saved the
// line, that it happened after you checked: then it carries the moment of that check (after_balance_at = the
// balance's updated_at). Typing the balance again later replaces that moment, so the newer balance includes it.
// Nothing is guessed from when a line was typed in (a purchase recorded late would otherwise count twice), and
// lines without the answer (older data, imports) keep the original meaning.
const when = (x) => (x ? Date.parse(x) : NaN);
export const afterSnapshot = (t, snap) => t.date > snap.date || (t.date === snap.date && when(t.after_balance_at) >= when(snap.updated_at));
const lastSnapshot = (accountId, snapshots) => snapshots.filter((s) => s.account_id === accountId).sort((a, b) => a.date.localeCompare(b.date)).pop() || null;

export function balanceNow(account, snapshots, txs, today) {
  const last = lastSnapshot(account.id, snapshots);
  if (!last) return { status: 'unknown', pence: null, verifiedPence: null, verifiedDate: null, since: 0, pending: { count: 0, pence: 0 } };
  // Only lines you've approved move the balance, each once. Lines waiting in the inbox are reported apart, so
  // you can see what they'd do without them being counted.
  const later = txs.filter((t) => t.account_id === account.id && afterSnapshot(t, last) && !t.archived);
  const after = later.filter((t) => t.status !== 'needs_review');
  const waiting = later.filter((t) => t.status === 'needs_review');
  const delta = after.reduce((a, t) => a + t.amount_pence, 0);
  const isCard = account.type === 'credit_card';
  const pence = isCard ? last.balance_pence - delta : last.balance_pence + delta; // a card balance is what you owe
  const status = !after.length && dayDiff(last.date, today) <= FRESH_DAYS ? 'verified' : 'estimated';
  return { status, pence, verifiedPence: last.balance_pence, verifiedDate: last.date, snapshot: last, since: after.length, pending: { count: waiting.length, pence: (isCard ? -1 : 1) * waiting.reduce((a, t) => a + t.amount_pence, 0) } };
}

// Cash in your current accounts (the money you actually spend from), minus bills still due and the reserve.
// Unknown until every current account has a balance: a partial total would look safer than it is.
export function cashPosition({ accounts, snapshots, txs, today, billsDue = 0, reserve = 0 }) {
  const spending = accounts.filter((a) => a.type === 'current' && a.is_active !== false);
  const rows = spending.map((a) => ({ account: a.name, ...balanceNow(a, snapshots, txs, today) }));
  const missing = rows.filter((r) => r.status === 'unknown').map((r) => r.account);
  if (!rows.length || missing.length) return { status: 'unknown', rows, missing, total: null, available: null };
  const total = rows.reduce((a, r) => a + r.pence, 0);
  const pending = rows.reduce((a, r) => ({ count: a.count + r.pending.count, pence: a.pence + r.pending.pence }), { count: 0, pence: 0 });
  return { status: rows.every((r) => r.status === 'verified') ? 'verified' : 'estimated', rows, missing, total, available: total - billsDue - reserve, oldest: rows.map((r) => r.verifiedDate).sort()[0], pending };
}

// What you owe on a credit card. With a typed-in balance: that, plus purchases since, minus refunds and repayments
// since (a card can end up in credit: then the figure is negative). Without one: purchases less refunds since the
// last repayment Money HQ can see (an estimate; type the balance to verify).
// Every line on the card itself counts (money out = more owed, money in = less owed). A repayment seen only on the
// bank side (money out that names the card, e.g. "CAPITAL ONE", not linked as a move) counts too, unless the card's
// own statement already shows that payment arriving (same amount within a week), so it's never taken off twice.
const SAME_PAYMENT_DAYS = 7;
export function cardOwed(card, snapshots, txs, today) {
  const key = normKey(card.institution || card.name);
  // Lines still waiting in the inbox don't count until you approve them.
  txs = txs.filter((t) => t.status !== 'needs_review' && !t.archived);
  const onCard = txs.filter((t) => t.account_id === card.id);
  const bankSide = txs.filter((t) => t.account_id !== card.id && t.amount_pence < 0 && t.kind === 'transfer' && !t.transfer_pair_id && key && ` ${normKey(t.raw_description)} `.includes(` ${key} `));
  // Pair each bank-side payment with an unpaired payment arriving on the card (one to one, nearest date first).
  const cardIn = onCard.filter((t) => t.amount_pence > 0 && t.kind !== 'refund' && !t.transfer_pair_id).map((t) => ({ t, used: false }));
  const bankOnly = bankSide.filter((b) => {
    const m = cardIn.filter((c) => !c.used && c.t.amount_pence === -b.amount_pence && Math.abs(dayDiff(b.date, c.t.date)) <= SAME_PAYMENT_DAYS)
      .sort((x, y) => Math.abs(dayDiff(b.date, x.t.date)) - Math.abs(dayDiff(b.date, y.t.date)))[0];
    if (m) { m.used = true; return false; }
    return true;
  });
  const isRepayment = (t) => (t.account_id === card.id && t.amount_pence > 0 && t.kind !== 'refund') || bankOnly.includes(t);
  const last = lastSnapshot(card.id, snapshots);
  if (last) {
    const cardAfter = onCard.filter((t) => afterSnapshot(t, last));
    const bankAfter = bankOnly.filter((t) => afterSnapshot(t, last));
    const pence = last.balance_pence - cardAfter.reduce((a, t) => a + t.amount_pence, 0) - bankAfter.reduce((a, t) => a + Math.abs(t.amount_pence), 0);
    const fresh = !cardAfter.length && !bankAfter.length && dayDiff(last.date, today) <= FRESH_DAYS;
    return { status: fresh ? 'verified' : 'estimated', pence, since: last.date };
  }
  const since = [...onCard, ...bankOnly].filter(isRepayment).map((t) => t.date).sort().pop() || null;
  const lines = onCard.filter((t) => (t.amount_pence < 0 || t.kind === 'refund') && (!since || t.date > since));
  const purchases = lines.filter((t) => t.amount_pence < 0);
  return { status: purchases.length ? 'estimated' : 'unknown', pence: Math.max(0, -lines.reduce((a, t) => a + t.amount_pence, 0)), since, count: purchases.length };
}

// ---------------------------------------------------------------- the card repayment on payday
// What you put on a credit card in one pay cycle (purchases less refunds and money friends paid onto the card), so the repayment line in the next
// payday's plan can be worked out instead of guessed. Card lines waiting for review count: you still owe them.
// complete: the card's imported lines reach the end of that cycle (if not, a statement is probably missing).
export function cardSpendIn(card, txs, from, to) {
  const onCard = txs.filter((t) => t.account_id === card.id);
  const lines = onCard.filter((t) => t.date >= from && t.date <= to && (t.kind === 'spend' || t.kind === 'refund' || (t.kind === 'repayment' && t.amount_pence > 0)));
  const lastImported = onCard.map((t) => t.date).sort().pop() || null;
  return { pence: Math.max(0, -lines.reduce((a, t) => a + t.amount_pence, 0)), count: lines.filter((t) => t.amount_pence < 0).length, from, to, lastImported, complete: Boolean(lastImported) && lastImported >= to };
}
// A payday line that repays the card: a transfer whose name mentions the card (e.g. "Capital One repayment").
export const isCardLine = (item, card) => Boolean(card) && item.kind === 'transfer' && [card.institution, card.name].filter(Boolean).some((n) => { const k = normKey(n); return k && ` ${normKey(item.name)} `.includes(` ${k} `); });
// Card lines follow the card's spending unless you typed your own amount (auto: false) or already confirmed the
// payment on Money day (then the amount you confirmed stays).
export function withCardAmounts(items, card, spend) {
  if (!card || !spend) return items;
  return items.map((it) => (isCardLine(it, card) && it.auto !== false && !it.verified ? { ...it, amount_pence: spend.pence, autoCard: true } : it));
}

// ---------------------------------------------------------------- a fund that is an account
// Some funds aren't a pot of their own: the Emergency fund is your Cash ISA. Such a fund shows the account's
// latest typed-in balance, so the same money is never typed in twice or allowed to disagree.
export function mirroredFund(fund, account, snapshots) {
  const last = lastSnapshot(account.id, snapshots);
  return { ...fund, balance_pence: last ? Math.abs(last.balance_pence) : null, balance_date: last?.date || null, mirrors: account };
}

// A sinking fund's money, kept in three parts: what you've verified (typed in), what your payday plans put in
// after that, and the expected total (verified + planned, not yet checked).
const matches = (fundName, itemName) => { const f = normKey(fundName); const i = normKey(itemName); return Boolean(f && i) && (i === f || i.includes(f) || f.includes(i)); };
export function fundStatus(fund, plans = {}, today) {
  const from = fund.balance_date || '0000-00-00';
  const starts = Object.keys(plans).sort();
  const thisPayday = starts.filter((s) => s <= today).pop();
  let planned = 0;
  let plannedThisPayday = 0;
  for (const start of starts) {
    if (start <= from) continue;
    const amount = (plans[start].items || []).filter((i) => i.kind === 'saved' && matches(fund.name, i.name)).reduce((a, i) => a + (i.amount_pence || 0), 0);
    planned += amount;
    if (start === thisPayday) plannedThisPayday = amount;
  }
  if (!fund.balance_date && thisPayday) plannedThisPayday = (plans[thisPayday].items || []).filter((i) => i.kind === 'saved' && matches(fund.name, i.name)).reduce((a, i) => a + (i.amount_pence || 0), 0);
  const verified = fund.balance_date ? { pence: fund.balance_pence || 0, date: fund.balance_date } : null;
  const status = !verified ? 'not verified' : dayDiff(verified.date, today) > 35 ? 'stale' : 'verified';
  return { status, verified, planned, plannedThisPayday, expected: (verified?.pence || 0) + planned };
}
