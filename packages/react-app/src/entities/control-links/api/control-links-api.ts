/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {type ApiResult, httpClient} from '~shared/api';

export interface ControlLinkIntentDto {
  name: string;
  naturalId: number;
}

interface ControlLinkPropertyDto {
  propName: string;
  propNaturalId: number;
}

interface ControlLinkIntentsPropertyDto extends ControlLinkPropertyDto {
  intents: ControlLinkIntentDto[];
}

export interface ControlLinkPropertiesResponseDto {
  AllocatedIntents: ControlLinkIntentsPropertyDto;
  HeapId: ControlLinkPropertyDto & {heapId: number};
  SupportedIntents?: ControlLinkIntentsPropertyDto;
}

export type ControlLinkPropertiesRequestDto =
  | {AllocatedIntents: {intents: ControlLinkIntentDto[]}}
  | {HeapId: {value: number}};

export async function fetchControlLinkProperties(
  projectId: string,
  controlLinkId: string,
): Promise<ApiResult<ControlLinkPropertiesResponseDto>> {
  return httpClient.get<ControlLinkPropertiesResponseDto>(
    `/projects/${projectId}/control-links/${controlLinkId}/properties`,
  );
}

export async function patchControlLinkProperties(
  projectId: string,
  controlLinkId: string,
  request: ControlLinkPropertiesRequestDto,
): Promise<ApiResult<ControlLinkPropertiesResponseDto>> {
  return httpClient.patch<ControlLinkPropertiesResponseDto>(
    `/projects/${projectId}/control-links/${controlLinkId}/properties`,
    request,
  );
}
