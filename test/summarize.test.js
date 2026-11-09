import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summarize } from '../src/summarize.js';

const pr = (id, createdAt, state = 'merged', repo = 'acme/web') => ({
  id: `${repo}#${id}`,
  repo,
  number: id,
  title: `PR ${id}`,
  state,
  createdAt,
  mergedAt: state === 'merged' ? createdAt : null,
});

const past = { year: 2025, now: new Date('2026-11-09T00:00:00Z') };

test('counts opened, merged and repos', () => {
  const result = summarize(
    [
      pr(1, '2025-01-02T10:00:00Z'),
      pr(2, '2025-01-03T10:00:00Z', 'closed'),
      pr(3, '2025-02-03T10:00:00Z', 'open', 'acme/api'),
    ],
    past,
  );
  assert.equal(result.opened, 3);
  assert.equal(result.merged, 1);
  assert.equal(result.repos, 2);
});

test('perMonth counts merged PRs by creation month and includes zero months', () => {
  const result = summarize(
    [
      pr(1, '2025-01-31T23:00:00Z'),
      { ...pr(2, '2025-03-01T10:00:00Z'), mergedAt: '2025-04-02T10:00:00Z' },
      pr(3, '2025-03-05T10:00:00Z', 'closed'),
    ],
    past,
  );
  assert.equal(result.perMonth['2025-01'], 1);
  assert.equal(result.perMonth['2025-02'], 0);
  assert.equal(result.perMonth['2025-03'], 1);
  assert.equal(result.perMonth['2025-04'], 0);
});

test('a past year has 12 months and partial false', () => {
  const result = summarize([], past);
  assert.equal(result.months.length, 12);
  assert.equal(result.months[11], '2025-12');
  assert.equal(result.partial, false);
});

test('the current year stops at the current month and is partial', () => {
  const result = summarize([], {
    year: 2026,
    now: new Date('2026-11-09T00:00:00Z'),
  });
  assert.equal(result.months.length, 11);
  assert.equal(result.months.at(-1), '2026-11');
  assert.equal(result.partial, true);
  assert.deepEqual(Object.keys(result.perMonth), result.months);
});

test('busiestDay picks the max, earliest on ties', () => {
  const result = summarize(
    [
      pr(1, '2025-05-02T10:00:00Z'),
      pr(2, '2025-05-02T11:00:00Z', 'closed'),
      pr(3, '2025-05-01T10:00:00Z'),
      pr(4, '2025-05-01T12:00:00Z'),
      pr(5, '2025-05-03T12:00:00Z'),
    ],
    past,
  );
  assert.deepEqual(result.busiestDay, { date: '2025-05-01', count: 2 });
});

test('no PRs gives zeros and busiestDay null', () => {
  const result = summarize([], past);
  assert.equal(result.opened, 0);
  assert.equal(result.merged, 0);
  assert.equal(result.repos, 0);
  assert.equal(result.busiestDay, null);
});
