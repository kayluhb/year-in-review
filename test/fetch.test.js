import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  fetchCommitCounts,
  fetchRepoInfo,
  fetchReviewCount,
  fetchYear,
} from '../src/fetch.js';
import { GhError } from '../src/gh.js';

const range = {
  login: 'octo',
  orgs: ['acme'],
  from: '2025-01-01',
  to: '2025-12-31',
};

// A fake gh. PR searches return `prNodes`; every other search returns `issueCount`.
function fakeGh({
  prNodes = [],
  countFor,
  issueCount = 7,
  totals = {},
  blocked = [],
  userOrgs = [],
} = {}) {
  const graphqlCalls = [];
  const restCalls = [];
  return {
    graphqlCalls,
    restCalls,
    login: async () => 'octo',
    graphql: async (query) => {
      graphqlCalls.push(query);
      if (query.includes('repository(')) {
        const data = {};
        for (const [, alias] of query.matchAll(/(r\d+): repository/g))
          data[alias] = {
            createdAt: '2024-05-01T00:00:00Z',
            primaryLanguage: alias === 'r0' ? { name: 'Go' } : null,
          };
        for (const [, alias] of query.matchAll(/(f\d+): search/g))
          data[alias] = { nodes: [{ createdAt: '2025-02-01T00:00:00Z' }] };
        return data;
      }
      if (query.includes('nodes')) {
        const [, from, to] = query.match(/created:(\S+)\.\.(\S+?)"/);
        const count = countFor ? countFor(from, to) : prNodes.length;
        return {
          search: {
            issueCount: count,
            pageInfo: { hasNextPage: false, endCursor: null },
            nodes: countFor ? [] : prNodes,
          },
        };
      }
      return { r: { issueCount } };
    },
    rest: async (path, params = {}) => {
      restCalls.push({ path, params });
      if (path === 'user/orgs') return userOrgs.map((login) => ({ login }));
      if (path.startsWith('orgs/')) {
        const org = path.split('/')[1];
        if (blocked.includes(org))
          throw new GhError('failed', 'x', 'HTTP 403: SAML enforcement');
        return [];
      }
      const trailer = Object.keys(totals).find((key) => params.q.includes(key));
      return { total_count: totals[trailer ?? 'all'] ?? 0 };
    },
  };
}

test('fetchReviewCount sends the reviewed-by query with org qualifiers', async () => {
  const gh = fakeGh({ issueCount: 461 });
  assert.equal(await fetchReviewCount(gh, range), 461);
  assert.ok(
    gh.graphqlCalls[0].includes(
      'reviewed-by:octo -author:octo is:pr org:acme created:2025-01-01..2025-12-31',
    ),
  );
});

test('fetchCommitCounts returns total and per-agent counts and paces calls', async () => {
  const gh = fakeGh({
    totals: {
      all: 100,
      'Co-Authored-By: Claude': 60,
      'cursoragent@cursor.com': 5,
    },
  });
  const sleeps = [];
  const result = await fetchCommitCounts(gh, {
    ...range,
    sleep: async (ms) => sleeps.push(ms),
  });
  assert.deepEqual(result, {
    total: 100,
    coauthored: { Claude: 60, Cursor: 5 },
  });
  assert.deepEqual(sleeps, [2100, 2100]);
  assert.equal(
    gh.restCalls[0].params.q,
    'author:octo org:acme committer-date:2025-01-01..2025-12-31',
  );
  assert.ok(gh.restCalls[1].params.q.includes('"Co-Authored-By: Claude"'));
});

test('fetchRepoInfo batches 45 repos into 3 queries', async () => {
  const gh = fakeGh();
  const repos = Array.from({ length: 45 }, (_, i) => `acme/r${i}`);
  const info = await fetchRepoInfo(gh, 'octo', repos);
  assert.equal(gh.graphqlCalls.length, 3);
  assert.deepEqual(info['acme/r44'], {
    createdAt: '2024-05-01T00:00:00Z',
    firstPrAt: '2025-02-01T00:00:00Z',
    language: null,
  });
  assert.ok(gh.graphqlCalls[0].includes('repo:acme/r0 sort:created-asc'));
});

test('fetchRepoInfo reads the primary language', async () => {
  const gh = fakeGh();
  const info = await fetchRepoInfo(gh, 'octo', ['acme/go', 'acme/none']);
  assert.match(gh.graphqlCalls[0], /createdAt primaryLanguage \{ name \}/);
  assert.equal(info['acme/go'].language, 'Go');
  assert.equal(info['acme/none'].language, null);
});

const deps = {
  year: 2025,
  timeZone: 'America/Chicago',
  now: new Date('2026-11-09T00:00:00Z'),
  sleep: async () => {},
  progress: () => {},
};

test('fetchYear adds an SSO caveat for a restricted org', async () => {
  const gh = fakeGh({ userOrgs: ['acme', 'beta'], blocked: ['beta'] });
  const { stats } = await fetchYear(gh, { ...deps, orgs: [] });
  assert.deepEqual(stats.caveats, [
    'Org beta is blocked by SSO; authorize gh for it to include its work',
  ]);
});

test('fetchYear matches --org to restricted orgs ignoring case', async () => {
  const gh = fakeGh({ userOrgs: ['Beta'], blocked: ['Beta'] });
  const { stats } = await fetchYear(gh, { ...deps, orgs: ['beta'] });
  assert.deepEqual(stats.caveats, [
    'Org Beta is blocked by SSO; authorize gh for it to include its work',
  ]);
});

test('fetchYear ignores a restricted org outside --org', async () => {
  const gh = fakeGh({ userOrgs: ['acme', 'beta'], blocked: ['beta'] });
  const { stats } = await fetchYear(gh, { ...deps, orgs: ['acme'] });
  assert.deepEqual(stats.caveats, []);
});

test('fetchYear adds a caveat for each capped day', async () => {
  // Only June 30 has PRs, and too many for one search, so the year splits down to that day.
  const gh = fakeGh({
    countFor: (from, to) =>
      from <= '2025-06-30' && to >= '2025-06-30' ? 1500 : 0,
  });
  const { stats } = await fetchYear(gh, { ...deps, orgs: [] });
  assert.deepEqual(stats.caveats, [
    'PR search capped at 1,000 on 2025-06-30; counts for that day are low',
  ]);
});

test('fetchYear stats contain no per-repo data', async () => {
  const node = {
    number: 1,
    title: 'Add thing',
    state: 'MERGED',
    createdAt: '2025-03-02T10:00:00Z',
    mergedAt: '2025-03-02T11:00:00Z',
    repository: { nameWithOwner: 'acme/web' },
  };
  const gh = fakeGh({ prNodes: [node] });
  const { stats, prsFile } = await fetchYear(gh, { ...deps, orgs: ['acme'] });
  assert.deepEqual(Object.keys(stats).sort(), [
    'busiestDay',
    'caveats',
    'commits',
    'fun',
    'generatedAt',
    'login',
    'merged',
    'months',
    'opened',
    'orgs',
    'partial',
    'perMonth',
    'repos',
    'reviews',
    'timeZone',
    'year',
  ]);
  assert.equal(stats.merged, 1);
  assert.equal(prsFile.prs[0].id, 'acme/web#1');
  assert.ok(prsFile.repos['acme/web'].createdAt);
});

test('fetchYear stores the timezone and fun stats', async () => {
  const { stats } = await fetchYear(fakeGh(), { ...deps, orgs: [] });
  assert.equal(stats.timeZone, 'America/Chicago');
  assert.ok('rhythm' in stats.fun);
});

test('fetchYear warns when the timezone is UTC or Etc', async () => {
  for (const timeZone of ['UTC', 'Etc/GMT']) {
    const { stats } = await fetchYear(fakeGh(), {
      ...deps,
      timeZone,
      orgs: [],
    });
    assert.deepEqual(stats.caveats, [
      `Times are in ${timeZone}; if that's not where you work, run fetch again with TZ set, like TZ=America/Chicago`,
    ]);
  }
  const { stats } = await fetchYear(fakeGh(), { ...deps, orgs: [] });
  assert.deepEqual(stats.caveats, []);
});
