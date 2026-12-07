import assert from 'node:assert/strict';
import { test } from 'node:test';
import { funStats, isDependencyPr, localParts, titleWord } from '../src/fun.js';

const HOUR = 3_600_000;

// A synthetic PR. `at` is its createdAt; merged PRs merge `hours` later.
const pr = (
  n,
  at,
  {
    state = 'merged',
    title = `Change ${n}`,
    repo = 'acme/web',
    hours = 1,
    additions,
    deletions,
  } = {},
) => ({
  id: `${repo}#${n}`,
  repo,
  number: n,
  title,
  state,
  createdAt: at,
  mergedAt:
    state === 'merged'
      ? new Date(Date.parse(at) + hours * HOUR).toISOString()
      : null,
  ...(additions === undefined ? {} : { additions, deletions }),
});

const utc = { year: 2025, timeZone: 'UTC', repos: {} };
const stats = (prs, opts = {}) => funStats(prs, { ...utc, ...opts });

// `count` PRs on weekday 2025-06-04 (a Wednesday) at `hour` UTC.
const at = (count, hour, day = '2025-06-04', start = 0) =>
  Array.from({ length: count }, (_, i) =>
    pr(start + i, `${day}T${String(hour).padStart(2, '0')}:00:00Z`),
  );

test('local year and hour use the timezone', () => {
  assert.deepEqual(localParts('2026-01-01T03:00:00Z', 'America/Chicago'), {
    date: '2025-12-31',
    hour: 21,
    weekday: 3,
  });
  const result = funStats(
    [
      pr(1, '2026-01-01T03:00:00Z'),
      pr(2, '2026-01-02T15:00:00Z'),
      pr(3, '2026-03-02T15:00:00Z'),
    ],
    { year: 2026, timeZone: 'America/Chicago', repos: {} },
  );
  assert.equal(result.bookends.first.id, 'acme/web#2');
});

test('rhythm is null under 20 PRs and found at 20', () => {
  assert.equal(stats(at(19, 12)).rhythm, null);
  const { rhythm } = stats(at(20, 12));
  assert.equal(rhythm.hours.length, 24);
  assert.equal(rhythm.hours[12], 20);
  assert.equal(rhythm.peakHour, 12);
});

test('rhythm peak hour ties pick the earliest hour', () => {
  const { rhythm } = stats([...at(10, 14), ...at(10, 10, '2025-06-04', 10)]);
  assert.equal(rhythm.peakHour, 10);
});

test('rhythm labels a night owl at 20% between 8pm and 5am', () => {
  const owl = stats([...at(4, 23), ...at(16, 12, '2025-06-04', 4)]);
  assert.equal(owl.rhythm.label, 'night owl');
  const not = stats([...at(3, 23), ...at(17, 12, '2025-06-04', 3)]);
  assert.equal(not.rhythm.label, null);
});

test('rhythm labels an early bird only when not a night owl', () => {
  const bird = stats([...at(4, 6), ...at(16, 12, '2025-06-04', 4)]);
  assert.equal(bird.rhythm.label, 'early bird');
  const both = stats([
    ...at(4, 23),
    ...at(4, 6, '2025-06-04', 4),
    ...at(12, 12, '2025-06-04', 8),
  ]);
  assert.equal(both.rhythm.label, 'night owl');
});

test('rhythm counts weekend PRs and after-hours share', () => {
  // 2025-06-07 is a Saturday.
  const { rhythm } = stats([
    ...at(5, 8, '2025-06-07'),
    ...at(15, 12, '2025-06-04', 5),
  ]);
  assert.equal(rhythm.weekend, 5);
  assert.equal(rhythm.afterHoursPct, 25);
});

test('streak skips weekends without breaking', () => {
  const days = ['06', '07', '09', '10', '11', '12']; // Fri, Sat, Mon–Thu
  const prs = days.map((d, i) => pr(i, `2025-06-${d}T12:00:00Z`));
  assert.deepEqual(stats(prs).streak, {
    days: 5,
    from: '2025-06-06',
    to: '2025-06-12',
  });
});

test('streak under 5 is null; ties pick the earliest', () => {
  const run = (days, start) =>
    days.map((d, i) => pr(start + i, `2025-06-${d}T12:00:00Z`));
  assert.equal(stats(run(['02', '03', '04', '05'], 0)).streak, null);
  const tie = stats([
    ...run(['16', '17', '18', '19', '20'], 0),
    ...run(['02', '03', '04', '05', '06'], 10),
  ]);
  assert.deepEqual(tie.streak, {
    days: 5,
    from: '2025-06-02',
    to: '2025-06-06',
  });
});

test('speed median for odd and even counts', () => {
  const merged = (count) =>
    Array.from({ length: count }, (_, i) =>
      pr(i + 1, '2025-06-04T12:00:00Z', { hours: i + 1 }),
    );
  const odd = stats(merged(11)).speed;
  assert.equal(odd.medianMs, 6 * HOUR);
  assert.equal(odd.fastest.id, 'acme/web#1');
  assert.equal(odd.fastest.ms, HOUR);
  assert.equal(odd.slowest.id, 'acme/web#11');
  assert.equal(odd.slowest.title, 'Change 11');
  assert.equal(stats(merged(10)).speed.medianMs, 5.5 * HOUR);
});

test('speed is null under 10 merged PRs', () => {
  const prs = [
    ...Array.from({ length: 9 }, (_, i) => pr(i, '2025-06-04T12:00:00Z')),
    ...Array.from({ length: 5 }, (_, i) =>
      pr(20 + i, '2025-06-04T12:00:00Z', { state: 'closed' }),
    ),
  ];
  assert.equal(stats(prs).speed, null);
});

test('code totals leave out dependency PRs and pick biggest and smallest', () => {
  assert.equal(isDependencyPr('Bump lodash from 4 to 5'), true);
  assert.equal(isDependencyPr('chore(deps): update x'), true);
  assert.equal(isDependencyPr('build(deps): update y'), true);
  assert.equal(isDependencyPr('chore(deps-dev): bump vite'), true);
  assert.equal(isDependencyPr('build(deps-dev): bump x'), true);
  assert.equal(isDependencyPr('Bumper sticker'), false);
  const { code } = stats([
    pr(1, '2025-06-04T12:00:00Z', { additions: 100, deletions: 10 }),
    pr(2, '2025-06-04T12:00:00Z', { additions: 5, deletions: 50 }),
    pr(3, '2025-06-04T12:00:00Z', {
      title: 'Bump lodash',
      additions: 10000,
      deletions: 9000,
    }),
    pr(4, '2025-06-04T12:00:00Z', {
      state: 'closed',
      additions: 999,
      deletions: 0,
    }),
  ]);
  assert.equal(code.added, 105);
  assert.equal(code.deleted, 60);
  assert.equal(code.net, 45);
  assert.equal(code.biggest.id, 'acme/web#1');
  assert.equal(code.biggest.additions, 100);
  assert.equal(code.smallest.id, 'acme/web#2');
  assert.equal(code.smallest.deletions, 50);
});

test('code is null when PRs have no line counts', () => {
  assert.equal(stats(at(5, 12)).code, null);
});

test('code languages rank by merged PRs with percent shares', () => {
  const lines = { additions: 1, deletions: 1 };
  const prs = [
    ...Array.from({ length: 6 }, (_, i) =>
      pr(i, '2025-06-04T12:00:00Z', { repo: 'acme/ts', ...lines }),
    ),
    ...Array.from({ length: 3 }, (_, i) =>
      pr(i, '2025-06-04T12:00:00Z', { repo: 'acme/go', ...lines }),
    ),
    pr(1, '2025-06-04T12:00:00Z', { repo: 'acme/none', ...lines }),
  ];
  const repos = {
    'acme/ts': { language: 'TypeScript' },
    'acme/go': { language: 'Go' },
    'acme/none': { language: null },
  };
  assert.deepEqual(stats(prs, { repos }).code.languages, [
    { name: 'TypeScript', pct: 67 },
    { name: 'Go', pct: 33 },
  ]);
});

test('titleWord strips tags, tickets and conventional prefixes', () => {
  assert.equal(titleWord('[ABC-1] feat(api)!: Add thing'), 'add');
  assert.equal(titleWord('ABC-123: Fix bug'), 'fix');
  assert.equal(titleWord('Fixes: the thing'), 'fixes');
  assert.equal(titleWord('WIP stuff'), null);
  assert.equal(titleWord('🎉 launch'), null);
  assert.equal(titleWord('v2 rollout'), null);
  assert.equal(titleWord(''), null);
});

test('verb needs 10 uses; runners-up are the next two', () => {
  const titled = (word, count, start) =>
    Array.from({ length: count }, (_, i) =>
      pr(start + i, '2025-06-04T12:00:00Z', { title: `${word} thing` }),
    );
  const prs = [
    ...titled('Fix', 10, 0),
    ...titled('Add', 4, 100),
    ...titled('Update', 3, 200),
    ...titled('Remove', 2, 300),
  ];
  assert.deepEqual(stats(prs).verb, {
    word: 'fix',
    count: 10,
    runnersUp: [
      { word: 'add', count: 4 },
      { word: 'update', count: 3 },
    ],
  });
  assert.equal(stats(prs.slice(1)).verb, null);
});

test('bookends picks first and last by createdAt with local dates', () => {
  const result = funStats(
    [
      pr(3, '2027-01-01T04:00:00Z', { title: 'Last one' }),
      pr(1, '2026-01-02T15:00:00Z', { title: 'First one' }),
      pr(2, '2026-06-02T15:00:00Z'),
    ],
    { year: 2026, timeZone: 'America/Chicago', repos: {} },
  );
  assert.deepEqual(result.bookends.first, {
    id: 'acme/web#1',
    repo: 'acme/web',
    title: 'First one',
    date: '2026-01-02',
  });
  assert.equal(result.bookends.last.id, 'acme/web#3');
  assert.equal(result.bookends.last.date, '2026-12-31');
  assert.equal(stats([pr(1, '2025-06-04T12:00:00Z')]).bookends, null);
});

test('code is null when every merged PR is a dependency PR', () => {
  const { code } = stats([
    pr(1, '2025-06-04T12:00:00Z', {
      title: 'Bump lodash',
      additions: 10,
      deletions: 2,
    }),
  ]);
  assert.equal(code, null);
});

test('code shows one PR as biggest only, not also as smallest', () => {
  const { code } = stats([
    pr(1, '2025-06-04T12:00:00Z', { additions: 10, deletions: 2 }),
  ]);
  assert.equal(code.biggest.id, 'acme/web#1');
  assert.equal(code.smallest, null);
});
