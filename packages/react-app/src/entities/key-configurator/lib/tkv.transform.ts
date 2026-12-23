/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import type {TagInfoDto} from '~entities/spf-module-data';
import type {
  TagDefinitionResponseDto,
  TagKeyDefinitionInfo,
  TagValueDefinitionInfo,
} from '~entities/key-definitions/model/key-definition.dto';
import type {
  ConfiguredTag,
  GraphKey,
  KeyValue,
  TagGroup,
} from '~shared/types/key-configurator-config.types';

function transformTagValueDefinition(
  valueDto: TagValueDefinitionInfo,
): KeyValue {
  return {
    id: valueDto.naturalId,
    name: valueDto.name,
    systemId: valueDto.systemId,
  };
}

function transformTagKeyDefinition(keyDto: TagKeyDefinitionInfo): GraphKey {
  return {
    id: keyDto.naturalId,
    name: keyDto.name,
    systemId: keyDto.systemId,
    values: keyDto.values.map(transformTagValueDefinition),
  };
}

function transformTagDefinitionToTagGroup(
  tagDto: TagDefinitionResponseDto,
): TagGroup {
  return {
    id: tagDto.naturalId,
    keys: (tagDto.keyDefinitions ?? []).reduce<Record<string, GraphKey>>(
      (acc, keyDef) => {
        acc[keyDef.name] = transformTagKeyDefinition(keyDef);
        return acc;
      },
      {},
    ),
    name: tagDto.name,
    systemId: tagDto.systemId,
  };
}

export function transformTagDefinitionsToTagGroups(
  tagDefinitions: TagDefinitionResponseDto[],
): Record<string, TagGroup> {
  return tagDefinitions.reduce<Record<string, TagGroup>>((acc, tagDef) => {
    acc[tagDef.name] = transformTagDefinitionToTagGroup(tagDef);
    return acc;
  }, {});
}

export interface TagDefinitionLookupEntry {
  tagGroup: TagGroup;
  tagGroupId: number;
  tagGroupName: string;
}

export function buildTagDefinitionLookup(
  moduleTagKeys: Record<string, TagGroup>,
): Record<string, TagDefinitionLookupEntry> {
  return Object.values(moduleTagKeys).reduce<
    Record<string, TagDefinitionLookupEntry>
  >((acc, tagGroup) => {
    acc[tagGroup.id] = {
      tagGroup,
      tagGroupId: tagGroup.id,
      tagGroupName: tagGroup.name,
    };
    return acc;
  }, {});
}

export function transformTagsToConfiguredTags(
  tags: TagInfoDto[],
  tagDefinitionsByNaturalId: ReturnType<typeof buildTagDefinitionLookup>,
): ConfiguredTag[] {
  return tags.map((tag) => {
    const name =
      tagDefinitionsByNaturalId[tag.naturalId]?.tagGroupName ?? tag.tagName;
    return {
      id: tag.naturalId,
      name,
      tkvs: (tag.tkvs ?? []).map((tkv) => ({
        keyValuePairs: tkv.keyValuePairs.map((kv) => ({
          key: {
            id: kv.key.naturalId,
            name: kv.key.name,
            systemId: kv.key.systemId,
          },
          value: {
            id: kv.value.naturalId,
            name: kv.value.name,
            systemId: kv.value.systemId,
          },
        })),
        pidConfig: tkv.supportedParameters.map((param) => param.naturalId),
        systemId: tkv.systemId,
        tagGroup: name,
        tagGroupId: tag.naturalId,
      })),
    };
  });
}
