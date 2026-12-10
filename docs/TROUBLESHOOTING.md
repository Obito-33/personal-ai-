# Troubleshooting

## The page loads but cannot connect

- Confirm `apiBaseUrl` in `agent-worker/public/coding-config.js` points to the deployed Worker and that GitHub Pages has the matching frontend files.
- Open `<Worker URL>/health`; expect JSON with `ok: true` and service `jesustyson-coding-agent-api`.
- Check the browser console for CORS or cookie errors. `FRONTEND_URL` must match the Pages origin. The session cookie is Secure and cross-site; browser privacy settings may block it.

## Google sign-in is unavailable

- Confirm the latest Worker source is deployed.
- Configure `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, and `AUTHORIZED_GOOGLE_EMAIL` as Worker secrets.
- Ensure Google Cloud Console has the exact `/auth/google/callback` redirect URI.
- Use the verified Google email configured in `AUTHORIZED_GOOGLE_EMAIL`. Another account is intentionally denied.

## GitHub repositories are missing

- Confirm the GitHub App is installed on the target account and selected repository.
- The App needs Metadata read permission. The owner must be `Obito-33`.
- A repository whose default branch is not `main` is rejected by design.

## Planning or editing fails

- Check Workers AI binding and daily allocation. The service does not silently switch to paid APIs.
- Check the task error and retry only after correcting transient setup or provider failures.
- Verify the task's pinned base SHA still matches `main`; otherwise create a fresh task.
- Queue processing is asynchronous. Reopen the task history to resume status polling after a refresh.

## Commit approval fails

- Confirm the GitHub App has Contents read/write permission for that repository.
- If GitHub reports a stale base, re-inspect the current `main` and create a new task.
- Check GitHub App installation and rate limits. The Worker does not force-push or bypass branch protection.

## Actions deployment fails

- `Run agent checks`: run `npm run check` and `npm test` from `agent-worker/` locally; ensure root Pages copies match Worker-served assets.
- `Verify Cloudflare deployment secrets`: configure `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` as repository Actions secrets.
- Migration/deploy errors: verify the token's Worker and D1 permissions, database ID, and Queue resources in `wrangler.toml`.
- Health-check errors: inspect the deployment URL and Worker logs; confirm `/health` returns the service JSON.

## No tests or builds run on the selected project

This is a known limitation. The current Worker never executes untrusted repository code. A separately isolated runner with strict time, memory, network, and cost controls has not been implemented.
