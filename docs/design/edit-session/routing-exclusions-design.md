# Routing Exclusions — Design

## 1. Requirements

This design extends Graph Designer Edit mode with session-only routing
exclusions for issue #176.

- Users can exclude eligible existing data/control links with **Exclude Link**.
- Users can exclude eligible existing subgraphs with **Exclude Subgraph**.
- Exclusion must not call delete APIs, remove persisted ARC data, or stage
  backend deletions.
- Excluded items are removed from the visible canvas immediately.
- Excluded items are omitted from the next `create-usecases` routing pass.
- Excluded links are represented in Apply by omitting their IDs from the
  included-link arrays. Excluded subgraphs are represented by omitting their IDs
  from `activeSubgraphs`.
- Link exclusion is available for persisted/existing inter-subgraph links,
  including links loaded from the selected usecase and links auto-materialized
  when a user places an existing subgraph from the palette.
- User-created links from the current Edit session are not eligible; users can
  use **Delete** for those staged additions.
- Subgraph exclusion is available for `pre-loaded` and `palette-placed`
  subgraphs.
- `newly-created` and session-deleted subgraphs are not eligible.
- Exclusion state is session-local and cleared when leaving Edit mode through
  Apply or Discard.

## 2. State Model

`EditSessionSlice` remains the owner of session-local routing exclusion state.

Keep the existing link exclusion field:

```ts
excludedLinks: Connection[];
```

Add two session-local eligibility/exclusion fields:

```ts
excludableLinkSystemIds: string[];
excludedSubgraphSystemIds: string[];
```

`excludedLinks` continues to store full `Connection` objects because the UI
removes excluded links from `graphData.connections`; retaining the object keeps
the existing re-include-by-redraw behavior possible without another lookup.

`excludableLinkSystemIds` is a positive eligibility list. It is needed because
after a backend-confirmed user-created link is merged into `graphData.connections`,
the connection shape alone does not reliably distinguish it from a persisted
link loaded from the selected usecase. The list is seeded from the graph
connections present when Edit mode is entered and extended only when the tool
auto-materializes persisted pair links while placing a subgraph from the
palette. Link create operations do not add to this list.

`excludedSubgraphSystemIds` stores IDs only. It is used to filter excluded
subgraphs out of `activeSubgraphs` at Apply time. Once a subgraph is excluded,
its visible modules, containers, subgraph entry, and touching visible links are
removed from `graphData`.

The new fields are included in the edit-session initial/reset state so they clear
with `excludedLinks`, `kvSelectionsById`, `pairLinksById`, and provenance when
Edit mode exits.

## 3. Link Exclusion

The existing `excludeLink(get, connectionId)` operation remains the mutation
entry point:

1. Look up the connection in `graphData.connections`.
2. Append it to `excludedLinks` if not already excluded.
3. Remove it from `graphData.connections`.
4. Mark the session dirty.

The context menu eligibility is broadened from the current pair-link-only check
to persisted inter-subgraph links:

- the target is a data/control link or proxy data/control link;
- the link exists in `graphData.connections`;
- source and destination modules resolve to different subgraph system IDs;
- both endpoint subgraphs exist in `graphData.subgraphs`;
- the link ID is present in `excludableLinkSystemIds`;
- the link is not already present in `excludedLinks`;
- the link is not a user-created/staged link from the current Edit session.

The positive eligibility list is the durable staged-link check: user-created
links are never added to `excludableLinkSystemIds`, so they do not receive
**Exclude Link** even after the backend returns them successfully.

## 4. Subgraph Exclusion

Add a new operation to `createSubgraphOperations`:

```ts
excludeSubgraph(get: () => GraphDesignerStore, subgraphId: string): void;
```

Eligibility:

- `subgraphProvenanceById[subgraphId]` is `pre-loaded` or `palette-placed`;
- the subgraph exists in `graphData.subgraphs`;
- the subgraph ID is not already in `excludedSubgraphSystemIds`.

The operation is frontend-only and must not call backend delete APIs.

On exclusion:

1. Collect module IDs where `module.subgraphSystemId === subgraphId`.
2. Collect visible data/control links in `graphData.connections` that touch
   any collected module ID, connect across subgraph boundaries, and are present
   in `excludableLinkSystemIds`.
3. Append those links to `excludedLinks`, deduped by `systemId`.
4. Append `subgraphId` to `excludedSubgraphSystemIds` if absent.
5. Remove the collected links from `graphData.connections`.
6. Remove the subgraph's modules from `graphData.moduleInstances`.
7. Remove containers whose `container.subgraphSystemId === subgraphId`.
8. Remove the subgraph entry from `graphData.subgraphs`.
9. Adjust surviving port counts for removed links using the same endpoint-based
   mechanism already used by link deletion/exclusion paths.
10. Remove the subgraph's entries from `kvSelectionsById` and
    `subgraphProvenanceById`, remove `pairLinksById` entries that reference the
    subgraph, preserve `excludedLinks`, `excludableLinkSystemIds`, and
    `excludedSubgraphSystemIds`, then mark the session dirty.

Touching links are added to `excludedLinks` so they are filtered out of the
included-link arrays. Recording both link and subgraph frontend exclusion state
keeps the UI state aligned with what was removed from the canvas.

`excludeSubgraph` should not reuse the existing delete-subgraph operation,
because delete behavior intentionally calls backend module-delete APIs for
pre-loaded and newly-created subgraphs. Exclusion is routing-only.

## 5. Context Menu Wiring

`widgets/graph-designer/lib/context-menu-config.ts` remains the place where
Graph Designer chooses visible context-menu actions.

Link targets:

- show **Exclude Link** when the broadened link eligibility check passes;
- keep **Delete** behavior unchanged.

Subgraph targets:

- show **Exclude Subgraph** for eligible `subgraph` targets;
- show it for `subgraph-proxy` targets when the proxy resolves to an eligible
  underlying subgraph;
- keep **Delete**, manual-usecase, and subsystem placement actions unchanged.

The action handler dispatches to `store.excludeSubgraph(get, nodeId)` for
subgraph exclusions and to the existing `store.excludeLink(get, edge.id)` for
link exclusions.

## 6. Apply Payload

`buildCreateUsecasesRequest` adapts edit-session state to the existing backend
request shape.

Inputs include:

```ts
excludedLinks: Connection[];
excludedSubgraphSystemIds: string[];
```

The returned request includes:

```ts
excludedSubgraphSystemIds: string[];
includedControlLinkSystemIds: string[];
includedDataLinkSystemIds: string[];
```

The included-link arrays are derived from `allLinks` after filtering out
`excludedLinks`. `activeSubgraphs` is derived from `kvSelectionsById` after
filtering out `excludedSubgraphSystemIds`.

No backend API shape change is required.

## 7. Error Handling

Exclude actions are local state transitions and normally do not fail. If the
target is missing or ineligible by the time the action runs, the operation
returns without mutating state. This can happen if another edit removes the item
between opening the context menu and selecting the action.

No toast is required for no-op stale targets because the context menu item is
only an affordance on currently rendered objects.

## 8. Testing

Add or update tests for these seams:

- `buildCreateUsecasesRequest` filters excluded links out of included-link
  arrays and filters excluded subgraphs out of `activeSubgraphs`.
- Link context menu shows **Exclude Link** for eligible persisted
  inter-subgraph links and hides it for ineligible links.
- Subgraph context menu shows **Exclude Subgraph** for `pre-loaded` and
  `palette-placed` subgraphs and hides it for `newly-created` subgraphs.
- `excludeSubgraph` removes the subgraph and touching inter-subgraph links from
  visible graph data, records the subgraph ID, records touching links, and does
  not call backend delete APIs.
- Exclusion state resets when Edit mode exits.

## 9. Out of Scope

- A re-include UI for excluded subgraphs.
- A context-menu re-include action for excluded links.
- Backend API changes.
- Persisting exclusion state beyond the current Edit session.
