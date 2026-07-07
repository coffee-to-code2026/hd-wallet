import { defineConfig } from 'vite';
import { fileURLToPath, URL } from 'node:url';

const r = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      { find: '@hd-wallet/wallet-service/file-storage', replacement: r('../../packages/wallet-service/src/adapters/fileStorage.ts') },
      { find: '@hd-wallet/shared', replacement: r('../../packages/shared/src/index.ts') },
      { find: '@hd-wallet/wallet-core', replacement: r('../../packages/wallet-core/src/index.ts') },
      { find: '@hd-wallet/wallet-service', replacement: r('../../packages/wallet-service/src/index.ts') }
    ]
  },
  build: {
    target: 'node20',
    sourcemap: true,
    lib: {
      entry: {
        index: r('./src/main.ts'),
        smoke: r('./src/smoke.ts')
      },
      formats: ['es'],
      fileName: (_format, entryName) => `${entryName}.js`
    },
    rollupOptions: {
      output: {
        banner: '#!/usr/bin/env node'
      },
      external: [
        'node:child_process',
        'node:crypto',
        'node:fs/promises',
        'node:http',
        'node:net',
        'node:os',
        'node:path',
        'node:url',
        'node:events',
        '@noble/hashes/scrypt',
        '@scure/bip32',
        '@scure/bip39',
        '@scure/bip39/wordlists/english',
        'nanoid',
        'viem',
        'viem/accounts'
      ]
    }
  }
});
