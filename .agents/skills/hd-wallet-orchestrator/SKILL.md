---
name: hd-wallet-orchestrator
description: Orchestrate implementation of the embeddable EVM HD Wallet Service Kit through core, service, Vue UI, and unit-test validation phases.
---

# HD Wallet Orchestrator

## When to Use

Use this skill for repo-local work that changes the HD Wallet Service Kit implementation, architecture, tests, or shipped UI. Do not use it for unrelated documentation-only edits or external wallet integrations outside this repo.

## Required Inputs

- `PRODUCT.md`
- `DESIGN.md`
- `docs/00-aligned-requirements.md`
- `docs/11-implementation-plan.md`
- Current package code and tests

## Workflow

1. Read the aligned requirements and confirm the current task stays inside the embeddable EVM P0/P1 boundary.
2. Update shared contracts before changing core/service/UI code that depends on them.
3. Keep wallet secrets inside wallet-core/service boundaries. Vue components must call service APIs instead of duplicating crypto or signer logic.
4. For UI changes, preserve the restrained product register from `DESIGN.md`: familiar controls, visible focus, quiet surfaces, explicit risky actions.
5. Validate with unit tests first. Run build/type checks when package wiring or Vue integration changes.
6. Write or update `_workspace/final/test-report.md` when a milestone is delivered.

## Outputs

- Source changes in `packages/*` and `apps/demo`.
- Updated tests next to the affected package.
- `_workspace/final/test-report.md` for milestone validation.

## Validation

- `yarn test`
- `yarn typecheck`
- `yarn workspace @hd-wallet/demo build`
- No e2e tests unless the user explicitly asks for them.
