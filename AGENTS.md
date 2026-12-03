# Working on TodoPilot

- Keep the application UI in Russian. Route frontend API calls through [the shared client](frontend/src/api/client.ts) and shared state through the existing Zustand stores.

## Project documentation

Start from the task. Pick the matching row and read the linked section. Open other sections only if a dependency or a verification step requires them.

| Task | Start here |
| --- | --- |
| Run or configure the application | [Local development](README.md#local-development) · [Environment variables](README.md#environment-variables) |
| Change data, API or authentication | [Domain model](docs/architecture.md#domain-model) · [Backend code map](docs/architecture.md#backend) |
| Change screens, client state or API calls | [Frontend code map](docs/architecture.md#frontend) |
| Change the customer MCP integration | [Endpoints, tools and acceptance](MCP.md) |
| Route a task, release a change or run acceptance | [Paperclip roles](docs/project-workflow.md#roles) · [Task workflow](docs/project-workflow.md#tasks) |
| Operate QA or production, investigate an incident | [Deployment architecture](docs/architecture.md#deployment) · [Admin runbook](docs/project-workflow.md#operations) |
| Find or filter application logs | [Log locations](docs/logging.md#where-logs-appear) · [Filters](docs/logging.md#useful-filters) |
| Plan or evaluate a promotion experiment | [Audience and experiment workflow](docs/marketing.md) |

Correct an entry only if you read it while doing the task and found a specific mismatch with behavior you verified in the course of that work. Edit only the passage that is wrong. If the task is read-only or your role does not edit the repository, report the file, section, and verified behavior in the current task. Skip documentation checks at task close.
