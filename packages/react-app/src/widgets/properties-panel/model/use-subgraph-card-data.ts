/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {useCallback} from 'react';

import {
  fetchSubgraphProperties,
  patchSubgraphProperty,
  patchSubgraphScenario,
  patchSubgraphVsid,
} from '~entities/subgraphs';
import {getIssueMessage, hasBlockingIssues, type ApiIssue} from '~shared/api';
import type {PropertyDto} from '~shared/lib/property.dto';

import {propertyDtoToUpdateRequest} from '../lib/property-tree-adapter';
import {
  findPropertyConfigElementByNaturalId,
  SCENARIO_PROPERTY_ID,
} from '../lib/schema-property-fields';
import {
  useSchemaCardData,
  type UseSchemaCardDataResult,
} from './use-schema-card-data';

const VSID_PROPERTY_ID = 0x080010cc;

export function useSubgraphCardData({
  onPropertyRefreshIssues,
  onScenarioIdChanged,
  onStagedChange,
  projectId,
  subgraphId,
}: {
  onPropertyRefreshIssues?: (issues: ApiIssue[]) => void;
  onScenarioIdChanged?: (subgraphId: string, isVoiceCall: boolean) => void;
  onStagedChange?: () => void;
  projectId: string;
  subgraphId: string;
}): UseSchemaCardDataResult {
  const fetchProperties = useCallback(
    (entityId: string) => fetchSubgraphProperties(projectId, entityId),
    [projectId],
  );
  const saveProperty = useCallback(
    async (property: PropertyDto) => {
      const request = propertyDtoToUpdateRequest(property);

      if (property.naturalId === SCENARIO_PROPERTY_ID) {
        const result = await patchSubgraphScenario(
          projectId,
          subgraphId,
          request,
        );
        // No `!result.data` check — this endpoint returns no body on
        // success, so a missing body is not a failure.
        if (hasBlockingIssues(result)) {
          return {
            message: getIssueMessage(
              result,
              'Failed to save schema properties',
            ),
            success: false as const,
          };
        }

        const nextProperties = await fetchSubgraphProperties(
          projectId,
          subgraphId,
        );
        if (!nextProperties.data) {
          // The scenario change is already staged; the success path is
          // reported by the shared hook, so only cover the failure here.
          onStagedChange?.();
          return {
            message: getIssueMessage(
              nextProperties,
              'Failed to refresh schema properties',
            ),
            success: false as const,
          };
        }

        if (nextProperties.issues && nextProperties.issues.length > 0) {
          onPropertyRefreshIssues?.(nextProperties.issues);
        }

        const isVoiceCall =
          findPropertyConfigElementByNaturalId(
            nextProperties.data,
            SCENARIO_PROPERTY_ID,
          )?.value === '3';
        onScenarioIdChanged?.(subgraphId, isVoiceCall);

        return {
          data: {
            properties: nextProperties.data,
            type: 'replaceProperties' as const,
          },
          message: getIssueMessage(result, ''),
          success: true as const,
        };
      }

      if (property.naturalId === VSID_PROPERTY_ID) {
        const result = await patchSubgraphVsid(projectId, subgraphId, request);
        if (hasBlockingIssues(result) || !result.data) {
          return {
            message: getIssueMessage(
              result,
              'Failed to save schema properties',
            ),
            success: false as const,
          };
        }

        return {
          data: {
            affectedSubgraphSystemIds: result.data.affectedSubgraphSystemIds,
            property,
            type: 'propagateVsid' as const,
          },
          message: getIssueMessage(result, ''),
          success: true as const,
        };
      }

      const result = await patchSubgraphProperty(
        projectId,
        subgraphId,
        request,
      );
      if (hasBlockingIssues(result) || !result.data) {
        return {
          message: getIssueMessage(result, 'Failed to save schema properties'),
          success: false as const,
        };
      }

      return {
        data: {property: result.data, type: 'replaceProperty' as const},
        message: getIssueMessage(result, ''),
        success: true as const,
      };
    },
    [
      onPropertyRefreshIssues,
      onScenarioIdChanged,
      onStagedChange,
      projectId,
      subgraphId,
    ],
  );

  return useSchemaCardData({
    entityId: subgraphId,
    entityType: 'subgraph',
    fetchProperties,
    onFetchIssues: onPropertyRefreshIssues,
    onStagedChange,
    projectId,
    saveProperty,
  });
}
