# JESUSTYSON GOLD AI

A private, single-user coding workspace for GitHub account `Obito-33`. The service plans and prepares reviewed file changes through a Cloudflare Worker, D1, Queues, Workers AI, and a least-privilege GitHub App.

## Current status

This is an integrated personal-assistant and coding-agent foundation, not an unrestricted autonomous device controller.

- Core chat, browser voice input/read-aloud, local and authenticated D1 conversation history, memory, reminders, bounded web search, FLUX image generation, PDF text extraction, screen analysis, and an installable PWA shell are implemented.
- The coding agent inspects GitHub repositories, plans against a pinned `main` SHA, prepares bounded multi-file changes, shows diffs, and commits only after explicit owner approval.
- D1-backed tasks/events, Queue processing, authenticated Server-Sent Events (SSE) for live task progress with reconnect/resume, rate limits, audit records, and scheduled cleanup are implemented.
- Google/GitHub OAuth handlers exist in source; real browser sign-in and provider credential configuration still require verification.
- Arbitrary repository code execution, isolated test/build runner, deployment integrations, native Android/Windows control, and push delivery are not implemented. Assistant response streaming is now implemented and deployed.

## Audit and verification

Audit refreshed 2026-12-30. The latest audited code commit is `92884b52004d5d86900ab5f379fb5bb531ff20a7` on `main`. Latest verification: Coding Agent CI run #138 passed 86/86 Worker tests and 5/5 root API tests; Worker deploy run #108 passed D1 migration and deployed `/health` (`ok:true`, `aiReady:true`); GitHub Pages deployment run #253 passed. The latest audit estimates the product at 68% complete against the broader requested scope; see [implementation status](docs/IMPLEMENTATION_STATUS.md) for feature-by-feature evidence and remaining blockers.

This verification does not mean Google sign-in, Android visual QA, native automation, arbitrary repository execution, or third-party deployment integrations have been completed. Workers AI and other free-tier quotas are finite and account-shared.

## Setup

- Installation, OAuth, GitHub App, D1, Queue, and deployment: [agent-worker/README.md](agent-worker/README.md)
- Environment variables and credentials: [docs/CONFIGURATION.md](docs/CONFIGURATION.md)
- User workflow: [docs/USER_GUIDE.md](docs/USER_GUIDE.md)
- Troubleshooting: [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md)
- Full feature audit and remaining work: [docs/IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md)
- Security boundaries and API architecture: [docs/CODING_AGENT_ARCHITECTURE.md](docs/CODING_AGENT_ARCHITECTURE.md)
- Guarded Cloudflare deployment workflow: [.github/workflows/deploy-coding-agent.yml](.github/workflows/deploy-coding-agent.yml)

## Local checks

Requires Node.js 20+:

```powershell
npm run check --prefix agent-worker
npm test --prefix agent-worker
node --test test
```

Never put OAuth credentials, GitHub App keys, or model API keys in public frontend files. Keep `ALLOW_METERED_AI` unset unless you explicitly approve a paid provider.

See [GOLD AI roadmap](docs/GOLD_AI_ROADMAP.md) for the current implementation audit and commands.
