/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {useEffect, useState} from 'react';

import {getAllSubsystems} from '~entities/subsystems';
import {hasBlockingIssues} from '~shared/api';

/**
 * Returns whether the project has any subsystems, re-checked when `refreshKey`
 * changes. Stays `true` while loading or on error.
 */
export function useProjectHasSubsystems(
  projectId: string,
  refreshKey: number,
): boolean {
  const [hasSubsystems, setHasSubsystems] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void getAllSubsystems(projectId).then((result) => {
      if (cancelled || hasBlockingIssues(result) || !result.data) {
        return;
      }
      setHasSubsystems(result.data.length > 0);
    });
    return () => {
      cancelled = true;
    };
  }, [projectId, refreshKey]);

  return hasSubsystems;
}
