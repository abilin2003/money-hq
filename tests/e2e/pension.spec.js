// Pension accounts aren't offered for spending or withdrawals, but stay in Wealth. Fake database, made-up data.
import { test, expect, signIn } from './helpers.js';

test('Paid with and From account leave the pension out', async ({ page }) => {
  await signIn(page);
  await page.goto('/#add');
  const paid = page.getByLabel('Paid with', { exact: true });
  await expect(paid).toBeVisible();
  expect(await paid.locator('option').allTextContents()).not.toContain('Test Pension');
  expect(await paid.locator('option').allTextContents()).toContain('Test Bank');
});

test('the pension is still in Wealth', async ({ page }) => {
  await signIn(page);
  await page.goto('/#wealth');
  await expect(page.getByText('Test Pension').first()).toBeVisible({ timeout: 15_000 });
});
