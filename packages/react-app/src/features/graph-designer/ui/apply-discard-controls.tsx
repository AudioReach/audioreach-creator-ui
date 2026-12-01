/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {useState} from 'react';

import {Check, Pencil, Trash2} from 'lucide-react';

import {Button} from '@qualcomm-ui/react/button';

import {showToast} from '~shared/controls/global-toaster';
import {useProjectStoreShallow} from '~shared/store';

import {
  type ApplyUsecaseChangesArgs,
  useApplyDiscard,
} from '../hooks/use-apply-discard';
import {useGraphDesignerStoreShallow} from '../model/graph-designer-store-context';

import {ApplySummaryDialog} from './apply-summary-dialog';
import {DiscardConfirmDialog} from './discard-confirm-dialog';

export interface ApplyDiscardControlsProps {
  onApplyUsecaseChanges?: (args: ApplyUsecaseChangesArgs) => Promise<string[]>;
  projectId: string;
  selectedUsecaseSystemIds: string[];
}

export function ApplyDiscardControls({
  onApplyUsecaseChanges,
  projectId,
  selectedUsecaseSystemIds,
}: ApplyDiscardControlsProps) {
  // Session-level capability flag. Whether the pending edits actually need
  // routing is decided at Apply time from the store's `isRoutingDirty`.
  const routingTriggered = true;
  const {enterEditMode, isDirty, isSgKvMetadataRefreshing, mode} =
    useGraphDesignerStoreShallow((s) => ({
      enterEditMode: s.enterEditMode,
      isDirty: s.isDirty,
      isSgKvMetadataRefreshing: s.isSgKvMetadataRefreshing,
      mode: s.mode,
    }));
  const activeExclusiveMode = useProjectStoreShallow(
    (s) => s.activeExclusiveMode,
  );
  const applyDiscard = useApplyDiscard({
    onApplyUsecaseChanges,
    projectId,
    routingTriggered,
    selectedUsecaseSystemIds,
  });
  const [discardDialogOpen, setDiscardDialogOpen] = useState(false);

  const handleEditClick = async (): Promise<void> => {
    const entered = await enterEditMode();
    if (!entered) {
      showToast("Couldn't start edit mode", 'danger');
    }
  };

  const handleDiscardClick = (): void => {
    if (isDirty) {
      setDiscardDialogOpen(true);
      return;
    }
    void applyDiscard.discard();
  };

  const handleDiscardConfirm = (): void => {
    setDiscardDialogOpen(false);
    void applyDiscard.discard();
  };

  return (
    <>
      {mode === 'view' && (
        <Button
          disabled={activeExclusiveMode !== 'none'}
          emphasis="neutral"
          onClick={() => void handleEditClick()}
          startIcon={Pencil}
          variant="fill"
        >
          Edit
        </Button>
      )}
      {mode === 'edit' && (
        <>
          <Button
            disabled={
              !isDirty || applyDiscard.isBusy || isSgKvMetadataRefreshing
            }
            emphasis="primary"
            onClick={() => void applyDiscard.apply()}
            startIcon={Check}
            variant="fill"
          >
            Apply
          </Button>
          {/* Not gated on isDirty: also the recovery path if a prior
          Apply/Discard committed but exitEditMode failed afterward — the
          session is still 'edit' with nothing left to discard, so clicking
          this retries exiting rather than discarding anything. */}
          <Button
            disabled={applyDiscard.isBusy}
            emphasis="danger"
            onClick={handleDiscardClick}
            startIcon={Trash2}
            variant="fill"
          >
            Discard
          </Button>
          <DiscardConfirmDialog
            onConfirm={handleDiscardConfirm}
            onOpenChange={setDiscardDialogOpen}
            open={discardDialogOpen}
          />
        </>
      )}
      {applyDiscard.pendingReview && (
        <ApplySummaryDialog
          onCancel={() => void applyDiscard.cancelReview()}
          onOK={(checkedChangeIds, navChoice) =>
            void applyDiscard.submitReview(checkedChangeIds, navChoice)
          }
          open
          response={applyDiscard.pendingReview.response}
        />
      )}
    </>
  );
}
