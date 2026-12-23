/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {formatModuleInstanceId} from '~shared/utils/format-module-instance-id';
import {ConvertNumberToHexString} from '~shared/utils/converter-utils';

import {useCallback} from 'react';

import {patchSpfModule} from '~entities/spf-modules';
import {getModulesBySystemIds, type SpfModuleDto} from '~entities/usecases';
import type {
  ModuleInstance,
  Port,
  UsecaseGraphData,
} from '~features/graph-designer/model/graph-data-slice';
import {getIssueMessage, hasBlockingIssues} from '~shared/api';
import {PropertyRow} from '~shared/controls/property-row';

import {formatDisplayId} from '../../lib/display-id';
import {useModuleCardData} from '../../model/use-module-card-data';
import {useStaticFieldSave} from '../../model/use-static-field-save';
import {CollapsibleCard} from '../shared/collapsible-card';
import type {EntityCollapseProps} from '../shared/entity-collapse-props';
import {SchemaPropertiesTree} from '../shared/schema-properties-tree';
import {CopyableIdRow, MissingEntityAlert, PortsList} from './card-fields';

type PortCountField = 'maxControlPorts' | 'maxInputPorts' | 'maxOutputPorts';
type MutationRunner = <T>(action: () => Promise<T>) => Promise<T>;
type ModuleWithPortCounts = ModuleInstance &
  Partial<Record<PortCountField, number>>;
const UNSPECIFIED_PORT_COUNT = 0xffffffff;

export interface ModulePropertiesCardProps extends EntityCollapseProps {
  graphData: UsecaseGraphData;
  hasDynamicIntents?: boolean;
  isEditing: boolean;
  isMutating?: boolean;
  moduleDefinitionNaturalId?: number;
  moduleId: string;
  onModuleAliasChange: (moduleId: string, alias: string) => void;
  onModuleContainerChange: (moduleId: string, newContainerId: string) => void;
  onModulePortCountChange: (
    moduleId: string,
    field: PortCountField,
    value: number,
    module?: SpfModuleDto,
  ) => void;
  projectId: string;
  runMutation?: MutationRunner;
}

export function ModulePropertiesCard({
  graphData,
  hasDynamicIntents,
  isCollapsed,
  isEditing,
  isMutating = false,
  moduleDefinitionNaturalId,
  moduleId,
  onModuleAliasChange,
  onModuleContainerChange,
  onModulePortCountChange,
  onToggle,
  projectId,
  runMutation,
}: ModulePropertiesCardProps) {
  const module = graphData.moduleInstances[moduleId];

  if (!module) {
    return <MissingEntityAlert message="Module no longer exists" />;
  }

  return (
    <ModulePropertiesCardBody
      containerId={displayContainerId(
        graphData.containers,
        module.containerSystemId,
      )}
      containers={graphData.containers}
      hasDynamicIntents={
        hasDynamicIntents ??
        module.inputPorts.some(
          (port) => port.portType === 'control' && !port.isStatic,
        )
      }
      isCollapsed={isCollapsed}
      isEditing={isEditing}
      isMutating={isMutating}
      module={module}
      moduleDefinitionNaturalId={moduleDefinitionNaturalId}
      moduleId={moduleId}
      onModuleAliasChange={onModuleAliasChange}
      onModuleContainerChange={onModuleContainerChange}
      onModulePortCountChange={onModulePortCountChange}
      onToggle={onToggle}
      projectId={projectId}
      runMutation={runMutation}
    />
  );
}

function ModulePropertiesCardBody({
  containerId,
  containers,
  hasDynamicIntents,
  isCollapsed,
  isEditing,
  isMutating,
  module,
  moduleDefinitionNaturalId,
  moduleId,
  onModuleAliasChange,
  onModuleContainerChange,
  onModulePortCountChange,
  onToggle,
  projectId,
  runMutation,
}: {
  containerId: string;
  containers: UsecaseGraphData['containers'];
  hasDynamicIntents: boolean;
  isCollapsed?: boolean;
  isEditing: boolean;
  isMutating: boolean;
  module: ModuleInstance;
  moduleDefinitionNaturalId?: number;
  moduleId: string;
  onModuleAliasChange: (moduleId: string, alias: string) => void;
  onModuleContainerChange: (moduleId: string, newContainerId: string) => void;
  onModulePortCountChange: (
    moduleId: string,
    field: PortCountField,
    value: number,
    module?: SpfModuleDto,
  ) => void;
  onToggle?: () => void;
  projectId: string;
  runMutation?: MutationRunner;
}) {
  const schemaData = useModuleCardData({moduleId, projectId});
  const aliasSave = useStaticFieldSave({
    delayMs: 300,
    onSave: useCallback(
      async (alias: string) => {
        const result = await patchSpfModule(projectId, moduleId, {alias});
        if (hasBlockingIssues(result)) {
          return {
            message: getIssueMessage(result, 'Failed to save module'),
            ok: false,
          };
        }

        const committedAlias = result.data?.alias ?? alias;
        onModuleAliasChange(moduleId, committedAlias);
        return {ok: true, value: committedAlias};
      },
      [moduleId, onModuleAliasChange, projectId],
    ),
    value: module.alias ?? '',
  });
  const containerSave = useStaticFieldSave({
    delayMs: 300,
    onSave: useCallback(
      async (nextContainerId: string) => {
        const containerSystemId = findContainerSystemId(
          containers,
          nextContainerId,
        );
        if (!containerSystemId) {
          return {message: 'Container ID does not exist', ok: false};
        }

        const result = await patchSpfModule(projectId, moduleId, {
          containerSystemId,
        });
        if (hasBlockingIssues(result)) {
          return {
            message: getIssueMessage(result, 'Failed to save module'),
            ok: false,
          };
        }

        const committedContainerId =
          result.data?.containerSystemId !== undefined
            ? result.data.containerSystemId
            : containerSystemId;
        onModuleContainerChange(moduleId, committedContainerId);
        return {
          ok: true,
          value: displayContainerId(containers, committedContainerId),
        };
      },
      [containers, moduleId, onModuleContainerChange, projectId],
    ),
    value: containerId,
  });
  const inputCountSave = usePortCountSave({
    field: 'maxInputPorts',
    moduleId,
    onModulePortCountChange,
    projectId,
    runMutation,
    value: modulePortCount(module, 'maxInputPorts', module.inputPorts, 'data'),
  });
  const outputCountSave = usePortCountSave({
    field: 'maxOutputPorts',
    moduleId,
    onModulePortCountChange,
    projectId,
    runMutation,
    value: modulePortCount(
      module,
      'maxOutputPorts',
      module.outputPorts,
      'data',
    ),
  });
  const controlCountSave = usePortCountSave({
    field: 'maxControlPorts',
    moduleId,
    onModulePortCountChange,
    projectId,
    runMutation,
    value: modulePortCount(
      module,
      'maxControlPorts',
      module.inputPorts,
      'control',
    ),
  });

  return (
    <CollapsibleCard
      isCollapsed={isCollapsed}
      onToggle={onToggle}
      title={module.displayName}
    >
      <PropertyRow
        controlClassName="w-48"
        error={aliasSave.error}
        isEditing={isEditing}
        isSaving={aliasSave.isSaving}
        label="Alias"
        mode="text"
        onChange={(value) => aliasSave.saveText(String(value))}
        value={aliasSave.value}
      />
      <CopyableIdRow
        label="Module ID"
        preserveFormat
        value={
          moduleDefinitionNaturalId === undefined
            ? 'Unavailable'
            : (ConvertNumberToHexString(moduleDefinitionNaturalId) ??
              'Unavailable')
        }
      />
      <CopyableIdRow
        label="Instance ID"
        preserveFormat
        value={formatModuleInstanceId(module.naturalId)}
      />
      <PropertyRow
        controlClassName="w-40"
        error={containerSave.error}
        isEditing={isEditing}
        isSaving={containerSave.isSaving}
        label="Container ID"
        mode="text"
        onChange={(value) => containerSave.saveText(String(value))}
        value={containerSave.value}
      />
      <PropertyRow
        controlClassName="w-24"
        error={inputCountSave.error}
        isEditing={isEditing}
        isSaving={inputCountSave.isSaving}
        label="Max Input Ports"
        mode="number"
        onBlur={(value) => void inputCountSave.saveImmediate(Number(value))}
        onChange={(value) => inputCountSave.setValue(Number(value))}
        readOnly={isMutating || !hasDynamicDataPort(module.inputPorts)}
        value={inputCountSave.value}
      />
      <PropertyRow
        controlClassName="w-24"
        error={outputCountSave.error}
        isEditing={isEditing}
        isSaving={outputCountSave.isSaving}
        label="Max Output Ports"
        mode="number"
        onBlur={(value) => void outputCountSave.saveImmediate(Number(value))}
        onChange={(value) => outputCountSave.setValue(Number(value))}
        readOnly={isMutating || !hasDynamicDataPort(module.outputPorts)}
        value={outputCountSave.value}
      />
      <PropertyRow
        controlClassName="w-24"
        error={controlCountSave.error}
        isEditing={isEditing}
        isSaving={controlCountSave.isSaving}
        label="Max Control Ports"
        mode="number"
        onBlur={(value) => void controlCountSave.saveImmediate(Number(value))}
        onChange={(value) => controlCountSave.setValue(Number(value))}
        readOnly={isMutating || !hasDynamicIntents}
        value={controlCountSave.value}
      />
      <PortsList ports={module.inputPorts} title="Input Ports" />
      <PortsList ports={module.outputPorts} title="Output Ports" />
      <SchemaPropertiesTree
        data={schemaData.data}
        error={schemaData.error}
        isEditing={false}
        isLoading={schemaData.isLoading}
        loadWarning={schemaData.loadWarning}
        onCommit={(dirtyItems) => void schemaData.handleCommit(dirtyItems)}
        onRetry={() => void schemaData.load()}
        title="Schema Properties"
      />
    </CollapsibleCard>
  );
}

function displayContainerId(
  containers: UsecaseGraphData['containers'],
  containerSystemId: string,
): string {
  const naturalId = containers[containerSystemId]?.naturalId;
  return naturalId === undefined
    ? containerSystemId
    : formatDisplayId(String(naturalId));
}

function findContainerSystemId(
  containers: UsecaseGraphData['containers'],
  value: string,
): string | undefined {
  const formattedValue = formatDisplayId(value);
  return Object.values(containers).find(
    (container) =>
      container.systemId === value ||
      (container.naturalId !== undefined &&
        formatDisplayId(String(container.naturalId)) === formattedValue),
  )?.systemId;
}

function hasDynamicDataPort(ports: Port[]): boolean {
  return ports.some((port) => port.portType === 'data' && !port.isStatic);
}

function portCount(ports: Port[], portType: 'control' | 'data'): number {
  return ports.filter((port) => port.portType === portType).length;
}

function modulePortCount(
  module: ModuleInstance,
  field: PortCountField,
  ports: Port[],
  portType: 'control' | 'data',
): number {
  const explicitCount = normalizePortCount(
    (module as ModuleWithPortCounts)[field],
  );
  return typeof explicitCount === 'number'
    ? explicitCount
    : portCount(ports, portType);
}

function normalizePortCount(value: number | undefined): number | undefined {
  return value === UNSPECIFIED_PORT_COUNT ? undefined : value;
}

function patchFieldForPortCount(field: PortCountField): {
  maxControlPortsSupported?: number;
  maxInputPortsSupported?: number;
  maxOutputPortsSupported?: number;
} {
  switch (field) {
    case 'maxControlPorts':
      return {maxControlPortsSupported: 0};
    case 'maxInputPorts':
      return {maxInputPortsSupported: 0};
    case 'maxOutputPorts':
      return {maxOutputPortsSupported: 0};
  }
}

function portCountValueFromModule(
  module: SpfModuleDto,
  field: PortCountField,
): number | undefined {
  switch (field) {
    case 'maxControlPorts':
      return normalizePortCount(module.maxControlPortsSupported);
    case 'maxInputPorts':
      return normalizePortCount(module.maxInputPortsSupported);
    case 'maxOutputPorts':
      return normalizePortCount(module.maxOutputPortsSupported);
  }
}

function usePortCountSave({
  field,
  moduleId,
  onModulePortCountChange,
  projectId,
  runMutation,
  value,
}: {
  field: PortCountField;
  moduleId: string;
  onModulePortCountChange: (
    moduleId: string,
    field: PortCountField,
    value: number,
    module?: SpfModuleDto,
  ) => void;
  projectId: string;
  runMutation?: MutationRunner;
  value: number;
}) {
  return useStaticFieldSave({
    delayMs: 0,
    onSave: useCallback(
      async (nextValue: number) => {
        const save = async () => {
          const [requestField] = Object.keys(
            patchFieldForPortCount(field),
          ) as Array<keyof ReturnType<typeof patchFieldForPortCount>>;
          const result = await patchSpfModule(projectId, moduleId, {
            [requestField]: nextValue,
          });

          if (hasBlockingIssues(result)) {
            return {
              message: getIssueMessage(result, 'Failed to save module'),
              ok: false,
            };
          }

          const refreshResult = await getModulesBySystemIds(projectId, [
            moduleId,
          ]);
          const refreshedModule =
            refreshResult.data?.find(
              (module) => module.systemId === moduleId,
            ) ?? result.data;
          const committedValue = refreshedModule
            ? (portCountValueFromModule(refreshedModule, field) ?? nextValue)
            : nextValue;

          onModulePortCountChange(
            moduleId,
            field,
            committedValue,
            refreshedModule,
          );
          return {ok: true, value: committedValue};
        };

        try {
          return runMutation ? await runMutation(save) : await save();
        } catch {
          return {message: 'Another graph update is in progress', ok: false};
        }
      },
      [field, moduleId, onModulePortCountChange, projectId, runMutation],
    ),
    value,
  });
}
