/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {useEffect, useRef, useState} from 'react';

import {
  fetchControlLinkProperties,
  patchControlLinkProperties,
  type ControlLinkIntentDto,
  type ControlLinkPropertiesRequestDto,
  type ControlLinkPropertiesResponseDto,
} from '~entities/control-links';
import {getIssueMessage, hasBlockingIssues} from '~shared/api';

type SaveError = {field: 'heap' | 'intents'; message: string};
export type ControlLinkMutationRunner = <T>(
  action: () => Promise<T>,
) => Promise<T>;
const loadErrorMessage = 'Failed to load control link properties';

function hasControlLinkData(
  data: ControlLinkPropertiesResponseDto | undefined,
): data is ControlLinkPropertiesResponseDto {
  return (
    Array.isArray(data?.AllocatedIntents?.intents) &&
    Number.isSafeInteger(data?.HeapId?.heapId) &&
    (!data?.SupportedIntents || Array.isArray(data.SupportedIntents.intents))
  );
}

export function useControlLinkCardData({
  controlLinkId,
  onIntentsSaved,
  onPropertiesSaved,
  projectId,
  runMutation,
}: {
  controlLinkId: string;
  onIntentsSaved?: (
    linkId: string,
    intents: ControlLinkIntentDto[],
    supportedIntents?: ControlLinkIntentDto[],
  ) => void;
  onPropertiesSaved?: () => void;
  projectId: string;
  runMutation?: ControlLinkMutationRunner;
}) {
  const [data, setData] = useState<ControlLinkPropertiesResponseDto>();
  const [loadError, setLoadError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<SaveError>();
  const savingRef = useRef(false);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const result = await fetchControlLinkProperties(
          projectId,
          controlLinkId,
        );
        if (!active) {
          return;
        }
        if (!hasControlLinkData(result.data) || hasBlockingIssues(result)) {
          setLoadError(getIssueMessage(result, loadErrorMessage));
          return;
        }
        setData(result.data);
      } catch {
        if (active) {
          setLoadError(loadErrorMessage);
        }
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [attempt, controlLinkId, projectId]);

  async function save(request: ControlLinkPropertiesRequestDto) {
    if (savingRef.current) {
      return;
    }
    const field = 'HeapId' in request ? 'heap' : 'intents';
    const fallback =
      field === 'heap' ? 'Failed to save Heap ID' : 'Failed to save intents';
    savingRef.current = true;
    setIsSaving(true);
    setSaveError(undefined);
    async function commit() {
      try {
        const result = await patchControlLinkProperties(
          projectId,
          controlLinkId,
          request,
        );
        if (hasBlockingIssues(result) || !hasControlLinkData(result.data)) {
          setSaveError({field, message: getIssueMessage(result, fallback)});
          return;
        }
        const supported =
          result.data.SupportedIntents ?? data?.SupportedIntents;
        const savedData = {...result.data, SupportedIntents: supported};
        if ('AllocatedIntents' in request) {
          savedData.AllocatedIntents = {
            ...result.data.AllocatedIntents,
            intents: request.AllocatedIntents.intents,
          };
          if (supported) {
            // An intent already offered by this link remains supported when released.
            const supportedById = new Map(
              [
                ...(data?.SupportedIntents?.intents ?? []),
                ...supported.intents,
              ].map((intent) => [intent.naturalId, intent]),
            );
            savedData.SupportedIntents = {
              ...supported,
              intents: [...supportedById.values()],
            };
          }
        }
        setData(savedData);
        if ('AllocatedIntents' in request) {
          onIntentsSaved?.(
            controlLinkId,
            savedData.AllocatedIntents.intents,
            savedData.SupportedIntents?.intents,
          );
        }
        onPropertiesSaved?.();
      } catch {
        setSaveError({field, message: fallback});
      }
    }
    try {
      if (runMutation) {
        await runMutation(commit);
      } else {
        await commit();
      }
    } catch {
      setSaveError({field, message: 'Another graph update is in progress'});
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  }

  return {
    data,
    isLoading: !data && !loadError,
    isSaving,
    loadError,
    reload: () => {
      setLoadError(undefined);
      setAttempt((value) => value + 1);
    },
    save,
    saveError,
  };
}
