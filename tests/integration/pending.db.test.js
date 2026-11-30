// Real-database proof for the changes waiting for approval (supabase/pending), in the TEST project only. Each
// test checks whether its change has been applied there and is skipped (saying so) until it has. Made-up data,
// removed again at the end.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { configured, notConfiguredReason, signedIn, assertOnlyTestData } from './test-db.js';

const run = `pend-${Date.now()}`;
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
if (!configured) console.warn(notConfiguredReason);

describe.skipIf(!configured)('real database: changes waiting for approval', () => {
  let A; let B; let bank; let bAcc;
  const people = [];
  const applied = {};

  beforeAll(async () => {
    A = await signedIn('A');
    B = await signedIn('B');
    await assertOnlyTestData(A.client);
    await assertOnlyTestData(B.client);
    bank = (await A.client.from('accounts').insert({ name: `TEST Pending Bank ${run}`, type: 'current' }).select('id').single()).data;
    bAcc = (await B.client.from('accounts').insert({ name: `TEST Pending B ${run}`, type: 'current' }).select('id').single()).data;
    // Which changes are in the test project? (a missing function or column says not yet)
    applied.repay = !(await A.client.rpc('record_repayment', { p: {} })).error?.message?.match(/function|schema cache/i);
    applied.after = !(await A.client.from('transactions').select('after_balance_at').limit(1)).error;
    const probe = await B.client.from('transactions').insert({ account_id: bank.id, date: today, amount_pence: -1, kind: 'spend', raw_description: `TEST probe ${run}`, fingerprint: `pend|${run}|probe`, status: 'reviewed' }).select('id');
    applied.own = Boolean(probe.error);
    if (!probe.error) await B.client.from('transactions').delete().eq('id', probe.data[0].id);
    console.log(`[pending] applied in money-hq-test: QA-15 ${applied.own}, QA-07 ${applied.repay}, QA-09 ${applied.after}`);
  });

  afterAll(async () => {
    if (!A) return;
    await A.client.from('transactions').delete().eq('account_id', bank.id);
    await B.client.from('transactions').delete().like('raw_description', `%${run}%`);
    await A.client.from('accounts').delete().eq('id', bank.id);
    await B.client.from('accounts').delete().eq('id', bAcc.id);
    for (const p of people) await A.client.from('people').delete().eq('id', p);
  });

  const purchaseWithIou = async (name, total, owed, date = today) => {
    const t = await A.client.rpc('add_purchase_with_ious', { tx: { account_id: bank.id, date, amount_pence: -total, raw_description: `TEST buy ${run}` }, ious: [{ name, amount_pence: owed }] });
    if (t.error) throw t.error;
    const p = (await A.client.from('people').select('id').eq('name', name).single()).data;
    if (!people.includes(p.id)) people.push(p.id);
    return { tx: t.data, person: p.id };
  };
  const openOf = async (person) => (await A.client.from('splits').select('amount_pence, settled_by_transaction_id').eq('person_id', person)).data;

  it('QA-15: another user can’t add or move a row onto your account; your own rows work as before', async (ctx) => {
    if (!applied.own) return ctx.skip();
    const cross = await B.client.from('transactions').insert({ account_id: bank.id, date: today, amount_pence: -1, kind: 'spend', raw_description: `TEST cross ${run}`, fingerprint: `pend|${run}|x`, status: 'reviewed' });
    expect(cross.error).not.toBeNull();
    const snap = await B.client.from('balance_snapshots').insert({ account_id: bank.id, date: today, balance_pence: 1 });
    expect(snap.error).not.toBeNull();
    const mine = await B.client.from('transactions').insert({ account_id: bAcc.id, date: today, amount_pence: -1, kind: 'spend', raw_description: `TEST own ${run}`, fingerprint: `pend|${run}|own`, status: 'reviewed' }).select('id').single();
    expect(mine.error).toBeNull();
    const move = await B.client.from('transactions').update({ account_id: bank.id }).eq('id', mine.data.id).select('id');
    expect(move.error).not.toBeNull();
    const ok = await A.client.from('transactions').insert({ account_id: bank.id, date: today, amount_pence: -2, kind: 'spend', raw_description: `TEST mine ${run}`, fingerprint: `pend|${run}|a`, status: 'reviewed' });
    expect(ok.error).toBeNull();
  });

  it('QA-07: a repayment and the IOUs it clears are saved together, in parts, oldest first', async (ctx) => {
    if (!applied.repay) return ctx.skip();
    const name = `TEST Pal ${run}`;
    const first = await purchaseWithIou(name, 6000, 3000, '2026-01-01');
    await purchaseWithIou(name, 4000, 2000);
    const r = await A.client.rpc('record_repayment', { p: { person_id: first.person, amount_pence: 4000, account_id: bank.id, date: today, raw_description: `TEST paid back ${run}` } });
    expect(r.error).toBeNull();
    const s = await openOf(first.person);
    expect(s.filter((x) => !x.settled_by_transaction_id).reduce((a, x) => a + x.amount_pence, 0)).toBe(1000);
    expect(s.filter((x) => x.settled_by_transaction_id === r.data).reduce((a, x) => a + x.amount_pence, 0)).toBe(4000);
    const line = (await A.client.from('transactions').select('kind, amount_pence').eq('id', r.data).single()).data;
    expect(line).toEqual({ kind: 'repayment', amount_pence: 4000 });
  });

  it('QA-07: when any part fails, nothing is saved: no bank line, no IOU change', async (ctx) => {
    if (!applied.repay) return ctx.skip();
    const name = `TEST Mate ${run}`;
    const { person } = await purchaseWithIou(name, 5000, 5000);
    const before = await openOf(person);
    const count = async () => (await A.client.from('transactions').select('id', { count: 'exact', head: true }).eq('account_id', bank.id)).count;
    const lines = await count();
    for (const p of [
      { person_id: person, amount_pence: 6000, account_id: bank.id, date: today, raw_description: 'too much' }, // more than owed
      { person_id: person, amount_pence: 1000, account_id: '00000000-0000-4000-8000-0000000000ff', date: today, raw_description: 'no such account' }, // fails inside, after the checks
      ...(applied.own ? [{ person_id: person, amount_pence: 1000, account_id: bAcc.id, date: today, raw_description: 'someone else’s account' }] : []),
      { person_id: person, amount_pence: 1000, account_id: bank.id, date: 'not-a-date', raw_description: 'bad date' },
      { person_id: person, amount_pence: 1000, use_id: '00000000-0000-4000-8000-000000000000' },
    ]) {
      const r = await A.client.rpc('record_repayment', { p });
      expect(r.error, JSON.stringify(p)).not.toBeNull();
    }
    expect(await count()).toBe(lines);
    expect(await openOf(person)).toEqual(before);
    // Another user can't record a repayment against your IOUs.
    const other = await B.client.rpc('record_repayment', { p: { person_id: person, amount_pence: 1000, account_id: bAcc.id, date: today, raw_description: `TEST b ${run}` } });
    expect(other.error).not.toBeNull();
    expect(await openOf(person)).toEqual(before);
  });

  it('QA-09: the "after I checked" answer is stored on a line and on a purchase with IOUs', async (ctx) => {
    if (!applied.after) return ctx.skip();
    const at = new Date().toISOString();
    const t = await A.client.from('transactions').insert({ account_id: bank.id, date: today, amount_pence: -1000, kind: 'spend', raw_description: `TEST lunch ${run}`, fingerprint: `pend|${run}|l`, status: 'reviewed', after_balance_at: at }).select('after_balance_at').single();
    expect(Date.parse(t.data.after_balance_at)).toBe(Date.parse(at));
    const p = await A.client.rpc('add_purchase_with_ious', { tx: { account_id: bank.id, date: today, amount_pence: -2000, raw_description: `TEST dinner ${run}`, after_balance_at: at }, ious: [{ name: `TEST Diner ${run}`, amount_pence: 1000 }] });
    expect(p.error).toBeNull();
    people.push((await A.client.from('people').select('id').eq('name', `TEST Diner ${run}`).single()).data.id);
    const row = (await A.client.from('transactions').select('after_balance_at').eq('id', p.data).single()).data;
    expect(Date.parse(row.after_balance_at)).toBe(Date.parse(at));
    const old = (await A.client.from('transactions').select('after_balance_at').eq('account_id', bank.id).like('raw_description', 'TEST buy%').limit(1)).data;
    for (const x of old) expect(x.after_balance_at).toBeNull(); // existing lines untouched
  });
});
