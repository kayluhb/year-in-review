import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fetchPrs, searchQualifiers } from '../src/search.js';

const DAY_MS = 86_400_000;
const days = (from, to) => {
  const out = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += DAY_MS)
    out.push(new Date(t).toISOString().slice(0, 10));
  return out;
};

// A fake GitHub search over synthetic PRs: perDay maps a date to how many PRs were created that day.
// Like GitHub, a search returns at most 1,000 results however large issueCount is.
function fakeSearch(perDay, nodeFor = () => ({})) {
  const queries = [];
  const prsIn = (from, to) =>
    days(from, to).flatMap((date) =>
      Array.from({ length: perDay[date] ?? 0 }, (_, i) => ({
        number: Number(date.replaceAll('-', '')) * 10_000 + i,
        title: `PR ${i}`,
        state: 'MERGED',
        createdAt: `${date}T12:00:00Z`,
        mergedAt: `${date}T13:00:00Z`,
        repository: { nameWithOwner: 'acme/web' },
        additions: 10,
        deletions: 2,
        ...nodeFor(date, i),
      })),
    );
  const graphql = async (query) => {
    queries.push(query);
    const [, from, to] = query.match(/created:(\S+)\.\.(\S+?)[\s"]/);
    const after = Number(query.match(/after: "(\d+)"/)?.[1] ?? 0);
    const first = Number(query.match(/first: (\d+)/)[1]);
    const all = prsIn(from, to);
    const reachable = all.slice(0, 1000);
    const nodes = reachable.slice(after, after + first);
    const end = after + nodes.length;
    return {
      search: {
        issueCount: all.length,
        pageInfo: {
          hasNextPage: end < reachable.length,
          endCursor: String(end),
        },
        nodes,
      },
    };
  };
  return { gh: { graphql }, queries };
}

const spread = (from, to, total) => {
  const list = days(from, to);
  const perDay = {};
  list.forEach((date, i) => {
    perDay[date] =
      Math.floor(total / list.length) + (i < total % list.length ? 1 : 0);
  });
  return perDay;
};

const opts = { login: 'octo', orgs: [], from: '2026-03-01', to: '2026-03-31' };

test('searchQualifiers adds one org: per org', () => {
  assert.equal(
    searchQualifiers({ login: 'octo', orgs: ['acme', 'beta'] }),
    'author:octo is:pr org:acme org:beta',
  );
});

// 100 PRs with diff stats on one page can pass GitHub's ~10s limit and come back as a 502.
test('fetchPrs pages a 250-PR month 50 at a time', async () => {
  const { gh, queries } = fakeSearch(spread('2026-03-01', '2026-03-31', 250));
  const { prs, capped } = await fetchPrs(gh, opts);
  assert.equal(prs.length, 250);
  assert.equal(new Set(prs.map((pr) => pr.id)).size, 250);
  assert.equal(queries.length, 5);
  assert.ok(queries.every((q) => q.includes('first: 50')));
  assert.deepEqual(capped, []);
});

test('fetchPrs fetches exactly 1,000 without splitting', async () => {
  const { gh, queries } = fakeSearch(spread('2026-03-01', '2026-03-31', 1000));
  const { prs } = await fetchPrs(gh, opts);
  assert.equal(prs.length, 1000);
  assert.ok(queries.every((q) => q.includes('created:2026-03-01..2026-03-31')));
});

test('fetchPrs splits a 1,000-or-more month into weeks', async () => {
  const { gh, queries } = fakeSearch(spread('2026-03-01', '2026-03-31', 1200));
  const { prs, capped } = await fetchPrs(gh, opts);
  assert.equal(prs.length, 1200);
  assert.equal(new Set(prs.map((pr) => pr.id)).size, 1200);
  assert.ok(queries.some((q) => q.includes('created:2026-03-01..2026-03-07')));
  assert.deepEqual(capped, []);
});

test('fetchPrs splits a multi-month range by month', async () => {
  const { gh } = fakeSearch({
    ...spread('2026-01-01', '2026-01-31', 600),
    ...spread('2026-02-01', '2026-02-28', 600),
  });
  const { prs } = await fetchPrs(gh, {
    ...opts,
    from: '2026-01-01',
    to: '2026-02-28',
  });
  assert.equal(prs.length, 1200);
});

test('fetchPrs reports a still-capped day', async () => {
  const { gh } = fakeSearch({
    ...spread('2026-06-01', '2026-06-29', 290),
    '2026-06-30': 1500,
  });
  const { prs, capped } = await fetchPrs(gh, {
    ...opts,
    from: '2026-06-01',
    to: '2026-06-30',
  });
  assert.deepEqual(capped, ['2026-06-30']);
  assert.equal(prs.length, 290 + 1000);
});

test('fetchPrs maps id, repo and state', async () => {
  const { gh } = fakeSearch({ '2026-03-02': 2 }, (_, i) =>
    i === 1 ? { state: 'CLOSED', mergedAt: null } : {},
  );
  const { prs } = await fetchPrs(gh, opts);
  assert.deepEqual(prs[0], {
    id: 'acme/web#202603020000',
    repo: 'acme/web',
    number: 202603020000,
    title: 'PR 0',
    state: 'merged',
    createdAt: '2026-03-02T12:00:00Z',
    mergedAt: '2026-03-02T13:00:00Z',
    additions: 10,
    deletions: 2,
  });
  assert.equal(prs[1].state, 'closed');
  assert.equal(prs[1].mergedAt, null);
});

test('fetchPrs asks for line counts', async () => {
  const { gh, queries } = fakeSearch({ '2026-03-02': 1 });
  await fetchPrs(gh, opts);
  assert.match(queries[0], /mergedAt additions deletions/);
});

test('fetchPrs sends org qualifiers', async () => {
  const { gh, queries } = fakeSearch({});
  await fetchPrs(gh, { ...opts, orgs: ['acme'] });
  assert.ok(
    queries[0].includes('author:octo is:pr org:acme sort:created-asc created:'),
  );
});

test('fetchPrs sorts results so pages are stable', async () => {
  const { gh, queries } = fakeSearch({ '2026-03-02': 1 });
  await fetchPrs(gh, opts);
  assert.ok(queries[0].includes('sort:created-asc'));
});
