/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import type {SearchScopeOption} from '../model/usecase-selection-control-store';

const SCOPE_FIELD = {
  Containers: 'containerNaturalId',
  Modules: 'spfModuleInstanceNaturalId',
  Subgraphs: 'subgraphNaturalId',
} as const satisfies Record<Exclude<SearchScopeOption, 'All'>, string>;

const FIELD_BY_PREFIX = new Map([
  ['cnt', SCOPE_FIELD.Containers],
  ['containerid', SCOPE_FIELD.Containers],
  ['containernaturalid', SCOPE_FIELD.Containers],
  ['mod', SCOPE_FIELD.Modules],
  ['spfmoduleinstanceid', SCOPE_FIELD.Modules],
  ['spfmoduleinstancenaturalid', SCOPE_FIELD.Modules],
  ['sg', SCOPE_FIELD.Subgraphs],
  ['subgraphid', SCOPE_FIELD.Subgraphs],
  ['subgraphnaturalid', SCOPE_FIELD.Subgraphs],
]);
const PREFIX_DETECTION_PATTERN = new RegExp(
  `\\b(?:${[...FIELD_BY_PREFIX.keys()].join('|')})\\s*:`,
  'i',
);
const EXPRESSION_DELIMITER = /([()+|]|\b(?:AND|OR)\b)/i;
const ID_CONDITION = /^(?:(\w+)\s*:\s*)?(0x[\da-f]+|\d+)$/i;

export function isComplexSearchTerm(
  searchTerm: string,
  scopeOption: SearchScopeOption,
): boolean {
  return scopeOption !== 'All' || PREFIX_DETECTION_PATTERN.test(searchTerm);
}

/**
 * Builds a backend filter from a complete expression of decimal or hex IDs.
 * Returns an empty string for invalid or incomplete input.
 */
export function buildUsecaseApiFilter(
  rawInput: string,
  scopeOption: SearchScopeOption,
): string {
  const scopeField =
    scopeOption === 'All' ? undefined : SCOPE_FIELD[scopeOption];
  const filter: string[] = [];
  let depth = 0;
  let expectsCondition = true;

  for (const part of rawInput.split(EXPRESSION_DELIMITER)) {
    const token = part.trim();
    if (!token) {
      continue;
    }

    const operator =
      token === '+' ? 'AND' : token === '|' ? 'OR' : token.toUpperCase();
    if (operator === 'AND' || operator === 'OR') {
      if (expectsCondition) {
        return '';
      }
      filter.push(operator);
      expectsCondition = true;
    } else if (token === '(' && expectsCondition) {
      filter.push(token);
      depth++;
    } else if (token === ')' && !expectsCondition && depth > 0) {
      filter.push(token);
      depth--;
    } else {
      const match = ID_CONDITION.exec(token);
      if (!expectsCondition || !match) {
        return '';
      }
      const [, prefix, id] = match;
      const explicitField = prefix && FIELD_BY_PREFIX.get(prefix.toLowerCase());
      const field = scopeField ?? explicitField;
      if (!field || (prefix && !explicitField)) {
        return '';
      }
      filter.push(`${field}:${id.replace(/^0x/i, '0x')}`);
      expectsCondition = false;
    }
  }

  return expectsCondition || depth !== 0
    ? ''
    : filter.join(' ').replace(/\( /g, '(').replace(/ \)/g, ')');
}
