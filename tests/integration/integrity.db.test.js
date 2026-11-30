// Real-database tests from the quality audit, in the separate TEST Supabase project (made-up data only, skipped
// until .env.test.local exists). They prove what the fake database can't: Row Level Security for reading,
// adding, changing and deleting, duplicate protection, and how linked rows behave when one is deleted.
// Every row a test creates is removed again at the end.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import { configured, notConfiguredReason, signedIn, assertOnlyTestData } from './test-db.js';

const run = `qa-${Date.now()}`;
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
if (!configured) console.warn(notConfiguredReason);

describe.skipIf(!configured)('real database: integrity and isolation', () => {
  let A; let B; let bank; let card; let bAcc;
  const txIds = [];
  const people = [];

  beforeAll(async () => {
    A = await signedIn('A');
    B = await signedIn('B');
    await assertOnlyTestData(A.client);
    await assertOnlyTestData(B.client);
    const made = await A.client.from('accounts').insert([{ name: `TEST QA Bank ${run}`, type: 'current' }, { name: `TEST QA Card ${run}`, type: 'credit_card' }]).select('id, name, type');
    if (made.error) throw made.error;
    [bank, card] = [made.data.find((a) => a.type === 'current'), made.data.find((a) => a.type === 'credit_card')];
    const mine = await B.client.from('accounts').insert({ name: `TEST QA B ${run}`, type: 'current' }).select('id').single();
    if (mine.error) throw mine.error;
    bAcc = mine.data;
  });

  afterAll(async () => {
    if (!A) return;
    if (txIds.length) await A.client.from('transactions').delete().in('id', txIds);
    await B.client.from('transactions').delete().eq('account_id', bAcc?.id ?? '00000000-0000-0000-0000-000000000000');
    await B.client.from('transactions').delete().like('raw_description', `%${run}%`);
    for (const a of [bank, card]) if (a) await A.client.from('accounts').delete().eq('id', a.id);
    if (bAcc) await B.client.from('accounts').delete().eq('id', bAcc.id);
    for (const p of people) await A.client.from('people').delete().eq('id', p);
  });

  const add = async (row) => {
    const id = crypto.randomUUID();
    const res = await A.client.from('transactions').insert({ id, status: 'reviewed', source: 'manual', fingerprint: `manual|${id}`, date: today, ...row }).select('id, transfer_pair_id').single();
    if (!res.error) txIds.push(id);
    return res;
  };

  it('the same bank line can’t be saved twice (fingerprint), and a re-import skips it quietly', async () => {
    const fp = `qa|${run}|line`;
    const first = await add({ account_id: bank.id, amount_pence: -320, kind: 'spend', raw_description: `TEST COFFEE ${run}`, fingerprint: fp });
    expect(first.error).toBeNull();
    const again = await A.client.from('transactions').insert({ account_id: bank.id, date: today, amount_pence: -320, kind: 'spend', raw_description: 'dup', fingerprint: fp, status: 'reviewed' });
    expect(again.error?.code).toBe('23505');
    const upsert = await A.client.from('transactions').upsert([{ account_id: bank.id, date: today, amount_pence: -320, kind: 'spend', raw_description: 'dup', fingerprint: fp, status: 'needs_review' }], { onConflict: 'user_id,fingerprint', ignoreDuplicates: true }).select('id');
    expect(upsert.error).toBeNull();
    expect(upsert.data).toEqual([]);
    const { data } = await A.client.from('transactions').select('id').eq('fingerprint', fp);
    expect(data).toHaveLength(1);
  });

  it('the database refuses nonsense the app also refuses: an unknown kind, an IOU of £0', async () => {
    const bad = await A.client.from('transactions').insert({ account_id: bank.id, date: today, amount_pence: -100, kind: 'gift', raw_description: 'x', fingerprint: `qa|${run}|bad`, status: 'reviewed' });
    expect(bad.error).not.toBeNull();
    const t = await add({ account_id: bank.id, amount_pence: -1000, kind: 'spend', raw_description: `TEST SHOP ${run}` });
    const p = await A.client.from('people').insert({ name: `TEST Pal ${run}` }).select('id').single();
    people.push(p.data.id);
    const zero = await A.client.from('splits').insert({ transaction_id: t.data.id, person_id: p.data.id, amount_pence: 0 });
    expect(zero.error).not.toBeNull();
  });

  it('deleting a repayment reopens the IOU it cleared (what the app now shows straight away)', async () => {
    const buy = await add({ account_id: bank.id, amount_pence: -6000, kind: 'spend', raw_description: `TEST DINNER ${run}` });
    const p = await A.client.from('people').insert({ name: `TEST Mate ${run}` }).select('id').single();
    people.push(p.data.id);
    const s = await A.client.from('splits').insert({ transaction_id: buy.data.id, person_id: p.data.id, amount_pence: 3000 }).select('id').single();
    const back = await add({ account_id: bank.id, amount_pence: 3000, kind: 'repayment', raw_description: `TEST Mate paid back ${run}` });
    await A.client.from('splits').update({ settled_by_transaction_id: back.data.id }).eq('id', s.data.id);
    await A.client.from('transactions').delete().eq('id', back.data.id);
    const { data } = await A.client.from('splits').select('settled_by_transaction_id, amount_pence').eq('id', s.data.id).single();
    expect(data).toEqual({ settled_by_transaction_id: null, amount_pence: 3000 });
  });

  it('deleting one half of a move leaves the other half unlinked, never pointing at nothing', async () => {
    const o = await add({ account_id: bank.id, amount_pence: -5000, kind: 'transfer', raw_description: `TEST Card repayment ${run}` });
    const i = await add({ account_id: card.id, amount_pence: 5000, kind: 'transfer', raw_description: `TEST Card repayment ${run}` });
    await A.client.from('transactions').update({ transfer_pair_id: i.data.id }).eq('id', o.data.id);
    await A.client.from('transactions').update({ transfer_pair_id: o.data.id }).eq('id', i.data.id);
    await A.client.from('transactions').delete().eq('id', i.data.id);
    const { data } = await A.client.from('transactions').select('transfer_pair_id').eq('id', o.data.id).single();
    expect(data.transfer_pair_id).toBeNull();
  });

  it('an account with transactions can’t be deleted by accident (its history would go with it)', async () => {
    await add({ account_id: bank.id, amount_pence: -100, kind: 'spend', raw_description: `TEST KEEP ${run}` });
    const del = await A.client.from('accounts').delete().eq('id', bank.id).select('id');
    expect(del.error).not.toBeNull();
    const { data } = await A.client.from('accounts').select('id').eq('id', bank.id);
    expect(data).toHaveLength(1);
  });

  it('Row Level Security: another user can’t read, add to, change or delete your rows', async () => {
    const t = await add({ account_id: bank.id, amount_pence: -777, kind: 'spend', raw_description: `TEST PRIVATE ${run}` });
    for (const table of ['transactions', 'accounts', 'balance_snapshots', 'splits', 'people', 'settings', 'categories', 'buckets', 'import_batches']) {
      const seen = await B.client.from(table).select('*').eq('user_id', A.user.id).limit(5);
      expect(seen.data ?? [], `user B reading user A's ${table}`).toEqual([]);
    }
    const upd = await B.client.from('transactions').update({ amount_pence: -1 }).eq('id', t.data.id).select('id');
    expect(upd.data ?? []).toEqual([]);
    const del = await B.client.from('transactions').delete().eq('id', t.data.id).select('id');
    expect(del.data ?? []).toEqual([]);
    const forged = await B.client.from('transactions').insert({ user_id: A.user.id, account_id: bAcc.id, date: today, amount_pence: -1, kind: 'spend', raw_description: `forged ${run}`, fingerprint: `qa|${run}|forged`, status: 'reviewed' });
    expect(forged.error, 'B can’t write a row as A').not.toBeNull();
    const { data } = await A.client.from('transactions').select('amount_pence').eq('id', t.data.id).single();
    expect(data.amount_pence).toBe(-777);
  });

  it('signed out, nothing can be read at all', async () => {
    const env = Object.fromEntries(fs.readFileSync('.env.test.local', 'utf8').split(/\r?\n/).filter((l) => /^\s*[A-Z_]+=/.test(l)).map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, '')]; }));
    const anon = createClient(env.TEST_SUPABASE_URL, env.TEST_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
    for (const table of ['transactions', 'accounts', 'splits', 'balance_snapshots']) {
      const r = await anon.from(table).select('id').limit(1);
      expect(r.data ?? [], `signed out: ${table}`).toEqual([]);
    }
  });

  it('known limit: another user can point their own row at your account id (it stays invisible to you)', async () => {
    // Recorded for the audit: Row Level Security checks whose row it is, not whose account it points at. The id
    // is a random UUID nobody else knows, and the row is never visible to you, so this is low risk. Closing it
    // needs a database change (see docs/QA.md), so this test documents the current behaviour.
    const r = await B.client.from('transactions').insert({ account_id: bank.id, date: today, amount_pence: -1, kind: 'spend', raw_description: `TEST cross ${run}`, fingerprint: `qa|${run}|cross`, status: 'reviewed' }).select('id');
    console.log(`[audit] another user's row pointing at your account: ${r.error ? `refused (${r.error.code})` : 'allowed'}`);
    const mineSeen = await A.client.from('transactions').select('id').like('raw_description', `TEST cross ${run}`);
    expect(mineSeen.data).toEqual([]);
    if (!r.error) await B.client.from('transactions').delete().eq('id', r.data[0].id);
  });
});
