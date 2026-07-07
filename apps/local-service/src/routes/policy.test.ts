import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadLocalServiceConfig } from '../config';
import { createPolicyRoutes } from './policy';

const tempDirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'hd-wallet-local-service-policy-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('local-service policy routes', () => {
  it('persists policy enabled state and rule CRUD to daemon config', async () => {
    const vaultDir = await tempDir();
    const config = await loadLocalServiceConfig({ HD_WALLET_LOCAL_VAULT_DIR: vaultDir });
    const routes = createPolicyRoutes();
    const route = (method: string, path: string | RegExp) => routes.find((candidate) => candidate.method === method && String(candidate.path) === String(path));

    await expect(Promise.resolve(route('GET', '/policy')?.handler({ config } as never))).resolves.toEqual({ enabled: false, rules: [] });

    await expect(route('PATCH', '/policy/enabled')?.handler({
      config,
      body: { enabled: true }
    } as never)).resolves.toEqual({ enabled: true, rules: [] });

    await expect(route('POST', '/policy/rules')?.handler({
      config,
      body: {
        id: 'warn-high-risk',
        effect: 'warn',
        actions: ['sendTransaction'],
        riskLevels: ['high', 'unknown'],
        description: 'Review high risk requests.'
      }
    } as never)).resolves.toMatchObject({
      enabled: true,
      rules: [{ id: 'warn-high-risk', effect: 'warn' }]
    });

    await expect(Promise.resolve(routes.find((candidate) => candidate.method === 'GET' && candidate.path instanceof RegExp)?.handler({
      config,
      params: { ruleId: 'warn-high-risk' }
    } as never))).resolves.toMatchObject({ id: 'warn-high-risk' });

    await expect(routes.find((candidate) => candidate.method === 'DELETE' && candidate.path instanceof RegExp)?.handler({
      config,
      params: { ruleId: 'warn-high-risk' }
    } as never)).resolves.toEqual({ enabled: true, rules: [] });

    await expect(route('POST', '/policy/rules')?.handler({
      config,
      body: {
        id: 'bad-limit',
        effect: 'deny',
        nativeWei: '1.5'
      }
    } as never)).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    const persisted = JSON.parse(await readFile(config.configFile, 'utf8')) as { policy: unknown };
    expect(persisted.policy).toEqual({ enabled: true, rules: [] });
  });
});
