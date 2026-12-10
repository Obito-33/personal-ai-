# Implementation status

Audit refreshed 2026-12-10. Deployed baseline: `main` at `6f7b9159334276444b79c62c9569cd63bd864862`. This checkout has further uncommitted work on the same `main` branch.

| Area | Status | Evidence and remaining work |
| --- | --- | --- |
| Branch and user work | Verified | Only `main` is used. No existing user changes are discarded. Current follow-up changes are uncommitted. |
| Original CI failure | Fixed and deployed | The Pages and Worker copies of `coding.html` diverged. Asset-sync check failed. Commit `6f7b915` synchronized the frontend; its CI passed. |
| CI and tests | Passing locally | Worker syntax checks pass; Worker tests pass 47/47; root API tests pass 5/5. CI workflow now includes root tests. |
| Public deployment | Verified for `6f7b915` | CI, remote D1 migrations, Worker deploy, deployed API health, and Pages build all passed. Public API and both Pages routes returned HTTP 200. Current uncommitted D1 conversation migration has not been deployed. |
| Frontend | Partial | Responsive ChatGPT-style UI, model/readiness display, local chat history, search/rename/delete, Markdown/code blocks, copy, small text attachments, and task progress history. Chats sync to D1 after sign-in in the current checkout. Browser visual/mobile QA has not been completed. |
| Authentication | Backend deployed, credentials pending | Live `/auth/google` returns HTTP 503 with a clear missing-configuration message. Google OAuth validates one-time state, verified email, and the configured allowlist. Live login needs the owner’s OAuth client credentials and a browser sign-in test. |
| Repository permissions | Implemented in source | GitHub App installation tokens, repository inspection, bounded reads, private access, and URL/path checks. The owner must install the App on repositories. |
| Coding agent | Partial | Plans against `main`, reads bounded source files, proposes create/update/delete/rename changes, offers line diffs and revisions, and commits only after approval against a pinned SHA. Model output is not token-streamed. |
| Conversation and task persistence | Partial | Tasks and task events are in D1. New code adds owner-scoped conversation sync and a migration; it awaits deployment. Existing browser-local conversations remain available. |
| Execution runner | Missing by design | No safe isolated runner is configured. The Worker does not execute repository code. Current Cloudflare setup does not provide a disposable, network-restricted runner with enforceable memory/CPU limits. Adding an ordinary hosted CI job would execute untrusted code with network access and is not an adequate sandbox. |
| Deployment integrations | Missing | No project deployment action is implemented. |
| Documentation | Updated | Setup, credentials, user guide, troubleshooting, architecture, and this status report describe the implementation and blockers. |

## Overall estimate

Approximately **55% complete** against the requested product. Core repository inspection, model planning, proposed multi-file changes, diff review, and approval-gated pushes to `main` are implemented. Authentication still needs live credentials and testing; code execution needs a separately provisioned secure runner; streaming and deployment integrations are not implemented.

## Tests run in this checkout

- `npm run check --prefix agent-worker`: passed.
- `npm test --prefix agent-worker`: passed, 47/47.
- `node --test test`: passed, 5/5.
- `git diff --check`: passed (line-ending conversion warnings only).
- All D1 migration SQL files parsed and applied to an in-memory SQLite database.
- Public deployment checks correspond to deployed commit `6f7b915`, not the current uncommitted changes.

## Required owner actions

1. Configure Google OAuth client ID/secret and `AUTHORIZED_GOOGLE_EMAIL` as Worker secrets; add the exact callback URL in Google Cloud Console and test login.
2. Configure GitHub App ID/private key and install the App on intended repositories with Metadata read and Contents read/write. Configure fallback GitHub OAuth secrets only if that login option is wanted.
3. Confirm the Cloudflare account plan before enabling Workers AI inference; do not set the free-plan confirmation on a paid account.
4. Review and approve the current follow-up diff before it is committed or pushed to `main`. The deploy workflow will apply migration `0005_conversations.sql` after the push.
5. Decide/provision a dedicated no-secret, network-restricted ephemeral runner if repository tests/builds must execute. Do not execute untrusted code inside the production Worker.

No current follow-up commit or push has been made. Do not describe Google login as live until credentials are configured and a real sign-in succeeds. Do not describe arbitrary repository test execution as supported.
