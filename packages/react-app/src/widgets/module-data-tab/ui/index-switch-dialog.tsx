/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {UnsavedChangesDialog} from '~shared/controls/unsaved-changes-dialog';

interface IndexSwitchDialogProps {
  onCancel: () => void;
  onDiscardAndSwitch: () => void;
  onSetAndSwitch: () => void;
  open: boolean;
  setDisabled?: boolean;
}

export function IndexSwitchDialog(props: IndexSwitchDialogProps) {
  const {onCancel, onDiscardAndSwitch, onSetAndSwitch, open, setDisabled} =
    props;

  return (
    <UnsavedChangesDialog
      description="You have unsaved changes. Set them before switching, or discard them."
      discardLabel="Discard & Switch"
      onCancel={onCancel}
      onDiscard={onDiscardAndSwitch}
      onSet={onSetAndSwitch}
      open={open}
      setDisabled={setDisabled}
      setLabel="Set & Switch"
    />
  );
}
