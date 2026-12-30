from __future__ import annotations

from html.parser import HTMLParser
from typing import Any
from urllib.parse import urlparse

import httpx

MAX_HTML_BYTES = 512 * 1024
LINK_TIMEOUT = httpx.Timeout(10.0, connect=5.0)
HTML_CONTENT_TYPES = {"text/html", "application/xhtml+xml"}


class CaptureError(Exception):
    def __init__(self, message: str, status_code: int = 502):
        super().__init__(message)
        self.status_code = status_code


class _MetadataParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._in_title = False
        self._title_parts: list[str] = []
        self.title: str | None = None
        self.og_title: str | None = None
        self.og_description: str | None = None
        self.meta_description: str | None = None

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "meta":
            values = {name.lower(): (value or "") for name, value in attrs}
            key = (values.get("property") or values.get("name") or "").strip().lower()
            content = values.get("content", "")
            if key == "og:title" and self.og_title is None:
                self.og_title = content
            elif key == "og:description" and self.og_description is None:
                self.og_description = content
            elif key == "description" and self.meta_description is None:
                self.meta_description = content
        elif tag == "title" and not self._in_title and self.title is None:
            self._in_title = True
            self._title_parts = []

    def handle_endtag(self, tag: str) -> None:
        if tag == "title" and self._in_title:
            self._in_title = False
            if self.title is None:
                self.title = "".join(self._title_parts)

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self._title_parts.append(data)


def _validate_url(url: Any) -> str:
    if not isinstance(url, str):
        raise CaptureError("url must be a string", 400)
    cleaned = url.strip()
    if any(char.isspace() for char in cleaned):
        raise CaptureError("url must be a valid http(s) URL", 400)
    try:
        parsed = urlparse(cleaned)
        hostname = parsed.hostname
        _ = parsed.port
    except ValueError as exc:
        raise CaptureError("url must be a valid http(s) URL", 400) from exc
    if parsed.scheme not in ("http", "https") or not parsed.netloc or not hostname:
        raise CaptureError("url must be a valid http(s) URL", 400)
    if any(char.isspace() for char in hostname):
        raise CaptureError("url must be a valid http(s) URL", 400)
    return cleaned


def _clean(value: str | None) -> str:
    return " ".join((value or "").split())


def _first_nonempty(*values: str | None) -> str:
    for value in values:
        cleaned = _clean(value)
        if cleaned:
            return cleaned
    return ""


def fetch_link_metadata(url: str) -> dict[str, str]:
    cleaned_url = _validate_url(url)
    try:
        with httpx.Client(
            follow_redirects=True,
            max_redirects=3,
            timeout=LINK_TIMEOUT,
            headers={"User-Agent": "Creater/1.0"},
        ) as client:
            with client.stream("GET", cleaned_url) as response:
                if not 200 <= response.status_code < 300:
                    raise CaptureError(
                        f"Could not fetch link (HTTP {response.status_code})", 502
                    )
                content_type = (
                    response.headers.get("content-type", "").split(";", 1)[0].strip().lower()
                )
                if content_type not in HTML_CONTENT_TYPES:
                    raise CaptureError("Link did not return HTML", 502)
                chunks: list[bytes] = []
                total = 0
                for chunk in response.iter_bytes():
                    total += len(chunk)
                    if total > MAX_HTML_BYTES:
                        raise CaptureError("Link response is too large", 502)
                    chunks.append(chunk)
                encoding = response.encoding or "utf-8"
    except CaptureError:
        raise
    except (httpx.HTTPError, httpx.InvalidURL, OSError, ValueError) as exc:
        raise CaptureError(f"Could not fetch link: {exc}", 502) from exc

    try:
        html = b"".join(chunks).decode(encoding, errors="replace")
    except (LookupError, TypeError):
        html = b"".join(chunks).decode("utf-8", errors="replace")

    parser = _MetadataParser()
    parser.feed(html)
    parser.close()
    if parser.title is None and parser._in_title:
        parser.title = "".join(parser._title_parts)

    title = _first_nonempty(parser.og_title, parser.title) or cleaned_url
    description = _first_nonempty(parser.og_description, parser.meta_description)
    return {"url": cleaned_url, "title": title, "description": description}
