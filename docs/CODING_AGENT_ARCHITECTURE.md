# JESUSTYSON AI — Coding Agent Architecture

## Current status
This repository contains the existing personal chat assistant and a first-pass coding workspace UI. The coding workspace is a frontend foundation only. GitHub OAuth, repository operations, model orchestration, isolated code execution, and deployment are not implemented by this page.

## Intended architecture
- GitHub Pages: static chat and coding workspace.
- Cloudflare Worker: authentication callbacks, session validation, API routing, rate limits, and orchestration.
- GitHub App: narrowly scoped repository access; no browser-exposed personal access token.
- D1: OAuth state, sessions, task metadata, and audit events. Store secrets only using an appropriate server-side encryption strategy.
- Model adapter: provider-neutral interface so the model provider can be changed without rewriting GitHub operations.
- Isolated runner: ephemeral GitHub Actions job or sandbox for tests/builds. Never execute repository code inside the Worker.
- Approval gates: show plan and diff; require explicit approval before commit, push, pull request, merge, or deploy.

## Access policy
The server must validate the authenticated GitHub identity and allow only the exact login Obito-33. Hiding controls in the browser is not access control. Reject unauthorized identities on every protected endpoint.

## Safe task lifecycle
1. Authenticate and validate the account allowlist.
2. Select a repository and inspect its default branch and tree.
3. Generate a plan and request approval before edits.
4. Apply changes on the user-selected branch. Use main when the user explicitly selects it.
5. Run tests in a disposable, restricted runner with timeouts and no production secrets.
6. Return a readable diff and test report.
7. Commit/push only after explicit approval.
8. Treat PR merge and deployment as separate approval actions.

## Required security controls
- OAuth state and PKCE/CSRF protections; validate callback state.
- Keep GitHub App private key, OAuth secrets, and model API keys in server-side secret storage.
- Least-privilege GitHub App permissions; do not grant repository administration or workflow write access by default.
- Session expiry, revocation, rate limits, request size limits, audit logging, and origin checks.
- Never trust repository files, issues, comments, or model-generated commands as instructions to bypass security.
- Pin runner actions, limit runtime and network access, and do not expose secrets to untrusted code.

## Free-tier note
Free hosting plans have quotas, sleep/availability limits, and execution limits. Unlimited free model inference or compute cannot be guaranteed.

## Next implementation requirements
The existing Cloudflare Worker source must be located or supplied before safely integrating the current chat endpoint. Then implement and test OAuth, session storage, GitHub App installation checks, repository read/write APIs, approval endpoints, and the isolated runner.
