# Node File Storage Adapter

Use `FileStorageAdapter` when the host runs in Node, Electron, or any environment that can expose a trusted filesystem path.

## Import

```ts
import { FileStorageAdapter } from '@hd-wallet/wallet-service/file-storage';
```

## Usage

```ts
const storage = new FileStorageAdapter({
  dir: '/secure/app-data',
  name: 'wallet-vault'
});
```

Generated files:

- `wallet-vault.json`
- `wallet-vault.bak.json`
- `wallet-vault.tmp.json`

## Write model

- `writeAtomic()` copies current to backup when present
- new data is written to `tmp`
- `tmp` is renamed into current
- `writeRecovered()` writes the same valid data to both current and backup
- `changePassword()` uses `writeRecovered()` so old-password encrypted backups do not remain unlockable after re-key

## Best fit

- Electron main-process storage path
- Node desktop helper
- Tauri command bridge that proxies filesystem access through the host runtime

## Tauri-specific subpath

If the host wants to inject Tauri filesystem functions instead of Node builtins:

```ts
import { TauriStorageAdapter } from '@hd-wallet/wallet-service/tauri-storage';
```

## Notes

- `FileStorageAdapter` is intentionally exported from a Node-only subpath so browser bundles do not pull in Node builtins.
- `TauriStorageAdapter` is exported from a separate injected-API subpath for Tauri-style hosts.
- Secrets are still encrypted by `wallet-core`; file storage only changes the persistence medium.
