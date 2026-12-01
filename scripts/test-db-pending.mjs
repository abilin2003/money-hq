// Joins the database changes waiting for approval (supabase/pending) into one file to paste into the TEST
// project's SQL Editor: test-results/test-db-pending.sql (not committed). Never run it in production without
// approval. Usage: npm run test-db:pending
import fs from 'node:fs';
import path from 'node:path';

const dir = 'supabase/pending';
const files = fs.readdirSync(dir).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort(); // the migrations only (not checks.sql or rollback.sql)
const sql = files.map((f) => `-- ===== ${f} =====\n${fs.readFileSync(path.join(dir, f), 'utf8')}`).join('\n\n');
fs.mkdirSync('test-results', { recursive: true });
fs.writeFileSync('test-results/test-db-pending.sql', `-- Money HQ: database changes waiting for approval, for the TEST project (money-hq-test) ONLY.\n\n${sql}\n`);
console.log(`Wrote test-results/test-db-pending.sql (${files.length} changes). Paste it into money-hq-test's SQL Editor and run it.`);
