import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadAssets, renderSite } from '../src/render.js';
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
    'The year in numbers',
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
  assert.deepEqual(labels(html), [
    'Cover',
    'Pull requests merged',
    'The year in numbers',
  ]);
  assert.match(html, /<div class="huge">0<\/div>/);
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
  assert.match(gifts, /<div class="huge">590<\/div>/);
  assert.match(store, /<div class="huge">1<\/div>/);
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
