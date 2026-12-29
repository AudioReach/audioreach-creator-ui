/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

jest.mock('~shared/lib/logger');
jest.mock('~shared/config/hooks', () => ({
  useUserPreferences: jest.fn(() => ({
    getPreference: jest.fn(),
    preferences: {
      display: {portVisibilityMode: 'active'},
      usecases: {
        namePreference: 'alias',
        selectedUsecases: [],
        workflowLevel: 'usecase-level',
        workflowType: 'usecase-workflow',
      },
      visualization: {
        expandSubgraphs: false,
        highlightPPModules: false,
        showContainerIds: false,
        showControlLinks: true,
        showInterUsecaseLinks: true,
        showMdfModules: false,
        showModuleInstanceIds: false,
        showSubgraphIds: false,
        simplifySubsystems: false,
        viewMode: 'compact',
      },
    },
    updatePreference: jest.fn(),
  })),
}));
jest.mock('~shared/store/global-store', () => ({
  useGlobalStore: {
    getState: jest.fn(() => ({
      selectedUsecaseIds: ['uc-existing'],
    })),
  },
}));
jest.mock('~shared/store/project-store-registry', () => ({
  projectStoreRegistry: {
    get: jest.fn(() => ({
      getState: () => ({
        releaseExclusiveMode: jest.fn(),
        setActiveExclusiveMode: jest.fn(() => true),
      }),
    })),
  },
}));
jest.mock('~entities/usecases/api/usecases-api');
jest.mock('~entities/edit-session/api/edit-session-api');
jest.mock('~shared/controls/global-toaster');
jest.mock('~shared/store', () => ({
  ...jest.requireActual('~shared/store'),
  tabFocusRegistry: {
    focusTab: jest.fn(),
  },
}));
jest.mock('~features/graph-designer/model/apply-discard-coordinator');

import {act, renderHook} from '@testing-library/react';
import type {StoreApi} from 'zustand';

import type {ApiIssueItem} from '~entities/api-issues';
import type {CreateUsecasesResponseDto} from '~entities/edit-session';
import {
  discardUsecases,
  startSession,
} from '~entities/edit-session/api/edit-session-api';
import {
  getSubgraphsByIds,
  getUsecaseComponents,
} from '~entities/usecases/api/usecases-api';
import {
  type ApplyUsecaseChangesArgs,
  useApplyDiscard,
} from '~features/graph-designer/hooks/use-apply-discard';
import * as coordinator from '~features/graph-designer/model/apply-discard-coordinator';
import type {
  DiscardOutcome,
  FinalizeOutcome,
  ReconcileOutcome,
} from '~features/graph-designer/model/apply-discard.types';
import {
  createGraphDesignerStore,
  type GraphDesignerStore,
} from '~features/graph-designer/model/graph-designer-store';
import {GraphDesignerStoreContext} from '~features/graph-designer/model/graph-designer-store-context';
import {showToast} from '~shared/controls/global-toaster';
import {tabFocusRegistry} from '~shared/store';

const mockRunApplyReconcile = jest.mocked(coordinator.runApplyReconcile);
const mockRunFinalize = jest.mocked(coordinator.runFinalize);
const mockRunDiscard = jest.mocked(coordinator.runDiscard);
const mockShowToast = jest.mocked(showToast);
const mockFocusTab = jest.mocked(tabFocusRegistry.focusTab);
const mockGetUsecaseComponents = jest.mocked(getUsecaseComponents);
const mockGetSubgraphsByIds = jest.mocked(getSubgraphsByIds);
const mockStartSession = jest.mocked(startSession);
const mockDiscardUsecases = jest.mocked(discardUsecases);

const PROJECT_ID = 'proj-1';

function makeIssue(overrides: Partial<ApiIssueItem> = {}): ApiIssueItem {
  return {
    code: 'ISSUE_CODE',
    message: 'Something happened',
    severity: 'WARNING',
    ...overrides,
  };
}

function makeReviewResponse(
  overrides: Partial<CreateUsecasesResponseDto> = {},
): CreateUsecasesResponseDto {
  return {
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
        changeId: 'change-1',
        changeStatus: 'UNSTAGED',
        operation: 'CREATE',
        source: 'AUTO_ROUTING',
        systemId: 'uc-new-1',
      },
    ],
    groupId: 'group-1',
    issues: [],
    ...overrides,
  };
}

function makeStore(): StoreApi<GraphDesignerStore> {
  const store = createGraphDesignerStore('tab-1', PROJECT_ID);
  store.setState({mode: 'edit'});
  return store;
}

function renderApplyDiscard(
  store: StoreApi<GraphDesignerStore>,
  routingTriggered = true,
  selectedUsecaseSystemIds: string[] = [],
  onApplyUsecaseChanges?: (args: ApplyUsecaseChangesArgs) => Promise<string[]>,
) {
  return renderHook(
    () =>
      useApplyDiscard({
        onApplyUsecaseChanges,
        projectId: PROJECT_ID,
        routingTriggered,
        selectedUsecaseSystemIds,
      }),
    {
      wrapper: ({children}) => (
        <GraphDesignerStoreContext.Provider value={store}>
          {children}
        </GraphDesignerStoreContext.Provider>
      ),
    },
  );
}

function mockSuccessfulReload(): void {
  mockGetUsecaseComponents.mockResolvedValue({
    data: {
      controlLinks: [],
      dataLinks: [],
      spfModules: [],
      subsystems: [],
    },
    message: 'ok',
    success: true,
  });
}

function graphDataWithUsecase() {
  return {
    connections: [],
    containers: {},
    moduleInstances: {},
    selectedUsecases: ['uc-system-1'],
    subgraphs: {},
    subsystems: {},
  };
}

function mockFailedReload(): void {
  mockGetUsecaseComponents.mockResolvedValue({
    message: 'reload failed',
    success: false,
  });
}

describe('useApplyDiscard', () => {
  beforeEach(() => {
    mockSuccessfulReload();
    mockGetSubgraphsByIds.mockResolvedValue({
      data: [],
      message: undefined as never,
      success: true,
    });
    mockStartSession.mockResolvedValue({
      data: {projectId: PROJECT_ID, sessionMode: 'TUNING', summary: 'ok'},
      message: 'ok',
      success: true,
    });
    mockDiscardUsecases.mockResolvedValue({success: true});
  });

  describe('apply — reconcile outcomes', () => {
    it('sends selected usecase system IDs instead of display labels', async () => {
      const store = makeStore();
      store.setState({selectedUsecases: ['Music • Playback']});
      store.getState().markDirty();
      mockRunApplyReconcile.mockResolvedValue({kind: 'finalizeDirectly'});
      mockRunFinalize.mockResolvedValue({
        kind: 'committed',
        sessionMode: 'READONLY',
        summary: 'done',
      });
      const {result} = renderApplyDiscard(store, true, ['uc-123']);

      await act(async () => {
        await result.current.apply();
      });

      expect(mockRunApplyReconcile).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          request: expect.objectContaining({
            usecaseSystemIds: ['uc-123'],
          }),
        }),
      );
    });

    // Checks that property-only edits don't trigger use-case routing.
    it('does not trigger routing for a property-only edit', async () => {
      const store = makeStore();
      store.getState().markDirty({routing: false});
      mockRunApplyReconcile.mockResolvedValue({kind: 'finalizeDirectly'});
      mockRunFinalize.mockResolvedValue({
        kind: 'committed',
        sessionMode: 'READONLY',
        summary: 'done',
      });
      const {result} = renderApplyDiscard(store, true);

      await act(async () => {
        await result.current.apply();
      });

      expect(mockRunApplyReconcile).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({routingTriggered: false}),
      );
    });

    it('triggers routing once a routing edit joins a property edit', async () => {
      const store = makeStore();
      store.getState().markDirty({routing: false});
      store.getState().markDirty();
      mockRunApplyReconcile.mockResolvedValue({kind: 'finalizeDirectly'});
      mockRunFinalize.mockResolvedValue({
        kind: 'committed',
        sessionMode: 'READONLY',
        summary: 'done',
      });
      const {result} = renderApplyDiscard(store, true);

      await act(async () => {
        await result.current.apply();
      });

      expect(mockRunApplyReconcile).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({routingTriggered: true}),
      );
    });

    it('finalizeDirectly proceeds to finalize with empty stageSystemIds and keep nav', async () => {
      const store = makeStore();
      store.getState().markDirty();
      mockRunApplyReconcile.mockResolvedValue({kind: 'finalizeDirectly'});
      mockRunFinalize.mockResolvedValue({
        kind: 'committed',
        sessionMode: 'READONLY',
        summary: 'done',
      });
      const {result} = renderApplyDiscard(store);

      await act(async () => {
        await result.current.apply();
      });

      expect(mockRunFinalize).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({stageSystemIds: []}),
      );
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('applied'),
        'success',
      );
    });

    it('blocked shows a danger toast, publishes issue rows, and focuses the tab', async () => {
      const store = makeStore();
      store.getState().markDirty();
      const fatalIssue = makeIssue({message: 'Fatal', severity: 'FATAL'});
      mockRunApplyReconcile.mockResolvedValue({
        issues: [fatalIssue],
        kind: 'blocked',
      });
      const {result} = renderApplyDiscard(store);

      await act(async () => {
        await result.current.apply();
      });

      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('blocked'),
        'danger',
      );
      expect(store.getState().validationResults).toHaveLength(1);
      expect(store.getState().validationResults[0].errorCode).toBe(
        'ISSUE_CODE',
      );
      expect(mockFocusTab).toHaveBeenCalledWith('validation-results');
      expect(store.getState().mode).toBe('edit');
      expect(store.getState().isDirty).toBe(true);
      expect(mockRunFinalize).not.toHaveBeenCalled();
    });

    it('emptyReconcile publishes warnings and stays in Edit mode without finalizing', async () => {
      const store = makeStore();
      store.getState().markDirty();
      const notice = makeIssue({message: 'Notice'});
      mockRunApplyReconcile.mockResolvedValue({
        hasRoutingWarnings: true,
        kind: 'emptyReconcile',
        notices: [notice],
      });
      const {result} = renderApplyDiscard(store);

      await act(async () => {
        await result.current.apply();
      });

      // Finalization would commit staged edits even with no usecases to stage.
      expect(mockRunFinalize).not.toHaveBeenCalled();
      expect(store.getState().validationResults).toEqual([
        expect.objectContaining({errorCode: notice.code, severity: 'warning'}),
      ]);
      expect(mockFocusTab).toHaveBeenCalledWith('validation-results');
      expect(store.getState().mode).toBe('edit');
      expect(store.getState().isDirty).toBe(true);
      expect(result.current.pendingReview).toBeNull();
    });

    it('reconcileTransportIndeterminate shows a reload warning and asserts nothing', async () => {
      const store = makeStore();
      store.getState().markDirty();
      mockRunApplyReconcile.mockResolvedValue({
        kind: 'reconcileTransportIndeterminate',
      });
      const {result} = renderApplyDiscard(store);

      await act(async () => {
        await result.current.apply();
      });

      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('Reload'),
        'warning',
      );
      expect(store.getState().validationResults).toHaveLength(0);
      expect(store.getState().mode).toBe('edit');
      expect(store.getState().isDirty).toBe(true);
    });

    it('reconcileFailed shows a danger toast and publishes one inline row', async () => {
      const store = makeStore();
      store.getState().markDirty();
      mockRunApplyReconcile.mockResolvedValue({
        kind: 'reconcileFailed',
        message: 'Failed to reconcile staged changes',
      });
      const {result} = renderApplyDiscard(store);

      await act(async () => {
        await result.current.apply();
      });

      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('failed'),
        'danger',
      );
      expect(store.getState().validationResults).toEqual([
        expect.objectContaining({
          errorCode: 'create-usecases-failed',
          message: 'Failed to reconcile staged changes',
          severity: 'error',
        }),
      ]);
      expect(mockFocusTab).toHaveBeenCalledWith('validation-results');
      expect(store.getState().mode).toBe('edit');
      expect(store.getState().isDirty).toBe(true);
    });

    it('review publishes notices, focuses the tab, and opens the dialog without touching mode', async () => {
      const store = makeStore();
      store.getState().markDirty();
      const notice = makeIssue({message: 'Notice'});
      const response = makeReviewResponse();
      mockRunApplyReconcile.mockResolvedValue({
        kind: 'review',
        notices: [notice],
        response,
      });
      const {result} = renderApplyDiscard(store);

      await act(async () => {
        await result.current.apply();
      });

      expect(store.getState().validationResults).toHaveLength(1);
      expect(mockFocusTab).toHaveBeenCalledWith('validation-results');
      expect(result.current.pendingReview).toEqual({response});
      expect(store.getState().mode).toBe('edit');
      expect(store.getState().isDirty).toBe(true);
      expect(mockRunFinalize).not.toHaveBeenCalled();
    });
  });

  describe('submitReview — finalize outcomes', () => {
    async function openReview(
      store: StoreApi<GraphDesignerStore>,
      response: CreateUsecasesResponseDto = makeReviewResponse(),
      selectedUsecaseSystemIds: string[] = [],
      onApplyUsecaseChanges?: (
        args: ApplyUsecaseChangesArgs,
      ) => Promise<string[]>,
    ) {
      store.getState().markDirty();
      mockRunApplyReconcile.mockResolvedValue({
        kind: 'review',
        notices: [],
        response,
      });
      const rendered = renderApplyDiscard(
        store,
        true,
        selectedUsecaseSystemIds,
        onApplyUsecaseChanges,
      );
      await act(async () => {
        await rendered.result.current.apply();
      });
      return rendered;
    }

    it('stageFailed shows a danger toast, publishes mapped rows, and records processed ids', async () => {
      const store = makeStore();
      const {result} = await openReview(store);
      const outcome: FinalizeOutcome = {
        failedChangeIds: ['b'],
        kind: 'stageFailed',
        message: 'stage failed',
        notYetStagedChangeIds: ['b'],
        processedChangeIds: ['a'],
      };
      mockRunFinalize.mockResolvedValue(outcome);

      await act(async () => {
        await result.current.submitReview(['change-1'], 'keep');
      });

      expect(mockRunFinalize).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({stageSystemIds: ['uc-new-1']}),
      );
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('Stage failed'),
        'danger',
      );
      expect(store.getState().validationResults.length).toBeGreaterThan(0);
      expect(mockFocusTab).toHaveBeenCalledWith('validation-results');
      expect(store.getState().stagedProcessedChangeIds).toEqual(['a']);
      expect(store.getState().mode).toBe('edit');
      expect(store.getState().isDirty).toBe(true);
    });

    it('passes an accepted unstaged automatic update to staging', async () => {
      const store = makeStore();
      const response = makeReviewResponse({
        changes: [
          // Automatic and manual updates can appear in one Summary response.
          {
            after: null,
            before: null,
            changeId: 'change-update',
            changeStatus: 'UNSTAGED',
            operation: 'UPDATE',
            source: 'AUTO_ROUTING',
            systemId: 'uc-updated-1',
          },
          {
            after: null,
            before: null,
            changeId: 'change-manual-update',
            changeStatus: 'STAGED',
            operation: 'UPDATE',
            source: 'MANUAL',
            systemId: 'uc-manual-1',
          },
        ],
      });
      const {result} = await openReview(store, response);
      mockRunFinalize.mockResolvedValue({
        kind: 'committed',
        sessionMode: 'READONLY',
        summary: 'done',
      });

      await act(async () => {
        await result.current.submitReview(
          ['change-update', 'change-manual-update'],
          'keep',
        );
      });

      expect(mockRunFinalize).toHaveBeenCalledWith(
        expect.anything(),
        // The manual update is already staged, so only the automatic one is sent.
        expect.objectContaining({stageSystemIds: ['uc-updated-1']}),
      );
    });

    it('stageTransportIndeterminate shows a reload warning, publishes no rows', async () => {
      const store = makeStore();
      const {result} = await openReview(store);
      mockRunFinalize.mockResolvedValue({kind: 'stageTransportIndeterminate'});

      await act(async () => {
        await result.current.submitReview(['a'], 'keep');
      });

      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('Reload'),
        'warning',
      );
      expect(store.getState().validationResults).toHaveLength(0);
      expect(store.getState().mode).toBe('edit');
    });

    it('commitRejected shows a danger toast and publishes mapped rows', async () => {
      const store = makeStore();
      const {result} = await openReview(store);
      const outcome: FinalizeOutcome = {
        kind: 'commitRejected',
        message: 'rejected',
      };
      mockRunFinalize.mockResolvedValue(outcome);

      await act(async () => {
        await result.current.submitReview([], 'keep');
      });

      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('rejected'),
        'danger',
      );
      expect(store.getState().validationResults.length).toBeGreaterThan(0);
      expect(mockFocusTab).toHaveBeenCalledWith('validation-results');
      expect(store.getState().mode).toBe('edit');
    });

    it('commitPartial shows a warning toast and publishes mapped rows', async () => {
      const store = makeStore();
      const {result} = await openReview(store);
      const outcome: FinalizeOutcome = {
        failedChangeIds: ['b'],
        kind: 'commitPartial',
        message: 'partial',
        processedChangeIds: ['a'],
      };
      mockRunFinalize.mockResolvedValue(outcome);

      await act(async () => {
        await result.current.submitReview(['a', 'b'], 'keep');
      });

      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('Partial'),
        'warning',
      );
      expect(store.getState().validationResults.length).toBeGreaterThan(0);
      expect(mockFocusTab).toHaveBeenCalledWith('validation-results');
      expect(store.getState().mode).toBe('edit');
    });

    it('commitTransportIndeterminate shows a reload warning, publishes no rows', async () => {
      const store = makeStore();
      const {result} = await openReview(store);
      mockRunFinalize.mockResolvedValue({kind: 'commitTransportIndeterminate'});

      await act(async () => {
        await result.current.submitReview([], 'keep');
      });

      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('Reload'),
        'warning',
      );
      expect(store.getState().validationResults).toHaveLength(0);
      expect(store.getState().mode).toBe('edit');
    });

    it('endSessionDeterminate shows a danger toast and publishes mapped rows', async () => {
      const store = makeStore();
      const {result} = await openReview(store);
      const outcome: FinalizeOutcome = {
        code: '422',
        kind: 'endSessionDeterminate',
        message: 'staged changes exist',
      };
      mockRunFinalize.mockResolvedValue(outcome);

      await act(async () => {
        await result.current.submitReview([], 'keep');
      });

      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('End session failed'),
        'danger',
      );
      expect(store.getState().validationResults).toEqual([
        expect.objectContaining({
          errorCode: 'end-session-staged-changes-exist',
        }),
      ]);
      expect(mockFocusTab).toHaveBeenCalledWith('validation-results');
      expect(store.getState().mode).toBe('edit');
    });

    it('endSessionPostCommitReloadNeeded reloads before marking clean and exiting edit', async () => {
      const store = makeStore();
      const {result} = await openReview(store);
      mockRunFinalize.mockResolvedValue({
        kind: 'endSessionPostCommitReloadNeeded',
      });
      const callOrder: string[] = [];
      const loadGraphDataSpy = jest
        .spyOn(store.getState(), 'loadGraphData')
        .mockImplementation(() => {
          callOrder.push('loadGraphData');
          return Promise.resolve();
        });
      const markCleanSpy = jest
        .spyOn(store.getState(), 'markClean')
        .mockImplementation(() => {
          callOrder.push('markClean');
        });

      await act(async () => {
        await result.current.submitReview([], 'keep');
      });

      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('Reload to reconcile'),
        'warning',
      );
      expect(callOrder).toEqual(['loadGraphData', 'markClean']);
      expect(store.getState().mode).toBe('view');
      loadGraphDataSpy.mockRestore();
      markCleanSpy.mockRestore();
    });

    it('endSessionPostCommitReloadNeeded keeps the session dirty and in edit mode when the reload fails', async () => {
      const store = makeStore();
      const {result} = await openReview(store, makeReviewResponse(), [
        'uc-system-1',
      ]);
      mockRunFinalize.mockResolvedValue({
        kind: 'endSessionPostCommitReloadNeeded',
      });
      mockFailedReload();

      await act(async () => {
        await result.current.submitReview([], 'keep');
      });

      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('Reload failed'),
        'warning',
      );
      expect(store.getState().mode).toBe('edit');
      expect(store.getState().isDirty).toBe(true);
    });

    it('endSessionTransportIndeterminate shows a reload warning, no mode change', async () => {
      const store = makeStore();
      const {result} = await openReview(store);
      mockRunFinalize.mockResolvedValue({
        kind: 'endSessionTransportIndeterminate',
      });

      await act(async () => {
        await result.current.submitReview([], 'keep');
      });

      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('Reload'),
        'warning',
      );
      expect(store.getState().mode).toBe('edit');
    });

    it('committed reloads before mark-clean/exit-edit and shows a success toast', async () => {
      const store = makeStore();
      const {result} = await openReview(store);
      mockRunFinalize.mockResolvedValue({
        kind: 'committed',
        sessionMode: 'READONLY',
        summary: 'done',
      });
      const callOrder: string[] = [];
      const loadGraphDataSpy = jest
        .spyOn(store.getState(), 'loadGraphData')
        .mockImplementation(() => {
          callOrder.push('loadGraphData');
          return Promise.resolve();
        });
      const markCleanSpy = jest
        .spyOn(store.getState(), 'markClean')
        .mockImplementation(() => {
          callOrder.push('markClean');
        });

      await act(async () => {
        await result.current.submitReview([], 'keep');
      });

      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('applied'),
        'success',
      );
      expect(callOrder).toEqual(['loadGraphData', 'markClean']);
      expect(store.getState().mode).toBe('view');
      loadGraphDataSpy.mockRestore();
      markCleanSpy.mockRestore();
    });

    it('committed keeps the session dirty and in edit mode when the reload fails', async () => {
      const store = makeStore();
      const {result} = await openReview(store, makeReviewResponse(), [
        'uc-system-1',
      ]);
      mockRunFinalize.mockResolvedValue({
        kind: 'committed',
        sessionMode: 'READONLY',
        summary: 'done',
      });
      mockFailedReload();

      await act(async () => {
        await result.current.submitReview([], 'keep');
      });

      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('Reload failed'),
        'warning',
      );
      expect(store.getState().mode).toBe('edit');
      expect(store.getState().isDirty).toBe(true);
      expect(store.getState().graphDataStatus).toBe('error');
    });

    it('committed shows a second error toast and stays in edit mode when exitEditMode fails', async () => {
      const store = makeStore();
      const {result} = await openReview(store);
      mockRunFinalize.mockResolvedValue({
        kind: 'committed',
        sessionMode: 'READONLY',
        summary: 'done',
      });
      mockStartSession.mockResolvedValue({message: 'boom', success: false});

      await act(async () => {
        await result.current.submitReview([], 'keep');
      });

      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('applied'),
        'success',
      );
      expect(mockShowToast).toHaveBeenCalledWith(
        "Couldn't exit edit mode",
        'danger',
      );
      expect(store.getState().mode).toBe('edit');
    });

    it('nav choice add reloads selectedUsecases plus createdSystemIds, deduplicated', async () => {
      const store = makeStore();
      const response = makeReviewResponse();
      const {result} = await openReview(store, response, ['uc-existing']);
      mockRunFinalize.mockResolvedValue({
        kind: 'committed',
        sessionMode: 'READONLY',
        summary: 'done',
      });
      const loadGraphDataSpy = jest.spyOn(store.getState(), 'loadGraphData');

      await act(async () => {
        await result.current.submitReview(['change-1'], 'add');
      });

      expect(loadGraphDataSpy).toHaveBeenCalledWith(
        ['uc-existing', 'uc-new-1'],
        {filterBySubsystem: false},
      );
      loadGraphDataSpy.mockRestore();
    });

    it('syncs created and deleted usecases before reloading after review commit', async () => {
      const store = makeStore();
      const [createChange] = makeReviewResponse().changes;
      if (!createChange?.after) {
        throw new Error('Expected CREATE change with after snapshot');
      }
      const response = makeReviewResponse({
        changes: [
          {
            ...createChange,
            after: {
              ...createChange.after,
              alias: 'Speaker',
              gkv: [],
            },
          },
          {
            after: null,
            before: {
              alias: null,
              aliasId: null,
              categories: [],
              controlLinks: [],
              dataLinks: [],
              gkv: [],
              isEc: false,
              subgraphSystemIds: [],
            },
            changeId: 'change-2',
            changeStatus: 'STAGED',
            operation: 'DELETE',
            source: 'MANUAL',
            systemId: 'uc-deleted-1',
          },
        ],
      });
      const syncUsecases = jest
        .fn<Promise<string[]>, [ApplyUsecaseChangesArgs]>()
        .mockResolvedValue(['uc-existing', 'uc-new-1']);
      const {result} = await openReview(
        store,
        response,
        ['uc-existing', 'uc-deleted-1'],
        syncUsecases,
      );
      mockRunFinalize.mockResolvedValue({
        kind: 'committed',
        sessionMode: 'READONLY',
        summary: 'done',
      });
      const loadGraphDataSpy = jest.spyOn(store.getState(), 'loadGraphData');

      await act(async () => {
        await result.current.submitReview(['change-1', 'change-2'], 'add');
      });

      expect(syncUsecases).toHaveBeenCalledWith({
        createdSystemIds: ['uc-new-1'],
        createdUsecases: [{displayName: 'Speaker', systemId: 'uc-new-1'}],
        currentSystemIds: ['uc-existing', 'uc-deleted-1'],
        deletedSystemIds: ['uc-deleted-1'],
        navChoice: 'add',
        updatedSystemIds: [],
      });
      expect(loadGraphDataSpy).toHaveBeenCalledWith(
        ['uc-existing', 'uc-new-1'],
        {filterBySubsystem: false},
      );
      loadGraphDataSpy.mockRestore();
    });

    it('passes checked update system IDs for reload after review commit', async () => {
      const store = makeStore();
      const response = makeReviewResponse({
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
            before: {
              alias: null,
              aliasId: null,
              categories: [],
              controlLinks: [],
              dataLinks: [],
              gkv: [],
              isEc: false,
              subgraphSystemIds: [],
            },
            changeId: 'change-update',
            changeStatus: 'STAGED',
            operation: 'UPDATE',
            source: 'MANUAL',
            systemId: 'uc-updated-1',
          },
        ],
      });
      const syncUsecases = jest
        .fn<Promise<string[]>, [ApplyUsecaseChangesArgs]>()
        .mockResolvedValue(['uc-updated-1']);
      const {result} = await openReview(
        store,
        response,
        ['Speaker • Playback'],
        syncUsecases,
      );
      mockRunFinalize.mockResolvedValue({
        kind: 'committed',
        sessionMode: 'READONLY',
        summary: 'done',
      });
      const loadGraphDataSpy = jest.spyOn(store.getState(), 'loadGraphData');

      await act(async () => {
        await result.current.submitReview(['change-update'], 'keep');
      });

      expect(syncUsecases).toHaveBeenCalledWith({
        createdSystemIds: [],
        createdUsecases: [],
        currentSystemIds: ['Speaker • Playback'],
        deletedSystemIds: [],
        navChoice: 'keep',
        updatedSystemIds: ['uc-updated-1'],
      });
      expect(loadGraphDataSpy).toHaveBeenCalledWith(['uc-updated-1'], {
        filterBySubsystem: false,
      });
      loadGraphDataSpy.mockRestore();
    });

    it('nav choice switch reloads only createdSystemIds', async () => {
      const store = makeStore();
      const response = makeReviewResponse();
      const {result} = await openReview(store, response);
      mockRunFinalize.mockResolvedValue({
        kind: 'committed',
        sessionMode: 'READONLY',
        summary: 'done',
      });
      const loadGraphDataSpy = jest.spyOn(store.getState(), 'loadGraphData');

      await act(async () => {
        await result.current.submitReview(['change-1'], 'switch');
      });

      expect(loadGraphDataSpy).toHaveBeenCalledWith(['uc-new-1'], {
        filterBySubsystem: false,
      });
      loadGraphDataSpy.mockRestore();
    });

    it('nav choice switch reloads no created usecases once the created row is unchecked', async () => {
      const store = makeStore();
      const response = makeReviewResponse();
      const {result} = await openReview(store, response);
      mockRunFinalize.mockResolvedValue({
        kind: 'committed',
        sessionMode: 'READONLY',
        summary: 'done',
      });
      const loadGraphDataSpy = jest.spyOn(store.getState(), 'loadGraphData');

      await act(async () => {
        await result.current.submitReview([], 'switch');
      });

      expect(loadGraphDataSpy).toHaveBeenCalledWith([], {
        filterBySubsystem: false,
      });
      loadGraphDataSpy.mockRestore();
    });
  });

  describe('discard — outcomes', () => {
    it('discarded reloads before mark-clean/exit-edit and shows a success toast', async () => {
      const store = makeStore();
      store.getState().markDirty();
      // Display name differs from system ID so the test fails if reload uses the display name.
      store.setState({
        graphData: {
          connections: [],
          containers: {},
          moduleInstances: {},
          selectedUsecases: ['uc-system-1'],
          subgraphs: {},
          subsystems: {},
        },
        selectedUsecases: ['Usecase 1'],
      });
      const outcome: DiscardOutcome = {
        cascadedChangeIds: [],
        kind: 'discarded',
      };
      mockRunDiscard.mockResolvedValue(outcome);
      const callOrder: string[] = [];
      const loadGraphDataSpy = jest
        .spyOn(store.getState(), 'loadGraphData')
        .mockImplementation(() => {
          callOrder.push('loadGraphData');
          return Promise.resolve();
        });
      const markCleanSpy = jest
        .spyOn(store.getState(), 'markClean')
        .mockImplementation(() => {
          callOrder.push('markClean');
        });
      const {result} = renderApplyDiscard(store);

      await act(async () => {
        await result.current.discard();
      });

      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('discarded'),
        'success',
      );
      expect(callOrder).toEqual(['loadGraphData', 'markClean']);
      expect(store.getState().mode).toBe('view');
      loadGraphDataSpy.mockRestore();
      markCleanSpy.mockRestore();
    });

    it('discarded with no usecase selected shows an empty graph without calling the API', async () => {
      const store = makeStore();
      store.getState().markDirty();
      mockRunDiscard.mockResolvedValue({
        cascadedChangeIds: [],
        kind: 'discarded',
      });
      mockFailedReload();
      const {result} = renderApplyDiscard(store);

      await act(async () => {
        await result.current.discard();
      });

      expect(mockGetUsecaseComponents).not.toHaveBeenCalled();
      expect(store.getState().graphDataStatus).toBe('ready');
      expect(mockShowToast).toHaveBeenCalledWith(
        'Changes discarded',
        'success',
      );
    });

    it('discarded keeps the session dirty and in edit mode when the reload fails', async () => {
      const store = makeStore();
      store.getState().markDirty();
      store.setState({graphData: graphDataWithUsecase()});
      const outcome: DiscardOutcome = {
        cascadedChangeIds: [],
        kind: 'discarded',
      };
      mockRunDiscard.mockResolvedValue(outcome);
      mockFailedReload();
      const {result} = renderApplyDiscard(store);

      await act(async () => {
        await result.current.discard();
      });

      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('Reload failed'),
        'warning',
      );
      expect(store.getState().mode).toBe('edit');
      expect(store.getState().isDirty).toBe(true);
      expect(store.getState().graphDataStatus).toBe('error');
    });

    it('discardDeterminate shows a danger toast and publishes mapped rows', async () => {
      const store = makeStore();
      const outcome: DiscardOutcome = {
        failedChangeIds: ['a'],
        kind: 'discardDeterminate',
        message: 'failed',
      };
      mockRunDiscard.mockResolvedValue(outcome);
      const {result} = renderApplyDiscard(store);

      await act(async () => {
        await result.current.discard();
      });

      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('Discard failed'),
        'danger',
      );
      expect(store.getState().validationResults.length).toBeGreaterThan(0);
      expect(mockFocusTab).toHaveBeenCalledWith('validation-results');
      expect(store.getState().mode).toBe('edit');
    });

    it('discardChangesTransportIndeterminate shows a reload warning, publishes no rows', async () => {
      const store = makeStore();
      mockRunDiscard.mockResolvedValue({
        kind: 'discardChangesTransportIndeterminate',
      });
      const {result} = renderApplyDiscard(store);

      await act(async () => {
        await result.current.discard();
      });

      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('Reload'),
        'warning',
      );
      expect(store.getState().validationResults).toHaveLength(0);
      expect(store.getState().mode).toBe('edit');
    });

    it('endSessionDeterminate shows a danger toast and publishes mapped rows', async () => {
      const store = makeStore();
      const outcome: DiscardOutcome = {
        code: '400',
        kind: 'endSessionDeterminate',
        message: 'no active session',
      };
      mockRunDiscard.mockResolvedValue(outcome);
      const {result} = renderApplyDiscard(store);

      await act(async () => {
        await result.current.discard();
      });

      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('End session failed'),
        'danger',
      );
      expect(store.getState().validationResults).toEqual([
        expect.objectContaining({
          errorCode: 'end-session-no-active-session',
        }),
      ]);
      expect(mockFocusTab).toHaveBeenCalledWith('validation-results');
      expect(store.getState().mode).toBe('edit');
    });

    it('endSessionPostDiscardReloadNeeded reloads before mark-clean/exit-edit', async () => {
      const store = makeStore();
      mockRunDiscard.mockResolvedValue({
        kind: 'endSessionPostDiscardReloadNeeded',
      });
      const callOrder: string[] = [];
      const loadGraphDataSpy = jest
        .spyOn(store.getState(), 'loadGraphData')
        .mockImplementation(() => {
          callOrder.push('loadGraphData');
          return Promise.resolve();
        });
      const markCleanSpy = jest
        .spyOn(store.getState(), 'markClean')
        .mockImplementation(() => {
          callOrder.push('markClean');
        });
      const {result} = renderApplyDiscard(store);

      await act(async () => {
        await result.current.discard();
      });

      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('Reload to reconcile'),
        'warning',
      );
      expect(callOrder).toEqual(['loadGraphData', 'markClean']);
      expect(store.getState().mode).toBe('view');
      loadGraphDataSpy.mockRestore();
      markCleanSpy.mockRestore();
    });

    it('endSessionPostDiscardReloadNeeded keeps the session in edit mode when the reload fails', async () => {
      const store = makeStore();
      store.setState({graphData: graphDataWithUsecase()});
      mockRunDiscard.mockResolvedValue({
        kind: 'endSessionPostDiscardReloadNeeded',
      });
      mockFailedReload();
      const {result} = renderApplyDiscard(store);

      await act(async () => {
        await result.current.discard();
      });

      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('Reload failed'),
        'warning',
      );
      expect(store.getState().mode).toBe('edit');
    });

    it('discardTransportIndeterminate shows a reload warning, no mode change', async () => {
      const store = makeStore();
      mockRunDiscard.mockResolvedValue({kind: 'discardTransportIndeterminate'});
      const {result} = renderApplyDiscard(store);

      await act(async () => {
        await result.current.discard();
      });

      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('Reload'),
        'warning',
      );
      expect(store.getState().mode).toBe('edit');
    });
  });

  describe('validation rows carried across repeated attempts', () => {
    it('clears stale rows and finalizes an empty retry without warnings', async () => {
      const store = makeStore();
      store.getState().markDirty();
      const fatalIssue = makeIssue({message: 'Fatal', severity: 'FATAL'});
      mockRunApplyReconcile.mockResolvedValueOnce({
        issues: [fatalIssue],
        kind: 'blocked',
      });
      const {result} = renderApplyDiscard(store);

      await act(async () => {
        await result.current.apply();
      });

      expect(store.getState().validationResults).toHaveLength(1);

      // A clean retry can commit even while the previous error is still visible.
      mockRunApplyReconcile.mockResolvedValueOnce({
        hasRoutingWarnings: false,
        kind: 'emptyReconcile',
        notices: [],
      });
      mockRunFinalize.mockResolvedValueOnce({
        kind: 'committed',
        sessionMode: 'READONLY',
        summary: 'done',
      });

      await act(async () => {
        await result.current.apply();
      });

      expect(store.getState().validationResults).toEqual([]);
      expect(mockRunFinalize).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({stageSystemIds: []}),
      );
    });
  });

  describe('mutation lock, cancelReview, and isDirty gating', () => {
    it('a second apply() while one is in flight is a no-op — no additional coordinator call', async () => {
      const store = makeStore();
      store.getState().markDirty();
      let resolveReconcile!: (outcome: ReconcileOutcome) => void;
      mockRunApplyReconcile.mockReturnValue(
        new Promise((resolve) => {
          resolveReconcile = resolve;
        }),
      );
      const {result} = renderApplyDiscard(store);

      let firstCall!: Promise<void>;
      act(() => {
        firstCall = result.current.apply();
      });

      await act(async () => {
        await result.current.apply();
      });

      expect(mockRunApplyReconcile).toHaveBeenCalledTimes(1);

      await act(async () => {
        resolveReconcile({kind: 'finalizeDirectly'});
        mockRunFinalize.mockResolvedValue({
          kind: 'committed',
          sessionMode: 'READONLY',
          summary: 'done',
        });
        await firstCall;
      });
    });

    it('cancelReview closes pendingReview without any coordinator or API call', async () => {
      const store = makeStore();
      store.getState().markDirty();
      mockRunApplyReconcile.mockResolvedValue({
        kind: 'review',
        notices: [],
        response: makeReviewResponse(),
      });
      const {result} = renderApplyDiscard(store);

      await act(async () => {
        await result.current.apply();
      });

      expect(result.current.pendingReview).not.toBeNull();

      act(() => {
        result.current.cancelReview();
      });

      expect(result.current.pendingReview).toBeNull();
      expect(mockRunFinalize).not.toHaveBeenCalled();
      expect(mockRunApplyReconcile).toHaveBeenCalledTimes(1);
    });

    it('discards manual proposals before closing the review', async () => {
      const store = makeStore();
      store.getState().markDirty();
      mockRunApplyReconcile.mockResolvedValue({
        kind: 'review',
        manualSystemIds: ['manual-usecase-1'],
        notices: [],
        response: makeReviewResponse(),
      });
      const {result} = renderApplyDiscard(store);

      await act(async () => {
        await result.current.apply();
      });
      await act(async () => {
        await result.current.cancelReview();
      });

      expect(mockDiscardUsecases).toHaveBeenCalledWith(PROJECT_ID, [
        'manual-usecase-1',
      ]);
      expect(result.current.pendingReview).toBeNull();
    });

    it('keeps the review open when discarding manual proposals fails', async () => {
      const store = makeStore();
      store.getState().markDirty();
      mockRunApplyReconcile.mockResolvedValue({
        kind: 'review',
        manualSystemIds: ['manual-usecase-1'],
        notices: [],
        response: makeReviewResponse(),
      });
      mockDiscardUsecases.mockResolvedValue({
        issues: [makeIssue({severity: 'ERROR'})],
      });
      const {result} = renderApplyDiscard(store);

      await act(async () => {
        await result.current.apply();
      });
      await act(async () => {
        await result.current.cancelReview();
      });

      expect(result.current.pendingReview).not.toBeNull();
      expect(store.getState().mode).toBe('edit');
    });

    it('apply() is a no-op when the session is not dirty', async () => {
      const store = makeStore();
      const {result} = renderApplyDiscard(store);

      await act(async () => {
        await result.current.apply();
      });

      expect(mockRunApplyReconcile).not.toHaveBeenCalled();
      expect(mockShowToast).not.toHaveBeenCalled();
    });
  });
});
