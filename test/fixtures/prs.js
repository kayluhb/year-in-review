// Synthetic PRs for a made-up person. Never put real data here.
const pr = (repo, number, createdAt, state = 'merged') => ({
  id: `${repo}#${number}`,
  repo,
  number,
  title: `Change ${number}`,
  state,
  createdAt,
  mergedAt: state === 'merged' ? createdAt : null,
});

export const prsFile = () => ({
  prs: [
    pr('acme/gifts', 1, '2025-03-02T10:00:00Z'),
    pr('acme/gifts', 2, '2025-04-10T10:00:00Z'),
    pr('acme/gifts', 3, '2025-05-01T10:00:00Z', 'closed'),
    pr('acme/web', 10, '2025-06-01T10:00:00Z'),
    pr('acme/web', 11, '2025-06-02T10:00:00Z', 'closed'),
    pr('acme/web', 12, '2025-06-03T10:00:00Z', 'open'),
  ],
  repos: {
    'acme/gifts': {
      createdAt: '2025-03-01T00:00:00Z',
      firstPrAt: '2025-03-02T10:00:00Z',
    },
    'acme/web': {
      createdAt: '2019-01-01T00:00:00Z',
      firstPrAt: '2021-01-01T00:00:00Z',
    },
  },
});
