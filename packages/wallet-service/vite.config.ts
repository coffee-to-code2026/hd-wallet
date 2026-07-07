import { defineConfig } from 'vite';
import { fileURLToPath, URL } from 'node:url';

const r = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  build: {
    target: 'es2022',
    sourcemap: true,
    lib: {
      entry: {
        index: r('./src/index.ts'),
        'file-storage': r('./src/adapters/fileStorage.ts'),
        'tauri-storage': r('./src/adapters/tauriStorage.ts')
      },
      formats: ['es'],
      fileName: (_format, entryName) => `${entryName}.js`
    },
    rollupOptions: {
      external: ['@hd-wallet/shared', '@hd-wallet/wallet-core', 'node:fs/promises', 'node:path']
    }
  }
});
