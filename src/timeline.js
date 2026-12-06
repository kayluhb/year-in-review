const FPS = 30;
const LEAD_IN = 0.5;
const TAIL = 0.5;
const MIN = 3;

// Whole frames, rounded up so a line is never cut short. The tiny nudge
// keeps float noise (3.3 * 30 = 98.99…) from adding a frame.
const frames = (seconds) => Math.ceil(seconds * FPS - 1e-6);
const seconds = (count) => count / FPS;

export function timeline(ids, lineSeconds) {
  let at = 0;
  const slides = ids.map((id) => {
    const line = lineSeconds.get(id);
    const duration = frames(
      line === undefined ? MIN : Math.max(MIN, LEAD_IN + line + TAIL),
    );
    const slide = {
      id,
      start: seconds(at),
      duration: seconds(duration),
      lineAt: line === undefined ? null : seconds(at + frames(LEAD_IN)),
    };
    at += duration;
    return slide;
  });
  return { slides, total: seconds(at) };
}

export function mixArgs(slides, files, total, out) {
  const head = ['-hide_banner', '-loglevel', 'error'];
  const tail = ['-ar', '48000', '-y', out];
  const voiced = slides.filter(
    ({ id, lineAt }) => lineAt !== null && files.has(id),
  );
  if (!voiced.length)
    return [
      ...head,
      '-f',
      'lavfi',
      '-i',
      'anullsrc=r=48000:cl=mono',
      '-t',
      String(total),
      ...tail,
    ];
  const inputs = voiced.flatMap(({ id }) => ['-i', files.get(id)]);
  const delays = voiced.map(({ lineAt }, i) => {
    const ms = Math.round(lineAt * 1000);
    return `[${i}]adelay=${ms}|${ms}[a${i}]`;
  });
  const labels = voiced.map((_, i) => `[a${i}]`).join('');
  const filter = `${delays.join(';')};${labels}amix=inputs=${voiced.length}:normalize=0,apad=whole_dur=${total}[out]`;
  return [
    ...head,
    ...inputs,
    '-filter_complex',
    filter,
    '-map',
    '[out]',
    ...tail,
  ];
}
