#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(new URL('..', import.meta.url).pathname);
const outputDir = resolve(root, process.argv[2] ?? 'release-artifacts');

const publishableWorkspaces = [
  { name: '@hd-wallet/shared', file: 'hd-wallet-shared-0.1.0.tgz' },
  { name: '@hd-wallet/wallet-core', file: 'hd-wallet-wallet-core-0.1.0.tgz' },
  { name: '@hd-wallet/wallet-service', file: 'hd-wallet-wallet-service-0.1.0.tgz' },
  { name: '@hd-wallet/wallet-vue', file: 'hd-wallet-wallet-vue-0.1.0.tgz' },
  { name: '@hd-wallet/wallet-local-client', file: 'hd-wallet-wallet-local-client-0.1.0.tgz' },
  { name: '@hd-wallet/ethers-adapter', file: 'hd-wallet-ethers-adapter-0.1.0.tgz' },
  { name: '@hd-wallet/connectors', file: 'hd-wallet-connectors-0.1.0.tgz' },
  { name: '@hd-wallet/registry', file: 'hd-wallet-registry-0.1.0.tgz' },
  { name: '@hd-wallet/local-service', file: 'hd-wallet-local-service-0.1.0.tgz' }
];

rmSync(outputDir, { recursive: true, force: true });
mkdirSync(outputDir, { recursive: true });

for (const workspace of publishableWorkspaces) {
  const filename = resolve(outputDir, workspace.file);
  console.log(`Packing ${workspace.name} -> ${filename}`);
  execFileSync('yarn', ['workspace', workspace.name, 'pack', '--filename', filename], {
    cwd: root,
    stdio: 'inherit'
  });
}

console.log(`Packed ${publishableWorkspaces.length} npm artifacts into ${outputDir}`);
