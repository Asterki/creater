# Capture and Attachments Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let users bring richer material into maps: uploaded files/images/audio, link excerpts, and fast inbox capture, while keeping data portable and safe.

**Architecture:** Attachments live under `maps/<map-id>/attachments/` with sanitized names and a served GET route. The note editor inserts Markdown links to them. Link capture fetches metadata server-side with timeout and size limits; voice memos use `MediaRecorder` and the same attachment upload. Quick capture uses existing `create_map` with an `inbox` tag and opens the new map.

**Tech Stack:** Python/FastAPI/httpx/pytest, React/TypeScript/Vitest, browser `File`/`MediaRecorder`/Blob APIs.

**Spec:** `docs/superpowers/specs/2026-12-29-feature-roadmap-design.md` (stage 6: Capture and attachments).

## Global Constraints

- Uploads are limited to 25 MB per file; allowed extensions: `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.svg`, `.pdf`, `.txt`, `.md`, `.json`, `.mp3`, `.webm`, `.wav`, `.m4a`.
- Sanitize filenames to `[A-Za-z0-9._-]`, prevent traversal, and generate collision-proof stored names; downloads use `Content-Disposition` safely.
- Link capture must use timeout/connect limits and reject non-http(s) URLs; no credentials in URLs/redirects to private hosts are out of scope for a personal local app, but 3 redirects/10s timeout remain required.
- No new dependencies.

## Review Focus

- Uploading the same filename twice must not overwrite the first file; both must be downloadable.
- Unicode/empty/very long filenames and files over 25 MB must fail with clear 400/413 errors and no partial file.
- Link capture on a site returning non-HTML, redirect, timeout, or 404 must return a clear error and not throw 500.
- Voice memo cancellation must not upload; unsupported MediaRecorder shows a plain message and hides/disable the control.
- Quick capture with only whitespace must show the same validation as the landing composer and not create a map.

---

### Task 1: Attachment storage and upload/download API

**Files:**
- Modify: `app/store.py` (`add_attachment`, `get_attachment_path`, `list_attachments`; `ATTACHMENT_EXTENSIONS`, max size constant)
- Modify: `app/main.py` (`POST /api/maps/{map_id}/attachments?filename=...`, raw body; `GET /api/maps/{map_id}/attachments/{stored_name}`)
- Modify: `frontend/src/api.ts` (`uploadAttachment`, `attachmentUrl`)
- Test: `tests/test_store.py`, `tests/test_api.py`

**Interfaces:**
- `Store.add_attachment(map_id: str, filename: str, data: bytes, content_type: str | None = None) -> {"name": str, "stored_name": str, "url": str, "size": int}`; validate non-empty, size <= 25 MB, allowed extension; stored name `<stem>-<8hex><ext>`; write under `maps/<map_id>/attachments/`; touch map timestamp/git record? Do not modify map.md content except updated timestamp; emit `map_changed`? Prefer no `map_changed` (attachment isn't node content) but git schedule `("attach", map_id, "map")`.
- `Store.get_attachment_path(map_id, stored_name) -> Path`; reject names with `/`/`\`/`..` or not matching stored pattern; 404 if absent.
- `POST /api/maps/{map_id}/attachments?filename=...` raw bytes returns the dict; 413 over size, 400 invalid name/type.
- `GET /api/maps/{map_id}/attachments/{stored_name}` returns `FileResponse` with media type and safe filename.
- `api.uploadAttachment(mapId, file: File) -> Promise<Attachment>`; `attachmentUrl(mapId, storedName) -> string`.

- [ ] **Step 1: Write the failing tests**

`tests/test_store.py`: upload two files named `sketch.png`; assert distinct stored names, both bytes readable, listed, rejected `.exe`, oversized bytes raises StoreError, traversal stored name raises NotFound/StoreError. `tests/test_api.py`: POST upload returns url, GET url returns bytes/content-type; filename with spaces sanitized; bad ext 400; oversized 413.

- [ ] **Step 2: Run tests to verify they fail**

Run: `.venv/bin/python -m pytest tests/test_store.py tests/test_api.py -q`
Expected: FAIL because attachment methods/routes are missing.

- [ ] **Step 3: Implement attachments**

Add constants/helpers in `app/store.py`, including stored-name regex validation and atomic write. Add raw-body route using `await request.body()` (no multipart dependency). Serve with `FileResponse`; set `Content-Disposition` via FileResponse filename. Add frontend API helpers; keep key names snake_case consistent with backend (`stored_name` in TS mapped to interface). Add tests.

- [ ] **Step 4: Run tests to verify they pass**

Run: `.venv/bin/python -m pytest tests/test_store.py tests/test_api.py -q`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/store.py app/main.py frontend/src/api.ts tests/test_store.py tests/test_api.py
git commit -m "feat: add map attachments"
```

---

### Task 2: Note editor attachments, link excerpts, and voice memos

**Files:**
- Modify: `frontend/src/types.ts` (`Attachment`)
- Modify: `frontend/src/components/NoteEditorPage.tsx` (attachment/link/voice controls)
- Modify: `frontend/src/components/MarkdownView.tsx` (render attachment links/images normally; ensure relative URLs work for uploaded path)
- Modify: `app/main.py` (`POST /api/capture/link`)
- Modify: `app/store.py` or new `app/capture.py` (`fetch_link_metadata(url)`)
- Modify: `frontend/src/api.ts` (`captureLink`, `uploadAttachment`)
- Test: `frontend/src/components/NoteEditorPage.test.tsx`
- Test: `tests/test_api.py`

**Interfaces:**
- `Attachment = { name: string; stored_name: string; url: string; size: number }`.
- `POST /api/capture/link` body `{url: str}` -> `{"url": str, "title": str, "description": str}`; validates http/https, `httpx` timeout 10s/connect 5s, max 512 KB read, parses `<title>` and `og:title`/`og:description`/`meta name="description"` with stdlib HTMLParser; returns 400 for invalid URL, 502 for unreachable/non-HTML with `{"error": ...}`.
- NoteEditorPage toolbar actions:
  - `Attach file`: `<input type="file" aria-label="Attach file">` uploads via `api.uploadAttachment(node.map, file)`, then inserts at cursor in body `![name](url)` for image extensions or `[name](url)` otherwise.
  - `Add link`: small inline form for URL, calls `api.captureLink`, inserts `[title](url)` plus optional description line if non-empty.
  - `Voice memo`: record/stop using `MediaRecorder`; on stop upload `.webm` attachment, insert `[Voice memo](url)`; hide/disable if `MediaRecorder`/`navigator.mediaDevices` unavailable; cancel discards without upload.
- All inserted markdown updates local draft and triggers existing autosave; keep save error behavior.

- [ ] **Step 1: Write the failing tests**

`tests/test_api.py`: `test_capture_link_extracts_metadata` with monkeypatched httpx client/fake response or local fake server returning HTML title/og description; invalid URL 400; non-HTML/timeout 502. `NoteEditorPage.test.tsx`: mock `api.uploadAttachment`, choose file, expect markdown inserted and draft dirty; click Add link with mocked `api.captureLink`, fill URL, expect `[Title](https://...)` inserted; render with MediaRecorder absent, expect voice control disabled/hidden; with mocked MediaRecorder simulate stop and expect uploadAttachment + `[Voice memo](...)` and cancel no upload.

- [ ] **Step 2: Run tests to verify they fail**

Run: `.venv/bin/python -m pytest tests/test_api.py -q` and `npm --prefix frontend test -- src/components/NoteEditorPage.test.tsx`
Expected: FAIL because controls/route are missing.

- [ ] **Step 3: Implement capture controls**

Add `fetch_link_metadata` (new focused module or in main) with safe parser and error mapping. In NoteEditorPage add a compact toolbar row above textarea (don't clutter header): Attach file, Add link, Voice memo. Use refs to selection start/end and one helper `insertMarkdown(snippet)` that preserves draft and selection; set busy state per action; catch errors through existing inline error/toast path. Ensure buttons type="button" and accessible labels. Voice recorder should stop tracks on end/cancel/unmount.

- [ ] **Step 4: Run full suites**

Run: `npm --prefix frontend test && npm --prefix frontend run build && .venv/bin/python -m pytest -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/types.ts frontend/src/components/NoteEditorPage.tsx \
  frontend/src/components/NoteEditorPage.test.tsx frontend/src/components/MarkdownView.tsx \
  app/main.py app/capture.py frontend/src/api.ts tests/test_api.py
git commit -m "feat: attach files capture links and record voice memos"
```

---

### Task 3: Quick capture inbox and freeform visual notes

**Files:**
- Create: `frontend/src/components/QuickCaptureDialog.tsx`
- Modify: `frontend/src/App.tsx` (open dialog + keyboard shortcut)
- Modify: `frontend/src/components/Home.tsx` (capture button in topbar)
- Modify: `frontend/src/components/SidePanel.tsx` or `NoteEditorPage.tsx` (Sketch note action uses attachment upload + image embed)
- Modify: `frontend/src/styles.css`
- Test: `frontend/src/components/QuickCaptureDialog.test.tsx`
- Test: `frontend/src/components/Home.test.tsx`

**Interfaces:**
- `QuickCaptureDialog({ open, onOpenChange, onCreated })`: compact textarea + optional title; `Capture` validates non-empty, calls `api.createMap(deriveTitle(seed), seed, { tags: ["inbox"] })`, resets and calls `onCreated(mapId)`; `Cancel` closes without API call. Keyboard `Meta/Ctrl+Shift+K` opens from landing and project mode (except when typing in inputs/contentEditable).
- Landing topbar gains `Capture` button opening the dialog; created map opens via existing `onOpenMap`.
- Freeform visual note: NoteEditorPage toolbar adds `Sketch image` file input (same attachment pipeline) and inserts `![Sketch](url)` at cursor; a node's body with embedded image renders in MarkdownView; image nodes can be titled `Sketch` and added through existing Add child workflow (no new node type/storage).

- [ ] **Step 1: Write the failing tests**

`QuickCaptureDialog.test.tsx`: empty submit shows error; typing + Capture calls `api.createMap("...", "...", { tags: ["inbox"] })` and `onCreated(id)`; cancel no call; Ctrl/Cmd+Shift+K dispatched on document opens dialog. `Home.test.tsx`: Capture button opens dialog. `NoteEditorPage.test.tsx`: selecting an image through Sketch image uploads and inserts `![Sketch](url)`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm --prefix frontend test -- src/components/QuickCaptureDialog.test.tsx src/components/Home.test.tsx src/components/NoteEditorPage.test.tsx`
Expected: FAIL because dialog/controls are missing.

- [ ] **Step 3: Implement quick capture and visual notes**

Build QuickCaptureDialog using existing dialog/input/button styles; manage global shortcut in App with input-focus guard. Reuse attachment upload helper in NoteEditorPage for sketch image insertion. Ensure dialogs trap/return focus/close on Escape per existing Dialog behavior. Update README capture note if needed.

- [ ] **Step 4: Run full suites**

Run: `npm --prefix frontend test && npm --prefix frontend run build && .venv/bin/python -m pytest -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/QuickCaptureDialog.tsx frontend/src/components/QuickCaptureDialog.test.tsx \
  frontend/src/App.tsx frontend/src/components/Home.tsx frontend/src/components/Home.test.tsx \
  frontend/src/components/NoteEditorPage.tsx frontend/src/components/NoteEditorPage.test.tsx \
  frontend/src/styles.css
git commit -m "feat: add quick capture inbox and sketch notes"
```
