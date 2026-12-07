// Habit stats for the fun slides. Every time is converted to the person's
// timezone first, and only PRs opened in the year (local time) count.

export const THRESHOLDS = {
  rhythm: 20,
  streak: 5,
  speed: 10,
  verb: 10,
  bookends: 2,
};

const LABEL_SHARE = 0.2;
const RUNNERS_UP = 2;
const TOP_LANGUAGES = 3;
const STOP_WORDS = new Set(
  'bump merge release revert wip initial the a an new more and to'.split(' '),
);
const DEPENDENCY = /^(bump\b|(chore|build)\(deps(-dev)?\))/i;
const TAG = /^\s*\[[^\]]*\]\s*/;
const TICKET = /^[A-Z][A-Z0-9]+-\d+:?\s*/;
// Only real conventional-commit types, so a title like "Fixes: x" keeps its word.
const CONVENTIONAL =
  /^(feat|fix|chore|docs|refactor|test|tests|ci|build|perf|style|revert)(\([^)]*\))?!?:\s*/i;
const WEEKDAYS = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const DAY_MS = 86_400_000;

const formatters = new Map();
function formatter(timeZone) {
  if (!formatters.has(timeZone))
    formatters.set(
      timeZone,
      new Intl.DateTimeFormat('en-US', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        hourCycle: 'h23',
        weekday: 'short',
      }),
    );
  return formatters.get(timeZone);
}

export function localParts(iso, timeZone) {
  const parts = Object.fromEntries(
    formatter(timeZone)
      .formatToParts(new Date(iso))
      .map(({ type, value }) => [type, value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour),
    weekday: WEEKDAYS[parts.weekday],
  };
}

export const isDependencyPr = (title) => DEPENDENCY.test(title);

export function titleWord(title) {
  let rest = title;
  for (;;) {
    const next = rest
      .replace(TAG, '')
      .replace(TICKET, '')
      .replace(CONVENTIONAL, '');
    if (next === rest) break;
    rest = next;
  }
  const word = (rest.trim().split(/\s+/)[0] ?? '')
    .replace(/[:,.]+$/, '')
    .toLowerCase();
  return /^[a-z]+$/.test(word) && !STOP_WORDS.has(word) ? word : null;
}

const ref = ({ id, repo, title }) => ({ id, repo, title });
const share = (part, whole) => part / whole;

function rhythm(prs) {
  if (prs.length < THRESHOLDS.rhythm) return null;
  const hours = Array(24).fill(0);
  let weekend = 0;
  for (const { local } of prs) {
    hours[local.hour]++;
    if (local.weekday === 0 || local.weekday === 6) weekend++;
  }
  const count = (from, to) => hours.slice(from, to).reduce((a, b) => a + b, 0);
  const night = count(20, 24) + count(0, 5);
  const early = count(5, 9);
  const afterHours = prs.length - count(9, 18);
  let label = null;
  if (share(night, prs.length) >= LABEL_SHARE) label = 'night owl';
  else if (share(early, prs.length) >= LABEL_SHARE) label = 'early bird';
  return {
    hours,
    peakHour: hours.indexOf(Math.max(...hours)),
    label,
    weekend,
    afterHoursPct: Math.round(share(afterHours, prs.length) * 100),
  };
}

// The weekday after `date` (YYYY-MM-DD), skipping Saturday and Sunday.
function nextWeekday(date) {
  let next = Date.parse(`${date}T00:00:00Z`);
  do next += DAY_MS;
  while ([0, 6].includes(new Date(next).getUTCDay()));
  return new Date(next).toISOString().slice(0, 10);
}

function streak(prs) {
  const days = [
    ...new Set(
      prs
        .filter(({ local }) => local.weekday !== 0 && local.weekday !== 6)
        .map(({ local }) => local.date),
    ),
  ].sort();
  let best = null;
  let from = null;
  for (const [i, day] of days.entries()) {
    if (i === 0 || nextWeekday(days[i - 1]) !== day) from = i;
    const length = i - from + 1;
    if (length > (best?.days ?? 0))
      best = { days: length, from: days[from], to: day };
  }
  return best && best.days >= THRESHOLDS.streak ? best : null;
}

function speed(prs) {
  const merged = prs
    .filter(({ state }) => state === 'merged')
    .map((pr) => ({
      pr,
      ms: Date.parse(pr.mergedAt) - Date.parse(pr.createdAt),
    }))
    .sort((a, b) => a.ms - b.ms);
  if (merged.length < THRESHOLDS.speed) return null;
  const mid = Math.floor(merged.length / 2);
  const medianMs =
    merged.length % 2
      ? merged[mid].ms
      : (merged[mid - 1].ms + merged[mid].ms) / 2;
  const withMs = ({ pr, ms }) => ({ ...ref(pr), ms });
  return {
    medianMs,
    fastest: withMs(merged[0]),
    slowest: withMs(merged.at(-1)),
  };
}

function languages(merged, repos) {
  const counts = new Map();
  let total = 0;
  for (const { repo } of merged) {
    const name = repos[repo]?.language;
    if (!name) continue;
    counts.set(name, (counts.get(name) ?? 0) + 1);
    total++;
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, TOP_LANGUAGES)
    .map(([name, count]) => ({
      name,
      pct: Math.round(share(count, total) * 100),
    }));
}

function code(prs, repos) {
  const merged = prs.filter(({ state }) => state === 'merged');
  const counted = merged.filter(
    (pr) => typeof pr.additions === 'number' && !isDependencyPr(pr.title),
  );
  const size = (pr) => pr.additions + pr.deletions;
  const sized = counted.filter((pr) => size(pr) >= 1);
  // Nothing but dependency bumps (or no line counts) would read "0 lines".
  if (!sized.length) return null;
  const pick = (better) =>
    sized.length
      ? (({ additions, deletions, ...pr }) => ({
          ...ref(pr),
          additions,
          deletions,
        }))(sized.reduce((a, b) => (better(size(b), size(a)) ? b : a)))
      : null;
  const biggest = pick((b, a) => b > a);
  const smallest = pick((b, a) => b < a);
  const added = counted.reduce((sum, pr) => sum + pr.additions, 0);
  const deleted = counted.reduce((sum, pr) => sum + pr.deletions, 0);
  return {
    added,
    deleted,
    net: added - deleted,
    biggest,
    // With one PR, it's the biggest; it isn't also the smallest.
    smallest: smallest.id === biggest.id ? null : smallest,
    languages: languages(merged, repos),
  };
}

function verb(prs) {
  const counts = new Map();
  for (const { title } of prs) {
    const word = titleWord(title);
    if (word) counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  const [top, ...rest] = [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([word, count]) => ({ word, count }));
  if (!top || top.count < THRESHOLDS.verb) return null;
  return { ...top, runnersUp: rest.slice(0, RUNNERS_UP) };
}

function bookends(prs) {
  if (prs.length < THRESHOLDS.bookends) return null;
  const sorted = [...prs].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );
  const end = (pr) => ({ ...ref(pr), date: pr.local.date });
  return { first: end(sorted[0]), last: end(sorted.at(-1)) };
}

export function funStats(prs, { year, timeZone, repos = {} }) {
  const inYear = prs
    .map((pr) => ({ ...pr, local: localParts(pr.createdAt, timeZone) }))
    .filter(({ local }) => local.date.startsWith(`${year}-`));
  return {
    rhythm: rhythm(inYear),
    streak: streak(inYear),
    speed: speed(inYear),
    code: code(inYear, repos),
    verb: verb(inYear),
    bookends: bookends(inYear),
  };
}
