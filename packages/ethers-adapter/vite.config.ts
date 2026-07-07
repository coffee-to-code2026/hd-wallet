import { defineConfig } from 'vite';
import { fileURLToPath, URL } from 'node:url';

const r = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  build: {
    target: 'es2022',
    sourcemap: true,
    lib: {
      entry: r('./src/index.ts'),
      formats: ['es'],
      fileName: () => 'index.js'
    },
    rollupOptions: {
      external: ['@hd-wallet/wallet-local-client', 'ethers']
    }
  }
});
