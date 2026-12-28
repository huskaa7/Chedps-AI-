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
  set,
  query,
  limitToLast
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js";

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
let lastSendMs = 0;
let liveUnsubs = [];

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
    return { ok: false, error: "Only ChedpsXTweaks exported .json configs are allowed." };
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
  $("btnAttachJson").disabled = closed;
  $("btnSendMsg").disabled = closed;
  $("closedBanner").classList.toggle("hidden", groupConfig.isOpen !== false);
  $("closedText").textContent = groupConfig.closedMessage || "Community group is temporarily paused by Admin.";

  const hasPin = Boolean(String(groupConfig.pinnedText || "").trim());
  $("pinnedBanner").classList.toggle("hidden", !hasPin);
  $("pinnedText").textContent = String(groupConfig.pinnedText || "").trim();
}

function renderMessages() {
  const feed = $("messagesFeed");
  if (!messages.length) {
    feed.innerHTML = '<div class="empty-note">No messages yet. Say hello or share your .json tweak config!</div>';
    return;
  }
  const nearBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 120;
  feed.innerHTML = messages.map((m) => {
    const mine = currentUser && m.uid === currentUser.uid;
    const isAdmin = m.isAdmin === true || m.uid === OWNER_UID;
    const safeId = escapeHtml(m.id);
    const author = escapeHtml(m.authorName || "Member");
    const replyHtml = m.replyToText
      ? `<div class="reply-quote"><strong>${escapeHtml(m.replyToAuthor || "Member")}:</strong> ${escapeHtml(m.replyToText)}</div>`
      : "";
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
    return `
      <article class="msg-card ${mine ? "mine" : ""} ${isAdmin ? "admin-msg" : ""}">
        <div class="msg-head">
          <span class="msg-author">${author}${isAdmin ? ' <span class="admin-badge">ADMIN</span>' : ""}</span>
          <span class="msg-time">${fmtTime(m.createdAtMs)}</span>
        </div>
        ${replyHtml}
        ${bodyHtml}
        ${cfgHtml}
        <div class="msg-actions">
          <button type="button" class="link-btn" data-reply="${safeId}">Reply</button>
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
        text: (target.text || target.configName || "JSON Config").slice(0, 90)
      };
      $("replyPreviewText").textContent = `${replyTarget.author}: ${replyTarget.text}`;
      $("replyBar").classList.remove("hidden");
      $("msgInput").focus();
    });
  });

  feed.querySelectorAll("[data-dl]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = messages.find((x) => x.id === btn.dataset.dl);
      if (target && target.configJson) {
        downloadJson(target.configName || "chedps-config.json", target.configJson);
      }
    });
  });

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
  if (!text && !attachedConfig) return;
  if (text.length > 1200) {
    showToast("Message too long (max 1200 characters).");
    return;
  }

  const authorName = (currentUser.displayName || currentUser.email?.split("@")[0] || "Member").slice(0, 32);
  $("btnSendMsg").disabled = true;

  try {
    // AI Auto-Guard check (skip only for owner UID)
    if (currentUser.uid !== OWNER_UID) {
      const guardResp = await fetch("/.netlify/functions/group-guard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uid: currentUser.uid,
          authorName,
          text,
          hasConfig: Boolean(attachedConfig)
        })
      });
      if (guardResp.status === 403 || guardResp.status === 429 || guardResp.ok) {
        const verdict = await guardResp.json().catch(() => ({ allow: true }));
        if (verdict && verdict.allow === false) {
          showToast(verdict.reason || "Message blocked by AI Community Guard.");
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

    await set(ref(db, `chedps_group_messages/${msgId}`), payload);
    lastSendMs = now;
    $("msgInput").value = "";
    $("msgInput").style.height = "auto";
    replyTarget = null;
    attachedConfig = null;
    $("replyBar").classList.add("hidden");
    $("configBar").classList.add("hidden");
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

  $("btnAttachJson").addEventListener("click", () => $("jsonFileInput").click());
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
      $("chatView").classList.add("hidden");
      $("bannedView").classList.add("hidden");
      $("authView").classList.remove("hidden");
    }
  });

  bindEvents();
}

init();
