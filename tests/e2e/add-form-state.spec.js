// Stage A2: the Add form never loses what you typed, and you can always tell Saving, Saved and Failed apart.
// Root cause found: the form's fields lived only on screen, and choosing a day chip ("Yesterday"), switching
// Spent / Money in / Move, or leaving the page redrew the form and wiped them; a successful Save jumped to the
// Overview with no confirmation, which looked like the form clearing (and invited saving it twice).
// Fake database, made-up data, laptop and phone sizes.
import { test, expect, signIn, fakeState, failNext } from './helpers.js';

const v = (page, label) => page.getByLabel(label, { exact: true });
async function typeSpend(page) {
  await page.goto('/#add');
  await v(page, 'Amount').fill('42.50');
  await v(page, 'Where').fill('Test Store');
  await v(page, 'Category').selectOption({ label: 'Gifts' });
  await v(page, 'Paid with').selectOption({ label: 'Test Spending' });
  await v(page, 'Note').fill('for the party');
}
async function expectKept(page) {
  await expect(v(page, 'Amount')).toHaveValue('42.50');
  await expect(v(page, 'Where')).toHaveValue('Test Store');
  await expect(v(page, 'Category')).toHaveValue(/.+/);
  expect(await v(page, 'Category').locator('option:checked').textContent()).toBe('Gifts');
  expect(await v(page, 'Paid with').locator('option:checked').textContent()).toBe('Test Spending');
  await expect(v(page, 'Note')).toHaveValue('for the party');
}
const chip = (page, name) => page.locator('.add-card').getByRole('button', { name, exact: true });

test.describe('the Add form keeps what you typed', () => {
  test('choosing “Yesterday” keeps every field', async ({ page }) => {
    await signIn(page);
    await typeSpend(page);
    await chip(page, 'Yesterday').click();
    await expectKept(page);
    await expect(chip(page, 'Yesterday')).toHaveAttribute('aria-pressed', 'true');
  });

  test('“Someone’s paying me back” keeps the purchase, and its own answers survive a redraw', async ({ page }) => {
    await signIn(page);
    await typeSpend(page);
    await page.getByRole('button', { name: 'Someone’s paying me back' }).click();
    await expectKept(page);
    await v(page, 'Who owes you').fill('Test Dad');
    await v(page, 'Amount they owe you').fill('20.00');
    await chip(page, 'Yesterday').click();
    await expectKept(page);
    await expect(v(page, 'Who owes you')).toHaveValue('Test Dad');
    await expect(v(page, 'Amount they owe you')).toHaveValue('20.00');
    // The test data has a balance typed in yesterday, so the same-day question rightly appears.
    await page.locator('fieldset.same-day-q').getByLabel(/After I checked/).check();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(async () => (await fakeState()).splits.length).toBe(1);
    const db = await fakeState();
    expect(db.transactions).toHaveLength(1);
    expect(db.transactions[0]).toMatchObject({ amount_pence: -4250 });
    expect(db.splits[0]).toMatchObject({ amount_pence: 2000 });
  });

  test('a split with two people survives a redraw', async ({ page }) => {
    await signIn(page);
    await typeSpend(page);
    await page.getByRole('button', { name: 'Split with others' }).click();
    await v(page, 'My share').fill('12.50');
    await page.getByRole('button', { name: 'Add a person' }).click();
    const names = page.getByLabel('Their name', { exact: true });
    const owes = page.getByLabel('Amount they owe', { exact: true });
    await names.nth(0).fill('Test Ann'); await owes.nth(0).fill('15.00');
    await names.nth(1).fill('Test Ben'); await owes.nth(1).fill('15.00');
    await chip(page, 'Yesterday').click();
    await expectKept(page);
    await expect(names).toHaveCount(2);
    await expect(names.nth(1)).toHaveValue('Test Ben');
    await expect(owes.nth(1)).toHaveValue('15.00');
    await expect(v(page, 'My share')).toHaveValue('12.50');
  });

  test('switching Spent → Money in → Spent keeps the amount, description and note', async ({ page }) => {
    await signIn(page);
    await typeSpend(page);
    await page.getByRole('button', { name: 'Money in', exact: true }).click();
    await expect(v(page, 'Amount')).toHaveValue('42.50');
    await page.getByRole('button', { name: 'Spent', exact: true }).click();
    await expectKept(page);
  });

  test('leaving the page and coming back keeps the draft; ✕ Close throws it away', async ({ page }) => {
    await signIn(page);
    await typeSpend(page);
    await page.goto('/#wealth');
    await page.goto('/#add');
    await expectKept(page);
    await page.getByRole('button', { name: 'Close without adding' }).click();
    await page.goto('/#add');
    await expect(v(page, 'Amount')).toHaveValue('');
  });

  test('a refused save (no category) and a failed save keep everything and save nothing', async ({ page }) => {
    await signIn(page);
    await typeSpend(page);
    await v(page, 'Category').selectOption('');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('.form-error')).toContainText('category');
    await v(page, 'Category').selectOption({ label: 'Gifts' });
    await failNext('transactions', 'POST');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('.form-error')).toContainText('Not saved');
    await expectKept(page);
    expect((await fakeState()).transactions).toHaveLength(0);
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled();
  });

  test('a successful save says so where you land, and is saved exactly once', async ({ page }) => {
    await signIn(page);
    await typeSpend(page);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page).toHaveURL(/#overview/);
    await expect(page.locator('.flash')).toContainText('Saved Test Store');
    expect((await fakeState()).transactions).toHaveLength(1);
    await page.goto('/#add');
    await expect(v(page, 'Amount')).toHaveValue(''); // a fresh form after a confirmed save
  });

  test('Save and add another clears the form only after it saved', async ({ page }) => {
    await signIn(page);
    await typeSpend(page);
    await failNext('transactions', 'POST');
    await page.getByRole('button', { name: 'Save and add another' }).click();
    await expect(page.locator('.form-error')).toContainText('Not saved');
    await expectKept(page);
    await page.getByRole('button', { name: 'Save and add another' }).click();
    await expect(page.getByRole('status')).toContainText('Saved Test Store');
    await expect(v(page, 'Amount')).toHaveValue('');
    expect((await fakeState()).transactions).toHaveLength(1);
  });
});
