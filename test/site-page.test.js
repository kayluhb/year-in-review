import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const read = (name) =>
  readFileSync(new URL(`../template/${name}`, import.meta.url), 'utf8');

// Runs count.js and site.js against a fake page with two slides.
function sitePage({ video = false, reducedMotion = false } = {}) {
  const observed = [];
  const frames = [];
  let onIntersect = null;
  const number = { textContent: '5,120' };
  const slides = [
    { querySelectorAll: () => [number] },
    { querySelectorAll: () => [] },
  ];
  const window = {
    matchMedia: (query) => ({
      matches: reducedMotion && query.includes('reduce'),
    }),
    requestAnimationFrame: (cb) => frames.push(cb),
    IntersectionObserver: class {
      constructor(callback) {
        onIntersect = callback;
      }
      observe(el) {
        observed.push(el);
      }
      unobserve() {}
    },
  };
  const document = {
    documentElement: { classList: { contains: (c) => video && c === 'video' } },
    querySelectorAll: () => slides,
  };
  const context = vm.createContext({ window, document });
  vm.runInContext(read('count.js'), context);
  vm.runInContext(read('site.js'), context);
  const show = (slide) =>
    onIntersect([{ isIntersecting: true, target: slide }]);
  // Runs queued animation frames at the given times (ms).
  const runFrames = (...times) => {
    for (const time of times) for (const cb of frames.splice(0)) cb(time);
  };
  return { observed, slides, number, show, runFrames, frames };
}

test('site script does nothing in video mode or with reduced motion', () => {
  assert.equal(sitePage({ video: true }).observed.length, 0);
  assert.equal(sitePage({ reducedMotion: true }).observed.length, 0);
  assert.equal(sitePage().observed.length, 2);
});

test('count-up starts at zero and ends on the exact text', () => {
  const page = sitePage();
  page.show(page.slides[0]);
  page.runFrames(0);
  assert.equal(page.number.textContent, '0');
  page.runFrames(600);
  assert.notEqual(page.number.textContent, '5,120');
  page.runFrames(1300);
  assert.equal(page.number.textContent, '5,120');
  assert.equal(page.frames.length, 0);
});

test('a slide counts up only once', () => {
  const page = sitePage();
  page.show(page.slides[0]);
  page.runFrames(0, 1300);
  page.show(page.slides[0]);
  assert.equal(page.frames.length, 0);
});
