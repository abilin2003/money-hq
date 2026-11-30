-- QA-07: recording a repayment in ONE database transaction. The repayment line (new, or a payment already in
-- your records) and every IOU it clears are saved together, or none of them is: never money counted as paid back
-- while the IOU still shows as owed. IOUs are cleared oldest first; a part payment splits one IOU into the part
-- paid and the rest (the same rules as src/lib/ious.js). security invoker: Row Level Security applies as in the app.
-- p: { person_id, amount_pence (> 0), note, and either use_id (an existing payment of exactly that amount)
--      or account_id, date, raw_description (a new repayment) }
create or replace function public.record_repayment(p jsonb)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  amt bigint := (p->>'amount_pence')::bigint;
  who uuid := (p->>'person_id')::uuid;
  t_id uuid;
  owed bigint;
  s record;
  left_over bigint;
begin
  if amt is null or amt <= 0 then raise exception 'Type the amount they paid'; end if;
  -- Lock this person's open IOUs, so two repayments at the same moment can't both clear the same one.
  perform 1 from splits where person_id = who and settled_by_transaction_id is null for update;
  select coalesce(sum(amount_pence), 0) into owed from splits where person_id = who and settled_by_transaction_id is null;
  if owed = 0 then raise exception 'They don''t owe you anything'; end if;
  if amt > owed then raise exception 'That''s more than they owe'; end if;

  if nullif(p->>'use_id', '') is not null then
    update transactions set kind = 'repayment', category_id = null, status = 'reviewed', note = nullif(p->>'note', '')
      where id = (p->>'use_id')::uuid and amount_pence = amt and kind <> 'transfer'
      returning id into t_id;
    if t_id is null then raise exception 'That payment can''t be used: it isn''t yours, or its amount is different'; end if;
  else
    t_id := gen_random_uuid();
    insert into transactions (id, account_id, date, amount_pence, raw_description, note, kind, status, fingerprint, source)
      values (t_id, (p->>'account_id')::uuid, (p->>'date')::date, amt, coalesce(p->>'raw_description', ''), nullif(p->>'note', ''),
              'repayment', 'reviewed', 'manual|' || t_id, 'manual');
  end if;

  left_over := amt;
  for s in
    select sp.id, sp.amount_pence, sp.transaction_id from splits sp left join transactions t on t.id = sp.transaction_id
    where sp.person_id = who and sp.settled_by_transaction_id is null
    order by t.date nulls first, sp.amount_pence, sp.id
  loop
    exit when left_over <= 0;
    if s.amount_pence <= left_over then
      update splits set settled_by_transaction_id = t_id where id = s.id;
      left_over := left_over - s.amount_pence;
    else
      update splits set amount_pence = left_over, settled_by_transaction_id = t_id where id = s.id;
      insert into splits (transaction_id, person_id, amount_pence) values (s.transaction_id, who, s.amount_pence - left_over);
      left_over := 0;
    end if;
  end loop;
  return t_id;
end;
$$;
grant execute on function public.record_repayment(jsonb) to authenticated;
