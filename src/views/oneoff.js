// One-off spending plans (e.g. "Christmas & Black Friday 2026", £1,000), on Planning → Goals. A plan is a savings
// fund: assigning a purchase sets "Paid for by: Savings: <plan>", so it stays in your total spending and on its real
// account, keeps its shop and category, and isn't taken from the cycle's budgets (Fun etc.). The money you moved
// for it is a transfer you already have: it's never income or a second saving. Nothing is created but the plan.
import { h } from '../ui/dom.js';
import { formatPence, parsePence } from '../lib/money.js';
import { shortDay, alertLine } from '../ui/parts.js';
import { saveFund, saveSettings, updateTransaction, enrich } from '../lib/data.js';
import { planSummary } from '../lib/essentials.js';

export const oneOffIds = (ctx) => new Set(Object.keys(ctx.ref.settings?.extra?.oneoff || {}));

export function oneOffCard(ctx, rerender) {
  const all = ctx.ref.settings?.extra?.oneoff || {};
  const plans = (ctx.ref.funds || []).filter((f) => all[f.id]);
  const saveInfo = (id, info) => saveSettings(ctx.ref.settings, { extra: { oneoff: { ...all, [id]: info } } });
  const assign = async (t, fundId, el) => {
    try { ctx.replace(enrich(await updateTransaction(t.id, fundId ? { from_savings: true, fund_id: fundId } : { from_savings: false, fund_id: null }), ctx.ref)); rerender(); } catch (err) { alertLine(el, err.message); }
  };

  const planCard = (f) => {
    const info = all[f.id];
    const p = planSummary(f, ctx.transactions, info, ctx.splitMap);
    const amt = h('input', { class: 'input money', inputmode: 'decimal', value: (p.allocated / 100).toFixed(2), 'aria-label': `${f.name}: amount allocated` });
    const ear = h('input', { class: 'input money', inputmode: 'decimal', value: (p.earmarked / 100).toFixed(2), 'aria-label': `${f.name}: earmarked for future gifts` });
    const save = h('button', { class: 'btn', type: 'button', onclick: async () => {
      const a = parsePence(amt.value); const e = ear.value.trim() ? parsePence(ear.value) : 0;
      if (a === null || a < 0) { alertLine(save, 'Type the amount allocated, e.g. 1000.00.', amt); return; }
      if (e === null || e < 0) { alertLine(save, 'Type the amount earmarked, e.g. 150.00 (or 0).', ear); return; }
      try { ctx.ref.settings = await saveInfo(f.id, { allocated_pence: a, earmarked_pence: e }); rerender(); } catch (err) { alertLine(save, err.message); }
    } }, 'Save amounts');
    // Purchases you've already entered (last 90 days, not already paid from savings), newest first.
    const from = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
    const candidates = ctx.transactions.filter((t) => t.kind === 'spend' && !t.from_savings && t.status !== 'needs_review' && t.date >= from).sort((x, y) => y.date.localeCompare(x.date)).slice(0, 200);
    const pick = h('select', { class: 'input', 'aria-label': `Purchase to assign to ${f.name}` }, h('option', { value: '' }, 'Choose a purchase you’ve entered…'),
      candidates.map((t) => h('option', { value: t.id }, `${shortDay(t.date)} · ${t.raw_description} · ${formatPence(-t.amount_pence)}${t.category ? ` · ${t.category}` : ''}`)));
    const add = h('button', { class: 'btn primary', type: 'button', onclick: () => { const t = candidates.find((x) => x.id === pick.value); if (!t) { alertLine(add, 'Choose a purchase first.', pick); return; } assign(t, f.id, add); } }, 'Assign to plan');
    const row = (label, pence, cls = '') => h('div', null, h('span', { class: 'muted' }, label), h('span', { class: cls }, `${pence < 0 ? '−' : ''}${formatPence(Math.abs(pence))}`));
    return h('div', { class: 'oneoff', 'aria-label': f.name },
      h('h3', null, f.name),
      h('div', { class: 'stats' }, row('Allocated', p.allocated), row('Spent (assigned)', p.spent), row('Earmarked for future gifts', p.earmarked), row(p.left < 0 ? 'Over the plan' : 'Left to allocate', p.left, p.left < 0 ? 'over' : 'good')),
      h('p', { class: 'muted small' }, `Purchases in this plan still count in your total spending and on the account you paid with, but not against this cycle’s budgets. ${formatPence(p.spent)} of this cycle’s spending isn’t ordinary spending because of it.`),
      h('div', { class: 'repay-grid' }, h('label', { class: 'field' }, 'Amount allocated', amt), h('label', { class: 'field' }, 'Earmarked for future gifts', ear)),
      h('div', { class: 'explain-btns' }, save),
      h('div', { class: 'edit-grid' }, pick, add),
      p.lines.length ? h('div', { class: 'acct-lines' }, [...p.lines].sort((x, y) => y.date.localeCompare(x.date)).map((t) => h('div', { class: 'acct-line' },
        h('span', null, h('span', { style: { fontWeight: 500 } }, t.raw_description), h('br'), h('span', { class: 'muted small' }, `${shortDay(t.date)}${t.category ? ` · ${t.category}` : ''} · ${t.accountName || ''}`)),
        h('span', { class: 'r' }, formatPence(p.shareOf(t)), p.shareOf(t) !== -t.amount_pence ? h('span', { class: 'muted small' }, ` your share of ${formatPence(-t.amount_pence)}`) : null, ' ', h('button', { class: 'linkbtn', type: 'button', 'aria-label': `Remove ${t.raw_description} from ${f.name}`, onclick: (e) => assign(t, null, e.currentTarget) }, 'Remove'))))) : h('p', { class: 'muted small' }, 'No purchases assigned yet.'));
  };

  // ---- a new plan
  const name = h('input', { class: 'input', placeholder: 'e.g. Christmas & Black Friday 2026', 'aria-label': 'Plan name' });
  const amount = h('input', { class: 'input money', inputmode: 'decimal', placeholder: '1000.00', 'aria-label': 'Amount for the plan' });
  const create = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
    const n = name.value.trim(); const a = parsePence(amount.value);
    if (!n) { alertLine(create, 'Give the plan a name.', name); return; }
    if ((ctx.ref.funds || []).some((f) => f.name.toLowerCase() === n.toLowerCase())) { alertLine(create, 'There’s already a fund or plan with that name.', name); return; }
    if (a === null || a <= 0) { alertLine(create, 'Type the amount for the plan, e.g. 1000.00.', amount); return; }
    create.disabled = true;
    try {
      const f = await saveFund({ name: n, target_pence: a, monthly_pence: 0 });
      ctx.ref.funds = [...(ctx.ref.funds || []), f].sort((x, y) => x.name.localeCompare(y.name));
      ctx.ref.settings = await saveSettings(ctx.ref.settings, { extra: { oneoff: { ...all, [f.id]: { allocated_pence: a, earmarked_pence: 0 } } } });
      rerender();
    } catch (err) { create.disabled = false; alertLine(create, err.message); }
  } }, 'Create plan');

  return h('section', { class: 'card', 'aria-labelledby': 'oo-h' },
    h('h2', { id: 'oo-h' }, 'One-off spending plans'),
    h('p', { class: 'muted small', style: { marginTop: 0 } }, 'Money set aside for something specific, like Christmas. Assign purchases you’ve already entered: they stay in your spending and accounts, but don’t use up your ordinary budgets.'),
    plans.map(planCard),
    h('div', { class: 'edit-grid' }, name, amount, create));
}
