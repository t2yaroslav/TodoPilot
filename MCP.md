# Customer MCP access

In TodoPilot, open **Настройки → Подключение AI-агента (MCP)**. Name your agent,
create access, and save the token immediately: it is displayed once. It expires
in 90 days. Each token grants task read/create/update/completion access to the
account that created it. Use a separate token per client. Revoke access from the
same settings panel; subsequent requests fail, including requests from an already
connected client. An operation already authorized may finish during revocation.

Endpoint: `https://todo.teron.netcraze.pro/api/mcp`. Use HTTPS, Streamable HTTP,
and an `Authorization: Bearer <YOUR_MCP_TOKEN>` header on **every request**.
Do not use your login JWT. Integration tokens cannot call other application APIs.
Only a SHA-256 digest is stored. Tokens must never be placed in URLs or logs.

Generic client configuration (adapt field names to your MCP client's documentation):

```json
{
  "mcpServers": {
    "todopilot": {
      "type": "http",
      "url": "https://todo.teron.netcraze.pro/api/mcp",
      "headers": {"Authorization": "Bearer <YOUR_MCP_TOKEN>"}
    }
  }
}
```

The client must support remote HTTP servers with a manually configured Bearer
header. OAuth-only clients and legacy HTTP+SSE clients are not supported.
This server implements stateless JSON responses under MCP versions 2025-03-26,
2025-06-18 and 2025-11-25. Initialize first, negotiate the version, send
`notifications/initialized`, then use `tools/list` and `tools/call`.
Include `Accept: application/json, text/event-stream`, `Content-Type:
application/json`, and `MCP-Protocol-Version: <negotiated version>` on POSTs.
No session ID is issued. GET and DELETE return 405: there is no standalone SSE
stream or session to close. Notifications return 202. Message size is limited to
64 KiB. Only 2025-03-26 supports batches; initialization cannot be batched.

Example request body for discovery:

```json
{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}
```

Example tool call:

```json
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"create_task","arguments":{"title":"Plan the week","priority":2}}}
```

## Tools

`tools/list` provides complete JSON input schemas. Unknown input fields are rejected.
All IDs are UUIDs; timestamps use ISO 8601 with timezone. No deletion tool is offered.

| Tool | Inputs | Output |
| --- | --- | --- |
| `list_tasks` | Optional `completed`, `project_id`, `goal_id`, `parent_task_id`, `limit` (1–100, default 50), `offset` (default 0) | `{items, next_offset}`; includes subtasks unless filtered |
| `get_task` | `task_id` | Task |
| `create_task` | Required nonblank `title` (up to 1000 characters); optional `description`, `priority` (0–4), `due_date`, `project_id`, `goal_id`, `parent_task_id`, `recurrence` | Created task |
| `update_task` | Required `task_id`; optional `title`, `description`, `priority`, `due_date`, `project_id`, `goal_id`, `recurrence`, `position`, `completed` | Updated task |
| `list_projects` | Optional `limit`, `offset` | `{items, next_offset}` for active projects |
| `list_goals` | Optional `limit`, `offset` | `{items, next_offset}` |

Use `next_offset` for the next page until null. Optional nullable fields can be
cleared with null; title, priority, position and completed cannot be null on update.
Recurrence accepts daily, weekly, biweekly, monthly, yearly, weekly:1,3 (ISO days
1–7), or monthly:1,15 (days 1–31, up to 20 characters). Completing a recurring task
uses the same application logic as the UI and creates its next occurrence.

Tasks contain `id`, `title`, `description`, `priority`, `due_date`, `completed`,
`completed_at`, `project_id`, `goal_id`, `parent_task_id`, `recurrence`, `position`,
`created_at` and `updated_at`. Project/goal results include IDs and titles so agents
can select valid links. Every read and link is scoped to the token owner's account.

Tool results contain JSON serialized in a text content block. Validation failures,
missing/inaccessible tasks and invalid links return `isError: true` with a useful
message; inaccessible and nonexistent objects have the same message. Unknown tools
or invalid protocol parameters use JSON-RPC -32602; unknown methods use -32601;
malformed requests use -32600 and malformed JSON uses -32700. HTTP 401 means missing,
invalid, expired or revoked access; 403 means disallowed Origin. Never retry a
creation blindly after a network failure: check your task list to avoid duplicates.

## Deployment and acceptance

The new table follows existing startup metadata creation; migration `010` is also
provided for Alembic-managed installations. No extra dependencies or services are
required. `MCP_ALLOWED_ORIGINS` is a comma-separated exact browser Origin allowlist,
defaulting to the production origin. Headerless native MCP clients are supported.
For a different browser origin, administrators must explicitly allow that origin.

Tester should verify initialization/discovery and every tool, pagination, recurring
completion, invalid input, missing tasks, two-account read/link isolation, missing/
invalid/expired/revoked tokens, and that tokens cannot call account APIs. Verify the
settings creation and revocation flow and that MCP changes appear in the task UI.
Check existing task flows and visible build version on production.

Protocol references: [Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports),
[lifecycle](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle).
