#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(new URL('..', import.meta.url).pathname);
const smokeRoot = resolve(root, '_workspace/release-smoke');
const smokeApp = resolve(smokeRoot, 'app');
const tarballs = resolve(smokeRoot, 'tarballs');

function run(command, args, cwd) {
  console.log(`\n$ ${[command, ...args].join(' ')}`);
  execFileSync(command, args, { cwd, stdio: 'inherit' });
}

run('node', ['scripts/release-pack.mjs', tarballs], root);
rmSync(resolve(smokeApp, 'node_modules'), { recursive: true, force: true });
rmSync(resolve(smokeApp, 'dist'), { recursive: true, force: true });
rmSync(resolve(smokeApp, 'yarn.lock'), { recursive: true, force: true });
run('yarn', ['install', '--silent'], smokeApp);
run('yarn', ['typecheck'], smokeApp);
run('yarn', ['build'], smokeApp);
console.log('\nRelease smoke app passed using packed tarballs.');
