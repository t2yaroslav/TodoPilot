# TodoPilot architecture

TodoPilot combines task and goal management with an AI assistant and productivity analytics. The React client talks to FastAPI under `/api`. The backend stores application data in PostgreSQL and calls model providers through LiteLLM.

## Domain model

A task can link to a project, a goal, or both. Projects may link to goals, and quarterly goals can reference a parent yearly goal. These links are optional. A task can be a subtask through `parent_task_id`, independently of its project or goal. See [the SQLAlchemy models](../backend/app/models.py) for fields and relationships.

## Backend

The backend uses Python 3.12, FastAPI, SQLAlchemy 2 with asyncpg, PostgreSQL, Alembic and Pydantic Settings.

- [app/main.py](../backend/app/main.py) configures CORS, lifespan, error handlers, request logging and routes. The lifespan also creates missing tables from model metadata. Schema evolution is tracked in [Alembic migrations](../backend/app/migrations).
- [app/config.py](../backend/app/config.py) defines database, JWT, SMTP, Google sign-in, model and logging settings. Deployment settings can override the defaults.
- [app/routers](../backend/app/routers) contains routes for auth, tasks, projects, goals, analytics, AI, surveys, feedback, logging and MCP. A running backend exposes its OpenAPI schema at `/openapi.json` and interactive docs at `/docs`.
- [app/routers/auth.py](../backend/app/routers/auth.py) handles passwordless sign-in with a four-digit email code and optional Google sign-in. Verification issues a JWT used as a bearer token. Without SMTP credentials, the email-code handler returns a development code.
- [app/services/ai_service.py](../backend/app/services/ai_service.py) wraps LiteLLM for chat, productivity analysis, the weekly retrospective and onboarding. [AI routes](../backend/app/routers/ai.py) also expose task capture and planning flows. Model selection starts with `LLM_MODEL`.
- [MCP.md](../MCP.md) describes the separate integration for customer agents.

## Frontend

The UI uses React 18, Vite 6, TypeScript, Mantine v7, Zustand, React Router and Recharts. The UI language is Russian.

- [src/main.tsx](../frontend/src/main.tsx) wires up Mantine, the dates locale, notifications and browser error handlers. [src/App.tsx](../frontend/src/App.tsx) defines routing and the app layout.
- [src/api/client.ts](../frontend/src/api/client.ts) provides the Axios API client and JWT bearer interceptor.
- [src/stores](../frontend/src/stores) holds shared state for authentication, tasks, AI jobs, feedback and surveys.
- [src/pages](../frontend/src/pages) contains page-level views. [src/components](../frontend/src/components) holds reusable UI, and [src/lib](../frontend/src/lib) holds date, theme and logging utilities.
- [vite.config.ts](../frontend/vite.config.ts) maps `@` to `src/` and proxies `/api` in development. [The frontend package](../frontend/package.json) defines the development and build commands.

## Deployment

The base [Compose file](../docker-compose.yml) runs a backend service and a frontend service on an external network named `proxy`. The frontend image serves the SPA through [nginx](../frontend/nginx.conf). PostgreSQL is external to this Compose file. The deployment proxy routes public API traffic to the backend. [Development and migration commands](../README.md#local-development) are in the README.
