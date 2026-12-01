/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import type {SubgraphKvSelectionDto} from './create-usecases.dto';

export interface CreateManualUsecasesRequestDto {
  activeSubgraphs: SubgraphKvSelectionDto[];
  includedControlLinkSystemIds: string[];
  includedDataLinkSystemIds: string[];
}
