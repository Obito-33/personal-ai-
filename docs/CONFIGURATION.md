# Installation and environment configuration

## Public endpoints

- GitHub Pages frontend: `https://obito-33.github.io/personal-ai-/coding.html`
- Configured Worker API: `https://jesustyson-coding-agent-api.jamaltyson378.workers.dev`
- Health check: append `/health` to the Worker URL.

The public `apiBaseUrl` in `agent-worker/public/coding-config.js` must match the deployed Worker URL. It is not a secret. `FRONTEND_URL` in `agent-worker/wrangler.toml` must be the exact GitHub Pages origin, including the project path used for redirects; CORS compares its origin.

## Credentials and settings

| Name | Where to configure | Purpose |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | GitHub Actions repository secret | Deploy Worker and manage the configured D1 database. |
| `CLOUDFLARE_ACCOUNT_ID` | GitHub Actions repository secret | Cloudflare account used by deployment. |
| `GOOGLE_OAUTH_CLIENT_ID` | Cloudflare Worker secret | Google login client. |
| `GOOGLE_OAUTH_CLIENT_SECRET` | Cloudflare Worker secret | Google login client secret. |
| `AUTHORIZED_GOOGLE_EMAIL` | Cloudflare Worker secret | The one verified Google email allowed to create a session. Choose the account you control. |
| `GITHUB_OAUTH_CLIENT_ID` | Cloudflare Worker secret | GitHub OAuth fallback sign-in. |
| `GITHUB_OAUTH_CLIENT_SECRET` | Cloudflare Worker secret | GitHub OAuth fallback secret. |
| `GITHUB_APP_ID` | Cloudflare Worker secret | Repository access through the GitHub App. |
| `GITHUB_APP_PRIVATE_KEY` | Cloudflare Worker secret | GitHub App signing key in PEM format. |
| `FRONTEND_URL` | Wrangler variable | Allowed frontend origin and OAuth redirect destination. |
| `AI_PROVIDER` | Wrangler variable | Keep `workers-ai` for the free-first default. |
| `MODEL_NAME` | Optional Worker variable | Must be on the reviewed free-model allowlist unless metered AI is explicitly enabled. |
| `WORKERS_AI_FREE_PLAN_CONFIRMED` | Wrangler variable | Must be `true` only after verifying the account uses Workers Free. Inference fails closed otherwise. |
| `ALLOW_METERED_AI` | Do not set by default | If set to `true`, permits model providers that may charge. This project does not enable it. |

Secrets are never placed in `coding-config.js`, HTML, or other Pages assets. `agent-worker/.env.example` contains blank local placeholders only.

## No-charge AI guard

Cloudflare Workers AI has a shared 10,000-Neuron daily free allocation. Inference is disabled unless the account owner confirms the Workers Free plan. Each request also atomically reserves estimated usage against a 7,000-Neuron daily app limit in D1, counting every UTF-8 input byte as a token and reserving the full output limit. This is intentionally conservative. The app cannot see usage from other applications on the account, so do not enable the confirmation variable on a Workers Paid account. Recheck [current Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) before configuration.

The latest verified Worker deployment (run #108, repository code commit `92884b52004d5d86900ab5f379fb5bb531ff20a7`) returned `/health` with `aiReady:true`. This confirms the deployed Worker reports its AI binding/configuration ready; it does not prove unlimited usage or independently verify the Cloudflare account's billing plan. Keep `ALLOW_METERED_AI` unset. Re-check the account plan and current Cloudflare limits before changing AI configuration.

## Google OAuth

1. In Google Cloud Console, create an OAuth client of type **Web application**.
2. Add the Worker callback URI: `https://jesustyson-coding-agent-api.jamaltyson378.workers.dev/auth/google/callback`.
3. Set the client ID and secret as Worker secrets with `npx wrangler secret put GOOGLE_OAUTH_CLIENT_ID` and `npx wrangler secret put GOOGLE_OAUTH_CLIENT_SECRET`.
4. Set `AUTHORIZED_GOOGLE_EMAIL` to the exact email that should be allowed to sign in.
5. Deploy the updated Worker, then test login in the target browser.

The Google route checks one-time OAuth state, fetches the authenticated Google user profile over HTTPS, requires a verified email, and compares it with the configured allowlist. The route is deployed, but its live status currently returns HTTP 503 because credentials and the allowlisted email are not configured. GitHub OAuth remains a fallback.

## GitHub OAuth and GitHub App

Create a GitHub OAuth App for fallback identity sign-in. Its callback is `https://jesustyson-coding-agent-api.jamaltyson378.workers.dev/auth/callback`; request only `read:user`.

Create a separate GitHub App and install it only on repositories the owner intends to use. Grant repository Metadata read and Contents read/write. Do not grant administration, Actions, or workflow permissions. Configure the App ID and PEM private key as Worker secrets. Repository reads use installation tokens; the OAuth token is not stored. Commit writes occur only after explicit approval in the task review UI.

## Cloudflare deployment

The repository already declares a D1 database, a Queue, Workers AI, scheduled cleanup, and static assets in `agent-worker/wrangler.toml`. Review those bindings before changing account resources. Set the GitHub Actions secrets above, then a push to `main` that touches `agent-worker/` runs Worker and root tests, applies D1 migrations, deploys the Worker, and checks `/health`. The workflow fails before migration if either Cloudflare Actions secret is missing. Migration `0005_conversations.sql` adds authenticated conversation sync.

For manual setup or recovery, from `agent-worker/`:

```powershell
npx wrangler d1 migrations apply jesustyson-coding-agent --remote
npx wrangler deploy
npx wrangler secret put GOOGLE_OAUTH_CLIENT_ID
npx wrangler secret put GOOGLE_OAUTH_CLIENT_SECRET
npx wrangler secret put AUTHORIZED_GOOGLE_EMAIL
npx wrangler secret put GITHUB_OAUTH_CLIENT_ID
npx wrangler secret put GITHUB_OAUTH_CLIENT_SECRET
npx wrangler secret put GITHUB_APP_ID
npx wrangler secret put GITHUB_APP_PRIVATE_KEY
```

The latest verified deployed Worker code commit is `92884b52004d5d86900ab5f379fb5bb531ff20a7` (Worker deploy run #108 succeeded). Documentation-only commits may be newer and trigger a Pages deployment without changing Worker code.
