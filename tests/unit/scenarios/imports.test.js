// Generated scenarios, group H: bank statement imports and reconciliation. Seeded and reproducible (sim.js).
// Synthetic statements are written in each supported format (Ulster Bank, Monzo, Revolut statement and the
// Revolut app export), imported in overlapping batches the way the Import screen saves them, alongside entries
// typed in by hand beforehand. Every real bank line must end up in Money HQ exactly once: never lost, never
// doubled, and a typed entry is linked or offered as a match, not silently duplicated.
import { describe, it, expect } from 'vitest';
import { addDays } from '../../../src/lib/dates.js';
import { buildImportPlan, bankRecord } from '../../../src/lib/import/plan.js';
import { prepareRules } from '../../../src/lib/import/classify.js';
import { parseBankFile } from '../../../src/lib/import/parse.js';
import { normaliseDescription } from '../../../src/lib/fingerprint.js';
import { balanceNow } from '../../../src/lib/position.js';
import { rng, scenarioIds } from './sim.js';

const rules = prepareRules([]);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const uk = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const longDay = (iso) => `${+iso.slice(8, 10)} ${MON[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}`;
const money = (p) => (Math.abs(p) / 100).toFixed(2);
const q = (s) => (/[",]/.test(s) ? `"${String(s).replace(/"/g, '""')}"` : s);

// A statement file for one account and date range, in that bank's own layout.
function statement(format, lines, n) {
  const rows = lines.map((l, i) => {
    if (format === 'ulster') return [uk(l.date), l.amount < 0 ? 'POS' : 'CR', q(l.desc), l.amount < 0 ? money(l.amount) : '', l.amount > 0 ? money(l.amount) : '', '0.00'].join(',');
    if (format === 'monzo') return [`tx_${n}_${i}_${l.uid}`, uk(l.date), '10:00:00', 'Card payment', q(l.desc), '', 'Shopping', (l.amount / 100).toFixed(2), 'GBP'].join(',');
    if (format === 'revolut') return [longDay(l.date), q(l.desc), l.amount < 0 ? money(l.amount) : '', l.amount > 0 ? money(l.amount) : '', '0.00', 'Account transactions'].join(',');
    return ['CARD_PAYMENT', 'Current', `${l.date} 09:${String(i % 60).padStart(2, '0')}:00`, `${l.date} 10:00:00`, q(l.desc), (l.amount / 100).toFixed(2), '0.00', 'GBP', 'COMPLETED', '0.00'].join(',');
  });
  const header = { ulster: 'Date,Type,Description,Paid out,Paid in,Balance', monzo: 'Transaction ID,Date,Time,Type,Name,Emoji,Category,Amount,Currency', revolut: 'Date,Description,Money out,Money in,Balance,Section', app: 'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance' }[format];
  return [header, ...rows].join(format === 'monzo' ? '\n' : '\r\n');
}
const ACCOUNT = { ulster: 'Ulster Bank', monzo: 'Monzo savings', revolut: 'Revolut', app: 'Revolut' };
const SHOPS = ['TEST COFFEE BAR', 'TEST MART 4421', 'TEST FUEL STN', 'TEST DINER', 'TEST BOOKS & CO', 'TEST "QUOTED" SHOP', 'TEST CAFÉ, LISBURN'];
const keyOf = (account, date, amount, desc) => `${account}|${date}|${amount}|${normaliseDescription(desc)}`;

describe('H: statement imports: every bank line exactly once', () => {
  for (const id of scenarioIds('H')) {
    it(`${id}`, () => {
      const r = rng(id);
      const format = r.pick(['ulster', 'monzo', 'revolut', 'app']);
      const account = ACCOUNT[format];
      const start = '2026-03-01';
      const days = r.int(20, 75);
      // The truth: the lines the bank really has. Habits repeat: the same coffee, same price, day after day.
      const truth = [];
      let uid = 0;
      for (let d = 0; d < days; d++) {
        const date = addDays(start, d);
        for (let k = 0; k < r.int(0, 4); k++) {
          const habit = r.chance(0.35);
          const desc = habit ? 'TEST COFFEE BAR' : r.pick(SHOPS);
          const amount = habit ? -320 : r.chance(0.08) ? r.pence(1, 5000) : -r.pence(1, 30000);
          truth.push({ date, desc, amount, uid: uid++ });
          if (r.chance(0.04)) truth.push({ date, desc, amount, uid: uid++ }); // a genuine second identical line
        }
      }
      // Some of them typed in by hand first (as you go), sometimes a day out.
      let n = 0;
      const store = [];
      const manualFor = new Map();
      for (const l of truth) {
        if (!r.chance(0.3)) continue;
        const t = { id: `m-${++n}`, account, date: addDays(l.date, r.pick([0, 0, 0, 1, -1])), amount_pence: l.amount, raw_description: l.desc.toLowerCase(), fingerprint: `manual|m-${n}`, source: 'manual', archived: false, status: 'reviewed', bank: null };
        store.push(t);
        manualFor.set(t.id, l);
      }
      // Statements, each overlapping the last by a few days (or not at all), imported one at a time.
      const cuts = [];
      for (let d = 0; d < days;) { const len = r.int(5, 35); const from = Math.max(0, d - r.int(0, 6)); cuts.push([from, Math.min(days - 1, d + len - 1)]); d += len; }
      cuts.forEach(([a, b], i) => {
        const lines = truth.filter((l) => l.date >= addDays(start, a) && l.date <= addDays(start, b));
        if (!lines.length) return;
        const plan = buildImportPlan([{ name: `${format}-${i}.csv`, text: statement(format, lines, i) }], rules, store);
        expect(plan.files[0].error, `${id} file ${i} reads`).toBeUndefined();
        expect(plan.files[0].rows).toBe(lines.length);
        const now = `2026-06-0${(i % 9) + 1}T12:00:00Z`;
        for (const row of plan.rows.filter((x) => !x.duplicate)) {
          expect(row.status, `${id} a new line is never approved without you`).toBe('needs_review');
          store.push({ id: `i-${++n}`, account: row.account, date: row.date, amount_pence: row.amount_pence, raw_description: row.raw_description, fingerprint: row.fingerprint, source: `import:${plan.files[0].bank}`, archived: false, status: row.status, bank: bankRecord(row, row.file, now), review: row.review });
        }
        for (const l of plan.links) { const t = store.find((x) => x.id === l.id); t.bank = bankRecord(l.row, l.row.file, now); }
        // Importing exactly the same file again adds nothing.
        const again = buildImportPlan([{ name: `${format}-${i}-again.csv`, text: statement(format, lines, i) }], rules, store);
        expect(again.counts.new + again.counts.linked, `${id} file ${i} imported twice`).toBe(0);
      });

      // Every real line is represented exactly once (by an imported line or by your linked entry).
      const want = new Map();
      for (const l of truth) { const k = keyOf(account, l.date, l.amount, l.desc); want.set(k, (want.get(k) || 0) + 1); }
      const got = new Map();
      for (const t of store.filter((x) => x.bank)) { const k = keyOf(t.bank.account, t.bank.date, t.bank.amount_pence, t.bank.description); got.set(k, (got.get(k) || 0) + 1); }
      const wrong = [...new Set([...want.keys(), ...got.keys()])].filter((k) => (want.get(k) || 0) !== (got.get(k) || 0)).map((k) => `${k}: bank has ${want.get(k) || 0}, Money HQ has ${got.get(k) || 0}`);
      expect(wrong, `${id} (${format}) lines lost or doubled`).toEqual([]);

      // A typed entry whose line was imported is linked, or the imported line asks whether it's the same one.
      for (const m of store.filter((x) => x.source === 'manual')) {
        const asked = store.some((x) => x.review?.match_ids?.includes(m.id));
        const l = manualFor.get(m.id);
        const covered = cuts.some(([a, b]) => l.date >= addDays(start, a) && l.date <= addDays(start, b));
        if (covered && Math.abs(new Date(m.date) - new Date(l.date)) <= 86400000) expect(Boolean(m.bank) || asked, `${id} entry ${m.id} (${m.date} ${m.amount_pence}) is linked or offered as a match`).toBe(true);
      }

      // Lines waiting in the inbox don't move the balance; approving them does, once each.
      const acc = { id: account, name: account, type: 'current' };
      const snaps = [{ account_id: account, date: addDays(start, -5), balance_pence: 100000 }];
      const asTx = (s) => ({ ...s, account_id: s.account });
      const before = balanceNow(acc, snaps, store.map(asTx), addDays(start, days));
      const manualSum = store.filter((x) => x.source === 'manual').reduce((a, x) => a + x.amount_pence, 0);
      expect(before.pence, `${id} pending lines aren't counted`).toBe(100000 + manualSum);
    });
  }
});

describe('H: a Revolut app export after the statement for the same days adds nothing', () => {
  for (const id of scenarioIds('Hx', Math.max(5, Math.round(Number(process.env.MHQ_SCENARIOS || 50) / 5)))) {
    it(`${id}`, () => {
      const r = rng(id);
      const lines = Array.from({ length: r.int(1, 40) }, (_, i) => ({ date: addDays('2026-04-01', r.int(0, 20)), desc: r.pick(SHOPS), amount: -r.pence(1, 9000), uid: i }));
      const store = [];
      let n = 0;
      for (const [fmt, name] of [['revolut', 'statement.csv'], ['app', 'app-export.csv']]) {
        const plan = buildImportPlan([{ name, text: statement(fmt, lines, 0) }], rules, store);
        for (const row of plan.rows.filter((x) => !x.duplicate)) store.push({ id: `i-${++n}`, account: row.account, date: row.date, amount_pence: row.amount_pence, raw_description: row.raw_description, fingerprint: row.fingerprint, source: `import:${plan.files[0].bank}`, archived: false, status: row.status, bank: bankRecord(row, name) });
      }
      expect(store.length, `${id} the same ${lines.length} lines from two exports`).toBe(lines.length);
    });
  }
});

describe('H: broken or unexpected files never crash the import or invent lines', () => {
  for (const id of scenarioIds('Hb')) {
    it(`${id}`, () => {
      const r = rng(id);
      const lines = Array.from({ length: r.int(0, 15) }, (_, i) => ({ date: addDays('2026-05-01', r.int(0, 30)), desc: r.pick(SHOPS), amount: r.chance(0.5) ? -r.pence(1, 9000) : r.pence(1, 9000), uid: i }));
      let text = statement(r.pick(['ulster', 'monzo', 'revolut', 'app']), lines, 0);
      const damage = r.pick(['truncate', 'garbage', 'nodate', 'badamount', 'empty', 'header', 'semicolon', 'bom', 'none']);
      if (damage === 'truncate') text = text.slice(0, r.int(0, text.length));
      if (damage === 'garbage') text = text.replace(/[0-9]/g, (d) => (r.chance(0.1) ? 'x' : d));
      if (damage === 'nodate') text = text.replace(/\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2}/, 'sometime');
      if (damage === 'badamount') text = text.replace(/\d+\.\d{2}/, '12..3');
      if (damage === 'empty') text = r.pick(['', '\n\n', 'Date,Description,Amount']);
      if (damage === 'header') text = text.replace(/^[^\r\n]*/, 'Foo,Bar,Baz');
      if (damage === 'semicolon') text = text.replace(/,/g, ';');
      if (damage === 'bom') text = `﻿${text}`;
      let parsed = null;
      try { parsed = parseBankFile(text); } catch (err) { expect(err.message.length, `${id} a friendly message`).toBeGreaterThan(10); }
      if (parsed) {
        for (const row of parsed.rows) {
          expect(row.date, `${id} ${damage}: real dates only`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
          expect(Number.isInteger(row.amount_pence) && row.amount_pence !== 0, `${id} ${damage}: whole, non-zero pence`).toBe(true);
          expect(typeof row.raw_description).toBe('string');
        }
        expect(parsed.rows.length).toBeLessThanOrEqual(lines.length);
      }
      const plan = buildImportPlan([{ name: 'x.csv', text }], rules, []);
      expect(plan.files).toHaveLength(1);
      if (plan.files[0].error) expect(plan.rows).toHaveLength(0);
    });
  }
});
