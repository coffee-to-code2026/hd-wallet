# Design

## Intent

A restrained product UI for a sensitive embedded wallet service. Physical scene: a quiet security console on a well-lit desk, with moss-green status accents and disciplined forms that make risk legible without panic.

## Register

product

## Color Strategy

Restrained. Use neutral surfaces and a single moss primary for selection, primary actions, and trustworthy status accents. Use amber only for warning/risk moments. All color values are OKLCH.

```css
:root {
  --hdw-bg: oklch(1 0 0);
  --hdw-surface: oklch(0.975 0.004 150);
  --hdw-surface-strong: oklch(0.94 0.008 150);
  --hdw-ink: oklch(0.19 0.018 150);
  --hdw-muted: oklch(0.48 0.024 150);
  --hdw-border: oklch(0.88 0.012 150);
  --hdw-primary: oklch(0.4 0.106 150);
  --hdw-primary-hover: oklch(0.35 0.11 150);
  --hdw-on-primary: oklch(0.99 0 0);
  --hdw-accent: oklch(0.74 0.14 78);
  --hdw-danger: oklch(0.55 0.18 30);
  --hdw-success: oklch(0.48 0.12 150);
  --hdw-warning-bg: oklch(0.96 0.035 78);
}
```

## Typography

Use system UI for product familiarity:

```css
font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
```

Use a tighter product scale:

- Page title: 1.5rem / 1.2, weight 700
- Section title: 1rem / 1.35, weight 650
- Body: 0.94rem / 1.55, weight 400
- Label: 0.78rem / 1.3, weight 650
- Mono secret/address: `ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`

## Layout

Components should fit inside host products. Default max panel width is 520px for auth/backup flows and 880px for account management. Use one clear surface at a time; avoid nested decorative cards. Responsive behavior stacks account actions below account rows under 720px.

## Components

- Buttons: consistent 10px radius, visible disabled/loading states, no ghost-card shadow pattern.
- Inputs: full-width, clear labels, focus ring using primary color, explicit errors below fields.
- Account list: selected row uses subtle primary tint plus border; imported accounts use a small neutral badge.
- Dialogs: use for export/remove because risk requires focus. Keep copy direct and action-specific.
- Backup quiz: mnemonic words in a readable grid, no copy-all button in P0.

## Motion

150-200ms state transitions only: hover, dialog entry, row selection. Respect `prefers-reduced-motion: reduce` and keep content visible by default.

## Content Voice

Plain, precise, and non-alarmist. Use "Recovery phrase", "Private key", "Remove imported account", and "Unlock wallet" consistently. Dangerous actions should explain consequence and recovery path in one sentence.
