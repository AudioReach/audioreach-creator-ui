/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

jest.mock('~shared/lib/logger');

import {createStore} from 'zustand';

import type {KvSelection} from '~entities/subgraph-definitions';
import {
  createManualUsecaseSlice,
  type ManualUsecaseSlice,
} from '~features/graph-designer/model/manual-usecase-slice';
import type {UsecaseGraphData} from '~features/graph-designer/model/graph-data-slice';

interface TestStore extends ManualUsecaseSlice {
  graphData: UsecaseGraphData | null;
  isDirty: boolean;
  isRoutingDirty: boolean;
  kvSelectionsById: Record<string, KvSelection[]>;
  markManualDirty: () => void;
  mode: 'edit' | 'view';
}

function createGraphData(): UsecaseGraphData {
  return {
    connections: [
      {
        destinationPortSystemId: 'port-b',
        destinationSystemId: 'module-b',
        linkKind: 'data',
        linkType: 'NORMAL',
        sourcePortSystemId: 'port-a',
        sourceSystemId: 'module-a',
        systemId: 'data-1',
      },
    ],
    containers: {},
    moduleInstances: {
      'module-a': {
        containerSystemId: 'container-a',
        displayName: 'Module A',
        inputPorts: [],
        moduleDefinitionSystemId: 'definition-a',
        moduleName: 'Module A',
        moduleType: 'SOURCE',
        naturalId: 1,
        outputPorts: [],
        position: {x: 0, y: 0},
        subgraphSystemId: 'sg-a',
        systemId: 'module-a',
      },
      'module-b': {
        containerSystemId: 'container-b',
        displayName: 'Module B',
        inputPorts: [],
        moduleDefinitionSystemId: 'definition-b',
        moduleName: 'Module B',
        moduleType: 'SINK',
        naturalId: 2,
        outputPorts: [],
        position: {x: 0, y: 0},
        subgraphSystemId: 'sg-b',
        systemId: 'module-b',
      },
    },
    selectedUsecases: [],
    subgraphs: {
      'sg-a': {
        containers: [],
        kvVectors: [],
        subgraphName: 'Subgraph A',
        subgraphType: '',
        systemId: 'sg-a',
      },
      'sg-b': {
        containers: [],
        kvVectors: [],
        subgraphName: 'Subgraph B',
        subgraphType: '',
        systemId: 'sg-b',
      },
    },
    subsystems: {},
  };
}

function createTestStore() {
  return createStore<TestStore>((set, get) => ({
    graphData: createGraphData(),
    isDirty: false,
    isRoutingDirty: false,
    kvSelectionsById: {
      'sg-a': [
        {isEc: false, keyValuePairs: [], selected: true, systemId: 'vector-a'},
      ],
      'sg-b': [],
    },
    markManualDirty: () => set({isDirty: true}),
    mode: 'edit',
    ...createManualUsecaseSlice<TestStore>(set, get),
  }));
}

function selectEndpoints(
  store: ReturnType<typeof createTestStore>,
  sourceSubgraphSystemId = 'sg-a',
  destinationSubgraphSystemId = 'sg-b',
): void {
  store
    .getState()
    .addManualSubgraph({systemId: sourceSubgraphSystemId, valueSystemIds: []});
  store.getState().addManualSubgraph({
    systemId: destinationSubgraphSystemId,
    valueSystemIds: [],
  });
}

function link(
  systemId: string,
  linkKind: 'control' | 'data',
  sourceSubgraphSystemId = 'sg-a',
  destinationSubgraphSystemId = 'sg-b',
) {
  return {
    destinationSubgraphSystemId,
    linkKind,
    sourceSubgraphSystemId,
    systemId,
  };
}

function graphDataWithDirectionalPeers(): UsecaseGraphData {
  const graphData = createGraphData();
  const dataLink = graphData.connections[0];
  return {
    ...graphData,
    connections: [
      dataLink,
      {...dataLink, systemId: 'data-2'},
      {...dataLink, linkKind: 'control', systemId: 'control-1'},
      {...dataLink, linkKind: 'control', systemId: 'control-2'},
      {
        ...dataLink,
        destinationSystemId: dataLink.sourceSystemId,
        sourceSystemId: dataLink.destinationSystemId,
        systemId: 'data-reverse',
      },
    ],
  };
}

describe('ManualUsecaseSlice', () => {
  it('adds an inter-subgraph link only after both endpoint subgraphs are selected', () => {
    const store = createTestStore();
    const link = {
      destinationSubgraphSystemId: 'sg-b',
      linkKind: 'data' as const,
      sourceSubgraphSystemId: 'sg-a',
      systemId: 'data-1',
    };

    store.getState().addManualSubgraph({systemId: 'sg-a', valueSystemIds: []});
    store.getState().addManualLink(link);

    expect(store.getState().manualDataLinksById).toEqual({});

    store.getState().addManualSubgraph({systemId: 'sg-b', valueSystemIds: []});
    store.getState().addManualLink(link);

    expect(store.getState().manualDataLinksById).toEqual({'data-1': link});
    expect(store.getState().isDirty).toBe(true);
    expect(store.getState().isRoutingDirty).toBe(false);
  });

  it('refreshes selected SGKVs and removes a deleted selected link', () => {
    const store = createTestStore();
    const link = {
      destinationSubgraphSystemId: 'sg-b',
      linkKind: 'data' as const,
      sourceSubgraphSystemId: 'sg-a',
      systemId: 'data-1',
    };
    store.getState().addManualSubgraph({systemId: 'sg-a', valueSystemIds: []});
    store.getState().addManualSubgraph({systemId: 'sg-b', valueSystemIds: []});
    store.getState().addManualLink(link);
    store.setState({
      graphData: {...createGraphData(), connections: []},
      kvSelectionsById: {
        'sg-a': [
          {
            isEc: false,
            keyValuePairs: [],
            selected: false,
            systemId: 'vector-a',
          },
        ],
        'sg-b': [],
      },
    });

    store.getState().reconcileManualUsecase();

    expect(store.getState().manualDataLinksById).toEqual({});
    expect(store.getState().manualLinkGroupsById).toEqual({
      '["sg-a","sg-b"]': {
        destinationSubgraphSystemId: 'sg-b',
        sourceSubgraphSystemId: 'sg-a',
      },
    });
    expect(store.getState().manualSubgraphsById['sg-a']).toEqual({
      systemId: 'sg-a',
      valueSystemIds: [],
    });
  });

  it('removes incident links when removing a selected subgraph', () => {
    const store = createTestStore();
    const link = {
      destinationSubgraphSystemId: 'sg-b',
      linkKind: 'data' as const,
      sourceSubgraphSystemId: 'sg-a',
      systemId: 'data-1',
    };
    store.getState().addManualSubgraph({systemId: 'sg-a', valueSystemIds: []});
    store.getState().addManualSubgraph({systemId: 'sg-b', valueSystemIds: []});
    store.getState().addManualLink(link);

    store.getState().removeManualSubgraph('sg-a');

    expect(store.getState().manualDataLinksById).toEqual({});
    expect(store.getState().manualSubgraphsById).toEqual({
      'sg-b': {systemId: 'sg-b', valueSystemIds: []},
    });
  });

  it('selects every same-direction data and control peer from one click', () => {
    const store = createTestStore();
    store.setState({graphData: graphDataWithDirectionalPeers()});
    selectEndpoints(store);

    store.getState().addManualLink(link('data-1', 'data'));

    expect(store.getState().manualDataLinksById).toEqual({
      'data-1': link('data-1', 'data'),
      'data-2': link('data-2', 'data'),
    });
    expect(store.getState().manualControlLinksById).toEqual({
      'control-1': link('control-1', 'control'),
      'control-2': link('control-2', 'control'),
    });
  });

  it('removes the full directional group but preserves the reverse group', () => {
    const store = createTestStore();
    store.setState({graphData: graphDataWithDirectionalPeers()});
    selectEndpoints(store);
    store.getState().addManualLink(link('data-1', 'data'));
    store
      .getState()
      .addManualLink(link('data-reverse', 'data', 'sg-b', 'sg-a'));

    store.getState().removeManualLink('control', 'control-1');

    expect(store.getState().manualDataLinksById).toEqual({
      'data-reverse': link('data-reverse', 'data', 'sg-b', 'sg-a'),
    });
    expect(store.getState().manualControlLinksById).toEqual({});
  });

  it('materializes a newly added peer during reconciliation', () => {
    const store = createTestStore();
    selectEndpoints(store);
    store.getState().addManualLink(link('data-1', 'data'));
    store.setState({
      graphData: {...createGraphData(), connections: []},
    });
    store.getState().reconcileManualUsecase();
    const graphData = createGraphData();
    store.setState({
      graphData: {
        ...graphData,
        connections: [
          {
            ...graphData.connections[0],
            linkKind: 'control',
            systemId: 'control-3',
          },
        ],
      },
    });

    store.getState().reconcileManualUsecase();

    expect(store.getState().manualControlLinksById['control-3']).toEqual(
      link('control-3', 'control'),
    );
  });
});
