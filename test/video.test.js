import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { findChrome } from '../src/chrome.js';
import { UserError } from '../src/files.js';
import { slideTexts } from '../src/narration.js';
import { loadAssets, renderSite } from '../src/render.js';
import { timeline } from '../src/timeline.js';
import {
  encodeArgs,
  FORMATS,
  startEncoder,
  videoCommand,
} from '../src/video.js';
import { loadVoice, voiceDir } from '../src/voice.js';
import { prsFile } from './fixtures/prs.js';
import { stats } from './fixtures/stats.js';
import { story } from './fixtures/story.js';

const DIR = '/home/octo/year-in-review/2025';

test('FORMATS are the three frame sizes', () => {
  assert.deepEqual(FORMATS, {
    vertical: [1080, 1920],
    square: [1080, 1080],
    wide: [1920, 1080],
  });
});

test('encodeArgs without audio', () => {
  assert.deepEqual(encodeArgs({ audio: null, out: '/o/v.mp4' }), [
    '-f',
    'image2pipe',
    '-framerate',
    '30',
    '-c:v',
    'mjpeg',
    '-i',
    '-',
    '-c:v',
    'libx264',
    '-profile:v',
    'high',
    '-pix_fmt',
    'yuv420p',
    '-crf',
    '20',
    '-movflags',
    '+faststart',
    '-y',
    '/o/v.mp4',
  ]);
});

test('encodeArgs with audio', () => {
  assert.deepEqual(encodeArgs({ audio: '/t/a.wav', out: '/o/v.mp4' }), [
    '-f',
    'image2pipe',
    '-framerate',
    '30',
    '-c:v',
    'mjpeg',
    '-i',
    '-',
    '-i',
    '/t/a.wav',
    '-c:v',
    'libx264',
    '-profile:v',
    'high',
    '-pix_fmt',
    'yuv420p',
    '-crf',
    '20',
    '-c:a',
    'aac',
    '-ar',
    '48000',
    '-b:a',
    '160k',
    '-shortest',
    '-movflags',
    '+faststart',
    '-y',
    '/o/v.mp4',
  ]);
});

function memoryFs(files = {}) {
  const store = { ...files };
  return {
    store,
    readFile: async (path) => {
      if (!(path in store))
        throw Object.assign(new Error(`ENOENT: ${path}`), { code: 'ENOENT' });
      return store[path];
    },
    writeFile: async (path, data) => {
      store[path] = data;
    },
    mkdir: async () => {},
  };
}

const project = (narration) =>
  memoryFs({
    [`${DIR}/stats.json`]: JSON.stringify(stats()),
    [`${DIR}/prs.json`]: JSON.stringify(prsFile()),
    [`${DIR}/story.json`]: JSON.stringify(story()),
    ...(narration && {
      [`${DIR}/narration.json`]: JSON.stringify(narration),
    }),
  });

// A spawn that only answers `ffmpeg -encoders`, or runs `onRun` for
// anything else.
function fakeSpawn({
  encoders = ' V..... libx264\n A..... aac\n',
  onRun,
} = {}) {
  return (cmd, args) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    if (args.includes('-encoders')) {
      setImmediate(() => {
        child.stdout.emit('data', encoders);
        child.emit('exit', 0);
      });
      return child;
    }
    if (!onRun)
      assert.fail(`nothing else should run: ${cmd} ${args.join(' ')}`);
    return onRun(child, cmd, args);
  };
}

async function video(options = {}, deps = {}) {
  const logs = [];
  const exitCode = await videoCommand(
    {
      fs: project(),
      log: (m) => logs.push(m),
      progress: () => {},
      spawn: fakeSpawn(),
      env: { CHROME_PATH: '/c' },
      platform: 'linux',
      homedir: '/home/octo',
      tmpdir: '/tmp',
      exists: () => true,
      which: (cmd) => `/usr/bin/${cmd}`,
      importer: async () => {
        throw new Error('Cannot find module');
      },
      ...deps,
    },
    { dir: DIR, formats: ['square'], silent: false, ...options },
  );
  return { exitCode, logs: logs.join('\n') };
}

const confirmed = {
  style: 'trailer',
  confirmed: true,
  lines: { cover: 'This is the year.' },
};

test('video stops without narration.json unless --silent', async () => {
  const { exitCode, logs } = await video();
  assert.equal(exitCode, 1);
  assert.match(
    logs,
    /Missing \/home\/octo\/year-in-review\/2025\/narration\.json: write the script and get it approved first\./,
  );
});

test('video stops on an unconfirmed script', async () => {
  const { exitCode, logs } = await video(
    {},
    { fs: project({ ...confirmed, confirmed: false }) },
  );
  assert.equal(exitCode, 1);
  assert.match(logs, /narration\.json has problems:/);
  assert.match(logs, /"confirmed": true/);
});

test('video tells you to run voice-setup when the voice is missing', async () => {
  const { exitCode, logs } = await video({}, { fs: project(confirmed) });
  assert.equal(exitCode, 1);
  assert.equal(logs, 'Run `year-in-review voice-setup` first.');
});

test('missing ffmpeg says what to install', async () => {
  const { exitCode, logs } = await video({}, { which: () => null });
  assert.equal(exitCode, 1);
  assert.match(logs, /needs ffmpeg/);
});

test('missing Chrome says what to install', async () => {
  const { exitCode, logs } = await video(
    {},
    { env: {}, which: (cmd) => (cmd === 'ffmpeg' ? '/usr/bin/ffmpeg' : null) },
  );
  assert.equal(exitCode, 1);
  assert.match(logs, /needs Google Chrome or Chromium/);
  assert.match(logs, /CHROME_PATH/);
});

test('ffmpeg without libx264 or aac says what to install', async () => {
  const { exitCode, logs } = await video(
    {},
    { spawn: fakeSpawn({ encoders: ' A..... aac\n' }) },
  );
  assert.equal(exitCode, 1);
  assert.match(logs, /ffmpeg here can't make H\.264 video \(libx264\)/);
});

test('two projects with the same name stop a silent video too', async () => {
  const twins = story();
  twins.projects[1].name = twins.projects[0].name;
  const fs = project();
  fs.store[`${DIR}/story.json`] = JSON.stringify(twins);
  const { exitCode, logs } = await video({ silent: true }, { fs });
  assert.equal(exitCode, 1);
  assert.match(
    logs,
    /Two slides share the id "project:Gifts"\. Rename one project\./,
  );
});

test('--formats rejects unknown names', async () => {
  const { exitCode, logs } = await video({ formats: ['tall'] });
  assert.equal(exitCode, 1);
  assert.equal(logs, 'Unknown format "tall". Use vertical, square or wide.');
});

test('story errors stop the video like they stop build', async () => {
  const bad = story();
  bad.projects[0].confirmed = false;
  const fs = project(confirmed);
  fs.store[`${DIR}/story.json`] = JSON.stringify(bad);
  const { exitCode, logs } = await video({}, { fs });
  assert.equal(exitCode, 1);
  assert.match(logs, /story\.json has problems:/);
});

function fakeFfmpeg({ code }) {
  return fakeSpawn({
    onRun: (child) => {
      child.stdin = new EventEmitter();
      child.stdin.write = () => true;
      child.stdin.end = () => {};
      child.stdin.destroy = () => {};
      child.kill = () => {};
      setImmediate(() => {
        if (code !== 0)
          child.stderr.emit('data', "Unknown encoder 'libx264'\n");
        child.emit('exit', code);
      });
      return child;
    },
  });
}

const fileOps = () => {
  const calls = [];
  return {
    calls,
    rename: async (from, to) => calls.push(['rename', from, to]),
    rm: async (path) => calls.push(['rm', path]),
  };
};

test('a failing ffmpeg rejects plainly and leaves the old video alone', async () => {
  const fs = fileOps();
  const encoder = startEncoder({
    spawn: fakeFfmpeg({ code: 1 }),
    fs,
    audio: null,
    out: '/o/video-square.mp4',
  });
  await new Promise((resolve) => setImmediate(resolve));
  await assert.rejects(encoder.write(Buffer.from('x')), (error) => {
    assert.ok(error instanceof UserError);
    assert.match(error.message, /Unknown encoder 'libx264'/);
    return true;
  });
  await assert.rejects(encoder.finish());
  await encoder.abort();
  assert.deepEqual(fs.calls, [['rm', '/o/video-square.mp4.part.mp4']]);
});

test('a finished encode moves the new video into place', async () => {
  const fs = fileOps();
  const encoder = startEncoder({
    spawn: fakeFfmpeg({ code: 0 }),
    fs,
    audio: null,
    out: '/o/v.mp4',
  });
  await encoder.write(Buffer.from('x'));
  await encoder.finish();
  assert.deepEqual(fs.calls, [['rename', '/o/v.mp4.part.mp4', '/o/v.mp4']]);
});

// Integration: a real render, only where Chrome and ffmpeg are installed.
const which = (cmd) => {
  const found = spawnSync('which', [cmd], { encoding: 'utf8' });
  return found.status === 0 ? found.stdout.trim() : null;
};
const chromePath = findChrome({
  env: process.env,
  platform: process.platform,
  exists: existsSync,
  which,
});
const canRender = Boolean(chromePath && which('ffmpeg') && which('ffprobe'));

function probe(path) {
  const out = spawnSync(
    'ffprobe',
    ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', path],
    { encoding: 'utf8' },
  );
  return JSON.parse(out.stdout);
}

async function renderFixture(options, narration) {
  const dir = await mkdtemp(join(tmpdir(), 'yir-video-test-'));
  await writeFile(join(dir, 'stats.json'), JSON.stringify(stats()));
  await writeFile(join(dir, 'prs.json'), JSON.stringify(prsFile()));
  await writeFile(join(dir, 'story.json'), JSON.stringify(story()));
  if (narration)
    await writeFile(join(dir, 'narration.json'), JSON.stringify(narration));
  const logs = [];
  const exitCode = await videoCommand(
    {
      fs: { readFile, writeFile, mkdir, mkdtemp, rm, stat, rename },
      log: (m) => logs.push(m),
      progress: () => {},
      spawn,
      env: process.env,
      platform: process.platform,
      homedir: homedir(),
      tmpdir: tmpdir(),
      exists: existsSync,
      which,
    },
    { dir, formats: ['square'], ...options },
  );
  return { dir, exitCode, logs: logs.join('\n') };
}

test('a silent square video has the right size, rate and length', {
  skip: !canRender && 'needs Chrome and ffmpeg',
  timeout: 180000,
}, async () => {
  const { dir, exitCode, logs } = await renderFixture({ silent: true });
  try {
    assert.equal(exitCode, 0, logs);
    const info = probe(join(dir, 'video-square.mp4'));
    const [video] = info.streams;
    assert.equal(info.streams.length, 1);
    assert.equal(video.width, 1080);
    assert.equal(video.height, 1080);
    assert.equal(video.r_frame_rate, '30/1');
    const html = renderSite({
      stats: stats(),
      story: story(),
      prsFile: prsFile(),
      assets: loadAssets(),
    });
    const { total } = timeline([...slideTexts(html).keys()], new Map());
    assert.ok(Math.abs(Number(info.format.duration) - total) <= 0.1);
    assert.match(logs, /video-square\.mp4/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

const voiceInstalled = await loadVoice(
  voiceDir({ env: process.env, homedir: homedir() }),
).then(
  () => true,
  () => false,
);

test('a narrated video has an AAC 48 kHz audio track', {
  skip: !(canRender && voiceInstalled) && 'needs Chrome, ffmpeg and the voice',
  timeout: 300000,
}, async () => {
  const { dir, exitCode, logs } = await renderFixture(
    { silent: false },
    confirmed,
  );
  try {
    assert.equal(exitCode, 0, logs);
    const audio = probe(join(dir, 'video-square.mp4')).streams.find(
      (s) => s.codec_type === 'audio',
    );
    assert.equal(audio.codec_name, 'aac');
    assert.equal(audio.sample_rate, '48000');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('abort stops an ffmpeg that is waiting for frames', async () => {
  const fs = fileOps();
  const signals = [];
  const spawn = fakeSpawn({
    onRun: (child) => {
      child.stdin = new EventEmitter();
      child.stdin.write = () => true;
      child.stdin.end = () => {};
      child.stdin.destroy = () => {};
      // Like ffmpeg blocked on a read: only SIGKILL stops it.
      child.kill = (signal = 'SIGTERM') => {
        signals.push(signal);
        if (signal === 'SIGKILL')
          setImmediate(() => child.emit('exit', null, 'SIGKILL'));
      };
      return child;
    },
  });
  const encoder = startEncoder({ spawn, fs, audio: null, out: '/o/v.mp4' });
  await encoder.abort();
  assert.deepEqual(signals, ['SIGKILL']);
  assert.deepEqual(fs.calls, [['rm', '/o/v.mp4.part.mp4']]);
});
