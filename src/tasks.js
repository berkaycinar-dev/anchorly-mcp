// Values the Anchorly API accepts. Keep in step with TASK_CATEGORIES in the
// API's src/constants/tasks.js.
export const TASK_CATEGORIES = [
  "Work",
  "Personal",
  "Self Development",
  "Health",
  "Other",
  "Project",
];

// Project board columns a task can be placed in. Keep in step with
// BOARD_STATUSES in the API's src/constants/tasks.js. The board's third
// column, done, is not a status: it holds the completed tasks.
export const BOARD_STATUSES = ["todo", "doing"];

export const TASK_STATUSES = ["open", "completed", "all"];

// Project color keys. Keep in step with PROJECT_COLORS in the API's
// src/constants/projects.js.
export const PROJECT_COLORS = [
  "work",
  "growth",
  "health",
  "personal",
  "project",
  "other",
  "red",
  "pink",
  "yellow",
  "indigo",
];

export function toLocalDateString(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

// The fields a model needs; order, repeat ids and attachments are left out.
export function summarizeTask(task, projectNames = new Map()) {
  return {
    id: task.id,
    title: task.title,
    date: task.date || null,
    dueTime: task.dueTime || null,
    completed: task.completed,
    completedAt: task.completedAt,
    category: task.category,
    important: task.important,
    projectId: task.projectId,
    ...(task.projectId && projectNames.has(task.projectId)
      ? { projectName: projectNames.get(task.projectId) }
      : {}),
    ...(task.description ? { description: task.description } : {}),
    ...(task.steps.length > 0 ? { steps: task.steps } : {}),
    ...(task.repeat !== "none" ? { repeat: task.repeat } : {}),
    ...(task.boardStatus ? { boardStatus: task.boardStatus } : {}),
  };
}

function byDateAndTime(first, second) {
  const firstKey = `${first.date || "9999-99-99"} ${first.dueTime || "99:99"}`;
  const secondKey = `${second.date || "9999-99-99"} ${second.dueTime || "99:99"}`;

  return firstKey.localeCompare(secondKey) || first.order - second.order;
}

// Lower case that treats I, ı, İ and i as one letter, so a search matches
// whether it was typed with Turkish or English casing rules.
export function foldForSearch(text) {
  return text
    .normalize("NFC")
    .toLocaleLowerCase("tr-TR")
    .replace(/\u0307/g, "")
    .replace(/ı/g, "i");
}

export function filterTasks(
  tasks,
  { from, to, status = "open", projectId, query },
) {
  const needle = query ? foldForSearch(query) : null;

  return tasks
    .filter((task) => {
      if (needle && !foldForSearch(task.title).includes(needle)) {
        return false;
      }

      if (status === "open" && task.completed) {
        return false;
      }

      if (status === "completed" && !task.completed) {
        return false;
      }

      if (projectId !== undefined && task.projectId !== projectId) {
        return false;
      }

      if (from || to) {
        if (!task.date) {
          return false;
        }

        if (from && task.date < from) {
          return false;
        }

        if (to && task.date > to) {
          return false;
        }
      }

      return true;
    })
    .sort(byDateAndTime);
}

// Keeps one task per repeating series from a sorted list: the first one on
// or after today, or the latest when the whole series is in the past. Returns
// the kept tasks in order and how many tasks of each series were in the list.
export function collapseSeries(tasks, today) {
  const groups = new Map();

  for (const task of tasks) {
    if (task.repeatGroupId) {
      const group = groups.get(task.repeatGroupId) ?? [];

      group.push(task);
      groups.set(task.repeatGroupId, group);
    }
  }

  const kept = new Set();
  const seriesCounts = new Map();

  for (const group of groups.values()) {
    const next =
      group.find((task) => task.date && task.date >= today) ?? group.at(-1);

    kept.add(next);
    seriesCounts.set(next.id, group.length);
  }

  return {
    tasks: tasks.filter((task) => !task.repeatGroupId || kept.has(task)),
    seriesCounts,
  };
}

// Same rule as the Today page in the app: tasks dated today, plus undated
// tasks outside projects; completed ones only if they were completed today.
export function isVisibleOn(task, date) {
  const isDated = Boolean(task.date);
  const belongs = task.date === date || (!isDated && !task.projectId);

  if (!belongs) {
    return false;
  }

  return !task.completed || task.completedAt === date;
}

export function isOverdueOn(task, date) {
  return !task.completed && Boolean(task.date) && task.date < date;
}
