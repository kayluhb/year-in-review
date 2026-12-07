import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  formatDuration,
  formatHour,
  loadAssets,
  renderSite,
} from '../src/render.js';
import { fun } from './fixtures/fun.js';
import { prsFile } from './fixtures/prs.js';
import { stats } from './fixtures/stats.js';
import { story } from './fixtures/story.js';

const assets = loadAssets();
const render = (overrides = {}) =>
  renderSite({
    stats: stats(),
    story: story(),
    prsFile: prsFile(),
    assets,
    ...overrides,
  });
const labels = (html) =>
  [...html.matchAll(/<section[^>]*aria-label="([^"]+)"/g)].map((m) => m[1]);

test('renders the slide sections in order', () => {
  assert.deepEqual(labels(render()), [
    'Cover',
    'Pull requests merged',
    'PRs per month',
    'New systems',
    'Gifts',
    'Storefront',
    'How I work',
    'Sign-off',
  ]);
});

test('escapes HTML in project names, summaries and PR-derived text', () => {
  const s = story();
  s.name = 'Octo <b>Bold</b>';
  s.projects[0].name = '<img src=x onerror=alert(1)>';
  s.projects[0].summary = '"quoted" & <script>alert(1)</script>';
  const html = render({ story: s });
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('<script>alert'));
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(html.includes('Octo &lt;b&gt;Bold&lt;/b&gt;'));
});

test('makes no network requests', () => {
  const html = render();
  assert.doesNotMatch(
    html,
    /(src|href)=["']?https?:|@import|url\(["']?https?:/,
  );
  assert.match(html, /url\(data:font\/woff2;base64,/);
});

test('the chart heading names the peak month from data', () => {
  const st = stats();
  st.perMonth['2025-06'] = 9;
  assert.match(render({ stats: st }), /Peak: Jun, 9 PRs/);
});

test('an empty year renders volume 0 and omits chart, new systems, projects and how I work', () => {
  const st = stats();
  st.opened = 0;
  st.merged = 0;
  st.repos = 0;
  st.busiestDay = null;
  st.reviews = 0;
  st.commits = { total: 0, coauthored: { Claude: 0, Cursor: 0 } };
  for (const month of st.months) st.perMonth[month] = 0;
  const html = render({
    stats: st,
    story: { name: 'Octo', projects: [] },
    prsFile: { prs: [], repos: {} },
  });
  assert.deepEqual(labels(html), ['Cover', 'Pull requests merged', 'Sign-off']);
  assert.match(html, /<div class="huge" style="--chars:1">0<\/div>/);
});

test('a partial year says "so far"', () => {
  const st = stats();
  st.partial = true;
  assert.match(render({ stats: st }), /so far/);
  assert.doesNotMatch(render(), /so far/);
});

test('omits how I work when there are no co-authored commits', () => {
  const st = stats();
  st.commits.coauthored.Claude = 0;
  assert.ok(!labels(render({ stats: st })).includes('How I work'));
});

test("a project's headline is its first impact value, or else its merged PR count", () => {
  const html = render();
  const gifts = html.slice(
    html.indexOf('aria-label="Gifts"'),
    html.indexOf('aria-label="Storefront"'),
  );
  const store = html.slice(
    html.indexOf('aria-label="Storefront"'),
    html.indexOf('aria-label="How I work"'),
  );
  assert.match(gifts, /<div class="huge lead"[^>]*>590<\/div>/);
  assert.match(store, /<div class="huge lead"[^>]*>1<\/div>/);
  assert.match(store, /merged PR/);
});

test('only featured projects get a slide; only isNew ones are new systems', () => {
  const s = story();
  s.projects[1].featured = false;
  const html = render({ story: s });
  assert.ok(!labels(html).includes('Storefront'));
  const newSlide = html.slice(
    html.indexOf('aria-label="New systems"'),
    html.indexOf('aria-label="Gifts"'),
  );
  assert.ok(newSlide.includes('Gifts'));
  assert.ok(!newSlide.includes('Storefront'));
});

const slideFor = (html, label) => {
  const start = html.indexOf(`aria-label="${label}"`);
  return html.slice(start, html.indexOf('</section>', start));
};

test('a project slide leads with its name as a heading', () => {
  const html = render();
  assert.match(
    slideFor(html, 'Gifts'),
    /New this year<\/div>\n<h2>Gifts<\/h2>/,
  );
  assert.match(slideFor(html, 'Storefront'), /<h2>Storefront<\/h2>/);
  assert.doesNotMatch(slideFor(html, 'Storefront'), /New this year/);
});

test('big numbers and stat tiles carry their length so long values can shrink', () => {
  const s = story();
  s.projects[0].impact = [
    { value: '$4,206,915', label: 'in orders', source: 'person' },
    { value: '$58,120', label: 'in revenue', source: 'person' },
  ];
  const gifts = slideFor(render({ story: s }), 'Gifts');
  assert.match(
    gifts,
    /<div class="huge lead" style="--chars:10">\$4,206,915<\/div>/,
  );
  assert.match(gifts, /<b style="--chars:7">\$58,120<\/b>/);
});

test('the last slide signs off without repeating the numbers', () => {
  const end = slideFor(render(), 'Sign-off');
  assert.match(end, /That's a wrap/);
  assert.match(end, /on 2025\./);
  assert.match(end, /Octo Person · Engineer/);
  assert.doesNotMatch(end, /PRs|reviews|590|class="lede/);
});

test('the sign-off shows an escaped closing line when the story has one', () => {
  const s = story();
  s.closing = 'Onward to <b>next</b> year.';
  const end = slideFor(render({ story: s }), 'Sign-off');
  assert.match(
    end,
    /<p class="lede soft">Onward to &lt;b&gt;next&lt;\/b&gt; year\.<\/p>/,
  );
});

const slideIds = (html) =>
  [...html.matchAll(/<section[^>]*data-slide="([^"]+)"/g)].map((m) => m[1]);

test('every slide has a data-slide id', () => {
  assert.deepEqual(slideIds(render()), [
    'cover',
    'volume',
    'per-month',
    'new-systems',
    'project:Gifts',
    'project:Storefront',
    'how-i-work',
    'sign-off',
  ]);
});

test('a project id survives escaping', () => {
  const s = story();
  s.projects[0].name = 'Tom & "Jerry" <3';
  assert.ok(
    render({ story: s }).includes(
      'data-slide="project:Tom &amp; &quot;Jerry&quot; &lt;3"',
    ),
  );
});

test('site mode inlines the count-up script and no video class', () => {
  const html = render();
  assert.match(html, /yirCountText/);
  assert.match(html, /IntersectionObserver/);
  assert.doesNotMatch(html, /class="video"|__yir/);
  // The final numbers are in the HTML; the script only animates toward them.
  assert.match(html, /<div class="huge" style="--chars:1">3<\/div>/);
});

test('video mode shares the count-up code but not the site script', () => {
  const html = render({ mode: 'video' });
  assert.match(html, /yirCountText/);
  assert.match(html, /__yir/);
  assert.doesNotMatch(html, /IntersectionObserver/);
});

test('video mode inlines the video css and script', () => {
  const html = render({ mode: 'video' });
  assert.match(html, /<html lang="en" class="video">/);
  assert.match(html, /<style id="video-css">/);
  assert.match(html, /<script>/);
});

const funStats = () => ({
  ...stats(),
  timeZone: 'America/Chicago',
  fun: fun(),
});

test('fun slides render in order when stats have fun', () => {
  const ids = slideIds(render({ stats: funStats() }));
  const at = ids.indexOf('per-month');
  assert.deepEqual(ids.slice(at, at + 4), [
    'per-month',
    'rhythm',
    'streak',
    'speed',
  ]);
});

test('a null fun key skips its slide', () => {
  const st = funStats();
  st.fun.streak = null;
  assert.ok(!slideIds(render({ stats: st })).includes('streak'));
});

test('hidden slides are dropped', () => {
  const s = story();
  s.hide = ['per-month', 'rhythm'];
  const ids = slideIds(render({ stats: funStats(), story: s }));
  assert.ok(!ids.includes('per-month'));
  assert.ok(!ids.includes('rhythm'));
  assert.ok(ids.includes('streak'));
});

test('fun slides escape PR titles', () => {
  const html = render({ stats: funStats() });
  assert.ok(!html.includes('<img src=x'));
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
});

test('the rhythm slide shows the label, peak hour and timezone', () => {
  const html = render({ stats: funStats() });
  assert.match(html, /<h2>Night owl<\/h2>/);
  assert.match(html, />2pm</);
  assert.match(html, /Times in America\/Chicago\./);
});

test('formatHour and formatDuration', () => {
  assert.equal(formatHour(0), '12am');
  assert.equal(formatHour(12), '12pm');
  assert.equal(formatHour(15), '3pm');
  assert.equal(formatDuration(10_000), 'under 1 min');
  assert.equal(formatDuration(60_000), '1 min');
  assert.equal(formatDuration(90 * 60_000), '2 h');
  assert.equal(formatDuration(47 * 3_600_000), '47 h');
  assert.equal(formatDuration(50 * 3_600_000), '2 days');
});

test('the full fun deck has every slide in order', () => {
  assert.deepEqual(slideIds(render({ stats: funStats() })), [
    'cover',
    'volume',
    'per-month',
    'rhythm',
    'streak',
    'speed',
    'code',
    'verb',
    'new-systems',
    'project:Gifts',
    'project:Storefront',
    'how-i-work',
    'bookends',
    'sign-off',
  ]);
});

test('the code slide leads with deletions when net-negative', () => {
  const html = render({ stats: funStats() });
  assert.match(html, /<h2>Top genre: TypeScript<\/h2>/);
  assert.match(html, />60,610</);
  assert.match(html, /lines deleted\. More than I added\./);
  assert.match(html, /−12,400/);
  assert.match(html, /\+1,200 \/ −300/);
});

test('the code slide leads with additions when net-positive', () => {
  const st = funStats();
  Object.assign(st.fun.code, { added: 900, deleted: 100, net: 800 });
  const html = render({ stats: st });
  assert.match(html, />900</);
  assert.match(html, /lines added\./);
  assert.match(html, /\+800/);
});

test('the code slide leaves out the genre with no languages and cards with no PRs', () => {
  const st = funStats();
  Object.assign(st.fun.code, { languages: [], biggest: null, smallest: null });
  const html = render({ stats: st });
  assert.ok(slideIds(html).includes('code'));
  assert.doesNotMatch(html, /Top genre/);
  assert.doesNotMatch(html, /Biggest PR/);
});

test('the verb slide quotes the word', () => {
  const html = render({ stats: funStats() });
  assert.match(html, /“fix”/);
  assert.match(html, /started 212 of my PR titles\./);
  assert.match(html, /“add”/);
});

test('bookends shows both PRs with local dates', () => {
  const html = render({ stats: funStats() });
  assert.match(html, /First PR · Jan 3/);
  assert.match(html, /Last PR · Dec 19/);
  assert.match(html, /Ship it \(acme\/web\)/);
});
