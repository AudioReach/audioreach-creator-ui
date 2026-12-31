/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {Button} from '@qualcomm-ui/react/button';
import {Checkbox} from '@qualcomm-ui/react/checkbox';
import {ProgressRing} from '@qualcomm-ui/react/progress-ring';
import {Table} from '@qualcomm-ui/react/table';
import {useState, type ReactNode} from 'react';

import type {ControlLinkIntentDto} from '~entities/control-links';
import type {UsecaseGraphData} from '~features/graph-designer/model/graph-data-slice';
import {PropertyRow} from '~shared/controls/property-row';

import {buildDirectLinkInfo} from '../../lib/node-info';
import {
  useControlLinkCardData,
  type ControlLinkMutationRunner,
} from '../../model/use-control-link-card-data';
import {CollapsibleCard} from '../shared/collapsible-card';
import type {EntityCollapseProps} from '../shared/entity-collapse-props';
import {MissingEntityAlert, ReadOnlyProperty} from './card-fields';

export interface ControlLinkPropertiesCardProps extends EntityCollapseProps {
  graphData: UsecaseGraphData;
  isEditing: boolean;
  isMutating?: boolean;
  linkId: string;
  onIntentsSaved?: (
    linkId: string,
    intents: ControlLinkIntentDto[],
    supportedIntents?: ControlLinkIntentDto[],
  ) => Promise<void> | void;
  onPropertiesSaved?: () => void;
  projectId: string;
  runMutation?: ControlLinkMutationRunner;
}

export function ControlLinkPropertiesCard({
  graphData,
  isCollapsed,
  isEditing,
  isMutating,
  linkId,
  onIntentsSaved,
  onPropertiesSaved,
  onToggle,
  projectId,
  runMutation,
}: ControlLinkPropertiesCardProps) {
  const linkInfo = buildDirectLinkInfo(graphData, linkId);

  if (!linkInfo) {
    return <MissingEntityAlert message="Control link no longer exists" />;
  }

  return (
    <ControlLinkPropertiesCardBody
      key={`${projectId}:${linkId}`}
      isCollapsed={isCollapsed}
      isEditing={isEditing}
      isMutating={isMutating}
      linkId={linkId}
      onIntentsSaved={onIntentsSaved}
      onPropertiesSaved={onPropertiesSaved}
      onToggle={onToggle}
      projectId={projectId}
      runMutation={runMutation}
    >
      <ReadOnlyProperty
        label="Peer1 Component Info"
        value={`${linkInfo.source.component.displayName} (${linkInfo.source.component.id})`}
      />
      <ReadOnlyProperty
        label="Peer1 Port ID"
        value={linkInfo.source.portLabel}
      />
      <ReadOnlyProperty
        label="Peer2 Component Info"
        value={`${linkInfo.destination.component.displayName} (${linkInfo.destination.component.id})`}
      />
      <ReadOnlyProperty
        label="Peer2 Port ID"
        value={linkInfo.destination.portLabel}
      />
    </ControlLinkPropertiesCardBody>
  );
}

function ControlLinkPropertiesCardBody({
  children,
  isCollapsed,
  isEditing,
  isMutating,
  linkId,
  onIntentsSaved,
  onPropertiesSaved,
  onToggle,
  projectId,
  runMutation,
}: {
  children: ReactNode;
  isCollapsed?: boolean;
  isEditing: boolean;
  isMutating?: boolean;
  linkId: string;
  onIntentsSaved?: (
    linkId: string,
    intents: ControlLinkIntentDto[],
    supportedIntents?: ControlLinkIntentDto[],
  ) => Promise<void> | void;
  onPropertiesSaved?: () => void;
  onToggle?: () => void;
  projectId: string;
  runMutation?: ControlLinkMutationRunner;
}) {
  const {data, isLoading, isSaving, loadError, reload, save, saveError} =
    useControlLinkCardData({
      controlLinkId: linkId,
      onIntentsSaved,
      onPropertiesSaved,
      projectId,
      runMutation,
    });
  const [heapDraft, setHeapDraft] = useState<string>();
  const [heapValidationError, setHeapValidationError] = useState<string>();
  const canEdit = isEditing && !isMutating && !isSaving;

  async function saveHeapId(draft: string) {
    if (!canEdit || !data || heapDraft === undefined) {
      return;
    }
    const normalized = draft.trim();
    const value = Number(normalized);
    if (!/^-?\d+$/.test(normalized) || !Number.isSafeInteger(value)) {
      setHeapValidationError('Enter a valid integer Heap ID');
      return;
    }
    if (value !== data.HeapId.heapId) {
      await save({HeapId: {value}});
    }
    setHeapDraft(undefined);
  }

  function toggleIntent(intent: ControlLinkIntentDto, checked: boolean) {
    if (!canEdit || !data) {
      return;
    }
    const current = data.AllocatedIntents.intents;
    const intents = current.filter(
      (item) => item.naturalId !== intent.naturalId,
    );
    if (checked) {
      intents.push(intent);
    }
    void save({AllocatedIntents: {intents}});
  }

  return (
    <CollapsibleCard
      isCollapsed={isCollapsed}
      onToggle={onToggle}
      title="Control Link"
    >
      {children}
      {isLoading ? (
        <ProgressRing aria-label="Loading control link properties" size="sm" />
      ) : null}
      {loadError ? (
        <div className="flex items-center gap-2">
          <span className="text-status-error text-sm" role="alert">
            {loadError}
          </span>
          <Button onClick={reload} size="sm" variant="ghost">
            Retry
          </Button>
        </div>
      ) : null}
      {data ? (
        <div className="space-y-2">
          <div className="text-sm font-medium">Intents</div>
          <ControlLinkIntentsTable
            allocatedIntents={data.AllocatedIntents.intents}
            disabled={!canEdit}
            intents={data.SupportedIntents?.intents ?? []}
            onToggle={toggleIntent}
          />
          {saveError?.field === 'intents' ? (
            <div className="text-status-error text-sm" role="alert">
              {saveError.message}
            </div>
          ) : null}
          <PropertyRow
            controlClassName="w-24"
            error={
              heapValidationError ??
              (saveError?.field === 'heap' ? saveError.message : undefined)
            }
            isEditing={canEdit}
            isSaving={isSaving}
            label="Heap ID"
            mode="text"
            onBlur={(value) => void saveHeapId(String(value))}
            onChange={(value) => {
              setHeapDraft(String(value));
              setHeapValidationError(undefined);
            }}
            value={
              (isEditing ? heapDraft : undefined) ?? String(data.HeapId.heapId)
            }
          />
        </div>
      ) : null}
    </CollapsibleCard>
  );
}

function ControlLinkIntentsTable({
  allocatedIntents,
  disabled,
  intents,
  onToggle,
}: {
  allocatedIntents: ControlLinkIntentDto[];
  disabled: boolean;
  intents: ControlLinkIntentDto[];
  onToggle: (intent: ControlLinkIntentDto, checked: boolean) => void;
}) {
  if (intents.length === 0) {
    return (
      <p className="text-neutral-secondary text-sm">No supported intents</p>
    );
  }

  const allocatedIds = new Set(
    allocatedIntents.map((intent) => intent.naturalId),
  );

  return (
    <Table.Root>
      <Table.ScrollContainer>
        <Table.Table aria-label="Intents">
          <Table.Header>
            <Table.Row>
              <Table.HeaderCell scope="col">Intent</Table.HeaderCell>
              <Table.HeaderCell scope="col">ID</Table.HeaderCell>
              <Table.HeaderCell scope="col">Is Used</Table.HeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {intents.map((intent) => (
              <Table.Row key={intent.naturalId}>
                <Table.Cell>{intent.name}</Table.Cell>
                <Table.Cell>{intent.naturalId}</Table.Cell>
                <Table.Cell>
                  <Checkbox
                    aria-label={`Is Used: ${intent.name} (${intent.naturalId})`}
                    checked={allocatedIds.has(intent.naturalId)}
                    disabled={disabled}
                    onCheckedChange={(checked) => onToggle(intent, checked)}
                    size="sm"
                  />
                </Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table.Table>
      </Table.ScrollContainer>
    </Table.Root>
  );
}
