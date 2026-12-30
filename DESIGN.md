# Creater — Design System

Creater shares the GitHub Primer visual language of Tasker, Budget and Trainer in
the Armory: dense, functional layouts built from 1px borders and subtle surface
contrast rather than shadows or decoration. The app ships light and dark themes,
driven by the custom properties in `frontend/src/styles.css`. Dark is the
default reference theme; the choice persists in `localStorage` under
`creater.theme`.

## Tokens

### Colour

| Role | Light | Dark | Use |
| --- | --- | --- | --- |
| Canvas | `#ffffff` | `#0d1117` | Page background, panels, dialogs |
| Subtle surface | `#f6f8fa` | `#161b22` | Top bars, canvas grid, empty states, code |
| Raised surface | `#ffffff` | `#161b22` | Cards, node cards, dialogs, inputs |
| Surface variant | `#eaeef2` | `#21262d` | Hover and pressed neutral fills |
| Primary text | `#24292f` | `#c9d1d9` | Headings, body copy, icons |
| Muted text | `#57606a` | `#8b949e` | Secondary copy and labels |
| Faint text | `#6e7781` | `#8b949e` | Metadata, hints, placeholders |
| Border | `#d0d7de` | `#30363d` | Dividers, cards, inputs, outlines |
| Subtle border | `#eaeef2` | `#21262d` | Inner separators and quiet rows |
| Strong border | `#afb8c1` | `#484f58` | Hover outlines and graph edges |
| Primary | `#1f883d` | `#1f883d` | Filled primary actions and success |
| Primary hover | `#1a7f37` | `#238636` | Primary hover |
| Accent | `#0969da` | `#58a6ff` | Links, focus, selection, cross-links |
| Danger | `#cf222e` | `#f85149` | Destructive actions, rejection, errors |
| Warning | `#9a6700` | `#d29922` | Drafts, parked maps, caution badges |
| Purple | `#8250df` | `#bc8cff` | Evidence node type |

Soft counterparts (`--primary-soft`, `--accent-soft`, `--danger-soft`,
`--warning-soft`, `--purple-soft`) are the only fills used for badges, banners
and inline states. Pair each soft fill with its matching `--*-border` token and
a readable semantic text colour. Status is always shown with text as well as
colour.

Node types use the semantic accents: idea/brief/project green, question red,
decision blue, evidence purple and branch amber. Map and node statuses use the
same scale: active/shaping green, parked/draft amber, committed blue,
rejected/archived red, answered solid green.

Theme-specific tokens cover focus rings, dot-grid colour, tooltips, toasts,
shadows and the dialog scrim so every rule resolves correctly in both themes.

### Typography

- Sans: `Mona Sans, -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif`
- Mono: `SF Mono, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace`
- Body: `14px`, line-height `1.5`.
- Brand title: `16px`, weight `600`; view/panel titles: `18–20px`, weight `600`.
- Section headings: `18px`, weight `600`.
- Node card titles: `13.5px`, weight `600`, clamped to two lines.
- Use the mono stack only for identifiers, counts, status metadata, edge labels
  and code.

### Shape and spacing

- 4px density grid: `4 / 8 / 16 / 24px` steps.
- Radii: `4px` small, `6px` medium/large; never above `6px` on cards, inputs,
  buttons or dialogs. Only status pills, count badges, the canvas hint and the
  circular question glyph are fully rounded.
- Elevation comes from 1px borders and surface contrast. Cards, panels and node
  cards carry no outer shadow; only dialogs, toasts and tooltips use
  `--shadow-md`.
- Focus uses a visible accent ring (`--focus`) with a soft halo (`--focus-ring`)
  in both themes.

## Theme behaviour

- `document.documentElement.dataset.theme` is exactly `light` or `dark`;
  `index.html` starts with `dark` so there is no light flash on first paint.
- Both Home and project top bars carry the same icon button: a sun in dark mode
  (switch to light) and a moon in light mode (switch to dark). The accessible
  label names the action.
- The chosen theme is stored in `localStorage` (`creater.theme`); when storage is
  unavailable the app still switches for the current session.
- Every colour rule uses the tokens above — no hardcoded light-only surfaces or
  shadows.

## Layout

- **Home:** 52px sticky top bar with the node mark, "Creater" wordmark,
  Capture, Search, Questions, Settings and theme toggle on the subtle surface.
  The workspace is a centered single column on the dot-grid canvas: a large
  two-line "What are we creating today?" heading, a root-node idea composer with
  connector ports and an options disclosure containing a **Template** select
  (None, Decision, Research question, Project brief), optional Working title,
  Status, and Tags, seed prompt pills, then the maps list as
  graph-glyph rows, then a **Rediscover** panel when a pair or revisit rows
  exist (pair cards with **Open left** / **Open right**, revisit rows, and a
  **Shuffle** button that reloads with a new seed), then a **Revisit** section
  only when parked maps or open questions exist. Revisit lists parked map rows
  and up to the three oldest open questions, with an **Open questions** button;
  parked maps appear only in Revisit, not in the main Maps list. On wide screens
  a decorative idea-type constellation floats behind the hero with a slow
  dash/drift motion (hidden below 1280px and reduced-motion safe). Mobile keeps
  the same centered column with tighter spacing.
- **Search page:** same shell and 52px top bar as Settings (Back, Search title),
  with a **Search maps** heading, a debounced search input and Search button,
  Type/Status/Tag filter selects (rejected omitted from Status; tag options come
  from results), and question-row results showing map title, node title, snippet,
  status badge, and type. Rows open the map at the node; the prompt reads
  `Search across your maps.` and the empty state reads `No matches.`
- **Questions page:** same shell and 52px top bar as Settings (Back, Questions
  title), with an **Open questions** heading, count, Refresh button, and
  question rows showing map title, title, and wrapping snippet. Rows open the
  map with that question selected; the empty state reads `No open questions.`
- **Project mode:** 52px top bar (back, map title, status select, Graveyard,
  Outline, Map health, Decisions, Synthesize, Package, Fork, History, Undo,
  Redo, Think menu, Hermes, Presentation, theme toggle); full-bleed graph canvas
  below; 420px right side panel for node details; dialogs overlay the canvas.
  The Think menu is a raised surface with border, 6px radius and `--shadow-md`.
- **Mobile project mode (<= 720px):** top bar wraps the map title under the
  controls; button labels collapse to icons; the side panel fills the viewport.
- The canvas uses a themed dot grid as spatial reference. Parent edges are solid
  neutral lines; cross-links are curved accent dashed edges with a labelled chip.
- **Canvas craft and accessibility:** **Outline** (or `o`) replaces the canvas
  with a bordered, token-row tree of the map with indented rows, type icons,
  child counts, and collapse chevrons; the canvas itself shows matching
  chevron buttons on nodes with children. Collapse hides descendants in both
  views without mutating data. Arrow keys move selection by direction; Enter
  selects/links and Space toggles multi-select; shift-click also toggles
  selection and shows the bottom-center bulk-action bar (count, Set active, Set
  parked, Commit, Delete, Clear selection). A bottom-left SVG minimap with
  token strokes shows node dots and an accent viewport rectangle; click/drag or
  arrow/Enter keys pan without changing zoom, and it is focusable with a visible
  focus ring. **Presentation** (or `p`) opens a full-canvas subtle-surface
  overlay with a large title and Markdown body; Exit presentation and Escape
  return, background chrome is hidden and inert, and focus is restored. Minimap,
  presentation animation, and transitions respect reduced motion; the minimap
  hides at `<=720px`.

## Components

- **Buttons:** compact (`32px`), radius `6px`; primary actions are filled green,
  secondary actions use the raised surface with a border, destructive actions
  fill red only when confirmed. One primary action per region.
- **Side panel actions:** quick action buttons under the node title (Edit note,
  Add child, Link, Answer, Park/Resume, Commit, Reject, Delete). Type is a grid
  of icon+label buttons, not a dropdown; status changes are direct buttons. An
  **Appearance** section offers labelled Color and Icon selects (token-based
  node accents; defaults neutral/default) that patch the node and refresh it.
  Draft nodes show an **Accept draft** / **Discard draft** review row above the
  quick actions, and a **Think** section offers node thinking moves as direct
  secondary buttons. A compact tags row under the title and node id shows tag
  labels or `None`; **Edit tags** swaps in a comma-separated input with Save
  and Cancel. A **Related ideas** section renders below links only when scored
  cross-map matches exist, listing title, map title, and score badge; selecting
  one opens that map at the node.
- **Theme toggle:** 32px bordered icon button, same height and radius as other
  top-bar controls.
- **Inputs and selects:** 1px border, raised fill, accent focus ring; labels
  above the field. Mono only for identifiers and inline code.
- **Cards and panels:** raised surface, 1px default border, 6px radius, no outer
  shadow.
- **Map list:** separator rows, not detached cards. Each row shows title, node
  count and updated date, a status pill and a right arrow.
- **Node cards:** raised 220px cards showing title plus a two-line note snippet;
  default `active` status and type text are hidden (the type icon carries type).
  The root idea gets a stronger center border. Selected nodes use an accent
  ring; drafts use a dashed amber border; rejected nodes are muted, dashed red
  and reveal their reason on hover or focus; answered nodes get a green left
  edge. Color overrides apply token-based border/icon accents from the fixed
  Primer-style palette (neutral, green, blue, purple, amber, red) while keeping
  state borders distinguishable; Icon overrides swap the type glyph for the
  chosen icon. Nodes with children show a compact collapse chevron button that
  never replaces state border styling.
- **Full-page note editor:** Edit note opens a fixed full-viewport editor with
  Back to map, title, Markdown write/preview, and `Saving…`/`Saved` state.
  A compact toolbar offers Attach file, Sketch image, Add link, and Voice memo;
  actions upload or capture through the API and insert Markdown at the cursor,
  with action errors shown separately from save state. Attach and Sketch images
  upload attachments (images embed, other files link); Add link inserts the
  fetched title and description excerpt; Voice memo records and uploads audio
  where supported. Autosave debounces 700ms and flushes on Back, Escape,
  visibility change and unmount; a failed save keeps the draft open with Retry
  save.
- **Canvas linking and motion:** Link puts the canvas in link mode; clicking a
  target node shows sentence-case relation buttons for the full vocabulary
  (leads to, depends on, blocks, supports, answers, source of, opposes,
  assumes, alternative to, questions, related to). Selecting a node pans it
  into the visible area beside the 420px panel. Dragging pushes overlapping
  neighbours apart; **Tidy layout** restores a clean radial layout and fits
  the view.
- **Badges and pills:** compact, sentence case, soft semantic fill and border;
  mono for counts and identifiers.
- **Dialogs:** compact centred modal over the themed scrim with a header,
  message and right-aligned actions. The package dialog shows output on the
  subtle surface with Copy. The **Map health** dialog shows counted sections
  for Contradictions (node pair plus reason), Orphans, and Open questions
  (active and parked); node titles are buttons that select the node on the
  canvas and close the dialog, and empty sections read `None.` The
  **Decisions** dialog lists non-rejected decision nodes newest first, each row
  with a decision icon, title, snippet, and status pill; selecting a row
  selects the node and closes the dialog, and the empty state reads
  `No decisions yet.` The **Synthesize** dialog is a 640px modal with a Format
  select (Brief, Outline, Decision memo, Research summary), a scrollable node
  checklist grouped by parent with Select all/Clear and status badges, a
  mono Markdown preview with Copy Markdown and Download .md, and an Outcome
  note textarea with Save outcome. Empty outcomes are optional; saving trims
  and caps at 20,000 characters. The **History** dialog saves labelled
  checkpoints and lists them newest first with created time and node count.
  Each checkpoint row has **Compare** and **Restore** actions: Compare loads
  an inline diff with Added, Removed, and Changed sections (current titles and
  changed field names; empty sections read `None.`) with inline loading and
  error states, while Restore confirms before replacing the map. Undo/Redo
  live in the project top bar as icon+label buttons; `Ctrl/Cmd+Z` undoes and
  `Shift+Ctrl/Cmd+Z` redoes when focus is not in a text field and the note
  editor is closed. The **Quick capture** dialog is a compact modal with an
  optional Title, a required idea textarea, an inline validation error, and
  Capture/Cancel actions; it creates a shaping map tagged `inbox` and opens it.
  Escape, Cancel, or the scrim closes it, focus starts in the idea field, and
  `Ctrl/Cmd+Shift+K` opens it from the landing page or project mode unless focus
  is in an input, textarea, select, or editable field.
- **Rediscover panel:** sits below Maps and above Revisit, shown only when a
  pair or revisit rows are returned. The pair shows two node cards (map title,
  title, snippet) with **Open left** / **Open right**; revisit rows reuse
  question-row styling; the **Shuffle** button in the heading reloads with a new
  seed and disables while loading.
- **Revisit panel:** sits below Maps and reuses map-list/question-row styling.
  Question rows show map title, question title, and snippet and open the map
  at that node; parked map rows open the map.
- **Markdown:** sans headings, mono inline code and fenced blocks on the subtle
  surface; links use the accent.
- **Empty states:** a dashed neutral container with one line of direction. An
  empty map offers **Add first idea** (inline title + optional note) instead of
  a dead-end instruction.

## Hermes dock

- A compact composer bar (`Ask Hermes…`, Send, Model, Stop) sits bottom-center
  over the canvas. Sending expands a bottom sheet overlay (max 60vh desktop,
  full-height on mobile) with transcript, streaming text, tool lines, approval
  cards and a collapse control; it is never a split column.
- Sessions are per map (`creater-<map_id>`) on the remote Hermes API server;
  history reloads from Hermes messages when the dock opens.
- The model popover uses selects populated from Hermes `/api/model/options`
  (provider, model, reasoning) and stores the preference in localStorage.
- Approval cards show the command with `Approve once` and `Deny`; Creater's
  proxy rejects all other choices.
- Thinking moves prefill the composer with an editable prompt and focus it;
  they never auto-send. Drafts are accepted or discarded from the side panel,
  not from Hermes. **Interview me** asks one question at a time, records
  answers with MCP tools while creating new nodes as drafts, and stops for
  approval before any tool that changes existing nodes.
- When Hermes is unconfigured or unreachable, the dock shows one plain-language
  line and disables the composer without affecting the rest of the app.

## Writing and usability

- Keep copy short and active. Labels name what the control does: "Create map",
  "Save changes", "Package", "Add first idea".
- Let placeholders and layout carry the instructions; avoid explanatory
  paragraphs in the main flow. No feature tour or onboarding text.
- Home requires a title or an idea, not both; the map opens immediately with no
  seed-saved banner.
- Empty states point to the one next action in a single sentence.
- Prefer direct manipulation: click a map row to open it, click a note preview
  to open the full editor, click type/status buttons directly, link by clicking
  a target node, use the top-bar theme button anywhere.
- Leaving a project is immediate (no confirmation dialog); edits are saved
  before navigation.
- Errors state what failed and how to fix it; destructive actions require
  explicit confirmation and use the danger style only at that point.

## Anti-patterns

- No serif or editorial display typography.
- No warm paper, green-tinted or decorative gradient page backgrounds.
- No soft or coloured shadows on cards, panels, buttons or node cards.
- No dark top bar or glassmorphism on the light theme; top bars use the subtle
  surface in both themes.
- No corner radii above `6px` except pills, badges and the question glyph.
- No hardcoded colours that break in either theme.
- No status conveyed by colour alone.
- No instructional walls of text or feature-tour copy.
