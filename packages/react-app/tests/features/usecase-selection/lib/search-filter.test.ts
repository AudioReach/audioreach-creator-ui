/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {
  buildUsecaseApiFilter,
  isComplexSearchTerm,
} from '~features/usecase-selection/lib/search-filter';

describe('usecase ID filters', () => {
  it.each([
    ['  SG:42  ', 'subgraphNaturalId:42'],
    ['cnt:10', 'containerNaturalId:10'],
    ['mod:0x4726', 'spfModuleInstanceNaturalId:0x4726'],
    ['sg:42+cnt:10', 'subgraphNaturalId:42 AND containerNaturalId:10'],
    ['sg:42|sg:43', 'subgraphNaturalId:42 OR subgraphNaturalId:43'],
    [
      '(sg:42 | sg:43) + cnt:10',
      '(subgraphNaturalId:42 OR subgraphNaturalId:43) AND containerNaturalId:10',
    ],
  ])('builds a filter for %s in All', (input, expected) => {
    expect(isComplexSearchTerm(input, 'All')).toBe(true);
    expect(buildUsecaseApiFilter(input, 'All')).toBe(expected);
  });

  it('formats bare IDs using the natural-ID field of the selected scope', () => {
    expect(buildUsecaseApiFilter('30294', 'Modules')).toBe(
      'spfModuleInstanceNaturalId:30294',
    );
    expect(buildUsecaseApiFilter('0X8978', 'Subgraphs')).toBe(
      'subgraphNaturalId:0x8978',
    );
    expect(buildUsecaseApiFilter('0x8976', 'Containers')).toBe(
      'containerNaturalId:0x8976',
    );
  });

  it('applies the selected scope to every condition in the expression', () => {
    expect(buildUsecaseApiFilter('(sg:  42 | cnt:43) + 44', 'Subgraphs')).toBe(
      '(subgraphNaturalId:42 OR subgraphNaturalId:43) AND subgraphNaturalId:44',
    );
  });

  it('preserves grouped conditions and normalizes shorthand and explicit fields', () => {
    const query =
      'mod: 0x7656 + (subgraphNaturalId:0x8978 or containerId:0x8976 | cnt:42)';

    expect(isComplexSearchTerm(query, 'All')).toBe(true);
    expect(buildUsecaseApiFilter(query, 'All')).toBe(
      'spfModuleInstanceNaturalId:0x7656 AND (subgraphNaturalId:0x8978 OR containerNaturalId:0x8976 OR containerNaturalId:42)',
    );
  });

  it.each([
    '',
    'Speaker',
    'Speaker+HFP_Sink',
    'AANC|BT_SCO',
    '(AANC|BT_SCO)+HFP_Sink',
  ])(
    'keeps unprefixed usecase search under All on the local path: %s',
    (input) => {
      expect(isComplexSearchTerm(input, 'All')).toBe(false);
    },
  );

  it('routes explicit API fields and scoped terms to backend filter handling', () => {
    expect(
      isComplexSearchTerm('spfModuleInstanceNaturalId:0x7656', 'All'),
    ).toBe(true);
    expect(isComplexSearchTerm('source', 'Modules')).toBe(true);
    expect(isComplexSearchTerm('42', 'Containers')).toBe(true);
    expect(isComplexSearchTerm('42', 'Subgraphs')).toBe(true);
  });

  it.each(['source', 'mod:', '0x', '123 +', '(123 | 456', '123 456'])(
    'rejects incomplete or non-ID input in Modules: %s',
    (input) => {
      expect(buildUsecaseApiFilter(input, 'Modules')).toBe('');
    },
  );

  it.each([
    '',
    '   ',
    'PCM',
    '0x7656',
    'sg:42 + PCM',
    'spfModuleInstanceId: source',
    'ss:10',
    'mod:42 + ss:10',
  ])('rejects non-filter or unsupported input in All: %s', (input) => {
    expect(buildUsecaseApiFilter(input, 'All')).toBe('');
  });
});
