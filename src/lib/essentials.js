// Three everyday essentials, as pure rules (so they're tested): a credit account such as Very Pay, a one-off
// spending plan such as Christmas, and the workings behind the Overview's two headline tiles. They only read
// transactions: nothing here creates, changes or duplicates a record. Whole pence throughout.
import { cardOwed } from './position.js';

const counted = (t) => t.status !== 'needs_review' && !t.archived;

// ---------------------------------------------------------------- a credit account (e.g. Very Pay)
// info (settings.extra.credit[account.id]): { arrangement, due_date, due_pence, reserved_pence }
// The purchase is recorded once, on the credit account, as spending; a repayment is a move from your bank, so it
// lowers what's owed without being spending again. Reserved money is only a note of what you've set aside: it
// isn't a transaction and doesn't lower the debt. No due date or instalments are ever assumed.
export function creditSummary(account, snapshots, txs, today, info = {}) {
  const mine = txs.filter((t) => t.account_id === account.id && counted(t));
  const purchases = mine.filter((t) => t.amount_pence < 0).reduce((a, t) => a - t.amount_pence, 0);
  const refunds = mine.filter((t) => t.amount_pence > 0 && t.kind === 'refund').reduce((a, t) => a + t.amount_pence, 0);
  const paid = mine.filter((t) => t.amount_pence > 0 && t.kind !== 'refund').reduce((a, t) => a + t.amount_pence, 0);
  const started = snapshots.some((s) => s.account_id === account.id);
  const owed = started ? cardOwed(account, snapshots, txs, today).pence : null; // null: no starting balance yet
  const reserved = Math.max(0, info.reserved_pence || 0);
  return {
    started, purchases, refunds, paid, owed, reserved,
    stillToFind: owed === null ? null : Math.max(0, owed - reserved),
    arrangement: info.arrangement || null,
    status: info.due_date ? 'statement' : 'awaiting statement',
    dueDate: info.due_date || null,
    duePence: Number.isInteger(info.due_pence) ? info.due_pence : null,
  };
}

// ---------------------------------------------------------------- a one-off spending plan (e.g. Christmas)
// The plan is a savings fund; a purchase is assigned to it with "Paid for by: Savings: <plan>" (from_savings and
// fund_id), so it still counts in total spending and on its real account, keeps its shop and category, and
// isn't taken from the cycle's budgets. The money moved in for it (a transfer) is never income or saving.
// info (settings.extra.oneoff[fund.id]): { allocated_pence, earmarked_pence }
// splits: { txId: pence } others owe you for a purchase. As everywhere else, only your share is your spending.
export function planSummary(fund, txs, info = {}, splits = {}) {
  const lines = txs.filter((t) => t.fund_id === fund.id && t.from_savings && t.kind === 'spend' && counted(t));
  const shareOf = (t) => -t.amount_pence - Math.min(splits[t.id] || 0, -t.amount_pence);
  const spent = lines.reduce((a, t) => a + shareOf(t), 0);
  const allocated = info.allocated_pence || 0;
  const earmarked = Math.max(0, info.earmarked_pence || 0);
  const left = allocated - spent - earmarked;
  return { allocated, spent, earmarked, left, over: left < 0 ? -left : 0, count: lines.length, lines, shareOf };
}

// ---------------------------------------------------------------- the two Overview tiles, worked out
// st: cycleState() (budgets with leftovers, this cycle's summary, bills, safe to spend). Every figure adds up to
// the headline shown on the tile.
export function allowanceWorkings(st) {
  const rows = Object.entries(st.eff).map(([bucket, e]) => {
    const spent = st.s.byBucket[bucket] || 0;
    return { bucket, budget: e.budget, carried: e.carried, total: e.total, spent, left: e.total - spent };
  }).sort((a, b) => a.bucket.localeCompare(b.bucket));
  const left = rows.reduce((a, r) => a + r.left, 0);
  const billsDue = st.bills.filter((b) => !b.paid);
  const due = billsDue.reduce((a, b) => a + b.amount_pence, 0);
  const reserve = -st.safe.lines.find((l) => l.label === 'Reserve').pence;
  const raw = left - due - reserve;
  return { rows, left, billsDue, due, reserve, raw, allowance: Math.max(0, raw), short: raw < 0 ? -raw : 0, perDay: st.safe.perDay, daysLeft: st.safe.daysLeft };
}

export function spentWorkings(st) {
  const budgeted = Object.keys(st.effTotals);
  const rows = budgeted.map((bucket) => ({ bucket, budget: st.effTotals[bucket], spent: st.s.byBucket[bucket] || 0 })).sort((a, b) => a.bucket.localeCompare(b.bucket));
  const spentBudgeted = rows.reduce((a, r) => a + r.spent, 0);
  const budgetTotal = rows.reduce((a, r) => a + r.budget, 0);
  const unbudgetedRows = Object.entries(st.s.byBucket).filter(([b, v]) => !budgeted.includes(b) && v !== 0).map(([bucket, spent]) => ({ bucket, spent })).sort((a, b) => b.spent - a.spent);
  const unbudgeted = st.s.netSpent - spentBudgeted; // includes paybacks with no bucket
  return { rows, spentBudgeted, budgetTotal, unbudgetedRows, unbudgeted, fromSavings: st.s.fromSavings, totalSpent: st.s.totalSpent };
}
