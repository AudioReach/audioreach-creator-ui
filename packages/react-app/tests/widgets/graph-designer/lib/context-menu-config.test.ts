/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

jest.mock('~shared/lib/logger');
jest.mock('~features/graph-designer/lib/multi-select-delete', () => ({
  deleteSelection: jest
    .fn()
    .mockResolvedValue({deletedEdgeIds: [], deletedNodeIds: []}),
}));

import {NODE_KIND} from '~entities/graph';
import {
  getManualLinkGroupId,
  type GraphDesignerStore,
} from '~features/graph-designer';
import {deleteSelection} from '~features/graph-designer/lib/multi-select-delete';
import {
  buildContextMenuConfig,
  containingSubsystemIdOf,
  resolveContextMenuNodeId,
  resolveEdgeLinkType,
  type ContextMenuConfigOptions,
} from '~widgets/graph-designer/lib/context-menu-config';

function makeStore(
  overrides: Partial<GraphDesignerStore> = {},
): GraphDesignerStore {
  return {
    deleteContainer: jest.fn().mockResolvedValue(true),
    deleteLink: jest.fn().mockResolvedValue(true),
    deleteModuleInstance: jest.fn().mockResolvedValue(true),
    deleteSubgraph: jest.fn().mockResolvedValue(true),
    deleteSubsystem: jest.fn().mockResolvedValue(true),
    excludableLinkSystemIds: [],
    excludedLinks: [],
    excludedSubgraphSystemIds: [],
    excludeLink: jest.fn(),
    expandSubsystem: jest.fn().mockResolvedValue(true),
    graphData: {
      connections: [],
      containers: {},
      moduleInstances: {},
      selectedUsecases: [],
      subgraphs: {
        'sg-42': {naturalId: 42, systemId: 'sg-42'} as never,
        'sg-43': {naturalId: 43, systemId: 'sg-43'} as never,
      },
      subsystems: {},
    },
    manualControlLinksById: {},
    manualDataLinksById: {},
    manualLinkGroupsById: {},
    manualSubgraphsById: {},
    mode: 'edit',
    moveToSubsystem: jest.fn().mockResolvedValue(true),
    pairLinksById: {},
    renameSubgraph: jest.fn().mockResolvedValue(undefined),
    renameSubsystemNode: jest.fn().mockResolvedValue(undefined),
    subgraphProvenanceById: {},
    ...overrides,
  } as unknown as GraphDesignerStore;
}

function makeOptions(
  overrides: Partial<ContextMenuConfigOptions> = {},
): ContextMenuConfigOptions {
  return {
    onAddToManualUsecase: jest.fn(),
    onRemoveFromManualUsecase: jest.fn(),
    onRequestMoveToSubsystem: jest.fn(),
    subsystemScoped: false,
    ...overrides,
  };
}

function configFor(store: GraphDesignerStore, options = makeOptions()) {
  return buildContextMenuConfig(() => store, options);
}

function makeInterSubgraphLinkStore(
  excludableLinkSystemIds: string[],
): GraphDesignerStore {
  return makeStore({
    excludableLinkSystemIds,
    graphData: {
      connections: [
        {
          destinationPortSystemId: 'p2',
          destinationSystemId: 'mod-2',
          linkKind: 'data',
          linkType: 'NORMAL',
          sourcePortSystemId: 'p1',
          sourceSystemId: 'mod-1',
          systemId: 'link-1',
        },
      ],
      containers: {},
      moduleInstances: {
        'mod-1': {
          containerSystemId: 'cnt-1',
          displayName: 'Mod 1',
          inputPorts: [],
          moduleDefinitionSystemId: 'def-1',
          moduleName: 'Mod 1',
          moduleType: '',
          outputPorts: [],
          position: {x: 0, y: 0},
          subgraphSystemId: 'sg-1',
          systemId: 'mod-1',
        },
        'mod-2': {
          containerSystemId: 'cnt-2',
          displayName: 'Mod 2',
          inputPorts: [],
          moduleDefinitionSystemId: 'def-2',
          moduleName: 'Mod 2',
          moduleType: '',
          outputPorts: [],
          position: {x: 0, y: 0},
          subgraphSystemId: 'sg-2',
          systemId: 'mod-2',
        },
      },
      selectedUsecases: [],
      subgraphs: {
        'sg-1': {
          containers: [],
          kvVectors: [],
          subgraphName: 'SG1',
          subgraphType: '',
          systemId: 'sg-1',
        },
        'sg-2': {
          containers: [],
          kvVectors: [],
          subgraphName: 'SG2',
          subgraphType: '',
          systemId: 'sg-2',
        },
      },
      subsystems: {},
    },
  });
}

describe('context-menu-config', () => {
  it('uses the shared deletion command for the subgraph Delete button', () => {
    const store = makeStore();
    configFor(store).onAction('delete', {
      kind: 'subgraph',
      node: {
        id: 'subgraph-visual',
        meta: {systemId: 'sg-system-1'},
        nodeKind: NODE_KIND.SUBGRAPH,
      } as never,
    });

    expect(deleteSelection).toHaveBeenCalledWith(
      expect.any(Function),
      ['sg-system-1'],
      [],
    );
  });

  it('uses the shared deletion command for the connection Delete button', () => {
    const store = makeStore();
    configFor(store).onAction('delete', {
      edge: {edgeKind: 'data', id: 'link-system-1'} as never,
      kind: 'data-link',
    });

    expect(deleteSelection).toHaveBeenCalledWith(
      expect.any(Function),
      [],
      ['link-system-1'],
    );
  });

  it('ignores a stale Delete button action after leaving edit mode', () => {
    const store = makeStore({mode: 'view'});
    configFor(store).onAction('delete', {
      edge: {edgeKind: 'data', id: 'link-system-1'} as never,
      kind: 'data-link',
    });

    expect(store.deleteLink).not.toHaveBeenCalled();
    expect(deleteSelection).not.toHaveBeenCalled();
  });

  it('returns no items outside edit mode', () => {
    const config = configFor(makeStore({mode: 'view'}));
    expect(
      config.getItems({
        kind: 'module',
        node: {
          height: 1,
          id: 'module-1',
          label: 'Module',
          moduleId: 1,
          moduleType: 'COPP',
          nodeKind: NODE_KIND.MODULE,
          ports: [],
          width: 1,
          x: 0,
          y: 0,
        },
      }),
    ).toEqual([]);
  });

  it('returns data-port start items when no connection is active', () => {
    const config = configFor(makeStore());
    const withoutConnection = config.getItems({
      connectionInProgress: null,
      kind: 'port',
      nodeId: 'module-1',
      port: {id: 'port-1', portIoType: 'input'},
    });
    expect(withoutConnection.map((item) => item.id)).toEqual([
      'start-connection',
      'start-ec-link',
      'start-interUsecase-data-link',
    ]);
  });

  it('returns control-port start items when no connection is active', () => {
    const config = configFor(makeStore());
    const items = config.getItems({
      connectionInProgress: null,
      kind: 'port',
      nodeId: 'module-1',
      port: {id: 'port-1', portIoType: 'control'},
    });
    expect(items.map((item) => item.id)).toEqual([
      'start-connection',
      'start-interUsecase-control-link',
    ]);
  });

  // Verifies that Add is dispatched with the domain subgraph ID for both node forms.
  it.each([
    ['normal', 'end-connection'],
    ['EC', 'complete-ec-link'],
    ['interUsecase', 'complete-interUsecase-data-link'],
  ] as const)('returns %s data completion item', (edgeMode, itemId) => {
    const config = configFor(makeStore());
    const items = config.getItems({
      connectionInProgress: {edgeMode},
      kind: 'port',
      nodeId: 'module-1',
      port: {id: 'port-1', portIoType: 'input'},
    });
    expect(items.map((item) => item.id)).toEqual([itemId]);
  });

  it('returns the InterUsecase control completion item for a control port', () => {
    const config = configFor(makeStore());
    const items = config.getItems({
      connectionInProgress: {edgeMode: 'interUsecase'},
      kind: 'port',
      nodeId: 'module-1',
      port: {id: 'port-1', portIoType: 'control'},
    });
    expect(items).toEqual([
      {
        id: 'complete-interUsecase-control-link',
        label: 'Complete InterUsecase Control Link',
      },
    ]);
  });

  // Verifies that Remove is dispatched with the domain subgraph ID for both node forms.
  it.each([
    ['start-connection', {command: 'start', edgeMode: 'normal'}],
    ['start-ec-link', {command: 'start', edgeMode: 'EC'}],
    [
      'start-interUsecase-data-link',
      {command: 'start', edgeMode: 'interUsecase'},
    ],
    [
      'start-interUsecase-control-link',
      {command: 'start', edgeMode: 'interUsecase'},
    ],
    ['end-connection', {command: 'complete'}],
    ['complete-ec-link', {command: 'complete'}],
    ['complete-interUsecase-data-link', {command: 'complete'}],
    ['complete-interUsecase-control-link', {command: 'complete'}],
  ] as const)('maps %s to a connection command', (actionId, command) => {
    const config = configFor(makeStore());
    const target = {
      connectionInProgress: null,
      kind: 'port',
      nodeId: 'module-1',
      port: {id: 'port-1', portIoType: 'input'},
    } as const;

    expect(config.onAction(actionId, target)).toEqual(command);
  });

  it('shows exclude-link for excludable inter-subgraph edges', () => {
    const store = makeInterSubgraphLinkStore(['link-1']);
    const config = configFor(store);
    const items = config.getItems({
      edge: {
        edgeKind: 'data',
        id: 'link-1',
        sourceNodeId: 'a',
        sourcePortId: 'p1',
        targetNodeId: 'b',
        targetPortId: 'p2',
      },
      kind: 'data-link',
    });
    expect(items.map((item) => item.id)).toEqual(['delete', 'exclude-link']);
  });

  it('hides exclude-link for inter-subgraph edges outside the eligibility list', () => {
    const store = makeInterSubgraphLinkStore([]);
    const config = configFor(store);

    const items = config.getItems({
      edge: {
        edgeKind: 'data',
        id: 'link-1',
        sourceNodeId: 'mod-1',
        sourcePortId: 'p1',
        targetNodeId: 'mod-2',
        targetPortId: 'p2',
      },
      kind: 'data-link',
    });

    expect(items.map((item) => item.id)).toEqual(['delete']);
  });

  it('shows exclude-subgraph for eligible pre-loaded subgraphs', () => {
    const store = makeStore({
      graphData: {
        connections: [],
        containers: {},
        moduleInstances: {},
        selectedUsecases: [],
        subgraphs: {
          'sg-1': {
            containers: [],
            kvVectors: [],
            subgraphName: 'SG1',
            subgraphType: '',
            systemId: 'sg-1',
          },
        },
        subsystems: {},
      },
      subgraphProvenanceById: {'sg-1': 'pre-loaded'},
    });
    const config = configFor(store);

    const items = config.getItems({
      kind: 'subgraph',
      node: {
        height: 1,
        id: 'sg-1',
        label: 'SG1',
        meta: {subgraphSystemId: 'sg-1', systemId: 'sg-1'},
        nodeKind: NODE_KIND.SUBGRAPH,
        ports: [],
        subgraphId: 1,
        width: 1,
        x: 0,
        y: 0,
      },
    });

    expect(items.map((item) => item.id)).toContain('exclude-subgraph');
  });

  it('hides exclude-subgraph for newly-created subgraphs', () => {
    const store = makeStore({
      graphData: {
        connections: [],
        containers: {},
        moduleInstances: {},
        selectedUsecases: [],
        subgraphs: {
          'sg-1': {
            containers: [],
            kvVectors: [],
            subgraphName: 'SG1',
            subgraphType: '',
            systemId: 'sg-1',
          },
        },
        subsystems: {},
      },
      subgraphProvenanceById: {'sg-1': 'newly-created'},
    });
    const config = configFor(store);

    const items = config.getItems({
      kind: 'subgraph',
      node: {
        height: 1,
        id: 'sg-1',
        label: 'SG1',
        meta: {subgraphSystemId: 'sg-1', systemId: 'sg-1'},
        nodeKind: NODE_KIND.SUBGRAPH,
        ports: [],
        subgraphId: 1,
        width: 1,
        x: 0,
        y: 0,
      },
    });

    expect(items.map((item) => item.id)).not.toContain('exclude-subgraph');
  });

  it('dispatches exclude-subgraph to the graph designer store', () => {
    const store = makeStore({excludeSubgraph: jest.fn()});
    const config = configFor(store);
    const target = {
      kind: 'subgraph',
      node: {
        height: 1,
        id: 'sg-1',
        label: 'SG1',
        meta: {subgraphSystemId: 'sg-1', systemId: 'sg-1'},
        nodeKind: NODE_KIND.SUBGRAPH,
        ports: [],
        subgraphId: 1,
        width: 1,
        x: 0,
        y: 0,
      },
    } as const;

    config.onAction('exclude-subgraph', target);

    expect(store.excludeSubgraph).toHaveBeenCalledWith(
      expect.any(Function),
      'sg-1',
    );
  });

  it('suppresses structural actions only for the active boundary subsystem', () => {
    const config = configFor(
      makeStore({
        activeSubsystemId: 'ss-1',
        graphData: {
          connections: [],
          containers: {},
          moduleInstances: {},
          selectedUsecases: [],
          subgraphs: {},
          subsystems: {
            'ss-1': {
              childSubsystemIds: [],
              controlPorts: [],
              dataPorts: [],
              subgraphs: [],
              subsystemId: 'ss-1',
              subsystemName: 'Boundary',
            },
          },
        },
      }),
    );

    expect(
      config.getItems({kind: 'subsystem', node: {id: 'ss-1'} as never}),
    ).toEqual([]);
    expect(
      config
        .getItems({
          connectionInProgress: null,
          kind: 'port',
          nodeId: 'ss-1',
          port: {id: 'port-1', portIoType: 'input'},
        })
        .map((item) => item.id),
    ).toEqual([
      'start-connection',
      'start-ec-link',
      'start-interUsecase-data-link',
    ]);
    expect(
      config
        .getItems({
          edge: {
            edgeKind: 'data',
            id: 'inner-link',
            sourceNodeId: 'module-1',
            sourcePortId: 'p1',
            targetNodeId: 'module-2',
            targetPortId: 'p2',
          },
          kind: 'data-link',
        })
        .map((item) => item.id),
    ).toEqual(['delete']);
  });

  // Verifies that subsystem placement actions are hidden outside scoped views.
  it('hides subsystem move actions outside subsystem-scoped mode', () => {
    const config = configFor(makeStore(), makeOptions());

    for (const target of [
      {kind: 'subgraph', node: {parentId: 'parent'} as never},
      {kind: 'subsystem', node: {id: 'ss-2', parentId: 'parent'} as never},
    ] as const) {
      const itemIds = config.getItems(target).map((item) => item.id);
      expect(itemIds).not.toContain('move-to-subsystem');
      expect(itemIds).not.toContain('remove-from-subsystem');
    }
  });

  // Verifies that scoped views expose the applicable subsystem placement actions.
  it('shows subsystem move actions in subsystem-scoped mode', () => {
    const config = configFor(makeStore(), makeOptions({subsystemScoped: true}));

    expect(
      config
        .getItems({
          kind: 'subgraph',
          node: {parentId: undefined} as never,
        })
        .map((item) => item.id),
    ).toEqual(['delete', 'move-to-subsystem']);
    expect(
      config
        .getItems({
          kind: 'subsystem',
          node: {id: 'ss-1', parentId: 'parent'} as never,
        })
        .map((item) => item.id),
    ).toEqual([
      'delete',
      'move-to-subsystem',
      'remove-from-subsystem',
      'expand',
    ]);
  });

  it('shows Add for an unselected subgraph and Remove for a selected proxy', () => {
    const config = configFor(makeStore());
    const manualActionIds = [
      'add-to-manual-usecase',
      'remove-from-manual-usecase',
    ];
    expect(
      config
        .getItems({kind: 'subgraph', node: {subgraphId: 42} as never})
        .map((item) => item.id),
    ).toContain('add-to-manual-usecase');

    const selectedConfig = configFor(
      makeStore({
        manualSubgraphsById: {
          'sg-43': {systemId: 'sg-43', valueSystemIds: []},
        },
      }),
    );
    expect(
      selectedConfig
        .getItems({kind: 'subgraph-proxy', node: {subgraphId: 43} as never})
        .map((item) => item.id),
    ).toContain('remove-from-manual-usecase');
    for (const target of [
      {kind: 'module', node: {} as never},
      {kind: 'container', node: {} as never},
    ] as const) {
      expect(config.getItems(target).map((item) => item.id)).not.toEqual(
        expect.arrayContaining(manualActionIds),
      );
    }
  });

  it('uses add-link until endpoints are selected and dispatches canonical links', () => {
    const graphData = {
      connections: [
        {
          destinationSystemId: 'module-2',
          linkKind: 'data',
          sourceSystemId: 'module-1',
          systemId: 'data-1',
        },
        {
          destinationSystemId: 'module-2',
          linkKind: 'control',
          sourceSystemId: 'module-1',
          systemId: 'control-1',
        },
      ],
      containers: {},
      moduleInstances: {
        'module-1': {subgraphSystemId: 'sg-42'},
        'module-2': {subgraphSystemId: 'sg-43'},
      },
      selectedUsecases: [],
      subgraphs: {
        'sg-42': {naturalId: 42, systemId: 'sg-42'},
        'sg-43': {naturalId: 43, systemId: 'sg-43'},
      },
      subsystems: {},
    } as never;
    const levelView = {
      levelId: 'level-1',
      subgraphs: [
        {id: 'sg-42', nodeKind: 'subgraph'},
        {id: 'sg-43', nodeKind: 'subgraph'},
      ],
    } as never;
    const dataTarget = {
      edge: {
        id: 'data-1',
        sourceNodeId: 'sg-42',
        targetNodeId: 'sg-43',
      } as never,
      kind: 'data-link' as const,
    };
    const unselectedConfig = configFor(
      makeStore({effectiveLevelView: levelView, graphData}),
    );
    const unavailableAdd = unselectedConfig
      .getItems(dataTarget)
      .find((item) => item.id === 'add-link');
    expect(unavailableAdd).toMatchObject({
      disabled: true,
      tooltip: 'Both endpoint subgraphs must be added first',
    });

    const onAddToManualUsecase = jest.fn();
    const config = configFor(
      makeStore({
        effectiveLevelView: levelView,
        graphData,
        manualSubgraphsById: {
          'sg-42': {systemId: 'sg-42', valueSystemIds: []},
          'sg-43': {systemId: 'sg-43', valueSystemIds: []},
        },
      }),
      makeOptions({onAddToManualUsecase}),
    );
    for (const target of [
      {edge: {...dataTarget.edge, id: 'data-1'} as never, kind: 'data-link'},
      {
        edge: {...dataTarget.edge, id: 'data-1'} as never,
        kind: 'proxy-data-link',
      },
      {
        edge: {...dataTarget.edge, id: 'control-1'} as never,
        kind: 'control-link',
      },
      {
        edge: {...dataTarget.edge, id: 'control-1'} as never,
        kind: 'proxy-control-link',
      },
    ] as const) {
      const addItem = config
        .getItems(target)
        .find((item) => item.id === 'add-link');
      expect(addItem).toMatchObject({disabled: false});
      expect(config.getItems(target).map((item) => item.id)).not.toEqual(
        expect.arrayContaining([
          'add-to-manual-usecase',
          'remove-from-manual-usecase',
        ]),
      );
      config.onAction('add-link', target);
    }
    expect(onAddToManualUsecase).toHaveBeenCalledWith({
      kind: 'link',
      link: {
        destinationSubgraphSystemId: 'sg-43',
        linkKind: 'data',
        sourceSubgraphSystemId: 'sg-42',
        systemId: 'data-1',
      },
    });
    expect(onAddToManualUsecase).toHaveBeenCalledWith({
      kind: 'link',
      link: {
        destinationSubgraphSystemId: 'sg-43',
        linkKind: 'control',
        sourceSubgraphSystemId: 'sg-42',
        systemId: 'control-1',
      },
    });
  });

  it.each([
    ['data-1', 'data-link'],
    ['data-2', 'proxy-data-link'],
    ['control-1', 'control-link'],
    ['control-2', 'proxy-control-link'],
  ] as const)(
    'shows remove-link for a selected same-direction %s peer',
    (id, kind) => {
      const graphData = {
        connections: [
          {
            destinationSystemId: 'module-2',
            linkKind: 'data',
            sourceSystemId: 'module-1',
            systemId: 'data-1',
          },
          {
            destinationSystemId: 'module-2',
            linkKind: 'data',
            sourceSystemId: 'module-1',
            systemId: 'data-2',
          },
          {
            destinationSystemId: 'module-2',
            linkKind: 'control',
            sourceSystemId: 'module-1',
            systemId: 'control-1',
          },
          {
            destinationSystemId: 'module-2',
            linkKind: 'control',
            sourceSystemId: 'module-1',
            systemId: 'control-2',
          },
          {
            destinationSystemId: 'module-1',
            linkKind: 'data',
            sourceSystemId: 'module-2',
            systemId: 'data-reverse',
          },
        ],
        containers: {},
        moduleInstances: {
          'module-1': {subgraphSystemId: 'sg-42'},
          'module-2': {subgraphSystemId: 'sg-43'},
        },
        selectedUsecases: [],
        subgraphs: {
          'sg-42': {naturalId: 42, systemId: 'sg-42'},
          'sg-43': {naturalId: 43, systemId: 'sg-43'},
        },
        subsystems: {},
      } as never;
      const groupId = getManualLinkGroupId({
        destinationSubgraphSystemId: 'sg-43',
        sourceSubgraphSystemId: 'sg-42',
      });
      const config = configFor(
        makeStore({
          effectiveLevelView: {
            levelId: 'level-1',
            subgraphs: [
              {id: 'sg-42', nodeKind: 'subgraph'},
              {id: 'sg-43', nodeKind: 'subgraph'},
            ],
          } as never,
          graphData,
          manualLinkGroupsById: {
            [groupId]: {
              destinationSubgraphSystemId: 'sg-43',
              sourceSubgraphSystemId: 'sg-42',
            },
          },
          manualSubgraphsById: {
            'sg-42': {systemId: 'sg-42', valueSystemIds: []},
            'sg-43': {systemId: 'sg-43', valueSystemIds: []},
          },
        }),
      );

      expect(
        config
          .getItems({
            edge: {
              id,
              sourceNodeId: 'sg-42',
              targetNodeId: 'sg-43',
            } as never,
            kind,
          })
          .map((item) => item.id),
      ).toContain('remove-link');
      expect(
        config
          .getItems({
            edge: {
              id: 'data-reverse',
              sourceNodeId: 'sg-43',
              targetNodeId: 'sg-42',
            } as never,
            kind: 'data-link',
          })
          .map((item) => item.id),
      ).toEqual(expect.arrayContaining(['add-link']));
      expect(
        config
          .getItems({
            edge: {
              id: 'data-reverse',
              sourceNodeId: 'sg-43',
              targetNodeId: 'sg-42',
            } as never,
            kind: 'data-link',
          })
          .map((item) => item.id),
      ).not.toContain('remove-link');
    },
  );

  // Verifies that Expand uses the subsystem domain ID rather than the visual node ID.
  it('expands a subsystem using its domain subsystem id', () => {
    const store = makeStore({
      graphData: {
        connections: [],
        containers: {},
        moduleInstances: {},
        selectedUsecases: [],
        subgraphs: {},
        subsystems: {
          'ss-domain': {
            childSubsystemIds: [],
            controlPorts: [],
            dataPorts: [],
            subgraphs: [],
            subsystemId: 'ss-domain',
            subsystemName: 'Subsystem',
          },
        },
      },
    });
    const config = configFor(store);

    config.onAction('expand', {
      kind: 'subsystem',
      node: {
        id: 'visual-subsystem-id',
        meta: {systemId: 'ss-domain'},
        subsystemId: 'ss-domain',
      } as never,
    });

    expect(store.expandSubsystem).toHaveBeenCalledWith(
      expect.any(Function),
      'ss-domain',
    );
  });

  it.each([
    ['subgraph', 42, 'sg-42'],
    ['subgraph-proxy', 43, 'sg-43'],
  ] as const)(
    'calls the add manual-usecase handler for %s',
    (kind, subgraphId, systemId) => {
      const onAddToManualUsecase = jest.fn();
      const config = configFor(
        makeStore(),
        makeOptions({onAddToManualUsecase}),
      );

      config.onAction('add-to-manual-usecase', {
        kind,
        node: {subgraphId} as never,
      });

      expect(onAddToManualUsecase).toHaveBeenCalledTimes(1);
      expect(onAddToManualUsecase).toHaveBeenCalledWith({
        kind: 'subgraph',
        systemId,
      });
    },
  );

  it.each([
    ['subgraph', 42, 'sg-42'],
    ['subgraph-proxy', 43, 'sg-43'],
  ] as const)(
    'calls the remove manual-usecase handler for %s',
    (kind, subgraphId, systemId) => {
      const onRemoveFromManualUsecase = jest.fn();
      const config = configFor(
        makeStore({
          manualSubgraphsById: {
            [systemId]: {systemId, valueSystemIds: []},
          },
        }),
        makeOptions({onRemoveFromManualUsecase}),
      );

      config.onAction('remove-from-manual-usecase', {
        kind,
        node: {subgraphId} as never,
      });

      expect(onRemoveFromManualUsecase).toHaveBeenCalledTimes(1);
      expect(onRemoveFromManualUsecase).toHaveBeenCalledWith({
        kind: 'subgraph',
        systemId,
      });
    },
  );

  it('resolves context-menu node ids from system metadata', () => {
    expect(
      resolveContextMenuNodeId({
        kind: 'subgraph',
        node: {
          height: 1,
          id: 'subgraph-visual',
          label: 'SG',
          meta: {subgraphSystemId: 'sg-1', systemId: 'sg-1'},
          nodeKind: NODE_KIND.SUBGRAPH,
          subgraphSystemId: 1,
          width: 1,
          x: 0,
          y: 0,
        },
      }),
    ).toBe('sg-1');
  });

  it('moves a node to the top level', () => {
    const store = makeStore();
    const onRequestMoveToSubsystem = jest.fn();
    const config = configFor(store, makeOptions({onRequestMoveToSubsystem}));

    config.onAction('move-to-subsystem', {
      kind: 'subgraph',
      node: {
        height: 1,
        id: 'subgraph-visual',
        label: 'SG',
        meta: {subgraphSystemId: 'sg-1', systemId: 'sg-1'},
        nodeKind: NODE_KIND.SUBGRAPH,
        subgraphSystemId: 1,
        width: 1,
        x: 0,
        y: 0,
      },
    });

    expect(onRequestMoveToSubsystem).toHaveBeenCalledWith('sg-1');
    expect(store.moveToSubsystem).not.toHaveBeenCalled();
  });

  it('resolves the subsystem a subgraph currently sits in', () => {
    const store = makeStore({
      graphData: {
        connections: [],
        containers: {},
        moduleInstances: {},
        selectedUsecases: [],
        subgraphs: {},
        subsystems: {
          'ss-1': {
            childSubsystemIds: [],
            controlPorts: [],
            dataPorts: [],
            subgraphs: ['sg-1'],
            subsystemId: 'ss-1',
            subsystemName: 'Subsystem',
          },
        },
      },
    });

    expect(containingSubsystemIdOf(store.graphData, 'sg-1')).toBe('ss-1');
  });

  it.each([
    ['data-link', 'data'],
    ['proxy-data-link', 'data'],
    ['control-link', 'control'],
    ['proxy-control-link', 'control'],
  ] as const)('resolves %s to %s', (kind, linkType) => {
    expect(resolveEdgeLinkType({edge: {id: 'e'} as never, kind})).toBe(
      linkType,
    );
  });

  describe('subgraph link add/remove items', () => {
    const edge = (sourceNodeId: string, targetNodeId: string) => ({
      edge: {
        edgeKind: 'data' as const,
        id: 'e1',
        sourceNodeId,
        sourcePortId: 'p1',
        targetNodeId,
        targetPortId: 'p2',
      },
      kind: 'data-link' as const,
    });
    const levelView = {
      levelId: 'l',
      subgraphs: [
        {id: 'sg1', nodeKind: 'subgraph'},
        {id: 'sg2', nodeKind: 'subgraph'},
      ],
    };
    const graphData = {
      connections: [
        {
          destinationSystemId: 'module-2',
          linkKind: 'data',
          sourceSystemId: 'module-1',
          systemId: 'e1',
        },
      ],
      containers: {},
      moduleInstances: {
        'module-1': {subgraphSystemId: 'sg-42'},
        'module-2': {subgraphSystemId: 'sg-43'},
      },
      selectedUsecases: [],
      subgraphs: {
        'sg-42': {naturalId: 42, systemId: 'sg-42'},
        'sg-43': {naturalId: 43, systemId: 'sg-43'},
      },
      subsystems: {},
    } as never;
    const makeLinkStore = (overrides: Partial<GraphDesignerStore> = {}) =>
      makeStore({graphData, ...overrides});

    it('adds disabled Add for an unselected subgraph-to-subgraph link', () => {
      const config = configFor(
        makeLinkStore({effectiveLevelView: levelView} as never),
      );
      expect(
        config.getItems(edge('sg1', 'sg2')).map((item) => item.id),
      ).toEqual(['delete', 'add-link']);
    });

    it('adds disabled Add for module links across different subgraphs', () => {
      const config = configFor(
        makeLinkStore({
          effectiveLevelView: {
            containers: [{id: 'c1', parentId: 'sg2'}],
            levelId: 'l',
            modules: [
              {id: 'm1', parentId: 'sg1'},
              {id: 'm2', parentId: 'c1'},
            ],
            subgraphs: [
              {id: 'sg1', nodeKind: 'subgraph'},
              {id: 'sg2', nodeKind: 'subgraph'},
            ],
          },
        } as never),
      );
      expect(config.getItems(edge('m1', 'm2')).map((item) => item.id)).toEqual([
        'delete',
        'add-link',
      ]);
    });

    it('adds disabled Add for links between collapsed subgraph proxies', () => {
      const config = configFor(
        makeLinkStore({
          effectiveLevelView: {
            levelId: 'l',
            subgraphProxies: [
              {id: 'p1', nodeKind: 'subgraph-proxy'},
              {id: 'p2', nodeKind: 'subgraph-proxy'},
            ],
          },
        } as never),
      );
      expect(config.getItems(edge('p1', 'p2')).map((item) => item.id)).toEqual([
        'delete',
        'add-link',
      ]);
    });

    it('offers only disabled Add on locked collapsed proxy links', () => {
      const config = configFor(
        makeLinkStore({
          effectiveLevelView: {
            levelId: 'l',
            subgraphProxies: [
              {id: 'p1', nodeKind: 'subgraph-proxy'},
              {id: 'p2', nodeKind: 'subgraph-proxy'},
            ],
          },
        } as never),
      );
      const target = edge('p1', 'p2');
      expect(
        config
          .getItems({...target, edge: {...target.edge, locked: true}})
          .map((item) => item.id),
      ).toEqual(['add-link']);
    });

    it('omits Add/Remove for links inside one subgraph', () => {
      const config = configFor(
        makeLinkStore({
          effectiveLevelView: {
            levelId: 'l',
            modules: [
              {id: 'm1', parentId: 'sg1'},
              {id: 'm2', parentId: 'sg1'},
            ],
            subgraphs: [{id: 'sg1', nodeKind: 'subgraph'}],
          },
        } as never),
      );
      expect(config.getItems(edge('m1', 'm2')).map((item) => item.id)).toEqual([
        'delete',
      ]);
    });

    it('omits Add/Remove when an end is not a subgraph', () => {
      const config = configFor(
        makeLinkStore({effectiveLevelView: levelView} as never),
      );
      expect(
        config.getItems(edge('sg1', 'module-1')).map((item) => item.id),
      ).toEqual(['delete']);
    });
  });
});
