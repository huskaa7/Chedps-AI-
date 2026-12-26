# Chedps AI — Public Ecosystem Assistant & Personal Workspace

Official **Chedps AI** web app connecting users worldwide to **chedps**'s APK, public GitHub modules, and Telegram community — plus a local-first **Personal Assistant** workspace (tasks, reminders, schedule, notes).

## What It Includes
- **Chedps AI Public Chat (`Chat` tab):** Visitors anywhere in the world can ask questions in Somali, English, Arabic, Hindi, Spanish, French, Portuguese, and more about:
  - **ChedpsXTweaks v1.0.1 APK** (features, Shizuku, Root vs Non-Root, SHA-256, download link).
  - **All Public GitHub Modules** (`CHEDPS-TWEAKS`, `Chedps-controller`, `Chedps-Universal-Gyro-Fix`, `chedps-HDR-120FPS-V1.3.2`, `Chedps-Bullet-Registration`).
  - **Official Telegram (`t.me/chedps1`)**, YouTube, TikTok, and GitHub links.
- **Live Modules & APK Catalog (`Modules` tab):** Syncs directly from `https://api.github.com/users/huskaa7/repos` (automatically excluding any private/admin repos) with 1-tap **Download** and **Ask AI** buttons.
- **Channels & Help (`Channels` tab):** Direct links to Telegram, GitHub, TikTok, YouTube, plus installation & module safety FAQs.
- **Personal Assistant (`Personal` tab):** Private browser-local (`localStorage`) Tasks, Timed Reminders (with browser alerts + **Export `.ICS`**), Daily Schedule, Notes, Daily Briefing, and JSON backup/restore. Visitors only ever see their own browser storage — your personal tasks and API key are never shared.
- **Secure Serverless Proxy (`netlify/functions/chedps-ai.mjs`):** Keeps your `GEMINI_API_KEY` completely hidden on the server so public visitors worldwide can chat safely without ever seeing or stealing your key.

## Deploy Public Worldwide Chat on Netlify (3 Minutes)
1. Get a free Gemini API key at **https://aistudio.google.com/apikey**.
2. Push this folder to a **GitHub** repo (e.g. `Chedps-AI` — **do NOT put your API key in any file**).
3. In **Netlify**, import that repo (keep `netlify.toml` and `netlify/functions/chedps-ai.mjs` included!).
4. Open **Netlify → Site configuration → Environment variables** and add:
   - Key: `GEMINI_API_KEY`
   - Value: *(your Gemini API key)*
   - *(Optional)* `GEMINI_MODEL` = `gemini-3.5-flash-lite`
5. Trigger **Deploys → Trigger deploy → Clear cache and deploy site**.
6. Share your live link (`https://<your-site>.netlify.app`) on Telegram (`https://t.me/chedps1`), TikTok, and GitHub!

## Future Telegram Bot Reuse
`knowledge.js` and `netlify/functions/chedps-ai.mjs` are modular ESM files, ready to connect directly to a Telegram Bot webhook whenever you want to launch your Telegram bot next.
