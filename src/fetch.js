import { funStats } from './fun.js';
import { fetchPrs, searchQualifiers } from './search.js';
import { summarize } from './summarize.js';

export const COMMIT_SEARCH_PACE_MS = 2100;
const REPOS_PER_QUERY = 20;
const ORG_BLOCKED = /SAML|SSO|HTTP 403/;
// Trailers agents add to commits they help write. Search matches the quoted text anywhere in the message.
export const AGENT_TRAILERS = {
  Claude: 'Co-Authored-By: Claude',
  Cursor: 'cursoragent@cursor.com',
};

const orgQualifiers = (orgs) => orgs.map((org) => ` org:${org}`).join('');

export async function fetchReviewCount(gh, { login, orgs, from, to }) {
  const q = `reviewed-by:${login} -author:${login} is:pr${orgQualifiers(orgs)} created:${from}..${to}`;
  const data = await gh.graphql(
    `query { r: search(type: ISSUE, query: "${q}") { issueCount } }`,
  );
  return data.r.issueCount;
}

export async function fetchCommitCounts(gh, { login, orgs, from, to, sleep }) {
  const base = `author:${login}${orgQualifiers(orgs)} committer-date:${from}..${to}`;
  const searches = [
    ['total', base],
    ...Object.entries(AGENT_TRAILERS).map(([agent, trailer]) => [
      agent,
      `${base} "${trailer}"`,
    ]),
  ];
  const counts = {};
  for (const [i, [key, q]] of searches.entries()) {
    if (i > 0) await sleep(COMMIT_SEARCH_PACE_MS);
    counts[key] = (await gh.rest('search/commits', { q })).total_count;
  }
  const { total, ...coauthored } = counts;
  return { total, coauthored };
}

// When each repo was created, and when the person opened their first PR there (all-time).
export async function fetchRepoInfo(gh, login, repos) {
  const info = {};
  for (let i = 0; i < repos.length; i += REPOS_PER_QUERY) {
    const batch = repos.slice(i, i + REPOS_PER_QUERY);
    const data = await gh.graphql(
      `query { ${batch
        .map((repo, j) => {
          const [owner, name] = repo.split('/');
          return `r${j}: repository(owner: "${owner}", name: "${name}") { createdAt primaryLanguage { name } } f${j}: search(type: ISSUE, first: 1, query: "author:${login} is:pr repo:${repo} sort:created-asc") { nodes { ... on PullRequest { createdAt } } }`;
        })
        .join(' ')} }`,
    );
    batch.forEach((repo, j) => {
      info[repo] = {
        createdAt: data[`r${j}`]?.createdAt ?? null,
        firstPrAt: data[`f${j}`]?.nodes[0]?.createdAt ?? null,
        language: data[`r${j}`]?.primaryLanguage?.name ?? null,
      };
    });
  }
  return info;
}

export async function findRestrictedOrgs(gh) {
  const orgs = await gh.rest('user/orgs');
  const restricted = [];
  for (const { login } of orgs) {
    try {
      await gh.rest(`orgs/${login}/repos`, { per_page: '1' });
    } catch (error) {
      if (ORG_BLOCKED.test(error.stderr ?? '')) restricted.push(login);
    }
  }
  return restricted;
}

export async function fetchYear(
  gh,
  { year, orgs, now, sleep, progress, timeZone },
) {
  const login = await gh.login();
  const range = { login, orgs, from: `${year}-01-01`, to: `${year}-12-31` };

  progress(`Searching ${searchQualifiers({ login, orgs })} PRs in ${year}…`);
  const { prs, capped } = await fetchPrs(gh, range);
  progress(`Found ${prs.length} PRs. Counting reviews and commits…`);
  const reviews = await fetchReviewCount(gh, range);
  const commits = await fetchCommitCounts(gh, { ...range, sleep });
  const repoNames = [...new Set(prs.map(({ repo }) => repo))].sort();
  progress(`Looking up ${repoNames.length} repos…`);
  const repos = await fetchRepoInfo(gh, login, repoNames);
  const wanted = new Set(orgs.map((org) => org.toLowerCase()));
  const restricted = (await findRestrictedOrgs(gh)).filter(
    (org) => wanted.size === 0 || wanted.has(org.toLowerCase()),
  );

  const caveats = [
    ...capped.map(
      (day) =>
        `PR search capped at 1,000 on ${day}; counts for that day are low`,
    ),
    ...restricted.map(
      (org) =>
        `Org ${org} is blocked by SSO; authorize gh for it to include its work`,
    ),
    ...(timeZone === 'UTC' || timeZone.startsWith('Etc/')
      ? [
          `Times are in ${timeZone}; if that's not where you work, run fetch again with TZ set, like TZ=America/Chicago`,
        ]
      : []),
  ];

  const stats = {
    year,
    login,
    orgs,
    generatedAt: now.toISOString(),
    ...summarize(prs, { year, now }),
    reviews,
    commits,
    caveats,
    timeZone,
    fun: funStats(prs, { year, timeZone, repos }),
  };
  return { stats, prsFile: { prs, repos } };
}
