import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { monthLabel } from './months.js';
import { projectStats } from './story.js';

const TEMPLATE = fileURLToPath(new URL('../template/', import.meta.url));
const FONTS = [
  ['Big Shoulders Display', 900, 'big-shoulders-display-900.woff2'],
  ['Figtree', 400, 'figtree-400.woff2'],
  ['Figtree', 500, 'figtree-500.woff2'],
  ['Figtree', 700, 'figtree-700.woff2'],
  ['JetBrains Mono', 500, 'jetbrains-mono-500.woff2'],
];
const PROJECT_GRADIENTS = [
  'g-p1',
  'g-p2',
  'g-p3',
  'g-p4',
  'g-p5',
  'g-p6',
  'g-p7',
  'g-p8',
];

export function loadAssets(dir = TEMPLATE) {
  return {
    css: readFileSync(`${dir}site.css`, 'utf8'),
    videoCss: readFileSync(`${dir}video.css`, 'utf8'),
    videoJs: readFileSync(`${dir}video.js`, 'utf8'),
    countJs: readFileSync(`${dir}count.js`, 'utf8'),
    siteJs: readFileSync(`${dir}site.js`, 'utf8'),
    fonts: Object.fromEntries(
      FONTS.map(([, , file]) => [
        file,
        readFileSync(`${dir}fonts/${file}`).toString('base64'),
      ]),
    ),
  };
}

const ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};
const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);
const fmt = (n) => n.toLocaleString('en-US');
const plural = (n, one, many) => (n === 1 ? one : many);
const shortMonth = (month) => monthLabel(month).slice(0, 3);
const dayLabel = (iso) =>
  new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });

const HOUR_MS = 3_600_000;
const capitalize = (text) => text[0].toUpperCase() + text.slice(1);

export const formatHour = (hour) =>
  `${hour % 12 || 12}${hour < 12 ? 'am' : 'pm'}`;

export function formatDuration(ms) {
  if (ms < 60_000) return 'under 1 min';
  if (ms < HOUR_MS) return `${Math.round(ms / 60_000)} min`;
  if (ms < 48 * HOUR_MS) return `${Math.round(ms / HOUR_MS)} h`;
  return `${Math.round(ms / (24 * HOUR_MS))} days`;
}

const slide = (gradient, label, body, id) =>
  `<section class="slide ${gradient}" aria-label="${esc(label)}" data-slide="${esc(id)}">\n  <div class="inner">\n${body}\n  </div>\n</section>`;
// Long values shrink to fit their box: CSS sizes the text by --chars.
const chars = (value) => `--chars:${[...String(value)].length}`;
const huge = (value, extra = '') =>
  `<div class="huge${extra}" style="${chars(value)}">${esc(value)}</div>`;
const statTile = (value, label) =>
  `<div class="stat"><b style="${chars(value)}">${esc(value)}</b><span>${esc(label)}</span></div>`;

function cover(stats, story) {
  const who = [story.name, story.title].filter(Boolean).map(esc).join(' · ');
  const lede = stats.partial
    ? `${stats.year} so far: ${fmt(stats.merged)} merged ${plural(stats.merged, 'PR', 'PRs')} across ${fmt(stats.repos)} ${plural(stats.repos, 'repo', 'repos')}.`
    : `${fmt(stats.merged)} merged ${plural(stats.merged, 'PR', 'PRs')} across ${fmt(stats.repos)} ${plural(stats.repos, 'repo', 'repos')}. Here's the year in numbers.`;
  return slide(
    'g-cover',
    'Cover',
    `<div class="cover-name">${who}</div>
<h1>My ${stats.year},<br>Wrapped</h1>
<p class="lede soft">${esc(lede)}</p>
<div class="cue"><i></i> Scroll</div>`,
    'cover',
  );
}

function volume(stats) {
  const scope = stats.orgs.length ? `, ${stats.orgs.map(esc).join(', ')}` : '';
  const tiles = [
    statTile(fmt(stats.opened), 'PRs opened'),
    statTile(fmt(stats.reviews), "teammates' PRs reviewed"),
    statTile(fmt(stats.repos), 'repos touched'),
    stats.busiestDay &&
      statTile(
        fmt(stats.busiestDay.count),
        `PRs on the busiest day (${dayLabel(stats.busiestDay.date)})`,
      ),
  ].filter(Boolean);
  const caveats = stats.caveats.map((c) => ` ${esc(c)}.`).join('');
  return slide(
    'g-volume',
    'Pull requests merged',
    `<div class="eyebrow">In ${stats.year}${stats.partial ? ' so far' : ''} I merged</div>
${huge(fmt(stats.merged))}
<p class="lede">${plural(stats.merged, 'pull request.', 'pull requests.')}</p>
<div class="stats">${tiles.join('')}</div>
<p class="source">Source: GitHub${scope}, PRs created in ${stats.year}, as of ${dayLabel(stats.generatedAt)}.${caveats}</p>`,
    'volume',
  );
}

function chart(stats) {
  const values = stats.months.map((month) => stats.perMonth[month]);
  const max = Math.max(...values);
  const peak = stats.months[values.indexOf(max)];
  const bars = stats.months
    .map(
      (month, i) =>
        `<div class="bar${month === peak ? ' peak' : ''}" style="--v:${values[i]}"><em>${values[i]}</em></div>`,
    )
    .join('');
  const described = stats.months
    .map((month, i) => `${shortMonth(month)} ${values[i]}`)
    .join(', ');
  return slide(
    'g-chart',
    'PRs per month',
    `<div class="eyebrow">PRs merged per month</div>
<h2>Peak: ${shortMonth(peak)}, ${fmt(max)} ${plural(max, 'PR', 'PRs')}</h2>
<div style="--max:${max};--n:${stats.months.length}">
<div class="chart" role="img" aria-label="Bar chart of merged PRs per month: ${described}">${bars}</div>
<div class="months" aria-hidden="true">${stats.months.map((m) => `<span>${shortMonth(m)}</span>`).join('')}</div>
</div>
<p class="source">Counted by the month each PR was opened.</p>`,
    'per-month',
  );
}

const prCard = (heading, { title, repo }, detail) =>
  `<div class="card"><h3>${esc(heading)}</h3><p>${esc(title)} (${esc(repo)})${detail ? `: ${esc(detail)}` : ''}</p></div>`;

function rhythm(data, stats) {
  const max = Math.max(...data.hours);
  const bars = data.hours
    .map(
      (v, hour) =>
        `<div class="bar${hour === data.peakHour ? ' peak' : ''}" style="--v:${v}"></div>`,
    )
    .join('');
  const axis = data.hours
    .map((_, hour) => `<span>${hour % 6 ? '' : formatHour(hour)}</span>`)
    .join('');
  const described = data.hours
    .map((v, hour) => `${formatHour(hour)} ${v}`)
    .join(', ');
  return slide(
    'g-rhythm',
    'When I ship',
    `<div class="eyebrow">When I ship</div>
<h2>${esc(data.label ? capitalize(data.label) : 'Peak hour')}</h2>
${huge(formatHour(data.peakHour))}
<p class="lede">my busiest hour for opening PRs.</p>
<div style="--max:${max};--n:24">
<div class="chart hours" role="img" aria-label="Bar chart of PRs opened by hour: ${described}">${bars}</div>
<div class="months" aria-hidden="true">${axis}</div>
</div>
<div class="stats">${statTile(fmt(data.weekend), 'PRs opened on weekends')}${statTile(`${data.afterHoursPct}%`, 'opened outside 9am–6pm')}</div>
<p class="source">Times in ${esc(stats.timeZone)}. Every PR opened in ${stats.year}.</p>`,
    'rhythm',
  );
}

function streak(data) {
  return slide(
    'g-streak',
    'Longest streak',
    `<div class="eyebrow">Longest streak</div>
${huge(fmt(data.days))}
<p class="lede">weekdays in a row with a PR.</p>
<p class="soft">${dayLabel(data.from)} to ${dayLabel(data.to)}</p>
<p class="source">Weekends don't break a streak.</p>`,
    'streak',
  );
}

function speed(data, stats) {
  return slide(
    'g-speed',
    'Time to merge',
    `<div class="eyebrow">Time to merge</div>
${huge(formatDuration(data.medianMs))}
<p class="lede">my median time from opening a PR to merging it.</p>
<div class="cards">${prCard('Fastest', data.fastest, formatDuration(data.fastest.ms))}${prCard('Longest open', data.slowest, formatDuration(data.slowest.ms))}</div>
<p class="source">Merged PRs opened in ${stats.year}.</p>`,
    'speed',
  );
}

function code(data) {
  const negative = data.net < 0;
  const lines = (pr) => `+${fmt(pr.additions)} / −${fmt(pr.deletions)}`;
  const tiles = [
    negative
      ? statTile(fmt(data.added), 'lines added')
      : statTile(fmt(data.deleted), 'lines deleted'),
    statTile(
      negative ? `−${fmt(-data.net)}` : `+${fmt(data.net)}`,
      'net lines',
    ),
    ...data.languages.map(({ name, pct }) => statTile(`${pct}%`, name)),
  ];
  const cards = [
    data.biggest && prCard('Biggest PR', data.biggest, lines(data.biggest)),
    data.smallest && prCard('Smallest PR', data.smallest, lines(data.smallest)),
  ].filter(Boolean);
  const [top] = data.languages;
  return slide(
    'g-code',
    'The code',
    `<div class="eyebrow">The code</div>
${top ? `<h2>Top genre: ${esc(top.name)}</h2>\n` : ''}${huge(fmt(negative ? data.deleted : data.added))}
<p class="lede">${negative ? 'lines deleted. More than I added.' : 'lines added.'}</p>
<div class="stats">${tiles.join('')}</div>
${cards.length ? `<div class="cards">${cards.join('')}</div>` : ''}
<p class="source">Lines in merged PRs, not counting dependency bumps. Languages are each repo's main language.</p>`,
    'code',
  );
}

const quoted = (word) => `“${word}”`;

function verb(data) {
  const tiles = data.runnersUp.map(({ word, count }) =>
    statTile(quoted(word), `${fmt(count)} PRs`),
  );
  return slide(
    'g-verb',
    'Word of the year',
    `<div class="eyebrow">Word of the year</div>
${huge(quoted(data.word))}
<p class="lede">started ${fmt(data.count)} of my PR titles.</p>
${tiles.length ? `<div class="stats">${tiles.join('')}</div>` : ''}
<p class="source">First word of each PR title, after any ticket or type prefix.</p>`,
    'verb',
  );
}

function bookends(data) {
  return slide(
    'g-bookends',
    'Bookends',
    `<div class="eyebrow">Bookends</div>
<h2>First and last</h2>
<div class="cards bookends">${prCard(`First PR · ${dayLabel(data.first.date)}`, data.first)}${prCard(`Last PR · ${dayLabel(data.last.date)}`, data.last)}</div>`,
    'bookends',
  );
}

function newSystems(projects) {
  const rows = projects
    .map(
      ({ project, numbers }) =>
        `<div class="sys"><time>${numbers.firstAt ? dayLabel(numbers.firstAt) : ''}</time><div><b>${esc(project.name)}</b><span>${esc(project.summary)}</span></div></div>`,
    )
    .join('\n');
  return slide(
    'g-new',
    'New systems',
    `<div class="eyebrow">Started this year</div>
<div class="split">
${huge(projects.length)}
<p class="lede">new ${plural(projects.length, 'system', 'systems')}.</p>
</div>
<div class="systems">
${rows}
</div>`,
    'new-systems',
  );
}

function projectSlide({ project, numbers }, index) {
  const [lead, ...rest] = project.impact ?? [];
  const prLabel = `merged ${plural(numbers.merged, 'PR', 'PRs')}`;
  const tiles = [
    ...rest.map((impact) => statTile(impact.value, impact.label)),
    lead && statTile(fmt(numbers.merged), prLabel),
  ].filter(Boolean);
  const cards = (project.highlights ?? [])
    .map(
      (h) =>
        `<div class="card"><h3>${esc(h.title)}</h3><p>${esc(h.text)}</p></div>`,
    )
    .join('');
  const notes = (project.impact ?? [])
    .filter((impact) => impact.note)
    .map((impact) => esc(impact.note))
    .join(' ');
  return slide(
    PROJECT_GRADIENTS[index % PROJECT_GRADIENTS.length],
    project.name,
    `${project.isNew ? '<div class="eyebrow">New this year</div>\n' : ''}<h2>${esc(project.name)}</h2>
${huge(lead ? lead.value : fmt(numbers.merged), ' lead')}
<p class="lede">${esc(lead ? lead.label : prLabel)}</p>
<p class="soft">${esc(project.summary)}</p>
${tiles.length ? `<div class="stats">${tiles.join('')}</div>` : ''}
${cards ? `<div class="cards">${cards}</div>` : ''}
${notes ? `<p class="source">${notes}</p>` : ''}`,
    `project:${project.name}`,
  );
}

function howIWork(stats, coauthored) {
  const pct = Math.round((coauthored / stats.commits.total) * 100);
  const tiles = Object.entries(stats.commits.coauthored)
    .filter(([, n]) => n > 0)
    .map(([agent, n]) => statTile(fmt(n), `commits co-written with ${agent}`));
  return slide(
    'g-claude',
    'How I work',
    `<div class="eyebrow">How I work</div>
${huge(`${pct}%`)}
<p class="lede">of my commits were co-written with an AI agent.</p>
<div class="stats">${tiles.join('')}</div>
<p class="source">Commits with an agent co-author trailer, out of ${fmt(stats.commits.total)} commits.</p>`,
    'how-i-work',
  );
}

function signOff(stats, story) {
  const who = [story.name, story.title].filter(Boolean).map(esc).join(' · ');
  const closing =
    typeof story.closing === 'string' && story.closing.trim()
      ? `\n<p class="lede soft">${esc(story.closing)}</p>`
      : '';
  return slide(
    'g-end',
    'Sign-off',
    `<h2>That's a wrap</h2>
<h1>on ${stats.year}.</h1>${closing}
<div class="cover-name">${who}</div>`,
    'sign-off',
  );
}

export function renderSite({ stats, story, prsFile, assets, mode = 'site' }) {
  const video = mode === 'video';
  const projects = story.projects.map((project) => ({
    project,
    numbers: projectStats(project, prsFile),
  }));
  const isNew = projects.filter(({ project }) => project.isNew);
  const featured = projects.filter(({ project }) => project.featured);
  const coauthored = Object.values(stats.commits.coauthored).reduce(
    (a, b) => a + b,
    0,
  );

  const fun = stats.fun ?? {};
  const hidden = new Set(story.hide ?? []);
  const slides = [
    cover(stats, story),
    volume(stats),
    stats.merged > 0 && chart(stats),
    fun.rhythm && rhythm(fun.rhythm, stats),
    fun.streak && streak(fun.streak),
    fun.speed && speed(fun.speed, stats),
    fun.code && code(fun.code),
    fun.verb && verb(fun.verb),
    isNew.length > 0 && newSystems(isNew),
    ...featured.map(projectSlide),
    coauthored > 0 && stats.commits.total > 0 && howIWork(stats, coauthored),
    fun.bookends && bookends(fun.bookends),
    signOff(stats, story),
  ].filter(
    (html) => html && !hidden.has(html.match(/data-slide="([^"]*)"/)[1]),
  );

  const fontFaces = FONTS.map(
    ([family, weight, file]) =>
      `@font-face { font-family: "${family}"; font-weight: ${weight}; font-display: swap; src: url(data:font/woff2;base64,${assets.fonts[file]}) format("woff2"); }`,
  ).join('\n');

  return `<!doctype html>
<html lang="en"${video ? ' class="video"' : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(story.name)}'s ${stats.year} Wrapped</title>
<style>
${fontFaces}
${assets.css}
</style>${video ? `\n<style id="video-css">\n${assets.videoCss}\n</style>` : ''}
</head>
<body>
<main>
${slides.join('\n\n')}
</main>
<script>
${assets.countJs}
${video ? assets.videoJs : assets.siteJs}
</script>
</body>
</html>
`;
}
