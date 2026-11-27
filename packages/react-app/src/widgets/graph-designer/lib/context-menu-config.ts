/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {ChevronRight, Link, Minus, Plus, Trash2} from 'lucide-react';

import {
  EDGE_KIND,
  NODE_KIND,
  PORT_IO_TYPE,
  type AnyNode,
  type PortIoType,
} from '~entities/graph';
import {
  deleteSelection,
  getManualLinkGroupId,
  type ManualLinkSelection,
  resolveGraphDesignerNodeId,
  type GraphDesignerStore,
  resolveManualLinkSelection,
  type UsecaseGraphData,
} from '~features/graph-designer';
import type {
  ConnectionCommand,
  ContextMenuItem,
  ContextMenuTarget,
  EdgeMode,
  VisualizerContextMenuConfig,
} from '~features/usecase-visualizer';

const LINK_MENU_ACTIONS = {
  completeEcLink: 'complete-ec-link',
  completeInterUsecaseControlLink: 'complete-interUsecase-control-link',
  completeInterUsecaseDataLink: 'complete-interUsecase-data-link',
  endConnection: 'end-connection',
  startConnection: 'start-connection',
  startEcLink: 'start-ec-link',
  startInterUsecaseControlLink: 'start-interUsecase-control-link',
  startInterUsecaseDataLink: 'start-interUsecase-data-link',
} as const;

const START_EDGE_MODES = {
  [LINK_MENU_ACTIONS.startConnection]: 'normal',
  [LINK_MENU_ACTIONS.startEcLink]: 'EC',
  [LINK_MENU_ACTIONS.startInterUsecaseControlLink]: 'interUsecase',
  [LINK_MENU_ACTIONS.startInterUsecaseDataLink]: 'interUsecase',
} as const satisfies Record<string, EdgeMode>;

const COMPLETE_LINK_ACTIONS: ReadonlySet<string> = new Set([
  LINK_MENU_ACTIONS.completeEcLink,
  LINK_MENU_ACTIONS.completeInterUsecaseControlLink,
  LINK_MENU_ACTIONS.completeInterUsecaseDataLink,
  LINK_MENU_ACTIONS.endConnection,
]);

export interface ContextMenuConfigOptions {
  onAddToManualUsecase: (target: ManualUsecaseTarget) => void;
  onRemoveFromManualUsecase: (target: ManualUsecaseTarget) => void;
  onRequestMoveToSubsystem: (nodeId: string) => void;
  /** Show move actions at Subsystem and System Workflow levels. */
  subsystemScoped: boolean;
}

export type ManualUsecaseTarget =
  | {kind: 'link'; link: ManualLinkSelection}
  | {kind: 'subgraph'; systemId: string};

const MANUAL_USECASE_ACTIONS = {
  add: 'add-to-manual-usecase',
  remove: 'remove-from-manual-usecase',
} as const;

const MANUAL_USECASE_ITEMS = [
  {icon: Plus, id: MANUAL_USECASE_ACTIONS.add, label: 'Add to Manual Usecase'},
  {
    icon: Minus,
    id: MANUAL_USECASE_ACTIONS.remove,
    label: 'Remove from Manual Usecase',
  },
];
const MANUAL_LINK_ACTIONS = {
  add: 'add-link',
  remove: 'remove-link',
} as const;

type EdgeTarget = Extract<
  ContextMenuTarget,
  | {kind: 'control-link'}
  | {kind: 'data-link'}
  | {kind: 'proxy-control-link'}
  | {kind: 'proxy-data-link'}
>;

function resolveManualUsecaseTarget(
  store: GraphDesignerStore,
  target: ContextMenuTarget,
): ManualUsecaseTarget | null {
  if (target.kind === 'subgraph' || target.kind === 'subgraph-proxy') {
    const subgraph = Object.values(store.graphData?.subgraphs ?? {}).find(
      (candidate) => candidate.naturalId === target.node.subgraphId,
    );
    return subgraph ? {kind: 'subgraph', systemId: subgraph.systemId} : null;
  }
  if (
    target.kind === 'control-link' ||
    target.kind === 'data-link' ||
    target.kind === 'proxy-control-link' ||
    target.kind === 'proxy-data-link'
  ) {
    const link = resolveManualLinkSelection(store.graphData, target.edge.id);
    return link ? {kind: 'link', link} : null;
  }
  return null;
}

function buildManualSubgraphItems(
  store: GraphDesignerStore,
  target: ContextMenuTarget,
): ContextMenuItem[] {
  const manualTarget = resolveManualUsecaseTarget(store, target);
  if (manualTarget?.kind !== 'subgraph') {
    return [];
  }
  const selected = Boolean(store.manualSubgraphsById[manualTarget.systemId]);
  if (selected) {
    return [MANUAL_USECASE_ITEMS[1]];
  }
  return [MANUAL_USECASE_ITEMS[0]];
}

function buildManualLinkItems(
  store: GraphDesignerStore,
  target: EdgeTarget,
): ContextMenuItem[] {
  const manualTarget = resolveManualUsecaseTarget(store, target);
  if (manualTarget?.kind !== 'link') {
    return [];
  }
  const selected = Boolean(
    store.manualLinkGroupsById[getManualLinkGroupId(manualTarget.link)],
  );
  if (selected) {
    return [{icon: Minus, id: MANUAL_LINK_ACTIONS.remove, label: 'Remove'}];
  }
  const eligible = Boolean(
    store.manualSubgraphsById[manualTarget.link.sourceSubgraphSystemId] &&
    store.manualSubgraphsById[manualTarget.link.destinationSubgraphSystemId],
  );
  return [
    {
      disabled: !eligible,
      icon: Plus,
      id: MANUAL_LINK_ACTIONS.add,
      label: 'Add',
      tooltip: eligible
        ? undefined
        : 'Both endpoint subgraphs must be added first',
    },
  ];
}

export function resolveContextMenuNodeId(target: ContextMenuTarget): string {
  if (!('node' in target)) {
    return '';
  }
  return resolveGraphDesignerNodeId(target);
}

export function resolveEdgeLinkType(target: EdgeTarget): 'control' | 'data' {
  return target.kind === 'control-link' || target.kind === 'proxy-control-link'
    ? EDGE_KIND.CONTROL
    : EDGE_KIND.DATA;
}

function hasAnySubsystemChildren(
  store: GraphDesignerStore,
  id: string,
): boolean {
  const subsystem = store.graphData?.subsystems[id];
  return (
    (subsystem?.subgraphs.length ?? 0) > 0 ||
    (subsystem?.childSubsystemIds.length ?? 0) > 0
  );
}

function buildSubsystemPlacementItems(
  options: ContextMenuConfigOptions,
  isMutating: boolean,
  parentId?: string,
): ContextMenuItem[] {
  if (!options.subsystemScoped || isMutating) {
    return [];
  }
  return [
    {id: 'move-to-subsystem', label: 'Move to Subsystem'},
    ...(parentId
      ? [{id: 'remove-from-subsystem', label: 'Remove from Subsystem'}]
      : []),
  ];
}
function isSubgraphToSubgraphLink(
  store: GraphDesignerStore,
  edge: {sourceNodeId: string; targetNodeId: string},
): boolean {
  const view = store.effectiveLevelView;
  const nodes: AnyNode[] = [
    ...(view?.subgraphs ?? []),
    ...(view?.subgraphProxies ?? []),
    ...(view?.containers ?? []),
    ...(view?.modules ?? []),
  ];
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const owningSubgraphId = (id: string) => {
    for (
      let node = byId.get(id), hops = 0;
      node && hops <= nodes.length;
      node = node.parentId ? byId.get(node.parentId) : undefined, hops++
    ) {
      if (
        node.nodeKind === NODE_KIND.SUBGRAPH ||
        node.nodeKind === NODE_KIND.SUBGRAPH_PROXY
      ) {
        return node.id;
      }
    }
    return null;
  };
  const source = owningSubgraphId(edge.sourceNodeId);
  const target = owningSubgraphId(edge.targetNodeId);
  return source !== null && target !== null && source !== target;
}

function isExcludableSubgraph(
  store: GraphDesignerStore,
  subgraphId: string,
): boolean {
  const provenance = store.subgraphProvenanceById[subgraphId];
  return Boolean(
    store.graphData?.subgraphs[subgraphId] &&
    !store.excludedSubgraphSystemIds.includes(subgraphId) &&
    (provenance === 'pre-loaded' || provenance === 'palette-placed'),
  );
}

function buildExcludeSubgraphItems(
  store: GraphDesignerStore,
  subgraphId: string,
): ContextMenuItem[] {
  return isExcludableSubgraph(store, subgraphId)
    ? [{id: 'exclude-subgraph', label: 'Exclude Subgraph'}]
    : [];
}

function isExcludedLink(
  store: GraphDesignerStore,
  connectionId: string,
): boolean {
  return store.excludedLinks.some((link) => link.systemId === connectionId);
}

function isExcludableInterSubgraphLink(
  store: GraphDesignerStore,
  connectionId: string,
): boolean {
  if (!store.excludableLinkSystemIds.includes(connectionId)) {
    return false;
  }
  if (isExcludedLink(store, connectionId)) {
    return false;
  }

  const graphData = store.graphData;
  const connection = graphData?.connections.find(
    (candidate) => candidate.systemId === connectionId,
  );
  if (!graphData || !connection) {
    return false;
  }

  const sourceSubgraphId =
    graphData.moduleInstances[connection.sourceSystemId]?.subgraphSystemId;
  const destinationSubgraphId =
    graphData.moduleInstances[connection.destinationSystemId]?.subgraphSystemId;

  return Boolean(
    sourceSubgraphId &&
    destinationSubgraphId &&
    sourceSubgraphId !== destinationSubgraphId &&
    graphData.subgraphs[sourceSubgraphId] &&
    graphData.subgraphs[destinationSubgraphId],
  );
}

/** The subsystem an item currently sits in, or null at top level. */
export function containingSubsystemIdOf(
  graphData: UsecaseGraphData | null,
  nodeId: string,
): string | null {
  if (!graphData) {
    return null;
  }
  const subsystem = graphData.subsystems[nodeId];
  if (subsystem) {
    return subsystem.parentSubsystemId ?? null;
  }
  return (
    Object.values(graphData.subsystems).find((candidate) =>
      candidate.subgraphs.includes(nodeId),
    )?.subsystemId ?? null
  );
}

function parentSubsystemIdOf(
  graphData: UsecaseGraphData | null,
  nodeId: string,
): string | null {
  if (!graphData) {
    return null;
  }
  const subsystem = graphData.subsystems[nodeId];
  if (subsystem) {
    return subsystem.parentSubsystemId ?? null;
  }
  return (
    Object.values(graphData.subsystems).find((candidate) =>
      candidate.subgraphs.includes(nodeId),
    )?.parentSubsystemId ?? null
  );
}

function buildPortItems(
  connectionInProgress: {edgeMode: EdgeMode} | null,
  portIoType: PortIoType,
): ContextMenuItem[] {
  if (connectionInProgress) {
    const completeItems = {
      EC: {id: LINK_MENU_ACTIONS.completeEcLink, label: 'Complete EC Link'},
      interUsecase: {
        id:
          portIoType === PORT_IO_TYPE.CONTROL
            ? LINK_MENU_ACTIONS.completeInterUsecaseControlLink
            : LINK_MENU_ACTIONS.completeInterUsecaseDataLink,
        label:
          portIoType === PORT_IO_TYPE.CONTROL
            ? 'Complete InterUsecase Control Link'
            : 'Complete InterUsecase Data Link',
      },
      normal: {id: LINK_MENU_ACTIONS.endConnection, label: 'End connection'},
    } satisfies Record<EdgeMode, ContextMenuItem>;
    return [completeItems[connectionInProgress.edgeMode]];
  }
  const startConnection = {
    icon: Link,
    id: LINK_MENU_ACTIONS.startConnection,
    label: 'Start connection',
  };
  if (portIoType === PORT_IO_TYPE.CONTROL) {
    return [
      startConnection,
      {
        id: LINK_MENU_ACTIONS.startInterUsecaseControlLink,
        label: 'Start InterUsecase Control Link',
      },
    ];
  }
  if (portIoType === PORT_IO_TYPE.INPUT || portIoType === PORT_IO_TYPE.OUTPUT) {
    return [
      startConnection,
      {id: LINK_MENU_ACTIONS.startEcLink, label: 'Start EC Link'},
      {
        id: LINK_MENU_ACTIONS.startInterUsecaseDataLink,
        label: 'Start InterUsecase Data Link',
      },
    ];
  }
  return [];
}

export function buildContextMenuConfig(
  get: () => GraphDesignerStore,
  options: ContextMenuConfigOptions,
): VisualizerContextMenuConfig {
  return {
    getItems: (target) => {
      const store = get();
      if (store.mode !== 'edit') {
        return [];
      }
      switch (target.kind) {
        case 'module':
        case 'container':
          return [{icon: Trash2, id: 'delete', label: 'Delete'}];
        case 'subgraph-proxy':
          return [
            {icon: Trash2, id: 'delete', label: 'Delete'},
            ...buildExcludeSubgraphItems(
              store,
              resolveContextMenuNodeId(target),
            ),
            ...buildManualSubgraphItems(store, target),
          ];
        case 'subgraph':
          return [
            {icon: Trash2, id: 'delete', label: 'Delete'},
            ...buildExcludeSubgraphItems(
              store,
              resolveContextMenuNodeId(target),
            ),
            ...buildManualSubgraphItems(store, target),
            ...buildSubsystemPlacementItems(
              options,
              store.isMutating,
              target.node.parentId,
            ),
          ];
        case 'subsystem': {
          if (target.node.id === store.activeSubsystemId) {
            return [];
          }
          const hasChildren = hasAnySubsystemChildren(store, target.node.id);
          return [
            {
              disabled: hasChildren,
              icon: Trash2,
              id: 'delete',
              label: 'Delete',
              tooltip: hasChildren
                ? 'Subsystem must be empty before it can be deleted'
                : undefined,
            },
            ...buildSubsystemPlacementItems(
              options,
              store.isMutating,
              target.node.parentId,
            ),
            {icon: ChevronRight, id: 'expand', label: 'Expand'},
          ];
        }
        case 'port':
          return buildPortItems(
            target.connectionInProgress,
            target.port.portIoType,
          );
        case 'control-link':
        case 'data-link':
        case 'proxy-control-link':
        case 'proxy-data-link':
          return [
            ...(target.edge.locked
              ? []
              : [{icon: Trash2, id: 'delete', label: 'Delete'}]),
            // Only links between two subgraphs get Add/Remove.
            ...(isSubgraphToSubgraphLink(store, target.edge)
              ? buildManualLinkItems(store, target)
              : []),
            ...(!target.edge.locked &&
            isExcludableInterSubgraphLink(store, target.edge.id)
              ? [{id: 'exclude-link', label: 'Exclude Link'}]
              : []),
          ];
      }
    },
    onAction: (actionId, target): ConnectionCommand | void => {
      const store = get();
      // Menus can remain open while mode and mutation state change.
      if (store.mode !== 'edit' || store.isMutating) {
        return;
      }
      const manualTarget = resolveManualUsecaseTarget(store, target);
      if (
        manualTarget?.kind === 'link' &&
        (actionId === MANUAL_LINK_ACTIONS.add ||
          actionId === MANUAL_LINK_ACTIONS.remove)
      ) {
        const handler =
          actionId === MANUAL_LINK_ACTIONS.add
            ? options.onAddToManualUsecase
            : options.onRemoveFromManualUsecase;
        handler(manualTarget);
        return;
      }
      if (
        manualTarget?.kind === 'subgraph' &&
        (actionId === MANUAL_USECASE_ACTIONS.add ||
          actionId === MANUAL_USECASE_ACTIONS.remove)
      ) {
        const handler =
          actionId === MANUAL_USECASE_ACTIONS.add
            ? options.onAddToManualUsecase
            : options.onRemoveFromManualUsecase;
        handler(manualTarget);
        return;
      }
      if (target.kind === 'port') {
        const edgeMode =
          START_EDGE_MODES[actionId as keyof typeof START_EDGE_MODES];
        if (edgeMode) {
          return {command: 'start', edgeMode};
        }
        if (COMPLETE_LINK_ACTIONS.has(actionId)) {
          return {command: 'complete'};
        }
        return;
      }
      if ('node' in target) {
        const nodeId = resolveContextMenuNodeId(target);
        if (
          (target.kind === 'subgraph' || target.kind === 'subgraph-proxy') &&
          actionId === 'exclude-subgraph'
        ) {
          store.excludeSubgraph(get, nodeId);
          return;
        }
        if (actionId === 'delete') {
          // The shared command includes backend calls and child cascades.
          void deleteSelection(get, [nodeId], []);
          return;
        }
        if (actionId === 'move-to-subsystem') {
          options.onRequestMoveToSubsystem(nodeId);
          return;
        }
        if (actionId === 'remove-from-subsystem') {
          const parentId = parentSubsystemIdOf(store.graphData, nodeId);
          void store.moveToSubsystem(
            get,
            nodeId,
            parentId ? {subsystemId: parentId} : null,
          );
          return;
        }
        if (actionId === 'expand') {
          void store.expandSubsystem(get, nodeId);
        }
        return;
      }
      if (actionId === 'delete') {
        void deleteSelection(get, [], [target.edge.id]);
      }
      if (actionId === 'exclude-link') {
        store.excludeLink(get, target.edge.id);
      }
    },
  };
}
