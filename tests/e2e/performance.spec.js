// Performance with years of data (quality audit): 5,000 made-up transactions over three years, 200 IOUs and
// a typed-in balance every month, against the fake database. Times sign-in and every main page, and counts the
// requests made while loading. The limits are generous (a slow CI machine must pass); the timings are attached
// to the report and printed, so a slowdown shows up long before a limit is hit. Laptop size only.
import { test, expect, signIn, FAKE, IDS } from './helpers.js';

const seed = (data) => fetch(`${FAKE}/__test/seed`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
const day = (n) => { const d = new Date(); d.setUTCDate(d.getUTCDate() - n); return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(d); };
const id = (p, n) => `${p}-0000-4000-8000-${String(n).padStart(12, '0')}`;

function bigData(count = 5000) {
  const cats = [IDS.catGroceries, IDS.catEating, IDS.catClothes, IDS.catFuel, IDS.catBills, IDS.catGifts];
  const shops = ['Greenleaf Supermarket', 'Roadstar Fuel', 'Bean There Coffee', 'Streamly', 'Northwind Books', 'Corner Deli', 'Harbour Pizza', 'Metro Travel'];
  const transactions = [];
  for (let i = 0; i < count; i++) {
    const kind = i % 40 === 0 ? 'income' : i % 61 === 0 ? 'refund' : 'spend';
    transactions.push({ id: id('65000000', i), account_id: [IDS.bank, IDS.spend, IDS.card][i % 3], date: day(1 + (i % 1095)), amount_pence: kind === 'income' ? 210000 : kind === 'refund' ? 500 + (i % 900) : -(99 + ((i * 7919) % 15000)), raw_description: shops[i % shops.length], kind, category_id: kind === 'income' ? null : cats[i % cats.length], status: i % 97 === 0 ? 'needs_review' : 'reviewed', source: 'manual', fingerprint: `manual|perf|${i}` });
  }
  const people = Array.from({ length: 20 }, (_, i) => ({ id: id('75000000', i), name: `Made-up Friend ${i + 1}` }));
  const splits = Array.from({ length: 200 }, (_, i) => ({ transaction_id: transactions[(i * 23) % count].id, person_id: people[i % 20].id, amount_pence: 100 + i }))
    .filter((s) => transactions.find((t) => t.id === s.transaction_id).kind === 'spend');
  const balance_snapshots = Array.from({ length: 36 }, (_, m) => ({ id: id('55000000', m), account_id: IDS.isa, date: day(30 * (m + 2)), balance_pence: 500000 + m * 1000 }));
  return { transactions, people, splits, balance_snapshots };
}

test.describe('years of data stay quick', () => {
  test.beforeEach(() => test.skip(test.info().project.name !== 'desktop', 'timed once, at laptop size'));
  test('5,000 transactions: sign in, every main page, search and filters', async ({ page }, info) => {
    test.setTimeout(180_000);
    await seed(bigData());
    const requests = [];
    page.on('request', (r) => { if (r.url().startsWith(FAKE)) requests.push(r.url()); });
    const times = {};
    const time = async (name, fn, limit) => { const t0 = Date.now(); await fn(); times[name] = Date.now() - t0; expect(times[name], `${name} took ${times[name]}ms`).toBeLessThan(limit); };

    await time('sign in and load everything', () => signIn(page), 15_000);
    const loadRequests = requests.length;
    for (const route of ['overview', 'transactions', 'spending', 'insights', 'compare', 'reports', 'trends', 'history', 'plan', 'budgets', 'wealth', `account/${IDS.bank}`, 'people', 'inbox']) {
      await time(`#${route.replace(IDS.bank, 'bank')}`, async () => { await page.goto(`/#${route}`); await expect(page.locator('main h1').first()).toBeVisible(); }, 6_000);
    }
    await page.goto('/#transactions');
    await time('search "pizza"', async () => { await page.getByLabel('Search transactions').fill('pizza'); await page.getByLabel('Search transactions').press('Enter'); await expect(page.locator('details.txd').first()).toContainText(/Pizza/); }, 4_000);
    await time('filter by account', async () => { await page.getByLabel('Account', { exact: true }).selectOption({ label: 'Test Card' }); await expect(page.locator('details.txd').first()).toBeVisible(); }, 4_000);
    const memory = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null);
    times['requests while loading'] = loadRequests;
    if (memory) times['memory used (MB)'] = Math.round(memory / 1048576);
    expect(loadRequests, 'requests made while loading (transactions come 1,000 at a time)').toBeLessThan(40);
    await info.attach('timings', { body: JSON.stringify(times, null, 2), contentType: 'application/json' });
    console.log('[performance]', JSON.stringify(times));
  });
});
