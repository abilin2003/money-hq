// Back navigation and the collapsed My accounts summary. Synthetic data.
import { describe, it, expect } from 'vitest';
import { trackNavigation, backTarget, routeOf } from '../../src/lib/nav.js';
import { accountsSummary } from '../../src/views/accounts.js';

describe('remembering where you came from', () => {
  it('moving to a new page remembers the one you left; staying on a page changes nothing', () => {
    expect(trackNavigation([], 'wealth', 'account/a')).toEqual(['wealth']);
    expect(trackNavigation(['wealth'], 'account/a', 'account/a')).toEqual(['wealth']);
    expect(trackNavigation(['wealth'], '', 'overview')).toEqual(['wealth']);
  });
  it('going back to the page on top removes it, so there are no loops', () => {
    let s = trackNavigation([], 'overview', 'wealth');
    s = trackNavigation(s, 'wealth', 'account/a');
    expect(s).toEqual(['overview', 'wealth']);
    s = trackNavigation(s, 'account/a', 'wealth'); // Back
    expect(s).toEqual(['overview']);
    s = trackNavigation(s, 'wealth', 'account/a'); // forward again
    s = trackNavigation(s, 'account/a', 'wealth'); // Back again
    expect(s).toEqual(['overview']);
  });
  it('bouncing between two pages never grows the list', () => {
    let s = [];
    for (let i = 0; i < 10; i++) { s = trackNavigation(s, 'a', 'b'); s = trackNavigation(s, 'b', 'a'); }
    expect(s.length).toBeLessThanOrEqual(1);
  });
  it('only the last 30 are kept', () => {
    let s = [];
    for (let i = 0; i < 60; i++) s = trackNavigation(s, `p${i}`, `p${i + 1}`);
    expect(s).toHaveLength(30);
  });
});

describe('where Back goes', () => {
  it('the page you were just on, or the fallback when there isn’t one; never the page you’re on', () => {
    expect(backTarget(['wealth', 'transactions'], 'account/a', '#wealth')).toEqual({ hash: 'transactions', fromHistory: true });
    expect(backTarget([], 'account/a', '#wealth')).toEqual({ hash: '#wealth', fromHistory: false });
    expect(backTarget(['account/a'], 'account/a', '#wealth')).toEqual({ hash: '#wealth', fromHistory: false });
  });
  it('names the page by its route', () => {
    expect(routeOf('account/abc')).toBe('account');
    expect(routeOf('#transactions/c.2026-11-24')).toBe('transactions');
  });
});

describe('collapsed My accounts summary', () => {
  const row = (pending = 0) => ({ pending: { count: pending } });
  const groups = (cash, owed) => ({ cash: { status: 'verified', pence: cash }, debt: { status: owed === null ? 'unknown' : 'verified', pence: owed || 0 } });
  it('says how many accounts, cash, anything owed and what’s waiting', () => {
    expect(accountsSummary([row(), row(2), row()], groups(222161, 4720))).toBe('3 accounts · £2,221.61 cash and savings · £47.20 owed on cards · 2 in inbox');
  });
  it('leaves out what isn’t known or is nil', () => {
    expect(accountsSummary([row()], groups(0, 0))).toBe('1 account · £0.00 cash and savings');
    expect(accountsSummary([row()], { cash: { status: 'unknown', pence: 0 }, debt: { status: 'unknown', pence: 0 } })).toBe('1 account');
  });
});
