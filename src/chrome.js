import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { UserError } from './files.js';

const MAC = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
];
const LINUX = [
  'google-chrome',
  'google-chrome-stable',
  'chromium',
  'chromium-browser',
];

export function findChrome({ env, platform, exists, which }) {
  if (env.CHROME_PATH && exists(env.CHROME_PATH)) return env.CHROME_PATH;
  if (platform === 'darwin') return MAC.find(exists) ?? null;
  for (const cmd of LINUX) {
    const path = which(cmd);
    if (path) return path;
  }
  return null;
}

export function launchChrome(path, { spawn, timeoutMs = 15000 }) {
  const profile = mkdtempSync(join(tmpdir(), 'year-in-review-chrome-'));
  const child = spawn(path, [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--hide-scrollbars',
    '--mute-audio',
    '--no-first-run',
    '--no-default-browser-check',
    'about:blank',
  ]);
  let exited = false;
  child.on('exit', () => {
    exited = true;
  });
  // Chrome keeps writing to its profile while it shuts down, so wait for it
  // to exit before removing the profile.
  const close = async () => {
    if (!exited) {
      const gone = new Promise((resolve) => child.once('exit', resolve));
      child.kill();
      await Promise.race([
        gone,
        new Promise((r) => setTimeout(r, 5000).unref()),
      ]);
    }
    rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
  };
  return new Promise((resolve, reject) => {
    let output = '';
    const fail = (message) => {
      clearTimeout(timer);
      close();
      // Chrome's last words usually say why, like a missing sandbox.
      const reason = output.trim().split('\n').slice(-3).join('\n');
      reject(
        new UserError(reason ? `${message}\nChrome said:\n${reason}` : message),
      );
    };
    const timer = setTimeout(
      () =>
        fail(`Chrome did not start within ${timeoutMs / 1000} s (${path}).`),
      timeoutMs,
    );
    child.on('error', (error) =>
      fail(`Could not run Chrome at ${path}: ${error.message}`),
    );
    const onEarlyExit = (code) =>
      fail(`Chrome at ${path} exited (code ${code}) before it started.`);
    child.on('exit', onEarlyExit);
    child.stderr.on('data', (chunk) => {
      output += chunk;
      const match = /DevTools listening on (ws:\/\/\S+)/.exec(output);
      if (!match) return;
      clearTimeout(timer);
      child.removeListener('exit', onEarlyExit);
      resolve({ wsUrl: match[1], close });
    });
  });
}
