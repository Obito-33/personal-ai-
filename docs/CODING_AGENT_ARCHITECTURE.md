# JESUSTYSON AI CODER architecture

## Repository audit

The existing worker.js and main chat UI are the original personal assistant. They remain separate and unchanged.

The coding workspace frontend is served from GitHub Pages, while the API runs on a separate Cloudflare Worker origin. The browser uses credentialed CORS and a Secure, HttpOnly, SameSite=None session cookie; browsers that block third-party cookies may prevent sign-in.

## Implemented foundation

- Google OAuth login is implemented in source and restricted to one configured, verified email; GitHub OAuth (read:user only) remains a fallback.
- Both OAuth flows use random one-time state stored as a hash in D1, matched against a short-lived HttpOnly cookie, and consumed once.
- OAuth access tokens are not persisted. Google user profile is fetched over HTTPS; the configured email must be verified and match exactly.
- The GitHub fallback admits only `Obito-33`; the Google allowlist maps its one verified user to the single authorized application session.
- Session cookie is Secure, HttpOnly, SameSite=Lax, host-only, and expires after seven days. D1 stores only a SHA-256 session hash.
- GitHub App installation tokens authorize repository reads; private repositories work when installed and permitted.
- Repository URL and file path parsers reject alternate hosts, credentials, query parameters, nested repository URLs, path traversal, and malformed names.
- Inspection returns the default branch SHA and up to 2,000 file paths.
- D1 stores task state, user prompts, plan output, events, sessions, OAuth states, rate limits, and audit records.
- Cloudflare Queues decouple task planning from the browser request. Task polling/history resumes after refresh; failed tasks can be retried and queued/planning tasks can be cancelled.
- The model defaults to `@cf/google/gemma-4-26b-a4b-it`. Inference requires the owner to confirm the Workers Free plan and atomically reserves a conservative estimated 7,000 Neurons/day in D1. If the plan is unconfirmed, D1 is unavailable, or the budget is exhausted, inference fails closed.
- During planning the model can request at most eight small file reads, within a 100 KB content budget. Repository material is treated as untrusted tool output.
- After the owner explicitly starts implementation, the model can create/replace files and propose deletion or rename operations, up to 20 bounded UTF-8 changes and 400 KB aggregate, in a task-scoped D1 workspace. The UI shows line diffs and allows revisions. Changes remain isolated until explicit commit approval.
- Model tools do not include command execution, commit, push, or deployment. Repository code must not be executed in the Worker.
- External metered providers and non-allowlisted models require an explicit ALLOW_METERED_AI=true setting.
- D1-backed rate limits, same-origin write checks, request size limits, audit events, and scheduled session/state cleanup are enabled.

## Current API

- GET /health
- GET /auth/github
- GET /auth/callback
- GET /auth/google
- GET /auth/google/callback
- POST /auth/logout
- GET /api/me
- GET /api/repositories
- POST /api/repositories/inspect
- GET /api/tasks
- GET /api/conversations
- PUT /api/conversations
- DELETE /api/conversations/{id}
- POST /api/tasks
- GET /api/tasks/{id}
- POST /api/tasks/{id}/retry
- POST /api/tasks/{id}/cancel
- POST /api/tasks/{id}/implement
- POST /api/tasks/{id}/approve-commit
- PATCH /api/tasks/{id}/changes

Task creation snapshots the selected repository's main SHA. Planning checks that main still points to the same SHA and fails safely if it changed. Tasks are isolated to their creating GitHub user ID. Repository lists are bounded to GitHub's first 100 results and inspection paths to 2,000.

## Free-tier assessment checked 2026-12-10

- Workers Free: 100,000 requests/day, 10 ms CPU/request, 128 MB memory, 50 subrequests/request. Static assets are served through Worker assets.
- D1 Free: 5 million rows read/day, 100,000 rows written/day, 5 GB total storage.
- Workers AI: 10,000 Neurons/day free allocation. The default model is currently listed as available on Workers Free. This app caps estimated use at 7,000 Neurons/day and requires an explicit account-owner confirmation of the Workers Free plan. The app cannot see other account workloads; do not enable inference on a Paid plan without explicit approval.
- Queues Free: 10,000 daily operations, 24-hour message retention. Typical delivery costs a write, read, and delete, so the operational allowance can process fewer than 10,000 messages/day.
- GitHub App installation token: minimum 5,000 REST requests/hour, subject to secondary limits.
- Containers do not have a Free plan. GitHub Actions hosted runner usage is free for public repositories; private repository costs depend on the account allowance and may become billable.

These account limits may change and are shared with other applications. Daily quotas reset at 00:00 UTC.

Official sources:
- Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- D1 pricing: https://developers.cloudflare.com/d1/platform/pricing/
- Workers AI pricing and model access: https://developers.cloudflare.com/workers-ai/platform/pricing/
- Queues pricing: https://developers.cloudflare.com/queues/platform/pricing/
- Queues configuration: https://developers.cloudflare.com/queues/configuration/configure-queues/
- GitHub App rate limits: https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api
- GitHub Actions billing: https://docs.github.com/en/actions/concepts/billing-and-usage

## Remaining phases

1. Stream task progress and completed model responses through a durable event channel.
2. Add test/build execution in a disposable runner, with no production secrets, CPU/time/memory limits, network restrictions, and an explicit no-charge gate.
3. Persist runner stdout/stderr, exit codes, and resumable job state.
4. Add optional deployment support with a separate approval gate and platform status verification.
5. Complete browser-based desktop/mobile UI and live Google OAuth verification after credentials are configured.

Conversation history is stored locally first. When signed in, each browser syncs bounded conversation records to D1, scoped by the authenticated user ID. Conversation bodies are limited to 80 KB of UTF-8 message text and 50 records per account. There is no cross-account sharing endpoint.

The commit endpoint is enabled only after an explicit owner approval in the UI. It writes a Git commit on the existing main branch using the pinned base SHA, rejects stale bases/non-fast-forward updates, and verifies the commit and every changed file SHA. The pending-change workspace remains separate until that action. No code execution or deployment endpoint is enabled yet. Do not describe the current product slice as complete.

## Production setup checklist

- Create Google and fallback GitHub OAuth Apps, and a GitHub App; configure the single-user allowlists and least-privilege installation access. Grant Contents read/write only to selected repositories for the approval-gated commit endpoint.
- Create D1; set the database ID and exact HTTPS APP_ORIGIN.
- Create the primary Queue; the DLQ is named in Wrangler configuration.
- Set Google/GitHub OAuth credentials, authorized Google email, App ID, and App private key as Worker secrets.
- Confirm the Cloudflare account uses Workers Free before setting `WORKERS_AI_FREE_PLAN_CONFIRMED=true`; leave `ALLOW_METERED_AI` unset.
- Apply D1 migrations and review logs/retention.
- Keep ALLOW_METERED_AI unset or false. Review the published model allowlist before changing it.
- Install the GitHub App only on repositories the owner intends to inspect.
- Do not deploy until the account owner explicitly approves.

## Security boundaries

Never trust an identity supplied by the browser. The server verifies Google or GitHub OAuth callbacks and checks the configured Google email or hard-coded `Obito-33` allowlist before issuing a hashed session. Repository contents and model tool output are untrusted data. Planning is read-only; implementation writes only into the task-scoped D1 workspace. Repository code must not be executed in the Worker. Never expose OAuth secrets, GitHub App keys, model provider keys, or production secrets to repository files or any future runner.
