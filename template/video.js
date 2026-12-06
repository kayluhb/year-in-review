// Video mode: the recorder calls window.__yir.seek(slideId, ms) for every
// frame. Each slide's look is computed from ms alone (no clocks, no
// timers), so the same frame always renders the same way.
(() => {
  const SETTLE_MS = 2000;
  const FADE_MS = 400;
  const COUNT_MS = 1200;
  // Body text never drops below 26 device pixels.
  const MIN_TEXT_PX = 26;
  const BODY_TEXT = '.lede, .soft, .card p, .stat span, .sys span';

  const NUMBER =
    /^([$€£]?)(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(%|×|x|s|ms|k|K|m|M|\+)?$/;

  function countText(final, p) {
    const match = NUMBER.exec(final);
    if (!match || p >= 1) return final;
    const [, prefix, whole, fraction = '', suffix = ''] = match;
    const places = fraction ? fraction.length - 1 : 0;
    const target = Number(whole.replace(/,/g, '') + fraction);
    const value = (target * Math.max(0, p)).toFixed(places);
    const [int, dec] = value.split('.');
    const grouped = whole.includes(',')
      ? Number(int).toLocaleString('en-US')
      : int;
    return `${prefix}${grouped}${dec ? `.${dec}` : ''}${suffix}`;
  }

  const clamp01 = (n) => Math.min(1, Math.max(0, n));
  const progress = (ms, start, length) => clamp01((ms - start) / length);
  const easeOut = (p) => 1 - (1 - p) ** 3;

  const all = (root, selector) => [...root.querySelectorAll(selector)];
  const slideById = (id) =>
    all(document, 'section[data-slide]').find((s) => s.dataset.slide === id);

  function prepare(slide) {
    if (slide.dataset.prepared) return;
    slide.dataset.prepared = '1';
    for (const el of all(slide, '.huge, .stat b'))
      el.dataset.final = el.textContent;
  }

  // Draw a slide as it looks `ms` after it appears.
  function pose(slide, ms) {
    const count = easeOut(progress(ms, 0, COUNT_MS));
    for (const el of all(slide, '.huge, .stat b'))
      el.textContent = countText(el.dataset.final, count);

    for (const el of all(slide, 'h1, h2')) {
      const p = easeOut(progress(ms, 0, 500));
      el.style.opacity = String(p);
      el.style.transform = `translateY(${(1 - p) * 24}px)`;
    }

    all(slide, '.bar').forEach((bar, i) => {
      const p = easeOut(progress(ms, 200 + i * 60, 600));
      bar.style.transformOrigin = 'bottom';
      bar.style.transform = `scaleY(${p})`;
      const label = bar.querySelector('em');
      if (label) label.style.opacity = p >= 1 ? '1' : '0';
    });

    all(slide, '.stat, .card, .sys').forEach((el, i) => {
      const p = easeOut(progress(ms, 300 + Math.min(i * 90, 1000), 500));
      el.style.opacity = String(p);
      el.style.transform = `translateY(${(1 - p) * 16}px)`;
    });
  }

  const visible = (el) => getComputedStyle(el).display !== 'none';

  // Fit the slide to the frame: shrink it, but never so far that body text
  // drops below the floor. Past that, drop the last card and try again.
  function layout(slide) {
    const inner = slide.querySelector('.inner');
    const floor = MIN_TEXT_PX / (window.devicePixelRatio || 1);
    const style = getComputedStyle(slide);
    const room =
      slide.clientHeight -
      parseFloat(style.paddingTop) -
      parseFloat(style.paddingBottom);
    const smallest = () =>
      Math.min(
        ...all(slide, BODY_TEXT)
          .filter(visible)
          .map((el) => parseFloat(getComputedStyle(el).fontSize)),
      );
    for (const card of all(slide, '.card')) card.style.display = '';
    inner.style.transform = '';
    for (;;) {
      const scale = Math.min(1, room / inner.scrollHeight);
      const fits = scale * smallest() >= floor;
      const cards = all(slide, '.card').filter(visible);
      if (fits || !cards.length) {
        inner.style.transformOrigin = 'center';
        inner.style.transform = scale < 1 ? `scale(${scale})` : '';
        slide.dataset.fits = fits ? '1' : '';
        return;
      }
      cards.at(-1).style.display = 'none';
    }
  }

  let format = null;
  let current = null;
  const laidOut = new Set();

  function show(slide, opacity, onTop) {
    slide.classList.add('on');
    slide.style.opacity = String(opacity);
    slide.style.zIndex = onTop ? '2' : '1';
  }

  window.__yir = {
    settleMs: SETTLE_MS,
    countText,
    setFormat(name) {
      const root = document.documentElement;
      root.classList.remove('vertical', 'square', 'wide');
      root.classList.add(name);
      format = name;
      laidOut.clear();
    },
    seek(id, ms, prevId = null) {
      const slide = slideById(id);
      if (!slide) throw new Error(`No slide "${id}"`);
      for (const s of all(document, 'section.on')) s.classList.remove('on');
      prepare(slide);
      show(slide, 1, false);
      if (!laidOut.has(id)) {
        layout(slide);
        laidOut.add(id);
      }
      pose(slide, ms);
      current = slide;
      const prev = prevId && ms < FADE_MS ? slideById(prevId) : null;
      if (prev) {
        prepare(prev);
        show(prev, 1 - ms / FADE_MS, true);
        pose(prev, Number.POSITIVE_INFINITY);
      }
      return format;
    },
    fits() {
      return Boolean(current?.dataset.fits);
    },
  };
})();
