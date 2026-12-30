# JESUSTYSON GOLD AI

A private, single-user coding workspace for GitHub account `Obito-33`. The service plans and prepares reviewed file changes through a Cloudflare Worker, D1, Queues, Workers AI, and a least-privilege GitHub App.

## Current status

This is an integrated personal-assistant and coding-agent foundation, not an unrestricted autonomous device controller.

- The agent inspects repositories whose default branch is `main`, reads bounded text files, produces a model-generated plan, prepares up to 20 file changes, supports create/update/delete/rename proposals, and displays line diffs.
- Pending files can be revised in the UI. Nothing is written to GitHub until the owner reviews the changes and approves a commit to the pinned `main` SHA.
- The commit API writes to `main` without force, verifies the commit and file SHAs, and rejects a stale base.
- D1 and Queues persist and process tasks. Model inference defaults to the Cloudflare Workers AI Gemma model; unapproved metered providers are blocked.
- Authenticated D1-backed personal memory and reminders are available through slash commands and GOLD's bounded tool calling: it can save an explicitly requested memory, list memories/reminders, and create a clearly requested reminder with an unambiguous date/time. A user-selected screen share can be analyzed by Gemma 4 for visual guidance; it does not control the device. Web search and FLUX image generation are server-routed with per-user daily limits. PDF text extraction is available in supported browsers.\n- An installable PWA shell supports Android and Windows browsers; device-wide automation still requires a trusted native companion.\n- The workspace has local-first conversation history with optional authenticated D1 sync, rename/delete/search, Markdown and code rendering, copy buttons, and bounded text-file attachments.
- Google OAuth start/callback and one-user verified-email checks are implemented and deployed. The live `/auth/google` route currently returns HTTP 503 because OAuth credentials/authorized email are not configured.
- The deployed main branch contains the Chat UI, Google OAuth foundation, free-plan AI guard, D1-backed task workflow, bounded web research, and authenticated personal memory/reminder tool calling. A separate isolated test/build runner and token-by-token AI streaming are not implemented; repository code is never executed in the production Worker.

## Audit and verification

The original failing commit was `8cf70a9eb167d283c72c61d1c5c6eb6c08920d61`. Its asset-sync test failed because `agent-worker/public/coding.html` diverged from the GitHub Pages copy. The fix was committed and deployed as `6f7b9159334276444b79c62c9569cd63bd864862` on `main`. CI, D1 migrations, Worker deployment, API health, and Pages deployment all passed for that commit. This checkout contains additional conversation persistence and progress-display work that still needs review and deployment.

The failed job log download endpoint returned GitHub API HTTP 403 (“Must have admin rights to Repository”). The failed job metadata identifies `Run agent checks` as the failed step; the same failure was reproduced locally, and the exact failing assertion was `deployed Worker assets match the reviewed coding workspace files` for `coding.html`.

Latest verified public checks for `6f7b915`: API health HTTP 200 with `aiReady:false`; Pages home and coding page HTTP 200 with the new chat and attachment controls. The live model is configured as Gemma 4, but inference is blocked until the owner confirms the Cloudflare Workers Free plan. Google OAuth returns HTTP 503 until credentials are configured. Current local checks pass 47 Worker tests and 5 root tests. A browser-based mobile visual review remains unavailable in this session.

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
\n\nSee [GOLD AI roadmap](docs/GOLD_AI_ROADMAP.md) for the current implementation audit and commands.\n