# @hd-wallet/local-service

Loopback-only daemon for HD Wallet Service Kit.

```bash
hd-wallet-local-service --port 37987 --vault-dir ~/.hd-wallet-service
```

See `docs/60-local-service-integration.md` for integration details.


## Repo dev shortcut

From the repository root:

```bash
yarn dev       # local-service + demo frontend
yarn dev:local # local-service only
```

This starts the daemon on `http://127.0.0.1:37987` with:

```text
token: wozijidetoken
chain: BSC Testnet (chainId 97)
vaultDir: _workspace/local-service/vault
config: _workspace/local-service/local-service.json
approvalUiUrl: http://localhost:5173/
```
