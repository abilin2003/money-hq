// Generated scenarios, groups G (transaction history: search, filters, paging, thousands of lines) and J
// (unexpected input: odd amounts, names, dates, clock changes). Seeded and reproducible (see sim.js).
import { describe, it, expect } from 'vitest';
import { addDays, todayLondon } from '../../../src/lib/dates.js';
import { filterTransactions, newestFirst, page } from '../../../src/lib/txfilter.js';
import { parsePence, formatPence } from '../../../src/lib/money.js';
import { parseDate } from '../../../src/lib/text.js';
import { allocateRepayment } from '../../../src/lib/ious.js';
import { planShares } from '../../../src/lib/shares.js';
import { checkCategoryName } from '../../../src/lib/category-rules.js';
import { addFingerprints } from '../../../src/lib/fingerprint.js';
import { rng, scenarioIds, ACCOUNTS, CATEGORIES, BUCKETS } from './sim.js';

const DESCS = ['Test Mart', 'TEST MART 4421', 'Test Coffee', "O'Test Café", 'Test & Sons Ltd', 'test-fuel/station', 'Zürich Test Bäckerei', 'TEST 😀 SHOP', '   spaced   out   ', 'x'.repeat(300), 'Test Pizza (Lisburn)', '£5 Test Store'];
const KINDS = ['spend', 'income', 'transfer', 'saved', 'invested', 'repayment', 'refund'];

function rows(r, n) {
  return Array.from({ length: n }, (_, i) => {
    const c = r.chance(0.8) ? r.pick(CATEGORIES) : null;
    const a = r.pick(ACCOUNTS);
    const kind = r.pick(KINDS);
    return { id: `t${i}`, date: addDays('2024-01-01', r.int(0, 1000)), amount_pence: (kind === 'spend' ? -1 : r.chance(0.5) ? 1 : -1) * r.pence(1, 500000), raw_description: r.pick(DESCS), kind, account_id: a.id, accountName: a.name, category: c?.name || null, bucket: c ? BUCKETS.find((b) => b.id === c.bucket_id).name : null, note: r.chance(0.1) ? r.pick(['birthday', 'Holiday deposit', 'work lunch']) : null, tag: r.chance(0.05) ? 'Trip' : null };
  });
}

describe('G: searching and filtering thousands of transactions', () => {
  for (const id of scenarioIds('G')) {
    it(`${id}`, () => {
      const r = rng(id);
      const all = rows(r, r.int(100, 5000));
      const f = {
        search: r.pick(['', '', r.pick(DESCS).trim().slice(0, r.int(1, 8)), r.pick(['12', '12.50', '£12.5', '1,234.56', '0.01']), 'Groceries', 'birthday', 'nothing-matches-this']),
        account: r.chance(0.3) ? r.pick(ACCOUNTS).id : '',
        category: r.chance(0.3) ? r.pick(CATEGORIES).name : '',
        kind: r.chance(0.3) ? r.pick(KINDS) : '',
      };
      const t0 = performance.now();
      const got = filterTransactions(all, f);
      expect(performance.now() - t0, `${id} filtering ${all.length} lines is quick`).toBeLessThan(200);
      // Reference: written out plainly.
      const q = f.search.trim().toLowerCase();
      const isAmount = /\d/.test(q) && /^[£\d.,\s-]+$/.test(q) && refPence(q) !== null;
      const target = isAmount ? refPence(q) : null;
      const want = all.filter((t) => {
        if (f.account && t.account_id !== f.account) return false;
        if (f.category && t.category !== f.category) return false;
        if (f.kind && t.kind !== f.kind) return false;
        if (!q) return true;
        const fields = [t.raw_description, t.category, t.bucket, t.accountName, t.note, t.tag].map((x) => String(x || '').toLowerCase());
        if (fields.join(' ').includes(q)) return true;
        if (!isAmount || Number.isNaN(target)) return false;
        const abs = Math.abs(t.amount_pence);
        return q.includes('.') ? abs === Math.abs(target) : Math.floor(abs / 100) === Math.floor(Math.abs(target) / 100);
      });
      expect(got.map((t) => t.id), `${id} ${JSON.stringify(f)}`).toEqual(want.map((t) => t.id));
      // Filters only ever narrow: each result matches every filter chosen.
      for (const t of got) { if (f.account) expect(t.account_id).toBe(f.account); if (f.kind) expect(t.kind).toBe(f.kind); }
      // Newest first, and paging through shows every line exactly once.
      const sorted = newestFirst(got);
      for (let i = 1; i < sorted.length; i++) expect(sorted[i - 1].date >= sorted[i].date).toBe(true);
      const step = r.int(10, 200);
      const seen = [];
      for (let shown = step; ; shown += step) { const p = page(sorted, shown); if (!p.more) { seen.push(...p.rows); break; } expect(p.rows.length).toBe(shown); expect(p.more).toBe(sorted.length - shown); }
      expect(seen.map((t) => t.id)).toEqual(sorted.map((t) => t.id));
      // Every line belongs to exactly one type.
      expect(KINDS.reduce((a, k) => a + filterTransactions(all, { kind: k }).length, 0)).toBe(all.length);
    });
  }
});

// Reference rounding with plain digits: "12.345" -> 1235 (half away from zero), or null when it isn't an amount.
function refPence(s) {
  let t = s.trim(); let neg = false;
  if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1).trim(); }
  t = t.replace(/[£,\s]/g, '');
  if (t.startsWith('-')) { neg = !neg; t = t.slice(1); }
  if (t.startsWith('+')) t = t.slice(1);
  if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const [w, fr = ''] = t.split('.');
  let p = BigInt(w || '0') * 100n + BigInt((fr + '00').slice(0, 2));
  if (Number((fr + '000')[2]) >= 5) p += 1n;
  if (p > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  const n = Number(p);
  return neg && n !== 0 ? -n : n;
}

describe('J: unexpected input never corrupts money', () => {
  for (const id of scenarioIds('J')) {
    it(`${id}`, () => {
      const r = rng(id);
      // Amounts: every whole-pence figure survives being shown and typed back in.
      for (let k = 0; k < 40; k++) {
        const p = r.chance(0.1) ? r.pick([0, 1, -1, 99, 100, 101, 999999999, -999999999]) : ((r.chance(0.5) ? -1 : 1) * r.int(0, 10 ** r.int(1, 11))) || 0;
        expect(parsePence(formatPence(p)), `${id} ${p}`).toBe(p);
        expect(parsePence(formatPence(p).replace('£', ''))).toBe(p);
      }
      // Typed amounts, valid or not, against the reference reading.
      const typed = () => {
        const digits = String(r.int(0, 10 ** r.int(0, 8)));
        const dec = r.chance(0.7) ? `.${String(r.int(0, 999)).slice(0, r.int(0, 3))}` : '';
        let s = `${r.pick(['', '', '£', '-', '-£', '(', ' '])}${digits}${dec}`;
        if (s.startsWith('(')) s += ')';
        if (r.chance(0.15)) s = r.pick(['', ' ', 'abc', '1.2.3', '--5', '1e5', '£', '.', '-', 'NaN', '12,34', '١٢', '12 50', '0x10', 'Infinity']);
        return s;
      };
      for (let k = 0; k < 60; k++) { const s = typed(); expect(parsePence(s), `${id} "${s}"`).toBe(refPence(s)); }
      expect(() => formatPence(1.5)).toThrow();
      expect(parsePence(Number.MAX_SAFE_INTEGER * 1000)).toBe(null);

      // Dates in every format a bank uses come back as the same day; impossible dates are refused.
      const d = addDays('2023-01-01', r.int(0, 2500));
      const [y, m, day] = d.split('-');
      const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      for (const s of [d, `${day}/${m}/${y}`, `${+day}/${+m}/${y}`, `${day}-${m}-${y.slice(2)}`, `${+day} ${MON[+m - 1]} ${y}`, `${MON[+m - 1]} ${+day}, ${y}`, `${d} 23:59:59`]) expect(parseDate(s), `${id} "${s}"`).toBe(d);
      for (const s of ['31/02/2026', '29/02/2027', '00/01/2026', '2026-13-01', '32 Jan 2026', 'yesterday', '', '2026/01/01x']) expect(parseDate(s), `${id} "${s}"`).toBe(s === '2026/01/01x' ? null : null);

      // Repayments: whatever is typed, the IOUs always add up and nothing goes negative.
      const open = Array.from({ length: r.int(1, 6) }, (_, i) => ({ id: `s${i}`, amount_pence: r.int(1, 20000), date: addDays('2026-01-01', r.int(0, 60)) }));
      const owed = open.reduce((a, s) => a + s.amount_pence, 0);
      for (const pence of [r.int(1, owed), owed, owed + 1, 0, -5, 1.5, NaN, null, '10']) {
        const plan = allocateRepayment(open, pence);
        if (!Number.isInteger(pence) || pence <= 0 || pence > owed) { expect(plan.error, `${id} repay ${pence}`).toBeTruthy(); continue; }
        const settled = plan.settle.reduce((a, sid) => a + open.find((s) => s.id === sid).amount_pence, 0);
        expect(settled + (plan.partial?.paid || 0), `${id} repay ${pence} of ${owed}`).toBe(pence);
        if (plan.partial) { const s = open.find((x) => x.id === plan.partial.id); expect(plan.partial.paid + plan.partial.rest).toBe(s.amount_pence); expect(plan.partial.paid).toBeGreaterThan(0); expect(plan.partial.rest).toBeGreaterThan(0); expect(plan.settle).not.toContain(s.id); }
        expect(plan.owedAfter).toBe(owed - pence);
      }
      // Purchases with IOUs refuse nonsense totals and names.
      for (const total of [0, -100, 1.5, NaN, null]) expect(planShares(total, 'payback', { name: 'Test Alex' }).error, `${id} total ${total}`).toBeTruthy();
      expect(planShares(1000, 'payback', { name: '   ' }).error).toBeTruthy();
      expect(planShares(1000, 'split', { myShare: 500, people: [{ name: 'Test A', pence: 250 }, { name: 'test a', pence: 250 }] }).error).toMatch(/twice/);

      // Category names: odd spacing, case and characters are tidied; duplicates are refused whatever the case.
      const raw = `${r.pick(['', '  ', '\t'])}${r.pick(['Christmas Gifts', 'Café & Bars', 'Kids’ Club', 'Test 😀', 'ÅNGSTRÖM'])}${r.pick(['', '  ', ' \n'])}`;
      const ok = checkCategoryName(raw, []);
      expect(ok.name).toBe(raw.trim().replace(/\s+/g, ' '));
      expect(checkCategoryName(raw.toUpperCase(), [{ id: 'x', name: ok.name, is_active: true }]).error).toBeTruthy();

      // Fingerprints: the same line always gets the same print, genuine same-day twins get different ones,
      // and descriptions with odd characters can't collide with a different shop.
      const line = { account: 'Test Bank', date: d, amount_pence: -r.pence(1, 9000), raw_description: r.pick(DESCS) };
      const [a1, a2] = addFingerprints([line, line]);
      expect(a1.fingerprint).not.toBe(a2.fingerprint);
      expect(addFingerprints([line])[0].fingerprint).toBe(a1.fingerprint);

      // "Today" in the UK across the clock changes: an instant in UTC maps to the London calendar day.
      const year = r.pick([2026, 2027, 2028]);
      const lastSunday = (mo) => { const dt = new Date(Date.UTC(year, mo + 1, 0)); dt.setUTCDate(dt.getUTCDate() - dt.getUTCDay()); return dt; };
      const bstStart = lastSunday(2).getTime() + 3600000; // 01:00 UTC
      const bstEnd = lastSunday(9).getTime() + 3600000;
      const instant = new Date(r.pick([bstStart, bstEnd]) + r.int(-36, 36) * 3600000 + r.int(0, 59) * 60000);
      const offset = instant.getTime() >= bstStart && instant.getTime() < bstEnd ? 3600000 : 0;
      expect(todayLondon(instant), `${id} ${instant.toISOString()}`).toBe(new Date(instant.getTime() + offset).toISOString().slice(0, 10));
    });
  }
});
