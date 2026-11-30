// Generated ledger scenarios (quality audit): groups A (everyday spending), B (income and moves), C (credit
// cards), D (IOUs), F (savings and investments) and I (years of use). Each scenario is seeded, so a failure
// names the scenario id and `MHQ_ONLY=<id> npx vitest run tests/unit/scenarios` replays exactly that one.
// Made-up data only. See sim.js for the reference ledger and check.js for what is compared.
import { describe, it, expect } from 'vitest';
import { addDays } from '../../../src/lib/dates.js';
import { allocateRepayment } from '../../../src/lib/ious.js';
import { planShares, equalSplit, checkSplitChange } from '../../../src/lib/shares.js';
import { checkMoneyOut } from '../../../src/lib/spend-accounts.js';
import { possibleDuplicates } from '../../../src/lib/interpret.js';
import { trackedNetWorth, allBalances } from '../../../src/lib/balances.js';
import { rng, world, scenarioIds, CATEGORIES, SHOPS, SPENDING, DEBIT, ACCOUNTS, owedRef } from './sim.js';
import { checkWorld, checkConservation, refBalance } from './check.js';

const catOf = (r) => r.pick(CATEGORIES).id;
const nwRef = (w) => w.accounts.reduce((a, x) => a + (refBalance(w, x.id) || 0), 0) + Object.values(owedRef(w)).reduce((a, v) => a + v, 0);
const openings = (w, r) => { w.open('bank', r.int(0, 600000)); w.open('spend', r.int(0, 60000)); w.open('sav', r.int(0, 900000)); w.open('isa', r.int(0, 2000000)); w.open('card', r.int(0, 150000)); w.open('pen', r.int(0, 5000000)); };

// A friend paying back, the way the IOUs page records it: one repayment line, IOUs settled oldest first, a part
// payment splitting an IOU into the part paid and the rest.
function repay(w, name, aid, date, pence) {
  const p = w.people.find((x) => x.name === name);
  const dateOf = Object.fromEntries(w.txs.map((t) => [t.id, t.date]));
  const open = w.splits.filter((s) => s.person_id === p.id && !s.settled_by_transaction_id).map((s) => ({ ...s, date: dateOf[s.transaction_id] }));
  const plan = allocateRepayment(open, pence);
  if (plan.error) return plan;
  const tx = { id: `tx-${++w.n}`, account_id: aid, date, amount_pence: pence, kind: 'repayment', status: 'reviewed', archived: false, source: 'manual', category_id: null, raw_description: `${name}: paid back`, transfer_pair_id: null, from_savings: false, cycle_date: null, fingerprint: `manual|r${w.n}` };
  w.txs.push(tx);
  for (const id of plan.settle) w.splits = w.splits.map((s) => (s.id === id ? { ...s, settled_by_transaction_id: tx.id } : s));
  if (plan.partial) {
    const s = w.splits.find((x) => x.id === plan.partial.id);
    w.splits = w.splits.map((x) => (x.id === s.id ? { ...x, amount_pence: plan.partial.paid, settled_by_transaction_id: tx.id } : x));
    w.splits.push({ ...s, id: `split-${++w.n}`, amount_pence: plan.partial.rest, settled_by_transaction_id: null });
  }
  w.events.push({ type: 'repaid', txId: tx.id, acc: aid, date, asset: pence, person: name, pence });
  return plan;
}

describe('A: everyday spending, refunds and corrections', () => {
  for (const id of scenarioIds('A')) {
    it(`${id}`, () => {
      const r = rng(id);
      const w = world();
      openings(w, r);
      const before = nwRef(w);
      const n = r.int(5, 90);
      for (let i = 0; i < n; i++) {
        const cat = catOf(r);
        const acc = r.pick(SPENDING);
        const date = r.date(w.start, 60);
        const t = w.spend(acc, date, r.pence(1, 150000), cat, { desc: r.pick(SHOPS[cat]) });
        if (r.chance(0.08)) w.spend(acc, date, -t.amount_pence, cat, { desc: t.raw_description }); // the same again, same day
        if (r.chance(0.1)) w.refund(acc, addDays(date, r.int(0, 10)), r.int(1, -t.amount_pence), cat);
        if (r.chance(0.15)) w.edit(t.id, { pence: r.pence(1, 30000) }); // wrong amount typed, corrected
        if (r.chance(0.1)) w.edit(t.id, { date: r.date(w.start, 60) }); // wrong date
        if (r.chance(0.1)) w.edit(t.id, { cat: catOf(r) }); // wrong category
        if (r.chance(0.05)) { w.edit(t.id, { pence: r.pence(1, 900) }); w.edit(t.id, { pence: r.pence(1, 900) }); } // edited twice
        if (r.chance(0.04)) w.remove(t.id); // entered by mistake
      }
      const today = addDays(w.start, r.int(60, 75));
      const { nw } = checkWorld(w, today, { label: id });
      checkConservation(w, before, nw.total, id);
    });
  }
});

describe('B: income, moves between accounts and the pension', () => {
  for (const id of scenarioIds('B')) {
    it(`${id}`, () => {
      const r = rng(id);
      const w = world();
      openings(w, r);
      const before = nwRef(w);
      for (let m = 0; m < r.int(1, 6); m++) {
        const month = addDays(w.start, m * 30);
        w.income('bank', addDays(month, r.int(20, 27)), r.int(150000, 450000));
        if (r.chance(0.4)) w.income(r.pick(DEBIT), r.date(month, 29), r.pence(500, 90000), 'Test Client freelance');
        for (let k = 0; k < r.int(0, 8); k++) {
          const [from, to] = r.pick([['bank', 'sav'], ['sav', 'bank'], ['bank', 'spend'], ['spend', 'bank'], ['bank', 'isa'], ['bank', 'card'], ['spend', 'card'], ['bank', 'pen'], ['sav', 'spend']]);
          const date = r.chance(0.3) ? addDays(month, 29) : r.date(month, 29); // month-end boundaries
          w.transfer(from, to, date, r.pence(100, 200000));
        }
        // Moves with exactly the same amount, the same day, in opposite directions.
        if (r.chance(0.2)) { const p = r.pence(100, 5000); const d = r.date(month, 29); w.transfer('bank', 'sav', d, p); w.transfer('sav', 'bank', d, p); }
        for (let k = 0; k < r.int(0, 10); k++) w.spend(r.pick(SPENDING), r.date(month, 29), r.pence(1, 20000), catOf(r));
      }
      // The pension: money in is fine, money out for spending is refused before anything is saved.
      expect(checkMoneyOut(ACCOUNTS, 'pen', -r.pence(1, 100000))).toMatch(/pension/i);
      expect(checkMoneyOut(ACCOUNTS, 'pen', r.pence(1, 100000))).toBeNull();
      expect(checkMoneyOut(ACCOUNTS, r.pick(['bank', 'spend', 'card', 'sav']), -r.pence(1, 100000))).toBeNull();
      // Pressing Save twice: the second identical entry is flagged as a possible duplicate.
      const t = w.txs.find((x) => x.kind === 'spend');
      if (t) expect(possibleDuplicates({ date: t.date, amount_pence: t.amount_pence, account_id: t.account_id }, w.txs).map((x) => x.id)).toContain(t.id);
      const today = addDays(w.start, 200);
      const { nw, s } = checkWorld(w, today, { label: id });
      checkConservation(w, before, nw.total, id);
      expect(s.income).toBe(w.events.filter((e) => e.type === 'income').reduce((a, e) => a + e.income, 0));
    });
  }
});

describe('C: the credit card', () => {
  for (const id of scenarioIds('C')) {
    it(`${id}`, () => {
      const r = rng(id);
      const w = world();
      openings(w, r);
      const before = nwRef(w);
      let day = 0;
      for (let k = 0; k < r.int(3, 60); k++) {
        day += r.int(0, 4);
        const date = addDays(w.start, day);
        const roll = r.next();
        if (roll < 0.6) w.spend('card', date, r.pence(1, 60000), catOf(r));
        else if (roll < 0.68) w.refund('card', date, r.pence(1, 5000), catOf(r));
        else if (roll < 0.8) { // a repayment, recorded as a move (both sides)
          const owed = -refBalance(w, 'card');
          const full = r.chance(0.4);
          const p = full ? Math.max(1, owed) : r.pence(1, Math.max(1, owed));
          w.transfer(r.pick(DEBIT), 'card', date, p, 'Test Card repayment');
        } else if (roll < 0.86) { // the card statement typed in (it agrees with Money HQ)
          w.verify('card', addDays(date, -1)); // yesterday's statement: everything up to then is in it
        } else if (roll < 0.93) { // a repayment seen only on the bank statement so far
          const p = r.pence(100, 30000);
          w.txs.push({ id: `tx-${++w.n}`, account_id: 'bank', date, amount_pence: -p, kind: 'transfer', status: 'reviewed', archived: false, source: 'import:ulster', category_id: null, raw_description: 'TEST CARD PAYMENT', transfer_pair_id: null, from_savings: false, cycle_date: null, fingerprint: `b|${w.n}` });
          // ...and sometimes the card statement too, showing the same payment arriving a day or two later (not
          // paired with it). The card's own balance only includes it from the day the card receives it.
          const cardDate = r.chance(0.5) ? addDays(date, r.int(0, 2)) : null;
          w.events.push({ type: 'transfer', from: 'bank', to: 'card', date: cardDate || date, pence: p });
          if (cardDate) w.txs.push({ id: `tx-${++w.n}`, account_id: 'card', date: cardDate, amount_pence: p, kind: 'transfer', status: 'reviewed', archived: false, source: 'import:list', category_id: null, raw_description: 'PAYMENT RECEIVED THANK YOU', transfer_pair_id: null, from_savings: false, cycle_date: null, fingerprint: `c|${w.n}` });
        } else { // paying off more than is owed: the card ends up in credit
          const owed = Math.max(0, -refBalance(w, 'card'));
          w.transfer('bank', 'card', date, owed + r.pence(1, 5000), 'Test Card repayment');
        }
      }
      const today = addDays(w.start, day + r.int(0, 5));
      const { nw } = checkWorld(w, today, { label: id });
      checkConservation(w, before, nw.total, id);
    });
  }
});

describe('D: IOUs, split bills and repayments', () => {
  const names = ['Test Alex', 'Test Sam', 'Test Jo', 'Test Kim'];
  for (const id of scenarioIds('D')) {
    it(`${id}`, () => {
      const r = rng(id);
      const w = world();
      openings(w, r);
      const before = nwRef(w);
      w.accounts = [...w.accounts, { id: 'cash', name: 'Cash', type: 'cash', institution: null, is_active: true }];
      w.open('cash', 0);
      for (let k = 0; k < r.int(1, 25); k++) {
        const date = r.date(w.start, 50);
        const total = r.pence(2, 40000);
        const mode = r.pick(['payback', 'split', 'equal', 'mine']);
        let plan;
        if (mode === 'payback') plan = planShares(total, 'payback', { name: r.pick(names), owed: r.chance(0.5) ? total : r.int(1, total) });
        else if (mode === 'equal') {
          const people = r.int(1, 3);
          const e = equalSplit(total, people);
          expect(e.mine + e.each.reduce((a, v) => a + v, 0)).toBe(total); // nothing lost to rounding
          expect(e.mine).toBeGreaterThanOrEqual(Math.max(0, ...e.each)); // odd pennies are yours
          plan = e.each.every((p) => p > 0) ? planShares(total, 'split', { myShare: e.mine, people: names.slice(0, people).map((n, i) => ({ name: n, pence: e.each[i] })) }) : planShares(total, 'mine');
        } else if (mode === 'split') {
          const people = r.int(1, 3);
          let left = total; const shares = [];
          for (let i = 0; i < people && left > 1; i++) { const p = r.int(1, left - 1); shares.push(p); left -= p; }
          plan = planShares(total, 'split', { myShare: left, people: shares.map((p, i) => ({ name: names[i], pence: p })) });
          // A split that doesn't add up is refused.
          expect(planShares(total, 'split', { myShare: left + 1, people: shares.map((p, i) => ({ name: names[i], pence: p })) }).error).toBeTruthy();
        } else plan = planShares(total, 'mine');
        expect(plan.error, `${id} share plan`).toBeUndefined();
        expect(plan.myShare + plan.ious.reduce((a, x) => a + x.amount_pence, 0)).toBe(total);
        w.iouPurchase(r.pick(SPENDING), date, total, catOf(r), plan.ious);
      }
      // Repayments: in instalments, into different accounts, sometimes too much (refused, nothing changes).
      for (let k = 0; k < r.int(0, 20); k++) {
        const owed = owedRef(w);
        const name = r.pick(names);
        if (!owed[name]) continue;
        const date = addDays(w.start, r.int(51, 80));
        if (r.chance(0.15)) {
          const splitsBefore = JSON.stringify(w.splits);
          expect(repay(w, name, 'bank', date, owed[name] + r.int(1, 500)).error).toMatch(/more than they owe/);
          expect(JSON.stringify(w.splits)).toBe(splitsBefore);
          continue;
        }
        const pence = r.chance(0.4) ? owed[name] : r.int(1, owed[name]);
        expect(repay(w, name, r.pick(['bank', 'spend', 'cash', 'sav']), date, pence).error, `${id} repayment`).toBeUndefined();
      }
      // A paid-back IOU can't be removed or shrunk.
      const done = w.splits.find((s) => s.settled_by_transaction_id);
      if (done) {
        const mine = w.splits.filter((s) => s.transaction_id === done.transaction_id);
        const total = -w.txs.find((t) => t.id === done.transaction_id).amount_pence;
        expect(checkSplitChange(mine, total, { remove: done.id }).error).toBeTruthy();
        expect(checkSplitChange(mine, total, { setAmount: { id: done.id, pence: 1 } }).error).toBeTruthy();
      }
      // A friend handing back cash for something that wasn't an IOU: it comes off that bucket's spending.
      if (r.chance(0.3)) {
        const cat = catOf(r);
        const p = r.pence(1, 3000);
        w.txs.push({ id: `tx-${++w.n}`, account_id: 'bank', date: r.date(w.start, 60), amount_pence: p, kind: 'repayment', status: 'reviewed', archived: false, source: 'manual', category_id: cat, raw_description: 'Test Friend cash', transfer_pair_id: null, from_savings: false, cycle_date: null, fingerprint: `m|${w.n}` });
        w.events.push({ type: 'payback', txId: `tx-${w.n}`, acc: 'bank', date: w.txs[w.txs.length - 1].date, asset: p, cost: -p, bucket: { 'b-ess': 'Essentials', 'b-gro': 'Groceries', 'b-fun': 'Fun', 'b-fuel': 'Fuel' }[CATEGORIES.find((c) => c.id === cat).bucket_id] });
      }
      const { nw } = checkWorld(w, addDays(w.start, 90), { label: id });
      checkConservation(w, before, nw.total, id);
    });
  }
});

describe('F: savings and investments', () => {
  for (const id of scenarioIds('F')) {
    it(`${id}`, () => {
      const r = rng(id);
      const w = world();
      openings(w, r);
      const before = nwRef(w);
      for (let m = 0; m < r.int(2, 12); m++) {
        const month = addDays(w.start, m * 30);
        w.income('bank', addDays(month, 24), r.int(200000, 400000));
        if (r.chance(0.7)) w.transfer('bank', 'sav', addDays(month, 25), r.pence(1000, 80000), 'To savings');
        if (r.chance(0.5)) w.transfer('bank', 'isa', addDays(month, 26), r.pence(1000, 50000), 'ETF contribution');
        if (r.chance(0.3)) w.transfer('sav', 'bank', r.date(month, 29), r.pence(100, 30000), 'From savings'); // withdrawal: not income
        if (r.chance(0.3)) w.saved('bank', r.date(month, 29), r.pence(100, 20000)); // set aside, savings side not recorded
        if (r.chance(0.4)) w.transfer('bank', 'pen', addDays(month, 27), r.pence(1000, 30000), 'Pension contribution');
        // A big one-off paid from savings: counted as spending from savings, not from this month's pay.
        if (r.chance(0.2)) w.spend('bank', r.date(month, 29), r.pence(20000, 300000), catOf(r), { row: { from_savings: true } });
        // Investment growth or loss: only a typed-in value can show it (Money HQ never invents growth).
        if (r.chance(0.5)) {
          const date = addDays(month, 28);
          const g = r.int(-50000, 80000);
          w.events.push({ type: 'growth', acc: 'isa', date, asset: g });
          w.verify('isa', date);
        }
      }
      const today = addDays(w.start, 400);
      const { nw, s } = checkWorld(w, today, { label: id });
      checkConservation(w, before, nw.total, id);
      expect(s.income, `${id} savings withdrawals are not income`).toBe(w.events.filter((e) => e.type === 'income').reduce((a, e) => a + e.income, 0));
    });
  }
});

describe('I: years of everyday use', () => {
  for (const id of scenarioIds('I', Math.max(5, Math.round(Number(process.env.MHQ_SCENARIOS || 50) / 5)))) {
    it(`${id}`, () => {
      const r = rng(id);
      const start = r.pick(['2023-11-01', '2027-12-01', '2026-03-01']); // over leap days and clock changes
      const w = world({ start });
      openings(w, r);
      const before = nwRef(w);
      const months = r.int(24, 48);
      for (let m = 0; m < months; m++) {
        const month = addDays(start, Math.round(m * 30.44));
        w.income('bank', addDays(month, 23), r.int(180000, 260000) + m * 500); // a slowly rising salary
        for (let k = 0; k < r.int(15, 45); k++) w.spend(r.pick(SPENDING), r.date(month, 30), r.pence(1, 12000), catOf(r));
        const owed = Math.max(0, -refBalance(w, 'card'));
        if (owed) w.transfer('bank', 'card', addDays(month, 25), owed, 'Test Card repayment');
        if (r.chance(0.6)) w.transfer('bank', 'sav', addDays(month, 25), r.pence(5000, 50000));
        // Every so often the bank's balance is typed in; sometimes it shows a small fee you never recorded.
        if (r.chance(0.3)) {
          const d = addDays(month, 30);
          if (r.chance(0.3)) w.events.push({ type: 'correction', acc: 'bank', date: d, asset: -r.int(1, 2500) });
          w.verify('bank', d);
        }
        // An old purchase corrected long after newer lines exist.
        if (r.chance(0.2)) { const old = r.pick(w.txs.filter((t) => t.kind === 'spend')); w.edit(old.id, { pence: r.pence(1, 9000) }); }
      }
      const today = addDays(start, Math.round(months * 30.44) + 5);
      const t0 = performance.now();
      const { nw } = checkWorld(w, today, { label: id });
      expect(performance.now() - t0, `${id} adding up ${w.txs.length} lines stays fast`).toBeLessThan(3000);
      // Backdated corrections before a typed-in balance don't move it (the bank's figure is the truth), so the
      // conservation identity only holds when no such edit happened. The balances above are checked either way.
      expect(Number.isFinite(nw.total)).toBe(true);
      expect(trackedNetWorth(allBalances(w.accounts, w.snapshots, [], today)).status).not.toBe('unknown');
      if (!w.snapshots.some((s) => s.account_id === 'bank' && s.date > start)) checkConservation(w, before, nw.total, id);
    });
  }
});
