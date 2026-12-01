// Builds the ONE script to paste into production's SQL Editor for migrations 0013-0015 (only after approval):
// test-results/production-0013-0015.sql (not committed). It runs as a single transaction: it first refuses if any
// row points at another user's account, then applies all three, and if anything fails nothing is changed.
// Usage: npm run db:production-sql
import fs from 'node:fs';

const files = ['0013_own_accounts_only.sql', '0014_record_repayment.sql', '0015_after_balance.sql'];
const body = files.map((f) => `-- ===== ${f} =====\n${fs.readFileSync(`supabase/migrations/${f}`, 'utf8').trim()}`).join('\n\n');
const guard = `do $$
begin
  if (select count(*) from transactions x join accounts a on a.id = x.account_id where a.user_id <> x.user_id)
   + (select count(*) from balance_snapshots x join accounts a on a.id = x.account_id where a.user_id <> x.user_id) > 0 then
    raise exception 'STOPPED: rows point at another user''s account. Nothing was changed.';
  end if;
end;
$$;`;
fs.mkdirSync('test-results', { recursive: true });
fs.writeFileSync('test-results/production-0013-0015.sql', `-- Money HQ production migrations 0013-0015. Check the SQL Editor says "money-hq" (NOT money-hq-test).
-- One transaction: all three are applied, or none.
begin;

${guard}

${body}

commit;
`);
console.log('Wrote test-results/production-0013-0015.sql (0013, 0014, 0015 in one transaction). Run it only after approval.');
