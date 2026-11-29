// Transactions hub: search, filters and paging. Synthetic data.
import { describe, it, expect } from 'vitest';
import { filterTransactions, newestFirst, page } from '../../src/lib/txfilter.js';

const t = (id, date, pence, more = {}) => ({ id, date, amount_pence: pence, kind: 'spend', account_id: 'a1', accountName: 'Test Bank', category: 'Groceries', bucket: 'Groceries', raw_description: 'Shop', note: null, tag: null, ...more });
const rows = [
  t('1', '2026-11-20', -1250, { raw_description: 'Tesco' }),
  t('2', '2026-11-22', -1299, { raw_description: 'Lidl', account_id: 'a2', accountName: 'Test Card' }),
  t('3', '2026-11-21', 200000, { raw_description: 'Salary', kind: 'income', category: null, bucket: null }),
  t('4', '2026-11-19', -30000, { raw_description: 'To savings', kind: 'transfer', category: null, bucket: null, note: 'Christmas' }),
];

describe('search', () => {
  it('finds by name, account, note and category, ignoring case', () => {
    expect(filterTransactions(rows, { search: 'tesco' }).map((r) => r.id)).toEqual(['1']);
    expect(filterTransactions(rows, { search: 'test card' }).map((r) => r.id)).toEqual(['2']);
    expect(filterTransactions(rows, { search: 'CHRISTMAS' }).map((r) => r.id)).toEqual(['4']);
    expect(filterTransactions(rows, { search: 'groceries' }).map((r) => r.id)).toEqual(['1', '2']);
  });
  it('finds by amount: an exact figure, or whole pounds, in or out, with or without £', () => {
    expect(filterTransactions(rows, { search: '12.50' }).map((r) => r.id)).toEqual(['1']);
    expect(filterTransactions(rows, { search: '£12' }).map((r) => r.id)).toEqual(['1', '2']);
    expect(filterTransactions(rows, { search: '2000' }).map((r) => r.id)).toEqual(['3']);
  });
  it('nothing matches: nothing, not everything', () => {
    expect(filterTransactions(rows, { search: 'zzz' })).toEqual([]);
  });
});

describe('filters', () => {
  it('account, category and type narrow the list, and combine', () => {
    expect(filterTransactions(rows, { account: 'a2' }).map((r) => r.id)).toEqual(['2']);
    expect(filterTransactions(rows, { category: 'Groceries' }).map((r) => r.id)).toEqual(['1', '2']);
    expect(filterTransactions(rows, { kind: 'transfer' }).map((r) => r.id)).toEqual(['4']);
    expect(filterTransactions(rows, { kind: 'income', account: 'a1' }).map((r) => r.id)).toEqual(['3']);
    expect(filterTransactions(rows, { kind: 'income', account: 'a2' })).toEqual([]);
  });
  it('no filters: everything, income and moves included', () => {
    expect(filterTransactions(rows)).toHaveLength(4);
  });
});

describe('order and paging', () => {
  it('newest first; a long history is shown a page at a time, with how many more', () => {
    expect(newestFirst(rows).map((r) => r.id)).toEqual(['2', '3', '1', '4']);
    const many = Array.from({ length: 250 }, (_, i) => t(String(i), `2026-01-${String((i % 28) + 1).padStart(2, '0')}`, -100));
    const p = page(newestFirst(many), 100);
    expect(p.rows).toHaveLength(100);
    expect(p.more).toBe(150);
    expect(page(rows, 100).more).toBe(0);
  });
});

describe('editing a category moves the spending between budgets', () => {
  it('£50 moves from Groceries to Fun; total spending is unchanged', async () => {
    const { summarise } = await import('../../src/lib/summary.js');
    const line = (bucket, category) => ({ id: 'x', date: '2026-11-20', amount_pence: -5000, kind: 'spend', status: 'reviewed', bucket, category, raw_description: 'Test' });
    const before = summarise([line('Groceries', 'Groceries')]);
    const after = summarise([line('Fun', 'Eating out')]);
    expect([before.byBucket.Groceries, before.byBucket.Fun || 0]).toEqual([5000, 0]);
    expect([after.byBucket.Groceries || 0, after.byBucket.Fun]).toEqual([0, 5000]);
    expect(after.totalSpent).toBe(before.totalSpent);
  });
});
