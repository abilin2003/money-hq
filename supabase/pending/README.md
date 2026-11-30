# Database changes waiting for approval

These are **not** in `supabase/migrations/` yet, so nothing applies them (including `npm run test-db:schema`).
Each one is additive: no existing data is changed or deleted.

1. `npm run test-db:pending`, then paste `test-results/test-db-pending.sql` into the **money-hq-test** project's
   SQL Editor (check the project name at the top first) and run it.
2. `npm run test:db`: `tests/integration/pending.db.test.js` stops skipping and proves each change.
3. Only with your approval: move the files into `supabase/migrations/`, run them in production's SQL Editor,
   then deploy the branch `db-changes-awaiting-approval` (its app code uses them).

- `0013_own_accounts_only.sql` (QA-15): rows can only point at your own accounts.
- `0014_record_repayment.sql` (QA-07): a repayment and every IOU it clears are saved in one transaction.
- `0015_after_balance.sql` (QA-09): remembers "this happened after I checked my balance" on a line.
