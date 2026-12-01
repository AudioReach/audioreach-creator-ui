/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import type {StoreApi} from 'zustand';

import type {SubgraphKvSelectionDto} from '~entities/edit-session';
import type {KvSelection} from '~entities/subgraph-definitions';
import {logger} from '~shared/lib/logger';

import type {UsecaseGraphData} from './graph-data-slice';

export interface ManualLinkSelection {
  destinationSubgraphSystemId: string;
  linkKind: 'control' | 'data';
  sourceSubgraphSystemId: string;
  systemId: string;
}

export interface ManualLinkGroup {
  destinationSubgraphSystemId: string;
  sourceSubgraphSystemId: string;
}

export interface ManualUsecaseSlice {
  addManualLink: (link: ManualLinkSelection) => void;
  addManualSubgraph: (selection: SubgraphKvSelectionDto) => void;
  clearManualUsecase: () => void;
  manualControlLinksById: Record<string, ManualLinkSelection>;
  manualDataLinksById: Record<string, ManualLinkSelection>;
  manualLinkGroupsById: Record<string, ManualLinkGroup>;
  manualSubgraphsById: Record<string, SubgraphKvSelectionDto>;
  reconcileManualUsecase: () => void;
  removeManualLink: (kind: 'control' | 'data', id: string) => void;
  removeManualSubgraph: (id: string) => void;
}

interface ManualUsecaseDependencies {
  graphData: UsecaseGraphData | null;
  kvSelectionsById: Record<string, KvSelection[]>;
  markManualDirty: () => void;
  mode: 'edit' | 'view';
}

type SetState<T> = StoreApi<T>['setState'];

function toSubgraphSelection(
  systemId: string,
  vectors: KvSelection[] = [],
): SubgraphKvSelectionDto {
  return {
    systemId,
    valueSystemIds: vectors
      .filter((vector) => vector.selected)
      .map((vector) =>
        vector.keyValuePairs.map((pair) => pair.valueInfo.valueSystemId),
      ),
  };
}

function resolveLink(
  graphData: UsecaseGraphData | null,
  systemId: string,
): ManualLinkSelection | null {
  const connection = graphData?.connections.find(
    (candidate) => candidate.systemId === systemId,
  );
  if (!connection) {
    return null;
  }

  const sourceSubgraphSystemId =
    graphData?.moduleInstances[connection.sourceSystemId]?.subgraphSystemId;
  const destinationSubgraphSystemId =
    graphData?.moduleInstances[connection.destinationSystemId]
      ?.subgraphSystemId;
  if (
    !sourceSubgraphSystemId ||
    !destinationSubgraphSystemId ||
    sourceSubgraphSystemId === destinationSubgraphSystemId
  ) {
    return null;
  }

  return {
    destinationSubgraphSystemId,
    linkKind: connection.linkKind,
    sourceSubgraphSystemId,
    systemId: connection.systemId,
  };
}

export function getManualLinkGroupId(
  link: Pick<
    ManualLinkSelection,
    'destinationSubgraphSystemId' | 'sourceSubgraphSystemId'
  >,
): string {
  return JSON.stringify([
    link.sourceSubgraphSystemId,
    link.destinationSubgraphSystemId,
  ]);
}

function materializeLinkGroups(
  graphData: UsecaseGraphData | null,
  groups: Record<string, ManualLinkGroup>,
  subgraphs: Record<string, SubgraphKvSelectionDto>,
): {
  manualControlLinksById: Record<string, ManualLinkSelection>;
  manualDataLinksById: Record<string, ManualLinkSelection>;
} {
  const manualControlLinksById: Record<string, ManualLinkSelection> = {};
  const manualDataLinksById: Record<string, ManualLinkSelection> = {};

  for (const connection of graphData?.connections ?? []) {
    const link = resolveLink(graphData, connection.systemId);
    if (
      !link ||
      !groups[getManualLinkGroupId(link)] ||
      !subgraphs[link.sourceSubgraphSystemId] ||
      !subgraphs[link.destinationSubgraphSystemId]
    ) {
      continue;
    }
    if (link.linkKind === 'control') {
      manualControlLinksById[link.systemId] = link;
    } else {
      manualDataLinksById[link.systemId] = link;
    }
  }

  return {manualControlLinksById, manualDataLinksById};
}

function sameLink(
  left: ManualLinkSelection,
  right: ManualLinkSelection,
): boolean {
  return (
    left.destinationSubgraphSystemId === right.destinationSubgraphSystemId &&
    left.linkKind === right.linkKind &&
    left.sourceSubgraphSystemId === right.sourceSubgraphSystemId &&
    left.systemId === right.systemId
  );
}

function linksEqual(
  left: Record<string, ManualLinkSelection>,
  right: Record<string, ManualLinkSelection>,
): boolean {
  const leftEntries = Object.entries(left);
  return (
    leftEntries.length === Object.keys(right).length &&
    leftEntries.every(
      ([id, value]) => right[id] !== undefined && sameLink(value, right[id]),
    )
  );
}

function groupsEqual(
  left: Record<string, ManualLinkGroup>,
  right: Record<string, ManualLinkGroup>,
): boolean {
  const leftEntries = Object.entries(left);
  return (
    leftEntries.length === Object.keys(right).length &&
    leftEntries.every(
      ([id, group]) =>
        right[id]?.destinationSubgraphSystemId ===
          group.destinationSubgraphSystemId &&
        right[id]?.sourceSubgraphSystemId === group.sourceSubgraphSystemId,
    )
  );
}

export function createManualUsecaseSlice<
  S extends ManualUsecaseSlice & ManualUsecaseDependencies,
>(set: SetState<S>, get: () => S): ManualUsecaseSlice {
  const log = (action: string): void => {
    logger.debug(`manualUsecaseSlice: ${action}`, {
      action,
      component: 'manualUsecaseSlice',
    });
  };

  const markSelectionDirty = (): void => {
    if (get().mode === 'edit') {
      get().markManualDirty();
    }
  };

  return {
    addManualLink: (link): void => {
      const state = get();
      const resolved = resolveLink(state.graphData, link.systemId);
      if (
        !resolved ||
        !sameLink(resolved, link) ||
        !state.manualSubgraphsById[resolved.sourceSubgraphSystemId] ||
        !state.manualSubgraphsById[resolved.destinationSubgraphSystemId]
      ) {
        return;
      }

      const groupId = getManualLinkGroupId(resolved);
      if (state.manualLinkGroupsById[groupId]) {
        return;
      }
      const manualLinkGroupsById = {
        ...state.manualLinkGroupsById,
        [groupId]: {
          destinationSubgraphSystemId: resolved.destinationSubgraphSystemId,
          sourceSubgraphSystemId: resolved.sourceSubgraphSystemId,
        },
      };
      const {manualControlLinksById, manualDataLinksById} =
        materializeLinkGroups(
          state.graphData,
          manualLinkGroupsById,
          state.manualSubgraphsById,
        );
      log('addManualLink');
      set({
        manualControlLinksById,
        manualDataLinksById,
        manualLinkGroupsById,
      } as Partial<S>);
      markSelectionDirty();
    },

    addManualSubgraph: (selection): void => {
      const state = get();
      if (!state.graphData?.subgraphs[selection.systemId]) {
        return;
      }
      const refreshed = toSubgraphSelection(
        selection.systemId,
        state.kvSelectionsById[selection.systemId],
      );
      const previous = state.manualSubgraphsById[selection.systemId];
      if (
        previous &&
        JSON.stringify(previous.valueSystemIds) ===
          JSON.stringify(refreshed.valueSystemIds)
      ) {
        return;
      }
      log('addManualSubgraph');
      set({
        manualSubgraphsById: {
          ...state.manualSubgraphsById,
          [selection.systemId]: refreshed,
        },
      } as Partial<S>);
      markSelectionDirty();
    },

    clearManualUsecase: (): void => {
      const state = get();
      if (
        Object.keys(state.manualControlLinksById).length === 0 &&
        Object.keys(state.manualDataLinksById).length === 0 &&
        Object.keys(state.manualLinkGroupsById).length === 0 &&
        Object.keys(state.manualSubgraphsById).length === 0
      ) {
        return;
      }
      log('clearManualUsecase');
      set({
        manualControlLinksById: {},
        manualDataLinksById: {},
        manualLinkGroupsById: {},
        manualSubgraphsById: {},
      } as Partial<S>);
      markSelectionDirty();
    },

    manualControlLinksById: {},

    manualDataLinksById: {},

    manualLinkGroupsById: {},

    manualSubgraphsById: {},

    reconcileManualUsecase: (): void => {
      const state = get();
      const graphData = state.graphData;
      const manualSubgraphsById: Record<string, SubgraphKvSelectionDto> = {};
      for (const id of Object.keys(state.manualSubgraphsById)) {
        if (graphData?.subgraphs[id]) {
          manualSubgraphsById[id] = toSubgraphSelection(
            id,
            state.kvSelectionsById[id],
          );
        }
      }

      const manualLinkGroupsById = Object.fromEntries(
        Object.entries(state.manualLinkGroupsById).filter(
          ([, group]) =>
            manualSubgraphsById[group.sourceSubgraphSystemId] &&
            manualSubgraphsById[group.destinationSubgraphSystemId],
        ),
      );
      const {manualControlLinksById, manualDataLinksById} =
        materializeLinkGroups(
          graphData,
          manualLinkGroupsById,
          manualSubgraphsById,
        );
      if (
        linksEqual(state.manualControlLinksById, manualControlLinksById) &&
        linksEqual(state.manualDataLinksById, manualDataLinksById) &&
        groupsEqual(state.manualLinkGroupsById, manualLinkGroupsById) &&
        JSON.stringify(state.manualSubgraphsById) ===
          JSON.stringify(manualSubgraphsById)
      ) {
        return;
      }

      log('reconcileManualUsecase');
      set({
        manualControlLinksById,
        manualDataLinksById,
        manualLinkGroupsById,
        manualSubgraphsById,
      } as Partial<S>);
      markSelectionDirty();
    },

    removeManualLink: (kind, id): void => {
      const state = get();
      const link = (
        kind === 'data'
          ? state.manualDataLinksById
          : state.manualControlLinksById
      )[id];
      if (!link) {
        return;
      }
      const groupId = getManualLinkGroupId(link);
      const {[groupId]: _removed, ...manualLinkGroupsById} =
        state.manualLinkGroupsById;
      const {manualControlLinksById, manualDataLinksById} =
        materializeLinkGroups(
          state.graphData,
          manualLinkGroupsById,
          state.manualSubgraphsById,
        );
      log('removeManualLink');
      set({
        manualControlLinksById,
        manualDataLinksById,
        manualLinkGroupsById,
      } as Partial<S>);
      markSelectionDirty();
    },

    removeManualSubgraph: (id): void => {
      const state = get();
      if (!state.manualSubgraphsById[id]) {
        return;
      }
      const {[id]: _removed, ...manualSubgraphsById} =
        state.manualSubgraphsById;
      const manualLinkGroupsById = Object.fromEntries(
        Object.entries(state.manualLinkGroupsById).filter(
          ([, group]) =>
            group.destinationSubgraphSystemId !== id &&
            group.sourceSubgraphSystemId !== id,
        ),
      );
      const {manualControlLinksById, manualDataLinksById} =
        materializeLinkGroups(
          state.graphData,
          manualLinkGroupsById,
          manualSubgraphsById,
        );
      log('removeManualSubgraph');
      set({
        manualControlLinksById,
        manualDataLinksById,
        manualLinkGroupsById,
        manualSubgraphsById,
      } as Partial<S>);
      markSelectionDirty();
    },
  };
}

export function resolveManualLinkSelection(
  graphData: UsecaseGraphData | null,
  systemId: string,
): ManualLinkSelection | null {
  return resolveLink(graphData, systemId);
}

export function toManualSubgraphSelection(
  systemId: string,
  vectors: KvSelection[] = [],
): SubgraphKvSelectionDto {
  return toSubgraphSelection(systemId, vectors);
}
