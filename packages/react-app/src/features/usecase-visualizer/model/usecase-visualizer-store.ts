/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {create, type StoreApi, type UseBoundStore} from 'zustand';

import {
  EDGE_KIND,
  PORT_IO_TYPE,
  type AnyNode,
  type Port,
} from '~entities/graph';
import {showToast} from '~shared/controls/global-toaster';

import type {ConnectionEndpointRole} from '../lib/connection-role';

import {
  type NodeContentOverride,
  type NodeDisplayConfig,
  type EdgeMode,
  type SearchHighlights,
  type SelectedEdgeRef,
  type SelectedNodeRef,
  type ViewportState,
  VISUALIZER_MODE,
  type VisualizerContextMenuConfig,
  type VisualizerEventHandlers,
  type VisualizerMode,
} from './visualizer.types';

/**
 * Per-mount Zustand store powering the Visualizer's internal state slices:
 * selection, hover, viewport cache, LOD zoom, and search highlight mirrors.
 *
 * The `createVisualizerStore` factory is invoked once per <UsecaseVisualizer>
 * mount so multiple Visualizers on the same page have fully isolated state.
 *
 * Both this factory and the SearchHighlightState type are internal to the
 * feature and intentionally not re-exported from the public index.
 */

type SearchHighlightState = 'active' | 'match' | 'none';

interface HoverState {
  hoveredLogicalContainerId: string | null;
  hoveredNodeId: string | null;
}

interface SelectionState {
  selectedEdges: SelectedEdgeRef[];
  selectedNodes: SelectedNodeRef[];
}

interface ConnectionInProgress {
  edgeMode: EdgeMode;
  nodeId: string;
  port: Port;
  role: ConnectionEndpointRole;
}

export interface RenderingConfigSlice {
  lodThreshold: number;
  nodeDisplayConfig: NodeDisplayConfig | undefined;
  renderNodeContent:
    ((node: AnyNode) => NodeContentOverride | null) | undefined;
}

const DEFAULT_LOD_THRESHOLD = 0.4;

const EMPTY_SELECTION: SelectionState = {
  selectedEdges: [],
  selectedNodes: [],
};

const EMPTY_HOVER: HoverState = {
  hoveredLogicalContainerId: null,
  hoveredNodeId: null,
};

export interface VisualizerInternalStore {
  cancelConnection: () => void;
  clearHoverStateIfNode: (nodeId: string) => void;
  clearSelection: () => void;
  completeConnection: (
    nodeId: string,
    port: Port,
    role: ConnectionEndpointRole,
  ) => void;
  connectionInProgress: ConnectionInProgress | null;
  containsMatchNodeIds: string[];
  contextMenu: VisualizerContextMenuConfig | undefined;
  eventHandlers: VisualizerEventHandlers | undefined;
  hoverState: HoverState;
  lodThreshold: number;
  lodZoom: number;
  mode: VisualizerMode;
  nodeDisplayConfig: NodeDisplayConfig | undefined;
  renderNodeContent:
    ((node: AnyNode) => NodeContentOverride | null) | undefined;
  searchHighlightById: Record<string, SearchHighlightState>;
  selection: SelectionState;
  setContextMenu: (config: VisualizerContextMenuConfig | undefined) => void;
  setEventHandlers: (handlers: VisualizerEventHandlers | undefined) => void;
  setHoverState: (
    nodeId: string | null,
    logicalContainerId: string | null,
  ) => void;
  setLodZoom: (zoom: number) => void;
  setMode: (mode: VisualizerMode) => void;
  setRenderingConfig: (config: Partial<RenderingConfigSlice>) => void;
  setSelection: (
    selectedNodes: SelectedNodeRef[],
    selectedEdges: SelectedEdgeRef[],
  ) => void;
  setViewportCache: (levelId: string, viewport: ViewportState) => void;
  startConnection: (
    nodeId: string,
    port: Port,
    edgeMode: EdgeMode,
    role: ConnectionEndpointRole,
  ) => void;
  syncSearchHighlights: (highlights: SearchHighlights | undefined) => void;
  viewportCache: Record<string, ViewportState>;
}

export type CreatedVisualizerStore = UseBoundStore<
  StoreApi<VisualizerInternalStore>
>;

export function createVisualizerStore(
  initialSelection: SelectionState = EMPTY_SELECTION,
): CreatedVisualizerStore {
  return create<VisualizerInternalStore>((set) => ({
    cancelConnection: () => {
      set({connectionInProgress: null});
    },
    clearHoverStateIfNode: (nodeId) => {
      set((state) =>
        state.hoverState.hoveredNodeId === nodeId
          ? {hoverState: EMPTY_HOVER}
          : state,
      );
    },
    clearSelection: () => {
      set({selection: EMPTY_SELECTION});
    },
    completeConnection: (nodeId, port, role) => {
      set((state) => {
        const source = state.connectionInProgress;
        if (!source) {
          return state;
        }
        const sourceIsControl = source.port.portIoType === PORT_IO_TYPE.CONTROL;
        const targetIsControl = port.portIoType === PORT_IO_TYPE.CONTROL;
        if (sourceIsControl !== targetIsControl) {
          return {connectionInProgress: null};
        }
        if (!sourceIsControl) {
          const complementaryRoles =
            (source.role === 'source' && role === 'target') ||
            (source.role === 'target' && role === 'source');
          if (!complementaryRoles || source.nodeId === nodeId) {
            if (
              source.nodeId !== nodeId &&
              source.port.portIoType === port.portIoType
            ) {
              showToast(
                source.port.portIoType === PORT_IO_TYPE.INPUT
                  ? "Can't connect two input ports. Connect an input to an output."
                  : "Can't connect two output ports. Connect an input to an output.",
                'warning',
              );
            }
            return {connectionInProgress: null};
          }
          const sourceIsRenderedSource = source.role === 'source';
          state.eventHandlers?.onEdgeConnected?.({
            edgeKind: EDGE_KIND.DATA,
            edgeMode: source.edgeMode,
            sourceNodeId: sourceIsRenderedSource ? source.nodeId : nodeId,
            sourcePortId: sourceIsRenderedSource ? source.port.id : port.id,
            targetNodeId: sourceIsRenderedSource ? nodeId : source.nodeId,
            targetPortId: sourceIsRenderedSource ? port.id : source.port.id,
          });
          return {connectionInProgress: null};
        }
        if (source.nodeId !== nodeId) {
          state.eventHandlers?.onEdgeConnected?.({
            edgeKind: EDGE_KIND.CONTROL,
            edgeMode: source.edgeMode,
            sourceNodeId: source.nodeId,
            sourcePortId: source.port.id,
            targetNodeId: nodeId,
            targetPortId: port.id,
          });
        }
        return {connectionInProgress: null};
      });
    },
    connectionInProgress: null,
    containsMatchNodeIds: [],
    contextMenu: undefined,
    eventHandlers: undefined,
    hoverState: EMPTY_HOVER,
    lodThreshold: DEFAULT_LOD_THRESHOLD,
    lodZoom: 1,
    mode: VISUALIZER_MODE.READONLY,
    nodeDisplayConfig: undefined,
    renderNodeContent: undefined,
    searchHighlightById: {},
    selection: initialSelection,
    setContextMenu: (config) => {
      set({contextMenu: config});
    },
    setEventHandlers: (handlers) => {
      set({eventHandlers: handlers});
    },
    setHoverState: (nodeId, logicalContainerId) => {
      set({
        hoverState: {
          hoveredLogicalContainerId: logicalContainerId,
          hoveredNodeId: nodeId,
        },
      });
    },
    setLodZoom: (zoom) => {
      set({lodZoom: zoom});
    },
    setMode: (mode) => {
      set({mode});
    },
    setRenderingConfig: (config) => {
      set((state) => ({
        // lodThreshold is required (number); ?? keeps the stored value
        // when callers omit the field or pass undefined. The optional
        // fields below use 'in' so callers can explicitly clear them.
        lodThreshold: config.lodThreshold ?? state.lodThreshold,
        nodeDisplayConfig:
          'nodeDisplayConfig' in config
            ? config.nodeDisplayConfig
            : state.nodeDisplayConfig,
        renderNodeContent:
          'renderNodeContent' in config
            ? config.renderNodeContent
            : state.renderNodeContent,
      }));
    },
    setSelection: (selectedNodes, selectedEdges) => {
      set({selection: {selectedEdges, selectedNodes}});
    },
    setViewportCache: (levelId, viewport) => {
      set((state) => ({
        viewportCache: {...state.viewportCache, [levelId]: viewport},
      }));
    },
    startConnection: (nodeId, port, edgeMode, role) => {
      set({connectionInProgress: {edgeMode, nodeId, port, role}});
    },
    syncSearchHighlights: (highlights) => {
      if (!highlights) {
        set({containsMatchNodeIds: [], searchHighlightById: {}});
        return;
      }
      const byId: Record<string, SearchHighlightState> = {};
      for (const id of highlights.highlightedIds) {
        byId[id] = 'match';
      }
      if (highlights.activeId) {
        byId[highlights.activeId] = 'active';
      }
      set({
        containsMatchNodeIds: highlights.containsMatchNodeIds ?? [],
        searchHighlightById: byId,
      });
    },
    viewportCache: {},
  }));
}
