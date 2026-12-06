import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mixArgs, timeline } from '../src/timeline.js';

test('a slide lasts lead-in + line + tail, at least 3 s', () => {
  const { slides } = timeline(
    ['a', 'b'],
    new Map([
      ['a', 2.0],
      ['b', 1.0],
    ]),
  );
  assert.equal(slides[0].duration, 3.3);
  assert.equal(slides[0].lineAt, 0.5);
  assert.equal(slides[1].duration, 3);
  assert.equal(slides[1].lineAt, 3.8);
});

test('slides without a line hold for 3 s and start where the last ended', () => {
  const { slides, total } = timeline(['a', 'b', 'c'], new Map([['b', 4.0]]));
  assert.deepEqual(
    slides.map(({ start, duration, lineAt }) => [start, duration, lineAt]),
    [
      [0, 3, null],
      [3, 5.3, 3.5],
      [8.3, 3, null],
    ],
  );
  assert.equal(total, 11.3);
});

test('times are whole frames', () => {
  const { slides, total } = timeline(
    ['a', 'b', 'c'],
    new Map([
      ['a', 2.7172],
      ['b', 1.4093],
      ['c', 3.1337],
    ]),
  );
  for (const { start, duration } of slides) {
    assert.equal(Math.abs(start * 30 - Math.round(start * 30)) < 1e-9, true);
    assert.equal(
      Math.abs(duration * 30 - Math.round(duration * 30)) < 1e-9,
      true,
    );
  }
  assert.equal(Math.abs(total * 30 - Math.round(total * 30)) < 1e-9, true);
});

test('mixArgs delays each line in ms and never normalizes', () => {
  const { slides, total } = timeline(
    ['a', 'b'],
    new Map([
      ['a', 2.5],
      ['b', 1],
    ]),
  );
  const args = mixArgs(
    slides,
    new Map([
      ['a', '/t/a.wav'],
      ['b', '/t/b.wav'],
    ]),
    total,
    '/t/audio.wav',
  );
  const filter = args[args.indexOf('-filter_complex') + 1];
  assert.match(filter, /adelay=500\|500/);
  assert.match(filter, /adelay=4300\|4300/);
  assert.match(filter, /amix=inputs=2:normalize=0/);
  assert.match(filter, new RegExp(`apad=whole_dur=${total}`));
  assert.deepEqual(args.slice(-4), ['-ar', '48000', '-y', '/t/audio.wav']);
  assert.ok(args.includes('/t/a.wav') && args.includes('/t/b.wav'));
});

test('mixArgs with no lines makes silence of the right length', () => {
  const { slides, total } = timeline(['a'], new Map());
  const args = mixArgs(slides, new Map(), total, '/t/audio.wav');
  assert.ok(args.some((a) => a.startsWith('anullsrc')));
  assert.equal(args[args.indexOf('-t') + 1], String(total));
  assert.equal(args.at(-1), '/t/audio.wav');
});
