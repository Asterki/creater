# 02 — Data Model & Storage

Data root (Docker volume, git repo, Syncthing folder):

```
<data-root>/
  maps/
    <map-id>/                 # slug of the title, e.g. noble-ui-redesign
      map.md
      nodes/
        <node-id>.md          # n-xxxxxx
  packages/
    <map-id>.md               # written by compile_package
  cache/                      # derived, gitignored
```

## map.md

```markdown
---
id: noble-ui-redesign
title: Noble UI redesign
status: shaping            # shaping | parked | committed | archived
created: 2026-12-29T14:03:00-06:00
updated: 2026-12-29T14:20:00-06:00
tags: []
---

## Seed

<the original paragraph, verbatim>
```

## Node file

```markdown
---
id: n-k3f9q2
map: noble-ui-redesign
type: concept              # idea | concept | question | decision | evidence | branch | brief | project
status: active             # active | answered | parked | rejected | committed
title: One-line label on the map
parent: n-a1b2c3           # tree parent; null/absent only for the center (type: idea)
edges:                     # cross-links declared ON THIS node
  - to: n-d4e5f6
    rel: leads-to          # leads-to | depends-on | blocks | supports | answers | source-of
draft: true                # agent-written, not yet red-penned
created: 2026-12-29T14:05:00-06:00
updated: 2026-12-29T14:05:00-06:00
pos: [412, -180]           # optional manual canvas position
answered_at: null          # questions only
rejected_reason: null      # required when status=rejected
---

Markdown body — the note. Short. Fer and the agent both write here.
```

## Rules

- Exactly one center node per map: `type: idea`, `parent: null`. It is the only parentless node.
- Tree = `parent` pointers, ≤1 parent each. `edges` = directed cross-links declared on the source node,
  stored once. Validate: no self-links, no duplicate (to, rel), target exists in the same map.
- IDs: map-id = kebab slug of the title (dedupe with `-2`, `-3`); node-id = `n-` + 6 chars lowercase
  base36. Immutable once created.
- Rejected nodes stay in `nodes/` with `status: rejected` + `rejected_reason`. Hidden in the UI by default;
  the agent reads them via `get_graveyard`.
- `answer_question`: append a `## Answer` section to the body, `status: answered`, `answered_at` set.
- Atomic writes: temp file + rename. The file watcher (or the MCP handler itself) reloads the in-memory
  graph and emits SSE. The app is the only writer of the tree.
- Frontmatter: YAML via python-frontmatter; serialize with a stable key order so diffs stay small.
- Delete: only childless nodes; otherwise reject instead.
- Move: reparent allowed; reject moves that create a cycle.

## Git

- The data root is a git repo. After every mutation batch (debounced 1–2 s):
  `git add -A && git commit -m "creater: <verb> <node-id|map-id> (<type>)"`.
- Author `Creater <creater@noble3.local>`. No push unless `CREATER_GIT_PUSH=1` and a remote exists
  (remotes attached later by Fer).
- Missing repo on boot → `git init` + initial commit.

## Syncthing

- Dedicated folder solely for Creater data (label "Creater"), synced out to Fer's devices.
- `.stignore`: `.git/`, `cache/`. Single-writer rule: only the app writes; devices receive snapshots.
