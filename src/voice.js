import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { UserError } from './files.js';

// Kokoro (Apache 2.0) speaks the script on this machine. It's installed on
// request into a cache folder, never as a plugin dependency.
export const KOKORO = {
  pkg: 'kokoro-js@1.2.1',
  model: 'onnx-community/Kokoro-82M-v1.0-ONNX',
  dtype: 'fp32',
};

export class VoiceMissing extends UserError {
  constructor(message = 'Run `year-in-review voice-setup` first.') {
    super(message);
  }
}

// voice-setup writes this file only after the model has downloaded, so a
// half-finished install is never used (and never downloads during a video).
const READY = 'ready';
const isInstalled = (dir) => existsSync(join(dir, READY));

export const voiceDir = ({ env, homedir }) =>
  join(
    env.XDG_CACHE_HOME ?? join(homedir, '.cache'),
    'year-in-review',
    'voice',
  );

export function splitPauses(text, pause) {
  if (!pause) return [text];
  return text
    .split(/…|\.\.\./)
    .map((piece) => piece.trim())
    .filter(Boolean);
}

export function toWav(samples, rate) {
  const wav = Buffer.alloc(44 + samples.length * 2);
  wav.write('RIFF', 0, 'ascii');
  wav.writeUInt32LE(36 + samples.length * 2, 4);
  wav.write('WAVE', 8, 'ascii');
  wav.write('fmt ', 12, 'ascii');
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(1, 22); // mono
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36, 'ascii');
  wav.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((sample, i) => {
    const clamped = Math.max(-1, Math.min(1, sample));
    wav.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  });
  return wav;
}

const entry = (dir) =>
  pathToFileURL(join(dir, 'node_modules', 'kokoro-js', 'dist', 'kokoro.js'))
    .href;

export async function loadVoice(
  dir,
  { importer = (url) => import(url), isReady = isInstalled } = {},
) {
  if (!isReady(dir)) throw new VoiceMissing();
  let KokoroTTS;
  try {
    ({ KokoroTTS } = await importer(entry(dir)));
  } catch {
    throw new VoiceMissing();
  }
  if (!KokoroTTS) throw new VoiceMissing();
  let tts;
  try {
    tts = await KokoroTTS.from_pretrained(KOKORO.model, {
      dtype: KOKORO.dtype,
      device: 'cpu',
    });
  } catch {
    throw new VoiceMissing(
      'The voice install looks unfinished. Run `year-in-review voice-setup` again.',
    );
  }
  return {
    async speak(text, { voice, speed, pause }) {
      const parts = [];
      let rate = 24000;
      for (const [i, piece] of splitPauses(text, pause).entries()) {
        const audio = await tts.generate(piece, { voice, speed });
        rate = audio.sampling_rate;
        if (i > 0)
          parts.push(new Float32Array(Math.round((pause / 1000) * rate)));
        parts.push(audio.audio);
      }
      const samples = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const part of parts) {
        samples.set(part, at);
        at += part.length;
      }
      return { samples, rate };
    },
  };
}

export async function voiceSetup({ dir, exec, log, importer, writeFile }) {
  log(
    `Installing the Kokoro voice (kokoro-js and its packages from npm, plus a ~325 MB model from Hugging Face: about 750 MB in all) into ${dir}. This happens once. Your script never leaves this machine.`,
  );
  await exec('npm', [
    'install',
    '--prefix',
    dir,
    '--no-save',
    '--no-audit',
    '--no-fund',
    KOKORO.pkg,
  ]);
  // Loading the model once downloads it into the cache folder.
  await loadVoice(dir, { importer, isReady: () => true });
  await writeFile(join(dir, READY), '');
  log('The voice is ready.');
}
