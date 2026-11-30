// Generated scenarios, group E: pay cycles, budgets, bills and spending attribution. Seeded and reproducible
// (see sim.js). The reference rules here are written independently of src/lib/cycles.js and budget.js.
import { describe, it, expect } from 'vitest';
import { addDays, dayDiff, weekday, daysInMonth } from '../../../src/lib/dates.js';
import { cycleFor, cycleList, detectPaydays, pace, predictPayday } from '../../../src/lib/cycles.js';
import { billDates, safeToSpend, effectiveBudgets } from '../../../src/lib/budget.js';
import { summarise } from '../../../src/lib/summary.js';
import { rng, world, scenarioIds, CATEGORIES, SPENDING, spendRef, enriched, nonZero } from './sim.js';

const weekend = (d) => weekday(d) === 0 || weekday(d) === 6;

// Paydays as people actually get them: around the usual day, moved earlier for weekends, sometimes early
// (Christmas) or late, sometimes none typed in at all.
function paydaysFor(r, from, months, usual) {
  const out = [];
  for (let m = 0; m < months; m++) {
    const y = +from.slice(0, 4) + Math.floor((+from.slice(5, 7) - 1 + m) / 12);
    const mo = ((+from.slice(5, 7) - 1 + m) % 12) + 1;
    let d = `${y}-${String(mo).padStart(2, '0')}-${String(Math.min(usual, daysInMonth(y, mo))).padStart(2, '0')}`;
    while (weekend(d)) d = addDays(d, -1);
    if (r.chance(0.1)) d = addDays(d, -r.int(1, 6)); // paid early
    out.push(d);
  }
  return [...new Set(out)].sort();
}

describe('E: pay cycles never overlap or leave gaps, and every line lands in exactly one cycle', () => {
  for (const id of scenarioIds('E')) {
    it(`${id}`, () => {
      const r = rng(id);
      const usual = r.pick([1, 15, 20, 24, 25, 28, 29, 30, 31]);
      const from = r.pick(['2023-10-01', '2027-11-01', '2025-12-01']); // includes the 2024 and 2028 leap days
      const paydays = r.chance(0.15) ? [] : paydaysFor(r, from, r.int(1, 30), usual);
      const span = r.int(120, 900);

      // 1. Walk day by day: each day's cycle contains it, and the next cycle starts the day after this one ends.
      let c = cycleFor(from, paydays, usual);
      for (let d = from, i = 0; i < span; i++, d = addDays(d, 1)) {
        if (d > c.end) {
          const n = cycleFor(d, paydays, usual);
          expect(n.start, `${id} the cycle after ${c.start}..${c.end}`).toBe(addDays(c.end, 1));
          c = n;
        }
        const here = cycleFor(d, paydays, usual);
        expect(here.start <= d && d <= here.end, `${id} ${d} inside ${here.start}..${here.end}`).toBe(true);
        expect(here.start).toBe(c.start);
        expect(here.totalDays).toBe(dayDiff(here.start, here.end) + 1);
        expect(here.dayNumber).toBe(dayDiff(here.start, d) + 1);
        expect(here.daysLeft).toBe(here.totalDays - here.dayNumber);
        // A predicted cycle (no typed-in payday ends it) is about a month: never tiny, never two months.
        if (here.predicted) { expect(here.totalDays, `${id} predicted cycle ${here.start}..${here.end}`).toBeGreaterThanOrEqual(15); expect(here.totalDays).toBeLessThanOrEqual(45); }
        // A cycle starts on a payday you typed in, or (predicted) on a weekday.
        expect(paydays.includes(here.start) || !weekend(here.start), `${id} cycle ${here.start} starts on a payday or a weekday`).toBe(true);
      }
      for (const p of paydays) expect(cycleFor(p, paydays, usual).start, `${id} payday ${p} starts its cycle`).toBe(p);
      // A predicted payday is never at a weekend and never more than the usual day.
      const pred = predictPayday(from, usual);
      expect(weekend(pred)).toBe(false);
      expect(+pred.slice(8, 10)).toBeLessThanOrEqual(usual);

      // 2. Spending, some of it counted towards a different cycle on purpose (cycle_date), adds up per cycle and
      //    across all cycles to the reference, with nothing lost or counted twice.
      const w = world({ start: from });
      const end = addDays(from, span - 1);
      for (let k = 0; k < r.int(5, 120); k++) {
        const t = w.spend(r.pick(SPENDING), r.date(from, span - 1), r.pence(1, 20000), r.pick(CATEGORIES).id, r.chance(0.1) ? { row: { cycle_date: r.date(from, span - 1) } } : {});
        if (t.cycle_date) w.events.find((e) => e.txId === t.id).cycleDate = t.cycle_date;
        if (r.chance(0.05)) w.income('bank', r.date(from, span - 1), r.int(100000, 300000));
      }
      const txs = enriched(w);
      const list = cycleList(paydays, from, end, usual);
      for (let i = 1; i < list.length; i++) expect(list[i - 1].start, `${id} cycleList is contiguous`).toBe(addDays(list[i].end, 1));
      expect(list[list.length - 1].start <= from).toBe(true);
      let sum = 0;
      for (const cy of list) {
        const inside = txs.filter((t) => { const d = t.cycle_date || t.date; return d >= cy.start && d <= cy.end; });
        const s = summarise(inside);
        const ref = spendRef(w, cy.start, cy.end);
        expect(nonZero(s.byBucket), `${id} ${cy.start} by bucket`).toEqual(ref.byBucket);
        expect(s.netSpent).toBe(ref.netSpent);
        sum += s.netSpent;
      }
      expect(sum, `${id} every line counted in exactly one cycle`).toBe(spendRef(w).netSpent);

      // 3. Budgets for the current cycle: safe to spend and rollover, against the reference arithmetic.
      const today = r.date(from, span - 1);
      const cy = cycleFor(today, paydays, usual);
      const spent = nonZero(summarise(txs.filter((t) => { const d = t.cycle_date || t.date; return d >= cy.start && d <= cy.end; })).byBucket);
      const budgets = Object.fromEntries(['Essentials', 'Groceries', 'Fun'].filter(() => r.chance(0.8)).map((b) => [b, r.int(0, 80000)]));
      const bills = Array.from({ length: r.int(0, 4) }, () => ({ amount_pence: r.int(100, 20000), paid: r.chance(0.5) }));
      const reserve = r.chance(0.5) ? r.int(0, 50000) : 0;
      const safe = safeToSpend({ cycle: cy, today, budgets, spentByBucket: spent, bills, reserve });
      const left = Object.entries(budgets).reduce((a, [b, v]) => a + v - (spent[b] || 0), 0);
      const due = bills.filter((b) => !b.paid).reduce((a, b) => a + b.amount_pence, 0);
      const raw = left - due - reserve;
      expect(safe.total, `${id} safe to spend`).toBe(Math.max(0, raw));
      expect(safe.short).toBe(raw < 0 ? -raw : 0);
      expect(safe.daysLeft).toBe(dayDiff(today, cy.end) + 1);
      expect(safe.perDay * safe.daysLeft).toBeLessThanOrEqual(safe.total); // never more per day than there is
      expect(safe.lines.reduce((a, l) => a + l.pence, 0)).toBe(raw);
      const lastBudgets = Object.fromEntries(Object.keys(budgets).map((b) => [b, r.int(0, 60000)]));
      const lastSpent = Object.fromEntries(Object.keys(budgets).map((b) => [b, r.int(0, 90000)]));
      const leftover = Object.fromEntries(Object.keys(budgets).map((b) => [b, r.pick(['rollover', 'sweep'])]));
      const eff = effectiveBudgets(budgets, lastBudgets, lastSpent, leftover);
      for (const [b, v] of Object.entries(budgets)) {
        const carried = leftover[b] === 'rollover' && lastBudgets[b] ? Math.max(0, lastBudgets[b] - lastSpent[b]) : 0;
        expect(eff[b], `${id} ${b} rollover`).toEqual({ budget: v, carried, total: v + carried });
        const p = pace(v, spent[b] || 0, cy);
        expect(p.expected).toBeGreaterThanOrEqual(0);
        expect(p.expected).toBeLessThanOrEqual(v);
      }

      // 4. Bills fall on exactly the right days of the cycle (the 31st on the last day of shorter months).
      const anchor = r.date(from, 60);
      const cadence = r.pick(['monthly', 'weekly', 'quarterly', 'yearly']);
      const bill = { next_date: anchor, cadence };
      const day = +anchor.slice(8, 10);
      const isBillDay = (d) => {
        if (cadence === 'weekly') return dayDiff(anchor, d) % 7 === 0;
        const y = +d.slice(0, 4); const m = +d.slice(5, 7);
        if (+d.slice(8, 10) !== Math.min(day, daysInMonth(y, m))) return false;
        const am = +anchor.slice(5, 7);
        return cadence === 'monthly' || (cadence === 'yearly' ? m === am : (m - am + 12) % 3 === 0);
      };
      const expected = [];
      for (let d = cy.start; d <= cy.end; d = addDays(d, 1)) if (isBillDay(d)) expected.push(d);
      expect(billDates(bill, cy), `${id} ${cadence} bill from ${anchor} in ${cy.start}..${cy.end}`).toEqual(expected);

      // 5. Real salary dates before the first payday you typed in become cycle starts too.
      const entered = paydays.slice(-2);
      const found = detectPaydays(txs, entered);
      expect(found.slice().sort()).toEqual(found);
      for (const p of entered) expect(found).toContain(p);
    });
  }
});
