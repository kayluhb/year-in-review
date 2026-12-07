import { earlierMonth as earlier, monthEnd } from './months.js';

// GitHub search returns at most this many results, however large issueCount is.
export const SEARCH_CAP = 1000;
// 100 PRs with diff stats on one page can pass GitHub's ~10s limit and come back as a 502.
const PAGE_SIZE = 50;
const DAY_MS = 86_400_000;

const addDays = (date, n) =>
  new Date(Date.parse(date) + n * DAY_MS).toISOString().slice(0, 10);
const daysBetween = (from, to) => (Date.parse(to) - Date.parse(from)) / DAY_MS;

export function searchQualifiers({ login, orgs = [] }) {
  return [`author:${login}`, 'is:pr', ...orgs.map((org) => `org:${org}`)].join(
    ' ',
  );
}

// Smaller ranges to try when a range is over the cap: months, then 7-day weeks, then days.
function splitRange(from, to) {
  const chunks = [];
  if (from.slice(0, 7) !== to.slice(0, 7)) {
    for (let start = from; start <= to; ) {
      const end = earlier(monthEnd(start.slice(0, 7)), to);
      chunks.push([start, end]);
      start = addDays(end, 1);
    }
    return chunks;
  }
  const step = daysBetween(from, to) >= 7 ? 7 : 1;
  for (let start = from; start <= to; start = addDays(start, step)) {
    chunks.push([start, earlier(addDays(start, step - 1), to)]);
  }
  return chunks;
}

const pageQuery = (q, after) =>
  `query { search(type: ISSUE, first: ${PAGE_SIZE}${after ? `, after: "${after}"` : ''}, query: "${q}") { issueCount pageInfo { hasNextPage endCursor } nodes { ... on PullRequest { number title state createdAt mergedAt additions deletions repository { nameWithOwner } } } } }`;

const toPr = (node) => ({
  id: `${node.repository.nameWithOwner}#${node.number}`,
  repo: node.repository.nameWithOwner,
  number: node.number,
  title: node.title,
  state: node.mergedAt ? 'merged' : node.state.toLowerCase(),
  createdAt: node.createdAt,
  mergedAt: node.mergedAt ?? null,
  additions: node.additions,
  deletions: node.deletions,
});

export async function fetchPrs(gh, { login, orgs, from, to }) {
  const qualifiers = searchQualifiers({ login, orgs });
  const byId = new Map();
  const capped = [];

  async function fetchRange(start, end) {
    const q = `${qualifiers} sort:created-asc created:${start}..${end}`;
    const nodes = [];
    let after = null;
    for (;;) {
      const { search } = await gh.graphql(pageQuery(q, after));
      const overCap = search.issueCount > SEARCH_CAP;
      if (overCap && start !== end) {
        for (const [a, b] of splitRange(start, end)) await fetchRange(a, b);
        return;
      }
      if (overCap && !after) capped.push(start);
      nodes.push(...search.nodes);
      if (!search.pageInfo.hasNextPage) break;
      after = search.pageInfo.endCursor;
    }
    for (const node of nodes) byId.set(toPr(node).id, toPr(node));
  }

  await fetchRange(from, to);
  return { prs: [...byId.values()], capped };
}
