# Manual Usecase Design

Requirements: [requirements.md](./requirements.md)

**Date:** 2026-11-30
**Status:** Approved design

## 1. Decision

Compose a session-local manual-usecase slice into GraphDesignerStore. It holds
selected subgraphs, directional link-group intent, and materialized data/control
links in one serializable boundary. This makes Add/Remove propagation atomic,
preserves group membership during subsystem navigation, and keeps live graph
reconciliation deterministic.

Rejected alternatives:

1. Reuse excluded-links state: it is the inverse of explicit inclusion.
2. Infer links from graph edits at Apply: manual topology must remain
   explicitly user-controlled.

## 2. Store

**New file:**
packages/react-app/src/features/graph-designer/model/manual-usecase-slice.ts

```ts
interface ManualUsecaseSlice {
  manualControlLinksById: Record<string, ManualLinkSelection>;
  manualDataLinksById: Record<string, ManualLinkSelection>;
  manualLinkGroupsById: Record<string, ManualLinkGroup>;
  manualSubgraphsById: Record<string, SubgraphKvSelectionDto>;
  addManualLink: (link: ManualLinkSelection) => void;
  addManualSubgraph: (selection: SubgraphKvSelectionDto) => void;
  clearManualUsecase: () => void;
  reconcileManualUsecase: () => void;
  removeManualLink: (kind: 'control' | 'data', id: string) => void;
  removeManualSubgraph: (id: string) => void;
}

interface ManualLinkSelection {
  destinationSubgraphSystemId: string;
  linkKind: 'control' | 'data';
  sourceSubgraphSystemId: string;
  systemId: string;
}

interface ManualLinkGroup {
  destinationSubgraphSystemId: string;
  sourceSubgraphSystemId: string;
}
```

manualLinkGroupsById is keyed by an opaque, collision-safe representation of
the ordered source/destination subgraph IDs. It represents user intent; the two
per-link records are its materialization and remain the request-builder
boundary.

addManualLink resolves the clicked link's directional group and, when both
distinct endpoint subgraphs are selected, atomically stores that group and
every current data/control link from the same source subgraph to the same
destination subgraph. removeManualLink resolves the clicked selected member and
atomically removes its group and all materialized peers. The reverse direction
is a separate group. removeManualSubgraph removes all incident groups and
materialized links. Link changes never remove endpoint subgraphs. Each
mutation marks the graph dirty and logs action and component context.
clearManualUsecase resets group intent and both materialized maps.

reconcileManualUsecase is the sole synchronization path after a graph or
SGKV mutation. It refreshes every selected subgraph's cached
SubgraphKvSelectionDto from the current SGKV state, rather than retaining the
value captured when the user selected it. It removes selected subgraphs that no
longer exist and then removes invalid directional groups. For every remaining
group it rebuilds both materialized maps from all current eligible data/control
links with exactly the same ordered endpoints. This immediately incorporates a
new SG1-to-SG2 peer link into an existing SG1-to-SG2 group and removes deleted
or invalid peers. It never changes the SG2-to-SG1 group as a consequence, and
it never removes valid selection merely because the user cancelled the
generated-results summary.

All component-collection additions/deletions, link mutations, and SGKV
add/remove/change operations invoke this reconciliation after they update the
authoritative graph or SGKV state. This includes ordinary deletion paths, not
only the Manual Usecase Remove action. Apply invokes one final reconciliation
before it builds the request, so an earlier cache value can never be submitted.

## 3. API and request builder

**New DTO:**
packages/react-app/src/entities/edit-session/model/create-manual-usecases.dto.ts

```ts
interface CreateManualUsecasesRequestDto {
  activeSubgraphs: SubgraphKvSelectionDto[];
  includedControlLinkSystemIds: string[];
  includedDataLinkSystemIds: string[];
}
```

Export the DTO and createManualUsecases(projectId, body) from
entities/edit-session. The client posts to
/projects/{projectId}/create-manual-usecases.

The same entity exposes `discardUsecases(projectId, systemIds)`, which posts
only the manual proposals' usecase system IDs to
`/arc-api/v1/projects/{projectId}/discard-usecases`:

```ts
interface DiscardUsecasesRequestDto {
  systemIds: string[];
}
```

The `systemIds` are the `systemId` values in the manual creation response's
`changes`. `groupId` remains review metadata; it is not the discard request
payload. This dedicated operation discards only those staged manual proposals;
it must not call the existing session-wide `discardChanges` client.

**New builder:**
packages/react-app/src/features/graph-designer/lib/build-create-manual-usecases-request.ts

| Cache state                             | Request field                |
| --------------------------------------- | ---------------------------- |
| Object.values(manualSubgraphsById)      | activeSubgraphs              |
| Reconciled data-link materialization    | includedDataLinkSystemIds    |
| Reconciled control-link materialization | includedControlLinkSystemIds |

Both link arrays are required, including when empty. The builder uses the
synchronized cache and defensively validates that each selected link exists,
resolves to two distinct subgraphs, and has both endpoints selected. It also
detects a directed cycle among selected data links. It refuses an inconsistent
or cyclic request rather than dropping a selected link. The backend remains
authoritative for topology validation.

## 4. Reused graph-item quick actions

**Modified file:**
packages/react-app/src/widgets/graph-designer/lib/context-menu-config.ts

Subgraphs reuse `MANUAL_USECASE_ACTIONS` and `MANUAL_USECASE_ITEMS`. Links use
the existing upstream `add-link` (+) and `remove-link` (-) action placeholders;
they do not render a second Add to Manual Usecase or Remove from Manual Usecase
item. This preserves the established link-toolbar contract and avoids a second
link action family.

`buildContextMenuConfig` derives the link placeholder from directional-group
intent. It shows `add-link` when the ordered endpoint pair is absent and
`remove-link` when that pair is selected. The existing `onAction` dispatch
resolves the canonical link target and routes those IDs through the existing
`onAddToManualUsecase` and `onRemoveFromManualUsecase` callbacks. Those
callbacks keep their target-aware contract and call the manual-usecase slice;
no new visualizer event API is introduced.

Direct and proxy links resolve to the same canonical system ID and directional
group key. Selecting or removing any peer immediately changes every current
data/control peer with the same source and destination subgraphs between + and
-. Reverse-direction peers are unchanged. An unselected link remains disabled
until both distinct endpoints are selected, with the existing prerequisite
tooltip; intra-subgraph links receive neither placeholder. Existing locked-link
restrictions, exclusion actions, and subgraph-to-subgraph Add/Remove behavior
remain intact. The same tab store supplies state at every subsystem level. No
selection count, list, or panel is added.

Collapsed subgraphs reuse the same `NodeActionsToolbar` as expanded subgraphs.
Their `subgraph-proxy` target resolves through the proxy's natural subgraph ID
to the canonical graph-data subgraph, so its Add or Remove action reads and
writes the same `manualSubgraphsById` entry as the expanded representation.
The shared toolbar must render above graph-node layers so the action remains
visible for a selected proxy. No proxy-specific manual-GKV state, action, or
visualizer callback is added. Read-only, locked, unselected, and low-zoom ghost
nodes continue to omit the toolbar.

## 5. Apply and review

The existing Apply coordinator first reconciles manual state and then reads the
manual selection. It calls the manual endpoint first when at least one subgraph
is selected. If normal graph reconciliation is also required, it calls the
routed endpoint only after manual creation succeeds. Manual-only work does not
call graph reconciliation; graph-only work does not call manual creation.

A failure from local manual-request validation, creation, staging, commit, or
session finalization is a hard barrier. It preserves edit mode and manual
selection, publishes issues, and prevents later calls in the attempt. Successful
manual and routed creation responses join the existing ApplySummaryDialog review
payload. Manual rows are checked initially; unchecked change IDs are omitted
from stageChanges.

Summary Cancel calls `discardUsecases` with the manual creation response's
`changes[].systemId` values. This posts `{systemIds}` to
`/arc-api/v1/projects/{projectId}/discard-usecases`; it is not the
session-wide Discard operation. On success, the dialog closes and the user
remains in edit mode with the synchronized manual cache intact. On failure,
the dialog remains open, the cache remains intact, and the failure is
published. Cache cleanup continues to occur only after successful Apply or
normal session-wide Discard.

The finalization order remains:

```text
stageChanges -> commitChanges -> endSession -> reload -> exitEditMode
```

Clear manual selection only after confirmed terminal Apply or normal
session-wide Discard.

## 6. Verification

| Area                           | Coverage                                                                                                                                                                      |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Manual slice                   | directional add/remove propagation, reverse isolation, SGKV synchronization, live peer reconciliation, cascade cleanup, clear                                                 |
| Request builder                | exact body, required empty arrays, inter-subgraph filtering, invariant and directed-cycle failure                                                                             |
| Entity client                  | create and `discard-usecases` request contracts, including manual response `changes[].systemId` payloads                                                                      |
| Existing toolbar configuration | immediate direct/proxy peer state, `add-link`/`remove-link` dispatch, no duplicate manual link action, reverse isolation, disabled link action, target-aware handler dispatch |
| Shared node toolbar            | selected collapsed-proxy Add/Remove rendering and dispatch, plus the existing read-only, locked, unselected, and ghost guards                                                 |
| Apply coordinator              | manual-first ordering, error barrier, combined review, Summary Cancel proposal discard, terminal cleanup                                                                      |

Mock the shared logger in rendered suites. Assert failures preserve edit mode and
manual selection.
