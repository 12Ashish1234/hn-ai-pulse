from __future__ import annotations

import asyncio
import json
import os
import tempfile
import time
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

from app.config import AGY_BIN, AGY_MODEL, AGY_STATUS_TTL_SECONDS, AGY_TIMEOUT_SECONDS

DEFAULT_AGY_MODELS = [
    "gemini-4-hydrogen-low",
    "gemini-4-hydrogen-medium",
    "gemini-4-hydrogen-high",
    "gemini-4-hydrogen-xhigh",
    "gemini-helium-low",
    "gemini-helium-medium",
    "gemini-helium-high",
    "gemini-helium-xhigh",
]

_STRICT_SETTINGS_JSON = '{"toolPermission":"strict"}'
_status_cache: tuple[float, dict[str, Any]] | None = None


class AgyError(RuntimeError):
    """Raised when the Antigravity CLI fails, times out, or returns an error payload."""


def resolve_agy_bin(agy_bin: str = AGY_BIN) -> str | None:
    """Return an executable path to `agy`, or None if not found."""
    if not agy_bin:
        return None
    p = Path(agy_bin)
    if p.is_file() and os.access(p, os.X_OK):
        return str(p)
    return None


def _parse_models_output(raw: str) -> list[str]:
    models: list[str] = []
    for line in raw.splitlines():
        parts = line.strip().split()
        if not parts:
            continue
        candidate = parts[0]
        if candidate.startswith("gemini-") or "-" in candidate:
            if candidate not in models:
                models.append(candidate)
    return models


def _parse_usage_json(raw: str) -> dict[str, Any] | None:
    try:
        payload = json.loads(raw)
    except ValueError:
        return None

    data = ((payload.get("command") or {}).get("data")) or {}
    groups = data.get("groups") or []
    quota: dict[str, Any] = {}
    for group in groups:
        if not isinstance(group, dict):
            continue
        for bucket in group.get("buckets") or []:
            if not isinstance(bucket, dict):
                continue
            window = bucket.get("window")
            frac = bucket.get("remaining_fraction")
            reset_time = bucket.get("reset_time")
            if isinstance(frac, int | float):
                pct = max(0, min(100, round(frac * 100)))
            else:
                pct = None
            if window == "weekly":
                quota["weekly_pct"] = pct
                quota["weekly_reset"] = reset_time
            elif window == "5h":
                quota["five_hour_pct"] = pct
                quota["five_hour_reset"] = reset_time
    return quota or None


async def _run_subcommand(
    executable: str,
    args: list[str],
    timeout_seconds: int = 25,
) -> tuple[int, str, str]:
    with tempfile.TemporaryDirectory(prefix="hn-pulse-agy-") as empty_cwd:
        proc = await asyncio.create_subprocess_exec(
            executable,
            *args,
            cwd=empty_cwd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        try:
            stdout_b, stderr_b = await asyncio.wait_for(proc.communicate(), timeout=timeout_seconds)
        except TimeoutError:
            proc.kill()
            await proc.wait()
            raise AgyError(f"agy command timed out after {timeout_seconds}s") from None
        return (
            proc.returncode or 0,
            stdout_b.decode("utf-8", errors="replace"),
            stderr_b.decode("utf-8", errors="replace"),
        )


def clear_agy_status_cache() -> None:
    global _status_cache
    _status_cache = None


async def check_agy_status(
    model: str = AGY_MODEL,
    *,
    agy_bin: str = AGY_BIN,
    refresh: bool = False,
) -> dict[str, Any]:
    """Check whether `agy` CLI is installed, authenticated, and fetch available models + quota."""
    global _status_cache
    now = time.time()
    if not refresh and _status_cache is not None:
        cached_at, cached_payload = _status_cache
        if now - cached_at < AGY_STATUS_TTL_SECONDS:
            models = list(cached_payload.get("installed_models") or DEFAULT_AGY_MODELS)
            model_ok = (model in models) if models else True
            return {
                **cached_payload,
                "model": model,
                "model_installed": model_ok,
                "reason": None if model_ok else f"Model '{model}' not listed by `agy models`",
            }

    executable = resolve_agy_bin(agy_bin)
    if executable is None:
        return {
            "provider": "agy",
            "available": False,
            "model": model,
            "model_installed": False,
            "installed_models": [],
            "quota": None,
            "reason": "Antigravity CLI (`agy`) not found. Install it or set AGY_BIN.",
        }

    try:
        usage_res, models_res = await asyncio.gather(
            _run_subcommand(executable, ["usage", "--json"], timeout_seconds=25),
            _run_subcommand(executable, ["models"], timeout_seconds=25),
        )
    except (OSError, AgyError) as exc:
        return {
            "provider": "agy",
            "available": False,
            "model": model,
            "model_installed": False,
            "installed_models": [],
            "quota": None,
            "reason": f"Antigravity CLI check failed: {exc}",
        }

    usage_rc, usage_out, usage_err = usage_res
    models_rc, models_out, _ = models_res

    if usage_rc != 0 and models_rc != 0:
        err_hint = usage_err.strip().splitlines()[-1] if usage_err.strip() else "Not signed in"
        return {
            "provider": "agy",
            "available": False,
            "model": model,
            "model_installed": False,
            "installed_models": [],
            "quota": None,
            "reason": f"Antigravity CLI unavailable ({err_hint}). Run: agy login",
        }

    parsed_models = _parse_models_output(models_out) if models_rc == 0 else []
    models = parsed_models or list(DEFAULT_AGY_MODELS)
    quota = _parse_usage_json(usage_out) if usage_rc == 0 else None
    model_ok = (model in models) if models else True

    payload: dict[str, Any] = {
        "provider": "agy",
        "available": True,
        "model": model,
        "model_installed": model_ok,
        "installed_models": models,
        "quota": quota,
        "reason": None if model_ok else f"Model '{model}' not listed by `agy models`",
    }
    _status_cache = (now, payload)
    return payload


def _build_print_prompt(prompt: str, system: str) -> str:
    sys_clean = system.strip()
    if not sys_clean:
        return prompt
    return (
        "INSTRUCTIONS (respond directly without calling any tools or modifying any files):\n"
        f"{sys_clean}\n\n"
        "TASK:\n"
        f"{prompt}"
    )


def _build_print_args(
    combined_prompt: str,
    model: str,
    output_format: str,
    timeout_seconds: int,
    json_schema: str | None = None,
) -> list[str]:
    args = [
        "-p",
        combined_prompt,
        "--model",
        model,
        "--output-format",
        output_format,
        "--disable-slash-commands",
        "--sandbox",
        "--print-timeout",
        f"{timeout_seconds}s",
        "--settings",
        _STRICT_SETTINGS_JSON,
    ]
    if json_schema:
        args.extend(["--json-schema", json_schema])
    return args


async def generate_with_agy(
    prompt: str,
    system: str = "",
    *,
    model: str = AGY_MODEL,
    json_schema: str | None = None,
    agy_bin: str = AGY_BIN,
    timeout_seconds: int = AGY_TIMEOUT_SECONDS,
) -> str:
    """Run a single sandboxed non-interactive prompt via `agy --output-format json`."""
    executable = resolve_agy_bin(agy_bin)
    if executable is None:
        raise AgyError("Antigravity CLI (`agy`) binary not found.")

    combined = _build_print_prompt(prompt, system)
    args = _build_print_args(
        combined,
        model=model,
        output_format="json",
        timeout_seconds=timeout_seconds,
        json_schema=json_schema,
    )

    with tempfile.TemporaryDirectory(prefix="hn-pulse-agy-") as empty_cwd:
        proc = await asyncio.create_subprocess_exec(
            executable,
            *args,
            cwd=empty_cwd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        try:
            stdout_b, stderr_b = await asyncio.wait_for(proc.communicate(), timeout=timeout_seconds + 10)
        except TimeoutError:
            proc.kill()
            await proc.wait()
            raise AgyError(f"Antigravity CLI timed out after {timeout_seconds}s") from None

    stdout_text = stdout_b.decode("utf-8", errors="replace").strip()
    stderr_text = stderr_b.decode("utf-8", errors="replace").strip()

    if proc.returncode != 0:
        detail = stderr_text or stdout_text or f"exit code {proc.returncode}"
        raise AgyError(f"Antigravity CLI failed: {detail[:300]}")

    try:
        data = json.loads(stdout_text)
    except ValueError as exc:
        raise AgyError(f"Unexpected non-JSON output from `agy`: {stdout_text[:200]}") from exc

    status = data.get("status")
    if status != "SUCCESS":
        raise AgyError(
            f"Antigravity CLI returned status={status}: {data.get('error') or data.get('response', '')}"
        )

    return str(data.get("response") or "").strip()


async def stream_with_agy(
    prompt: str,
    system: str = "",
    *,
    model: str = AGY_MODEL,
    agy_bin: str = AGY_BIN,
    timeout_seconds: int = AGY_TIMEOUT_SECONDS,
) -> AsyncIterator[str]:
    """Stream text deltas from `agy --output-format stream-json` inside an isolated temp dir."""
    executable = resolve_agy_bin(agy_bin)
    if executable is None:
        raise AgyError("Antigravity CLI (`agy`) binary not found.")

    combined = _build_print_prompt(prompt, system)
    args = _build_print_args(
        combined,
        model=model,
        output_format="stream-json",
        timeout_seconds=timeout_seconds,
    )

    with tempfile.TemporaryDirectory(prefix="hn-pulse-agy-") as empty_cwd:
        proc = await asyncio.create_subprocess_exec(
            executable,
            *args,
            cwd=empty_cwd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        yielded_any = False
        try:
            if proc.stdout is None:
                raise AgyError("Antigravity CLI stdout stream unavailable")
            async for raw_line in proc.stdout:
                line = raw_line.decode("utf-8", errors="replace").strip()
                if not line:
                    continue
                try:
                    evt = json.loads(line)
                except ValueError:
                    continue

                evt_type = evt.get("event")
                if evt_type == "step_update":
                    step = evt.get("step_update") or {}
                    if step.get("step_type") == "agent_response":
                        delta = step.get("text_delta")
                        if delta:
                            yielded_any = True
                            yield str(delta)
                elif evt_type == "result":
                    result = evt.get("result") or {}
                    status = result.get("status")
                    if status != "SUCCESS":
                        raise AgyError(
                            f"Antigravity CLI returned status={status}: {result.get('error') or ''}"
                        )
                    if not yielded_any and result.get("response"):
                        yielded_any = True
                        yield str(result["response"]).strip()

            await asyncio.wait_for(proc.wait(), timeout=10)
            if proc.returncode not in (0, None) and not yielded_any:
                stderr_b = await proc.stderr.read() if proc.stderr else b""
                detail = stderr_b.decode("utf-8", errors="replace").strip()
                raise AgyError(f"Antigravity CLI failed (exit {proc.returncode}): {detail[:300]}")
        except TimeoutError:
            raise AgyError(f"Antigravity CLI timed out after {timeout_seconds}s") from None
        finally:
            if proc.returncode is None:
                proc.kill()
                await proc.wait()
