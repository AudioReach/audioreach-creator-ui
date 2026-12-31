/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

jest.mock('~shared/lib/logger');

import {NODE_KIND, type LevelView, type NodeKind} from '~entities/graph';
import {
  buildLevelViewFromGraphData,
  buildSubsystemLevelViewFromGraphData,
} from '~widgets/graph-designer/lib/level-view-adapter';
import type {
  ContextMenuTarget,
  NodeDisplayConfig,
  SelectionChangePayload,
  ViewportState,
  VisualizerContextMenuConfig,
} from '~features/usecase-visualizer';

const mockWorkflowUsecaseData = {
  isLoading: false,
  resolvedData: [] as UsecaseCategory[],
};
let mockVisualizerProps: MockUsecaseVisualizerProps | null = null;
const mockConnectPorts = jest.fn().mockResolvedValue(true);
const mockAddToRecentlySelected = jest.fn();

interface MockUsecaseVisualizerProps {
  contextMenu?: VisualizerContextMenuConfig;
  eventHandlers?: {
    onEdgeConnected?: (payload: {
      edgeKind: 'control' | 'data';
      edgeMode: 'EC' | 'interUsecase' | 'normal';
      sourceNodeId: string;
      sourcePortId: string;
      targetNodeId: string;
      targetPortId: string;
    }) => void;
    onNodeDoubleClick?: (
      nodeId: string,
      nodeKind: NodeKind,
      label: string,
    ) => void;
    onNodeDragEnd?: (payload: {
      correctedPositions?: Record<string, {x: number; y: number}>;
      nodeId: string;
      position: {x: number; y: number};
      resizedParents?: Record<string, {height: number; width: number}>;
    }) => void;
    onNodeDropped?: (payload: {
      dropData: string;
      position: {x: number; y: number};
      targetContainerId?: string;
      targetSubgraphId?: string;
    }) => void;
    onSelectionChange?: (payload: SelectionChangePayload) => void;
    onSelectionDeleted?: (payload: {
      edgeIds: string[];
      nodeIds: string[];
    }) => void;
    onViewportChange?: (viewport: ViewportState) => void;
  };
  graph?: LevelView;
  initialSelection?: Pick<
    SelectionChangePayload,
    'selectedEdges' | 'selectedNodes'
  >;
  initialViewport?: ViewportState;
  rendering?: {nodeDisplayConfig?: NodeDisplayConfig};
}

jest.mock('@qualcomm-ui/react/button', () => {
  const React = jest.requireActual('react');
  return {
    Button: ({
      children,
      emphasis: _emphasis,
      size: _size,
      variant: _variant,
      ...props
    }: {
      children: unknown;
      emphasis?: unknown;
      onClick?: () => void;
      size?: unknown;
      variant?: unknown;
    }) => React.createElement('button', props, children),
  };
});

jest.mock('@qualcomm-ui/react/dialog', () => {
  const React = jest.requireActual('react');
  return {
    Dialog: {
      Body: ({children}: {children: unknown}) =>
        React.createElement('div', {}, children),
      Description: ({children}: {children: unknown}) =>
        React.createElement('p', {}, children),
      FloatingPortal: ({children}: {children: unknown}) =>
        React.createElement('div', {}, children),
      Footer: ({children}: {children: unknown}) =>
        React.createElement('div', {}, children),
      Heading: ({children}: {children: unknown}) =>
        React.createElement('h2', {}, children),
      IndicatorIcon: () => React.createElement('span', {}),
      Root: ({children, open}: {children: unknown; open: boolean}) =>
        open ? React.createElement('div', {}, children) : null,
    },
  };
});

jest.mock('~features/graph-designer/ui/apply-discard-controls', () => ({
  ApplyDiscardControls: ({
    projectId,
  }: {
    projectId: string;
    selectedUsecaseSystemIds: string[];
  }) => <div data-testid="apply-discard-controls">{projectId}</div>,
}));

jest.mock(
  '~widgets/graph-designer/ui/use-subgraph-kv-metadata-refresh',
  () => ({
    useSubgraphKvMetadataRefresh: jest.fn(() => jest.fn()),
  }),
);

jest.mock('~widgets/graph-designer/lib/context-menu-config', () => ({
  buildContextMenuConfig: jest.fn(() => ({
    getItems: jest.fn(() => []),
    onAction: jest.fn(),
  })),
}));

jest.mock('~features/graph-designer/lib/link-operations', () => ({
  createLinkOperations: jest.fn(() => ({connectPorts: mockConnectPorts})),
}));

jest.mock('~features/graph-designer/lib/multi-select-delete', () => ({
  deleteSelection: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('~features/usecase-selection', () => ({
  UsecaseSelectionControl: () => (
    <div data-testid="usecase-selection-control" />
  ),
  useUsecaseSelectionControlStore: (
    selector: (state: {
      addToRecentlySelected: typeof mockAddToRecentlySelected;
    }) => unknown,
  ) => selector({addToRecentlySelected: mockAddToRecentlySelected}),
  useWorkflowUsecaseData: () => mockWorkflowUsecaseData,
}));

let capturedContextMenu: VisualizerContextMenuConfig | undefined;

const mockUsecaseVisualizer = (props: MockUsecaseVisualizerProps) => {
  mockVisualizerProps = props;
  capturedContextMenu = props.contextMenu;
  return (
    <div data-testid="usecase-visualizer">
      {props.graph?.modules?.map((module) => (
        <span key={module.id} data-testid="canvas-module">
          {module.label}
        </span>
      ))}
    </div>
  );
};

jest.mock('~features/usecase-visualizer', () => ({
  NODE_DIMENSIONS: {
    container: {headerHeight: 32, padding: 16},
    module: {minWidth: 160},
    subgraph: {headerHeight: 40, padding: 16},
    subgraphProxy: {height: 72, width: 160},
    subsystem: {baseHeight: 120, width: 240},
  },
  UsecaseVisualizer: (props: MockUsecaseVisualizerProps) =>
    mockUsecaseVisualizer(props),
  VISUALIZER_MODE: {EDIT: 'edit', READONLY: 'readonly'},
}));

const mockPortConnectionsInfo: {
  close: jest.Mock;
  open: jest.Mock;
  resolveConnectionUsecases: jest.Mock;
  state: {[key: string]: unknown; status: string};
} = {
  close: jest.fn(),
  open: jest.fn(),
  resolveConnectionUsecases: jest.fn(),
  state: {status: 'closed'},
};

let capturedPopupProps: PortConnectionsInfoPopupProps | undefined;

const mockPortConnectionsInfoPopup = (props: PortConnectionsInfoPopupProps) => {
  capturedPopupProps = props;
  return props.open ? <div data-testid="port-connections-info-popup" /> : null;
};

jest.mock('~features/port-connections-info', () => ({
  PortConnectionsInfoPopup: (props: PortConnectionsInfoPopupProps) =>
    mockPortConnectionsInfoPopup(props),
  usePortConnectionsInfo: () => mockPortConnectionsInfo,
}));

jest.mock('~features/search-component', () => ({
  SearchComponent: () => <div data-testid="search-component" />,
}));

jest.mock('~widgets/graph-designer/lib/level-view-layout', () => ({
  layoutLevelView: jest.fn((levelView: LevelView) => ({
    then: (resolve: (view: LevelView) => void) => resolve(levelView),
  })),
}));

jest.mock('~widgets/graph-designer/lib/level-view-adapter', () => {
  const actual = jest.requireActual(
    '~widgets/graph-designer/lib/level-view-adapter',
  );
  return {
    ...actual,
    buildLevelViewFromGraphData: jest.fn(actual.buildLevelViewFromGraphData),
    buildSubsystemLevelViewFromGraphData: jest.fn(
      actual.buildSubsystemLevelViewFromGraphData,
    ),
  };
});

jest.mock('~widgets/module-data-tab', () => ({
  ModuleDataTab: () => <div data-testid="module-data-tab" />,
}));

jest.mock('~widgets/project-layout/project-layout-manager', () => ({
  tabLayoutService: {
    createProjectTab: jest.fn(),
  },
}));

jest.mock('~widgets/graph-designer/ui/display-options-popover', () => ({
  DisplayOptionsPopover: () => <div data-testid="display-options-popover" />,
}));

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import {
  getUsecaseKeyValueKey,
  type UsecaseCategory,
  type UsecaseDto,
  type UsecaseItem,
} from '~entities/usecases';
import {
  GraphDesignerStoreContext,
  type GraphDesignerStore,
} from '~features/graph-designer';
import {SubsystemBrowser} from '~features/subsystem-browser/ui/subsystem-browser';
import {deleteSelection} from '~features/graph-designer/lib/multi-select-delete';
import {createGraphDesignerStore} from '~features/graph-designer/model/graph-designer-store';
import type {UsecaseGraphData} from '~features/graph-designer/model/graph-data-slice';
import type {PortConnectionsInfoPopupProps} from '~features/port-connections-info';
import {
  ConfigurationItemType,
  keyConfiguratorStoreManager,
} from '~features/key-configurator';
import {
  DEFAULT_USER_PREFERENCES,
  type UserPreferences,
} from '~shared/config/user-preferences-types';
import {ConfigFileManager} from '~shared/config/config-manager';
import {SideNavProvider} from '~shared/controls/side-nav-provider';
import {logger} from '~shared/lib/logger';
import {createProjectStore, ProjectStoreContext} from '~shared/store';
import {TabType} from '~shared/store/project-layout.types';
import type {SubsystemBrowserTreeNode} from '~shared/store/tab-store-slices/subsystem-slice';
import {buildContextMenuConfig} from '~widgets/graph-designer/lib/context-menu-config';
import {layoutLevelView} from '~widgets/graph-designer/lib/level-view-layout';
import {tabLayoutService} from '~widgets/project-layout/project-layout-manager';
import GraphDesigner from '~widgets/graph-designer/ui/graph-designer';

const PROJECT_ID = 'proj-1';

beforeEach(() => {
  mockVisualizerProps = null;
  mockWorkflowUsecaseData.isLoading = false;
  mockWorkflowUsecaseData.resolvedData = [];
  jest.clearAllMocks();
});

function makeGraphData(): UsecaseGraphData {
  return {
    connections: [],
    containers: {
      'cnt-1': {
        moduleInstances: ['mod-1'],
        subgraphSystemId: 'sg-1',
        systemId: 'cnt-1',
      },
    },
    moduleInstances: {
      'mod-1': {
        containerSystemId: 'cnt-1',
        displayName: 'Module 1',
        inputPorts: [],
        moduleDefinitionSystemId: 'module-1',
        moduleName: 'Module 1',
        moduleType: '',
        naturalId: 1,
        outputPorts: [],
        position: {x: 0, y: 0},
        subgraphSystemId: 'sg-1',
        systemId: 'mod-1',
      },
    },
    selectedUsecases: ['uc-1'],
    subgraphs: {
      'sg-1': {
        containers: ['cnt-1'],
        subgraphName: 'Subgraph 1',
        subgraphType: '',
        systemId: 'sg-1',
      },
    },
    subsystems: {},
  };
}

function makeUserPreferences(
  visualization: Partial<UserPreferences['visualization']>,
): UserPreferences {
  return {
    ...DEFAULT_USER_PREFERENCES,
    visualization: {
      ...DEFAULT_USER_PREFERENCES.visualization,
      ...visualization,
    },
  };
}

function makeSubsystemGraphData(): UsecaseGraphData {
  const graphData = makeGraphData();
  return {
    ...graphData,
    subsystems: {
      'subsystem-1': {
        childSubsystemIds: [],
        controlPorts: [],
        dataPorts: [],
        subgraphs: ['sg-1'],
        subsystemId: 'subsystem-1',
        subsystemName: 'Subsystem 1',
      },
    },
  };
}

function makeBoundaryGraphData(): UsecaseGraphData {
  const graphData = makeSubsystemGraphData();
  return {
    ...graphData,
    connections: [
      {
        destinationPortSystemId: 'in-1',
        destinationSystemId: 'mod-1',
        linkKind: 'data',
        linkType: 'NORMAL',
        sourcePortSystemId: 'out-1',
        sourceSystemId: 'mod-1',
        systemId: 'inner-boundary-link',
      },
    ],
    subsystems: {
      'child-ss': {
        childSubsystemIds: [],
        controlPorts: [],
        dataPorts: [],
        parentSubsystemId: 'ss-1',
        subgraphs: [],
        subsystemId: 'child-ss',
        subsystemName: 'Child Subsystem',
      },
      'ss-1': {
        childSubsystemIds: ['child-ss'],
        controlPorts: [],
        dataPorts: [],
        id: 'ss-1',
        subgraphs: ['sg-1'],
        subsystemId: 'ss-1',
        subsystemName: 'Boundary Subsystem',
      },
    },
  };
}

function renderGraphDesigner(options?: {
  activeSubsystemId?: string | null;
  addModuleToEmptyCanvas?: GraphDesignerStore['addModuleToEmptyCanvas'];
  graphData?: UsecaseGraphData;
  placeSubgraphFromPalette?: GraphDesignerStore['placeSubgraphFromPalette'];
  renderSubsystemBrowser?: boolean;
  subgraphProvenanceById?: GraphDesignerStore['subgraphProvenanceById'];
  subsystemData?: SubsystemBrowserTreeNode[];
  userPreferences?: UserPreferences;
}) {
  const graphDesignerStore = createGraphDesignerStore('tab-1', PROJECT_ID);
  const projectStore = createProjectStore(PROJECT_ID);
  if (options?.userPreferences) {
    projectStore.setState({userPreferences: options.userPreferences});
  }
  if (options?.activeSubsystemId !== undefined) {
    projectStore.setState({activeSubsystemId: options.activeSubsystemId});
  }
  projectStore.setState({editModeState: 'edit'});
  graphDesignerStore.setState({
    graphData: options?.graphData,
    graphDataStatus: options?.graphData ? 'ready' : 'uninitialized',
    moduleListStatus: 'ready',
    selectedUsecases: options?.graphData ? ['uc-1'] : [],
    subgraphListStatus: 'ready',
    subsystemData: options?.subsystemData ?? [],
    ...(options?.subgraphProvenanceById
      ? {subgraphProvenanceById: options.subgraphProvenanceById}
      : {}),
    ...(options?.addModuleToEmptyCanvas
      ? {addModuleToEmptyCanvas: options.addModuleToEmptyCanvas}
      : {}),
    ...(options?.placeSubgraphFromPalette
      ? {placeSubgraphFromPalette: options.placeSubgraphFromPalette}
      : {}),
    ...(options?.activeSubsystemId !== undefined
      ? {activeSubsystemId: options.activeSubsystemId}
      : {}),
  });

  const rendered = render(
    <SideNavProvider>
      <ProjectStoreContext.Provider value={projectStore}>
        <GraphDesignerStoreContext.Provider value={graphDesignerStore}>
          <GraphDesigner
            projectId={PROJECT_ID}
            screenshotRegistry={new Map()}
            tabId="tab-1"
          />
          {options?.renderSubsystemBrowser && <SubsystemBrowser />}
        </GraphDesignerStoreContext.Provider>
      </ProjectStoreContext.Provider>
    </SideNavProvider>,
  );

  return {graphDesignerStore, projectStore, rendered};
}

describe('GraphDesigner - restored usecases', () => {
  it.each([false, true])(
    'restores the viewport and reconciles selection on return (usecase changed: %s)',
    async (usecaseChanged) => {
      mockWorkflowUsecaseData.resolvedData = [
        {
          expanded: false,
          items: ['uc-1', 'uc-2'].map((id) => ({
            expanded: false,
            keyValuePairs: [],
            name: id,
            systemId: id,
          })),
          name: 'Usecases',
        },
      ];
      const store = createGraphDesignerStore('tab-1', PROJECT_ID);
      const project = createProjectStore(PROJECT_ID);
      project.setState({
        userPreferences: {
          ...DEFAULT_USER_PREFERENCES,
          visualization: {
            ...DEFAULT_USER_PREFERENCES.visualization,
            expandSubgraphs: true,
          },
        },
      });
      const graphData = makeGraphData();
      graphData.moduleInstances['mod-2'] = {
        ...graphData.moduleInstances['mod-1'],
        displayName: 'Module 2',
        naturalId: 2,
        systemId: 'mod-2',
      };
      graphData.containers['cnt-1'].moduleInstances.push('mod-2');
      const refreshed = makeGraphData();
      refreshed.moduleInstances['mod-1'].displayName = 'Renamed module';
      refreshed.subsystems['subsystem-1'] = {
        childSubsystemIds: [],
        controlPorts: [],
        dataPorts: [],
        subgraphs: [],
        subsystemId: 'subsystem-1',
        subsystemName: 'Subsystem 1',
      };
      const finishReload = new Map<string, () => void>();
      const loadGraphData = jest
        .fn<
          ReturnType<GraphDesignerStore['loadGraphData']>,
          Parameters<GraphDesignerStore['loadGraphData']>
        >()
        .mockImplementationOnce(async () => {
          store.setState({graphData, graphDataStatus: 'ready'});
        })
        .mockImplementation(async (ids) => {
          store.setState({graphDataStatus: 'loading'});
          await new Promise<void>((resolve) => {
            finishReload.set(ids[0], resolve);
          });
          store.setState({
            graphData: {...refreshed, selectedUsecases: ids},
            graphDataStatus: 'ready',
          });
        });
      store.setState({
        defaultUsecasesApplied: true,
        loadGraphData,
        moduleListStatus: 'ready',
        selectedUsecases: ['uc-1'],
        subgraphListStatus: 'ready',
      });
      const mount = () =>
        render(
          <SideNavProvider>
            <ProjectStoreContext.Provider value={project}>
              <GraphDesignerStoreContext.Provider value={store}>
                <GraphDesigner
                  projectId={PROJECT_ID}
                  screenshotRegistry={new Map()}
                  tabId="tab-1"
                />
              </GraphDesignerStoreContext.Provider>
            </ProjectStoreContext.Provider>
          </SideNavProvider>,
        );
      const first = mount();
      await waitFor(() =>
        expect(screen.getAllByTestId('canvas-module')).toHaveLength(2),
      );
      const [survivor, removed] = ['mod-1', 'mod-2'].map((id) => ({
        id,
        nodeKind: NODE_KIND.MODULE,
        systemId: id,
      }));
      const emitSelection = (
        selectedNodes: SelectionChangePayload['selectedNodes'],
      ) => {
        act(() =>
          mockVisualizerProps?.eventHandlers?.onSelectionChange?.({
            delta: {
              addedEdges: [],
              addedNodes: selectedNodes,
              removedEdges: [],
              removedNodes: [],
            },
            selectedEdges: [],
            selectedNodes,
          }),
        );
      };
      emitSelection([survivor, removed]);
      const emitViewport = (viewport: ViewportState) => {
        act(() =>
          mockVisualizerProps?.eventHandlers?.onViewportChange?.(viewport),
        );
      };
      const firstViewport = {x: 160, y: -84, zoom: 1.4};
      emitViewport(firstViewport);
      first.unmount();
      mockVisualizerProps = null;
      const readInitialSelection = () => mockVisualizerProps?.initialSelection;
      const readInitialViewport = () => mockVisualizerProps?.initialViewport;
      const second = mount();
      expect(screen.getByText('Loading graph...')).toBeInTheDocument();
      expect(
        screen.queryByTestId('usecase-visualizer'),
      ).not.toBeInTheDocument();
      if (usecaseChanged) {
        act(() => store.setState({selectedUsecases: ['uc-2']}));
        await act(async () => finishReload.get('uc-1')?.());
        expect(store.getState().selectedNodes).toEqual([]);
        expect(readInitialSelection()).toBeUndefined();
      }
      const destination = usecaseChanged ? 'uc-2' : 'uc-1';
      expect(loadGraphData).toHaveBeenLastCalledWith(
        [destination],
        expect.anything(),
      );
      await act(async () => finishReload.get(destination)?.());
      await waitFor(() =>
        expect(screen.getByText('Renamed module')).toBeInTheDocument(),
      );
      expect(readInitialViewport()).toEqual(
        usecaseChanged ? undefined : firstViewport,
      );
      if (usecaseChanged) {
        expect(readInitialSelection()).toBeUndefined();
      } else {
        expect(readInitialSelection()).toEqual({
          selectedEdges: [],
          selectedNodes: [survivor, removed],
        });
        emitSelection([survivor]);
      }
      expect(store.getState().selectedNodes).toEqual(
        usecaseChanged ? [] : [survivor],
      );
      expect(
        keyConfiguratorStoreManager.getStore(PROJECT_ID).getState()
          .selectedItems,
      ).toEqual(
        usecaseChanged
          ? []
          : [
              expect.objectContaining({
                name: 'Renamed module',
                systemId: 'mod-1',
              }),
            ],
      );
      if (!usecaseChanged) {
        const latestViewport = {x: -70, y: 210, zoom: 0.8};
        emitSelection([]);
        emitViewport(latestViewport);
        second.unmount();
        const third = mount();
        await act(async () => finishReload.get(destination)?.());
        await waitFor(() =>
          expect(screen.getByText('Renamed module')).toBeInTheDocument(),
        );
        expect(readInitialSelection()).toBeUndefined();
        expect(readInitialViewport()).toEqual(latestViewport);

        act(() => store.getState().navigateToSubsystem('subsystem-1'));
        const readLevelId = () => mockVisualizerProps?.graph?.levelId;
        await waitFor(() =>
          expect(readLevelId()).toBe('subsystem:subsystem-1'),
        );
        expect(readInitialViewport()).toBeUndefined();
        const subsystemViewport = {x: 25, y: 60, zoom: 1.1};
        emitViewport(subsystemViewport);
        third.unmount();
        mount();
        await act(async () => finishReload.get(destination)?.());
        await waitFor(() =>
          expect(readInitialViewport()).toEqual(subsystemViewport),
        );
        act(() => store.getState().navigateToSubsystem(null));
        await waitFor(() => expect(readLevelId()).toBe('uc-1'));
        expect(readInitialViewport()).toEqual(latestViewport);
      }
    },
  );

  it('recreates Recently Selected from restored usecases', async () => {
    const restoredUsecase: UsecaseItem = {
      expanded: false,
      keyValuePairs: [
        {
          key: {name: 'Key', naturalId: 1, systemId: 'key-1'},
          value: {name: 'Value', naturalId: 2, systemId: 'value-2'},
        },
      ],
      name: 'Restored Usecase',
      systemId: 'usecase-1',
    };
    mockWorkflowUsecaseData.resolvedData = [
      {
        expanded: false,
        items: [restoredUsecase],
        name: 'Voice',
      },
    ];
    const getSelectedUsecaseKeys = jest
      .spyOn(ConfigFileManager.instance, 'getSelectedUsecaseKeys')
      .mockReturnValue([getUsecaseKeyValueKey(restoredUsecase)]);

    const {graphDesignerStore} = renderGraphDesigner();

    await waitFor(() => {
      expect(graphDesignerStore.getState().selectedUsecases).toEqual([
        'Restored Usecase',
      ]);
    });
    expect(mockAddToRecentlySelected).toHaveBeenCalledWith(PROJECT_ID, [
      restoredUsecase,
    ]);
    getSelectedUsecaseKeys.mockRestore();
  });
});

beforeEach(() => {
  keyConfiguratorStoreManager.clearAllStores();
  mockVisualizerProps = null;
});

describe('GraphDesigner - subgraph metadata initialization', () => {
  it('loads the subgraph list on mount when it is uninitialized', async () => {
    const graphDesignerStore = createGraphDesignerStore('tab-1', PROJECT_ID);
    const loadSubgraphList = jest
      .spyOn(graphDesignerStore.getState(), 'loadSubgraphList')
      .mockResolvedValue(undefined);
    graphDesignerStore.setState({moduleListStatus: 'ready'});
    const projectStore = createProjectStore(PROJECT_ID);

    render(
      <SideNavProvider>
        <ProjectStoreContext.Provider value={projectStore}>
          <GraphDesignerStoreContext.Provider value={graphDesignerStore}>
            <GraphDesigner
              projectId={PROJECT_ID}
              screenshotRegistry={new Map()}
              tabId="tab-1"
            />
          </GraphDesignerStoreContext.Provider>
        </ProjectStoreContext.Provider>
      </SideNavProvider>,
    );

    await waitFor(() => {
      expect(loadSubgraphList).toHaveBeenCalledTimes(1);
    });
  });
});

describe('GraphDesigner - canvas updates during mutations', () => {
  it.each(['success', 'partial failure'])(
    'holds modules on the canvas until deletion ends with %s',
    async (outcome) => {
      const graphData = makeGraphData();
      graphData.moduleInstances['mod-2'] = {
        ...graphData.moduleInstances['mod-1'],
        displayName: 'Module 2',
        moduleName: 'Module 2',
        naturalId: 2,
        systemId: 'mod-2',
      };
      graphData.containers['cnt-1'].moduleInstances.push('mod-2');
      const {graphDesignerStore} = renderGraphDesigner({graphData});
      await waitFor(() => {
        expect(screen.getAllByTestId('canvas-module')).toHaveLength(2);
      });
      jest.mocked(layoutLevelView).mockClear();

      act(() => graphDesignerStore.getState().beginMutation());
      act(() => {
        graphDesignerStore.getState().applyDeletedCollection({
          controlLinks: [],
          dataLinks: [],
          spfModules: ['mod-1'],
        });
      });

      expect(screen.getAllByTestId('canvas-module')).toHaveLength(2);
      expect(layoutLevelView).not.toHaveBeenCalled();

      if (outcome === 'success') {
        act(() => {
          graphDesignerStore.setState({
            graphData: {
              ...graphData,
              containers: {},
              moduleInstances: {},
              subgraphs: {},
            },
          });
        });
      }
      expect(screen.getAllByTestId('canvas-module')).toHaveLength(2);

      act(() => graphDesignerStore.getState().endMutation());

      if (outcome === 'success') {
        await waitFor(() => {
          expect(screen.queryAllByTestId('canvas-module')).toHaveLength(0);
        });
      } else {
        await waitFor(() => {
          expect(screen.getAllByTestId('canvas-module')).toHaveLength(1);
          expect(screen.getByTestId('canvas-module')).toHaveTextContent(
            'Module 2',
          );
        });
      }
    },
  );

  it('ignores a layout that completes during a mutation', async () => {
    const graphData = makeGraphData();
    const {graphDesignerStore} = renderGraphDesigner({graphData});
    await screen.findByTestId('canvas-module');
    let completeLayout!: (view: LevelView) => void;
    jest.mocked(layoutLevelView).mockImplementationOnce(
      () =>
        new Promise<LevelView>((resolve) => {
          completeLayout = resolve;
        }),
    );

    act(() => {
      graphDesignerStore.setState({
        graphData: {
          ...graphData,
          moduleInstances: {...graphData.moduleInstances},
        },
      });
    });
    await waitFor(() => {
      expect(completeLayout).toEqual(expect.any(Function));
    });
    const displayedGraph = mockVisualizerProps?.graph;
    act(() => graphDesignerStore.getState().beginMutation());
    await act(async () => {
      completeLayout({levelId: 'uc-1', modules: []});
    });

    expect(mockVisualizerProps?.graph).toBe(displayedGraph);
    expect(screen.getByTestId('canvas-module')).toHaveTextContent('Module 1');

    act(() => graphDesignerStore.getState().endMutation());
    await waitFor(() => {
      expect(mockVisualizerProps?.graph).not.toBe(displayedGraph);
      expect(screen.getByTestId('canvas-module')).toHaveTextContent('Module 1');
    });
  });
});

describe('GraphDesigner - active boundary navigation', () => {
  it('renders a nested subsystem path and navigates to its parent', async () => {
    const {graphDesignerStore} = renderGraphDesigner({
      graphData: makeBoundaryGraphData(),
    });

    act(() => {
      graphDesignerStore.getState().navigateToSubsystem('child-ss');
    });

    expect(await screen.findByText('TOP')).toBeInTheDocument();
    expect(screen.getByText('Boundary Subsystem')).toBeInTheDocument();
    expect(
      screen.getByText('Child Subsystem', {
        selector: 'li:last-child span',
      }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByText('Boundary Subsystem'));

    await waitFor(() => {
      expect(graphDesignerStore.getState().activeSubsystemId).toBe('ss-1');
    });
  });

  it('returns to the root canvas and hides the breadcrumb when TOP is clicked', async () => {
    const {graphDesignerStore} = renderGraphDesigner({
      graphData: makeBoundaryGraphData(),
    });

    act(() => {
      graphDesignerStore.getState().navigateToSubsystem('ss-1');
    });

    fireEvent.click(await screen.findByText('TOP'));

    await waitFor(() => {
      expect(graphDesignerStore.getState().activeSubsystemId).toBeNull();
      expect(screen.queryByText('TOP')).not.toBeInTheDocument();
    });
  });

  it('navigates to a child from the active subsystem breadcrumb menu', async () => {
    const graphData = makeBoundaryGraphData();
    graphData.subsystems['ss-1'].childSubsystemIds = [
      'child-ss',
      'child-ss',
      'missing',
    ];
    const {graphDesignerStore} = renderGraphDesigner({
      graphData,
    });

    act(() => {
      graphDesignerStore.getState().navigateToSubsystem('ss-1');
    });

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Show children of Boundary Subsystem',
      }),
    );

    expect(
      screen.queryByRole('menuitem', {name: 'missing'}),
    ).not.toBeInTheDocument();

    expect(
      screen.getAllByRole('menuitem', {name: 'Child Subsystem'}),
    ).toHaveLength(1);

    fireEvent.click(screen.getByRole('menuitem', {name: 'Child Subsystem'}));

    await waitFor(() => {
      expect(graphDesignerStore.getState().activeSubsystemId).toBe('child-ss');
    });
  });

  it('hides the child-menu arrow when a subsystem has no valid children', async () => {
    const graphData = makeBoundaryGraphData();
    graphData.subsystems['ss-1'].childSubsystemIds = ['missing'];
    const {graphDesignerStore} = renderGraphDesigner({
      graphData,
    });

    act(() => {
      graphDesignerStore.getState().navigateToSubsystem('ss-1');
    });

    expect(await screen.findByText('Boundary Subsystem')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', {
        name: 'Show children of Boundary Subsystem',
      }),
    ).not.toBeInTheDocument();
  });

  it('keeps browser selection synchronized after breadcrumb navigation', async () => {
    const subsystemData: SubsystemBrowserTreeNode[] = [
      {
        children: [],
        id: 1,
        name: 'Boundary Subsystem',
        subgraphIds: ['sg-1'],
        systemId: 'ss-1',
      },
    ];
    const {graphDesignerStore} = renderGraphDesigner({
      graphData: makeBoundaryGraphData(),
      renderSubsystemBrowser: true,
      subsystemData,
    });

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Navigate to Boundary Subsystem',
      }),
    );

    await waitFor(() => {
      expect(graphDesignerStore.getState().activeSubsystemId).toBe('ss-1');
      expect(screen.getByRole('navigation')).toHaveTextContent('TOP');
    });

    fireEvent.click(within(screen.getByRole('navigation')).getByText('TOP'));

    await waitFor(() => {
      expect(
        screen.getByRole('button', {name: 'Navigate to TOP'}),
      ).toHaveAttribute('aria-current', 'page');
    });
  });

  it('keeps the active boundary scoped and does not navigate on self-double-click', async () => {
    const boundaryGraphData = makeBoundaryGraphData();
    const {graphDesignerStore} = renderGraphDesigner({
      activeSubsystemId: null,
      graphData: boundaryGraphData,
    });
    await waitFor(() => {
      expect(mockVisualizerProps?.graph).toBeDefined();
      expect(mockVisualizerProps?.graph?.levelId).toBe('uc-1');
    });
    act(() => {
      graphDesignerStore.getState().navigateToSubsystem('ss-1');
    });
    act(() => {
      mockVisualizerProps?.eventHandlers?.onNodeDoubleClick?.(
        'ss-1',
        NODE_KIND.SUBSYSTEM,
        'Boundary Subsystem',
      );
    });

    await waitFor(() => {
      expect(graphDesignerStore.getState().activeSubsystemId).toBe('ss-1');
      expect(mockVisualizerProps?.graph?.boundarySubsystem?.id).toBe('ss-1');
      expect(
        [
          ...(mockVisualizerProps?.graph?.dataLinks ?? []),
          ...(mockVisualizerProps?.graph?.controlLinks ?? []),
        ].map((link) => link.id),
      ).toContain('inner-boundary-link');
    });

    act(() => {
      mockVisualizerProps?.eventHandlers?.onNodeDoubleClick?.(
        'ss-1',
        NODE_KIND.SUBSYSTEM,
        'Boundary Subsystem',
      );
    });
    expect(graphDesignerStore.getState().activeSubsystemId).toBe('ss-1');
    expect(mockVisualizerProps?.graph?.boundarySubsystem?.id).toBe('ss-1');
    expect(
      [
        ...(mockVisualizerProps?.graph?.dataLinks ?? []),
        ...(mockVisualizerProps?.graph?.controlLinks ?? []),
      ].map((link) => link.id),
    ).toContain('inner-boundary-link');
  });

  it('navigates to a child subsystem from the active boundary', async () => {
    const {graphDesignerStore} = renderGraphDesigner({
      activeSubsystemId: 'ss-1',
      graphData: makeBoundaryGraphData(),
    });

    await waitFor(() => {
      expect(mockVisualizerProps?.graph).toBeDefined();
    });

    act(() => {
      mockVisualizerProps?.eventHandlers?.onNodeDoubleClick?.(
        'child-ss',
        NODE_KIND.SUBSYSTEM,
        'Child Subsystem',
      );
    });
    expect(graphDesignerStore.getState().activeSubsystemId).toBe('child-ss');
  });

  it('does not leak an inner boundary resize into the outer opaque node', async () => {
    const boundaryGraphData = makeBoundaryGraphData();
    const {graphDesignerStore} = renderGraphDesigner({
      activeSubsystemId: null,
      graphData: boundaryGraphData,
    });
    await waitFor(() => {
      expect(mockVisualizerProps?.graph?.levelId).toBe('uc-1');
    });

    act(() => {
      graphDesignerStore.getState().navigateToSubsystem('ss-1');
    });
    await waitFor(() => {
      expect(mockVisualizerProps?.graph?.boundarySubsystem?.id).toBe('ss-1');
    });

    act(() => {
      mockVisualizerProps?.eventHandlers?.onNodeDragEnd?.({
        correctedPositions: {
          'ss-1': {x: -104, y: -52},
          'ss-sibling': {x: 264, y: 232},
        },
        nodeId: 'sg-1',
        position: {x: 10, y: 10},
        resizedParents: {'ss-1': {height: 999, width: 999}},
      });
    });

    await waitFor(() => {
      expect(mockVisualizerProps?.graph?.boundarySubsystem).toEqual(
        expect.objectContaining({x: -104, y: -52}),
      );
    });

    act(() => {
      graphDesignerStore.getState().clearActiveSubsystem();
    });
    await waitFor(() => {
      expect(mockVisualizerProps?.graph?.levelId).toBe('uc-1');
    });

    const outerSubsystem = mockVisualizerProps?.graph?.subsystems?.find(
      (node) => node.id === 'ss-1',
    );
    expect(outerSubsystem).toBeDefined();
    expect(outerSubsystem?.width).not.toBe(999);
    expect(outerSubsystem?.height).not.toBe(999);
  });
});

describe('GraphDesigner - key configurator selection sync', () => {
  it('syncs selected subgraphs into the key configurator store', async () => {
    renderGraphDesigner({
      graphData: {
        connections: [],
        containers: {},
        moduleInstances: {},
        selectedUsecases: ['uc-1'],
        subgraphs: {
          '1': {
            containers: [],
            naturalId: 0xb000002f,
            subgraphName: 'Subgraph 1',
            subgraphType: '',
            systemId: '1',
          },
        },
        subsystems: {},
      },
    });

    await screen.findByTestId('usecase-visualizer');

    act(() => {
      mockVisualizerProps?.eventHandlers?.onSelectionChange?.({
        delta: {
          addedEdges: [],
          addedNodes: [],
          removedEdges: [],
          removedNodes: [],
        },
        selectedEdges: [],
        selectedNodes: [
          {
            id: 'subgraph-1',
            nodeKind: NODE_KIND.SUBGRAPH,
            systemId: '1',
          },
        ],
      });
    });

    expect(
      keyConfiguratorStoreManager.getStore(PROJECT_ID).getState().selectedItems,
    ).toEqual([
      {
        id: 0xb000002f,
        name: 'Subgraph 1',
        systemId: '1',
        type: ConfigurationItemType.SUBGRAPH,
      },
    ]);

    act(() => {
      mockVisualizerProps?.eventHandlers?.onSelectionChange?.({
        delta: {
          addedEdges: [],
          addedNodes: [],
          removedEdges: [],
          removedNodes: [],
        },
        selectedEdges: [],
        selectedNodes: [
          {
            id: 'subgraph-proxy-1',
            nodeKind: NODE_KIND.SUBGRAPH_PROXY,
            systemId: '1',
          },
        ],
      });
    });

    expect(
      keyConfiguratorStoreManager.getStore(PROJECT_ID).getState().selectedItems,
    ).toEqual([
      {
        id: 0xb000002f,
        name: 'Subgraph 1',
        systemId: '1',
        type: ConfigurationItemType.SUBGRAPH,
      },
    ]);
  });
});

async function renderWithGraphReady() {
  const graphDesignerStore = createGraphDesignerStore('tab-1', PROJECT_ID);
  graphDesignerStore.setState({subgraphListStatus: 'ready'});
  const projectStore = createProjectStore(PROJECT_ID);
  await act(async () => {
    render(
      <SideNavProvider>
        <ProjectStoreContext.Provider value={projectStore}>
          <GraphDesignerStoreContext.Provider value={graphDesignerStore}>
            <GraphDesigner
              projectId={PROJECT_ID}
              screenshotRegistry={new Map()}
              tabId="tab-1"
            />
          </GraphDesignerStoreContext.Provider>
        </ProjectStoreContext.Provider>
      </SideNavProvider>,
    );
    // graphDataStatus: 'ready' makes Effect B build a (mocked, empty)
    // levelView; selectedUsecases non-empty clears the "No usecases
    // selected" branch — together they're what it takes to reach the
    // <UsecaseVisualizer> branch and capture its contextMenu prop.
    graphDesignerStore.setState({
      graphData: {
        connections: [],
        containers: {},
        moduleInstances: {},
        selectedUsecases: [],
        subgraphs: {},
        subsystems: {},
      },
      graphDataStatus: 'ready',
      selectedUsecases: ['usecase-1'],
    });
    // Effect B's layoutLevelView(...).then(setLevelView) settles on a
    // microtask untracked by act(); staying inside this same callback
    // (rather than a later, separate act() call) keeps React's acting
    // flag on while it resolves.
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return {graphDesignerStore};
}

function makePortTarget(
  activeLinks: number | undefined,
  totalLinks: number | undefined,
) {
  return {
    kind: 'port' as const,
    nodeId: 'module-1',
    port: {
      activeLinks,
      id: 'port-1',
      portIoType: 'input' as const,
      totalLinks,
    },
  };
}

function makeUsecase(systemId: string, valueName: string): UsecaseDto {
  return {
    changeInfo: {changeType: 'NONE'},
    keyValuePairs: [
      {
        key: {name: 'DeviceRX', naturalId: 1, systemId: 'key-1'},
        value: {name: valueName, naturalId: 1, systemId: 'val-1'},
      },
    ],
    systemId,
    usecaseType: 'Regular',
  };
}

describe('GraphDesigner — top bar', () => {
  it('mounts ApplyDiscardControls with the projectId prop', () => {
    renderGraphDesigner();

    const applyDiscardControls = screen.getByTestId('apply-discard-controls');
    expect(applyDiscardControls).toBeInTheDocument();
    expect(applyDiscardControls).toHaveTextContent(PROJECT_ID);
  });
});

describe('GraphDesigner — node display config', () => {
  it('reflects the ID preferences in Detailed View', () => {
    renderGraphDesigner({
      userPreferences: makeUserPreferences({
        showContainerIds: false,
        showModuleInstanceIds: true,
        showSubgraphIds: true,
        viewMode: 'detailed',
      }),
    });

    expect(mockVisualizerProps?.rendering?.nodeDisplayConfig).toEqual({
      showContainerId: false,
      showModuleInstanceId: true,
      showSubgraphId: true,
    });
  });

  it('hides all IDs in Compact View regardless of checkbox state', () => {
    renderGraphDesigner({
      userPreferences: makeUserPreferences({
        showContainerIds: true,
        showModuleInstanceIds: true,
        showSubgraphIds: true,
        viewMode: 'compact',
      }),
    });

    expect(mockVisualizerProps?.rendering?.nodeDisplayConfig).toEqual({
      showContainerId: false,
      showModuleInstanceId: false,
      showSubgraphId: false,
    });
  });
});

describe('GraphDesigner — module drops', () => {
  it('routes module drops to the editable empty canvas when no usecase is selected', async () => {
    const addModuleToEmptyCanvas = jest
      .fn<
        ReturnType<GraphDesignerStore['addModuleToEmptyCanvas']>,
        Parameters<GraphDesignerStore['addModuleToEmptyCanvas']>
      >()
      .mockResolvedValue('mod-1');
    await act(async () => {
      renderGraphDesigner({addModuleToEmptyCanvas});
      await Promise.resolve();
    });

    await screen.findByTestId('usecase-visualizer');
    expect(screen.getByText('No usecases selected')).toBeInTheDocument();

    await act(async () => {
      mockVisualizerProps?.eventHandlers?.onNodeDropped?.({
        dropData: JSON.stringify({
          kind: 'module',
          moduleDefinitionSystemId: 'module-definition-1',
          processorSystemId: 'processor-1',
        }),
        position: {x: 10, y: 20},
      });
      await Promise.resolve();
    });

    expect(addModuleToEmptyCanvas).toHaveBeenCalledWith(
      expect.any(Function),
      'module-definition-1',
      {x: 10, y: 20},
      'processor-1',
    );
  });

  it('rejects container drops without a parent subgraph id', () => {
    const graphDesignerStore = createGraphDesignerStore('tab-1', PROJECT_ID);
    const addToContainerSpy = jest.spyOn(
      graphDesignerStore.getState(),
      'addModuleToContainer',
    );
    const addToEmptyCanvasSpy = jest.spyOn(
      graphDesignerStore.getState(),
      'addModuleToEmptyCanvas',
    );
    graphDesignerStore.setState({
      levelView: {levelId: 'uc-1'},
      selectedUsecases: ['uc-1'],
      subgraphListStatus: 'ready',
    });
    const projectStore = createProjectStore(PROJECT_ID);

    render(
      <SideNavProvider>
        <ProjectStoreContext.Provider value={projectStore}>
          <GraphDesignerStoreContext.Provider value={graphDesignerStore}>
            <GraphDesigner
              projectId={PROJECT_ID}
              screenshotRegistry={new Map()}
              tabId="tab-1"
            />
          </GraphDesignerStoreContext.Provider>
        </ProjectStoreContext.Provider>
      </SideNavProvider>,
    );

    expect(mockVisualizerProps).not.toBeNull();

    act(() => {
      mockVisualizerProps?.eventHandlers?.onNodeDropped?.({
        dropData: JSON.stringify({
          kind: 'module',
          moduleDefinitionSystemId: 'module-definition-1',
          processorSystemId: 'processor-1',
        }),
        position: {x: 10, y: 20},
        targetContainerId: 'container-1',
      });
    });

    expect(logger.warn).toHaveBeenCalledWith(
      'GraphDesigner: module drop on container missing parent subgraph id',
      {
        action: 'drop_module',
        component: 'GraphDesigner',
      },
    );
    expect(addToContainerSpy).not.toHaveBeenCalled();
    expect(addToEmptyCanvasSpy).not.toHaveBeenCalled();
  });
});

describe('GraphDesigner - subgraph drops', () => {
  const defaultLayout = jest.mocked(layoutLevelView).getMockImplementation();
  afterEach(() => {
    if (defaultLayout) {
      jest.mocked(layoutLevelView).mockImplementation(defaultLayout);
    }
  });

  it('mounts an editable drop canvas when no usecase is selected', async () => {
    const placeSubgraphFromPalette = jest
      .fn<
        ReturnType<GraphDesignerStore['placeSubgraphFromPalette']>,
        Parameters<GraphDesignerStore['placeSubgraphFromPalette']>
      >()
      .mockResolvedValue(true);
    await act(async () => {
      renderGraphDesigner({placeSubgraphFromPalette});
      await Promise.resolve();
    });

    await screen.findByTestId('usecase-visualizer');
    expect(screen.getByText('No usecases selected')).toBeInTheDocument();

    await act(async () => {
      mockVisualizerProps?.eventHandlers?.onNodeDropped?.({
        dropData: JSON.stringify({
          kind: 'subgraph',
          subgraphId: '2',
        }),
        position: {x: 35, y: 45},
      });
      await Promise.resolve();
    });

    expect(placeSubgraphFromPalette).toHaveBeenCalledWith(
      expect.any(Function),
      '2',
      {x: 35, y: 45},
    );
  });

  it('renders a dropped subgraph when pair-link discovery adds no links', async () => {
    const graphData = makeGraphData();
    const {graphDesignerStore} = renderGraphDesigner({
      graphData,
      placeSubgraphFromPalette: async (get) => {
        get().beginMutation();
        return true;
      },
      userPreferences: makeUserPreferences({expandSubgraphs: true}),
    });
    await screen.findByTestId('canvas-module');

    act(() => {
      mockVisualizerProps?.eventHandlers?.onNodeDropped?.({
        dropData: JSON.stringify({kind: 'subgraph', subgraphId: 'sg-2'}),
        position: {x: 400, y: 40},
      });
    });
    act(() => {
      graphDesignerStore.setState({
        graphData: {
          ...graphData,
          subgraphs: {
            ...graphData.subgraphs,
            'sg-2': {
              ...graphData.subgraphs['sg-1'],
              containers: [],
              naturalId: 2,
              subgraphName: 'Subgraph 2',
              systemId: 'sg-2',
            },
          },
        },
      });
    });
    act(() => {
      graphDesignerStore.getState().adjustSurvivingPortCounts([], []);
      graphDesignerStore.getState().endMutation();
    });

    expect(
      mockVisualizerProps?.graph?.subgraphs?.map((node) => node.id),
    ).toEqual(['subgraph-sg-1', 'subgraph-sg-2']);
  });

  it.each([
    {
      count: 1,
      dragPeer: false,
      expandSubgraphs: true,
      overlaps: false,
      x: 1000,
    },
    {count: 1, dragPeer: true, expandSubgraphs: true, overlaps: true, x: 35},
    {count: 1, dragPeer: false, expandSubgraphs: false, overlaps: true, x: 420},
    {
      count: 2,
      dragPeer: false,
      expandSubgraphs: true,
      overlaps: false,
      x: 1000,
    },
  ])(
    'places $count dropped subgraph(s) with expandSubgraphs=$expandSubgraphs and overlaps=$overlaps',
    async ({count, dragPeer, expandSubgraphs, overlaps, x}) => {
      const peer = {
        height: 120,
        id: 'subgraph-1',
        label: 'Subgraph 1',
        nodeKind: NODE_KIND.SUBGRAPH,
        subgraphId: 1,
        width: 240,
        x: dragPeer ? 900 : 400,
        y: 40,
      } as const;
      const dropped = {
        ...peer,
        id: 'subgraph-sg-2',
        label: 'Subgraph 2',
        subgraphId: 2,
        width: 500,
        x: 0,
        y: 0,
      } as const;
      const child = {
        containerId: 2,
        height: 60,
        id: 'container-2',
        label: 'Container 2',
        nodeKind: NODE_KIND.CONTAINER,
        parentId: dropped.id,
        width: 200,
        x: 20,
        y: 42,
      } as const;
      const placedIds = new Set<string>();
      jest.mocked(layoutLevelView).mockImplementation(async () =>
        placedIds.size > 0
          ? {
              containers: [child],
              levelId: 'uc-1',
              subgraphs: [
                {...peer, x: 2000},
                dropped,
                ...(placedIds.has('sg-3')
                  ? [{...dropped, id: 'subgraph-sg-3', subgraphId: 3}]
                  : []),
              ],
            }
          : {levelId: 'uc-1', subgraphs: [peer]},
      );

      const graphData = makeGraphData();
      const placeSubgraphFromPalette = jest.fn<
        ReturnType<GraphDesignerStore['placeSubgraphFromPalette']>,
        Parameters<GraphDesignerStore['placeSubgraphFromPalette']>
      >(async (_get, subgraphId) => {
        placedIds.add(subgraphId);
        graphDesignerStore.setState((state) => ({
          graphData: {
            ...graphData,
            subgraphs: {
              ...state.graphData?.subgraphs,
              [subgraphId]: {
                ...graphData.subgraphs['sg-1'],
                systemId: subgraphId,
              },
            },
          },
        }));
        return true;
      });
      const {graphDesignerStore} = renderGraphDesigner({
        graphData,
        placeSubgraphFromPalette,
        userPreferences: makeUserPreferences({expandSubgraphs}),
      });
      const getCanvasSubgraphs = () =>
        expandSubgraphs
          ? mockVisualizerProps?.graph?.subgraphs
          : mockVisualizerProps?.graph?.subgraphProxies;
      await waitFor(() => expect(getCanvasSubgraphs()).toHaveLength(1));
      const position = {x, y: 45};

      if (dragPeer) {
        act(() => {
          mockVisualizerProps?.eventHandlers?.onNodeDragEnd?.({
            nodeId: peer.id,
            position: {x: 400, y: 40},
          });
        });
      }
      await act(async () => {
        for (let index = 0; index < count; index++) {
          mockVisualizerProps?.eventHandlers?.onNodeDropped?.({
            dropData: JSON.stringify({
              kind: 'subgraph',
              subgraphId: `sg-${index + 2}`,
            }),
            position,
          });
        }
      });

      expect(placeSubgraphFromPalette).toHaveBeenCalledWith(
        expect.any(Function),
        'sg-2',
        position,
      );
      await waitFor(() => {
        const nodes = getCanvasSubgraphs();
        const existing = nodes?.find((node) => node.subgraphId === 1);
        const placed = nodes?.find((node) => node.subgraphId === 2);
        expect(existing).toEqual(expect.objectContaining({x: 400, y: 40}));
        expect(placed).toBeDefined();
        if (existing && placed && overlaps) {
          expect(
            placed.x + dropped.width <= existing.x ||
              placed.x >= existing.x + existing.width ||
              placed.y + dropped.height <= existing.y ||
              placed.y >= existing.y + existing.height,
          ).toBe(true);
        } else {
          expect(placed).toEqual(expect.objectContaining(position));
        }
        if (count === 2) {
          const second = nodes?.find((node) => node.subgraphId === 3);
          expect(
            second &&
              (second.x >= position.x + dropped.width ||
                second.y >= position.y + dropped.height),
          ).toBe(true);
        }
      });
      if (expandSubgraphs) {
        expect(mockVisualizerProps?.graph?.containers).toContainEqual(child);
      }
    },
  );

  it('ignores malformed subgraph drop payloads', async () => {
    const placeSubgraphFromPalette = jest
      .fn<
        ReturnType<GraphDesignerStore['placeSubgraphFromPalette']>,
        Parameters<GraphDesignerStore['placeSubgraphFromPalette']>
      >()
      .mockResolvedValue(true);
    renderGraphDesigner({
      graphData: makeGraphData(),
      placeSubgraphFromPalette,
    });

    await screen.findByTestId('usecase-visualizer');

    act(() => {
      mockVisualizerProps?.eventHandlers?.onNodeDropped?.({
        dropData: JSON.stringify({kind: 'subgraph'}),
        position: {x: 35, y: 45},
      });
    });

    expect(placeSubgraphFromPalette).not.toHaveBeenCalled();
  });
});

describe('GraphDesigner — enable overlay sync', () => {
  it('does not call syncEnableOverlays when graph data is ready but module definitions are not yet loaded', async () => {
    const graphDesignerStore = createGraphDesignerStore('tab-1', PROJECT_ID);
    const syncSpy = jest.spyOn(
      graphDesignerStore.getState(),
      'syncEnableOverlays',
    );
    graphDesignerStore.setState({subgraphListStatus: 'ready'});

    const projectStore = createProjectStore(PROJECT_ID);
    await act(async () => {
      render(
        <SideNavProvider>
          <ProjectStoreContext.Provider value={projectStore}>
            <GraphDesignerStoreContext.Provider value={graphDesignerStore}>
              <GraphDesigner
                projectId={PROJECT_ID}
                screenshotRegistry={new Map()}
                tabId="tab-1"
              />
            </GraphDesignerStoreContext.Provider>
          </ProjectStoreContext.Provider>
        </SideNavProvider>,
      );
      // Seed graph data as ready but leave moduleListStatus at 'uninitialized'.
      graphDesignerStore.setState({
        graphData: {
          connections: [],
          containers: {},
          moduleInstances: {},
          selectedUsecases: [],
          subgraphs: {},
          subsystems: {},
        },
        graphDataStatus: 'ready',
      });
      // Effect B's layoutLevelView(...).then(setLevelView) settles on a
      // microtask untracked by act(); staying inside this same callback
      // (rather than a later, separate act() call) keeps React's acting
      // flag on while it resolves.
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(syncSpy).not.toHaveBeenCalled();
  });

  it('calls syncEnableOverlays once module definitions become ready after graph data', async () => {
    const graphDesignerStore = createGraphDesignerStore('tab-1', PROJECT_ID);
    const syncSpy = jest.spyOn(
      graphDesignerStore.getState(),
      'syncEnableOverlays',
    );
    graphDesignerStore.setState({subgraphListStatus: 'ready'});

    const projectStore = createProjectStore(PROJECT_ID);
    await act(async () => {
      render(
        <SideNavProvider>
          <ProjectStoreContext.Provider value={projectStore}>
            <GraphDesignerStoreContext.Provider value={graphDesignerStore}>
              <GraphDesigner
                projectId={PROJECT_ID}
                screenshotRegistry={new Map()}
                tabId="tab-1"
              />
            </GraphDesignerStoreContext.Provider>
          </ProjectStoreContext.Provider>
        </SideNavProvider>,
      );
      graphDesignerStore.setState({
        graphData: {
          connections: [],
          containers: {},
          moduleInstances: {},
          selectedUsecases: [],
          subgraphs: {},
          subsystems: {},
        },
        graphDataStatus: 'ready',
      });
      // Effect B's layoutLevelView(...).then(setLevelView) settles on a
      // microtask untracked by act(); staying inside this same callback
      // (rather than a later, separate act() call) keeps React's acting
      // flag on while it resolves.
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(syncSpy).not.toHaveBeenCalled();

    // Definitions arrive — effect must now fire.
    await act(async () => {
      graphDesignerStore.setState({moduleListStatus: 'ready'});
    });

    expect(syncSpy).toHaveBeenCalledTimes(1);
  });
});

describe('GraphDesigner - visualizer wiring', () => {
  it('calls deleteSelection once for a mixed keyboard selection', async () => {
    const {graphDesignerStore} = renderGraphDesigner({
      graphData: makeGraphData(),
    });
    await screen.findByTestId('usecase-visualizer');

    act(() => {
      mockVisualizerProps?.eventHandlers?.onSelectionDeleted?.({
        edgeIds: ['link-1'],
        nodeIds: ['module-1'],
      });
    });

    expect(deleteSelection).toHaveBeenCalledTimes(1);
    expect(deleteSelection).toHaveBeenCalledWith(
      graphDesignerStore.getState,
      ['module-1'],
      ['link-1'],
    );
  });

  it('passes a context menu config wrapping buildContextMenuConfig in edit mode', async () => {
    renderGraphDesigner({graphData: makeGraphData()});
    await screen.findByTestId('usecase-visualizer');

    expect(buildContextMenuConfig).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({
        onAddToManualUsecase: expect.any(Function),
        onRemoveFromManualUsecase: expect.any(Function),
        subsystemScoped: expect.any(Boolean),
      }),
    );
    const baseConfig = jest.mocked(buildContextMenuConfig).mock.results[0]
      .value as VisualizerContextMenuConfig;
    const command = {command: 'complete'} as const;
    jest.mocked(baseConfig.onAction).mockReturnValue(command);

    const moduleTarget = {
      kind: 'module',
      node: {},
    } as unknown as ContextMenuTarget;
    mockVisualizerProps?.contextMenu?.getItems(moduleTarget);
    expect(baseConfig.getItems).toHaveBeenCalledWith(moduleTarget);

    mockVisualizerProps?.contextMenu?.onAction('delete', moduleTarget);
    expect(baseConfig.onAction).toHaveBeenCalledWith('delete', moduleTarget);
    expect(
      mockVisualizerProps?.contextMenu?.onAction('end-connection', {
        connectionInProgress: {edgeMode: 'normal'},
        kind: 'port',
        nodeId: 'module-1',
        port: {id: 'port-1', portIoType: 'input'},
      }),
    ).toEqual(command);
  });

  it('refreshes the context menu when manual selection changes', async () => {
    const {graphDesignerStore} = renderGraphDesigner({
      graphData: makeGraphData(),
    });
    await screen.findByTestId('usecase-visualizer');

    const initialContextMenu = mockVisualizerProps?.contextMenu;

    act(() => {
      graphDesignerStore.setState({
        manualSubgraphsById: {
          'sg-1': {systemId: 'sg-1', valueSystemIds: []},
        },
      });
    });

    expect(mockVisualizerProps?.contextMenu).not.toBe(initialContextMenu);
  });

  it('refreshes the context menu immediately when manual link-group intent changes', async () => {
    const {graphDesignerStore} = renderGraphDesigner({
      graphData: makeGraphData(),
    });
    await screen.findByTestId('usecase-visualizer');

    const initialContextMenu = mockVisualizerProps?.contextMenu;

    act(() => {
      graphDesignerStore.setState({
        manualLinkGroupsById: {
          '["sg-1","sg-2"]': {
            destinationSubgraphSystemId: 'sg-2',
            sourceSubgraphSystemId: 'sg-1',
          },
        },
      });
    });

    expect(mockVisualizerProps?.contextMenu).not.toBe(initialContextMenu);
  });

  it('calls deleteSelection for node-only selections', async () => {
    const {graphDesignerStore} = renderGraphDesigner({
      graphData: makeGraphData(),
    });
    await screen.findByTestId('usecase-visualizer');

    act(() => {
      mockVisualizerProps?.eventHandlers?.onSelectionDeleted?.({
        edgeIds: [],
        nodeIds: ['container-cnt-1:sg-1'],
      });
    });

    expect(deleteSelection).toHaveBeenCalledWith(
      graphDesignerStore.getState,
      ['container-cnt-1:sg-1'],
      [],
    );
  });

  it('calls deleteSelection for edge-only selections', async () => {
    const {graphDesignerStore} = renderGraphDesigner({
      graphData: makeGraphData(),
    });
    await screen.findByTestId('usecase-visualizer');

    act(() => {
      mockVisualizerProps?.eventHandlers?.onSelectionDeleted?.({
        edgeIds: ['link-1'],
        nodeIds: [],
      });
    });

    expect(deleteSelection).toHaveBeenCalledWith(
      graphDesignerStore.getState,
      [],
      ['link-1'],
    );
  });

  it('forwards edge mode from visualizer edge events to link operations', async () => {
    mockConnectPorts.mockClear();
    const {graphDesignerStore} = renderGraphDesigner({
      graphData: makeGraphData(),
    });
    await screen.findByTestId('usecase-visualizer');

    act(() => {
      mockVisualizerProps?.eventHandlers?.onEdgeConnected?.({
        edgeKind: 'data',
        edgeMode: 'EC',
        sourceNodeId: 'source',
        sourcePortId: 'out',
        targetNodeId: 'target',
        targetPortId: 'in',
      });
    });

    expect(mockConnectPorts).toHaveBeenCalledWith(
      graphDesignerStore.getState,
      'source',
      'out',
      'target',
      'in',
      'data',
      'EC',
    );
  });
});

describe('GraphDesigner — port connections context-menu gate', () => {
  beforeEach(() => {
    capturedContextMenu = undefined;
    mockPortConnectionsInfo.open.mockClear();
    mockPortConnectionsInfo.close.mockClear();
    mockPortConnectionsInfo.state = {status: 'closed'};
  });

  it('offers "Show all connections" when activeLinks < totalLinks', async () => {
    await renderWithGraphReady();

    expect(capturedContextMenu).toBeDefined();
    expect(capturedContextMenu!.getItems(makePortTarget(1, 3))).toEqual([
      {id: 'show-all-connections', label: 'Show all connections'},
    ]);
  });

  it('returns no items when activeLinks equals totalLinks', async () => {
    await renderWithGraphReady();

    expect(capturedContextMenu!.getItems(makePortTarget(3, 3))).toEqual([]);
  });

  it('returns no items when totalLinks is undefined', async () => {
    await renderWithGraphReady();

    expect(capturedContextMenu!.getItems(makePortTarget(0, undefined))).toEqual(
      [],
    );
  });

  it('returns no items for a non-port target', async () => {
    await renderWithGraphReady();

    const target = {kind: 'module', node: {}} as unknown as ContextMenuTarget;
    expect(capturedContextMenu!.getItems(target)).toEqual([]);
  });

  it('calls open with the target nodeId/port on show-all-connections', async () => {
    await renderWithGraphReady();

    const target = makePortTarget(1, 3);
    capturedContextMenu!.onAction('show-all-connections', target);

    expect(mockPortConnectionsInfo.open).toHaveBeenCalledWith(
      'module-1',
      target.port,
    );
  });
});

describe('GraphDesigner — pre-open loading overlay', () => {
  beforeEach(() => {
    capturedContextMenu = undefined;
    mockPortConnectionsInfo.open.mockClear();
    mockPortConnectionsInfo.close.mockClear();
    mockPortConnectionsInfo.state = {status: 'closed'};
  });

  it('shows the "Loading connections…" overlay while status is loading-links', async () => {
    mockPortConnectionsInfo.state = {
      componentSystemId: 'module-1',
      portSystemId: 'port-1',
      status: 'loading-links',
    };

    await renderWithGraphReady();

    expect(screen.getByText('Loading connections…')).toBeInTheDocument();
  });

  it('does not show the overlay when status is closed', async () => {
    await renderWithGraphReady();

    expect(screen.queryByText('Loading connections…')).not.toBeInTheDocument();
  });
});

describe('GraphDesigner — PortConnectionsInfoPopup wiring', () => {
  beforeEach(() => {
    capturedPopupProps = undefined;
    mockPortConnectionsInfo.open.mockClear();
    mockPortConnectionsInfo.close.mockClear();
    mockPortConnectionsInfo.state = {status: 'closed'};
  });

  it('passes state, onClose, and isReadonly through to the popup', async () => {
    mockPortConnectionsInfo.state = {
      componentSystemId: 'module-1',
      portSystemId: 'port-1',
      rows: [],
      status: 'ready',
    };

    await renderWithGraphReady();

    expect(capturedPopupProps?.open).toBe(true);
    expect(capturedPopupProps?.state).toBe(mockPortConnectionsInfo.state);
    expect(capturedPopupProps?.isReadonly).toBe(true); // editModeState defaults to 'view'

    capturedPopupProps!.onClose();
    expect(mockPortConnectionsInfo.close).toHaveBeenCalledTimes(1);
  });

  it('resolveSubgraphDisplay maps a subgraph systemId to its naturalId', async () => {
    const {graphDesignerStore} = await renderWithGraphReady();
    act(() => {
      graphDesignerStore.setState({
        subgraphList: [
          {
            category: '',
            description: '',
            naturalId: 42,
            subgraphName: 'Playback',
            subgraphType: 'Static',
            systemId: 'sg-system-1',
          },
        ],
      });
    });

    expect(capturedPopupProps!.resolveSubgraphDisplay('sg-system-1')).toBe(
      '0x0000002A',
    );
    // Falls back to the raw systemId when there's no match (design.md
    // "Error Handling" — a lookup miss is not an error).
    expect(capturedPopupProps!.resolveSubgraphDisplay('unknown-sg')).toBe(
      'unknown-sg',
    );
  });

  it('onAdd merges formatted usecases into the existing selection without duplicates', async () => {
    const {graphDesignerStore} = await renderWithGraphReady();
    // selectedUsecases is an Effect B dependency, so each change below
    // re-triggers layoutLevelView(...).then(setLevelView); flush inside the
    // same act() callback so that untracked update lands before act() exits.
    await act(async () => {
      graphDesignerStore.setState({selectedUsecases: ['BT_Rx']});
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    await act(async () => {
      capturedPopupProps!.onAdd([
        makeUsecase('uc-1', 'BT_Rx'), // already selected — must not duplicate
        makeUsecase('uc-2', 'A2DP'),
      ]);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(graphDesignerStore.getState().selectedUsecases).toEqual([
      'BT_Rx',
      'A2DP',
    ]);
  });

  it('onNavigate replaces the existing selection entirely', async () => {
    const {graphDesignerStore} = await renderWithGraphReady();
    // selectedUsecases is an Effect B dependency, so each change below
    // re-triggers layoutLevelView(...).then(setLevelView); flush inside the
    // same act() callback so that untracked update lands before act() exits.
    await act(async () => {
      graphDesignerStore.setState({selectedUsecases: ['BT_Rx', 'SCO']});
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    await act(async () => {
      capturedPopupProps!.onNavigate([makeUsecase('uc-3', 'A2DP')]);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(graphDesignerStore.getState().selectedUsecases).toEqual(['A2DP']);
  });
});

describe('GraphDesigner — port connections, end to end', () => {
  beforeEach(() => {
    capturedContextMenu = undefined;
    capturedPopupProps = undefined;
    mockPortConnectionsInfo.open.mockClear();
    mockPortConnectionsInfo.close.mockClear();
    mockPortConnectionsInfo.state = {status: 'closed'};
  });

  it('right-click gate opens the fetch, overlay shows, then the popup opens', async () => {
    const {graphDesignerStore} = await renderWithGraphReady();

    // 1. User right-clicks a partially-covered port — the gate offers the item.
    const target = {
      kind: 'port' as const,
      nodeId: 'module-1',
      port: {
        activeLinks: 1,
        id: 'port-1',
        portIoType: 'input' as const,
        totalLinks: 3,
      },
    };
    expect(capturedContextMenu!.getItems(target)).toEqual([
      {id: 'show-all-connections', label: 'Show all connections'},
    ]);

    // 2. Clicking it calls open() — simulate the resulting 'loading-links'
    //    state landing back on the store-backed mock, then re-render.
    capturedContextMenu!.onAction('show-all-connections', target);
    expect(mockPortConnectionsInfo.open).toHaveBeenCalledWith(
      'module-1',
      target.port,
    );

    mockPortConnectionsInfo.state = {
      componentSystemId: 'module-1',
      portSystemId: 'port-1',
      status: 'loading-links',
    };
    // selectedUsecases is an Effect B dependency, so this re-triggers
    // layoutLevelView(...).then(setLevelView); flush inside the same act()
    // callback so that untracked update lands before act() exits.
    await act(async () => {
      graphDesignerStore.setState({
        selectedUsecases: ['usecase-1', 'usecase-2'],
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.getByText('Loading connections…')).toBeInTheDocument();
    expect(
      screen.queryByTestId('port-connections-info-popup'),
    ).not.toBeInTheDocument();

    // 3. Fetch succeeds — overlay disappears, popup opens.
    mockPortConnectionsInfo.state = {
      componentSystemId: 'module-1',
      portSystemId: 'port-1',
      rows: [],
      status: 'ready',
    };
    await act(async () => {
      graphDesignerStore.setState({selectedUsecases: ['usecase-1']});
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(screen.queryByText('Loading connections…')).not.toBeInTheDocument();
    expect(capturedPopupProps?.open).toBe(true);
    expect(capturedPopupProps?.state).toBe(mockPortConnectionsInfo.state);
  });
});

describe('GraphDesigner - node double click', () => {
  describe('module tab titles', () => {
    beforeEach(() => {
      let tabNumber = 0;
      jest
        .mocked(tabLayoutService.createProjectTab)
        .mockImplementation((title) => ({
          id: `module-tab-${++tabNumber}`,
          tabType: TabType.ProjectTab,
          title,
        }));
    });

    it.each([
      [0x4002, 'Data Logging (0x4002)'],
      [0xa, 'Data Logging (0x000A)'],
      [0x10000, 'Data Logging (0x10000)'],
    ])('uses natural instance ID %i in the title', async (naturalId, title) => {
      const graphData = makeGraphData();
      graphData.moduleInstances['mod-1'].naturalId = naturalId;
      const {graphDesignerStore} = renderGraphDesigner({graphData});
      const query = jest
        .spyOn(graphDesignerStore.getState(), 'queryModuleData')
        .mockResolvedValue(true);
      await screen.findByTestId('usecase-visualizer');

      await act(async () => {
        mockVisualizerProps?.eventHandlers?.onNodeDoubleClick?.(
          'mod-1',
          NODE_KIND.MODULE,
          'Data Logging',
        );
      });

      expect(tabLayoutService.createProjectTab).toHaveBeenCalledWith(
        title,
        expect.anything(),
        expect.any(Function),
        expect.any(Function),
      );
      expect(query).toHaveBeenCalledWith('mod-1', 'Data Logging');
      expect(graphDesignerStore.getState().moduleOpenTabs['mod-1']).toBe(
        'module-tab-1',
      );
    });

    it('distinguishes tabs for instances with the same name', async () => {
      const graphData = makeGraphData();
      graphData.moduleInstances['mod-1'].naturalId = 0x4002;
      graphData.moduleInstances['mod-2'] = {
        ...graphData.moduleInstances['mod-1'],
        naturalId: 0x4012,
        systemId: 'mod-2',
      };
      graphData.containers['cnt-1'].moduleInstances.push('mod-2');
      const {graphDesignerStore} = renderGraphDesigner({graphData});
      jest
        .spyOn(graphDesignerStore.getState(), 'queryModuleData')
        .mockResolvedValue(true);
      await screen.findByTestId('usecase-visualizer');

      for (const id of ['mod-1', 'mod-2']) {
        await act(async () => {
          mockVisualizerProps?.eventHandlers?.onNodeDoubleClick?.(
            id,
            NODE_KIND.MODULE,
            'Data Logging',
          );
        });
      }

      expect(
        jest
          .mocked(tabLayoutService.createProjectTab)
          .mock.calls.map(([title]) => title),
      ).toEqual(['Data Logging (0x4002)', 'Data Logging (0x4012)']);
      expect(graphDesignerStore.getState().moduleOpenTabs).toMatchObject({
        'mod-1': 'module-tab-1',
        'mod-2': 'module-tab-2',
      });
    });

    it.each(['module record', 'natural ID'])(
      'keeps a name-only title without the %s',
      async (missing) => {
        const graphData = makeGraphData();
        if (missing === 'natural ID') {
          Reflect.deleteProperty(
            graphData.moduleInstances['mod-1'],
            'naturalId',
          );
        }
        const nodeId = missing === 'module record' ? 'missing-module' : 'mod-1';
        const {graphDesignerStore} = renderGraphDesigner({graphData});
        jest
          .spyOn(graphDesignerStore.getState(), 'queryModuleData')
          .mockResolvedValue(true);
        await screen.findByTestId('usecase-visualizer');

        await act(async () => {
          mockVisualizerProps?.eventHandlers?.onNodeDoubleClick?.(
            nodeId,
            NODE_KIND.MODULE,
            'Data Logging',
          );
        });

        expect(tabLayoutService.createProjectTab).toHaveBeenCalledWith(
          'Data Logging',
          expect.anything(),
          expect.any(Function),
          expect.any(Function),
        );
      },
    );

    it('reuses the existing tab when the same instance is reopened', async () => {
      const {graphDesignerStore} = renderGraphDesigner({
        graphData: makeGraphData(),
      });
      const query = jest
        .spyOn(graphDesignerStore.getState(), 'queryModuleData')
        .mockResolvedValue(true);
      await screen.findByTestId('usecase-visualizer');

      for (let attempt = 0; attempt < 2; attempt++) {
        await act(async () => {
          mockVisualizerProps?.eventHandlers?.onNodeDoubleClick?.(
            'mod-1',
            NODE_KIND.MODULE,
            'Data Logging',
          );
        });
      }

      expect(tabLayoutService.createProjectTab).toHaveBeenCalledTimes(1);
      expect(query).toHaveBeenCalledTimes(1);
      expect(graphDesignerStore.getState().moduleOpenTabs['mod-1']).toBe(
        'module-tab-1',
      );
    });
  });

  it('navigates into a subsystem node without opening a module tab', async () => {
    const {graphDesignerStore} = renderGraphDesigner({
      graphData: makeSubsystemGraphData(),
    });

    await screen.findByTestId('usecase-visualizer');

    act(() => {
      mockVisualizerProps?.eventHandlers?.onNodeDoubleClick?.(
        'subsystem-1',
        NODE_KIND.SUBSYSTEM,
        'Subsystem 1',
      );
    });

    await waitFor(() => {
      expect(graphDesignerStore.getState().activeSubsystemId).toBe(
        'subsystem-1',
      );
    });
    expect(buildSubsystemLevelViewFromGraphData).toHaveBeenCalledWith(
      expect.any(Object),
      'subsystem-1',
      'subsystem:subsystem-1',
      {moduleDefinitionsBySystemId: {}, simplifySubsystems: false},
    );
    expect(tabLayoutService.createProjectTab).not.toHaveBeenCalled();
  });

  it('ignores subsystem double clicks for stale subsystem ids', async () => {
    const {graphDesignerStore} = renderGraphDesigner({
      graphData: makeSubsystemGraphData(),
    });

    await screen.findByTestId('usecase-visualizer');

    act(() => {
      mockVisualizerProps?.eventHandlers?.onNodeDoubleClick?.(
        'missing-subsystem',
        NODE_KIND.SUBSYSTEM,
        'Missing Subsystem',
      );
    });

    expect(graphDesignerStore.getState().activeSubsystemId).toBeNull();
    expect(buildSubsystemLevelViewFromGraphData).not.toHaveBeenCalledWith(
      expect.any(Object),
      'missing-subsystem',
      'subsystem:missing-subsystem',
    );
    expect(tabLayoutService.createProjectTab).not.toHaveBeenCalled();
  });
});

describe('GraphDesigner - subsystem simplification', () => {
  it('passes simplifySubsystems to the top-level adapter', async () => {
    renderGraphDesigner({
      graphData: makeSubsystemGraphData(),
      userPreferences: makeUserPreferences({simplifySubsystems: true}),
    });

    await screen.findByTestId('usecase-visualizer');

    expect(buildLevelViewFromGraphData).toHaveBeenCalledWith(
      expect.any(Object),
      expect.any(String),
      expect.objectContaining({simplifySubsystems: true}),
    );
  });

  it('rebuilds the current level after simplifySubsystems changes', async () => {
    const {projectStore} = renderGraphDesigner({
      graphData: makeSubsystemGraphData(),
    });
    await screen.findByTestId('usecase-visualizer');
    jest.mocked(buildLevelViewFromGraphData).mockClear();

    act(() => {
      projectStore.setState({
        userPreferences: makeUserPreferences({simplifySubsystems: true}),
      });
    });

    await waitFor(() => {
      expect(buildLevelViewFromGraphData).toHaveBeenCalledWith(
        expect.any(Object),
        expect.any(String),
        expect.objectContaining({simplifySubsystems: true}),
      );
    });
  });

  it('passes module definitions and simplifySubsystems to the drilled subsystem adapter', async () => {
    const {graphDesignerStore} = renderGraphDesigner({
      graphData: makeSubsystemGraphData(),
      userPreferences: makeUserPreferences({simplifySubsystems: true}),
    });

    await screen.findByTestId('usecase-visualizer');
    act(() => {
      mockVisualizerProps?.eventHandlers?.onNodeDoubleClick?.(
        'subsystem-1',
        NODE_KIND.SUBSYSTEM,
        'Subsystem 1',
      );
    });

    await waitFor(() => {
      expect(buildSubsystemLevelViewFromGraphData).toHaveBeenCalledWith(
        expect.any(Object),
        'subsystem-1',
        'subsystem:subsystem-1',
        {
          moduleDefinitionsBySystemId:
            graphDesignerStore.getState().moduleDefinitionsBySystemId,
          simplifySubsystems: true,
        },
      );
    });
    expect(graphDesignerStore.getState().activeSubsystemId).toBe('subsystem-1');
  });
});

it('hides closed search from accessibility queries and exposes it when opened', () => {
  const {graphDesignerStore} = renderGraphDesigner({
    graphData: makeGraphData(),
  });
  const panel = screen.getByTestId('search-component').parentElement;
  expect(panel).toHaveAttribute('aria-hidden', 'true');
  act(() => graphDesignerStore.getState().setSearchVisible(true));
  expect(panel).toHaveAttribute('aria-hidden', 'false');
});
