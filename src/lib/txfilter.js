// The Transactions hub's search and filters. Pure, so it's tested.
// A search matches the description, category, bucket, account, note and tag, or an amount ("12.50", "£12.5", "12").
// Filters: account (id), category (name), kind ("spend", "income", "transfer", ...). Money in and out both count.
import { parsePence } from './money.js';

// Types shown to people, and the kinds each one covers.
export const TYPE_FILTERS = [
  ['spend', 'Spending'], ['income', 'Income'], ['transfer', 'Moves between my accounts'], ['saved', 'Saved'],
  ['invested', 'Invested'], ['repayment', 'Paid back to me'], ['refund', 'Refunds'],
];

export function filterTransactions(rows, { search = '', account = '', category = '', kind = '' } = {}) {
  const q = String(search).trim().toLowerCase();
  const asPence = q && /^[£\d.,\s-]+$/.test(q) ? parsePence(q) : null;
  return rows.filter((t) => {
    if (account && t.account_id !== account) return false;
    if (category && t.category !== category) return false;
    if (kind && t.kind !== kind) return false;
    if (!q) return true;
    const text = `${t.raw_description || ''} ${t.category || ''} ${t.bucket || ''} ${t.accountName || ''} ${t.note || ''} ${t.tag || ''}`.toLowerCase();
    if (text.includes(q)) return true;
    // An amount matches whole pounds ("12" finds £12.00 to £12.99) or an exact figure ("12.50").
    if (asPence !== null) {
      const abs = Math.abs(t.amount_pence);
      return /[.]/.test(q) ? abs === Math.abs(asPence) : Math.floor(abs / 100) === Math.floor(Math.abs(asPence) / 100);
    }
    return false;
  });
}

// Newest first (the day, then the order they were entered), and the page of them to show.
export const newestFirst = (rows) => [...rows].sort((a, b) => b.date.localeCompare(a.date));
export const page = (rows, shown) => ({ rows: rows.slice(0, shown), more: Math.max(0, rows.length - shown) });
