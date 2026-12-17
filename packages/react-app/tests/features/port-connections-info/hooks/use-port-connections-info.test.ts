/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {act, renderHook} from '@testing-library/react';

import type {Port} from '~entities/graph';
import {
  getSpfModuleControlLinksWithUsecases,
  getSpfModuleDataLinksWithUsecases,
  getModulesBySystemIds,
  getUsecaseComponents,
} from '~entities/usecases';
import {useGraphDesignerStoreShallow} from '~features/graph-designer/model/graph-designer-store-context';
import {usePortConnectionsInfo} from '~features/port-connections-info/hooks/use-port-connections-info';
import {showToast} from '~shared/controls/global-toaster';

jest.mock('~entities/usecases', () => ({
  getModulesBySystemIds: jest.fn(),
  getSpfModuleControlLinksWithUsecases: jest.fn(),
  getSpfModuleDataLinksWithUsecases: jest.fn(),
  getUsecaseComponents: jest.fn(),
  isInterUsecaseLink: (linkType: string) => linkType === 'INTER_USECASE',
}));
jest.mock(
  '~features/graph-designer/model/graph-designer-store-context',
  () => ({useGraphDesignerStoreShallow: jest.fn()}),
);
jest.mock('~shared/controls/global-toaster', () => ({
  showToast: jest.fn(),
}));
jest.mock('~shared/lib/logger', () => ({
  logger: {error: jest.fn(), info: jest.fn(), warn: jest.fn()},
}));

// Loosely typed (not `jest.MockedFunction<typeof ...>`) so fixtures below
// only need the fields this hook actually reads, not every DTO field.
const mockGetSpfModuleDataLinksWithUsecases =
  getSpfModuleDataLinksWithUsecases as jest.Mock;
const mockGetSpfModuleControlLinksWithUsecases =
  getSpfModuleControlLinksWithUsecases as jest.Mock;
const mockGetModulesBySystemIds = getModulesBySystemIds as jest.Mock;
const mockGetUsecaseComponents = getUsecaseComponents as jest.Mock;
const mockUseGraphDesignerStoreShallow =
  useGraphDesignerStoreShallow as jest.Mock;
const mockShowToast = showToast as jest.Mock;

beforeEach(() => {
  mockUseGraphDesignerStoreShallow.mockImplementation(
    (selector: (state: unknown) => unknown) =>
      selector({graphData: {connections: []}}),
  );
  mockGetUsecaseComponents.mockResolvedValue({
    data: {controlLinks: [], dataLinks: [], spfModules: []},
  });
});

function makePort(overrides: Partial<Port> = {}): Port {
  return {id: 'port-1', portIoType: 'output', ...overrides};
}

function createDeferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
} {
  let resolveDeferred!: (value: T) => void;
  const promise = new Promise<T>((resolve) => {
    resolveDeferred = resolve;
  });
  return {promise, resolve: resolveDeferred};
}

describe('usePortConnectionsInfo', () => {
  const projectId = 'project-1';
  const componentSystemId = 'component-1';

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('starts closed', () => {
    const {result} = renderHook(() => usePortConnectionsInfo(projectId));
    expect(result.current.state).toEqual({status: 'closed'});
  });

  it('calls getSpfModuleDataLinksWithUsecases, not getSpfModuleControlLinksWithUsecases, for a non-control port, and sets loading-links synchronously', () => {
    mockGetSpfModuleDataLinksWithUsecases.mockReturnValue(
      new Promise(() => {}),
    );
    const {result} = renderHook(() => usePortConnectionsInfo(projectId));

    act(() => {
      result.current.open(
        componentSystemId,
        makePort({id: 'port-1', portIoType: 'output'}),
      );
    });

    expect(mockGetSpfModuleDataLinksWithUsecases).toHaveBeenCalledWith(
      projectId,
      componentSystemId,
      'port-1',
    );
    expect(mockGetSpfModuleControlLinksWithUsecases).not.toHaveBeenCalled();
    expect(result.current.state).toEqual({
      componentSystemId,
      portSystemId: 'port-1',
      status: 'loading-links',
    });
  });

  it('calls getSpfModuleControlLinksWithUsecases, not getSpfModuleDataLinksWithUsecases, for a control port', () => {
    mockGetSpfModuleControlLinksWithUsecases.mockReturnValue(
      new Promise(() => {}),
    );
    const {result} = renderHook(() => usePortConnectionsInfo(projectId));

    act(() => {
      result.current.open(
        componentSystemId,
        makePort({id: 'port-2', portIoType: 'control'}),
      );
    });

    expect(mockGetSpfModuleControlLinksWithUsecases).toHaveBeenCalledWith(
      projectId,
      componentSystemId,
      'port-2',
    );
    expect(mockGetSpfModuleDataLinksWithUsecases).not.toHaveBeenCalled();
  });

  it('close() resets state to closed', () => {
    mockGetSpfModuleDataLinksWithUsecases.mockReturnValue(
      new Promise(() => {}),
    );
    const {result} = renderHook(() => usePortConnectionsInfo(projectId));

    act(() => {
      result.current.open(componentSystemId, makePort());
    });
    act(() => {
      result.current.close();
    });

    expect(result.current.state).toEqual({status: 'closed'});
  });
});

describe('usePortConnectionsInfo — happy path', () => {
  const projectId = 'project-1';
  const componentSystemId = 'component-1';

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('resolves loading-links -> loading-modules -> ready and omits same-subgraph links', async () => {
    const links = [
      {
        link: {
          destinationPortSystemId: 'p-2',
          destinationSystemId: 'mod-B',
          sourcePortSystemId: 'p-1',
          sourceSystemId: componentSystemId,
          systemId: 'link-1',
        },
        usecases: [],
      },
      {
        // Same other-end module as link-1 — must collapse to one lookup id.
        link: {
          destinationPortSystemId: 'p-3',
          destinationSystemId: 'mod-B',
          sourcePortSystemId: 'p-1',
          sourceSystemId: componentSystemId,
          systemId: 'link-2',
        },
        usecases: [],
      },
      {
        link: {
          destinationPortSystemId: 'p-4',
          destinationSystemId: 'mod-C',
          sourcePortSystemId: 'p-1',
          sourceSystemId: componentSystemId,
          systemId: 'link-3',
        },
        usecases: [],
      },
    ];
    const modules = [
      {
        controlPorts: [],
        dataPorts: [],
        name: 'Selected Module',
        naturalId: 10,
        subgraphSystemId: 'sg-1',
        systemId: componentSystemId,
      },
      {
        controlPorts: [],
        dataPorts: [
          {naturalId: 2, systemId: 'p-2'},
          {naturalId: 3, systemId: 'p-3'},
        ],
        name: 'Module B',
        naturalId: 11,
        subgraphSystemId: 'sg-1',
        systemId: 'mod-B',
      },
      {
        controlPorts: [],
        dataPorts: [{naturalId: 4, systemId: 'p-4'}],
        name: 'Module C',
        naturalId: 12,
        subgraphSystemId: 'sg-2',
        systemId: 'mod-C',
      },
    ];
    mockGetSpfModuleDataLinksWithUsecases.mockResolvedValue({
      data: links,
      success: true,
    });
    mockGetModulesBySystemIds.mockResolvedValue({data: modules, success: true});

    const {result} = renderHook(() => usePortConnectionsInfo(projectId));
    await act(async () => {
      result.current.open(
        componentSystemId,
        makePort({id: 'port-1', portIoType: 'output'}),
      );
    });

    expect(mockGetModulesBySystemIds).toHaveBeenCalledTimes(1);
    expect(mockGetModulesBySystemIds).toHaveBeenCalledWith(projectId, [
      componentSystemId,
      'mod-B',
      'mod-C',
    ]);
    expect(result.current.state.status).toBe('ready');
    if (result.current.state.status === 'ready') {
      expect(result.current.state.rows).toHaveLength(1);
      expect(result.current.state.rows[0].otherModuleSystemId).toBe('mod-C');
      expect(result.current.state.componentSystemId).toBe(componentSystemId);
      expect(result.current.state.portSystemId).toBe('port-1');
    }
  });

  it('filters INTER_USECASE usecases by selected module IID only when resolving a selected connection', async () => {
    const usecaseWithSelf = {systemId: 'uc-with-self'};
    const usecaseWithoutSelf = {systemId: 'uc-without-self'};
    const normalUsecase = {systemId: 'uc-normal'};
    mockGetSpfModuleDataLinksWithUsecases.mockResolvedValue({
      data: [
        {
          link: {
            destinationPortSystemId: 'p-2',
            destinationSystemId: 'mod-B',
            linkType: 'INTER_USECASE',
            sourcePortSystemId: 'port-1',
            sourceSystemId: componentSystemId,
            systemId: 'inter-link',
          },
          usecases: [usecaseWithSelf, usecaseWithoutSelf],
        },
        {
          link: {
            destinationPortSystemId: 'p-3',
            destinationSystemId: 'mod-C',
            linkType: 'NORMAL',
            sourcePortSystemId: 'port-1',
            sourceSystemId: componentSystemId,
            systemId: 'normal-link',
          },
          usecases: [normalUsecase],
        },
      ],
    });
    mockGetUsecaseComponents.mockImplementation(
      (_projectId: string, [usecaseSystemId]: string[]) =>
        Promise.resolve({
          data: {
            controlLinks: [],
            dataLinks: [],
            spfModules: [
              {
                systemId:
                  usecaseSystemId === usecaseWithSelf.systemId
                    ? componentSystemId
                    : 'another-module',
              },
            ],
          },
        }),
    );
    mockGetModulesBySystemIds.mockResolvedValue({data: []});

    const {result} = renderHook(() => usePortConnectionsInfo(projectId));
    await act(async () => {
      result.current.open(componentSystemId, makePort());
    });

    expect(mockGetUsecaseComponents).not.toHaveBeenCalled();
    expect(result.current.state.status).toBe('ready');
    if (result.current.state.status === 'ready') {
      const filteredUsecases = await result.current.resolveConnectionUsecases(
        result.current.state.rows[0],
      );
      expect(filteredUsecases?.map((usecase) => usecase.systemId)).toEqual([
        usecaseWithoutSelf.systemId,
      ]);
      expect(mockGetUsecaseComponents).toHaveBeenCalledTimes(2);

      const unfilteredUsecases = await result.current.resolveConnectionUsecases(
        result.current.state.rows[1],
      );
      expect(unfilteredUsecases?.map((usecase) => usecase.systemId)).toEqual([
        normalUsecase.systemId,
      ]);
      expect(mockGetUsecaseComponents).toHaveBeenCalledTimes(2);
    }
  });

  it('omits connections already visible in the active graph', async () => {
    mockGetSpfModuleDataLinksWithUsecases.mockResolvedValue({
      data: [
        {
          link: {
            destinationPortSystemId: 'p-2',
            destinationSystemId: 'mod-B',
            linkType: 'NORMAL',
            sourcePortSystemId: 'port-1',
            sourceSystemId: componentSystemId,
            systemId: 'visible-link',
          },
          usecases: [{systemId: 'uc-visible'}],
        },
        {
          link: {
            destinationPortSystemId: 'p-3',
            destinationSystemId: 'mod-C',
            linkType: 'INTER_USECASE',
            sourcePortSystemId: 'port-1',
            sourceSystemId: componentSystemId,
            systemId: 'hidden-link',
          },
          usecases: [{systemId: 'uc-hidden'}],
        },
      ],
    });
    mockGetModulesBySystemIds.mockResolvedValue({
      data: [
        {subgraphSystemId: 'sg-1', systemId: componentSystemId},
        {subgraphSystemId: 'sg-3', systemId: 'mod-C'},
      ],
    });
    const visibleConnections = [
      {
        destinationPortSystemId: 'p-2',
        destinationSystemId: 'mod-B',
        linkKind: 'data' as const,
        linkType: 'NORMAL' as const,
        sourcePortSystemId: 'port-1',
        sourceSystemId: componentSystemId,
      },
    ];

    mockUseGraphDesignerStoreShallow.mockImplementation(
      (selector: (state: unknown) => unknown) =>
        selector({graphData: {connections: visibleConnections}}),
    );
    const {result} = renderHook(() => usePortConnectionsInfo(projectId));
    await act(async () => {
      result.current.open(componentSystemId, makePort());
    });

    expect(mockGetModulesBySystemIds).toHaveBeenCalledWith(projectId, [
      componentSystemId,
      'mod-C',
    ]);
    expect(result.current.state.status).toBe('ready');
    if (result.current.state.status === 'ready') {
      expect(result.current.state.rows).toHaveLength(1);
      expect(result.current.state.rows[0]).toMatchObject({
        isInterUsecase: true,
        otherModuleSystemId: 'mod-C',
      });
    }
  });

  it('keeps entries sharing the same link.systemId as separate rows when they are distinct connections', async () => {
    // Real backend responses have been observed reusing the same
    // link.systemId across genuinely distinct connections (differing
    // sourceSystemId/sourcePortSystemId) — each must remain its own row with its
    // own usecases, never merged.
    const usecaseX = {
      changeInfo: {changeType: 'CREATE' as const},
      keyValuePairs: [],
      systemId: 'uc-x',
      usecaseType: 'Regular' as const,
    };
    const usecaseY = {
      changeInfo: {changeType: 'CREATE' as const},
      keyValuePairs: [],
      systemId: 'uc-y',
      usecaseType: 'Regular' as const,
    };
    const links = [
      {
        link: {
          destinationPortSystemId: 'p-self',
          destinationSystemId: componentSystemId,
          linkType: 'NORMAL',
          sourcePortSystemId: 'p-b1',
          sourceSystemId: 'mod-B',
          systemId: 'link-1',
        },
        usecases: [usecaseX],
      },
      {
        link: {
          destinationPortSystemId: 'p-self',
          destinationSystemId: componentSystemId,
          linkType: 'INTER_USECASE',
          sourcePortSystemId: 'p-c1',
          sourceSystemId: 'mod-C',
          systemId: 'link-1',
        },
        usecases: [usecaseY],
      },
    ];
    const modules = [
      {
        controlPorts: [],
        dataPorts: [{naturalId: 2, systemId: 'p-b1'}],
        name: 'Module B',
        naturalId: 11,
        subgraphSystemId: 'sg-1',
        systemId: 'mod-B',
      },
    ];
    mockGetSpfModuleDataLinksWithUsecases.mockResolvedValue({
      data: links,
      success: true,
    });
    mockGetModulesBySystemIds.mockResolvedValue({data: modules, success: true});

    const {result} = renderHook(() => usePortConnectionsInfo(projectId));
    await act(async () => {
      result.current.open(
        componentSystemId,
        makePort({id: 'port-1', portIoType: 'output'}),
      );
    });

    expect(result.current.state.status).toBe('ready');
    if (result.current.state.status === 'ready') {
      expect(result.current.state.rows).toHaveLength(2);
      expect(
        result.current.state.rows[0].usecases.map((u) => u.systemId),
      ).toEqual(['uc-x']);
      expect(
        result.current.state.rows[1].usecases.map((u) => u.systemId),
      ).toEqual(['uc-y']);
      expect(result.current.state.rows[0].systemId).not.toBe(
        result.current.state.rows[1].systemId,
      );
    }
  });
});

describe('usePortConnectionsInfo — failures', () => {
  const projectId = 'project-1';
  const componentSystemId = 'component-1';

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('stage-A failure toasts and returns to closed, never reaching error', async () => {
    mockGetSpfModuleDataLinksWithUsecases.mockResolvedValue({
      issues: [
        {
          code: 'LINK_FETCH_FAILED',
          message: 'link fetch failed',
          severity: 'ERROR',
        },
      ],
    });

    const {result} = renderHook(() => usePortConnectionsInfo(projectId));
    await act(async () => {
      result.current.open(componentSystemId, makePort({id: 'port-1'}));
    });

    expect(mockShowToast).toHaveBeenCalledWith('link fetch failed', 'danger');
    expect(mockGetModulesBySystemIds).not.toHaveBeenCalled();
    expect(result.current.state).toEqual({status: 'closed'});
  });

  it('a stage-A failure with no message falls back to a default toast message', async () => {
    mockGetSpfModuleDataLinksWithUsecases.mockResolvedValue({issues: []});

    const {result} = renderHook(() => usePortConnectionsInfo(projectId));
    await act(async () => {
      result.current.open(componentSystemId, makePort({id: 'port-1'}));
    });

    expect(mockShowToast).toHaveBeenCalledWith(
      'Failed to load connections',
      'danger',
    );
  });

  it('stage-B failure transitions loading-modules to error, with the popup already open', async () => {
    const links = [
      {
        link: {
          destinationPortSystemId: 'p-2',
          destinationSystemId: 'mod-B',
          sourcePortSystemId: 'p-1',
          sourceSystemId: componentSystemId,
          systemId: 'link-1',
        },
        usecases: [],
      },
    ];
    mockGetSpfModuleDataLinksWithUsecases.mockResolvedValue({
      data: links,
      success: true,
    });
    mockGetModulesBySystemIds.mockResolvedValue({
      issues: [
        {
          code: 'MODULE_LOOKUP_FAILED',
          message: 'module lookup failed',
          severity: 'ERROR',
        },
      ],
    });

    const {result} = renderHook(() => usePortConnectionsInfo(projectId));
    await act(async () => {
      result.current.open(componentSystemId, makePort({id: 'port-1'}));
    });

    expect(result.current.state).toEqual({
      componentSystemId,
      message: 'module lookup failed',
      portSystemId: 'port-1',
      status: 'error',
    });
    expect(mockShowToast).not.toHaveBeenCalled();
  });

  it('a stage-B failure with no message falls back to a default error message', async () => {
    const links = [
      {
        link: {
          destinationPortSystemId: 'p-2',
          destinationSystemId: 'mod-B',
          sourcePortSystemId: 'p-1',
          sourceSystemId: componentSystemId,
          systemId: 'link-1',
        },
        usecases: [],
      },
    ];
    mockGetSpfModuleDataLinksWithUsecases.mockResolvedValue({
      data: links,
      success: true,
    });
    mockGetModulesBySystemIds.mockResolvedValue({issues: []});

    const {result} = renderHook(() => usePortConnectionsInfo(projectId));
    await act(async () => {
      result.current.open(componentSystemId, makePort({id: 'port-1'}));
    });

    if (result.current.state.status === 'error') {
      expect(result.current.state.message).toBe('Failed to load module info');
    } else {
      throw new Error('expected status to be error');
    }
  });
});

describe('usePortConnectionsInfo — race guard', () => {
  const projectId = 'project-1';
  const componentSystemId = 'component-1';

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('discards a stale stage-A result once a second open() has superseded it', async () => {
    const first = createDeferred<{data: unknown[]; success: true}>();
    const second = createDeferred<{data: unknown[]; success: true}>();
    mockGetSpfModuleDataLinksWithUsecases
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    mockGetModulesBySystemIds.mockResolvedValue({data: [], success: true});

    const {result} = renderHook(() => usePortConnectionsInfo(projectId));
    act(() => {
      result.current.open(componentSystemId, makePort({id: 'port-1'}));
    });
    act(() => {
      result.current.open(componentSystemId, makePort({id: 'port-2'}));
    });

    await act(async () => {
      first.resolve({data: [], success: true});
      await Promise.resolve();
    });
    // The stale first request's stage-A resolution must not move state
    // away from the second, still-in-flight request's port.
    expect(result.current.state).toMatchObject({portSystemId: 'port-2'});

    await act(async () => {
      second.resolve({data: [], success: true});
      await Promise.resolve();
    });
    expect(result.current.state.status).toBe('ready');
    if (result.current.state.status === 'ready') {
      expect(result.current.state.portSystemId).toBe('port-2');
    }
  });

  it('discards a stale stage-B result once a second open() has superseded it', async () => {
    mockGetSpfModuleDataLinksWithUsecases.mockResolvedValue({
      data: [],
      success: true,
    });
    const firstModules = createDeferred<{data: unknown[]; success: true}>();
    const secondModules = createDeferred<{data: unknown[]; success: true}>();
    mockGetModulesBySystemIds
      .mockReturnValueOnce(firstModules.promise)
      .mockReturnValueOnce(secondModules.promise);

    const {result} = renderHook(() => usePortConnectionsInfo(projectId));
    await act(async () => {
      result.current.open(componentSystemId, makePort({id: 'port-1'}));
      await Promise.resolve();
    });
    await act(async () => {
      result.current.open(componentSystemId, makePort({id: 'port-2'}));
      await Promise.resolve();
    });

    await act(async () => {
      firstModules.resolve({data: [], success: true});
      await Promise.resolve();
    });
    expect(result.current.state.status).not.toBe('ready');

    await act(async () => {
      secondModules.resolve({data: [], success: true});
      await Promise.resolve();
    });
    expect(result.current.state.status).toBe('ready');
    if (result.current.state.status === 'ready') {
      expect(result.current.state.portSystemId).toBe('port-2');
    }
  });

  it('close() discards a stale in-flight open() result', async () => {
    const deferred = createDeferred<{data: unknown[]; success: true}>();
    mockGetSpfModuleDataLinksWithUsecases.mockReturnValueOnce(deferred.promise);

    const {result} = renderHook(() => usePortConnectionsInfo(projectId));
    act(() => {
      result.current.open(componentSystemId, makePort({id: 'port-1'}));
    });
    act(() => {
      result.current.close();
    });

    await act(async () => {
      deferred.resolve({data: [], success: true});
      await Promise.resolve();
    });

    expect(result.current.state).toEqual({status: 'closed'});
  });
});
