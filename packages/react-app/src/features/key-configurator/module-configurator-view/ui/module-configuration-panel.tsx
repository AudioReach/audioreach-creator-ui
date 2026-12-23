/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {Tab, Tabs} from '@qualcomm-ui/react/tabs';

import type {ParamDefinitionsSummaryInfo} from '~entities/module-definitions/model/module-definition.dto';
import type {ParamInfo} from '~entities/spf-module-data';
import type {
  ConfiguredCkv,
  ConfiguredTag,
  GraphKey,
  TagGroup,
} from '~shared/types/key-configurator-config.types';

import {CalibrationKeysConfigPanel} from './calibration-keys/calibration-keys-config-panel';
import {ModuleTagKeysConfigPanel} from './module-tag-keys/module-tag-keys-config-panel';

interface ModuleConfigurationPanelProps {
  addCkvs: (
    instanceSystemId: string,
    valueSystemIdCombinations: string[][],
  ) => Promise<boolean>;
  addTkvs: (
    instanceSystemId: string,
    tagGroupId: number,
    valueSystemIdCombinations: string[][],
    parameterSystemIds: string[],
  ) => Promise<boolean>;
  calibrationKeys: Record<string, GraphKey>;
  configuredCkvs: ConfiguredCkv[];
  configuredTags: ConfiguredTag[];
  deleteCkvs: (
    instanceSystemId: string,
    ckvSystemIds: string[],
  ) => Promise<boolean>;
  deleteTagGroup: (
    instanceSystemId: string,
    tagGroupId: number,
  ) => Promise<boolean>;
  deleteTkvs: (
    instanceSystemId: string,
    targets: Array<{tagGroupId: number; tkvSystemId: string}>,
  ) => Promise<number[]>;
  instanceSystemId: string;
  isEditable: boolean;
  moduleId: number;
  moduleTagKeys: Record<string, TagGroup>;
  paramDefinitionsSummaryInfo: ParamDefinitionsSummaryInfo[];
  updateCkvParametersOnly: (
    instanceSystemId: string,
    parameters: ParamInfo[],
  ) => Promise<boolean>;
  updateConfiguredCkvs: (
    instanceSystemId: string,
    ckvs: ConfiguredCkv[],
  ) => void;
  updateTkvParameters: (
    instanceSystemId: string,
    tkvSystemId: string,
    parameterSystemIds: string[],
  ) => Promise<boolean>;
}

export function ModuleConfigurationPanel({
  addCkvs,
  addTkvs,
  calibrationKeys,
  configuredCkvs,
  configuredTags,
  deleteCkvs,
  deleteTagGroup,
  deleteTkvs,
  instanceSystemId,
  isEditable,
  moduleId,
  moduleTagKeys,
  paramDefinitionsSummaryInfo,
  updateCkvParametersOnly,
  updateConfiguredCkvs,
  updateTkvParameters,
}: ModuleConfigurationPanelProps) {
  const tabs = [
    {label: 'Calibration Keys', value: 'calibration' as const},
    {label: 'Module Tag Keys', value: 'module-tag' as const},
  ];

  return (
    <Tabs.Root defaultValue="calibration" size="xl">
      <Tabs.List>
        <Tabs.Indicator />
        {tabs.map((tab) => (
          <Tab.Root key={tab.value} value={tab.value}>
            <Tab.Button>{tab.label}</Tab.Button>
          </Tab.Root>
        ))}
      </Tabs.List>

      <Tabs.Panel value="calibration">
        <CalibrationKeysConfigPanel
          addCkvs={addCkvs}
          calibrationKeys={calibrationKeys}
          configuredCkvs={configuredCkvs}
          deleteCkvs={deleteCkvs}
          instanceSystemId={instanceSystemId}
          isEditable={isEditable}
          moduleId={moduleId}
          paramDefinitionsSummaryInfo={paramDefinitionsSummaryInfo}
          updateCkvParametersOnly={updateCkvParametersOnly}
          updateConfiguredCkvs={updateConfiguredCkvs}
        />
      </Tabs.Panel>

      <Tabs.Panel value="module-tag">
        <ModuleTagKeysConfigPanel
          addTkvs={addTkvs}
          configuredTags={configuredTags}
          deleteTagGroup={deleteTagGroup}
          deleteTkvs={deleteTkvs}
          instanceSystemId={instanceSystemId}
          isEditable={isEditable}
          moduleId={moduleId}
          moduleTagKeys={moduleTagKeys}
          paramDefinitionsSummaryInfo={paramDefinitionsSummaryInfo}
          updateTkvParameters={updateTkvParameters}
        />
      </Tabs.Panel>
    </Tabs.Root>
  );
}
