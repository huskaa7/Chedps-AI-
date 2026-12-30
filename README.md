# Chedps AI — Official Gaming Assistant

Official public assistant for **Hussein Said Omar (chedps / @huskaa7)** connecting users worldwide to **ChedpsXTweaks APK**, all public **GitHub modules**, and the official **Telegram** community.

## Features
- **Shared Google / Gmail Login (`/` & `/group`):** One Firebase Auth account signs users into both **Chedps AI (1-on-1)** and **Community Group (`/group`)** so chat history (`chedps_ai_user_chats/$uid`) stays saved across devices without logging in twice.
- **Public Worldwide Chat (`/` — `Chedps AI` tab):** Replies in Somali, English, Arabic, Hindi, Spanish, French, Portuguese, and more. Supports **Text**, **Voice Notes (`MediaRecorder`)**, **Pictures (auto-compressed JPEG)**, **short Videos**, and **Documents** analyzed directly by Gemini multimodal input.
- **Dedicated APK Community Group (`/group`):** Replies, **Voice Notes**, **Pictures**, **short Videos**, **Documents**, validated **`.json` config sharing & download**, live ban/close enforcement, **Owner single-message Delete** (keeps user in group), and **AI Auto-Guard** (`group-guard.mjs`) scanning text, filenames, images, audio, video, and docs before posting.
- **Auto-Sync Latest APK & Modules:** Dynamically reads `releases/latest` (tag, download URL, size, SHA-256 digest, and release notes) from GitHub (`@huskaa7`) in both `knowledge.js` and `chedps-ai.mjs`.
- **Admin Single-Message Delete Sync:** Supports `chedps_ai_deleted/$sessionId/$msgId` so deleting 1 message in Admin removes it from the user's screen without blocking the user.
- **Deployment (Cloudflare Workers + Static Assets):** Includes `worker.js`, `wrangler.toml`, and `.assetsignore` (routes `/api/*` and `/.netlify/functions/*` to Web-Standard handlers) alongside existing Netlify compatibility.
- **No Admin UI Exposed:** Owner console lives strictly inside the separate private repository (`Chedps-X-tweaks-admin-`).
