from __future__ import annotations

import json
import random
import re
import secrets
import string
import tempfile
import threading
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

ATTACHMENT_EXTENSIONS = {
    ".png",
    ".jpg",
    ".jpeg",
    ".webp",
    ".gif",
    ".svg",
    ".pdf",
    ".txt",
    ".md",
    ".json",
    ".mp3",
    ".webm",
    ".wav",
    ".m4a",
}
MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024
MAX_ATTACHMENT_FILENAME_LENGTH = 200
ATTACHMENT_STORED_PATTERN = re.compile(
    r"^(?P<stem>[A-Za-z0-9._-]+)-(?P<token>[0-9a-f]{8})(?P<ext>\.[a-z0-9]+)$"
)

import frontmatter
import yaml

from .git_layer import GitLayer


MAP_STATUSES = {"shaping", "parked", "committed", "archived"}
NODE_TYPES = {"idea", "concept", "question", "decision", "evidence", "branch", "brief", "project"}
NODE_STATUSES = {"active", "answered", "parked", "rejected", "committed"}
NODE_COLORS = {"neutral", "green", "blue", "purple", "amber", "red"}
NODE_ICONS = {
    "default",
    "lightbulb",
    "question",
    "decision",
    "evidence",
    "branch",
    "star",
    "flag",
}
SYNTHESIS_STYLES = {"brief", "outline", "decision-memo", "research-summary"}
_SYNTHESIS_LABELS = {
    "brief": "Brief",
    "outline": "Outline",
    "decision-memo": "Decision memo",
    "research-summary": "Research summary",
}
LINK_RELS = {
    "leads-to",
    "depends-on",
    "blocks",
    "supports",
    "answers",
    "source-of",
    "opposes",
    "assumes",
    "alternative",
    "questions",
    "related",
}
BASE36 = string.digits + string.ascii_lowercase
MAX_NODE_TAGS = 12
MAX_NODE_TAG_LENGTH = 32
MAX_RELATED_LIMIT = 50
MAX_REDISCOVERY_LIMIT = 20
RELATED_STOPWORDS = frozenset(
    {
        "the", "and", "for", "with", "that", "this", "from", "into", "are",
        "was", "were", "has", "have", "had", "not", "but", "you", "your",
        "our", "their", "its", "they", "them", "can", "will", "would", "could",
        "should", "about", "over", "under", "than", "then", "when", "where",
        "which", "who", "what", "how", "why", "also", "more", "most", "some",
        "such", "only", "just", "very", "all", "any", "each", "both", "same",
        "use", "used", "using", "via", "per", "off", "out", "yet",
    }
)
_WORD_PATTERN = re.compile(r"[^\W_]+", re.UNICODE)


def _tokens(text: str) -> set[str]:
    return {
        word
        for word in _WORD_PATTERN.findall(text.casefold())
        if len(word) >= 3 and word not in RELATED_STOPWORDS
    }

MAP_KEYS = ("id", "title", "status", "created", "updated", "tags", "outcome")
MAX_OUTCOME_LENGTH = 20000
MAX_SNAPSHOT_LABEL_LENGTH = 120
MAX_UNDO_STATES = 20
COMPARE_FIELDS = ("title", "body", "type", "status", "tags", "color", "icon", "parent", "edges", "pos")
SNAPSHOT_ID_PATTERN = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]*")
PACKAGE_KEYS = ("package", "title", "generated", "status")
NODE_KEYS = (
    "id",
    "map",
    "type",
    "status",
    "title",
    "parent",
    "edges",
    "draft",
    "created",
    "updated",
    "pos",
    "answered_at",
    "rejected_reason",
    "tags",
    "color",
    "icon",
)


class StoreError(ValueError):
    pass


class NotFound(StoreError):
    pass


class AttachmentTooLarge(StoreError):
    pass


def _sanitize_attachment_filename(filename: Any) -> tuple[str, str]:
    if not isinstance(filename, str) or not filename:
        raise StoreError("filename must not be empty")
    if len(filename) > MAX_ATTACHMENT_FILENAME_LENGTH:
        raise StoreError(f"filename must be at most {MAX_ATTACHMENT_FILENAME_LENGTH} characters")
    if not filename.isascii():
        raise StoreError("filename must contain only ASCII characters")
    if any(ord(char) < 32 or ord(char) == 127 for char in filename):
        raise StoreError("filename must not contain control characters")
    if "/" in filename or "\\" in filename or ".." in filename:
        raise StoreError("filename must not contain path separators or traversal")
    suffix = Path(filename).suffix
    extension = suffix.lower()
    if extension not in ATTACHMENT_EXTENSIONS:
        raise StoreError(f"unsupported attachment type: {extension or '(none)'}")
    stem = filename[: -len(suffix)]
    stem = re.sub(r"[^A-Za-z0-9._-]", "-", stem)
    stem = re.sub(r"-+", "-", stem).strip("-.")
    if not stem:
        raise StoreError("filename must contain at least one letter or number")
    return f"{stem}{extension}", extension


def attachment_display_name(stored_name: str) -> str:
    match = ATTACHMENT_STORED_PATTERN.fullmatch(stored_name)
    if not match or ".." in stored_name:
        raise NotFound(f"attachment not found: {stored_name}")
    return f"{match.group('stem')}{match.group('ext')}"


def now() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def _snapshot_timestamp() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")


def _snapshot_sort_key(snapshot_id: str) -> tuple[str, int]:
    base, separator, suffix = snapshot_id.rpartition("-")
    if separator and suffix.isdigit():
        return base, int(suffix)
    return snapshot_id, 0


def slugify(title: str) -> str:
    normalized = unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-z0-9]+", "-", normalized.lower()).strip("-")
    if not slug:
        raise StoreError("title must contain at least one letter or number")
    return slug


def _ordered(metadata: dict[str, Any], keys: tuple[str, ...]) -> dict[str, Any]:
    return {key: metadata[key] for key in keys}


def _render(metadata: dict[str, Any], body: str, keys: tuple[str, ...]) -> str:
    header = yaml.safe_dump(
        _ordered(metadata, keys),
        allow_unicode=True,
        sort_keys=False,
        default_flow_style=False,
        width=1000,
    )
    return f"---\n{header}---\n\n{body}"


def _read(path: Path) -> tuple[dict[str, Any], str]:
    try:
        post = frontmatter.loads(path.read_text(encoding="utf-8"))
    except (OSError, yaml.YAMLError) as exc:
        raise StoreError(f"cannot read {path.name}: {exc}") from exc
    return dict(post.metadata), post.content


def _atomic_write(path: Path, contents: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary: str | None = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w", encoding="utf-8", newline="", dir=path.parent, prefix=f".{path.name}.", delete=False
        ) as handle:
            temporary = handle.name
            handle.write(contents)
            handle.flush()
        Path(temporary).replace(path)
    finally:
        if temporary is not None:
            Path(temporary).unlink(missing_ok=True)


def _atomic_write_bytes(path: Path, contents: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary: str | None = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="wb", dir=path.parent, prefix=f".{path.name}.", delete=False
        ) as handle:
            temporary = handle.name
            handle.write(contents)
            handle.flush()
        Path(temporary).replace(path)
    finally:
        if temporary is not None:
            Path(temporary).unlink(missing_ok=True)


def _node_tags(raw: Any, *, strict: bool) -> list[str]:
    if raw is None:
        return []
    if not isinstance(raw, list):
        if strict:
            raise StoreError("tags must be a list of strings")
        return []
    tags: list[str] = []
    seen: set[str] = set()
    for value in raw:
        if not isinstance(value, str):
            if strict:
                raise StoreError("tags must be a list of strings")
            continue
        tag = value.strip()
        if not tag:
            continue
        if len(tag) > MAX_NODE_TAG_LENGTH:
            if strict:
                raise StoreError(f"tags must be at most {MAX_NODE_TAG_LENGTH} characters")
            tag = tag[:MAX_NODE_TAG_LENGTH].strip()
        if not tag or tag in seen:
            continue
        seen.add(tag)
        tags.append(tag)
    if len(tags) > MAX_NODE_TAGS:
        if strict:
            raise StoreError(f"nodes may have at most {MAX_NODE_TAGS} tags")
        tags = tags[:MAX_NODE_TAGS]
    return tags


def _node_option(
    raw: Any, allowed: set[str], default: str, field: str, *, strict: bool
) -> str:
    if raw is None:
        return default
    if not isinstance(raw, str) or raw not in allowed:
        if strict:
            raise StoreError(f"invalid node {field}: {raw}")
        return default
    return raw


def _node_from_metadata(metadata: dict[str, Any], body: str) -> dict[str, Any]:
    node = {key: metadata.get(key) for key in NODE_KEYS}
    node["tags"] = _node_tags(node.get("tags"), strict=False)
    node["color"] = _node_option(
        node.get("color"), NODE_COLORS, "neutral", "color", strict=False
    )
    node["icon"] = _node_option(
        node.get("icon"), NODE_ICONS, "default", "icon", strict=False
    )
    node["body"] = body
    return node


def _clone_node(
    node: dict[str, Any],
    map_id: str,
    node_id: str,
    id_map: dict[str, str],
    timestamp: str,
) -> dict[str, Any]:
    parent = node.get("parent")
    pos = node.get("pos")
    cloned = dict(node)
    cloned.update(
        id=node_id,
        map=map_id,
        parent=id_map[parent] if parent is not None else None,
        edges=[{"to": id_map[edge["to"]], "rel": edge["rel"]} for edge in node["edges"]],
        created=timestamp,
        updated=timestamp,
        pos=list(pos) if isinstance(pos, list) else None,
        tags=list(node["tags"]),
    )
    return cloned


def _summary(node: dict[str, Any]) -> dict[str, Any]:
    summary = {
        key: node[key]
        for key in (
            "id",
            "map",
            "type",
            "status",
            "title",
            "parent",
            "edges",
            "draft",
            "pos",
            "answered_at",
            "rejected_reason",
            "tags",
            "color",
            "icon",
        )
    }
    summary["snippet"] = _inline_summary(str(node.get("body", "")))[:160]
    return summary


def _health_entry(node: dict[str, Any]) -> dict[str, Any]:
    summary = _summary(node)
    return {key: summary[key] for key in ("id", "title", "type", "status", "snippet")}


def _brief_section(body: str, names: set[str]) -> str:
    lines = body.splitlines()
    heading_re = re.compile(r"^(#{1,6})\s+(.*?)\s*#*\s*$")
    start = None
    level = 0
    for index, line in enumerate(lines):
        match = heading_re.match(line)
        if not match:
            continue
        title = re.sub(r"[*_:]+", "", match.group(2)).strip().lower()
        if title in names:
            start = index + 1
            level = len(match.group(1))
            break
    if start is None:
        return ""
    collected: list[str] = []
    for line in lines[start:]:
        match = heading_re.match(line)
        if match and len(match.group(1)) <= level:
            break
        collected.append(line)
    return "\n".join(collected).strip()


def _inline_summary(text: str) -> str:
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    for line in lines:
        if re.match(r"^#{1,6}\s+", line):
            continue
        cleaned = re.sub(r"^(?:[-*+]|\d+\.)\s+", "", line)
        cleaned = re.sub(r"\s+", " ", cleaned).strip()
        if cleaned:
            return cleaned
    for line in lines:
        cleaned = re.sub(r"^#{1,6}\s+", "", line)
        cleaned = re.sub(r"\s+", " ", cleaned).strip()
        if cleaned:
            return cleaned
    return ""


def _acceptance_criteria(section: str) -> list[str]:
    criteria: list[str] = []
    for line in section.splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        match = re.match(r"^(?:[-*+]|\d+\.)\s+(?:\[[ xX]\]\s+)?(.*)$", stripped)
        text = match.group(1) if match else stripped
        text = text.strip()
        if text:
            criteria.append(text)
    return criteria


def _package_tree_lines(nodes: list[dict[str, Any]], center_id: str) -> list[str]:
    by_id = {node["id"]: node for node in nodes}
    children: dict[str, list[dict[str, Any]]] = {}
    for node in sorted(nodes, key=lambda item: item["id"]):
        parent = node.get("parent")
        if parent in by_id:
            children.setdefault(parent, []).append(node)
    lines: list[str] = []

    def walk(node_id: str, depth: int) -> None:
        node = by_id[node_id]
        title = " ".join(str(node["title"]).split())
        suffix = f" [{node['status']}]" if node["status"] != "active" else ""
        lines.append(f"{'  ' * depth}- {title} ({node_id}){suffix}")
        for child in children.get(node_id, []):
            walk(child["id"], depth + 1)

    walk(center_id, 0)
    return lines


def _package_link_lines(nodes: list[dict[str, Any]]) -> list[str]:
    by_id = {node["id"]: node for node in nodes}
    lines: list[str] = []
    for node in sorted(nodes, key=lambda item: item["id"]):
        for edge in sorted(node["edges"], key=lambda item: (item["rel"], item["to"])):
            target = by_id.get(edge["to"])
            if target is None:
                continue
            source_title = " ".join(str(node["title"]).split())
            target_title = " ".join(str(target["title"]).split())
            lines.append(
                f"- {source_title} ({node['id']}) —{edge['rel']}→ {target_title} ({edge['to']})"
            )
    return lines


def _synthesis_inline(value: Any) -> str:
    return " ".join(str(value).split())


def _synthesis_list_title(value: Any) -> str:
    return re.sub(r"^(#{1,6})(?=\s|$)", lambda match: f"\\{match.group(1)}", _synthesis_inline(value))


def _neutralize_headings(text: str) -> str:
    lines = []
    for line in str(text).splitlines():
        match = re.match(r"^(\s*)(#{1,6})(?=\s|$)", line)
        if match:
            line = f"{match.group(1)}\\{match.group(2)}{line[match.end():]}"
        lines.append(line)
    return "\n".join(lines)


def _synthesis_source_lines(nodes: list[dict[str, Any]]) -> list[str]:
    return [
        f"- `{node['id']}` — {_synthesis_inline(node['title'])}"
        for node in nodes
    ]


def _synthesis_node_line(node: dict[str, Any]) -> str:
    snippet = _inline_summary(str(node.get("body", ""))) or "No detail recorded."
    status = f" [{node['status']}]" if node["status"] != "active" else ""
    return f"- **{_synthesis_inline(node['title'])}** (`{node['id']}`){status} — {snippet}"


def _synthesis_bullets(nodes: list[dict[str, Any]]) -> str:
    return "\n".join(_synthesis_node_line(node) for node in nodes) or "_None._"


def _synthesis_document(metadata: dict[str, Any], style: str, sections: list[tuple[str, str]]) -> str:
    heading = f"# {_synthesis_inline(metadata['title'])} — {_SYNTHESIS_LABELS[style]}"
    parts = [heading]
    for title, content in sections:
        parts.append(f"## {title}\n{content}")
    return "\n\n".join(parts) + "\n"


def _synthesis_sources_section(nodes: list[dict[str, Any]]) -> tuple[str, str]:
    return "Sources", "\n".join(_synthesis_source_lines(nodes))


def _render_synthesis_brief(
    metadata: dict[str, Any], map_body: str, nodes: list[dict[str, Any]]
) -> str:
    context = [node for node in nodes if node["type"] not in {"question", "decision", "evidence"}]
    questions = [node for node in nodes if node["type"] == "question"]
    decisions = [node for node in nodes if node["type"] == "decision"]
    evidence = [node for node in nodes if node["type"] == "evidence"]
    return _synthesis_document(
        metadata,
        "brief",
        [
            ("Summary", _synthesis_bullets(context)),
            ("Open questions", _synthesis_bullets(questions)),
            ("Decisions", _synthesis_bullets(decisions)),
            ("Evidence", _synthesis_bullets(evidence)),
            _synthesis_sources_section(nodes),
        ],
    )


def _render_synthesis_outline(
    metadata: dict[str, Any], map_body: str, nodes: list[dict[str, Any]]
) -> str:
    by_id = {node["id"]: node for node in nodes}
    roots: list[dict[str, Any]] = []
    children: dict[str, list[dict[str, Any]]] = {}
    for node in nodes:
        parent = node.get("parent")
        if parent in by_id:
            children.setdefault(parent, []).append(node)
        else:
            roots.append(node)
    lines: list[str] = []

    def walk(node: dict[str, Any], depth: int) -> None:
        status = f" [{node['status']}]" if node["status"] != "active" else ""
        title = _synthesis_list_title(node["title"])
        lines.append(f"{'  ' * depth}- {title} ({node['id']}){status}")
        for child in children.get(node["id"], []):
            walk(child, depth + 1)

    for root in roots:
        walk(root, 0)
    return _synthesis_document(
        metadata,
        "outline",
        [
            ("Outline", "\n".join(lines)),
            _synthesis_sources_section(nodes),
        ],
    )


def _render_synthesis_decision_memo(
    metadata: dict[str, Any], map_body: str, nodes: list[dict[str, Any]]
) -> str:
    seed = map_body.partition("## Seed\n\n")[2]
    if seed.endswith("\n"):
        seed = seed[:-1]
    situation_parts = []
    seed_text = seed.strip()
    if seed_text:
        situation_parts.append(_neutralize_headings(seed_text))
    context = [node for node in nodes if node["type"] not in {"question", "decision", "evidence"}]
    if context:
        situation_parts.append(_synthesis_bullets(context))
    situation = "\n\n".join(situation_parts) or "_No situation recorded._"
    decisions = [node for node in nodes if node["type"] == "decision"]
    evidence = [node for node in nodes if node["type"] == "evidence"]
    questions = [node for node in nodes if node["type"] == "question"]
    return _synthesis_document(
        metadata,
        "decision-memo",
        [
            ("Situation", situation),
            ("Decisions", _synthesis_bullets(decisions)),
            ("Evidence", _synthesis_bullets(evidence)),
            ("Open questions", _synthesis_bullets(questions)),
            _synthesis_sources_section(nodes),
        ],
    )


def _render_synthesis_research_summary(
    metadata: dict[str, Any], map_body: str, nodes: list[dict[str, Any]]
) -> str:
    findings = [node for node in nodes if node["type"] not in {"question", "decision"}]
    questions = [node for node in nodes if node["type"] == "question"]
    unresolved = [
        node for node in questions if node["status"] in {"active", "parked"}
    ]
    next_steps = [
        f"- Resolve: **{_synthesis_inline(node['title'])}** (`{node['id']}`)"
        for node in unresolved
    ]
    return _synthesis_document(
        metadata,
        "research-summary",
        [
            ("Findings and evidence", _synthesis_bullets(findings)),
            ("Open questions", _synthesis_bullets(questions)),
            ("Next steps", "\n".join(next_steps) or "_None._"),
            _synthesis_sources_section(nodes),
        ],
    )


_SYNTHESIS_RENDERERS = {
    "brief": _render_synthesis_brief,
    "outline": _render_synthesis_outline,
    "decision-memo": _render_synthesis_decision_memo,
    "research-summary": _render_synthesis_research_summary,
}


class Store:
    def __init__(
        self,
        data_dir: str | Path,
        *,
        git: GitLayer | None = None,
        event_callback: Callable[[str, dict[str, str]], None] | None = None,
    ) -> None:
        self.root = Path(data_dir).expanduser().resolve()
        self.maps_dir = self.root / "maps"
        self.packages_dir = self.root / "packages"
        self.maps_dir.mkdir(parents=True, exist_ok=True)
        self.git = git or GitLayer(self.root)
        self.event_callback = event_callback
        self._lock = threading.RLock()
        self._undo: dict[str, list[dict[str, Any]]] = {}
        self._redo: dict[str, list[dict[str, Any]]] = {}

    def switch_root(self, data_dir: str | Path) -> None:
        new_root = Path(data_dir).expanduser().resolve()
        if not new_root.exists():
            raise StoreError("Data folder does not exist.")
        if not new_root.is_dir():
            raise StoreError("Data path is not a folder.")
        with self._lock:
            if new_root == self.root:
                self._undo.clear()
                self._redo.clear()
                return
            if any(new_root.iterdir()) and not (new_root / "maps").is_dir() and not (
                new_root / ".git"
            ).exists():
                raise StoreError("That folder does not look like a Creater data folder.")
            old_root = self.root
            old_maps = self.maps_dir
            old_packages = self.packages_dir
            old_git = self.git
            if old_git is not None:
                old_git.close()
            self.root = new_root
            self.maps_dir = new_root / "maps"
            self.packages_dir = new_root / "packages"
            try:
                self.maps_dir.mkdir(parents=True, exist_ok=True)
                self.packages_dir.mkdir(parents=True, exist_ok=True)
                self.git = GitLayer(new_root)
            except Exception as exc:
                self.root = old_root
                self.maps_dir = old_maps
                self.packages_dir = old_packages
                self.git = GitLayer(old_root)
                raise StoreError(f"Could not use data folder: {exc}") from exc
            self._undo.clear()
            self._redo.clear()

    def _emit(self, name: str, **data: str) -> None:
        if self.event_callback:
            self.event_callback(name, data)

    def _map_path(self, map_id: str) -> Path:
        if not isinstance(map_id, str) or not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", map_id):
            raise NotFound(f"map not found: {map_id}")
        path = self.maps_dir / map_id / "map.md"
        if not path.is_file():
            raise NotFound(f"map not found: {map_id}")
        return path

    def _snapshot_dir(self, map_id: str) -> Path:
        self._map_path(map_id)
        return self.maps_dir / map_id / "snapshots"

    def _validate_snapshot_id(self, snapshot_id: str) -> None:
        if (
            not isinstance(snapshot_id, str)
            or not SNAPSHOT_ID_PATTERN.fullmatch(snapshot_id)
            or ".." in snapshot_id
        ):
            raise NotFound(f"snapshot not found: {snapshot_id}")

    def _validate_state_parts(
        self,
        map_id: str,
        metadata: Any,
        seed: Any,
        nodes: Any,
        invalid: StoreError,
    ) -> tuple[dict[str, Any], str, list[dict[str, Any]]]:
        if not isinstance(metadata, dict) or set(metadata) != set(MAP_KEYS):
            raise invalid
        if metadata.get("id") != map_id:
            raise invalid
        if not isinstance(metadata.get("title"), str) or not metadata["title"].strip():
            raise invalid
        if metadata.get("status") not in MAP_STATUSES:
            raise invalid
        if not isinstance(metadata.get("outcome"), str):
            raise invalid
        if not isinstance(metadata.get("created"), str) or not isinstance(metadata.get("updated"), str):
            raise invalid
        tags = metadata.get("tags")
        if not isinstance(tags, list) or not all(isinstance(tag, str) for tag in tags):
            raise invalid
        if not isinstance(seed, str):
            raise invalid
        if not isinstance(nodes, list):
            raise invalid
        node_keys = {*NODE_KEYS, "body"}
        for node in nodes:
            if not isinstance(node, dict):
                raise invalid
            node["color"] = _node_option(
                node.get("color"), NODE_COLORS, "neutral", "color", strict=False
            )
            node["icon"] = _node_option(
                node.get("icon"), NODE_ICONS, "default", "icon", strict=False
            )
            if set(node) != node_keys:
                raise invalid
            node_id = node.get("id")
            if not isinstance(node_id, str) or not re.fullmatch(r"n-[0-9a-z]{6}", node_id):
                raise invalid
            if not isinstance(node.get("body"), str) or node.get("map") != map_id:
                raise invalid
        try:
            self._validate_graph(map_id, nodes)
        except StoreError as exc:
            raise invalid from exc
        return metadata, seed, nodes

    def _validate_state(
        self, map_id: str, state: Any
    ) -> tuple[dict[str, Any], str, list[dict[str, Any]]]:
        invalid = StoreError("invalid state")
        if not isinstance(state, dict) or set(state) != {"map", "seed", "nodes"}:
            raise invalid
        return self._validate_state_parts(
            map_id, state["map"], state["seed"], state["nodes"], invalid
        )

    def _validate_snapshot_payload(
        self, map_id: str, snapshot_id: str, payload: Any
    ) -> tuple[dict[str, Any], dict[str, Any], str, list[dict[str, Any]]]:
        invalid = StoreError(f"invalid snapshot: {snapshot_id}")
        if not isinstance(payload, dict) or set(payload) != {"snapshot", "map", "seed", "nodes"}:
            raise invalid
        snapshot = payload["snapshot"]
        if not isinstance(snapshot, dict) or set(snapshot) != {
            "id", "label", "created", "node_count",
        }:
            raise invalid
        if snapshot.get("id") != snapshot_id:
            raise invalid
        if not isinstance(snapshot.get("label"), str) or not isinstance(snapshot.get("created"), str):
            raise invalid
        count = snapshot.get("node_count")
        if not isinstance(count, int) or isinstance(count, bool):
            raise invalid
        nodes = payload["nodes"]
        if not isinstance(nodes, list) or len(nodes) != count:
            raise invalid
        metadata, seed, nodes = self._validate_state_parts(
            map_id, payload["map"], payload["seed"], nodes, invalid
        )
        return snapshot, metadata, seed, nodes

    def _capture_state(self, map_id: str) -> dict[str, Any]:
        metadata, body = self._read_map(map_id)
        nodes = self._read_nodes(map_id)
        seed = body.partition("## Seed\n\n")[2]
        if seed.endswith("\n"):
            seed = seed[:-1]
        return {"map": metadata, "seed": seed, "nodes": nodes}

    def _append_state(
        self, stacks: dict[str, list[dict[str, Any]]], map_id: str, state: dict[str, Any]
    ) -> None:
        stack = stacks.setdefault(map_id, [])
        stack.append(state)
        if len(stack) > MAX_UNDO_STATES:
            del stack[: len(stack) - MAX_UNDO_STATES]

    def _push_undo(self, map_id: str) -> None:
        state = self._capture_state(map_id)
        self._append_state(self._undo, map_id, state)
        self._redo.pop(map_id, None)

    def _load_snapshot(
        self, map_id: str, snapshot_id: str
    ) -> tuple[dict[str, Any], dict[str, Any], str, list[dict[str, Any]]]:
        directory = self._snapshot_dir(map_id)
        self._validate_snapshot_id(snapshot_id)
        path = directory / f"{snapshot_id}.json"
        if not path.is_file():
            raise NotFound(f"snapshot not found: {snapshot_id}")
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            raise StoreError(f"cannot read snapshot: {snapshot_id}") from exc
        return self._validate_snapshot_payload(map_id, snapshot_id, payload)

    def _restore_state(
        self, map_id: str, state: dict[str, Any], *, verb: str
    ) -> dict[str, Any]:
        metadata, seed, nodes = self._validate_state(map_id, state)
        restored_metadata = dict(metadata)
        restored_metadata["updated"] = now()
        body = f"## Seed\n\n{seed}\n"
        self._write_map(restored_metadata, body)
        nodes_dir = self.maps_dir / map_id / "nodes"
        nodes_dir.mkdir(parents=True, exist_ok=True)
        kept_ids: set[str] = set()
        for node in nodes:
            self._write_node(node)
            kept_ids.add(node["id"])
        for existing in nodes_dir.glob("n-*.md"):
            if existing.stem not in kept_ids:
                existing.unlink()
        self._record(verb, map_id)
        self._emit("map_changed", map_id=map_id)
        return self._map_record(map_id, restored_metadata, body, nodes)

    def create_snapshot(self, map_id: str, label: str | None = None) -> dict[str, Any]:
        if label is not None and not isinstance(label, str):
            raise StoreError("label must be a string")
        normalized = (label or "").strip() or "Checkpoint"
        if len(normalized) > MAX_SNAPSHOT_LABEL_LENGTH:
            raise StoreError(f"label must be at most {MAX_SNAPSHOT_LABEL_LENGTH} characters")
        with self._lock:
            state = self._capture_state(map_id)
            metadata = state["map"]
            nodes = state["nodes"]
            self._validate_graph(map_id, nodes)
            directory = self._snapshot_dir(map_id)
            directory.mkdir(parents=True, exist_ok=True)
            base = _snapshot_timestamp()
            snapshot_id = base
            suffix = 2
            while (directory / f"{snapshot_id}.json").exists():
                snapshot_id = f"{base}-{suffix}"
                suffix += 1
            snapshot = {
                "id": snapshot_id,
                "label": normalized,
                "created": now(),
                "node_count": len(nodes),
            }
            payload = {"snapshot": snapshot, **state}
            _atomic_write(
                directory / f"{snapshot_id}.json",
                json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
            )
            return snapshot

    def list_snapshots(self, map_id: str) -> list[dict[str, Any]]:
        with self._lock:
            directory = self._snapshot_dir(map_id)
            if not directory.exists():
                return []
            snapshots: list[dict[str, Any]] = []
            for path in directory.glob("*.json"):
                snapshot_id = path.stem
                if (
                    not SNAPSHOT_ID_PATTERN.fullmatch(snapshot_id)
                    or ".." in snapshot_id
                ):
                    continue
                try:
                    payload = json.loads(path.read_text(encoding="utf-8"))
                    snapshot, _, _, _ = self._validate_snapshot_payload(
                        map_id, snapshot_id, payload
                    )
                except (OSError, ValueError, StoreError):
                    continue
                snapshots.append(snapshot)
            snapshots.sort(key=lambda item: _snapshot_sort_key(item["id"]), reverse=True)
            return snapshots

    def restore_snapshot(self, map_id: str, snapshot_id: str) -> dict[str, Any]:
        with self._lock:
            _, metadata, seed, nodes = self._load_snapshot(map_id, snapshot_id)
            self._push_undo(map_id)
            return self._restore_state(
                map_id, {"map": metadata, "seed": seed, "nodes": nodes}, verb="restore"
            )

    def compare_snapshot(self, map_id: str, snapshot_id: str) -> dict[str, Any]:
        with self._lock:
            _, _, _, snapshot_nodes = self._load_snapshot(map_id, snapshot_id)
            self._read_map(map_id)
            current_nodes = self._read_nodes(map_id)
            self._validate_graph(map_id, current_nodes)
            old_by_id = {node["id"]: node for node in snapshot_nodes}
            new_by_id = {node["id"]: node for node in current_nodes}
            added = [
                new_by_id[node_id]
                for node_id in sorted(set(new_by_id) - set(old_by_id))
            ]
            removed = [
                old_by_id[node_id]
                for node_id in sorted(set(old_by_id) - set(new_by_id))
            ]
            changed: list[dict[str, Any]] = []
            for node_id in sorted(set(old_by_id) & set(new_by_id)):
                old = old_by_id[node_id]
                new = new_by_id[node_id]
                fields: list[str] = []
                for field in COMPARE_FIELDS:
                    if field == "tags":
                        different = sorted(old.get("tags") or []) != sorted(
                            new.get("tags") or []
                        )
                    elif field == "edges":
                        old_edges = sorted(
                            (edge["to"], edge["rel"]) for edge in old.get("edges") or []
                        )
                        new_edges = sorted(
                            (edge["to"], edge["rel"]) for edge in new.get("edges") or []
                        )
                        different = old_edges != new_edges
                    else:
                        different = old.get(field) != new.get(field)
                    if different:
                        fields.append(field)
                if fields:
                    changed.append(
                        {"id": node_id, "title": new["title"], "fields": fields}
                    )
            return {"added": added, "removed": removed, "changed": changed}

    def undo(self, map_id: str) -> dict[str, Any]:
        with self._lock:
            self._map_path(map_id)
            stack = self._undo.get(map_id)
            if not stack:
                raise StoreError("Nothing to undo")
            target = stack[-1]
            self._validate_state(map_id, target)
            current = self._capture_state(map_id)
            stack.pop()
            self._append_state(self._redo, map_id, current)
            return self._restore_state(map_id, target, verb="undo")

    def redo(self, map_id: str) -> dict[str, Any]:
        with self._lock:
            self._map_path(map_id)
            stack = self._redo.get(map_id)
            if not stack:
                raise StoreError("Nothing to redo")
            target = stack[-1]
            self._validate_state(map_id, target)
            current = self._capture_state(map_id)
            stack.pop()
            self._append_state(self._undo, map_id, current)
            return self._restore_state(map_id, target, verb="redo")

    def _read_map(self, map_id: str) -> tuple[dict[str, Any], str]:
        metadata, body = _read(self._map_path(map_id))
        if metadata.get("id") != map_id:
            raise StoreError(f"map id mismatch in {map_id}/map.md")
        if not isinstance(metadata.get("status"), str) or metadata["status"] not in MAP_STATUSES:
            raise StoreError(f"invalid map status: {metadata.get('status')}")
        outcome = metadata.get("outcome")
        if outcome is None:
            metadata["outcome"] = ""
        elif not isinstance(outcome, str):
            raise StoreError("map outcome must be a string")
        return metadata, body

    def _read_nodes(self, map_id: str) -> list[dict[str, Any]]:
        directory = self.maps_dir / map_id / "nodes"
        if not directory.exists():
            return []
        nodes: list[dict[str, Any]] = []
        for path in sorted(directory.glob("n-*.md")):
            metadata, body = _read(path)
            node = _node_from_metadata(metadata, body)
            if node["id"] != path.stem or node["map"] != map_id:
                raise StoreError(f"node identity mismatch in {path}")
            nodes.append(node)
        return nodes

    def _write_map(self, metadata: dict[str, Any], body: str) -> None:
        _atomic_write(
            self.maps_dir / metadata["id"] / "map.md",
            _render(metadata, body, MAP_KEYS),
        )

    def _write_node(self, node: dict[str, Any]) -> None:
        _atomic_write(
            self.maps_dir / node["map"] / "nodes" / f"{node['id']}.md",
            _render(node, node["body"], NODE_KEYS),
        )

    def _touch_map(self, map_id: str) -> None:
        metadata, body = self._read_map(map_id)
        metadata["updated"] = now()
        self._write_map(metadata, body)

    def _record(self, verb: str, identifier: str, node_type: str = "map") -> None:
        self.git.schedule(verb, identifier, node_type)

    def _validate_node(self, node: dict[str, Any]) -> None:
        if not isinstance(node.get("type"), str) or node["type"] not in NODE_TYPES:
            raise StoreError(f"invalid node type: {node.get('type')}")
        if not isinstance(node.get("status"), str) or node["status"] not in NODE_STATUSES:
            raise StoreError(f"invalid node status: {node.get('status')}")
        if not isinstance(node.get("title"), str) or not node["title"].strip():
            raise StoreError("node title must not be empty")
        node["tags"] = _node_tags(node.get("tags"), strict=True)
        node["color"] = _node_option(
            node.get("color"), NODE_COLORS, "neutral", "color", strict=True
        )
        node["icon"] = _node_option(
            node.get("icon"), NODE_ICONS, "default", "icon", strict=True
        )
        if not isinstance(node.get("draft"), bool):
            raise StoreError("draft must be a boolean")
        if node.get("parent") is not None and not isinstance(node.get("parent"), str):
            raise StoreError("parent must be a node id or null")
        if node["status"] == "rejected" and not (isinstance(node.get("rejected_reason"), str) and node["rejected_reason"].strip()):
            raise StoreError("rejected nodes require a rejected_reason")
        pos = node.get("pos")
        if pos is not None and (
            not isinstance(pos, list)
            or len(pos) != 2
            or any(not isinstance(value, (int, float)) or isinstance(value, bool) for value in pos)
        ):
            raise StoreError("pos must be a two-number array or null")
        edges = node.get("edges")
        if not isinstance(edges, list):
            raise StoreError("edges must be a list")
        seen: set[tuple[str, str]] = set()
        for edge in edges:
            if not isinstance(edge, dict) or set(edge) != {"to", "rel"}:
                raise StoreError("each edge must contain only to and rel")
            if not isinstance(edge["to"], str) or not isinstance(edge["rel"], str):
                raise StoreError("edge to and rel values must be strings")
            if edge["rel"] not in LINK_RELS:
                raise StoreError(f"invalid link relation: {edge['rel']}")
            pair = (edge["to"], edge["rel"])
            if pair in seen:
                raise StoreError(f"duplicate link: {pair[0]} ({pair[1]})")
            seen.add(pair)

    def _validate_graph(self, map_id: str, nodes: list[dict[str, Any]]) -> None:
        by_id = {node["id"]: node for node in nodes}
        if len(by_id) != len(nodes):
            raise StoreError("duplicate node id")
        if not nodes:
            return  # A newly-created map may receive its center as the next operation.
        roots = [node for node in nodes if node.get("parent") is None]
        centers = [node for node in roots if node.get("type") == "idea"]
        if len(centers) != 1 or len(roots) != 1:
            raise StoreError("a map must have exactly one parentless center node of type idea")
        for node in nodes:
            self._validate_node(node)
            if node.get("map") != map_id:
                raise StoreError("all nodes and links must belong to the same map")
            parent = node.get("parent")
            if node.get("type") == "idea" and parent is not None:
                raise StoreError("the center idea cannot have a parent")
            if parent is not None and parent not in by_id:
                raise StoreError(f"unknown parent node: {parent}")
            if parent == node["id"]:
                raise StoreError("a node cannot be its own parent")
            for edge in node["edges"]:
                if edge["to"] == node["id"]:
                    raise StoreError("a node cannot link to itself")
                if edge["to"] not in by_id:
                    raise StoreError(f"link target must exist in the same map: {edge['to']}")
        colors: dict[str, int] = {}

        def visit(node_id: str) -> None:
            color = colors.get(node_id, 0)
            if color == 1:
                raise StoreError("parent relationship would create a cycle")
            if color == 2:
                return
            colors[node_id] = 1
            parent = by_id[node_id].get("parent")
            if parent is not None:
                visit(parent)
            colors[node_id] = 2

        for node_id in by_id:
            visit(node_id)

    def _map_record(self, map_id: str, metadata: dict[str, Any], body: str, nodes: list[dict[str, Any]]) -> dict[str, Any]:
        seed = body.partition("## Seed\n\n")[2]
        if seed.endswith("\n"):
            seed = seed[:-1]
        return {**metadata, "seed": seed, "nodes": [_summary(node) for node in nodes]}

    def list_maps(self) -> list[dict[str, Any]]:
        with self._lock:
            result = []
            for path in sorted(self.maps_dir.iterdir()):
                if not path.is_dir() or not (path / "map.md").is_file():
                    continue
                metadata, _ = self._read_map(path.name)
                nodes = self._read_nodes(path.name)
                result.append({**metadata, "node_count": len(nodes)})
            return result

    def get_map(self, map_id: str) -> dict[str, Any]:
        with self._lock:
            metadata, body = self._read_map(map_id)
            nodes = self._read_nodes(map_id)
            self._validate_graph(map_id, nodes)
            return self._map_record(map_id, metadata, body, nodes)

    def map_health(self, map_id: str) -> dict[str, Any]:
        with self._lock:
            self._read_map(map_id)
            nodes = self._read_nodes(map_id)
            self._validate_graph(map_id, nodes)
            considered = [node for node in nodes if node["status"] != "rejected"]
            by_id = {node["id"]: node for node in considered}
            children: dict[str, set[str]] = {}
            links: dict[str, set[str]] = {}
            rels: dict[tuple[str, str], set[str]] = {}
            for node in considered:
                parent = node.get("parent")
                if parent in by_id:
                    children.setdefault(parent, set()).add(node["id"])
                for edge in node["edges"]:
                    target = edge["to"]
                    if target not in by_id:
                        continue
                    links.setdefault(node["id"], set()).add(target)
                    links.setdefault(target, set()).add(node["id"])
                    pair = (node["id"], target) if node["id"] < target else (target, node["id"])
                    rels.setdefault(pair, set()).add(edge["rel"])

            contradictions = [
                {
                    "left": _health_entry(by_id[left_id]),
                    "right": _health_entry(by_id[right_id]),
                    "reason": "Supports and opposes each other",
                }
                for (left_id, right_id), pair_rels in rels.items()
                if {"supports", "opposes"} <= pair_rels
            ]
            contradictions.sort(
                key=lambda item: (item["left"]["title"], item["right"]["title"])
            )

            orphans = []
            for node in considered:
                if node["type"] == "idea" and node.get("parent") is None:
                    continue
                if children.get(node["id"]) or links.get(node["id"]):
                    continue
                orphans.append(_health_entry(node))
            orphans.sort(key=lambda item: item["title"])

            open_questions = [
                _health_entry(node)
                for node in considered
                if node["type"] == "question" and node["status"] in {"active", "parked"}
            ]
            open_questions.sort(key=lambda item: item["title"])

            return {
                "open_questions": open_questions,
                "orphans": orphans,
                "contradictions": contradictions,
            }

    def _allocate_map_id(self, title: str) -> str:
        base = slugify(title.strip())
        map_id = base
        suffix = 2
        while (self.maps_dir / map_id).exists():
            map_id = f"{base}-{suffix}"
            suffix += 1
        return map_id

    def create_map(
        self,
        title: str,
        seed: str,
        *,
        status: str = "shaping",
        tags: list[str] | None = None,
    ) -> dict[str, Any]:
        if not isinstance(title, str) or not title.strip():
            raise StoreError("map title must not be empty")
        if not isinstance(seed, str):
            raise StoreError("seed must be a string")
        if not isinstance(status, str) or status not in MAP_STATUSES:
            raise StoreError(f"invalid map status: {status}")
        if tags is None:
            normalized_tags: list[str] = []
        elif not isinstance(tags, list) or not all(isinstance(tag, str) for tag in tags):
            raise StoreError("tags must be a list of strings")
        else:
            normalized_tags = [tag.strip() for tag in tags if tag.strip()]
        with self._lock:
            map_id = self._allocate_map_id(title)
            timestamp = now()
            metadata = {
                "id": map_id,
                "title": title.strip(),
                "status": status,
                "created": timestamp,
                "updated": timestamp,
                "tags": normalized_tags,
                "outcome": "",
            }
            body = f"## Seed\n\n{seed}\n"
            self._write_map(metadata, body)
            (self.maps_dir / map_id / "nodes").mkdir(parents=True, exist_ok=True)
            self._record("create", map_id)
            self._emit("map_changed", map_id=map_id)
            return self._map_record(map_id, metadata, body, [])

    def fork_map(self, map_id: str, title: str | None = None) -> dict[str, Any]:
        if title is not None and (not isinstance(title, str) or not title.strip()):
            raise StoreError("map title must not be empty")
        with self._lock:
            metadata, map_body = self._read_map(map_id)
            nodes = self._read_nodes(map_id)
            self._validate_graph(map_id, nodes)
            fork_title = title.strip() if isinstance(title, str) else f"{metadata['title']} fork"
            new_map_id = self._allocate_map_id(fork_title)
            seed = map_body.partition("## Seed\n\n")[2]
            if seed.endswith("\n"):
                seed = seed[:-1]
            timestamp = now()
            tags = metadata.get("tags")
            new_metadata = {
                "id": new_map_id,
                "title": fork_title,
                "status": "shaping",
                "created": timestamp,
                "updated": timestamp,
                "tags": list(tags) if isinstance(tags, list) else [],
                "outcome": "",
            }
            reserved = {node["id"] for node in nodes}
            id_map: dict[str, str] = {}
            for node in nodes:
                id_map[node["id"]] = self._new_node_id(nodes, reserved)
            new_nodes = [
                _clone_node(node, new_map_id, id_map[node["id"]], id_map, timestamp)
                for node in nodes
            ]
            self._validate_graph(new_map_id, new_nodes)
            new_body = f"## Seed\n\n{seed}\n"
            self._write_map(new_metadata, new_body)
            for node in new_nodes:
                self._write_node(node)
            self._record("create", new_map_id)
            self._emit("map_changed", map_id=new_map_id)
            return self._map_record(new_map_id, new_metadata, new_body, new_nodes)

    def _get_node_and_map(self, node_id: str) -> tuple[dict[str, Any], list[dict[str, Any]], dict[str, Any], str]:
        if not isinstance(node_id, str) or not re.fullmatch(r"n-[0-9a-z]{6}", node_id):
            raise NotFound(f"node not found: {node_id}")
        for directory in self.maps_dir.iterdir():
            if directory.is_dir() and (directory / "map.md").is_file():
                node_path = directory / "nodes" / f"{node_id}.md"
                if node_path.is_file():
                    node_meta, body = _read(node_path)
                    node = _node_from_metadata(node_meta, body)
                    metadata, map_body = self._read_map(directory.name)
                    nodes = self._read_nodes(directory.name)
                    return node, nodes, metadata, map_body
        raise NotFound(f"node not found: {node_id}")

    def get_node(self, node_id: str) -> dict[str, Any]:
        with self._lock:
            node, nodes, _, _ = self._get_node_and_map(node_id)
            self._validate_graph(node["map"], nodes)
            return node

    def _new_node_id(self, nodes: list[dict[str, Any]], reserved: set[str] | None = None) -> str:
        known = {node["id"] for node in nodes}
        known.update(path.stem for path in self.maps_dir.glob("*/nodes/n-*.md"))
        if reserved is not None:
            known.update(reserved)
        while True:
            value = secrets.randbelow(36**6)
            chars = ""
            for _ in range(6):
                chars = BASE36[value % 36] + chars
                value //= 36
            node_id = f"n-{chars}"
            if node_id not in known:
                if reserved is not None:
                    reserved.add(node_id)
                return node_id

    def add_node(
        self,
        map_id: str,
        node_type: str,
        title: str,
        body: str = "",
        parent: str | None = None,
        edges: list[dict[str, str]] | None = None,
        draft: bool = True,
        tags: list[str] | None = None,
        color: str | None = "neutral",
        icon: str | None = "default",
    ) -> dict[str, Any]:
        with self._lock:
            metadata, _ = self._read_map(map_id)
            nodes = self._read_nodes(map_id)
            timestamp = now()
            node = {
                "id": self._new_node_id(nodes),
                "map": map_id,
                "type": node_type,
                "status": "active",
                "title": title,
                "parent": parent,
                "edges": list(edges or []),
                "draft": draft,
                "created": timestamp,
                "updated": timestamp,
                "pos": None,
                "answered_at": None,
                "rejected_reason": None,
                "tags": tags,
                "color": color,
                "icon": icon,
                "body": body,
            }
            proposed = [*nodes, node]
            self._validate_graph(map_id, proposed)
            self._push_undo(map_id)
            self._write_node(node)
            self._touch_map(map_id)
            self._record("add", node["id"], node_type)
            self._emit("node_changed", node_id=node["id"])
            return node

    def update_node(self, node_id: str, changes: dict[str, Any], *, ui_save: bool = False) -> dict[str, Any]:
        allowed = {
            "title", "body", "type", "status", "pos", "rejected_reason",
            "draft", "tags", "color", "icon",
        }
        unknown = set(changes) - allowed
        if unknown:
            raise StoreError(f"unsupported node fields: {', '.join(sorted(unknown))}")
        with self._lock:
            node, nodes, _, _ = self._get_node_and_map(node_id)
            updated = dict(node)
            for key, value in changes.items():
                if key == "body" and not isinstance(value, str):
                    raise StoreError("body must be a string")
                updated[key] = value
            if ui_save:
                updated["draft"] = False
            updated["updated"] = now()
            proposed = [updated if item["id"] == node_id else item for item in nodes]
            self._validate_graph(updated["map"], proposed)
            self._push_undo(updated["map"])
            self._write_node(updated)
            self._touch_map(updated["map"])
            self._record("update", node_id, updated["type"])
            self._emit("node_changed", node_id=node_id)
            return updated

    def set_status(self, node_id: str, status: str, reason: str | None = None) -> dict[str, Any]:
        changes: dict[str, Any] = {"status": status}
        if status == "rejected" and reason is not None:
            changes["rejected_reason"] = reason
        elif reason is not None:
            changes["rejected_reason"] = None
        return self.update_node(node_id, changes)

    def answer_question(self, node_id: str, answer: str) -> dict[str, Any]:
        with self._lock:
            node = self.get_node(node_id)
            if node["type"] != "question":
                raise StoreError("answer_question requires a question node")
            if not isinstance(answer, str) or not answer.strip():
                raise StoreError("answer must not be empty")
            body = node["body"].rstrip()
            body = f"{body}\n\n" if body else ""
            body += f"## Answer\n\n{answer}"
            updated = dict(node)
            updated.update(body=body, status="answered", answered_at=now(), updated=now())
            _, nodes, _, _ = self._get_node_and_map(node_id)
            proposed = [updated if item["id"] == node_id else item for item in nodes]
            self._validate_graph(updated["map"], proposed)
            self._push_undo(updated["map"])
            self._write_node(updated)
            self._touch_map(updated["map"])
            self._record("answer", node_id, updated["type"])
            self._emit("node_changed", node_id=node_id)
            return updated

    def _change_edges(self, from_id: str, to_id: str, rel: str, add: bool) -> dict[str, Any]:
        with self._lock:
            source, nodes, _, _ = self._get_node_and_map(from_id)
            target, _, _, _ = self._get_node_and_map(to_id)
            if source["map"] != target["map"]:
                raise StoreError("links must stay within the same map")
            edges = list(source["edges"])
            edge = {"to": to_id, "rel": rel}
            if add:
                edges.append(edge)
            else:
                if edge not in edges:
                    raise StoreError("link not found")
                edges.remove(edge)
            updated = dict(source, edges=edges, updated=now())
            proposed = [updated if item["id"] == from_id else item for item in nodes]
            self._validate_graph(source["map"], proposed)
            self._push_undo(source["map"])
            self._write_node(updated)
            self._touch_map(source["map"])
            self._record("link" if add else "unlink", from_id, source["type"])
            self._emit("node_changed", node_id=from_id)
            return updated

    def link_nodes(self, from_id: str, to_id: str, rel: str) -> dict[str, Any]:
        return self._change_edges(from_id, to_id, rel, True)

    def unlink_nodes(self, from_id: str, to_id: str, rel: str) -> dict[str, Any]:
        return self._change_edges(from_id, to_id, rel, False)

    def move_node(self, node_id: str, new_parent: str) -> dict[str, Any]:
        with self._lock:
            node, nodes, _, _ = self._get_node_and_map(node_id)
            if node["type"] == "idea":
                raise StoreError("the center idea cannot be moved under a parent")
            parent, _, _, _ = self._get_node_and_map(new_parent)
            if parent["map"] != node["map"]:
                raise StoreError("parent must belong to the same map")
            updated = dict(node, parent=new_parent, updated=now())
            proposed = [updated if item["id"] == node_id else item for item in nodes]
            self._validate_graph(node["map"], proposed)
            self._push_undo(node["map"])
            self._write_node(updated)
            self._touch_map(node["map"])
            self._record("move", node_id, node["type"])
            self._emit("node_changed", node_id=node_id)
            return updated

    def delete_node(self, node_id: str) -> dict[str, str]:
        with self._lock:
            node, nodes, _, _ = self._get_node_and_map(node_id)
            if any(other.get("parent") == node_id for other in nodes):
                raise StoreError("cannot delete a node that has children")
            if node["type"] == "idea" and node["parent"] is None:
                raise StoreError("cannot delete the center idea")
            remaining = [other for other in nodes if other["id"] != node_id]
            changed_sources: list[dict[str, Any]] = []
            for other in remaining:
                kept_edges = [edge for edge in other["edges"] if edge["to"] != node_id]
                if len(kept_edges) != len(other["edges"]):
                    changed = dict(other, edges=kept_edges, updated=now())
                    changed_sources.append(changed)
                    remaining = [changed if item["id"] == other["id"] else item for item in remaining]
            self._validate_graph(node["map"], remaining)
            self._push_undo(node["map"])
            for changed in changed_sources:
                self._write_node(changed)
            (self.maps_dir / node["map"] / "nodes" / f"{node_id}.md").unlink()
            self._touch_map(node["map"])
            self._record("delete", node_id, node["type"])
            self._emit("node_changed", node_id=node_id)
            for changed in changed_sources:
                self._emit("node_changed", node_id=changed["id"])
            return {"deleted": node_id}

    def set_map_status(self, map_id: str, status: str) -> dict[str, Any]:
        if not isinstance(status, str) or status not in MAP_STATUSES:
            raise StoreError(f"invalid map status: {status}")
        with self._lock:
            metadata, body = self._read_map(map_id)
            self._push_undo(map_id)
            metadata["status"] = status
            metadata["updated"] = now()
            self._write_map(metadata, body)
            self._record("set_status", map_id)
            self._emit("map_changed", map_id=map_id)
            return metadata

    def update_map(self, map_id: str, changes: dict[str, Any]) -> dict[str, Any]:
        allowed = {"status", "tags", "outcome"}
        unknown = set(changes) - allowed
        if unknown:
            raise StoreError(f"unsupported map fields: {', '.join(sorted(unknown))}")
        if "outcome" in changes:
            outcome = changes["outcome"]
            if not isinstance(outcome, str):
                raise StoreError("outcome must be a string")
            outcome = outcome.strip()
            if len(outcome) > MAX_OUTCOME_LENGTH:
                raise StoreError(f"outcome must be at most {MAX_OUTCOME_LENGTH} characters")
            changes = {**changes, "outcome": outcome}
        with self._lock:
            metadata, body = self._read_map(map_id)
            if "status" in changes and (
                not isinstance(changes["status"], str) or changes["status"] not in MAP_STATUSES
            ):
                raise StoreError(f"invalid map status: {changes['status']}")
            if "tags" in changes and not isinstance(changes["tags"], list):
                raise StoreError("tags must be a list")
            self._push_undo(map_id)
            metadata.update(changes)
            metadata["updated"] = now()
            self._write_map(metadata, body)
            self._record("update", map_id)
            self._emit("map_changed", map_id=map_id)
            return metadata

    def _attachments_dir(self, map_id: str) -> Path:
        self._map_path(map_id)
        return self.maps_dir / map_id / "attachments"

    def add_attachment(
        self,
        map_id: str,
        filename: str,
        data: bytes,
        content_type: str | None = None,
    ) -> dict[str, Any]:
        display_name, extension = _sanitize_attachment_filename(filename)
        if not isinstance(data, (bytes, bytearray)):
            raise StoreError("attachment data must be bytes")
        data = bytes(data)
        if not data:
            raise StoreError("attachment must not be empty")
        if len(data) > MAX_ATTACHMENT_BYTES:
            raise AttachmentTooLarge("attachment exceeds 25 MB limit")
        stem = display_name[: -len(extension)]
        with self._lock:
            directory = self._attachments_dir(map_id)
            directory.mkdir(parents=True, exist_ok=True)
            while True:
                stored_name = f"{stem}-{secrets.token_hex(4)}{extension}"
                path = directory / stored_name
                if not path.exists():
                    break
            _atomic_write_bytes(path, data)
            self._touch_map(map_id)
            self._record("attach", map_id, "map")
            return {
                "name": display_name,
                "stored_name": stored_name,
                "url": f"/api/maps/{map_id}/attachments/{stored_name}",
                "size": len(data),
            }

    def list_attachments(self, map_id: str) -> list[dict[str, Any]]:
        with self._lock:
            directory = self._attachments_dir(map_id)
            if not directory.exists():
                return []
            attachments: list[dict[str, Any]] = []
            for path in directory.iterdir():
                if not path.is_file():
                    continue
                match = ATTACHMENT_STORED_PATTERN.fullmatch(path.name)
                if not match or ".." in path.name:
                    continue
                extension = match.group("ext")
                if extension not in ATTACHMENT_EXTENSIONS:
                    continue
                attachments.append(
                    {
                        "name": f"{match.group('stem')}{extension}",
                        "stored_name": path.name,
                        "url": f"/api/maps/{map_id}/attachments/{path.name}",
                        "size": path.stat().st_size,
                    }
                )
            attachments.sort(key=lambda item: (item["name"], item["stored_name"]))
            return attachments

    def get_attachment_path(self, map_id: str, stored_name: str) -> Path:
        with self._lock:
            directory = self._attachments_dir(map_id)
            if (
                not isinstance(stored_name, str)
                or not stored_name
                or "/" in stored_name
                or "\\" in stored_name
                or ".." in stored_name
            ):
                raise NotFound(f"attachment not found: {stored_name}")
            match = ATTACHMENT_STORED_PATTERN.fullmatch(stored_name)
            if not match or match.group("ext") not in ATTACHMENT_EXTENSIONS:
                raise NotFound(f"attachment not found: {stored_name}")
            path = (directory / stored_name).resolve()
            if path.parent != directory.resolve() or not path.is_file():
                raise NotFound(f"attachment not found: {stored_name}")
            return path

    def compile_package(self, map_id: str) -> dict[str, Any]:
        with self._lock:
            metadata, map_body = self._read_map(map_id)
            nodes = self._read_nodes(map_id)
            self._validate_graph(map_id, nodes)
            if metadata["status"] != "committed":
                raise StoreError(
                    f"map must be committed before packaging (current status: {metadata['status']})"
                )
            briefs = [node for node in nodes if node["type"] == "brief"]
            if not briefs:
                raise StoreError("map has no brief node to package")
            brief = max(briefs, key=lambda node: (str(node.get("created") or ""), node["id"]))
            by_id = {node["id"]: node for node in nodes}
            children_by_parent: dict[str, list[dict[str, Any]]] = {}
            for node in sorted(nodes, key=lambda item: item["id"]):
                parent = node.get("parent")
                if parent in by_id:
                    children_by_parent.setdefault(parent, []).append(node)

            pool: set[str] = {brief["id"]}
            stack = list(children_by_parent.get(brief["id"], []))
            while stack:
                current = stack.pop()
                if current["id"] in pool:
                    continue
                pool.add(current["id"])
                stack.extend(children_by_parent.get(current["id"], []))
            for edge in brief["edges"]:
                if edge["to"] in by_id:
                    pool.add(edge["to"])
            for node in nodes:
                if any(edge["to"] == brief["id"] for edge in node["edges"]):
                    pool.add(node["id"])

            ordered = sorted(nodes, key=lambda item: item["id"])
            decisions = [
                node
                for node in ordered
                if node["id"] in pool and node["type"] == "decision" and node["status"] != "rejected"
            ]
            parked_questions = [
                node
                for node in ordered
                if node["id"] in pool and node["type"] == "question" and node["status"] == "parked"
            ]
            rejected = [
                node for node in ordered if node["id"] in pool and node["status"] == "rejected"
            ]
            evidence = [
                node
                for node in ordered
                if node["id"] in pool and node["type"] == "evidence" and node["status"] != "rejected"
            ]

            centers = [
                node for node in ordered if node["type"] == "idea" and node["parent"] is None
            ]
            if not centers:
                raise StoreError("map has no center idea node")
            center_id = centers[0]["id"]

            def clean_inline(value: str) -> str:
                return " ".join(str(value).split())

            goal = _brief_section(brief["body"], {"goal"}) or "_Not specified in the brief._"
            scope = _brief_section(brief["body"], {"scope"}) or "_Not specified in the brief._"
            acceptance_section = _brief_section(
                brief["body"], {"acceptance criteria", "acceptance"}
            )
            criteria = _acceptance_criteria(acceptance_section)
            acceptance_text = (
                "\n".join(f"- [ ] {criterion}" for criterion in criteria)
                if criteria
                else "_None specified in the brief._"
            )

            decision_lines = [
                f"- **{clean_inline(node['title'])}** — "
                f"{_inline_summary(node['body']) or 'No rationale recorded.'} {node['id']}"
                for node in decisions
            ]
            question_lines = [
                f"- {clean_inline(node['title'])} {node['id']}" for node in parked_questions
            ]
            rejected_lines = [
                f"- {clean_inline(node['title'])} — "
                f"{clean_inline(node['rejected_reason'] or 'No reason recorded.')} {node['id']}"
                for node in rejected
            ]
            evidence_lines = [
                f"- {clean_inline(node['title'])} — "
                f"{_inline_summary(node['body']) or 'No detail recorded.'} {node['id']}"
                for node in evidence
            ]

            map_lines = _package_tree_lines(ordered, center_id)
            link_lines = _package_link_lines(ordered)
            map_section = "\n".join(map_lines)
            map_section += "\n\nCross-links:\n" + (
                "\n".join(link_lines) if link_lines else "- (none)"
            )

            detail_nodes = [brief, *decisions]
            detail_parts = []
            for node in detail_nodes:
                body = str(node["body"]).strip() or "_No note._"
                detail_parts.append(
                    f"### {clean_inline(node['title'])} ({node['id']})\n\n{body}"
                )
            detail_section = "\n\n".join(detail_parts)

            seed = map_body.partition("## Seed\n\n")[2]
            if seed.endswith("\n"):
                seed = seed[:-1]
            seed_text = seed.strip() or "_No seed recorded._"

            def bullet_section(lines: list[str]) -> str:
                return "\n".join(lines) if lines else "_None._"

            body = (
                f"# {clean_inline(metadata['title'])}\n\n"
                f"## Goal\n{goal}\n\n"
                f"## Scope\n{scope}\n\n"
                f"## Decisions\n{bullet_section(decision_lines)}\n\n"
                f"## Open questions (parked)\n{bullet_section(question_lines)}\n\n"
                f"## Rejected alternatives (do not re-propose)\n{bullet_section(rejected_lines)}\n\n"
                f"## Evidence\n{bullet_section(evidence_lines)}\n\n"
                f"## Acceptance criteria\n{acceptance_text}\n\n"
                f"## Map\n{map_section}\n\n"
                f"## Detail\n{detail_section}\n\n"
                f"## Seed\n{seed_text}\n"
            )
            package_meta = {
                "package": map_id,
                "title": metadata["title"],
                "generated": now(),
                "status": "committed",
            }
            text = _render(package_meta, body, PACKAGE_KEYS)
            path = self.packages_dir / f"{map_id}.md"
            _atomic_write(path, text)
            self._record("package", map_id)
            return {"path": str(path), "text": text}

    def synthesize_map(
        self, map_id: str, node_ids: list[str] | None = None, style: str = "brief"
    ) -> str:
        if not isinstance(style, str) or style not in SYNTHESIS_STYLES:
            raise StoreError(f"invalid synthesis style: {style}")
        if node_ids is not None and (
            not isinstance(node_ids, list) or any(not isinstance(item, str) for item in node_ids)
        ):
            raise StoreError("node_ids must be a list of node ids")
        with self._lock:
            metadata, map_body = self._read_map(map_id)
            nodes = self._read_nodes(map_id)
            self._validate_graph(map_id, nodes)
            by_id = {node["id"]: node for node in nodes}
            if node_ids is None:
                selected = [node for node in nodes if node["status"] != "rejected"]
            else:
                for node_id in dict.fromkeys(node_ids):
                    node = by_id.get(node_id)
                    if node is None:
                        raise StoreError(f"node does not belong to map {map_id}: {node_id}")
                    if node["status"] == "rejected":
                        raise StoreError(f"rejected node cannot be synthesized: {node_id}")
                requested = set(node_ids)
                selected = [node for node in nodes if node["id"] in requested]
            if not selected:
                raise StoreError("select at least one node to synthesize")
            return _SYNTHESIS_RENDERERS[style](metadata, map_body, selected)

    def get_subtree(self, node_id: str, depth: int | None = None) -> dict[str, Any]:
        with self._lock:
            node, nodes, _, _ = self._get_node_and_map(node_id)
            by_parent: dict[str | None, list[dict[str, Any]]] = {}
            for item in nodes:
                by_parent.setdefault(item["parent"], []).append(item)

            def build(current: dict[str, Any], level: int) -> dict[str, Any]:
                result = _summary(current)
                if depth is None or level < depth:
                    result["children"] = [
                        build(child, level + 1)
                        for child in by_parent.get(current["id"], [])
                    ]
                return result

            return build(node, 0)

    def search_nodes(self, query: str, map_id: str | None = None) -> list[dict[str, Any]]:
        needle = query.casefold().strip()
        if not needle:
            return []
        with self._lock:
            map_ids = [map_id] if map_id else [item["id"] for item in self.list_maps()]
            matches = []
            for current_map in map_ids:
                self._read_map(current_map)
                for node in self._read_nodes(current_map):
                    if needle in node["title"].casefold() or needle in node["body"].casefold():
                        matches.append(_summary(node))
            return matches

    def search_all(
        self,
        query: str,
        *,
        map_id: str | None = None,
        node_type: str | None = None,
        status: str | None = None,
        tag: str | None = None,
    ) -> list[dict[str, Any]]:
        if not isinstance(query, str):
            raise StoreError("query must be a string")
        node_type = node_type or None
        status = status or None
        tag = tag or None
        if node_type is not None and node_type not in NODE_TYPES:
            raise StoreError(f"invalid node type: {node_type}")
        if status is not None and status not in NODE_STATUSES:
            raise StoreError(f"invalid node status: {status}")
        terms = [term.casefold() for term in query.split()]
        if not terms:
            return []
        tag_needle = tag.casefold() if tag is not None else None
        with self._lock:
            maps = [self._read_map(map_id)[0]] if map_id else self.list_maps()
            matches = []
            for metadata in maps:
                current_map = metadata["id"]
                for node in self._read_nodes(current_map):
                    if node["status"] == "rejected":
                        continue
                    if node_type is not None and node["type"] != node_type:
                        continue
                    if status is not None and node["status"] != status:
                        continue
                    tags = list(node.get("tags") or [])
                    if tag_needle is not None and not any(
                        str(item).casefold() == tag_needle for item in tags
                    ):
                        continue
                    haystack = "\n".join(
                        [node["title"], str(node.get("body", "")), metadata["title"], *tags]
                    ).casefold()
                    if not all(term in haystack for term in terms):
                        continue
                    matches.append(
                        {
                            "id": node["id"],
                            "map_id": current_map,
                            "map_title": metadata["title"],
                            "title": node["title"],
                            "snippet": _summary(node)["snippet"],
                            "type": node["type"],
                            "status": node["status"],
                            "tags": tags,
                            "_updated": str(metadata.get("updated") or ""),
                        }
                    )
            matches.sort(key=lambda item: (item["title"].casefold(), item["id"]))
            matches.sort(key=lambda item: item["_updated"], reverse=True)
            for item in matches:
                item.pop("_updated")
            return matches

    def related_nodes(self, node_id: str, limit: int = 8) -> list[dict[str, Any]]:
        if not isinstance(limit, int) or isinstance(limit, bool) or limit < 1:
            raise StoreError("limit must be a positive integer")
        limit = min(limit, MAX_RELATED_LIMIT)
        with self._lock:
            node, _, _, _ = self._get_node_and_map(node_id)
            tags = list(node.get("tags") or [])
            source_tokens = _tokens(
                "\n".join([node["title"], str(node.get("body", "")), *tags])
            )
            if not source_tokens:
                return []
            related: list[dict[str, Any]] = []
            for path in sorted(self.maps_dir.iterdir()):
                if not path.is_dir() or not (path / "map.md").is_file():
                    continue
                metadata, _ = self._read_map(path.name)
                for candidate in self._read_nodes(path.name):
                    if candidate["id"] == node_id or candidate["status"] == "rejected":
                        continue
                    candidate_tags = list(candidate.get("tags") or [])
                    title_tokens = _tokens(str(candidate["title"]))
                    body_tokens = _tokens(
                        "\n".join([str(candidate.get("body", "")), *candidate_tags])
                    )
                    score = 3 * len(source_tokens & title_tokens) + len(
                        source_tokens & body_tokens
                    )
                    if score <= 0:
                        continue
                    related.append(
                        {
                            "id": candidate["id"],
                            "map_id": path.name,
                            "map_title": metadata["title"],
                            "title": candidate["title"],
                            "snippet": _summary(candidate)["snippet"],
                            "score": score,
                        }
                    )
            related.sort(key=lambda item: (-item["score"], item["map_id"], item["id"]))
            return related[:limit]

    def get_graveyard(self, map_id: str) -> list[dict[str, Any]]:
        with self._lock:
            self._read_map(map_id)
            return [
                {**_summary(node), "rejected_reason": node["rejected_reason"]}
                for node in self._read_nodes(map_id)
                if node["status"] == "rejected"
            ]

    def list_open_questions(self) -> list[dict[str, Any]]:
        with self._lock:
            questions = []
            for path in sorted(self.maps_dir.iterdir()):
                if not path.is_dir() or not (path / "map.md").is_file():
                    continue
                metadata, _ = self._read_map(path.name)
                for node in self._read_nodes(path.name):
                    if node["type"] == "question" and node["status"] == "active":
                        questions.append(
                            {
                                "id": node["id"],
                                "map_id": path.name,
                                "map_title": metadata["title"],
                                "title": node["title"],
                                "snippet": _summary(node)["snippet"],
                                "created": str(node.get("created") or ""),
                            }
                        )
            questions.sort(key=lambda item: (item["created"], item["id"]))
            return questions

    def rediscovery(self, *, limit: int = 6, seed: int | None = None) -> dict[str, Any]:
        if not isinstance(limit, int) or isinstance(limit, bool) or limit < 1:
            raise StoreError("limit must be a positive integer")
        if seed is not None and (not isinstance(seed, int) or isinstance(seed, bool)):
            raise StoreError("seed must be an integer")
        limit = min(limit, MAX_REDISCOVERY_LIMIT)
        rng = random.Random(seed) if seed is not None else random.Random()
        with self._lock:
            candidates: list[dict[str, Any]] = []
            for path in sorted(self.maps_dir.iterdir()):
                if not path.is_dir() or not (path / "map.md").is_file():
                    continue
                metadata, _ = self._read_map(path.name)
                for node in self._read_nodes(path.name):
                    if node["status"] not in {"active", "answered", "parked"}:
                        continue
                    candidates.append(
                        {
                            "id": node["id"],
                            "map_id": path.name,
                            "map_title": metadata["title"],
                            "title": node["title"],
                            "snippet": _summary(node)["snippet"],
                        }
                    )
            candidates.sort(key=lambda item: (item["map_id"], item["id"]))
            pair = None
            if len(candidates) >= 2:
                by_map: dict[str, list[dict[str, Any]]] = {}
                for candidate in candidates:
                    by_map.setdefault(candidate["map_id"], []).append(candidate)
                if len(by_map) >= 2:
                    left_map, right_map = rng.sample(sorted(by_map), 2)
                    left = rng.choice(by_map[left_map])
                    right = rng.choice(by_map[right_map])
                else:
                    left, right = rng.sample(candidates, 2)
                pair = {"left": left, "right": right}

            questions = [
                {
                    "kind": "question",
                    "id": question["id"],
                    "map_id": question["map_id"],
                    "title": question["title"],
                    "meta": question["map_title"],
                    "_created": question["created"],
                }
                for question in self.list_open_questions()[:3]
            ]
            parked_maps = sorted(
                (item for item in self.list_maps() if item["status"] == "parked"),
                key=lambda item: (str(item.get("created") or ""), item["id"]),
            )[:3]
            revisit_items = [
                *questions,
                *[
                    {
                        "kind": "map",
                        "id": item["id"],
                        "map_id": item["id"],
                        "title": item["title"],
                        "meta": str(item.get("updated") or ""),
                        "_created": str(item.get("created") or ""),
                    }
                    for item in parked_maps
                ],
            ]
            revisit_items.sort(key=lambda item: (str(item["_created"]), item["id"]))
            revisit = [
                {key: value for key, value in item.items() if key != "_created"}
                for item in revisit_items[:limit]
            ]
            return {"pair": pair, "revisit": revisit}

    def list_decisions(self, map_id: str) -> list[dict[str, Any]]:
        with self._lock:
            self._read_map(map_id)
            decisions = [
                {
                    "id": node["id"],
                    "title": node["title"],
                    "status": node["status"],
                    "snippet": _summary(node)["snippet"],
                    "updated": str(node.get("updated") or ""),
                }
                for node in self._read_nodes(map_id)
                if node["type"] == "decision" and node["status"] != "rejected"
            ]
            decisions.sort(key=lambda item: item["id"])
            decisions.sort(key=lambda item: item["updated"], reverse=True)
            return decisions
