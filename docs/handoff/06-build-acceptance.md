# 06 — Build Plan & Acceptance

Each milestone ends in a verifiable check. "Done" = check passed with evidence (test output, curl, git log,
file listing), not a claim.

- **M1 — Store + API + MCP.** Create a map, add nodes/links via MCP from a script; files land in the §02
  layout; git auto-commits each batch; SSE fires. Check: `pytest` green; `git log` shows commits; `find`
  matches the layout; a bad write (second center, cycle, unknown rel) is rejected with a clear error.
- **M2 — UI.** Home list + New idea; open map → project mode; canvas renders tree + cross-links; node panel
  edits markdown → file saved, committed, draft clears; answer question flips status; reject requires
  reason; graveyard toggle; exit confirm. Check: walkthrough checklist + a headless smoke if cheap.
- **M3 — Agent loop (after app; Fer + Artyom).** Hermes profile `creater` connected over MCP: seed paragraph
  → split into nodes visible live in the UI; one question node per turn; `answer_question` flips it. Check:
  recorded session + resulting map state.
- **M4 — Commit + Package.** Brief node → map `committed` → Package button writes `packages/<id>.md` with
  every section filled per the 05 template. Check: diff against a fixture.
- **M5 — Docker on Noble 3.** `docker compose up -d`; container restarts with data intact; `/healthz` ok;
  `/mcp` rejects requests without the token and works with it. Check: curl + browser from LAN.
- **M6 — Ops.** README (env, port, data dir, backup = git remote), `.env.example`, `make test`.

## Non-goals v1
See README: no auth system, no in-app LLM, no mobile, no cross-map links, no multi-device editing.
