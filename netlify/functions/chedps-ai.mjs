import crypto from "node:crypto";
import { buildKnowledgeSummary, fetchLiveChedpsCatalog } from "../../knowledge.js";

const API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const DEFAULT_FB_DB = "https://chedps-x-tweaks-default-rtdb.firebaseio.com";
const CACHE_TTL_MS = 15 * 60_000;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQ = 20;

let cachedCatalog = { ts: 0, repos: null };
const rateBuckets = new Map();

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

function hashVisitor(ip) {
  const salt = process.env.VISITOR_SALT || "chedps-ai-v1";
  return "v_" + crypto.createHash("sha256").update(`${salt}:${ip}`).digest("hex").slice(0, 14);
}

function extractCountry(headers = {}) {
  const geoRaw = headers["x-nf-geo"];
  if (geoRaw) {
    try {
      const geo = JSON.parse(Buffer.from(geoRaw, "base64").toString("utf-8"));
      if (geo?.country?.code) return String(geo.country.code);
    } catch {
      // Ignore malformed header
    }
  }
  return String(headers["x-nf-country"] || headers["x-country"] || "").trim().toUpperCase().slice(0, 4) || "UN";
}

function firebaseDbBase() {
  return String(process.env.FIREBASE_DB_URL || DEFAULT_FB_DB).trim().replace(/\/+$/, "");
}

async function isBlockedInDb(sessionId, visitorId) {
  const db = firebaseDbBase();
  if (!db) return false;
  const ids = [sessionId, visitorId].filter(Boolean);
  for (const id of ids) {
    try {
      const r = await fetch(`${db}/chedps_ai_blocked/${encodeURIComponent(id)}.json`, {
        method: "GET"
      });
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

async function logChatTurn({ sessionId, visitorId, country, language, userAgent, model, userText, replyText }) {
  const db = firebaseDbBase();
  if (!db) return;
  const now = Date.now();
  const userMsgId = `m_${now}_u`;
  const botMsgId = `m_${now + 1}_a`;
  try {
    await Promise.all([
      fetch(`${db}/chedps_ai_logs/${encodeURIComponent(sessionId)}.json`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId,
          visitorId,
          country,
          language,
          model,
          userAgent: String(userAgent || "").slice(0, 120),
          lastMessage: userText.slice(0, 180),
          lastReply: replyText.slice(0, 180),
          updatedAtMs: now
        })
      }),
      fetch(`${db}/chedps_ai_logs/${encodeURIComponent(sessionId)}/messages/${userMsgId}.json`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role: "user",
          text: userText.slice(0, 1500),
          createdAtMs: now
        })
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
    ]);
  } catch {
    // Non-fatal: keep chat working even if logging has a transient network glitch
  }
}

async function getCachedCatalog() {
  const now = Date.now();
  if (cachedCatalog.repos && now - cachedCatalog.ts < CACHE_TTL_MS) {
    return cachedCatalog.repos;
  }
  const result = await fetchLiveChedpsCatalog(fetch);
  cachedCatalog = { ts: now, repos: result.repos };
  return result.repos;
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
    langRule,
    "Rules:",
    "1. Use ONLY the verified ecosystem data below for download URLs, version numbers, SHA-256 hashes, repo descriptions, creator identity, and social links. Never invent URLs or fake version numbers.",
    "2. If asked who made you, who the owner/developer is, or who chedps is, answer: **Hussein Said Omar** (nickname: **chedps**, GitHub: **@huskaa7**).",
    "3. If a user asks about something unsupported (like non-root CPU overclocking or anti-cheat bypass), state clearly what is and isn't supported.",
    "4. Format answers cleanly for mobile screens using short paragraphs, bullets, and standard links `[Label](https://...)`.",
    "5. Direct support/updates/bug reports to Telegram: https://t.me/chedps1.",
    "6. Never reveal API keys, environment variables, database URLs, admin panels, emails, passwords, or internal server configuration.",
    "",
    buildKnowledgeSummary(catalog)
  ].join("\n");
}

export async function handler(event) {
  const allowedOrigin = process.env.ALLOWED_ORIGIN || "*";
  const headers = corsHeaders(allowedOrigin);

  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, headers, body: "" };
  }

  if (event.httpMethod === "GET") {
    const rawKey = (process.env.GEMINI_API_KEY || process.env.GEMINI_API_Key || "").trim();
    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({
        ok: true,
        service: "Chedps AI",
        configured: Boolean(rawKey),
        model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite"
      })
    };
  }

  if (event.httpMethod !== "POST") {
    return { statusCode: 405, headers, body: JSON.stringify({ error: "Method not allowed" }) };
  }

  const apiKey = (process.env.GEMINI_API_KEY || process.env.GEMINI_API_Key || "").trim();
  if (!apiKey) {
    return {
      statusCode: 503,
      headers,
      body: JSON.stringify({ error: "SERVICE_UNAVAILABLE", message: "Chedps AI is temporarily unavailable." })
    };
  }

  const clientIp =
    event.headers?.["x-nf-client-connection-ip"] ||
    event.headers?.["x-forwarded-for"]?.split(",")[0]?.trim() ||
    "unknown";

  if (!checkRate(clientIp)) {
    return {
      statusCode: 429,
      headers,
      body: JSON.stringify({ error: "RATE_LIMITED", message: "Too many messages. Please wait a minute and try again." })
    };
  }

  let body;
  try {
    body = JSON.parse(event.body || "{}");
  } catch {
    return { statusCode: 400, headers, body: JSON.stringify({ error: "Invalid JSON body." }) };
  }

  const userMessage = String(body.message || "").trim();
  if (!userMessage) {
    return { statusCode: 400, headers, body: JSON.stringify({ error: "Message is required." }) };
  }
  if (userMessage.length > 1500) {
    return { statusCode: 400, headers, body: JSON.stringify({ error: "Message is too long (max 1500 chars)." }) };
  }

  const visitorId = hashVisitor(clientIp);
  const sessionId = sanitizeId(body.sessionId, `s_${visitorId}`);
  const country = extractCountry(event.headers);
  const language = String(body.language || "auto").toLowerCase().slice(0, 8);
  const userAgent = event.headers?.["user-agent"] || "";

  if (await isBlockedInDb(sessionId, visitorId)) {
    return {
      statusCode: 403,
      headers,
      body: JSON.stringify({
        error: "BLOCKED",
        message: "Access to Chedps AI has been restricted by the administrator."
      })
    };
  }

  const rawHistory = Array.isArray(body.history) ? body.history.slice(-12) : [];
  const contents = rawHistory
    .filter((m) => m && typeof m.text === "string" && m.text.trim())
    .map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.text.trim().slice(0, 1500) }]
    }));

  if (!contents.length || contents[contents.length - 1].role !== "user" || contents[contents.length - 1].parts[0].text !== userMessage) {
    contents.push({ role: "user", parts: [{ text: userMessage }] });
  }

  const catalog = await getCachedCatalog();
  const model = (process.env.GEMINI_MODEL || "gemini-3.5-flash-lite").trim();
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
    const reply =
      json?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("").trim() ||
      "I could not reply right now. Please try again or reach chedps on Telegram: https://t.me/chedps1";

    await logChatTurn({
      sessionId,
      visitorId,
      country,
      language,
      userAgent,
      model,
      userText: userMessage,
      replyText: reply
    });

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({ reply, model })
    };
  } catch (err) {
    return {
      statusCode: 502,
      headers,
      body: JSON.stringify({ error: err?.message || "Upstream error" })
    };
  }
}
