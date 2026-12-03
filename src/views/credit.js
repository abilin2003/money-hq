// A credit account's arrangement (e.g. Very Pay, Very Take 3), on the account's page: what you bought on it, what
// you've paid, what's still owed, the arrangement's name, the statement (Awaiting statement until you type the real
// due date and amount), and money you've set aside for it. Only your answers are saved (in settings); no
// transaction is created or changed here, and no due date or instalment is ever assumed.
import { h } from '../ui/dom.js';
import { formatPence, parsePence } from '../lib/money.js';
import { shortDay, alertLine } from '../ui/parts.js';
import { addDays } from '../lib/dates.js';
import { addSnapshot, saveSettings } from '../lib/data.js';
import { creditSummary } from '../lib/essentials.js';

export function creditCard(ctx, a, rerender) {
  const all = ctx.ref.settings?.extra?.credit || {};
  const info = all[a.id] || {};
  const c = creditSummary(a, ctx.ref.snapshots || [], ctx.transactions, ctx.today, info);
  const money = (p) => (p === null || p === undefined ? '' : (p / 100).toFixed(2));

  // ---- not started: say what it owed before its first purchase (usually nothing, for a new account)
  let start = null;
  if (!c.started) {
    const before = h('input', { class: 'input', type: 'date', value: ctx.today, max: ctx.today, 'aria-label': 'Date of the first purchase' });
    const go = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
      if (!before.value) { alertLine(go, 'Choose the date of the first purchase.', before); return; }
      go.disabled = true;
      try {
        const snap = await addSnapshot(a.id, addDays(before.value, -1), 0);
        ctx.ref.snapshots = [...(ctx.ref.snapshots || []), snap].sort((x, y) => x.date.localeCompare(y.date));
        rerender();
      } catch (err) { go.disabled = false; alertLine(go, err.message); }
    } }, 'Start from £0 owed');
    start = h('div', null,
      h('p', { class: 'small', style: { marginTop: 0 } }, 'To work out what you owe, Money HQ needs a starting point. For a new account it owed nothing before your first purchase: choose that purchase’s date.'),
      h('div', { class: 'repay-grid' }, h('label', { class: 'field' }, 'First purchase on', before)),
      h('div', { class: 'explain-btns' }, go));
  }

  // ---- your answers: the arrangement, the statement (when you have it), money set aside
  const name = h('input', { class: 'input', value: info.arrangement || '', placeholder: 'e.g. Very Take 3', 'aria-label': 'Arrangement' });
  const due = h('input', { class: 'input', type: 'date', value: info.due_date || '', 'aria-label': 'Next payment due (from the statement)' });
  const dueAmt = h('input', { class: 'input money', inputmode: 'decimal', value: money(info.due_pence), placeholder: 'from the statement', 'aria-label': 'Next payment amount (from the statement)' });
  const reserved = h('input', { class: 'input money', inputmode: 'decimal', value: money(info.reserved_pence), placeholder: '0.00', 'aria-label': 'Set aside for repayments' });
  const save = h('button', { class: 'btn', type: 'button', onclick: async () => {
    const dp = dueAmt.value.trim() ? parsePence(dueAmt.value) : null;
    const rp = reserved.value.trim() ? parsePence(reserved.value) : 0;
    if (dueAmt.value.trim() && (dp === null || dp <= 0)) { alertLine(save, 'Type the payment amount in numbers, e.g. 66.40 (or leave it empty).', dueAmt); return; }
    if (rp === null || rp < 0) { alertLine(save, 'Type the amount set aside in numbers, e.g. 50.00.', reserved); return; }
    if (dp !== null && !due.value) { alertLine(save, 'Add the due date too, from the statement.', due); return; }
    save.disabled = true;
    try {
      const next = { arrangement: name.value.trim() || null, due_date: due.value || null, due_pence: dp, reserved_pence: rp };
      ctx.ref.settings = await saveSettings(ctx.ref.settings, { extra: { credit: { ...all, [a.id]: next } } });
      ctx.creditSaved = 'Saved.';
      rerender();
    } catch (err) { save.disabled = false; alertLine(save, err.message); }
  } }, 'Save');
  const note = ctx.creditSaved; ctx.creditSaved = null;

  const stat = (label, p, cls = '') => h('div', null, h('span', { class: 'muted' }, label), h('span', { class: cls }, p === null ? '–' : formatPence(p)));
  return h('section', { class: 'card', 'aria-labelledby': 'cr-h' },
    h('div', { class: 'ch' }, h('h2', { id: 'cr-h' }, c.arrangement || 'Credit arrangement'),
      h('span', { class: `chip ${c.status === 'awaiting statement' ? 'warn' : ''}` }, c.status === 'awaiting statement' ? 'Awaiting statement' : `Next payment ${c.duePence !== null ? formatPence(c.duePence) : ''} due ${shortDay(c.dueDate)}`)),
    start || h('div', { class: 'stats' }, stat('Bought on it', c.purchases), stat('Paid off', c.paid, 'good'), c.refunds ? stat('Refunded', c.refunds) : null, stat('Still owed', c.owed, c.owed > 0 ? 'over' : ''),
      stat('Set aside for it', c.reserved), stat('Still to set aside', c.stillToFind)),
    h('p', { class: 'muted small' }, `To record a purchase: Add → Spent, paid with ${a.name}. A repayment: Add → Move, from the bank account you paid from to ${a.name}. It lowers what you owe and isn’t counted as spending again. Money you set aside is only a note: it doesn’t change any balance.`),
    h('div', { class: 'repay-grid' }, h('label', { class: 'field' }, 'Arrangement', name), h('label', { class: 'field' }, 'Set aside for repayments', reserved)),
    h('div', { class: 'repay-grid' }, h('label', { class: 'field' }, 'Next payment due (from the statement)', due), h('label', { class: 'field' }, 'Next payment amount', dueAmt)),
    h('div', { class: 'explain-btns' }, save, note ? h('span', { class: 'good small', role: 'status' }, note) : null));
}
