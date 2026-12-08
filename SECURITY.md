# Security Policy

## Scope & Trust Boundaries

Ashen Isles · CodeArena is designed for **local single-user execution (`127.0.0.1`)** and **100% client-side static hosting (GitHub Pages Web Workers)**.

- **Bot Execution Sandbox (`server/sandbox.js`)**: Uses Node.js `node:vm` inside worker threads with execution timeouts and `codeGeneration: { strings: false, wasm: false }`. **Important**: `node:vm` is *not* a hard OS security boundary against malicious untrusted code from the public internet. Do **not** expose the Node.js server directly to untrusted multi-tenant public traffic without adding OS/container/V8-isolate sandboxing (or use the static browser edition built by `pages/build.js`, where all code executes inside the user's own browser sandbox).
- **API Keys**: Model API keys are stored only in local `.env` or `data/providers.json` (both gitignored) and are never committed to the repository.

## Reporting a Vulnerability

If you discover a security issue, please avoid posting exploit details publicly in an issue. Contact the repository maintainer privately via GitHub Security Advisories (or direct message) with reproduction steps and impact details.
