/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import type {ApiIssueItem} from '~entities/api-issues';
import type {
  CommitChangesResponseDto,
  CreateManualUsecasesRequestDto,
  CreateUsecasesRequestDto,
  CreateUsecasesResponseDto,
  DiscardChangesResponseDto,
  StageUsecasesResponseDto,
} from '~entities/edit-session';
import type {SessionResponseDto} from '~entities/project';
import {
  runApplyReconcile,
  runDiscard,
  runFinalize,
} from '~features/graph-designer/model/apply-discard-coordinator';
import {
  createTransportIssue,
  isTransportFailure,
  type ApiResult,
} from '~shared/api';

function makeIssue(overrides: Partial<ApiIssueItem> = {}): ApiIssueItem {
  return {
    code: 'ISSUE_CODE',
    message: 'Something happened',
    severity: 'WARNING',
    ...overrides,
  };
}

function apiSuccess<T>(data: T): ApiResult<T> {
  return {data};
}

function apiFailure<T>(message = 'failed'): ApiResult<T> {
  return {issues: [makeIssue({message, severity: 'ERROR'})]};
}

function apiTransportFailure<T>(code: string, message: string): ApiResult<T> {
  return {issues: [createTransportIssue(code, message)]};
}

const request: CreateUsecasesRequestDto = {
  activeSubgraphs: [],
  includedControlLinkSystemIds: [],
  includedDataLinkSystemIds: [],
  usecaseSystemIds: [],
};

const manualRequest: CreateManualUsecasesRequestDto = {
  activeSubgraphs: [],
  includedControlLinkSystemIds: [],
  includedDataLinkSystemIds: [],
};

describe('transport issue fixtures', () => {
  it('recognizes synthetic HTTP issues as transport failures', () => {
    expect(
      isTransportFailure(
        apiTransportFailure<SessionResponseDto>('HTTP_422', 'Unprocessable'),
      ),
    ).toBe(true);
  });
});

describe('runApplyReconcile', () => {
  it('returns finalizeDirectly with no API call when routing was not triggered', async () => {
    const createUsecases = jest.fn();

    const outcome = await runApplyReconcile(
      {createUsecases},
      {projectId: 'proj-1', request, routingTriggered: false},
    );

    expect(outcome).toEqual({kind: 'finalizeDirectly'});
    expect(createUsecases).not.toHaveBeenCalled();
  });

  it('returns reconcileTransportIndeterminate on create-usecases transport failure', async () => {
    const createUsecases = jest
      .fn()
      .mockResolvedValue(
        apiTransportFailure<CreateUsecasesResponseDto>(
          'NETWORK',
          'Network error: fetch failed',
        ),
      );

    const outcome = await runApplyReconcile(
      {createUsecases},
      {projectId: 'proj-1', request, routingTriggered: true},
    );

    expect(outcome).toEqual({kind: 'reconcileTransportIndeterminate'});
  });

  it('creates manual proposals before routed proposals and combines their review rows', async () => {
    const manualResponse: CreateUsecasesResponseDto = {
      changes: [
        {
          after: null,
          before: null,
          changeId: 'manual-change',
          changeStatus: 'STAGED',
          operation: 'CREATE',
          source: 'MANUAL',
          systemId: 'manual-usecase',
        },
      ],
      groupId: 'manual-group',
      issues: [],
    };
    const routedResponse: CreateUsecasesResponseDto = {
      changes: [
        {
          after: null,
          before: null,
          changeId: 'routed-change',
          changeStatus: 'UNSTAGED',
          operation: 'CREATE',
          source: 'AUTO_ROUTING',
          systemId: 'routed-usecase',
        },
      ],
      groupId: 'routed-group',
      issues: [],
    };
    const createManualUsecases = jest
      .fn()
      .mockResolvedValue(apiSuccess(manualResponse));
    const createUsecases = jest
      .fn()
      .mockResolvedValue(apiSuccess(routedResponse));

    const outcome = await runApplyReconcile(
      {createManualUsecases, createUsecases},
      {manualRequest, projectId: 'proj-1', request, routingTriggered: true},
    );

    expect(createManualUsecases).toHaveBeenCalledWith('proj-1', manualRequest);
    expect(createUsecases).toHaveBeenCalledWith('proj-1', request);
    expect(createManualUsecases.mock.invocationCallOrder[0]).toBeLessThan(
      createUsecases.mock.invocationCallOrder[0] ?? Infinity,
    );
    expect(outcome).toEqual({
      kind: 'review',
      manualSystemIds: ['manual-usecase'],
      notices: [],
      response: {
        changes: [...manualResponse.changes, ...routedResponse.changes],
        groupId: 'routed-group',
        issues: [],
      },
    });
  });

  it('does not reconcile routed proposals for a manual-only change', async () => {
    const manualResponse: CreateUsecasesResponseDto = {
      changes: [
        {
          after: null,
          before: null,
          changeId: 'manual-change',
          changeStatus: 'STAGED',
          operation: 'CREATE',
          source: 'MANUAL',
          systemId: 'manual-usecase',
        },
      ],
      groupId: 'manual-group',
      issues: [],
    };
    const createManualUsecases = jest
      .fn()
      .mockResolvedValue(apiSuccess(manualResponse));
    const createUsecases = jest.fn();

    const outcome = await runApplyReconcile(
      {createManualUsecases, createUsecases},
      {manualRequest, projectId: 'proj-1', request, routingTriggered: false},
    );

    expect(createManualUsecases).toHaveBeenCalledWith('proj-1', manualRequest);
    expect(createUsecases).not.toHaveBeenCalled();
    expect(outcome).toEqual({
      kind: 'review',
      manualSystemIds: ['manual-usecase'],
      notices: [],
      response: manualResponse,
    });
  });

  it('stops before routed creation when manual creation has blocking issues', async () => {
    const createManualUsecases = jest
      .fn()
      .mockResolvedValue(
        apiFailure<CreateUsecasesResponseDto>('manual failed'),
      );
    const createUsecases = jest.fn();

    const outcome = await runApplyReconcile(
      {createManualUsecases, createUsecases},
      {manualRequest, projectId: 'proj-1', request, routingTriggered: true},
    );

    expect(outcome).toMatchObject({kind: 'blocked'});
    expect(createUsecases).not.toHaveBeenCalled();
  });

  it('returns blocked on a determinate create-usecases failure with issues', async () => {
    const createUsecases = jest
      .fn()
      .mockResolvedValue(
        apiFailure<CreateUsecasesResponseDto>(
          'Failed to reconcile staged changes',
        ),
      );

    const outcome = await runApplyReconcile(
      {createUsecases},
      {projectId: 'proj-1', request, routingTriggered: true},
    );

    expect(outcome).toEqual({
      issues: [
        makeIssue({
          message: 'Failed to reconcile staged changes',
          severity: 'ERROR',
        }),
      ],
      kind: 'blocked',
    });
  });

  it('returns blocked with the full issue list when a blocking issue is present', async () => {
    const fatalIssue = makeIssue({message: 'Fatal problem', severity: 'FATAL'});
    const noticeIssue = makeIssue({message: 'Notice', severity: 'WARNING'});
    const response: CreateUsecasesResponseDto = {
      changes: [],
      groupId: 'group-1',
      issues: [fatalIssue, noticeIssue],
    };
    const createUsecases = jest.fn().mockResolvedValue(apiSuccess(response));

    const outcome = await runApplyReconcile(
      {createUsecases},
      {projectId: 'proj-1', request, routingTriggered: true},
    );

    expect(outcome).toEqual({
      issues: [fatalIssue, noticeIssue],
      kind: 'blocked',
    });
  });

  it('returns emptyReconcile when changes is empty', async () => {
    const noticeIssue = makeIssue({message: 'Notice', severity: 'WARNING'});
    const response: CreateUsecasesResponseDto = {
      changes: [],
      groupId: 'group-1',
      issues: [noticeIssue],
    };
    const createUsecases = jest.fn().mockResolvedValue(apiSuccess(response));

    const outcome = await runApplyReconcile(
      {createUsecases},
      {projectId: 'proj-1', request, routingTriggered: true},
    );

    expect(outcome).toEqual({
      hasRoutingWarnings: true,
      kind: 'emptyReconcile',
      notices: [noticeIssue],
    });
  });

  it('preserves manual notices when routing returns no warnings', async () => {
    const notice = makeIssue({message: 'Manual notice'});
    const response: CreateUsecasesResponseDto = {
      changes: [],
      groupId: 'routed-group',
      issues: [],
    };
    const createUsecases = jest.fn().mockResolvedValue(apiSuccess(response));
    // Manual warnings stay visible even when routing allows Apply to continue.
    const createManualUsecases = jest
      .fn()
      .mockResolvedValue(
        apiSuccess({...response, groupId: 'manual-group', issues: [notice]}),
      );

    const outcome = await runApplyReconcile(
      {createManualUsecases, createUsecases},
      {manualRequest, projectId: 'proj-1', request, routingTriggered: true},
    );

    expect(outcome).toEqual({
      hasRoutingWarnings: false,
      kind: 'emptyReconcile',
      notices: [notice],
    });
  });

  it('returns review with the raw response and only notice issues', async () => {
    const noticeIssue = makeIssue({message: 'Notice', severity: 'WARNING'});
    const response: CreateUsecasesResponseDto = {
      changes: [
        {
          after: {
            alias: null,
            aliasId: null,
            categories: [],
            controlLinks: [],
            dataLinks: [],
            gkv: [],
            isEc: false,
            subgraphSystemIds: [],
          },
          before: null,
          changeId: 'c1',
          changeStatus: 'STAGED',
          operation: 'CREATE',
          source: 'MANUAL',
          systemId: 'uc1',
        },
      ],
      groupId: 'group-1',
      issues: [noticeIssue],
    };
    const createUsecases = jest.fn().mockResolvedValue(apiSuccess(response));

    const outcome = await runApplyReconcile(
      {createUsecases},
      {projectId: 'proj-1', request, routingTriggered: true},
    );

    expect(outcome).toEqual({
      kind: 'review',
      manualSystemIds: [],
      notices: [noticeIssue],
      response,
    });
  });
});

describe('runFinalize', () => {
  function makeSessionResponse(
    overrides: Partial<SessionResponseDto> = {},
  ): SessionResponseDto {
    return {
      projectId: 'proj-1',
      sessionMode: 'READONLY',
      summary: 'done',
      ...overrides,
    };
  }

  it('commits and ends session when stageSystemIds is empty', async () => {
    const stageUsecases = jest.fn();
    const commitChanges = jest
      .fn()
      .mockResolvedValue(apiSuccess<CommitChangesResponseDto>({}));
    const endSession = jest
      .fn()
      .mockResolvedValue(apiSuccess(makeSessionResponse()));

    const outcome = await runFinalize(
      {commitChanges, endSession, stageUsecases},
      {processedFromPrevAttempt: [], projectId: 'proj-1', stageSystemIds: []},
    );

    expect(outcome).toEqual({
      kind: 'committed',
      sessionMode: 'READONLY',
      summary: 'done',
    });
    expect(stageUsecases).not.toHaveBeenCalled();
  });

  it('returns commitRejected when commit reports a blocking issue', async () => {
    const stageUsecases = jest.fn();
    const commitChanges = jest
      .fn()
      .mockResolvedValue(
        apiFailure<CommitChangesResponseDto>('validation failed'),
      );
    const endSession = jest.fn();

    const outcome = await runFinalize(
      {commitChanges, endSession, stageUsecases},
      {processedFromPrevAttempt: [], projectId: 'proj-1', stageSystemIds: []},
    );

    expect(outcome).toEqual({
      issues: undefined,
      kind: 'commitRejected',
      message: 'validation failed',
    });
  });

  it('returns stageFailed and never calls commit when stage returns failed ids', async () => {
    const stageUsecases = jest.fn().mockResolvedValue(
      apiSuccess<StageUsecasesResponseDto>({
        failedChangeIds: ['a'],
        message: 'stage failed',
        processedChangeIds: [],
        success: true,
      }),
    );
    const commitChanges = jest.fn();
    const endSession = jest.fn();

    const outcome = await runFinalize(
      {commitChanges, endSession, stageUsecases},
      {
        processedFromPrevAttempt: [],
        projectId: 'proj-1',
        stageSystemIds: ['a'],
      },
    );

    expect(outcome).toEqual({
      failedChangeIds: ['a'],
      issues: undefined,
      kind: 'stageFailed',
      message: 'stage failed',
      notYetStagedChangeIds: ['a'],
      processedChangeIds: [],
    });
    expect(commitChanges).not.toHaveBeenCalled();
  });

  it('returns stageTransportIndeterminate and publishes no rows on stage transport failure', async () => {
    const stageUsecases = jest
      .fn()
      .mockResolvedValue(
        apiTransportFailure<StageUsecasesResponseDto>(
          'NETWORK',
          'Network error: fetch failed',
        ),
      );
    const commitChanges = jest.fn();
    const endSession = jest.fn();

    const outcome = await runFinalize(
      {commitChanges, endSession, stageUsecases},
      {
        processedFromPrevAttempt: [],
        projectId: 'proj-1',
        stageSystemIds: ['a'],
      },
    );

    expect(outcome).toEqual({kind: 'stageTransportIndeterminate'});
    expect(commitChanges).not.toHaveBeenCalled();
  });

  it('stages only the not-yet-staged subset and recomputes on repeated failure', async () => {
    const stageUsecases = jest.fn().mockResolvedValue(
      apiSuccess<StageUsecasesResponseDto>({
        failedChangeIds: ['b'],
        message: 'stage failed',
        processedChangeIds: [],
        success: true,
      }),
    );
    const commitChanges = jest.fn();
    const endSession = jest.fn();

    const outcome = await runFinalize(
      {commitChanges, endSession, stageUsecases},
      {
        processedFromPrevAttempt: ['a'],
        projectId: 'proj-1',
        stageSystemIds: ['a', 'b'],
      },
    );

    expect(stageUsecases).toHaveBeenCalledWith('proj-1', ['b']);
    expect(outcome).toMatchObject({
      kind: 'stageFailed',
      notYetStagedChangeIds: ['b'],
    });
  });

  it('returns commitTransportIndeterminate and publishes no rows, never calls endSession', async () => {
    const stageUsecases = jest.fn().mockResolvedValue(
      apiSuccess<StageUsecasesResponseDto>({
        failedChangeIds: [],
        message: 'staged',
        processedChangeIds: ['a'],
        success: true,
      }),
    );
    const commitChanges = jest
      .fn()
      .mockResolvedValue(
        apiTransportFailure<CommitChangesResponseDto>(
          'TIMEOUT',
          'Request timed out',
        ),
      );
    const endSession = jest.fn();

    const outcome = await runFinalize(
      {commitChanges, endSession, stageUsecases},
      {
        processedFromPrevAttempt: [],
        projectId: 'proj-1',
        stageSystemIds: ['a'],
      },
    );

    expect(outcome).toEqual({kind: 'commitTransportIndeterminate'});
    expect(endSession).not.toHaveBeenCalled();
  });

  function fullHappyPathDeps(
    endSessionImpl: () => Promise<ApiResult<SessionResponseDto>>,
  ) {
    const stageUsecases = jest.fn().mockResolvedValue(
      apiSuccess<StageUsecasesResponseDto>({
        failedChangeIds: [],
        message: 'staged',
        processedChangeIds: ['a'],
        success: true,
      }),
    );
    const commitChanges = jest
      .fn()
      .mockResolvedValue(apiSuccess<CommitChangesResponseDto>({}));
    const endSession = jest.fn(endSessionImpl);
    return {commitChanges, endSession, stageUsecases};
  }

  it('returns endSessionDeterminate with code 422', async () => {
    const deps = fullHappyPathDeps(() =>
      Promise.resolve(
        apiTransportFailure<SessionResponseDto>('HTTP_422', 'failed'),
      ),
    );

    const outcome = await runFinalize(deps, {
      processedFromPrevAttempt: [],
      projectId: 'proj-1',
      stageSystemIds: ['a'],
    });

    expect(outcome).toEqual({
      code: '422',
      kind: 'endSessionDeterminate',
      message: 'failed',
    });
  });

  it('returns endSessionDeterminate with code 400', async () => {
    const deps = fullHappyPathDeps(() =>
      Promise.resolve(
        apiTransportFailure<SessionResponseDto>('HTTP_400', 'failed'),
      ),
    );

    const outcome = await runFinalize(deps, {
      processedFromPrevAttempt: [],
      projectId: 'proj-1',
      stageSystemIds: ['a'],
    });

    expect(outcome).toEqual({
      code: '400',
      kind: 'endSessionDeterminate',
      message: 'failed',
    });
  });

  it('returns reload-needed without retrying when end-session returns a determinate but uncategorized failure', async () => {
    const endSession = jest
      .fn()
      .mockResolvedValueOnce(
        apiTransportFailure<SessionResponseDto>('HTTP_500', 'failed'),
      );
    const deps = fullHappyPathDeps(endSession);

    const outcome = await runFinalize(deps, {
      processedFromPrevAttempt: [],
      projectId: 'proj-1',
      stageSystemIds: ['a'],
    });

    expect(outcome).toEqual({kind: 'endSessionPostCommitReloadNeeded'});
    expect(endSession).toHaveBeenCalledTimes(1);
  });

  it('retries end-session on transport failure and returns committed on retry success', async () => {
    const endSession = jest
      .fn()
      .mockResolvedValueOnce(
        apiTransportFailure<SessionResponseDto>(
          'NETWORK',
          'Network error: ...',
        ),
      )
      .mockResolvedValueOnce(apiSuccess(makeSessionResponse()));
    const stageUsecases = jest.fn().mockResolvedValue(
      apiSuccess<StageUsecasesResponseDto>({
        failedChangeIds: [],
        message: 'staged',
        processedChangeIds: ['a'],
        success: true,
      }),
    );
    const commitChanges = jest
      .fn()
      .mockResolvedValue(apiSuccess<CommitChangesResponseDto>({}));

    const outcome = await runFinalize(
      {commitChanges, endSession, stageUsecases},
      {
        processedFromPrevAttempt: [],
        projectId: 'proj-1',
        stageSystemIds: ['a'],
      },
    );

    expect(outcome).toEqual({
      kind: 'committed',
      sessionMode: 'READONLY',
      summary: 'done',
    });
    expect(endSession).toHaveBeenCalledTimes(2);
  });

  it('retries end-session on transport failure and returns reload-needed on determinate retry', async () => {
    const deps = fullHappyPathDeps(
      jest
        .fn()
        .mockResolvedValueOnce(
          apiTransportFailure<SessionResponseDto>(
            'NETWORK',
            'Network error: ...',
          ),
        )
        .mockResolvedValueOnce(
          apiTransportFailure<SessionResponseDto>('HTTP_400', 'failed'),
        ),
    );

    const outcome = await runFinalize(deps, {
      processedFromPrevAttempt: [],
      projectId: 'proj-1',
      stageSystemIds: ['a'],
    });

    expect(outcome).toEqual({kind: 'endSessionPostCommitReloadNeeded'});
  });

  it('retries end-session on transport failure and returns transport-indeterminate if retry also fails', async () => {
    const deps = fullHappyPathDeps(
      jest
        .fn()
        .mockResolvedValueOnce(
          apiTransportFailure<SessionResponseDto>(
            'NETWORK',
            'Network error: ...',
          ),
        )
        .mockResolvedValueOnce(
          apiTransportFailure<SessionResponseDto>(
            'TIMEOUT',
            'Request timed out',
          ),
        ),
    );

    const outcome = await runFinalize(deps, {
      processedFromPrevAttempt: [],
      projectId: 'proj-1',
      stageSystemIds: ['a'],
    });

    expect(outcome).toEqual({kind: 'endSessionTransportIndeterminate'});
  });

  it('recognizes the timeout wire shape as a transport failure and retries', async () => {
    const endSession = jest
      .fn()
      .mockResolvedValueOnce(
        apiTransportFailure<SessionResponseDto>('TIMEOUT', 'Request timed out'),
      )
      .mockResolvedValueOnce(apiSuccess(makeSessionResponse()));
    const stageUsecases = jest.fn().mockResolvedValue(
      apiSuccess<StageUsecasesResponseDto>({
        failedChangeIds: [],
        message: 'staged',
        processedChangeIds: ['a'],
        success: true,
      }),
    );
    const commitChanges = jest
      .fn()
      .mockResolvedValue(apiSuccess<CommitChangesResponseDto>({}));

    const outcome = await runFinalize(
      {commitChanges, endSession, stageUsecases},
      {
        processedFromPrevAttempt: [],
        projectId: 'proj-1',
        stageSystemIds: ['a'],
      },
    );

    expect(outcome).toEqual({
      kind: 'committed',
      sessionMode: 'READONLY',
      summary: 'done',
    });
    expect(endSession).toHaveBeenCalledTimes(2);
  });
});

describe('runDiscard', () => {
  function makeSessionResponse(
    overrides: Partial<SessionResponseDto> = {},
  ): SessionResponseDto {
    return {
      projectId: 'proj-1',
      sessionMode: 'READONLY',
      summary: 'done',
      ...overrides,
    };
  }

  it('returns discarded with cascadedChangeIds when discard and end-session succeed', async () => {
    const discardChanges = jest.fn().mockResolvedValue(
      apiSuccess<DiscardChangesResponseDto>({
        cascadedChangeIds: ['x'],
        failedChangeIds: [],
        message: 'discarded',
        processedChangeIds: ['a'],
        success: true,
      }),
    );
    const endSession = jest
      .fn()
      .mockResolvedValue(apiSuccess(makeSessionResponse()));

    const outcome = await runDiscard(
      {discardChanges, endSession},
      {projectId: 'proj-1'},
    );

    expect(outcome).toEqual({cascadedChangeIds: ['x'], kind: 'discarded'});
  });

  it('returns discardDeterminate on business failure', async () => {
    const discardChanges = jest.fn().mockResolvedValue(
      apiSuccess<DiscardChangesResponseDto>({
        cascadedChangeIds: [],
        failedChangeIds: [],
        message: 'failed',
        processedChangeIds: [],
        success: false,
      }),
    );
    const endSession = jest.fn();

    const outcome = await runDiscard(
      {discardChanges, endSession},
      {projectId: 'proj-1'},
    );

    expect(outcome).toEqual({
      failedChangeIds: [],
      issues: undefined,
      kind: 'discardDeterminate',
      message: 'failed',
    });
    expect(endSession).not.toHaveBeenCalled();
  });

  it('returns discardChangesTransportIndeterminate on discard transport failure and never calls endSession', async () => {
    const discardChanges = jest
      .fn()
      .mockResolvedValue(
        apiTransportFailure<DiscardChangesResponseDto>(
          'NETWORK',
          'Network error: fetch failed',
        ),
      );
    const endSession = jest.fn();

    const outcome = await runDiscard(
      {discardChanges, endSession},
      {projectId: 'proj-1'},
    );

    expect(outcome).toEqual({kind: 'discardChangesTransportIndeterminate'});
    expect(endSession).not.toHaveBeenCalled();
  });

  it('returns discardDeterminate with failedChangeIds when success is true but ids failed', async () => {
    const discardChanges = jest.fn().mockResolvedValue(
      apiSuccess<DiscardChangesResponseDto>({
        cascadedChangeIds: [],
        failedChangeIds: ['a'],
        message: 'partially failed',
        processedChangeIds: [],
        success: true,
      }),
    );
    const endSession = jest.fn();

    const outcome = await runDiscard(
      {discardChanges, endSession},
      {projectId: 'proj-1'},
    );

    expect(outcome).toEqual({
      failedChangeIds: ['a'],
      issues: undefined,
      kind: 'discardDeterminate',
      message: 'partially failed',
    });
    expect(endSession).not.toHaveBeenCalled();
  });

  it('returns endSessionDeterminate when discard succeeds but end-session returns 422', async () => {
    const discardChanges = jest.fn().mockResolvedValue(
      apiSuccess<DiscardChangesResponseDto>({
        cascadedChangeIds: [],
        failedChangeIds: [],
        message: 'discarded',
        processedChangeIds: ['a'],
        success: true,
      }),
    );
    const endSession = jest
      .fn()
      .mockResolvedValue(
        apiTransportFailure<SessionResponseDto>('HTTP_422', 'failed'),
      );

    const outcome = await runDiscard(
      {discardChanges, endSession},
      {projectId: 'proj-1'},
    );

    expect(outcome).toEqual({
      code: '422',
      kind: 'endSessionDeterminate',
      message: 'failed',
    });
  });

  it('retries end-session on transport failure and returns discarded preserving cascadedChangeIds', async () => {
    const discardChanges = jest.fn().mockResolvedValue(
      apiSuccess<DiscardChangesResponseDto>({
        cascadedChangeIds: ['x', 'y'],
        failedChangeIds: [],
        message: 'discarded',
        processedChangeIds: ['a'],
        success: true,
      }),
    );
    const endSession = jest
      .fn()
      .mockResolvedValueOnce(
        apiTransportFailure<SessionResponseDto>(
          'NETWORK',
          'Network error: ...',
        ),
      )
      .mockResolvedValueOnce(apiSuccess(makeSessionResponse()));

    const outcome = await runDiscard(
      {discardChanges, endSession},
      {projectId: 'proj-1'},
    );

    expect(outcome).toEqual({
      cascadedChangeIds: ['x', 'y'],
      kind: 'discarded',
    });
    expect(endSession).toHaveBeenCalledTimes(2);
  });

  it('retries end-session on transport failure and returns reload-needed on determinate retry', async () => {
    const discardChanges = jest.fn().mockResolvedValue(
      apiSuccess<DiscardChangesResponseDto>({
        cascadedChangeIds: [],
        failedChangeIds: [],
        message: 'discarded',
        processedChangeIds: ['a'],
        success: true,
      }),
    );
    const endSession = jest
      .fn()
      .mockResolvedValueOnce(
        apiTransportFailure<SessionResponseDto>(
          'NETWORK',
          'Network error: ...',
        ),
      )
      .mockResolvedValueOnce(
        apiTransportFailure<SessionResponseDto>('HTTP_400', 'failed'),
      );

    const outcome = await runDiscard(
      {discardChanges, endSession},
      {projectId: 'proj-1'},
    );

    expect(outcome).toEqual({kind: 'endSessionPostDiscardReloadNeeded'});
  });

  it('retries end-session on transport failure and returns discard-transport-indeterminate if retry also fails', async () => {
    const discardChanges = jest.fn().mockResolvedValue(
      apiSuccess<DiscardChangesResponseDto>({
        cascadedChangeIds: [],
        failedChangeIds: [],
        message: 'discarded',
        processedChangeIds: ['a'],
        success: true,
      }),
    );
    const endSession = jest
      .fn()
      .mockResolvedValueOnce(
        apiTransportFailure<SessionResponseDto>(
          'NETWORK',
          'Network error: ...',
        ),
      )
      .mockResolvedValueOnce(
        apiTransportFailure<SessionResponseDto>('TIMEOUT', 'Request timed out'),
      );

    const outcome = await runDiscard(
      {discardChanges, endSession},
      {projectId: 'proj-1'},
    );

    expect(outcome).toEqual({kind: 'discardTransportIndeterminate'});
  });
});
