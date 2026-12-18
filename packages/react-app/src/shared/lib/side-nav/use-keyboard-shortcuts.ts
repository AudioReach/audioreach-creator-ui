/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {useEffect} from 'react';

import {logger} from '~shared/lib/logger';

/**
 * Hook to register keyboard shortcuts for the active tab
 *
 * @param shortcuts - Map of keyboard shortcuts to handler functions
 * @param enabled - Whether shortcuts are enabled (default: true)
 *
 * @example
 * useKeyboardShortcuts({
 *   "Ctrl+s": handleSave,
 *   "Ctrl+Shift+s": handleSaveAs,
 * })
 */
export function useKeyboardShortcuts(
  shortcuts: Record<string, () => void>,
  enabled: boolean = true,
) {
  useEffect(() => {
    if (!enabled) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      // While the user is typing in an input, textarea, or any contentEditable
      // element, let the browser handle plain typing and native text-editing
      // keys (select all, copy, cut, paste, undo, redo) normally. Function
      // keys and other Ctrl/Alt/Meta combos (e.g. F3, Ctrl+F) are not text
      // editing, so they still reach the shortcut handlers.
      const target = event.target as HTMLElement;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target.isContentEditable
      ) {
        const isFunctionKey = /^F\d{1,2}$/.test(event.key);
        const hasModifier = event.ctrlKey || event.metaKey || event.altKey;
        const isNativeEditingCombo =
          (event.ctrlKey || event.metaKey) &&
          ['a', 'c', 'v', 'x', 'y', 'z'].includes(event.key.toLowerCase());
        if (!isFunctionKey && !(hasModifier && !isNativeEditingCombo)) {
          return;
        }
      }

      // Build the key combination string
      // Normalize single letter keys to lowercase ONLY if Shift is not pressed
      // This handles Caps Lock while preserving intentional Shift+Letter combinations
      const normalizedKey =
        event.key.length === 1 && !event.shiftKey
          ? event.key.toLowerCase()
          : event.key;

      const key = [
        event.ctrlKey && 'Ctrl',
        event.metaKey && 'Meta',
        event.shiftKey && 'Shift',
        event.altKey && 'Alt',
        normalizedKey,
      ]
        .filter(Boolean)
        .join('+');

      const handler = shortcuts[key];
      if (handler) {
        event.preventDefault();
        logger.verbose(`Keyboard shortcut triggered: ${key}`, {
          action: 'keyboard_shortcut',
          component: 'useKeyboardShortcuts',
        });
        handler();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [shortcuts, enabled]);
}
