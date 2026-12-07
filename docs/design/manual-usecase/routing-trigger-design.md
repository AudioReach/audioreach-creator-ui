# Manual Usecase Routing Trigger: Design

Requirements: [requirements.md](requirements.md)

## Scope

Correct the Apply control so manual-only selections do not request routed
reconciliation. Existing routing-dirty edits must retain their current flow.

## Design

`ApplyDiscardControls` will select `isRoutingDirty` from the project-scoped
Graph Designer store and pass that value as `routingTriggered` to
`useApplyDiscard`. The store remains the owner of routing state; the hook keeps
its existing input contract and orchestration behavior.

## Error Handling and Testing

This is a derived-state wiring change and adds no API calls or error paths.
The existing controls tests verify both manual-only and routing-dirty states.

## Out of Scope

- Changing how `isRoutingDirty` is calculated.
- Changing manual-usecase request construction or review behavior.
