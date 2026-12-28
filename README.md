# Chedps AI — Official Gaming Assistant

Official public assistant for **Hussein Said Omar (chedps / @huskaa7)** connecting users worldwide to **ChedpsXTweaks APK**, all public **GitHub modules**, and the official **Telegram** community.

## Features
- **Public Worldwide Chat (`/` — `Chedps AI` tab):** Replies in Somali, English, Arabic, Hindi, Spanish, French, Portuguese, and more via `netlify/functions/chedps-ai.mjs`. Stays clean and separate from the APK group.
- **Dedicated APK Community Group (`/group`):** Separate group space for ChedpsXTweaks APK users with **Email/Password** and **Continue with Google** login, **Replies**, validated **`.json` config sharing & download** (`<= 25 KB`, **no images allowed**), live ban/close enforcement, and **AI Auto-Guard** (`netlify/functions/group-guard.mjs`) that blocks insults, explicit talk, scams, and spam links and logs flags for the owner console.
- **Off-Topic Guidance & Request Forwarding:** Answers general questions helpfully while recommending relevant Chedps tools. Custom orders, video editing, APK/module update requests, feature ideas, and private help open a private **Send Request to Admin** form forwarded directly to the owner console (never exposing personal phone numbers).
- **Live Admin Notices, Maintenance & Replies:** Displays pinned Admin Notice banners, enforces AI Maintenance Mode server-side, and delivers direct replies from **chedps (Admin)** right inside the user's chat.
- **Live Modules & APK Catalog (`Modules` tab):** Syncs directly from `https://api.github.com/users/huskaa7/repos` (excludes private/admin and web app repos).
- **Official Channels (`Channels` tab):** Telegram (`t.me/chedps1`), GitHub, TikTok, and YouTube.
- **No Admin UI Exposed:** Owner console lives strictly inside the separate private repository (`Chedps-X-tweaks-admin-`).
