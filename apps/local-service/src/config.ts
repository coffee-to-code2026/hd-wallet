import { randomBytes } from 'node:crypto';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseWalletPolicyAdminState, type WalletPolicyAdminState } from '@hd-wallet/wallet-service';

export const DEFAULT_LOCAL_SERVICE_PORT = 37987;
export const DEFAULT_LOCAL_SERVICE_HOST = '127.0.0.1';
export const LOCAL_SERVICE_VERSION = '0.1.0';

export type LocalRpcChainConfig = {
  chainId: number;
  name?: string;
  rpcUrl: string;
  nativeCurrency?: { name: string; symbol: string; decimals: number };
};

export type LocalServiceConfig = {
  host: string;
  port: number;
  vaultDir: string;
  configFile: string;
  token: string;
  tokenSource: 'env' | 'file' | 'generated';
  allowedOrigins: string[];
  autoLockMinutes: number;
  approvalTimeoutMs: number;
  approvalUiUrl?: string;
  autoOpenApprovalUi: boolean;
  defaultChainId?: number;
  chains: LocalRpcChainConfig[];
  policy: WalletPolicyAdminState;
  devMode: boolean;
};

type RawFileConfig = {
  token?: unknown;
  allowedOrigins?: unknown;
  chains?: unknown;
  defaultChainId?: unknown;
  approvalUiUrl?: unknown;
  autoOpenApprovalUi?: unknown;
  policy?: unknown;
};

export type LocalServiceEnv = Record<string, string | undefined>;

export function isLoopbackHost(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  if (!normalized) return false;
  if (normalized === 'localhost' || normalized === '::1' || normalized === '[::1]') return true;
  if (/^127(?:\.\d{1,3}){3}$/.test(normalized)) {
    return normalized.split('.').every((part) => Number(part) >= 0 && Number(part) <= 255);
  }
  return false;
}

export function assertLoopbackHost(host: string): void {
  if (!isLoopbackHost(host)) {
    throw new Error(`HD Wallet local-service refuses to listen on non-loopback host: ${host}`);
  }
}

export function parsePort(value: string | undefined, fallback = DEFAULT_LOCAL_SERVICE_PORT): number {
  if (!value) return fallback;
  const port = Number(value);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`Invalid HD Wallet local-service port: ${value}`);
  }
  return port;
}

export function parsePositiveNumber(value: string | undefined, fallback: number, field: string): number {
  if (!value) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) throw new Error(`Invalid ${field}: ${value}`);
  return parsed;
}

export function parseOptionalInteger(value: string | undefined, field: string): number | undefined {
  if (!value) return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) throw new Error(`Invalid ${field}: ${value}`);
  return parsed;
}

export function parseBoolean(value: string | undefined, fallback: boolean, field: string): boolean {
  if (value === undefined || value === '') return fallback;
  const normalized = value.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  throw new Error(`Invalid ${field}: ${value}`);
}

function parseOptionalBooleanFromUnknown(value: unknown, fallback: boolean, field: string): boolean {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') return parseBoolean(value, fallback, field);
  throw new Error(`Invalid ${field}: ${String(value)}`);
}

function parseOptionalIntegerFromUnknown(value: unknown, field: string): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new Error(`Invalid ${field}: ${String(value)}`);
  }
  return value;
}

export function parseApprovalUiUrl(value: string | undefined, field = 'approvalUiUrl'): string | undefined {
  const raw = value?.trim();
  if (!raw) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`Invalid ${field}: ${raw}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`${field} must be an http(s) URL`);
  }
  return raw;
}

function parseApprovalUiUrlFromUnknown(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') throw new Error(`Invalid ${field}: ${String(value)}`);
  return parseApprovalUiUrl(value, field);
}

export function parseAllowedOrigins(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export function defaultVaultDir(): string {
  return join(homedir(), '.hd-wallet-service');
}

function normalizeVaultDir(value: string | undefined): string {
  const raw = value?.trim() || defaultVaultDir();
  if (raw === '~') return homedir();
  if (raw.startsWith('~/')) return join(homedir(), raw.slice(2));
  return resolve(raw);
}

export function createLocalServiceToken(): string {
  return randomBytes(32).toString('base64url');
}

function minimumTokenLength(devMode: boolean): number {
  return devMode ? 8 : 32;
}

function tokenLooksValid(token: string, devMode = false): boolean {
  return token.length >= minimumTokenLength(devMode) && /^[A-Za-z0-9_-]+$/.test(token);
}

async function readFileConfig(configFile: string): Promise<RawFileConfig> {
  try {
    const raw = await readFile(configFile, 'utf8');
    const parsed = JSON.parse(raw) as RawFileConfig;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return {};
    throw error;
  }
}

async function writeFileConfig(configFile: string, config: RawFileConfig): Promise<void> {
  await mkdir(dirname(configFile), { recursive: true });
  await writeFile(configFile, `${JSON.stringify(config, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  await chmod(configFile, 0o600).catch(() => undefined);
}


export function envWithCliArgs(env: LocalServiceEnv = process.env, argv: string[] = process.argv.slice(2)): LocalServiceEnv {
  const next: LocalServiceEnv = { ...env };
  const allowedOrigins: string[] = [];

  function readValue(index: number, name: string): string {
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) throw new Error(`${name} requires a value`);
    return value;
  }

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--auto-open-approval-ui') {
      next.HD_WALLET_LOCAL_AUTO_OPEN_APPROVAL_UI = 'true';
      continue;
    }
    if (arg === '--no-auto-open-approval-ui') {
      next.HD_WALLET_LOCAL_AUTO_OPEN_APPROVAL_UI = 'false';
      continue;
    }

    const [name, inlineValue] = arg.includes('=') ? arg.split(/=(.*)/s, 2) : [arg, undefined];
    const value = inlineValue ?? (() => {
      if (name === '--help' || name === '-h') return undefined;
      if (!name.startsWith('--')) throw new Error(`Unknown positional argument: ${name}`);
      return readValue(index, name);
    })();
    if (inlineValue === undefined && value !== undefined) index += 1;

    switch (name) {
      case '--host':
        next.HD_WALLET_LOCAL_HOST = value;
        break;
      case '--port':
        next.HD_WALLET_LOCAL_PORT = value;
        break;
      case '--vault-dir':
        next.HD_WALLET_LOCAL_VAULT_DIR = value;
        break;
      case '--allowed-origin':
        if (value) allowedOrigins.push(value);
        break;
      case '--config':
        next.HD_WALLET_LOCAL_CONFIG_FILE = value;
        break;
      case '--token':
        next.HD_WALLET_LOCAL_TOKEN = value;
        break;
      case '--chains':
        next.HD_WALLET_LOCAL_CHAINS = value;
        break;
      case '--default-chain-id':
        next.HD_WALLET_LOCAL_DEFAULT_CHAIN_ID = value;
        break;
      case '--approval-ui-url':
        next.HD_WALLET_LOCAL_APPROVAL_UI_URL = value;
        break;
      case '--policy':
        next.HD_WALLET_LOCAL_POLICY = value;
        break;
      case '--help':
      case '-h':
        next.HD_WALLET_LOCAL_HELP = '1';
        break;
      default:
        throw new Error(`Unknown local-service option: ${name}`);
    }
  }

  if (allowedOrigins.length) {
    next.HD_WALLET_LOCAL_ALLOWED_ORIGINS = [
      ...(next.HD_WALLET_LOCAL_ALLOWED_ORIGINS ? parseAllowedOrigins(next.HD_WALLET_LOCAL_ALLOWED_ORIGINS) : []),
      ...allowedOrigins
    ].join(',');
  }

  return next;
}

export function localServiceHelpText(): string {
  return `HD Wallet local-service\n\nUsage:\n  hd-wallet-local-service [options]\n\nOptions:\n  --host <host>                 Loopback host only. Default: 127.0.0.1\n  --port <port>                 Port. Default: 37987\n  --vault-dir <path>            Vault/config directory. Default: ~/.hd-wallet-service\n  --allowed-origin <origin>     Allowed browser origin. Repeatable.\n  --config <path>               Daemon config JSON file.\n  --token <token>               Local bearer token. Production requires at least 32 URL-safe chars; dev accepts at least 8.\n  --chains <json>               JSON array of RPC chain configs.\n  --default-chain-id <id>       Default selected chain id.\n  --approval-ui-url <url>       Browser UI URL to open when an approval is created.\n  --auto-open-approval-ui       Enable approval UI auto-open when approval-ui-url is configured.\n  --no-auto-open-approval-ui    Disable approval UI auto-open.\n  --policy <json>               JSON policy admin state.\n  -h, --help                    Show this help.\n`;
}

export async function loadLocalServiceConfig(env: LocalServiceEnv = process.env): Promise<LocalServiceConfig> {
  const host = env.HD_WALLET_LOCAL_HOST || DEFAULT_LOCAL_SERVICE_HOST;
  assertLoopbackHost(host);

  const port = parsePort(env.HD_WALLET_LOCAL_PORT ?? env.PORT);
  const vaultDir = normalizeVaultDir(env.HD_WALLET_LOCAL_VAULT_DIR);
  const configFile = resolve(env.HD_WALLET_LOCAL_CONFIG_FILE || join(vaultDir, 'local-service.json'));
  const allowedOriginsFromEnv = parseAllowedOrigins(env.HD_WALLET_LOCAL_ALLOWED_ORIGINS);
  const autoLockMinutes = parsePositiveNumber(env.HD_WALLET_LOCAL_AUTO_LOCK_MINUTES, 15, 'HD_WALLET_LOCAL_AUTO_LOCK_MINUTES');
  const approvalTimeoutMs = parsePositiveNumber(env.HD_WALLET_LOCAL_APPROVAL_TIMEOUT_MS, 60_000, 'HD_WALLET_LOCAL_APPROVAL_TIMEOUT_MS');
  const chainsFromEnv = parseChains(env.HD_WALLET_LOCAL_CHAINS);
  const policyFromEnv = parsePolicy(env.HD_WALLET_LOCAL_POLICY);
  const devMode = env.NODE_ENV !== 'production';

  const fileConfig = await readFileConfig(configFile);
  const chains = chainsFromEnv.length ? chainsFromEnv : parseChainsFromUnknown(fileConfig.chains);
  const policy = policyFromEnv ?? parseWalletPolicyAdminState(fileConfig.policy);
  const defaultChainId = parseOptionalInteger(env.HD_WALLET_LOCAL_DEFAULT_CHAIN_ID, 'HD_WALLET_LOCAL_DEFAULT_CHAIN_ID')
    ?? parseOptionalIntegerFromUnknown(fileConfig.defaultChainId, 'defaultChainId');
  const fileApprovalUiUrl = parseApprovalUiUrlFromUnknown(fileConfig.approvalUiUrl, 'approvalUiUrl');
  const approvalUiUrl = parseApprovalUiUrl(env.HD_WALLET_LOCAL_APPROVAL_UI_URL, 'HD_WALLET_LOCAL_APPROVAL_UI_URL') ?? fileApprovalUiUrl;
  const autoOpenApprovalUi = parseBoolean(
    env.HD_WALLET_LOCAL_AUTO_OPEN_APPROVAL_UI,
    parseOptionalBooleanFromUnknown(fileConfig.autoOpenApprovalUi, Boolean(approvalUiUrl), 'autoOpenApprovalUi'),
    'HD_WALLET_LOCAL_AUTO_OPEN_APPROVAL_UI'
  );
  const envToken = env.HD_WALLET_LOCAL_TOKEN?.trim();
  if (envToken) {
    if (!tokenLooksValid(envToken, devMode)) throw new Error(`HD_WALLET_LOCAL_TOKEN must be at least ${minimumTokenLength(devMode)} URL-safe characters`);
    return {
      host,
      port,
      vaultDir,
      configFile,
      token: envToken,
      tokenSource: 'env',
      allowedOrigins: allowedOriginsFromEnv,
      autoLockMinutes,
      approvalTimeoutMs,
      approvalUiUrl,
      autoOpenApprovalUi,
      defaultChainId,
      chains,
      policy,
      devMode
    };
  }

  const fileToken = typeof fileConfig.token === 'string' ? fileConfig.token : '';
  if (tokenLooksValid(fileToken, devMode)) {
    return {
      host,
      port,
      vaultDir,
      configFile,
      token: fileToken,
      tokenSource: 'file',
      allowedOrigins: allowedOriginsFromEnv.length ? allowedOriginsFromEnv : parseAllowedOriginsFromFile(fileConfig.allowedOrigins),
      autoLockMinutes,
      approvalTimeoutMs,
      approvalUiUrl,
      autoOpenApprovalUi,
      defaultChainId,
      chains,
      policy,
      devMode
    };
  }

  const token = createLocalServiceToken();
  const allowedOrigins = allowedOriginsFromEnv.length ? allowedOriginsFromEnv : parseAllowedOriginsFromFile(fileConfig.allowedOrigins);
  await writeFileConfig(configFile, { ...fileConfig, token, allowedOrigins, chains, policy });

  return {
    host,
    port,
    vaultDir,
    configFile,
    token,
    tokenSource: 'generated',
    allowedOrigins,
    autoLockMinutes,
    approvalTimeoutMs,
    approvalUiUrl,
    autoOpenApprovalUi,
    defaultChainId,
    chains,
    policy,
    devMode
  };
}


export async function persistLocalServiceToken(config: LocalServiceConfig, token = createLocalServiceToken()): Promise<{ token: string; persistent: boolean }> {
  if (!tokenLooksValid(token, config.devMode)) throw new Error(`Local-service token must be at least ${minimumTokenLength(config.devMode)} URL-safe characters`);
  const fileConfig = await readFileConfig(config.configFile);
  const allowedOrigins = config.allowedOrigins.length ? config.allowedOrigins : parseAllowedOriginsFromFile(fileConfig.allowedOrigins);
  await writeFileConfig(config.configFile, { ...fileConfig, token, allowedOrigins, chains: config.chains, policy: config.policy });
  config.token = token;
  config.tokenSource = config.tokenSource === 'env' ? 'env' : 'file';
  return { token, persistent: config.tokenSource !== 'env' };
}


export function localServiceBaseUrl(config: Pick<LocalServiceConfig, 'host' | 'port'>): string {
  return `http://${config.host}:${config.port}`;
}

export function localServicePairingUri(config: Pick<LocalServiceConfig, 'host' | 'port' | 'token'>): string {
  const url = new URL('hd-wallet://pair');
  url.searchParams.set('baseUrl', localServiceBaseUrl(config));
  url.searchParams.set('token', config.token);
  return url.toString();
}

export async function persistLocalServiceChains(config: LocalServiceConfig, chains: LocalRpcChainConfig[]): Promise<{ chains: LocalRpcChainConfig[] }> {
  const fileConfig = await readFileConfig(config.configFile);
  const deduped = Array.from(new Map(chains.map((chain) => [chain.chainId, chain])).values());
  await writeFileConfig(config.configFile, { ...fileConfig, chains: deduped, allowedOrigins: config.allowedOrigins, policy: config.policy });
  config.chains = deduped;
  return { chains: deduped };
}

export async function upsertLocalServiceChain(config: LocalServiceConfig, chain: LocalRpcChainConfig): Promise<{ chains: LocalRpcChainConfig[] }> {
  return persistLocalServiceChains(config, [
    ...config.chains.filter((candidate) => candidate.chainId !== chain.chainId),
    chain
  ]);
}

export async function removeLocalServiceChain(config: LocalServiceConfig, chainId: number): Promise<{ chains: LocalRpcChainConfig[] }> {
  return persistLocalServiceChains(
    config,
    config.chains.filter((candidate) => candidate.chainId !== chainId)
  );
}

export async function persistLocalServiceAllowedOrigins(config: LocalServiceConfig, allowedOrigins: string[]): Promise<{ allowedOrigins: string[] }> {
  const fileConfig = await readFileConfig(config.configFile);
  const unique = Array.from(new Set(allowedOrigins.map((origin) => origin.trim()).filter(Boolean)));
  await writeFileConfig(config.configFile, { ...fileConfig, allowedOrigins: unique, chains: config.chains, policy: config.policy });
  config.allowedOrigins = unique;
  return { allowedOrigins: unique };
}

export async function persistLocalServicePolicy(config: LocalServiceConfig, policy: WalletPolicyAdminState): Promise<WalletPolicyAdminState> {
  const fileConfig = await readFileConfig(config.configFile);
  const normalized = parseWalletPolicyAdminState(policy);
  await writeFileConfig(config.configFile, {
    ...fileConfig,
    allowedOrigins: config.allowedOrigins,
    chains: config.chains,
    policy: normalized
  });
  config.policy = normalized;
  return normalized;
}

function parseAllowedOriginsFromFile(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((origin): origin is string => typeof origin === 'string' && origin.length > 0);
}

export function parseChains(value: string | undefined): LocalRpcChainConfig[] {
  if (!value) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch (error) {
    throw new Error('HD_WALLET_LOCAL_CHAINS must be valid JSON');
  }
  return parseChainsFromUnknown(parsed);
}

export function parsePolicy(value: string | undefined): WalletPolicyAdminState | undefined {
  if (!value) return undefined;
  try {
    return parseWalletPolicyAdminState(JSON.parse(value));
  } catch (error) {
    throw new Error('HD_WALLET_LOCAL_POLICY must be valid policy JSON');
  }
}

export function parseChainsFromUnknown(value: unknown): LocalRpcChainConfig[] {
  if (!Array.isArray(value)) return [];
  return value.map((chain, index) => {
    if (!chain || typeof chain !== 'object') throw new Error(`Invalid chain config at index ${index}`);
    const record = chain as Record<string, unknown>;
    if (!Number.isInteger(record.chainId)) throw new Error(`chainId is required at chain index ${index}`);
    if (typeof record.rpcUrl !== 'string' || !record.rpcUrl) throw new Error(`rpcUrl is required at chain index ${index}`);
    const nativeCurrency = record.nativeCurrency && typeof record.nativeCurrency === 'object'
      ? record.nativeCurrency as Record<string, unknown>
      : undefined;
    return {
      chainId: record.chainId as number,
      rpcUrl: record.rpcUrl,
      ...(typeof record.name === 'string' ? { name: record.name } : {}),
      ...(nativeCurrency
        && typeof nativeCurrency.name === 'string'
        && typeof nativeCurrency.symbol === 'string'
        && typeof nativeCurrency.decimals === 'number'
        ? { nativeCurrency: { name: nativeCurrency.name, symbol: nativeCurrency.symbol, decimals: nativeCurrency.decimals } }
        : {})
    };
  });
}
