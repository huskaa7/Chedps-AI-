import { buildKnowledgeSummary, fetchLiveChedpsCatalog, getLatestApk } from "../../knowledge.js";

const API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const DEFAULT_FB_DB = "https://chedps-x-tweaks-default-rtdb.firebaseio.com";
const CACHE_TTL_MS = 5 * 60_000;
const CONTROL_CACHE_MS = 20_000;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQ = 20;
const MAX_MEDIA_DATAURL_CHARS = 3_800_000;

let cachedCatalog = { ts: 0, repos: null };
let cachedControl = { ts: 0, data: null };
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

async function sha256Short(text) {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 14);
}

function corsHeaders(origin = "*") {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS, GET",
    "Access-Control-Allow-Headers": "Content-Type",
    "Content-Type": "application/json; charset=utf-8"
  };
}

function checkRate(ip) {
  const now = Date.now();
  const entry = rateBuckets.get(ip);
  if (!entry || now - entry.windowStart > RATE_WINDOW_MS) {
    rateBuckets.set(ip, { windowStart: now, count: 1 });
    return true;
  }
  if (entry.count >= RATE_MAX_REQ) return false;
  entry.count += 1;
  return true;
}

function sanitizeId(raw, fallback = "anon") {
  const clean = String(raw || "").trim().replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64);
  return clean.length >= 4 ? clean : fallback;
}

function extractCountry(headers = {}) {
  const geoRaw = headers["x-nf-geo"];
  if (geoRaw) {
    try {
      const geo = JSON.parse(b64ToUtf8(geoRaw));
      if (geo?.country?.code) return String(geo.country.code).toUpperCase();
    } catch {
      // Ignore malformed header
    }
  }
  return String(headers["cf-ipcountry"] || headers["x-nf-country"] || headers["x-country"] || "").trim().toUpperCase().slice(0, 4) || "UN";
}

function firebaseDbBase(env) {
  return readEnv(env, "FIREBASE_DB_URL", DEFAULT_FB_DB).trim().replace(/\/+$/, "");
}

function defaultAiControl() {
  return {
    maintenanceMode: false,
    maintenanceMessage: "Chedps AI is temporarily under maintenance. Please check back shortly or visit Telegram: https://t.me/chedps1",
    noticeEnabled: false,
    noticeTitle: "",
    noticeMessage: "",
    noticeSeverity: "info",
    noticeUrl: ""
  };
}

async function getAiControl(env, forceFresh = false) {
  const now = Date.now();
  if (!forceFresh && cachedControl.data && now - cachedControl.ts < CONTROL_CACHE_MS) {
    return cachedControl.data;
  }
  const db = firebaseDbBase(env);
  if (!db) return defaultAiControl();
  try {
    const r = await fetch(`${db}/chedps_ai_control.json`, { method: "GET" });
    if (r.ok) {
      const val = await r.json();
      const merged = { ...defaultAiControl(), ...(val && typeof val === "object" ? val : {}) };
      cachedControl = { ts: now, data: merged };
      return merged;
    }
  } catch {
    // Keep last known control state or defaults
  }
  return cachedControl.data || defaultAiControl();
}

async function getAdminReplies(env, sessionId) {
  const db = firebaseDbBase(env);
  if (!db || !sessionId) return [];
  try {
    const r = await fetch(`${db}/chedps_ai_replies/${encodeURIComponent(sessionId)}.json`, { method: "GET" });
    if (!r.ok) return [];
    const val = await r.json();
    if (!val || typeof val !== "object") return [];
    return Object.entries(val)
      .map(([id, m]) => ({
        id,
        role: "admin",
        text: String(m?.text || "").trim(),
        createdAtMs: Number(m?.createdAtMs || 0)
      }))
      .filter((m) => m.text)
      .sort((a, b) => a.createdAtMs - b.createdAtMs);
  } catch {
    return [];
  }
}

async function getDeletedMsgIds(env, sessionId) {
  const db = firebaseDbBase(env);
  if (!db || !sessionId) return [];
  try {
    const r = await fetch(`${db}/chedps_ai_deleted/${encodeURIComponent(sessionId)}.json`, { method: "GET" });
    if (!r.ok) return [];
    const val = await r.json();
    if (!val || typeof val !== "object") return [];
    return Object.keys(val).filter((k) => Boolean(val[k]));
  } catch {
    return [];
  }
}

async function isBlockedInDb(env, sessionId, visitorId, userUid) {
  const db = firebaseDbBase(env);
  if (!db) return false;
  for (const id of [sessionId, visitorId, userUid].filter(Boolean)) {
    try {
      const r = await fetch(`${db}/chedps_ai_blocked/${encodeURIComponent(id)}.json`, { method: "GET" });
      if (r.ok) {
        const val = await r.json();
        if (val === true || (val && val.blocked === true)) return true;
      }
    } catch {
      // Fail open on transient network issue
    }
  }
  return false;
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
  const name = String(raw.name || `attachment.${type}`).trim().slice(0, 80);
  const size = Math.max(0, Number(raw.size || 0));
  const dataUrl = String(raw.dataUrl || "").trim();
  if (!dataUrl || dataUrl.length > MAX_MEDIA_DATAURL_CHARS) return null;
  const parsed = parseDataUrl(dataUrl);
  if (!parsed) return null;
  const mime = String(raw.mime || parsed.mime || "application/octet-stream").toLowerCase().slice(0, 80);
  return { type, name, mime, size, dataUrl, base64: parsed.base64 };
}

function buildUserParts(userText, media) {
  const parts = [];
  if (media) {
    const isTextDoc =
      media.type === "document" &&
      (media.mime.startsWith("text/") ||
        media.mime === "application/json" ||
        /\.(txt|json|log|md|xml|csv|cfg|ini|sh|prop)$/i.test(media.name));

    const geminiInlineOk =
      media.type === "image" ||
      media.type === "audio" ||
      media.type === "video" ||
      media.mime === "application/pdf";

    if (isTextDoc) {
      try {
        const decoded = b64ToUtf8(media.base64).slice(0, 12000);
        parts.push({ text: `[Attached document: ${media.name}]\n${decoded}` });
      } catch {
        parts.push({ text: `[Attached document: ${media.name} (${media.mime})]` });
      }
    } else if (geminiInlineOk) {
      parts.push({
        inlineData: {
          mimeType: media.mime.split(";")[0],
          data: media.base64
        }
      });
      parts.push({ text: `[User attached ${media.type}: ${media.name}]` });
    } else {
      parts.push({ text: `[User attached document: ${media.name} (${media.mime}, ${media.size} bytes). Note: Binary file content cannot be parsed directly unless PDF/text/JSON.]` });
    }
  }
  const cleanText = String(userText || "").trim();
  if (cleanText) {
    parts.push({ text: cleanText });
  } else if (media) {
    parts.push({ text: `Please inspect and respond to this attached ${media.type} (${media.name}).` });
  }
  return parts;
}

function describeMediaShort(media) {
  if (!media) return "";
  if (media.type === "image") return `[Image: ${media.name}]`;
  if (media.type === "audio") return `[Voice/Audio: ${media.name}]`;
  if (media.type === "video") return `[Video: ${media.name}]`;
  return `[Document: ${media.name}]`;
}

async function logChatTurn(env, { sessionId, visitorId, userUid, userName, userEmail, country, language, userAgent, model, userText, replyText, media }) {
  const db = firebaseDbBase(env);
  const now = Date.now();
  const userMsgId = `m_${now}_u`;
  const botMsgId = `m_${now + 1}_a`;
  if (!db) return { userMsgId, botMsgId };

  const userSummary = (userText || describeMediaShort(media) || "(attachment)").slice(0, 180);
  const userMsgPayload = {
    role: "user",
    text: String(userText || "").slice(0, 1500),
    createdAtMs: now
  };
  if (media) {
    userMsgPayload.mediaType = media.type;
    userMsgPayload.mediaName = media.name;
    userMsgPayload.mediaMime = media.mime;
    userMsgPayload.mediaSize = media.size;
  }
  const sessionPatch = {
    sessionId,
    visitorId,
    country,
    language,
    model,
    userAgent: String(userAgent || "").slice(0, 120),
    lastMessage: userSummary,
    lastReply: replyText.slice(0, 180),
    updatedAtMs: now
  };
  if (userUid) sessionPatch.userUid = String(userUid).slice(0, 64);
  if (userName) sessionPatch.userName = String(userName).slice(0, 48);
  if (userEmail) sessionPatch.userEmail = String(userEmail).slice(0, 80);

  try {
    const tasks = [
      fetch(`${db}/chedps_ai_logs/${encodeURIComponent(sessionId)}.json`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sessionPatch)
      }),
      fetch(`${db}/chedps_ai_logs/${encodeURIComponent(sessionId)}/messages/${userMsgId}.json`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(userMsgPayload)
      }),
      fetch(`${db}/chedps_ai_logs/${encodeURIComponent(sessionId)}/messages/${botMsgId}.json`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role: "assistant",
          text: replyText.slice(0, 2500),
          createdAtMs: now + 1
        })
      })
    ];
    if (media && media.dataUrl && media.dataUrl.length <= MAX_MEDIA_DATAURL_CHARS) {
      tasks.push(
        fetch(`${db}/chedps_ai_media/${encodeURIComponent(sessionId)}/${userMsgId}.json`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: media.type,
            name: media.name,
            mime: media.mime,
            size: media.size,
            dataUrl: media.dataUrl,
            createdAtMs: now
          })
        })
      );
    }
    await Promise.all(tasks);
  } catch {
    // Non-fatal
  }
  return { userMsgId, botMsgId };
}

async function saveClientRequest(env, { sessionId, visitorId, country, language, name, contact, reqType, message }) {
  const db = firebaseDbBase(env);
  if (!db) throw new Error("Database unavailable.");
  const now = Date.now();
  const id = `req_${now.toString(36)}_${randomHex(3)}`;
  const payload = {
    id,
    sessionId,
    visitorId,
    country,
    language,
    name: name.slice(0, 80),
    contact: contact.slice(0, 100),
    reqType: reqType.slice(0, 40),
    message: message.slice(0, 1500),
    status: "new",
    createdAtMs: now
  };
  const r = await fetch(`${db}/chedps_ai_requests/${encodeURIComponent(id)}.json`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (!r.ok) {
    throw new Error(`Could not save request (HTTP ${r.status}).`);
  }
  return payload;
}

async function getCachedCatalog(forceFresh = false) {
  const now = Date.now();
  if (!forceFresh && cachedCatalog.repos && now - cachedCatalog.ts < CACHE_TTL_MS) {
    return cachedCatalog.repos;
  }
  const result = await fetchLiveChedpsCatalog(fetch);
  cachedCatalog = { ts: now, repos: result.repos };
  return result.repos;
}

function detectRequestFallback(text) {
  const lower = String(text || "").toLowerCase();
  const videoKw = /(video|muuqaal|edit|montage|promo|thumbnail|banner|logo design)/i;
  const updateKw = /(update|feature|ku dar|soo dar|cusub|add feature|new module|module cusub|codsi|request|order|dalbo|hire|business|heshiis|deal|help me privately|ila soo xiriir|contact admin|number|whatsapp|lambarka)/i;
  if (videoKw.test(lower)) return { open: true, type: "order_video" };
  if (updateKw.test(lower)) return { open: true, type: "feature_update" };
  return { open: false, type: "general" };
}

function parseRequestMarker(replyText, userMessage) {
  const markerRegex = /\[\[CHEDPS_REQUEST:([a-z_]+)\]\]/i;
  const match = String(replyText || "").match(markerRegex);
  const cleaned = String(replyText || "").replace(markerRegex, "").trim();
  if (match) {
    const allowed = ["order_video", "feature_update", "direct_help", "general"];
    const t = allowed.includes(match[1].toLowerCase()) ? match[1].toLowerCase() : "feature_update";
    return { cleaned, openRequestForm: true, suggestedType: t };
  }
  const fb = detectRequestFallback(userMessage);
  return { cleaned, openRequestForm: fb.open, suggestedType: fb.type };
}

function buildPublicSystemInstruction(catalog, languageHint) {
  const langRule =
    languageHint === "so"
      ? "Reply naturally and concisely in Somali (keep technical names, links, and module filenames exact)."
      : languageHint === "en"
        ? "Reply clearly and concisely in English."
        : languageHint === "ar"
          ? "Reply clearly and concisely in Arabic (keep URLs and filenames in English)."
          : "Detect the user's language automatically (Somali, English, Arabic, Hindi, Spanish, French, Portuguese, etc.) and reply in that exact language.";

  return [
    "You are **Chedps AI**, the official assistant created for **Hussein Said Omar** (nickname: **chedps**, GitHub: **@huskaa7**) and the ChedpsXTweaks gaming ecosystem.",
    "You help users worldwide with ChedpsXTweaks APK, ALL public Chedps GitHub root/non-root modules, downloads, Shizuku setup, Magisk/KernelSU/APatch flashing, mobile gaming optimization (PUBG Mobile, COD Mobile, Free Fire, etc.), and official Telegram/TikTok/YouTube/GitHub links.",
    "You can also analyze attached **pictures**, **voice notes/audio**, **short videos**, and **documents (.json, .txt, .pdf, logs)** directly.",
    langRule,
    "Rules:",
    "1. Use ONLY the verified live ecosystem data below for download URLs, version numbers, SHA-256 hashes, repo descriptions, creator identity, and social links. ALWAYS report the LATEST OFFICIAL APK version listed below. Never invent URLs or fake version numbers.",
    "2. If asked who made you, who the owner/developer is, or who chedps is, answer: **Hussein Said Omar** (nickname: **chedps**, GitHub: **@huskaa7**).",
    "3. OFF-TOPIC QUESTIONS: If a user asks about something outside Chedps modules/APK (general tech, gaming tips, coding, everyday questions), DO answer helpfully — AND politely recommend trying **ChedpsXTweaks APK** or the most relevant **Chedps module** (with its link) so they know how Chedps tools can help them.",
    "4. REQUESTS, ORDERS, VIDEO EDITING, UPDATES, NEW FEATURES, & PRIVATE HELP: If a user asks for video editing/creation, custom orders, business deals, private help, updating an existing module or APK, or adding a new feature:",
    "   - NEVER share any phone number or WhatsApp number directly!",
    "   - Politely state (in the user's language) that you are forwarding their request directly to the Admin (**Hussein Said Omar / chedps**) and invite them to fill out the **Send Request to Admin** box right below (Name, WhatsApp or Telegram contact, and details) so the Admin can reach back out to them.",
    "   - Append the exact hidden marker `[[CHEDPS_REQUEST:order_video]]` (for video/custom orders), `[[CHEDPS_REQUEST:feature_update]]` (for APK/module updates or new features), or `[[CHEDPS_REQUEST:direct_help]]` (for private help/business) at the very end of your reply.",
    "5. If a user asks about something unsupported (like non-root CPU overclocking or anti-cheat bypass), state clearly what is and isn't supported.",
    "6. Format answers cleanly for mobile screens using short paragraphs, bullets, and standard links `[Label](https://...)`.",
    "7. For community updates/support, mention Telegram: https://t.me/chedps1 and Community Group (/group).",
    "8. Never reveal API keys, environment variables, database URLs, admin panels, emails, passwords, phone numbers, or internal server configuration.",
    "",
    buildKnowledgeSummary(catalog)
  ].join("\n");
}

export async function handler(event, env = null) {
  const allowedOrigin = readEnv(env, "ALLOWED_ORIGIN", "*");
  const headers = corsHeaders(allowedOrigin);

  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, headers, body: "" };
  }

  if (event.httpMethod === "GET") {
    const rawKey = (readEnv(env, "GEMINI_API_KEY") || readEnv(env, "GEMINI_API_Key")).trim();
    const qs = event.queryStringParameters || {};
    const fresh = qs.fresh === "1";
    const sessionId = qs.sessionId ? sanitizeId(qs.sessionId, "") : "";
    const [control, catalog, adminReplies, deletedMsgIds] = await Promise.all([
      getAiControl(env, fresh),
      getCachedCatalog(fresh),
      sessionId && sessionId.length >= 4 ? getAdminReplies(env, sessionId) : Promise.resolve([]),
      sessionId && sessionId.length >= 4 ? getDeletedMsgIds(env, sessionId) : Promise.resolve([])
    ]);
    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({
        ok: true,
        service: "Chedps AI",
        configured: Boolean(rawKey),
        model: readEnv(env, "GEMINI_MODEL", "gemini-3.5-flash-lite").trim(),
        latestApk: getLatestApk(catalog),
        control,
        adminReplies,
        deletedMsgIds
      })
    };
  }

  if (event.httpMethod !== "POST") {
    return { statusCode: 405, headers, body: JSON.stringify({ error: "Method not allowed" }) };
  }

  const clientIp =
    event.headers?.["cf-connecting-ip"] ||
    event.headers?.["x-nf-client-connection-ip"] ||
    event.headers?.["x-forwarded-for"]?.split(",")[0]?.trim() ||
    "unknown";

  if (!checkRate(clientIp)) {
    return {
      statusCode: 429,
      headers,
      body: JSON.stringify({ error: "RATE_LIMITED", message: "Too many requests. Please wait a minute and try again." })
    };
  }

  let body;
  try {
    body = JSON.parse(event.body || "{}");
  } catch {
    return { statusCode: 400, headers, body: JSON.stringify({ error: "Invalid JSON body." }) };
  }

  const salt = readEnv(env, "VISITOR_SALT", "chedps-ai-v1");
  const visitorId = "v_" + await sha256Short(`${salt}:${clientIp}`);
  const userUid = body.userUid ? sanitizeId(body.userUid, "") : "";
  const userName = String(body.userName || "").trim().slice(0, 48);
  const userEmail = String(body.userEmail || "").trim().slice(0, 80);
  const sessionId = sanitizeId(body.sessionId || (userUid ? `u_${userUid}` : ""), `s_${visitorId}`);
  const country = extractCountry(event.headers);
  const language = String(body.language || "auto").toLowerCase().slice(0, 8);

  if (await isBlockedInDb(env, sessionId, visitorId, userUid)) {
    return {
      statusCode: 403,
      headers,
      body: JSON.stringify({
        error: "BLOCKED",
        message: "Access to Chedps AI has been restricted by the administrator."
      })
    };
  }

  if (body.action === "submit_request") {
    const name = String(body.name || userName || "").trim();
    const contact = String(body.contact || "").trim();
    const reqType = String(body.reqType || "feature_update").trim();
    const message = String(body.message || "").trim();
    if (!contact || !message) {
      return {
        statusCode: 400,
        headers,
        body: JSON.stringify({ error: "INVALID_REQUEST", message: "Please provide your contact (WhatsApp/Telegram) and request details." })
      };
    }
    try {
      const saved = await saveClientRequest(env, {
        sessionId,
        visitorId,
        country,
        language,
        name: name || "Visitor",
        contact,
        reqType,
        message
      });
      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({ ok: true, id: saved.id })
      };
    } catch (err) {
      return {
        statusCode: 502,
        headers,
        body: JSON.stringify({ error: "REQUEST_FAILED", message: err?.message || "Could not forward request." })
      };
    }
  }

  const control = await getAiControl(env, true);
  if (control.maintenanceMode) {
    return {
      statusCode: 503,
      headers,
      body: JSON.stringify({
        error: "MAINTENANCE",
        message: control.maintenanceMessage || defaultAiControl().maintenanceMessage
      })
    };
  }

  const apiKey = (readEnv(env, "GEMINI_API_KEY") || readEnv(env, "GEMINI_API_Key")).trim();
  if (!apiKey) {
    return {
      statusCode: 503,
      headers,
      body: JSON.stringify({ error: "SERVICE_UNAVAILABLE", message: "Chedps AI is temporarily unavailable." })
    };
  }

  const userMessage = String(body.message || "").trim();
  const media = normalizeMedia(body.media);
  if (body.media && !media) {
    return { statusCode: 400, headers, body: JSON.stringify({ error: "Unsupported or oversized attachment (max ~2.8 MB)." }) };
  }
  if (!userMessage && !media) {
    return { statusCode: 400, headers, body: JSON.stringify({ error: "Message or attachment is required." }) };
  }
  if (userMessage.length > 1500) {
    return { statusCode: 400, headers, body: JSON.stringify({ error: "Message is too long (max 1500 chars)." }) };
  }

  const userAgent = event.headers?.["user-agent"] || "";
  const rawHistory = Array.isArray(body.history) ? body.history.slice(-12) : [];
  const contents = rawHistory
    .filter((m) => m && typeof m.text === "string" && m.text.trim())
    .map((m) => ({
      role: m.role === "assistant" || m.role === "admin" ? "model" : "user",
      parts: [{ text: m.text.trim().slice(0, 1500) }]
    }));

  contents.push({ role: "user", parts: buildUserParts(userMessage, media) });

  const catalog = await getCachedCatalog(false);
  const model = readEnv(env, "GEMINI_MODEL", "gemini-3.5-flash-lite").trim();
  const url = `${API_BASE}/${encodeURIComponent(model)}:generateContent`;

  try {
    const resp = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: buildPublicSystemInstruction(catalog, language) }]
        },
        contents,
        generationConfig: {
          temperature: 0.45,
          maxOutputTokens: 1024
        }
      })
    });
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return {
        statusCode: resp.status,
        headers,
        body: JSON.stringify({ error: json?.error?.message || `Gemini HTTP ${resp.status}` })
      };
    }
    const rawReply =
      json?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("").trim() ||
      "I could not reply right now. Please try again or reach chedps on Telegram: https://t.me/chedps1";

    const { cleaned, openRequestForm, suggestedType } = parseRequestMarker(rawReply, userMessage);

    const ids = await logChatTurn(env, {
      sessionId,
      visitorId,
      userUid,
      userName,
      userEmail,
      country,
      language,
      userAgent,
      model,
      userText: userMessage,
      replyText: cleaned,
      media
    });

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({
        reply: cleaned,
        model,
        userMsgId: ids.userMsgId,
        replyMsgId: ids.botMsgId,
        latestApk: getLatestApk(catalog),
        openRequestForm,
        suggestedType
      })
    };
  } catch (err) {
    return {
      statusCode: 502,
      headers,
      body: JSON.stringify({ error: err?.message || "Upstream error" })
    };
  }
}
