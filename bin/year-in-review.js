#!/usr/bin/env node
import { spawn } from 'node:child_process';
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
import { delimiter, join } from 'node:path';
import { createGh } from '../src/gh.js';
import { run } from '../src/run.js';

const { exitCode } = await run({
  argv: process.argv.slice(2),
  gh: createGh(),
  fs: { readFile, writeFile, mkdir, mkdtemp, rm, stat, rename },
  now: new Date(),
  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  homedir: homedir(),
  log: (msg) => console.log(msg),
  progress: (msg) => process.stderr.write(`${msg}\n`),
  spawn,
  env: process.env,
  platform: process.platform,
  tmpdir: tmpdir(),
  exists: existsSync,
  which: (cmd) =>
    (process.env.PATH ?? '')
      .split(delimiter)
      .map((dir) => join(dir, cmd))
      .find(existsSync) ?? null,
  exec: (cmd, args) =>
    new Promise((resolve, reject) =>
      spawn(cmd, args, { stdio: 'inherit' })
        .on('error', reject)
        .on('exit', (code) =>
          code === 0
            ? resolve()
            : reject(new Error(`${cmd} exited with code ${code}`)),
        ),
    ),
});
process.exitCode = exitCode;
