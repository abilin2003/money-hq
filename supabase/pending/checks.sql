-- Read-only checks for production (they change nothing). Run BEFORE the migrations: every count must be 0.
select 'transactions' as t, count(*) from transactions x join accounts a on a.id = x.account_id where a.user_id <> x.user_id
union all select 'balance_snapshots', count(*) from balance_snapshots x join accounts a on a.id = x.account_id where a.user_id <> x.user_id
union all select 'recurring', count(*) from recurring x join accounts a on a.id = x.account_id where a.user_id <> x.user_id
union all select 'sinking_funds', count(*) from sinking_funds x join accounts a on a.id = x.account_id where a.user_id <> x.user_id
union all select 'goals', count(*) from goals x join accounts a on a.id = x.account_id where a.user_id <> x.user_id
union all select 'import_batches', count(*) from import_batches x join accounts a on a.id = x.account_id where a.user_id <> x.user_id;

-- Run AFTER: 12 new policies, 1 new function, 1 new empty column, the purchase function still there.
select count(*) as new_policies from pg_policies where schemaname = 'public' and policyname like 'own accounts only:%';      -- 12
select proname from pg_proc where proname in ('record_repayment', 'add_purchase_with_ious') order by proname;            -- both
select count(*) as lines, count(after_balance_at) as answered from transactions;                                         -- answered = 0
