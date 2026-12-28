# Contributing to Wirebench

Thank you for considering a contribution.

## Before opening an issue

- Search existing issues first.
- Use the Bug Report or Feature Request form.
- Never include access tokens, passwords, private keys, production payloads or customer data.
- Include OS, Wirebench version, Rust version and Bun version when reporting build problems.

## Development setup

1. Install Bun, Rust stable and the platform prerequisites described in `README.md`.
2. Run `bun install` from the repository root.
3. Open the project in your editor.

## Validation

Run these checks before opening a pull request:

```powershell
bun run typecheck
bun run build
cargo check --manifest-path .\src-tauri\Cargo.toml
```

For Windows packaging, run:

```powershell
bun run tauri:build
```

## Pull requests

- Keep pull requests focused.
- Explain the problem and the behavior change.
- Add or update documentation for user-visible changes.
- Include manual test steps and screenshots for UI changes.
- Do not commit `node_modules`, `dist`, `src-tauri/target`, installers, `.env` files or secrets.
- Commit `bun.lock` when dependency versions change.
- Keep package, Cargo and Tauri versions synchronized for release commits.

## Protocol changes

For protocol-engine changes, document:
- Protocol version and transport affected
- TLS/authentication behavior
- Timeout and cancellation behavior
- Streaming behavior
- A reproducible test case
