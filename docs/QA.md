# Quality audit (30 November 2026, branch `quality-audit`)

A full quality, financial-integrity, usability and reliability audit of Money HQ, using made-up data only
(the fake database, and the separate `money-hq-test` Supabase project). No real financial record was read,
created, changed or deleted, no migration was applied anywhere, and nothing was deployed.

## Readiness

**Ready for everyday use, with minor known limitations**, once this branch is merged. The audit found and fixed
three critical and four high-severity money problems (wrong card balances, an overdrawn balance saved as
positive, statement imports silently dropping habit purchases, half-saved IOU repayments and an app freeze).
Each now has a regression test. One open question needs your decision (QA-09, below): what a balance you type in
today includes. It's a choice of rule, not a crash or a data loss.

## What was run

| Kind | Count | Result |
|---|---|---|
| Seeded financial scenarios, every `npm test` (50 per group, groups A to J) | 520 | all pass |
| Deep stress runs (seeds 777, 4242 and 20261201) | 4,179 + 1,059 + 10,419 | all pass after the fixes (the first run found 3 issues, below) |
| Fixed regression tests for the bugs found (`tests/unit/scenarios/regressions.test.js`) | 12 | all pass; the money ones fail on the old code |
| Other unit tests (existing) | 363 | all pass (895 unit tests in all) |
| Browser tests (laptop 1280px and phone 390px), including 23 new journeys and failure tests | 137 runs (27 skipped by design: the layout and performance checks run once) | all pass |
| Layout sweep: 22 pages at 320, 390, 768 and 1280px, plus 4 "not covered by the fixed bars" checks at 320px | 88 page-width checks | no sideways scrolling or overflow anywhere |
| Real-database tests on `money-hq-test` (Row Level Security, integrity, all-or-nothing saving) | 14 | all pass |
| Performance with 5,000 transactions, 3 years, 200 IOUs | 1 run | load 1.2s; every page under 0.15s; 22 requests; 26 MB |

A **scenario** is one seeded sequence of everyday money events (from 5 to about 2,000 of them), checked against
an independent reference ledger: every account balance, net worth, the Wealth groups, money owed to you per
person, spending by bucket and in total, spending from savings, income, the explorer's lines, and conservation
(net worth only changes through income, your share of spending and money that left without a second side).
Groups: A everyday spending with corrections, B income and moves, C the credit card, D IOUs and split bills,
E pay cycles and budgets, F savings and investments, G searching thousands of lines, H statement imports,
I years of use (leap days, clock changes, salary rises), J unexpected input.

## Financial rules verified (invariants)

- A move between your accounts changes both balances and never net worth, spending or income (A, B, F, browser).
- Spending lowers net worth by exactly your share; money friends owe you is an asset until repaid (A, D).
- A card purchase is a debt; a refund lowers it; paying it off is a move, never spending, and is taken off once
  even when it appears on both statements (C, QA-01, QA-03).
- An IOU repayment is never income; repayments in instalments, into any account, always leave the IOUs adding
  up, and paying more than is owed is refused with nothing changed (D, J).
- Waiting inbox lines never move a balance; approving one counts it once (H, browser).
- Each real bank line ends up in Money HQ exactly once across overlapping statements, re-imports and other
  export formats; a typed entry is linked or offered as a match, never silently duplicated (H, QA-10).
- Every day belongs to exactly one pay cycle, across years and leap days, with and without typed paydays (E).
- Every whole-pence amount survives being shown and typed back; typed amounts round half away from zero (J).
- Typed-in balances are never invented: no balance means "not entered", never £0 (I, existing tests).

## Findings

Severity: **Critical** money shown or saved wrong; **High** core saving or importing unreliable; **Medium**
everyday problem; **Low** polish. "Test" names the regression test that failed before the fix.

| # | Severity | Area | What went wrong | Status |
|---|---|---|---|---|
| QA-01 | Critical | Credit card | A refund onto the card didn't lower what you owe (`cardOwed` ignored refunds), so the card balance and net worth were wrong by the refund. | **Fixed.** Unit QA-01, browser "QA-01", scenarios C |
| QA-02 | High | Credit card | Paying off more than you owed showed £0 owed, losing the credit from net worth. | **Fixed:** shows "Card in credit" and counts it. Unit and browser QA-02 |
| QA-03 | Critical | Credit card | A repayment imported from the bank statement and again from the card statement (not linked as a move) was taken off twice. | **Fixed:** matched one to one within a week. Unit QA-03, scenarios C |
| QA-04 | High | Pay cycles | With a usual payday of the 1st (or 2nd), a weekend could make the next predicted payday the same day: the app froze for good. | **Fixed.** Unit QA-04, scenarios E |
| QA-05 | Medium | Pay cycles | With no paydays typed in, cycles ran from the 1st to the next payday (about two months) and overlapped, so a day's spending counted in two cycles. | **Fixed.** Unit QA-05, scenarios E |
| QA-06 | Critical | Wealth | Wealth → Update balances saved every balance as positive: an overdrawn −£45.50 became +£45.50. | **Fixed.** Browser QA-06 |
| QA-07 | High | IOUs | Recording a repayment is several saves. If a later one failed, the repayment stayed but the IOU stayed open (counted twice in net worth; trying again added a second repayment). A failed part payment could also lose what was still owed. | **Fixed:** undone on failure, with a clear message. Browser QA-07 (two failure points) |
| QA-08 | Medium | IOUs | Deleting a recorded repayment reopened the IOU in the database, but the screen showed it as paid until a reload. | **Fixed.** Browser QA-08 |
| QA-09 | High (decision) | Balances | A balance typed in today counts as including everything dated today, so a purchase you record later today never lowers it until the next typed-in balance. | **Your decision** (below). Message now says exactly what's included; unit QA-09 pins the current rule |
| QA-10 | High | Imports | A purchase repeated at the same shop and price on consecutive days (a daily coffee) was dropped as a "duplicate" when the next statement was imported. | **Fixed:** same-format lines match only by their exact bank line; other formats one to one. Unit QA-10, scenarios H |
| QA-11 | Low | Imports | A damaged date such as `11/05/202` was read as the year 202. | **Fixed.** Unit QA-11, scenarios Hb |
| QA-12 | Low | Add form | For money in and moves, the account and description boxes were announced to screen readers as "Paid with" and "Where". | **Fixed** (names match the visible labels) |
| QA-13 | Low | Phone | Tick-boxes were 18px on touch screens (under the 24px minimum). | **Fixed** for touch screens |
| QA-14 | Medium | Imports | Bank files go into accounts with fixed names ("Ulster Bank", "Revolut", "Monzo savings", "Capital One"). After renaming one, imports failed with a vague message. | **Message fixed** (says which name and where to fix it); the fixed names remain a limitation. Browser QA-14 |
| QA-15 | Low (security) | Database | Row Level Security checks whose row it is, not whose account it points at: another signed-in user who knew one of your account ids (random UUIDs) could add a row pointing at it. You'd never see it, but it could stop that account being deleted. | **Needs a database change**, proposed below; not applied |
| QA-16 | Low | Insights | Shops are grouped by the first word of the description, so "Tesco Stores" and "Tesco Bank" count as one shop. | Known limitation |
| QA-17 | Low | Credit card | You can't type a card balance that's in credit (only what you owe). The computed balance can now be in credit. | Known limitation |

Not bugs, but found and corrected in the tests themselves: three reference-model mistakes in the first deep run
(a card statement can't include a payment the card receives later; a search for "£" alone isn't an amount).

## Decisions for you

**QA-09: what a balance typed in today includes.** Today's rule: a balance dated today includes everything
dated today, so a lunch you record after typing this morning's balance isn't counted until you next type a
balance. The alternative: count entries you add *after* typing the balance (the database already timestamps
both, so no migration is needed). Its own risk: if you type the balance at noon and *then* catch up on a coffee
you bought at 8am, the coffee would be counted twice. Recommendation: switch to the alternative if you mostly
record purchases as you go (live tracking), keep today's rule if you mostly catch up afterwards. Until you
decide, the save message says exactly what's included.

**QA-15: close the cross-account reference (database change, needs your approval).** Proposed SQL, to run in
`money-hq-test` first, then production only with your go-ahead (it only adds checks; no data changes):

```sql
-- Only your own accounts can be used on your transactions and typed-in balances. These are added alongside the
-- existing "own rows: ..." policies from 0002_rls.sql (restrictive policies must also pass); nothing is dropped.
create policy "own accounts only" on public.transactions as restrictive for all to authenticated
  using (account_id is null or exists (select 1 from public.accounts a where a.id = account_id and a.user_id = (select auth.uid())))
  with check (account_id is null or exists (select 1 from public.accounts a where a.id = account_id and a.user_id = (select auth.uid())));
create policy "own accounts only" on public.balance_snapshots as restrictive for all to authenticated
  using (exists (select 1 from public.accounts a where a.id = account_id and a.user_id = (select auth.uid())))
  with check (exists (select 1 from public.accounts a where a.id = account_id and a.user_id = (select auth.uid())));
```

Not applied or tested anywhere yet (applying it needs the SQL Editor). `tests/integration/integrity.db.test.js` →
"known limit" documents today's behaviour and would be changed to expect a refusal.

## Feature coverage

"Logic" = unit tests or scenarios on the calculation; "Browser" = a journey that does it and checks the result;
"Layout" = opened at four screen widths and checked for overflow and errors only.

| Area (page) | What you can do | Logic | Browser | Layout |
|---|---|---|---|---|
| Add (Type one) | spend, money in, move; split or IOU; categories; duplicate warning | scenarios A–D, J | add-transaction, save-reliability, journeys | yes |
| Add (Say or paste) | describe purchases in words | say, interpret | **none** | yes |
| Transactions | period, search, filters, paging, edit, delete, link repayment | txfilter, scenarios G | transactions-hub, journeys | yes |
| Account page | balance, verify, history, recent lines | balances, scenarios A–F, I | balance-history, journeys | yes |
| Wealth | net worth, groups, update balances | balances, scenarios F | journeys (QA-02, QA-06) | yes |
| Overview | cycle figures, accounts, bills, insights | consistency, state | navigation | yes |
| Review inbox | approve, not sure, always do this, bulk approve | review, inbox-unsure, scenarios H | journeys (approve one) | yes |
| IOUs | record repayment, instalments, link existing payment | ious, shares, scenarios D | ious, journeys (QA-07, QA-08) | yes |
| Import | statements, duplicates, matches, missing entries | import, statement-check, workflows, scenarios H | journeys (import, QA-14) | yes |
| Settings | paydays, accounts, categories, backup and restore | crypto, category-rules | categories, pension, journeys (backup and restore) | yes |
| Budgets, Payday plan, Money day | budgets, safe to spend, card repayment line | budget, planning, scenarios E | **none** | yes |
| Goals, Manage, Bills | goals, bill dates, leftovers | analytics, budget, scenarios E | **none** | yes |
| Spending, Insights, Compare, Reports, Trends, History | analytics and reports | summary, explore, insights, report, consistency | **none** | yes |
| Navigation | sections, back, collapsible accounts | nav, back-nav | navigation | yes |

## Not tested (remaining gaps)

- Browser journeys for Say or paste, Budgets, Payday plan, Money day, Goals, Bills, and the analytics pages
  (their numbers are covered by logic tests and they're opened at every width, but nobody presses their buttons).
- Two tabs or devices changing the same record at once: the last save wins; not tested.
- An expired sign-in in the middle of saving: not tested in the browser.
- Real bank files: imports are tested with synthetic files in each format, not real exports. Capital One files
  aren't supported yet.
- Real phones: Chromium with phone sizes and touch emulation, not iOS Safari or Android Chrome.
- Accessibility: labels, roles and touch sizes checked; no full screen-reader or keyboard-only audit.
- The real database: purchases with IOUs, integrity and security are proven there; imports, budgets and
  restoring a backup are proven against the fake only.

## Running it again (no Claude needed)

See TESTING.md. In short: `npm run check:quick` while working, `npm run check` before a release,
`npm run test:stress` for the deep money test (also every Monday on GitHub), `npm run test:db` for the real
test database, and `npm run demo:fake` to try the app with made-up data. A failing scenario prints the exact
command that replays it.
