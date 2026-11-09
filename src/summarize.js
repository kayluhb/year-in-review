import { currentMonth, monthRange } from './months.js';

export function summarize(prs, { year, now }) {
  const thisMonth = currentMonth(now);
  const partial = thisMonth.startsWith(`${year}-`);
  const months = monthRange(`${year}-01`, partial ? thisMonth : `${year}-12`);

  const perMonth = Object.fromEntries(months.map((month) => [month, 0]));
  const perDay = {};
  for (const { state, createdAt } of prs) {
    const month = createdAt.slice(0, 7);
    if (state === 'merged' && month in perMonth) perMonth[month]++;
    const day = createdAt.slice(0, 10);
    perDay[day] = (perDay[day] ?? 0) + 1;
  }

  let busiestDay = null;
  for (const date of Object.keys(perDay).sort()) {
    if (perDay[date] > (busiestDay?.count ?? 0))
      busiestDay = { date, count: perDay[date] };
  }

  return {
    months,
    partial,
    opened: prs.length,
    merged: prs.filter(({ state }) => state === 'merged').length,
    perMonth,
    repos: new Set(prs.map(({ repo }) => repo)).size,
    busiestDay,
  };
}
