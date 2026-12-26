import {
  checkPublicProxyStatus,
  runAgentTurn,
  runPublicProxyTurn,
  testGeminiConnection
} from "./agent-core.js";
import { FALLBACK_GITHUB_REPOS, fetchLiveChedpsCatalog, formatBytes } from "./knowledge.js";
import {
  buildIcsCalendar,
  defaultData,
  exportBackupJson,
  loadData,
  localTodayIso,
  parseImportJson,
  saveData,
  uid
} from "./storage.js";

const $ = (id) => document.getElementById(id);

let data = loadData();
let catalog = [...FALLBACK_GITHUB_REPOS];
let catalogMetaText = "Snapshot • tap Refresh Live for GitHub updates";
let proxyStatus = { available: false, configured: false, model: "gemini-3.5-flash-lite" };
let chatMode = "public"; // public | personal
let publicMessages = [];
let taskFilter = "pending";
let noteQuery = "";
let sending = false;
let dueQueue = [];
let activeDue = null;

try {
  const savedPub = JSON.parse(sessionStorage.getItem("chedps_ai_public_chat") || "[]");
  if (Array.isArray(savedPub)) publicMessages = savedPub.slice(-40);
} catch {
  publicMessages = [];
}

function savePublicChat() {
  sessionStorage.setItem("chedps_ai_public_chat", JSON.stringify(publicMessages.slice(-40)));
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

function linkifyEscaped(escaped) {
  return escaped.replace(/(https?:\/\/[^\s<)"']+)/g, (rawUrl) => {
    const clean = rawUrl.replace(/[.,;!?]+$/, "");
    const tail = rawUrl.slice(clean.length);
    return `<a href="${clean}" target="_blank" rel="noopener">${clean}</a>${tail}`;
  });
}

function renderMarkdownSafe(text) {
  const lines = escapeHtml(text).split("\n");
  const out = [];
  let inList = false;
  for (const raw of lines) {
    let line = raw
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/`([^`]+)`/g, "<code>$1</code>");
    line = linkifyEscaped(line);
    if (/^\s*[-*•]\s+/.test(line)) {
      if (!inList) {
        out.push("<ul>");
        inList = true;
      }
      out.push(`<li>${line.replace(/^\s*[-*•]\s+/, "")}</li>`);
    } else {
      if (inList) {
        out.push("</ul>");
        inList = false;
      }
      if (line.trim()) out.push(`<p>${line}</p>`);
    }
  }
  if (inList) out.push("</ul>");
  return out.join("");
}

function persist() {
  saveData(data);
  updateHeaderAndBanner();
}

function hasLocalKey() {
  return Boolean(data.settings.geminiApiKey && data.settings.geminiApiKey.trim());
}

function updateHeaderAndBanner() {
  const pending = data.tasks.filter((t) => !t.done).length;
  const upcomingRem = data.reminders.filter((r) => !r.fired).length;
  $("countTasks").textContent = String(pending);
  $("countRem").textContent = String(upcomingRem);
  $("langQuick").value = data.settings.language || "auto";

  const pubReady = proxyStatus.configured || hasLocalKey();
  const perReady = hasLocalKey();

  if (chatMode === "public") {
    $("headerStatus").textContent = proxyStatus.configured
      ? `Online • Worldwide Proxy (${proxyStatus.model})`
      : hasLocalKey()
        ? `Ready • Local Key (${data.settings.model})`
        : "Setup needed • Add GEMINI_API_KEY";
    $("setupBanner").classList.toggle("hidden", pubReady);
    $("setupTitle").textContent = "Connect Chedps AI";
    $("setupText").innerHTML = "Add <code>GEMINI_API_KEY</code> in Netlify Environment Variables for public worldwide chat, or add your personal key in <strong>Personal → Settings</strong>.";
    $("chatHint").textContent = "Knows ChedpsXTweaks APK, GitHub modules & Telegram";
  } else {
    $("headerStatus").textContent = perReady
      ? `Personal Agent • ${data.settings.model}`
      : "Personal key required in Settings";
    $("setupBanner").classList.toggle("hidden", perReady);
    $("setupTitle").textContent = "Personal Agent Key Needed";
    $("setupText").innerHTML = "Add your own Gemini API key in <strong>Personal → Settings</strong> to unlock tasks, reminders, schedule &amp; notes tools.";
    $("chatHint").textContent = "Local private tools + Chedps GitHub knowledge";
  }

  $("modePublic").classList.toggle("active", chatMode === "public");
  $("modePersonal").classList.toggle("active", chatMode === "personal");
}

function switchTab(tabName) {
  document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === tabName));
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${tabName}`));
}

function switchPersonalSubtab(name) {
  document.querySelectorAll("[data-ptab]").forEach((b) => b.classList.toggle("active", b.dataset.ptab === name));
  document.querySelectorAll(".ptab-panel").forEach((p) => p.classList.toggle("active", p.id === `ptab-${name}`));
}

function renderCatalog() {
  $("catalogMeta").textContent = catalogMetaText;
  const el = $("catalogList");
  if (!catalog.length) {
    el.innerHTML = '<div class="muted">No public repositories found.</div>';
    return;
  }
  el.innerHTML = catalog.map((r) => {
    const rel = r.latestRelease;
    const asset = rel?.assets?.[0];
    const safeName = escapeHtml(r.name);
    const safeUrl = escapeHtml(r.url);
    const dlBtn = asset?.url
      ? `<a class="btn btn-primary btn-sm" href="${escapeHtml(asset.url)}" target="_blank" rel="noopener">Download${asset.size ? ` (${formatBytes(asset.size)})` : ""}</a>`
      : rel?.url
        ? `<a class="btn btn-primary btn-sm" href="${escapeHtml(rel.url)}" target="_blank" rel="noopener">Releases</a>`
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
      const repoName = btn.dataset.askrepo;
      switchTab("chat");
      chatMode = "public";
      updateHeaderAndBanner();
      sendMessage(`Explain ${repoName} module/app by chedps, how to install it, and give the download link.`);
    });
  });
}

async function refreshLiveCatalog(showToast = false) {
  $("btnRefreshCatalog").disabled = true;
  const res = await fetchLiveChedpsCatalog(fetch);
  catalog = res.repos;
  catalogMetaText = res.source === "live"
    ? `Live from GitHub (@huskaa7) • ${catalog.length} public repos`
    : `Cached snapshot • ${catalog.length} public repos (GitHub offline/rate-limited)`;
  renderCatalog();
  $("btnRefreshCatalog").disabled = false;
  if (showToast) toast(catalogMetaText);
}

function renderChat() {
  const el = $("chatMessages");
  const list = chatMode === "public" ? publicMessages : data.messages;
  if (!list.length) {
    el.innerHTML = chatMode === "public"
      ? `
        <div class="msg assistant">
          <div class="msg-body">
            <p><strong>Welcome to Chedps AI!</strong> (Ku soo dhawoow!)</p>
            <p>Ask me anything in <strong>Somali, English, Arabic, Hindi, Spanish, French, or any language</strong> about:</p>
            <ul>
              <li><strong>ChedpsXTweaks v1.0.1 APK</strong> (download, Shizuku, Root vs Non-Root)</li>
              <li><strong>All GitHub Modules</strong> (Gyro Fix, HDR+120FPS, Thermal Controller, Bullet Registration)</li>
              <li><strong>Official Telegram</strong>: https://t.me/chedps1</li>
            </ul>
          </div>
        </div>`
      : `
        <div class="msg assistant">
          <div class="msg-body">
            <p><strong>Personal Agent Ready</strong> — private to this browser.</p>
            <ul>
              <li><em>"Qorshaha maanta ii sheeg"</em></li>
              <li><em>"Ii xasuusi 30 daqiiqo kadib inaan nasto"</em></li>
              <li><em>"Hawl cusub ku dar: edit video TikTok"</em></li>
              <li><em>"Jadwalka berri 10:00 ku dar kulan"</em></li>
            </ul>
          </div>
        </div>`;
    return;
  }

  el.innerHTML = list.map((m) => {
    const badges = Array.isArray(m.toolBadges) && m.toolBadges.length
      ? `<div class="tool-badges">${m.toolBadges.map((b) => `<span class="tool-badge">✓ ${escapeHtml(b)}</span>`).join("")}</div>`
      : "";
    const time = m.createdAtMs
      ? new Date(m.createdAtMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      : "";
    return `
      <div class="msg ${m.role === "user" ? "user" : "assistant"}">
        ${badges}
        <div class="msg-body">${renderMarkdownSafe(m.text)}</div>
        ${time ? `<div class="msg-meta">${time}</div>` : ""}
      </div>`;
  }).join("");
  el.scrollTop = el.scrollHeight;
}

async function sendMessage(text) {
  const clean = String(text || "").trim();
  if (!clean || sending) return;

  if (chatMode === "personal" && !hasLocalKey()) {
    switchTab("personal");
    switchPersonalSubtab("settings");
    toast("Add your Gemini API key in Personal → Settings.");
    return;
  }
  if (chatMode === "public" && !proxyStatus.configured && !hasLocalKey()) {
    switchTab("personal");
    switchPersonalSubtab("settings");
    toast("Add GEMINI_API_KEY in Netlify (public) or Settings (local).");
    return;
  }

  sending = true;
  $("btnSend").disabled = true;
  $("chatInput").value = "";
  $("chatInput").style.height = "auto";

  const targetList = chatMode === "public" ? publicMessages : data.messages;
  targetList.push({ role: "user", text: clean, createdAtMs: Date.now() });
  if (chatMode === "public") savePublicChat();
  else persist();
  renderChat();

  const thinking = document.createElement("div");
  thinking.className = "msg assistant";
  thinking.innerHTML = '<div class="muted">Thinking...</div>';
  $("chatMessages").appendChild(thinking);
  $("chatMessages").scrollTop = $("chatMessages").scrollHeight;

  try {
    let res;
    if (chatMode === "public" && proxyStatus.configured) {
      res = await runPublicProxyTurn({
        message: clean,
        history: targetList.slice(0, -1),
        language: data.settings.language || "auto"
      });
    } else {
      res = await runAgentTurn({
        data: chatMode === "public" ? { ...data, messages: targetList } : data,
        catalog,
        userText: clean,
        onDataMutated: () => {
          if (chatMode === "personal") {
            persist();
            renderTasks();
            renderReminders();
            renderSchedule();
            renderNotes();
          }
        }
      });
    }
    targetList.push({
      role: "assistant",
      text: res.replyText,
      toolBadges: res.toolBadges,
      createdAtMs: Date.now()
    });
  } catch (err) {
    targetList.push({
      role: "assistant",
      text: `Error: ${err.message}\n\nFor help, visit Telegram: https://t.me/chedps1`,
      createdAtMs: Date.now()
    });
  } finally {
    if (chatMode === "public") savePublicChat();
    else persist();
    sending = false;
    $("btnSend").disabled = false;
    renderChat();
    updateHeaderAndBanner();
  }
}

function renderTasks() {
  const today = localTodayIso();
  const filtered = data.tasks.filter((t) => {
    if (taskFilter === "pending") return !t.done;
    if (taskFilter === "done") return t.done;
    if (taskFilter === "high") return !t.done && t.priority === "high";
    if (taskFilter === "today") return !t.done && (!t.dueDate || t.dueDate === today);
    return true;
  });
  const el = $("tasksList");
  if (!filtered.length) {
    el.innerHTML = '<div class="muted">No tasks here.</div>';
    return;
  }
  el.innerHTML = filtered.map((t) => `
    <div class="item-card ${t.done ? "done" : ""}">
      <div class="row-between">
        <div class="item-title">${escapeHtml(t.title)}</div>
        <div class="btn-group">
          <span class="badge ${escapeHtml(t.priority)}">${escapeHtml(t.priority)}</span>
          <span class="badge">${escapeHtml(t.category || "Personal")}</span>
        </div>
      </div>
      <div class="row-between">
        <span class="item-sub">Due: ${escapeHtml(t.dueDate || "No date")}</span>
        <div class="btn-group">
          <button class="btn ${t.done ? "btn-secondary" : "btn-primary"} btn-sm" data-ttoggle="${escapeHtml(t.id)}">${t.done ? "Undo" : "Done"}</button>
          <button class="btn btn-danger btn-sm" data-tdel="${escapeHtml(t.id)}">Delete</button>
        </div>
      </div>
    </div>`).join("");

  el.querySelectorAll("[data-ttoggle]").forEach((b) => b.addEventListener("click", () => {
    const t = data.tasks.find((x) => x.id === b.dataset.ttoggle);
    if (t) {
      t.done = !t.done;
      t.completedAtMs = t.done ? Date.now() : null;
      persist();
      renderTasks();
    }
  }));
  el.querySelectorAll("[data-tdel]").forEach((b) => b.addEventListener("click", () => {
    data.tasks = data.tasks.filter((x) => x.id !== b.dataset.tdel);
    persist();
    renderTasks();
  }));
}

function formatCountdown(dueAtMs) {
  const diff = dueAtMs - Date.now();
  if (diff <= 0) return "DUE";
  const m = Math.ceil(diff / 60_000);
  if (m < 60) return `${m}m left`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m left`;
  return `${Math.floor(h / 24)}d left`;
}

function renderReminders() {
  const el = $("remindersList");
  const sorted = [...data.reminders].sort((a, b) => Number(a.fired) - Number(b.fired) || a.dueAtMs - b.dueAtMs);
  if (!sorted.length) {
    el.innerHTML = '<div class="muted">No reminders set.</div>';
    return;
  }
  el.innerHTML = sorted.map((r) => `
    <div class="item-card ${r.fired ? "done" : ""}">
      <div class="row-between">
        <div class="item-title">${escapeHtml(r.title)}</div>
        <span class="badge ${r.fired ? "ok" : "medium"}">${r.fired ? "DONE" : formatCountdown(r.dueAtMs)}</span>
      </div>
      <div class="item-sub">${new Date(r.dueAtMs).toLocaleString()}${r.note ? " • " + escapeHtml(r.note) : ""}</div>
      <div class="btn-group">
        ${r.fired ? "" : `<button class="btn btn-secondary btn-sm" data-rsnooze="${escapeHtml(r.id)}">+10m</button>`}
        <button class="btn btn-danger btn-sm" data-rdel="${escapeHtml(r.id)}">Delete</button>
      </div>
    </div>`).join("");

  el.querySelectorAll("[data-rsnooze]").forEach((b) => b.addEventListener("click", () => {
    const r = data.reminders.find((x) => x.id === b.dataset.rsnooze);
    if (r) {
      r.dueAtMs = Math.max(Date.now(), r.dueAtMs) + 10 * 60_000;
      persist();
      renderReminders();
      toast("Snoozed +10 min");
    }
  }));
  el.querySelectorAll("[data-rdel]").forEach((b) => b.addEventListener("click", () => {
    data.reminders = data.reminders.filter((x) => x.id !== b.dataset.rdel);
    persist();
    renderReminders();
  }));
}

function renderSchedule() {
  const el = $("scheduleList");
  const sorted = [...data.schedule].sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
  if (!sorted.length) {
    el.innerHTML = '<div class="muted">Schedule is empty.</div>';
    return;
  }
  const today = localTodayIso();
  el.innerHTML = sorted.map((ev) => `
    <div class="item-card">
      <div class="row-between">
        <div class="item-title">${escapeHtml(ev.title)}</div>
        <span class="badge ${ev.date === today ? "ok" : ""}">${escapeHtml(ev.date)}</span>
      </div>
      <div class="item-sub">${escapeHtml(ev.startTime)}${ev.endTime ? " – " + escapeHtml(ev.endTime) : ""}${ev.note ? " • " + escapeHtml(ev.note) : ""}</div>
      <div class="btn-group">
        <button class="btn btn-danger btn-sm" data-sdel="${escapeHtml(ev.id)}">Delete</button>
      </div>
    </div>`).join("");

  el.querySelectorAll("[data-sdel]").forEach((b) => b.addEventListener("click", () => {
    data.schedule = data.schedule.filter((x) => x.id !== b.dataset.sdel);
    persist();
    renderSchedule();
  }));
}

function renderNotes() {
  const el = $("notesList");
  const q = noteQuery.trim().toLowerCase();
  const filtered = q
    ? data.notes.filter((n) => `${n.title} ${n.content} ${n.tag}`.toLowerCase().includes(q))
    : data.notes;
  if (!filtered.length) {
    el.innerHTML = '<div class="muted">No notes saved.</div>';
    return;
  }
  el.innerHTML = filtered.map((n) => `
    <div class="item-card">
      <div class="row-between">
        <div class="item-title">${escapeHtml(n.title)}</div>
        <span class="badge ok">${escapeHtml(n.tag || "Note")}</span>
      </div>
      <div class="item-sub" style="white-space:pre-wrap;">${escapeHtml(n.content)}</div>
      <div class="row-between">
        <span class="muted">${new Date(n.createdAtMs || Date.now()).toLocaleDateString()}</span>
        <button class="btn btn-danger btn-sm" data-ndel="${escapeHtml(n.id)}">Delete</button>
      </div>
    </div>`).join("");

  el.querySelectorAll("[data-ndel]").forEach((b) => b.addEventListener("click", () => {
    data.notes = data.notes.filter((x) => x.id !== b.dataset.ndel);
    persist();
    renderNotes();
  }));
}

function fillSettingsForm() {
  $("setApiKey").value = data.settings.geminiApiKey || "";
  $("setModel").value = data.settings.model || "gemini-3.5-flash-lite";
  $("setOwnerName").value = data.settings.ownerName || "chedps";
  $("setCustom").value = data.settings.customInstructions || "";
  $("setSound").checked = data.settings.soundEnabled !== false;
  $("btnEnableNotif").textContent = ("Notification" in window && Notification.permission === "granted") ? "Alerts Ready" : "Alerts ON";
}

function playChime() {
  if (data.settings.soundEnabled === false) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.18);
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.45);
  } catch {
    // Ignore browser autoplay restrictions
  }
}

function showNextDue() {
  if (activeDue || !dueQueue.length) return;
  activeDue = dueQueue.shift();
  $("dueTitle").textContent = `⏰ ${activeDue.title}`;
  $("dueNote").textContent = activeDue.note || new Date(activeDue.dueAtMs).toLocaleTimeString();
  $("dueBanner").classList.remove("hidden");
  playChime();
  if ("Notification" in window && Notification.permission === "granted") {
    try {
      new Notification(activeDue.title, { body: activeDue.note || "Chedps AI Reminder", icon: "logo.png" });
    } catch {
      // Ignore mobile Notification constructor errors
    }
  }
}

function checkDueReminders() {
  const now = Date.now();
  let changed = false;
  for (const r of data.reminders) {
    if (!r.fired && r.dueAtMs <= now) {
      r.fired = true;
      dueQueue.push(r);
      changed = true;
    }
  }
  if (changed) {
    persist();
    renderReminders();
    showNextDue();
  }
}

function downloadFile(name, mime, content) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type: mime }));
  a.download = name;
  a.click();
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
    rec.lang = data.settings.language === "ar" ? "ar-SA" : data.settings.language === "so" ? "so-SO" : "en-US";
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
  document.querySelectorAll("[data-ptab]").forEach((b) => b.addEventListener("click", () => switchPersonalSubtab(b.dataset.ptab)));

  $("btnGoSettings").addEventListener("click", () => {
    switchTab("personal");
    switchPersonalSubtab("settings");
  });
  $("langQuick").addEventListener("change", (e) => {
    data.settings.language = e.target.value;
    persist();
  });
  $("modePublic").addEventListener("click", () => {
    chatMode = "public";
    updateHeaderAndBanner();
    renderChat();
  });
  $("modePersonal").addEventListener("click", () => {
    chatMode = "personal";
    updateHeaderAndBanner();
    renderChat();
  });
  $("btnAskAboutApk").addEventListener("click", () => {
    switchTab("chat");
    chatMode = "public";
    updateHeaderAndBanner();
    sendMessage("Tell me all features of ChedpsXTweaks v1.0.1 APK, SHA-256, and give me the download link.");
  });
  $("btnRefreshCatalog").addEventListener("click", () => refreshLiveCatalog(true));

  $("btnDismissDue").addEventListener("click", () => {
    activeDue = null;
    $("dueBanner").classList.add("hidden");
    showNextDue();
  });

  $("quickChips").querySelectorAll(".chip").forEach((c) => {
    c.addEventListener("click", () => sendMessage(c.dataset.prompt));
  });
  $("btnClearChat").addEventListener("click", () => {
    if (chatMode === "public") {
      publicMessages = [];
      savePublicChat();
    } else {
      data.messages = [];
      persist();
    }
    renderChat();
    toast("Chat cleared");
  });
  $("btnBriefingNow").addEventListener("click", () => {
    switchTab("chat");
    chatMode = "personal";
    updateHeaderAndBanner();
    renderChat();
    sendMessage("Give me my daily briefing (today's tasks, reminders, and schedule).");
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

  // Tasks
  $("taskDueDate").value = localTodayIso();
  $("taskForm").addEventListener("submit", (e) => {
    e.preventDefault();
    data.tasks.unshift({
      id: uid("tsk"),
      title: $("taskTitle").value.trim(),
      priority: $("taskPriority").value,
      dueDate: $("taskDueDate").value || localTodayIso(),
      category: $("taskCategory").value.trim() || "Personal",
      done: false,
      createdAtMs: Date.now()
    });
    $("taskTitle").value = "";
    persist();
    renderTasks();
    toast("Task added!");
  });
  document.querySelectorAll("[data-tfilter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-tfilter]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      taskFilter = btn.dataset.tfilter;
      renderTasks();
    });
  });

  // Reminders & Schedule
  const soon = new Date(Date.now() + 30 * 60_000);
  const pad = (n) => String(n).padStart(2, "0");
  $("remDateTime").value = `${soon.getFullYear()}-${pad(soon.getMonth() + 1)}-${pad(soon.getDate())}T${pad(soon.getHours())}:${pad(soon.getMinutes())}`;
  $("schDate").value = localTodayIso();
  $("reminderForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const dt = new Date($("remDateTime").value);
    if (Number.isNaN(dt.getTime())) {
      toast("Pick a valid date/time.");
      return;
    }
    data.reminders.push({
      id: uid("rem"),
      title: $("remTitle").value.trim(),
      dueAtMs: dt.getTime(),
      note: $("remNote").value.trim(),
      fired: false,
      createdAtMs: Date.now()
    });
    $("remTitle").value = "";
    $("remNote").value = "";
    persist();
    renderReminders();
    toast("Reminder set!");
  });
  $("scheduleForm").addEventListener("submit", (e) => {
    e.preventDefault();
    data.schedule.push({
      id: uid("evt"),
      title: $("schTitle").value.trim(),
      date: $("schDate").value,
      startTime: $("schStart").value,
      endTime: $("schEnd").value,
      note: $("schNote").value.trim(),
      createdAtMs: Date.now()
    });
    $("schTitle").value = "";
    $("schNote").value = "";
    persist();
    renderSchedule();
    toast("Event added!");
  });
  $("btnEnableNotif").addEventListener("click", async () => {
    if (!("Notification" in window)) {
      toast("Browser does not support notifications.");
      return;
    }
    const perm = await Notification.requestPermission();
    data.settings.notificationsEnabled = perm === "granted";
    persist();
    fillSettingsForm();
    toast(perm === "granted" ? "Browser alerts ON!" : "Denied — use Export .ICS instead.");
  });
  $("btnExportIcs").addEventListener("click", () => {
    const ics = buildIcsCalendar({ reminders: data.reminders, schedule: data.schedule });
    downloadFile("chedps-ai.ics", "text/calendar;charset=utf-8", ics);
    toast("Exported chedps-ai.ics!");
  });

  // Notes
  $("noteForm").addEventListener("submit", (e) => {
    e.preventDefault();
    data.notes.unshift({
      id: uid("not"),
      title: $("noteTitle").value.trim(),
      tag: $("noteTag").value.trim() || "Idea",
      content: $("noteContent").value.trim(),
      createdAtMs: Date.now()
    });
    $("noteTitle").value = "";
    $("noteContent").value = "";
    persist();
    renderNotes();
    toast("Note saved!");
  });
  $("noteSearch").addEventListener("input", (e) => {
    noteQuery = e.target.value;
    renderNotes();
  });

  // Settings
  $("settingsForm").addEventListener("submit", (e) => {
    e.preventDefault();
    data.settings = {
      ...data.settings,
      geminiApiKey: $("setApiKey").value.trim(),
      model: $("setModel").value,
      ownerName: $("setOwnerName").value.trim() || "chedps",
      customInstructions: $("setCustom").value.trim(),
      soundEnabled: $("setSound").checked
    };
    persist();
    renderChat();
    toast("Settings saved!");
  });
  $("btnTestApi").addEventListener("click", async () => {
    const key = $("setApiKey").value.trim();
    const model = $("setModel").value;
    if (!key) {
      toast("Enter a Gemini API key first.");
      return;
    }
    try {
      const reply = await testGeminiConnection(key, model);
      toast(`Connected! (${reply})`);
    } catch (err) {
      toast(`Test failed: ${err.message}`);
    }
  });
  $("btnExportJson").addEventListener("click", () => {
    downloadFile("chedps-ai-backup.json", "application/json", exportBackupJson(data));
    toast("Backup exported!");
  });
  $("importFile").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      data = parseImportJson(await file.text(), data.settings.geminiApiKey);
      persist();
      renderTasks();
      renderReminders();
      renderSchedule();
      renderNotes();
      fillSettingsForm();
      renderChat();
      toast("Backup restored!");
    } catch (err) {
      toast(`Import error: ${err.message}`);
    } finally {
      e.target.value = "";
    }
  });
  $("btnResetAll").addEventListener("click", () => {
    if (!confirm("Clear all personal tasks, reminders, schedule, and notes?")) return;
    const savedKey = data.settings.geminiApiKey;
    data = defaultData();
    data.settings.geminiApiKey = savedKey;
    persist();
    renderTasks();
    renderReminders();
    renderSchedule();
    renderNotes();
    fillSettingsForm();
    renderChat();
    toast("Data cleared!");
  });

  setupVoiceInput();
}

async function boot() {
  if (!data.settings.language || data.settings.language === "so") {
    data.settings.language = "auto";
  }
  renderCatalog();
  renderChat();
  renderTasks();
  renderReminders();
  renderSchedule();
  renderNotes();
  fillSettingsForm();
  updateHeaderAndBanner();
  bindEvents();

  proxyStatus = await checkPublicProxyStatus();
  updateHeaderAndBanner();
  refreshLiveCatalog(false);

  setInterval(() => {
    checkDueReminders();
    renderReminders();
  }, 15_000);
  checkDueReminders();
}

boot();
