// Rules for managing categories. Pure, so they're tested. Categories live in the existing `categories` table
// (name, bucket, is_active); a category is never deleted, only archived, so every past transaction keeps its
// category. Renaming keeps the same id, so history, budgets (which are per bucket) and analytics are unaffected.

export const normName = (s) => String(s ?? '').trim().replace(/\s+/g, ' ');

// A name for a new or renamed category: not empty, not too long, and not already used (ignoring case) by any
// category, archived ones included (the database keeps one name per category). Returns { name } or { error },
// and { restore } when the clash is an archived category that could simply be brought back.
export function checkCategoryName(name, categories, { ignoreId = null } = {}) {
  const n = normName(name);
  if (!n) return { error: 'Give the category a name.' };
  if (n.length > 40) return { error: 'Keep the name to 40 characters or fewer.' };
  const hit = categories.find((c) => c.id !== ignoreId && c.name.toLowerCase() === n.toLowerCase());
  if (hit) return hit.is_active === false ? { error: `“${hit.name}” already exists but is archived. Restore it instead of creating it again.`, restore: hit } : { error: `There’s already a category called “${hit.name}”.` };
  return { name: n };
}

// How many transactions use a category (they all keep it when it's archived).
export const usageCount = (txs, categoryId) => txs.reduce((a, t) => a + (t.category_id === categoryId ? 1 : 0), 0);

// The categories to offer when adding or changing a transaction: the active ones, plus the one this transaction
// already has even if it's archived (so it still shows, and isn't silently blanked).
export const selectable = (categories, currentId = null) => categories.filter((c) => c.is_active !== false || c.id === currentId);

// For the manager: each bucket with its active and archived categories, by name.
export function groups(buckets, categories) {
  const by = (list) => [...list].sort((a, b) => a.name.localeCompare(b.name));
  return buckets.map((bucket) => ({
    bucket,
    active: by(categories.filter((c) => c.bucket_id === bucket.id && c.is_active !== false)),
    archived: by(categories.filter((c) => c.bucket_id === bucket.id && c.is_active === false)),
  }));
}
