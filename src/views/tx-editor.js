// Editing one transaction: what it is, a note, a tag, splitting it with friends (only your share counts as
// spending), and linking money in to an IOU it pays back.
import { payFromAccounts, receiveAccounts, checkMoneyOut } from '../lib/spend-accounts.js';
import { h } from '../ui/dom.js';
import { formatPence, parsePence } from '../lib/money.js';
import { equalShares, suggestIouMatches } from '../lib/analytics.js';
import { shortDay, alertLine } from '../ui/parts.js';
import { updateTransaction, enrich, addPerson, addSplit, removeSplit, settleSplit, deleteTransaction, updateSplit } from '../lib/data.js';
import { checkSplitChange } from '../lib/shares.js';
import { isIsoDate } from '../lib/dates.js';
import { decode } from './inbox.js';
import { fundSelect, readFund } from '../ui/fund-picker.js';

const KINDS_OUT = [['kind:transfer', 'Move between my accounts'], ['kind:invested', 'Invested'], ['kind:saved', 'Saved (sinking fund)']];
const KINDS_IN = [['kind:repayment', 'A friend paying me back'], ['kind:income', 'Income (salary, freelance, gift)'], ['kind:invested', 'Taken out of an ISA or investments'], ['kind:transfer', 'Move between my accounts']];

export function choiceSelect(ctx, t, label = 'What is it?') {
  const groups = ctx.ref.buckets.map((b) => h('optgroup', { label: t.amount_pence < 0 ? b.name : `Refund: ${b.name}` },
    ctx.ref.categories.filter((c) => (c.is_active || c.id === t.category_id) && c.bucket_id === b.id).map((c) => h('option', { value: `cat:${c.id}`, selected: c.id === t.category_id && ['spend', 'refund'].includes(t.kind) }, c.is_active ? c.name : `${c.name} (archived)`))));
  const kinds = (t.amount_pence < 0 ? KINDS_OUT : KINDS_IN).map(([v, l]) => h('option', { value: v, selected: v === `kind:${t.kind}` && !t.category_id }, l));
  return h('select', { class: 'input', 'aria-label': label }, h('option', { value: '' }, 'Choose…'), h('optgroup', { label: 'Not spending' }, kinds), ...groups);
}

// opts.onCancel: a Cancel button that closes the editor without saving.
export function txEditor(ctx, t, rerender, opts = {}) {
  const txById = Object.fromEntries(ctx.all.map((x) => [x.id, x]));
  const personName = (id) => ctx.ref.people.find((p) => p.id === id)?.name || 'Someone';
  const mySplits = ctx.ref.splits.filter((s) => s.transaction_id === t.id);
  const kind = choiceSelect(ctx, t);
  const descIn = h('input', { class: 'input', value: t.raw_description || '', placeholder: 'Merchant or description', 'aria-label': 'Merchant or description' });
  const note = h('input', { class: 'input', value: t.note || '', placeholder: 'Note', 'aria-label': 'Note' });
  const tag = h('input', { class: 'input', value: t.tag || '', placeholder: 'Tag, e.g. Cousins visit', 'aria-label': 'Tag or event' });
  const savings = fundSelect(ctx, { fromSavings: t.from_savings, fundId: t.fund_id });
  // Your own entries: the amount, date and account can be corrected too. Balances are always worked out from
  // the lines, so they follow straight away; the other half of a move is kept in step.
  const own = t.source === 'manual' || !String(t.source || '').startsWith('import:');
  const pairLocked = Boolean(t.transfer_pair_id); // one half of a move: amount and date can't be changed safely (see below)
  const amountIn = own ? h('input', { class: 'input money', inputmode: 'decimal', value: (Math.abs(t.amount_pence) / 100).toFixed(2), 'aria-label': 'Amount', disabled: pairLocked }) : null;
  const dateIn = own ? h('input', { class: 'input', type: 'date', value: t.date, 'aria-label': 'Date', disabled: pairLocked }) : null;
  const accIn = own ? h('select', { class: 'input', 'aria-label': t.amount_pence < 0 ? 'Paid with' : 'Into' }, (t.amount_pence < 0 ? payFromAccounts(ctx.ref.accounts, t.account_id) : receiveAccounts(ctx.ref.accounts, t.account_id)).map((a) => h('option', { value: a.id, selected: a.id === t.account_id }, a.name))) : null;
  const pair = t.transfer_pair_id ? txById[t.transfer_pair_id] : null;
  // A payment that cleared someone's IOU: its amount is what was paid back, so it can't change (undo the repayment on IOUs first).
  const clearsIous = ctx.ref.splits.filter((s) => s.settled_by_transaction_id === t.id);
  const save = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
    const choice = kind.value ? decode(kind.value, t.amount_pence) : null;
    const line = {};
    // A move can't be turned into something else: the other half would be left behind.
    if (pair && choice && choice.kind !== t.kind) { alertLine(save, `This is one half of a move between your accounts, so it can’t be turned into something else here. Delete the move (both halves go) and add it again.`, kind); return; }
    if (descIn.value.trim() !== (t.raw_description || '')) { if (!descIn.value.trim()) { alertLine(save, 'The description can’t be empty.', descIn); return; } line.raw_description = descIn.value.trim(); }
    if (own) {
      const p = parsePence(amountIn.value);
      if (!p || p <= 0) { alertLine(save, amountIn.value.trim() && p === null ? `“${amountIn.value.trim()}” isn’t an amount. Type it in numbers, e.g. 4.50.` : 'Type the amount, e.g. 4.50.', amountIn); return; }
      if (!isIsoDate(dateIn.value)) { alertLine(save, 'Choose a real date.', dateIn); return; }
      if (pairLocked && (p !== Math.abs(t.amount_pence) || dateIn.value !== t.date)) { alertLine(save, `This is one half of a move between your accounts. Its amount and date are locked for now, because changing one half and then the other can’t yet be done as a single safe step. Delete the move (both halves go) and add it again to change them.`, amountIn); return; }
      if (p !== Math.abs(t.amount_pence) && clearsIous.length) { alertLine(save, `This payment cleared ${clearsIous.length === 1 ? 'an IOU' : `${clearsIous.length} IOUs`}, so its amount can’t change. Undo the repayment on the IOUs page first.`, amountIn); return; }
      if (p !== Math.abs(t.amount_pence)) {
        const ok = checkSplitChange(mySplits, -t.amount_pence, { total: p });
        if (t.amount_pence < 0 && ok.error) { alertLine(save, ok.error, amountIn); return; }
        line.amount_pence = t.amount_pence < 0 ? -p : p;
      }
      if (dateIn.value !== t.date) line.date = dateIn.value;
      if (accIn.value !== t.account_id) {
        if (pair && accIn.value === pair.account_id) { alertLine(save, 'A move needs two different accounts.', accIn); return; }
        { const m = checkMoneyOut(ctx.ref.accounts, accIn.value, t.amount_pence); if (m) { alertLine(save, m, accIn); return; } }
        line.account_id = accIn.value;
      }
    }
    save.disabled = true;
    try {
      const saved = await updateTransaction(t.id, { ...(choice || {}), ...line, note: note.value.trim() || null, tag: tag.value.trim() || null, ...readFund(savings, t.amount_pence < 0), status: choice || t.status === 'reviewed' ? 'reviewed' : t.status });
      ctx.replace(enrich(saved, ctx.ref));
      rerender();
    } catch (err) { save.disabled = false; alertLine(save, /^Not saved/.test(err.message) ? err.message : `Not saved: ${err.message}`); }
  } }, 'Save');

  const parts = [h('div', { class: 'edit-grid' }, descIn), own ? h('div', { class: 'edit-grid' }, amountIn, dateIn, accIn) : h('p', { class: 'muted small', style: { margin: 0 } }, 'This line came from a bank statement, so its amount, date and account stay as the bank has them. You can change its description, category and notes.'), h('div', { class: 'edit-grid' }, kind, note, tag), h('div', { class: 'explain-btns' }, save, opts.onCancel ? h('button', { class: 'btn', type: 'button', onclick: opts.onCancel }, 'Cancel') : null), pair ? h('p', { class: 'muted small', style: { margin: 0 } }, `A move: the other half is ${formatPence(Math.abs(pair.amount_pence))} ${pair.amount_pence > 0 ? 'into' : 'out of'} ${pair.accountName}. Its amount and date are locked for now (they must change together, which can’t be done as one safe step yet).`) : null].filter(Boolean);
  if (t.amount_pence < 0) parts.push(h('label', { class: 'field' }, 'Paid for by (savings count in total spending, not this cycle’s budget)', savings));

  // ---- split (money out only)
  if (t.amount_pence < 0 && t.kind === 'spend') {
    const yours = -t.amount_pence - mySplits.reduce((a, s) => a + s.amount_pence, 0);
    const who = h('input', { class: 'input', placeholder: 'Friend’s name', 'aria-label': 'Split with', list: 'people-list' });
    const amt = h('input', { class: 'input money', inputmode: 'decimal', placeholder: (equalShares(t.amount_pence, 1)[0] / 100).toFixed(2), 'aria-label': 'Their share' });
    const many = h('input', { class: 'input', type: 'number', min: '1', max: '20', value: '1', 'aria-label': 'Number of friends for an equal split', style: { width: '80px' } });
    const add = h('button', { class: 'btn', type: 'button', onclick: async () => {
      const names = who.value.split(',').map((x) => x.trim()).filter(Boolean);
      if (!names.length) { alertLine(add, 'Type a name (or several, separated by commas).'); return; }
      const each = amt.value.trim() ? parsePence(amt.value) : equalShares(t.amount_pence, Math.max(names.length, +many.value || 1))[0];
      if (!each || each <= 0) { alertLine(add, 'Type their share, e.g. 20.00.'); return; }
      try {
        for (const name of names) {
          const person = ctx.ref.people.find((p) => p.name.toLowerCase() === name.toLowerCase()) || await addPerson(name);
          if (!ctx.ref.people.some((p) => p.id === person.id)) ctx.ref.people.push(person);
          ctx.ref.splits.push(await addSplit({ transaction_id: t.id, person_id: person.id, amount_pence: each }));
        }
        ctx.refresh();
        rerender();
      } catch (err) { alertLine(add, err.message); }
    } }, 'Add split');
    parts.push(h('div', { class: 'split' },
      h('p', { class: 'small', style: { margin: '0 0 6px', fontWeight: 600 } }, mySplits.length ? `Paid ${formatPence(-t.amount_pence)}: your share ${formatPence(yours)}, others owe ${formatPence(-t.amount_pence - yours)}` : 'Split it, or someone paying you back'),
      mySplits.map((s) => {
        const paidBack = Boolean(s.settled_by_transaction_id);
        const amt = paidBack ? null : h('input', { class: 'input money', inputmode: 'decimal', value: (s.amount_pence / 100).toFixed(2), 'aria-label': `${personName(s.person_id)} owes`, style: { width: '96px' } });
        const change = paidBack ? null : h('button', { class: 'linkbtn', type: 'button', onclick: async () => {
          const pence = parsePence(amt.value);
          if (pence === s.amount_pence) return;
          const ok = checkSplitChange(mySplits, -t.amount_pence, { setAmount: { id: s.id, pence } });
          if (ok.error) { alertLine(change, ok.error); return; }
          // Changing what's owed is confirmed first: tap again.
          if (change.dataset.armed !== '1') { change.dataset.armed = '1'; change.textContent = `Tap again: ${personName(s.person_id)} owes ${formatPence(pence)}, your share ${formatPence(ok.myShare)}`; return; }
          try { const saved = await updateSplit(s.id, { amount_pence: pence }); ctx.ref.splits = ctx.ref.splits.map((x) => (x.id === saved.id ? saved : x)); ctx.refresh(); rerender(); } catch (err) { alertLine(change, err.message); }
        } }, 'Change');
        const remove = paidBack ? null : h('button', { class: 'linkbtn', type: 'button', onclick: async () => {
          const ok = checkSplitChange(mySplits, -t.amount_pence, { remove: s.id });
          if (ok.error) { alertLine(remove, ok.error); return; }
          if (remove.dataset.armed !== '1') { remove.dataset.armed = '1'; remove.textContent = `Tap again to remove: your share becomes ${formatPence(ok.myShare)}`; return; }
          try { await removeSplit(s.id); ctx.ref.splits = ctx.ref.splits.filter((x) => x.id !== s.id); ctx.refresh(); rerender(); } catch (err) { alertLine(remove, err.message); }
        } }, 'Remove');
        return h('div', { class: 'iou-link' },
          h('span', null, h('span', null, personName(s.person_id)), h('br'), h('span', { class: 'muted small' }, paidBack ? 'paid back' : `owes you${s.due_date ? `, expected by ${shortDay(s.due_date)}` : ''}${s.note ? ` · ${s.note}` : ''}`)),
          paidBack ? h('span', null, formatPence(s.amount_pence)) : h('span', { class: 'iou-edit' }, amt, change, remove));
      }),
      h('div', { class: 'edit-grid' }, who, amt, h('label', { class: 'check' }, 'Equal split with', many, 'friend(s)'), add),
      h('datalist', { id: 'people-list' }, ctx.ref.people.map((p) => h('option', { value: p.name })))));
  }

  // ---- money in: link to an open IOU
  if (t.amount_pence > 0) {
    const open = ctx.ref.splits.filter((s) => !s.settled_by_transaction_id);
    const linked = ctx.ref.splits.filter((s) => s.settled_by_transaction_id === t.id);
    const suggested = suggestIouMatches(t, open, ctx.ref.people, txById);
    const pick = h('select', { class: 'input', 'aria-label': 'IOU this pays back' }, h('option', { value: '' }, 'Pays back an IOU…'),
      [...suggested, ...open.filter((s) => !suggested.includes(s))].map((s) => h('option', { value: s.id }, `${suggested.includes(s) ? '★ ' : ''}${personName(s.person_id)} · ${formatPence(s.amount_pence)} · ${txById[s.transaction_id]?.raw_description || ''} (${shortDay(txById[s.transaction_id]?.date || t.date)})`)));
    const link = h('button', { class: 'btn', type: 'button', onclick: async () => {
      if (!pick.value) return;
      try {
        const saved = await settleSplit(pick.value, t.id);
        ctx.ref.splits = ctx.ref.splits.map((s) => (s.id === saved.id ? saved : s));
        if (t.kind !== 'repayment') ctx.replace(enrich(await updateTransaction(t.id, { kind: 'repayment', category_id: null, status: 'reviewed' }), ctx.ref));
        ctx.refresh();
        rerender();
      } catch (err) { alertLine(link, err.message); }
    } }, 'Link');
    parts.push(h('div', { class: 'split' },
      linked.length ? h('p', { class: 'small', style: { margin: '0 0 6px' } }, `Clears: ${linked.map((s) => `${personName(s.person_id)} ${formatPence(s.amount_pence)}`).join(', ')}`) : null,
      open.length ? h('div', { class: 'edit-grid' }, pick, link) : h('p', { class: 'muted small', style: { margin: 0 } }, 'No open IOUs to link.'),
      suggested.length ? h('p', { class: 'muted small', style: { margin: '6px 0 0' } }, '★ matches the name and amount.') : null));
  }

  if (t.source === 'manual') {
    const del = h('button', { class: 'linkbtn', type: 'button', onclick: async () => {
      if (mySplits.some((x) => x.settled_by_transaction_id)) { alertLine(del, 'Someone has paid you back for this, so it can’t be deleted. Undo that repayment first.'); return; }
      if (del.dataset.armed !== '1') { del.dataset.armed = '1'; del.textContent = mySplits.length ? `Tap again to delete it and its ${mySplits.length} IOU${mySplits.length === 1 ? '' : 's'}` : 'Tap again to delete'; return; }
      // Deleting a move deletes both halves, so neither account is left with half of it.
      try { const gone = [t.id, pair?.source === 'manual' ? pair.id : null].filter(Boolean); for (const id of gone) await deleteTransaction(id); ctx.all = ctx.all.filter((x) => !gone.includes(x.id)); ctx.ref.splits = ctx.ref.splits.filter((x) => !gone.includes(x.transaction_id)).map((x) => (gone.includes(x.settled_by_transaction_id) ? { ...x, settled_by_transaction_id: null } : x)); ctx.refresh(); rerender(); } catch (err) { alertLine(del, err.message); }
    } }, 'Delete this entry');
    parts.push(del);
  }
  return h('div', { class: 'tx-edit' }, parts);
}
