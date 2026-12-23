/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import type {FC, KeyboardEvent} from 'react';

import {ChevronDown, ChevronRight, Dot} from 'lucide-react';

import {Checkbox} from '@qualcomm-ui/react/checkbox';
import {Tooltip} from '@qualcomm-ui/react/tooltip';

import type {SubsystemBrowserTreeNode} from '~shared/store/tab-store-slices/subsystem-slice';
import {
  ConvertNumberToMinimalHexString,
  ConvertStringToNumber,
} from '~shared/utils/converter-utils';

interface SubsystemTreeNodeProps {
  /** Picker mode only: systemId -> tooltip explaining why it can't be chosen. */
  disabledReasons?: Readonly<Record<string, string>>;
  isExpanded: (id: number) => boolean;
  onClick: (systemId: string) => void;
  pickerMode?: boolean;
  rootNode?: boolean;
  searchTerm: string;
  selectedSystemId: string;
  toggleNode: (id: number) => void;
  treeNode: SubsystemBrowserTreeNode;
}

const SubsystemTreeNode: FC<SubsystemTreeNodeProps> = ({
  disabledReasons,
  isExpanded,
  onClick,
  pickerMode = false,
  rootNode = false,
  searchTerm,
  selectedSystemId,
  toggleNode,
  treeNode,
}) => {
  const hasChildren = !!(treeNode.children && treeNode.children.length > 0);
  const expanded = isExpanded(treeNode.id);

  const searchMatches = (
    node: SubsystemBrowserTreeNode,
    searchTerm: string,
  ) => {
    const termToLower = searchTerm.trim().toLowerCase();
    if (!termToLower) {
      // empty string, treat all nodes as matches
      return true;
    }

    if (node.name.toLowerCase().includes(termToLower)) {
      return true;
    }

    // convert a search term that may be decimal or hex ("0xFF" or "ff") into a
    // number
    const idNumber = ConvertStringToNumber(termToLower);
    return idNumber !== null && idNumber === node.id;
  };

  // A treeNode is visible if it matches the search Input or has any matching
  // descendants.
  const hasMatchInSubtree = (
    treeNode: SubsystemBrowserTreeNode,
    searchInput: string,
  ): boolean => {
    if (searchMatches(treeNode, searchInput)) {
      return true;
    }
    return !!treeNode.children?.some((childNode) =>
      hasMatchInSubtree(childNode, searchInput),
    );
  };

  // It decides the subsystem node visibility
  const isVisible = hasMatchInSubtree(treeNode, searchTerm);
  const isSelected = treeNode.systemId === selectedSystemId;
  const disabledReason = pickerMode
    ? disabledReasons?.[treeNode.systemId]
    : undefined;
  const isDisabled = disabledReason !== undefined;
  const displayId = ConvertNumberToMinimalHexString(treeNode.id);
  let rowClassName: string | undefined;
  if (isDisabled) {
    rowClassName = 'text-neutral-disabled rounded px-2 py-0.5';
  } else if (pickerMode) {
    rowClassName =
      'text-neutral-primary hover:bg-neutral-02 rounded px-2 py-0.5 transition-colors';
  } else if (isSelected) {
    rowClassName = 'bg-neutral-02 text-neutral-primary rounded';
  }

  const handleSelect = () => {
    if (!isDisabled) {
      onClick(treeNode.systemId);
    }
  };

  const handleNavigationKeyDown = (event: KeyboardEvent<HTMLSpanElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      handleSelect();
    }
  };

  const checkbox = pickerMode && (
    <Checkbox
      aria-label={`Select ${treeNode.name}`}
      checked={isSelected}
      disabled={isDisabled}
      onCheckedChange={handleSelect}
      size="sm"
    />
  );

  const nameLabel = (
    <span
      aria-current={isSelected ? 'page' : undefined}
      aria-label={`Navigate to ${treeNode.name}`}
      className={rowClassName}
      onClick={handleSelect}
      onKeyDown={handleNavigationKeyDown}
      role="button"
      style={{fontWeight: 'bold'}}
      tabIndex={0}
      title={isDisabled || displayId === null ? undefined : `ID: ${displayId}`}
    >
      {treeNode.name}
    </span>
  );

  return (
    <div style={{cursor: 'pointer', marginLeft: rootNode ? 0 : '1rem'}}>
      {isVisible && (
        <div
          style={{
            alignItems: 'center', // center the button vertically with the text
            display: 'flex',
            gap: 2,
            marginBottom: 5,
          }}
        >
          {hasChildren ? (
            <button onClick={() => toggleNode(treeNode.id)}>
              {expanded ? (
                <ChevronDown size={18} />
              ) : (
                <ChevronRight size={18} />
              )}
            </button>
          ) : (
            <span>
              <Dot />
            </span>
          )}

          {disabledReason ? (
            <Tooltip
              trigger={
                <span style={{alignItems: 'center', display: 'flex', gap: 2}}>
                  {checkbox}
                  {nameLabel}
                </span>
              }
            >
              {disabledReason}
            </Tooltip>
          ) : (
            <>
              {checkbox}
              {nameLabel}
            </>
          )}
        </div>
      )}
      {expanded &&
        hasChildren &&
        treeNode.children.map((childNode) => (
          <SubsystemTreeNode
            key={childNode.id}
            disabledReasons={disabledReasons}
            isExpanded={isExpanded}
            onClick={onClick}
            pickerMode={pickerMode}
            searchTerm={searchTerm}
            selectedSystemId={selectedSystemId}
            toggleNode={toggleNode}
            treeNode={childNode}
          />
        ))}
    </div>
  );
};

export default SubsystemTreeNode;
