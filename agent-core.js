import { executeToolCall, GEMINI_FUNCTION_DECLARATIONS } from "./agent-tools.js";
import { buildKnowledgeSummary, FALLBACK_GITHUB_REPOS } from "./knowledge.js";
import { localTodayIso } from "./storage.js";

const API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const PROXY_ENDPOINT = "/.netlify/functions/chedps-ai";

function buildSystemPrompt(settings, catalog) {
  const now = new Date();
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "local";
  const langRule =
    settings.language === "en"
      ? "Reply clearly and concisely in English."
      : settings.language === "ar"
        ? "Reply clearly and concisely in Arabic (keep URLs and filenames in English)."
        : settings.language === "so"
          ? "Always reply naturally and concisely in Somali (keep technical names, links, and module filenames exact)."
          : "Detect the user's language automatically (Somali, English, Arabic, Hindi, Spanish, French, Portuguese, etc.) and reply in that exact language.";

  const extra = String(settings.customInstructions || "").trim();

  return [
    `You are **${settings.agentName || "Chedps AI"}**, the official AI assistant for **${settings.ownerName || "chedps"}** (@huskaa7).`,
    `Current local date/time: ${now.toLocaleString()} (ISO date: ${localTodayIso()}, timezone: ${tz}).`,
    langRule,
    "You know the entire public Chedps ecosystem (ChedpsXTweaks APK, all public GitHub modules, releases, and Telegram/TikTok/YouTube links) AND you have real local workspace tools for tasks, reminders, daily schedule, and notes.",
    "Always call tools before claiming you added, viewed, completed, deleted, reminded, scheduled, or saved anything.",
    "For daily planning or 'qorshaha maanta', call get_daily_briefing first.",
    "For relative reminders like '2 saac kadib' or '30 daqiiqo kadib', pass minutesFromNow (e.g. 120 or 30).",
    "Use ONLY the verified ecosystem links below. Never invent URLs, fake version numbers, or disclose private admin details.",
    "Keep answers concise and mobile-friendly with clickable links.",
    extra ? `Owner custom instructions: ${extra}` : "",
    "",
    buildKnowledgeSummary(catalog || FALLBACK_GITHUB_REPOS)
  ].filter(Boolean).join("\n");
}

function buildRecentHistoryContents(messages, latestUserText) {
  const recent = messages.slice(-14).map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: String(m.text || "") }]
  })).filter((item) => item.parts[0].text.trim().length > 0);
  if (!recent.length || recent[recent.length - 1].role !== "user" || recent[recent.length - 1].parts[0].text !== latestUserText) {
    recent.push({ role: "user", parts: [{ text: latestUserText }] });
  }
  return recent;
}

async function callGemini({ apiKey, model, payload }) {
  const safeModel = encodeURIComponent(String(model || "gemini-3.5-flash-lite").trim());
  const url = `${API_BASE}/${safeModel}:generateContent`;
  const resp = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey.trim()
    },
    body: JSON.stringify(payload)
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(json?.error?.message || `HTTP ${resp.status}`);
  }
  return json;
}

export async function checkPublicProxyStatus() {
  try {
    const resp = await fetch(PROXY_ENDPOINT, { method: "GET" });
    if (!resp.ok) return { available: false, configured: false };
    const json = await resp.json().catch(() => ({}));
    return {
      available: Boolean(json?.ok),
      configured: Boolean(json?.configured),
      model: json?.model || "gemini-3.5-flash-lite"
    };
  } catch {
    return { available: false, configured: false };
  }
}

export async function runPublicProxyTurn({ message, history, language = "auto" }) {
  const cleanHistory = history.slice(-12).map((m) => ({
    role: m.role === "assistant" ? "assistant" : "user",
    text: String(m.text || "").slice(0, 1500)
  }));
  const resp = await fetch(PROXY_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, history: cleanHistory, language })
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(json?.message || json?.error || `HTTP ${resp.status}`);
  }
  return {
    replyText: json.reply || "No reply returned.",
    toolBadges: ["Live GitHub + APK Knowledge"]
  };
}

export async function testGeminiConnection(apiKey, model) {
  const res = await callGemini({
    apiKey,
    model,
    payload: {
      contents: [{ role: "user", parts: [{ text: "Reply with exactly: OK" }] }],
      generationConfig: { maxOutputTokens: 16, temperature: 0 }
    }
  });
  const txt = res?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("").trim();
  return txt || "Connected";
}

export async function runAgentTurn({ data, catalog, userText, onDataMutated }) {
  const { geminiApiKey, model } = data.settings;
  if (!geminiApiKey || !geminiApiKey.trim()) {
    throw new Error("NO_API_KEY");
  }

  const activeCatalog = catalog && catalog.length ? catalog : FALLBACK_GITHUB_REPOS;
  const contents = buildRecentHistoryContents(data.messages, userText);
  const systemInstruction = { parts: [{ text: buildSystemPrompt(data.settings, activeCatalog) }] };
  const tools = [{ functionDeclarations: GEMINI_FUNCTION_DECLARATIONS }];
  const toolBadges = [];
  let anyMutated = false;

  for (let round = 0; round < 5; round++) {
    const resp = await callGemini({
      apiKey: geminiApiKey,
      model,
      payload: {
        systemInstruction,
        contents,
        tools,
        generationConfig: {
          temperature: 0.45,
          maxOutputTokens: 1200
        }
      }
    });

    const parts = resp?.candidates?.[0]?.content?.parts || [];
    if (!parts.length) {
      return {
        replyText: "Ma helin jawaab. Fadlan mar kale isku day.",
        toolBadges,
        mutated: anyMutated
      };
    }

    const fnCalls = parts.filter((p) => p.functionCall);
    if (!fnCalls.length) {
      const replyText = parts.map((p) => p.text || "").join("").trim() || "Waayahay, waan dhammeeyey.";
      return { replyText, toolBadges, mutated: anyMutated };
    }

    contents.push({ role: "model", parts });

    const responseParts = [];
    for (const part of fnCalls) {
      const { name, args } = part.functionCall;
      const exec = executeToolCall(data, name, args || {}, activeCatalog);
      toolBadges.push(exec.badge);
      if (exec.mutated) {
        anyMutated = true;
        if (onDataMutated) onDataMutated();
      }
      responseParts.push({
        functionResponse: { name, response: exec.result }
      });
    }

    contents.push({ role: "user", parts: responseParts });
  }

  return {
    replyText: "Hawlaha waan fuliyey. Fadlan eeg qaybta Personal.",
    toolBadges,
    mutated: anyMutated
  };
}
