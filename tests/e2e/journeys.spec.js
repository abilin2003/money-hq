// Everyday journeys from the quality audit, end to end in the browser against the fake database (made-up data
// only), at laptop and phone sizes. Each one checks what was saved, what every page shows, and that it all
// survives a reload. QA-nn refers to the findings in docs/QA.md.
import fs from 'node:fs';
import { test, expect, signIn, fakeState, failNext, FAKE, IDS } from './helpers.js';

const seed = (data) => fetch(`${FAKE}/__test/seed`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
const tx = (id, account_id, amount_pence, raw_description, more = {}) => ({ id, account_id, date: today, amount_pence, raw_description, kind: 'spend', status: 'reviewed', source: 'manual', fingerprint: `manual|${id}`, ...more });
const figure = async (page, id) => { await page.goto(`/#account/${id}`); return page.locator('.acct-head .pos-figure'); };
const netWorth = async (page) => { await page.goto('/#wealth'); return page.locator('.page-head p').first(); };
// Seeded: bank £2,000, spending £300, ISA £6,000, card £0 owed, pension not entered: £8,300.

test.describe('money moving between your accounts', () => {
  test('a move from the bank to the ISA changes both balances, not net worth, and is neither spending nor income', async ({ page }) => {
    await signIn(page);
    await expect(await netWorth(page)).toContainText('£8,300.00');
    await page.goto('/#add');
    await page.getByRole('button', { name: 'Move', exact: true }).click();
    await page.getByLabel('Amount', { exact: true }).fill('300');
    await page.getByLabel('From account', { exact: true }).selectOption({ label: 'Test Bank' });
    await page.getByLabel('To account', { exact: true }).selectOption({ label: 'Test Cash ISA' });
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(async () => (await fakeState()).transactions.filter((t) => t.transfer_pair_id).length).toBe(2);
    await expect(page).not.toHaveURL(/#add/); // the app moves on after saving
    const db = await fakeState();
    expect(db.transactions.map((t) => [t.kind, t.amount_pence]).sort()).toEqual([['transfer', -30000], ['transfer', 30000]]);
    expect(db.transactions[0].transfer_pair_id).toBe(db.transactions[1].id);
    await expect(await figure(page, IDS.bank)).toHaveText('£1,700.00');
    await expect(await figure(page, IDS.isa)).toHaveText('£6,300.00');
    await expect(await netWorth(page)).toContainText('£8,300.00');
    await page.reload();
    await expect(await figure(page, IDS.bank)).toHaveText('£1,700.00', { timeout: 15_000 });
  });

  test('the pension can receive a contribution, but is never offered to pay from', async ({ page }) => {
    await signIn(page);
    await page.goto('/#add');
    await page.getByRole('button', { name: 'Move', exact: true }).click();
    expect(await page.getByLabel('From account', { exact: true }).locator('option').allTextContents()).not.toContain('Test Pension');
    expect(await page.getByLabel('To account', { exact: true }).locator('option').allTextContents()).toContain('Test Pension');
  });
});

test.describe('the credit card', () => {
  test('QA-01: a refund onto the card lowers what you owe, everywhere', async ({ page }) => {
    await seed({ transactions: [tx('61000000-0000-4000-8000-000000000001', IDS.card, -5000, 'Test Store', { category_id: IDS.catClothes }), tx('61000000-0000-4000-8000-000000000002', IDS.card, 2000, 'Test Store refund', { kind: 'refund', category_id: IDS.catClothes })] });
    await signIn(page);
    await expect(await figure(page, IDS.card)).toHaveText('£30.00'); // £50 bought, £20 back
    await expect(await netWorth(page)).toContainText('£8,270.00');
  });

  test('QA-02: paying off more than you owe shows the card in credit, and net worth includes it', async ({ page }) => {
    await seed({ transactions: [
      tx('61000000-0000-4000-8000-000000000003', IDS.bank, -10000, 'Test Card repayment', { kind: 'transfer', transfer_pair_id: '61000000-0000-4000-8000-000000000004' }),
      tx('61000000-0000-4000-8000-000000000004', IDS.card, 10000, 'Test Card repayment', { kind: 'transfer', transfer_pair_id: '61000000-0000-4000-8000-000000000003' }),
    ] });
    await signIn(page);
    await page.goto(`/#account/${IDS.card}`);
    await expect(page.locator('.acct-head .m-label')).toContainText('Card in credit');
    await expect(page.locator('.acct-head .pos-figure')).toHaveText('£100.00');
    await expect(await netWorth(page)).toContainText('£8,300.00'); // moved, not spent
  });
});

test.describe('typing in balances', () => {
  test('QA-06: Wealth → Update balances keeps an overdrawn balance negative', async ({ page }) => {
    await signIn(page);
    await page.goto('/#wealth');
    await page.locator('#update').getByLabel(/Test Spending/).fill('-45.50');
    await page.locator('#update').getByRole('button', { name: 'Save all balances' }).click();
    await expect(page.locator('#update [role="status"]')).toContainText('1 balance saved');
    const snap = (await fakeState()).balance_snapshots.filter((s) => s.account_id === IDS.spend).sort((a, b) => a.date.localeCompare(b.date)).pop();
    expect(snap.balance_pence).toBe(-4550);
    await expect(await figure(page, IDS.spend)).toHaveText('−£45.50');
  });
});

test.describe('IOUs: a repayment is saved in one database transaction (QA-07)', () => {
  const buy = '62000000-0000-4000-8000-000000000001';
  const pal = '72000000-0000-4000-8000-000000000001';
  const setup = () => seed({
    transactions: [tx(buy, IDS.bank, -15000, 'Test Concert tickets')],
    people: [{ id: pal, name: 'Test Pal' }],
    splits: [{ transaction_id: buy, person_id: pal, amount_pence: 15000 }],
  });
  const start = async (page, amount) => {
    await setup();
    await signIn(page);
    await page.goto('/#people');
    const card = page.locator('section[aria-label="Test Pal"]');
    await card.getByRole('button', { name: 'Record repayment' }).click();
    await card.getByLabel('Amount received', { exact: true }).fill(amount);
    await card.getByLabel('Account it went into', { exact: true }).selectOption({ label: 'Test Bank' });
    return card;
  };
  for (const amount of ['100.00', '150.00']) {
    test(`£${amount}: if the database refuses it, nothing at all is saved, it says so, and trying again saves it once`, async ({ page }) => {
      const card = await start(page, amount);
      await failNext('record_repayment', 'POST');
      await card.getByRole('button', { name: 'Confirm' }).click();
      await expect(card.locator('.error, .form-error').first()).toContainText(/Nothing was saved/);
      let db = await fakeState();
      expect(db.transactions.filter((t) => t.kind === 'repayment'), 'no repayment left behind').toHaveLength(0);
      expect(db.splits.map((s) => [s.amount_pence, s.settled_by_transaction_id])).toEqual([[15000, null]]);
      await card.getByRole('button', { name: 'Confirm' }).click();
      await expect(page.locator('[role="status"]').first()).toContainText('paid back');
      db = await fakeState();
      expect(db.transactions.filter((t) => t.kind === 'repayment')).toHaveLength(1);
      expect(db.splits.reduce((a, s) => a + (s.settled_by_transaction_id ? 0 : s.amount_pence), 0)).toBe(15000 - Math.round(Number(amount) * 100));
      await expect(await figure(page, IDS.bank)).toHaveText(amount === '150.00' ? '£2,000.00' : '£1,950.00');
    });
  }
  test('before the database function is installed, the older way still records it correctly', async ({ page }) => {
    const card = await start(page, '100.00');
    await fetch(`${FAKE}/__test/fail`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ table: 'record_repayment', method: 'POST', missing: true }) });
    await card.getByRole('button', { name: 'Confirm' }).click();
    await expect(page.locator('[role="status"]').first()).toContainText('Still owes £50.00');
    const db = await fakeState();
    expect(db.transactions.filter((t) => t.kind === 'repayment')).toHaveLength(1);
    expect(db.splits.map((s) => [s.amount_pence, Boolean(s.settled_by_transaction_id)]).sort()).toEqual([[10000, true], [5000, false]]);
  });
});

test.describe('the same day as a typed-in balance (QA-09)', () => {
  const checkedAt = new Date(Date.now() - 3600_000).toISOString();
  const withBalanceToday = () => seed({ balance_snapshots: [{ id: '56000000-0000-4000-8000-000000000001', account_id: IDS.bank, date: today, balance_pence: 100000, updated_at: checkedAt }] });
  const spend = async (page, amount, answer) => {
    await page.goto('/#add');
    await page.getByLabel('Amount', { exact: true }).fill(amount);
    await page.getByLabel('Where', { exact: true }).fill('Test Lunch Bar');
    await page.getByLabel('Category', { exact: true }).selectOption({ label: 'Eating out & takeaway' });
    await page.getByLabel('Paid with', { exact: true }).selectOption({ label: 'Test Bank' });
    const q = page.locator('fieldset.same-day-q');
    await expect(q).toContainText('Did this happen after that?');
    if (answer) await q.getByLabel(answer).check();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
  };
  test('you’re asked (no guess); "after I checked" lowers the balance, "before" doesn’t count it twice', async ({ page }) => {
    await withBalanceToday();
    await signIn(page);
    await spend(page, '10.00', null);
    await expect(page.locator('.error, .form-error').first()).toContainText('before or after you checked');
    expect((await fakeState()).transactions).toHaveLength(0);
    await page.locator('fieldset.same-day-q').getByLabel(/After I checked/).check();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(async () => (await fakeState()).transactions.length).toBe(1);
    expect(Date.parse((await fakeState()).transactions[0].after_balance_at)).toBe(Date.parse(checkedAt));
    await expect(page).not.toHaveURL(/#add/);
    await expect(await figure(page, IDS.bank)).toHaveText('£990.00');
    await spend(page, '3.50', /Before/);
    await expect.poll(async () => (await fakeState()).transactions.length).toBe(2);
    await expect(page).not.toHaveURL(/#add/);
    await expect(await figure(page, IDS.bank)).toHaveText('£990.00'); // the coffee was already in the £1,000
    await page.reload();
    await expect(page.locator('.acct-head .pos-figure')).toHaveText('£990.00', { timeout: 15_000 });
  });
  test('no question on other days or other accounts', async ({ page }) => {
    await withBalanceToday();
    await signIn(page);
    await page.goto('/#add');
    await page.getByLabel('Paid with', { exact: true }).selectOption({ label: 'Test Spending' });
    await expect(page.locator('fieldset.same-day-q')).toHaveCount(0);
  });
});

test.describe('undoing a repayment (QA-08)', () => {
  test('deleting a repayment you recorded reopens the IOU straight away, and after a reload', async ({ page }) => {
    const buy = '62000000-0000-4000-8000-000000000009';
    const pal = '72000000-0000-4000-8000-000000000009';
    await seed({ transactions: [tx(buy, IDS.bank, -6000, 'Test Dinner')], people: [{ id: pal, name: 'Test Mate' }], splits: [{ transaction_id: buy, person_id: pal, amount_pence: 3000 }] });
    await signIn(page);
    await page.goto('/#people');
    const card = page.locator('section[aria-label="Test Mate"]');
    await card.getByRole('button', { name: 'Record repayment' }).click();
    await card.getByLabel('Account it went into', { exact: true }).selectOption({ label: 'Test Bank' });
    await card.getByRole('button', { name: 'Confirm' }).click();
    await expect(page.locator('[role="status"]').first()).toContainText('All settled');
    await page.goto('/#transactions');
    const row = page.locator('details.txd', { hasText: 'Test Mate: paid back' });
    await row.locator('summary').click();
    await row.getByRole('button', { name: 'Edit' }).click();
    await row.getByRole('button', { name: 'Delete this entry' }).click();
    await row.getByRole('button', { name: /Tap again/ }).click();
    await expect(page.locator('details.txd', { hasText: 'Test Mate: paid back' })).toHaveCount(0);
    await page.goto('/#people');
    await expect(page.locator('section[aria-label="Test Mate"]')).toContainText('£30.00');
    await page.reload();
    await expect(page.locator('section[aria-label="Test Mate"]')).toContainText('£30.00', { timeout: 15_000 });
    expect((await fakeState()).splits.map((s) => s.settled_by_transaction_id)).toEqual([null]);
  });
});

test.describe('a whole day of use', () => {
  test('spend, check the balance, find it, correct it, reload: everything agrees', async ({ page }) => {
    await signIn(page);
    await page.goto('/#add');
    await page.getByLabel('Amount', { exact: true }).fill('12.34');
    await page.getByLabel('Where', { exact: true }).fill('Test Coffee & Co');
    await page.getByLabel('Category', { exact: true }).selectOption({ label: 'Eating out & takeaway' });
    await page.getByLabel('Paid with', { exact: true }).selectOption({ label: 'Test Spending' });
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(async () => (await fakeState()).transactions.length).toBe(1);
    await expect(page).not.toHaveURL(/#add/); // the app moves on after saving
    await expect(await figure(page, IDS.spend)).toHaveText('£287.66');
    await page.goto('/#transactions');
    await page.getByLabel('Search transactions').fill('12.34');
    await page.getByLabel('Search transactions').press('Enter');
    const row = page.locator('details.txd', { hasText: 'Test Coffee & Co' });
    await expect(row).toHaveCount(1);
    await row.locator('summary').click();
    await row.getByRole('button', { name: 'Edit' }).click();
    await row.getByLabel('Amount', { exact: true }).fill('21.43'); // typed the digits the wrong way round
    await row.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(async () => (await fakeState()).transactions[0].amount_pence).toBe(-2143);
    await expect(await figure(page, IDS.spend)).toHaveText('£278.57');
    await page.reload();
    await expect(page.locator('.acct-head .pos-figure')).toHaveText('£278.57', { timeout: 15_000 });
    expect((await fakeState()).transactions).toHaveLength(1);
  });
});

test.describe('workflows with no browser test before the audit', () => {
  test('the review inbox: a waiting line doesn’t count until approved, then counts once with its category', async ({ page }) => {
    const id = '66000000-0000-4000-8000-000000000001';
    await seed({ transactions: [{ id, account_id: IDS.bank, date: today, amount_pence: -2350, raw_description: 'TEST UNKNOWN SHOP', kind: 'spend', status: 'needs_review', source: 'import:ulster', fingerprint: 'qa|inbox|1' }] });
    await signIn(page);
    await expect(await figure(page, IDS.bank)).toHaveText('£2,000.00'); // waiting: not counted
    await page.goto('/#inbox');
    await page.getByLabel('What is TEST UNKNOWN SHOP?').selectOption({ label: 'Groceries' });
    await page.getByRole('button', { name: 'Approve', exact: true }).first().click();
    await expect.poll(async () => (await fakeState()).transactions.find((t) => t.id === id).status).toBe('reviewed');
    expect((await fakeState()).transactions.find((t) => t.id === id)).toMatchObject({ category_id: IDS.catGroceries, kind: 'spend' });
    await expect(await figure(page, IDS.bank)).toHaveText('£1,976.50');
    await page.reload();
    await expect(page.locator('.acct-head .pos-figure')).toHaveText('£1,976.50', { timeout: 15_000 });
  });

  test('importing a statement: new lines wait in the inbox; the same file again adds nothing', async ({ page }) => {
    const ulster = '10000000-0000-4000-8000-0000000000aa';
    await seed({ accounts: [{ id: ulster, name: 'Ulster Bank', type: 'current', institution: 'Ulster Bank', is_active: true, import_format: 'ulster' }] });
    const d = today.split('-').reverse().join('/');
    const csv = `Date,Type,Description,Paid out,Paid in,Balance\n${d},POS,TEST COFFEE BAR,3.20,,0.00\n${d},POS,TEST COFFEE BAR,3.20,,0.00\n${d},CR,TEST REFUND SHOP,,12.00,0.00\n`;
    await signIn(page);
    await page.goto('/#import');
    await page.locator('#files').setInputFiles({ name: 'statement.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await expect(page.locator('[role="status"]')).toContainText('3 new lines waiting');
    const lines = (await fakeState()).transactions.filter((t) => t.account_id === ulster);
    expect(lines.map((t) => [t.amount_pence, t.status]).sort()).toEqual([[-320, 'needs_review'], [-320, 'needs_review'], [1200, 'needs_review']]);
    await page.locator('#files').setInputFiles({ name: 'statement-again.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await expect(page.getByRole('button', { name: 'Nothing new to import' })).toBeVisible();
    expect((await fakeState()).transactions.filter((t) => t.account_id === ulster)).toHaveLength(3);
  });

  test('QA-14: a statement for an account that isn’t set up says exactly what to do, and saves nothing', async ({ page }) => {
    await signIn(page);
    await page.goto('/#import');
    await page.locator('#files').setInputFiles({ name: 'statement.csv', mimeType: 'text/csv', buffer: Buffer.from('Date,Type,Description,Paid out,Paid in,Balance\n01/11/2026,POS,TEST SHOP,1.00,,0.00\n') });
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await expect(page.locator('.error, .form-error').first()).toContainText('Ulster Bank');
    await expect(page.locator('.error, .form-error').first()).toContainText('Settings');
    const db = await fakeState();
    expect(db.transactions).toHaveLength(0);
    expect(db.import_batches || []).toHaveLength(0);
  });

  test('recovering from a mistake: a backup brings back a transaction deleted by accident', async ({ page }) => {
    const id = '66000000-0000-4000-8000-000000000002';
    await seed({ transactions: [tx(id, IDS.bank, -4200, 'Test Important Purchase', { category_id: IDS.catClothes })] });
    await signIn(page);
    await page.goto('/#settings');
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download backup', exact: true }).click();
    const file = await (await download).path();
    const backup = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(backup.app).toBe('money-hq');
    expect(backup.tables.transactions.map((t) => t.id)).toContain(id);
    // The mistake: deleted.
    await page.goto('/#transactions');
    const row = page.locator('details.txd', { hasText: 'Test Important Purchase' });
    await row.locator('summary').click();
    await row.getByRole('button', { name: 'Edit' }).click();
    await row.getByRole('button', { name: 'Delete this entry' }).click();
    await row.getByRole('button', { name: /Tap again/ }).click();
    await expect.poll(async () => (await fakeState()).transactions.length).toBe(0);
    // The recovery: restore the backup.
    await page.goto('/#settings');
    await page.getByLabel('Backup file to restore').setInputFiles(file);
    await page.getByRole('button', { name: 'Restore', exact: true }).click();
    await page.getByRole('button', { name: 'Tap again to restore' }).click();
    await expect.poll(async () => (await fakeState()).transactions.map((t) => t.id)).toEqual([id]);
    await page.waitForLoadState('load');
    await expect(await figure(page, IDS.bank)).toHaveText('£1,958.00', { timeout: 15_000 });
  });
});
