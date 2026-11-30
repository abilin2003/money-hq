// Pension accounts: money can go in, but not out for everyday spending. Synthetic data.
import { describe, it, expect } from 'vitest';
import { payFromAccounts, receiveAccounts, checkMoneyOut, isPension, PENSION_MSG } from '../../src/lib/spend-accounts.js';
import { allBalances } from '../../src/lib/balances.js';
import { netWorth } from '../../src/lib/analytics.js';

const accounts = [
  { id: 'a', name: 'Test Bank', type: 'current', is_active: true },
  { id: 'c', name: 'Test Card', type: 'credit_card', is_active: true },
  { id: 's', name: 'Test Savings', type: 'savings', is_active: true },
  { id: 'p', name: 'Anything at all', type: 'pension', is_active: true },
  { id: 'x', name: 'Old', type: 'current', is_active: false },
];

describe('what you can pay from', () => {
  it('leaves pensions out, going by type not name, and keeps bank, card and savings', () => {
    expect(payFromAccounts(accounts).map((a) => a.id)).toEqual(['a', 'c', 's']);
    expect(isPension({ name: 'Workplace Pension', type: 'current' })).toBe(false); // the name means nothing
  });
  it('still shows a line’s existing account when editing old data', () => {
    expect(payFromAccounts(accounts, 'p').map((a) => a.id)).toContain('p');
  });
  it('pensions can still receive money (contributions)', () => {
    expect(receiveAccounts(accounts).map((a) => a.id)).toContain('p');
  });
});

describe('validation, not just the dropdown', () => {
  it('refuses money going out of a pension, allows it going in, and ignores other accounts', () => {
    expect(checkMoneyOut(accounts, 'p', -5000)).toBe(PENSION_MSG);
    expect(checkMoneyOut(accounts, 'p', 5000)).toBeNull();
    expect(checkMoneyOut(accounts, 'a', -5000)).toBeNull();
    expect(checkMoneyOut(accounts, 'c', -5000)).toBeNull();
  });
});

describe('wealth is unaffected', () => {
  it('a pension still counts in net worth and balances', () => {
    const snaps = [{ account_id: 'p', date: '2026-11-01', balance_pence: 1000000 }, { account_id: 'a', date: '2026-11-01', balance_pence: 20000 }];
    const nw = netWorth(accounts, snaps, '2026-11-20');
    expect(nw.total).toBe(1020000);
    expect(nw.groups.Pension).toBe(1000000);
    expect(JSON.stringify(allBalances(accounts, snaps, [], '2026-11-20'))).toContain('1000000');
  });
});
