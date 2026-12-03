# TodoPilot logging

Set `LOG_LEVEL` to `DEBUG`, `INFO`, `WARNING` or `ERROR`. The default is `INFO`. Set `LOG_FORMAT` to `json` (default) or `text` for easier reading in local development.

## Where logs appear

- [Backend logging](../backend/app/logging_config.py) writes to stdout. [HTTP middleware](../backend/app/main.py) records `request_id`, `duration_ms` and status, and returns `X-Request-ID` in responses.
- [Browser logging](../frontend/src/lib/logger.ts) sends errors immediately and batches other entries for up to five seconds or ten entries. Global JS error handlers are set up in [src/main.tsx](../frontend/src/main.tsx). The browser attempts a final flush via `sendBeacon` when the page becomes hidden. That request does not carry the bearer header, so delivery is best-effort.
- [POST /api/logs](../backend/app/routers/logs.py) accepts a JSON array, requires a JWT and limits requests to 100 entries per user per minute per backend process. Accepted browser entries appear in backend output with `source: frontend`.
- The nginx access log belongs to the `frontend` container. [Compose](../docker-compose.yml) configures Docker log rotation for the `backend` and `frontend` services.

## Useful filters

With `LOG_FORMAT=json`:

```bash
docker compose logs backend | grep '"level":"ERROR"'
docker compose logs backend | grep '"source":"frontend"'
docker compose logs backend | grep -E '"duration_ms":[[:space:]]*[0-9]{4,}'
docker compose logs frontend
```

```powershell
docker compose logs backend | Select-String '"level":"ERROR"'
docker compose logs backend | Select-String '"source":"frontend"'
docker compose logs backend | Select-String '"duration_ms":\s*\d{4,}'
docker compose logs frontend
```

The [frontend logger](../frontend/src/lib/logger.ts) exposes `debug`, `info`, `warn` and `error` with an optional context object. Keep tokens, authentication codes and user content out of log fields.
