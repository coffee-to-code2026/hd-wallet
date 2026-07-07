# HD Wallet Service Kit Team Spec

## Domain Summary

The repository builds a reusable EVM HD wallet service with optional Vue UI. The workflow is a Pipeline: requirements and schema decisions feed core implementation, then service orchestration, then Vue integration, then unit-test validation.

## Architecture Pattern

Pipeline with a lightweight Producer-Reviewer gate inside validation. Sequential handoffs are preferred because each phase depends on the previous contracts.

## Roles

| Role | Responsibility | Writes |
| --- | --- | --- |
| Requirements steward | Keep aligned requirements and acceptance criteria stable | `docs/00-aligned-requirements.md` |
| Core implementer | Implement shared types, crypto, HD, vault, and account rules | `packages/shared`, `packages/wallet-core` |
| Service implementer | Wrap core with auth/account APIs, lockout, adapters, runtime state | `packages/wallet-service` |
| Vue product implementer | Build embeddable Vue components and demo using the service API | `packages/wallet-vue`, `apps/demo` |
| QA reviewer | Verify unit tests and acceptance criteria; no e2e by default | `_workspace/final/test-report.md` |

## Phase Order

### Phase 1: Requirements Snapshot

- Inputs: `PRODUCT.md`, `DESIGN.md`, `docs/00-aligned-requirements.md`, `docs/11-implementation-plan.md`.
- Output: `_workspace/00_input/request-summary.md`.
- Criteria: scope confirms embeddable service, Vue/Vite, EVM only, P0 unit-test validation.

### Phase 2: Core Contracts

- Inputs: requirements snapshot and vault schema docs.
- Output: shared types/errors/schema plus wallet-core implementation.
- Criteria: crypto, HD derivation, vault lifecycle, account rules, and secret-trimming are covered by unit tests.

### Phase 3: Service Boundary

- Inputs: wallet-core public API.
- Output: wallet-service API, storage adapters, lockout, auto-lock.
- Criteria: locked/unlocked behavior, reset, lockout, and public account API are unit-tested.

### Phase 4: Vue Integration

- Inputs: service API and `DESIGN.md`.
- Output: Vue plugin, composables, components, and demo app.
- Criteria: UI uses service only, follows restrained product register, and builds successfully.

### Phase 5: Validation

- Inputs: all code and tests.
- Output: `_workspace/final/test-report.md`.
- Criteria: `yarn test` passes; type/build checks pass where relevant; e2e is explicitly skipped.

## Failure Policy

- If a unit test fails, fix the root cause before widening scope.
- If a crypto/storage edge is unclear, prefer a conservative API contract and document the residual risk.
- If UI polish conflicts with service correctness, service correctness wins for P0.
- If browser storage cannot provide true file-system atomicity, use current/bak slot semantics and document it.

## Validation Checks

- No public account API returns mnemonic, private key, encrypted key, hdIndex, or path unless explicitly intended.
- `exportPrivateKey` and `removeImportedAccount` require fresh password.
- `peekMnemonicForBackup` fails after backup is confirmed.
- HD derivation path is `m/44'/60'/0'/0/<index>`.
- Unit tests cover happy path and important failure path; no e2e tests are required for this goal.
