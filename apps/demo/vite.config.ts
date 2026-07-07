import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { fileURLToPath, URL } from 'node:url';

const r = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: [
      { find: '@hd-wallet/wallet-vue/style.css', replacement: r('../../packages/wallet-vue/src/style.css') },
      { find: '@hd-wallet/shared', replacement: r('../../packages/shared/src/index.ts') },
      { find: '@hd-wallet/wallet-core', replacement: r('../../packages/wallet-core/src/index.ts') },
      { find: '@hd-wallet/wallet-service', replacement: r('../../packages/wallet-service/src/index.ts') },
      { find: '@hd-wallet/wallet-vue', replacement: r('../../packages/wallet-vue/src/index.ts') },
      { find: '@hd-wallet/wallet-local-client', replacement: r('../../packages/wallet-local-client/src/index.ts') },
      { find: '@hd-wallet/registry', replacement: r('../../packages/registry/src/index.ts') },
      { find: '@hd-wallet/connectors', replacement: r('../../packages/connectors/src/index.ts') }
    ]
  }
});
