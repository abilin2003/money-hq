// Pay cycles: from the day salary lands to the day before the next salary lands.
// Known paydays come from settings. When the next one isn't known yet it is predicted (and marked as predicted).
import { addDays, dayDiff, weekday, daysInMonth, isIsoDate } from './dates.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = (n) => String(n).padStart(2, '0');

// The payday in a month: the usual day (or the month's last day), moved back to Friday if it's a weekend. That
// can land in the month before (the 1st on a Sunday is paid on Friday the 30th).
function paydayIn(y, m, usualDay) {
  let d = `${y}-${pad(m)}-${pad(Math.min(usualDay, daysInMonth(y, m)))}`;
  while (weekday(d) === 0 || weekday(d) === 6) d = addDays(d, -1);
  return d;
}
// The next payday after `fromIso`: next month's payday, or the one after if that would be under two weeks away
// (a weekend or an early payment moved it). Always later than `fromIso`, so a cycle is never empty or endless.
const MIN_GAP = 15;
export function predictPayday(fromIso, usualDay = 24) {
  let y = +fromIso.slice(0, 4);
  let m = +fromIso.slice(5, 7);
  for (;;) {
    m += 1;
    if (m > 12) { m = 1; y += 1; }
    const d = paydayIn(y, m, usualDay);
    if (dayDiff(fromIso, d) >= MIN_GAP) return d;
  }
}

// The cycle holding `dateIso`. Returns { start, end, next, predicted, totalDays, dayNumber, daysLeft }.
export function cycleFor(dateIso, paydays = [], usualDay = 24) {
  const dates = [...new Set(paydays.filter(isIsoDate))].sort();
  let start = null;
  let next = null;
  for (const d of dates) {
    if (d <= dateIso) start = d;
    else { next = d; break; }
  }
  if (!start && !dates.length) {
    // No paydays typed in yet: every cycle runs from one predicted payday to the next, so cycles never overlap.
    start = paydayIn(+dateIso.slice(0, 4), +dateIso.slice(5, 7), usualDay);
    while (start > dateIso) start = predictPrevious(start, usualDay);
    while (predictPayday(start, usualDay) <= dateIso) start = predictPayday(start, usualDay);
  } else if (!start) {
    // Before the first known payday: step back from it by predictions until we cover the date.
    start = dates[0];
    while (start > dateIso) { const prev = predictPrevious(start, usualDay); next = start; start = prev; }
  }
  const predicted = !next;
  if (!next) next = predictPayday(start, usualDay);
  // Past the last known payday: keep predicting forward until the cycle holds the date.
  while (predicted && next <= dateIso) { start = next; next = predictPayday(start, usualDay); }
  const end = addDays(next, -1);
  const totalDays = dayDiff(start, end) + 1;
  const dayNumber = Math.min(totalDays, Math.max(1, dayDiff(start, dateIso) + 1));
  return { start, end, next, predicted, totalDays, dayNumber, daysLeft: totalDays - dayNumber };
}

// The payday before `iso` (always earlier than it).
function predictPrevious(iso, usualDay) {
  let y = +iso.slice(0, 4);
  let m = +iso.slice(5, 7);
  for (;;) {
    m -= 1;
    if (m < 1) { m = 12; y -= 1; }
    const d = paydayIn(y, m, usualDay);
    if (dayDiff(d, iso) >= MIN_GAP) return d;
  }
}

// Paydays to use for cycle boundaries: the ones you entered, plus your real salary dates from before the first
// one you entered (so older cycles start on the day you were actually paid, not an estimated 24th).
// A salary is income of £1,000 or more; one within 20 days of a date already in the list is the same payday.
export function detectPaydays(txs, entered = []) {
  const known = [...new Set(entered)].sort();
  const first = known[0] || '9999-12-31';
  const salaries = txs.filter((t) => t.kind === 'income' && t.status !== 'needs_review' && t.amount_pence >= 100000 && t.date < first).map((t) => t.date).sort();
  const out = [...known];
  for (const d of salaries) if (!out.some((k) => Math.abs(dayDiff(k, d)) < 20)) out.push(d);
  return out.sort();
}

// A cycle is named after the month it ends in: 26 Oct to 23 Nov is the "November" cycle.
export const cycleName = (cycle) => MONTHS[+cycle.end.slice(5, 7) - 1];

// Every cycle from today's back to the one holding `firstDate`, newest first.
export function cycleList(paydays, firstDate, today, usualDay = 24) {
  const out = [];
  let d = today;
  for (let guard = 0; guard < 120; guard++) {
    const c = cycleFor(d, paydays, usualDay);
    out.push({ ...c, name: cycleName(c) });
    if (c.start <= firstDate) break;
    d = addDays(c.start, -1);
  }
  return out;
}

// Pace for one bucket. expected = budget × days elapsed ÷ cycle length, in whole pence.
// projected is null until something has been spent: no spending means no forecast, not "£0 by payday".
export function pace(budgetPence, spentPence, cycle) {
  const expected = Math.round((budgetPence * cycle.dayNumber) / cycle.totalDays);
  const projected = spentPence > 0 ? Math.round((spentPence / cycle.dayNumber) * cycle.totalDays) : null;
  return { budget: budgetPence, spent: spentPence, expected, onPace: spentPence <= expected, projected };
}
