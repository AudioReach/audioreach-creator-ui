/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {buildCreateManualUsecasesRequest} from '~features/graph-designer/lib/build-create-manual-usecases-request';
import type {UsecaseGraphData} from '~features/graph-designer/model/graph-data-slice';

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
      {
        destinationPortSystemId: 'port-a',
        destinationSystemId: 'module-a',
        linkKind: 'data',
        linkType: 'NORMAL',
        sourcePortSystemId: 'port-b',
        sourceSystemId: 'module-b',
        systemId: 'data-2',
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
    subgraphs: {},
    subsystems: {},
  };
}

const subgraphs = {
  'sg-a': {systemId: 'sg-a', valueSystemIds: []},
  'sg-b': {systemId: 'sg-b', valueSystemIds: []},
};

describe('buildCreateManualUsecasesRequest', () => {
  it('serializes selected subgraphs and required empty link arrays', () => {
    expect(
      buildCreateManualUsecasesRequest({
        graphData: createGraphData(),
        manualControlLinksById: {},
        manualDataLinksById: {},
        manualSubgraphsById: subgraphs,
      }),
    ).toEqual({
      activeSubgraphs: Object.values(subgraphs),
      includedControlLinkSystemIds: [],
      includedDataLinkSystemIds: [],
    });
  });

  it('rejects a selected link that no longer has endpoint coverage', () => {
    expect(() =>
      buildCreateManualUsecasesRequest({
        graphData: createGraphData(),
        manualControlLinksById: {},
        manualDataLinksById: {
          'data-1': {
            destinationSubgraphSystemId: 'sg-b',
            linkKind: 'data',
            sourceSubgraphSystemId: 'sg-a',
            systemId: 'data-1',
          },
        },
        manualSubgraphsById: {'sg-a': subgraphs['sg-a']},
      }),
    ).toThrow('Manual usecase selection is inconsistent');
  });

  it('rejects a directed cycle among selected data links', () => {
    expect(() =>
      buildCreateManualUsecasesRequest({
        graphData: createGraphData(),
        manualControlLinksById: {},
        manualDataLinksById: {
          'data-1': {
            destinationSubgraphSystemId: 'sg-b',
            linkKind: 'data',
            sourceSubgraphSystemId: 'sg-a',
            systemId: 'data-1',
          },
          'data-2': {
            destinationSubgraphSystemId: 'sg-a',
            linkKind: 'data',
            sourceSubgraphSystemId: 'sg-b',
            systemId: 'data-2',
          },
        },
        manualSubgraphsById: subgraphs,
      }),
    ).toThrow('Manual usecase data links contain a directed cycle');
  });

  it('serializes every materialized same-direction data and control link', () => {
    const graphData = createGraphData();
    const firstDataLink = graphData.connections[0];
    const groupedGraphData = {
      ...graphData,
      connections: [
        firstDataLink,
        {...firstDataLink, systemId: 'data-a-b-2'},
        {
          ...firstDataLink,
          linkKind: 'control' as const,
          systemId: 'control-a-b-1',
        },
        {
          ...firstDataLink,
          linkKind: 'control' as const,
          systemId: 'control-a-b-2',
        },
      ],
    };
    const dataLink = {
      destinationSubgraphSystemId: 'sg-b',
      linkKind: 'data' as const,
      sourceSubgraphSystemId: 'sg-a',
    };
    const controlLink = {...dataLink, linkKind: 'control' as const};

    expect(
      buildCreateManualUsecasesRequest({
        graphData: groupedGraphData,
        manualControlLinksById: {
          'control-a-b-1': {...controlLink, systemId: 'control-a-b-1'},
          'control-a-b-2': {...controlLink, systemId: 'control-a-b-2'},
        },
        manualDataLinksById: {
          'data-1': {...dataLink, systemId: 'data-1'},
          'data-a-b-2': {...dataLink, systemId: 'data-a-b-2'},
        },
        manualSubgraphsById: subgraphs,
      }),
    ).toMatchObject({
      includedControlLinkSystemIds: ['control-a-b-1', 'control-a-b-2'],
      includedDataLinkSystemIds: ['data-1', 'data-a-b-2'],
    });
  });
});
