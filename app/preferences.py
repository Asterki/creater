from __future__ import annotations

import json
import os
import re
import shutil
import zipfile
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath
from typing import Any
from urllib.parse import urlparse

from .settings import Settings

PROFILE_RE = re.compile(r"^[A-Za-z0-9._-]+$")
MAX_IMPORT_BYTES = 512 * 1024 * 1024
MAX_IMPORT_FILES = 10_000
SKIP_EXPORT_PARTS = {".git", ".creater"}


class PreferencesError(ValueError):
    pass


def _validate_url(value: Any) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise PreferencesError("Hermes URL must be a string.")
    url = value.strip()
    if not url:
        return None
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise PreferencesError("Hermes URL must be an http(s) URL.")
    if parsed.query or parsed.fragment or parsed.username or parsed.password:
        raise PreferencesError("Hermes URL must not include credentials, query, or fragment.")
    return url.rstrip("/")


def _validate_profile(value: Any) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise PreferencesError("Hermes profile must be a string.")
    profile = value.strip()
    if not profile:
        return None
    if not PROFILE_RE.fullmatch(profile):
        raise PreferencesError("Hermes profile may only contain letters, numbers, dot, dash, and underscore.")
    return profile


def _validate_key(value: Any) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise PreferencesError("Hermes API key must be a string.")
    key = value.strip()
    if not key:
        return None
    if len(key) > 4096 or "\r" in key or "\n" in key:
        raise PreferencesError("Hermes API key is not valid.")
    return key


class Preferences:
    """Live runtime preferences stored outside maps and excluded from data git."""

    def __init__(self, bootstrap_data: Path, defaults: Settings) -> None:
        self.default_data = Path(bootstrap_data).expanduser().resolve()
        self.dir = self.default_data / ".creater"
        self.path = self.dir / "preferences.json"
        self.hermes_url = defaults.hermes_url
        self.hermes_profile = defaults.hermes_profile
        self.hermes_key = defaults.hermes_key
        self.data_path = self.default_data
        self._load()

    def _load(self) -> None:
        try:
            stored = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return
        if not isinstance(stored, dict):
            return
        try:
            if "hermes_url" in stored:
                self.hermes_url = _validate_url(stored["hermes_url"])
            if "hermes_profile" in stored:
                self.hermes_profile = _validate_profile(stored["hermes_profile"])
            if "hermes_key" in stored:
                self.hermes_key = _validate_key(stored["hermes_key"])
        except PreferencesError:
            pass
        stored_data = stored.get("data_path")
        if isinstance(stored_data, str) and stored_data.strip():
            candidate = Path(stored_data).expanduser()
            try:
                candidate = candidate.resolve()
            except OSError:
                return
            if candidate.is_dir():
                self.data_path = candidate

    def public(self) -> dict[str, Any]:
        return {
            "hermes": {
                "url": self.hermes_url,
                "profile": self.hermes_profile,
                "key_set": bool(self.hermes_key),
            },
            "data": {
                "path": str(self.data_path),
                "default_path": str(self.default_data),
            },
        }

    def _settings_for(self, url: str | None, profile: str | None, key: str | None) -> Settings:
        return Settings(
            data=self.data_path,
            port=0,
            mcp_token=None,
            hermes_url=url,
            hermes_key=key,
            hermes_profile=profile,
        )

    def hermes_settings(self) -> Settings:
        return self._settings_for(self.hermes_url, self.hermes_profile, self.hermes_key)

    def hermes_settings_for_test(self, payload: dict[str, Any]) -> Settings:
        if not isinstance(payload, dict):
            raise PreferencesError("Test payload must be an object.")
        unknown = set(payload) - {"url", "profile", "key"}
        if unknown:
            raise PreferencesError(f"Unknown Hermes field: {sorted(unknown)[0]}")
        url = _validate_url(payload["url"]) if "url" in payload else self.hermes_url
        profile = (
            _validate_profile(payload["profile"]) if "profile" in payload else self.hermes_profile
        )
        key = self.hermes_key
        if "key" in payload and payload["key"] not in (None, ""):
            key = _validate_key(payload["key"])
        return self._settings_for(url, profile, key)

    def _write(
        self,
        *,
        url: str | None,
        profile: str | None,
        key: str | None,
        data_path: Path,
    ) -> None:
        self.dir.mkdir(parents=True, exist_ok=True)
        try:
            os.chmod(self.dir, 0o700)
        except OSError:
            pass
        temporary = self.path.with_suffix(".tmp")
        payload = {
            "hermes_url": url,
            "hermes_profile": profile,
            "hermes_key": key,
            "data_path": str(data_path),
        }
        temporary.write_text(json.dumps(payload, indent=2), encoding="utf-8")
        os.chmod(temporary, 0o600)
        temporary.replace(self.path)

    def apply_patch(self, payload: Any, store: Any) -> dict[str, Any]:
        if not isinstance(payload, dict):
            raise PreferencesError("Settings payload must be an object.")
        unknown = set(payload) - {"hermes", "data"}
        if unknown:
            raise PreferencesError(f"Unknown settings field: {sorted(unknown)[0]}")

        url, profile, key = self.hermes_url, self.hermes_profile, self.hermes_key
        if "hermes" in payload:
            hermes = payload["hermes"]
            if not isinstance(hermes, dict):
                raise PreferencesError("Hermes settings must be an object.")
            unknown = set(hermes) - {"url", "profile", "key"}
            if unknown:
                raise PreferencesError(f"Unknown Hermes field: {sorted(unknown)[0]}")
            if "url" in hermes:
                url = _validate_url(hermes["url"])
            if "profile" in hermes:
                profile = _validate_profile(hermes["profile"])
            if "key" in hermes:
                key = _validate_key(hermes["key"])

        data_path = self.data_path
        if "data" in payload:
            data = payload["data"]
            if not isinstance(data, dict):
                raise PreferencesError("Data settings must be an object.")
            unknown = set(data) - {"path"}
            if unknown:
                raise PreferencesError(f"Unknown data field: {sorted(unknown)[0]}")
            raw_path = data.get("path")
            if not isinstance(raw_path, str) or not raw_path.strip():
                raise PreferencesError("Data folder path must not be empty.")
            data_path = Path(raw_path).expanduser().resolve()

        old_root = store.root
        changed_data = data_path != old_root
        if changed_data:
            store.switch_root(data_path)
        try:
            self._write(url=url, profile=profile, key=key, data_path=data_path)
        except Exception:
            if changed_data:
                store.switch_root(old_root)
            raise
        self.hermes_url = url
        self.hermes_profile = profile
        self.hermes_key = key
        self.data_path = data_path
        return self.public()


def export_archive(root: Path) -> bytes:
    import io

    root = Path(root).resolve()
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(root.rglob("*")):
            if not path.is_file() or path.is_symlink():
                continue
            relative = path.relative_to(root)
            if any(part in SKIP_EXPORT_PARTS for part in relative.parts):
                continue
            archive.write(path, relative.as_posix())
    return buffer.getvalue()


def import_archive(payload: bytes, imports_dir: Path) -> Path:
    import io

    if not payload:
        raise PreferencesError("Upload a zip of a Creater data folder.")
    if len(payload) > MAX_IMPORT_BYTES:
        raise PreferencesError("Import is too large.")
    try:
        archive = zipfile.ZipFile(io.BytesIO(payload))
    except zipfile.BadZipFile as exc:
        raise PreferencesError("Import file is not a valid zip.") from exc
    with archive:
        entries = archive.infolist()
        if len(entries) > MAX_IMPORT_FILES:
            raise PreferencesError("Import contains too many files.")
        total = 0
        safe: list[tuple[zipfile.ZipInfo, PurePosixPath]] = []
        for info in entries:
            name = info.filename
            if "\\" in name:
                raise PreferencesError("Import contains an unsafe path.")
            relative = PurePosixPath(name)
            if relative.is_absolute() or ".." in relative.parts:
                raise PreferencesError("Import contains an unsafe path.")
            if info.is_dir():
                continue
            if any(part in SKIP_EXPORT_PARTS for part in relative.parts):
                continue
            total += info.file_size
            if total > MAX_IMPORT_BYTES:
                raise PreferencesError("Import is too large.")
            safe.append((info, relative))
        imports_dir.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
        destination = imports_dir / f"import-{stamp}"
        suffix = 2
        while destination.exists():
            destination = imports_dir / f"import-{stamp}-{suffix}"
            suffix += 1
        destination.mkdir(parents=True)
        try:
            for info, relative in safe:
                target = destination.joinpath(*relative.parts)
                target.parent.mkdir(parents=True, exist_ok=True)
                with archive.open(info) as source, target.open("wb") as output:
                    shutil.copyfileobj(source, output)
        except Exception as exc:
            shutil.rmtree(destination, ignore_errors=True)
            if isinstance(exc, PreferencesError):
                raise
            raise PreferencesError("Could not extract import.") from exc
    return destination
