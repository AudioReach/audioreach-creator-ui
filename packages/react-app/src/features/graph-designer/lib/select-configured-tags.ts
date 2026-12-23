/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {
  buildTagDefinitionLookup,
  transformTagsToConfiguredTags,
} from '~entities/key-configurator/lib/tkv.transform';
import type {ConfiguredTag} from '~shared/types/key-configurator-config.types';

import type {GraphDesignerStore} from '../model/graph-designer-store';

export function selectConfiguredTags(
  state: Pick<GraphDesignerStore, 'graphData' | 'moduleTagKeys'>,
  instanceSystemId: string,
): ConfiguredTag[] {
  const tags = state.graphData?.moduleInstances[instanceSystemId]?.tags;
  if (!tags) {
    return [];
  }
  return transformTagsToConfiguredTags(
    tags,
    buildTagDefinitionLookup(state.moduleTagKeys),
  );
}
