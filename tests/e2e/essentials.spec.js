// The three essentials, end to end against the fake database (made-up data), laptop and phone:
// a store-credit account with a purchase and a part repayment, a one-off spending plan with an existing purchase
// assigned, and the Overview tiles' workings adding up to their headlines.
import { test, expect, signIn, fakeState, FAKE, IDS } from './helpers.js';

const seed = (data) => fetch(`${FAKE}/__test/seed`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
const shift = (iso, d) => { const x = new Date(`${iso}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10); };
const CREDIT = '10000000-0000-4000-8000-0000000000c1';
const v = (page, label) => page.getByLabel(label, { exact: true });

test('store credit: start from £0, buy £599.20, repay £400 from the bank: £199.20 owed, awaiting statement', async ({ page }) => {
  await seed({ accounts: [{ id: CREDIT, name: 'Test Store Credit', type: 'credit_card', institution: 'Test Store Credit', is_active: true, import_format: 'manual' }] });
  await signIn(page);
  await page.goto(`/#account/${CREDIT}`);
  const panel = page.locator('section[aria-labelledby="cr-h"]');
  await panel.getByLabel('Date of the first purchase').fill(today);
  await panel.getByRole('button', { name: 'Start from £0 owed' }).click();
  await expect(panel).toContainText('Still owed');
  // The purchase, once, on the credit account.
  await page.goto('/#add');
  await v(page, 'Amount').fill('599.20');
  await v(page, 'Where').fill('Test TV Shop');
  await v(page, 'Category').selectOption({ label: 'Clothes & shopping' });
  await v(page, 'Paid with').selectOption({ label: 'Test Store Credit' });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(/#overview/);
  // The repayment: a move from the bank.
  await page.goto('/#add');
  await page.getByRole('button', { name: 'Move', exact: true }).click();
  await v(page, 'Amount').fill('400');
  await v(page, 'From account').selectOption({ label: 'Test Bank' });
  await v(page, 'To account').selectOption({ label: 'Test Store Credit' });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(/#overview/);
  await page.goto(`/#account/${CREDIT}`);
  await expect(page.locator('.acct-head .pos-figure')).toHaveText('£199.20');
  await expect(panel).toContainText('Awaiting statement');
  await expect(panel).toContainText('Bought on it£599.20');
  await expect(panel).toContainText('Paid off£400.00');
  await panel.getByLabel('Arrangement').fill('Very Take 3');
  await panel.getByLabel('Set aside for repayments').fill('100');
  await panel.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(panel).toContainText('Still to set aside£99.20');
  await expect(page.locator('#cr-h')).toHaveText('Very Take 3');
  await expect(page.locator('.acct-head .pos-figure')).toHaveText('£199.20'); // setting money aside doesn't change the debt
  const db = await fakeState();
  expect(db.transactions.map((t) => [t.kind, t.amount_pence]).sort()).toEqual([['spend', -59920], ['transfer', -40000], ['transfer', 40000]]);
  expect(db.settings[0].extra.credit[CREDIT]).toMatchObject({ arrangement: 'Very Take 3', reserved_pence: 10000, due_date: null });
  await page.goto(`/#account/${IDS.bank}`);
  await expect(page.locator('.acct-head .pos-figure')).toHaveText('£1,600.00');
});

test('a one-off plan: an existing purchase is assigned, stays in spending and on its account, and leaves the budget', async ({ page }) => {
  const buy = '68000000-0000-4000-8000-000000000001';
  await seed({ transactions: [{ id: buy, account_id: IDS.bank, date: today, amount_pence: -10828, raw_description: 'Test Clothes Shop', kind: 'spend', category_id: IDS.catClothes, status: 'reviewed', source: 'manual', fingerprint: `manual|${buy}` }] });
  await signIn(page);
  await page.goto('/#goals');
  await v(page, 'Plan name').fill('Test Christmas 2026');
  await v(page, 'Amount for the plan').fill('1000');
  await page.getByRole('button', { name: 'Create plan' }).click();
  const plan = page.locator('.oneoff[aria-label="Test Christmas 2026"]');
  await expect(plan).toContainText('Allocated£1,000.00');
  await plan.getByLabel('Purchase to assign to Test Christmas 2026').selectOption({ index: 1 });
  await plan.getByRole('button', { name: 'Assign to plan' }).click();
  await expect(plan).toContainText('Spent (assigned)£108.28');
  await plan.getByLabel('Test Christmas 2026: earmarked for future gifts').fill('300');
  await plan.getByRole('button', { name: 'Save amounts' }).click();
  await expect(plan).toContainText('Left to allocate£591.72');
  const t = (await fakeState()).transactions.find((x) => x.id === buy);
  expect(t).toMatchObject({ from_savings: true, amount_pence: -10828, category_id: IDS.catClothes, raw_description: 'Test Clothes Shop' });
  await page.goto(`/#account/${IDS.bank}`);
  await expect(page.locator('.acct-head .pos-figure')).toHaveText('£1,891.72'); // still came out of the bank
  await page.goto('/#overview');
  const spent = page.locator('.workings').last();
  await spent.locator('summary').click();
  await expect(spent).toContainText('One-off, paid from savings or a plan£108.28');
  // Removing it puts it back into ordinary spending.
  await page.goto('/#goals');
  await plan.getByRole('button', { name: /Remove Test Clothes Shop/ }).click();
  await expect(plan).toContainText('No purchases assigned yet.');
  expect((await fakeState()).transactions.find((x) => x.id === buy).from_savings).toBe(false);
});

test('the two Overview tiles open to show workings that add up to the headline', async ({ page }) => {
  const cycleId = '41000000-0000-4000-8000-000000000001';
  await seed({
    cycles: [{ id: cycleId, start_date: shift(today, -10), end_date: shift(today, 19), closed_at: null }],
    budgets: [{ cycle_id: cycleId, bucket_id: IDS.groceries, amount_pence: 20000 }, { cycle_id: cycleId, bucket_id: IDS.fun, amount_pence: 10000 }],
    transactions: [
      { id: '68000000-0000-4000-8000-000000000011', account_id: IDS.bank, date: today, amount_pence: -4000, raw_description: 'Test Grocer', kind: 'spend', category_id: IDS.catGroceries, status: 'reviewed', source: 'manual', fingerprint: 'w1' },
      { id: '68000000-0000-4000-8000-000000000012', account_id: IDS.bank, date: today, amount_pence: -9000, raw_description: 'Test Fuel', kind: 'spend', category_id: IDS.catFuel, status: 'reviewed', source: 'manual', fingerprint: 'w2' },
    ],
  });
  await signIn(page);
  await page.goto('/#overview');
  const headline = (await page.locator('.pos-primary .pos-figure').textContent()).trim();
  const allowance = page.locator('.pos-primary .workings');
  await allowance.locator('summary').click();
  await expect(allowance.locator('.work-row.strong').last()).toContainText(headline);
  await expect(allowance).toContainText('Groceries: £200.00 budget − £40.00 spent');
  const spent = page.locator('.metric .workings');
  await spent.locator('summary').click();
  await expect(spent).toContainText('Spent against budgets (of £300.00)£40.00');
  await expect(spent).toContainText('No budget: Fuel£90.00');
  await expect(spent.locator('.work-row.strong').last()).toContainText('£130.00');
});

test('assigning a split purchase changes only “paid for by”: the purchase, its IOU and balances are untouched', async ({ page }) => {
  const buy = '68000000-0000-4000-8000-000000000021';
  const pal = '78000000-0000-4000-8000-000000000021';
  await seed({
    transactions: [{ id: buy, account_id: IDS.bank, date: today, amount_pence: -10000, raw_description: 'Test Gift Shop', kind: 'spend', category_id: IDS.catGifts, status: 'reviewed', source: 'manual', fingerprint: `manual|${buy}` }],
    people: [{ id: pal, name: 'Test Pal' }],
    splits: [{ transaction_id: buy, person_id: pal, amount_pence: 6000 }],
  });
  await signIn(page);
  const before = await fakeState();
  await page.goto('/#goals');
  await v(page, 'Plan name').fill('Test Plan');
  await v(page, 'Amount for the plan').fill('1000');
  await page.getByRole('button', { name: 'Create plan' }).click();
  const plan = page.locator('.oneoff[aria-label="Test Plan"]');
  // Making the plan creates no money: no transaction, no balance.
  let now = await fakeState();
  expect(now.transactions).toEqual(before.transactions);
  expect(now.balance_snapshots).toEqual(before.balance_snapshots);
  await plan.getByLabel('Purchase to assign to Test Plan').selectOption({ index: 1 });
  await plan.getByRole('button', { name: 'Assign to plan' }).click();
  await expect(plan).toContainText('Spent (assigned)£40.00');
  await expect(plan).toContainText('your share of £100.00');
  now = await fakeState();
  const strip = ({ from_savings, fund_id, updated_at, ...rest }) => rest;
  expect(now.transactions.map(strip)).toEqual(before.transactions.map(strip));
  expect(now.splits).toEqual(before.splits);
  await page.goto('/#people');
  await expect(page.locator('section[aria-label="Test Pal"]')).toContainText('£60.00');
  await page.goto(`/#account/${IDS.bank}`);
  await expect(page.locator('.acct-head .pos-figure')).toHaveText('£1,900.00');
});
