// Fixed regression scenarios for the defects found in the quality audit (docs/QA.md lists them as QA-nn).
// Each one failed before its fix. Made-up data only.
import { describe, it, expect } from 'vitest';
import { cardOwed } from '../../../src/lib/position.js';
import { accountBalance, trackedNetWorth, allBalances } from '../../../src/lib/balances.js';
import { cycleFor, predictPayday, cycleList } from '../../../src/lib/cycles.js';
import { addDays } from '../../../src/lib/dates.js';

const card = { id: 'card', name: 'Test Card', type: 'credit_card', institution: 'Test Card' };
const bank = { id: 'bank', name: 'Test Bank', type: 'current', institution: 'Test Bank' };
const owe100 = [{ account_id: 'card', date: '2026-01-01', balance_pence: 10000 }, { account_id: 'bank', date: '2026-01-01', balance_pence: 50000 }];
const t = (o) => ({ status: 'reviewed', archived: false, transfer_pair_id: null, raw_description: 'x', ...o });
const today = '2026-02-01';

describe('QA-01: a refund on the credit card lowers what you owe', () => {
  it('owe £100, £20 refunded onto the card: £80 owed, and net worth is £20 higher', () => {
    const txs = [t({ account_id: 'card', date: '2026-01-05', amount_pence: 2000, kind: 'refund' })];
    expect(cardOwed(card, owe100, txs, today).pence).toBe(8000);
    expect(accountBalance(card, owe100, txs, today).value).toBe(-8000);
  });
  it('without a typed-in balance, the estimate is purchases less refunds since the last repayment', () => {
    const txs = [t({ account_id: 'card', date: '2026-01-05', amount_pence: -5000, kind: 'spend' }), t({ account_id: 'card', date: '2026-01-06', amount_pence: 1500, kind: 'refund' })];
    expect(cardOwed(card, [], txs, today).pence).toBe(3500);
  });
});

describe('QA-02: paying off more than you owe leaves the card in credit (not £0)', () => {
  it('owe £100, repay £150: £50 in credit, counted in net worth', () => {
    const txs = [t({ id: 'c1', account_id: 'card', date: '2026-01-05', amount_pence: 15000, kind: 'transfer', transfer_pair_id: 'b1' }), t({ id: 'b1', account_id: 'bank', date: '2026-01-05', amount_pence: -15000, kind: 'transfer', transfer_pair_id: 'c1' })];
    expect(cardOwed(card, owe100, txs, today).pence).toBe(-5000);
    const rows = allBalances([bank, card], owe100, txs, today);
    expect(trackedNetWorth(rows).total).toBe(35000 + 5000); // £350 in the bank, £50 credit on the card
  });
});

describe('QA-03: a repayment on both statements is taken off once', () => {
  const pay = (bankDate, cardDate, pence = 3000) => [
    t({ account_id: 'bank', date: bankDate, amount_pence: -pence, kind: 'transfer', raw_description: 'TEST CARD PAYMENT' }),
    t({ account_id: 'card', date: cardDate, amount_pence: pence, kind: 'transfer', raw_description: 'PAYMENT RECEIVED' }),
  ];
  it('bank side and card side of one £30 payment, imported separately: £70 owed', () => {
    expect(cardOwed(card, owe100, pay('2026-01-05', '2026-01-07'), today).pence).toBe(7000);
  });
  it('two genuine £30 payments, each seen on both statements: £40 owed', () => {
    expect(cardOwed(card, owe100, [...pay('2026-01-05', '2026-01-06'), ...pay('2026-01-20', '2026-01-21')], today).pence).toBe(4000);
  });
  it('only the bank side so far still counts', () => {
    expect(cardOwed(card, owe100, pay('2026-01-05', '2026-01-07').slice(0, 1), today).pence).toBe(7000);
  });
});

describe('QA-04: a usual payday early in the month never freezes the app', () => {
  it('the 1st falling on a Sunday is paid on Friday the 30th, and the next payday is a month on', () => {
    expect(predictPayday('2026-01-30', 1)).toBe('2026-02-27'); // was 2026-01-30 again, forever
    expect(predictPayday('2026-02-27', 1)).toBe('2026-04-01');
    const c = cycleFor('2026-02-10', ['2026-01-30'], 1);
    expect([c.start, c.end]).toEqual(['2026-01-30', '2026-02-26']);
  });
});

describe('QA-05: with no paydays typed in, cycles follow the usual payday and never overlap', () => {
  it('usual day 30: one cycle per month, back to back', () => {
    const a = cycleFor('2027-11-30', [], 30);
    const b = cycleFor('2027-12-05', [], 30);
    expect(a.end < b.start || a.start === b.start).toBe(true);
    expect(cycleFor(addDays(a.end, 1), [], 30).start).toBe(addDays(a.end, 1));
    const list = cycleList([], '2027-06-01', '2028-06-01', 30);
    for (let i = 1; i < list.length; i++) expect(list[i - 1].start).toBe(addDays(list[i].end, 1));
  });
});
