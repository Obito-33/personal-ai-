# User guide

## Sign in and connect a repository

Open the coding workspace and choose **Continue with Google**. The Google endpoint is deployed but currently returns HTTP 503 until its OAuth client ID, client secret, and authorized email are configured. The GitHub fallback is also available when its credentials are configured. Sign-in is restricted server-side to the configured authorized Google email or the existing GitHub account `Obito-33`.

Install the JESUSTYSON AI GitHub App on the repository you want to inspect. In the composer, paste its `https://github.com/owner/repository` URL. The project must use `main` as its default branch. The app lists installed repositories and checks access before creating a task.

## Ask for a coding change

Describe one task in English, Tamil, or Tanglish. You can attach up to three small text files (4 KB each, 9 KB total); their contents are included in the task prompt. The agent reads a bounded set of files from the selected `main` commit and saves a model-generated plan. The chat API supports authenticated incremental response streaming; older browsers or API failures can fall back to the JSON chat route.

Select **Prepare file changes** after reviewing the plan. The agent may propose up to 20 bounded file operations in a task workspace. Inspect each line diff, edit pending file contents if needed, and check the task status. No selected repository code is run by this service.

## Approve a commit

Only when the proposed changes are ready, review the file list, commit message, repository, base SHA, and `main` branch in the approval prompt. The Worker rechecks the base SHA, records the approval, creates the commit, and verifies the commit and changed file SHAs. A stale `main` branch requires a fresh task. The agent never creates another branch or force-pushes.

## Chats and local data

New chat, search, rename, and delete manage browser-local conversation history. After sign-in, authenticated conversations sync to D1; browser-local history remains available. The Usage panel reports conversation/message counts, not provider token totals. Task history and pending edits are saved in D1 and can be reopened from the coding workspace.
