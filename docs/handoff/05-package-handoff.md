# 05 — Package (compile_package)

Deterministic, no AI. Input: a committed map with a `brief` node. Output: `<data-root>/packages/<map-id>.md`.

Algorithm: take the brief node; walk its subtree; pull `decision` nodes (title + body), parked `question`
nodes, `rejected` nodes + reason, `evidence` nodes; take goal/scope/acceptance criteria from the brief body;
list node refs with ids; append full bodies of brief + decision nodes under "Detail"; copy the seed text.

Template:

```markdown
---
package: <map-id>
title: <map title>
generated: <ISO timestamp>
status: committed
---

# <Title>

## Goal
<brief: goal paragraph>

## Scope
<brief: in / out>

## Decisions
- **<decision title>** — <one-line rationale> <n-xxxxxx>

## Open questions (parked)
- <question title> <n-xxxxxx>

## Rejected alternatives (do not re-propose)
- <title> — <rejected_reason> <n-xxxxxx>

## Evidence
- <title> — <body or link> <n-xxxxxx>

## Acceptance criteria
- [ ] <criterion>

## Map
<tree outline: center → children … with ids; cross-links list>

## Detail
### <brief title> (n-xxxxxx)
<body>
### <decision title> (n-xxxxxx)
<body>
```

Consumers: Hermes (task note/spec), OpenCode (repo spec), Noble-4 builder order — one file, pasted or
referenced. Package is regenerable; overwriting is fine.
