# Manual Usecase: Requirements

**Date:** 2026-11-30
**Status:** Frozen

## Context

Users compose manual usecases by explicitly selecting subgraphs, data links,
and control links. The selection is session-local background state: it is not a
panel, count, or independent selected-items list.

The feature builds on the existing graph-item toolbar quick actions, their
Graph Designer add/remove handler placeholders, Apply/Discard session controls,
and POST /arc-api/v1/projects/{projectId}/create-manual-usecases. It does not
introduce another menu, action identifier, handler family, panel, count, or
selected-items list.

## API contract

The request always contains:

| Field                        | Source                                                |
| ---------------------------- | ----------------------------------------------------- |
| activeSubgraphs              | Selected subgraphs, including their SGKV combinations |
| includedDataLinkSystemIds    | Selected data-link IDs; an empty array when none      |
| includedControlLinkSystemIds | Selected control-link IDs; an empty array when none   |

Each submitted link must exist, must not have been deleted in the session, and
must resolve to two distinct endpoint subgraphs in activeSubgraphs. Selecting
one eligible link includes every current data and control link with the same
ordered endpoint subgraphs; removing one excludes that same directional group.
Intra-subgraph links are never sent. Before Apply sends the request, the UI
detects a directed cycle among selected data links, presents a validation issue,
and leaves edit mode and the selection unchanged. The backend remains
authoritative for directed-cycle validation and returned issues. Control links
augment topology but cannot create a usecase alone. The response changes,
issues, and groupId remain the source for review and error presentation.

## Functional Requirements

### Selection

**FR-MUC-01 — Reused quick-action state:** Subgraphs reuse the existing Add
to Manual Usecase and Remove from Manual Usecase toolbar actions. Data and
control links reuse the existing `add-link` (+) and `remove-link` (-) Graph
Designer action placeholders. An eligible unselected item shows add (+); a
selected item shows remove (-). Link targets must not render a second Add to
Manual Usecase or Remove from Manual Usecase action.

The same action-state rule applies to both an expanded subgraph and its
collapsed `subgraph-proxy` representation. A selected, unlocked proxy in edit
mode must expose the applicable add or remove action; read-only, locked, and
low-zoom ghost representations remain non-interactive.

**FR-MUC-02 — Subgraph selection:** Selecting a subgraph's add action stores
its current SGKV selection. Selecting its remove action removes it. Stored SGKV
selection is synchronized whenever the source subgraph's SGKVs change; it is
not an immutable add-time snapshot.

**FR-MUC-03 — Directional link-group selection:** Selecting the add action on
an eligible data or control link includes every current inter-subgraph data and
control link whose source and destination subgraph IDs match the clicked link.
Selecting remove on any member excludes that entire directional group. The
action is enabled only after both endpoint subgraphs are selected and resolve
to different subgraphs; otherwise it remains visible but disabled with a
tooltip explaining the prerequisite.

**FR-MUC-04 — Directional group isolation:** A directional link group from
SG1 to SG2 is independent of the SG2-to-SG1 group. Adding or removing one
must not add or remove reverse-direction links, links between any other
subgraph pair, or either endpoint subgraph.

**FR-MUC-05 — Group reconciliation and cascade cleanup:** Removing a selected
subgraph also removes all selected data and control links incident to it.
Any component or link addition, deletion, or endpoint change reconciles the
manual cache with the live graph: it adds newly available members of a selected
directional group and removes entries that no longer exist or are no longer
eligible.

**FR-MUC-06 — Navigation:** The selection persists during the edit session and
while navigating into or out of subsystems. Every remounted graph item,
including a proxy representation of a selected link, reflects its retained
add/remove state.

### Apply and review

**FR-MUC-07 — Manual request first:** When Apply is selected and at least one
subgraph is selected, first call the manual-usecase API with the synchronized
selected subgraphs and only selected inter-subgraph data-link and control-link
IDs. If routed reconciliation is also required, call its API only after the
manual-usecase API succeeds.

**FR-MUC-08 — Link validity:** Do not submit a selected link unless it exists,
has two distinct endpoint subgraphs, and both endpoints are active. Do not send
a manual request when selected data links form a directed cycle; show the cycle
as a validation issue and retain the edit session and manual selection.

**FR-MUC-09 — Empty selection:** When no subgraph is selected, do not call the
manual-usecase API.

**FR-MUC-10 — Failure barrier:** On any Apply backend error, present returned
issues and retain edit mode and selection. Do not stage, commit, end the
session, clear the cache, or invoke a later API in that attempt.

**FR-MUC-11 — Review:** Show reviewable API changes in a Manual Usecases
section. Each row is checked initially; unchecked rows are omitted from commit.

**FR-MUC-12 — Summary Cancel:** Canceling the generated-results summary calls
the dedicated backend API that discards the currently staged manual-usecase
proposals. On success, close the summary and remain in edit mode with the
manual cache unchanged. On failure, keep the summary and cache so the user can
retry or resolve the failure.

**FR-MUC-13 — Terminal cleanup:** Clear all manual selection after successful
Apply or normal session-wide Discard only. Summary Cancel does not clear it.

## Invariants

- **I1 — Quick-action accuracy:** Add means absent; remove means selected.
- **I2 — Endpoint coverage:** Every selected link has both endpoint subgraphs
  selected and those endpoints are distinct.
- **I3 — Directional-group completeness:** If one link from SG1 to SG2 is
  selected, every current eligible data and control link from SG1 to SG2 is
  selected; no SG2-to-SG1 link is selected as a consequence.
- **I4 — Hidden cache:** The cache is never rendered independently.
- **I5 — Navigation:** Navigation does not change selection membership.
- **I6 — Live cache:** A selected subgraph's cached SGKVs and every selected
  link always match the current edit-session graph state.
- **I7 — Terminal cleanup:** Only successful Apply or normal session-wide
  Discard empties the cache.

## Non-Functional Requirements

- Quick-action state updates immediately after a change.
- Every visible direct or proxy member of a changed directional group updates
  to its matching add/remove state in the same render.
- Duplicate subgraph and link entries are prevented.
- Cache reconciliation completes with every SGKV or graph mutation, before its
  result can be submitted by Apply.
- Selection changes and failures are logged with action and component context.
- Controls use existing QUI components, design tokens, and keyboard-accessible
  interactions.

## Out of Scope

- Propagating a link action to the reverse directional group (SG2 to SG1).
- Propagating a link action to a different pair of endpoint subgraphs.
