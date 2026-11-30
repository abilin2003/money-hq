// Small shared pieces: page heading, transaction rows, bars, dates.
import { h } from './dom.js';
import { formatPence } from '../lib/money.js';
import { backTarget, routeOf } from '../lib/nav.js';
import { pageLabel } from './sections.js';

export const dayLabel = (iso, opts = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { ...opts, timeZone: 'UTC' });
export const shortDay = (iso) => dayLabel(iso, { day: 'numeric', month: 'short' });
export const pounds = (p) => formatPence(Math.round(p), { pence: false });
export const inCycle = (t, c) => { const d = t.cycle_date || t.date; return d >= c.start && d <= c.end; };

export function head(title, line, ...actions) {
  return h('div', { class: 'page-head' }, h('div', null, h('h1', { class: 'display' }, title), line ? h('p', { class: 'muted' }, line) : null),
    actions.length ? h('div', { class: 'head-actions' }, actions) : null);
}

const KIND_LABEL = { transfer: 'Move between your accounts', saved: 'Saved', invested: 'Invested', income: 'Income', repayment: 'Paid back to you', refund: 'Refund' };

// "Snacks & drinks (Fun)" in bucket Fun -> "Snacks & drinks, Fun"; "Groceries" in Groceries -> "Groceries".
export function categoryLabel(name, bucket) {
  if (!bucket) return name;
  const plain = name.replace(` (${bucket})`, '');
  return plain === bucket ? plain : `${plain}, ${bucket}`;
}

export function txRow(t) {
  const label = t.category ? categoryLabel(t.category, t.bucket) : t.kind === 'invested' && t.amount_pence > 0 ? 'Taken out of investments' : t.kind === 'saved' && t.accountType === 'savings' && t.amount_pence < 0 ? 'Taken out of savings' : (KIND_LABEL[t.kind] || 'No category');
  return h('div', { class: 'tx' },
    h('span', { class: 'desc', title: t.raw_description }, t.raw_description || '(no description)'),
    h('span', { class: `amt${t.amount_pence > 0 ? ' in' : ''}` }, `${t.amount_pence > 0 ? '+' : ''}${formatPence(Math.abs(t.amount_pence))}`),
    h('span', { class: 'meta' },
      t.colour ? h('span', { class: 'dot', style: { background: t.colour }, 'aria-hidden': 'true' }) : null,
      label,
      h('span', null, `· ${t.accountName}`),
      t.from_savings && t.kind === 'spend' ? h('span', { class: 'tag' }, 'From savings') : null,
      t.status === 'needs_review' ? h('span', { class: 'tag review' }, 'Needs review') : null,
      t.note ? h('span', { class: 'tag' }, t.note) : null));
}

// Transactions grouped under day headings.
export function txList(list, empty = 'No transactions here yet.') {
  if (!list.length) return h('p', { class: 'muted', style: { margin: 0 } }, empty);
  const groups = new Map();
  for (const t of list) { if (!groups.has(t.date)) groups.set(t.date, []); groups.get(t.date).push(t); }
  return [...groups].map(([date, txs]) => h('div', { class: 'txgroup' }, h('h3', null, dayLabel(date)), txs.map(txRow)));
}

// A 6px bar: fill = share of the whole (0..1), optional pace tick, over-budget turns the fill red.
export function bar(fill, { colour = 'var(--text-2)', tick = null, over = false, label } = {}) {
  const pct = Math.max(0, Math.min(1, fill)) * 100;
  return h('span', { class: 'bar', role: 'img', 'aria-label': label || `${Math.round(pct)}%` },
    h('span', { class: 'fill', style: { width: `${pct}%`, background: over ? 'var(--over)' : colour } }),
    tick === null ? null : h('span', { class: 'tick', style: { left: `${Math.max(0, Math.min(1, tick)) * 100}%` } }));
}

// A button that needs two presses (no confirm() pop-ups). first: the label; second: the "are you sure" label.
export function twoStepButton(first, second, onConfirm, cls = 'btn') {
  let armed = false;
  const btn = h('button', { class: cls, type: 'button', onclick: async () => {
    if (!armed) { armed = true; btn.textContent = second; setTimeout(() => { if (armed) { armed = false; btn.textContent = first; } }, 6000); return; }
    btn.disabled = true;
    btn.textContent = 'Saving…';
    try { await onConfirm(); } catch (err) { btn.disabled = false; armed = false; btn.textContent = first; alertLine(btn, err.message); }
  } }, first);
  return btn;
}

// Shows an error message for an action (in the page, never a pop-up). It replaces any earlier message for the same
// action, so they never pile up, and it is never squeezed between buttons: in the Add form it spans the Save bar
// above the buttons (the bar stays on screen), otherwise it goes just below the row. It's scrolled into view so it can't be missed.
// field (optional): the input at fault, outlined and focused; the outline clears as soon as it's edited.
const BUTTON_ROWS = '.add-actions, .chips, .explain-btns, .inbox-btns, .edit-grid, .repay-grid, .bulkbar, .match-row';
export function alertLine(el, message, field = null) {
  const row = el.closest?.(BUTTON_ROWS) || el;
  const host = row.parentElement;
  if (host) for (const old of host.querySelectorAll(':scope > .form-error, :scope > .add-actions > .form-error')) old.remove();
  const p = h('p', { class: 'error form-error', role: 'alert' }, message);
  // The Add form's Save bar stays on screen, so its message goes inside it, full width above the buttons.
  if (row.classList?.contains('add-actions')) row.prepend(p); else row.after(p);
  if (field) markInvalid(field);
  p.scrollIntoView?.({ block: 'nearest' });
  if (field) field.focus?.({ preventScroll: false });
  return p;
}
// Outline a field as wrong (screen readers hear it too) until it's changed.
export function markInvalid(field) {
  field.setAttribute('aria-invalid', 'true');
  field.addEventListener('input', () => field.removeAttribute('aria-invalid'), { once: true });
  field.addEventListener('change', () => field.removeAttribute('aria-invalid'), { once: true });
}
export function clearInvalid(root) {
  for (const f of root.querySelectorAll('[aria-invalid="true"]')) f.removeAttribute('aria-invalid');
  for (const e of root.querySelectorAll('.form-error')) e.remove();
}

// A Back button for detail pages: returns to the page you were just on (named, e.g. "Back to Wealth"), with its
// search and filters as you left them, or to `fallback` when there's no earlier in-app page. It uses the browser's
// own Back when it can, so browser Back and this button always agree.
export function backButton(ctx, { fallback, fallbackLabel }) {
  const current = (location.hash || '#overview').slice(1);
  const target = backTarget(ctx.nav || [], current, fallback);
  const label = target.fromHistory ? (pageLabel(routeOf(target.hash)) || 'the last page') : fallbackLabel;
  return h('button', { class: 'btn back-btn', type: 'button', 'aria-label': `Back to ${label}`, onclick: () => {
    if (target.fromHistory && history.length > 1) {
      history.back();
      // If the browser had nowhere to go back to, go to the page by address instead.
      setTimeout(() => { if ((location.hash || '#overview').slice(1) === current) location.hash = target.hash; }, 400);
    } else location.hash = target.hash;
  } }, h('span', { 'aria-hidden': 'true' }, '←'), ` Back to ${label}`);
}
