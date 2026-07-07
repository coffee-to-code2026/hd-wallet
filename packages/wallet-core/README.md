# `@hd-wallet/wallet-core`

Low-level wallet primitives for the embeddable EVM HD Wallet Service Kit.

## Includes

- BIP39 mnemonic generation / validation with optional passphrase support
- EVM BIP44 derivation at `m/44'/60'/0'/0/<index>`
- scrypt + AES-GCM crypto adapter
- encrypted vault lifecycle
- vault migration path for strict current v2 and legacy-shaped v2 files
- HD/imported/watch/hardware account rules

Hardware accounts are metadata-only in `wallet-core`: address, device label, optional path, and optional xpub. They do not create runtime signers and cannot export private keys.

## Usage

```ts
import { MemoryStorageAdapter, WalletVault, WebCryptoWalletCryptoAdapter } from '@hd-wallet/wallet-core';

const vault = new WalletVault({
  storage: new MemoryStorageAdapter(),
  crypto: new WebCryptoWalletCryptoAdapter()
});
```

Host projects usually consume `@hd-wallet/wallet-service` instead of calling `wallet-core` directly.
