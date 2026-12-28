# Security Policy

## Supported versions

Security fixes are applied to the latest maintained release. Users should update to the latest release before reporting a vulnerability.

## Reporting a vulnerability

Please do not report exploitable vulnerabilities in public GitHub issues.

Use GitHub's **Report a vulnerability** feature in the repository's Security tab (private vulnerability reporting / GitHub Security Advisories). Include:
- A clear description and impact
- Affected version and operating system
- Reproduction steps or a proof of concept that does not expose real credentials or user data
- Any suggested mitigation

We will acknowledge reports as soon as reasonably possible and coordinate a fix and disclosure timeline with the reporter.

## Sensitive data

Never attach real API tokens, passwords, private keys, certificates containing private material, production payloads or customer information to issues, pull requests or logs.

## Security design notes

- TLS certificate verification should remain enabled unless a controlled test explicitly requires otherwise.
- Do not commit `.env` files, private keys, credential exports or production collections.
- Imported scripts and collections should be treated as untrusted input.
- Load testing should only target systems for which the operator has authorization.
