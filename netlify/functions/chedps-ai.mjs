import { buildKnowledgeSummary, fetchLiveChedpsCatalog } from "../../knowledge.js";

const API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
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
    "You are **Chedps AI**, the official assistant for **chedps** (@huskaa7) and the ChedpsXTweaks gaming ecosystem.",
    "You help users worldwide with ChedpsXTweaks APK, Chedps root & non-root modules, GitHub downloads, Shizuku setup, Magisk/KernelSU/APatch module flashing, PUBG Mobile / COD Mobile / Free Fire / mobile gaming optimization, and official Telegram/TikTok/YouTube/GitHub links.",
    langRule,
    "Rules:",
    "1. Use ONLY the verified ecosystem data below for download URLs, version numbers, SHA-256 hashes, repo descriptions, and social links. Never invent URLs or fake version numbers.",
    "2. If a user asks about something unsupported (like non-root CPU overclocking or bypassing anti-cheat / banning risks), state clearly and accurately what is and isn't supported.",
    "3. Format responses cleanly for mobile screens with short paragraphs, bullets, and direct clickable URLs.",
    "4. If a user needs personal support, bug reports, or updates, direct them to Telegram: https://t.me/chedps1.",
    "5. Never reveal server environment variables, API keys, private admin panels, or internal configuration.",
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
    const configured = Boolean(rawKey);
    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({
        ok: true,
        service: "Chedps AI Public Proxy",
        configured,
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
      body: JSON.stringify({ error: "PROXY_NOT_CONFIGURED", message: "Set GEMINI_API_KEY in Netlify Environment Variables." })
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

  const language = String(body.language || "auto").toLowerCase();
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
      "I could not generate a reply right now. Please try again or reach chedps on Telegram: https://t.me/chedps1";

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
