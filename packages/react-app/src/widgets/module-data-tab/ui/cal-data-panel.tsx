/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
} from 'react';

import {selectCollection} from '@qualcomm-ui/core/select';

import type {CkvDto} from '~entities/spf-module-data';
import type {GenericTreeViewHandle} from '~features/generic-tree-view';
import {useGraphDesignerStoreShallow} from '~features/graph-designer';
import {IndexSelect} from '~shared/controls/index-select';
import {hasInvalidPaths, isUiStateDirty} from '~shared/lib/tree-view-ui-state';
import {useIndexSwitchDialog} from '~shared/lib/use-index-switch-dialog';

import {
  calDataDtoToTreeViewData,
  dirtyItemsToCalDataRequest,
} from '../lib/cal-data-adapter';
import {keyValuePairsToLabel} from '../lib/key-value-label';
import {compareByKeyValueSystemIds} from '../lib/sort-by-key-value';

import {IndexSwitchDialog} from './index-switch-dialog';
import {ModuleDataPanelBody} from './module-data-panel-body';

interface CalDataPanelProps {
  moduleInstanceId: string;
}

function CalDataPanelInner(
  props: CalDataPanelProps,
  ref: React.Ref<GenericTreeViewHandle>,
) {
  const {moduleInstanceId} = props;

  const {entry, fetchCalData, setCalUiState, stashCalDraft, updateCalData} =
    useGraphDesignerStoreShallow((state) => ({
      entry: state.moduleDataByInstanceId[moduleInstanceId],
      fetchCalData: state.fetchCalData,
      setCalUiState: state.setCalUiState,
      stashCalDraft: state.stashCalDraft,
      updateCalData: state.updateCalData,
    }));

  const calData = entry?.calData;
  const treeViewRef = useRef<GenericTreeViewHandle>(null);

  useImperativeHandle(
    ref,
    () => ({
      getEditedTreeViewItems: () =>
        treeViewRef.current?.getEditedTreeViewItems() ?? null,
      getTreeViewData: () =>
        treeViewRef.current?.getTreeViewData() ?? {items: [], systemId: ''},
      reset: () => treeViewRef.current?.reset(),
    }),
    [],
  );

  const sortedCalIndices = useMemo(
    () =>
      [...(calData?.availableCalIndices ?? [])].sort((a, b) =>
        compareByKeyValueSystemIds(a.keyValuePairs, b.keyValuePairs),
      ),
    [calData?.availableCalIndices],
  );

  const hasCalData = calData !== undefined;
  const selectedCalIndex = calData?.selectedCalIndex;

  useEffect(() => {
    if (!hasCalData || selectedCalIndex) {
      return;
    }
    const [firstIndex] = sortedCalIndices;
    if (firstIndex) {
      void fetchCalData(moduleInstanceId, firstIndex.systemId);
    }
  }, [
    hasCalData,
    selectedCalIndex,
    fetchCalData,
    moduleInstanceId,
    sortedCalIndices,
  ]);

  const collection = useMemo(
    () =>
      selectCollection({
        itemLabel: (item: CkvDto) => keyValuePairsToLabel(item.keyValuePairs),
        items: sortedCalIndices,
        itemValue: (item: CkvDto) => item.systemId,
      }),
    [sortedCalIndices],
  );

  const treeViewData = useMemo(
    () =>
      calData?.dto
        ? calDataDtoToTreeViewData(calData.dto, calData.lastMutation)
        : null,
    [calData?.dto, calData?.lastMutation],
  );

  const isDirty = isUiStateDirty(calData?.uiState);

  const {cancel, discardAndSwitch, handleIndexChange, open, setAndSwitch} =
    useIndexSwitchDialog<string>({
      currentId: calData?.selectedCalIndex,
      findIndex: (id) => id,
      isDirty,
      onDiscard: () => treeViewRef.current?.reset(),
      onSetAndSwitch: async () => {
        if (!calData?.dto || !selectedCalIndex) {
          return;
        }
        const dirtyItems = treeViewRef.current?.getEditedTreeViewItems();
        if (dirtyItems) {
          const saved = await updateCalData(
            moduleInstanceId,
            dirtyItemsToCalDataRequest(dirtyItems, calData.dto),
          );
          if (!saved) {
            stashCalDraft(moduleInstanceId, selectedCalIndex);
          }
        }
      },
      onSwitch: (newIndex) => void fetchCalData(moduleInstanceId, newIndex),
    });

  return (
    <div className="flex h-full flex-col">
      {calData && calData.availableCalIndices.length > 1 && (
        <IndexSelect
          collection={collection}
          disabled={calData.isSaving || calData.status === 'loading'}
          label="Calibration data index"
          onValueChange={handleIndexChange}
          value={calData?.selectedCalIndex}
        />
      )}
      <ModuleDataPanelBody
        key={calData?.uiStateRevision ?? 0}
        ref={treeViewRef}
        data={treeViewData}
        error={calData?.error}
        initialUiState={calData?.uiState}
        onUiStateChange={(patch) => setCalUiState(moduleInstanceId, patch)}
        status={calData?.status}
        title={entry?.moduleName ?? ''}
      />
      <IndexSwitchDialog
        onCancel={cancel}
        onDiscardAndSwitch={discardAndSwitch}
        onSetAndSwitch={() => void setAndSwitch()}
        open={open}
        setDisabled={hasInvalidPaths(calData?.uiState)}
      />
    </div>
  );
}

export const CalDataPanel = forwardRef<
  GenericTreeViewHandle,
  CalDataPanelProps
>(CalDataPanelInner);
