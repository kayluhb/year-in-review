import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { findChrome, launchChrome } from '../src/chrome.js';
import { UserError } from '../src/files.js';

const MAC_CHROME =
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const none = () => false;
const nowhere = () => null;

test('findChrome honors CHROME_PATH first', () => {
  assert.equal(
    findChrome({
      env: { CHROME_PATH: '/opt/chrome' },
      platform: 'darwin',
      exists: (p) => p === '/opt/chrome' || p === MAC_CHROME,
      which: nowhere,
    }),
    '/opt/chrome',
  );
});

test('findChrome finds the macOS app', () => {
  assert.equal(
    findChrome({
      env: {},
      platform: 'darwin',
      exists: (p) => p === MAC_CHROME,
      which: nowhere,
    }),
    MAC_CHROME,
  );
});

test('findChrome uses which on Linux', () => {
  assert.equal(
    findChrome({
      env: {},
      platform: 'linux',
      exists: none,
      which: (cmd) => (cmd === 'chromium' ? '/usr/bin/chromium' : null),
    }),
    '/usr/bin/chromium',
  );
});

test('findChrome returns null when nothing is there', () => {
  assert.equal(
    findChrome({ env: {}, platform: 'linux', exists: none, which: nowhere }),
    null,
  );
});

function fakeChrome(onStart) {
  const calls = [];
  const spawn = (path, args) => {
    const child = new EventEmitter();
    child.stderr = new EventEmitter();
    child.killed = false;
    child.kill = () => {
      child.killed = true;
      setImmediate(() => child.emit('exit', null));
    };
    calls.push({ path, args, child });
    queueMicrotask(() => onStart(child));
    return child;
  };
  return { spawn, calls };
}

test('launchChrome resolves with the DevTools URL', async () => {
  const { spawn, calls } = fakeChrome((child) =>
    child.stderr.emit(
      'data',
      Buffer.from(
        'noise\nDevTools listening on ws://127.0.0.1:9/devtools/browser/x\n',
      ),
    ),
  );
  const chrome = await launchChrome('/c', { spawn });
  assert.equal(chrome.wsUrl, 'ws://127.0.0.1:9/devtools/browser/x');
  const { args } = calls[0];
  for (const flag of [
    '--headless=new',
    '--remote-debugging-port=0',
    '--hide-scrollbars',
    '--mute-audio',
    '--no-first-run',
  ])
    assert.ok(args.includes(flag), flag);
  assert.ok(args.some((a) => a.startsWith('--user-data-dir=')));
  await chrome.close();
  assert.equal(calls[0].child.killed, true);
});

test('launchChrome rejects if Chrome exits before it starts', async () => {
  const { spawn } = fakeChrome((child) => child.emit('exit', 1));
  await assert.rejects(launchChrome('/bad/chrome', { spawn }), /\/bad\/chrome/);
});

test('launchChrome rejects if Chrome stays silent', async () => {
  const { spawn, calls } = fakeChrome(() => {});
  await assert.rejects(
    launchChrome('/c', { spawn, timeoutMs: 50 }),
    /Chrome did not start/,
  );
  assert.equal(calls[0].child.killed, true);
});

test('close waits for Chrome to exit before it returns', async () => {
  const { spawn, calls } = fakeChrome((child) =>
    child.stderr.emit('data', 'DevTools listening on ws://h/x\n'),
  );
  const chrome = await launchChrome('/c', { spawn });
  const { child } = calls[0];
  let exited = false;
  child.kill = () => {
    setTimeout(() => {
      exited = true;
      child.emit('exit', 0);
    }, 20);
  };
  await chrome.close();
  assert.equal(exited, true);
});

test('a Chrome that fails to start says why, without a stack trace', async () => {
  const { spawn } = fakeChrome((child) => {
    child.stderr.emit(
      'data',
      'some startup noise\nRunning as root without --no-sandbox is not supported.\n',
    );
    child.emit('exit', 1);
  });
  await assert.rejects(launchChrome('/c', { spawn }), (error) => {
    assert.ok(error instanceof UserError);
    assert.match(error.message, /Running as root without --no-sandbox/);
    return true;
  });
});
