/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

jest.mock('~shared/api', () => ({
  httpClient: {
    post: jest.fn(),
  },
}));

import {
  commitChanges,
  type CommitChangesResponseDto,
  createManualUsecases,
  createUsecases,
  type CreateUsecasesRequestDto,
  type CreateUsecasesResponseDto,
  discardChanges,
  discardUsecases,
  type DiscardChangesResponseDto,
  endSession,
  stageUsecases,
  type StageUsecasesResponseDto,
  startSession,
} from '~entities/edit-session';
import {SessionMode, type SessionResponseDto} from '~entities/project';
import {httpClient} from '~shared/api';

describe('edit-session-api', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('createUsecases', () => {
    it('should call httpClient.post with correct URL and body', async () => {
      const mockResponse: CreateUsecasesResponseDto = {
        changes: [],
        groupId: 'group-1',
        issues: [],
      };
      (httpClient.post as jest.Mock).mockResolvedValue({
        data: mockResponse,
        success: true,
      });

      const body: CreateUsecasesRequestDto = {
        activeSubgraphs: [],
        includedControlLinkSystemIds: [],
        includedDataLinkSystemIds: [],
        usecaseSystemIds: [],
      };

      const result = await createUsecases('p1', body);

      expect(httpClient.post).toHaveBeenCalledWith(
        '/projects/p1/create-usecases',
        body,
      );
      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockResponse);
    });
  });

  describe('createManualUsecases', () => {
    it('should call httpClient.post with the manual endpoint and body', async () => {
      (httpClient.post as jest.Mock).mockResolvedValue({
        data: {changes: [], groupId: 'manual-group-1', issues: []},
        success: true,
      });

      const body = {
        activeSubgraphs: [],
        includedControlLinkSystemIds: [],
        includedDataLinkSystemIds: [],
      };

      await createManualUsecases('p1', body);

      expect(httpClient.post).toHaveBeenCalledWith(
        '/projects/p1/create-manual-usecases',
        body,
      );
    });
  });

  describe('stageUsecases', () => {
    it('should call httpClient.post with correct URL and body', async () => {
      const mockResponse: StageUsecasesResponseDto = {
        failedChangeIds: [],
        message: 'success',
        processedChangeIds: ['a', 'b'],
        success: true,
      };
      (httpClient.post as jest.Mock).mockResolvedValue({
        data: mockResponse,
        success: true,
      });

      const result = await stageUsecases('p1', ['a', 'b']);

      expect(httpClient.post).toHaveBeenCalledWith(
        '/projects/p1/stage-usecases',
        {systemIds: ['a', 'b']},
      );
      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockResponse);
    });
  });

  describe('commitChanges', () => {
    it('should call httpClient.post with enforceValidation query param and empty body', async () => {
      const mockResponse: CommitChangesResponseDto = {};
      (httpClient.post as jest.Mock).mockResolvedValue({
        data: mockResponse,
        success: true,
      });

      const result = await commitChanges('p1', true);

      expect(httpClient.post).toHaveBeenCalledWith(
        '/projects/p1/commit-changes?enforceValidation=true',
        {},
      );
      expect(result.success).toBe(true);
    });

    it('should call httpClient.post with no query string when enforceValidation defaults to false', async () => {
      (httpClient.post as jest.Mock).mockResolvedValue({
        data: {},
        success: true,
      });

      await commitChanges('p1');

      const callArgs = (httpClient.post as jest.Mock).mock.calls[0];
      const url = callArgs[0];
      const body = callArgs[1];
      expect(url).toBe('/projects/p1/commit-changes');
      expect(JSON.stringify(body)).toBe('{}');
    });

    it('should not include query string when enforceValidation is false', async () => {
      (httpClient.post as jest.Mock).mockResolvedValue({
        data: {},
        success: true,
      });

      await commitChanges('p1', false);

      const callArgs = (httpClient.post as jest.Mock).mock.calls[0];
      const url = callArgs[0];
      expect(url).toBe('/projects/p1/commit-changes');
    });
  });

  describe('discardChanges', () => {
    it('should call httpClient.post with correct URL and body', async () => {
      const mockResponse: DiscardChangesResponseDto = {
        cascadedChangeIds: [],
        failedChangeIds: [],
        message: 'success',
        processedChangeIds: ['a'],
        success: true,
      };
      (httpClient.post as jest.Mock).mockResolvedValue({
        data: mockResponse,
        success: true,
      });

      const result = await discardChanges('p1', ['a']);

      expect(httpClient.post).toHaveBeenCalledWith(
        '/projects/p1/discard-changes',
        {changeIds: ['a']},
      );
      expect(result.success).toBe(true);
    });

    it('should serialize body to {} when changeIds is undefined', async () => {
      (httpClient.post as jest.Mock).mockResolvedValue({
        data: {},
        success: true,
      });

      await discardChanges('p1');

      const callArgs = (httpClient.post as jest.Mock).mock.calls[0];
      const body = callArgs[1];
      expect(JSON.stringify(body)).toBe('{}');
    });
  });

  describe('discardUsecases', () => {
    it('should call httpClient.post with selected manual usecase system IDs', async () => {
      (httpClient.post as jest.Mock).mockResolvedValue({
        data: undefined,
        success: true,
      });

      await discardUsecases('p1', ['manual-usecase-1']);

      expect(httpClient.post).toHaveBeenCalledWith(
        '/projects/p1/discard-usecases',
        {systemIds: ['manual-usecase-1']},
      );
    });
  });

  describe('endSession', () => {
    it('should call httpClient.post with URL only, no body', async () => {
      const mockResponse: SessionResponseDto = {
        projectId: 'p1',
        sessionMode: 'DESIGNER',
        summary: 'session ended',
      };
      (httpClient.post as jest.Mock).mockResolvedValue({
        data: mockResponse,
        success: true,
      });

      const result = await endSession('p1');

      expect(httpClient.post).toHaveBeenCalledWith('/projects/p1/end-session');
      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockResponse);
    });
  });

  describe('startSession', () => {
    it('should call httpClient.post with correct URL and mode body', async () => {
      (httpClient.post as jest.Mock).mockResolvedValue({
        data: {projectId: 'p1', sessionMode: 'DESIGNER', summary: 'started'},
        success: true,
      });

      const result = await startSession('p1', SessionMode.Designer);

      expect(httpClient.post).toHaveBeenCalledWith(
        '/projects/p1/start-session',
        {mode: SessionMode.Designer},
      );
      expect(result.success).toBe(true);
    });
  });
});
