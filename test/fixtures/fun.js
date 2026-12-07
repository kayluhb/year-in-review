// A synthetic stats.json `fun` object with every slide's data present.
// Titles are hostile on purpose, to prove they're escaped.
const HOUR = 3_600_000;
const EVIL = '<img src=x onerror=alert(1)>';

export const fun = () => ({
  rhythm: {
    hours: [
      0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 4, 6, 3, 5, 8, 6, 4, 2, 1, 1, 2, 3, 4, 1,
    ],
    peakHour: 14,
    label: 'night owl',
    weekend: 7,
    afterHoursPct: 23,
  },
  streak: { days: 12, from: '2025-03-03', to: '2025-03-18' },
  speed: {
    medianMs: 3 * HOUR,
    fastest: { id: 'acme/web#10', repo: 'acme/web', title: EVIL, ms: 240_000 },
    slowest: {
      id: 'acme/gifts#1',
      repo: 'acme/gifts',
      title: 'Kiosk mode',
      ms: 40 * 24 * HOUR,
    },
  },
  code: {
    added: 48210,
    deleted: 60610,
    net: -12400,
    biggest: {
      id: 'acme/web#10',
      repo: 'acme/web',
      title: EVIL,
      additions: 1200,
      deletions: 300,
    },
    smallest: {
      id: 'acme/gifts#2',
      repo: 'acme/gifts',
      title: 'Fix a typo',
      additions: 1,
      deletions: 1,
    },
    languages: [
      { name: 'TypeScript', pct: 62 },
      { name: 'Go', pct: 30 },
    ],
  },
  verb: {
    word: 'fix',
    count: 212,
    runnersUp: [
      { word: 'add', count: 140 },
      { word: 'update', count: 61 },
    ],
  },
  bookends: {
    first: {
      id: 'acme/gifts#1',
      repo: 'acme/gifts',
      title: EVIL,
      date: '2025-01-03',
    },
    last: {
      id: 'acme/web#12',
      repo: 'acme/web',
      title: 'Ship it',
      date: '2025-12-19',
    },
  },
});
