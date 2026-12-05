import { randomUUID } from "node:crypto";
import { z } from "zod";
import { AnchorlyApiError } from "./apiClient.js";
import {
  BOARD_STATUSES,
  TASK_CATEGORIES,
  TASK_STATUSES,
  filterTasks,
  isOverdueOn,
  isVisibleOn,
  summarizeTask,
  toLocalDateString,
} from "./tasks.js";

const MAX_CALENDAR_DAYS = 62;
const DAY_IN_MS = 24 * 60 * 60 * 1000;

const date = z.iso.date().describe("A day as YYYY-MM-DD");
const taskId = z.uuid().describe("Task id, from list_tasks or get_today");
const projectId = z.uuid().describe("Project id, from list_projects");
const boardStatus = z
  .enum(BOARD_STATUSES)
  .describe(
    "Project board column: todo or doing. The done column holds completed tasks; use complete_task for it",
  );
const dueTime = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM in 24-hour time")
  .describe("Time of day as HH:MM (24-hour)");

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  openWorldHint: true,
};

const WRITE = {
  readOnlyHint: false,
  destructiveHint: false,
  openWorldHint: true,
};

function reply(data) {
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
}

function fail(message) {
  return { isError: true, content: [{ type: "text", text: message }] };
}

function withErrors(handler) {
  return async (input) => {
    try {
      return await handler(input);
    } catch (error) {
      if (error instanceof AnchorlyApiError) {
        return fail(error.message);
      }

      return fail(`Unexpected error: ${error.message}`);
    }
  };
}

function daysBetween(from, to) {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_IN_MS) + 1;
}

export function registerTools(server, api, { now = () => new Date() } = {}) {
  const today = () => toLocalDateString(now());

  async function projectNames() {
    try {
      const projects = await api.listProjects();

      return new Map(projects.map((project) => [project.id, project.name]));
    } catch (error) {
      // Names are a convenience; a token without projects:read still works.
      if (error instanceof AnchorlyApiError && error.status === 403) {
        return new Map();
      }

      throw error;
    }
  }

  async function findTask(id) {
    const task = (await api.listTasks()).find((item) => item.id === id);

    if (!task) {
      throw new AnchorlyApiError(`No task with id ${id} in this account.`, {
        status: 404,
      });
    }

    return task;
  }

  async function routinesOn(day) {
    const [routines, checks] = await Promise.all([
      api.listRoutines(),
      api.listRoutineChecks(),
    ]);
    const checked = new Set(
      checks
        .filter((check) => check.date === day && check.checked)
        .map((check) => check.routineId),
    );

    return routines.map((routine) => ({
      id: routine.id,
      title: routine.title,
      checked: checked.has(routine.id),
    }));
  }

  server.registerTool(
    "list_tasks",
    {
      title: "List tasks",
      description:
        "List the user's Anchorly tasks, sorted by date and time. Filter by a date range (tasks without a date are left out when a range is given), status and project.",
      inputSchema: {
        from: date.optional().describe("First day to include (YYYY-MM-DD)"),
        to: date.optional().describe("Last day to include (YYYY-MM-DD)"),
        status: z
          .enum(TASK_STATUSES)
          .default("open")
          .describe("open (default), completed or all"),
        projectId: projectId.optional(),
      },
      annotations: READ_ONLY,
    },
    withErrors(async ({ from, to, status, projectId: project }) => {
      if (from && to && from > to) {
        return fail("from must not be after to.");
      }

      const [tasks, names] = await Promise.all([
        api.listTasks(),
        projectNames(),
      ]);
      const found = filterTasks(tasks, {
        from,
        to,
        status,
        projectId: project,
      });

      return reply({
        count: found.length,
        tasks: found.map((task) => summarizeTask(task, names)),
      });
    }),
  );

  server.registerTool(
    "get_today",
    {
      title: "Today in Anchorly",
      description:
        "The tasks shown on the Today page (dated today, plus undated tasks outside projects), open tasks from earlier days, and the daily routines with today's check marks. Today is the local date of the machine running this server unless date is given.",
      inputSchema: {
        date: date.optional().describe("Day to show instead of today"),
      },
      annotations: READ_ONLY,
    },
    withErrors(async ({ date: day = today() }) => {
      const [tasks, names] = await Promise.all([
        api.listTasks(),
        projectNames(),
      ]);
      let routines;

      try {
        routines = await routinesOn(day);
      } catch (error) {
        if (!(error instanceof AnchorlyApiError) || error.status !== 403) {
          throw error;
        }

        routines = { unavailable: error.message };
      }

      return reply({
        date: day,
        tasks: filterTasks(
          tasks.filter((task) => isVisibleOn(task, day)),
          { status: "all" },
        ).map((task) => summarizeTask(task, names)),
        overdue: filterTasks(
          tasks.filter((task) => isOverdueOn(task, day)),
          { status: "open" },
        ).map((task) => summarizeTask(task, names)),
        routines,
      });
    }),
  );

  server.registerTool(
    "get_calendar",
    {
      title: "Calendar",
      description: `Tasks grouped by day for a date range, as on the Calendar page (Anchorly's calendar shows dated tasks). Includes completed tasks. At most ${MAX_CALENDAR_DAYS} days.`,
      inputSchema: {
        from: date.describe("First day (YYYY-MM-DD)"),
        to: date.describe("Last day (YYYY-MM-DD)"),
      },
      annotations: READ_ONLY,
    },
    withErrors(async ({ from, to }) => {
      if (from > to) {
        return fail("from must not be after to.");
      }

      if (daysBetween(from, to) > MAX_CALENDAR_DAYS) {
        return fail(`Choose a range of at most ${MAX_CALENDAR_DAYS} days.`);
      }

      const [tasks, names] = await Promise.all([
        api.listTasks(),
        projectNames(),
      ]);
      const days = new Map();

      for (const task of filterTasks(tasks, { from, to, status: "all" })) {
        const list = days.get(task.date) ?? [];

        list.push(summarizeTask(task, names));
        days.set(task.date, list);
      }

      return reply({
        from,
        to,
        days: [...days].map(([day, dayTasks]) => ({
          date: day,
          tasks: dayTasks,
        })),
      });
    }),
  );

  server.registerTool(
    "create_task",
    {
      title: "Create a task",
      description:
        "Add a task to Anchorly. Without a date it appears on the Today page (or only in its project when projectId is set).",
      inputSchema: {
        title: z.string().trim().min(1).max(500),
        date: date.optional(),
        dueTime: dueTime.optional(),
        category: z
          .enum(TASK_CATEGORIES)
          .optional()
          .describe("Defaults to Work"),
        projectId: projectId.optional(),
        description: z.string().max(10000).optional(),
        important: z.boolean().optional(),
        steps: z
          .array(z.string().trim().min(1).max(500))
          .max(100)
          .optional()
          .describe("Checklist items, in order"),
        boardStatus: boardStatus.optional(),
      },
      annotations: { ...WRITE, idempotentHint: false },
    },
    withErrors(async (input) => {
      const task = await api.createTask({
        id: randomUUID(),
        title: input.title,
        // Same rule as the app: new tasks are ordered by creation time.
        order: now().getTime(),
        ...(input.date && { date: input.date }),
        ...(input.dueTime && { dueTime: input.dueTime }),
        ...(input.category && { category: input.category }),
        ...(input.projectId && { projectId: input.projectId }),
        ...(input.description && { description: input.description }),
        ...(input.important !== undefined && { important: input.important }),
        ...(input.boardStatus && { boardStatus: input.boardStatus }),
        ...(input.steps && {
          steps: input.steps.map((text) => ({
            id: randomUUID(),
            text,
            done: false,
          })),
        }),
      });

      return reply({ created: summarizeTask(task) });
    }),
  );

  server.registerTool(
    "update_task",
    {
      title: "Update a task",
      description:
        "Change fields of a task. Only the given fields change. Use null to clear date, dueTime or projectId. boardStatus moves the task to the todo or doing column of its project board and, like moving a card in the app, opens it again if it was completed; null lets the app pick the column from the steps. To mark a task done, use complete_task.",
      inputSchema: {
        id: taskId,
        title: z.string().trim().min(1).max(500).optional(),
        date: date.nullable().optional(),
        dueTime: dueTime.nullable().optional(),
        category: z.enum(TASK_CATEGORIES).optional(),
        projectId: projectId.nullable().optional(),
        description: z.string().max(10000).optional(),
        important: z.boolean().optional(),
        boardStatus: boardStatus.nullable().optional(),
      },
      annotations: { ...WRITE, idempotentHint: true },
    },
    withErrors(async ({ id, ...fields }) => {
      const patch = {};

      for (const [name, value] of Object.entries(fields)) {
        if (value === undefined) {
          continue;
        }

        patch[name] =
          value === null && (name === "date" || name === "dueTime")
            ? ""
            : value;
      }

      if (Object.keys(patch).length === 0) {
        return fail("Give at least one field to change.");
      }

      if (patch.boardStatus) {
        // Same as moving a card on the board: a task in todo or doing is open.
        patch.completed = false;
        patch.completedAt = null;
      }

      const task = await api.updateTask(id, patch);

      return reply({ updated: summarizeTask(task) });
    }),
  );

  server.registerTool(
    "complete_task",
    {
      title: "Complete a task",
      description:
        "Mark a task as done (or open again with completed: false). Like the app, the completion date is the task's date, or today for undated tasks.",
      inputSchema: {
        id: taskId,
        completed: z
          .boolean()
          .default(true)
          .describe("false opens the task again"),
      },
      annotations: { ...WRITE, idempotentHint: true },
    },
    withErrors(async ({ id, completed }) => {
      const task = await findTask(id);
      const updated = await api.updateTask(id, {
        completed,
        completedAt: completed ? task.date || today() : null,
      });

      return reply({ updated: summarizeTask(updated) });
    }),
  );

  server.registerTool(
    "list_projects",
    {
      title: "List projects",
      description:
        "List the user's projects with their ids, to filter or assign tasks.",
      inputSchema: {},
      annotations: READ_ONLY,
    },
    withErrors(async () => {
      const projects = await api.listProjects();

      return reply({
        projects: projects.map((project) => ({
          id: project.id,
          name: project.name,
        })),
      });
    }),
  );

  server.registerTool(
    "list_routines",
    {
      title: "List daily routines",
      description:
        "List the user's daily routines in display order and whether each is checked on a day (today by default).",
      inputSchema: {
        date: date.optional().describe("Day for the check marks"),
      },
      annotations: READ_ONLY,
    },
    withErrors(async ({ date: day = today() }) =>
      reply({ date: day, routines: await routinesOn(day) }),
    ),
  );
}
