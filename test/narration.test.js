import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkNarration, slideTexts } from '../src/narration.js';
import { loadAssets, renderSite } from '../src/render.js';
import { prsFile } from './fixtures/prs.js';
import { stats } from './fixtures/stats.js';
import { story } from './fixtures/story.js';

const assets = loadAssets();
const textsFor = (s = story()) =>
  slideTexts(
    renderSite({ stats: stats(), story: s, prsFile: prsFile(), assets }),
  );
const narration = (lines, extra = {}) => ({
  style: 'trailer',
  confirmed: true,
  lines,
  ...extra,
});

test('a valid narration has no errors', () => {
  const result = checkNarration(
    narration({
      cover: 'Octo… wrapped 2025.',
      'project:Gifts': '590 people picked a gift.',
    }),
    textsFor(),
  );
  assert.deepEqual(result.errors, []);
  assert.equal(result.voice, 'am_michael');
  assert.equal(result.speed, 1.2);
  assert.equal(result.pause, 200);
  assert.equal(result.lines.get('project:Gifts'), '590 people picked a gift.');
});

test('confirmed is required', () => {
  const { errors } = checkNarration(
    { style: 'plain', lines: { cover: 'Hello.' } },
    textsFor(),
  );
  assert.deepEqual(errors, [
    'narration.json needs "confirmed": true after the person approves the script',
  ]);
});

test('unknown style, bad voice and unknown slide are errors', () => {
  const { errors } = checkNarration(
    narration({ nope: 'Hi.' }, { style: 'shatner', voice: 'Ralph' }),
    textsFor(),
  );
  assert.deepEqual(errors, [
    'Unknown style "shatner". Use trailer or plain.',
    'Unknown voice "Ralph". Use a Kokoro voice like am_michael or af_heart.',
    'No slide "nope". Slides: cover, volume, per-month, new-systems, project:Gifts, project:Storefront, how-i-work, sign-off',
  ]);
});

test('a number not on its slide is an error', () => {
  const { errors } = checkNarration(
    narration({ 'project:Gifts': '600 people picked a gift.' }),
    textsFor(),
  );
  assert.deepEqual(errors, ['project:Gifts: 600 is not on that slide']);
});

test('numbers match across formats', () => {
  const texts = new Map([
    [
      'volume',
      'I merged 5,120 pull requests. 64% with an agent. $412,500 in revenue.',
    ],
  ]);
  assert.deepEqual(
    checkNarration(narration({ volume: '5120 merged… 64 percent.' }), texts)
      .errors,
    [],
  );
  assert.deepEqual(
    checkNarration(narration({ volume: '$412K in revenue.' }), texts).errors,
    ['volume: 412K is not on that slide'],
  );
});

test('two slides with the same id are an error', () => {
  const s = story();
  s.projects[1].name = 'Gifts';
  const { errors } = checkNarration(narration({ cover: 'Hi.' }), textsFor(s));
  assert.deepEqual(errors, [
    'Two slides share the id "project:Gifts". Rename one project.',
  ]);
});

test('long lines and spelled-out numbers are warnings', () => {
  const long = Array.from({ length: 40 }, () => 'word').join(' ');
  const { errors, warnings } = checkNarration(
    narration({ cover: long, 'new-systems': 'Behold, three new systems.' }),
    textsFor(),
  );
  assert.deepEqual(errors, []);
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /^cover: .*long/);
  assert.match(warnings[1], /^new-systems: .*"three"/);
});

test('overrides beat the file', () => {
  const result = checkNarration(
    narration({ cover: 'Hi.' }, { voice: 'am_onyx' }),
    textsFor(),
    { voice: 'bm_daniel', style: 'plain' },
  );
  assert.equal(result.voice, 'bm_daniel');
  assert.equal(result.style, 'plain');
  assert.equal(result.speed, 1);
  assert.equal(result.pause, 0);
});

test('slideTexts decodes entities and drops tags', () => {
  const s = story();
  s.projects[0].name = 'Tom & Jerry';
  const texts = textsFor(s);
  assert.ok(texts.has('project:Tom & Jerry'));
  assert.doesNotMatch(texts.get('project:Tom & Jerry'), /<|&amp;/);
  assert.match(texts.get('project:Tom & Jerry'), /590/);
});

test('"one" as a word is not flagged', () => {
  const { warnings } = checkNarration(
    narration({ cover: 'In a year of pull requests… one engineer.' }),
    textsFor(),
  );
  assert.deepEqual(warnings, []);
});

test('a line for a hidden slide is an unknown id', () => {
  const s = story();
  s.hide = ['volume'];
  const { errors } = checkNarration(
    narration({ volume: 'Lots of PRs.' }),
    textsFor(s),
  );
  assert.match(errors[0], /^No slide "volume"/);
});
