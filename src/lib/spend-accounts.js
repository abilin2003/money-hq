// Which accounts you can take money OUT of day to day. A pension is a long-term investment: money goes in
// (contributions, employer payments, growth) but it isn't somewhere you pay from or withdraw from. This uses
// the account's TYPE, never its name. Pure, so it is tested. Pension stays in Wealth, net worth and balances.

export const isPension = (a) => a?.type === 'pension';

// Accounts to offer for "Paid with" / "From account" (money going out). `keepId` keeps a line's existing account
// visible when editing old data, so nothing is silently changed.
export const payFromAccounts = (accounts, keepId = null) => accounts.filter((a) => (a.is_active !== false || a.id === keepId) && (!isPension(a) || a.id === keepId));

// Accounts that can receive money (income, contributions, moves in): pensions included.
export const receiveAccounts = (accounts, keepId = null) => accounts.filter((a) => a.is_active !== false || a.id === keepId);

export const PENSION_MSG = 'A pension can’t be used for everyday spending or withdrawals. Choose a bank account or card. (Paying money into a pension is fine.)';

// Validation for a NEW line: money out (negative) of a pension is refused.
export function checkMoneyOut(accounts, accountId, amountPence) {
  if (!(amountPence < 0)) return null;
  return isPension(accounts.find((a) => a.id === accountId)) ? PENSION_MSG : null;
}
