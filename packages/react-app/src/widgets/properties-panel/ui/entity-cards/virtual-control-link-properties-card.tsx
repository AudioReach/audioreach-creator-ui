/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import type {ProxyControlLink} from '~entities/graph';
import type {UsecaseGraphData} from '~features/graph-designer/model/graph-data-slice';

import {
  buildVirtualControlLinkRows,
  type VirtualControlLinkRowModel,
} from '../../lib/virtual-link-row-models';

import {useControlLinkCardData} from '../../model/use-control-link-card-data';
import {CollapsibleCard} from '../shared/collapsible-card';
import type {EntityCollapseProps} from '../shared/entity-collapse-props';
import {VirtualControlLinkRow} from './card-fields';

export interface VirtualControlLinkPropertiesCardProps extends EntityCollapseProps {
  graphData: UsecaseGraphData;
  onNavigateToNode: (nodeId: string) => void;
  onVirtualControlLinkRowDelete?: (realControlLinkId: string) => void;
  projectId: string;
  proxyLink: ProxyControlLink;
}

export function VirtualControlLinkPropertiesCard({
  graphData,
  isCollapsed,
  onNavigateToNode,
  onToggle,
  onVirtualControlLinkRowDelete,
  projectId,
  proxyLink,
}: VirtualControlLinkPropertiesCardProps) {
  const rows = buildVirtualControlLinkRows(graphData, proxyLink);

  return (
    <CollapsibleCard
      count={rows.length}
      isCollapsed={isCollapsed}
      onToggle={onToggle}
      title="Virtual Control Link"
    >
      <div className="max-h-80 overflow-auto">
        {rows.map((row) => (
          <VirtualControlLinkRowWithProperties
            key={`${projectId}:${row.id}`}
            onDelete={onVirtualControlLinkRowDelete}
            onNavigate={onNavigateToNode}
            projectId={projectId}
            row={row}
          />
        ))}
      </div>
    </CollapsibleCard>
  );
}

function VirtualControlLinkRowWithProperties({
  onDelete,
  onNavigate,
  projectId,
  row,
}: {
  onDelete?: (id: string) => void;
  onNavigate: (nodeId: string) => void;
  projectId: string;
  row: VirtualControlLinkRowModel;
}) {
  const {data, isLoading} = useControlLinkCardData({
    controlLinkId: row.id,
    projectId,
  });
  const supportedNames = new Map(
    data?.SupportedIntents?.intents.map(({name, naturalId}) => [
      naturalId,
      name,
    ]),
  );
  const intents = data?.AllocatedIntents.intents.map(
    ({name, naturalId}) => supportedNames.get(naturalId) ?? name,
  );

  return (
    <VirtualControlLinkRow
      heapId={data ? String(data.HeapId.heapId) : ''}
      intents={intents?.join(', ') ?? ''}
      isLoadingProperties={isLoading}
      onDelete={onDelete}
      onNavigate={onNavigate}
      row={row}
    />
  );
}
