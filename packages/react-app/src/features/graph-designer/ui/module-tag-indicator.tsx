/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {Tag} from 'lucide-react';
import {useStore} from 'zustand';

import {useGraphDesignerStore} from '../model/graph-designer-store-context';

interface ModuleTagIndicatorProps {
  moduleInstanceId: string;
}

export function ModuleTagIndicator({
  moduleInstanceId,
}: ModuleTagIndicatorProps) {
  const store = useGraphDesignerStore();
  const hasTags = useStore(
    store,
    (state) =>
      (state.graphData?.moduleInstances[moduleInstanceId]?.tags?.length ?? 0) >
      0,
  );

  return hasTags ? (
    <Tag
      aria-label="Has tag data"
      className="text-secondary shrink-0"
      role="img"
      size={15}
    />
  ) : null;
}
