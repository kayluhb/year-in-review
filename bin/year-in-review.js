#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { createGh } from '../src/gh.js';
import { run } from '../src/run.js';

const { exitCode } = await run({
  argv: process.argv.slice(2),
  gh: createGh(),
  fs: { readFile, writeFile, mkdir },
  now: new Date(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  homedir: homedir(),
  log: (msg) => console.log(msg),
  progress: (msg) => process.stderr.write(`${msg}\n`),
});
process.exit(exitCode);
