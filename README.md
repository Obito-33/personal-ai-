# JESUSTYSON AI CODER

A private, single-user coding workspace for the GitHub account Obito-33. The coding agent runs as a separate service from the existing JESUSTYSON AI chat Worker.

## Current implementation status

The coding workspace and a separate Cloudflare Worker are implemented. The backend verifies GitHub OAuth identity, enforces the Obito-33 allowlist, stores hashed sessions and task history in D1, uses installation-scoped GitHub App access, inspects repository trees, and queues model-generated plans. The model can read a bounded number of text files from the selected main-branch snapshot. After the user asks to prepare edits, it can create or replace up to 20 bounded text files in that task's persistent D1 workspace. The browser shows a line-by-line diff for each proposed file, with a side-by-side fallback for large files, and lets the owner revise pending file contents before approval. The model can also propose deletion and rename operations; renames are represented as a new destination file plus a source deletion, both pending review. These remain pending until the owner reviews the files and explicitly approves a commit to main.

This is still not a complete coding agent. It can record explicit approval, create a GitHub commit on the existing main branch, and verify the commit, but it does not run tests/builds or execute repository code. There is no isolated code runner or deployment integration. GitHub Actions now runs syntax checks and unit tests for coding-agent changes, but this CI workflow validates the agent itself, not arbitrary projects selected by the user. The UI makes these limits explicit and never claims that pending edits were tested or applied.

The existing worker.js remains the old chat backend and has not been replaced. The new code is in agent-worker/.

## Setup and review

- Setup, secrets, D1 migrations, Queue creation, and local validation: agent-worker/README.md
- Guarded Cloudflare deployment workflow: .github/workflows/deploy-coding-agent.yml (requires Cloudflare repository secrets).
- API, security boundaries, free-plan limits, and remaining phases: docs/CODING_AGENT_ARCHITECTURE.md
- Source copy origin and commit: SOURCE_SNAPSHOT.md

The GitHub Pages frontend and Cloudflare Worker API are separate origins. Set `FRONTEND_URL` in the Worker to the exact GitHub Pages origin and set `apiBaseUrl` in `agent-worker/public/coding-config.js` to the deployed Worker URL. That public URL is currently blank in the repository, so the workspace now shows a configuration warning and disables GitHub connection until the real Worker URL is entered. Keep OAuth secrets, model keys, and the GitHub App private key in Cloudflare Worker secrets. Never put credentials in `coding-config.js`.

The default model uses Cloudflare Workers AI and is guarded against unknown or metered model selection. External metered providers require an explicit opt-in. This source has not been deployed, and the coding agent has not yet committed or pushed task-generated changes to a selected project repository.
