import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { connect, openPage } from './cdp.js';
import { findChrome, launchChrome } from './chrome.js';
import { readJson, UserError } from './files.js';
import { checkNarration, slideTexts } from './narration.js';
import { loadAssets, renderSite } from './render.js';
import { validateStory } from './story.js';
import { mixArgs, timeline } from './timeline.js';
import { loadVoice, toWav, VoiceMissing, voiceDir } from './voice.js';

export const FORMATS = {
  vertical: [1080, 1920],
  square: [1080, 1080],
  wide: [1920, 1080],
};
const FPS = 30;

export function encodeArgs({ audio, out }) {
  return [
    ...[
      '-f',
      'image2pipe',
      '-framerate',
      String(FPS),
      '-c:v',
      'mjpeg',
      '-i',
      '-',
    ],
    ...(audio ? ['-i', audio] : []),
    ...[
      '-c:v',
      'libx264',
      '-profile:v',
      'high',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      '20',
    ],
    ...(audio
      ? ['-c:a', 'aac', '-ar', '48000', '-b:a', '160k', '-shortest']
      : []),
    ...['-movflags', '+faststart', '-y', out],
  ];
}

function missingTool({ env, platform, exists, which }) {
  if (typeof WebSocket !== 'function')
    return 'The video needs Node 22.4 or later.';
  if (!which('ffmpeg'))
    return 'The video needs ffmpeg. Install it with `brew install ffmpeg` on macOS, or your package manager on Linux.';
  if (!findChrome({ env, platform, exists, which }))
    return 'The video needs Google Chrome or Chromium. Install one, or set CHROME_PATH to its path.';
  return null;
}

// Run a command and wait for it. Its stderr is kept for the error message.
function run(spawn, cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('exit', (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`${cmd} failed (code ${code}): ${stderr.trim()}`)),
    );
  });
}

const clock = (seconds) => {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

async function loadProject(fs, dir) {
  const fetchHint = 'run `year-in-review fetch` first.';
  const stats = await readJson(fs, join(dir, 'stats.json'), fetchHint);
  const prsFile = await readJson(fs, join(dir, 'prs.json'), fetchHint);
  const story = await readJson(
    fs,
    join(dir, 'story.json'),
    'write it with the projects you confirmed.',
  );
  return { stats, prsFile, story };
}

async function speakLines(deps, voice, settings, tmp) {
  const files = new Map();
  const seconds = new Map();
  let n = 0;
  for (const [id, line] of settings.lines) {
    n += 1;
    deps.progress(`Speaking line ${n} of ${settings.lines.size}…`);
    const { samples, rate } = await voice.speak(line, settings);
    const path = join(tmp, `line-${n}.wav`);
    await deps.fs.writeFile(path, toWav(samples, rate));
    files.set(id, path);
    seconds.set(id, samples.length / rate);
  }
  return { files, seconds };
}

async function evaluate(cdp, sessionId, expression) {
  const { result, exceptionDetails } = await cdp.send(
    'Runtime.evaluate',
    { expression, awaitPromise: true, returnByValue: true },
    sessionId,
  );
  if (exceptionDetails)
    throw new Error(
      exceptionDetails.exception?.description ?? exceptionDetails.text,
    );
  return result.value;
}

// Wait for the page to load its script and fonts. Right after navigating,
// the old page can still answer, or its context can vanish mid-call.
async function waitForPage(cdp, sessionId) {
  for (let tries = 0; tries < 100; tries += 1) {
    try {
      const ready = await evaluate(
        cdp,
        sessionId,
        "document.readyState === 'complete' && typeof window.__yir === 'object' ? document.fonts.ready.then(() => true) : false",
      );
      if (ready) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('The video page did not load in Chrome.');
}

async function record(deps, cdp, { page, name, slides, audio, out }) {
  const [width, height] = FORMATS[name];
  const { sessionId, targetId } = await openPage(cdp, { width, height });
  await cdp.send('Page.navigate', { url: pathToFileURL(page).href }, sessionId);
  await waitForPage(cdp, sessionId);
  await evaluate(cdp, sessionId, `__yir.setFormat(${JSON.stringify(name)})`);
  const settleMs = await evaluate(cdp, sessionId, '__yir.settleMs');

  const ffmpeg = deps.spawn(
    'ffmpeg',
    ['-hide_banner', '-loglevel', 'error', ...encodeArgs({ audio, out })],
    {
      stdio: ['pipe', 'ignore', 'pipe'],
    },
  );
  let stderr = '';
  ffmpeg.stderr.on('data', (chunk) => {
    stderr += chunk;
  });
  const done = new Promise((resolve, reject) => {
    ffmpeg.on('error', reject);
    ffmpeg.on('exit', (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`ffmpeg failed (code ${code}): ${stderr.trim()}`)),
    );
  });
  const write = (frame) =>
    ffmpeg.stdin.write(frame)
      ? Promise.resolve()
      : new Promise((resolve) => ffmpeg.stdin.once('drain', resolve));

  const tooBig = [];
  for (const [k, slide] of slides.entries()) {
    deps.progress(`Recording ${name}: slide ${k + 1} of ${slides.length}`);
    const prev = k > 0 ? slides[k - 1].id : null;
    const frames = Math.round(slide.duration * FPS);
    let last = null;
    for (let f = 0; f < frames; f += 1) {
      const ms = (f * 1000) / FPS;
      // After the slide settles nothing moves, so the last frame is reused.
      if (!last || ms <= settleMs) {
        await evaluate(
          cdp,
          sessionId,
          `__yir.seek(${JSON.stringify(slide.id)}, ${ms}, ${JSON.stringify(prev)})`,
        );
        if (f === 0 && !(await evaluate(cdp, sessionId, '__yir.fits()')))
          tooBig.push(slide.id);
        const { data } = await cdp.send(
          'Page.captureScreenshot',
          { format: 'jpeg', quality: 92 },
          sessionId,
        );
        last = Buffer.from(data, 'base64');
      }
      await write(last);
    }
  }
  ffmpeg.stdin.end();
  await done;
  await cdp.send('Target.closeTarget', { targetId });
  return tooBig;
}

export async function videoCommand(
  deps,
  { dir, formats, style, voice, silent },
) {
  const { fs, log } = deps;
  const names = formats?.length ? formats : Object.keys(FORMATS);
  const unknown = names.find((name) => !FORMATS[name]);
  if (unknown) {
    log(`Unknown format "${unknown}". Use vertical, square or wide.`);
    return 1;
  }
  const missing = missingTool(deps);
  if (missing) {
    log(missing);
    return 1;
  }

  let project;
  let narration = null;
  try {
    project = await loadProject(fs, dir);
    if (!silent)
      narration = await readJson(
        fs,
        join(dir, 'narration.json'),
        'write the script and get it approved first.',
      );
  } catch (error) {
    if (!(error instanceof UserError)) throw error;
    log(error.message);
    return 1;
  }
  const { errors: storyErrors } = validateStory(project.story, project.prsFile);
  if (storyErrors.length) {
    log(
      ['story.json has problems:', ...storyErrors.map((e) => `- ${e}`)].join(
        '\n',
      ),
    );
    return 1;
  }

  const html = renderSite({ ...project, assets: loadAssets(), mode: 'video' });
  const texts = slideTexts(html);
  let settings = null;
  if (!silent) {
    settings = checkNarration(narration, texts, { style, voice });
    if (settings.errors.length) {
      log(
        [
          'narration.json has problems:',
          ...settings.errors.map((e) => `- ${e}`),
        ].join('\n'),
      );
      return 1;
    }
    for (const warning of settings.warnings) log(`Check: ${warning}`);
  }

  let speaker = null;
  if (!silent) {
    try {
      speaker = await loadVoice(voiceDir(deps), { importer: deps.importer });
    } catch (error) {
      if (!(error instanceof VoiceMissing)) throw error;
      log(error.message);
      return 1;
    }
  }

  const tmp = await fs.mkdtemp(join(deps.tmpdir, 'year-in-review-video-'));
  let chrome = null;
  let cdp = null;
  try {
    const { files, seconds } = speaker
      ? await speakLines(deps, speaker, settings, tmp)
      : { files: new Map(), seconds: new Map() };
    const { slides, total } = timeline([...texts.keys()], seconds);
    let audio = null;
    if (speaker) {
      audio = join(tmp, 'audio.wav');
      await run(deps.spawn, 'ffmpeg', mixArgs(slides, files, total, audio));
    }
    const page = join(tmp, 'video.html');
    await fs.writeFile(page, html);

    chrome = await launchChrome(findChrome(deps), { spawn: deps.spawn });
    cdp = await connect(chrome.wsUrl);
    const lines = [];
    for (const name of names) {
      const out = join(dir, `video-${name}.mp4`);
      const tooBig = await record(deps, cdp, {
        page,
        name,
        slides,
        audio,
        out,
      });
      const { size } = await fs.stat(out);
      lines.push(
        `Wrote ${out} (${clock(total)}, ${(size / 1e6).toFixed(1)} MB)`,
      );
      for (const id of tooBig)
        lines.push(
          `Check: ${name}: slide "${id}" doesn't fit at a readable size. Shorten its text or cut a highlight.`,
        );
    }
    log(lines.join('\n'));
    return 0;
  } finally {
    cdp?.close();
    await chrome?.close();
    await fs.rm(tmp, { recursive: true, force: true });
  }
}
