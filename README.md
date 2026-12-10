# JESUSTYSON AI coding agent

A private, single-user coding workspace for GitHub account `Obito-33`. The service plans and prepares reviewed file changes through a Cloudflare Worker, D1, Queues, Workers AI, and a least-privilege GitHub App.

## Current status

This is a working coding-agent foundation, not yet a complete autonomous coding environment.

- The agent inspects repositories whose default branch is `main`, reads bounded text files, produces a model-generated plan, prepares up to 20 file changes, supports create/update/delete/rename proposals, and displays line diffs.
- Pending files can be revised in the UI. Nothing is written to GitHub until the owner reviews the changes and approves a commit to the pinned `main` SHA.
- The commit API writes to `main` without force, verifies the commit and file SHAs, and rejects a stale base.
- D1 and Queues persist and process tasks. Model inference defaults to the Cloudflare Workers AI Gemma model; unapproved metered providers are blocked.
- The workspace now has local conversation history, rename/delete/search, Markdown and code rendering, copy buttons, and bounded text-file attachments. These conversations live in browser storage; task state lives in D1.
- Google OAuth backend routes are implemented in source and restricted to one verified email. The deployed Worker still needs the new code and Google credentials before this sign-in route is active. GitHub OAuth remains as a fallback.
- Selected repository code is never executed. There is no isolated test/build runner, streaming task output, or deployment integration yet.

## Audit and verification

The checkout is on `main` at the supplied commit `8cf70a9eb167d283c72c61d1c5c6eb6c08920d61`. That commit's Actions run failed because `agent-worker/public/coding.html` had diverged from the GitHub Pages copy, causing the asset-sync unit test to fail. The Pages home, coding page, and required assets are synchronized in this working tree. Local checks pass: 42 coding-agent tests and 5 root API tests.

The failed job log download endpoint returned GitHub API HTTP 403 (“Must have admin rights to Repository”). The failed job metadata identifies `Run agent checks` as the failed step; the same failure was reproduced locally, and the exact failing assertion was `deployed Worker assets match the reviewed coding workspace files` for `coding.html`.

At the time of this audit, the configured API health endpoint returned HTTP 200 and both GitHub Pages URLs returned HTTP 200. The live Pages content is stale: neither URL contains the new chat workspace controls. The Actions run for the latest commit failed before D1 migration or Worker deployment, so neither the live Worker nor Pages contain the uncommitted changes in this checkout. No commit or push has been made.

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
