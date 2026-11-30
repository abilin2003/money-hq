// Managing categories: names, duplicates, archiving and what's offered. Synthetic data.
import { describe, it, expect } from 'vitest';
import { checkCategoryName, usageCount, selectable, groups, normName } from '../../src/lib/category-rules.js';
import { summarise } from '../../src/lib/summary.js';

const cats = [
  { id: 'g', name: 'Groceries', bucket_id: 'b1', is_active: true },
  { id: 'e', name: 'Eating out', bucket_id: 'b2', is_active: true },
  { id: 'o', name: 'Old hobby', bucket_id: 'b2', is_active: false },
];

describe('category names', () => {
  it('tidies spaces, and refuses empty or very long names', () => {
    expect(checkCategoryName('  Christmas   Gifts ', cats)).toEqual({ name: 'Christmas Gifts' });
    expect(checkCategoryName('   ', cats).error).toMatch(/name/);
    expect(checkCategoryName('x'.repeat(41), cats).error).toMatch(/40/);
    expect(normName(null)).toBe('');
  });
  it('refuses a duplicate in any bucket, ignoring case and spaces', () => {
    expect(checkCategoryName('groceries', cats).error).toMatch(/already a category called “Groceries”/);
    expect(checkCategoryName('EATING  OUT', cats).error).toBeTruthy();
  });
  it('an archived category with the same name points to restoring it', () => {
    const r = checkCategoryName('Old hobby', cats);
    expect(r.error).toMatch(/archived/);
    expect(r.restore.id).toBe('o');
  });
  it('renaming a category to its own name (or a new case) is fine', () => {
    expect(checkCategoryName('Groceries', cats, { ignoreId: 'g' })).toEqual({ name: 'Groceries' });
    expect(checkCategoryName('Eating Out', cats, { ignoreId: 'e' })).toEqual({ name: 'Eating Out' });
    expect(checkCategoryName('Groceries', cats, { ignoreId: 'e' }).error).toBeTruthy();
  });
});

describe('archiving', () => {
  it('archived categories aren’t offered for new spending, but a transaction that has one still shows it', () => {
    expect(selectable(cats).map((c) => c.id)).toEqual(['g', 'e']);
    expect(selectable(cats, 'o').map((c) => c.id)).toEqual(['g', 'e', 'o']);
  });
  it('history is unchanged: spending still adds up by bucket whether or not the category is archived', () => {
    const line = { id: 't', date: '2026-11-20', amount_pence: -2500, kind: 'spend', status: 'reviewed', bucket: 'Fun', category: 'Old hobby', category_id: 'o', raw_description: 'x' };
    expect(summarise([line]).byBucket.Fun).toBe(2500);
    expect(usageCount([line, { category_id: 'g' }], 'o')).toBe(1);
  });
  it('groups each bucket’s active and archived categories, by name', () => {
    const g = groups([{ id: 'b1', name: 'A' }, { id: 'b2', name: 'B' }], cats);
    expect(g[1].active.map((c) => c.name)).toEqual(['Eating out']);
    expect(g[1].archived.map((c) => c.name)).toEqual(['Old hobby']);
    expect(g[0].archived).toEqual([]);
  });
});
