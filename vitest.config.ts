import { defineConfig } from 'vitest/config';
import { fileURLToPath, URL } from 'node:url';

const r = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  test: {
    environment: 'node',
    include: ['packages/**/*.test.ts', 'apps/**/*.test.ts', 'tests/**/*.test.ts'],
    coverage: {
      reporter: ['text', 'html']
    }
  },
  resolve: {
    alias: {
      '@hd-wallet/shared': r('./packages/shared/src/index.ts'),
      '@hd-wallet/wallet-core': r('./packages/wallet-core/src/index.ts'),
      '@hd-wallet/wallet-service/file-storage': r('./packages/wallet-service/src/adapters/fileStorage.ts'),
      '@hd-wallet/wallet-service': r('./packages/wallet-service/src/index.ts'),
      '@hd-wallet/wallet-vue': r('./packages/wallet-vue/src/index.ts'),
      '@hd-wallet/wallet-local-client': r('./packages/wallet-local-client/src/index.ts'),
      '@hd-wallet/ethers-adapter': r('./packages/ethers-adapter/src/index.ts'),
      '@hd-wallet/connectors': r('./packages/connectors/src/index.ts'),
      '@hd-wallet/registry': r('./packages/registry/src/index.ts')
    }
  }
});
