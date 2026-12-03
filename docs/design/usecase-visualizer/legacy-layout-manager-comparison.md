# Legacy `LayoutManager` Comparison & Open Layout Issues

**Status:** Working notes — captures an in-progress discussion, not an approved
design. Nothing here is frozen; several items end in an open question.

**Purpose:** Avoid re-deriving the legacy-vs-current delta from scratch next
session. Legacy source referenced throughout:
`C:\p4\views\83rel\Common\Libraries\UseCaseVisualizerControl\DiagramMiddleware\LayoutManager.cs`.
Current implementation:
`packages/react-app/src/widgets/graph-designer/lib/level-view-layout.ts`.

---

## 1. How the legacy `LayoutManager` works

One WPF-coupled class (`RefreshLayout`) that lays out the whole diagram in a
single imperative pass, mutating `X`/`Y`/`Width`/`Height` directly on live
controls. No intermediate "container" concept exists — the finest grouping
level is the subgraph; modules/switches/subsystems/subgraph-proxies attach
directly to a subgraph via `SubgraphId`.

1. **Flatten to a row/column grid.** Every node is wrapped in a
   `DataViewModel`/`GridRowColumnTag`. A hand-rolled BFS
   (`UpdateViewModelsWithRowColumn`) finds connected components ("groups");
   a hand-rolled topological sort assigns column numbers by longest-path
   distance; rows are assigned by order-within-column.
2. **Two-level recursion.** Parents (subgraphs) are grid-placed first
   (`InitializeParentRowColumnInfo` → `UpdateViewModelsWithRowColumn`); each
   parent's children are then grid-placed again with the same algorithm
   (`InitializeGraphRowColumnInfo` → `ArrangeGraphControl`).
3. **Device-type column splitting** (`UpdateViewModelsWithRowColumnBasedOnDeviceType`) —
   a special-cased heuristic that peels "device" subsystems/proxies out of
   the first/last column so devices don't interleave with regular nodes.
4. **Manual port/bus-strip placement** — unattached data ports split
   input(left)/output(right) with an even/odd spacing formula; bus strips
   snap next to those ports.
5. **Final centering** — if the laid-out content is smaller than the
   viewport, translate everything to center it.

**The property that matters for this comparison:** `RefreshLayout` is a
stateless, full recompute every time it runs. Position is _derived from
structure_ (row/column index × accumulated cell sizes) and read from each
control's _current_ `Width`/`Height` — it is never inferred after the fact
from an opaque layout engine's output. Every node, connected or not, gets a
deterministic grid slot (orphans default to column 0). Sibling regions are
non-overlapping **by construction**, recursively, because grid accumulation
(`currentX += columnWidth + margin`) only ever moves forward.

---

## 2. How the current implementation works

Pure, async pipeline over plain data
(`level-view-layout.ts: layoutLevelView`), no UI coupling:

1. **`runSubgraphElkPass`** — delegates intra-subgraph module layout to ELK
   (`elkjs`, layered algorithm), per subgraph. Gives ELK a **flat** pool of
   that subgraph's modules + intra-subgraph links — ELK has no concept of
   containers.
2. **`splitContainers`** — detects when ELK's positions have separated a
   container's modules into disconnected x-clusters and splits that
   container into logical parts (`<id>:part-N`) so it renders as two boxes
   with the same container identity instead of one box stretched/bent
   around a foreign module.
3. **`computeBoundingBoxes`** — builds boxes bottom-up (module → container →
   subgraph) from ELK's module positions, and relativizes coordinates to
   each parent.
4. **Inter-subgraph placement** — `assignSubgraphColumns` (Kahn's-algorithm
   column assignment, with explicit cycle-detection logging) +
   `enforceSubgraphGaps` (push-down overlap resolution) replace legacy's
   grid for the outer (subgraph) level.
5. **Boundary-subsystem wrapping** — shifts/wraps positioned content inside
   a synthetic subsystem box for drill-down views. No legacy equivalent.

Each stage is an independently testable pure function (see
`tests/widgets/graph-designer/lib/level-view-layout.test.ts`).

---

## 3. Where the current approach is already better

- ELK's layered algorithm (crossing-minimization, battle-tested) instead of
  a hand-rolled BFS + topo-sort + manual row packing.
- Pure functions, no UI coupling — testable without a live control tree.
- Clean decomposition vs. one 950-line class with nested regions.
- `splitContainers` is a more principled fix for "disconnected cluster
  inside one container" than legacy's copy-pasted device-column heuristic.
- Graceful ELK-failure handling (logs, returns unpositioned graph) vs.
  legacy's bool-return-and-hope.

This is why porting legacy's algorithm wholesale is **not** the direction —
see `[[project_layout_algorithm_refactor]]` memory: ELK was adopted
specifically to get better layout quality than the legacy grid produced.

## 4. Gaps worth validating as real requirements (not yet investigated further)

- No unattached/dangling data-port layout (legacy's `ArrangeDataPorts`) —
  grep for `unattached`/`busPortStrip` in current `src/` found nothing.
- No bus-port-strip placement equivalent.
- No device-type-aware column pinning.
- No final viewport-centering pass (likely superseded by canvas
  zoom-to-fit, but unconfirmed).

---

## 5. Issue catalogue — container overlap bugs

All four issues below trace to variants of one root cause: **ELK gives
disconnected ("orphan") modules an arbitrary position, and
`computeBoundingBoxes`/`splitContainers` try to reverse-engineer container
grouping from that position after the fact.** Legacy never has this
ambiguity because it decides grouping from the dependency graph before any
coordinate exists, and it has no intermediate container level at all.

### Issue 1 — container rendered as two boxes when a disconnected module dropped in

- **Root cause:** `splitContainers`'s split decision was purely positional —
  any foreign-container module landing between two of this container's
  module x-positions triggered a split, with no check that the "wedge"
  module was topologically related.
- **Fix landed:** gated the split on `isLinkedToContainer` (built from
  `buildIntraSubgraphAdjacency`) — a foreign module in the gap only counts
  if it has a real data link into the container.
- **Status:** Fixed, tests green (710/55 suite).

### Issue 2 — orphan module widens the container's own gap-detection range

- **Root cause:** even with fix 1, an orphan's own arbitrary ELK position
  could widen the container's `cXs` range enough to wrongly wrap in an
  unrelated, genuinely-linked sibling container.
- **Fix landed:** excluded zero-link modules from contributing to `cXs`
  (`anchoredMods = cMods.filter(m => adjacency.has(m.id))`).
- **Status:** Fixed. Verified independent of fix 1 (disabling fix 1 alone
  broke its regression test).

### Issue 3 — sibling container renders visually nested/overlapping

- **Repro:** dropping an unconnected module into container `0xE000000E`
  causes unrelated sibling `0xE0000040` to render inside its box.
- **Root cause:** `computeBoundingBoxes` draws a container's box as the
  min/max rectangle over _all_ its modules' ELK positions, including the
  orphan's far-flung one. Confirmed with real (unmocked) `elkjs`:
  `cnt-E` (x:16-688, y:56-380) fully enclosed `cnt-40` (x:16-208, y:196-380).
- **Fix drafted but paused:** plan at
  `C:\Users\dnaidu\.claude\plans\rustling-stirring-manatee.md` — a
  `repositionOrphanModules` pass between `splitContainers` and
  `computeBoundingBoxes` that snaps orphans below their container's
  anchored-module bbox. **Known accepted limitation in that plan:** doesn't
  solve overlap when a container has zero anchored modules (nothing to
  anchor against).
- **Status:** Paused — superseded by the Section 6 redesign discussion
  below, which addresses issues 1–3 together rather than patching #3 alone.

### Issue 4 — possible wrong-container drop-target resolution

- **Observation:** in the live repro screenshot, the dropped module landed
  in container `0x40` rather than the container actually dropped onto
  (`0xE000000E`).
- **Suspect:** `resolveModuleDropTarget`
  (`features/graph-designer/lib/module-operations.ts`) returns a
  container's `naturalId` (display number) instead of `containerSystemId`
  for the container-drop case.
- **Status: still open, unresolved.** Repo search found `resolveModuleDropTarget`
  has no production call site (only a test, an index re-export, and some
  design docs) — the live drop handler
  (`usecase-visualizer.tsx` → `resolveDropTarget` in
  `features/usecase-visualizer/lib/drop-target.ts`) correctly reads
  `containerSystemId`. Never confirmed whether this is a real contributing
  bug or a red herring. **Worth a fresh look before closing.**

---

## 6. Redesign direction for issues 1–3 (proposed, not yet committed)

### 6.1 The key correction from discussion

Initial framing ("give ELK the container hierarchy and splitting becomes
unnecessary") was **wrong** — caught via a concrete counter-example:

> Module A (container A) → Module B (container B) → Module C (container A)

This is a _genuine_ split: container A's modules are topologically forced
apart by a real dependency routed through a different container. Rendering
A as two boxes (same container id, two parts) is correct — forcing them
into one contiguous region would mean bending the A↔B edge backward or
breaking left-to-right flow. Legacy has no answer for this case at all
because it has no container level between subgraph and module — the
problem is unique to the current data model, not something legacy solved
and we're failing to copy.

So "container splitting" is a **real, necessary feature**, distinct from
the orphan-overlap artifact. The two problems were conflated because both
currently go through one mechanism (`splitContainers`'s positional x-range
check), which can't tell "foreign module here because of a real dependency"
apart from "foreign/orphan module here because ELK had nowhere else to put
it."

### 6.2 Proposed split of responsibilities

- **Split decision → pure topology, pre-ELK.** Compute a per-module
  topological layer/order within the subgraph from the dependency graph
  alone — the same longest-path idea `assignSubgraphColumns` already uses
  for subgraphs, applied one level down to modules. No coordinates
  involved. A container splits when a foreign module's layer falls
  strictly between two of its own modules' layers _and_ that foreign
  module is actually linked into the container. This:
  - Keeps the A→B→C genuine-split case correct.
  - Keeps the existing "mutually-unlinked-but-individually-anchored"
    non-split case correct (two modules in one container, each linked
    elsewhere but not to each other, must _not_ split).
  - Makes orphans structurally incapable of triggering a split (no edges →
    no meaningful layer relative to anyone) — replaces fixes 1 and 2's
    positional patches with one topological rule, no separate "exclude
    orphans from the x-range" step needed.

- **Geometry → ELK, hierarchical.** Once the (possibly-split) containers are
  decided, hand ELK the finalized container set as compound/parent nodes
  (`elkjs` nested `children` + `elk.hierarchyHandling: 'INCLUDE_CHILDREN'`)
  for the actual x/y layout. ELK then guarantees sibling containers never
  overlap and sizes each container from its own children — this is ELK's
  core designed use case for compound graphs, not a workaround. Orphans get
  placed deterministically inside their own container's region instead of
  an arbitrary flat-graph position. This removes the need for
  `repositionOrphanModules` and the positional box-inference in
  `computeBoundingBoxes` — fixing issue 3 structurally rather than with
  another targeted patch, and it supersedes the issue 1/2 fixes with one
  mechanism instead of two.

### 6.3 Open items before this becomes a real design

- **Unverified:** whether `elkjs`'s hierarchical layout
  (`hierarchyHandling: 'INCLUDE_CHILDREN'`) produces good inter-container
  edge routing/crossing-minimization within a subgraph. High confidence
  it's supported (core ELK use case) but not yet spiked against a real
  fixture (e.g. the issue-3 repro graph).
- **Not yet decided:** whether to spike this before writing a full design
  doc, or write the design first and validate during implementation.
- **Not yet decided:** how this interacts with `logicalContainerId`
  part-numbering — under the new split rule, does part assignment change
  at all, or just the trigger condition for creating parts?

---

## 7. Pipeline question — whitespace left behind when collapsing a subgraph

### 7.1 Symptom

Collapsing a subgraph in the current tool leaves a large gap where the
subgraph's full extent used to be. Legacy shows no such gap.

### 7.2 Root cause (confirmed, not a bug — a deliberate design choice)

`apply-collapses.ts`'s own comment: _"No layout runs — the proxy inherits
the subgraph's position... the Visualizer fits the view when
subgraphProxies.length changes."_ Confirmed in
`usecase-visualizer-design.md` → Collapse: the Visualizer only calls
`fitView()` (camera zoom/pan) when `subgraphProxies.length` changes — it
never re-flows sibling node positions.

The proxy box (`NODE_DIMENSIONS.subgraphProxy` = 240×60) drops into the
exact x/y the full subgraph occupied. Every sibling subgraph keeps the
position assigned when layout last ran against the _expanded_ graph.
`fitView` just re-frames the camera around a bounding box that now has a
hole in it — the hole gets relatively larger the bigger the collapsed
subgraph was.

**Why legacy doesn't have this:** `RefreshLayout` is a stateless full
recompute every time it runs, reading each control's _current_ collapsed/expanded
size. There's no stale layout to leave gaps in.

### 7.3 Options (none chosen yet — open question for next session)

| #   | Approach                                                      | Pro                                                                                                                                                                                                                                                                                                                                                                                                     | Con                                                                                                                                                                                   |
| --- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Status quo** — viewport-only, no relayout                   | Spatially stable: collapsing/expanding one subgraph never moves any other node. Cheap.                                                                                                                                                                                                                                                                                                                  | Whitespace, scales with collapsed subgraph size.                                                                                                                                      |
| 2   | **Full relayout on collapse** (legacy's behavior)             | Matches legacy exactly, zero gaps ever.                                                                                                                                                                                                                                                                                                                                                                 | Every sibling subgraph can shift; every subgraph's _internal_ ELK pass re-runs (expensive); loses in-subgraph position overrides for still-expanded subgraphs.                        |
| 3   | **Repack outer stage only (recommended as a starting point)** | The pipeline already separates an expensive per-subgraph ELK pass from a cheap outer stage (`assignSubgraphColumns` + `enforceSubgraphGaps` + subsystem tiling). Collapse only changes a box's _size_, not any other subgraph's internal contents — re-running just the outer packing stage with the proxy's small dimensions substituted in closes the gap with no ELK call and no module-level churn. | Sibling subgraphs still shift horizontally/vertically — buys "no whitespace," not "nothing moves." Same stability cost as option 2, just scoped to box-level instead of module-level. |

**Open question for the user:** is spatial stability on collapse (nothing
else moves) a hard requirement worth keeping the whitespace for, or should
neighboring subgraphs reflow to close the gap (matching legacy)? This
determines whether option 1 stays, or we move to option 3 (or 2).

---

## 8. Reference index

- Legacy source: `C:\p4\views\83rel\Common\Libraries\UseCaseVisualizerControl\DiagramMiddleware\LayoutManager.cs`
- Current layout: `packages/react-app/src/widgets/graph-designer/lib/level-view-layout.ts`
- Current collapse transform: `packages/react-app/src/widgets/graph-designer/lib/apply-collapses.ts`
- Paused orphan-fix plan: `C:\Users\dnaidu\.claude\plans\rustling-stirring-manatee.md`
- `docs/design/usecase-visualizer/usecase-visualizer-design.md` → Collapse section
- `docs/design/usecase-visualizer/level-view-orchestrator-notes.md` — pipeline stage boundaries (pre-layout vs. post-layout options)
- `docs/design/usecase-visualizer/simplified-subsystems-design.md` — example of the same pipeline integration-order pattern applied to a different feature
- Memory: `project_layout_algorithm_refactor` (two-level layout refactor R1–R7, already largely landed)
- Drop-target suspect: `features/graph-designer/lib/module-operations.ts` (`resolveModuleDropTarget`) vs.
  `features/usecase-visualizer/lib/drop-target.ts` (`resolveDropTarget`, the actual live handler)
