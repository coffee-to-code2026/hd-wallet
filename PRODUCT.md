# Product

## Register

product

## Users

Developers and product teams who need to embed a local EVM HD wallet into an existing Vue/Vite application without turning the host into a standalone wallet app. Users are usually implementing onboarding, account management, or signing flows inside a larger product and need a trustworthy wallet service boundary they can reuse.

## Product Purpose

HD Wallet Service Kit provides a local, encrypted EVM HD wallet service with optional Vue UI. It lets a host project create or restore a wallet, unlock it, enforce backup, manage HD/imported accounts, and export or remove sensitive material only behind fresh password checks. Success means a host can adopt the service through narrow APIs and reusable components while wallet secrets remain centralized in the service layer.

## Brand Personality

Composed, exacting, and trustworthy. The interface should feel like infrastructure for sensitive work: quiet enough to disappear during routine flows, explicit when risk is high, and never decorative at the expense of clarity.

## Anti-references

Avoid crypto-exchange spectacle, neon trading-terminal aesthetics, vague Web3 hype, decorative glass cards, gradient text, oversized rounded panels, hidden state, and cute mnemonic/private-key handling. Do not make sensitive actions feel casual or gamified.

## Design Principles

1. Boundary first: every UI affordance should reinforce that secrets live in the wallet service, not random host components.
2. Calm until risk rises: ordinary account management stays quiet; backup, export, reset, and deletion become explicit and deliberate.
3. Familiar product controls: use standard forms, lists, dialogs, focus states, and error states so users trust the workflow immediately.
4. Public by default, secret by exception: public account state is easy to inspect; mnemonic/private key reveal is narrow, temporary, and visibly gated.
5. Embeddable over branded spectacle: components should be polished but restrained enough to sit inside another product.

## Accessibility & Inclusion

Target WCAG AA for contrast and keyboard interaction. Preserve visible focus states, avoid color-only status communication, support reduced motion, keep mnemonic and private-key fields readable with monospace fallback, and make dangerous actions understandable in plain language.
