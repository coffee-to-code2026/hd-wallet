# Risk, Simulation, and Policy

The existing approval flow remains the default:

```text
sign/transfer request -> built-in risk analysis -> approval requester -> signer -> activity
```

New adapters are optional and additive:

```text
sign/transfer request
-> built-in local risk analysis
-> optional transactionSimulator
-> optional transactionRiskAnalyzer
-> optional policyEngine
-> existing approval requester
-> signer
-> encrypted activity
```

If an adapter is not configured, the old behavior and payload shape are preserved.

## Transaction simulator

```ts
const service = createWalletService({
  transactionSimulator: async ({ account, transaction, chainId, localRisk }) => {
    const simulation = await mySimulationApi.simulate({ account, transaction, chainId });
    return {
      status: simulation.ok ? 'ok' : 'failed',
      summary: simulation.summary,
      balanceChanges: simulation.balanceChanges,
      warnings: simulation.warnings,
      raw: simulation
    };
  }
});
```

Simulation output is attached to `request.payload.risk.simulation` in `WalletApprovalModal`.

## Host risk analyzer

```ts
const service = createWalletService({
  transactionRiskAnalyzer: async ({ localRisk, simulation }) => ({
    ...localRisk,
    level: simulation?.status === 'failed' ? 'high' : localRisk.level,
    warnings: [
      ...localRisk.warnings,
      ...(simulation?.warnings ?? [])
    ]
  })
});
```

## Policy engine v1

```ts
import { createLocalPolicyEngine } from '@hd-wallet/wallet-service';

const policyEngine = createLocalPolicyEngine({
  rules: [
    {
      id: 'deny-untrusted-origin',
      effect: 'deny',
      origins: ['https://evil.example'],
      description: 'This origin is not allowed to request signatures.'
    },
    {
      id: 'warn-high-risk',
      effect: 'warn',
      actions: ['signTransaction'],
      riskLevels: ['high', 'unknown'],
      description: 'Review high-risk transactions carefully.'
    },
    {
      id: 'native-spend-limit',
      effect: 'deny',
      actions: ['transferNative', 'signTransaction'],
      spendLimit: { nativeWei: 10n ** 18n },
      description: 'Native transfer exceeds the configured per-transaction limit.'
    }
  ]
});
```

Policy decisions:

- `allow`: continue without extra UI state.
- `warn`: continue and surface warnings in approval UI.
- `deny`: reject before approval with `POLICY_VIOLATION`.

The policy engine receives public request context only. It must not request mnemonic, private key, or signer internals.

## Persistent policy admin in demo

`apps/demo` now includes a host-owned policy admin panel:

- persisted in host `localStorage`
- default off
- CRUD for rule id, effect, origins, chains, actions, contracts, risk levels, native spend limit, and one ERC20 spend limit
- dynamic evaluation through `policyEngine`

When disabled, the demo policy engine returns `undefined`, so approval payloads keep the original shape. When enabled, only matching rules attach policy decisions to approval requests. Local-service mode keeps daemon-side policy separate; the demo panel edits embedded SDK policy state only.

## Local-service daemon policy admin API

The loopback daemon now has its own persisted policy admin state. It is separate from the embedded demo `localStorage` policy and is stored in the daemon config file, not the encrypted wallet vault.

Config input:

- file: `policy` in `local-service.json`
- env: `HD_WALLET_LOCAL_POLICY='<json>'`
- CLI: `--policy '<json>'`

HTTP routes:

| method | path | purpose |
| --- | --- | --- |
| `GET` | `/policy` | read current daemon policy state |
| `PUT` | `/policy` | replace current daemon policy state |
| `PATCH` | `/policy/enabled` | enable / disable policy evaluation |
| `GET` | `/policy/rules/:ruleId` | read one rule |
| `POST` | `/policy/rules` | create or replace one rule by id |
| `PATCH` | `/policy/rules/:ruleId` | update one existing rule |
| `DELETE` | `/policy/rules/:ruleId` | remove one existing rule |

Client helper:

```ts
const policy = await client.local.policy.get();
await client.local.policy.setEnabled(true);
await client.local.policy.saveRule({
  id: 'warn-high-risk',
  effect: 'warn',
  actions: ['sendTransaction'],
  riskLevels: ['high', 'unknown']
});
```

Daemon policy evaluation is dynamic: route updates mutate the runtime config object, so new signing/transaction requests use the latest policy without recreating the wallet service.
