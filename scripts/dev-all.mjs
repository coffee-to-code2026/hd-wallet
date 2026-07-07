#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = dirname(dirname(fileURLToPath(import.meta.url)));
const yarnBin = process.platform === 'win32' ? 'yarn.cmd' : 'yarn';
const children = new Map();
let shuttingDown = false;
let demoStarted = false;

function prefixLines(stream, label, onLine) {
  let buffer = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    buffer += chunk;
    let newlineIndex;
    while ((newlineIndex = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newlineIndex);
      buffer = buffer.slice(newlineIndex + 1);
      const text = line.endsWith('\r') ? line.slice(0, -1) : line;
      console.log(`[${label}] ${text}`);
      onLine?.(text);
    }
  });
  stream.on('end', () => {
    if (buffer) {
      console.log(`[${label}] ${buffer}`);
      onLine?.(buffer);
      buffer = '';
    }
  });
}

function killChild(child, signal = 'SIGTERM') {
  if (!child.pid || child.killed) return;
  try {
    if (process.platform === 'win32') child.kill(signal);
    else process.kill(-child.pid, signal);
  } catch (error) {
    if (error?.code !== 'ESRCH') throw error;
  }
}

function shutdown(signal = 'SIGTERM') {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[dev] stopping local-service and demo (${signal})...`);
  for (const child of children.values()) killChild(child, signal);
  setTimeout(() => {
    for (const child of children.values()) killChild(child, 'SIGKILL');
    process.exit(process.exitCode ?? 0);
  }, 5_000).unref();
}

function spawnYarn(label, args, onLine) {
  const child = spawn(yarnBin, args, {
    cwd: rootDir,
    env: process.env,
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe']
  });
  children.set(label, child);
  prefixLines(child.stdout, label, onLine);
  prefixLines(child.stderr, label);
  child.on('exit', (code, signal) => {
    children.delete(label);
    if (shuttingDown) return;
    const reason = signal ? `signal ${signal}` : `code ${code ?? 0}`;
    console.error(`[dev] ${label} exited with ${reason}; shutting down remaining processes.`);
    process.exitCode = code && code !== 0 ? code : 1;
    shutdown();
  });
  child.on('error', (error) => {
    console.error(`[dev] failed to start ${label}: ${error.message}`);
    process.exitCode = 1;
    shutdown();
  });
  return child;
}

function startDemo() {
  if (demoStarted) return;
  demoStarted = true;
  console.log('[dev] local-service is ready; starting demo frontend...');
  spawnYarn('demo', ['workspace', '@hd-wallet/demo', 'dev']);
}

console.log('[dev] starting local-service with project-local vault...');
spawnYarn('local-service', ['workspace', '@hd-wallet/local-service', 'dev'], (line) => {
  if (line.includes('HD Wallet local-service listening')) startDemo();
});

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
