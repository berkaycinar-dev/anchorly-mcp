import { randomUUID } from "node:crypto";
import { z } from "zod";
import { AnchorlyApiError } from "./apiClient.js";
import { REPEAT_RULES, generateOccurrences } from "./repeat.js";
import {
  BOARD_STATUSES,
  PROJECT_COLORS,
  TASK_CATEGORIES,
  TASK_STATUSES,
  collapseSeries,
  filterTasks,
  isOverdueOn,
  isVisibleOn,
  summarizeTask,
  toLocalDateString,
} from "./tasks.js";

const MAX_CALENDAR_DAYS = 62;
const MAX_STEPS = 100;
const DAY_IN_MS = 24 * 60 * 60 * 1000;

const date = z.iso.date().describe("A day as YYYY-MM-DD");
const taskId = z.uuid().describe("Task id, from list_tasks or get_today");
const projectId = z.uuid().describe("Project id, from list_projects");
const boardStatus = z
  .enum(BOARD_STATUSES)
  .describe(
    "Project board column: todo or doing. The done column holds completed tasks; use complete_task for it",
  );
const repeat = z
  .enum(REPEAT_RULES)
  .describe(
    "daily or weekly makes the task repeat from its date (copies are created up to 120 days ahead, as in the app); none stops repeating",
  );
const routineId = z
  .uuid()
  .describe("Routine id, from list_routines or get_today");
const projectName = z.string().trim().min(1).max(100);
const routineTitle = z.string().trim().min(1).max(100);
const projectColor = z
  .enum(PROJECT_COLORS)
  .describe("Color key from the app's project color picker");
const stepId = z.uuid().describe("Step id, from the task's steps");
const stepText = z.string().trim().min(1).max(500);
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

function addedStep(text) {
  return { id: randomUUID(), text, done: false };
}

function summarizeProject(project) {
  return {
    id: project.id,
    name: project.name,
    ...(project.color && { color: project.color }),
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
    const { task } = await findTaskAmongAll(id);

    return task;
  }

  async function findTaskAmongAll(id) {
    const tasks = await api.listTasks();
    const task = tasks.find((item) => item.id === id);

    if (!task) {
      throw new AnchorlyApiError(`No task with id ${id} in this account.`, {
        status: 404,
      });
    }

    return { task, tasks };
  }

  // Sends a task change together with the copies of a new repeating series,
  // in one request so either all of it is saved or none.
  async function saveWithOccurrences(firstOperation, baseTask) {
    const occurrences = generateOccurrences(baseTask, today());

    if (occurrences.length === 0) {
      return { task: await sendSingle(firstOperation), occurrences: 0 };
    }

    const { results } = await api.bulkTasks([
      firstOperation,
      ...occurrences.map((occurrence) => ({
        type: "create",
        task: occurrence,
      })),
    ]);

    return { task: results[0].task, occurrences: occurrences.length };
  }

  function sendSingle(operation) {
    return operation.type === "create"
      ? api.createTask(operation.task)
      : api.updateTask(operation.id, operation.patch);
  }

  async function changeSteps(id, change) {
    const task = await findTask(id);
    const steps = change(
      task.steps.map((item) => ({ ...item })),
      task,
    );
    const updated = await api.updateTask(id, { steps });

    return reply({ updated: summarizeTask(updated) });
  }

  function stepIndex(task, id) {
    const index = task.steps.findIndex((item) => item.id === id);

    if (index === -1) {
      throw new AnchorlyApiError(`Task ${task.id} has no step with id ${id}.`, {
        status: 404,
      });
    }

    return index;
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
        "List the user's Anchorly tasks, sorted by date and time. Filter by a date range (tasks without a date are left out when a range is given), status, project and words in the title. Repeating tasks are stored as one task per day; collapseSeries shows each series once.",
      inputSchema: {
        from: date.optional().describe("First day to include (YYYY-MM-DD)"),
        to: date.optional().describe("Last day to include (YYYY-MM-DD)"),
        status: z
          .enum(TASK_STATUSES)
          .default("open")
          .describe("open (default), completed or all"),
        projectId: projectId.optional(),
        query: z
          .string()
          .trim()
          .min(1)
          .max(200)
          .optional()
          .describe(
            "Text the title must contain; case-insensitive, and I, ı, İ and i all match each other",
          ),
        collapseSeries: z
          .boolean()
          .default(false)
          .describe(
            "true lists each repeating series once: its next task from today (or its latest, if all are past), with seriesCount",
          ),
      },
      annotations: READ_ONLY,
    },
    withErrors(async ({ from, to, status, projectId: project, ...options }) => {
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
        query: options.query,
      });

      if (!options.collapseSeries) {
        return reply({
          count: found.length,
          tasks: found.map((task) => summarizeTask(task, names)),
        });
      }

      const collapsed = collapseSeries(found, today());

      return reply({
        count: collapsed.tasks.length,
        tasks: collapsed.tasks.map((task) => ({
          ...summarizeTask(task, names),
          ...(collapsed.seriesCounts.has(task.id) && {
            seriesCount: collapsed.seriesCounts.get(task.id),
          }),
        })),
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
        "Add a task to Anchorly. Without a date it appears on the Today page (or only in its project when projectId is set). With repeat daily or weekly (needs a date), the copies up to 120 days ahead are created too, as in the app.",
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
        repeat: repeat.optional(),
      },
      annotations: { ...WRITE, idempotentHint: false },
    },
    withErrors(async (input) => {
      const repeats = input.repeat !== undefined && input.repeat !== "none";

      if (repeats && !input.date) {
        return fail("A repeating task needs a date.");
      }

      const body = {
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
        ...(repeats && { repeat: input.repeat, repeatGroupId: randomUUID() }),
      };

      if (!repeats) {
        return reply({ created: summarizeTask(await api.createTask(body)) });
      }

      const { task, occurrences } = await saveWithOccurrences(
        { type: "create", task: body },
        { ...body, steps: body.steps ?? [] },
      );

      return reply({
        created: summarizeTask(task),
        repeatCopiesCreated: occurrences,
      });
    }),
  );

  server.registerTool(
    "update_task",
    {
      title: "Update a task",
      description:
        "Change fields of a task. Only the given fields change. Use null to clear date, dueTime or projectId. boardStatus moves the task to the todo or doing column of its project board and, like moving a card in the app, opens it again if it was completed; null lets the app pick the column from the steps. repeat daily or weekly makes the task the start of a new series and creates its copies up to 120 days ahead; repeat none stops it. On the last task of a series, the earlier copies stop repeating too, so the app does not create the copies again. Changing repeat in the middle of a series (a task with later copies) is refused, because the later copies would have to be removed: use stop_series for that. To mark a task done, use complete_task; to change steps, use the step tools.",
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
        repeat: repeat.optional(),
      },
      annotations: { ...WRITE, idempotentHint: true },
    },
    withErrors(async ({ id, repeat: repeatRule, ...fields }) => {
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

      if (Object.keys(patch).length === 0 && repeatRule === undefined) {
        return fail("Give at least one field to change.");
      }

      if (patch.boardStatus) {
        // Same as moving a card on the board: a task in todo or doing is open.
        patch.completed = false;
        patch.completedAt = null;
      }

      if (repeatRule === undefined) {
        return reply({
          updated: summarizeTask(await api.updateTask(id, patch)),
        });
      }

      const { task: current, tasks } = await findTaskAmongAll(id);
      const hasLaterCopies =
        Boolean(current.repeatGroupId) &&
        tasks.some(
          (item) =>
            item.repeatGroupId === current.repeatGroupId &&
            item.id !== current.id &&
            item.date > current.date,
        );

      if (hasLaterCopies) {
        return fail(
          "This task has later copies in its repeating series, and changing the repeat would remove them. To end the series, use stop_series (it removes only the unfinished copies after the end date); to change the repeat, use the last task of the series or the Anchorly app.",
        );
      }

      if (current.repeatGroupId && current.date) {
        // The earlier copies keep the old series; stopping it keeps the app
        // from topping it up again from its latest copy.
        await api.stopSeries(current.repeatGroupId, current.date);
      }

      if (repeatRule === "none") {
        patch.repeat = "none";
        patch.repeatGroupId = null;

        return reply({
          updated: summarizeTask(await api.updateTask(id, patch)),
        });
      }

      const changed = { ...current, ...patch };

      if (!changed.date) {
        return fail("A repeating task needs a date.");
      }

      patch.repeat = repeatRule;
      patch.repeatGroupId = randomUUID();

      const { task, occurrences } = await saveWithOccurrences(
        { type: "update", id, patch },
        { ...changed, ...patch },
      );

      return reply({
        updated: summarizeTask(task),
        repeatCopiesCreated: occurrences,
      });
    }),
  );

  server.registerTool(
    "stop_series",
    {
      title: "Stop a repeating series",
      description:
        "End a repeating (daily or weekly) series on endDate, today by default. Removes only the series' unfinished copies dated after endDate. Kept: every copy on or before endDate (done or not), and finished copies after it. The kept copies stop repeating, so the app does not create them again, and they stay in the series in the app's archive. endDate cannot be in the past. Pass any task of the series as id. Nothing else is deleted; there is no tool to delete tasks.",
      inputSchema: {
        id: taskId.describe("Any task of the series, from list_tasks"),
        endDate: date
          .optional()
          .describe(
            "Last day of the series (YYYY-MM-DD); defaults to today. Unfinished copies after it are removed",
          ),
      },
      annotations: { ...WRITE, destructiveHint: true, idempotentHint: true },
    },
    withErrors(async ({ id, endDate = today() }) => {
      if (endDate < today()) {
        return fail(
          `endDate must be today (${today()}) or later: past copies are always kept.`,
        );
      }

      const task = await findTask(id);

      if (!task.repeatGroupId) {
        return fail(`Task ${id} is not part of a repeating series.`);
      }

      const result = await api.stopSeries(task.repeatGroupId, endDate);

      return reply({
        stopped: { title: task.title, endDate },
        removedCopies: result.removedCount,
        keptCopies: result.keptCount,
      });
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
    "add_task_step",
    {
      title: "Add a step to a task",
      description:
        "Add a checklist step to an existing task, at the end or at a position. Other steps keep their ids.",
      inputSchema: {
        id: taskId,
        text: stepText,
        position: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe("1 puts it first; leave out to add it at the end"),
      },
      annotations: { ...WRITE, idempotentHint: false },
    },
    withErrors(async ({ id, text, position }) =>
      changeSteps(id, (steps) => {
        if (steps.length >= MAX_STEPS) {
          throw new AnchorlyApiError(
            `A task can have at most ${MAX_STEPS} steps.`,
          );
        }

        steps.splice(
          position === undefined ? steps.length : position - 1,
          0,
          addedStep(text),
        );

        return steps;
      }),
    ),
  );

  server.registerTool(
    "update_task_step",
    {
      title: "Update a step of a task",
      description:
        "Tick or untick a checklist step (done), or rename it (text). The step keeps its id.",
      inputSchema: {
        id: taskId,
        stepId,
        text: stepText.optional(),
        done: z.boolean().optional(),
      },
      annotations: { ...WRITE, idempotentHint: true },
    },
    withErrors(async ({ id, stepId: target, text, done }) => {
      if (text === undefined && done === undefined) {
        return fail("Give text, done or both.");
      }

      return changeSteps(id, (steps, task) => {
        const index = stepIndex(task, target);

        steps[index] = {
          ...steps[index],
          ...(text !== undefined && { text }),
          ...(done !== undefined && { done }),
        };

        return steps;
      });
    }),
  );

  server.registerTool(
    "remove_task_step",
    {
      title: "Remove a step from a task",
      description:
        "Remove one checklist step from a task. The task and its other steps stay.",
      inputSchema: {
        id: taskId,
        stepId,
      },
      annotations: { ...WRITE, destructiveHint: true, idempotentHint: true },
    },
    withErrors(async ({ id, stepId: target }) =>
      changeSteps(id, (steps, task) => {
        const index = stepIndex(task, target);

        return steps.filter((_, position) => position !== index);
      }),
    ),
  );

  server.registerTool(
    "list_projects",
    {
      title: "List projects",
      description:
        "List the user's projects with their ids and colors, to filter or assign tasks.",
      inputSchema: {},
      annotations: READ_ONLY,
    },
    withErrors(async () => {
      const projects = await api.listProjects();

      return reply({ projects: projects.map(summarizeProject) });
    }),
  );

  server.registerTool(
    "create_project",
    {
      title: "Create a project",
      description:
        "Add a project to Anchorly, optionally with a color. Returns its id, to assign tasks with create_task or update_task.",
      inputSchema: {
        name: projectName,
        color: projectColor.optional(),
      },
      annotations: { ...WRITE, idempotentHint: false },
    },
    withErrors(async ({ name, color }) => {
      const project = await api.createProject({
        id: randomUUID(),
        name,
        ...(color && { color }),
      });

      return reply({ created: summarizeProject(project) });
    }),
  );

  server.registerTool(
    "update_project",
    {
      title: "Update a project",
      description:
        "Rename a project or change its color. Only the given fields change.",
      inputSchema: {
        id: projectId,
        name: projectName.optional(),
        color: projectColor.optional(),
      },
      annotations: { ...WRITE, idempotentHint: true },
    },
    withErrors(async ({ id, name, color }) => {
      if (name === undefined && color === undefined) {
        return fail("Give a name, a color or both.");
      }

      const project = await api.updateProject(id, {
        ...(name !== undefined && { name }),
        ...(color !== undefined && { color }),
      });

      return reply({ updated: summarizeProject(project) });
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

  server.registerTool(
    "check_routine",
    {
      title: "Check a daily routine",
      description:
        "Mark a daily routine as done for a day (today by default), or remove the check mark with checked: false.",
      inputSchema: {
        id: routineId,
        date: date.optional().describe("Day to check; defaults to today"),
        checked: z
          .boolean()
          .default(true)
          .describe("false removes the check mark"),
      },
      annotations: { ...WRITE, idempotentHint: true },
    },
    withErrors(async ({ id, date: day = today(), checked }) =>
      reply({ updated: await api.setRoutineCheck(id, day, checked) }),
    ),
  );

  server.registerTool(
    "create_routine",
    {
      title: "Create a daily routine",
      description:
        "Add a daily routine at the end of the list. Returns its id, for check_routine, update_routine and reorder_routines.",
      inputSchema: {
        title: routineTitle,
      },
      annotations: { ...WRITE, idempotentHint: false },
    },
    withErrors(async ({ title }) => {
      const routine = await api.createRoutine({ id: randomUUID(), title });

      return reply({ created: routine });
    }),
  );

  server.registerTool(
    "update_routine",
    {
      title: "Rename a daily routine",
      description:
        "Rename a daily routine. Its check marks and place in the list stay.",
      inputSchema: {
        id: routineId,
        title: routineTitle,
      },
      annotations: { ...WRITE, idempotentHint: true },
    },
    withErrors(async ({ id, title }) =>
      reply({ updated: await api.updateRoutine(id, { title }) }),
    ),
  );

  server.registerTool(
    "reorder_routines",
    {
      title: "Reorder daily routines",
      description:
        "Set the display order of the daily routines. The listed routines come first, in the given order; routines left out keep their order after them. Returns the new order.",
      inputSchema: {
        orderedIds: z
          .array(routineId)
          .min(1)
          .max(500)
          .refine((ids) => new Set(ids).size === ids.length, {
            message: "List each routine once",
          })
          .describe("Routine ids in the new order, from list_routines"),
      },
      annotations: { ...WRITE, idempotentHint: true },
    },
    withErrors(async ({ orderedIds }) => {
      await api.reorderRoutines(orderedIds);

      try {
        const routines = await api.listRoutines();

        return reply({
          routines: routines.map(({ id, title }) => ({ id, title })),
        });
      } catch (error) {
        // The order is saved; reading it back needs routines:read.
        if (error instanceof AnchorlyApiError && error.status === 403) {
          return reply({ reordered: orderedIds });
        }

        throw error;
      }
    }),
  );
}
