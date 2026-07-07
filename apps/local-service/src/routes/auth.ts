import { WalletError } from '@hd-wallet/shared';
import { localServicePairingUri, persistLocalServiceAllowedOrigins, persistLocalServiceToken } from '../config';
import type { RouteDefinition } from '../server/http';
import { requireObjectBody } from '../server/http';

export function createAuthRoutes(): RouteDefinition[] {
  return [
    {
      method: 'GET',
      path: '/auth/state',
      handler: async ({ runtime }) => {
        const initialized = await runtime.service.auth.isInitialized();
        const unlocked = await runtime.service.auth.isUnlocked();
        const secureUnlockEnabled = await runtime.service.auth.isSecureUnlockEnabled().catch(() => false);
        return {
          initialized,
          unlocked,
          backedUp: unlocked ? await runtime.service.auth.isBackedUp() : false,
          secureUnlockEnabled
        };
      }
    },
    {
      method: 'GET',
      path: '/auth/pairing-info',
      handler: ({ config }) => ({
        baseUrl: `http://${config.host}:${config.port}`,
        allowedOrigins: config.allowedOrigins,
        tokenSource: config.tokenSource,
        pairingUri: localServicePairingUri(config)
      })
    },
    {
      method: 'POST',
      path: '/auth/token/rotate',
      handler: async ({ config }) => persistLocalServiceToken(config)
    },
    {
      method: 'GET',
      path: '/config',
      handler: ({ config }) => ({
        host: config.host,
        port: config.port,
        vaultDir: config.vaultDir,
        configFile: config.configFile,
        allowedOrigins: config.allowedOrigins,
        chains: config.chains,
        defaultChainId: config.defaultChainId,
        approvalUiUrl: config.approvalUiUrl,
        autoOpenApprovalUi: config.autoOpenApprovalUi,
        policy: config.policy
      })
    },
    {
      method: 'POST',
      path: '/config/allowed-origins',
      handler: async ({ config, body }) => {
        const input = requireObjectBody<{ allowedOrigins?: unknown }>(body);
        if (!Array.isArray(input.allowedOrigins) || input.allowedOrigins.some((origin) => typeof origin !== 'string')) {
          throw new WalletError('BAD_REQUEST', 'allowedOrigins must be a string array');
        }
        return persistLocalServiceAllowedOrigins(config, input.allowedOrigins as string[]);
      }
    },
    {
      method: 'POST',
      path: '/auth/setup',
      handler: async ({ runtime, body }) => {
        const input = requireObjectBody<{ password?: unknown; wordCount?: unknown; passphrase?: unknown }>(body);
        if (typeof input.password !== 'string') throw new WalletError('BAD_REQUEST', 'password is required');
        return runtime.service.auth.setup({
          password: input.password,
          ...(typeof input.wordCount === 'number' ? { wordCount: input.wordCount as 12 | 15 | 18 | 21 | 24 } : {}),
          ...(typeof input.passphrase === 'string' ? { passphrase: input.passphrase } : {})
        });
      }
    },
    {
      method: 'POST',
      path: '/auth/setup-from-mnemonic',
      handler: async ({ runtime, body }) => {
        const input = requireObjectBody<{ password?: unknown; mnemonic?: unknown; passphrase?: unknown }>(body);
        if (typeof input.password !== 'string') throw new WalletError('BAD_REQUEST', 'password is required');
        if (typeof input.mnemonic !== 'string') throw new WalletError('BAD_REQUEST', 'mnemonic is required');
        return runtime.service.auth.setupFromMnemonic({
          password: input.password,
          mnemonic: input.mnemonic,
          ...(typeof input.passphrase === 'string' ? { passphrase: input.passphrase } : {})
        });
      }
    },
    {
      method: 'POST',
      path: '/auth/unlock',
      handler: async ({ runtime, body }) => {
        const input = requireObjectBody<{ password?: unknown }>(body);
        if (typeof input.password !== 'string') throw new WalletError('BAD_REQUEST', 'password is required');
        return runtime.service.auth.unlock({ password: input.password });
      }
    },
    {
      method: 'POST',
      path: '/auth/unlock-secure',
      handler: ({ runtime }) => runtime.service.auth.unlockWithSecureUnlock()
    },
    {
      method: 'POST',
      path: '/auth/lock',
      handler: ({ runtime }) => runtime.service.auth.lock()
    },
    {
      method: 'POST',
      path: '/auth/change-password',
      handler: async ({ runtime, body }) => {
        const input = requireObjectBody<{ currentPassword?: unknown; newPassword?: unknown }>(body);
        if (typeof input.currentPassword !== 'string') throw new WalletError('BAD_REQUEST', 'currentPassword is required');
        if (typeof input.newPassword !== 'string') throw new WalletError('BAD_REQUEST', 'newPassword is required');
        return runtime.service.auth.changePassword({
          currentPassword: input.currentPassword,
          newPassword: input.newPassword
        });
      }
    },
    {
      method: 'POST',
      path: '/auth/reset',
      handler: ({ runtime, body }) => {
        const input = requireObjectBody<{ password?: unknown; confirmation?: unknown }>(body);
        if (typeof input.password !== 'string') throw new WalletError('BAD_REQUEST', 'password is required');
        if (typeof input.confirmation !== 'string') throw new WalletError('BAD_REQUEST', 'confirmation is required');
        return runtime.service.auth.resetDevice({
          password: input.password,
          confirmation: input.confirmation
        });
      }
    },
    {
      method: 'POST',
      path: '/auth/backup/peek',
      handler: async ({ runtime, body }) => {
        const input = requireObjectBody<{ password?: unknown }>(body);
        if (typeof input.password !== 'string') throw new WalletError('BAD_REQUEST', 'password is required');
        return { mnemonic: await runtime.service.auth.peekMnemonicForBackup({ password: input.password }) };
      }
    },
    {
      method: 'POST',
      path: '/auth/backup/confirm',
      handler: ({ runtime }) => runtime.service.auth.confirmBackup()
    },
    {
      method: 'POST',
      path: '/auth/secure/enable',
      handler: async ({ runtime, body }) => {
        const input = requireObjectBody<{ password?: unknown }>(body);
        if (typeof input.password !== 'string') throw new WalletError('BAD_REQUEST', 'password is required');
        return runtime.service.auth.enableSecureUnlock({ password: input.password });
      }
    },
    {
      method: 'POST',
      path: '/auth/secure/disable',
      handler: ({ runtime }) => runtime.service.auth.disableSecureUnlock()
    }
  ];
}
