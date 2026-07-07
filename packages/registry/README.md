# @hd-wallet/registry

Curated registry primitives for host-owned chain and token metadata.

This package intentionally does not write to the encrypted wallet vault. Host apps can combine built-in entries with their own custom entries, persist those entries in host storage, and pass selected chain/token objects into `wallet-service`.

Built-in chains:

- Ethereum mainnet
- BSC Testnet

The custom chain/token CRUD policy remains host-owned.
