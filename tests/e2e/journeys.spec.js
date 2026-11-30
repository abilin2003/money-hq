// Everyday journeys from the quality audit, end to end in the browser against the fake database (made-up data
// only), at laptop and phone sizes. Each one checks what was saved, what every page shows, and that it all
// survives a reload. QA-nn refers to the findings in docs/QA.md.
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

test.describe('IOUs when saving fails part way (QA-07)', () => {
  const buy = '62000000-0000-4000-8000-000000000001';
  const pal = '72000000-0000-4000-8000-000000000001';
  const setup = () => seed({
    transactions: [tx(buy, IDS.bank, -15000, 'Test Concert tickets')],
    people: [{ id: pal, name: 'Test Pal' }],
    splits: [{ transaction_id: buy, person_id: pal, amount_pence: 15000 }],
  });
  for (const [what, amount, table, method] of [['a part repayment, keeping the rest fails', '100.00', 'splits', 'POST'], ['a full repayment, clearing the IOU fails', '150.00', 'splits', 'PATCH']]) {
    test(`${what}: nothing is left half-saved, it says so, and trying again works once`, async ({ page }) => {
      await setup();
      await signIn(page);
      await page.goto('/#people');
      const card = page.locator('section[aria-label="Test Pal"]');
      await card.getByRole('button', { name: 'Record repayment' }).click();
      await card.getByLabel('Amount received', { exact: true }).fill(amount);
      await card.getByLabel('Account it went into', { exact: true }).selectOption({ label: 'Test Bank' });
      await failNext(table, method);
      await card.getByRole('button', { name: 'Confirm' }).click();
      await expect(card.locator('.error, .form-error').first()).toContainText(/Nothing was saved/);
      let db = await fakeState();
      expect(db.transactions.filter((t) => t.kind === 'repayment'), 'no repayment left behind').toHaveLength(0);
      expect(db.splits.map((s) => [s.amount_pence, s.settled_by_transaction_id])).toEqual([[15000, null]]);
      await expect(card).toContainText('£150.00');
      // Try again (the database is working now): saved exactly once.
      await card.getByRole('button', { name: 'Confirm' }).click();
      await expect(page.locator('[role="status"]').first()).toContainText('paid back');
      db = await fakeState();
      expect(db.transactions.filter((t) => t.kind === 'repayment')).toHaveLength(1);
      expect(db.splits.reduce((a, s) => a + (s.settled_by_transaction_id ? 0 : s.amount_pence), 0)).toBe(15000 - Math.round(Number(amount) * 100));
      await expect(await figure(page, IDS.bank)).toHaveText(amount === '150.00' ? '£2,000.00' : '£1,950.00');
    });
  }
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
