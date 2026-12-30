# Chedps AI — Official Gaming Assistant

Official public assistant for **Hussein Said Omar (chedps / @huskaa7)** connecting users worldwide to **ChedpsXTweaks APK**, all public **GitHub modules**, and the official **Telegram** community.

## Features
- **Public Worldwide Chat (`/` — `Chedps AI` tab):** Replies in Somali, English, Arabic, Hindi, Spanish, French, Portuguese, and more via `netlify/functions/chedps-ai.mjs`. Supports **Text**, **Voice Notes (`MediaRecorder`)**, **Pictures (auto-compressed JPEG)**, **short Videos**, and **Documents (`.json`, `.txt`, `.pdf`, `.log`, `.md`, `.zip`, `.cxmod`)** analyzed directly by Gemini multimodal input.
- **Dedicated APK Community Group (`/group`):** Separate group space for ChedpsXTweaks APK users with **Email/Password** and **Continue with Google** login, **Replies**, **Voice Notes**, **Pictures**, **short Videos**, **Documents**, validated **`.json` config sharing & download**, live ban/close enforcement, **Owner single-message Delete** (removes just 1 message without banning the user), and **AI Auto-Guard** (`netlify/functions/group-guard.mjs`) scanning text, filenames, images (Gemini Vision), audio, video, and docs before posting.
- **Auto-Sync Latest APK & Modules:** Dynamically reads `releases/latest` (tag, download URL, size, SHA-256 digest, and release notes) from GitHub (`@huskaa7`) in both `knowledge.js` and `chedps-ai.mjs` (5-min server cache + `?fresh=1`) so every newly published APK release automatically appears in the Featured APK card, Quick Chip, Welcome message, and AI answers with zero code edits.
- **Admin Single-Message Delete Sync:** Supports `chedps_ai_deleted/$sessionId/$msgId` so when the Owner deletes a single message from a 1-on-1 chat, it disappears from the user's screen without blocking the user or clearing their other messages.
- **Off-Topic Guidance & Request Forwarding:** Answers general questions helpfully while recommending relevant Chedps tools, and opens a private **Send Request to Admin** form for orders, video editing, updates, or private help.
- **Live Admin Notices, Maintenance & Replies:** Displays pinned Admin Notice banners, enforces AI Maintenance Mode server-side, and delivers direct replies from **chedps (Admin)**.
- **No Admin UI Exposed:** Owner console lives strictly inside the separate private repository (`Chedps-X-tweaks-admin-`).
