// Repeating tasks are stored as one task per day: the app creates the copies
// up to a horizon and tops them up when it loads. These helpers make the same
// copies with the same ids, so the app and this server never duplicate one.
// Keep in step with the web app's src/utils/taskHelpers.js,
// src/utils/dateHelpers.js and createOccurrenceId in src/lib/id.js.

// Values the Anchorly API accepts. Keep in step with REPEAT_RULES in the
// API's src/constants/tasks.js.
export const REPEAT_RULES = ["none", "daily", "weekly"];

// Same as REPEAT_HORIZON_DAYS in the web app.
export const REPEAT_HORIZON_DAYS = 120;

// Most copies made in one go, as in the app.
const MAX_OCCURRENCES = 400;

const STEP_DAYS = { daily: 1, weekly: 7 };

// The fields POST /tasks accepts.
const TASK_FIELDS = [
  "id",
  "title",
  "order",
  "category",
  "date",
  "completed",
  "completedAt",
  "projectId",
  "description",
  "steps",
  "repeat",
  "repeatGroupId",
  "boardStatus",
  "important",
  "dueTime",
];

export function addDays(dateString, days) {
  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));

  return date.toISOString().slice(0, 10);
}

function formatUuid(bytes, version) {
  bytes[6] = (bytes[6] & 0x0f) | (version << 4);
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));

  return [
    hex.slice(0, 4).join(""),
    hex.slice(4, 6).join(""),
    hex.slice(6, 8).join(""),
    hex.slice(8, 10).join(""),
    hex.slice(10, 16).join(""),
  ].join("-");
}

function hashText(text) {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;

  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    h1 = h2 ^ Math.imul(h1 ^ code, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ code, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ code, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ code, 2716044179);
  }

  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);

  return [
    (h1 ^ h2 ^ h3 ^ h4) >>> 0,
    (h2 ^ h1) >>> 0,
    (h3 ^ h1) >>> 0,
    (h4 ^ h1) >>> 0,
  ];
}

export function createOccurrenceId(repeatGroupId, date) {
  const bytes = new Uint8Array(16);
  const view = new DataView(bytes.buffer);

  hashText(`${repeatGroupId}:${date}`).forEach((word, index) => {
    view.setUint32(index * 4, word);
  });

  return formatUuid(bytes, 5);
}

function occurrenceOrder(dateString) {
  const [year, month, day] = dateString.split("-").map(Number);

  return Date.UTC(year, month - 1, day);
}

function pickTaskFields(task) {
  return Object.fromEntries(
    TASK_FIELDS.filter((name) => task[name] !== undefined).map((name) => [
      name,
      task[name],
    ]),
  );
}

// The copies after baseTask up to today + REPEAT_HORIZON_DAYS, as tasks for
// POST /tasks.
export function generateOccurrences(baseTask, today) {
  const step = STEP_DAYS[baseTask.repeat];

  if (!step || !baseTask.date || !baseTask.repeatGroupId) {
    return [];
  }

  const horizon = addDays(today, REPEAT_HORIZON_DAYS);
  const base = pickTaskFields(baseTask);
  const occurrences = [];
  let nextDate = addDays(baseTask.date, step);

  while (nextDate <= horizon && occurrences.length < MAX_OCCURRENCES) {
    occurrences.push({
      ...base,
      id: createOccurrenceId(baseTask.repeatGroupId, nextDate),
      date: nextDate,
      completed: false,
      completedAt: null,
      order: occurrenceOrder(nextDate),
      steps: (baseTask.steps ?? []).map((item) => ({ ...item, done: false })),
    });
    nextDate = addDays(nextDate, step);
  }

  return occurrences;
}
