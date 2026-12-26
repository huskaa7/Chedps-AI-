const STORAGE_KEY = "chedps_agent_data_v1";

export function defaultData() {
  return {
    settings: {
      ownerName: "chedps",
      agentName: "ChedpsAgent",
      language: "so", // so | en | both
      geminiApiKey: "",
      model: "gemini-3.5-flash-lite",
      customInstructions: "",
      soundEnabled: true,
      notificationsEnabled: false
    },
    tasks: [],
    reminders: [],
    schedule: [],
    notes: [],
    messages: []
  };
}

export function loadData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultData();
    const parsed = JSON.parse(raw);
    const base = defaultData();
    return {
      ...base,
      ...parsed,
      settings: { ...base.settings, ...(parsed.settings || {}) },
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
      reminders: Array.isArray(parsed.reminders) ? parsed.reminders : [],
      schedule: Array.isArray(parsed.schedule) ? parsed.schedule : [],
      notes: Array.isArray(parsed.notes) ? parsed.notes : [],
      messages: Array.isArray(parsed.messages) ? parsed.messages.slice(-80) : []
    };
  } catch {
    return defaultData();
  }
}

export function saveData(data) {
  const safe = {
    ...data,
    messages: Array.isArray(data.messages) ? data.messages.slice(-80) : []
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(safe));
}

export function uid(prefix = "id") {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function localTodayIso() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function exportBackupJson(data) {
  // Never export the raw API key in backups for safety
  const copy = {
    ...data,
    settings: { ...data.settings, geminiApiKey: "" },
    exportedAt: new Date().toISOString()
  };
  return JSON.stringify(copy, null, 2);
}

export function parseImportJson(rawText, currentApiKey = "") {
  const parsed = JSON.parse(rawText);
  if (!parsed || typeof parsed !== "object") {
    throw new Error("Invalid backup file.");
  }
  const base = defaultData();
  return {
    ...base,
    ...parsed,
    settings: {
      ...base.settings,
      ...(parsed.settings || {}),
      geminiApiKey: currentApiKey || (parsed.settings && parsed.settings.geminiApiKey) || ""
    },
    tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
    reminders: Array.isArray(parsed.reminders) ? parsed.reminders : [],
    schedule: Array.isArray(parsed.schedule) ? parsed.schedule : [],
    notes: Array.isArray(parsed.notes) ? parsed.notes : [],
    messages: Array.isArray(parsed.messages) ? parsed.messages.slice(-80) : []
  };
}

function icsEscape(str) {
  return String(str || "")
    .replaceAll("\\", "\\\\")
    .replaceAll("\n", "\\n")
    .replaceAll(",", "\\,")
    .replaceAll(";", "\\;");
}

function toIcsUtc(ms) {
  return new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

export function buildIcsCalendar({ reminders = [], schedule = [] }) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//chedps//ChedpsAgent//EN",
    "CALSCALE:GREGORIAN"
  ];
  const nowStamp = toIcsUtc(Date.now());

  for (const r of reminders) {
    if (r.fired || !r.dueAtMs) continue;
    const start = Number(r.dueAtMs);
    const end = start + 15 * 60_000;
    lines.push(
      "BEGIN:VEVENT",
      `UID:${r.id}@chedps-agent`,
      `DTSTAMP:${nowStamp}`,
      `DTSTART:${toIcsUtc(start)}`,
      `DTEND:${toIcsUtc(end)}`,
      `SUMMARY:${icsEscape(r.title)}`,
      `DESCRIPTION:${icsEscape(r.note || "ChedpsAgent Reminder")}`,
      "BEGIN:VALARM",
      "TRIGGER:-PT0M",
      "ACTION:DISPLAY",
      `DESCRIPTION:${icsEscape(r.title)}`,
      "END:VALARM",
      "END:VEVENT"
    );
  }

  for (const ev of schedule) {
    if (!ev.date) continue;
    const startTime = ev.startTime || "09:00";
    const endTime = ev.endTime || "10:00";
    const startDt = new Date(`${ev.date}T${startTime}:00`);
    const endDt = new Date(`${ev.date}T${endTime}:00`);
    if (Number.isNaN(startDt.getTime())) continue;
    const validEnd = Number.isNaN(endDt.getTime()) || endDt <= startDt
      ? new Date(startDt.getTime() + 60 * 60_000)
      : endDt;
    lines.push(
      "BEGIN:VEVENT",
      `UID:${ev.id}@chedps-agent`,
      `DTSTAMP:${nowStamp}`,
      `DTSTART:${toIcsUtc(startDt.getTime())}`,
      `DTEND:${toIcsUtc(validEnd.getTime())}`,
      `SUMMARY:${icsEscape(ev.title)}`,
      `DESCRIPTION:${icsEscape(ev.note || "ChedpsAgent Schedule")}`,
      "BEGIN:VALARM",
      "TRIGGER:-PT10M",
      "ACTION:DISPLAY",
      `DESCRIPTION:${icsEscape(ev.title)}`,
      "END:VALARM",
      "END:VEVENT"
    );
  }

  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}
