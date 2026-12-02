// Keeping what you've typed in a form when the page redraws itself (choosing "Yesterday", switching between
// Spent, Money in and Move...). Every field is remembered by its accessible name and position, so redrawing the
// form never loses anything you typed. Pure DOM, so it's tested in the browser tests.
const fieldsOf = (root) => [...root.querySelectorAll('input:not([type=file]), select, textarea')];
// data-draft: a name that stays the same when a field's label changes (Where / From).
const keysOf = (fields) => { const seen = {}; return fields.map((el) => { const k = el.dataset.draft || el.getAttribute('aria-label') || el.name || el.id || el.type; seen[k] = (seen[k] || 0) + 1; return `${k}#${seen[k]}`; }); };

// { key: value } for every field in `root` (radio buttons and tick boxes: whether they're ticked).
export function captureDraft(root) {
  if (!root) return null;
  const fields = fieldsOf(root);
  const keys = keysOf(fields);
  const out = {};
  fields.forEach((el, i) => { out[keys[i]] = el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.value; });
  return out;
}

// Puts the remembered values back (only into fields that exist; a choice that's no longer offered stays empty).
export function restoreDraft(root, draft) {
  if (!root || !draft) return;
  const fields = fieldsOf(root);
  keysOf(fields).forEach((k, i) => {
    if (!(k in draft)) return;
    const el = fields[i];
    if (el.type === 'checkbox' || el.type === 'radio') el.checked = Boolean(draft[k]);
    else if (el.tagName === 'SELECT') { if ([...el.options].some((o) => o.value === draft[k])) el.value = draft[k]; }
    else el.value = draft[k];
  });
}

// Is anything typed? (to warn before closing the tab)
export const draftHasValues = (draft) => Boolean(draft) && Object.entries(draft).some(([k, v]) => typeof v === 'string' && v.trim() !== '' && !/^(Date|account|to-account|Category|What is it\?)#/.test(k));
