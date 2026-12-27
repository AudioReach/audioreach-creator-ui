/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {
  Fragment,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  applyNodeChanges,
  type ColorMode,
  type Connection,
  Controls,
  type Edge,
  MiniMap,
  type Node,
  type NodeChange,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
} from '@xyflow/react';

import {Menu} from '@qualcomm-ui/react/menu';
import {Portal} from '@qualcomm-ui/react-core/portal';

import {
  type AnyEdge,
  type AnyNode,
  EDGE_KIND,
  type LevelView,
  NODE_KIND,
  PORT_IO_TYPE,
} from '~entities/graph';
import {Theme} from '~entities/appearance';
import {logger} from '~shared/lib/logger';
import {useTheme} from '~shared/providers/theme-provider';
import type {DeleteSelectionResult} from '~shared/types';

import '@xyflow/react/dist/style.css';

import {captureScreenshot} from '../lib/capture-screenshot';
import {connectionRoleForPort} from '../lib/connection-role';
import {resolveDropTarget} from '../lib/drop-target';
import {DATA_ARROW_MARKER_ID} from '../lib/edge-stroke';
import {parsePortIdFromHandleId} from '../lib/port-geometry';
import {recalculateParentSizes} from '../lib/recalculate-parent-sizes';
import {toReactFlowEdges, toReactFlowNodes} from '../lib/to-reactflow';
import {withGhostFallback} from '../lib/with-ghost-fallback';
import {createVisualizerStore} from '../model/usecase-visualizer-store';
import {
  useVisualizerStore,
  VisualizerStoreProvider,
} from '../model/visualizer-store-context';
import {
  type ContextMenuItem,
  type ContextMenuTarget,
  type InitialVisualizerSelection,
  type SelectedEdgeRef,
  type SelectedNodeRef,
  type SelectionChangePayload,
  type UsecaseVisualizerProps,
  type ViewportState,
  VISUALIZER_MODE,
} from '../model/visualizer.types';

import {BoundaryAwareConnectionLine} from './edge-types/boundary-aware-connection-line';
import {ControlLinkEdge} from './edge-types/control-link-edge';
import {DataLinkEdge} from './edge-types/data-link-edge';
import {ContainerNode} from './node-types/container-node';
import {ModuleNode} from './node-types/module-node';
import {SubgraphNode} from './node-types/subgraph-node';
import {SubgraphProxyNode} from './node-types/subgraph-proxy-node';
import {SubsystemBoundaryNode} from './node-types/subsystem-boundary-node';
import {SubsystemNode} from './node-types/subsystem-node';

const nodeTypes = {
  container: withGhostFallback(ContainerNode),
  module: withGhostFallback(ModuleNode),
  subgraph: withGhostFallback(SubgraphNode),
  'subgraph-proxy': withGhostFallback(SubgraphProxyNode),
  subsystem: withGhostFallback(SubsystemNode),
  'subsystem-boundary': withGhostFallback(SubsystemBoundaryNode),
};
const SUBGRAPH_DRAG_MIME = 'application/x-audioreach-node-type-subgraph';

const edgeTypes = {
  'control-link': ControlLinkEdge,
  'data-link': DataLinkEdge,
  'proxy-control-link': ControlLinkEdge,
  'proxy-data-link': DataLinkEdge,
};

export type {UsecaseVisualizerProps};

interface OpenContextMenu {
  items: ContextMenuItem[];
  target: ContextMenuTarget;
  x: number;
  y: number;
}

function removeDeletedSelection(
  store: ReturnType<typeof createVisualizerStore>,
  result: DeleteSelectionResult | void,
) {
  if (!result) {
    return;
  }
  const deletedEdgeIds = new Set(result.deletedEdgeIds);
  const deletedNodeIds = new Set(result.deletedNodeIds);
  if (deletedEdgeIds.size === 0 && deletedNodeIds.size === 0) {
    return;
  }

  const state = store.getState();
  // Failed deletions stay selected so the user can retry them.
  const removedEdges = state.selection.selectedEdges.filter((edge) =>
    deletedEdgeIds.has(edge.id),
  );
  const removedNodes = state.selection.selectedNodes.filter((node) =>
    deletedNodeIds.has(node.systemId),
  );
  if (removedEdges.length === 0 && removedNodes.length === 0) {
    return;
  }

  const selectedEdges = state.selection.selectedEdges.filter(
    (edge) => !deletedEdgeIds.has(edge.id),
  );
  const selectedNodes = state.selection.selectedNodes.filter(
    (node) => !deletedNodeIds.has(node.systemId),
  );
  state.setSelection(selectedNodes, selectedEdges);
  state.eventHandlers?.onSelectionChange?.({
    delta: {
      addedEdges: [],
      addedNodes: [],
      removedEdges,
      removedNodes,
    },
    selectedEdges,
    selectedNodes,
  });
}

function stringMeta(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function selectedNodeFromReactFlowNode(
  node: Node,
): SelectedNodeRef | undefined {
  const data = node.data as unknown as AnyNode;
  const systemId = stringMeta(data.meta?.systemId);

  if (!systemId) {
    logger.warn('UsecaseVisualizer: selected node missing systemId metadata', {
      action: 'selection_change',
      component: 'UsecaseVisualizer',
      error: `nodeId=${node.id}`,
    });
    return undefined;
  }

  return {
    id: node.id,
    nodeKind: data.nodeKind,
    subgraphSystemId: stringMeta(data.meta?.subgraphSystemId),
    systemId,
  };
}

function selectedEdgeFromReactFlowEdge(
  edge: Edge,
): SelectedEdgeRef | undefined {
  const data = edge.data as unknown as AnyEdge;
  const systemId = stringMeta(data.meta?.systemId);

  if (data.edgeKind === EDGE_KIND.CONTROL || data.edgeKind === EDGE_KIND.DATA) {
    if (!systemId) {
      logger.warn(
        'UsecaseVisualizer: selected edge missing systemId metadata',
        {
          action: 'selection_change',
          component: 'UsecaseVisualizer',
          error: `edgeId=${edge.id}`,
        },
      );
      return undefined;
    }
    return {
      edgeKind: data.edgeKind,
      id: edge.id,
      systemId,
    };
  }

  return {
    edgeKind: data.edgeKind,
    id: edge.id,
    ...(systemId ? {systemId} : {}),
  };
}

function defined<T>(value: T | undefined): value is T {
  return value !== undefined;
}

function refsAdded<T extends {id: string}>(next: T[], prev: T[]): T[] {
  const prevIds = new Set(prev.map((ref) => ref.id));
  return next.filter((ref) => !prevIds.has(ref.id));
}

function refsRemoved<T extends {id: string}>(next: T[], prev: T[]): T[] {
  const nextIds = new Set(next.map((ref) => ref.id));
  return prev.filter((ref) => !nextIds.has(ref.id));
}

function nodeSelectionKey(node: SelectedNodeRef): string {
  const kind =
    node.nodeKind === NODE_KIND.SUBGRAPH_PROXY
      ? NODE_KIND.SUBGRAPH
      : node.nodeKind;
  return `${kind}:${node.systemId}`;
}

function withSelectedFlags<T extends {id: string; selected?: boolean}>(
  elements: T[],
  selected: {id: string}[],
): T[] {
  const ids = new Set(selected.map(({id}) => id));
  return elements.map((element) =>
    ids.has(element.id) ? {...element, selected: true} : element,
  );
}

function resolveInitialSelection(
  graph: LevelView,
  candidates: InitialVisualizerSelection,
) {
  const nodes = toReactFlowNodes(graph);
  const edges = toReactFlowEdges(graph);
  const byId = new Map<string, SelectedNodeRef>();
  const byEntity = new Map<string, SelectedNodeRef[]>();
  for (const node of nodes) {
    const data = node.data as unknown as AnyNode;
    if (
      node.hidden ||
      node.selectable === false ||
      !stringMeta(data.meta?.systemId)
    ) {
      continue;
    }
    const ref = selectedNodeFromReactFlowNode(node);
    if (!ref) {
      continue;
    }
    const key = nodeSelectionKey(ref);
    const matches = byEntity.get(key) ?? [];
    matches.push(ref);
    byEntity.set(key, matches);
    byId.set(ref.id, ref);
  }
  const restoredNodes = new Map<string, SelectedNodeRef>();
  for (const candidate of candidates.selectedNodes) {
    const key = nodeSelectionKey(candidate);
    const exact = byId.get(candidate.id);
    const matches = byEntity.get(key);
    const match =
      exact && nodeSelectionKey(exact) === key
        ? exact
        : matches?.length === 1
          ? matches[0]
          : undefined;
    if (match) {
      restoredNodes.set(match.id, match);
    }
  }
  const edgesById = new Map(edges.map((edge) => [edge.id, edge]));
  const restoredEdges = new Map<string, SelectedEdgeRef>();
  for (const candidate of candidates.selectedEdges) {
    const edge = edgesById.get(candidate.id);
    if (!edge || edge.hidden || edge.selectable === false) {
      continue;
    }
    const ref = selectedEdgeFromReactFlowEdge(edge);
    if (
      ref &&
      ref.edgeKind === candidate.edgeKind &&
      ref.systemId === candidate.systemId
    ) {
      restoredEdges.set(ref.id, ref);
    }
  }
  const selectedNodes = [...restoredNodes.values()];
  const selectedEdges = [...restoredEdges.values()];
  return {
    edges: withSelectedFlags(edges, selectedEdges),
    nodes: withSelectedFlags(nodes, selectedNodes),
    payload: selectionChangePayload({selectedEdges, selectedNodes}, candidates),
  };
}

function selectionChangePayload(
  next: InitialVisualizerSelection,
  prev: InitialVisualizerSelection,
): SelectionChangePayload {
  return {
    delta: {
      addedEdges: refsAdded(next.selectedEdges, prev.selectedEdges),
      addedNodes: refsAdded(next.selectedNodes, prev.selectedNodes),
      removedEdges: refsRemoved(next.selectedEdges, prev.selectedEdges),
      removedNodes: refsRemoved(next.selectedNodes, prev.selectedNodes),
    },
    ...next,
  };
}

function proxyCount(graph: LevelView): number {
  return (
    (graph.subgraphProxies?.length ?? 0) +
    (graph.proxyDataLinks?.length ?? 0) +
    (graph.proxyControlLinks?.length ?? 0)
  );
}

function renderMenuItems(
  items: ContextMenuItem[],
  target: ContextMenuTarget,
  onAction: (item: ContextMenuItem, target: ContextMenuTarget) => void,
): ReactNode {
  return items.map((item) => (
    <Fragment key={item.id}>
      {item.dividerBefore ? <Menu.Separator /> : null}
      {item.children?.length ? (
        <Menu.Root positioning={{gutter: 2, placement: 'right-start'}}>
          <Menu.TriggerItem value={item.id}>
            {item.icon ? <Menu.ItemStartIcon icon={item.icon} /> : null}
            <Menu.ItemLabel>{item.label}</Menu.ItemLabel>
          </Menu.TriggerItem>
          <Portal>
            <Menu.Positioner>
              <Menu.Content>
                {renderMenuItems(item.children, target, onAction)}
              </Menu.Content>
            </Menu.Positioner>
          </Portal>
        </Menu.Root>
      ) : (
        <Menu.Item
          disabled={item.disabled}
          onSelect={() => onAction(item, target)}
          title={item.tooltip}
          value={item.id}
        >
          {item.icon ? <Menu.ItemStartIcon icon={item.icon} /> : null}
          <Menu.ItemLabel>{item.label}</Menu.ItemLabel>
        </Menu.Item>
      )}
    </Fragment>
  ));
}

interface CanvasProps {
  contextMenu: UsecaseVisualizerProps['contextMenu'];
  eventHandlers: UsecaseVisualizerProps['eventHandlers'];
  focusNodeRequest: UsecaseVisualizerProps['focusNodeRequest'];
  graph: LevelView;
  initialViewport: ViewportState | undefined;
  lodThreshold: number | undefined;
  mode: UsecaseVisualizerProps['mode'];
  onFocusNodeRequestHandled: UsecaseVisualizerProps['onFocusNodeRequestHandled'];
  onScreenshotApiReady: UsecaseVisualizerProps['onScreenshotApiReady'];
  rendering: UsecaseVisualizerProps['rendering'];
  restoredSelection: ReturnType<typeof resolveInitialSelection> | undefined;
  searchHighlights: UsecaseVisualizerProps['searchHighlights'];
  store: ReturnType<typeof createVisualizerStore>;
}

function VisualizerCanvas({
  contextMenu,
  eventHandlers,
  focusNodeRequest,
  graph,
  initialViewport,
  lodThreshold,
  mode,
  onFocusNodeRequestHandled,
  onScreenshotApiReady,
  rendering,
  restoredSelection,
  searchHighlights,
  store,
}: CanvasProps) {
  const rfInstance = useReactFlow();
  const {fitView, getViewport, screenToFlowPosition, setCenter, setViewport} =
    rfInstance;

  const [theme] = useTheme();
  const colorMode: ColorMode = theme === Theme.DARK ? 'dark' : 'light';

  const [rfNodes, setRfNodes] = useNodesState<Node>(
    restoredSelection?.nodes ?? [],
  );
  const [rfEdges, setRfEdges, onEdgesChange] = useEdgesState<Edge>(
    restoredSelection?.edges ?? [],
  );
  const restorationPending = useRef(restoredSelection !== undefined);

  const [openMenu, setOpenMenu] = useState<OpenContextMenu | null>(null);

  // Two patterns intentionally coexist: useVisualizerStore selectors for
  // render-time reactive values, store.getState() in callbacks to avoid
  // stale closures on a stable store reference.
  const activeMode = useVisualizerStore((s) => s.mode);

  const prevLevelIdRef = useRef<string | undefined>(undefined);
  const prevProxiesCountRef = useRef<number>(
    // Seed from the initial graph, not 0 — prevents a spurious fitView on the
    // first prop update when the proxy count hasn't actually changed.
    proxyCount(graph),
  );
  const resizedParentsRef = useRef<
    Record<string, {height: number; width: number}>
  >({});
  const correctedPositionsRef = useRef<Record<string, {x: number; y: number}>>(
    {},
  );
  // Capture initialViewport at mount only — changes after mount are ignored by
  // design.
  const initialViewportRef = useRef(initialViewport);
  const appliedViewportRef = useRef<
    {levelId: string; proxies: number} | undefined
  >(undefined);

  // Refs mirror the latest node/edge lists so the keydown listener (attached
  // once) and drag handlers can read current state without stale closures.
  const rfNodesRef = useRef(rfNodes);
  rfNodesRef.current = rfNodes;
  const rfEdgesRef = useRef(rfEdges);
  rfEdgesRef.current = rfEdges;

  const containerRef = useRef<HTMLDivElement | null>(null);
  // Block another Delete while the current backend request is pending.
  const isDeletingRef = useRef(false);

  // Sync event handlers into the store on every render so callbacks stay fresh.
  useEffect(() => {
    store.getState().setEventHandlers(eventHandlers);
  }, [eventHandlers, store]);

  useEffect(() => {
    if (restorationPending.current && restoredSelection) {
      restorationPending.current = false;
      store
        .getState()
        .eventHandlers?.onSelectionChange?.(restoredSelection.payload);
    }
  }, [restoredSelection, store]);

  useEffect(() => {
    store.getState().setContextMenu(contextMenu);
  }, [contextMenu, store]);

  useEffect(() => {
    store.getState().setMode(mode ?? VISUALIZER_MODE.READONLY);
  }, [mode, store]);

  useEffect(() => {
    store.getState().setRenderingConfig({
      lodThreshold,
      nodeDisplayConfig: rendering?.nodeDisplayConfig,
      renderNodeContent: rendering?.renderNodeContent,
    });
  }, [lodThreshold, rendering, store]);

  useEffect(() => {
    store.getState().syncSearchHighlights(searchHighlights);
  }, [searchHighlights, store]);

  // Tracks the activeId for which we've already fired setCenter so we don't
  // snap repeatedly when rfNodes updates but activeId hasn't changed.
  const snappedActiveIdRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    const activeId = searchHighlights?.activeId;
    if (!activeId) {
      snappedActiveIdRef.current = undefined;
      return;
    }
    // Already snapped for this activeId — skip unless activeId changed.
    if (snappedActiveIdRef.current === activeId) {
      return;
    }
    const node = rfNodes.find((n) => n.id === activeId);
    if (!node) {
      return;
    }
    snappedActiveIdRef.current = activeId;
    // node.position is relative to the node's parent (module → container →
    // subgraph). setCenter needs absolute flow coordinates, so sum the parent
    // chain's offsets before computing the centre.
    const byId = new Map(rfNodes.map((n) => [n.id, n]));
    let absX = node.position.x;
    let absY = node.position.y;
    let parentId = node.parentId;
    while (parentId) {
      const parent = byId.get(parentId);
      if (!parent) {
        break;
      }
      absX += parent.position.x;
      absY += parent.position.y;
      parentId = parent.parentId;
    }
    const cx = absX + (node.width ?? 0) / 2;
    const cy = absY + (node.height ?? 0) / 2;
    const zoom = Math.max(
      store.getState().lodZoom,
      store.getState().lodThreshold + 0.1,
    );
    const rafId = requestAnimationFrame(() => {
      setCenter(cx, cy, {duration: 300, zoom});
    });
    return () => cancelAnimationFrame(rafId);
  }, [searchHighlights?.activeId, rfNodes, store, setCenter]);

  // Registers the imperative screenshot capture function once per mount.
  // The alive flag ensures a stale closure can't return a capture after unmount.

  useEffect(() => {
    const onReady = onScreenshotApiReady;
    if (!onReady) {
      return;
    }
    let alive = true;
    onReady(async () => {
      if (!alive) {
        return null;
      }
      const viewport = containerRef.current?.querySelector<HTMLElement>(
        '.react-flow__viewport',
      );
      if (!viewport) {
        return null;
      }
      return captureScreenshot(rfInstance, viewport);
    });
    return () => {
      alive = false;
    };
  }, [onScreenshotApiReady, rfInstance]); // intentionally empty — captured once at mount

  useEffect(() => {
    const state = store.getState();
    const {selectedEdges, selectedNodes} = state.selection;
    const nextNodes = withSelectedFlags(toReactFlowNodes(graph), selectedNodes);
    const nextEdges = withSelectedFlags(toReactFlowEdges(graph), selectedEdges);
    setRfNodes(nextNodes);
    setRfEdges(nextEdges);

    const levelId = graph.levelId;
    const proxiesCount = proxyCount(graph);
    const levelChanged = levelId !== prevLevelIdRef.current;
    // Intentionally tracks count, not identity: fitView fires when the number
    // of visible proxies changes (collapse/expand), not on every proxy swap.
    const proxiesChanged = proxiesCount !== prevProxiesCountRef.current;

    if (
      prevLevelIdRef.current !== undefined &&
      (levelChanged || proxiesChanged)
    ) {
      const prior = state.selection;
      if (prior.selectedNodes.length > 0 || prior.selectedEdges.length > 0) {
        state.clearSelection();
        state.eventHandlers?.onSelectionChange?.({
          delta: {
            addedEdges: [],
            addedNodes: [],
            removedEdges: prior.selectedEdges,
            removedNodes: prior.selectedNodes,
          },
          selectedEdges: [],
          selectedNodes: [],
        });
      }
    }

    prevLevelIdRef.current = levelId;
    prevProxiesCountRef.current = proxiesCount;
  }, [graph, setRfEdges, setRfNodes, store]);

  const viewportLevelId = graph.levelId;
  const viewportProxies = proxyCount(graph);
  useEffect(() => {
    const rafId = requestAnimationFrame(() => {
      const previous = appliedViewportRef.current;
      appliedViewportRef.current = {
        levelId: viewportLevelId,
        proxies: viewportProxies,
      };
      if (previous?.levelId !== viewportLevelId) {
        const levelId = viewportLevelId;
        const cached = store.getState().viewportCache[levelId];
        if (initialViewportRef.current && !previous) {
          // Very first mount — use initialViewport and seed the cache.
          void setViewport(initialViewportRef.current);
          store
            .getState()
            .setViewportCache(levelId, initialViewportRef.current);
        } else if (cached) {
          void setViewport({x: cached.x, y: cached.y, zoom: cached.zoom});
        } else {
          void fitView();
        }
      } else if (previous.proxies !== viewportProxies) {
        void fitView();
      }
    });

    return () => cancelAnimationFrame(rafId);
  }, [fitView, setViewport, store, viewportLevelId, viewportProxies]);

  useEffect(() => {
    if (!focusNodeRequest) {
      return;
    }
    const request = focusNodeRequest;
    const rafId = requestAnimationFrame(() => {
      void fitView({
        duration: 250,
        nodes: [{id: request.nodeId}],
        padding: 0.2,
      });
      onFocusNodeRequestHandled?.(request.requestId);
    });
    return () => cancelAnimationFrame(rafId);
  }, [fitView, focusNodeRequest, onFocusNodeRequestHandled]);

  // Route the shortcut through the same backend command as the Delete button.
  const handleBeforeDelete = useCallback(async (): Promise<boolean> => {
    const state = store.getState();
    // React Flow listens on document; only this canvas may request deletion.
    if (
      state.mode !== VISUALIZER_MODE.EDIT ||
      isDeletingRef.current ||
      !containerRef.current?.contains(document.activeElement)
    ) {
      return false;
    }
    // Canvas IDs can differ from backend IDs; use the stored system IDs.
    const nodeIds = state.selection.selectedNodes
      .filter((ref) => {
        const node = rfNodesRef.current.find((n) => n.id === ref.id);
        return node?.data.locked !== true && node?.deletable !== false;
      })
      .map((ref) => ref.systemId);
    const edgeIds = state.selection.selectedEdges
      .map((ref) => ref.id)
      .filter(
        (id) =>
          rfEdgesRef.current.find((edge) => edge.id === id)?.data?.locked !==
          true,
      );
    if (nodeIds.length === 0 && edgeIds.length === 0) {
      return false;
    }
    isDeletingRef.current = true;
    try {
      // Batch nodes and links so backend cascade handling runs once.
      const result = await state.eventHandlers?.onSelectionDeleted?.({
        edgeIds,
        nodeIds,
      });
      removeDeletedSelection(store, result);
    } catch (error) {
      logger.error('UsecaseVisualizer: deletion failed', {
        action: 'delete_selection',
        component: 'UsecaseVisualizer',
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      isDeletingRef.current = false;
    }
    // false blocks React Flow's local removal; backend graph updates remove items.
    return false;
  }, [store]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) {
      return undefined;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      const state = store.getState();
      if (event.key === 'Escape') {
        if (state.connectionInProgress) {
          state.cancelConnection();
          setOpenMenu(null);
          return;
        }

        const prior = state.selection;
        if (
          prior.selectedNodes.length === 0 &&
          prior.selectedEdges.length === 0
        ) {
          return;
        }
        state.clearSelection();
        state.eventHandlers?.onSelectionChange?.({
          delta: {
            addedEdges: [],
            addedNodes: [],
            removedEdges: prior.selectedEdges,
            removedNodes: prior.selectedNodes,
          },
          selectedEdges: [],
          selectedNodes: [],
        });
        return;
      }
    };
    el.addEventListener('keydown', handleKeyDown);
    return () => el.removeEventListener('keydown', handleKeyDown);
  }, [store]);

  const handleDragOver = useCallback((event: ReactDragEvent) => {
    const types = event.dataTransfer.types;
    if (
      types.includes('application/json') ||
      types.includes('application/x-audioreach-node-type-subgraph')
    ) {
      event.preventDefault();
    }
  }, []);

  const handleDrop = useCallback(
    (event: ReactDragEvent) => {
      event.preventDefault();
      const dropData = event.dataTransfer.getData('application/json');
      if (!dropData) {
        return;
      }
      const position = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });
      const dropTarget = resolveDropTarget(position, rfNodesRef.current);
      const isSubgraphDrop =
        event.dataTransfer.types.includes(SUBGRAPH_DRAG_MIME);
      store.getState().eventHandlers?.onNodeDropped?.({
        dropData,
        ...dropTarget,
        position: isSubgraphDrop ? position : dropTarget.position,
      });
    },
    [screenToFlowPosition, store],
  );

  const handleConnect = useCallback(
    (connection: Connection) => {
      const {source, sourceHandle, target, targetHandle} = connection;
      if (!sourceHandle || !targetHandle) {
        return;
      }
      // Parse port ids from handle ids produced by dataHandleId / controlHandleId.
      const sourcePortId = parsePortIdFromHandleId(sourceHandle, 'source');
      const targetPortId = parsePortIdFromHandleId(targetHandle, 'target');
      if (!sourcePortId || !targetPortId) {
        return;
      }
      // Look up ports on source and target nodes.
      const sourceNode = rfNodesRef.current.find((n) => n.id === source);
      const targetNode = rfNodesRef.current.find((n) => n.id === target);
      const sourceNodeData = sourceNode?.data as unknown as AnyNode | undefined;
      const targetNodeData = targetNode?.data as unknown as AnyNode | undefined;
      const sourcePorts =
        sourceNodeData && 'ports' in sourceNodeData
          ? sourceNodeData.ports
          : undefined;
      const targetPorts =
        targetNodeData && 'ports' in targetNodeData
          ? targetNodeData.ports
          : undefined;
      const sourcePort = sourcePorts?.find((p) => p.id === sourcePortId);
      const targetPort = targetPorts?.find((p) => p.id === targetPortId);
      if (!sourcePort || !targetPort) {
        return;
      }
      if (sourcePort.locked === true || targetPort.locked === true) {
        return;
      }
      const sourceIsControl = sourcePort.portIoType === PORT_IO_TYPE.CONTROL;
      const targetIsControl = targetPort.portIoType === PORT_IO_TYPE.CONTROL;
      // Mismatch: one is control and the other is not.
      if (sourceIsControl !== targetIsControl) {
        return;
      }
      const edgeKind = sourceIsControl ? EDGE_KIND.CONTROL : EDGE_KIND.DATA;
      store.getState().eventHandlers?.onEdgeConnected?.({
        edgeKind,
        edgeMode: 'normal',
        sourceNodeId: source,
        sourcePortId,
        targetNodeId: target,
        targetPortId,
      });
    },
    [store],
  );

  const handleNodesChange = useCallback(
    (changes: NodeChange[]) => {
      const hasDrag = changes.some((c) => c.type === 'position' && c.dragging);
      if (!hasDrag) {
        setRfNodes((current) => {
          const next = applyNodeChanges(changes, current);
          rfNodesRef.current = next;
          return next;
        });
        return;
      }
      // Recalculate on every drag tick so parent boundaries stay live during
      // the drag. resizedParentsRef is read only once on dragStop.
      // Ref write is outside the updater to keep the updater pure.
      const applied = applyNodeChanges(changes, rfNodesRef.current);
      const {
        correctedPositions,
        nodes: resized,
        resizedParents,
      } = recalculateParentSizes(applied);
      correctedPositionsRef.current = {
        ...correctedPositionsRef.current,
        ...correctedPositions,
      };
      resizedParentsRef.current = resizedParents;
      rfNodesRef.current = resized;
      setRfNodes(resized);
    },
    [setRfNodes],
  );

  const handleNodeDragStop = useCallback(
    (_e: MouseEvent | TouchEvent, node: Node) => {
      const correctedPositions = correctedPositionsRef.current;
      const rp = resizedParentsRef.current;
      const settledNode = rfNodesRef.current.find(
        (candidate) => candidate.id === node.id,
      );
      store.getState().eventHandlers?.onNodeDragEnd?.({
        nodeId: node.id,
        position: settledNode?.position ?? node.position,
        ...(Object.keys(correctedPositions).length > 0
          ? {correctedPositions}
          : {}),
        ...(Object.keys(rp).length > 0 ? {resizedParents: rp} : {}),
      });
      correctedPositionsRef.current = {};
      resizedParentsRef.current = {};
    },
    [store],
  );

  const handleMove = useCallback(
    (_event: MouseEvent | TouchEvent | null, viewport: {zoom: number}) => {
      containerRef.current?.style.setProperty(
        '--port-hit-zoom',
        String(viewport.zoom),
      );
      store.getState().setLodZoom(viewport.zoom);
    },
    [store],
  );

  const handleMoveEnd = useCallback(
    (
      _event: MouseEvent | TouchEvent | null,
      viewport: {x: number; y: number; zoom: number},
    ) => {
      store.getState().eventHandlers?.onViewportChange?.(viewport);
    },
    [store],
  );

  const handleNodeDoubleClick = useCallback(
    (_e: ReactMouseEvent, node: Node) => {
      if (node.data.nodeKind === NODE_KIND.SUBSYSTEM) {
        store.getState().setViewportCache(graph.levelId, getViewport());
      }
      store
        .getState()
        .eventHandlers?.onNodeDoubleClick?.(
          node.id,
          (node.data as unknown as AnyNode).nodeKind,
          (node.data as unknown as AnyNode).label,
        );
    },
    [graph.levelId, getViewport, store],
  );

  const handleSelectionChange = useCallback(
    ({edges, nodes}: {edges: Edge[]; nodes: Node[]}) => {
      if (restorationPending.current) {
        return;
      }
      const selectedNodes = nodes
        .map(selectedNodeFromReactFlowNode)
        .filter(defined);
      const selectedEdges = edges
        .map(selectedEdgeFromReactFlowEdge)
        .filter(defined);
      const prev = store.getState().selection;
      store.getState().setSelection(selectedNodes, selectedEdges);
      store
        .getState()
        .eventHandlers?.onSelectionChange?.(
          selectionChangePayload({selectedEdges, selectedNodes}, prev),
        );
    },
    [store],
  );

  const openContextMenu = useCallback(
    (event: ReactMouseEvent, target: ContextMenuTarget) => {
      const config = store.getState().contextMenu;
      if (!config) {
        return;
      }
      event.preventDefault();
      const items = config.getItems(target);
      if (items.length === 0) {
        setOpenMenu(null);
        return;
      }
      setOpenMenu({items, target, x: event.clientX, y: event.clientY});
    },
    [store],
  );

  const handleNodeContextMenu = useCallback(
    (event: ReactMouseEvent, node: Node) => {
      const data = node.data as unknown as AnyNode;
      const portEl =
        event.target instanceof Element
          ? event.target.closest('[data-port-id]')
          : null;
      if (!portEl) {
        return;
      }
      const portId = portEl.getAttribute('data-port-id');
      const ports = 'ports' in data ? data.ports : undefined;
      const port = ports?.find((p) => p.id === portId);
      if (!port || port.locked === true) {
        return;
      }
      const connectionInProgress = store.getState().connectionInProgress;
      openContextMenu(event, {
        connectionInProgress: connectionInProgress
          ? {edgeMode: connectionInProgress.edgeMode}
          : null,
        kind: 'port',
        nodeId: node.id,
        port,
      });
    },
    [openContextMenu, store],
  );

  const handlePaneContextMenu = useCallback(
    (event: ReactMouseEvent | MouseEvent) => {
      event.preventDefault();
      setOpenMenu(null);
    },
    [],
  );

  const handleMenuAction = useCallback(
    (item: ContextMenuItem, target: ContextMenuTarget) => {
      const command = store.getState().contextMenu?.onAction(item.id, target);
      if (target.kind === 'port' && command) {
        const node = rfNodesRef.current.find((n) => n.id === target.nodeId);
        const role = connectionRoleForPort(node?.type, target.port);
        if (command.command === 'start') {
          store
            .getState()
            .startConnection(
              target.nodeId,
              target.port,
              command.edgeMode,
              role,
            );
        } else {
          store.getState().completeConnection(target.nodeId, target.port, role);
        }
      }
      setOpenMenu(null);
    },
    [store],
  );

  return (
    <div
      ref={containerRef}
      aria-label="Graph canvas"
      className="relative h-full w-full"
      onPointerDownCapture={(event) => {
        // Capture runs before child handlers so graph clicks establish focus.
        if (!(
          event.target instanceof Element && event.target.closest('button, a')
        )) {
          // Buttons/links keep their focus; other clicks focus without scrolling.
          containerRef.current?.focus({preventScroll: true});
        }
      }}
      role="region"
      tabIndex={0}
    >
      <svg
        aria-hidden
        className="pointer-events-none absolute"
        height="0"
        width="0"
      >
        <defs>
          <marker
            id={DATA_ARROW_MARKER_ID}
            markerHeight="6"
            markerUnits="strokeWidth"
            markerWidth="6"
            orient="auto-start-reverse"
            refX="5"
            refY="3"
            viewBox="0 0 6 6"
          >
            <path d="M 0 0 L 6 3 L 0 6 z" fill="context-stroke" />
          </marker>
        </defs>
      </svg>
      <ReactFlow
        colorMode={colorMode}
        connectionLineComponent={BoundaryAwareConnectionLine}
        deleteKeyCode="Delete"
        edgeTypes={edgeTypes}
        edges={rfEdges}
        minZoom={0.05}
        multiSelectionKeyCode="Control"
        nodeTypes={nodeTypes}
        nodes={rfNodes}
        nodesConnectable={activeMode === VISUALIZER_MODE.EDIT}
        onBeforeDelete={handleBeforeDelete}
        onConnect={handleConnect}
        onDragOver={
          activeMode === VISUALIZER_MODE.EDIT ? handleDragOver : undefined
        }
        onDrop={activeMode === VISUALIZER_MODE.EDIT ? handleDrop : undefined}
        onEdgesChange={onEdgesChange}
        onKeyDown={(event) => {
          // React Flow's document listener ignores defaultPrevented.
          if (event.key === 'Delete' && event.defaultPrevented) {
            event.stopPropagation();
          }
        }}
        onMove={handleMove}
        onMoveEnd={handleMoveEnd}
        onNodeContextMenu={handleNodeContextMenu}
        onNodeDoubleClick={handleNodeDoubleClick}
        onNodeDragStop={handleNodeDragStop}
        onNodesChange={handleNodesChange}
        onPaneContextMenu={handlePaneContextMenu}
        onSelectionChange={handleSelectionChange}
        panActivationKeyCode="Space"
        selectNodesOnDrag={false}
        selectionOnDrag
        zoomActivationKeyCode="Control"
        zoomOnScroll={false}
      >
        <Controls />
        <MiniMap pannable zoomable />
      </ReactFlow>
      {openMenu ? (
        <Portal>
          <Menu.Root
            onOpenChange={(open) => {
              if (!open) {
                setOpenMenu(null);
              }
            }}
            open
            positioning={{
              getAnchorRect: () => ({x: openMenu.x, y: openMenu.y}),
              gutter: 0,
              placement: 'bottom-start',
            }}
          >
            <Menu.Positioner>
              <Menu.Content>
                {renderMenuItems(
                  openMenu.items,
                  openMenu.target,
                  handleMenuAction,
                )}
              </Menu.Content>
            </Menu.Positioner>
          </Menu.Root>
        </Portal>
      ) : null}
    </div>
  );
}

export function UsecaseVisualizer({
  contextMenu,
  eventHandlers,
  focusNodeRequest,
  graph,
  initialSelection,
  initialViewport,
  lodThreshold,
  mode,
  onFocusNodeRequestHandled,
  onScreenshotApiReady,
  rendering,
  searchHighlights,
}: UsecaseVisualizerProps) {
  const [{restoredSelection, store}] = useState(() => {
    const restored =
      initialSelection && resolveInitialSelection(graph, initialSelection);
    return {
      restoredSelection: restored,
      store: createVisualizerStore(
        restored?.payload && {
          selectedEdges: restored.payload.selectedEdges,
          selectedNodes: restored.payload.selectedNodes,
        },
      ),
    };
  });

  return (
    <ReactFlowProvider>
      <VisualizerStoreProvider store={store}>
        <VisualizerCanvas
          contextMenu={contextMenu}
          eventHandlers={eventHandlers}
          focusNodeRequest={focusNodeRequest}
          graph={graph}
          initialViewport={initialViewport}
          lodThreshold={lodThreshold}
          mode={mode}
          onFocusNodeRequestHandled={onFocusNodeRequestHandled}
          onScreenshotApiReady={onScreenshotApiReady}
          rendering={rendering}
          restoredSelection={restoredSelection}
          searchHighlights={searchHighlights}
          store={store}
        />
      </VisualizerStoreProvider>
    </ReactFlowProvider>
  );
}
