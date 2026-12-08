/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import type {ConfigElementDto} from '~entities/spf-module-data';

type RangeFields = Pick<
  ConfigElementDto,
  'allowedValues' | 'displayType' | 'max' | 'min'
>;

/** True if min/max should be checked; false for dropdowns, because their
 * list of choices already decides what is valid. */
export function hasEnforceableRange<T extends RangeFields>(
  elem: T,
): elem is T & {max: number; min: number} {
  if (elem.min === undefined || elem.max === undefined) {
    return false;
  }
  const isEnum =
    elem.displayType !== 'BIT_FIELD' && (elem.allowedValues?.length ?? 0) > 0;
  return !isEnum;
}
