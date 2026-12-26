import { CHEDPS_PROFILE, FALLBACK_GITHUB_REPOS } from "./knowledge.js";
import { localTodayIso, uid } from "./storage.js";

export const GEMINI_FUNCTION_DECLARATIONS = [
  {
    name: "get_chedps_ecosystem",
    description: "Look up ChedpsXTweaks APK details, all public GitHub modules/releases for @huskaa7, or official Telegram/TikTok/YouTube links.",
    parameters: {
      type: "OBJECT",
      properties: {
        query: { type: "STRING", description: "Optional filter keyword (e.g. gyro, hdr, thermal, apk, telegram)." }
      }
    }
  },
  {
    name: "get_daily_briefing",
    description: "Read the user's current local date/time, today's tasks, overdue tasks, upcoming reminders, today's schedule events, and recent notes."
  },
  {
    name: "add_task",
    description: "Add a new task or to-do item for the user.",
    parameters: {
      type: "OBJECT",
      properties: {
        title: { type: "STRING", description: "Short clear title of the task." },
        priority: { type: "STRING", enum: ["low", "medium", "high"], description: "Task priority." },
        dueDate: { type: "STRING", description: "Optional due date in YYYY-MM-DD format." },
        category: { type: "STRING", description: "Optional category such as Personal, Work, Study, Health, Gaming." }
      },
      required: ["title"]
    }
  },
  {
    name: "list_tasks",
    description: "List user tasks, optionally filtered by status or due date.",
    parameters: {
      type: "OBJECT",
      properties: {
        status: { type: "STRING", enum: ["all", "pending", "done"] },
        dueDate: { type: "STRING", description: "Optional YYYY-MM-DD filter." }
      }
    }
  },
  {
    name: "complete_task",
    description: "Mark a task as completed by its id or matching title text.",
    parameters: {
      type: "OBJECT",
      properties: {
        query: { type: "STRING", description: "Task id or substring of task title." }
      },
      required: ["query"]
    }
  },
  {
    name: "delete_task",
    description: "Delete a task by its id or matching title text.",
    parameters: {
      type: "OBJECT",
      properties: {
        query: { type: "STRING", description: "Task id or substring of task title." }
      },
      required: ["query"]
    }
  },
  {
    name: "add_reminder",
    description: "Create a timed reminder. Either provide minutesFromNow OR dateTimeIso (local YYYY-MM-DDTHH:MM).",
    parameters: {
      type: "OBJECT",
      properties: {
        title: { type: "STRING", description: "What to remind the user about." },
        minutesFromNow: { type: "NUMBER", description: "Set reminder X minutes from now (e.g. 30, 120)." },
        dateTimeIso: { type: "STRING", description: "Local datetime in YYYY-MM-DDTHH:MM format." },
        note: { type: "STRING", description: "Optional extra details." }
      },
      required: ["title"]
    }
  },
  {
    name: "list_reminders",
    description: "List active and recent reminders."
  },
  {
    name: "delete_reminder",
    description: "Delete a reminder by id or matching title text.",
    parameters: {
      type: "OBJECT",
      properties: {
        query: { type: "STRING", description: "Reminder id or substring of title." }
      },
      required: ["query"]
    }
  },
  {
    name: "add_schedule_event",
    description: "Add a scheduled block or appointment to the user's daily schedule.",
    parameters: {
      type: "OBJECT",
      properties: {
        title: { type: "STRING", description: "Event title." },
        date: { type: "STRING", description: "Date in YYYY-MM-DD format (defaults to today)." },
        startTime: { type: "STRING", description: "Start time in 24h HH:MM format." },
        endTime: { type: "STRING", description: "Optional end time in 24h HH:MM format." },
        note: { type: "STRING", description: "Optional details or location." }
      },
      required: ["title", "startTime"]
    }
  },
  {
    name: "list_schedule",
    description: "List schedule events for a specific date or all upcoming events.",
    parameters: {
      type: "OBJECT",
      properties: {
        date: { type: "STRING", description: "Optional YYYY-MM-DD date." }
      }
    }
  },
  {
    name: "delete_schedule_event",
    description: "Delete a schedule event by id or matching title.",
    parameters: {
      type: "OBJECT",
      properties: {
        query: { type: "STRING", description: "Event id or substring of title." }
      },
      required: ["query"]
    }
  },
  {
    name: "save_note",
    description: "Save a personal note, idea, list, or memo.",
    parameters: {
      type: "OBJECT",
      properties: {
        title: { type: "STRING", description: "Note title." },
        content: { type: "STRING", description: "Full note text." },
        tag: { type: "STRING", description: "Optional tag like Idea, Personal, Work." }
      },
      required: ["title", "content"]
    }
  },
  {
    name: "search_notes",
    description: "Search or list saved notes.",
    parameters: {
      type: "OBJECT",
      properties: {
        query: { type: "STRING", description: "Optional search keyword." }
      }
    }
  },
  {
    name: "delete_note",
    description: "Delete a saved note by id or matching title.",
    parameters: {
      type: "OBJECT",
      properties: {
        query: { type: "STRING", description: "Note id or substring of title." }
      },
      required: ["query"]
    }
  }
];

function findByQuery(list, query) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return null;
  return list.find((item) => item.id === query)
    || list.find((item) => String(item.title || "").toLowerCase() === q)
    || list.find((item) => String(item.title || "").toLowerCase().includes(q));
}

export function executeToolCall(data, name, args = {}, catalog = FALLBACK_GITHUB_REPOS) {
  const today = localTodayIso();

  switch (name) {
    case "get_chedps_ecosystem": {
      const q = String(args.query || "").trim().toLowerCase();
      const repos = (catalog && catalog.length ? catalog : FALLBACK_GITHUB_REPOS).filter((r) =>
        !q || `${r.name} ${r.kind} ${r.description}`.toLowerCase().includes(q)
      );
      return {
        badge: `GitHub info (${repos.length})`,
        result: {
          developer: CHEDPS_PROFILE.developer,
          channels: CHEDPS_PROFILE.channels,
          apk: CHEDPS_PROFILE.apk,
          repositories: repos
        }
      };
    }

    case "get_daily_briefing": {
      const pendingTasks = data.tasks.filter((t) => !t.done);
      const todayTasks = pendingTasks.filter((t) => !t.dueDate || t.dueDate === today);
      const overdueTasks = pendingTasks.filter((t) => t.dueDate && t.dueDate < today);
      const upcomingReminders = data.reminders
        .filter((r) => !r.fired)
        .sort((a, b) => a.dueAtMs - b.dueAtMs)
        .slice(0, 8)
        .map((r) => ({ id: r.id, title: r.title, dueLocal: new Date(r.dueAtMs).toLocaleString(), note: r.note }));
      const todaySchedule = data.schedule
        .filter((e) => e.date === today)
        .sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)));
      return {
        badge: "Briefing loaded",
        result: {
          nowLocal: new Date().toLocaleString(),
          todayDate: today,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "local",
          pendingTaskCount: pendingTasks.length,
          todayTasks,
          overdueTasks,
          upcomingReminders,
          todaySchedule,
          recentNotes: data.notes.slice(0, 5)
        }
      };
    }

    case "add_task": {
      const title = String(args.title || "").trim();
      if (!title) return { badge: "Task error", result: { ok: false, error: "Title is required." } };
      const task = {
        id: uid("tsk"),
        title,
        priority: ["low", "medium", "high"].includes(args.priority) ? args.priority : "medium",
        dueDate: String(args.dueDate || today).trim(),
        category: String(args.category || "Personal").trim(),
        done: false,
        createdAtMs: Date.now()
      };
      data.tasks.unshift(task);
      return { badge: `Task added: ${task.title}`, mutated: true, result: { ok: true, task } };
    }

    case "list_tasks": {
      let items = [...data.tasks];
      if (args.status === "pending") items = items.filter((t) => !t.done);
      if (args.status === "done") items = items.filter((t) => t.done);
      if (args.dueDate) items = items.filter((t) => t.dueDate === args.dueDate);
      return { badge: `Checked ${items.length} task(s)`, result: { count: items.length, tasks: items } };
    }

    case "complete_task": {
      const hit = findByQuery(data.tasks.filter((t) => !t.done), args.query) || findByQuery(data.tasks, args.query);
      if (!hit) return { badge: "Task not found", result: { ok: false, error: `No task matching "${args.query}".` } };
      hit.done = true;
      hit.completedAtMs = Date.now();
      return { badge: `Completed: ${hit.title}`, mutated: true, result: { ok: true, task: hit } };
    }

    case "delete_task": {
      const hit = findByQuery(data.tasks, args.query);
      if (!hit) return { badge: "Task not found", result: { ok: false, error: `No task matching "${args.query}".` } };
      data.tasks = data.tasks.filter((t) => t.id !== hit.id);
      return { badge: `Deleted task: ${hit.title}`, mutated: true, result: { ok: true, deletedId: hit.id, title: hit.title } };
    }

    case "add_reminder": {
      const title = String(args.title || "").trim();
      if (!title) return { badge: "Reminder error", result: { ok: false, error: "Title is required." } };
      let dueAtMs = 0;
      if (typeof args.minutesFromNow === "number" && Number.isFinite(args.minutesFromNow)) {
        dueAtMs = Date.now() + Math.max(1, args.minutesFromNow) * 60_000;
      } else if (args.dateTimeIso) {
        const dt = new Date(args.dateTimeIso);
        if (!Number.isNaN(dt.getTime())) dueAtMs = dt.getTime();
      }
      if (!dueAtMs) dueAtMs = Date.now() + 30 * 60_000;
      const reminder = {
        id: uid("rem"),
        title,
        dueAtMs,
        note: String(args.note || "").trim(),
        fired: false,
        createdAtMs: Date.now()
      };
      data.reminders.push(reminder);
      data.reminders.sort((a, b) => a.dueAtMs - b.dueAtMs);
      return {
        badge: `Reminder: ${reminder.title}`,
        mutated: true,
        result: { ok: true, reminder: { ...reminder, dueLocal: new Date(dueAtMs).toLocaleString() } }
      };
    }

    case "list_reminders": {
      const items = [...data.reminders]
        .sort((a, b) => a.dueAtMs - b.dueAtMs)
        .map((r) => ({ ...r, dueLocal: new Date(r.dueAtMs).toLocaleString() }));
      return { badge: `Checked ${items.length} reminder(s)`, result: { count: items.length, reminders: items } };
    }

    case "delete_reminder": {
      const hit = findByQuery(data.reminders, args.query);
      if (!hit) return { badge: "Reminder not found", result: { ok: false, error: `No reminder matching "${args.query}".` } };
      data.reminders = data.reminders.filter((r) => r.id !== hit.id);
      return { badge: `Deleted reminder: ${hit.title}`, mutated: true, result: { ok: true, deletedId: hit.id, title: hit.title } };
    }

    case "add_schedule_event": {
      const title = String(args.title || "").trim();
      const startTime = String(args.startTime || "09:00").trim();
      if (!title) return { badge: "Schedule error", result: { ok: false, error: "Title is required." } };
      const event = {
        id: uid("evt"),
        title,
        date: String(args.date || today).trim(),
        startTime,
        endTime: String(args.endTime || "").trim(),
        note: String(args.note || "").trim(),
        createdAtMs: Date.now()
      };
      data.schedule.push(event);
      data.schedule.sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
      return { badge: `Scheduled: ${event.title} (${event.startTime})`, mutated: true, result: { ok: true, event } };
    }

    case "list_schedule": {
      const items = args.date
        ? data.schedule.filter((e) => e.date === args.date)
        : [...data.schedule];
      items.sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
      return { badge: `Checked ${items.length} event(s)`, result: { count: items.length, events: items } };
    }

    case "delete_schedule_event": {
      const hit = findByQuery(data.schedule, args.query);
      if (!hit) return { badge: "Event not found", result: { ok: false, error: `No event matching "${args.query}".` } };
      data.schedule = data.schedule.filter((e) => e.id !== hit.id);
      return { badge: `Deleted event: ${hit.title}`, mutated: true, result: { ok: true, deletedId: hit.id, title: hit.title } };
    }

    case "save_note": {
      const title = String(args.title || "").trim();
      const content = String(args.content || "").trim();
      if (!title && !content) return { badge: "Note error", result: { ok: false, error: "Title or content required." } };
      const note = {
        id: uid("not"),
        title: title || "Quick Note",
        content,
        tag: String(args.tag || "Personal").trim(),
        createdAtMs: Date.now()
      };
      data.notes.unshift(note);
      return { badge: `Note saved: ${note.title}`, mutated: true, result: { ok: true, note } };
    }

    case "search_notes": {
      const q = String(args.query || "").trim().toLowerCase();
      const items = q
        ? data.notes.filter((n) => `${n.title} ${n.content} ${n.tag}`.toLowerCase().includes(q))
        : [...data.notes];
      return { badge: `Found ${items.length} note(s)`, result: { count: items.length, notes: items.slice(0, 15) } };
    }

    case "delete_note": {
      const hit = findByQuery(data.notes, args.query);
      if (!hit) return { badge: "Note not found", result: { ok: false, error: `No note matching "${args.query}".` } };
      data.notes = data.notes.filter((n) => n.id !== hit.id);
      return { badge: `Deleted note: ${hit.title}`, mutated: true, result: { ok: true, deletedId: hit.id, title: hit.title } };
    }

    default:
      return { badge: `Unknown tool: ${name}`, result: { ok: false, error: "Unsupported tool." } };
  }
}
