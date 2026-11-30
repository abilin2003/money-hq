// Collapsible My accounts and Back navigation, against the fake database (made-up data), laptop and phone.
import { test, expect, signIn, IDS } from './helpers.js';

const tiles = (page) => page.locator('.acct-tile');

test.describe('My accounts', () => {
  test('collapses to a compact summary, expands again, and the account cards stay clickable', async ({ page }) => {
    await signIn(page);
    await page.goto('/#overview');
    const toggle = page.getByRole('button', { name: /My accounts/ });
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(tiles(page)).toHaveCount(5);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(tiles(page).first()).toBeHidden();
    await expect(page.locator('.acct-summary')).toContainText('5 accounts');
    await expect(page.locator('.acct-summary')).toContainText('cash and savings');
    await toggle.click();
    await expect(tiles(page).first()).toBeVisible();
    await tiles(page).filter({ hasText: 'Test Bank' }).click();
    await expect(page).toHaveURL(new RegExp(`#account/${IDS.bank}`));
  });

  test('is remembered after a refresh and after leaving the page', async ({ page }) => {
    await signIn(page);
    await page.goto('/#overview');
    await page.getByRole('button', { name: /My accounts/ }).click();
    await page.reload();
    await expect(page.getByRole('button', { name: /My accounts/ })).toHaveAttribute('aria-expanded', 'false', { timeout: 15_000 });
    await page.goto('/#wealth');
    await page.goto('/#overview');
    await expect(page.getByRole('button', { name: /My accounts/ })).toHaveAttribute('aria-expanded', 'false');
    await expect(tiles(page).first()).toBeHidden();
    // and expanding is remembered too
    await page.getByRole('button', { name: /My accounts/ }).click();
    await page.reload();
    await expect(tiles(page).first()).toBeVisible({ timeout: 15_000 });
  });
});

test.describe('Back', () => {
  test('from an account page it returns to where you were, naming it, and browser Back agrees', async ({ page }) => {
    await signIn(page);
    await page.goto('/#wealth');
    await page.locator('.acct-link').first().click(); // into an account
    await expect(page).toHaveURL(/#account\//);
    const back = page.getByRole('button', { name: /Back to Wealth/ });
    await expect(back).toBeVisible();
    await back.click();
    await expect(page).toHaveURL(/#wealth$/);
    // the same, using the browser's own Back button
    await page.locator('.acct-link').first().click();
    await expect(page).toHaveURL(/#account\//);
    await page.goBack();
    await expect(page).toHaveURL(/#wealth$/);
  });

  test('opened directly (no earlier page), Back goes to a sensible fallback', async ({ page }) => {
    await signIn(page);
    await page.goto(`/#account/${IDS.bank}`);
    await page.reload();
    const back = page.getByRole('button', { name: /Back to/ });
    await expect(back).toContainText('Wealth', { timeout: 15_000 });
    await back.click();
    await expect(page).toHaveURL(/#wealth$/);
  });

  test('from Overview’s account tile, Back returns to Overview, not Wealth', async ({ page }) => {
    await signIn(page);
    await page.goto('/#overview');
    await tiles(page).filter({ hasText: 'Test Bank' }).click();
    const back = page.getByRole('button', { name: /Back to Overview/ });
    await expect(back).toBeVisible();
    await back.click();
    await expect(page).toHaveURL(/#overview$/);
  });

  test('a Transactions search and filter are still there after going into an account and coming back', async ({ page }) => {
    await signIn(page);
    await page.goto('/#transactions');
    await page.getByLabel('Account', { exact: true }).selectOption({ label: 'Test Bank' });
    await page.goto(`/#account/${IDS.bank}`);
    await page.getByRole('button', { name: /Back to Transactions/ }).click();
    await expect(page).toHaveURL(/#transactions/);
    await expect(page.getByLabel('Account', { exact: true })).toHaveValue(IDS.bank);
  });

  test('going back and forth never gets stuck in a loop', async ({ page }) => {
    await signIn(page);
    await page.goto('/#overview');
    for (let i = 0; i < 3; i++) {
      await tiles(page).filter({ hasText: 'Test Bank' }).click();
      await page.getByRole('button', { name: /Back to Overview/ }).click();
      await expect(page).toHaveURL(/#overview$/);
    }
  });
});
