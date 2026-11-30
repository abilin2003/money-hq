-- QA-15: a row can only point at one of your own accounts. Additive only: restrictive policies are added beside
-- the existing "own rows: ..." ones (both must pass); nothing is dropped and no data changes. Only adding and
-- changing rows are checked, so every row can still be read and deleted by its owner exactly as now.
-- Before running it in production, this should return 0 (it must, in a single-user database):
--   select count(*) from transactions t join accounts a on a.id = t.account_id where a.user_id <> t.user_id;
do $$
declare t text;
begin
  foreach t in array array['transactions', 'balance_snapshots', 'recurring', 'sinking_funds', 'goals', 'import_batches']
  loop
    execute format('drop policy if exists "own accounts only: add" on public.%I', t);
    execute format('drop policy if exists "own accounts only: change" on public.%I', t);
    execute format('create policy "own accounts only: add" on public.%I as restrictive for insert to authenticated with check (account_id is null or exists (select 1 from public.accounts a where a.id = account_id and a.user_id = (select auth.uid())))', t);
    execute format('create policy "own accounts only: change" on public.%I as restrictive for update to authenticated with check (account_id is null or exists (select 1 from public.accounts a where a.id = account_id and a.user_id = (select auth.uid())))', t);
  end loop;
end;
$$;
