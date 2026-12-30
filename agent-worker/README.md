# JESUSTYSON AI CODER — backend foundation

A separate Cloudflare Worker API for the GitHub Pages coding workspace. The frontend stays on https://obito-33.github.io/personal-ai-/ and the API runs on its own workers.dev host. It does not replace or deploy the existing chat Worker.

## Implemented

- Google OAuth sign-in restricted to one verified email, plus GitHub OAuth fallback; both use one-time state validation and a seven-day HttpOnly session.
- Server-side allowlist enforcement for the single authorized account, Obito-33.
- Session hashes, OAuth state, audit events, and rate limits stored in D1.
- GitHub App installation tokens for repository access. OAuth tokens are used only to verify account identity and are never stored.
- Repository listing, URL validation, recursive tree inspection, and bounded UTF-8 file reads.
- Persistent task records, resumable task history, task cancellation/retry, a Cloudflare Queue consumer, and authenticated SSE progress streaming with monotonic event cursors.
- Provider-neutral model adapter. Workers AI is the default; planning and implementation can only read selected repository files. After the owner starts implementation, the agent may create or replace up to 20 text files and propose deletions or renames in a persistent, task-scoped D1 workspace (maximum 400 KB total). The UI shows line-level additions and removals and lets the owner revise pending create/update files in place; all changes remain pending until explicit commit approval.
- Strict origin checks, bounded request bodies/file reads, prompt-injection boundaries, and GitHub rate-limit reporting.
- Scheduled cleanup for expired sessions and old audit records.
- Tests for allowlisting, request/origin checks, path traversal, model cost guards, workspace assets, PWA manifest/service-worker integrity, and byte-identical root/Worker frontend assets.

The repository also includes `.github/workflows/coding-agent-ci.yml`, which checks the coding-agent source syntax and runs its own unit tests on changes. This CI is not a test runner for arbitrary selected repositories. Latest CI run #137 passed 86/86 Worker tests and 5/5 root API tests; Worker deploy #107 and Pages deploy #247 also succeeded for commit `92884b52004d5d86900ab5f379fb5bb531ff20a7`.

## Not implemented yet

The owner can approve a reviewed commit to main. The backend records the approval, creates the Git tree/commit against the pinned base SHA, updates main without force, and verifies the resulting commit and changed file SHAs. The owner must install the GitHub App with Contents: read and write for this endpoint to work. The agent can propose deletion and rename operations, and the UI renders line-level diffs and supports owner edits before approval. It still cannot run tests/builds for selected projects, execute repository code, or deploy. There is no isolated code runner. The existing root worker.js remains unchanged.

## Task progress API

- `GET /api/tasks/{id}/events` streams task events as authenticated Server-Sent Events.
- Event IDs use monotonic SQLite row IDs. Reconnects resume from the browser's `Last-Event-ID` header or an explicit `after` cursor.
- Each connection is bounded to 45 seconds; clients reconnect automatically. Task progress reads use a separate hourly rate budget.
- Task records and events remain scoped to the authenticated owner. The coding workspace uses the stream and falls back to slower status polling when EventSource is unavailable.
- `POST /api/chat/stream` sends authenticated assistant text deltas as SSE. Workers AI and OpenAI-compatible event streams are parsed; tool-call fragments are assembled before tool dispatch; the browser renders text incrementally and retains a JSON-route fallback for older API/browser support. Client disconnects cancel the provider stream; pre-aborted requests do not leak reader locks.
- This is model response streaming, distinct from the task-progress stream above. It is not a promise of unlimited inference; existing daily free-AI budget guards still apply.

## Free-first configuration

Current published Cloudflare Free limits checked 2026-12-09: Workers 100,000 requests/day, 10 ms CPU per request, and 50 subrequests per invocation; D1 5 million rows read/day, 100,000 rows written/day, and 5 GB total; Workers AI 10,000 Neurons/day; Queues 10,000 operations/day and 24-hour message retention. These are account-shared limits. When a quota is exhausted, work can stop until the next reset.

The source default is `@cf/google/gemma-4-26b-a4b-it`. Cloudflare currently lists it as available on Workers Free, with a shared 10,000-Neuron daily allocation. Source calls fail closed until `WORKERS_AI_FREE_PLAN_CONFIRMED=true` is configured after verifying that the account uses Workers Free. D1 also reserves a conservative 7,000 estimated Neurons/day for this app, leaving headroom for tokenizer-estimation error and other account usage. Unknown models and external metered providers are blocked unless `ALLOW_METERED_AI=true` is explicitly set. Do not set that flag without reviewing and approving charges. A paid Workers account or unrelated account usage can still affect billing; this application cannot inspect the account plan or usage consumed by other apps. Cloudflare documents model access and limits at https://developers.cloudflare.com/workers-ai/platform/pricing/ and https://developers.cloudflare.com/changelog/post/2026-07-28-models-require-workers-paid/.

No code execution provider is selected. Cloudflare Containers have no Free plan. GitHub-hosted runners are free for public repositories, while private-repository usage depends on included account minutes and storage and can become billable. A runner must not launch until its exact cost policy and isolation controls are implemented.

## Automated deployment

The repository includes `.github/workflows/deploy-coding-agent.yml`. It runs the agent syntax checks and unit tests, applies the existing D1 migrations remotely, and deploys the Worker when code under `agent-worker/` is pushed to `main`. It can also be started manually from GitHub Actions.

Before enabling it, add these two repository Actions secrets:

- `CLOUDFLARE_API_TOKEN`: a Cloudflare API token scoped to the account with permission to deploy Workers and manage the target D1 database.
- `CLOUDFLARE_ACCOUNT_ID`: the Cloudflare account ID that owns the Worker and D1 database.

The workflow deliberately fails before migration/deployment when either secret is missing. It does not create the Google OAuth App, GitHub OAuth App, GitHub App, Queue, or Worker secrets. Configure `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `AUTHORIZED_GOOGLE_EMAIL`, `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET`, `GITHUB_APP_ID`, and `GITHUB_APP_PRIVATE_KEY` as Worker secrets. `AUTHORIZED_GOOGLE_EMAIL` must be the exact Google account you control; Google sign-in is denied when it is missing or does not match. After verifying the account is on Workers Free, set `WORKERS_AI_FREE_PLAN_CONFIRMED=true` as a Wrangler variable. Keep `apiBaseUrl` pointed at the deployed Worker URL. Do not store credentials in frontend files.

## GitHub setup

1. Create a Google OAuth Web application. Add `https://<worker-host>/auth/google/callback` as an authorized redirect URI. Add the client ID and client secret to Worker secrets and set `AUTHORIZED_GOOGLE_EMAIL` to the one email allowed to sign in.
2. Create a GitHub OAuth App for the fallback sign-in. Callback: `https://<worker-host>/auth/callback`. Request `read:user` only.
3. Create a GitHub App and install it on repositories to use. Grant Metadata: read and Contents: read and write. Do not grant administration, Actions, or workflow write. Commits are created only after the owner approves the exact repository, main branch, message, and affected files in the workspace.
4. Set the OAuth client credentials and GitHub App ID/private key with Wrangler secrets. Use the GitHub App's downloaded RSA private key PEM; it is accepted in PKCS#1 or PKCS#8 form. Never place it in public files.
5. Create a Cloudflare D1 database and set its ID in wrangler.toml.
6. Create the task queue with `npx wrangler queues create jesustyson-agent-tasks`. Wrangler creates the dead-letter queue from the consumer configuration if missing.
7. Set FRONTEND_URL to the GitHub Pages project URL and set coding-config.js apiBaseUrl to the Worker URL. Configure both OAuth callbacks exactly as above.
8. Apply the D1 migrations and deploy the API Worker. The frontend and API use credentialed CORS; the session cookie is Secure and SameSite=None. Some browsers may block third-party cookies, so validate sign-in in the target browser.

Example setup commands:

- npx wrangler secret put GITHUB_OAUTH_CLIENT_ID
- npx wrangler secret put GITHUB_OAUTH_CLIENT_SECRET
- npx wrangler secret put GOOGLE_OAUTH_CLIENT_ID
- npx wrangler secret put GOOGLE_OAUTH_CLIENT_SECRET
- npx wrangler secret put AUTHORIZED_GOOGLE_EMAIL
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

The Worker was deployed successfully in run #108 for repository commit `7f9216da0584f14f7c8cf896f1c791449e1c07f8`; D1 migration and deployed `/health` checks passed. CI run #138 also passed (86/86 Worker tests and 5/5 root API tests). GitHub Pages deployment run #253 succeeded for the documentation update. Documentation-only commits after that code commit do not trigger a Worker deployment. Re-check GitHub Actions after every future source change.
