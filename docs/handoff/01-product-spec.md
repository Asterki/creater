# 01 — Product Spec

## Objects

- **Map** = one idea. Exactly one center node (`type: idea`, no parent). Tree edges (`parent`) grow outward;
  typed cross-links connect any two nodes.
- **Node** = one concept: short title on the map + markdown body. Types: `idea` (center, one only),
  `concept`, `question`, `decision`, `evidence`, `branch` (alternative direction), `brief` (committed
  shape), `project` (brief that becomes work).
- **Cross-links** (`edges`, directed): `leads-to`, `depends-on`, `blocks`, `supports`, `answers`, `source-of`.
- **Node statuses**: `active`, `answered` (questions), `parked` (open, deferred), `rejected` (graveyard +
  reason), `committed` (brief/project).
- **Map statuses**: `shaping`, `parked`, `committed`, `archived`.

## Flows

### F1 Home
Map list cards: title, map status, node count, updated-at. Primary action: **New idea** → textarea, paste
the seed paragraph → creates the map (status `shaping`, seed stored) → opens the map with a banner:
"Seed saved — ask the creater agent to shape it." (The app never calls an LLM.)

### F2 Intake (agent-side) — paragraph → map
1. Agent calls `get_map`/`create_map`; if the map was made from the UI, it uses it.
2. Splits the paragraph into atomic concept nodes: one concept each; nothing invented beyond what the text
   supports; gaps become `question` nodes, not guesses.
3. Picks the center node = the node that best summarizes the whole idea; everything else hangs off it
   (parent or typed cross-link). If two candidates are equally plausible → one question node, not a silent choice.
4. All agent-created nodes are `draft: true`.

### F3 Project mode
Selecting a map makes it the entire app: canvas full-viewport, slim top bar (map title, status, graveyard
toggle, Package, exit). Exit is deliberate: back button → confirm ("Leave this project?"). No navigation
that can lose the map accidentally.

### F4 Map canvas
- Auto radial tree layout from the center; drag a node to move it (position persisted); zoom/pan; fit-to-view.
- Parent edges solid and thin; cross-links curved, dashed, labeled with the relation; hover highlights the chain.
- Node card: title (1–2 lines) + type icon + status badge. Draft = dashed outline + `draft` chip.
  Open question = "?". Answered = check. Rejected hidden unless the graveyard toggle is on (then dimmed,
  reason on hover).
- Click node → side panel: markdown viewer/editor, meta (type, status, parent, links), actions: add child,
  add cross-link, edit type/status, reject (reason required), park, answer (questions), delete (childless only).

### F5 Red-pen
Saving an edit in the panel clears `draft` on that node. Agent drafts stay visible-but-marked until then.

### F6 Interrogation (agent-side)
One question per turn, written as a `question` node. Fer answers in Hermes chat → agent calls
`answer_question` → node flips to `answered`, answer text lands in the body. A settled answer may spawn a
`decision` node.

### F7 Commit
When the agent judges the gaps closed it says so; Fer confirms in chat → agent writes the `brief` node
(goal, scope, decisions, open questions, rejected alternatives, acceptance criteria — linking its source
nodes) and sets the map status to `committed`. Open questions stay as `parked` nodes.

### F8 Package (app-side, deterministic, no AI)
"Package" button on a map with a brief → compiles `packages/<map-id>.md` from the brief subtree (format in
05), shows text + copy button + wrote path. This is the only moment anything leaves the map.

### F9 Park / resume
Any map can be parked (`parked`); it stays listed and reopens as it was. Node positions persist; the camera
and graveyard toggle do not.
