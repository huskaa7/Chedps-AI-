import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getDatabase,
  ref,
  get,
  set,
  remove
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js";
import { FALLBACK_GITHUB_REPOS, fetchLiveChedpsCatalog, formatBytes, getLatestApk } from "./knowledge.js";
import { createVoiceRecorder, prepareMediaFromFile, triggerDownload } from "./media-utils.js";

const $ = (id) => document.getElementById(id);
const PROXY_ENDPOINT = "/.netlify/functions/chedps-ai";
const LANG_KEY = "chedps_ai_lang";
const DISMISS_NOTICE_KEY = "chedps_ai_dismissed_notice";
const CATALOG_REFRESH_MS = 5 * 60_000;

let auth = null;
let db = null;
let currentUser = null;
let isSignUpMode = false;
let sessionId = "";
let pollTimer = null;

let catalog = [...FALLBACK_GITHUB_REPOS];
let latestApk = getLatestApk(catalog);
let lastCatalogSyncMs = 0;
let catalogMetaText = "Snapshot • tap Refresh Live for GitHub updates";
let messages = [];
let seenAdminReplyIds = new Set();
let deletedMsgIds = new Set();
let mediaBlobs = new Map();
let pendingMedia = null;
let language = localStorage.getItem(LANG_KEY) || "auto";
let sending = false;
let currentNoticeKey = "";
let isMaintenance = false;
let voiceRecorder = null;

function userChatCacheKey() {
  return currentUser ? `chedps_ai_chat_${currentUser.uid}` : "chedps_ai_chat_history_v1";
}

function userChatPath(msgId = "") {
  if (!currentUser) return "";
  return msgId
    ? `chedps_ai_user_chats/${currentUser.uid}/messages/${msgId}`
    : `chedps_ai_user_chats/${currentUser.uid}/messages`;
}

function compactMessageForSave(m) {
  const out = {
    role: m.role,
    text: String(m.text || ""),
    createdAtMs: Number(m.createdAtMs || Date.now())
  };
  if (m.msgId) out.msgId = m.msgId;
  if (m.replyId) out.replyId = m.replyId;
  if (m.showRequestCta) out.showRequestCta = true;
  if (m.suggestedType) out.suggestedType = m.suggestedType;
  if (m.mediaMeta) out.mediaMeta = m.mediaMeta;
  return out;
}

function saveLocalCache() {
  const compact = messages.slice(-100).map(compactMessageForSave);
  try {
    localStorage.setItem(userChatCacheKey(), JSON.stringify(compact));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

async function saveMessageToCloud(msg) {
  if (!db || !currentUser || !msg.msgId) return;
  try {
    await set(ref(db, userChatPath(msg.msgId)), compactMessageForSave(msg));
  } catch {
    // Local cache keeps it if offline
  }
}

async function loadCloudHistory() {
  messages = [];
  seenAdminReplyIds = new Set();
  if (!currentUser) return;

  // Load instant local cache first
  try {
    const cached = JSON.parse(localStorage.getItem(userChatCacheKey()) || "[]");
    if (Array.isArray(cached)) {
      messages = cached.slice(-100);
      for (const m of messages) {
        if (m.replyId) seenAdminReplyIds.add(m.replyId);
      }
    }
  } catch {
    messages = [];
  }
  renderChat();

  // Then merge authoritative cloud history from Firebase (restores across phones/browsers!)
  if (!db) return;
  try {
    const snap = await get(ref(db, userChatPath()));
    if (snap.exists()) {
      const val = snap.val() || {};
      const byId = new Map();
      for (const m of messages) {
        const k = m.msgId || m.replyId || `loc_${m.createdAtMs}_${m.role}`;
        byId.set(k, m);
      }
      for (const [mid, mv] of Object.entries(val)) {
        if (!mv || deletedMsgIds.has(mid)) continue;
        byId.set(mid, { ...mv, msgId: mv.msgId || mid });
        if (mv.replyId) seenAdminReplyIds.add(mv.replyId);
      }
      messages = Array.from(byId.values())
        .sort((a, b) => Number(a.createdAtMs || 0) - Number(b.createdAtMs || 0))
        .slice(-100);
      saveLocalCache();
      renderChat();
    }
  } catch {
    // Keep local cache silently if rules haven't been published yet
  }
}

function toast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add("hidden"), 3800);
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

function renderFeaturedApk() {
  latestApk = getLatestApk(catalog);
  const badge = $("featuredApkBadge");
  const title = $("featuredApkTitle");
  const desc = $("featuredApkDesc");
  const sha = $("featuredApkSha");
  const dl = $("featuredApkDl");
  const repo = $("featuredApkRepo");
  const chip = $("chipLatestApk");

  if (badge) badge.textContent = `FEATURED APK • ${latestApk.tag.toUpperCase()}`;
  if (title) title.textContent = latestApk.name;
  if (desc) {
    desc.textContent = `Universal Android 7–17 Gaming Optimization APK (${latestApk.sizeLabel}) — 35 Non-Root + 15 Root tweaks, 76 Pro Suite controls, Ultra Cleaner, JSON Configs, Installed Games Optimizer, optional Shizuku, and 7 languages.`;
  }
  if (sha) {
    if (latestApk.sha256) {
      sha.textContent = `SHA-256: ${latestApk.sha256}`;
      sha.classList.remove("hidden");
    } else {
      sha.classList.add("hidden");
    }
  }
  if (dl) {
    dl.href = safeHref(latestApk.downloadUrl);
    dl.textContent = `Download APK ${latestApk.tag}`;
  }
  if (repo) repo.href = safeHref(latestApk.repoUrl);
  if (chip) chip.textContent = `APK ${latestApk.tag}`;
}

function switchTab(tabName) {
  document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === tabName));
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${tabName}`));
  if (tabName === "modules" && Date.now() - lastCatalogSyncMs > CATALOG_REFRESH_MS) {
    refreshLiveCatalog(false);
  }
}

function openRequestModal(prefillType = "feature_update", prefillMsg = "") {
  $("reqType").value = prefillType || "feature_update";
  if (prefillMsg && !$("reqMessage").value.trim()) {
    $("reqMessage").value = prefillMsg;
  }
  if (currentUser && !$("reqName").value.trim()) {
    $("reqName").value = currentUser.displayName || currentUser.email?.split("@")[0] || "";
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
    if (!r.id || seenAdminReplyIds.has(r.id) || deletedMsgIds.has(r.id)) continue;
    seenAdminReplyIds.add(r.id);
    const entry = {
      role: "admin",
      msgId: r.id,
      replyId: r.id,
      text: r.text,
      createdAtMs: Number(r.createdAtMs || Date.now())
    };
    messages.push(entry);
    saveMessageToCloud(entry);
    added = true;
  }
  if (added) {
    messages.sort((a, b) => Number(a.createdAtMs || 0) - Number(b.createdAtMs || 0));
    saveLocalCache();
    renderChat();
    toast("New reply from chedps (Admin)!");
  }
  return added;
}

function applyDeletedMsgIds(ids) {
  if (!Array.isArray(ids) || !ids.length) return;
  let removed = false;
  for (const id of ids) {
    if (id) deletedMsgIds.add(id);
  }
  const next = messages.filter((m) => {
    const k = m.msgId || m.replyId;
    if (k && deletedMsgIds.has(k)) {
      removed = true;
      return false;
    }
    return true;
  });
  if (removed) {
    messages = next;
    saveLocalCache();
    renderChat();
  }
}

async function pollServerState(forceFresh = false) {
  if (!sessionId) return;
  try {
    const qs = `sessionId=${encodeURIComponent(sessionId)}${forceFresh ? "&fresh=1" : ""}`;
    const resp = await fetch(`${PROXY_ENDPOINT}?${qs}`, { method: "GET" });
    if (!resp.ok) return;
    const json = await resp.json().catch(() => ({}));
    applyControlState(json.control);
    if (json.latestApk && json.latestApk.tag && (!lastCatalogSyncMs || forceFresh)) {
      latestApk = json.latestApk;
      const badge = $("featuredApkBadge");
      if (badge) badge.textContent = `FEATURED APK • ${latestApk.tag.toUpperCase()}`;
      const dl = $("featuredApkDl");
      if (dl) {
        dl.href = safeHref(latestApk.downloadUrl);
        dl.textContent = `Download APK ${latestApk.tag}`;
      }
      const sha = $("featuredApkSha");
      if (sha && latestApk.sha256) {
        sha.textContent = `SHA-256: ${latestApk.sha256}`;
        sha.classList.remove("hidden");
      }
      const chip = $("chipLatestApk");
      if (chip) chip.textContent = `APK ${latestApk.tag}`;
      if (!messages.length) renderChat();
    }
    if (!isMaintenance && currentUser) {
      const label = currentUser.displayName || currentUser.email?.split("@")[0] || "Member";
      $("headerStatus").textContent = json?.configured
        ? `${label} • Cloud Saved`
        : "Offline • Maintenance";
    }
    applyDeletedMsgIds(json.deletedMsgIds);
    mergeAdminReplies(json.adminReplies);
  } catch {
    if (!isMaintenance) $("headerStatus").textContent = "Online • Chedps AI";
  }
}

function renderCatalog() {
  renderFeaturedApk();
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
      sendMessage(`Explain ${btn.dataset.askrepo} by chedps, how to install it, and give the latest download link.`);
    });
  });
}

async function refreshLiveCatalog(showToast = false) {
  $("btnRefreshCatalog").disabled = true;
  const res = await fetchLiveChedpsCatalog(fetch);
  catalog = res.repos;
  lastCatalogSyncMs = Date.now();
  catalogMetaText = res.source === "live"
    ? `Live from GitHub (@huskaa7) • ${catalog.length} public repos`
    : `Verified catalog • ${catalog.length} public repos`;
  renderCatalog();
  if (!messages.length) renderChat();
  $("btnRefreshCatalog").disabled = false;
  if (showToast) toast(catalogMetaText);
}

function renderMediaPreviewBar() {
  const bar = $("mediaPreviewBar");
  const info = $("mediaPreviewInfo");
  if (!pendingMedia) {
    bar.classList.add("hidden");
    info.innerHTML = "";
    return;
  }
  bar.classList.remove("hidden");
  const sizeStr = pendingMedia.size ? ` (${formatBytes(pendingMedia.size)})` : "";
  if (pendingMedia.type === "image") {
    info.innerHTML = `<img src="${pendingMedia.dataUrl}" alt="preview" class="media-thumb-sm" /><span class="media-attach-text">🖼️ ${escapeHtml(pendingMedia.name)}${escapeHtml(sizeStr)}</span>`;
  } else if (pendingMedia.type === "audio") {
    info.innerHTML = `<span class="media-attach-text">🎤 ${escapeHtml(pendingMedia.name)}${escapeHtml(sizeStr)}</span>`;
  } else if (pendingMedia.type === "video") {
    info.innerHTML = `<span class="media-attach-text">🎬 ${escapeHtml(pendingMedia.name)}${escapeHtml(sizeStr)}</span>`;
  } else {
    info.innerHTML = `<span class="media-attach-text">📄 ${escapeHtml(pendingMedia.name)}${escapeHtml(sizeStr)}</span>`;
  }
}

function clearPendingMedia() {
  pendingMedia = null;
  ["pickImage", "pickVideo", "pickAudio", "pickDoc"].forEach((id) => {
    const el = $(id);
    if (el) el.value = "";
  });
  renderMediaPreviewBar();
}

function renderMsgMediaHtml(m, idx) {
  const meta = m.mediaMeta;
  if (!meta) return "";
  const blobUrl = (m.msgId && mediaBlobs.get(m.msgId)) || mediaBlobs.get(`local_${idx}`) || "";
  const safeName = escapeHtml(meta.name || "attachment");
  const sizeTxt = meta.size ? ` • ${formatBytes(meta.size)}` : "";

  if (meta.type === "image") {
    if (blobUrl) return `<div class="msg-media"><img src="${blobUrl}" alt="${safeName}" /></div>`;
    return `<div class="msg-media"><div class="msg-doc-chip"><span>🖼️ ${safeName}${escapeHtml(sizeTxt)}</span></div></div>`;
  }
  if (meta.type === "video") {
    if (blobUrl) return `<div class="msg-media"><video src="${blobUrl}" controls playsinline preload="metadata"></video></div>`;
    return `<div class="msg-media"><div class="msg-doc-chip"><span>🎬 ${safeName}${escapeHtml(sizeTxt)}</span></div></div>`;
  }
  if (meta.type === "audio") {
    if (blobUrl) return `<div class="msg-media"><audio src="${blobUrl}" controls preload="metadata"></audio></div>`;
    return `<div class="msg-media"><div class="msg-doc-chip"><span>🎤 ${safeName}${escapeHtml(sizeTxt)}</span></div></div>`;
  }
  return `<div class="msg-media"><div class="msg-doc-chip"><span>📄 ${safeName}${escapeHtml(sizeTxt)}</span>${blobUrl ? `<button type="button" class="link-btn" data-dl-idx="${idx}">Save</button>` : ""}</div></div>`;
}

function renderChat() {
  const el = $("chatMessages");
  if (!messages.length) {
    el.innerHTML = `
      <div class="msg assistant">
        <div class="msg-body">
          <p><strong>Welcome to Chedps AI!</strong></p>
          <p>Your chats are now saved to your account across devices. Send text, <strong>voice notes</strong>, <strong>pictures</strong>, <strong>short videos</strong>, or <strong>documents</strong>.</p>
          <ul>
            <li><strong>${escapeHtml(latestApk.name)} ${escapeHtml(latestApk.tag)} APK</strong> (auto-synced from GitHub!)</li>
            <li><strong>All Chedps GitHub Modules</strong> (CHEDPS-TWEAKS, Thermal Controller, Gyro Fix, HDR+120FPS, Bullet Registration)</li>
            <li><strong>Community Group:</strong> <a href="/group">/group</a> (uses this same account — no second login!).</li>
          </ul>
        </div>
      </div>`;
    return;
  }
  el.innerHTML = messages.map((m, idx) => {
    const isAdmin = m.role === "admin";
    const cls = m.role === "user" ? "user" : isAdmin ? "admin" : "assistant";
    const adminTag = isAdmin ? '<div class="admin-tag">ADMIN • chedps</div>' : "";
    const mediaHtml = renderMsgMediaHtml(m, idx);
    const bodyHtml = m.text ? `<div class="msg-body">${renderMarkdownSafe(m.text)}</div>` : "";
    const reqCta = m.showRequestCta
      ? `<div class="req-cta"><button type="button" class="btn btn-primary btn-sm" data-openreq="${escapeHtml(m.suggestedType || "feature_update")}">Send Request to Admin</button></div>`
      : "";
    const time = m.createdAtMs
      ? new Date(m.createdAtMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      : "";
    return `
      <div class="msg ${cls}">
        ${adminTag}
        ${mediaHtml}
        ${bodyHtml}
        ${reqCta}
        ${time ? `<div class="msg-meta">${time}</div>` : ""}
      </div>`;
  }).join("");

  el.querySelectorAll("[data-openreq]").forEach((btn) => {
    btn.addEventListener("click", () => openRequestModal(btn.dataset.openreq));
  });
  el.querySelectorAll("[data-dl-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.dlIdx);
      const m = messages[idx];
      const url = (m?.msgId && mediaBlobs.get(m.msgId)) || mediaBlobs.get(`local_${idx}`);
      if (url && m?.mediaMeta) triggerDownload(m.mediaMeta.name, url);
    });
  });
  el.scrollTop = el.scrollHeight;
}

async function sendMessage(text) {
  const clean = String(text || "").trim();
  const mediaToSend = pendingMedia;
  if (!currentUser || (!clean && !mediaToSend) || sending || isMaintenance) return;

  sending = true;
  $("btnSend").disabled = true;
  $("attachMenu").classList.add("hidden");
  $("chatInput").value = "";
  $("chatInput").style.height = "auto";
  clearPendingMedia();

  const localIdx = messages.length;
  const userEntry = {
    role: "user",
    text: clean,
    mediaMeta: mediaToSend
      ? { type: mediaToSend.type, name: mediaToSend.name, mime: mediaToSend.mime, size: mediaToSend.size }
      : undefined,
    createdAtMs: Date.now()
  };
  if (mediaToSend) mediaBlobs.set(`local_${localIdx}`, mediaToSend.dataUrl);
  messages.push(userEntry);
  saveLocalCache();
  renderChat();

  const thinking = document.createElement("div");
  thinking.className = "msg assistant";
  thinking.innerHTML = `<div class="muted">${mediaToSend ? "Analyzing " + escapeHtml(mediaToSend.type) + "..." : "Thinking..."}</div>`;
  $("chatMessages").appendChild(thinking);
  $("chatMessages").scrollTop = $("chatMessages").scrollHeight;

  try {
    const history = messages.slice(0, -1).slice(-12).map((m) => ({
      role: m.role === "user" ? "user" : "assistant",
      text: String(m.text || (m.mediaMeta ? `[Sent ${m.mediaMeta.type}: ${m.mediaMeta.name}]` : "")).slice(0, 1500)
    }));
    const resp = await fetch(PROXY_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId,
        userUid: currentUser.uid,
        userName: currentUser.displayName || currentUser.email?.split("@")[0] || "Member",
        userEmail: currentUser.email || "",
        message: clean,
        media: mediaToSend || undefined,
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
    if (json.userMsgId) {
      userEntry.msgId = json.userMsgId;
      if (mediaToSend) mediaBlobs.set(json.userMsgId, mediaToSend.dataUrl);
      saveMessageToCloud(userEntry);
    }
    if (json.latestApk && json.latestApk.tag) {
      latestApk = json.latestApk;
    }
    const botEntry = {
      role: "assistant",
      msgId: json.replyMsgId || `a_${Date.now()}`,
      text: json.reply || "No reply returned.",
      showRequestCta: Boolean(json.openRequestForm),
      suggestedType: json.suggestedType || "feature_update",
      createdAtMs: Date.now()
    };
    messages.push(botEntry);
    saveMessageToCloud(botEntry);
  } catch (err) {
    messages.push({
      role: "assistant",
      text: `${err.message}\n\nCommunity support: [t.me/chedps1](https://t.me/chedps1)`,
      createdAtMs: Date.now()
    });
  } finally {
    saveLocalCache();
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
      userUid: currentUser?.uid || "",
      userName: currentUser?.displayName || "",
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
    const confirmEntry = {
      role: "assistant",
      msgId: `sys_${Date.now()}`,
      text: "Your request has been sent privately to **Hussein Said Omar (chedps)**. The admin will review it and contact you soon.",
      createdAtMs: Date.now()
    };
    messages.push(confirmEntry);
    saveLocalCache();
    saveMessageToCloud(confirmEntry);
    renderChat();
    switchTab("chat");
    toast("Request sent privately to Admin!");
  } catch (err) {
    toast("Failed: " + err.message);
  } finally {
    btn.disabled = false;
  }
}

function setupMediaControls() {
  const btnAttach = $("btnAttach");
  const menu = $("attachMenu");

  btnAttach.addEventListener("click", (e) => {
    e.stopPropagation();
    menu.classList.toggle("hidden");
  });
  document.addEventListener("click", (e) => {
    if (!menu.classList.contains("hidden") && !menu.contains(e.target) && e.target !== btnAttach) {
      menu.classList.add("hidden");
    }
  });

  menu.querySelectorAll("[data-pick]").forEach((opt) => {
    opt.addEventListener("click", () => {
      menu.classList.add("hidden");
      const kind = opt.dataset.pick;
      const map = { image: "pickImage", video: "pickVideo", audio: "pickAudio", document: "pickDoc" };
      $(map[kind])?.click();
    });
  });

  const bindPicker = (id, kind) => {
    $(id).addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        toast(`Preparing ${kind}...`);
        pendingMedia = await prepareMediaFromFile(file, kind);
        renderMediaPreviewBar();
        toast(`${pendingMedia.name} ready to send`);
      } catch (err) {
        toast(err.message || "Could not attach file.");
        e.target.value = "";
      }
    });
  };
  bindPicker("pickImage", "image");
  bindPicker("pickVideo", "video");
  bindPicker("pickAudio", "audio");
  bindPicker("pickDoc", "document");

  $("btnCancelMedia").addEventListener("click", clearPendingMedia);

  voiceRecorder = createVoiceRecorder({
    maxSeconds: 45,
    onTick: (secs) => {
      const m = Math.floor(secs / 60);
      const s = String(secs % 60).padStart(2, "0");
      $("voiceRecTimer").textContent = `Recording ${m}:${s} / 0:45`;
    },
    onStop: (mediaObj) => {
      $("voiceRecBar").classList.add("hidden");
      $("btnMic").classList.remove("recording");
      pendingMedia = mediaObj;
      renderMediaPreviewBar();
      toast("Voice note ready — tap Send!");
    },
    onError: (msg) => {
      $("voiceRecBar").classList.add("hidden");
      $("btnMic").classList.remove("recording");
      toast(msg);
    }
  });

  $("btnMic").addEventListener("click", async () => {
    menu.classList.add("hidden");
    if (voiceRecorder.isRecording()) {
      voiceRecorder.stop();
      return;
    }
    const started = await voiceRecorder.start();
    if (started) {
      $("voiceRecTimer").textContent = "Recording 0:00 / 0:45";
      $("voiceRecBar").classList.remove("hidden");
      $("btnMic").classList.add("recording");
    }
  });
  $("btnStopVoice").addEventListener("click", () => voiceRecorder.stop());
}

function bindAuthEvents() {
  $("tabSignIn").addEventListener("click", () => {
    isSignUpMode = false;
    $("tabSignIn").classList.add("active");
    $("tabSignUp").classList.remove("active");
    $("authName").classList.add("hidden");
    $("btnAuthSubmit").textContent = "Sign In";
    $("authError").textContent = "";
  });
  $("tabSignUp").addEventListener("click", () => {
    isSignUpMode = true;
    $("tabSignUp").classList.add("active");
    $("tabSignIn").classList.remove("active");
    $("authName").classList.remove("hidden");
    $("btnAuthSubmit").textContent = "Create Account";
    $("authError").textContent = "";
  });
  $("authForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("authError").textContent = "";
    const email = $("authEmail").value.trim();
    const pass = $("authPassword").value;
    const name = $("authName").value.trim();
    try {
      if (isSignUpMode) {
        const cred = await createUserWithEmailAndPassword(auth, email, pass);
        if (name) await updateProfile(cred.user, { displayName: name.slice(0, 32) });
      } else {
        await signInWithEmailAndPassword(auth, email, pass);
      }
    } catch (err) {
      $("authError").textContent = err.message || "Authentication failed.";
    }
  });
  $("btnGoogleSignIn").addEventListener("click", async () => {
    $("authError").textContent = "";
    const provider = new GoogleAuthProvider();
    try {
      await signInWithPopup(auth, provider);
    } catch (err) {
      if (err.code === "auth/popup-blocked" || err.code === "auth/operation-not-supported-in-this-environment") {
        try {
          await signInWithRedirect(auth, provider);
        } catch (rErr) {
          $("authError").textContent = rErr.message || "Google sign-in failed.";
        }
      } else {
        $("authError").textContent = err.message || "Google sign-in failed.";
      }
    }
  });
  $("btnSignOut").addEventListener("click", () => signOut(auth));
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
    sendMessage(`Tell me all features of ChedpsXTweaks ${latestApk.tag} APK, SHA-256, and give me the download link.`);
  });
  $("chipLatestApk").addEventListener("click", () => {
    sendMessage(`Where can I download ChedpsXTweaks APK ${latestApk.tag} and what is new?`);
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

  $("btnClearChat").addEventListener("click", async () => {
    if (!window.confirm("Clear your saved AI chat history?")) return;
    messages = [];
    mediaBlobs.clear();
    clearPendingMedia();
    saveLocalCache();
    if (db && currentUser) {
      try { await remove(ref(db, userChatPath())); } catch { /* ignore */ }
    }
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
  setupMediaControls();
  bindAuthEvents();
}

function boot() {
  renderCatalog();
  bindEvents();

  const fbCfg = window.CHEDPS_FIREBASE_CONFIG;
  if (fbCfg && fbCfg.apiKey) {
    const app = initializeApp(fbCfg);
    auth = getAuth(app);
    db = getDatabase(app);

    getRedirectResult(auth).catch((err) => {
      if (err) $("authError").textContent = err.message || "Redirect sign-in failed.";
    });

    onAuthStateChanged(auth, async (user) => {
      currentUser = user;
      if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
      if (user) {
        sessionId = `u_${user.uid}`;
        $("authView").classList.add("hidden");
        $("appShell").classList.remove("hidden");
        const label = user.displayName || user.email?.split("@")[0] || "Member";
        $("headerStatus").textContent = `${label} • Cloud Saved`;
        await loadCloudHistory();
        refreshLiveCatalog(false);
        await pollServerState(true);
        pollTimer = setInterval(() => pollServerState(false), 20_000);
      } else {
        sessionId = "";
        messages = [];
        mediaBlobs.clear();
        clearPendingMedia();
        $("appShell").classList.add("hidden");
        $("authView").classList.remove("hidden");
      }
    });
  } else {
    $("authError").textContent = "Firebase config missing.";
  }
}

boot();
