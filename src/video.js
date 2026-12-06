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

// Run a command and collect what it prints.
function capture(spawn, cmd, args) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'ignore'] });
    let stdout = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.on('error', () => resolve(''));
    child.on('exit', () => resolve(stdout));
  });
}

async function missingTool({ env, platform, exists, which, spawn }) {
  if (typeof WebSocket !== 'function')
    return 'The video needs Node 22.4 or later.';
  if (!which('ffmpeg'))
    return 'The video needs ffmpeg. Install it with `brew install ffmpeg` on macOS, or your package manager on Linux.';
  const encoders = await capture(spawn, 'ffmpeg', [
    '-hide_banner',
    '-encoders',
  ]);
  if (!/\blibx264\b/.test(encoders) || !/\baac\b/.test(encoders))
    return "The ffmpeg here can't make H.264 video (libx264) with AAC audio. Install a full ffmpeg: `brew install ffmpeg` on macOS; on Fedora, ffmpeg from RPM Fusion.";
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
        : reject(
            new UserError(`${cmd} failed (code ${code}): ${stderr.trim()}`),
          ),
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

// ffmpeg writes to a .part file that replaces the video only once it's
// complete, so a failed run never clobbers a good earlier video.
export function startEncoder({ spawn, fs, audio, out }) {
  const part = `${out}.part.mp4`;
  const child = spawn(
    'ffmpeg',
    ['-hide_banner', '-loglevel', 'error', ...encodeArgs({ audio, out: part })],
    { stdio: ['pipe', 'ignore', 'pipe'] },
  );
  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });
  let exited = false;
  const done = new Promise((resolve, reject) => {
    child.on('error', (error) =>
      reject(new UserError(`Could not run ffmpeg: ${error.message}`)),
    );
    child.on('exit', (code) => {
      exited = true;
      if (code === 0) resolve();
      else
        reject(
          new UserError(
            `ffmpeg stopped (code ${code}): ${stderr.trim().split('\n').slice(-3).join('\n')}`,
          ),
        );
    });
  });
  // Handled here so an early exit is never an unhandled rejection; write()
  // and finish() report it.
  let failure = null;
  done.catch((error) => {
    failure = error;
  });
  // A write after ffmpeg exits fails with EPIPE; `done` carries the reason.
  child.stdin.on('error', () => {});
  return {
    async write(frame) {
      if (failure) throw failure;
      if (child.stdin.write(frame)) return;
      await Promise.race([
        new Promise((resolve) => child.stdin.once('drain', resolve)),
        done,
      ]);
    },
    async finish() {
      child.stdin.end();
      await done;
      await fs.rename(part, out);
    },
    async abort() {
      // ffmpeg blocked on a read of its stdin ignores SIGTERM, and the
      // partial file is thrown away anyway.
      child.stdin.destroy();
      if (!exited) child.kill('SIGKILL');
      await done.catch(() => {});
      await fs.rm(part, { force: true });
    },
  };
}

async function record(deps, cdp, { page, name, slides, audio, out }) {
  const [width, height] = FORMATS[name];
  const { sessionId, targetId } = await openPage(cdp, { width, height });
  await cdp.send('Page.navigate', { url: pathToFileURL(page).href }, sessionId);
  await waitForPage(cdp, sessionId);
  await evaluate(cdp, sessionId, `__yir.setFormat(${JSON.stringify(name)})`);
  const settleMs = await evaluate(cdp, sessionId, '__yir.settleMs');

  const encoder = startEncoder({ spawn: deps.spawn, fs: deps.fs, audio, out });
  const tooBig = [];
  try {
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
        await encoder.write(last);
      }
    }
    await encoder.finish();
  } catch (error) {
    await encoder.abort();
    throw error;
  }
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
  const missing = await missingTool(deps);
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
  if (texts.duplicates.length) {
    log(
      texts.duplicates
        .map((id) => `Two slides share the id "${id}". Rename one project.`)
        .join('\n'),
    );
    return 1;
  }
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
      speaker = await loadVoice(voiceDir(deps), {
        importer: deps.importer,
        isReady: (dir) => deps.exists(join(dir, 'ready')),
      });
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
