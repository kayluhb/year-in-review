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

test('a story that is not an object is an error, not a crash', () => {
  assert.deepEqual(validateStory(null, prsFile()).errors, [
    'story.json must be a JSON object',
  ]);
});

test('a project without a prs list is an error, not a crash', () => {
  assert.deepEqual(
    errorsFor((s) => {
      delete s.projects[1].prs;
    }),
    ['Project "Storefront": needs a prs list'],
  );
});

test('impact or highlights that are not lists are errors, not crashes', () => {
  assert.deepEqual(
    errorsFor((s) => {
      s.projects[0].impact = { value: '1' };
      s.projects[0].highlights = 'nope';
    }),
    [
      'Project "Gifts": impact must be a list',
      'Project "Gifts": highlights must be a list',
    ],
  );
});

test('a project that is not an object is an error, not a crash', () => {
  assert.deepEqual(
    errorsFor((s) => {
      s.projects.push('oops');
    }),
    ['Project 3 must be an object'],
  );
});

test('digits inside names are not number claims', () => {
  const s = story();
  s.projects[0].summary = 'Moved to React Router v7 and Cloudflare D1.';
  s.projects[0].highlights[0].text = 'H1 headings and OAuth2 sign-in.';
  assert.deepEqual(validateStory(s, prsFile()).warnings, []);
});

test('numbers in the closing line are warnings', () => {
  const s = story();
  s.closing = 'Next year: 3 new launches.';
  assert.deepEqual(validateStory(s, prsFile()).warnings, [
    { where: 'closing', text: '3' },
  ]);
});

test('a closing line that is not a string is an error, not a crash', () => {
  const s = story();
  s.closing = 42;
  assert.deepEqual(validateStory(s, prsFile()).errors, [
    'closing must be a string',
  ]);
});

const CAN_HIDE =
  'Slides you can hide: volume, per-month, rhythm, streak, speed, code, verb, new-systems, how-i-work, bookends';

test('hide must be a list', () => {
  assert.deepEqual(
    errorsFor((s) => {
      s.hide = 'rhythm';
    }),
    ['hide must be a list of slide ids'],
  );
});

test('hide rejects unknown, cover, sign-off and project ids', () => {
  for (const id of ['nope', 'cover', 'sign-off', 'project:Gifts']) {
    assert.deepEqual(
      errorsFor((s) => {
        s.hide = [id];
      }),
      [`hide: "${id}" can't be hidden. ${CAN_HIDE}`],
    );
  }
});

test('a valid hide list has no errors', () => {
  assert.deepEqual(
    errorsFor((s) => {
      s.hide = ['rhythm', 'bookends'];
    }),
    [],
  );
});
