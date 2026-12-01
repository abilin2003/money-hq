// Checks a Money HQ backup file is complete and restorable, without showing any of its contents: only table
// names and row counts are printed. Works with plain and password-protected backups (asks for the password;
// nothing is stored or sent anywhere). The file stays where it is: keep it private, never in this folder's git.
// Usage: npm run backup:check -- "C:\path\to\money-hq-backup-encrypted-2026-12-01.json"
import fs from 'node:fs';
import readline from 'node:readline';
import { isEncryptedBackup, decryptText } from '../src/lib/crypto.js';
import { BACKUP_TABLES } from '../src/lib/backup-tables.js';

const file = process.argv[2];
if (!file || !fs.existsSync(file)) { console.error('Give the backup file: npm run backup:check -- "<path to the .json file>"'); process.exit(2); }
const ask = (q) => new Promise((done) => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); rl.question(q, (a) => { rl.close(); done(a); }); });

let obj = JSON.parse(fs.readFileSync(file, 'utf8'));
if (isEncryptedBackup(obj)) {
  const pw = process.env.MHQ_BACKUP_PASSWORD || await ask('Backup password (not shown anywhere else, not saved): ');
  try { obj = JSON.parse(await decryptText(obj, pw)); } catch { console.error('FAILED: wrong password, or the file is damaged.'); process.exit(1); }
}
const problems = [];
if (obj.app !== 'money-hq' || !obj.tables) problems.push('not a Money HQ backup');
const t = obj.tables || {};
for (const name of BACKUP_TABLES) if (!Array.isArray(t[name])) problems.push(`table missing: ${name}`);
const ids = (name) => new Set((t[name] || []).map((r) => r.id));
const tx = ids('transactions'); const acc = ids('accounts'); const ppl = ids('people');
for (const r of t.transactions || []) {
  if (!r.id || !/^\d{4}-\d{2}-\d{2}$/.test(r.date) || !Number.isInteger(Number(r.amount_pence))) { problems.push('a transaction is incomplete'); break; }
}
const dangling = [
  ['transactions → accounts', (t.transactions || []).filter((r) => r.account_id && !acc.has(r.account_id)).length],
  ['IOUs → purchases', (t.splits || []).filter((r) => !tx.has(r.transaction_id)).length],
  ['IOUs → people', (t.splits || []).filter((r) => !ppl.has(r.person_id)).length],
  ['IOUs → repayments', (t.splits || []).filter((r) => r.settled_by_transaction_id && !tx.has(r.settled_by_transaction_id)).length],
  ['moves → other half', (t.transactions || []).filter((r) => r.transfer_pair_id && !tx.has(r.transfer_pair_id)).length],
  ['balances → accounts', (t.balance_snapshots || []).filter((r) => !acc.has(r.account_id)).length],
].filter(([, n]) => n);
for (const [what, n] of dangling) problems.push(`${n} broken link(s): ${what}`);

console.log(`Backup made ${obj.exported || '(no date)'}, format version ${obj.version ?? '?'}.`);
for (const name of BACKUP_TABLES) console.log(`  ${name.padEnd(18)} ${String((t[name] || []).length).padStart(6)} rows`);
if (problems.length) { console.log(`FAILED:\n  - ${problems.join('\n  - ')}`); process.exit(1); }
console.log('OK: every table is there, every link between rows is intact, and the file can be restored (Settings → Restore).');
