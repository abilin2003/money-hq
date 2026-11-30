// Settings → Categories: create, rename, move and archive the categories you spend under. One editor for the
// whole app (Planning → Manage links here). Categories are never deleted, only archived, so every past
// transaction keeps its category; archived ones aren't offered for new spending and can be restored.
// Renaming keeps the same category, so history, budgets and analytics carry on unchanged.
// Spending is sorted by category inside its bucket; income and moves between your accounts aren't categories,
// so they aren't listed here.
import { h } from '../ui/dom.js';
import { alertLine } from '../ui/parts.js';
import { saveCategory } from '../lib/data.js';
import { checkCategoryName, usageCount, groups } from '../lib/category-rules.js';

export function categoriesCard(ctx, rerender) {
  const cats = ctx.ref.categories;
  const set = (saved) => { ctx.ref.categories = cats.some((c) => c.id === saved.id) ? cats.map((c) => (c.id === saved.id ? saved : c)) : [...cats, saved]; ctx.relabel(); };
  const saved = (msg) => { ctx.catNote = msg; rerender(); };

  // ---- a new category
  const name = h('input', { class: 'input', placeholder: 'e.g. Christmas Gifts', 'aria-label': 'New category name', maxlength: 60, autocomplete: 'off' });
  const bucket = h('select', { class: 'input', 'aria-label': 'Which bucket it belongs to' }, ctx.ref.buckets.map((b) => h('option', { value: b.id, selected: b.id === ctx.catBucket }, b.name)));
  bucket.addEventListener('change', () => { ctx.catBucket = bucket.value; });
  const add = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
    const r = checkCategoryName(name.value, cats);
    if (r.error) { alertLine(add, r.error, name); return; }
    add.disabled = true;
    try { set(await saveCategory({ name: r.name, bucket_id: bucket.value, is_active: true })); saved(`Added “${r.name}”.`); } catch (err) { add.disabled = false; alertLine(add, `Not saved: ${err.message}`); }
  } }, 'Add category');

  // ---- each bucket's categories
  const row = (c) => {
    const n = h('input', { class: 'input', value: c.name, 'aria-label': `Rename ${c.name}`, maxlength: 60, onchange: async () => {
      const r = checkCategoryName(n.value, cats, { ignoreId: c.id });
      if (r.error) { n.value = c.name; alertLine(n, r.error, n); return; }
      if (r.name === c.name) return;
      try { set(await saveCategory({ id: c.id, name: r.name })); saved(`Renamed to “${r.name}”. Everything that used “${c.name}” now says “${r.name}”.`); } catch (err) { n.value = c.name; alertLine(n, `Not saved: ${err.message}`); }
    } });
    const move = h('select', { class: 'input', 'aria-label': `Move ${c.name} to another bucket`, onchange: async () => {
      try { set(await saveCategory({ id: c.id, bucket_id: move.value })); saved(`Moved “${c.name}” to ${ctx.ref.buckets.find((b) => b.id === move.value)?.name}. Its past spending now counts there.`); } catch (err) { alertLine(move, `Not saved: ${err.message}`); }
    } }, ctx.ref.buckets.map((b) => h('option', { value: b.id, selected: b.id === c.bucket_id }, b.name)));
    const used = usageCount(ctx.all, c.id);
    const archive = h('button', { class: 'linkbtn', type: 'button', onclick: async () => {
      if (archive.dataset.armed !== '1') { archive.dataset.armed = '1'; archive.textContent = used ? `Tap again: archive (${used} past transaction${used === 1 ? '' : 's'} keep it)` : 'Tap again to archive'; return; }
      try { set(await saveCategory({ id: c.id, is_active: false })); saved(`Archived “${c.name}”. Past transactions keep it; it won’t be offered for new spending.`); } catch (err) { alertLine(archive, `Not saved: ${err.message}`); }
    } }, 'Archive');
    return h('div', { class: 'catrow cat-manage' }, n, move, h('span', { class: 'muted small cat-used' }, used ? `${used} transaction${used === 1 ? '' : 's'}` : 'unused'), archive);
  };
  const archivedRow = (c) => h('div', { class: 'catrow cat-manage cat-archived' }, h('span', null, c.name, h('span', { class: 'muted small' }, ` · ${usageCount(ctx.all, c.id)} transaction${usageCount(ctx.all, c.id) === 1 ? '' : 's'}, archived`)),
    h('button', { class: 'btn', type: 'button', onclick: async (e) => {
      try { set(await saveCategory({ id: c.id, is_active: true })); saved(`Restored “${c.name}”.`); } catch (err) { alertLine(e.currentTarget, `Not saved: ${err.message}`); }
    } }, 'Restore'));

  const sections = groups(ctx.ref.buckets, cats).map((g) => h('div', { class: 'cat-group', 'aria-label': g.bucket.name },
    h('h3', null, h('span', { class: 'dot', style: { background: g.bucket.colour, marginRight: '8px' } }), g.bucket.name, h('span', { class: 'muted small' }, ` · ${g.active.length}`)),
    g.active.length ? g.active.map(row) : h('p', { class: 'muted small', style: { margin: '0 0 8px' } }, 'No categories here.'),
    g.archived.length ? h('details', { class: 'cat-arch' }, h('summary', { class: 'muted small' }, `Archived (${g.archived.length})`), g.archived.map(archivedRow)) : null));

  const note = ctx.catNote;
  ctx.catNote = null;
  return h('section', { class: 'card', 'aria-labelledby': 'cats' },
    h('h2', { id: 'cats' }, 'Categories'),
    h('p', { class: 'muted small', style: { marginTop: 0 } }, 'The categories you file spending under, grouped by bucket (the budget they count towards). Archiving never deletes anything: past transactions keep their category.'),
    note ? h('p', { class: 'chip', role: 'status' }, note) : null,
    h('div', { class: 'edit-grid' }, name, bucket, add),
    sections);
}
