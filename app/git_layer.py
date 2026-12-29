import subprocess
import threading
from pathlib import Path


AUTHOR_NAME = "Creater"
AUTHOR_EMAIL = "creater@noble3.local"


class GitLayer:
    """Debounced git commits for the data directory; it never pushes."""

    def __init__(self, root: Path, debounce_seconds: float = 1.25) -> None:
        self.root = root
        self.debounce_seconds = debounce_seconds
        self._lock = threading.RLock()
        self._timer: threading.Timer | None = None
        self._pending: tuple[str, str, str] | None = None
        root.mkdir(parents=True, exist_ok=True)
        if not self._is_repository():
            self._run("init")
            self._run("config", "user.name", AUTHOR_NAME)
            self._run("config", "user.email", AUTHOR_EMAIL)
            self._run(
                "-c",
                f"user.name={AUTHOR_NAME}",
                "-c",
                f"user.email={AUTHOR_EMAIL}",
                "commit",
                "--allow-empty",
                "--author",
                f"{AUTHOR_NAME} <{AUTHOR_EMAIL}>",
                "-m",
                "creater: initialize data",
            )
        else:
            self._run("config", "user.name", AUTHOR_NAME)
            self._run("config", "user.email", AUTHOR_EMAIL)
        self._exclude_internal()

    def _exclude_internal(self) -> None:
        exclude = self.root / ".git" / "info" / "exclude"
        exclude.parent.mkdir(parents=True, exist_ok=True)
        existing = exclude.read_text(encoding="utf-8") if exclude.exists() else ""
        if ".creater/" not in existing.splitlines():
            separator = "" if not existing or existing.endswith("\n") else "\n"
            exclude.write_text(f"{existing}{separator}.creater/\n", encoding="utf-8")

    def _run(self, *args: str, check: bool = True) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            ["git", "-C", str(self.root), *args],
            text=True,
            capture_output=True,
            check=check,
        )

    def _is_repository(self) -> bool:
        result = subprocess.run(
            ["git", "-C", str(self.root), "rev-parse", "--show-toplevel"],
            text=True,
            capture_output=True,
        )
        return result.returncode == 0 and Path(result.stdout.strip()).resolve() == self.root.resolve()

    def schedule(self, verb: str, identifier: str, node_type: str = "map") -> None:
        with self._lock:
            self._pending = (verb, identifier, node_type)
            if self._timer is not None:
                self._timer.cancel()
            self._timer = threading.Timer(self.debounce_seconds, self._commit_pending)
            self._timer.daemon = True
            self._timer.start()

    def _commit_pending(self) -> None:
        with self._lock:
            pending = self._pending
            self._pending = None
            self._timer = None
        if pending is None:
            return
        verb, identifier, node_type = pending
        with self._lock:
            self._run("add", "-A")
            changed = self._run("diff", "--cached", "--quiet", check=False)
            if changed.returncode == 0:
                return
            self._run(
                "-c",
                f"user.name={AUTHOR_NAME}",
                "-c",
                f"user.email={AUTHOR_EMAIL}",
                "commit",
                "--author",
                f"{AUTHOR_NAME} <{AUTHOR_EMAIL}>",
                "-m",
                f"creater: {verb} {identifier} ({node_type})",
            )

    def flush(self) -> None:
        with self._lock:
            timer = self._timer
            self._timer = None
            if timer is not None:
                timer.cancel()
        self._commit_pending()

    def close(self) -> None:
        self.flush()
