/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

// Register the graph-designer tab store factory with the global TabStoreRegistry.
// This must be imported before any graph-designer tab is opened.
import {
  type TabStoreInstance,
  tabStoreRegistry,
} from '~shared/store/tab-store-registry';

import {isDevMode} from './lib/dev-mode';
import {createGraphDesignerStore} from './model/graph-designer-store';
import {evictModuleListFilterCache} from './model/module-list-slice';
import {evictSubgraphListFilterCache} from './model/subgraph-list-slice';

tabStoreRegistry.registerFactory(
  'graph-designer',
  (tabId: string, projectId: string) => {
    const store = createGraphDesignerStore(tabId, projectId);
    let devRegistry: Record<string, unknown> | undefined;
    if (isDevMode()) {
      devRegistry = (
        window as unknown as {__graphStore?: Record<string, unknown>}
      ).__graphStore ??= {};
      devRegistry[tabId] = store;
    }
    tabStoreRegistry.registerCleanup(tabId, () => {
      evictModuleListFilterCache(projectId);
      evictSubgraphListFilterCache(projectId);
      if (devRegistry) {
        delete devRegistry[tabId];
      }
    });
    return store as unknown as TabStoreInstance;
  },
);

export {
  computeReloadUsecases,
  useApplyDiscard,
} from './hooks/use-apply-discard';
export type {ApplyUsecaseChangesArgs} from './hooks/use-apply-discard';
export {useGraphDesigner} from './hooks/use-graph-designer';
export {useModuleList} from './hooks/use-module-list';
export {useProjectHasSubsystems} from './hooks/use-project-has-subsystems';
export {useSubgraphList} from './hooks/use-subgraph-list';
export {useSubsystemBrowser} from './hooks/use-subsystem-browser';
export {useValidationResults} from './hooks/use-validation-results';
export {
  DELETE_HANDLERS,
  DELETE_HANDLERS_INNER,
  resolveGraphDesignerNodeId,
} from './lib/delete-handlers';
export {isSubsystemScopedFilter} from './lib/is-subsystem-scoped-filter';
export {createLinkOperations} from './lib/link-operations';
export {mapIssueToValidationResult} from './lib/map-issue-to-validation-result';
export {publishValidationResults} from './lib/publish-validation-results';
export {
  deleteSelection,
  filterCascadeRoots,
  filterEdgesCoveredByCascade,
  isAncestorOf,
  resolveNodeKind,
} from './lib/multi-select-delete';
export {
  parseModuleDropPayload,
  resolveModuleDropTarget,
} from './lib/module-operations';
export {selectConfiguredCkvs} from './lib/select-configured-ckvs';
export {selectConfiguredTkvs} from './lib/select-configured-tkvs';
export {
  CAN_CONNECT_TO_PROXY_NODE,
  parseSubgraphDropPayload,
} from './lib/subgraph-operations';
export {canMoveToSubsystem} from './lib/subsystem-operations';
export {withMutationLock} from './model/edit-session-slice';
export {
  GraphDesignerStoreContext,
  useGraphDesignerStore,
  useGraphDesignerStoreShallow,
} from './model/graph-designer-store-context';
export type {UseApplyDiscardReturn} from './hooks/use-apply-discard';
export type {ContainerOperations} from './lib/container-operations';
export type {LinkOperations} from './lib/link-operations';
export type {
  ModuleDropPayload,
  ModuleDropResolution,
  ModuleOperations,
} from './lib/module-operations';
export type {
  SubgraphDropPayload,
  SubgraphOperations,
} from './lib/subgraph-operations';
export type {
  MoveDestination,
  SubsystemOperations,
} from './lib/subsystem-operations';
export type {GraphDesignerStore} from './model/graph-designer-store';
export type {GraphDesignerStoreApi} from './model/graph-designer-store-context';
export type {
  ManualLinkGroup,
  ManualLinkSelection,
} from './model/manual-usecase-slice';
export type {UsecaseGraphData} from './model/graph-data-slice';
export {
  getManualLinkGroupId,
  resolveManualLinkSelection,
  toManualSubgraphSelection,
} from './model/manual-usecase-slice';
export {ApplyDiscardControls} from './ui/apply-discard-controls';
