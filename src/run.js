import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { fetchYear } from './fetch.js';
import { readJson, UserError } from './files.js';
import { GhError } from './gh.js';
import { loadAssets, renderSite } from './render.js';
import { validateStory } from './story.js';
import { videoCommand } from './video.js';
import { voiceDir, voiceSetup } from './voice.js';

const USAGE = `Usage: year-in-review <fetch|build|video|voice-setup> [options]

  fetch             Read your year from GitHub into stats.json and prs.json
  build             Check story.json and write index.html
  video             Turn the site into videos, spoken from narration.json
  voice-setup       Install the voice for the video (once, about 750 MB)

Options:
  --year YYYY       The year (default: this year)
  --org NAME        Only count work in this org; repeat for more (fetch only)
  --out DIR         Where the files live (default: ~/year-in-review/<year>)
  --formats LIST    Videos to make: vertical,square,wide (default: all three)
  --style NAME      Voice style: trailer or plain (overrides narration.json)
  --voice NAME      A Kokoro voice, like am_michael (overrides narration.json)
  --silent          Make the videos without a voice`;

const GH_MESSAGES = {
  not_installed: 'year-in-review needs the GitHub CLI: https://cli.github.com',
  not_authenticated: 'Run `gh auth login` first.',
};

const GITHUB_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

function parse(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      year: { type: 'string' },
      org: { type: 'string', multiple: true },
      out: { type: 'string' },
      formats: { type: 'string' },
      style: { type: 'string' },
      voice: { type: 'string' },
      silent: { type: 'boolean' },
    },
  });
  return { command: positionals[0], ...values };
}

// A timezone Intl can't use (Node reports an empty TZ as "Etc/Unknown")
// becomes UTC, which the fetch then flags as a caveat.
function usableTimeZone(timeZone) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return timeZone;
  } catch {
    return 'UTC';
  }
}

async function fetchCommand(
  { gh, fs, now, sleep, log, progress, timeZone = 'UTC' },
  { year, orgs, dir },
) {
  const { stats, prsFile } = await fetchYear(gh, {
    year,
    orgs,
    now,
    sleep,
    progress,
    timeZone: usableTimeZone(timeZone),
  });
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    join(dir, 'stats.json'),
    `${JSON.stringify(stats, null, 2)}\n`,
  );
  await fs.writeFile(
    join(dir, 'prs.json'),
    `${JSON.stringify(prsFile, null, 2)}\n`,
  );
  log(
    [
      `${year}${stats.partial ? ' so far' : ''}: ${stats.opened} PRs opened, ${stats.merged} merged, ${stats.reviews} reviews, ${stats.repos} repos.`,
      `Times in ${stats.timeZone}.`,
      ...stats.caveats.map((caveat) => `Caveat: ${caveat}`),
      `Wrote ${join(dir, 'stats.json')} and ${join(dir, 'prs.json')}.`,
      `Next: write ${join(dir, 'story.json')}, then run \`year-in-review build\`.`,
    ].join('\n'),
  );
}

async function buildCommand({ fs, log }, { dir }) {
  const fetchHint = 'run `year-in-review fetch` first.';
  const stats = await readJson(fs, join(dir, 'stats.json'), fetchHint);
  const prsFile = await readJson(fs, join(dir, 'prs.json'), fetchHint);
  const story = await readJson(
    fs,
    join(dir, 'story.json'),
    'write it with the projects you confirmed.',
  );
  const { errors, warnings } = validateStory(story, prsFile);
  if (errors.length) {
    log(
      ['story.json has problems:', ...errors.map((e) => `- ${e}`)].join('\n'),
    );
    return 1;
  }
  const path = join(dir, 'index.html');
  await fs.writeFile(
    path,
    renderSite({ stats, story, prsFile, assets: loadAssets() }),
  );
  log(
    [
      `Wrote ${path}`,
      ...warnings.map(({ where, text }) => `Check: ${where}: "${text}"`),
      ...('fun' in stats
        ? []
        : [
            'Note: stats.json is from an older version. Run `year-in-review fetch` again to add the rhythm, streak, speed, code, word and bookends slides.',
          ]),
    ].join('\n'),
  );
  return 0;
}

export async function run(deps) {
  const { argv, now, homedir, log } = deps;
  try {
    const args = parse(argv);
    const yearText = args.year ?? String(now.getUTCFullYear());
    if (!/^\d{4}$/.test(yearText))
      throw new UserError(`Not a year: "${yearText}"`);
    const year = Number(yearText);
    for (const org of args.org ?? []) {
      if (!GITHUB_NAME.test(org))
        throw new UserError(`Not a GitHub org name: "${org}"`);
    }
    const options = {
      year,
      orgs: args.org ?? [],
      dir: args.out ?? join(homedir, 'year-in-review', String(year)),
    };
    if (args.command === 'fetch') {
      await fetchCommand(deps, options);
      return { exitCode: 0 };
    }
    if (args.command === 'build')
      return { exitCode: await buildCommand(deps, options) };
    if (args.command === 'video')
      return {
        exitCode: await videoCommand(deps, {
          ...options,
          formats: args.formats?.split(',').map((f) => f.trim()),
          style: args.style,
          voice: args.voice,
          silent: args.silent ?? false,
        }),
      };
    if (args.command === 'voice-setup') {
      try {
        await voiceSetup({
          dir: voiceDir({ env: deps.env, homedir }),
          exec: deps.exec,
          log,
          importer: deps.importer,
          writeFile: deps.fs.writeFile,
        });
        return { exitCode: 0 };
      } catch (error) {
        log(
          `The voice setup failed: ${error.message}\nCheck your connection, then run \`year-in-review voice-setup\` again.`,
        );
        return { exitCode: 1 };
      }
    }
    log(USAGE);
    return { exitCode: 1 };
  } catch (error) {
    if (error instanceof UserError) log(error.message);
    else if (error instanceof GhError)
      log(GH_MESSAGES[error.code] ?? error.message);
    else if (error.code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION')
      log(`${error.message}\n\n${USAGE}`);
    else throw error;
    return { exitCode: 1 };
  }
}
