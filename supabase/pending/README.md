# Production rollout of migrations 0013-0015 (QA-15, QA-07, QA-09)

The migrations now live in `supabase/migrations/` (the project's record of every database change). Like 0001-0012
they are run by hand in the SQL Editor; Supabase's own migration history isn't used. Already applied and tested in
money-hq-test.

1. **Backup**: a password-protected backup checked with `npm run backup:check -- "<file>"`.
2. **Before**: run the "BEFORE" query in `checks.sql` in production: every count must be 0.
3. **Apply (only with approval)**: `npm run db:production-sql`, then paste `test-results/production-0013-0015.sql`
   into the SQL Editor of **money-hq** (check the name at the top). One transaction: all three or none.
4. **After**: run the "AFTER" queries in `checks.sql`: 12 new policies, both functions, `answered` = 0.
5. Check the live app loads and balances are unchanged, then deploy `db-changes-awaiting-approval`.

`rollback.sql` undoes all three without touching financial data. Safe only BEFORE step 5's deploy; after it,
redeploy the previous app instead and leave the additions in place (dropping the column loses "after I checked"
answers and breaks the new app).
