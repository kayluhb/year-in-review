import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectStats, validateStory } from '../src/story.js';
import { prsFile } from './fixtures/prs.js';
import { story } from './fixtures/story.js';

const errorsFor = (mutate) => {
  const s = story();
  mutate(s);
  return validateStory(s, prsFile()).errors;
};

test('a valid story has no errors', () => {
  assert.deepEqual(validateStory(story(), prsFile()).errors, []);
});

test('an unknown PR id is an error', () => {
  assert.deepEqual(
    errorsFor((s) => s.projects[0].prs.push('acme/gifts#9')),
    ['Project "Gifts": PR acme/gifts#9 is not in prs.json'],
  );
});

test('a PR in two projects is an error', () => {
  assert.deepEqual(
    errorsFor((s) => s.projects[1].prs.push('acme/gifts#1')),
    ['Project "Storefront": PR acme/gifts#1 is also in "Gifts"'],
  );
});

test('a project with only closed or open PRs is an error', () => {
  assert.deepEqual(
    errorsFor((s) => {
      s.projects[1].prs = ['acme/web#11', 'acme/web#12'];
    }),
    ['Project "Storefront": has no merged PRs'],
  );
});

test('a project without confirmed: true is an error', () => {
  assert.deepEqual(
    errorsFor((s) => {
      s.projects[1].confirmed = undefined;
    }),
    ['Project "Storefront": not confirmed by the person (confirmed: true)'],
  );
});

test('an impact without source "person" or label is an error', () => {
  assert.deepEqual(
    errorsFor((s) => {
      s.projects[0].impact = [
        { value: '5', label: 'x', source: 'docs' },
        { value: '6', source: 'person' },
      ];
    }),
    [
      'Project "Gifts": impact 5 needs source "person"',
      'Project "Gifts": impact 6 needs a label',
    ],
  );
});

test('a missing name or a non-array projects is an error', () => {
  assert.deepEqual(validateStory({ projects: {} }, prsFile()).errors, [
    'story.json needs a name',
    'story.json needs a projects list',
  ]);
});

test('numbers in summary and highlight text are warnings', () => {
  const s = story();
  s.projects[0].summary = 'Cut load time 40% for teams.';
  s.projects[0].highlights[0].text = 'Took 3.2s to 1.1s.';
  assert.deepEqual(validateStory(s, prsFile()).warnings, [
    { where: 'Gifts summary', text: '40%' },
    { where: 'Gifts: Kiosk mode', text: '3.2s' },
    { where: 'Gifts: Kiosk mode', text: '1.1s' },
  ]);
});

test('projectStats counts merged only', () => {
  assert.deepEqual(projectStats(story().projects[0], prsFile()), {
    merged: 2,
    firstAt: '2025-03-02T10:00:00Z',
    lastAt: '2025-04-10T10:00:00Z',
  });
});
