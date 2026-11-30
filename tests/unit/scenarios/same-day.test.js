// QA-09: purchases on the same day as a typed-in balance. Made-up data. The rule (src/lib/position.js,
// afterSnapshot): a line dated on the balance's day is in that balance, unless you answered "after I checked"
// when saving it (it then carries the moment of that check). Nothing is inferred from when a line was typed.
import { describe, it, expect } from 'vitest';
import { balanceNow, cardOwed } from '../../../src/lib/position.js';
import { accountBalance, balanceHistory } from '../../../src/lib/balances.js';
import { buildImportPlan } from '../../../src/lib/import/plan.js';
import { prepareRules } from '../../../src/lib/import/classify.js';
import { rng, scenarioIds } from './sim.js';

const bank = { id: 'bank', name: 'Test Bank', type: 'current' };
const card = { id: 'card', name: 'Test Card', type: 'credit_card', institution: 'Test Card' };
const DAY = '2026-11-30';
const checked = '2026-11-30T09:14:00.000Z';
const snap = (account_id, balance_pence, updated_at = checked) => ({ account_id, date: DAY, balance_pence, updated_at });
const line = (o) => ({ account_id: 'bank', date: DAY, kind: 'spend', status: 'reviewed', source: 'manual', archived: false, transfer_pair_id: null, raw_description: 'x', ...o });

describe('QA-09: the same day as a typed-in balance', () => {
  it('lunch recorded after checking (answered "after") lowers the balance', () => {
    expect(balanceNow(bank, [snap('bank', 50000)], [line({ amount_pence: -1000, after_balance_at: checked })], DAY).pence).toBe(49000);
  });
  it('a coffee from before the check, recorded late (answered "before"), is not counted twice', () => {
    expect(balanceNow(bank, [snap('bank', 50000)], [line({ amount_pence: -350, after_balance_at: null })], DAY).pence).toBe(50000);
  });
  it('older data and imports without an answer keep the original meaning (no existing balance changes)', () => {
    const old = [line({ amount_pence: -1000 }), line({ amount_pence: -500, source: 'import:ulster' }), line({ amount_pence: 200, created_at: '2026-11-30T20:00:00Z' })];
    expect(balanceNow(bank, [snap('bank', 50000)], old, DAY).pence).toBe(50000);
    expect(balanceNow(bank, [{ account_id: 'bank', date: DAY, balance_pence: 50000 }], [line({ amount_pence: -1000, after_balance_at: checked })], DAY).pence).toBe(50000); // a balance with no time
  });
  it('typing the balance again later includes everything answered "after" the earlier check', () => {
    const later = snap('bank', 49000, '2026-11-30T18:00:00.000Z');
    expect(balanceNow(bank, [later], [line({ amount_pence: -1000, after_balance_at: checked })], DAY).pence).toBe(49000);
  });
  it('a line dated the next day always counts; a line before the balance day never does', () => {
    expect(balanceNow(bank, [snap('bank', 50000)], [line({ date: '2026-12-01', amount_pence: -100 }), line({ date: '2026-11-29', amount_pence: -100, after_balance_at: checked })], '2026-12-01').pence).toBe(49900);
  });
  it('the credit card: a purchase after the card check raises what you owe; a repayment after it lowers it, once', () => {
    const owe = [snap('card', 20000)];
    const txs = [
      line({ account_id: 'card', amount_pence: -3000, after_balance_at: checked }),
      line({ id: 'b', account_id: 'bank', amount_pence: -5000, kind: 'transfer', transfer_pair_id: 'c', after_balance_at: checked }),
      line({ id: 'c', account_id: 'card', amount_pence: 5000, kind: 'transfer', transfer_pair_id: 'b', after_balance_at: checked }),
    ];
    expect(cardOwed(card, owe, txs, DAY).pence).toBe(18000);
    expect(accountBalance(card, owe, txs, DAY).value).toBe(-18000);
  });
  it('a move answers for each account separately (each side against its own check)', () => {
    const snaps = [snap('bank', 50000), { account_id: 'sav', date: DAY, balance_pence: 0, updated_at: '2026-11-30T22:00:00Z' }];
    const txs = [line({ amount_pence: -2000, kind: 'transfer', transfer_pair_id: 's', after_balance_at: checked }), line({ id: 's', account_id: 'sav', amount_pence: 2000, kind: 'transfer', transfer_pair_id: 'x', after_balance_at: null })];
    expect(balanceNow(bank, snaps, txs, DAY).pence).toBe(48000); // after the 09:14 bank check
    expect(balanceNow({ id: 'sav', type: 'savings' }, snaps, txs, DAY).pence).toBe(0); // already in the 22:00 savings check
  });
  it('the balance history ends on the same figure', () => {
    const h = balanceHistory(bank, [snap('bank', 50000)], [line({ amount_pence: -1000, after_balance_at: checked })], DAY).points;
    expect(h[h.length - 1]).toMatchObject({ kind: 'now', pence: 49000 });
  });
  it('a statement arriving later links to your entry instead of adding a second line, and the answer stays', () => {
    const mine = { id: 'm', account: 'Ulster Bank', date: DAY, amount_pence: -1000, raw_description: 'lunch', fingerprint: 'manual|m', source: 'manual', archived: false, status: 'reviewed', bank: null, after_balance_at: checked };
    const plan = buildImportPlan([{ name: 's.csv', text: 'Date,Type,Description,Paid out,Paid in,Balance\n30/11/2026,POS,TEST LUNCH,10.00,,0.00\n' }], prepareRules([]), [mine]);
    expect(plan.links.map((l) => l.id)).toEqual(['m']);
    expect(plan.counts.new).toBe(0);
  });
});

describe('QA-09 generated: answering every same-day line correctly keeps the balance exact', () => {
  for (const id of scenarioIds('S')) {
    it(id, () => {
      const r = rng(id);
      const open = r.int(0, 300000);
      let truthAtCheck = open; // the bank's figure when you checked
      let truth = open;
      const txs = [];
      for (let k = 0; k < r.int(1, 25); k++) {
        const p = r.pence(1, 20000);
        const before = r.chance(0.5); // happened before the 09:14 check?
        if (before) truthAtCheck -= p;
        truth -= p;
        // Recorded before or after the check (late entries too); the answer is what happened, not when typed.
        txs.push(line({ amount_pence: -p, after_balance_at: before ? null : checked, created_at: r.chance(0.5) ? '2026-11-30T08:00:00Z' : '2026-11-30T21:00:00Z' }));
      }
      // A balance typed in at 09:14 shows what had happened by then.
      expect(balanceNow(bank, [snap('bank', truthAtCheck)], txs, DAY).pence, id).toBe(truth);
    });
  }
});
