import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const source = readFileSync(
  new URL('../template/video.js', import.meta.url),
  'utf8',
);
const page = () => {
  const window = {};
  vm.runInNewContext(source, { window });
  return window.__yir;
};

test('countText ends on the exact value and starts from zero', () => {
  const { countText } = page();
  assert.equal(countText('$2,468,024', 1), '$2,468,024');
  assert.equal(countText('$2,468,024', 0), '$0');
});

test('countText keeps commas, suffixes and decimal places', () => {
  const { countText } = page();
  assert.equal(countText('5,120', 0.5), '2,560');
  assert.equal(countText('65%', 0.5), '33%');
  assert.equal(countText('3.2s', 0.5), '1.6s');
});

test('countText leaves anything that is not a plain number alone', () => {
  const { countText } = page();
  assert.equal(countText('Q4', 0.5), 'Q4');
  assert.equal(countText('v7', 0.5), 'v7');
  assert.equal(countText('24/7', 0.5), '24/7');
});

test('the page timeline exposes its settle time', () => {
  assert.equal(page().settleMs, 2000);
});

test('animation state comes from ms alone, never from clocks or timers', () => {
  assert.doesNotMatch(
    source,
    /setTimeout|setInterval|requestAnimationFrame|Date\.now|performance\.now/,
  );
});
