import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GhError } from '../src/gh.js';
import { run } from '../src/run.js';
import { prsFile } from './fixtures/prs.js';
import { stats } from './fixtures/stats.js';
import { story } from './fixtures/story.js';

const DIR = '/home/octo/year-in-review/2025';

function memoryFs(files = {}) {
  const store = { ...files };
  return {
    store,
    readFile: async (path) => {
      if (!(path in store))
        throw Object.assign(new Error(`ENOENT: ${path}`), { code: 'ENOENT' });
      return store[path];
    },
    writeFile: async (path, data) => {
      store[path] = data;
    },
    mkdir: async () => {},
  };
}

// A gh with an empty year: no PRs, no reviews, no commits, no orgs.
const emptyGh = (queries = []) => ({
  login: async () => 'octo',
  graphql: async (query) => {
    queries.push(query);
    return {
      search: { issueCount: 0, pageInfo: { hasNextPage: false }, nodes: [] },
      r: { issueCount: 0 },
    };
  },
  rest: async (path) => (path === 'user/orgs' ? [] : { total_count: 0 }),
});

async function go(argv, { fs = memoryFs(), gh = emptyGh(), ...extra } = {}) {
  const logs = [];
  const result = await run({
    argv,
    gh,
    fs,
    now: new Date('2025-12-31T00:00:00Z'),
    sleep: async () => {},
    homedir: '/home/octo',
    log: (msg) => logs.push(msg),
    progress: () => {},
    env: {},
    ...extra,
  });
  return { ...result, logs: logs.join('\n'), fs };
}

const fetched = () =>
  memoryFs({
    [`${DIR}/stats.json`]: JSON.stringify(stats()),
    [`${DIR}/prs.json`]: JSON.stringify(prsFile()),
    [`${DIR}/story.json`]: JSON.stringify(story()),
  });

test('fetch writes stats.json and prs.json to the default dir', async () => {
  const { exitCode, fs, logs } = await go(['fetch']);
  assert.equal(exitCode, 0);
  assert.equal(JSON.parse(fs.store[`${DIR}/stats.json`]).year, 2025);
  assert.deepEqual(JSON.parse(fs.store[`${DIR}/prs.json`]), {
    prs: [],
    repos: {},
  });
  assert.match(logs, /story\.json/);
});

test('fetch prints the timezone it used', async () => {
  const { logs } = await go(['fetch'], { timeZone: 'Europe/Paris' });
  assert.match(logs, /Times in Europe\/Paris\./);
});

test('fetch with a timezone Intl cannot use falls back to UTC', async () => {
  const { exitCode, logs } = await go(['fetch'], { timeZone: 'Etc/Unknown' });
  assert.equal(exitCode, 0);
  assert.match(logs, /Times in UTC\./);
  assert.match(logs, /Caveat: Times are in UTC/);
});

test('fetch passes repeated --org flags', async () => {
  const queries = [];
  const { fs } = await go(['fetch', '--org', 'acme', '--org', 'beta'], {
    gh: emptyGh(queries),
  });
  assert.deepEqual(JSON.parse(fs.store[`${DIR}/stats.json`]).orgs, [
    'acme',
    'beta',
  ]);
  assert.ok(queries[0].includes('org:acme org:beta'));
});

test('fetch leaves an existing story.json untouched', async () => {
  const fs = memoryFs({ [`${DIR}/story.json`]: 'mine' });
  await go(['fetch'], { fs });
  assert.equal(fs.store[`${DIR}/story.json`], 'mine');
});

test('fetch honors --year and --out', async () => {
  const { fs } = await go(['fetch', '--year', '2024', '--out', '/tmp/yir']);
  assert.equal(JSON.parse(fs.store['/tmp/yir/stats.json']).year, 2024);
});

test('build before fetch exits 1 and says to run fetch', async () => {
  const { exitCode, logs } = await go(['build']);
  assert.equal(exitCode, 1);
  assert.match(logs, /stats\.json.*run `year-in-review fetch` first/);
});

test('build with a missing story.json exits 1 and names the file', async () => {
  const fs = fetched();
  delete fs.store[`${DIR}/story.json`];
  const { exitCode, logs } = await go(['build'], { fs });
  assert.equal(exitCode, 1);
  assert.match(logs, new RegExp(`${DIR}/story\\.json`));
});

test('build with invalid JSON exits 1 naming the file', async () => {
  const fs = fetched();
  fs.store[`${DIR}/story.json`] = '{ nope';
  const { exitCode, logs } = await go(['build'], { fs });
  assert.equal(exitCode, 1);
  assert.match(logs, /story\.json is not valid JSON/);
});

test('build with validation errors exits 1 and lists them', async () => {
  const fs = fetched();
  const s = story();
  s.projects[0].confirmed = false;
  fs.store[`${DIR}/story.json`] = JSON.stringify(s);
  const { exitCode, logs } = await go(['build'], { fs });
  assert.equal(exitCode, 1);
  assert.match(logs, /Project "Gifts": not confirmed/);
  assert.ok(!(`${DIR}/index.html` in fs.store));
});

test('build of an old stats.json notes to fetch again', async () => {
  const { exitCode, logs } = await go(['build'], { fs: fetched() });
  assert.equal(exitCode, 0);
  assert.ok(
    logs.includes(
      'Note: stats.json is from an older version. Run `year-in-review fetch` again to add the rhythm, streak, speed, code, word and bookends slides.',
    ),
  );
});

test('build of a new stats.json has no note', async () => {
  const fs = fetched();
  fs.store[`${DIR}/stats.json`] = JSON.stringify({ ...stats(), fun: {} });
  const { logs } = await go(['build'], { fs });
  assert.doesNotMatch(logs, /older version/);
});

test('build writes index.html and prints prose-number warnings', async () => {
  const fs = fetched();
  const s = story();
  s.projects[1].summary = 'Pages 40% lighter.';
  fs.store[`${DIR}/story.json`] = JSON.stringify(s);
  const { exitCode, logs } = await go(['build'], { fs });
  assert.equal(exitCode, 0);
  assert.match(fs.store[`${DIR}/index.html`], /^<!doctype html>/);
  assert.match(logs, new RegExp(`${DIR}/index\\.html`));
  assert.match(logs, /Check: Storefront summary: "40%"/);
});

test('a logged-out gh exits 1 with the gh auth login hint', async () => {
  const gh = {
    ...emptyGh(),
    login: async () => {
      throw new GhError('not_authenticated', 'x');
    },
  };
  const { exitCode, logs } = await go(['fetch'], { gh });
  assert.equal(exitCode, 1);
  assert.match(logs, /gh auth login/);
});

test('an unknown command exits 1 with usage', async () => {
  const { exitCode, logs } = await go(['nope']);
  assert.equal(exitCode, 1);
  assert.match(logs, /Usage/);
});

test('build with a structurally wrong story.json exits 1 without throwing', async () => {
  const fs = fetched();
  fs.store[`${DIR}/story.json`] = 'null';
  const { exitCode, logs } = await go(['build'], { fs });
  assert.equal(exitCode, 1);
  assert.match(logs, /must be a JSON object/);
});

test('an org name with spaces or quotes exits 1', async () => {
  for (const org of ['my org', 'a"b']) {
    const { exitCode, logs } = await go(['fetch', '--org', org]);
    assert.equal(exitCode, 1);
    assert.match(logs, /Not a GitHub org name/);
  }
});

test('a year that is not four digits exits 1', async () => {
  for (const year of ['', '26', 'abcd']) {
    const { exitCode, logs } = await go(['fetch', '--year', year]);
    assert.equal(exitCode, 1);
    assert.match(logs, /Not a year/);
  }
});

test('usage lists video and voice-setup', async () => {
  const { exitCode, logs } = await go([]);
  assert.equal(exitCode, 1);
  assert.match(logs, /video\s+Turn the site into videos/);
  assert.match(logs, /voice-setup\s+/);
  assert.match(logs, /--formats/);
  assert.match(logs, /--silent/);
});

test('voice-setup installs into the cache folder and reports success', async () => {
  const execs = [];
  const { exitCode, logs } = await go(['voice-setup'], {
    exec: async (cmd, args) => execs.push([cmd, ...args]),
    importer: async () => ({
      KokoroTTS: { from_pretrained: async () => ({}) },
    }),
  });
  assert.equal(exitCode, 0);
  assert.ok(execs[0].includes('/home/octo/.cache/year-in-review/voice'));
  assert.match(logs, /ready/);
});

test('voice-setup exits 1 with a plain message when npm fails', async () => {
  const { exitCode, logs } = await go(['voice-setup'], {
    exec: async () => {
      throw new Error('npm exited with code 1');
    },
  });
  assert.equal(exitCode, 1);
  assert.match(logs, /npm exited with code 1/);
  assert.match(logs, /run `year-in-review voice-setup` again/);
});

test('bin lets Node exit on its own', async () => {
  // onnxruntime (the voice) aborts with "mutex lock failed" if process.exit()
  // runs while its threads are alive, which turns a good run into exit 134.
  const { readFile: read } = await import('node:fs/promises');
  const bin = await read(
    new URL('../bin/year-in-review.js', import.meta.url),
    'utf8',
  );
  assert.doesNotMatch(bin, /process\.exit\(/);
  assert.match(bin, /process\.exitCode = exitCode/);
});

test('bin gives the commands every file function they use', async () => {
  const { readFile: read } = await import('node:fs/promises');
  const bin = await read(
    new URL('../bin/year-in-review.js', import.meta.url),
    'utf8',
  );
  const fs = /fs: \{([^}]*)\}/
    .exec(bin)[1]
    .split(',')
    .map((name) => name.trim());
  for (const name of [
    'readFile',
    'writeFile',
    'mkdir',
    'mkdtemp',
    'rm',
    'stat',
    'rename',
  ])
    assert.ok(fs.includes(name), `bin's fs is missing ${name}`);
});
