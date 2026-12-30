# JESUSTYSON GOLD AI — implementation roadmap

## Delivered and deployed
- GOLD branding, browser speech input and assistant read-aloud.
- Existing GitHub Coding Agent with review and explicit approval before commits to main.
- Authenticated chat API, D1 conversation persistence and user-specific memory APIs.
- Reminder create/list/complete/delete APIs with scheduled due-state updates.
- Free-first Workers AI configuration and per-user tool limits.

## Added in this implementation
- Authenticated visual screen analysis through Gemma 4 using one user-selected browser screen-share frame; no mouse or keyboard control.\n- Authenticated web search through DuckDuckGo results with URL validation and a daily per-user cap; GOLD chat can now autonomously call the bounded web-search tool (up to two searches per turn) when current research is useful.
- Authenticated FLUX.1 schnell image generation through Workers AI with a daily per-user cap.
- PDF text extraction in the browser (up to 12 pages and bounded text) using PDF.js.
- Installable PWA shell for Android and Windows browsers; AI and account features still require internet.

## Chat commands
- `/remember text` — save a memory.
- `/memories` — list memory IDs and contents.
- `/forget UUID` — delete a memory.
- `/remind YYYY-MM-DD HH:mm | title` — schedule in device local time.
- `/reminders` — list reminders.
- `/done UUID` — complete a reminder.
- `/search query` — live web search.
- `/image prompt` — generate an image.\n- `/screen [question]` — share one selected screen/window after a consent prompt; one frame is sent to Cloudflare AI for visual guidance (no remote control).\n- `/notifications` — enable browser reminder notifications while the app is open.\n- `/help` — show command help.

## Still needs separate trusted device installation or owner action
- Windows computer use: local signed companion, screen-capture permission, app-scoped input, visible stop control and explicit approval.
- Android accessibility/screen-capture automation: native app, user-granted permissions, foreground-service notification and persistent stop control.
- Push notifications: service-worker push subscription and a separately provisioned push delivery service/keys.
- Google OAuth: owner-configured Google OAuth credentials and authorized email.
- Native APK/MSI signing and distribution: signing credentials and release pipeline.
- All live provider behavior must be verified against the owner's Cloudflare account; Free quotas are shared and finite.

## Safety and quotas
- No device-control endpoint is exposed by the public Worker.
- Memory and reminder data are scoped to the authenticated owner.
- Search: 20 requests per user per UTC day; image generation: 3 requests per user per UTC day.
- Workers AI uses Cloudflare's shared daily free allocation; no unlimited use is promised.
- PDF extraction runs locally in the browser and is bounded to 12 pages / 5,000 characters per file.
- GitHub commits remain approval-gated and target main only.

## Autonomous research update — 2026-12-30

- The chat orchestration exposes server-side `web_search`, `save_memory`, `list_memories`, `delete_memory`, `create_reminder`, `list_reminders`, `complete_reminder`, and `delete_reminder` tools. Search uses the existing authenticated, rate-limited service; personal actions use the authenticated user's own D1 records.
- Search is bounded to two calls per turn and four model/tool rounds. Search output is passed back as untrusted data; URLs are validated by the existing search service. Tool definitions are filtered on each round so exhausted search or personal-action quotas are no longer advertised to the model.
- The authenticated user ID is passed from the chat route into the orchestrator so the existing per-user daily search quota is enforced.
- Added a regression test for the system-prompt research policy. GitHub Actions CI and Worker deployment are triggered by the commits; verify their final conclusions before claiming the updated Worker is live.
- Memory writes require an explicit user request to remember/save; reminder creation requires a clear request and unambiguous date/time. Sensitive credentials must never be saved. Memory deletion, reminder completion, and reminder deletion require explicit user intent and exact IDs. Personal tool calls are capped at four per turn.
- This is bounded web research and personal-data assistance, not general-purpose browser interaction, account creation, or computer control.
