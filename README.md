# TodoPilot

AI-powered task manager with productivity analytics. Combines Todoist-like minimalism with an AI assistant that connects daily tasks to long-term goals.

## Stack

| Layer | Technologies |
|-------|-------------|
| **Frontend** | React 18, Vite 6, TypeScript 5, Mantine UI v7, Zustand 5, React Router v6, Recharts, Tabler Icons |
| **Backend** | Python 3.12, FastAPI, SQLAlchemy 2 (async), Alembic, Pydantic Settings |
| **AI** | LiteLLM (OpenAI / Claude / Deepseek / Ollama - switch via env var) |
| **Database** | PostgreSQL 18 |
| **Auth** | Passwordless email code + JWT |
| **Deploy** | Docker Compose (frontend with nginx and backend), external PostgreSQL |

## Features

- Task management with priorities P1–P4 (color-coded like Todoist)
- Subtasks with parent-child hierarchy
- Projects and Goals hierarchy (Task → Project → Goal → Year Goal, all links optional)
- Recurrence: daily, weekly, biweekly, monthly, yearly
- Views: Inbox, Today, Upcoming, Completed
- Productivity chart (line graph by day, colored by project)
- AI assistant: chat, productivity analysis, weekly retrospective, onboarding
- Passwordless auth (email code → JWT)
- Dark/light theme
- Responsive design

## Project documentation

- [Architecture and code map](docs/architecture.md)
- [Logging and troubleshooting](docs/logging.md)
- [Development, release and acceptance workflow](docs/project-workflow.md)
- [Product marketing brief](docs/marketing.md)

## Local Development

Copy `.env.example` to `.env` and set `DATABASE_URL` to a PostgreSQL database reachable from the backend. Set `JWT_SECRET`, SMTP credentials for email delivery and the credentials for your model provider. The Compose files do not start a database or create the external Docker network named `proxy`.

### Docker Compose with hot reload

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up
docker compose -f docker-compose.yml -f docker-compose.dev.yml exec backend alembic upgrade head
```

Open [the Vite app](http://localhost:3000). Vite proxies `/api` to the backend container. The backend is also available on port 8000 for local checks. With Docker, `DATABASE_URL` needs a database host reachable from inside the backend container.

### Backend and frontend on the host

Start with PostgreSQL running. Run these commands in separate terminals:

```bash
cd backend
pip install -r requirements.txt
uvicorn app.main:app --reload --env-file ../.env
```

```bash
cd frontend
npm install
npm run dev
```

For host-side Alembic commands, export the intended `DATABASE_URL` before running them from `backend/`. To create a migration after changing the models:

```bash
alembic revision --autogenerate -m "description"
```

### Rebuild the containers

Rebuild the Compose images after changing their dependencies or Dockerfiles:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build backend
docker compose up -d --build
```

The first command rebuilds the development backend. The second rebuilds and starts the base runtime, which serves the frontend through nginx and uses the deployment proxy to expose it. The database is external, so rebuilding the application images does not recreate its data.

## AI Provider Switching

Set `LLM_MODEL` in `.env`:

| Provider | Model value | Notes |
|----------|------------|-------|
| OpenAI | `gpt-4o-mini`, `gpt-4o` | Default |
| Claude | `claude-sonnet-4-20250514`, `claude-haiku-4-20250414` | |
| Deepseek | `deepseek/deepseek-chat` | |
| Local (Ollama) | `ollama/llama3` | Set `LLM_API_BASE=http://ollama:11434` |

## Environment Variables

See [`.env.example`](.env.example) for all variables:

- **Database**: `DATABASE_URL`
- **JWT**: `JWT_SECRET`, `JWT_ALGORITHM`, `JWT_EXPIRE_MINUTES`
- **SMTP**: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`
- **AI**: `LLM_MODEL`, `LLM_API_KEY`, `LLM_API_BASE`
- **Frontend**: `VITE_API_URL`

## API Endpoints

| Router | Key Endpoints |
|--------|--------------|
| `/auth` | `POST /send-code`, `POST /verify`, `GET /me`, `PATCH /me` |
| `/tasks` | CRUD + `GET /counts`, `POST /{id}/complete`, `POST /{id}/incomplete` |
| `/projects` | CRUD + `GET /task-counts` |
| `/goals` | CRUD |
| `/stats` | `GET /productivity?days=N` |
| `/ai` | `POST /chat`, `GET /productivity-analysis`, `GET /retrospective`, `POST /onboarding` |

## MCP integration

Customer AI agents can manage tasks through authenticated MCP. See [setup and tool reference](MCP.md).
