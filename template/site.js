// Site mode: big numbers count up the first time their slide scrolls into
// view. The final numbers are in the HTML, so without this script (or with
// reduced motion) the page shows them as they are.
(() => {
  const COUNT_MS = 1200;
  const easeOut = (p) => 1 - (1 - p) ** 3;
  if (
    document.documentElement.classList.contains('video') ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
    return;

  function countUp(slide) {
    const numbers = [...slide.querySelectorAll('.huge, .stat b')].map((el) => ({
      el,
      final: el.textContent,
    }));
    if (!numbers.length) return;
    let start = null;
    const frame = (time) => {
      start ??= time;
      const p = Math.min(1, (time - start) / COUNT_MS);
      for (const { el, final } of numbers)
        el.textContent = window.yirCountText(final, easeOut(p));
      if (p < 1) window.requestAnimationFrame(frame);
    };
    window.requestAnimationFrame(frame);
  }

  const counted = new Set();
  const observer = new window.IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting || counted.has(target)) continue;
        counted.add(target);
        observer.unobserve(target);
        countUp(target);
      }
    },
    { threshold: 0.4 },
  );
  for (const slide of document.querySelectorAll('section.slide'))
    observer.observe(slide);
})();
