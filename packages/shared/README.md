# `@hd-wallet/shared`

Shared contracts for HD Wallet Service Kit.

## Includes

- stable `WalletError` / `WalletErrorCode`
- public service/account types
- signing / approval request contracts
- `VaultFileV2` schema validation via `zod`

## Usage

```ts
import { vaultFileV2Schema, WalletError } from '@hd-wallet/shared';

const vault = vaultFileV2Schema.parse(json);
throw new WalletError('LOCKED');
```

Most host projects do not install this package directly; it is mainly consumed by `@hd-wallet/wallet-core`, `@hd-wallet/wallet-service`, and `@hd-wallet/wallet-vue`.
