import { getAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { WalletError } from '@hd-wallet/shared';

export function normalizePrivateKey(input: string): `0x${string}` {
  const trimmed = input.trim();
  const key = trimmed.startsWith('0x') ? trimmed : `0x${trimmed}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) {
    throw new WalletError('INVALID_PRIVATE_KEY', 'Private key must be 32 bytes hex');
  }
  return key as `0x${string}`;
}

export function privateKeyAddress(privateKey: `0x${string}`): `0x${string}` {
  return privateKeyToAccount(privateKey).address;
}

export function normalizeAddress(address: string): `0x${string}` {
  try {
    return getAddress(address) as `0x${string}`;
  } catch (error) {
    throw new WalletError('BAD_ADDRESS', 'Invalid EVM address', { cause: error });
  }
}

export function addressKey(address: string): string {
  return normalizeAddress(address).toLowerCase();
}
