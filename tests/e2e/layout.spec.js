// Layout sweep from the quality audit: every main page at a small phone, a phone, a tablet and a laptop width,
// with a realistic spread of made-up data. Fails on sideways scrolling, content wider than the screen, page
// errors, or a page without its heading; records small touch targets (see the attachment) so they can be fixed.
// Runs once (in the "desktop" project) and resizes the window itself.
import { test, expect, signIn, FAKE, IDS } from './helpers.js';

const WIDTHS = [[320, 640], [390, 844], [768, 1024], [1280, 800]];
const ROUTES = ['overview', 'spending', 'insights', 'compare', 'reports', 'trends', 'history', 'transactions', 'plan', 'moneyday', 'budgets', 'goals', 'manage', 'bills', 'wealth', `account/${IDS.bank}`, `account/${IDS.card}`, 'inbox', 'people', 'import', 'add', 'settings'];
const seed = (data) => fetch(`${FAKE}/__test/seed`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
const day = (n) => { const d = new Date(); d.setUTCDate(d.getUTCDate() - n); return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(d); };

function data() {
  const id = (n) => `63000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const cats = [IDS.catGroceries, IDS.catEating, IDS.catClothes, IDS.catFuel, IDS.catBills, IDS.catGifts];
  const txs = [];
  for (let i = 0; i < 120; i++) {
    const kind = i % 17 === 0 ? 'income' : i % 23 === 0 ? 'refund' : 'spend';
    txs.push({ id: id(i), account_id: [IDS.bank, IDS.spend, IDS.card][i % 3], date: day(i % 80), amount_pence: kind === 'spend' ? -(137 * (i + 3)) % 25000 - 99 : 1000 + i * 31, raw_description: ['Test Supermarket', 'Test Café & Bar — a much longer shop name that keeps going', 'Test Fuel', 'TEST STREAMING SUBSCRIPTION SERVICES LTD 0800', 'Test Salary'][i % 5], kind, category_id: kind === 'income' ? null : cats[i % cats.length], status: i % 29 === 0 ? 'needs_review' : 'reviewed', source: 'manual', fingerprint: `manual|${id(i)}` });
  }
  return {
    transactions: txs,
    people: [{ id: '73000000-0000-4000-8000-000000000001', name: 'Test Person With A Long Name' }],
    splits: [{ transaction_id: id(4), person_id: '73000000-0000-4000-8000-000000000001', amount_pence: 1234 }],
  };
}

test.describe('every page fits every screen', () => {
  test.beforeEach(() => test.skip(test.info().project.name !== 'desktop', 'resizes the window itself'));
  for (const route of ROUTES) {
    test(`#${route.replace(IDS.bank, 'bank').replace(IDS.card, 'card')} at 320, 390, 768 and 1280px`, async ({ page }, info) => {
      await seed(data());
      await signIn(page);
      const small = [];
      for (const [width, height] of WIDTHS) {
        await page.setViewportSize({ width, height });
        await page.goto(`/#${route}`);
        await expect(page.locator('main .page')).toBeVisible({ timeout: 15_000 });
        await expect(page.locator('main h1').first(), `#${route} at ${width}px has its heading`).toBeVisible();
        const report = await page.evaluate(() => {
          const vw = document.documentElement.clientWidth;
          const scrolls = (el) => { for (let p = el.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') return true; } return false; };
          const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
          const wide = [...document.querySelectorAll('main *')].filter((el) => visible(el) && el.getBoundingClientRect().right > vw + 1 && !scrolls(el)).slice(0, 5)
            .map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} right=${Math.round(el.getBoundingClientRect().right)}`);
          const tiny = [...document.querySelectorAll('button, select, input:not([type=hidden]), summary, a.btn, [role=button]')].filter((el) => visible(el) && !el.closest('p, li'))
            .map((el) => ({ el, r: el.getBoundingClientRect() })).filter(({ r }) => Math.min(r.width, r.height) < 24)
            .map(({ el, r }) => `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
          return { scrollWidth: document.documentElement.scrollWidth, vw, wide, tiny };
        });
        expect(report.scrollWidth, `#${route} at ${width}px scrolls sideways`).toBeLessThanOrEqual(report.vw + 1);
        expect(report.wide, `#${route} at ${width}px: content wider than the screen`).toEqual([]);
        if (width <= 390) small.push(...report.tiny.map((t) => `${width}px ${t}`));
      }
      if (small.length) await info.attach('small-touch-targets', { body: [...new Set(small)].join('\n'), contentType: 'text/plain' });
      if (small.length) console.log(`#${route}: ${[...new Set(small)].length} touch targets under 24px\n  ${[...new Set(small)].slice(0, 6).join('\n  ')}`);
    });
  }
});

test.describe('the fixed bars never cover what you need to press', () => {
  test.beforeEach(() => test.skip(test.info().project.name !== 'phone', 'phone layout'));
  for (const [route, name] of [['add', 'Save'], ['settings', 'Add category'], ['people', null], ['wealth', 'Save all balances']]) {
    test(`#${route}: ${name || 'every button'} can be pressed at 320px`, async ({ page }) => {
      await seed(data());
      await signIn(page);
      await page.setViewportSize({ width: 320, height: 568 });
      await page.goto(`/#${route}`);
      await expect(page.locator('main .page')).toBeVisible({ timeout: 15_000 });
      const buttons = name ? [page.getByRole('button', { name, exact: true }).first()] : await page.locator('main button:visible').all();
      for (const b of buttons.slice(0, 15)) {
        await b.scrollIntoViewIfNeeded();
        const hit = await b.evaluate((el) => { const r = el.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return top === el || el.contains(top); });
        expect(hit, `#${route}: "${(await b.textContent())?.trim()}" is covered by something else`).toBe(true);
      }
    });
  }
});
