// The three essentials: a credit account (Very Pay), a one-off spending plan (Christmas) and the Overview tiles'
// workings. Made-up figures shaped like the real cases. Nothing here is real data.
import { describe, it, expect } from 'vitest';
import { creditSummary, planSummary, allowanceWorkings, spentWorkings } from '../../src/lib/essentials.js';
import { allBalances, trackedNetWorth } from '../../src/lib/balances.js';
import { summarise } from '../../src/lib/summary.js';
import { safeToSpend, effectiveBudgets } from '../../src/lib/budget.js';

const bank = { id: 'bank', name: 'Test Bank', type: 'current', institution: 'Test Bank' };
const very = { id: 'very', name: 'Test Store Credit', type: 'credit_card', institution: 'Test Store Credit' };
const isa = { id: 'isa', name: 'Test ISA', type: 'isa' };
const tx = (o) => ({ status: 'reviewed', archived: false, transfer_pair_id: null, from_savings: false, fund_id: null, raw_description: 'x', ...o });
const move = (id, from, to, date, p) => [tx({ id: `${id}o`, account_id: from, date, amount_pence: -p, kind: 'transfer', transfer_pair_id: `${id}i` }), tx({ id: `${id}i`, account_id: to, date, amount_pence: p, kind: 'transfer', transfer_pair_id: `${id}o` })];

describe('a credit account (Very Pay, Take 3)', () => {
  const snaps = [{ account_id: 'bank', date: '2026-12-01', balance_pence: 150000 }, { account_id: 'very', date: '2026-12-01', balance_pence: 0 }];
  const tv = tx({ id: 'tv', account_id: 'very', date: '2026-12-02', amount_pence: -59920, kind: 'spend', bucket: 'Fun', category: 'Shopping' });
  const txs = [tv, ...move('r1', 'bank', 'very', '2026-12-02', 40000)];
  const info = { arrangement: 'Very Take 3', reserved_pence: 10000 };

  it('the TV is one purchase of £599.20; £400 paid from the bank; £199.20 still owed', () => {
    const c = creditSummary(very, snaps, txs, '2026-12-03', info);
    expect(c).toMatchObject({ started: true, purchases: 59920, paid: 40000, owed: 19920, arrangement: 'Very Take 3' });
  });
  it('awaiting the statement: no due date or instalments are invented', () => {
    const c = creditSummary(very, snaps, txs, '2026-12-03', info);
    expect(c).toMatchObject({ status: 'awaiting statement', dueDate: null, duePence: null });
    expect(creditSummary(very, snaps, txs, '2026-12-03', { ...info, due_date: '2027-01-15', due_pence: 6640 })).toMatchObject({ status: 'statement', dueDate: '2027-01-15', duePence: 6640 });
  });
  it('money reserved for the next payment lowers what’s still to find, never the debt or a balance', () => {
    const c = creditSummary(very, snaps, txs, '2026-12-03', info);
    expect(c.owed).toBe(19920);
    expect(c.stillToFind).toBe(9920);
    const rows = allBalances([bank, very], snaps, txs, '2026-12-03');
    expect(rows.find((r) => r.account.id === 'bank').value).toBe(110000); // £1,500 − £400
    expect(rows.find((r) => r.account.id === 'very').value).toBe(-19920);
  });
  it('spending is counted once (the TV), the repayment is never spending, and net worth falls by the TV only', () => {
    const s = summarise(txs);
    expect(s.spent).toBe(59920);
    expect(s.income).toBe(0);
    const before = trackedNetWorth(allBalances([bank, very], snaps, [], '2026-12-03')).total;
    const after = trackedNetWorth(allBalances([bank, very], snaps, txs, '2026-12-03')).total;
    expect(before - after).toBe(59920);
  });
  it('later repayments keep lowering the debt, never below what’s owed being counted twice', () => {
    const more = [...txs, ...move('r2', 'bank', 'very', '2027-01-15', 6640)];
    expect(creditSummary(very, snaps, more, '2027-01-16', info)).toMatchObject({ paid: 46640, owed: 13280 });
    expect(summarise(more).spent).toBe(59920);
  });
  it('with no starting balance it says so rather than guessing', () => {
    expect(creditSummary(very, [], txs, '2026-12-03', info)).toMatchObject({ started: false, owed: null, stillToFind: null });
  });
});

describe('a one-off spending plan (Christmas & Black Friday)', () => {
  const fund = { id: 'xmas', name: 'Test Christmas plan' };
  const snaps = [{ account_id: 'bank', date: '2026-11-20', balance_pence: 50000 }, { account_id: 'isa', date: '2026-11-20', balance_pence: 500000 }];
  const funded = move('isa1', 'isa', 'bank', '2026-11-27', 100000);
  const coat = tx({ id: 'coat', account_id: 'bank', date: '2026-11-28', amount_pence: -10828, kind: 'spend', bucket: 'Fun', category: 'Clothes', from_savings: true, fund_id: 'xmas' });
  const gift = tx({ id: 'gift', account_id: 'bank', date: '2026-11-29', amount_pence: -4500, kind: 'spend', bucket: 'Fun', category: 'Gifts', from_savings: true, fund_id: 'xmas' });
  const lunch = tx({ id: 'lunch', account_id: 'bank', date: '2026-11-29', amount_pence: -1200, kind: 'spend', bucket: 'Fun', category: 'Eating out' });
  const txs = [...funded, coat, gift, lunch];

  it('allocated £1,000, assigned purchases spent, gifts earmarked, and what’s left', () => {
    const p = planSummary(fund, txs, { allocated_pence: 100000, earmarked_pence: 30000 });
    expect(p).toMatchObject({ allocated: 100000, spent: 15328, earmarked: 30000, left: 54672, over: 0, count: 2 });
  });
  it('assigned purchases count in total spending and on the bank, but not against the Fun budget', () => {
    const s = summarise(txs);
    expect(s.fromSavings).toBe(15328);
    expect(s.byBucket.Fun).toBe(1200); // only the ordinary lunch
    expect(s.totalSpent).toBe(16528);
    expect(s.income).toBe(0); // the £1,000 move from the ISA is not income
    expect(s.saved).toBe(0); // nor a second saving
    expect(allBalances([bank, isa], snaps, txs, '2026-12-01').find((r) => r.account.id === 'bank').value).toBe(50000 + 100000 - 16528);
  });
  it('a reimbursable purchase counts only your share, the same as the app’s own totals', () => {
    const splits = { gift: 3000 }; // someone owes £30 of the £45
    const p = planSummary(fund, txs, { allocated_pence: 100000 }, splits);
    expect(p.spent).toBe(10828 + 1500);
    expect(p.spent).toBe(summarise(txs, splits).fromSavings);
    expect(planSummary(fund, txs, { allocated_pence: 100000 }, { gift: 4500 }).spent).toBe(10828); // all of it owed back
  });
  it('overspending the plan is shown, not hidden', () => {
    expect(planSummary(fund, txs, { allocated_pence: 10000 })).toMatchObject({ left: -5328, over: 5328 });
  });
  it('a purchase waiting in the inbox isn’t counted until approved', () => {
    expect(planSummary(fund, [...txs, { ...gift, id: 'g2', status: 'needs_review' }], { allocated_pence: 100000 }).count).toBe(2);
  });
});

describe('the Overview tiles add up to their headlines', () => {
  const cycle = { start: '2026-11-24', end: '2026-12-23', totalDays: 30, dayNumber: 10 };
  const lines = [
    tx({ amount_pence: -4000, kind: 'spend', bucket: 'Groceries' }),
    tx({ amount_pence: -2500, kind: 'spend', bucket: 'Fun' }),
    tx({ amount_pence: -9000, kind: 'spend', bucket: 'Fuel' }), // no budget
    tx({ amount_pence: -20000, kind: 'spend', bucket: 'Fun', from_savings: true, fund_id: 'xmas' }), // one-off
    tx({ amount_pence: 500, kind: 'refund', bucket: 'Groceries' }),
  ];
  const s = summarise(lines);
  const eff = effectiveBudgets({ Groceries: 20000, Fun: 10000 }, { Fun: 8000 }, { Fun: 5000 }, { Fun: 'rollover' });
  const effTotals = Object.fromEntries(Object.entries(eff).map(([b, e]) => [b, e.total]));
  const bills = [{ name: 'Test Phone', amount_pence: 1500, paid: false }, { name: 'Test Gym', amount_pence: 2000, paid: true }];
  const safe = safeToSpend({ cycle, today: '2026-12-03', budgets: effTotals, spentByBucket: s.byBucket, bills, reserve: 3000 });
  const st = { s, eff, effTotals, bills, safe };

  it('Spending allowance left: buckets left − bills still due − reserve = the headline', () => {
    const w = allowanceWorkings(st);
    expect(w.rows.map((r) => [r.bucket, r.total, r.spent, r.left])).toEqual([['Fun', 13000, 2500, 10500], ['Groceries', 20000, 3500, 16500]]);
    expect(w.left).toBe(27000);
    expect(w.due).toBe(1500);
    expect(w.reserve).toBe(3000);
    expect(w.allowance).toBe(safe.total);
    expect(w.left - w.due - w.reserve).toBe(safe.total);
  });
  it('Spent vs budget: budgeted spending, plus unbudgeted and one-off, adds up to all spending', () => {
    const w = spentWorkings(st);
    expect(w.spentBudgeted).toBe(6000);
    expect(w.budgetTotal).toBe(33000);
    expect(w.unbudgeted).toBe(9000);
    expect(w.fromSavings).toBe(20000);
    expect(w.spentBudgeted + w.unbudgeted + w.fromSavings).toBe(w.totalSpent);
  });
});
