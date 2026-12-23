/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

/**
 * Covers subsystem mutations with the complete Edit Session prerequisites in
 * place. The SGKV-related mocks keep session setup valid without making this
 * suite responsible for SGKV behavior itself.
 */
jest.mock('~shared/lib/logger');
jest.mock('~shared/controls/global-toaster', () => ({
  showToast: jest.fn(),
}));
jest.mock('~entities/subsystems', () => ({
  createSubsystem: jest.fn(),
  deleteSubsystem: jest.fn(),
  moveSubsystemComponents: jest.fn(),
  patchSubsystem: jest.fn(),
}));
jest.mock('~entities/usecases', () => ({
  getSubgraphsByIds: jest.fn(),
  getUsecaseComponents: jest.fn(),
  toControlLinkType: jest.requireActual(
    '~entities/usecases/model/usecase-component.dto',
  ).toControlLinkType,
}));
jest.mock('~entities/edit-session', () => ({
  endSession: jest.fn(),
  startSession: jest.fn(),
}));
jest.mock('~entities/project/api/projects-api', () => ({
  getProjectById: jest.fn(),
}));
jest.mock('~entities/key-definitions/api/key-definition-api', () => ({
  getAllKeyDefinitions: jest.fn(),
}));
jest.mock('~shared/store/project-store-registry', () => ({
  projectStoreRegistry: {
    get: jest.fn(() => ({
      getState: () => ({
        releaseExclusiveMode: jest.fn(),
        setActiveExclusiveMode: jest.fn(() => true),
        setEditModeState: jest.fn(),
      }),
    })),
  },
}));

import {createStore, type StoreApi} from 'zustand';

import {endSession, startSession} from '~entities/edit-session';
import {getAllKeyDefinitions} from '~entities/key-definitions/api/key-definition-api';
import {
  createSubsystem,
  deleteSubsystem as deleteSubsystemApi,
  moveSubsystemComponents,
  patchSubsystem,
  type NormalizedMoveSubsystemComponentsResponseDto,
} from '~entities/subsystems';
import {
  canMoveToSubsystem,
  createSubsystemOperations,
} from '~features/graph-designer/lib/subsystem-operations';
import {
  createEditSessionSlice,
  type EditSessionSlice,
} from '~features/graph-designer/model/edit-session-slice';
import {
  createGraphDataSlice,
  type GraphDataSlice,
  type ModuleInstance,
  type Subgraph,
  type Subsystem,
} from '~features/graph-designer/model/graph-data-slice';
import type {GraphDesignerStore} from '~features/graph-designer/model/graph-designer-store';
import {
  createModuleListSlice,
  type ModuleListSlice,
} from '~features/graph-designer/model/module-list-slice';
import {showToast} from '~shared/controls/global-toaster';

import {makeDataLinkDto} from '../test-utils/component-dto-fixtures';

const mockCreateSubsystem = jest.mocked(createSubsystem);
const mockDeleteSubsystemApi = jest.mocked(deleteSubsystemApi);
const mockGetAllKeyDefinitions = jest.mocked(getAllKeyDefinitions);
const mockMoveSubsystemComponents = jest.mocked(moveSubsystemComponents);
const mockPatchSubsystem = jest.mocked(patchSubsystem);
const mockShowToast = jest.mocked(showToast);
const mockEndSession = jest.mocked(endSession);
const mockStartSession = jest.mocked(startSession);

type TestStore = GraphDataSlice & ModuleListSlice & EditSessionSlice;

const EMPTY_MOVE_RESPONSE: NormalizedMoveSubsystemComponentsResponseDto = {
  addedControlLinks: [],
  addedDataLinks: [],
  removedControlLinks: [],
  removedDataLinks: [],
  subsystemPortChanges: [],
  updatedModules: [],
  updatedSubsystems: [],
};

function moveResponseWithModules(
  moduleSystemIds: string[],
  parentSystemId?: string,
): NormalizedMoveSubsystemComponentsResponseDto {
  return {
    ...EMPTY_MOVE_RESPONSE,
    updatedModules: moduleSystemIds.map((systemId) => ({
      parentSystemId,
      systemId,
    })),
  };
}

function makeSubgraphModule(
  systemId = 'mod-1',
  subgraphSystemId = 'sg-1',
): ModuleInstance {
  return makeModuleInstance({subgraphSystemId, systemId});
}

function moveResponseWithSubsystems(
  subsystemSystemIds: string[],
  parentSystemId?: string,
): NormalizedMoveSubsystemComponentsResponseDto {
  return {
    ...EMPTY_MOVE_RESPONSE,
    updatedSubsystems: subsystemSystemIds.map((systemId) => ({
      parentSystemId,
      systemId,
    })),
  };
}

function makeEmptyGraphData(): TestStore['graphData'] {
  return {
    connections: [],
    containers: {},
    moduleInstances: {},
    selectedUsecases: [],
    subgraphs: {},
    subsystems: {},
  };
}

function makeSubgraph(overrides: Partial<Subgraph> = {}): Subgraph {
  return {
    containers: [],
    subgraphName: 'Subgraph 1',
    subgraphSystemId: 'sg-1',
    subgraphType: '',
    ...overrides,
  };
}

function makeModuleInstance(
  overrides: Partial<ModuleInstance> = {},
): ModuleInstance {
  return {
    containerSystemId: 'container-1',
    displayName: 'Module',
    inputPorts: [],
    moduleId: 'module-def-1',
    moduleName: 'Module',
    moduleType: '',
    outputPorts: [],
    position: {x: 0, y: 0},
    subgraphSystemId: 'sg-1',
    systemId: 'mod-1',
    ...overrides,
  };
}

function makeSubsystem(overrides: Partial<Subsystem> = {}): Subsystem {
  return {
    childSubsystemIds: [],
    controlPorts: [],
    dataPorts: [],
    subgraphs: [],
    subsystemId: 'ss-1',
    subsystemName: 'SS1',
    ...overrides,
  };
}

function makeTestStore(projectId = 'proj-ss-ops-1') {
  const store = createStore<TestStore>((set, get) => ({
    ...createGraphDataSlice(set, get, projectId),
    ...createModuleListSlice(set, get, projectId),
    ...createEditSessionSlice(set, get, projectId),
  }));
  store.setState({graphData: makeEmptyGraphData()});

  const subsystemOperations = createSubsystemOperations(
    store.setState,
    projectId,
  );
  const get = store.getState as unknown as () => GraphDesignerStore;

  return {get, store, subsystemOperations};
}

async function enterEditMode(store: StoreApi<TestStore>): Promise<void> {
  const entered = await store.getState().enterEditMode();
  expect(entered).toBe(true);
}

beforeEach(() => {
  mockGetAllKeyDefinitions.mockResolvedValue({
    data: [],
    message: undefined as never,
    success: true,
  });
  mockCreateSubsystem.mockReset();
  mockDeleteSubsystemApi.mockReset();
  mockMoveSubsystemComponents.mockReset();
  mockPatchSubsystem.mockReset();
  mockShowToast.mockClear();
  mockEndSession.mockResolvedValue({
    data: {
      projectId: 'proj-subsystem-ops-1',
      sessionMode: 'READONLY',
      summary: 'ok',
    },
  });
  mockStartSession.mockResolvedValue({
    data: {
      projectId: 'proj-ss-ops-1',
      sessionMode: 'DESIGNER',
      summary: 'ok',
    },
    message: 'ok',
    success: true,
  });
});

describe('canMoveToSubsystem', () => {
  it('rejects moving a subsystem into itself', () => {
    expect(canMoveToSubsystem('ss-1', 'ss-1')).toBe(false);
  });

  it('allows moving a different node into a subsystem', () => {
    expect(canMoveToSubsystem('sg-1', 'ss-1')).toBe(true);
    expect(canMoveToSubsystem('ss-2', 'ss-1')).toBe(true);
  });
});

describe('createSubsystemOperations - moveToSubsystem existing destination', () => {
  it('moves a subgraph into the destination subsystem', async () => {
    const {get, store, subsystemOperations} = makeTestStore();
    store.setState({
      graphData: {
        ...makeEmptyGraphData(),
        moduleInstances: {'mod-1': makeSubgraphModule()},
        subgraphs: {'sg-1': makeSubgraph()},
        subsystems: {'ss-1': makeSubsystem()},
      },
    });
    await enterEditMode(store);
    mockMoveSubsystemComponents.mockResolvedValueOnce({
      data: moveResponseWithModules(['mod-1'], 'ss-1'),
      message: 'ok',
      success: true,
    });

    const ok = await subsystemOperations.moveToSubsystem(get, 'sg-1', {
      subsystemId: 'ss-1',
    });

    expect(ok).toBe(true);
    expect(mockMoveSubsystemComponents).toHaveBeenCalledWith('proj-ss-ops-1', {
      subgraphSystemIds: ['sg-1'],
      targetSubsystemSystemId: 'ss-1',
    });
    expect(store.getState().graphData!.subsystems['ss-1'].subgraphs).toEqual([
      'sg-1',
    ]);
    expect(store.getState().isDirty).toBe(true);
  });

  it('rejects an EC control link returned by a subsystem move', async () => {
    const {get, store, subsystemOperations} = makeTestStore();
    store.setState({
      graphData: {
        ...makeEmptyGraphData(),
        moduleInstances: {'mod-1': makeSubgraphModule()},
        subgraphs: {'sg-1': makeSubgraph()},
        subsystems: {'ss-1': makeSubsystem()},
      },
    });
    await enterEditMode(store);
    mockMoveSubsystemComponents.mockResolvedValueOnce({
      data: {
        ...moveResponseWithModules(['mod-1'], 'ss-1'),
        addedControlLinks: [
          {
            destinationPortSystemId: 'control-in',
            destinationSystemId: 'ss-1',
            linkType: 'EC',
            sourcePortSystemId: 'control-out',
            sourceSystemId: 'mod-1',
            systemId: 'invalid-control-link',
          },
        ],
      },
      message: 'ok',
      success: true,
    });

    const graphDataBeforeMove = store.getState().graphData;
    await expect(
      subsystemOperations.moveToSubsystem(get, 'sg-1', {
        subsystemId: 'ss-1',
      }),
    ).rejects.toThrow('EC link type is only valid for data links');
    expect(store.getState().graphData).toBe(graphDataBeforeMove);
    expect(store.getState().isDirty).toBe(false);
    expect(store.getState().isRoutingDirty).toBe(false);
  });

  it('does not move request ids that are absent from the response', async () => {
    const {get, store, subsystemOperations} = makeTestStore();
    store.setState({
      graphData: {
        ...makeEmptyGraphData(),
        moduleInstances: {'mod-1': makeSubgraphModule()},
        subgraphs: {
          'sg-1': makeSubgraph({subgraphSystemId: 'sg-1'}),
          'sg-2': makeSubgraph({subgraphSystemId: 'sg-2'}),
        },
        subsystems: {
          'ss-1': makeSubsystem(),
          'ss-source': makeSubsystem({
            subgraphs: ['sg-1', 'sg-2'],
            subsystemId: 'ss-source',
            subsystemName: 'Source',
          }),
        },
      },
    });
    await enterEditMode(store);
    mockMoveSubsystemComponents.mockResolvedValueOnce({
      data: moveResponseWithModules(['mod-1'], 'ss-1'),
      message: 'partial',
      success: true,
      warnings: ['sg-2 was not moved'],
    });

    const ok = await subsystemOperations.moveToSubsystem(get, 'sg-2', {
      subsystemId: 'ss-1',
    });

    expect(ok).toBe(true);
    expect(store.getState().graphData!.subsystems['ss-1'].subgraphs).toEqual([
      'sg-1',
    ]);
    expect(
      store.getState().graphData!.subsystems['ss-source'].subgraphs,
    ).toEqual(['sg-2']);
  });

  it('uses returned parents for subgraphs and subsystems instead of the destination', async () => {
    const {get, store, subsystemOperations} = makeTestStore();
    store.setState({
      graphData: {
        ...makeEmptyGraphData(),
        moduleInstances: {'mod-1': makeSubgraphModule()},
        subgraphs: {'sg-1': makeSubgraph()},
        subsystems: {
          'ss-child': makeSubsystem({
            parentSubsystemId: 'ss-source',
            subsystemId: 'ss-child',
          }),
          'ss-requested': makeSubsystem({subsystemId: 'ss-requested'}),
          'ss-returned': makeSubsystem({subsystemId: 'ss-returned'}),
          'ss-source': makeSubsystem({
            childSubsystemIds: ['ss-child'],
            subgraphs: ['sg-1'],
            subsystemId: 'ss-source',
          }),
        },
      },
    });
    await enterEditMode(store);
    mockMoveSubsystemComponents.mockResolvedValueOnce({
      data: {
        ...moveResponseWithModules(['mod-1'], 'ss-returned'),
        updatedSubsystems: moveResponseWithSubsystems(
          ['ss-child'],
          'ss-returned',
        ).updatedSubsystems,
      },
    });

    await subsystemOperations.moveToSubsystem(get, 'sg-1', {
      subsystemId: 'ss-requested',
    });

    const {subsystems} = store.getState().graphData!;
    expect(subsystems['ss-source'].subgraphs).toEqual([]);
    expect(subsystems['ss-source'].childSubsystemIds).toEqual([]);
    expect(subsystems['ss-requested'].subgraphs).toEqual([]);
    expect(subsystems['ss-requested'].childSubsystemIds).toEqual([]);
    expect(subsystems['ss-returned'].subgraphs).toEqual(['sg-1']);
    expect(subsystems['ss-returned'].childSubsystemIds).toEqual(['ss-child']);
    expect(subsystems['ss-child'].parentSubsystemId).toBe('ss-returned');
  });

  it('clears returned root parents while preserving components absent from the response', async () => {
    const {get, store, subsystemOperations} = makeTestStore();
    store.setState({
      graphData: {
        ...makeEmptyGraphData(),
        moduleInstances: {'mod-1': makeSubgraphModule()},
        subgraphs: {'sg-1': makeSubgraph()},
        subsystems: {
          'ss-child': makeSubsystem({
            parentSubsystemId: 'ss-source',
            subsystemId: 'ss-child',
          }),
          'ss-kept': makeSubsystem({
            parentSubsystemId: 'ss-source',
            subsystemId: 'ss-kept',
          }),
          'ss-requested': makeSubsystem({subsystemId: 'ss-requested'}),
          'ss-source': makeSubsystem({
            childSubsystemIds: ['ss-child', 'ss-kept'],
            subgraphs: ['sg-1'],
            subsystemId: 'ss-source',
          }),
        },
      },
    });
    await enterEditMode(store);
    mockMoveSubsystemComponents.mockResolvedValueOnce({
      data: {
        ...moveResponseWithModules(['mod-1']),
        updatedSubsystems: moveResponseWithSubsystems(['ss-child'])
          .updatedSubsystems,
      },
    });

    await subsystemOperations.moveToSubsystem(get, 'ss-child', {
      subsystemId: 'ss-requested',
    });

    const {subsystems} = store.getState().graphData!;
    expect(subsystems['ss-source'].subgraphs).toEqual([]);
    expect(subsystems['ss-source'].childSubsystemIds).toEqual(['ss-kept']);
    expect(subsystems['ss-requested'].subgraphs).toEqual([]);
    expect(subsystems['ss-requested'].childSubsystemIds).toEqual([]);
    expect(subsystems['ss-child'].parentSubsystemId).toBeUndefined();
    expect(subsystems['ss-kept'].parentSubsystemId).toBe('ss-source');
  });

  it('rejects a self-nesting move without calling the backend', async () => {
    const {get, store, subsystemOperations} = makeTestStore();
    await enterEditMode(store);

    const ok = await subsystemOperations.moveToSubsystem(get, 'ss-1', {
      subsystemId: 'ss-1',
    });

    expect(ok).toBe(false);
    expect(mockMoveSubsystemComponents).not.toHaveBeenCalled();
  });
});

describe('createSubsystemOperations - moveToSubsystem new destination', () => {
  it('creates the subsystem then moves the node in', async () => {
    const {get, store, subsystemOperations} = makeTestStore();
    store.setState({
      graphData: {
        ...makeEmptyGraphData(),
        moduleInstances: {'mod-1': makeSubgraphModule()},
        subgraphs: {'sg-1': makeSubgraph()},
      },
    });
    await enterEditMode(store);
    mockCreateSubsystem.mockResolvedValueOnce({
      data: {
        name: 'New SS',
        naturalId: 101,
        systemId: 'ss-new',
      },
      message: 'ok',
      success: true,
    });
    mockMoveSubsystemComponents.mockResolvedValueOnce({
      data: moveResponseWithModules(['mod-1'], 'ss-new'),
      message: 'ok',
      success: true,
    });

    const ok = await subsystemOperations.moveToSubsystem(get, 'sg-1', {
      createNew: true,
    });

    expect(ok).toBe(true);
    expect(mockCreateSubsystem).toHaveBeenCalledWith('proj-ss-ops-1', {});
    expect(mockMoveSubsystemComponents).toHaveBeenCalledWith('proj-ss-ops-1', {
      subgraphSystemIds: ['sg-1'],
      targetSubsystemSystemId: 'ss-new',
    });
    expect(store.getState().graphData!.subsystems['ss-new']).toEqual({
      childSubsystemIds: [],
      controlPorts: [],
      dataPorts: [],
      naturalId: 101,
      parentSubsystemId: undefined,
      subgraphs: ['sg-1'],
      subsystemId: 'ss-new',
      subsystemName: 'New SS',
    });
  });

  it('creates the new subsystem inside the subsystem containing the subgraph', async () => {
    const {get, store, subsystemOperations} = makeTestStore();
    store.setState({
      graphData: {
        ...makeEmptyGraphData(),
        moduleInstances: {'mod-1': makeSubgraphModule()},
        subgraphs: {'sg-1': makeSubgraph()},
        subsystems: {
          'ss-1': makeSubsystem({
            parentSubsystemId: 'ss-parent',
            subgraphs: ['sg-1'],
          }),
          'ss-parent': makeSubsystem({
            childSubsystemIds: ['ss-1'],
            subsystemId: 'ss-parent',
          }),
        },
      },
    });
    await enterEditMode(store);
    mockCreateSubsystem.mockResolvedValueOnce({
      data: {
        name: 'New SS',
        naturalId: 101,
        parentSystemId: 'ss-1',
        systemId: 'ss-new',
      },
      message: 'ok',
      success: true,
    });
    mockMoveSubsystemComponents.mockResolvedValueOnce({
      data: moveResponseWithModules(['mod-1'], 'ss-new'),
      message: 'ok',
      success: true,
    });

    await subsystemOperations.moveToSubsystem(get, 'sg-1', {createNew: true});

    // No name is sent, so the backend generates one.
    expect(mockCreateSubsystem).toHaveBeenCalledWith('proj-ss-ops-1', {
      parentSystemId: 'ss-1',
    });
    expect(
      store.getState().graphData!.subsystems['ss-1'].childSubsystemIds,
    ).toContain('ss-new');
  });

  it('leaves the created subsystem when the follow-up move fails', async () => {
    const {get, store, subsystemOperations} = makeTestStore();
    store.setState({
      graphData: {
        ...makeEmptyGraphData(),
        moduleInstances: {'mod-1': makeSubgraphModule()},
        subgraphs: {'sg-1': makeSubgraph()},
      },
    });
    await enterEditMode(store);
    mockCreateSubsystem.mockResolvedValueOnce({
      data: {
        name: 'New SS',
        naturalId: 101,
        systemId: 'ss-new',
      },
      message: 'ok',
      success: true,
    });
    mockMoveSubsystemComponents.mockResolvedValueOnce({
      issues: [{code: 'MOVE_FAILED', message: 'boom', severity: 'ERROR'}],
    });

    const ok = await subsystemOperations.moveToSubsystem(get, 'sg-1', {
      createNew: true,
    });

    expect(ok).toBe(false);
    expect(mockShowToast).toHaveBeenCalledWith('boom', 'danger');
    expect(store.getState().graphData!.subsystems['ss-new']).toBeDefined();
    expect(store.getState().isDirty).toBe(true);
  });
});

describe('createSubsystemOperations - removeFromSubsystem', () => {
  it('moves the node to the source subsystem parent', async () => {
    const {get, store, subsystemOperations} = makeTestStore();
    store.setState({
      graphData: {
        ...makeEmptyGraphData(),
        moduleInstances: {'mod-1': makeSubgraphModule()},
        subgraphs: {'sg-1': makeSubgraph()},
        subsystems: {
          'ss-1': makeSubsystem({
            parentSubsystemId: 'ss-parent',
            subgraphs: ['sg-1'],
          }),
          'ss-parent': makeSubsystem({
            subsystemId: 'ss-parent',
            subsystemName: 'Parent',
          }),
        },
      },
    });
    await enterEditMode(store);
    mockMoveSubsystemComponents.mockResolvedValueOnce({
      data: moveResponseWithModules(['mod-1'], 'ss-parent'),
      message: 'ok',
      success: true,
    });

    const ok = await subsystemOperations.removeFromSubsystem(
      get,
      'sg-1',
      'ss-1',
    );

    expect(ok).toBe(true);
    expect(mockMoveSubsystemComponents).toHaveBeenCalledWith('proj-ss-ops-1', {
      subgraphSystemIds: ['sg-1'],
      targetSubsystemSystemId: 'ss-parent',
    });
    expect(store.getState().graphData!.subsystems['ss-1'].subgraphs).toEqual(
      [],
    );
    expect(
      store.getState().graphData!.subsystems['ss-parent'].subgraphs,
    ).toEqual(['sg-1']);
  });
});

describe('createSubsystemOperations - deleteSubsystem', () => {
  it('removes the subsystem from graphData on success', async () => {
    const {get, store, subsystemOperations} = makeTestStore();
    store.setState({
      graphData: {
        ...makeEmptyGraphData(),
        subsystems: {'ss-1': makeSubsystem()},
      },
    });
    await enterEditMode(store);
    mockDeleteSubsystemApi.mockResolvedValueOnce({
      data: {
        name: 'SS1',
        naturalId: 1,
        systemId: 'ss-1',
      },
      message: 'ok',
      success: true,
    });

    const ok = await subsystemOperations.deleteSubsystem(get, 'ss-1');

    expect(ok).toBe(true);
    expect(store.getState().graphData!.subsystems['ss-1']).toBeUndefined();
    expect(store.getState().isDirty).toBe(true);
  });

  it('removes the deleted subsystem id from parent childSubsystemIds', async () => {
    const {get, store, subsystemOperations} = makeTestStore();
    store.setState({
      graphData: {
        ...makeEmptyGraphData(),
        subsystems: {
          'ss-child': makeSubsystem({
            parentSubsystemId: 'ss-parent',
            subsystemId: 'ss-child',
            subsystemName: 'Child',
          }),
          'ss-parent': makeSubsystem({
            childSubsystemIds: ['ss-child', 'ss-sibling'],
            subsystemId: 'ss-parent',
            subsystemName: 'Parent',
          }),
          'ss-sibling': makeSubsystem({
            parentSubsystemId: 'ss-parent',
            subsystemId: 'ss-sibling',
            subsystemName: 'Sibling',
          }),
        },
      },
    });
    await enterEditMode(store);
    mockDeleteSubsystemApi.mockResolvedValueOnce({
      data: {
        name: 'Child',
        naturalId: 2,
        parentSystemId: 'ss-parent',
        systemId: 'ss-child',
      },
      message: 'ok',
      success: true,
    });

    const ok = await subsystemOperations.deleteSubsystem(get, 'ss-child');

    expect(ok).toBe(true);
    expect(
      store.getState().graphData!.subsystems['ss-parent'].childSubsystemIds,
    ).toEqual(['ss-sibling']);
    expect(
      store.getState().graphData!.subsystems['ss-sibling'].parentSubsystemId,
    ).toBe('ss-parent');
  });

  it('toasts and makes no state change when the backend rejects deletion', async () => {
    const {get, store, subsystemOperations} = makeTestStore();
    store.setState({
      graphData: {
        ...makeEmptyGraphData(),
        subsystems: {'ss-1': makeSubsystem({subgraphs: ['sg-1']})},
      },
    });
    await enterEditMode(store);
    mockDeleteSubsystemApi.mockResolvedValueOnce({
      issues: [
        {
          code: 'NOT_EMPTY',
          message: 'Subsystem is not empty',
          severity: 'ERROR',
        },
      ],
    });

    const ok = await subsystemOperations.deleteSubsystem(get, 'ss-1');

    expect(ok).toBe(false);
    expect(mockShowToast).toHaveBeenCalledWith(
      'Subsystem is not empty',
      'danger',
    );
    expect(store.getState().graphData!.subsystems['ss-1']).toBeDefined();
  });

  it('deleteSubsystemInner suppresses the failure toast when requested', async () => {
    const {get, subsystemOperations} = makeTestStore();
    mockDeleteSubsystemApi.mockResolvedValueOnce({
      message: 'boom',
      success: false,
    });

    const ok = await subsystemOperations.deleteSubsystemInner(get, 'ss-1', {
      suppressToast: true,
    });

    expect(ok).toBe(false);
    expect(mockShowToast).not.toHaveBeenCalled();
  });
});

describe('createSubsystemOperations - renameSubsystemNode', () => {
  it('writes only subsystemName, leaving membership and ports unchanged', async () => {
    const {get, store, subsystemOperations} = makeTestStore();
    store.setState({
      graphData: {
        ...makeEmptyGraphData(),
        subsystems: {
          'ss-1': makeSubsystem({
            childSubsystemIds: ['ss-2'],
            subgraphs: ['sg-1'],
            subsystemName: 'Old',
          }),
        },
      },
    });
    await enterEditMode(store);
    mockPatchSubsystem.mockResolvedValueOnce({
      data: {
        controlPorts: [],
        dataPorts: [],
        filteredKeys: [],
        name: 'New',
        naturalId: 1,
        systemId: 'ss-1',
      },
      message: 'ok',
      success: true,
    });

    await subsystemOperations.renameSubsystemNode(get, 'ss-1', 'New');

    const ss = store.getState().graphData!.subsystems['ss-1'];
    expect(ss.subsystemName).toBe('New');
    expect(ss.subgraphs).toEqual(['sg-1']);
    expect(ss.childSubsystemIds).toEqual(['ss-2']);
    expect(store.getState().isDirty).toBe(true);
  });
});

describe('createSubsystemOperations - expandSubsystem', () => {
  it('moves every child out then deletes the subsystem shell', async () => {
    const {get, store, subsystemOperations} = makeTestStore();
    store.setState({
      graphData: {
        ...makeEmptyGraphData(),
        moduleInstances: {'mod-1': makeSubgraphModule()},
        subgraphs: {'sg-1': makeSubgraph()},
        subsystems: {
          'ss-1': makeSubsystem({
            childSubsystemIds: ['ss-2'],
            parentSubsystemId: 'ss-parent',
            subgraphs: ['sg-1'],
          }),
          'ss-2': makeSubsystem({
            subsystemId: 'ss-2',
            subsystemName: 'Child',
          }),
          'ss-parent': makeSubsystem({
            subsystemId: 'ss-parent',
            subsystemName: 'Parent',
          }),
        },
      },
    });
    await enterEditMode(store);
    mockMoveSubsystemComponents.mockResolvedValueOnce({
      data: {
        ...moveResponseWithModules(['mod-1'], 'ss-parent'),
        updatedSubsystems: moveResponseWithSubsystems(['ss-2'], 'ss-parent')
          .updatedSubsystems,
      },
      message: 'ok',
      success: true,
    });
    mockDeleteSubsystemApi.mockResolvedValueOnce({
      data: {
        name: 'SS1',
        naturalId: 1,
        systemId: 'ss-1',
      },
      message: 'ok',
      success: true,
    });

    const ok = await subsystemOperations.expandSubsystem(get, 'ss-1');

    expect(ok).toBe(true);
    expect(mockMoveSubsystemComponents).toHaveBeenCalledWith('proj-ss-ops-1', {
      subgraphSystemIds: ['sg-1'],
      subsystemSystemIds: ['ss-2'],
      targetSubsystemSystemId: 'ss-parent',
    });
    expect(mockDeleteSubsystemApi).toHaveBeenCalledWith(
      'proj-ss-ops-1',
      'ss-1',
    );
    expect(store.getState().graphData!.subsystems['ss-1']).toBeUndefined();
  });

  it('leaves promoted children when the final delete fails', async () => {
    const {get, store, subsystemOperations} = makeTestStore();
    store.setState({
      graphData: {
        ...makeEmptyGraphData(),
        moduleInstances: {'mod-1': makeSubgraphModule()},
        subgraphs: {'sg-1': makeSubgraph()},
        subsystems: {'ss-1': makeSubsystem({subgraphs: ['sg-1']})},
      },
    });
    await enterEditMode(store);
    mockMoveSubsystemComponents.mockResolvedValueOnce({
      data: moveResponseWithModules(['mod-1']),
      message: 'ok',
      success: true,
    });
    mockDeleteSubsystemApi.mockResolvedValueOnce({
      message: 'boom',
      success: false,
    });

    const ok = await subsystemOperations.expandSubsystem(get, 'ss-1');

    expect(ok).toBe(false);
    expect(store.getState().graphData!.subsystems['ss-1'].subgraphs).toEqual(
      [],
    );
  });
});

describe('createSubsystemOperations - move response adapter', () => {
  it('adjusts surviving module port counts for added and removed links', async () => {
    const {get, store, subsystemOperations} = makeTestStore();
    store.setState({
      graphData: {
        ...makeEmptyGraphData(),
        connections: [
          {
            destinationPortSystemId: 'in-d',
            destinationSystemId: 'mod-d',
            linkKind: 'data',
            linkType: 'NORMAL',
            sourcePortSystemId: 'out-c',
            sourceSystemId: 'mod-c',
            systemId: 'remove-data-link',
          },
        ],
        moduleInstances: {
          'mod-a': makeModuleInstance({
            outputPorts: [
              {
                activeLinks: 0,
                direction: 'output',
                isStatic: false,
                portId: 'data-out',
                portName: 'data-out',
                portSystemId: 'data-out',
                portType: 'data',
                totalLinksAtPort: 0,
              },
            ],
            systemId: 'mod-a',
          }),
          'mod-b': makeModuleInstance({
            inputPorts: [
              {
                activeLinks: 0,
                direction: 'input',
                isStatic: false,
                portId: 'data-in',
                portName: 'data-in',
                portSystemId: 'data-in',
                portType: 'data',
                totalLinksAtPort: 0,
              },
            ],
            systemId: 'mod-b',
          }),
          'mod-c': makeModuleInstance({
            outputPorts: [
              {
                activeLinks: 1,
                direction: 'output',
                isStatic: false,
                portId: 'out-c',
                portName: 'out-c',
                portSystemId: 'out-c',
                portType: 'data',
                totalLinksAtPort: 1,
              },
            ],
            systemId: 'mod-c',
          }),
          'mod-d': makeModuleInstance({
            inputPorts: [
              {
                activeLinks: 1,
                direction: 'input',
                isStatic: false,
                portId: 'in-d',
                portName: 'in-d',
                portSystemId: 'in-d',
                portType: 'data',
                totalLinksAtPort: 1,
              },
            ],
            systemId: 'mod-d',
          }),
        },
        subgraphs: {'sg-1': makeSubgraph()},
        subsystems: {'ss-1': makeSubsystem()},
      },
    });
    await enterEditMode(store);
    mockMoveSubsystemComponents.mockResolvedValueOnce({
      data: {
        ...moveResponseWithModules(['mod-a'], 'ss-1'),
        addedDataLinks: [
          {
            destinationPortSystemId: 'data-in',
            destinationSystemId: 'mod-b',
            linkType: 'NORMAL',
            sourcePortSystemId: 'data-out',
            sourceSystemId: 'mod-a',
            systemId: 'add-data-link',
          },
        ],
        removedDataLinks: ['remove-data-link'],
      },
      message: 'ok',
      success: true,
    });

    await subsystemOperations.moveToSubsystem(get, 'sg-1', {
      subsystemId: 'ss-1',
    });

    const modules = store.getState().graphData!.moduleInstances;
    expect(modules['mod-a'].outputPorts[0].totalLinksAtPort).toBe(1);
    expect(modules['mod-b'].inputPorts[0].totalLinksAtPort).toBe(1);
    expect(modules['mod-c'].outputPorts[0].totalLinksAtPort).toBe(0);
    expect(modules['mod-d'].inputPorts[0].totalLinksAtPort).toBe(0);
    expect(modules['mod-a'].outputPorts[0].activeLinks).toBe(1);
    expect(modules['mod-b'].inputPorts[0].activeLinks).toBe(1);
    expect(modules['mod-c'].outputPorts[0].activeLinks).toBe(0);
    expect(modules['mod-d'].inputPorts[0].activeLinks).toBe(0);
  });

  it('updates added and removed links without touching unrelated connections', async () => {
    const {get, store, subsystemOperations} = makeTestStore();
    store.setState({
      graphData: {
        ...makeEmptyGraphData(),
        connections: [
          {
            destinationPortSystemId: 'in-b',
            destinationSystemId: 'mod-b',
            linkKind: 'data',
            linkType: 'NORMAL',
            sourcePortSystemId: 'out-a',
            sourceSystemId: 'mod-a',
            systemId: 'keep-link',
          },
          {
            destinationPortSystemId: 'in-d',
            destinationSystemId: 'mod-d',
            linkKind: 'data',
            linkType: 'NORMAL',
            sourcePortSystemId: 'out-c',
            sourceSystemId: 'mod-c',
            systemId: 'remove-data-link',
          },
        ],
        moduleInstances: {'mod-a': makeSubgraphModule('mod-a')},
        subgraphs: {'sg-1': makeSubgraph()},
        subsystems: {'ss-1': makeSubsystem()},
      },
    });
    await enterEditMode(store);
    store.setState({
      excludedLinks: [
        {
          destinationPortSystemId: 'in-d',
          destinationSystemId: 'mod-d',
          linkKind: 'data',
          linkType: 'NORMAL',
          sourcePortSystemId: 'out-c',
          sourceSystemId: 'mod-c',
          systemId: 'remove-data-link',
        },
        {
          destinationPortSystemId: 'in-f',
          destinationSystemId: 'mod-f',
          linkKind: 'data',
          linkType: 'NORMAL',
          sourcePortSystemId: 'out-e',
          sourceSystemId: 'mod-e',
          systemId: 'excluded-survivor',
        },
      ],
      pairLinksById: {
        'sg-1:sg-2': {
          controlLinks: [],
          dataLinks: [
            makeDataLinkDto({systemId: 'remove-data-link'}),
            makeDataLinkDto({systemId: 'pair-link-survivor'}),
          ],
          destinationSubgraphSystemId: 'sg-2',
          sourceSubgraphSystemId: 'sg-1',
        },
      },
    });
    mockMoveSubsystemComponents.mockResolvedValueOnce({
      data: {
        ...moveResponseWithModules(['mod-a'], 'ss-1'),
        addedControlLinks: [
          {
            destinationPortSystemId: 'ctrl-in',
            destinationSystemId: 'ss-1',
            linkType: 'NORMAL',
            sourcePortSystemId: 'ctrl-out',
            sourceSystemId: 'mod-a',
            systemId: 'add-control-link',
          },
        ],
        addedDataLinks: [
          {
            destinationPortSystemId: 'data-in',
            destinationSystemId: 'ss-1',
            linkType: 'NORMAL',
            sourcePortSystemId: 'data-out',
            sourceSystemId: 'mod-a',
            systemId: 'add-data-link',
          },
        ],
        removedDataLinks: ['remove-data-link'],
      },
      message: 'ok',
      success: true,
    });

    await subsystemOperations.moveToSubsystem(get, 'sg-1', {
      subsystemId: 'ss-1',
    });

    expect(store.getState().graphData!.connections).toEqual([
      {
        destinationPortSystemId: 'in-b',
        destinationSystemId: 'mod-b',
        linkKind: 'data',
        linkType: 'NORMAL',
        sourcePortSystemId: 'out-a',
        sourceSystemId: 'mod-a',
        systemId: 'keep-link',
      },
      {
        destinationPortSystemId: 'data-in',
        destinationSystemId: 'ss-1',
        linkKind: 'data',
        linkType: 'NORMAL',
        sourcePortSystemId: 'data-out',
        sourceSystemId: 'mod-a',
        systemId: 'add-data-link',
      },
      {
        destinationPortSystemId: 'ctrl-in',
        destinationSystemId: 'ss-1',
        linkKind: 'control',
        linkType: 'NORMAL',
        sourcePortSystemId: 'ctrl-out',
        sourceSystemId: 'mod-a',
        systemId: 'add-control-link',
      },
    ]);
    expect(store.getState().excludedLinks.map((l) => l.systemId)).toEqual([
      'excluded-survivor',
    ]);
    expect(
      store
        .getState()
        .pairLinksById['sg-1:sg-2']?.dataLinks.map((l) => l.systemId),
    ).toEqual(['pair-link-survivor']);
  });

  it('applies subsystem port additions and removals', async () => {
    const {get, store, subsystemOperations} = makeTestStore();
    store.setState({
      graphData: {
        ...makeEmptyGraphData(),
        moduleInstances: {'mod-1': makeSubgraphModule()},
        subgraphs: {'sg-1': makeSubgraph()},
        subsystems: {
          'ss-1': makeSubsystem({
            controlPorts: [
              {
                direction: 'input',
                portId: 'old-control',
                portName: 'old-control',
                portType: 'control',
              },
            ],
            dataPorts: [
              {
                direction: 'input',
                portId: 'old-data',
                portName: 'old-data',
                portType: 'data',
              },
            ],
          }),
        },
      },
    });
    await enterEditMode(store);
    mockMoveSubsystemComponents.mockResolvedValueOnce({
      data: {
        ...moveResponseWithModules(['mod-1'], 'ss-1'),
        subsystemPortChanges: [
          {
            addedControlPorts: [
              {
                name: 'new-control',
                portType: 'Dynamic',
                systemId: 'new-control',
              },
            ],
            addedDataPorts: [
              {
                name: 'new-data',
                portIoType: 'Output',
                portType: 'Dynamic',
                systemId: 'new-data',
              },
            ],
            removedControlPorts: ['old-control'],
            removedDataPorts: ['old-data'],
            systemId: 'ss-1',
          },
        ],
      },
      message: 'ok',
      success: true,
    });

    await subsystemOperations.moveToSubsystem(get, 'sg-1', {
      subsystemId: 'ss-1',
    });

    expect(store.getState().graphData!.subsystems['ss-1'].controlPorts).toEqual(
      [
        {
          direction: 'input',
          portId: 'new-control',
          portName: 'new-control',
          portType: 'control',
        },
      ],
    );
    expect(store.getState().graphData!.subsystems['ss-1'].dataPorts).toEqual([
      {
        direction: 'output',
        portId: 'new-data',
        portName: 'new-data',
        portType: 'data',
      },
    ]);
  });
});
