/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

/**
 * Covers subgraph mutations with the complete Edit Session prerequisites in
 * place. The SGKV-related mocks keep session setup valid so test failures
 * describe subgraph operations instead of missing edit-entry dependencies.
 */
jest.mock('~shared/lib/logger');
jest.mock('~shared/controls/global-toaster', () => ({
  showToast: jest.fn(),
}));
jest.mock('~entities/usecases', () => ({
  getSpfModuleControlLinksWithUsecases: jest.fn(),
  getSpfModuleDataLinksWithUsecases: jest.fn(),
  getSubgraphContents: jest.fn(),
  getSubgraphsByIds: jest.fn(),
  renameSubgraph: jest.fn(),
}));
jest.mock('~entities/spf-modules', () => ({
  deleteSpfModule: jest.fn(),
}));
jest.mock('~entities/containers', () => ({
  getContainersBySystemIds: jest.fn(),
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

import {createStore} from 'zustand';

import {getContainersBySystemIds} from '~entities/containers';
import {endSession, startSession} from '~entities/edit-session';
import {getAllKeyDefinitions} from '~entities/key-definitions/api/key-definition-api';
import {getProjectById} from '~entities/project/api/projects-api';
import {deleteSpfModule} from '~entities/spf-modules';
import type {SubgraphResponseDto} from '~entities/subgraph-definitions';
import {
  getSpfModuleControlLinksWithUsecases,
  getSpfModuleDataLinksWithUsecases,
  getSubgraphContents,
  getSubgraphsByIds,
  renameSubgraph,
} from '~entities/usecases';
import {
  createSubgraphOperations,
  parseSubgraphDropPayload,
} from '~features/graph-designer/lib/subgraph-operations';
import {
  createEditSessionSlice,
  type EditSessionSlice,
} from '~features/graph-designer/model/edit-session-slice';
import {
  createGraphDataSlice,
  type GraphDataSlice,
} from '~features/graph-designer/model/graph-data-slice';
import type {GraphDesignerStore} from '~features/graph-designer/model/graph-designer-store';
import {
  createModuleListSlice,
  type ModuleListSlice,
} from '~features/graph-designer/model/module-list-slice';
import type {SubgraphDefinition} from '~features/graph-designer/model/subgraph-list-slice';
import {showToast} from '~shared/controls/global-toaster';
import type {SliceStatus} from '~shared/store/global-store.types';

import {
  makeDataLinkDto,
  makeModuleInstance,
  makeSpfModuleDto,
} from '../test-utils/component-dto-fixtures';

const mockGetSubgraphContents = jest.mocked(getSubgraphContents);
const mockGetSpfModuleControlLinksWithUsecases = jest.mocked(
  getSpfModuleControlLinksWithUsecases,
);
const mockGetSpfModuleDataLinksWithUsecases = jest.mocked(
  getSpfModuleDataLinksWithUsecases,
);
const mockGetSubgraphsByIds = jest.mocked(getSubgraphsByIds);
const mockGetContainersBySystemIds = jest.mocked(getContainersBySystemIds);
const mockDeleteSpfModule = jest.mocked(deleteSpfModule);
const mockGetAllKeyDefinitions = jest.mocked(getAllKeyDefinitions);
const mockRenameSubgraphApi = jest.mocked(renameSubgraph);
const mockShowToast = jest.mocked(showToast);
const mockEndSession = jest.mocked(endSession);
const mockStartSession = jest.mocked(startSession);
const mockGetProjectById = jest.mocked(getProjectById);

beforeEach(() => {
  mockGetContainersBySystemIds.mockResolvedValue({
    data: [],
    message: undefined as never,
    success: true,
  });
  mockGetAllKeyDefinitions.mockResolvedValue({
    data: [],
    message: undefined as never,
    success: true,
  });
  mockGetSubgraphsByIds.mockResolvedValue({
    data: [
      {
        name: 'Subgraph sg-1',
        naturalId: 1,
        relatedEndPointLinks: [],
        SGKV: [],
        subGraphSharedType: '',
        systemId: 'sg-1',
      },
    ],
    message: undefined as never,
    success: true,
  });
  mockGetSubgraphContents.mockReset();
  mockGetSpfModuleControlLinksWithUsecases.mockReset();
  mockGetSpfModuleControlLinksWithUsecases.mockResolvedValue({data: []});
  mockGetSpfModuleDataLinksWithUsecases.mockReset();
  mockGetSpfModuleDataLinksWithUsecases.mockResolvedValue({data: []});
  mockDeleteSpfModule.mockReset();
  mockRenameSubgraphApi.mockReset();
  mockShowToast.mockClear();
  mockEndSession.mockResolvedValue({
    data: {
      projectId: 'proj-subgraph-ops-1',
      sessionMode: 'READONLY',
      summary: 'ok',
    },
  });
  mockStartSession.mockResolvedValue({
    data: {
      projectId: 'proj-sg-ops-1',
      sessionMode: 'DESIGNER',
      summary: 'ok',
    },
    message: 'ok',
    success: true,
  });
  mockGetProjectById.mockReset();
});

type TestStore = GraphDataSlice &
  ModuleListSlice &
  EditSessionSlice & {
    subgraphDetailsById: Record<string, SubgraphResponseDto>;
    subgraphList: SubgraphDefinition[];
    subgraphListStatus: SliceStatus;
    updateCachedSubgraphName: (subgraphSystemId: string, name: string) => void;
  };

const EMPTY_GRAPH_DATA: TestStore['graphData'] = {
  connections: [],
  containers: {},
  moduleInstances: {},
  selectedUsecases: [],
  subgraphs: {},
  subsystems: {},
};

function makeTestStore(projectId = 'proj-sg-ops-1') {
  const store = createStore<TestStore>((set, get) => ({
    ...createGraphDataSlice(set, get, projectId),
    ...createModuleListSlice(set, get, projectId),
    ...createEditSessionSlice(set, get, projectId),
    subgraphDetailsById: {},
    subgraphList: [],
    subgraphListStatus: 'uninitialized',
    updateCachedSubgraphName: (subgraphSystemId, name) => {
      set((state) => {
        const current = state.subgraphDetailsById[subgraphSystemId];
        if (!current) {
          return {};
        }
        const subgraphDetailsById = {
          ...state.subgraphDetailsById,
          [subgraphSystemId]: {...current, name},
        };
        return {
          subgraphDetailsById,
          subgraphList: Object.values(subgraphDetailsById).map((subgraph) => ({
            category: '',
            description: '',
            naturalId: subgraph.naturalId,
            subgraphName: subgraph.name ?? '',
            subgraphType: subgraph.subGraphSharedType,
            systemId: subgraph.systemId,
          })),
        };
      });
    },
  }));
  store.setState({graphData: EMPTY_GRAPH_DATA});

  const subgraphOperations = createSubgraphOperations(
    store.setState,
    projectId,
  );
  const get = store.getState as unknown as () => GraphDesignerStore;

  return {get, store, subgraphOperations};
}

async function flushPromises(count = 1): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    await Promise.resolve();
  }
}

function makeSpfModuleWithPorts(
  overrides: Parameters<typeof makeSpfModuleDto>[0] = {},
) {
  const moduleSystemId = overrides.systemId ?? 'sys-mod-1';
  return makeSpfModuleDto({
    controlPorts: [
      {
        controlPortName: 'Control',
        intents: [],
        name: 'Control',
        naturalId: 2,
        portType: 'Static',
        systemId: `${moduleSystemId}-control-port`,
        totalLinksAtPort: 0,
      },
    ],
    dataPorts: [
      {
        name: 'Data',
        naturalId: 1,
        portIoType: 'Output',
        portType: 'Static',
        systemId: `${moduleSystemId}-data-port`,
        totalLinksAtPort: 0,
      },
    ],
    ...overrides,
  });
}

describe('parseSubgraphDropPayload', () => {
  it('parses a well-formed subgraph drop payload', () => {
    const payload = JSON.stringify({kind: 'subgraph', subgraphId: 'sg-1'});
    expect(parseSubgraphDropPayload(payload)).toEqual({
      kind: 'subgraph',
      subgraphId: 'sg-1',
    });
  });

  it('returns null for malformed JSON', () => {
    expect(parseSubgraphDropPayload('{not json')).toBeNull();
  });

  it('returns null when kind does not match', () => {
    const payload = JSON.stringify({kind: 'module', subgraphSystemId: 'sg-1'});
    expect(parseSubgraphDropPayload(payload)).toBeNull();
  });
});

describe('createSubgraphOperations — placeSubgraphFromPalette', () => {
  it('merges the snapshot, re-derives containers/subgraphs, and stamps palette-placed provenance', async () => {
    const {get, store, subgraphOperations} = makeTestStore();
    await store.getState().enterEditMode();
    mockGetSubgraphContents.mockResolvedValueOnce({
      data: {
        controlLinks: [],
        dataLinks: [],
        spfModules: [
          makeSpfModuleDto({
            containerSystemId: 10,
            subgraphSystemId: 'sg-1',
            systemId: 'mod-1',
          }),
        ],
      },
      message: 'ok',
      success: true,
    });
    const ok = await subgraphOperations.placeSubgraphFromPalette(get, 'sg-1', {
      x: 5,
      y: 5,
    });

    expect(ok).toBe(true);
    expect(store.getState().graphData!.moduleInstances['mod-1']).toBeDefined();
    expect(
      store.getState().graphData!.moduleInstances['mod-1'].position,
    ).toEqual({x: 5, y: 5});
    expect(store.getState().graphData!.subgraphs['sg-1']).toBeDefined();
    expect(mockGetSpfModuleDataLinksWithUsecases).toHaveBeenCalledWith(
      'proj-sg-ops-1',
      'mod-1',
    );
    expect(mockGetSpfModuleControlLinksWithUsecases).toHaveBeenCalledWith(
      'proj-sg-ops-1',
      'mod-1',
    );
    expect(store.getState().subgraphProvenanceById['sg-1']).toBe(
      'palette-placed',
    );
  });

  it('places a subgraph after empty graph data has been initialized', async () => {
    const {get, store, subgraphOperations} = makeTestStore();
    await store.getState().enterEditMode();
    store.getState().initializeEmptyGraphData();
    mockGetSubgraphContents.mockResolvedValueOnce({
      data: {
        controlLinks: [],
        dataLinks: [],
        spfModules: [
          makeSpfModuleWithPorts({
            containerSystemId: 10,
            subgraphSystemId: 'sg-1',
            systemId: 'mod-1',
          }),
        ],
      },
      message: 'ok',
      success: true,
    });
    const ok = await subgraphOperations.placeSubgraphFromPalette(get, 'sg-1', {
      x: 12,
      y: 34,
    });

    expect(ok).toBe(true);
    expect(store.getState().graphDataStatus).toBe('ready');
    expect(store.getState().graphData).toEqual(
      expect.objectContaining({
        selectedUsecases: [],
      }),
    );
    expect(store.getState().graphData!.moduleInstances['mod-1']).toEqual(
      expect.objectContaining({
        position: {x: 12, y: 34},
        subgraphSystemId: 'sg-1',
      }),
    );
    expect(store.getState().graphData!.subgraphs['sg-1']).toBeDefined();
  });

  it('applies the drop position to every newly-fetched module, without clobbering a module already on canvas', async () => {
    const {get, store, subgraphOperations} = makeTestStore();
    await store.getState().enterEditMode();
    store.setState({
      graphData: {
        ...EMPTY_GRAPH_DATA,
        moduleInstances: {
          'mod-1': {
            containerSystemId: 'cnt-1',
            displayName: 'Mod A',
            inputPorts: [],
            moduleId: '200',
            moduleName: 'Mod A',
            moduleType: '',
            outputPorts: [],
            position: {x: 99, y: 99},
            subgraphSystemId: 'sg-1',
            systemId: 'mod-1',
          },
        },
      },
    });
    mockGetSubgraphContents.mockResolvedValueOnce({
      data: {
        controlLinks: [],
        dataLinks: [],
        spfModules: [
          makeSpfModuleWithPorts({
            containerSystemId: 10,
            subgraphSystemId: 'sg-1',
            systemId: 'mod-1',
          }),
          makeSpfModuleWithPorts({
            containerSystemId: 10,
            subgraphSystemId: 'sg-1',
            systemId: 'mod-2',
          }),
        ],
      },
      message: 'ok',
      success: true,
    });
    const ok = await subgraphOperations.placeSubgraphFromPalette(get, 'sg-1', {
      x: 120,
      y: 80,
    });

    expect(ok).toBe(true);
    expect(
      store.getState().graphData!.moduleInstances['mod-1'].position,
    ).toEqual({x: 99, y: 99});
    expect(
      store.getState().graphData!.moduleInstances['mod-2'].position,
    ).toEqual({x: 120, y: 80});
    expect(mockGetSpfModuleDataLinksWithUsecases).toHaveBeenCalledWith(
      'proj-sg-ops-1',
      'mod-1',
    );
    expect(mockGetSpfModuleDataLinksWithUsecases).toHaveBeenCalledWith(
      'proj-sg-ops-1',
      'mod-2',
    );
    expect(mockGetSpfModuleControlLinksWithUsecases).toHaveBeenCalledWith(
      'proj-sg-ops-1',
      'mod-1',
    );
    expect(mockGetSpfModuleControlLinksWithUsecases).toHaveBeenCalledWith(
      'proj-sg-ops-1',
      'mod-2',
    );
  });

  it('toasts and makes no state change on contents-fetch failure', async () => {
    const {get, store, subgraphOperations} = makeTestStore();
    await store.getState().enterEditMode();
    mockGetSubgraphContents.mockResolvedValueOnce({
      issues: [
        {
          code: 'CONTENTS_FAILED',
          message: 'backend rejected the request',
          severity: 'ERROR',
        },
      ],
    });

    const ok = await subgraphOperations.placeSubgraphFromPalette(get, 'sg-1', {
      x: 0,
      y: 0,
    });

    expect(ok).toBe(false);
    expect(mockShowToast).toHaveBeenCalledWith(
      'backend rejected the request',
      'danger',
    );
    expect(store.getState().graphData!.subgraphs).toEqual({});
  });

  it('rejects a successful but empty contents response without local state changes', async () => {
    const {get, store, subgraphOperations} = makeTestStore();
    await store.getState().enterEditMode();
    mockGetSubgraphContents.mockResolvedValueOnce({
      data: {
        controlLinks: [],
        dataLinks: [],
        spfModules: [],
      },
      message: 'ok',
      success: true,
    });

    const ok = await subgraphOperations.placeSubgraphFromPalette(get, 'sg-1', {
      x: 0,
      y: 0,
    });

    expect(ok).toBe(false);
    expect(mockShowToast).toHaveBeenCalledWith(
      'Subgraph has no modules and cannot be placed',
      'danger',
    );
    expect(mockGetSpfModuleControlLinksWithUsecases).not.toHaveBeenCalled();
    expect(mockGetSpfModuleDataLinksWithUsecases).not.toHaveBeenCalled();
    expect(store.getState().graphData).toEqual(EMPTY_GRAPH_DATA);
    expect(store.getState().subgraphProvenanceById).toEqual({});
  });

  it('leaves a successful placement intact when pair-link loading fails', async () => {
    const {get, store, subgraphOperations} = makeTestStore();
    await store.getState().enterEditMode();
    mockGetSubgraphContents.mockResolvedValueOnce({
      data: {
        controlLinks: [],
        dataLinks: [],
        spfModules: [
          makeSpfModuleWithPorts({
            subgraphSystemId: 'sg-1',
            systemId: 'mod-1',
          }),
        ],
      },
      message: 'ok',
      success: true,
    });
    mockGetSpfModuleDataLinksWithUsecases.mockResolvedValueOnce({
      issues: [
        {
          code: 'PAIRS_FAILED',
          message: 'pairs backend is down',
          severity: 'ERROR',
        },
      ],
    });

    const ok = await subgraphOperations.placeSubgraphFromPalette(get, 'sg-1', {
      x: 0,
      y: 0,
    });

    expect(ok).toBe(true);
    expect(store.getState().graphData!.moduleInstances['mod-1']).toBeDefined();
    expect(store.getState().graphData!.subgraphs['sg-1']).toBeDefined();
    expect(mockShowToast).toHaveBeenCalledWith(
      'pairs backend is down',
      'danger',
    );
  });

  it('keeps placement pending until pair-link loading settles', async () => {
    const {get, store, subgraphOperations} = makeTestStore();
    await store.getState().enterEditMode();
    mockGetSubgraphContents.mockResolvedValueOnce({
      data: {
        controlLinks: [],
        dataLinks: [],
        spfModules: [
          makeSpfModuleWithPorts({
            subgraphSystemId: 'sg-1',
            systemId: 'mod-1',
          }),
        ],
      },
      message: 'ok',
      success: true,
    });

    let resolveDataLinks!: (
      value: Awaited<ReturnType<typeof getSpfModuleDataLinksWithUsecases>>,
    ) => void;
    const dataLinksPromise = new Promise<
      Awaited<ReturnType<typeof getSpfModuleDataLinksWithUsecases>>
    >((resolve) => {
      resolveDataLinks = resolve;
    });
    mockGetSpfModuleDataLinksWithUsecases.mockReturnValueOnce(dataLinksPromise);

    let settled = false;
    const placement = subgraphOperations
      .placeSubgraphFromPalette(get, 'sg-1', {x: 0, y: 0})
      .then((ok) => {
        settled = true;
        return ok;
      });

    await flushPromises(8);

    expect(mockGetSpfModuleDataLinksWithUsecases).toHaveBeenCalledWith(
      'proj-sg-ops-1',
      'mod-1',
    );
    expect(mockGetSpfModuleControlLinksWithUsecases).toHaveBeenCalledWith(
      'proj-sg-ops-1',
      'mod-1',
    );
    expect(settled).toBe(false);

    resolveDataLinks({
      data: [],
      message: 'ok',
      success: true,
    });

    await expect(placement).resolves.toBe(true);
    expect(settled).toBe(true);
  });

  it('ignores pair-link responses after the placed subgraph is no longer local', async () => {
    const {get, store, subgraphOperations} = makeTestStore();
    await store.getState().enterEditMode();
    store.setState({
      graphData: {
        ...EMPTY_GRAPH_DATA,
        containers: {
          'cnt-2': {
            containerSystemId: 'cnt-2',
            moduleInstances: ['mod-2'],
            subgraphSystemId: 'sg-2',
          },
        },
        moduleInstances: {
          'mod-2': makeModuleInstance({
            containerSystemId: 'cnt-2',
            inputPorts: [
              {
                activeLinks: 0,
                direction: 'input',
                isStatic: false,
                portId: 'port-b',
                portName: 'B',
                portSystemId: 'port-b',
                portType: 'data',
                totalLinksAtPort: 0,
              },
            ],
            subgraphSystemId: 'sg-2',
            systemId: 'mod-2',
          }),
        },
        subgraphs: {
          'sg-2': {
            containers: ['cnt-2'],
            kvVectors: [],
            naturalId: 2,
            subgraphName: 'SG2',
            subgraphType: '',
            systemId: 'sg-2',
          },
        },
      },
    });
    mockGetSubgraphContents.mockResolvedValueOnce({
      data: {
        controlLinks: [],
        dataLinks: [],
        spfModules: [
          makeSpfModuleWithPorts({
            subgraphSystemId: 'sg-1',
            systemId: 'mod-1',
          }),
        ],
      },
      message: 'ok',
      success: true,
    });

    let resolveDataLinks!: (
      value: Awaited<ReturnType<typeof getSpfModuleDataLinksWithUsecases>>,
    ) => void;
    const dataLinksPromise = new Promise<
      Awaited<ReturnType<typeof getSpfModuleDataLinksWithUsecases>>
    >((resolve) => {
      resolveDataLinks = resolve;
    });
    mockGetSpfModuleDataLinksWithUsecases.mockReturnValueOnce(dataLinksPromise);

    const placement = subgraphOperations.placeSubgraphFromPalette(get, 'sg-1', {
      x: 0,
      y: 0,
    });

    await flushPromises(8);
    store.setState((state) => ({
      graphData: state.graphData && {
        ...state.graphData,
        subgraphs: {
          'sg-2': state.graphData.subgraphs['sg-2'],
        },
      },
    }));

    resolveDataLinks({
      data: [
        {
          link: makeDataLinkDto({
            destinationPortSystemId: 'port-b',
            destinationSystemId: 'mod-2',
            sourceSystemId: 'mod-1',
            systemId: 'pair-link-stale',
          }),
          usecases: [],
        },
      ],
      message: 'ok',
      success: true,
    });

    await expect(placement).resolves.toBe(true);
    expect(
      store
        .getState()
        .graphData!.connections.some(
          (connection) => connection.systemId === 'pair-link-stale',
        ),
    ).toBe(false);
    expect(store.getState().pairLinksById['sg-1:sg-2']).toBeUndefined();
    expect(
      store.getState().graphData!.moduleInstances['mod-2'].inputPorts[0]
        .totalLinksAtPort,
    ).toBe(0);
  });

  it('only merges a pair whose other side is already present on canvas, and adjusts its port count', async () => {
    const {get, store, subgraphOperations} = makeTestStore();
    await store.getState().enterEditMode();
    store.setState({
      graphData: {
        ...EMPTY_GRAPH_DATA,
        containers: {
          'cnt-2': {
            containerSystemId: 'cnt-2',
            moduleInstances: ['mod-2'],
            subgraphSystemId: 'sg-2',
          },
        },
        moduleInstances: {
          'mod-2': {
            containerSystemId: 'cnt-2',
            displayName: 'Mod B',
            inputPorts: [
              {
                activeLinks: 0,
                direction: 'input',
                isStatic: false,
                portId: 'port-b',
                portName: 'B',
                portSystemId: 'port-b',
                portType: 'data',
                totalLinksAtPort: 0,
              },
            ],
            moduleId: '200',
            moduleName: 'Mod B',
            moduleType: '',
            outputPorts: [],
            position: {x: 0, y: 0},
            subgraphSystemId: 'sg-2',
            systemId: 'mod-2',
          },
        },
        subgraphs: {
          'sg-2': {
            containers: ['cnt-2'],
            kvVectors: [],
            naturalId: 2,
            subgraphName: 'SG2',
            subgraphType: '',
            systemId: 'sg-2',
          },
        },
      },
    });
    mockGetSubgraphContents.mockResolvedValueOnce({
      data: {
        controlLinks: [],
        dataLinks: [],
        spfModules: [
          makeSpfModuleWithPorts({
            subgraphSystemId: 'sg-1',
            systemId: 'mod-1',
          }),
        ],
      },
      message: 'ok',
      success: true,
    });
    mockGetSpfModuleDataLinksWithUsecases.mockResolvedValueOnce({
      data: [
        {
          link: makeDataLinkDto({
            destinationPortSystemId: 'port-b',
            destinationSystemId: 'mod-2',
            sourceSystemId: 'mod-1',
            systemId: 'pair-link-1',
          }),
          usecases: [],
        },
        {
          link: makeDataLinkDto({
            destinationSystemId: 'mod-3',
            sourceSystemId: 'mod-1',
            systemId: 'pair-link-2',
          }),
          usecases: [],
        },
      ],
      message: 'ok',
      success: true,
    });

    await subgraphOperations.placeSubgraphFromPalette(get, 'sg-1', {
      x: 0,
      y: 0,
    });

    const systemIds = store
      .getState()
      .graphData!.connections.map((c) => c.systemId);
    expect(systemIds).toContain('pair-link-1');
    expect(systemIds).not.toContain('pair-link-2');
    expect(store.getState().excludableLinkSystemIds).toContain('pair-link-1');
    expect(store.getState().excludableLinkSystemIds).not.toContain(
      'pair-link-2',
    );
    expect(store.getState().pairLinksById['sg-1:sg-2']).toBeDefined();
    expect(
      store.getState().graphData!.moduleInstances['mod-2'].inputPorts[0]
        .totalLinksAtPort,
    ).toBe(1);
  });
});

describe('createSubgraphOperations — excludeLink / reincludeLink', () => {
  it('moves a connection into excludedLinks and back', () => {
    const {get, store, subgraphOperations} = makeTestStore();
    const connection = {
      destinationPortSystemId: 'port-2',
      destinationSystemId: 'mod-2',
      linkKind: 'data' as const,
      linkType: 'NORMAL',
      sourcePortSystemId: 'port-1',
      sourceSystemId: 'mod-1',
      systemId: 'conn-1',
    };
    store.setState({
      graphData: {...EMPTY_GRAPH_DATA, connections: [connection]},
    });

    subgraphOperations.excludeLink(get, 'conn-1');
    expect(store.getState().graphData!.connections).toEqual([]);
    expect(store.getState().excludedLinks).toEqual([connection]);
    expect(store.getState().isDirty).toBe(true);

    store.setState({isDirty: false});

    subgraphOperations.reincludeLink(get, 'conn-1');
    expect(store.getState().graphData!.connections).toEqual([connection]);
    expect(store.getState().excludedLinks).toEqual([]);
    expect(store.getState().isDirty).toBe(true);
  });
});

describe('createSubgraphOperations — excludeSubgraph', () => {
  it('removes an eligible subgraph and records touching inter-subgraph links', () => {
    const {get, store, subgraphOperations} = makeTestStore();
    const touchingConnection = {
      destinationPortSystemId: 'port-2',
      destinationSystemId: 'mod-2',
      linkKind: 'data' as const,
      linkType: 'NORMAL' as const,
      sourcePortSystemId: 'port-1',
      sourceSystemId: 'mod-1',
      systemId: 'link-1',
    };
    const internalConnection = {
      destinationPortSystemId: 'port-3',
      destinationSystemId: 'mod-3',
      linkKind: 'data' as const,
      linkType: 'NORMAL' as const,
      sourcePortSystemId: 'port-1',
      sourceSystemId: 'mod-1',
      systemId: 'internal-link',
    };

    store.setState({
      excludableLinkSystemIds: ['link-1', 'internal-link'],
      graphData: {
        ...EMPTY_GRAPH_DATA,
        connections: [touchingConnection, internalConnection],
        containers: {
          'cnt-1': {
            moduleInstances: ['mod-1', 'mod-3'],
            subgraphSystemId: 'sg-1',
            systemId: 'cnt-1',
          },
          'cnt-2': {
            moduleInstances: ['mod-2'],
            subgraphSystemId: 'sg-2',
            systemId: 'cnt-2',
          },
        },
        moduleInstances: {
          'mod-1': makeModuleInstance({
            containerSystemId: 'cnt-1',
            subgraphSystemId: 'sg-1',
            systemId: 'mod-1',
          }),
          'mod-2': makeModuleInstance({
            containerSystemId: 'cnt-2',
            subgraphSystemId: 'sg-2',
            systemId: 'mod-2',
          }),
          'mod-3': makeModuleInstance({
            containerSystemId: 'cnt-1',
            subgraphSystemId: 'sg-1',
            systemId: 'mod-3',
          }),
        },
        subgraphs: {
          'sg-1': {
            containers: ['cnt-1'],
            kvVectors: [],
            subgraphName: 'SG1',
            subgraphType: '',
            systemId: 'sg-1',
          },
          'sg-2': {
            containers: ['cnt-2'],
            kvVectors: [],
            subgraphName: 'SG2',
            subgraphType: '',
            systemId: 'sg-2',
          },
        },
      },
      kvSelectionsById: {'sg-1': []},
      pairLinksById: {
        pair: {
          controlLinks: [],
          dataLinks: [makeDataLinkDto({systemId: 'link-1'})],
          destinationSubgraphSystemId: 'sg-2',
          sourceSubgraphSystemId: 'sg-1',
        },
      },
      subgraphProvenanceById: {'sg-1': 'pre-loaded', 'sg-2': 'pre-loaded'},
    });

    subgraphOperations.excludeSubgraph(get, 'sg-1');

    expect(store.getState().excludedSubgraphSystemIds).toEqual(['sg-1']);
    expect(store.getState().excludedLinks).toEqual([touchingConnection]);
    expect(store.getState().graphData!.connections).toEqual([]);
    expect(store.getState().graphData!.subgraphs).toEqual({
      'sg-2': expect.objectContaining({systemId: 'sg-2'}),
    });
    expect(store.getState().graphData!.moduleInstances).toEqual({
      'mod-2': expect.objectContaining({subgraphSystemId: 'sg-2'}),
    });
    expect(store.getState().graphData!.containers).toEqual({
      'cnt-2': expect.objectContaining({subgraphSystemId: 'sg-2'}),
    });
    expect(store.getState().subgraphProvenanceById).toEqual({
      'sg-2': 'pre-loaded',
    });
    expect(store.getState().kvSelectionsById).toEqual({});
    expect(store.getState().pairLinksById).toEqual({});
    expect(mockDeleteSpfModule).not.toHaveBeenCalled();
    expect(store.getState().isDirty).toBe(true);
  });

  it('does not exclude newly-created subgraphs', () => {
    const {get, store, subgraphOperations} = makeTestStore();
    store.setState({
      graphData: {
        ...EMPTY_GRAPH_DATA,
        subgraphs: {
          'sg-1': {
            containers: [],
            kvVectors: [],
            subgraphName: 'SG1',
            subgraphType: '',
            systemId: 'sg-1',
          },
        },
      },
      subgraphProvenanceById: {'sg-1': 'newly-created'},
    });

    subgraphOperations.excludeSubgraph(get, 'sg-1');

    expect(store.getState().excludedSubgraphSystemIds).toEqual([]);
    expect(store.getState().graphData!.subgraphs).toHaveProperty('sg-1');
    expect(store.getState().isDirty).toBe(false);
  });
});

describe('createSubgraphOperations — deleteSubgraph', () => {
  it('removes a palette-placed subgraph from the UI cache only, with no backend call', async () => {
    const {get, store, subgraphOperations} = makeTestStore();
    await store.getState().enterEditMode();
    store.setState({
      graphData: {
        ...EMPTY_GRAPH_DATA,
        containers: {
          'cnt-1': {
            containerSystemId: 'cnt-1',
            moduleInstances: ['mod-1'],
            subgraphSystemId: 'sg-1',
          },
        },
        moduleInstances: {
          'mod-1': {
            containerSystemId: 'cnt-1',
            displayName: 'Mod A',
            inputPorts: [],
            moduleId: '200',
            moduleName: 'Mod A',
            moduleType: '',
            outputPorts: [],
            position: {x: 0, y: 0},
            subgraphSystemId: 'sg-1',
            systemId: 'mod-1',
          },
        },
        subgraphs: {
          'sg-1': {
            containers: ['cnt-1'],
            subgraphName: 'SG1',
            subgraphSystemId: 'sg-1',
            subgraphType: '',
          },
        },
      },
      subgraphProvenanceById: {'sg-1': 'palette-placed'},
    });

    const ok = await subgraphOperations.deleteSubgraph(get, 'sg-1');

    expect(ok).toBe(true);
    expect(mockDeleteSpfModule).not.toHaveBeenCalled();
    expect(store.getState().graphData!.subgraphs).toEqual({});
    expect(store.getState().graphData!.moduleInstances).toEqual({});
    expect(store.getState().subgraphProvenanceById).toEqual({});
  });

  it('removes a palette-placed subgraph from the UI cache only even when a child module has diffState', async () => {
    const {get, store, subgraphOperations} = makeTestStore();
    await store.getState().enterEditMode();
    store.setState({
      graphData: {
        ...EMPTY_GRAPH_DATA,
        containers: {
          'cnt-1': {
            containerSystemId: 'cnt-1',
            moduleInstances: ['mod-1'],
            subgraphSystemId: 'sg-1',
          },
        },
        moduleInstances: {
          'mod-1': {
            containerSystemId: 'cnt-1',
            diffState: 'added',
            displayName: 'Mod A',
            inputPorts: [],
            moduleId: '200',
            moduleName: 'Mod A',
            moduleType: '',
            outputPorts: [],
            position: {x: 0, y: 0},
            subgraphSystemId: 'sg-1',
            systemId: 'mod-1',
          },
        },
        subgraphs: {
          'sg-1': {
            containers: ['cnt-1'],
            subgraphName: 'SG1',
            subgraphSystemId: 'sg-1',
            subgraphType: '',
          },
        },
      },
      subgraphProvenanceById: {'sg-1': 'palette-placed'},
    });

    const ok = await subgraphOperations.deleteSubgraph(get, 'sg-1');

    expect(ok).toBe(true);
    expect(mockDeleteSpfModule).not.toHaveBeenCalled();
    expect(store.getState().graphData!.subgraphs).toEqual({});
    expect(store.getState().graphData!.containers).toEqual({});
    expect(store.getState().graphData!.moduleInstances).toEqual({});
  });

  it('removes a palette-placed subgraph from the UI cache only even when a child connection has diffState', async () => {
    const {get, store, subgraphOperations} = makeTestStore();
    await store.getState().enterEditMode();
    store.setState({
      graphData: {
        ...EMPTY_GRAPH_DATA,
        connections: [
          {
            destinationPortSystemId: 'port-2',
            destinationSystemId: 'mod-2',
            diffState: 'added',
            linkKind: 'data',
            linkType: 'NORMAL',
            sourcePortSystemId: 'port-1',
            sourceSystemId: 'mod-1',
            systemId: 'conn-1',
          },
        ],
        containers: {
          'cnt-1': {
            containerSystemId: 'cnt-1',
            moduleInstances: ['mod-1'],
            subgraphSystemId: 'sg-1',
          },
        },
        moduleInstances: {
          'mod-1': {
            containerSystemId: 'cnt-1',
            displayName: 'Mod A',
            inputPorts: [],
            moduleId: '200',
            moduleName: 'Mod A',
            moduleType: '',
            outputPorts: [],
            position: {x: 0, y: 0},
            subgraphSystemId: 'sg-1',
            systemId: 'mod-1',
          },
        },
        subgraphs: {
          'sg-1': {
            containers: ['cnt-1'],
            subgraphName: 'SG1',
            subgraphSystemId: 'sg-1',
            subgraphType: '',
          },
        },
      },
      subgraphProvenanceById: {'sg-1': 'palette-placed'},
    });

    const ok = await subgraphOperations.deleteSubgraph(get, 'sg-1');

    expect(ok).toBe(true);
    expect(mockDeleteSpfModule).not.toHaveBeenCalled();
    expect(store.getState().graphData!.connections).toEqual([]);
    expect(store.getState().graphData!.subgraphs).toEqual({});
    expect(store.getState().graphData!.containers).toEqual({});
    expect(store.getState().graphData!.moduleInstances).toEqual({});
  });

  it('prunes excluded links touching a cache-only removed palette subgraph', async () => {
    const {get, store, subgraphOperations} = makeTestStore();
    await store.getState().enterEditMode();
    const droppedConnection = {
      destinationPortSystemId: 'port-2',
      destinationSystemId: 'mod-2',
      linkKind: 'data' as const,
      linkType: 'NORMAL',
      sourcePortSystemId: 'port-1',
      sourceSystemId: 'mod-1',
      systemId: 'excluded-dropped',
    };
    const survivingConnection = {
      destinationPortSystemId: 'port-3',
      destinationSystemId: 'mod-3',
      linkKind: 'data' as const,
      linkType: 'NORMAL',
      sourcePortSystemId: 'port-2',
      sourceSystemId: 'mod-2',
      systemId: 'excluded-surviving',
    };
    store.setState({
      excludedLinks: [droppedConnection, survivingConnection],
      graphData: {
        ...EMPTY_GRAPH_DATA,
        containers: {
          'cnt-1': {
            containerSystemId: 'cnt-1',
            moduleInstances: ['mod-1'],
            subgraphSystemId: 'sg-1',
          },
          'cnt-2': {
            containerSystemId: 'cnt-2',
            moduleInstances: ['mod-2'],
            subgraphSystemId: 'sg-2',
          },
        },
        moduleInstances: {
          'mod-1': makeModuleInstance({
            containerSystemId: 'cnt-1',
            subgraphSystemId: 'sg-1',
            systemId: 'mod-1',
          }),
          'mod-2': makeModuleInstance({
            containerSystemId: 'cnt-2',
            subgraphSystemId: 'sg-2',
            systemId: 'mod-2',
          }),
        },
        subgraphs: {
          'sg-1': {
            containers: ['cnt-1'],
            subgraphName: 'SG1',
            subgraphSystemId: 'sg-1',
            subgraphType: '',
          },
          'sg-2': {
            containers: ['cnt-2'],
            subgraphName: 'SG2',
            subgraphSystemId: 'sg-2',
            subgraphType: '',
          },
        },
      },
      subgraphProvenanceById: {'sg-1': 'palette-placed'},
    });

    const ok = await subgraphOperations.deleteSubgraph(get, 'sg-1');

    expect(ok).toBe(true);
    expect(mockDeleteSpfModule).not.toHaveBeenCalled();
    expect(store.getState().excludedLinks).toEqual([survivingConnection]);
  });

  it('decrements surviving endpoint port counts for active links removed with a palette subgraph', async () => {
    const {get, store, subgraphOperations} = makeTestStore();
    await store.getState().enterEditMode();
    store.setState({
      graphData: {
        ...EMPTY_GRAPH_DATA,
        connections: [
          {
            destinationPortSystemId: 'port-2',
            destinationSystemId: 'mod-2',
            linkKind: 'data',
            linkType: 'NORMAL',
            sourcePortSystemId: 'port-1',
            sourceSystemId: 'mod-1',
            systemId: 'conn-cross-subgraph',
          },
        ],
        containers: {
          'cnt-1': {
            containerSystemId: 'cnt-1',
            moduleInstances: ['mod-1'],
            subgraphSystemId: 'sg-1',
          },
          'cnt-2': {
            containerSystemId: 'cnt-2',
            moduleInstances: ['mod-2'],
            subgraphSystemId: 'sg-2',
          },
        },
        moduleInstances: {
          'mod-1': makeModuleInstance({
            containerSystemId: 'cnt-1',
            subgraphSystemId: 'sg-1',
            systemId: 'mod-1',
          }),
          'mod-2': makeModuleInstance({
            containerSystemId: 'cnt-2',
            inputPorts: [
              {
                activeLinks: 1,
                direction: 'input',
                isStatic: false,
                portId: 'port-2',
                portName: 'B',
                portSystemId: 'port-2',
                portType: 'data',
                totalLinksAtPort: 1,
              },
            ],
            subgraphSystemId: 'sg-2',
            systemId: 'mod-2',
          }),
        },
        subgraphs: {
          'sg-1': {
            containers: ['cnt-1'],
            subgraphName: 'SG1',
            subgraphSystemId: 'sg-1',
            subgraphType: '',
          },
          'sg-2': {
            containers: ['cnt-2'],
            subgraphName: 'SG2',
            subgraphSystemId: 'sg-2',
            subgraphType: '',
          },
        },
      },
      subgraphProvenanceById: {'sg-1': 'palette-placed'},
    });

    const ok = await subgraphOperations.deleteSubgraph(get, 'sg-1');

    expect(ok).toBe(true);
    expect(store.getState().graphData!.connections).toEqual([]);
    expect(
      store.getState().graphData!.moduleInstances['mod-2'].inputPorts[0]
        .totalLinksAtPort,
    ).toBe(0);
  });

  it('deletes every module for a pre-loaded subgraph via the real backend loop', async () => {
    const {get, store, subgraphOperations} = makeTestStore();
    await store.getState().enterEditMode();
    store.setState({
      graphData: {
        ...EMPTY_GRAPH_DATA,
        moduleInstances: {
          'mod-1': {
            containerSystemId: 'cnt-1',
            displayName: 'Mod A',
            inputPorts: [],
            moduleId: '200',
            moduleName: 'Mod A',
            moduleType: '',
            outputPorts: [],
            position: {x: 0, y: 0},
            subgraphSystemId: 'sg-1',
            systemId: 'mod-1',
          },
        },
      },
      subgraphProvenanceById: {'sg-1': 'pre-loaded'},
    });
    mockDeleteSpfModule.mockResolvedValueOnce({
      data: {
        deleted: {
          controlLinks: [],
          dataLinks: [],
          spfModules: ['mod-1'],
        },
      },
      message: 'ok',
      success: true,
    });

    const ok = await subgraphOperations.deleteSubgraph(get, 'sg-1');

    expect(ok).toBe(true);
    expect(store.getState().graphData!.moduleInstances).toEqual({});
  });

  it('stops and toasts on the first failed module delete, leaving earlier deletes applied', async () => {
    const {get, store, subgraphOperations} = makeTestStore();
    await store.getState().enterEditMode();
    store.setState({
      graphData: {
        ...EMPTY_GRAPH_DATA,
        moduleInstances: {
          'mod-1': {
            containerSystemId: 'cnt-1',
            displayName: 'Mod A',
            inputPorts: [],
            moduleId: '200',
            moduleName: 'Mod A',
            moduleType: '',
            outputPorts: [],
            position: {x: 0, y: 0},
            subgraphSystemId: 'sg-1',
            systemId: 'mod-1',
          },
          'mod-2': {
            containerSystemId: 'cnt-1',
            displayName: 'Mod B',
            inputPorts: [],
            moduleId: '200',
            moduleName: 'Mod B',
            moduleType: '',
            outputPorts: [],
            position: {x: 0, y: 0},
            subgraphSystemId: 'sg-1',
            systemId: 'mod-2',
          },
        },
      },
      subgraphProvenanceById: {'sg-1': 'pre-loaded'},
    });
    mockDeleteSpfModule
      .mockResolvedValueOnce({
        data: {
          deleted: {
            controlLinks: [],
            dataLinks: [],
            spfModules: ['mod-1'],
          },
        },
        message: 'ok',
        success: true,
      })
      .mockResolvedValueOnce({
        issues: [{code: 'DELETE_FAILED', message: 'boom', severity: 'ERROR'}],
      });

    const ok = await subgraphOperations.deleteSubgraph(get, 'sg-1');

    expect(ok).toBe(false);
    expect(mockShowToast).toHaveBeenCalledWith('boom', 'danger');
    expect(
      store.getState().graphData!.moduleInstances['mod-1'],
    ).toBeUndefined();
    expect(store.getState().graphData!.moduleInstances['mod-2']).toBeDefined();
  });
});

describe('createSubgraphOperations — renameSubgraph', () => {
  it('writes only subgraphName, leaving other fields unchanged', async () => {
    const {get, store, subgraphOperations} = makeTestStore();
    await store.getState().enterEditMode();
    store.setState({
      graphData: {
        ...EMPTY_GRAPH_DATA,
        subgraphs: {
          'sg-1': {
            containers: ['cnt-1'],
            subgraphName: 'Old',
            subgraphSystemId: 'sg-1',
            subgraphType: 'A',
          },
        },
      },
      subgraphDetailsById: {
        'sg-1': {
          name: 'Old',
          naturalId: 1,
          relatedEndPointLinks: [],
          SGKV: [],
          subGraphSharedType: 'A',
          systemId: 'sg-1',
        },
      },
      subgraphListStatus: 'ready',
    });
    mockRenameSubgraphApi.mockResolvedValueOnce({
      data: {
        id: 1,
        name: 'New',
        relatedEndPointLinks: [],
        SGKV: [],
        subGraphSharedType: 'A',
        systemId: 'sg-1',
      },
      message: 'ok',
      success: true,
    });

    await subgraphOperations.renameSubgraph(get, 'sg-1', 'New');

    const subgraph = store.getState().graphData!.subgraphs['sg-1'];
    expect(subgraph.subgraphName).toBe('New');
    expect(store.getState().subgraphDetailsById['sg-1']?.name).toBe('New');
    expect(store.getState().subgraphList[0].subgraphName).toBe('New');
    expect(subgraph.subgraphType).toBe('A');
    expect(subgraph.containers).toEqual(['cnt-1']);
    expect(store.getState().isDirty).toBe(true);
  });

  it('toasts and leaves subgraphName unchanged on failure', async () => {
    const {get, store, subgraphOperations} = makeTestStore();
    await store.getState().enterEditMode();
    store.setState({
      graphData: {
        ...EMPTY_GRAPH_DATA,
        subgraphs: {
          'sg-1': {
            containers: [],
            subgraphName: 'Old',
            subgraphSystemId: 'sg-1',
            subgraphType: '',
          },
        },
      },
    });
    mockRenameSubgraphApi.mockResolvedValueOnce({
      issues: [
        {
          code: 'RENAME_FAILED',
          message: 'backend rejected the rename',
          severity: 'ERROR',
        },
      ],
    });

    await subgraphOperations.renameSubgraph(get, 'sg-1', 'New');

    expect(mockShowToast).toHaveBeenCalledWith(
      'backend rejected the rename',
      'danger',
    );
    expect(store.getState().graphData!.subgraphs['sg-1'].subgraphName).toBe(
      'Old',
    );
    expect(store.getState().isDirty).toBe(false);
  });

  it('ignores a rename response whose systemId does not match the requested subgraph', async () => {
    const {get, store, subgraphOperations} = makeTestStore();
    await store.getState().enterEditMode();
    store.setState({
      graphData: {
        ...EMPTY_GRAPH_DATA,
        subgraphs: {
          'sg-1': {
            containers: ['cnt-1'],
            subgraphName: 'Old',
            subgraphSystemId: 'sg-1',
            subgraphType: '',
          },
        },
      },
    });
    mockRenameSubgraphApi.mockResolvedValueOnce({
      data: {
        id: 2,
        name: 'Wrong Subgraph',
        relatedEndPointLinks: [],
        SGKV: [],
        subGraphSharedType: '',
        systemId: 'sg-2',
      },
      message: 'ok',
      success: true,
    });

    await subgraphOperations.renameSubgraph(get, 'sg-1', 'New');

    expect(store.getState().graphData!.subgraphs['sg-1'].subgraphName).toBe(
      'Old',
    );
    expect(store.getState().graphData!.subgraphs['sg-2']).toBeUndefined();
    expect(store.getState().isDirty).toBe(false);
  });

  it('ignores a rename response when the requested subgraph is no longer local', async () => {
    const {get, store, subgraphOperations} = makeTestStore();
    await store.getState().enterEditMode();
    store.setState({graphData: EMPTY_GRAPH_DATA});
    mockRenameSubgraphApi.mockResolvedValueOnce({
      data: {
        id: 1,
        name: 'New',
        relatedEndPointLinks: [],
        SGKV: [],
        subGraphSharedType: '',
        systemId: 'sg-1',
      },
      message: 'ok',
      success: true,
    });

    await subgraphOperations.renameSubgraph(get, 'sg-1', 'New');

    expect(store.getState().graphData!.subgraphs).toEqual({});
    expect(store.getState().isDirty).toBe(false);
  });
});
