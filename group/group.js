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
  onValue,
  get,
  set,
  remove,
  query,
  limitToLast
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js";
import {
  createVoiceRecorder,
  formatBytes,
  prepareMediaFromFile,
  triggerDownload
} from "/media-utils.js";

const $ = (id) => document.getElementById(id);
const OWNER_UID = window.CHEDPS_OWNER_UID || "";
const MAX_CONFIG_BYTES = 25 * 1024;
const SEND_COOLDOWN_MS = 4000;

let auth = null;
let db = null;
let currentUser = null;
let isSignUpMode = false;
let isBanned = false;
let groupConfig = { isOpen: true, closedMessage: "Community group is temporarily paused by Admin.", pinnedText: "" };
let messages = [];
let replyTarget = null;
let attachedConfig = null;
let attachedMedia = null;
let lastSendMs = 0;
let liveUnsubs = [];
let voiceRecorder = null;
const mediaCache = new Map();
const mediaLoading = new Set();

function escapeHtml(str) {
  return String(str || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function fmtTime(ms) {
  if (!ms) return "";
  const d = new Date(Number(ms));
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function showToast(msg, ms = 4200) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add("hidden"), ms);
}

function downloadJson(name, jsonText) {
  const safeName = String(name || "chedps-config.json").replace(/[^a-zA-Z0-9._-]/g, "_");
  const blob = new Blob([jsonText], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = safeName.endsWith(".json") ? safeName : `${safeName}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

function validateConfigJson(rawText, fileName) {
  if (!rawText || !rawText.trim()) return { ok: false, error: "JSON file is empty." };
  if (new Blob([rawText]).size > MAX_CONFIG_BYTES) {
    return { ok: false, error: "Config file exceeds 25 KB limit." };
  }
  let parsed = null;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: "Invalid JSON file format." };
  }
  if (!parsed || typeof parsed !== "object" || parsed.schema !== "chedps_xtweaks_config") {
    return { ok: false, error: "Only ChedpsXTweaks exported .json configs are allowed here. Use Doc for other files." };
  }
  const nr = Array.isArray(parsed.activeNonRootTweaks) ? parsed.activeNonRootTweaks.length : 0;
  const rt = Array.isArray(parsed.activeRootTweaks) ? parsed.activeRootTweaks.length : 0;
  const md = Array.isArray(parsed.activeModuleIds) ? parsed.activeModuleIds.length : 0;
  const st = parsed.suiteSelections && typeof parsed.suiteSelections === "object"
    ? Object.keys(parsed.suiteSelections).length : 0;
  const parts = [];
  if (nr) parts.push(`${nr} Non-Root`);
  if (rt) parts.push(`${rt} Root`);
  if (md) parts.push(`${md} Mod`);
  if (st) parts.push(`${st} Suite`);
  return {
    ok: true,
    fileName: String(fileName || "chedps-config.json").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 64),
    sourceDevice: String(parsed.sourceDevice || "Android").slice(0, 48),
    summary: parts.length ? parts.join(" • ") : "Profile settings",
    jsonText: JSON.stringify(parsed, null, 2)
  };
}

function updateSendAvailability() {
  const closed = groupConfig.isOpen === false && (!currentUser || currentUser.uid !== OWNER_UID);
  $("msgInput").disabled = closed;
  $("btnAttachMenu").disabled = closed;
  $("btnMic").disabled = closed;
  $("btnSendMsg").disabled = closed;
  $("closedBanner").classList.toggle("hidden", groupConfig.isOpen !== false);
  $("closedText").textContent = groupConfig.closedMessage || "Community group is temporarily paused by Admin.";

  const hasPin = Boolean(String(groupConfig.pinnedText || "").trim());
  $("pinnedBanner").classList.toggle("hidden", !hasPin);
  $("pinnedText").textContent = String(groupConfig.pinnedText || "").trim();
}

function clearAttachedMedia() {
  attachedMedia = null;
  ["pickImage", "pickVideo", "pickAudio", "pickDoc"].forEach((id) => {
    const el = $(id);
    if (el) el.value = "";
  });
  $("mediaBar").classList.add("hidden");
  $("mediaPreviewText").textContent = "";
}

async function fetchMediaById(msgId) {
  if (mediaCache.has(msgId)) return mediaCache.get(msgId);
  if (mediaLoading.has(msgId)) return null;
  mediaLoading.add(msgId);
  try {
    const snap = await get(ref(db, `chedps_group_media/${msgId}`));
    if (snap.exists()) {
      const val = snap.val();
      if (val && val.dataUrl) {
        mediaCache.set(msgId, val);
        return val;
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    mediaLoading.delete(msgId);
  }
}

function buildMediaHtml(m) {
  if (!m.mediaType) return "";
  const safeId = escapeHtml(m.id);
  const safeName = escapeHtml(m.mediaName || "attachment");
  const sizeStr = m.mediaSize ? ` • ${formatBytes(m.mediaSize)}` : "";
  const cached = mediaCache.get(m.id);

  if (m.mediaType === "image") {
    if (cached?.dataUrl) {
      return `<div class="media-box"><img src="${cached.dataUrl}" alt="${safeName}" data-open-img="${safeId}" /></div>`;
    }
    return `<div class="media-box" data-autoload="${safeId}"><div class="media-placeholder"><span>🖼️ ${safeName}${escapeHtml(sizeStr)}</span><button type="button" class="link-btn" data-load-media="${safeId}">View</button></div></div>`;
  }
  if (m.mediaType === "audio") {
    if (cached?.dataUrl) {
      return `<div class="media-box"><audio src="${cached.dataUrl}" controls preload="metadata"></audio><div class="media-placeholder"><span>🎤 ${safeName}${escapeHtml(sizeStr)}</span></div></div>`;
    }
    return `<div class="media-box" data-autoload="${safeId}"><div class="media-placeholder"><span>🎤 ${safeName}${escapeHtml(sizeStr)}</span><button type="button" class="link-btn" data-load-media="${safeId}">Play</button></div></div>`;
  }
  if (m.mediaType === "video") {
    if (cached?.dataUrl) {
      return `<div class="media-box"><video src="${cached.dataUrl}" controls playsinline preload="metadata"></video><div class="media-placeholder"><span>🎬 ${safeName}${escapeHtml(sizeStr)}</span></div></div>`;
    }
    return `<div class="media-box"><div class="media-placeholder"><span>🎬 ${safeName}${escapeHtml(sizeStr)}</span><button type="button" class="btn btn-primary btn-sm" data-load-media="${safeId}">Load Video</button></div></div>`;
  }
  // Document
  return `<div class="media-box"><div class="media-placeholder"><span>📄 ${safeName}${escapeHtml(sizeStr)}</span><button type="button" class="btn btn-primary btn-sm" data-dl-media="${safeId}">Download</button></div></div>`;
}

async function deleteSingleMessage(msgId) {
  if (!currentUser || currentUser.uid !== OWNER_UID) return;
  if (!window.confirm("Delete this single message? The user will NOT be banned.")) return;
  try {
    await Promise.all([
      remove(ref(db, `chedps_group_messages/${msgId}`)),
      remove(ref(db, `chedps_group_media/${msgId}`))
    ]);
    mediaCache.delete(msgId);
    showToast("Message deleted (user kept in group).");
  } catch (err) {
    showToast("Delete failed: " + (err.message || "Permission denied"));
  }
}

function renderMessages() {
  const feed = $("messagesFeed");
  if (!messages.length) {
    feed.innerHTML = '<div class="empty-note">No messages yet. Say hello, send voice/media, or share a .json tweak config!</div>';
    return;
  }
  const nearBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 140;
  const isOwner = Boolean(currentUser && currentUser.uid === OWNER_UID);

  feed.innerHTML = messages.map((m) => {
    const mine = currentUser && m.uid === currentUser.uid;
    const isAdmin = m.isAdmin === true || m.uid === OWNER_UID;
    const safeId = escapeHtml(m.id);
    const author = escapeHtml(m.authorName || "Member");
    const replyHtml = m.replyToText
      ? `<div class="reply-quote"><strong>${escapeHtml(m.replyToAuthor || "Member")}:</strong> ${escapeHtml(m.replyToText)}</div>`
      : "";
    const mediaHtml = buildMediaHtml(m);
    const bodyHtml = m.text ? `<div class="msg-body">${escapeHtml(m.text)}</div>` : "";
    const cfgHtml = m.configJson
      ? `<div class="config-box">
          <div class="config-meta">
            <div class="config-name">${escapeHtml(m.configName || "chedps-config.json")}</div>
            <div class="config-sub">${escapeHtml(m.configDevice || "Android")} &bull; ${escapeHtml(m.configSummary || "JSON Config")}</div>
          </div>
          <button type="button" class="btn btn-primary btn-sm" data-dl="${safeId}">Download</button>
        </div>`
      : "";
    const delBtn = isOwner
      ? `<button type="button" class="link-btn danger" data-delmsg="${safeId}">Delete</button>`
      : "";
    return `
      <article class="msg-card ${mine ? "mine" : ""} ${isAdmin ? "admin-msg" : ""}">
        <div class="msg-head">
          <span class="msg-author">${author}${isAdmin ? ' <span class="admin-badge">ADMIN</span>' : ""}</span>
          <span class="msg-time">${fmtTime(m.createdAtMs)}</span>
        </div>
        ${replyHtml}
        ${mediaHtml}
        ${bodyHtml}
        ${cfgHtml}
        <div class="msg-actions">
          <button type="button" class="link-btn" data-reply="${safeId}">Reply</button>
          ${delBtn}
        </div>
      </article>`;
  }).join("");

  feed.querySelectorAll("[data-reply]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = messages.find((x) => x.id === btn.dataset.reply);
      if (!target) return;
      replyTarget = {
        id: target.id,
        author: target.authorName || "Member",
        text: (target.text || target.configName || target.mediaName || "Attachment").slice(0, 90)
      };
      $("replyPreviewText").textContent = `${replyTarget.author}: ${replyTarget.text}`;
      $("replyBar").classList.remove("hidden");
      $("msgInput").focus();
    });
  });

  feed.querySelectorAll("[data-delmsg]").forEach((btn) => {
    btn.addEventListener("click", () => deleteSingleMessage(btn.dataset.delmsg));
  });

  feed.querySelectorAll("[data-dl]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = messages.find((x) => x.id === btn.dataset.dl);
      if (target && target.configJson) {
        downloadJson(target.configName || "chedps-config.json", target.configJson);
      }
    });
  });

  feed.querySelectorAll("[data-load-media]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      btn.textContent = "Loading...";
      const loaded = await fetchMediaById(btn.dataset.loadMedia);
      if (!loaded) {
        showToast("Media could not be loaded or was deleted.");
        return;
      }
      renderMessages();
    });
  });

  feed.querySelectorAll("[data-dl-media]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const target = messages.find((x) => x.id === btn.dataset.dlMedia);
      btn.disabled = true;
      const loaded = await fetchMediaById(btn.dataset.dlMedia);
      btn.disabled = false;
      if (loaded?.dataUrl) {
        triggerDownload(target?.mediaName || loaded.name || "file", loaded.dataUrl);
      } else {
        showToast("File unavailable.");
      }
    });
  });

  feed.querySelectorAll("[data-open-img]").forEach((img) => {
    img.addEventListener("click", () => {
      const cached = mediaCache.get(img.dataset.openImg);
      if (cached?.dataUrl) {
        const w = window.open("", "_blank");
        if (w) w.document.write(`<title>Image</title><body style="margin:0;background:#000;display:flex;align-items:center;justify-content:center;min-height:100vh;"><img src="${cached.dataUrl}" style="max-width:100%;max-height:100vh;" /></body>`);
      }
    });
  });

  // Auto-fetch recent images & voice notes silently so feed feels live
  const autoIds = [];
  feed.querySelectorAll("[data-autoload]").forEach((el) => {
    const id = el.dataset.autoload;
    if (id && !mediaCache.has(id) && !mediaLoading.has(id)) autoIds.push(id);
  });
  if (autoIds.length) {
    Promise.all(autoIds.slice(-12).map((id) => fetchMediaById(id))).then((res) => {
      if (res.some(Boolean)) renderMessages();
    });
  }

  if (nearBottom || feed.childElementCount <= 3) {
    feed.scrollTop = feed.scrollHeight;
  }
}

function clearLiveSubscriptions() {
  while (liveUnsubs.length) {
    const fn = liveUnsubs.pop();
    try { fn(); } catch { /* ignore */ }
  }
}

function subscribeLiveData() {
  clearLiveSubscriptions();
  const uid = currentUser.uid;

  liveUnsubs.push(onValue(ref(db, "chedps_group_config"), (snap) => {
    if (snap.exists()) {
      groupConfig = { ...groupConfig, ...snap.val() };
    }
    updateSendAvailability();
  }));

  liveUnsubs.push(onValue(ref(db, "chedps_group_bans/" + uid), (snap) => {
    const val = snap.val();
    isBanned = val === true || Boolean(val && val.banned === true);
    if (isBanned) {
      $("chatView").classList.add("hidden");
      $("bannedView").classList.remove("hidden");
    } else {
      $("bannedView").classList.add("hidden");
      $("chatView").classList.remove("hidden");
    }
  }));

  const msgsQuery = query(ref(db, "chedps_group_messages"), limitToLast(100));
  liveUnsubs.push(onValue(msgsQuery, (snap) => {
    const raw = snap.val() || {};
    messages = Object.entries(raw)
      .map(([k, v]) => ({ id: k, ...v }))
      .sort((a, b) => Number(a.createdAtMs || 0) - Number(b.createdAtMs || 0));
    renderMessages();
  }));
}

async function sendMessage() {
  if (!currentUser || isBanned) return;
  if (groupConfig.isOpen === false && currentUser.uid !== OWNER_UID) {
    showToast("Community group is currently paused by Admin.");
    return;
  }
  const now = Date.now();
  if (now - lastSendMs < SEND_COOLDOWN_MS && currentUser.uid !== OWNER_UID) {
    showToast("Please wait a few seconds before sending again.");
    return;
  }

  const text = $("msgInput").value.trim();
  const mediaToSend = attachedMedia;
  if (!text && !attachedConfig && !mediaToSend) return;
  if (text.length > 1200) {
    showToast("Message too long (max 1200 characters).");
    return;
  }

  const authorName = (currentUser.displayName || currentUser.email?.split("@")[0] || "Member").slice(0, 32);
  $("btnSendMsg").disabled = true;
  $("attachMenu").classList.add("hidden");

  try {
    // AI Auto-Guard check on text AND media (skip only for owner UID)
    if (currentUser.uid !== OWNER_UID) {
      if (mediaToSend) showToast(`Checking ${mediaToSend.type} with AI Guard...`, 6000);
      const guardResp = await fetch("/.netlify/functions/group-guard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uid: currentUser.uid,
          authorName,
          text,
          hasConfig: Boolean(attachedConfig),
          media: mediaToSend || undefined
        })
      });
      if (guardResp.status === 403 || guardResp.status === 429 || guardResp.ok) {
        const verdict = await guardResp.json().catch(() => ({ allow: true }));
        if (verdict && verdict.allow === false) {
          showToast(verdict.reason || "Blocked by AI Community Guard.");
          return;
        }
      }
    }

    const msgId = `gm_${now}_${currentUser.uid.slice(0, 6)}`;
    const payload = {
      id: msgId,
      uid: currentUser.uid,
      authorName,
      isAdmin: currentUser.uid === OWNER_UID,
      text,
      createdAtMs: now
    };
    if (replyTarget) {
      payload.replyToId = replyTarget.id;
      payload.replyToAuthor = replyTarget.author;
      payload.replyToText = replyTarget.text;
    }
    if (attachedConfig) {
      payload.configName = attachedConfig.fileName;
      payload.configDevice = attachedConfig.sourceDevice;
      payload.configSummary = attachedConfig.summary;
      payload.configJson = attachedConfig.jsonText;
    }
    if (mediaToSend) {
      payload.mediaType = mediaToSend.type;
      payload.mediaName = mediaToSend.name;
      payload.mediaMime = mediaToSend.mime;
      payload.mediaSize = mediaToSend.size;
      // Store binary dataUrl in sibling node so message list stays fast
      await set(ref(db, `chedps_group_media/${msgId}`), {
        uid: currentUser.uid,
        type: mediaToSend.type,
        name: mediaToSend.name,
        mime: mediaToSend.mime,
        size: mediaToSend.size,
        dataUrl: mediaToSend.dataUrl,
        createdAtMs: now
      });
      mediaCache.set(msgId, mediaToSend);
    }

    await set(ref(db, `chedps_group_messages/${msgId}`), payload);
    lastSendMs = now;
    $("msgInput").value = "";
    $("msgInput").style.height = "auto";
    replyTarget = null;
    attachedConfig = null;
    clearAttachedMedia();
    $("replyBar").classList.add("hidden");
    $("configBar").classList.add("hidden");
    $("jsonFileInput").value = "";
  } catch (err) {
    showToast("Send failed: " + (err.message || "Permission denied"));
  } finally {
    updateSendAvailability();
  }
}

function bindEvents() {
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
        if (name) {
          await updateProfile(cred.user, { displayName: name.slice(0, 32) });
        }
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
  $("btnBannedLogout").addEventListener("click", () => signOut(auth));

  $("btnCancelReply").addEventListener("click", () => {
    replyTarget = null;
    $("replyBar").classList.add("hidden");
  });

  $("btnCancelConfig").addEventListener("click", () => {
    attachedConfig = null;
    $("configBar").classList.add("hidden");
    $("jsonFileInput").value = "";
  });

  $("btnCancelMedia").addEventListener("click", clearAttachedMedia);

  const attachMenu = $("attachMenu");
  $("btnAttachMenu").addEventListener("click", (e) => {
    e.stopPropagation();
    attachMenu.classList.toggle("hidden");
  });
  document.addEventListener("click", (e) => {
    if (!attachMenu.classList.contains("hidden") && !attachMenu.contains(e.target) && e.target !== $("btnAttachMenu")) {
      attachMenu.classList.add("hidden");
    }
  });

  attachMenu.querySelectorAll("[data-gpick]").forEach((btn) => {
    btn.addEventListener("click", () => {
      attachMenu.classList.add("hidden");
      const kind = btn.dataset.gpick;
      const ids = {
        image: "pickImage",
        video: "pickVideo",
        audio: "pickAudio",
        document: "pickDoc",
        json: "jsonFileInput"
      };
      $(ids[kind])?.click();
    });
  });

  $("jsonFileInput").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_CONFIG_BYTES) {
      showToast("JSON file is too large (max 25 KB).");
      e.target.value = "";
      return;
    }
    const text = await file.text();
    const res = validateConfigJson(text, file.name);
    if (!res.ok) {
      showToast(res.error);
      e.target.value = "";
      return;
    }
    attachedConfig = res;
    $("configPreviewText").textContent = `${res.fileName} (${res.summary})`;
    $("configBar").classList.remove("hidden");
  });

  const bindMediaPicker = (id, kind, label) => {
    $(id).addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        showToast(`Preparing ${label.toLowerCase()}...`);
        attachedMedia = await prepareMediaFromFile(file, kind, {
          imageMaxDim: 880,
          imageMaxBytes: 340 * 1024,
          audioMaxBytes: 750 * 1024,
          videoMaxBytes: 2.5 * 1024 * 1024,
          docMaxBytes: 750 * 1024
        });
        $("mediaBarTag").textContent = label.toUpperCase();
        $("mediaPreviewText").textContent = `${attachedMedia.name} (${formatBytes(attachedMedia.size)})`;
        $("mediaBar").classList.remove("hidden");
      } catch (err) {
        showToast(err.message || "Could not attach media.");
        e.target.value = "";
      }
    });
  };
  bindMediaPicker("pickImage", "image", "PHOTO");
  bindMediaPicker("pickVideo", "video", "VIDEO");
  bindMediaPicker("pickAudio", "audio", "AUDIO");
  bindMediaPicker("pickDoc", "document", "DOC");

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
      attachedMedia = mediaObj;
      $("mediaBarTag").textContent = "VOICE";
      $("mediaPreviewText").textContent = `${mediaObj.name} (${formatBytes(mediaObj.size)})`;
      $("mediaBar").classList.remove("hidden");
      showToast("Voice note ready — tap Send!");
    },
    onError: (msg) => {
      $("voiceRecBar").classList.add("hidden");
      $("btnMic").classList.remove("recording");
      showToast(msg);
    }
  });

  $("btnMic").addEventListener("click", async () => {
    attachMenu.classList.add("hidden");
    if (voiceRecorder.isRecording()) {
      voiceRecorder.stop();
      return;
    }
    const ok = await voiceRecorder.start();
    if (ok) {
      $("voiceRecTimer").textContent = "Recording 0:00 / 0:45";
      $("voiceRecBar").classList.remove("hidden");
      $("btnMic").classList.add("recording");
    }
  });
  $("btnStopVoice").addEventListener("click", () => voiceRecorder.stop());

  $("btnSendMsg").addEventListener("click", sendMessage);
  $("msgInput").addEventListener("input", () => {
    $("msgInput").style.height = "auto";
    $("msgInput").style.height = Math.min($("msgInput").scrollHeight, 110) + "px";
  });
  $("msgInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });
}

function init() {
  const cfg = window.CHEDPS_FIREBASE_CONFIG;
  const app = initializeApp(cfg);
  auth = getAuth(app);
  db = getDatabase(app);

  getRedirectResult(auth).catch((err) => {
    if (err) $("authError").textContent = err.message || "Redirect sign-in failed.";
  });

  onAuthStateChanged(auth, (user) => {
    currentUser = user;
    if (user) {
      $("authView").classList.add("hidden");
      $("chatView").classList.remove("hidden");
      const label = user.displayName || user.email?.split("@")[0] || "Member";
      $("memberStatus").textContent = user.uid === OWNER_UID ? `${label} • Admin` : label;
      subscribeLiveData();
    } else {
      clearLiveSubscriptions();
      messages = [];
      replyTarget = null;
      attachedConfig = null;
      clearAttachedMedia();
      $("chatView").classList.add("hidden");
      $("bannedView").classList.add("hidden");
      $("authView").classList.remove("hidden");
    }
  });

  bindEvents();
}

init();
