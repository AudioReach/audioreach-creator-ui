/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {hasEnforceableRange} from '~features/generic-tree-view/lib/has-enforceable-range';

describe('hasEnforceableRange', () => {
  it('is true for a plain numeric element with min and max', () => {
    expect(hasEnforceableRange({max: 10, min: 0})).toBe(true);
  });

  it('is false when min or max is missing', () => {
    expect(hasEnforceableRange({min: 0})).toBe(false);
    expect(hasEnforceableRange({max: 1})).toBe(false);
    expect(hasEnforceableRange({})).toBe(false);
  });

  it('is false for enum elements even with a 0..0 range (Routingid)', () => {
    expect(
      hasEnforceableRange({
        allowedValues: [
          {name: 'MDSP', value: '1'},
          {name: 'ADSP', value: '2'},
        ],
        max: 0,
        min: 0,
      }),
    ).toBe(false);
  });

  it('keeps the range for bit-field elements with allowedValues', () => {
    expect(
      hasEnforceableRange({
        allowedValues: [{name: 'A', value: '1'}],
        displayType: 'BIT_FIELD',
        max: 3,
        min: 0,
      }),
    ).toBe(true);
  });

  it('keeps the range when allowedValues is empty', () => {
    expect(hasEnforceableRange({allowedValues: [], max: 3, min: 0})).toBe(true);
  });
});
