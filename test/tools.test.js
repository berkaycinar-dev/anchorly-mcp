import { describe, expect, it } from "vitest";
import {
  API_URL,
  NOW,
  TOKEN,
  connect,
  createFetch,
  jsonResponse,
  sentRequests,
  task,
} from "./helpers.js";
import { createOccurrenceId } from "../src/repeat.js";

const PROJECT_ID = "678e4529-fa35-432c-8baa-6a1298ba43f1";
const ROUTINE_ID = "88444dfd-8be1-4578-956f-037a0b71e8b7";
const UUID = /^[0-9a-f-]{36}$/;
const NOW_ISO = NOW.toISOString();

const TASKS = [
  task({
    id: "00000000-0000-4000-8000-000000000001",
    title: "Today",
    date: "2026-12-04",
    dueTime: "14:00",
  }),
  task({ id: "00000000-0000-4000-8000-000000000002", title: "Undated" }),
  task({
    id: "00000000-0000-4000-8000-000000000003",
    title: "Late",
    date: "2026-12-01",
  }),
  task({
    id: "00000000-0000-4000-8000-000000000004",
    title: "Done yesterday",
    date: "2026-12-03",
    completed: true,
    completedAt: "2026-12-03",
  }),
  task({
    id: "00000000-0000-4000-8000-000000000005",
    title: "In project",
    projectId: PROJECT_ID,
    date: "2026-12-10",
  }),
  task({
    id: "00000000-0000-4000-8000-000000000006",
    title: "Undated in project",
    projectId: PROJECT_ID,
  }),
];

const PROJECTS = [{ id: PROJECT_ID, name: "Portfolio", color: "work" }];

function readRoutes(overrides = {}) {
  return {
    "GET /tasks": TASKS,
    "GET /projects": PROJECTS,
    "GET /routines": [{ id: ROUTINE_ID, title: "Read 20 pages" }],
    "GET /routines/checks": [
      { routineId: ROUTINE_ID, date: "2026-12-03", checked: true },
      { routineId: ROUTINE_ID, date: "2026-12-04", checked: true },
    ],
    ...overrides,
  };
}

describe("tools", () => {
  it("lists the tools; only removing a step and stopping a series delete anything", async () => {
    const { client } = await connect(createFetch({}));
    const { tools } = await client.listTools();

    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "add_task_step",
      "check_routine",
      "complete_task",
      "create_project",
      "create_routine",
      "create_task",
      "get_calendar",
      "get_today",
      "list_projects",
      "list_routines",
      "list_tasks",
      "remove_task_step",
      "reorder_routines",
      "stop_series",
      "update_project",
      "update_routine",
      "update_task",
      "update_task_step",
    ]);
    expect(
      tools
        .filter((tool) => tool.annotations.destructiveHint)
        .map((tool) => tool.name)
        .sort(),
    ).toEqual(["remove_task_step", "stop_series"]);
    expect(
      tools.find((tool) => tool.name === "list_tasks").annotations,
    ).toMatchObject({ readOnlyHint: true });
  });

  it("sends the token, the user agent and no client time on reads", async () => {
    const fetch = createFetch(readRoutes());
    const { call } = await connect(fetch);

    await call("list_projects");

    const [request] = sentRequests(fetch);

    expect(fetch.mock.calls[0][0]).toBe(`${API_URL}/projects`);
    expect(request.headers.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(request.headers["User-Agent"]).toMatch(/^anchorly-mcp\//);
    expect(request.headers["X-Client-Time"]).toBeUndefined();
  });

  describe("list_tasks", () => {
    it("returns open tasks by default, sorted by date and time, with project names", async () => {
      const fetch = createFetch(readRoutes());
      const { call } = await connect(fetch);

      const { data } = await call("list_tasks");

      expect(
        sentRequests(fetch)
          .map((r) => `${r.method} ${r.path}`)
          .sort(),
      ).toEqual(["GET /projects", "GET /tasks"]);
      expect(data.tasks.map((t) => t.title)).toEqual([
        "Late",
        "Today",
        "In project",
        "Undated",
        "Undated in project",
      ]);
      expect(data.tasks[2].projectName).toBe("Portfolio");
      expect(data.tasks[1]).toMatchObject({
        date: "2026-12-04",
        dueTime: "14:00",
      });
      expect(data.tasks[0]).not.toHaveProperty("attachments");
    });

    it("filters by date range, status and project", async () => {
      const { call } = await connect(createFetch(readRoutes()));

      const range = await call("list_tasks", {
        from: "2026-12-02",
        to: "2026-12-10",
        status: "all",
      });
      const done = await call("list_tasks", { status: "completed" });
      const project = await call("list_tasks", { projectId: PROJECT_ID });

      expect(range.data.tasks.map((t) => t.title)).toEqual([
        "Done yesterday",
        "Today",
        "In project",
      ]);
      expect(done.data.tasks.map((t) => t.title)).toEqual(["Done yesterday"]);
      expect(project.data.tasks.map((t) => t.title)).toEqual([
        "In project",
        "Undated in project",
      ]);
    });

    it("rejects invalid input before calling the API", async () => {
      const fetch = createFetch(readRoutes());
      const { call } = await connect(fetch);

      const badDate = await call("list_tasks", { from: "04.12.2026" });
      const reversed = await call("list_tasks", {
        from: "2026-12-05",
        to: "2026-12-01",
      });

      expect(badDate.isError).toBe(true);
      expect(reversed.isError).toBe(true);
      expect(fetch).not.toHaveBeenCalled();
    });

    it("still works when the token cannot read projects", async () => {
      const { call } = await connect(
        createFetch(
          readRoutes({
            "GET /projects": () =>
              jsonResponse(403, {
                error: {
                  code: "INSUFFICIENT_SCOPE",
                  message:
                    "This personal access token does not have the projects:read scope",
                },
              }),
          }),
        ),
      );

      const { data, isError } = await call("list_tasks");

      expect(isError).toBeFalsy();
      expect(data.count).toBe(5);
      expect(data.tasks[2]).not.toHaveProperty("projectName");
    });
  });

  describe("list_tasks search and series", () => {
    const SERIES = "5f0c1a2e-8a4b-4c1d-9e2f-3a4b5c6d7e8f";
    const lecture = (day, extra = {}) =>
      task({
        id: `00000000-0000-4000-8000-0000000001${day}`,
        title: "Istatistik dersi",
        date: `2026-12-${day}`,
        repeat: "weekly",
        repeatGroupId: SERIES,
        ...extra,
      });
    const SEARCH_TASKS = [
      task({ id: "00000000-0000-4000-8000-000000000201", title: "İzmir trip" }),
      task({ id: "00000000-0000-4000-8000-000000000202", title: "IKEA run" }),
      task({
        id: "00000000-0000-4000-8000-000000000203",
        title: "Write report",
      }),
      lecture("01", { completed: true, completedAt: "2026-12-01" }),
      lecture("08"),
      lecture("15"),
      lecture("22"),
    ];

    it("matches the title without regard to case, with Turkish I rules", async () => {
      const { call } = await connect(
        createFetch(readRoutes({ "GET /tasks": SEARCH_TASKS })),
      );

      const izmir = await call("list_tasks", { query: "izmir" });
      const ikea = await call("list_tasks", { query: "ıkea" });
      const dotted = await call("list_tasks", { query: "İSTATİSTİK" });

      expect(izmir.data.tasks.map((t) => t.title)).toEqual(["İzmir trip"]);
      expect(ikea.data.tasks.map((t) => t.title)).toEqual(["IKEA run"]);
      expect(dotted.data.count).toBe(3);
    });

    it("lists every copy of a series by default", async () => {
      const { call } = await connect(
        createFetch(readRoutes({ "GET /tasks": SEARCH_TASKS })),
      );

      const { data } = await call("list_tasks", { status: "all" });

      expect(data.count).toBe(7);
      expect(data.tasks[0]).not.toHaveProperty("seriesCount");
    });

    it("collapses a series to its next copy from today, with its size", async () => {
      const { call } = await connect(
        createFetch(readRoutes({ "GET /tasks": SEARCH_TASKS })),
      );

      const { data } = await call("list_tasks", {
        status: "all",
        collapseSeries: true,
      });

      expect(data.count).toBe(4);
      expect(data.tasks.find((t) => t.repeat === "weekly")).toMatchObject({
        date: "2026-12-08",
        seriesCount: 4,
      });
    });

    it("keeps the latest copy when a whole series is past", async () => {
      const { call } = await connect(
        createFetch(
          readRoutes({ "GET /tasks": [lecture("01"), lecture("02")] }),
        ),
      );

      const { data } = await call("list_tasks", { collapseSeries: true });

      expect(data.tasks).toHaveLength(1);
      expect(data.tasks[0]).toMatchObject({
        date: "2026-12-02",
        seriesCount: 2,
      });
    });
  });

  describe("get_today", () => {
    it("returns today's tasks, overdue tasks and routines with today's checks", async () => {
      const fetch = createFetch(readRoutes());
      const { call } = await connect(fetch);

      const { data } = await call("get_today");

      expect(data.date).toBe("2026-12-04");
      expect(data.tasks.map((t) => t.title)).toEqual(["Today", "Undated"]);
      expect(data.overdue.map((t) => t.title)).toEqual(["Late"]);
      expect(data.routines).toEqual([
        { id: ROUTINE_ID, title: "Read 20 pages", checked: true },
      ]);
      expect(
        sentRequests(fetch)
          .map((r) => r.path)
          .sort(),
      ).toEqual(["/projects", "/routines", "/routines/checks", "/tasks"]);
    });

    it("explains instead of failing when routines are out of scope", async () => {
      const forbidden = () =>
        jsonResponse(403, {
          error: {
            code: "INSUFFICIENT_SCOPE",
            message:
              "This personal access token does not have the routines:read scope",
          },
        });
      const { call } = await connect(
        createFetch(
          readRoutes({
            "GET /routines": forbidden,
            "GET /routines/checks": forbidden,
          }),
        ),
      );

      const { data } = await call("get_today", { date: "2026-12-03" });

      expect(data.tasks.map((t) => t.title)).toEqual([
        "Done yesterday",
        "Undated",
      ]);
      expect(data.routines.unavailable).toContain("routines:read");
    });
  });

  it("get_calendar groups dated tasks by day and limits the range", async () => {
    const fetch = createFetch(readRoutes());
    const { call } = await connect(fetch);

    const { data } = await call("get_calendar", {
      from: "2026-12-01",
      to: "2026-12-31",
    });
    const tooLong = await call("get_calendar", {
      from: "2026-01-01",
      to: "2026-12-31",
    });

    expect(
      data.days.map((day) => [day.date, day.tasks.map((t) => t.title)]),
    ).toEqual([
      ["2026-12-01", ["Late"]],
      ["2026-12-03", ["Done yesterday"]],
      ["2026-12-04", ["Today"]],
      ["2026-12-10", ["In project"]],
    ]);
    expect(tooLong.isError).toBe(true);
  });

  describe("create_task", () => {
    it("posts a task with a client id, the app's ordering and the given fields", async () => {
      const fetch = createFetch({
        "POST /tasks": ({ body }) => jsonResponse(201, task(body)),
      });
      const { call } = await connect(fetch);

      const { data } = await call("create_task", {
        title: "Call the dentist",
        date: "2026-12-05",
        dueTime: "09:15",
        projectId: PROJECT_ID,
        important: true,
        steps: ["Find the number", "Call"],
      });

      const [request] = sentRequests(fetch);

      expect(request.method).toBe("POST");
      expect(request.path).toBe("/tasks");
      expect(request.headers["Content-Type"]).toBe("application/json");
      expect(request.headers["X-Client-Time"]).toBe(
        new Date(2026, 11, 4, 9, 30).toISOString(),
      );
      expect(request.body).toEqual({
        id: expect.stringMatching(UUID),
        title: "Call the dentist",
        order: new Date(2026, 11, 4, 9, 30).getTime(),
        date: "2026-12-05",
        dueTime: "09:15",
        projectId: PROJECT_ID,
        important: true,
        steps: [
          {
            id: expect.stringMatching(UUID),
            text: "Find the number",
            done: false,
          },
          { id: expect.stringMatching(UUID), text: "Call", done: false },
        ],
      });
      expect(data.created).toMatchObject({
        title: "Call the dentist",
        date: "2026-12-05",
      });
    });

    it("sends only the title and ordering when nothing else is given", async () => {
      const fetch = createFetch({
        "POST /tasks": ({ body }) => jsonResponse(201, task(body)),
      });
      const { call } = await connect(fetch);

      await call("create_task", { title: "  Buy milk " });

      expect(Object.keys(sentRequests(fetch)[0].body).sort()).toEqual([
        "id",
        "order",
        "title",
      ]);
      expect(sentRequests(fetch)[0].body.title).toBe("Buy milk");
    });

    it("places the task in a project board column", async () => {
      const fetch = createFetch({
        "POST /tasks": ({ body }) => jsonResponse(201, task(body)),
      });
      const { call } = await connect(fetch);

      const { data } = await call("create_task", {
        title: "Draft the plan",
        projectId: PROJECT_ID,
        boardStatus: "doing",
      });

      expect(sentRequests(fetch)[0].body).toMatchObject({
        projectId: PROJECT_ID,
        boardStatus: "doing",
      });
      expect(data.created.boardStatus).toBe("doing");
    });

    it("accepts only the board columns the API knows", async () => {
      const fetch = createFetch({});
      const { call } = await connect(fetch);

      const result = await call("create_task", {
        title: "Ship it",
        boardStatus: "done",
      });

      expect(result.isError).toBe(true);
      expect(fetch).not.toHaveBeenCalled();
    });

    it("creates a repeating task and its copies in one request", async () => {
      const fetch = createFetch({
        "POST /tasks/bulk": ({ body }) =>
          jsonResponse(200, {
            results: body.operations.map((operation) => ({
              type: "create",
              status: 201,
              task: task(operation.task),
            })),
          }),
      });
      const { call } = await connect(fetch);

      const { data } = await call("create_task", {
        title: "Lecture",
        date: "2026-12-07",
        dueTime: "10:00",
        repeat: "weekly",
        steps: ["Read the slides"],
      });

      const [request] = sentRequests(fetch);
      const [first, ...copies] = request.body.operations;
      const groupId = first.task.repeatGroupId;

      expect(request.path).toBe("/tasks/bulk");
      expect(first.task).toMatchObject({
        title: "Lecture",
        date: "2026-12-07",
        repeat: "weekly",
        repeatGroupId: expect.stringMatching(UUID),
      });
      // Today is 2026-12-04, so copies run to 2027-04-03.
      expect(copies).toHaveLength(16);
      expect(copies[0].task).toMatchObject({
        id: createOccurrenceId(groupId, "2026-12-14"),
        date: "2026-12-14",
        dueTime: "10:00",
        repeat: "weekly",
        repeatGroupId: groupId,
        completed: false,
        order: Date.UTC(2026, 11, 14),
        steps: [{ text: "Read the slides", done: false }],
      });
      expect(copies.at(-1).task.date).toBe("2027-03-29");
      expect(data).toMatchObject({
        created: { title: "Lecture", repeat: "weekly" },
        repeatCopiesCreated: 16,
      });
    });

    it("refuses a repeating task without a date", async () => {
      const fetch = createFetch({});
      const { call } = await connect(fetch);

      const result = await call("create_task", {
        title: "Lecture",
        repeat: "daily",
      });

      expect(result.isError).toBe(true);
      expect(fetch).not.toHaveBeenCalled();
    });

    it("reports a missing write scope clearly", async () => {
      const { call } = await connect(
        createFetch({
          "POST /tasks": () =>
            jsonResponse(403, {
              error: {
                code: "INSUFFICIENT_SCOPE",
                message:
                  "This personal access token does not have the tasks:write scope",
              },
            }),
        }),
      );

      const result = await call("create_task", { title: "Nope" });

      expect(result.isError).toBe(true);
      expect(result.text).toContain("tasks:write");
      expect(result.text).toContain("Settings > Access tokens");
    });
  });

  describe("update_task", () => {
    it("patches only the given fields and turns null into a cleared value", async () => {
      const id = TASKS[0].id;
      const fetch = createFetch({
        [`PATCH /tasks/${id}`]: ({ body }) =>
          jsonResponse(200, task({ ...TASKS[0], ...body })),
      });
      const { call } = await connect(fetch);

      const { data } = await call("update_task", {
        id,
        title: "Today, renamed",
        date: null,
        dueTime: null,
        projectId: null,
      });

      expect(sentRequests(fetch)[0]).toMatchObject({
        method: "PATCH",
        path: `/tasks/${id}`,
        body: {
          title: "Today, renamed",
          date: "",
          dueTime: "",
          projectId: null,
        },
      });
      expect(data.updated).toMatchObject({
        title: "Today, renamed",
        date: null,
      });
    });

    it("moves a task to a board column and opens it again, like the app", async () => {
      const id = TASKS[0].id;
      const fetch = createFetch({
        [`PATCH /tasks/${id}`]: ({ body }) =>
          jsonResponse(
            200,
            task({
              ...TASKS[0],
              completed: true,
              completedAt: "2026-12-04",
              ...body,
            }),
          ),
      });
      const { call } = await connect(fetch);

      const { data } = await call("update_task", { id, boardStatus: "todo" });

      expect(sentRequests(fetch)[0].body).toEqual({
        boardStatus: "todo",
        completed: false,
        completedAt: null,
      });
      expect(data.updated).toMatchObject({
        boardStatus: "todo",
        completed: false,
      });
    });

    it("clears the board column with null and leaves completion alone", async () => {
      const id = TASKS[0].id;
      const fetch = createFetch({
        [`PATCH /tasks/${id}`]: ({ body }) =>
          jsonResponse(200, task({ ...TASKS[0], ...body })),
      });
      const { call } = await connect(fetch);

      await call("update_task", { id, boardStatus: null });

      expect(sentRequests(fetch)[0].body).toEqual({ boardStatus: null });
    });

    it("starts a series from a task that does not repeat yet", async () => {
      const base = task({
        id: "00000000-0000-4000-8000-000000000301",
        title: "Gym",
        date: "2026-12-04",
      });
      const fetch = createFetch({
        "GET /tasks": [base],
        "POST /tasks/bulk": ({ body }) =>
          jsonResponse(200, {
            results: body.operations.map((operation) =>
              operation.type === "update"
                ? {
                    type: "update",
                    status: 200,
                    task: task({ ...base, ...operation.patch }),
                  }
                : { type: "create", status: 201, task: task(operation.task) },
            ),
          }),
      });
      const { call } = await connect(fetch);

      const { data } = await call("update_task", {
        id: base.id,
        repeat: "daily",
      });

      const bulk = sentRequests(fetch).find((r) => r.path === "/tasks/bulk");
      const [first, ...copies] = bulk.body.operations;

      expect(first).toEqual({
        type: "update",
        id: base.id,
        patch: { repeat: "daily", repeatGroupId: expect.stringMatching(UUID) },
      });
      expect(copies).toHaveLength(120);
      expect(copies[0].task).toMatchObject({
        title: "Gym",
        date: "2026-12-05",
      });
      expect(data.repeatCopiesCreated).toBe(120);
    });

    it("stops repeating on the last task of a series", async () => {
      const group = "5f0c1a2e-8a4b-4c1d-9e2f-3a4b5c6d7e8f";
      const earlier = task({
        id: "00000000-0000-4000-8000-000000000311",
        date: "2026-12-01",
        repeat: "weekly",
        repeatGroupId: group,
      });
      const last = task({
        ...earlier,
        id: "00000000-0000-4000-8000-000000000312",
        date: "2026-12-08",
      });
      const fetch = createFetch({
        "GET /tasks": [earlier, last],
        [`POST /tasks/series/${group}/stop`]: ({ body }) =>
          jsonResponse(200, {
            repeatGroupId: group,
            endDate: body.endDate,
            removedCount: 0,
            keptCount: 2,
            removedIds: [],
          }),
        [`PATCH /tasks/${last.id}`]: ({ body }) =>
          jsonResponse(200, task({ ...last, ...body })),
      });
      const { call } = await connect(fetch);

      await call("update_task", { id: last.id, repeat: "none" });

      const writes = sentRequests(fetch).filter((r) => r.method !== "GET");

      // The earlier copy stops repeating too, so the app does not top the
      // series up again from it.
      expect(writes.map((r) => `${r.method} ${r.path}`)).toEqual([
        `POST /tasks/series/${group}/stop`,
        `PATCH /tasks/${last.id}`,
      ]);
      expect(writes[0].body).toEqual({ endDate: "2026-12-08" });
      expect(writes[1].body).toEqual({
        repeat: "none",
        repeatGroupId: null,
      });
    });

    it("stops the old series before starting a new one from its last task", async () => {
      const group = "5f0c1a2e-8a4b-4c1d-9e2f-3a4b5c6d7e8f";
      const last = task({
        id: "00000000-0000-4000-8000-000000000313",
        date: "2026-12-04",
        repeat: "daily",
        repeatGroupId: group,
      });
      const fetch = createFetch({
        "GET /tasks": [last],
        [`POST /tasks/series/${group}/stop`]: () =>
          jsonResponse(200, {
            repeatGroupId: group,
            endDate: "2026-12-04",
            removedCount: 0,
            keptCount: 1,
            removedIds: [],
          }),
        "POST /tasks/bulk": ({ body }) =>
          jsonResponse(200, {
            results: body.operations.map((operation) =>
              operation.type === "update"
                ? {
                    type: "update",
                    status: 200,
                    task: task({ ...last, ...operation.patch }),
                  }
                : { type: "create", status: 201, task: task(operation.task) },
            ),
          }),
      });
      const { call } = await connect(fetch);

      const { data } = await call("update_task", {
        id: last.id,
        repeat: "weekly",
      });

      const writes = sentRequests(fetch).filter((r) => r.method !== "GET");

      expect(writes.map((r) => r.path)).toEqual([
        `/tasks/series/${group}/stop`,
        "/tasks/bulk",
      ]);
      expect(writes[1].body.operations[0].patch.repeatGroupId).not.toBe(group);
      expect(data.repeatCopiesCreated).toBe(17);
    });

    it("refuses to change the repeat in the middle of a series", async () => {
      const group = "5f0c1a2e-8a4b-4c1d-9e2f-3a4b5c6d7e8f";
      const first = task({
        id: "00000000-0000-4000-8000-000000000321",
        date: "2026-12-01",
        repeat: "weekly",
        repeatGroupId: group,
      });
      const later = task({
        ...first,
        id: "00000000-0000-4000-8000-000000000322",
        date: "2026-12-08",
      });
      const fetch = createFetch({ "GET /tasks": [first, later] });
      const { call } = await connect(fetch);

      const result = await call("update_task", {
        id: first.id,
        repeat: "none",
      });

      expect(result.isError).toBe(true);
      expect(result.text).toContain("stop_series");
      expect(sentRequests(fetch).map((r) => r.method)).toEqual(["GET"]);
    });

    it("refuses an update without fields", async () => {
      const fetch = createFetch({});
      const { call } = await connect(fetch);

      const result = await call("update_task", { id: TASKS[0].id });

      expect(result.isError).toBe(true);
      expect(fetch).not.toHaveBeenCalled();
    });

    it("passes on a not found answer", async () => {
      const id = "00000000-0000-4000-8000-000000000099";
      const { call } = await connect(
        createFetch({
          [`PATCH /tasks/${id}`]: () =>
            jsonResponse(404, {
              error: { code: "NOT_FOUND", message: "Task not found" },
            }),
        }),
      );

      const result = await call("update_task", { id, title: "x" });

      expect(result.isError).toBe(true);
      expect(result.text).toBe("Task not found");
    });
  });

  describe("step tools", () => {
    const STEP_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const STEP_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const withSteps = task({
      id: "00000000-0000-4000-8000-000000000401",
      steps: [
        { id: STEP_A, text: "Outline", done: false },
        { id: STEP_B, text: "Draft", done: false },
      ],
    });

    function stepFetch() {
      return createFetch({
        "GET /tasks": [withSteps],
        [`PATCH /tasks/${withSteps.id}`]: ({ body }) =>
          jsonResponse(200, task({ ...withSteps, ...body })),
      });
    }

    function sentSteps(fetch) {
      return sentRequests(fetch).at(-1).body.steps;
    }

    it("adds a step at the end or at a position, keeping the other ids", async () => {
      const fetch = stepFetch();
      const { call } = await connect(fetch);

      await call("add_task_step", { id: withSteps.id, text: " Publish " });
      const atEnd = sentSteps(fetch);
      await call("add_task_step", {
        id: withSteps.id,
        text: "Research",
        position: 1,
      });
      const atStart = sentSteps(fetch);

      expect(atEnd.map((s) => s.text)).toEqual(["Outline", "Draft", "Publish"]);
      expect(atEnd[2]).toEqual({
        id: expect.stringMatching(UUID),
        text: "Publish",
        done: false,
      });
      expect(atStart.map((s) => s.id).slice(1)).toEqual([STEP_A, STEP_B]);
      expect(atStart[0].text).toBe("Research");
    });

    it("ticks and renames a step without changing its id", async () => {
      const fetch = stepFetch();
      const { call } = await connect(fetch);

      const { data } = await call("update_task_step", {
        id: withSteps.id,
        stepId: STEP_B,
        done: true,
        text: "First draft",
      });

      expect(sentSteps(fetch)).toEqual([
        { id: STEP_A, text: "Outline", done: false },
        { id: STEP_B, text: "First draft", done: true },
      ]);
      expect(data.updated.steps[1].done).toBe(true);
    });

    it("removes one step", async () => {
      const fetch = stepFetch();
      const { call } = await connect(fetch);

      await call("remove_task_step", { id: withSteps.id, stepId: STEP_A });

      expect(sentSteps(fetch)).toEqual([
        { id: STEP_B, text: "Draft", done: false },
      ]);
    });

    it("says so when the step does not exist and changes nothing", async () => {
      const fetch = stepFetch();
      const { call } = await connect(fetch);

      const result = await call("update_task_step", {
        id: withSteps.id,
        stepId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        done: true,
      });
      const empty = await call("update_task_step", {
        id: withSteps.id,
        stepId: STEP_A,
      });

      expect(result.isError).toBe(true);
      expect(result.text).toContain("no step");
      expect(empty.isError).toBe(true);
      expect(sentRequests(fetch).map((r) => r.method)).toEqual(["GET"]);
    });

    it("refuses a 101st step", async () => {
      const full = task({
        ...withSteps,
        steps: Array.from({ length: 100 }, (_, index) => ({
          id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
          text: `Step ${index}`,
          done: false,
        })),
      });
      const fetch = createFetch({ "GET /tasks": [full] });
      const { call } = await connect(fetch);

      const result = await call("add_task_step", {
        id: full.id,
        text: "One more",
      });

      expect(result.isError).toBe(true);
      expect(result.text).toContain("100");
    });
  });

  describe("stop_series", () => {
    const group = "5f0c1a2e-8a4b-4c1d-9e2f-3a4b5c6d7e8f";
    const copy = task({
      id: "00000000-0000-4000-8000-000000000401",
      title: "Stretch",
      date: "2026-12-04",
      repeat: "daily",
      repeatGroupId: group,
    });
    const stopRoute = ({ body }) =>
      jsonResponse(200, {
        repeatGroupId: group,
        endDate: body.endDate,
        removedCount: 119,
        keptCount: 6,
        removedIds: [],
      });

    it("ends the series today by default and reports what was removed and kept", async () => {
      const fetch = createFetch({
        "GET /tasks": [copy],
        [`POST /tasks/series/${group}/stop`]: stopRoute,
      });
      const { call } = await connect(fetch);

      const { data } = await call("stop_series", { id: copy.id });

      const stop = sentRequests(fetch).at(-1);

      expect(stop).toMatchObject({
        method: "POST",
        path: `/tasks/series/${group}/stop`,
        body: { endDate: "2026-12-04" },
      });
      expect(stop.headers["X-Client-Time"]).toBe(NOW_ISO);
      expect(data).toEqual({
        stopped: { title: "Stretch", endDate: "2026-12-04" },
        removedCopies: 119,
        keptCopies: 6,
      });
    });

    it("ends the series on a later day", async () => {
      const fetch = createFetch({
        "GET /tasks": [copy],
        [`POST /tasks/series/${group}/stop`]: stopRoute,
      });
      const { call } = await connect(fetch);

      await call("stop_series", { id: copy.id, endDate: "2026-12-31" });

      expect(sentRequests(fetch).at(-1).body).toEqual({
        endDate: "2026-12-31",
      });
    });

    it("refuses an end date in the past before calling the API", async () => {
      const fetch = createFetch({});
      const { call } = await connect(fetch);

      const result = await call("stop_series", {
        id: copy.id,
        endDate: "2026-12-03",
      });

      expect(result.isError).toBe(true);
      expect(result.text).toContain("past copies are always kept");
      expect(fetch).not.toHaveBeenCalled();
    });

    it("refuses a task that is not part of a series", async () => {
      const fetch = createFetch({ "GET /tasks": TASKS });
      const { call } = await connect(fetch);

      const result = await call("stop_series", { id: TASKS[0].id });

      expect(result.isError).toBe(true);
      expect(result.text).toContain("not part of a repeating series");
      expect(sentRequests(fetch).map((r) => r.method)).toEqual(["GET"]);
    });

    it("says so when the task does not exist", async () => {
      const fetch = createFetch({ "GET /tasks": [] });
      const { call } = await connect(fetch);

      const result = await call("stop_series", { id: copy.id });

      expect(result.isError).toBe(true);
      expect(result.text).toContain(`No task with id ${copy.id}`);
    });
  });

  describe("complete_task", () => {
    function completeRoutes(fetchLog) {
      return {
        "GET /tasks": TASKS,
        ...Object.fromEntries(
          TASKS.map((item) => [
            `PATCH /tasks/${item.id}`,
            ({ body }) => {
              fetchLog.push(body);
              return jsonResponse(200, task({ ...item, ...body }));
            },
          ]),
        ),
      };
    }

    it("uses the task's date as the completion date, like the app", async () => {
      const patches = [];
      const { call } = await connect(createFetch(completeRoutes(patches)));

      await call("complete_task", { id: TASKS[2].id });

      expect(patches).toEqual([{ completed: true, completedAt: "2026-12-01" }]);
    });

    it("uses today for undated tasks and can open a task again", async () => {
      const patches = [];
      const { call } = await connect(createFetch(completeRoutes(patches)));

      await call("complete_task", { id: TASKS[1].id });
      await call("complete_task", { id: TASKS[3].id, completed: false });

      expect(patches).toEqual([
        { completed: true, completedAt: "2026-12-04" },
        { completed: false, completedAt: null },
      ]);
    });

    it("says so when the task does not exist", async () => {
      const fetch = createFetch({ "GET /tasks": TASKS });
      const { call } = await connect(fetch);

      const result = await call("complete_task", {
        id: "00000000-0000-4000-8000-000000000099",
      });

      expect(result.isError).toBe(true);
      expect(result.text).toContain("No task with id");
      expect(sentRequests(fetch).map((r) => r.method)).toEqual(["GET"]);
    });
  });

  it("list_projects returns ids, names and colors", async () => {
    const { call } = await connect(
      createFetch(
        readRoutes({
          "GET /projects": [...PROJECTS, { id: ROUTINE_ID, name: "Plain" }],
        }),
      ),
    );

    expect((await call("list_projects")).data).toEqual({
      projects: [
        { id: PROJECT_ID, name: "Portfolio", color: "work" },
        { id: ROUTINE_ID, name: "Plain" },
      ],
    });
  });

  describe("create_project", () => {
    it("posts a project with a client id, the name and the color", async () => {
      const fetch = createFetch({
        "POST /projects": ({ body }) => jsonResponse(201, body),
      });
      const { call } = await connect(fetch);

      const { data } = await call("create_project", {
        name: "  Garden ",
        color: "indigo",
      });

      const [request] = sentRequests(fetch);

      expect(request.body).toEqual({
        id: expect.stringMatching(UUID),
        name: "Garden",
        color: "indigo",
      });
      expect(request.headers["X-Client-Time"]).toBe(NOW_ISO);
      expect(data.created).toEqual(request.body);
    });

    it("leaves the color out when none is given and refuses unknown colors", async () => {
      const fetch = createFetch({
        "POST /projects": ({ body }) => jsonResponse(201, body),
      });
      const { call } = await connect(fetch);

      await call("create_project", { name: "Garden" });
      const wrong = await call("create_project", {
        name: "Garden",
        color: "blue",
      });

      expect(sentRequests(fetch)[0].body).not.toHaveProperty("color");
      expect(wrong.isError).toBe(true);
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it("reports a missing projects:write scope clearly", async () => {
      const { call } = await connect(
        createFetch({
          "POST /projects": () =>
            jsonResponse(403, {
              error: {
                code: "INSUFFICIENT_SCOPE",
                message:
                  "This personal access token does not have the projects:write scope",
              },
            }),
        }),
      );

      const result = await call("create_project", { name: "Nope" });

      expect(result.isError).toBe(true);
      expect(result.text).toContain("projects:write");
      expect(result.text).toContain("Settings > Access tokens");
    });
  });

  describe("update_project", () => {
    it("patches only the given fields", async () => {
      const fetch = createFetch({
        [`PATCH /projects/${PROJECT_ID}`]: ({ body }) =>
          jsonResponse(200, { ...PROJECTS[0], ...body }),
      });
      const { call } = await connect(fetch);

      const { data } = await call("update_project", {
        id: PROJECT_ID,
        name: "Site",
      });

      expect(sentRequests(fetch)[0]).toMatchObject({
        method: "PATCH",
        path: `/projects/${PROJECT_ID}`,
        body: { name: "Site" },
      });
      expect(data.updated).toEqual({
        id: PROJECT_ID,
        name: "Site",
        color: "work",
      });
    });

    it("refuses an update without fields", async () => {
      const fetch = createFetch({});
      const { call } = await connect(fetch);

      const result = await call("update_project", { id: PROJECT_ID });

      expect(result.isError).toBe(true);
      expect(fetch).not.toHaveBeenCalled();
    });
  });

  describe("check_routine", () => {
    const checkPath = (day) => `/routines/${ROUTINE_ID}/checks/${day}`;
    const answer = ({ url, body }) =>
      jsonResponse(200, {
        routineId: ROUTINE_ID,
        date: new URL(url).pathname.split("/").pop(),
        checked: body.checked,
      });

    it("checks a routine for today by default", async () => {
      const fetch = createFetch({ [`PUT ${checkPath("2026-12-04")}`]: answer });
      const { call } = await connect(fetch);

      const { data } = await call("check_routine", { id: ROUTINE_ID });

      const [request] = sentRequests(fetch);

      expect(request).toMatchObject({
        method: "PUT",
        path: checkPath("2026-12-04"),
        body: { checked: true },
      });
      expect(request.headers["X-Client-Time"]).toBe(NOW_ISO);
      expect(data.updated).toEqual({
        routineId: ROUTINE_ID,
        date: "2026-12-04",
        checked: true,
      });
    });

    it("removes the check mark on another day", async () => {
      const fetch = createFetch({ [`PUT ${checkPath("2026-12-03")}`]: answer });
      const { call } = await connect(fetch);

      const { data } = await call("check_routine", {
        id: ROUTINE_ID,
        date: "2026-12-03",
        checked: false,
      });

      expect(sentRequests(fetch)[0].body).toEqual({ checked: false });
      expect(data.updated.checked).toBe(false);
    });

    it("says so when the routine does not exist", async () => {
      const { call } = await connect(
        createFetch({
          [`PUT ${checkPath("2026-12-04")}`]: () =>
            jsonResponse(404, {
              error: { code: "NOT_FOUND", message: "Routine not found" },
            }),
        }),
      );

      const result = await call("check_routine", { id: ROUTINE_ID });

      expect(result.isError).toBe(true);
      expect(result.text).toBe("Routine not found");
    });
  });

  describe("routine management", () => {
    const SECOND_ROUTINE_ID = "7ac7256e-fcd5-48f3-afe4-4d0e821f16be";

    it("create_routine posts a routine with a client id", async () => {
      const fetch = createFetch({
        "POST /routines": ({ body }) => jsonResponse(201, body),
      });
      const { call } = await connect(fetch);

      const { data } = await call("create_routine", { title: "  Stretch " });

      const [request] = sentRequests(fetch);

      expect(request.body).toEqual({
        id: expect.stringMatching(UUID),
        title: "Stretch",
      });
      expect(request.headers["X-Client-Time"]).toBe(NOW_ISO);
      expect(data.created).toEqual(request.body);
    });

    it("update_routine renames a routine", async () => {
      const fetch = createFetch({
        [`PATCH /routines/${ROUTINE_ID}`]: ({ body }) =>
          jsonResponse(200, { id: ROUTINE_ID, ...body }),
      });
      const { call } = await connect(fetch);

      const { data } = await call("update_routine", {
        id: ROUTINE_ID,
        title: "Read 30 pages",
      });

      expect(sentRequests(fetch)[0].body).toEqual({ title: "Read 30 pages" });
      expect(data.updated).toEqual({ id: ROUTINE_ID, title: "Read 30 pages" });
    });

    it("refuses an empty or too long routine title", async () => {
      const fetch = createFetch({});
      const { call } = await connect(fetch);

      expect((await call("create_routine", { title: "  " })).isError).toBe(
        true,
      );
      expect(
        (
          await call("update_routine", {
            id: ROUTINE_ID,
            title: "x".repeat(101),
          })
        ).isError,
      ).toBe(true);
      expect(fetch).not.toHaveBeenCalled();
    });

    it("reorder_routines saves the order and returns it", async () => {
      const fetch = createFetch({
        "POST /routines/reorder": () => jsonResponse(204),
        "GET /routines": [
          { id: SECOND_ROUTINE_ID, title: "Walk" },
          { id: ROUTINE_ID, title: "Read 20 pages" },
        ],
      });
      const { call } = await connect(fetch);

      const { data } = await call("reorder_routines", {
        orderedIds: [SECOND_ROUTINE_ID, ROUTINE_ID],
      });

      expect(sentRequests(fetch)[0]).toMatchObject({
        method: "POST",
        path: "/routines/reorder",
        body: { orderedIds: [SECOND_ROUTINE_ID, ROUTINE_ID] },
      });
      expect(data.routines.map((routine) => routine.id)).toEqual([
        SECOND_ROUTINE_ID,
        ROUTINE_ID,
      ]);
    });

    it("reorder_routines still reports success without routines:read", async () => {
      const fetch = createFetch({
        "POST /routines/reorder": () => jsonResponse(204),
        "GET /routines": () =>
          jsonResponse(403, {
            error: {
              code: "INSUFFICIENT_SCOPE",
              message: "This token needs the routines:read scope",
            },
          }),
      });
      const { call } = await connect(fetch);

      const { data } = await call("reorder_routines", {
        orderedIds: [ROUTINE_ID],
      });

      expect(data).toEqual({ reordered: [ROUTINE_ID] });
    });

    it("reorder_routines refuses a repeated id before calling the API", async () => {
      const fetch = createFetch({});
      const { call } = await connect(fetch);

      const result = await call("reorder_routines", {
        orderedIds: [ROUTINE_ID, ROUTINE_ID],
      });

      expect(result.isError).toBe(true);
      expect(fetch).not.toHaveBeenCalled();
    });

    it("passes on a missing routine", async () => {
      const { call } = await connect(
        createFetch({
          "POST /routines/reorder": () =>
            jsonResponse(404, {
              error: {
                code: "NOT_FOUND",
                message: "One or more routines were not found",
              },
            }),
        }),
      );

      const result = await call("reorder_routines", {
        orderedIds: [ROUTINE_ID],
      });

      expect(result.isError).toBe(true);
      expect(result.text).toBe("One or more routines were not found");
    });
  });

  it("list_routines shows the check marks for the chosen day", async () => {
    const fetch = createFetch(
      readRoutes({
        "GET /routines/checks": [
          { routineId: ROUTINE_ID, date: "2026-12-03", checked: true },
        ],
      }),
    );
    const { call } = await connect(fetch);

    const today = await call("list_routines");
    const yesterday = await call("list_routines", { date: "2026-12-03" });

    expect(today.data.routines[0].checked).toBe(false);
    expect(yesterday.data.routines[0].checked).toBe(true);
  });
});
