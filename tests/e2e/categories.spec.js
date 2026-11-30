// Settings → Categories against the fake database (made-up data), laptop and phone.
import { test, expect, signIn, fillSpend, fakeState } from './helpers.js';

const card = (page) => page.locator('section', { has: page.getByRole('heading', { name: 'Categories', exact: true }) });
const catNames = async () => (await fakeState()).categories.map((c) => c.name);
const addOptions = async (page) => { await page.goto('/#add'); return page.getByLabel('Category', { exact: true }).locator('option').allTextContents(); };

test.describe('Manage categories', () => {
  test('creates a category in a chosen bucket; it is offered at once, saved, and survives a refresh', async ({ page }) => {
    await signIn(page);
    await page.goto('/#settings');
    await card(page).getByLabel('New category name').fill('Christmas Gifts');
    await card(page).getByLabel('Which bucket it belongs to').selectOption({ label: 'Fun' });
    await card(page).getByRole('button', { name: 'Add category' }).click();
    await expect(card(page).getByRole('status')).toContainText('Added “Christmas Gifts”');
    expect(await catNames()).toContain('Christmas Gifts');
    expect((await fakeState()).categories.find((c) => c.name === 'Christmas Gifts').bucket_id).toBeTruthy();
    expect(await addOptions(page)).toContain('Christmas Gifts');
    await page.reload();
    await page.goto('/#settings');
    await expect(card(page).getByLabel('Rename Christmas Gifts')).toBeVisible({ timeout: 15_000 });
  });

  test('refuses a duplicate name with a friendly message and saves nothing', async ({ page }) => {
    await signIn(page);
    await page.goto('/#settings');
    const before = (await catNames()).length;
    await card(page).getByLabel('New category name').fill('  groceries ');
    await card(page).getByRole('button', { name: 'Add category' }).click();
    await expect(card(page).locator('.form-error')).toContainText('already a category called');
    expect((await catNames()).length).toBe(before);
  });

  test('renaming keeps the same category, so a past transaction follows the new name', async ({ page }) => {
    await signIn(page);
    await fillSpend(page, { amount: '12.00', where: 'Test Shop', category: 'Gifts' });
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page).toHaveURL(/#overview/); // the app moves on after saving; wait for that before going to Settings
    await expect.poll(async () => (await fakeState()).transactions.length, { timeout: 20_000 }).toBe(1);
    await page.goto('/#settings');
    await card(page).getByLabel('Rename Gifts').fill('Presents');
    await card(page).getByLabel('Rename Gifts').blur();
    await expect(card(page).getByRole('status')).toContainText('Renamed to “Presents”');
    const s = await fakeState();
    const cat = s.categories.find((c) => c.name === 'Presents');
    expect(cat).toBeTruthy();
    expect(s.transactions[0].category_id).toBe(cat.id);
  });

  test('archiving hides it from new spending but keeps it on history; restoring brings it back', async ({ page }) => {
    await signIn(page);
    await fillSpend(page, { amount: '9.00', where: 'Test Shop', category: 'Gifts' });
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page).toHaveURL(/#overview/); // the app moves on after saving; wait for that before going to Settings
    await expect.poll(async () => (await fakeState()).transactions.length, { timeout: 20_000 }).toBe(1);
    await page.goto('/#settings');
    const arch = card(page).locator('.cat-manage', { has: page.getByLabel('Rename Gifts') }).locator('button.linkbtn');
    await arch.click();
    await expect(arch).toContainText('Tap again'); // asks first
    await arch.click();
    await expect(card(page).getByRole('status')).toContainText('Archived “Gifts”');
    const s = await fakeState();
    expect(s.categories.find((c) => c.name === 'Gifts').is_active).toBe(false);
    expect(s.transactions[0].category_id).toBe(s.categories.find((c) => c.name === 'Gifts').id); // history untouched
    expect(await addOptions(page)).not.toContain('Gifts');
    await page.goto('/#settings');
    await card(page).getByText(/Archived \(1\)/).click();
    await card(page).getByRole('button', { name: 'Restore' }).click();
    await expect(card(page).getByRole('status')).toContainText('Restored “Gifts”');
    expect(await addOptions(page)).toContain('Gifts');
  });

  test('an archived name can’t be re-created; it points to Restore', async ({ page }) => {
    await signIn(page);
    await page.goto('/#settings');
    const arch = card(page).locator('.cat-manage', { has: page.getByLabel('Rename Gifts') }).locator('button.linkbtn');
    await arch.click(); await arch.click();
    await expect(card(page).getByRole('status')).toContainText('Archived');
    await card(page).getByLabel('New category name').fill('Gifts');
    await card(page).getByRole('button', { name: 'Add category' }).click();
    await expect(card(page).locator('.form-error')).toContainText('archived');
  });
});
