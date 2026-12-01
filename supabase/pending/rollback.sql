-- Undo 0013-0015 in production (only if something goes wrong). It puts the database back exactly as it was:
-- no financial data is touched. Do NOT run it after deploying db-changes-awaiting-approval (that app needs 0015);
-- go back to the previous app first. Dropping after_balance_at loses only "after I checked" answers.
do $$
declare t text;
begin
  foreach t in array array['transactions', 'balance_snapshots', 'recurring', 'sinking_funds', 'goals', 'import_batches']
  loop
    execute format('drop policy if exists "own accounts only: add" on public.%I', t);
    execute format('drop policy if exists "own accounts only: change" on public.%I', t);
  end loop;
end;
$$;
drop function if exists public.record_repayment(jsonb);
alter table public.transactions drop column if exists after_balance_at;
-- The purchase function exactly as in 0012:
create or replace function public.add_purchase_with_ious(tx jsonb, ious jsonb)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  t_id uuid := coalesce(nullif(tx->>'id', '')::uuid, gen_random_uuid());
  p_id uuid;
  i jsonb;
  owed bigint := 0;
begin
  for i in select * from jsonb_array_elements(coalesce(ious, '[]'::jsonb)) loop
    if coalesce((i->>'amount_pence')::bigint, 0) <= 0 or coalesce(trim(i->>'name'), '') = '' then
      raise exception 'Each person needs a name and an amount';
    end if;
    owed := owed + (i->>'amount_pence')::bigint;
  end loop;
  if (tx->>'amount_pence')::bigint >= 0 or owed > -(tx->>'amount_pence')::bigint then
    raise exception 'What others owe can''t be more than the purchase';
  end if;

  insert into transactions (id, account_id, date, amount_pence, raw_description, note, kind, status, category_id, tag, from_savings, fund_id, fingerprint, source)
  values (t_id, (tx->>'account_id')::uuid, (tx->>'date')::date, (tx->>'amount_pence')::bigint, coalesce(tx->>'raw_description', ''), nullif(tx->>'note', ''),
          'spend', 'reviewed', nullif(tx->>'category_id', '')::uuid, nullif(tx->>'tag', ''), coalesce((tx->>'from_savings')::boolean, false), nullif(tx->>'fund_id', '')::uuid,
          'manual|' || t_id, 'manual');

  for i in select * from jsonb_array_elements(coalesce(ious, '[]'::jsonb)) loop
    insert into people (name) values (trim(i->>'name'))
      on conflict (user_id, name) do update set name = excluded.name
      returning id into p_id;
    insert into splits (transaction_id, person_id, amount_pence, due_date, note)
      values (t_id, p_id, (i->>'amount_pence')::bigint, nullif(i->>'due_date', '')::date, nullif(i->>'note', ''));
  end loop;
  return t_id;
end;
$$;
grant execute on function public.add_purchase_with_ious(jsonb, jsonb) to authenticated;
