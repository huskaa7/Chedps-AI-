import { FALLBACK_GITHUB_REPOS, fetchLiveChedpsCatalog, formatBytes } from "./knowledge.js";

const $ = (id) => document.getElementById(id);
const PROXY_ENDPOINT = "/.netlify/functions/chedps-ai";
const SESSION_KEY = "chedps_ai_session_id";
const CHAT_KEY = "chedps_ai_chat_history_v1";
const LANG_KEY = "chedps_ai_lang";
const DISMISS_NOTICE_KEY = "chedps_ai_dismissed_notice";

function getSessionId() {
  let id = localStorage.getItem(SESSION_KEY);
  if (!id || id.length < 8) {
    id = "s_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 10);
    localStorage.setItem(SESSION_KEY, id);
  }
  return id;
}

const sessionId = getSessionId();
let catalog = [...FALLBACK_GITHUB_REPOS];
let catalogMetaText = "Snapshot • tap Refresh Live for GitHub updates";
let messages = [];
let seenAdminReplyIds = new Set();
let language = localStorage.getItem(LANG_KEY) || "auto";
let sending = false;
let currentNoticeKey = "";
let isMaintenance = false;

try {
  // Migrate from old sessionStorage once if localStorage is empty
  const existing = localStorage.getItem(CHAT_KEY) || sessionStorage.getItem("chedps_ai_public_chat_v2");
  const saved = JSON.parse(existing || "[]");
  if (Array.isArray(saved)) {
    messages = saved.slice(-80);
    for (const m of messages) {
      if (m.replyId) seenAdminReplyIds.add(m.replyId);
    }
  }
} catch {
  messages = [];
}

function saveChat() {
  localStorage.setItem(CHAT_KEY, JSON.stringify(messages.slice(-80)));
}

function toast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add("hidden"), 3600);
}

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function safeHref(url) {
  const clean = String(url || "").trim();
  if (/^https?:\/\//i.test(clean)) return clean;
  return "#";
}

function renderMarkdownSafe(text) {
  const lines = escapeHtml(text).split("\n");
  const out = [];
  let inList = false;

  function formatInline(line) {
    const placeholders = [];
    let s = line.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, url) => {
      const idx = placeholders.length;
      placeholders.push(`<a href="${safeHref(url)}" target="_blank" rel="noopener">${label}</a>`);
      return `\u0000LINK_${idx}\u0000`;
    });
    s = s.replace(/(https?:\/\/[^\s<)"']+)/g, (rawUrl) => {
      const clean = rawUrl.replace(/[.,;!?]+$/, "");
      const tail = rawUrl.slice(clean.length);
      return `<a href="${safeHref(clean)}" target="_blank" rel="noopener">${clean}</a>${tail}`;
    });
    s = s
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/`([^`]+)`/g, "<code>$1</code>");
    s = s.replace(/\u0000LINK_(\d+)\u0000/g, (_, idx) => placeholders[Number(idx)] || "");
    return s;
  }

  for (const raw of lines) {
    const trimmed = raw.trim();
    if (/^---+$/.test(trimmed)) {
      if (inList) { out.push("</ul>"); inList = false; }
      out.push('<hr class="md-hr" />');
      continue;
    }
    const headingMatch = trimmed.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      if (inList) { out.push("</ul>"); inList = false; }
      out.push(`<div class="md-heading">${formatInline(headingMatch[1])}</div>`);
      continue;
    }
    if (/^[-*•]\s+/.test(trimmed)) {
      if (!inList) { out.push("<ul>"); inList = true; }
      out.push(`<li>${formatInline(trimmed.replace(/^[-*•]\s+/, ""))}</li>`);
      continue;
    }
    if (inList) { out.push("</ul>"); inList = false; }
    if (trimmed) out.push(`<p>${formatInline(trimmed)}</p>`);
  }
  if (inList) out.push("</ul>");
  return out.join("");
}

function switchTab(tabName) {
  document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === tabName));
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${tabName}`));
}

function openRequestModal(prefillType = "feature_update", prefillMsg = "") {
  $("reqType").value = prefillType || "feature_update";
  if (prefillMsg && !$("reqMessage").value.trim()) {
    $("reqMessage").value = prefillMsg;
  }
  $("requestModal").classList.remove("hidden");
}

function closeRequestModal() {
  $("requestModal").classList.add("hidden");
}

function applyControlState(control) {
  if (!control || typeof control !== "object") return;
  isMaintenance = Boolean(control.maintenanceMode);
  $("maintenanceView").classList.toggle("hidden", !isMaintenance);
  if (isMaintenance) {
    $("maintenanceMessage").textContent = control.maintenanceMessage || "Chedps AI is temporarily under maintenance. Please check back shortly.";
    $("headerStatus").textContent = "Maintenance Mode";
  }

  const hasNotice = Boolean(control.noticeEnabled) && (String(control.noticeTitle || "").trim() || String(control.noticeMessage || "").trim());
  currentNoticeKey = `${control.updatedAtMs || ""}_${control.noticeTitle || ""}`;
  const dismissed = localStorage.getItem(DISMISS_NOTICE_KEY);

  if (hasNotice && dismissed !== currentNoticeKey) {
    const banner = $("aiNoticeBanner");
    banner.classList.remove("hidden", "info", "update", "alert");
    banner.classList.add(control.noticeSeverity || "info");
    $("aiNoticeTitle").textContent = control.noticeTitle || "Admin Notice";
    $("aiNoticeText").textContent = control.noticeMessage || "";
    const url = String(control.noticeUrl || "").trim();
    const linkEl = $("aiNoticeLink");
    if (/^https?:\/\//i.test(url)) {
      linkEl.href = url;
      linkEl.classList.remove("hidden");
    } else {
      linkEl.classList.add("hidden");
    }
  } else {
    $("aiNoticeBanner").classList.add("hidden");
  }
}

function mergeAdminReplies(replies) {
  if (!Array.isArray(replies) || !replies.length) return false;
  let added = false;
  for (const r of replies) {
    if (!r.id || seenAdminReplyIds.has(r.id)) continue;
    seenAdminReplyIds.add(r.id);
    messages.push({
      role: "admin",
      replyId: r.id,
      text: r.text,
      createdAtMs: Number(r.createdAtMs || Date.now())
    });
    added = true;
  }
  if (added) {
    messages.sort((a, b) => Number(a.createdAtMs || 0) - Number(b.createdAtMs || 0));
    saveChat();
    renderChat();
    toast("New reply from chedps (Admin)!");
  }
  return added;
}

async function pollServerState(forceFresh = false) {
  try {
    const qs = `sessionId=${encodeURIComponent(sessionId)}${forceFresh ? "&fresh=1" : ""}`;
    const resp = await fetch(`${PROXY_ENDPOINT}?${qs}`, { method: "GET" });
    if (!resp.ok) return;
    const json = await resp.json().catch(() => ({}));
    applyControlState(json.control);
    if (!isMaintenance) {
      $("headerStatus").textContent = json?.configured
        ? "Online • Ready to help"
        : "Offline • Maintenance";
    }
    mergeAdminReplies(json.adminReplies);
  } catch {
    if (!isMaintenance) $("headerStatus").textContent = "Online • Chedps AI";
  }
}

function renderCatalog() {
  $("catalogMeta").textContent = catalogMetaText;
  const el = $("catalogList");
  if (!catalog.length) {
    el.innerHTML = '<div class="muted">No public modules available.</div>';
    return;
  }
  el.innerHTML = catalog.map((r) => {
    const rel = r.latestRelease;
    const asset = rel?.assets?.[0];
    const safeName = escapeHtml(r.name);
    const safeUrl = escapeHtml(safeHref(r.url));
    const dlBtn = asset?.url
      ? `<a class="btn btn-primary btn-sm" href="${escapeHtml(safeHref(asset.url))}" target="_blank" rel="noopener">Download${asset.size ? ` (${formatBytes(asset.size)})` : ""}</a>`
      : rel?.url
        ? `<a class="btn btn-primary btn-sm" href="${escapeHtml(safeHref(rel.url))}" target="_blank" rel="noopener">Releases</a>`
        : "";
    return `
      <div class="item-card">
        <div class="row-between">
          <div class="item-title">${safeName}</div>
          <div class="btn-group">
            <span class="badge ok">${escapeHtml(r.kind || "Module")}</span>
            ${rel?.tag ? `<span class="badge">${escapeHtml(rel.tag)}</span>` : ""}
          </div>
        </div>
        <div class="item-sub">${escapeHtml(r.description)}</div>
        <div class="muted">Updated: ${escapeHtml(r.updatedAt || "-")} • Stars: ${Number(r.stars || 0)}</div>
        <div class="btn-group">
          ${dlBtn}
          <a class="btn btn-secondary btn-sm" href="${safeUrl}" target="_blank" rel="noopener">GitHub</a>
          <button type="button" class="btn btn-secondary btn-sm" data-askrepo="${safeName}">Ask AI</button>
        </div>
      </div>`;
  }).join("");

  el.querySelectorAll("[data-askrepo]").forEach((btn) => {
    btn.addEventListener("click", () => {
      switchTab("chat");
      sendMessage(`Explain ${btn.dataset.askrepo} by chedps, how to install it, and give the download link.`);
    });
  });
}

async function refreshLiveCatalog(showToast = false) {
  $("btnRefreshCatalog").disabled = true;
  const res = await fetchLiveChedpsCatalog(fetch);
  catalog = res.repos;
  catalogMetaText = res.source === "live"
    ? `Live from GitHub (@huskaa7) • ${catalog.length} public repos`
    : `Verified catalog • ${catalog.length} public repos`;
  renderCatalog();
  $("btnRefreshCatalog").disabled = false;
  if (showToast) toast(catalogMetaText);
}

function renderChat() {
  const el = $("chatMessages");
  if (!messages.length) {
    el.innerHTML = `
      <div class="msg assistant">
        <div class="msg-body">
          <p><strong>Welcome to Chedps AI!</strong></p>
          <p>Official assistant by <strong>Hussein Said Omar (chedps)</strong>. Your conversation stays saved on this device when you return.</p>
          <ul>
            <li><strong>ChedpsXTweaks v1.0.1 APK</strong> (download, Shizuku, Non-Root &amp; Root)</li>
            <li><strong>All Chedps GitHub Modules</strong> (CHEDPS-TWEAKS, Thermal Controller, Gyro Fix, HDR+120FPS, Bullet Registration)</li>
            <li><strong>Updates / Features / Video Orders:</strong> Tell me what you need and I will forward it privately to the Admin.</li>
          </ul>
        </div>
      </div>`;
    return;
  }
  el.innerHTML = messages.map((m) => {
    const isAdmin = m.role === "admin";
    const cls = m.role === "user" ? "user" : isAdmin ? "admin" : "assistant";
    const adminTag = isAdmin ? '<div class="admin-tag">ADMIN • chedps</div>' : "";
    const reqCta = m.showRequestCta
      ? `<div class="req-cta"><button type="button" class="btn btn-primary btn-sm" data-openreq="${escapeHtml(m.suggestedType || "feature_update")}">Send Request to Admin</button></div>`
      : "";
    const time = m.createdAtMs
      ? new Date(m.createdAtMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      : "";
    return `
      <div class="msg ${cls}">
        ${adminTag}
        <div class="msg-body">${renderMarkdownSafe(m.text)}</div>
        ${reqCta}
        ${time ? `<div class="msg-meta">${time}</div>` : ""}
      </div>`;
  }).join("");

  el.querySelectorAll("[data-openreq]").forEach((btn) => {
    btn.addEventListener("click", () => openRequestModal(btn.dataset.openreq));
  });
  el.scrollTop = el.scrollHeight;
}

async function sendMessage(text) {
  const clean = String(text || "").trim();
  if (!clean || sending || isMaintenance) return;

  sending = true;
  $("btnSend").disabled = true;
  $("chatInput").value = "";
  $("chatInput").style.height = "auto";

  messages.push({ role: "user", text: clean, createdAtMs: Date.now() });
  saveChat();
  renderChat();

  const thinking = document.createElement("div");
  thinking.className = "msg assistant";
  thinking.innerHTML = '<div class="muted">Thinking...</div>';
  $("chatMessages").appendChild(thinking);
  $("chatMessages").scrollTop = $("chatMessages").scrollHeight;

  try {
    const history = messages.slice(0, -1).slice(-12).map((m) => ({
      role: m.role === "user" ? "user" : "assistant",
      text: String(m.text || "").slice(0, 1500)
    }));
    const resp = await fetch(PROXY_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId,
        message: clean,
        history,
        language
      })
    });
    const json = await resp.json().catch(() => ({}));
    if (resp.status === 503 && json?.error === "MAINTENANCE") {
      applyControlState({ maintenanceMode: true, maintenanceMessage: json.message });
      return;
    }
    if (!resp.ok) {
      throw new Error(json?.message || json?.error || `HTTP ${resp.status}`);
    }
    messages.push({
      role: "assistant",
      text: json.reply || "No reply returned.",
      showRequestCta: Boolean(json.openRequestForm),
      suggestedType: json.suggestedType || "feature_update",
      createdAtMs: Date.now()
    });
  } catch (err) {
    messages.push({
      role: "assistant",
      text: `${err.message}\n\nCommunity support: [t.me/chedps1](https://t.me/chedps1)`,
      createdAtMs: Date.now()
    });
  } finally {
    saveChat();
    sending = false;
    $("btnSend").disabled = false;
    renderChat();
  }
}

async function submitClientRequest(e) {
  e.preventDefault();
  const btn = $("btnSubmitReq");
  btn.disabled = true;
  try {
    const payload = {
      action: "submit_request",
      sessionId,
      language,
      reqType: $("reqType").value,
      name: $("reqName").value.trim(),
      contact: $("reqContact").value.trim(),
      message: $("reqMessage").value.trim()
    };
    const resp = await fetch(PROXY_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(json?.message || json?.error || `HTTP ${resp.status}`);

    $("reqMessage").value = "";
    closeRequestModal();
    messages.push({
      role: "assistant",
      text: "Your request has been sent privately to **Hussein Said Omar (chedps)**. The admin will review it and contact you soon.",
      createdAtMs: Date.now()
    });
    saveChat();
    renderChat();
    switchTab("chat");
    toast("Request sent privately to Admin!");
  } catch (err) {
    toast("Failed: " + err.message);
  } finally {
    btn.disabled = false;
  }
}

function setupVoiceInput() {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const btn = $("btnMic");
  if (!SpeechRec) {
    btn.classList.add("hidden");
    return;
  }
  let rec = null;
  btn.addEventListener("click", () => {
    if (rec) {
      rec.stop();
      rec = null;
      btn.classList.remove("recording");
      return;
    }
    rec = new SpeechRec();
    rec.lang = language === "ar" ? "ar-SA" : language === "so" ? "so-SO" : "en-US";
    rec.interimResults = false;
    rec.onstart = () => btn.classList.add("recording");
    rec.onresult = (e) => {
      const txt = e.results?.[0]?.[0]?.transcript || "";
      if (txt) $("chatInput").value = ($("chatInput").value + " " + txt).trim();
    };
    rec.onerror = () => toast("Voice input unavailable in this browser.");
    rec.onend = () => {
      btn.classList.remove("recording");
      rec = null;
    };
    rec.start();
  });
}

function bindEvents() {
  document.querySelectorAll(".nav-btn").forEach((b) => b.addEventListener("click", () => switchTab(b.dataset.tab)));
  $("langQuick").value = language;
  $("langQuick").addEventListener("change", (e) => {
    language = e.target.value;
    localStorage.setItem(LANG_KEY, language);
  });
  $("btnAskAboutApk").addEventListener("click", () => {
    switchTab("chat");
    sendMessage("Tell me all features of ChedpsXTweaks v1.0.1 APK, SHA-256, and give me the download link.");
  });
  $("btnRefreshCatalog").addEventListener("click", () => refreshLiveCatalog(true));
  $("quickChips").querySelectorAll("[data-prompt]").forEach((c) => {
    c.addEventListener("click", () => sendMessage(c.dataset.prompt));
  });
  $("btnOpenReqChip").addEventListener("click", () => openRequestModal("feature_update"));
  $("btnOpenReqChannels").addEventListener("click", () => openRequestModal("direct_help"));
  $("btnCloseReq").addEventListener("click", closeRequestModal);
  $("requestModal").addEventListener("click", (e) => {
    if (e.target === $("requestModal")) closeRequestModal();
  });
  $("requestForm").addEventListener("submit", submitClientRequest);

  $("btnDismissNotice").addEventListener("click", () => {
    localStorage.setItem(DISMISS_NOTICE_KEY, currentNoticeKey);
    $("aiNoticeBanner").classList.add("hidden");
  });
  $("btnRetryMaint").addEventListener("click", () => pollServerState(true));

  $("btnClearChat").addEventListener("click", () => {
    messages = [];
    saveChat();
    renderChat();
    toast("Chat cleared");
  });

  const chatInput = $("chatInput");
  chatInput.addEventListener("input", () => {
    chatInput.style.height = "auto";
    chatInput.style.height = Math.min(120, chatInput.scrollHeight) + "px";
  });
  chatInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage(chatInput.value);
    }
  });
  $("chatForm").addEventListener("submit", (e) => {
    e.preventDefault();
    sendMessage(chatInput.value);
  });
  setupVoiceInput();
}

async function boot() {
  renderCatalog();
  renderChat();
  bindEvents();
  refreshLiveCatalog(false);
  await pollServerState(true);
  setInterval(() => pollServerState(false), 20_000);
}

boot();
