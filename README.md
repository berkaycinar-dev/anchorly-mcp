**🌐 Language / Dil:** English | [Türkçe](README.tr.md)

# Anchorly MCP server

[![CI](https://github.com/berkaycinar-dev/anchorly-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/berkaycinar-dev/anchorly-mcp/actions/workflows/ci.yml)
![Node.js](https://img.shields.io/badge/Node.js-22-5FA04E?logo=nodedotjs&logoColor=white)
![MCP](https://img.shields.io/badge/MCP-stdio-000000)
![Vitest](https://img.shields.io/badge/Tested%20with-Vitest-6E9F18?logo=vitest&logoColor=white)

A [Model Context Protocol](https://modelcontextprotocol.io) server for [Anchorly](https://github.com/berkaycinar-dev/Anchorly), a task and habit dashboard. It lets Claude Code, or any other MCP client, read, add and edit tasks and their steps, complete them, and read projects, daily routines and the calendar of an Anchorly account. It talks to the [Anchorly API](https://github.com/berkaycinar-dev/anchorly-api) with a personal access token and runs locally over stdio.

---

## Tools

| Tool               | What it does                                                                                                                                           | API call                                              | Scope                         |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------- | ----------------------------- |
| `list_tasks`       | Tasks filtered by date range, status (`open`, `completed`, `all`), project and title text (`query`); `collapseSeries` shows each repeating series once | `GET /tasks`                                          | `tasks:read`                  |
| `get_today`        | The Today page: tasks for the day, open tasks from earlier days, routines with today's checks                                                          | `GET /tasks`, `GET /routines`, `/routines/checks`     | `tasks:read`, `routines:read` |
| `get_calendar`     | Dated tasks grouped by day for up to 62 days (Anchorly's calendar is built from task dates)                                                            | `GET /tasks`                                          | `tasks:read`                  |
| `create_task`      | Add a task with title, date, time, category, project, board column, description, importance, steps and repeat                                          | `POST /tasks`, `POST /tasks/bulk`                     | `tasks:write`                 |
| `update_task`      | Change some fields of a task, including its board column (`boardStatus`) and `repeat`; `null` clears the date, time, project or column                 | `GET /tasks`, `PATCH /tasks/{id}`, `POST /tasks/bulk` | `tasks:read`, `tasks:write`   |
| `complete_task`    | Mark a task as done, or open it again                                                                                                                  | `GET /tasks`, `PATCH /tasks/{id}`                     | `tasks:read`, `tasks:write`   |
| `add_task_step`    | Add a checklist step to a task, at the end or at a position                                                                                            | `GET /tasks`, `PATCH /tasks/{id}`                     | `tasks:read`, `tasks:write`   |
| `update_task_step` | Tick, untick or rename a step; its id stays the same                                                                                                   | `GET /tasks`, `PATCH /tasks/{id}`                     | `tasks:read`, `tasks:write`   |
| `remove_task_step` | Remove one step from a task                                                                                                                            | `GET /tasks`, `PATCH /tasks/{id}`                     | `tasks:read`, `tasks:write`   |
| `list_projects`    | Projects with their ids and colors                                                                                                                     | `GET /projects`                                       | `projects:read`               |
| `create_project`   | Add a project with a name and an optional color                                                                                                        | `POST /projects`                                      | `projects:write`              |
| `update_project`   | Rename a project or change its color                                                                                                                   | `PATCH /projects/{id}`                                | `projects:write`              |
| `list_routines`    | Daily routines and whether each is checked on a day                                                                                                    | `GET /routines`, `GET /routines/checks`               | `routines:read`               |
| `check_routine`    | Check off a daily routine for a day (today by default), or remove the check mark                                                                       | `PUT /routines/{id}/checks/{date}`                    | `routines:write`              |

Project names are added to task results when the token has `projects:read`; without it, task tools still work. Every input is validated with Zod before a request is sent.

**No tool deletes tasks, projects or routines.** Deleting stays in the app, so a model cannot remove data by mistake; the one exception is `remove_task_step`, which removes a single checklist step. Routines can be checked off but not created, renamed or deleted here.

Tokens created before `projects:write` and `routines:write` existed do not have them; `create_project`, `update_project` and `check_routine` then answer with a missing-scope message. Create the token again (Connect to Claude asks for both) and update `ANCHORLY_TOKEN`.

---

## Requirements

- Node.js 22 or newer
- An Anchorly account

---

## Quick setup: Connect to Claude

1. Sign in to Anchorly and open **Settings > Access tokens**.
2. Select **Connect to Claude**. Anchorly creates a token named `Claude` with the scopes these tools use and shows a ready command with the token in it:

   ```bash
   claude mcp add anchorly -s user -e ANCHORLY_TOKEN=anc_your_token -- npx -y github:berkaycinar-dev/anchorly-mcp
   ```

3. Paste the command into a terminal. The **Claude Desktop** tab shows the same setup as an `mcpServers` block for `claude_desktop_config.json`.

The command is shown only once, and it contains the token: keep it private. If a `Claude` token already exists, the button offers to create it again and revokes the old one.

## Manual setup

### 1. Create a token

1. In **Settings > Access tokens**, enter a name (for example `Claude Code`), keep the scopes you need and choose a lifetime.
2. Select **Create token** and copy the token. It starts with `anc_` and is shown only once; Anchorly keeps only its hash.

A token can be revoked on the same page at any time. It cannot change the account, password, sessions or settings, and it cannot create other tokens.

### 2. Add the server to Claude Code

Straight from GitHub with `npx` (the package is not published to npm; there is no build step):

```bash
claude mcp add anchorly -s user \
  -e ANCHORLY_TOKEN=anc_your_token \
  -- npx -y github:berkaycinar-dev/anchorly-mcp
```

Or from a clone:

```bash
git clone https://github.com/berkaycinar-dev/anchorly-mcp.git
cd anchorly-mcp
npm install --omit=dev
claude mcp add anchorly -s user \
  -e ANCHORLY_TOKEN=anc_your_token \
  -- node /path/to/anchorly-mcp/src/index.js
```

On Windows, start `npx` through `cmd`: `-- cmd /c npx -y github:berkaycinar-dev/anchorly-mcp`.

`-s user` makes the server available in every project; leave it out to add it only to the current one. Check the connection with `claude mcp list`, or `/mcp` inside Claude Code. Then ask, for example: "What is on my Anchorly list today?" or "Add a task to call the dentist tomorrow at 9:15".

### Claude Desktop

Add this to `claude_desktop_config.json` (Settings > Developer > Edit Config) and restart the app:

```json
{
  "mcpServers": {
    "anchorly": {
      "command": "npx",
      "args": ["-y", "github:berkaycinar-dev/anchorly-mcp"],
      "env": { "ANCHORLY_TOKEN": "anc_your_token" }
    }
  }
}
```

The token is stored in the client's MCP configuration. Treat that file like a password, and revoke the token in Anchorly if it leaks.

---

## Configuration

| Variable              | Required | Description                                                                                                            |
| --------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------- |
| `ANCHORLY_TOKEN`      | Yes      | Personal access token that starts with `anc_`                                                                          |
| `ANCHORLY_API_URL`    | No       | Only for a self-hosted Anchorly API, for example `https://your-anchorly-api.example.com`. Default: Anchorly's live API |
| `ANCHORLY_TIMEOUT_MS` | No       | Time to wait for one API answer, 1000 to 300000. Default `90000` (90 seconds)                                          |

See `.env.example`. The server reads only the environment; it does not load a `.env` file.

---

## Behaviour

- **Slow first request:** an API on a free hosting plan can sleep and take up to a minute to answer the first request. The server waits up to 90 seconds and tries once more after a timeout, a network error or a `502`, `503` or `504`. Repeating a request is safe: new tasks carry an id generated here, so a repeated create returns the same task, and updates set absolute values.
- **Today:** the local date of the machine running the server, unless a tool gets a `date`.
- **Same rules as the app:** new tasks are ordered by creation time, `get_today` shows what the Today page shows, and completing a task records the task's date (or today for undated tasks) as its completion date. Write requests send `X-Client-Time`, so the API's last-write-wins rule compares them with edits from the app.
- **Clear errors:** an invalid or revoked token, a missing scope, a missing task, a rate limit or an unreachable API each produce a short message that says what to do. The token never appears in messages; stdout carries only the MCP protocol and status lines go to stderr.
- **Project board:** `boardStatus` is `todo` or `doing`. The board's done column holds completed tasks, so use `complete_task` for it. Like moving a card in the app, setting `todo` or `doing` opens a completed task again; `null` lets the app pick the column from the task's steps.
- **Repeating tasks:** the app stores a repeating task as one task per day. With `repeat` set to `daily` or `weekly` (a date is needed), `create_task` and `update_task` create the copies up to 120 days ahead in one request, with the same ids the app would give them, and the app keeps topping them up. `repeat: "none"` stops a series. A task with later copies in its series is not changed, because that would mean deleting those copies: change the repeat in the app.
- **Search:** `query` matches the title without regard to case, and `I`, `ı`, `İ` and `i` all match each other, so Turkish and English typing both work. With `collapseSeries`, each repeating series appears once, as its next task from today (or its latest, if the series is in the past), with `seriesCount`.
- **Steps:** step tools read the task and send its whole checklist back; other steps keep their ids.

---

## Development

```bash
npm install
npm test          # Vitest; every tool is checked against a mocked fetch
npm run lint
npm run format:check
```

Tests connect a real MCP client to the server in memory and check the HTTP requests each tool sends.

```text
src/
├── index.js      entry point: reads the environment, starts the stdio transport
├── server.js     creates the MCP server
├── tools.js      tool definitions and input schemas
├── apiClient.js  HTTP client: token, timeout, one retry, readable errors
├── tasks.js      filtering, sorting and the Today rule
└── config.js     environment variables
test/             tests and helpers
```

---

## License

[MIT](LICENSE)
