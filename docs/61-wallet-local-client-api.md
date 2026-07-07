# Wallet Local Client API

Package:

```ts
import { createWalletLocalClient } from '@hd-wallet/wallet-local-client';
```

## Constructor

```ts
const client = createWalletLocalClient({
  baseUrl: 'http://127.0.0.1:37987',
  token: '<local-token>',
  eventTransport: 'sse' // or 'websocket'
});
```

Options:

| option | required | description |
| --- | --- | --- |
| `baseUrl` | yes | daemon base URL |
| `token` | yes | local bearer token |
| `fetch` | no | custom fetch, useful for IPC |
| `autoConnectEvents` | no | default true when subscribing |
| `eventTransport` | no | `sse` default, or `websocket` |
| `eventReconnectMs` | no | reconnect delay for SSE/WebSocket event stream; defaults to 1000 ms |

## Local helpers

```ts
const pairing = await client.local.pairingInfo();
const { token } = await client.local.rotateToken();
const config = await client.local.config();
await client.local.setAllowedOrigins(['http://127.0.0.1:5173']);
```

Daemon policy helpers:

```ts
const policy = await client.local.policy.get();
await client.local.policy.set({ enabled: true, rules: policy.rules });
await client.local.policy.setEnabled(false);
await client.local.policy.saveRule({
  id: 'warn-high-risk',
  effect: 'warn',
  actions: ['sendTransaction'],
  riskLevels: ['high', 'unknown']
});
await client.local.policy.updateRule('warn-high-risk', {
  id: 'warn-high-risk',
  effect: 'deny',
  riskLevels: ['high']
});
await client.local.policy.removeRule('warn-high-risk');
```

## Auth

```ts
await client.auth.setup({ password: 'password123', wordCount: 12 });
await client.auth.setupFromMnemonic({ password, mnemonic, passphrase });
await client.auth.unlock({ password });
await client.auth.lock();
await client.auth.changePassword({
  currentPassword: password,
  newPassword: 'new-password-123'
});
await client.auth.resetDevice({
  password,
  confirmation: 'ERASE LOCAL VAULT'
});
await client.auth.peekMnemonicForBackup({ password });
await client.auth.confirmBackup({ checkedAt: Date.now() });
```

## Accounts

```ts
await client.accounts.listAccounts({ includeHidden: false });
await client.accounts.selectedAccount();
await client.accounts.selectAccount({ accountId });
await client.accounts.createHdAccount({ name: 'Account 2' });
await client.accounts.importPrivateKey({ privateKey, name });
await client.accounts.addWatchAccount({ address, name });
await client.accounts.addHardwareAccount({ address, device, path });
await client.accounts.addAgentAccount({ address, agentId, policyId });
await client.accounts.renameAccount({ accountId, name });
await client.accounts.hideAccount({ accountId, hidden: true });
await client.accounts.exportPrivateKey({ accountId, password });
await client.accounts.removeImportedAccount({ accountId, password });
```

## Signing and approvals

```ts
const stop = client.approvals.subscribe((request) => {
  if (request) client.approvals.approve(request.id);
});

await client.sign.signMessage({ message: 'hello' });
await client.sign.signTypedData({ domain, types, primaryType, message });
await client.sign.signTransaction({ transaction });
```

## Chains / tokens / provider

```ts
await client.chain.addChain({
  chainId: 97,
  name: 'BSC Testnet',
  rpcUrl: 'https://data-seed-prebsc-1-s1.bnbchain.org:8545',
  nativeCurrency: { name: 'BNB', symbol: 'tBNB', decimals: 18 }
});
await client.chain.selectChain({ chainId: 97 });
await client.chain.getBalance();
await client.chain.transferNative({ to, value: 1_000_000_000_000_000n, chainId: 97 });

await client.tokens.getBalance({ token });
await client.tokens.transfer({ token, to, amount, chainId: 97 });

await client.provider.request({ method: 'eth_chainId' });
await client.provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x61' }] });
```

## Activity

```ts
await client.activity.list({ limit: 20 });
await client.activity.clear({ accountId });
```

## Error handling

Daemon errors are reconstructed as `WalletError`:

```ts
try {
  await client.auth.unlock({ password: 'bad' });
} catch (error) {
  if ((error as { code?: string }).code === 'INVALID_PASSWORD') {
    // show password error
  }
}
```

## Pairing URI parser

```ts
import { parseWalletLocalPairingUri } from '@hd-wallet/wallet-local-client';

const { baseUrl, token } = parseWalletLocalPairingUri('hd-wallet://pair?...');
```
