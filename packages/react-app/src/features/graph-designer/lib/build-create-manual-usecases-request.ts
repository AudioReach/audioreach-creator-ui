/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import type {
  CreateManualUsecasesRequestDto,
  SubgraphKvSelectionDto,
} from '~entities/edit-session';

import {
  resolveManualLinkSelection,
  type ManualLinkSelection,
} from '../model/manual-usecase-slice';
import type {UsecaseGraphData} from '../model/graph-data-slice';

export interface BuildCreateManualUsecasesRequestInput {
  graphData: UsecaseGraphData | null;
  manualControlLinksById: Record<string, ManualLinkSelection>;
  manualDataLinksById: Record<string, ManualLinkSelection>;
  manualSubgraphsById: Record<string, SubgraphKvSelectionDto>;
}

function linksMatch(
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

function assertValidLinks(
  graphData: UsecaseGraphData | null,
  links: Record<string, ManualLinkSelection>,
  manualSubgraphsById: Record<string, SubgraphKvSelectionDto>,
): void {
  for (const link of Object.values(links)) {
    const resolved = resolveManualLinkSelection(graphData, link.systemId);
    if (
      !resolved ||
      !linksMatch(resolved, link) ||
      !manualSubgraphsById[link.sourceSubgraphSystemId] ||
      !manualSubgraphsById[link.destinationSubgraphSystemId]
    ) {
      throw new Error('Manual usecase selection is inconsistent');
    }
  }
}

function hasDirectedCycle(links: Record<string, ManualLinkSelection>): boolean {
  const adjacency: Record<string, string[]> = {};
  for (const link of Object.values(links)) {
    const destinations = adjacency[link.sourceSubgraphSystemId] ?? [];
    adjacency[link.sourceSubgraphSystemId] = [
      ...destinations,
      link.destinationSubgraphSystemId,
    ];
  }
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const visit = (id: string): boolean => {
    if (visiting.has(id)) {
      return true;
    }
    if (visited.has(id)) {
      return false;
    }
    visiting.add(id);
    for (const destination of adjacency[id] ?? []) {
      if (visit(destination)) {
        return true;
      }
    }
    visiting.delete(id);
    visited.add(id);
    return false;
  };

  return Object.keys(adjacency).some(visit);
}

export function buildCreateManualUsecasesRequest(
  input: BuildCreateManualUsecasesRequestInput,
): CreateManualUsecasesRequestDto {
  const {
    graphData,
    manualControlLinksById,
    manualDataLinksById,
    manualSubgraphsById,
  } = input;
  assertValidLinks(graphData, manualControlLinksById, manualSubgraphsById);
  assertValidLinks(graphData, manualDataLinksById, manualSubgraphsById);
  if (hasDirectedCycle(manualDataLinksById)) {
    throw new Error('Manual usecase data links contain a directed cycle');
  }

  return {
    activeSubgraphs: Object.values(manualSubgraphsById),
    includedControlLinkSystemIds: Object.keys(manualControlLinksById),
    includedDataLinkSystemIds: Object.keys(manualDataLinksById),
  };
}
