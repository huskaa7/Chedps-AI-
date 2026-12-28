import crypto from "node:crypto";

const API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const DEFAULT_FB_DB = "https://chedps-x-tweaks-default-rtdb.firebaseio.com";
const RATE_WINDOW_MS = 10_000;
const RATE_MAX_REQ = 4;

const rateBuckets = new Map();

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

function firebaseDbBase() {
  return String(process.env.FIREBASE_DB_URL || DEFAULT_FB_DB).trim().replace(/\/+$/, "");
}

// Fast baseline filter for obvious abuse, explicit/NSFW keywords, and spam links.
const LOCAL_BLOCK_PATTERNS = [
  /\b(fuck|motherfucker|bitch|asshole|cunt|nigger|faggot|slut|whore|porn|xxx|nudes?|hentai|onlyfans|sexvideo|rape)\b/i,
  /\b(wasmo|qaawan|sharmuuto|dhillo|futada|guska|siilka|xishoodla)\b/i,
  /(bit\.ly|tinyurl\.com|grabify|iplogger|free\s*uc|hack\s*uc|free\s*diamonds|telegram\.dog|t\.me\/\+)/i
];

function quickLocalCheck(text) {
  const clean = String(text || "").trim();
  if (!clean) return { hit: false };
  if (/(.)\1{14,}/.test(clean)) {
    return { hit: true, reason: "Repeated character spam detected.", severity: "warn" };
  }
  const urlMatches = clean.match(/https?:\/\/\S+/gi) || [];
  if (urlMatches.length > 2) {
    return { hit: true, reason: "Too many links in one message (anti-spam).", severity: "warn" };
  }
  for (const re of LOCAL_BLOCK_PATTERNS) {
    if (re.test(clean)) {
      return { hit: true, reason: "Message contains blocked language or suspicious links.", severity: "block" };
    }
  }
  return { hit: false };
}

async function saveFlag(payload) {
  const db = firebaseDbBase();
  if (!db) return;
  const id = `flg_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
  const flag = {
    id,
    uid: String(payload.uid || "").slice(0, 64),
    authorName: String(payload.authorName || "Member").slice(0, 48),
    text: String(payload.text || "").slice(0, 600),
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

async function runGeminiGuard(text, apiKey) {
  const model = (process.env.GEMINI_MODEL || "gemini-3.5-flash-lite").trim();
  const url = `${API_BASE}/${encodeURIComponent(model)}:generateContent`;
  const prompt = [
    "You are a strict community chat safety moderator for a gaming optimization group (Somali, English, Arabic, Hindi, Spanish, French, Portuguese).",
    "Evaluate the message below ONLY for: (1) hate speech or harsh insults/swearing, (2) sexually explicit/NSFW/pornographic talk or soliciting inappropriate images, (3) scams, phishing, malware, or fake UC/diamond hacks, (4) severe spam or doxxing.",
    "Allow normal gaming talk (PUBG, Free Fire, COD, FPS, Shizuku, Root, JSON configs, questions, Somali/English slang that is NOT abusive).",
    'Reply with strict JSON only: {"allow": true, "reason": "", "severity": "none"} or {"allow": false, "reason": "short explanation", "severity": "warn"|"block"}.',
    `MESSAGE:\n"""\n${text.slice(0, 1000)}\n"""`
  ].join("\n");

  const resp = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey
    },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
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

export async function handler(event) {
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
  const ip =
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

  if (!text && !hasConfig) {
    return { statusCode: 400, headers, body: JSON.stringify({ allow: false, reason: "Message cannot be empty." }) };
  }
  if (text.length > 1200) {
    return { statusCode: 400, headers, body: JSON.stringify({ allow: false, reason: "Message too long (max 1200 characters)." }) };
  }

  // Validate ban state directly from RTDB
  if (uid) {
    try {
      const banResp = await fetch(`${firebaseDbBase()}/chedps_group_bans/${encodeURIComponent(uid)}.json`);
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

  // 1. Fast local filter
  const localHit = quickLocalCheck(text);
  if (localHit.hit) {
    await saveFlag({ uid, authorName, text, reason: localHit.reason, severity: localHit.severity });
    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({ allow: false, reason: localHit.reason, severity: localHit.severity })
    };
  }

  // 2. Gemini AI contextual safety check (best-effort if key is set)
  const apiKey = (process.env.GEMINI_API_KEY || process.env.GEMINI_API_Key || "").trim();
  if (apiKey && text.length >= 4) {
    try {
      const verdict = await runGeminiGuard(text, apiKey);
      if (verdict && verdict.allow === false) {
        await saveFlag({ uid, authorName, text, reason: verdict.reason || "Flagged by AI Guard", severity: verdict.severity });
        return {
          statusCode: 200,
          headers,
          body: JSON.stringify({
            allow: false,
            reason: verdict.reason || "Message violates community guidelines.",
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
