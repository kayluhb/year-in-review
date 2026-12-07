// Site mode: big numbers count up the first time they scroll into view.
// The final numbers are in the HTML, so without this script (or with
// reduced motion) the page shows them as they are.
(() => {
  const COUNT_MS = 1200;
  const easeOut = (p) => 1 - (1 - p) ** 3;
  if (
    document.documentElement.classList.contains('video') ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
    return;

  function countUp(el) {
    const final = el.textContent;
    let start = null;
    const frame = (time) => {
      start ??= time;
      const p = Math.min(1, (time - start) / COUNT_MS);
      el.textContent = window.yirCountText(final, easeOut(p));
      if (p < 1) window.requestAnimationFrame(frame);
    };
    window.requestAnimationFrame(frame);
  }

  // Each number starts counting the moment any of it comes into view, so
  // it's never seen sitting at its final value first.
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
    { threshold: 0 },
  );
  for (const el of document.querySelectorAll('.slide .huge, .slide .stat b'))
    observer.observe(el);
})();
