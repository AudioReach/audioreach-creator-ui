/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import type {
  CreateValuesRequestItem,
  KeyValueDto,
  KeyValueInfo,
  ParameterDetailDto,
  ParamInfo,
} from './spf-module-common.dto';

export interface CkvCalDataResponseDto {
  Ckv: KeyValueDto[];
  parameters: ParameterDetailDto[];
  systemId: string;
}

export type CalDataDto = CkvCalDataResponseDto;

export interface CkvDto {
  keyValuePairs: KeyValueInfo[];
  supportedParameters: ParamInfo[];
  systemId: string;
}

export interface AddCkvsResponseDto {
  addedCkvs: CkvDto[];
  // System ID of the zero/placeholder CKV implicitly removed when the
  // first real CKV is added; absent if there was no zero CKV to remove.
  removedZeroCkvSystemId?: string;
}

export interface RemoveCkvsResponseDto {
  removedCkvSystemId: string;
}

export interface AddCkvsRequestDto {
  ckvs: CreateValuesRequestItem[];
}

export interface UpdateSpfModuleCalDataRequest {
  parameters: ParameterDetailDto[];
  uiPersistence?: string;
}

export interface PutCkvParametersRequestDto {
  parameterSystemIds: string[];
}

export interface PutCkvParametersResponseDto {
  addedParameterSystemIds: string[];
  // Present only when a ZeroCKV was created for a module with no CKVs.
  addedZeroCkvSystemId?: string;
  affectedCkvSystemIds: string[];
  removedCkvSystemIds: string[];
  removedParameterSystemIds: string[];
}

export interface CkvParametersResponseDto {
  parameters: ParamInfo[];
}
