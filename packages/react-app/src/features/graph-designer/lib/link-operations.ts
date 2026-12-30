/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {
  createControlLink,
  createControlLinkWithSubsystems,
  createDataLink,
  createDataLinkWithSubsystems,
  deleteControlLink,
  deleteDataLink,
} from '~entities/usecases';
import {fetchControlLinkProperties} from '~entities/control-links';
import type {
  ComponentCollectionDto,
  LinkType,
} from '~entities/usecases/model/usecase-component.dto';
import {getIssueMessage, hasBlockingIssues} from '~shared/api';
import {showToast} from '~shared/controls/global-toaster';
import {logger} from '~shared/lib/logger';

import {withMutationLock} from '../model/edit-session-slice';
import type {DeletedIdsCollection} from '../model/graph-data-slice';
import type {GraphDesignerStore} from '../model/graph-designer-store';

import {partitionIssues} from './issue-gate';
import type {InnerActionOptions} from './module-operations';

// This file inlines its own copy rather than importing across operations
// files — every operations file keeps its own.
const EMPTY_COLLECTION: ComponentCollectionDto = {
  controlLinks: [],
  dataLinks: [],
  spfModules: [],
};

const EMPTY_DELETED_COLLECTION: DeletedIdsCollection = {
  controlLinks: [],
  dataLinks: [],
  spfModules: [],
};

const DELETE_LINK_BY_TYPE = {
  control: {deleteFn: deleteControlLink, key: 'controlLinks' as const},
  data: {deleteFn: deleteDataLink, key: 'dataLinks' as const},
};

async function hydrateCreatedControlLinkAllocatedIntents(
  get: () => GraphDesignerStore,
  projectId: string,
  controlLinkIds: string[],
): Promise<void> {
  await Promise.all(
    controlLinkIds.map(async (controlLinkId) => {
      try {
        const result = await fetchControlLinkProperties(
          projectId,
          controlLinkId,
        );
        const intents = result.data?.AllocatedIntents?.intents;
        const supportedIntents = result.data?.SupportedIntents?.intents;
        if (!hasBlockingIssues(result) && Array.isArray(intents)) {
          get().updateControlLinkAllocatedIntents(
            controlLinkId,
            intents,
            supportedIntents,
          );
        }
      } catch (error) {
        logger.warn(
          'linkOperations: failed to load created control link intents',
          {
            action: 'create_control_link',
            component: 'linkOperations',
            error: error instanceof Error ? error.message : 'Unknown error',
          },
        );
      }
    }),
  );
}

type EdgeMode = 'EC' | 'interUsecase' | 'normal';

function toDataLinkType(edgeMode: EdgeMode): LinkType {
  return edgeMode === 'interUsecase'
    ? 'INTER_USECASE'
    : edgeMode === 'normal'
      ? 'NORMAL'
      : 'EC';
}

export interface LinkOperations {
  connectPorts: (
    get: () => GraphDesignerStore,
    sourceNodeId: string,
    sourcePortId: string,
    targetNodeId: string,
    targetPortId: string,
    edgeKind: 'control' | 'data',
    edgeMode: EdgeMode,
  ) => Promise<boolean>;
  deleteLink: (
    get: () => GraphDesignerStore,
    connectionId: string,
    linkType: 'control' | 'data',
  ) => Promise<boolean>;
  deleteLinkInner: (
    get: () => GraphDesignerStore,
    connectionId: string,
    linkType: 'control' | 'data',
    options?: InnerActionOptions,
  ) => Promise<boolean>;
}

export function createLinkOperations(projectId: string) {
  return {connectPorts, deleteLink, deleteLinkInner};

  function isSubsystemNode(
    get: () => GraphDesignerStore,
    nodeId: string,
  ): boolean {
    return nodeId in (get().graphData?.subsystems ?? {});
  }

  async function connectPortsInner(
    get: () => GraphDesignerStore,
    sourceNodeId: string,
    sourcePortId: string,
    targetNodeId: string,
    targetPortId: string,
    edgeKind: 'control' | 'data',
    edgeMode: EdgeMode,
  ): Promise<boolean> {
    if (edgeKind === 'control' && edgeMode === 'EC') {
      throw new Error('EC link type is only valid for data links');
    }

    const useSubsystemVariant =
      isSubsystemNode(get, sourceNodeId) || isSubsystemNode(get, targetNodeId);

    const result =
      edgeKind === 'data'
        ? useSubsystemVariant
          ? await createDataLinkWithSubsystems(projectId, {
              destinationNodeSystemId: targetNodeId,
              destinationPortSystemId: targetPortId,
              linkType: toDataLinkType(edgeMode),
              sourceNodeSystemId: sourceNodeId,
              sourcePortSystemId: sourcePortId,
            })
          : await createDataLink(projectId, {
              destinationModuleSystemId: targetNodeId,
              destinationPortSystemId: targetPortId,
              linkType: toDataLinkType(edgeMode),
              sourceModuleSystemId: sourceNodeId,
              sourcePortSystemId: sourcePortId,
            })
        : useSubsystemVariant
          ? await createControlLinkWithSubsystems(projectId, {
              endComponentSystemId: targetNodeId,
              endPortSystemId: targetPortId,
              isInterUsecase: edgeMode === 'interUsecase',
              startComponentSystemId: sourceNodeId,
              startPortSystemId: sourcePortId,
            })
          : await createControlLink(projectId, {
              endModuleSystemId: targetNodeId,
              endPortSystemId: targetPortId,
              isInterUsecase: edgeMode === 'interUsecase',
              startModuleSystemId: sourceNodeId,
              startPortSystemId: sourcePortId,
            });

    if (hasBlockingIssues(result) || !result.data) {
      showToast(
        getIssueMessage(result, 'Failed to create connection'),
        'danger',
      );
      return false;
    }

    await get().applyComponentCollection({
      added: result.data,
      deleted: EMPTY_DELETED_COLLECTION,
      updated: EMPTY_COLLECTION,
    });

    if (edgeKind === 'control') {
      await hydrateCreatedControlLinkAllocatedIntents(
        get,
        projectId,
        result.data.controlLinks.map((controlLink) => controlLink.systemId),
      );
    }

    // Show any warning the backend returned about this connection.
    if (edgeKind === 'control' && result.issues?.length) {
      const {notices} = partitionIssues(result.issues);
      notices.forEach((issue) => showToast(issue.message, 'warning'));
    }

    return true;
  }

  async function connectPorts(
    get: () => GraphDesignerStore,
    sourceNodeId: string,
    sourcePortId: string,
    targetNodeId: string,
    targetPortId: string,
    edgeKind: 'control' | 'data',
    edgeMode: EdgeMode,
  ): Promise<boolean> {
    return withMutationLock(get, () =>
      connectPortsInner(
        get,
        sourceNodeId,
        sourcePortId,
        targetNodeId,
        targetPortId,
        edgeKind,
        edgeMode,
      ),
    );
  }

  async function deleteLinkInner(
    get: () => GraphDesignerStore,
    connectionId: string,
    linkType: 'control' | 'data',
    options?: InnerActionOptions,
  ): Promise<boolean> {
    const {deleteFn, key} = DELETE_LINK_BY_TYPE[linkType];
    const result = await deleteFn(projectId, connectionId);

    if (hasBlockingIssues(result) || !result.data) {
      if (!options?.suppressToast) {
        showToast(
          getIssueMessage(result, 'Failed to delete connection'),
          'danger',
        );
      }
      return false;
    }

    await get().applyComponentCollection({
      added: EMPTY_COLLECTION,
      deleted: {...EMPTY_DELETED_COLLECTION, [key]: [connectionId]},
      updated: EMPTY_COLLECTION,
    });
    return true;
  }

  async function deleteLink(
    get: () => GraphDesignerStore,
    connectionId: string,
    linkType: 'control' | 'data',
  ): Promise<boolean> {
    return withMutationLock(get, () =>
      deleteLinkInner(get, connectionId, linkType),
    );
  }
}
