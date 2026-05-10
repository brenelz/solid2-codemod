---
name: "solid2"
description: "Upgrade from Solid 1.0 to Solid 2.0"
allowed-tools:
  - Bash(codemod *)
---

# solid2

codemod-compatibility: skill-package-v1
codemod-skill-version: 0.1.0

Use `references/index.md` as the primary instruction index for this package.

## Execution Contract

1. Load package-specific guidance from `references/index.md`.
2. Apply the package strategy to the current repository context using Codemod CLI commands.
3. Report what changed, what was skipped, and any manual follow-ups.
