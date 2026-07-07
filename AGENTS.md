# Repository Agents Guide

Keep this file short and repo-wide. Detailed product and implementation context lives in `docs/`.

## What

- This repo implements an embeddable EVM HD Wallet Service Kit, not a standalone wallet app.
- Canonical scope: `packages/shared`, `packages/wallet-core`, `packages/wallet-service`, `packages/wallet-vue`, and `apps/demo`.
- Product/design context: `PRODUCT.md`, `DESIGN.md`, `docs/00-aligned-requirements.md`, and `docs/11-implementation-plan.md`.
- Durable harness workflow: `docs/harness/hd-wallet/team-spec.md` and `.agents/skills/hd-wallet-orchestrator/SKILL.md`.

## Why

- Host apps should integrate wallet capability through narrow APIs and optional Vue components.
- Secrets must stay centralized in wallet-core/service boundaries; UI and host code get public account state by default.
- HD accounts are hidden, not physically deleted. Imported accounts can be removed only with a fresh password.

## How

- Package manager: `yarn`.
- Install: `yarn install`.
- Unit tests: `yarn test`.
- Type check: `yarn typecheck`.
- Demo build: `yarn workspace @hd-wallet/demo build`.
- Do not add e2e tests unless explicitly requested.
- Keep `.codebase-memory/` ignored; it is local agent index state.
