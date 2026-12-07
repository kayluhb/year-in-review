import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const read = (name) =>
  readFileSync(new URL(`../template/${name}`, import.meta.url), 'utf8');

// Runs count.js and site.js against a fake page with two numbers.
function sitePage({ video = false, reducedMotion = false } = {}) {
  const observed = [];
  const frames = [];
  let onIntersect = null;
  let options = null;
  const numbers = [{ textContent: '5,120' }, { textContent: '42' }];
  const window = {
    matchMedia: (query) => ({
      matches: reducedMotion && query.includes('reduce'),
    }),
    requestAnimationFrame: (cb) => frames.push(cb),
    IntersectionObserver: class {
      constructor(callback, opts) {
        onIntersect = callback;
        options = opts;
      }
      observe(el) {
        observed.push(el);
      }
      unobserve() {}
    },
  };
  const document = {
    documentElement: { classList: { contains: (c) => video && c === 'video' } },
    querySelectorAll: (selector) =>
      selector === '.slide .huge, .slide .stat b' ? numbers : [],
  };
  const context = vm.createContext({ window, document });
  vm.runInContext(read('count.js'), context);
  vm.runInContext(read('site.js'), context);
  const show = (el) => onIntersect([{ isIntersecting: true, target: el }]);
  // Runs queued animation frames at the given times (ms).
  const runFrames = (...times) => {
    for (const time of times) for (const cb of frames.splice(0)) cb(time);
  };
  return { observed, numbers, show, runFrames, frames, options: () => options };
}

test('site script does nothing in video mode or with reduced motion', () => {
  assert.equal(sitePage({ video: true }).observed.length, 0);
  assert.equal(sitePage({ reducedMotion: true }).observed.length, 0);
});

test('site script watches each number, starting as soon as it shows', () => {
  const page = sitePage();
  assert.deepEqual(page.observed, page.numbers);
  assert.equal(page.options().threshold, 0);
});

test('count-up starts at zero and ends on the exact text', () => {
  const page = sitePage();
  const [number, other] = page.numbers;
  page.show(number);
  page.runFrames(0);
  assert.equal(number.textContent, '0');
  assert.equal(other.textContent, '42');
  page.runFrames(600);
  assert.notEqual(number.textContent, '5,120');
  page.runFrames(1300);
  assert.equal(number.textContent, '5,120');
  assert.equal(page.frames.length, 0);
});

test('a number counts up only once', () => {
  const page = sitePage();
  page.show(page.numbers[0]);
  page.runFrames(0, 1300);
  page.show(page.numbers[0]);
  assert.equal(page.frames.length, 0);
});
