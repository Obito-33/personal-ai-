# JESUSTYSON AI CODER — backend foundation

A separate Cloudflare Worker API for the GitHub Pages coding workspace. The frontend stays on https://obito-33.github.io/personal-ai-/ and the API runs on its own workers.dev host. It does not replace or deploy the existing chat Worker.

## Implemented

- GitHub OAuth sign-in with state validation and a seven-day HttpOnly session.
- Server-side allowlist enforcement for the single authorized account, Obito-33.
- Session hashes, OAuth state, audit events, and rate limits stored in D1.
- GitHub App installation tokens for repository access. OAuth tokens are used only to verify account identity and are never stored.
- Repository listing, URL validation, recursive tree inspection, and bounded UTF-8 file reads.
- Persistent task records, resumable task history, task cancellation/retry, and a Cloudflare Queue consumer.
- Provider-neutral model adapter. Workers AI is the default; planning and implementation can only read selected repository files. After the owner starts implementation, the agent may create or replace up to 20 text files and propose deletions or renames in a persistent, task-scoped D1 workspace (maximum 400 KB total). The UI shows line-level additions and removals and lets the owner revise pending create/update files in place; all changes remain pending until explicit commit approval.
- Strict origin checks, bounded request bodies/file reads, prompt-injection boundaries, and GitHub rate-limit reporting.
- Scheduled cleanup for expired sessions and old audit records.
- Tests for allowlisting, request/origin checks, path traversal, model cost guards, and workspace assets.

The repository also includes `.github/workflows/coding-agent-ci.yml`, which checks the coding-agent source syntax and runs its own unit tests on changes. This CI is not a test runner for arbitrary selected repositories.

## Not implemented yet

The owner can approve a reviewed commit to main. The backend records the approval, creates the Git tree/commit against the pinned base SHA, updates main without force, and verifies the resulting commit and changed file SHAs. The owner must install the GitHub App with Contents: read and write for this endpoint to work. The agent can propose deletion and rename operations, and the UI renders line-level diffs and supports owner edits before approval. It still cannot run tests/builds for selected projects, execute repository code, or deploy. There is no isolated code runner. The existing root worker.js remains unchanged.

## Free-first configuration

Current published Cloudflare Free limits checked 2026-12-09: Workers 100,000 requests/day, 10 ms CPU per request, and 50 subrequests per invocation; D1 5 million rows read/day, 100,000 rows written/day, and 5 GB total; Workers AI 10,000 Neurons/day; Queues 10,000 operations/day and 24-hour message retention. These are account-shared limits. When a quota is exhausted, work can stop until the next reset.

The default model is @cf/zai-org/glm-4.7-flash, which Cloudflare currently lists among models available on the Free plan. Other built-in free models are allowlisted in src/ai.js. Unknown models and external metered providers are blocked unless ALLOW_METERED_AI is explicitly set to true. Review current provider prices before opting in.

No code execution provider is selected. Cloudflare Containers have no Free plan. GitHub-hosted runners are free for public repositories, while private-repository usage depends on included account minutes and storage and can become billable. A runner must not launch until its exact cost policy and isolation controls are implemented.

## Automated deployment

The repository includes `.github/workflows/deploy-coding-agent.yml`. It runs the agent syntax checks and unit tests, applies the existing D1 migrations remotely, and deploys the Worker when code under `agent-worker/` is pushed to `main`. It can also be started manually from GitHub Actions.

Before enabling it, add these two repository Actions secrets:

- `CLOUDFLARE_API_TOKEN`: a Cloudflare API token scoped to the account with permission to deploy Workers and manage the target D1 database.
- `CLOUDFLARE_ACCOUNT_ID`: the Cloudflare account ID that owns the Worker and D1 database.

The workflow deliberately fails before migration/deployment when either secret is missing. It does not create the GitHub OAuth App, GitHub App, Queue, or Worker secrets. Configure `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET`, `GITHUB_APP_ID`, and `GITHUB_APP_PRIVATE_KEY` as Worker secrets separately. Keep `apiBaseUrl` in the public frontend config blank until the Worker has a real deployed URL; then set it to that URL in a separate frontend commit. Do not store credentials in frontend files.

## GitHub setup

1. Create a GitHub OAuth App used only for identity. Callback: https://<worker-host>/auth/callback. Request read:user only.
2. Create a GitHub App and install it only on repositories to use. Grant Metadata: read and Contents: read and write. Do not grant administration, Actions, or workflow write. The app only commits task changes after the owner explicitly approves the exact repository, main branch, message, and affected files in the workspace.
3. Set the OAuth client ID/secret and App ID/private key with Wrangler secrets. Use the GitHub App's downloaded RSA private key PEM; it is accepted in PKCS#1 or PKCS#8 form. Never place it in public files.
4. Create a Cloudflare D1 database and set its ID in wrangler.toml.
5. Create the task queue with npx wrangler queues create jesustyson-agent-tasks. Wrangler creates the dead-letter queue from the consumer configuration if missing.
6. Set FRONTEND_URL to the GitHub Pages project URL and set coding-config.js apiBaseUrl to the Worker URL. Configure the OAuth callback as https://<worker-host>/auth/callback.
7. Apply the D1 migrations and deploy the API Worker. The frontend and API use credentialed CORS; the session cookie is Secure and SameSite=None. Some browsers may block third-party cookies, so validate sign-in in the target browser.

Example setup commands:

- npx wrangler secret put GITHUB_OAUTH_CLIENT_ID
- npx wrangler secret put GITHUB_OAUTH_CLIENT_SECRET
- npx wrangler secret put GITHUB_APP_ID
- npx wrangler secret put GITHUB_APP_PRIVATE_KEY
- npx wrangler d1 migrations apply jesustyson-coding-agent --remote
- npx wrangler deploy

Optional provider credentials stay server side. Do not configure a metered provider unless you also explicitly enable ALLOW_METERED_AI after reviewing its current price.

## Local validation

Requires Node.js 20+:

- node --test
- node --check src/index.js
- npx wrangler dev after preparing a local D1 binding and .dev.vars

The Worker has not been deployed by this project increment. CI status should be checked in GitHub Actions after each change.
