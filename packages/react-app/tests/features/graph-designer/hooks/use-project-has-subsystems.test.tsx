/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {renderHook, waitFor} from '@testing-library/react';

import {getAllSubsystems} from '~entities/subsystems';
import {useProjectHasSubsystems} from '~features/graph-designer/hooks/use-project-has-subsystems';

jest.mock('~shared/lib/logger');
jest.mock('~entities/subsystems', () => ({
  getAllSubsystems: jest.fn(),
}));

const mockGetAllSubsystems = getAllSubsystems as jest.Mock;

const subsystem = {systemId: '301'};

describe('useProjectHasSubsystems', () => {
  beforeEach(() => {
    mockGetAllSubsystems.mockReset();
  });

  // System Workflow must not be disabled while the request is in flight
  it('is true while the request is still pending', () => {
    mockGetAllSubsystems.mockReturnValue(new Promise(() => {}));

    const {result} = renderHook(() => useProjectHasSubsystems('p1', 0));

    expect(result.current).toBe(true);
  });

  // An empty subsystem list means System Workflow should be disabled
  it('is false when the project has no subsystems', async () => {
    mockGetAllSubsystems.mockResolvedValue({data: [], issues: []});

    const {result} = renderHook(() => useProjectHasSubsystems('p1', 0));

    await waitFor(() => expect(result.current).toBe(false));
    expect(mockGetAllSubsystems).toHaveBeenCalledWith('p1');
  });

  // A non-empty subsystem list keeps System Workflow enabled
  it('is true when the project has subsystems', async () => {
    mockGetAllSubsystems.mockResolvedValue({data: [subsystem], issues: []});

    const {result} = renderHook(() => useProjectHasSubsystems('p1', 0));

    await waitFor(() => expect(mockGetAllSubsystems).toHaveBeenCalled());
    expect(result.current).toBe(true);
  });

  // A failed request must not wrongly disable System Workflow
  it('stays true when the request returns blocking issues', async () => {
    mockGetAllSubsystems.mockResolvedValue({
      data: null,
      issues: [{category: 'BLOCKING', code: 'X', message: 'fail'}],
    });

    const {result} = renderHook(() => useProjectHasSubsystems('p1', 0));

    await waitFor(() => expect(mockGetAllSubsystems).toHaveBeenCalled());
    expect(result.current).toBe(true);
  });

  // Creating or deleting a subsystem changes the key and must re-fetch
  it('re-checks when the refresh key changes', async () => {
    mockGetAllSubsystems.mockResolvedValueOnce({data: [], issues: []});
    const {rerender, result} = renderHook(
      ({refreshKey}) => useProjectHasSubsystems('p1', refreshKey),
      {initialProps: {refreshKey: 0}},
    );
    await waitFor(() => expect(result.current).toBe(false));

    mockGetAllSubsystems.mockResolvedValueOnce({data: [subsystem], issues: []});
    rerender({refreshKey: 1});

    await waitFor(() => expect(result.current).toBe(true));
    expect(mockGetAllSubsystems).toHaveBeenCalledTimes(2);
  });
});
