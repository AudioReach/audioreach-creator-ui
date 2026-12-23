/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {useEffect, useRef, useState} from 'react';

import {ChevronDown, ChevronRight, Copy, Tag, Trash2} from 'lucide-react';

import {IconButton} from '@qualcomm-ui/react/button';

import {ConvertNumberToHexString} from '~shared/utils/converter-utils';

import {
  formatConfiguredTagLabel,
  formatConfiguredTkvLabel,
} from '../../lib/tkv-display-format';
import type {ConfiguredTkv} from './module-tag-keys-config.types';

interface TagGroupSummaryProps {
  configurations: ConfiguredTkv[];
  hasActiveSearch?: boolean;
  highlightedEntryIndex?: number;
  isActionsDisabled?: boolean;
  isEditable: boolean;
  onCopyLabel?: (label: string) => void;
  onDeleteItem: (id: string) => void;
  onDeleteTagGroup: (tagGroupId: number) => void;
  onEditItem: (id: string) => void;
  tagGroupId: number;
  tagGroupName: string;
}

export function TagGroupSummary({
  configurations,
  hasActiveSearch = false,
  highlightedEntryIndex,
  isActionsDisabled = false,
  isEditable,
  onCopyLabel,
  onDeleteItem,
  onDeleteTagGroup,
  onEditItem,
  tagGroupId,
  tagGroupName,
}: TagGroupSummaryProps) {
  const [isCollapsed, setIsCollapsed] = useState(true);
  const listRef = useRef<HTMLDivElement>(null);
  const hasConfigurations = configurations.length > 0;

  // Auto-expand when there's an active search
  useEffect(() => {
    if (hasActiveSearch && hasConfigurations) {
      setIsCollapsed(false);
    }
  }, [hasActiveSearch, hasConfigurations]);

  // Bring the just-expanded list into view — the Configured TKVs section has
  // a capped height, so a group further down the list can expand entirely
  // out of the visible area otherwise.
  useEffect(() => {
    if (!isCollapsed && hasConfigurations) {
      listRef.current?.scrollIntoView({behavior: 'smooth', block: 'nearest'});
    }
  }, [isCollapsed, hasConfigurations]);

  // Generate unique ID from TKV's own IDs (tagGroupId + keyIds + valueIds)
  const generateTKVId = (config: ConfiguredTkv): string => {
    return `${config.tagGroupId}_${config.keyValuePairs
      .map((p) => `${p.key.id}_${p.value.id}`)
      .sort()
      .join('_')}`;
  };

  // Convert configurations to display format using ID-based identification
  const items = configurations.map((config) => ({
    id: generateTKVId(config),
    keyValuePairs: config.keyValuePairs,
    label: formatConfiguredTkvLabel(config),
  }));

  const renderCopyButton = (label: string) =>
    onCopyLabel && (
      <IconButton
        aria-label={`Copy ${label}`}
        icon={<Copy className="h-3.5 w-3.5" />}
        onClick={() => onCopyLabel(label)}
        size="md"
        title="Copy"
        variant="ghost"
      />
    );

  return (
    <div className="border-neutral-02 pt-0.5">
      <div
        className={`bg-secondary flex items-center justify-between rounded py-1.5 ps-2 pe-4 transition-colors ${
          hasConfigurations ? 'cursor-pointer' : ''
        }`}
        onClick={
          hasConfigurations ? () => setIsCollapsed(!isCollapsed) : undefined
        }
      >
        <div
          className={`flex flex-1 items-center ${
            hasConfigurations ? '' : 'ps-[var(--sizing-140)]'
          }`}
        >
          {hasConfigurations && (
            <IconButton
              aria-label={`Toggle ${tagGroupName} section`}
              icon={
                isCollapsed ? (
                  <ChevronRight className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )
              }
              onClick={(e) => {
                e.stopPropagation();
                setIsCollapsed(!isCollapsed);
              }}
              size="md"
              variant="ghost"
            />
          )}
          <Tag className="text-support-success pointer-events-none relative -start-1 me-2 h-3.5 w-3.5 shrink-0" />
          <span
            className="text-support-success text-[15px] font-semibold"
            title={`Tag Id: ${ConvertNumberToHexString(tagGroupId)}`}
          >
            {tagGroupName}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {isEditable && (
            <IconButton
              aria-label="Delete tag group"
              disabled={isActionsDisabled}
              emphasis="danger"
              icon={<Trash2 className="h-3.5 w-3.5" />}
              onClick={(e) => {
                e.stopPropagation();
                onDeleteTagGroup(tagGroupId);
              }}
              title={`Delete all configurations in ${tagGroupName}`}
              variant="ghost"
            />
          )}
          {hasConfigurations && isEditable && onCopyLabel && (
            <span aria-hidden="true" className="w-[var(--sizing-140)]" />
          )}
          {!hasConfigurations &&
            renderCopyButton(formatConfiguredTagLabel(tagGroupName))}
        </div>
      </div>

      {/* Match the header inset, expand button, and tag icon with its gap. */}
      {hasConfigurations && !isCollapsed && (
        <div
          ref={listRef}
          className="mt-1 ps-[calc(var(--sizing-140)+var(--spacing)*7.5)]"
        >
          <ul className="space-y-2 py-2">
            {items.map((item, index) => (
              <li
                key={item.id}
                className={`flex items-center gap-2 pe-4 ${
                  highlightedEntryIndex != null &&
                  index === highlightedEntryIndex
                    ? 'bg-[var(--color-background-neutral-02)]'
                    : ''
                }`}
              >
                <span
                  className="text-support-success inline-block flex-1 truncate rounded-full py-1 text-sm font-medium"
                  title={
                    item.keyValuePairs && item.keyValuePairs.length > 0
                      ? item.keyValuePairs
                          .map(
                            (pair) =>
                              `[${ConvertNumberToHexString(pair.key.id)}: ${ConvertNumberToHexString(pair.value.id)}]`,
                          )
                          .join(' ')
                      : undefined
                  }
                >
                  {item.label}
                </span>

                {(isEditable || onCopyLabel) && (
                  <div className="flex shrink-0 items-center gap-2">
                    {isEditable && item.keyValuePairs.length > 0 && (
                      <IconButton
                        aria-label="Edit"
                        disabled={isActionsDisabled}
                        emphasis="primary"
                        icon={
                          <svg
                            className="h-3.5 w-3.5"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                          >
                            <path
                              d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                            />
                          </svg>
                        }
                        onClick={() => onEditItem(item.id)}
                        title="Edit item"
                        variant="ghost"
                      />
                    )}
                    {isEditable && (
                      <IconButton
                        aria-label="Delete"
                        disabled={isActionsDisabled}
                        emphasis="danger"
                        icon={<Trash2 className="h-3.5 w-3.5" />}
                        onClick={() => onDeleteItem(item.id)}
                        title="Delete item"
                        variant="ghost"
                      />
                    )}
                    {renderCopyButton(item.label)}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
