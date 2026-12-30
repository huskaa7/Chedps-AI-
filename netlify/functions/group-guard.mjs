const API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const DEFAULT_FB_DB = "https://chedps-x-tweaks-default-rtdb.firebaseio.com";
const RATE_WINDOW_MS = 10_000;
const RATE_MAX_REQ = 4;
const MAX_MEDIA_GUARD_CHARS = 3_800_000;

const rateBuckets = new Map();

function readEnv(env, key, fallback = "") {
  if (env && env[key] !== undefined && env[key] !== null) return String(env[key]);
  if (typeof process !== "undefined" && process.env && process.env[key] !== undefined) {
    return String(process.env[key]);
  }
  return fallback;
}

function b64ToUtf8(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

function randomHex(byteLen = 3) {
  const arr = new Uint8Array(byteLen);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

function corsHeaders(origin = "*") {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Content-Type": "application/json; charset=utf-8"
  };
}

function checkRate(key) {
  const now = Date.now();
  const entry = rateBuckets.get(key);
  if (!entry || now - entry.windowStart > RATE_WINDOW_MS) {
    rateBuckets.set(key, { windowStart: now, count: 1 });
    return true;
  }
  if (entry.count >= RATE_MAX_REQ) return false;
  entry.count += 1;
  return true;
}

function firebaseDbBase(env) {
  return readEnv(env, "FIREBASE_DB_URL", DEFAULT_FB_DB).trim().replace(/\/+$/, "");
}

const LOCAL_BLOCK_PATTERNS = [
  /\b(fuck|motherfucker|bitch|asshole|cunt|nigger|faggot|slut|whore|porn|xxx|nudes?|hentai|onlyfans|sexvideo|rape)\b/i,
  /\b(wasmo|qaawan|sharmuuto|dhillo|futada|guska|siilka|xishoodla)\b/i,
  /(bit\.ly|tinyurl\.com|grabify|iplogger|free\s*uc|hack\s*uc|free\s*diamonds|telegram\.dog|t\.me\/\+)/i
];

function quickLocalCheck(text, mediaName = "") {
  const combined = `${String(text || "").trim()} ${String(mediaName || "").trim()}`.trim();
  if (!combined) return { hit: false };
  if (/(.)\1{14,}/.test(String(text || ""))) {
    return { hit: true, reason: "Repeated character spam detected.", severity: "warn" };
  }
  const urlMatches = String(text || "").match(/https?:\/\/\S+/gi) || [];
  if (urlMatches.length > 2) {
    return { hit: true, reason: "Too many links in one message (anti-spam).", severity: "warn" };
  }
  for (const re of LOCAL_BLOCK_PATTERNS) {
    if (re.test(combined)) {
      return { hit: true, reason: "Message or file contains blocked language or suspicious links.", severity: "block" };
    }
  }
  return { hit: false };
}

function parseDataUrl(dataUrl) {
  const s = String(dataUrl || "").trim();
  const m = s.match(/^data:([^;,]+)(?:;[^,]*)?;base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return null;
  return { mime: m[1].toLowerCase(), base64: m[2] };
}

function normalizeMedia(raw) {
  if (!raw || typeof raw !== "object") return null;
  const type = String(raw.type || "").toLowerCase();
  if (!["image", "audio", "video", "document"].includes(type)) return null;
  const name = String(raw.name || "").trim().slice(0, 80);
  const dataUrl = String(raw.dataUrl || "").trim();
  if (!dataUrl || dataUrl.length > MAX_MEDIA_GUARD_CHARS) return null;
  const parsed = parseDataUrl(dataUrl);
  if (!parsed) return null;
  const mime = String(raw.mime || parsed.mime || "application/octet-stream").toLowerCase().slice(0, 80);
  return { type, name, mime, base64: parsed.base64 };
}

async function saveFlag(env, payload) {
  const db = firebaseDbBase(env);
  if (!db) return;
  const id = `flg_${Date.now()}_${randomHex(3)}`;
  const flag = {
    id,
    uid: String(payload.uid || "").slice(0, 64),
    authorName: String(payload.authorName || "Member").slice(0, 48),
    text: String(payload.text || (payload.mediaLabel || "")).slice(0, 600),
    reason: String(payload.reason || "Flagged by AI Guard").slice(0, 180),
    severity: payload.severity === "block" ? "block" : "warn",
    createdAtMs: Date.now()
  };
  try {
    await fetch(`${db}/chedps_group_flags/${encodeURIComponent(id)}.json`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(flag)
    });
  } catch {
    // Non-fatal
  }
}

async function runGeminiGuard(env, { text, media, apiKey }) {
  const model = readEnv(env, "GEMINI_MODEL", "gemini-3.5-flash-lite").trim();
  const url = `${API_BASE}/${encodeURIComponent(model)}:generateContent`;
  const parts = [
    {
      text: [
        "You are a strict community chat safety moderator for a gaming optimization group (Somali, English, Arabic, Hindi, Spanish, French, Portuguese).",
        "Evaluate the message AND any attached image/audio/video/document STRICTLY for:",
        "(1) hate speech, harassment, or harsh insults/swearing,",
        "(2) sexually explicit/NSFW/nude/pornographic imagery, audio, video, or talk,",
        "(3) graphic gore/violence,",
        "(4) scams, phishing, malware, fake UC/diamond hacks, or suspicious APKs/links,",
        "(5) severe spam or doxxing.",
        "Allow normal gaming screenshots, phone settings, Shizuku/Root screenshots, voice questions, short gameplay clips, and safe JSON/txt/log documents.",
        'Reply with strict JSON only: {"allow": true, "reason": "", "severity": "none"} or {"allow": false, "reason": "short explanation", "severity": "warn"|"block"}.'
      ].join("\n")
    }
  ];

  if (media) {
    const canInline =
      media.type === "image" ||
      media.type === "audio" ||
      media.type === "video" ||
      media.mime === "application/pdf";

    const isTextDoc =
      media.type === "document" &&
      (media.mime.startsWith("text/") ||
        media.mime === "application/json" ||
        /\.(txt|json|log|md|xml|csv|cfg|ini|sh|prop)$/i.test(media.name));

    if (canInline && media.base64.length <= 3_400_000) {
      parts.push({
        inlineData: {
          mimeType: media.mime.split(";")[0],
          data: media.base64
        }
      });
      parts.push({ text: `ATTACHED ${media.type.toUpperCase()}: ${media.name}` });
    } else if (isTextDoc) {
      try {
        const snippet = b64ToUtf8(media.base64).slice(0, 2500);
        parts.push({ text: `ATTACHED DOCUMENT (${media.name}):\n"""\n${snippet}\n"""` });
      } catch {
        parts.push({ text: `ATTACHED DOCUMENT: ${media.name}` });
      }
    } else {
      parts.push({ text: `ATTACHED ${media.type.toUpperCase()}: ${media.name} (${media.mime})` });
    }
  }

  if (text) {
    parts.push({ text: `MESSAGE:\n"""\n${text.slice(0, 1000)}\n"""` });
  }

  const resp = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey
    },
    body: JSON.stringify({
      contents: [{ role: "user", parts }],
      generationConfig: {
        temperature: 0.0,
        maxOutputTokens: 120
      }
    })
  });
  if (!resp.ok) return null;
  const data = await resp.json().catch(() => ({}));
  const raw = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("").trim() || "";
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[0]);
    if (typeof parsed.allow === "boolean") {
      return {
        allow: parsed.allow,
        reason: String(parsed.reason || "").trim(),
        severity: parsed.severity === "block" ? "block" : parsed.severity === "warn" ? "warn" : "none"
      };
    }
  } catch {
    return null;
  }
  return null;
}

export async function handler(event, env = null) {
  const headers = corsHeaders("*");
  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, headers, body: "" };
  }
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, headers, body: JSON.stringify({ error: "Method not allowed" }) };
  }

  let body = {};
  try {
    body = JSON.parse(event.body || "{}");
  } catch {
    return { statusCode: 400, headers, body: JSON.stringify({ allow: false, reason: "Invalid JSON request." }) };
  }

  const uid = String(body.uid || "").trim().slice(0, 64);
  const authorName = String(body.authorName || "Member").trim().slice(0, 48);
  const text = String(body.text || "").trim();
  const hasConfig = Boolean(body.hasConfig);
  const media = normalizeMedia(body.media);
  const mediaLabel = media ? `[${media.type}: ${media.name}]` : "";
  const ip =
    event.headers?.["cf-connecting-ip"] ||
    event.headers?.["x-nf-client-connection-ip"] ||
    (event.headers?.["x-forwarded-for"] || "").split(",")[0].trim() ||
    "unknown";

  if (!checkRate(`${uid || ip}`)) {
    return {
      statusCode: 429,
      headers,
      body: JSON.stringify({ allow: false, reason: "Slow down — please wait a few seconds before sending again.", severity: "warn" })
    };
  }

  if (!text && !hasConfig && !media) {
    return { statusCode: 400, headers, body: JSON.stringify({ allow: false, reason: "Message or attachment cannot be empty." }) };
  }
  if (body.media && !media) {
    return { statusCode: 400, headers, body: JSON.stringify({ allow: false, reason: "Unsupported or oversized media file." }) };
  }
  if (text.length > 1200) {
    return { statusCode: 400, headers, body: JSON.stringify({ allow: false, reason: "Message too long (max 1200 characters)." }) };
  }

  if (uid) {
    try {
      const banResp = await fetch(`${firebaseDbBase(env)}/chedps_group_bans/${encodeURIComponent(uid)}.json`);
      if (banResp.ok) {
        const banVal = await banResp.json();
        if (banVal === true || (banVal && banVal.banned === true)) {
          return {
            statusCode: 403,
            headers,
            body: JSON.stringify({ allow: false, reason: "You are banned from the Community group.", severity: "block" })
          };
        }
      }
    } catch {
      // Fall back to DB rules enforcement
    }
  }

  const localHit = quickLocalCheck(text, media?.name || "");
  if (localHit.hit) {
    await saveFlag(env, { uid, authorName, text, mediaLabel, reason: localHit.reason, severity: localHit.severity });
    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({ allow: false, reason: localHit.reason, severity: localHit.severity })
    };
  }

  const apiKey = (readEnv(env, "GEMINI_API_KEY") || readEnv(env, "GEMINI_API_Key")).trim();
  if (apiKey && (text.length >= 4 || media)) {
    try {
      const verdict = await runGeminiGuard(env, { text, media, apiKey });
      if (verdict && verdict.allow === false) {
        await saveFlag(env, { uid, authorName, text, mediaLabel, reason: verdict.reason || "Flagged by AI Guard", severity: verdict.severity });
        return {
          statusCode: 200,
          headers,
          body: JSON.stringify({
            allow: false,
            reason: verdict.reason || "Content violates community guidelines.",
            severity: verdict.severity || "warn"
          })
        };
      }
    } catch {
      // Continue safely on transient AI error
    }
  }

  return {
    statusCode: 200,
    headers,
    body: JSON.stringify({ allow: true, reason: "", severity: "none" })
  };
}
