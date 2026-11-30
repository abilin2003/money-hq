// In-app back navigation. The app keeps a short list of the pages you came through (ctx.nav, newest last), so a
// Back button can return to the page you were just on, with its search and filters still in place (they live in
// ctx). Pure, so it's tested. Browser Back keeps working: the Back button uses it.
const MAX = 30;
const same = (a, b) => a === b;

// A page change from `from` to `to`. Returns the new list.
//   - going to the page on top of the list is going back: it's removed (so there are no loops);
//   - staying on the same page (a refresh, or a change inside it) changes nothing;
//   - anything else remembers the page you left.
export function trackNavigation(stack, from, to) {
  if (!from || same(from, to)) return stack;
  if (stack.length && same(stack[stack.length - 1], to)) return stack.slice(0, -1);
  return [...stack.filter((x) => !same(x, from)), from].slice(-MAX);
}

// Where Back goes: the page you were just on, or the fallback when there's none (a link opened directly, or a
// reload). Never the page you're already on.
export function backTarget(stack, current, fallback) {
  const prev = [...stack].reverse().find((x) => !same(x, current));
  return prev ? { hash: prev, fromHistory: true } : { hash: fallback, fromHistory: false };
}

// "account/abc" -> "account"; used to name the page Back returns to.
export const routeOf = (hash) => String(hash || '').replace(/^#/, '').split('/')[0];
