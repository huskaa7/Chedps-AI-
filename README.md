# Chedps AI — Official Gaming Assistant

Official public assistant for **Hussein Said Omar (chedps / @huskaa7)** connecting users worldwide to **ChedpsXTweaks v1.0.1 APK**, all public **GitHub modules**, and the official **Telegram** community.

## Features
- **Public Worldwide Chat (`Chedps AI` tab):** Replies in Somali, English, Arabic, Hindi, Spanish, French, Portuguese, and more via the secure Netlify Function proxy (`netlify/functions/chedps-ai.mjs`).
- **Live Modules & APK Catalog (`Modules` tab):** Syncs directly from `https://api.github.com/users/huskaa7/repos` (excludes private/admin and web app repos) showing **ChedpsXTweaks APK** plus all public root modules (`CHEDPS-TWEAKS`, `Chedps-controller`, `Chedps-Universal-Gyro-Fix`, `chedps-HDR-120FPS-V1.3.2`, `Chedps-Bullet-Registration`).
- **Official Channels (`Channels` tab):** Direct links to Telegram (`t.me/chedps1`), GitHub, TikTok, and YouTube.
- **No Admin UI Exposed:** Owner monitoring, chat history viewer, delete, and visitor blocking live strictly inside the separate **private** owner admin panel (`Chedps-X-tweaks-admin-`).

## Environment Variables (Netlify)
- `GEMINI_API_KEY` *(required, secret)* — Google Gemini API key
- `GEMINI_MODEL` *(optional)* — defaults to `gemini-3.5-flash-lite`
- `FIREBASE_DB_URL` *(optional)* — defaults to the owner's Realtime Database for server-side chat logging and block checks

