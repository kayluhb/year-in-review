import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  KOKORO,
  loadVoice,
  splitPauses,
  toWav,
  VoiceMissing,
  voiceDir,
  voiceSetup,
} from '../src/voice.js';

test('splitPauses splits at ellipses only when there is a pause', () => {
  assert.deepEqual(splitPauses('In a world… one engineer…', 350), [
    'In a world',
    'one engineer',
  ]);
  assert.deepEqual(splitPauses('Wait... what', 350), ['Wait', 'what']);
  assert.deepEqual(splitPauses('In a world… one engineer…', 0), [
    'In a world… one engineer…',
  ]);
});

test('toWav writes 16-bit mono PCM', () => {
  const wav = toWav(new Float32Array([0, 1, -1]), 24000);
  assert.equal(wav.length, 50);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
  assert.equal(wav.readUInt32LE(24), 24000);
  assert.equal(wav.readInt16LE(46), 32767);
  assert.equal(wav.readInt16LE(48), -32767);
});

test('voiceDir lives in the cache folder', () => {
  assert.equal(
    voiceDir({ env: {}, homedir: '/home/octo' }),
    '/home/octo/.cache/year-in-review/voice',
  );
  assert.equal(
    voiceDir({ env: { XDG_CACHE_HOME: '/c' }, homedir: '/home/octo' }),
    '/c/year-in-review/voice',
  );
});

test('loadVoice reports a missing install plainly', async () => {
  const importer = async () => {
    throw new Error('Cannot find module');
  };
  await assert.rejects(loadVoice('/nowhere', { importer }), (error) => {
    assert.ok(error instanceof VoiceMissing);
    assert.equal(error.message, 'Run `year-in-review voice-setup` first.');
    return true;
  });
});

const fakeKokoro = (loaded = []) => ({
  KokoroTTS: {
    from_pretrained: async (model, options) => {
      loaded.push({ model, options });
      return {
        generate: async (text, { voice, speed }) => ({
          audio: new Float32Array(100).fill(0.5),
          sampling_rate: 24000,
          text,
          voice,
          speed,
        }),
      };
    },
  },
});

test('speak joins pieces with silence', async () => {
  const loaded = [];
  const voice = await loadVoice('/v', {
    importer: async () => fakeKokoro(loaded),
    isReady: () => true,
  });
  assert.deepEqual(loaded, [
    { model: KOKORO.model, options: { dtype: 'fp32', device: 'cpu' } },
  ]);
  const { samples, rate } = await voice.speak('a… b', {
    voice: 'am_onyx',
    speed: 0.9,
    pause: 350,
  });
  assert.equal(rate, 24000);
  assert.equal(samples.length, 100 + 8400 + 100);
  assert.equal(samples[150], 0);
  assert.equal(samples[0], 0.5);
});

test('voiceSetup says what it downloads before it starts', async () => {
  const logs = [];
  const execs = [];
  const marks = [];
  await voiceSetup({
    dir: '/v',
    log: (m) => logs.push(m),
    writeFile: async (path) => marks.push(path),
    exec: async (cmd, args) => {
      execs.push([cmd, ...args]);
      assert.equal(logs.length, 1, 'logged before installing');
    },
    importer: async () => fakeKokoro(),
  });
  assert.match(logs[0], /about 750 MB/);
  assert.match(logs[0], /never leaves this machine/);
  assert.deepEqual(execs, [
    [
      'npm',
      'install',
      '--prefix',
      '/v',
      '--no-save',
      '--no-audit',
      '--no-fund',
      KOKORO.pkg,
    ],
  ]);
  assert.match(logs.at(-1), /ready/i);
  assert.deepEqual(marks, ['/v/ready']);
});

test('loadVoice refuses an install that voice-setup never finished', async () => {
  await assert.rejects(
    loadVoice('/v', {
      importer: async () => fakeKokoro(),
      isReady: () => false,
    }),
    (error) => error instanceof VoiceMissing,
  );
});

test('a model that fails to load says to run voice-setup again', async () => {
  const importer = async () => ({
    KokoroTTS: {
      from_pretrained: async () => {
        throw new TypeError('fetch failed');
      },
    },
  });
  await assert.rejects(
    loadVoice('/v', { importer, isReady: () => true }),
    (error) => {
      assert.ok(error instanceof VoiceMissing);
      assert.equal(
        error.message,
        'The voice install looks unfinished. Run `year-in-review voice-setup` again.',
      );
      return true;
    },
  );
});
