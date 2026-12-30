# JESUSTYSON GOLD AI — integrated product roadmap

This roadmap preserves the existing coding agent and its approval-gated commits to `main`. It distinguishes shipped browser features from capabilities that need a separate trusted device agent or external service.

## Product scope

One assistant across Web, Android and Windows:
- ChatGPT-style conversations, chat history, search, rename/delete, Markdown and code blocks.
- Tamil, English and Tanglish responses.
- Browser voice input and response read-aloud (browser speech API support varies).
- Conversation persistence on the device and optional authenticated D1 sync.
- Existing GitHub coding agent: repository inspection, task planning, proposed file changes, diffs and explicit approval before pushing to `main`.
- Personal memory with user-visible review, edit and delete controls (not yet implemented).
- Web search, image generation, file/PDF understanding and model selection (not yet implemented).
- Windows computer-use agent for screen understanding, mouse/keyboard actions and app workflows (not yet implemented).
- Android voice and accessibility-based actions, subject to Android permissions and platform restrictions (not yet implemented).
- Reminders and scheduled automation with explicit permissions and audit history (not yet implemented).

## Current delivered changes

- Product branding is JESUSTYSON GOLD AI.
- Browser speech-to-text input is enabled where `SpeechRecognition` or `webkitSpeechRecognition` is supported.
- Assistant replies can be read aloud using the browser speech synthesis API.
- Existing coding-agent flow and approval requirements remain unchanged.

## Architecture for remaining capabilities

1. **Shared assistant API:** keep the Cloudflare Worker as the authenticated policy and routing layer; add bounded endpoints for memory, tools and task state.
2. **Memory:** add owner-scoped D1 records with explicit save/forget controls, retention limits, and audit events. Never silently store secrets or sensitive personal data.
3. **Web and media tools:** add server-side allowlisted search/image providers; enforce request budgets and return citations or generated media metadata.
4. **Windows computer use:** build a separately installed, signed Windows companion with a visible session indicator, screen-capture consent, scoped app permissions, allowlisted actions, pause/stop control, and confirmation before purchases, messages, deletion, or other consequential actions. Do not expose a general remote-control endpoint from the public Worker.
5. **Android companion:** use Android-supported foreground services and user-granted accessibility/screen-capture permissions; keep an always-visible stop control and avoid hidden background control.
6. **Automation:** use Cloudflare Queues and Cron only for bounded scheduled jobs; require user-created schedules and per-action approvals. Cloudflare Free quotas are shared and can be exhausted.
7. **Cross-device app:** package the web UI as a PWA first; native Windows and Android companions are separate deliverables.

## Safety and cost boundaries

- Never put OAuth secrets, model keys, or GitHub private keys in browser code.
- Never execute arbitrary repository code in the production Worker.
- Never claim that screen control, web search, image generation, or automation works until its provider/companion is connected and tested.
- Ask for confirmation before sending, purchasing, deleting, publishing, pushing, or controlling sensitive applications.
- Free-tier operation is quota-limited; no unlimited inference or automation is promised.

## Verification checklist

- Run Worker syntax checks and all Worker tests.
- Confirm root and Worker public copies of `index.html` and `chat-ui.js` remain identical.
- Verify voice controls in a supported browser and verify graceful fallback where speech recognition is unavailable.
- Run GitHub Actions CI and deployment workflow; then check the live Pages and Worker endpoints.
- Test GitHub sign-in separately; the OAuth callback configuration and Worker secrets are owner-managed.
