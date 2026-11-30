// Overview (a finished cycle until you close it, then the current one), Transactions and placeholders.
import { h } from '../ui/dom.js';
import { cycleFor, cycleList, cycleName } from '../lib/cycles.js';
import { pageLabel } from '../ui/sections.js';
import { head, shortDay, dayLabel, inCycle, txRow, backButton } from '../ui/parts.js';
import { formatPence } from '../lib/money.js';
import { filterTransactions, newestFirst, page, TYPE_FILTERS } from '../lib/txfilter.js';
import { txEditor } from './tx-editor.js';
import { reopenCycle } from '../lib/data.js';
import { paydaysOf, usualDay } from './state.js';
import { overviewView } from './overview.js';
import { readState, periodInfo, periodBar } from './explorer.js';
import { resolvePeriod } from '../lib/period.js';

export function cyclesFor(ctx) {
  const first = ctx.transactions.map((t) => t.date).sort()[0] || ctx.today;
  return cycleList(paydaysOf(ctx), first, ctx.today, usualDay(ctx));
}
const cycleRow = (ctx, c) => ctx.ref.cycles.find((x) => x.start_date === c.start);
const isClosed = (ctx, c) => Boolean(cycleRow(ctx, c)?.closed_at);

// Which cycle the Overview shows: the most recent finished cycle you haven't closed yet, otherwise the current one.
export function focusCycle(ctx) {
  const current = { ...cycleFor(ctx.today, paydaysOf(ctx), usualDay(ctx)) };
  current.name = cycleName(current);
  const finished = cyclesFor(ctx).filter((c) => c.end < current.start && !isClosed(ctx, c) && ctx.transactions.some((t) => inCycle(t, c)));
  return { focus: finished[0] || current, current, finished: Boolean(finished[0]) };
}


export function overviewPage(ctx, rerender, param) {
  const { focus: c, current, finished } = focusCycle(ctx);
  const add = h('a', { href: '#add', class: 'btn tap hide-phone' }, 'Add transaction'); // phones have + in the top bar
  const imp = h('a', { href: '#import', class: 'btn primary tap' }, 'Import statements');
  // #overview/current shows the cycle you're in, even before the finished one is closed.
  if (param === 'current' || !finished) {
    const lastClosed = [...ctx.ref.cycles].reverse().find((x) => x.closed_at);
    const back = finished ? h('a', { href: '#overview', class: 'btn tap' }, `Back to ${c.name}`) : null;
    const reopen = !finished && lastClosed ? h('button', { class: 'linkbtn', type: 'button', onclick: async () => {
      const row = await reopenCycle(lastClosed.id);
      ctx.ref.cycles = ctx.ref.cycles.map((x) => (x.id === row.id ? row : x));
      rerender();
    } }, `Reopen ${cycleName({ end: lastClosed.end_date })}`) : null;
    // On the cycle's last day (the day before payday) the review is ready.
    const lastDay = ctx.today >= current.end ? h('div', { class: 'ov-banner', role: 'status' }, h('span', null, h('strong', null, `Your ${current.name} cycle ends today.`), ' Its report is ready; nothing closes until you confirm.'), h('a', { href: `#review/${current.start}`, class: 'btn primary tap' }, 'Review & Close Pay Cycle')) : null;
    return overviewView(ctx, current, { actions: [add, imp, back, reopen], notice: lastDay });
  }
  // Closing happens on the review page, after you've looked over the report: nothing closes on its own.
  const closeBtn = h('a', { href: `#review/${c.start}`, class: 'btn primary tap' }, 'Review & Close Pay Cycle');
  const notice = h('div', { class: 'ov-banner', role: 'status' },
    h('span', null, `${current.name} started on ${dayLabel(current.start)}. Review and close ${c.name} to move on: its report is saved and nothing is moved.`), h('a', { href: '#overview/current', class: 'sec-link' }, `See ${current.name} so far →`));
  return overviewView(ctx, c, { finished: true, actions: [add, closeBtn, imp], notice });
}

// Analytics → Transactions, the hub: every line from every account in the period you've picked (the same selector
// as Spending), newest first, with search (name, account, note, amount) and filters (account, category, type).
// Tap a line for its details and an Edit button. Your search and filters are kept while you move around, so you
// come back to the same list. Long histories show a page at a time. Older, archived lines are included.
const PAGE = 100;
export function transactionsPage(ctx, param, rerender) {
  const { sel } = readState(ctx, param);
  const info = periodInfo(ctx);
  const per = resolvePeriod(sel, info);
  const f = ctx.txFilters || (ctx.txFilters = { search: '', account: '', category: '', kind: '', shown: PAGE });
  const inPeriod = info.rows.filter((t) => t.date >= per.from && t.date <= per.to);
  const list = newestFirst(filterTransactions(inPeriod, f));
  const view = page(list, f.shown);
  const set = (patch) => { Object.assign(f, patch, { shown: PAGE }); rerender(); };
  const search = h('input', { class: 'input', type: 'search', value: f.search, placeholder: 'Search shop, account, note, category or amount', 'aria-label': 'Search transactions', onchange: (e) => set({ search: e.target.value.trim() }) });
  const sel2 = (label, value, options, key) => h('label', { class: 'field tx-filter' }, label,
    h('select', { class: 'input', 'aria-label': label, onchange: (e) => set({ [key]: e.target.value }) }, h('option', { value: '' }, 'All'), options.map(([v, l]) => h('option', { value: v, selected: v === value }, l))));
  const accounts = ctx.ref.accounts.filter((a) => a.is_active !== false).map((a) => [a.id, a.name]);
  const categories = [...new Set(inPeriod.map((t) => t.category).filter(Boolean))].sort().map((c) => [c, c]);
  const active = Boolean(f.search || f.account || f.category || f.kind);
  const groups = new Map();
  for (const t of view.rows) { if (!groups.has(t.date)) groups.set(t.date, []); groups.get(t.date).push(t); }
  const row = (t) => {
    const d = h('details', { class: 'txd', ontoggle: () => { if (d.open && d.childElementCount === 1) d.append(txDetails(ctx, t, rerender)); } }, h('summary', null, txRow(t)));
    return d;
  };
  return h('div', { class: 'page' },
    head('Transactions', `${list.length} line${list.length === 1 ? '' : 's'} in ${per.label}${active ? ' matching your search and filters' : ''}, newest first. Tap one for its details.`, h('a', { href: '#import', class: 'btn primary tap' }, 'Import statements'), ((ctx.nav || []).at(-1) || '').startsWith('account/') ? backButton(ctx, { fallback: '#wealth', fallbackLabel: 'Wealth' }) : null),
    periodBar(ctx, 'transactions', per, info),
    h('div', { class: 'searchbar' }, search),
    h('div', { class: 'tx-filters' }, sel2('Account', f.account, accounts, 'account'), sel2('Category', f.category, categories, 'category'), sel2('Type', f.kind, TYPE_FILTERS, 'kind'),
      active ? h('button', { class: 'linkbtn', type: 'button', onclick: () => { Object.assign(f, { search: '', account: '', category: '', kind: '', shown: PAGE }); rerender(); } }, 'Clear filters') : null),
    h('section', { class: 'card', 'aria-label': 'Transactions' },
      list.length ? [...groups].map(([date, txs]) => h('div', { class: 'txgroup' }, h('h3', null, dayLabel(date)), txs.map(row))) : h('p', { class: 'muted', style: { margin: 0 } }, active ? 'Nothing matches. Try fewer filters.' : 'No transactions in this period.'),
      view.more ? h('button', { class: 'btn', type: 'button', style: { marginTop: '12px' }, onclick: () => { f.shown += PAGE; rerender(); } }, `Show ${Math.min(PAGE, view.more)} more (${view.more} left)`) : null));
}

// A line's full details, with Edit. Editing happens in place, in the list, so the search and filters stay put.
function txDetails(ctx, t, rerender) {
  const byId = Object.fromEntries(ctx.all.map((x) => [x.id, x]));
  const other = t.transfer_pair_id ? byId[t.transfer_pair_id] : null;
  const owed = ctx.ref.splits.filter((s) => s.transaction_id === t.id);
  const kv = (k, v) => (v ? h('div', null, h('span', { class: 'muted' }, k), h('span', null, v)) : null);
  const box = h('div', { class: 'tx-details' });
  const show = (editing) => {
    box.replaceChildren(
      h('div', { class: 'stats' },
        kv('Date', `${dayLabel(t.date)} ${t.date.slice(0, 4)}`), kv('Counts in', t.cycle_date && t.cycle_date !== t.date ? `the cycle of ${dayLabel(t.cycle_date)}` : null),
        kv('Amount', `${t.amount_pence > 0 ? '+' : '−'}${formatPence(Math.abs(t.amount_pence))}`), kv('Account', t.accountName),
        kv('Type', (TYPE_FILTERS.find(([k]) => k === t.kind) || [, t.kind])[1]), kv('Category', t.category ? `${t.category}${t.bucket ? ` (${t.bucket})` : ''}` : null),
        kv('Note', t.note), kv('Tag', t.tag), kv('Status', t.status === 'needs_review' ? 'Waiting in your inbox' : 'Approved'),
        kv('Other half of the move', other ? `${other.amount_pence > 0 ? 'into' : 'out of'} ${other.accountName}, ${formatPence(Math.abs(other.amount_pence))}` : null),
        kv('IOUs', owed.length ? owed.map((s) => `${ctx.ref.people.find((p) => p.id === s.person_id)?.name || 'Someone'} ${formatPence(s.amount_pence)}${s.settled_by_transaction_id ? ' (paid back)' : ''}`).join(', ') : null),
        kv('From the bank', t.bank ? `${t.bank.description} · ${formatPence(Math.abs(t.bank.amount_pence))} · ${dayLabel(t.bank.date)}` : null)),
      editing ? txEditor(ctx, t, rerender, { onCancel: () => show(false) })
        : h('div', { class: 'explain-btns' }, h('button', { class: 'btn primary', type: 'button', onclick: () => show(true) }, 'Edit')));
  };
  show(false);
  return box;
}

const COMING = {};
export function placeholderPage(id) {
  const label = pageLabel(id) || 'Not found';
  return h('div', { class: 'page' }, head(label),
    h('section', { class: 'card' }, h('p', { class: 'muted', style: { margin: 0 } }, COMING[id] ? `This screen is built in Phase ${COMING[id]} of the plan.` : 'This screen doesn’t exist yet.')));
}
