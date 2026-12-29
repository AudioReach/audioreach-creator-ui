/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import type {
  commitChanges,
  createManualUsecases,
  CreateManualUsecasesRequestDto,
  createUsecases,
  CreateUsecasesRequestDto,
  CreateUsecasesResponseDto,
  discardChanges,
  endSession,
  stageUsecases,
} from '~entities/edit-session';
import type {ApiIssueItem} from '~entities/api-issues';
import {
  getIssueMessage,
  hasBlockingIssues,
  isTransportFailure,
  type ApiResult,
} from '~shared/api';

import {partitionIssues} from '../lib/issue-gate';

import type {
  DiscardOutcome,
  FinalizeOutcome,
  ReconcileOutcome,
} from './apply-discard.types';

function getTransportHttpStatus(
  result: ApiResult<unknown>,
): number | undefined {
  const issueCode = result.issues?.find((issue) =>
    issue.code.startsWith('TRANSPORT_HTTP_'),
  )?.code;
  const match = issueCode ? /TRANSPORT_HTTP_(\d{3})/.exec(issueCode) : null;
  return match ? Number(match[1]) : undefined;
}

export interface ReconcileDeps {
  createManualUsecases?: typeof createManualUsecases;
  createUsecases: typeof createUsecases;
}

export interface ReconcileArgs {
  manualRequest?: CreateManualUsecasesRequestDto;
  projectId: string;
  request: CreateUsecasesRequestDto;
  routingTriggered: boolean;
}

export async function runApplyReconcile(
  deps: ReconcileDeps,
  args: ReconcileArgs,
): Promise<ReconcileOutcome> {
  let manualResponse: CreateUsecasesResponseDto | undefined;
  let notices: ApiIssueItem[] = [];

  if (args.manualRequest) {
    if (!deps.createManualUsecases) {
      return {
        kind: 'reconcileFailed',
        message: 'Manual usecase creation is unavailable',
      };
    }
    const manualResult = await deps.createManualUsecases(
      args.projectId,
      args.manualRequest,
    );
    if (isTransportFailure(manualResult) && !manualResult.data) {
      return {kind: 'reconcileTransportIndeterminate'};
    }
    manualResponse = manualResult.data;
    const manualIssues = manualResponse?.issues ?? manualResult.issues ?? [];
    const manualPartition = partitionIssues(manualIssues);
    if (manualPartition.blocking.length > 0) {
      return {issues: manualIssues, kind: 'blocked'};
    }
    if (!manualResponse) {
      return {
        kind: 'reconcileFailed',
        message: getIssueMessage(
          manualResult,
          'Manual usecase creation failed',
        ),
      };
    }
    notices = manualPartition.notices;
  }

  if (!args.routingTriggered) {
    if (!manualResponse?.changes.length) {
      return {kind: 'finalizeDirectly'};
    }
    return {
      kind: 'review',
      manualSystemIds: manualResponse.changes.map((change) => change.systemId),
      notices,
      response: manualResponse,
    };
  }

  const result = await deps.createUsecases(args.projectId, args.request);

  if (isTransportFailure(result) && !result.data) {
    return {kind: 'reconcileTransportIndeterminate'};
  }

  const response = result.data;
  const issues = response?.issues ?? result.issues ?? [];
  const routedPartition = partitionIssues(issues);

  if (routedPartition.blocking.length > 0) {
    return {issues, kind: 'blocked'};
  }

  // Only create-usecases warnings can stop an empty reconciliation.
  const hasRoutingWarnings = routedPartition.notices.length > 0;

  if (!response) {
    if (manualResponse?.changes.length) {
      return {
        kind: 'review',
        manualSystemIds: manualResponse.changes.map(
          (change) => change.systemId,
        ),
        notices: [...notices, ...issues],
        response: manualResponse,
      };
    }
    return {
      hasRoutingWarnings,
      kind: 'emptyReconcile',
      notices: [...notices, ...issues],
    };
  }

  const changes = [...(manualResponse?.changes ?? []), ...response.changes];

  if (changes.length === 0) {
    return {
      hasRoutingWarnings,
      kind: 'emptyReconcile',
      notices: [...notices, ...issues],
    };
  }

  return {
    kind: 'review',
    manualSystemIds:
      manualResponse?.changes.map((change) => change.systemId) ?? [],
    notices: [...notices, ...routedPartition.notices],
    response: {
      changes,
      groupId: response.groupId,
      issues: [...(manualResponse?.issues ?? []), ...response.issues],
    },
  };
}

export interface FinalizeDeps {
  commitChanges: typeof commitChanges;
  endSession: typeof endSession;
  stageUsecases: typeof stageUsecases;
}

export interface FinalizeArgs {
  processedFromPrevAttempt: string[];
  projectId: string;
  stageSystemIds: string[];
}

async function finalizeEndSession(
  deps: FinalizeDeps,
  projectId: string,
): Promise<FinalizeOutcome> {
  const result = await deps.endSession(projectId);

  if (result.data?.sessionMode === 'READONLY') {
    return {
      kind: 'committed',
      sessionMode: result.data.sessionMode,
      summary: result.data.summary,
    };
  }

  const code = getTransportHttpStatus(result);
  if (code === 400 || code === 422) {
    return {
      code: String(code) as '400' | '422',
      kind: 'endSessionDeterminate',
      message: getIssueMessage(result, 'failed'),
    };
  }

  if (!isTransportFailure(result) || code !== undefined) {
    return {kind: 'endSessionPostCommitReloadNeeded'};
  }

  const retryResult = await deps.endSession(projectId);

  if (retryResult.data?.sessionMode === 'READONLY') {
    return {
      kind: 'committed',
      sessionMode: retryResult.data.sessionMode,
      summary: retryResult.data.summary,
    };
  }

  if (
    isTransportFailure(retryResult) &&
    getTransportHttpStatus(retryResult) === undefined
  ) {
    return {kind: 'endSessionTransportIndeterminate'};
  }

  return {kind: 'endSessionPostCommitReloadNeeded'};
}

export async function runFinalize(
  deps: FinalizeDeps,
  args: FinalizeArgs,
): Promise<FinalizeOutcome> {
  const {processedFromPrevAttempt, projectId, stageSystemIds} = args;

  const notYetStagedChangeIds = stageSystemIds.filter(
    (id) => !processedFromPrevAttempt.includes(id),
  );

  if (notYetStagedChangeIds.length > 0) {
    const stageResult = await deps.stageUsecases(
      projectId,
      notYetStagedChangeIds,
    );

    if (isTransportFailure(stageResult) && !stageResult.data) {
      return {kind: 'stageTransportIndeterminate'};
    }

    const stageFailedChangeIds = stageResult.data?.failedChangeIds ?? [];
    if (
      hasBlockingIssues(stageResult) ||
      stageResult.data?.success === false ||
      stageFailedChangeIds.length > 0
    ) {
      const stageProcessedChangeIds =
        stageResult.data?.processedChangeIds ?? [];
      const alreadyProcessed = new Set([
        ...processedFromPrevAttempt,
        ...stageProcessedChangeIds,
      ]);

      return {
        failedChangeIds: stageFailedChangeIds,
        issues: undefined,
        kind: 'stageFailed',
        message: getIssueMessage(
          stageResult,
          stageResult.data?.message ?? 'Stage changes failed',
        ),
        notYetStagedChangeIds: stageSystemIds.filter(
          (id) => !alreadyProcessed.has(id),
        ),
        processedChangeIds: stageProcessedChangeIds,
      };
    }
  }

  const commitResult = await deps.commitChanges(projectId, true);

  if (isTransportFailure(commitResult) && !commitResult.data) {
    return {kind: 'commitTransportIndeterminate'};
  }

  if (hasBlockingIssues(commitResult)) {
    return {
      issues: undefined,
      kind: 'commitRejected',
      message: getIssueMessage(commitResult, 'Commit changes failed'),
    };
  }

  return finalizeEndSession(deps, projectId);
}

export interface DiscardDeps {
  discardChanges: typeof discardChanges;
  endSession: typeof endSession;
}

export interface DiscardArgs {
  projectId: string;
}

async function discardEndSession(
  deps: DiscardDeps,
  projectId: string,
  cascadedChangeIds: string[],
): Promise<DiscardOutcome> {
  const result = await deps.endSession(projectId);

  if (result.data?.sessionMode === 'READONLY') {
    return {cascadedChangeIds, kind: 'discarded'};
  }

  const code = getTransportHttpStatus(result);
  if (code === 400 || code === 422) {
    return {
      code: String(code) as '400' | '422',
      kind: 'endSessionDeterminate',
      message: getIssueMessage(result, 'failed'),
    };
  }

  if (!isTransportFailure(result) || code !== undefined) {
    return {kind: 'endSessionPostDiscardReloadNeeded'};
  }

  const retryResult = await deps.endSession(projectId);

  if (retryResult.data?.sessionMode === 'READONLY') {
    return {cascadedChangeIds, kind: 'discarded'};
  }

  if (
    isTransportFailure(retryResult) &&
    getTransportHttpStatus(retryResult) === undefined
  ) {
    return {kind: 'discardTransportIndeterminate'};
  }

  return {kind: 'endSessionPostDiscardReloadNeeded'};
}

export async function runDiscard(
  deps: DiscardDeps,
  args: DiscardArgs,
): Promise<DiscardOutcome> {
  const {projectId} = args;

  const discardResult = await deps.discardChanges(projectId);

  if (isTransportFailure(discardResult) && !discardResult.data) {
    return {kind: 'discardChangesTransportIndeterminate'};
  }

  const discardFailedChangeIds = discardResult.data?.failedChangeIds ?? [];

  if (
    hasBlockingIssues(discardResult) ||
    discardResult.data?.success === false ||
    discardFailedChangeIds.length > 0
  ) {
    return {
      failedChangeIds: discardResult.data?.failedChangeIds,
      issues: undefined,
      kind: 'discardDeterminate',
      message: getIssueMessage(
        discardResult,
        discardResult.data?.message ?? 'Discard changes failed',
      ),
    };
  }

  const cascadedChangeIds = discardResult.data?.cascadedChangeIds ?? [];

  return discardEndSession(deps, projectId, cascadedChangeIds);
}
