from __future__ import annotations

import json
import re
from typing import Any, AsyncIterator

import httpx

from .settings import Settings

MODEL_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,127}$")
RUN_ID_RE = re.compile(r"^[A-Za-z0-9._:-]{1,128}$")
REASONING_LEVELS = {"none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"}
APPROVAL_CHOICES = {"once", "deny"}

JSON_TIMEOUT = httpx.Timeout(10.0, connect=5.0)
STREAM_TIMEOUT = httpx.Timeout(connect=5.0, read=None, write=10.0, pool=5.0)


class HermesUnavailable(Exception):
    pass


class HermesError(Exception):
    def __init__(self, message: str, status_code: int = 502, *, upstream_status: int | None = None):
        super().__init__(message)
        self.status_code = status_code
        self.upstream_status = upstream_status


def session_id_for_map(map_id: str) -> str:
    return f"creater-{map_id}"


def api_base(settings: Settings) -> str:
    if not settings.hermes_url or not settings.hermes_key:
        raise HermesUnavailable("Hermes is not configured.")
    base = settings.hermes_url.rstrip("/")
    profile = (settings.hermes_profile or "").strip("/")
    if profile and not base.endswith(f"/p/{profile}"):
        base = f"{base}/p/{profile}"
    return base


def _headers(settings: Settings, *, accept: str = "application/json") -> dict[str, str]:
    api_base(settings)
    return {"Authorization": f"Bearer {settings.hermes_key}", "Accept": accept}


def validate_options(
    *, model: str | None, provider: str | None, reasoning: str | None
) -> None:
    for name, value in (("model", model), ("provider", provider)):
        if value is not None and (not isinstance(value, str) or not MODEL_RE.fullmatch(value)):
            raise HermesError(f"Invalid {name}.", 400)
    if reasoning is not None and reasoning not in REASONING_LEVELS:
        raise HermesError("Invalid reasoning level.", 400)


def _upstream_message(response: httpx.Response, fallback: str) -> str:
    try:
        payload = response.json()
    except Exception:
        return fallback
    error = payload.get("error") if isinstance(payload, dict) else None
    if isinstance(error, str) and error:
        return error
    if isinstance(error, dict) and isinstance(error.get("message"), str):
        return error["message"]
    return fallback


async def _request_json(
    settings: Settings,
    method: str,
    path: str,
    *,
    json_body: dict[str, Any] | None = None,
) -> Any:
    base = api_base(settings)
    headers = _headers(settings)
    try:
        async with httpx.AsyncClient(timeout=JSON_TIMEOUT) as client:
            response = await client.request(
                method, f"{base}{path}", headers=headers, json=json_body
            )
    except httpx.HTTPError as exc:
        raise HermesError("Hermes is not reachable.") from exc
    if response.status_code in (401, 403):
        raise HermesError(
            "Hermes rejected the API key.", 502, upstream_status=response.status_code
        )
    if response.status_code >= 400:
        message = _upstream_message(response, f"Hermes request failed ({response.status_code}).")
        raise HermesError(message, 502, upstream_status=response.status_code)
    try:
        return response.json()
    except ValueError as exc:
        raise HermesError("Hermes returned invalid JSON.") from exc


async def options(settings: Settings) -> dict[str, Any]:
    model_payload = await _request_json(settings, "GET", "/api/model/options")
    capabilities = await _request_json(settings, "GET", "/v1/capabilities")
    features = capabilities.get("features") if isinstance(capabilities, dict) else None
    if isinstance(features, dict):
        for flag in ("session_chat_streaming", "model_options"):
            if features.get(flag) is False:
                raise HermesError(f"Hermes API server does not support {flag}.")
    providers: list[dict[str, Any]] = []
    raw_providers = model_payload.get("providers") if isinstance(model_payload, dict) else None
    if isinstance(raw_providers, list):
        for row in raw_providers:
            if not isinstance(row, dict):
                continue
            provider_id = row.get("slug") or row.get("id") or row.get("name")
            if not isinstance(provider_id, str) or not provider_id:
                continue
            label = row.get("name") or row.get("label") or provider_id
            raw_models = row.get("models")
            models = (
                [item for item in raw_models if isinstance(item, str)]
                if isinstance(raw_models, list)
                else []
            )
            providers.append({"id": provider_id, "label": str(label), "models": models})
    current_model = model_payload.get("model") if isinstance(model_payload, dict) else None
    current_provider = model_payload.get("provider") if isinstance(model_payload, dict) else None
    return {
        "available": True,
        "current_model": current_model if isinstance(current_model, str) else None,
        "current_provider": current_provider if isinstance(current_provider, str) else None,
        "providers": providers,
    }


async def ensure_session(settings: Settings, map_id: str, title: str) -> str:
    session_id = session_id_for_map(map_id)
    try:
        await _request_json(settings, "GET", f"/api/sessions/{session_id}")
        return session_id
    except HermesError as exc:
        if exc.upstream_status != 404:
            raise
    try:
        await _request_json(
            settings,
            "POST",
            "/api/sessions",
            json_body={"id": session_id, "title": title},
        )
    except HermesError as exc:
        if exc.upstream_status != 409:
            raise
    return session_id


async def messages(settings: Settings, map_id: str, *, limit: int = 100) -> list[dict[str, Any]]:
    session_id = session_id_for_map(map_id)
    try:
        payload = await _request_json(
            settings, "GET", f"/api/sessions/{session_id}/messages?limit={limit}"
        )
    except HermesError as exc:
        if exc.upstream_status == 404:
            return []
        raise
    rows = payload.get("data") if isinstance(payload, dict) else None
    result: list[dict[str, Any]] = []
    if isinstance(rows, list):
        for row in rows[-limit:]:
            if not isinstance(row, dict):
                continue
            role = row.get("role")
            content = row.get("content")
            if role not in ("user", "assistant") or not isinstance(content, str):
                continue
            result.append({"role": role, "content": content})
    return result


def _normalize_event(
    event_name: str | None, payload: dict[str, Any]
) -> dict[str, Any] | None:
    name = event_name or payload.get("event") or payload.get("type")
    if not isinstance(name, str):
        return None
    if name == "assistant.delta":
        delta = payload.get("delta")
        return {"type": "text", "text": delta} if isinstance(delta, str) and delta else None
    if name == "assistant.commentary":
        text = payload.get("text")
        return {"type": "text", "text": text} if isinstance(text, str) and text else None
    if name == "tool.progress" or name.startswith("tool."):
        tool_name = payload.get("tool_name") or payload.get("name") or "tool"
        status = name.split(".")[-1]
        preview = payload.get("preview") or payload.get("delta") or ""
        event: dict[str, Any] = {
            "type": "tool",
            "name": str(tool_name),
            "status": "progress" if status == "progress" else status,
        }
        if isinstance(preview, str) and preview:
            event["preview"] = preview
        return event
    if name == "approval.request":
        choices = payload.get("choices")
        return {
            "type": "approval",
            "run_id": str(payload.get("run_id") or ""),
            "request_id": payload.get("request_id") or payload.get("id"),
            "command": str(payload.get("command") or payload.get("preview") or ""),
            "choices": [item for item in choices if isinstance(item, str)]
            if isinstance(choices, list)
            else ["once", "deny"],
        }
    if name == "error":
        message = payload.get("message") or payload.get("error") or "Hermes error."
        return {"type": "error", "message": str(message)}
    if name in ("run.failed", "run.cancelled"):
        message = payload.get("error") or payload.get("message") or f"Hermes run {name.split('.')[-1]}."
        return {"type": "error", "message": str(message)}
    return None


async def stream_chat(
    settings: Settings,
    map_id: str,
    message: str,
    *,
    model: str | None = None,
    provider: str | None = None,
    reasoning: str | None = None,
) -> AsyncIterator[dict[str, Any]]:
    if not isinstance(message, str) or not message.strip():
        raise HermesError("message must not be empty", 400)
    validate_options(model=model, provider=provider, reasoning=reasoning)
    base = api_base(settings)
    session_id = session_id_for_map(map_id)
    body: dict[str, Any] = {"message": message}
    if model is not None:
        body["model"] = model
    if provider is not None:
        body["provider"] = provider
    if reasoning is not None:
        body["model_options"] = {"reasoning_effort": reasoning}
    headers = _headers(settings, accept="text/event-stream")
    done_emitted = False
    error_emitted = False
    completed_seen = False
    completed_content = ""
    async with httpx.AsyncClient(timeout=STREAM_TIMEOUT) as client:
        try:
            async with client.stream(
                "POST",
                f"{base}/api/sessions/{session_id}/chat/stream",
                headers=headers,
                json=body,
            ) as response:
                if response.status_code in (401, 403):
                    raise HermesError(
                        "Hermes rejected the API key.",
                        502,
                        upstream_status=response.status_code,
                    )
                if response.status_code >= 400:
                    await response.aread()
                    message_text = _upstream_message(
                        response, f"Hermes request failed ({response.status_code})."
                    )
                    raise HermesError(
                        message_text, 502, upstream_status=response.status_code
                    )
                yield {"type": "session", "session_id": session_id}
                event_name: str | None = None
                data_lines: list[str] = []

                async def dispatch() -> list[dict[str, Any]]:
                    nonlocal event_name, data_lines, done_emitted, error_emitted, completed_seen, completed_content
                    if not data_lines:
                        event_name = None
                        return []
                    raw = "\n".join(data_lines)
                    event_name = event_name
                    data_lines = []
                    name = event_name
                    event_name = None
                    try:
                        payload = json.loads(raw)
                    except json.JSONDecodeError:
                        return []
                    if not isinstance(payload, dict):
                        return []
                    actual_name = name or payload.get("event") or payload.get("type")
                    if actual_name in ("assistant.completed", "run.completed"):
                        completed_seen = True
                    if actual_name == "assistant.completed":
                        content = payload.get("content")
                        if isinstance(content, str):
                            completed_content = content
                        return []
                    if actual_name == "done":
                        if done_emitted or error_emitted:
                            return []
                        done_emitted = True
                        return [{"type": "done", "content": completed_content}]
                    normalized = _normalize_event(name, payload)
                    if normalized is None:
                        return []
                    if normalized["type"] == "error":
                        error_emitted = True
                    return [normalized]

                async for line in response.aiter_lines():
                    line = line.rstrip("\r")
                    if line == "":
                        for event in await dispatch():
                            yield event
                        continue
                    if line.startswith(":"):
                        continue
                    if line.startswith("event:"):
                        event_name = line[6:].strip()
                    elif line.startswith("data:"):
                        data_lines.append(line[5:].lstrip())
                for event in await dispatch():
                    yield event
        except httpx.HTTPError as exc:
            if not error_emitted:
                yield {"type": "error", "message": "Hermes is not reachable."}
            return
    if not done_emitted and not error_emitted:
        if completed_seen:
            yield {"type": "done", "content": completed_content}
        else:
            yield {"type": "error", "message": "Hermes stream ended unexpectedly."}


async def resolve_approval(
    settings: Settings,
    *,
    run_id: str,
    request_id: str | None,
    choice: str,
) -> None:
    if choice not in APPROVAL_CHOICES:
        raise HermesError("Invalid approval choice.", 400)
    if not isinstance(run_id, str) or not RUN_ID_RE.fullmatch(run_id):
        raise HermesError("Invalid run id.", 400)
    body: dict[str, Any] = {"choice": choice}
    if request_id:
        body["request_id"] = request_id
    await _request_json(settings, "POST", f"/v1/runs/{run_id}/approval", json_body=body)
