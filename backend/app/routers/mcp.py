"""Stateless MCP Streamable HTTP; credentials are scoped to this endpoint only."""
import hashlib
import json
import secrets
from datetime import datetime, timedelta, timezone
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator, model_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import settings
from ..database import get_db
from ..models import Goal, IntegrationToken, Project, Task, User
from ..schemas import GoalOut, ProjectOut, TaskCreate, TaskOut, TaskUpdate
from .auth import get_current_user
from .tasks import create_task, get_task, update_task

router = APIRouter(tags=["integrations"])
VERSIONS = {"2025-03-26", "2025-06-18", "2025-11-25"}
LATEST = "2025-11-25"


class TokenCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    expires_in_days: int = Field(default=90, ge=1, le=365)


class TokenOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    name: str
    created_at: datetime
    expires_at: datetime
    revoked_at: datetime | None


@router.get("/integrations/mcp/tokens", response_model=list[TokenOut])
async def list_tokens(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    return (await db.execute(select(IntegrationToken).where(
        IntegrationToken.user_id == user.id,
    ).order_by(IntegrationToken.created_at.desc()))).scalars().all()


@router.post("/integrations/mcp/tokens", status_code=201)
async def issue_token(body: TokenCreate, response: Response, user: User = Depends(get_current_user),
                      db: AsyncSession = Depends(get_db)):
    raw = "tp_mcp_" + secrets.token_urlsafe(32)
    token = IntegrationToken(user_id=user.id, name=body.name,
                             token_hash=hashlib.sha256(raw.encode()).hexdigest(),
                             expires_at=datetime.now(timezone.utc) + timedelta(days=body.expires_in_days))
    db.add(token)
    await db.commit()
    await db.refresh(token)
    response.headers["Cache-Control"] = "no-store"
    return {"token": raw, "access": TokenOut.model_validate(token).model_dump(mode="json")}


@router.delete("/integrations/mcp/tokens/{token_id}", status_code=204)
async def revoke_token(token_id: UUID, user: User = Depends(get_current_user),
                       db: AsyncSession = Depends(get_db)):
    token = (await db.execute(select(IntegrationToken).where(
        IntegrationToken.id == token_id, IntegrationToken.user_id == user.id,
    ))).scalar_one_or_none()
    if not token:
        raise HTTPException(404, "Access not found")
    token.revoked_at = datetime.now(timezone.utc)
    await db.commit()


async def mcp_user(request: Request, credentials: HTTPAuthorizationCredentials | None = Depends(HTTPBearer(auto_error=False)),
                   db: AsyncSession = Depends(get_db)) -> User:
    origin = request.headers.get("origin")
    allowed = {value.strip() for value in settings.mcp_allowed_origins.split(",") if value.strip()}
    if origin is not None and origin not in allowed:
        raise HTTPException(403, "Origin not allowed")
    if not credentials or not credentials.credentials.startswith("tp_mcp_"):
        raise HTTPException(401, "Invalid integration access", headers={"WWW-Authenticate": "Bearer"})
    digest = hashlib.sha256(credentials.credentials.encode()).hexdigest()
    user = (await db.execute(select(User).join(IntegrationToken, IntegrationToken.user_id == User.id).where(
        IntegrationToken.token_hash == digest, IntegrationToken.revoked_at.is_(None),
        IntegrationToken.expires_at > datetime.now(timezone.utc),
    ))).scalar_one_or_none()
    if not user:
        raise HTTPException(401, "Invalid integration access", headers={"WWW-Authenticate": "Bearer"})
    return user


class Arguments(BaseModel):
    model_config = ConfigDict(extra="forbid")


class TaskId(Arguments):
    task_id: UUID


class ListTasks(Arguments):
    completed: bool | None = None
    project_id: UUID | None = None
    goal_id: UUID | None = None
    parent_task_id: UUID | None = None
    limit: int = Field(default=50, ge=1, le=100)
    offset: int = Field(default=0, ge=0)


class ListEntities(Arguments):
    limit: int = Field(default=50, ge=1, le=100)
    offset: int = Field(default=0, ge=0)


Title = Annotated[str, Field(min_length=1, max_length=1000)]
Priority = Annotated[int, Field(ge=0, le=4)]


class CreateTask(TaskCreate):
    model_config = ConfigDict(extra="forbid")
    title: Title
    priority: Priority = 0

    @field_validator("title")
    @classmethod
    def nonblank_title(cls, value):
        if value is not None and not value.strip():
            raise ValueError("Title must not be blank")
        return value

    @field_validator("recurrence")
    @classmethod
    def valid_recurrence(cls, value):
        if value is None or value in {"daily", "weekly", "biweekly", "monthly", "yearly"}:
            return value
        prefix, _, suffix = value.partition(":")
        if prefix in {"weekly", "monthly"} and suffix:
            parts = suffix.split(",")
            maximum = 7 if prefix == "weekly" else 31
            if all(p.isdigit() and 1 <= int(p) <= maximum for p in parts) and len(value) <= 20:
                return value
        raise ValueError("Invalid recurrence pattern")

    @field_validator("due_date")
    @classmethod
    def timezone_required(cls, value):
        if value is not None and value.tzinfo is None:
            raise ValueError("due_date must include a timezone")
        return value


class UpdateTask(TaskUpdate):
    model_config = ConfigDict(extra="forbid")
    task_id: UUID
    title: Title | None = None
    priority: Priority | None = None
    _title = field_validator("title")(CreateTask.nonblank_title.__func__)
    _recurrence = field_validator("recurrence")(CreateTask.valid_recurrence.__func__)
    _due = field_validator("due_date")(CreateTask.timezone_required.__func__)

    @model_validator(mode="after")
    def nonnull_fields(self):
        for field in ("title", "priority", "completed", "position"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        return self


TOOLS = {
    "list_tasks": (ListTasks, "List your tasks, including subtasks; paginate with limit/offset."),
    "get_task": (TaskId, "Read one of your tasks by ID."),
    "create_task": (CreateTask, "Create a task in your account."),
    "update_task": (UpdateTask, "Update task details or completed state. Recurring completion creates the next occurrence."),
    "list_projects": (ListEntities, "List your active projects for task assignment."),
    "list_goals": (ListEntities, "List your goals for task assignment."),
}


async def check_links(data: dict, user: User, db: AsyncSession):
    for key, model in (("project_id", Project), ("goal_id", Goal), ("parent_task_id", Task)):
        if data.get(key) is None:
            continue
        entity = await db.get(model, data[key])
        if not entity or entity.user_id != user.id or (model is Project and entity.deleted_at is not None):
            raise HTTPException(404, "Linked item not found")


async def call_tool(name: str, arguments: dict, user: User, db: AsyncSession):
    model, _ = TOOLS[name]
    args = model.model_validate(arguments)
    data = args.model_dump(exclude_unset=True)
    await check_links(data, user, db)
    if name == "get_task":
        result = await get_task(args.task_id, user, db)
        return TaskOut.model_validate(result).model_dump(mode="json")
    if name == "create_task":
        result = await create_task(TaskCreate(**data), user, db)
        return TaskOut.model_validate(result).model_dump(mode="json")
    if name == "update_task":
        data.pop("task_id")
        result = await update_task(args.task_id, TaskUpdate(**data), user, db)
        return TaskOut.model_validate(result).model_dump(mode="json")
    if name == "list_tasks":
        query = select(Task).where(Task.user_id == user.id)
        for key in ("completed", "project_id", "goal_id", "parent_task_id"):
            if getattr(args, key) is not None:
                query = query.where(getattr(Task, key) == getattr(args, key))
        query = query.order_by(Task.position, Task.created_at, Task.id)
        schema = TaskOut
    else:
        entity = Project if name == "list_projects" else Goal
        schema = ProjectOut if name == "list_projects" else GoalOut
        query = select(entity).where(entity.user_id == user.id).order_by(entity.created_at, entity.id)
        if entity is Project:
            query = query.where(Project.deleted_at.is_(None))
    rows = (await db.execute(query.offset(args.offset).limit(args.limit + 1))).scalars().all()
    return {"items": [schema.model_validate(row).model_dump(mode="json") for row in rows[:args.limit]],
            "next_offset": args.offset + args.limit if len(rows) > args.limit else None}


def rpc_error(request_id, code, message):
    return {"jsonrpc": "2.0", "id": request_id, "error": {"code": code, "message": message}}


async def dispatch(message, user, db):
    if not isinstance(message, dict):
        return rpc_error(None, -32600, "Invalid request")
    request_id = message.get("id")
    if message.get("jsonrpc") != "2.0" or not isinstance(message.get("method"), str) or (
        "id" in message and (isinstance(request_id, bool) or not isinstance(request_id, (str, int)))
    ):
        return rpc_error(None, -32600, "Invalid request")
    method = message["method"]
    # Notifications never invoke tools or return JSON-RPC responses.
    if "id" not in message:
        return None
    params = message.get("params", {})
    if not isinstance(params, dict):
        return rpc_error(request_id, -32602, "params must be an object")
    if method == "initialize":
        if not isinstance(params.get("protocolVersion"), str) or not isinstance(params.get("capabilities"), dict) or not isinstance(params.get("clientInfo"), dict):
            return rpc_error(request_id, -32602, "Expected protocolVersion, capabilities and clientInfo")
        result = {"protocolVersion": params["protocolVersion"] if params["protocolVersion"] in VERSIONS else LATEST,
                  "capabilities": {"tools": {"listChanged": False}},
                  "serverInfo": {"name": "TodoPilot", "version": "1.0.0"}}
    elif method == "ping":
        result = {}
    elif method == "tools/list":
        result = {"tools": [{"name": name, "description": desc, "inputSchema": model.model_json_schema(),
                              "annotations": {"readOnlyHint": name.startswith(("list_", "get_")),
                                              "destructiveHint": False, "openWorldHint": False}}
                             for name, (model, desc) in TOOLS.items()]}
    elif method == "tools/call":
        name, arguments = params.get("name"), params.get("arguments", {})
        if not isinstance(name, str) or name not in TOOLS:
            return rpc_error(request_id, -32602, "Unknown tool")
        if not isinstance(arguments, dict):
            return rpc_error(request_id, -32602, "arguments must be an object")
        try:
            value = await call_tool(name, arguments, user, db)
            result = {"content": [{"type": "text", "text": json.dumps(value, ensure_ascii=False)}], "isError": False}
        except ValidationError as exc:
            errors = "; ".join(f"{'.'.join(map(str, e['loc']))}: {e['msg']}" for e in exc.errors(include_input=False))
            result = {"content": [{"type": "text", "text": errors}], "isError": True}
        except HTTPException as exc:
            result = {"content": [{"type": "text", "text": "Task or linked item not found" if exc.status_code == 404 else "Operation rejected"}], "isError": True}
        except Exception:
            # Never pass SQL parameters, task content or credential details to generic handlers/logs.
            await db.rollback()
            result = {"content": [{"type": "text", "text": "Operation failed. Please retry."}], "isError": True}
    else:
        return rpc_error(request_id, -32601, "Method not found")
    return {"jsonrpc": "2.0", "id": request_id, "result": result}


@router.post("/mcp")
async def mcp_post(request: Request, user: User = Depends(mcp_user), db: AsyncSession = Depends(get_db)):
    if request.headers.get("mcp-protocol-version", "2025-03-26") not in VERSIONS:
        raise HTTPException(400, "Unsupported MCP protocol version")
    if "application/json" not in request.headers.get("content-type", ""):
        raise HTTPException(415, "Expected application/json")
    accept = request.headers.get("accept", "")
    if "application/json" not in accept or "text/event-stream" not in accept:
        raise HTTPException(406, "Accept must include application/json and text/event-stream")
    body = bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body) > 65536:
            raise HTTPException(413, "Message too large")
    try:
        message = json.loads(body)
    except (ValueError, UnicodeDecodeError):
        return JSONResponse(rpc_error(None, -32700, "Parse error"), status_code=400)
    if isinstance(message, list):
        # Batching was removed after 2025-03-26; support it only for that version.
        if request.headers.get("mcp-protocol-version", "2025-03-26") != "2025-03-26" or not message or any(isinstance(m, dict) and m.get("method") == "initialize" for m in message):
            return JSONResponse(rpc_error(None, -32600, "Invalid batch"), status_code=400)
        results = []
        for item in message:
            result = await dispatch(item, user, db)
            if result is not None:
                results.append(result)
        result = results or None
    else:
        result = await dispatch(message, user, db)
    if result is None:
        return Response(status_code=202)
    return JSONResponse(result, headers={"Cache-Control": "no-store"})


@router.api_route("/mcp", methods=["GET", "DELETE"])
async def mcp_no_stream(user: User = Depends(mcp_user)):
    return Response(status_code=405, headers={"Allow": "POST"})
