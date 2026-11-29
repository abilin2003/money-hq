// Transactions hub and editing, against the fake database (made-up data only), at laptop and phone sizes.
import { test, expect, signIn, fakeState, failNext, FAKE, IDS } from './helpers.js';

const seed = (data) => fetch(`${FAKE}/__test/seed`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
const shift = (iso, d) => { const x = new Date(`${iso}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10); };
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
const ID = { shop: '60000000-0000-4000-8000-00000000a001', fuel: '60000000-0000-4000-8000-00000000a002', pay: '60000000-0000-4000-8000-00000000a003', out: '60000000-0000-4000-8000-00000000a004', inn: '60000000-0000-4000-8000-00000000a005', bank: '60000000-0000-4000-8000-00000000a006' };
const tx = (id, account_id, date, amount_pence, raw_description, more = {}) => ({ id, account_id, date, amount_pence, raw_description, kind: 'spend', status: 'reviewed', source: 'manual', fingerprint: `manual|${id}`, ...more });

const data = () => ({
  transactions: [
    tx(ID.shop, IDS.bank, today, -5000, 'Test Supermarket', { category_id: IDS.catGroceries }),
    tx(ID.fuel, IDS.card, shift(today, -1), -4720, 'Test Fuel', { category_id: IDS.catFuel }),
    tx(ID.pay, IDS.bank, shift(today, -2), 100000, 'Test Salary', { kind: 'income' }),
    tx(ID.out, IDS.isa, shift(today, -3), -30000, 'To bank', { kind: 'transfer', transfer_pair_id: ID.inn }),
    tx(ID.inn, IDS.bank, shift(today, -3), 30000, 'To bank', { kind: 'transfer', transfer_pair_id: ID.out }),
    tx(ID.bank, IDS.spend, shift(today, -2), -1500, 'TEST CAFE', { source: 'import:test', category_id: IDS.catEating, bank: { description: 'TEST CAFE 1', amount_pence: -1500, account: 'Test Spending', date: shift(today, -2) } }),
  ],
});
const row = (page, name) => page.locator('details.txd', { hasText: name }).first();
const open = async (page, name) => { await row(page, name).locator('summary').click(); return row(page, name); };
const edit = async (page, name) => { const r = await open(page, name); await r.getByRole('button', { name: 'Edit' }).click(); return r; };
const balance = async (page, id) => { await page.goto(`/#account/${id}`); return page.locator('.acct-head .pos-figure'); };

test.describe('the hub', () => {
  test('shows spending, income and moves from every account, newest first, with their details', async ({ page }) => {
    await seed(data());
    await signIn(page);
    await page.goto('/#transactions');
    const names = await page.locator('details.txd .desc').allTextContents();
    expect(names.slice(0, 3)).toEqual(['Test Supermarket', 'Test Fuel', expect.stringMatching(/Test Salary|TEST CAFE|Test Cafe/)]);
    for (const n of ['Test Fuel', 'Test Salary', 'To bank']) await expect(page.locator('details.txd', { hasText: n }).first()).toBeVisible();
    const r = await open(page, 'To bank');
    await expect(r.locator('.tx-details')).toContainText('Other half of the move');
  });

  test('search (name, amount) and filters (account, type) work, combine, clear, and are kept when you come back', async ({ page }) => {
    await seed(data());
    await signIn(page);
    await page.goto('/#transactions');
    await page.getByLabel('Search transactions').fill('fuel');
    await page.getByLabel('Search transactions').press('Enter');
    await expect(page.locator('details.txd')).toHaveCount(1);
    await page.getByLabel('Search transactions').fill('50');
    await page.getByLabel('Search transactions').press('Enter');
    await expect(page.locator('details.txd', { hasText: 'Test Supermarket' })).toHaveCount(1);
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await page.getByLabel('Type', { exact: true }).selectOption('income');
    await expect(page.locator('details.txd')).toHaveCount(1);
    await page.getByLabel('Type', { exact: true }).selectOption('');
    await page.getByLabel('Account', { exact: true }).selectOption({ label: 'Test Card' });
    await expect(page.locator('details.txd')).toHaveCount(1);
    // away and back: the filter is still there
    await page.goto('/#overview');
    await page.goto('/#transactions');
    await expect(page.getByLabel('Account', { exact: true })).toHaveValue(IDS.card);
    await expect(page.locator('details.txd')).toHaveCount(1);
  });
});

test.describe('editing', () => {
  test('a new date saves on the same transaction, persists after a reload, and creates no duplicate', async ({ page }) => {
    await seed(data());
    await signIn(page);
    await page.goto('/#transactions');
    const before = (await fakeState()).transactions.length;
    const r = await edit(page, 'Test Fuel');
    const newDate = shift(today, -2);
    await r.getByLabel('Date', { exact: true }).fill(newDate);
    await r.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(async () => (await fakeState()).transactions.find((t) => t.id === ID.fuel).date).toBe(newDate);
    const db = await fakeState();
    expect(db.transactions).toHaveLength(before);
    expect(db.transactions.find((t) => t.id === ID.fuel)).toMatchObject({ amount_pence: -4720, account_id: IDS.card, fingerprint: `manual|${ID.fuel}` });
    await page.reload();
    await expect(page.locator('details.txd', { hasText: 'Test Fuel' })).toBeVisible({ timeout: 15_000 });
    expect((await fakeState()).transactions.find((t) => t.id === ID.fuel).date).toBe(newDate);
  });

  test('changing an amount recalculates the account balance and keeps balance history consistent', async ({ page }) => {
    await seed(data());
    await signIn(page);
    await page.goto('/#account/' + IDS.bank);
    await expect(page.locator('.acct-head .pos-figure')).toHaveText('£1,950.00'); // typed in yesterday at £2,000, then today’s £50 (older lines are already in it)
    await page.goto('/#transactions');
    const r = await edit(page, 'Test Supermarket');
    await r.getByLabel('Amount', { exact: true }).fill('80.00');
    await r.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(async () => (await fakeState()).transactions.find((t) => t.id === ID.shop).amount_pence).toBe(-8000);
    await page.goto('/#account/' + IDS.bank);
    await expect(page.locator('.acct-head .pos-figure')).toHaveText('£1,920.00');
    await expect(page.locator('section[aria-labelledby="bh-h"]')).toContainText('£1,920.00');
  });

  test('a new description and category show in the list straight away', async ({ page }) => {
    await seed(data());
    await signIn(page);
    await page.goto('/#transactions');
    const r = await edit(page, 'Test Supermarket');
    await r.getByLabel('Merchant or description', { exact: true }).fill('Test Corner Shop');
    await r.getByLabel('What is it?').selectOption({ label: 'Eating out & takeaway' });
    await r.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('details.txd', { hasText: 'Test Corner Shop' })).toContainText('Eating out');
    expect((await fakeState()).transactions.find((t) => t.id === ID.shop)).toMatchObject({ raw_description: 'Test Corner Shop', category_id: IDS.catEating });
  });

  test('a failed save keeps the original record, says so, and keeps what you typed', async ({ page }) => {
    await seed(data());
    await signIn(page);
    await page.goto('/#transactions');
    const r = await edit(page, 'Test Supermarket');
    await r.getByLabel('Amount', { exact: true }).fill('99.00');
    await failNext('transactions', 'PATCH');
    await r.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('.form-error')).toContainText('Not saved');
    expect((await fakeState()).transactions.find((t) => t.id === ID.shop).amount_pence).toBe(-5000);
    await expect(r.getByLabel('Amount', { exact: true })).toHaveValue('99.00');
    await r.getByRole('button', { name: 'Cancel' }).click(); // Cancel closes the editor, nothing saved
    expect((await fakeState()).transactions.find((t) => t.id === ID.shop).amount_pence).toBe(-5000);
  });

  test('bad input is refused with a clear message', async ({ page }) => {
    await seed(data());
    await signIn(page);
    await page.goto('/#transactions');
    const r = await edit(page, 'Test Supermarket');
    await r.getByLabel('Amount', { exact: true }).fill('lots');
    await r.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('.form-error')).toContainText('isn’t an amount');
    await r.getByLabel('Amount', { exact: true }).fill('0');
    await r.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('.form-error')).toContainText(/amount/i);
    expect((await fakeState()).transactions.find((t) => t.id === ID.shop).amount_pence).toBe(-5000);
  });
});

test.describe('linked records stay consistent', () => {
  // Changing one half and then the other is two separate writes, so it can't be guaranteed all-or-nothing:
  // the amount and date of a move are locked until it can be done as one database step.
  test('a move’s amount and date are locked, so its two halves can never disagree; other changes still save', async ({ page }) => {
    await seed(data());
    await signIn(page);
    await page.goto('/#transactions');
    const r = await edit(page, 'To bank');
    await expect(r.getByLabel('Amount', { exact: true })).toBeDisabled();
    await expect(r.getByLabel('Date', { exact: true })).toBeDisabled();
    await expect(r.locator('.tx-details')).toContainText('locked for now');
    await r.getByLabel('Note', { exact: true }).fill('For Christmas');
    await r.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(async () => (await fakeState()).transactions.find((t) => t.id === ID.out).note).toBe('For Christmas');
    const db = await fakeState();
    expect([db.transactions.find((t) => t.id === ID.out).amount_pence, db.transactions.find((t) => t.id === ID.inn).amount_pence]).toEqual([-30000, 30000]);
  });

  test('a move can’t be turned into something else (the other half would be left behind)', async ({ page }) => {
    await seed(data());
    await signIn(page);
    await page.goto('/#transactions');
    const r = await edit(page, 'To bank');
    await r.getByLabel('What is it?').selectOption({ label: 'Groceries' });
    await r.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('.form-error')).toContainText('half of a move');
    expect((await fakeState()).transactions.find((t) => t.id === ID.out).kind).toBe('transfer');
  });

  test('a line from a bank statement keeps the bank’s amount, date and account, but its category can change', async ({ page }) => {
    await seed(data());
    await signIn(page);
    await page.goto('/#transactions');
    const r = await edit(page, 'TEST CAFE');
    await expect(r.getByLabel('Amount', { exact: true })).toHaveCount(0);
    await expect(r.locator('.tx-details')).toContainText('came from a bank statement');
    await r.getByLabel('What is it?').selectOption({ label: 'Groceries' });
    await r.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(async () => (await fakeState()).transactions.find((t) => t.id === ID.bank).category_id).toBe(IDS.catGroceries);
    expect((await fakeState()).transactions.find((t) => t.id === ID.bank)).toMatchObject({ amount_pence: -1500, account_id: IDS.spend });
  });

  test('an amount below what others owe is refused', async ({ page }) => {
    const person = '70000000-0000-4000-8000-00000000b001';
    await seed({ ...data(), people: [{ id: person, name: 'Test Friend' }], splits: [{ transaction_id: ID.shop, person_id: person, amount_pence: 3000 }] });
    await signIn(page);
    await page.goto('/#transactions');
    const r = await edit(page, 'Test Supermarket');
    await r.getByLabel('Amount', { exact: true }).fill('20.00');
    await r.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('.form-error')).toContainText(/more than the purchase/i);
    expect((await fakeState()).transactions.find((t) => t.id === ID.shop).amount_pence).toBe(-5000);
  });
});
