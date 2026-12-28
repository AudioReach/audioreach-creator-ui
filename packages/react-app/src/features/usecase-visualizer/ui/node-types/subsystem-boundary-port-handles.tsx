/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import type {Port} from '~entities/graph';

import {PortHandles} from './port-handles';

interface SubsystemBoundaryPortHandlesProps {
  height: number;
  id: string;
  locked?: boolean;
  ports: Port[];
  width: number;
}

export function SubsystemBoundaryPortHandles(
  node: SubsystemBoundaryPortHandlesProps,
) {
  return <PortHandles node={node} reverseDataRoles />;
}
