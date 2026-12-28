/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

jest.mock('~shared/lib/logger');

jest.mock(
  '~features/graph-designer/ui/module-enable-overlay/module-enable-overlay',
  () => ({
    ModuleEnableOverlay: ({moduleInstanceId}: {moduleInstanceId: string}) => (
      <div
        data-moduleinstanceid={moduleInstanceId}
        data-testid="mock-module-enable-overlay"
      />
    ),
  }),
);

jest.mock(
  '~features/graph-designer/ui/subgraph-header/subgraph-header',
  () => ({
    SubgraphHeader: ({subgraphId}: {subgraphId: string}) => (
      <div data-subgraphid={subgraphId} data-testid="mock-subgraph-header" />
    ),
  }),
);

import {act, render, screen, within} from '@testing-library/react';
import {ReactFlowProvider} from '@xyflow/react';

import type {
  ContainerNode,
  ModuleNode,
  SubgraphNode,
  SubsystemNode,
} from '~entities/graph';
import {createGraphDesignerStore} from '~features/graph-designer/model/graph-designer-store';
import {GraphDesignerStoreContext} from '~features/graph-designer/model/graph-designer-store-context';
import {createVisualizerStore} from '~features/usecase-visualizer/model/usecase-visualizer-store';
import {VisualizerStoreProvider} from '~features/usecase-visualizer/model/visualizer-store-context';
import {ModuleNode as ModuleNodeView} from '~features/usecase-visualizer/ui/node-types/module-node';
import {renderNodeContent} from '~widgets/graph-designer/lib/render-node-content';

import {makeModuleNodeProps} from '../../../features/usecase-visualizer/ui/node-types/node-props';

function makeModuleNode(overrides?: Partial<ModuleNode>): ModuleNode {
  return {
    height: 60,
    id: 'inst-1',
    label: 'Module',
    moduleId: 200,
    moduleType: '',
    nodeKind: 'module',
    ports: [],
    width: 120,
    x: 0,
    y: 0,
    ...overrides,
  };
}

function makeSubgraphNode(overrides?: Partial<SubgraphNode>): SubgraphNode {
  return {
    height: 60,
    id: 'subgraph-sg-1',
    label: 'Subgraph',
    nodeKind: 'subgraph',
    subgraphId: 1,
    width: 120,
    x: 0,
    y: 0,
    ...overrides,
  };
}

function makeContainerNode(overrides?: Partial<ContainerNode>): ContainerNode {
  return {
    containerId: 1,
    height: 60,
    id: 'container-1',
    label: 'Container',
    nodeKind: 'container',
    width: 120,
    x: 0,
    y: 0,
    ...overrides,
  };
}

function makeSubsystemNode(overrides?: Partial<SubsystemNode>): SubsystemNode {
  return {
    height: 60,
    id: 'subsystem-1',
    label: 'Subsystem',
    nodeKind: 'subsystem',
    ports: [],
    subsystemId: 'ss-1',
    width: 120,
    x: 0,
    y: 0,
    ...overrides,
  };
}

describe('renderNodeContent — module node', () => {
  it.each([false, true])(
    'updates the mounted footer as tags change (initially tagged: %s)',
    (initiallyTagged) => {
      const node = makeModuleNode();
      const tag = {naturalId: 1, systemId: 'tag-1', tagName: 'Tag'};
      const store = createGraphDesignerStore('tab-1', 'project-1');
      store.setState({
        graphData: {
          connections: [],
          containers: {},
          moduleInstances: {
            [node.id]: {
              containerSystemId: 'container-1',
              displayName: node.label,
              inputPorts: [],
              moduleDefinitionSystemId: 'definition-1',
              moduleName: node.label,
              moduleType: node.moduleType,
              naturalId: node.moduleId,
              outputPorts: [],
              position: {x: 0, y: 0},
              subgraphSystemId: 'subgraph-1',
              systemId: node.id,
              tags: initiallyTagged ? [tag] : [],
            },
          },
          selectedUsecases: [],
          subgraphs: {},
          subsystems: {},
        },
      });
      const visualizerStore = createVisualizerStore();
      visualizerStore.getState().setRenderingConfig({renderNodeContent});

      render(
        <GraphDesignerStoreContext.Provider value={store}>
          <ReactFlowProvider>
            <VisualizerStoreProvider store={visualizerStore}>
              <ModuleNodeView {...makeModuleNodeProps(node)} />
            </VisualizerStoreProvider>
          </ReactFlowProvider>
        </GraphDesignerStoreContext.Provider>,
      );

      const footer = within(screen.getByTestId('module-footer'));
      const indicator = () => footer.queryByRole('img', {name: 'Has tag data'});
      expect(Boolean(indicator())).toBe(initiallyTagged);

      act(() => store.getState().updateModuleTagsLocal(node.id, [tag]));
      expect(indicator()).toBeInTheDocument();

      act(() => store.getState().updateModuleTagsLocal(node.id, []));
      expect(indicator()).not.toBeInTheDocument();
      expect(footer.getByText(node.label)).toBeInTheDocument();
      expect(footer.getByTestId('module-instance-id')).toHaveTextContent(
        'IID:',
      );
    },
  );

  it('returns a top-right coreOverride wrapping ModuleEnableOverlay keyed by node.id', () => {
    const node = makeModuleNode({id: 'inst-42', moduleId: 999});
    const override = renderNodeContent(node);

    expect(override?.coreOverrides).toHaveLength(1);
    expect(override?.coreOverrides?.[0]!.position).toBe('top-right');

    const {getByTestId} = render(<>{override?.coreOverrides?.[0]!.content}</>);
    expect(getByTestId('mock-module-enable-overlay')).toHaveAttribute(
      'data-moduleinstanceid',
      'inst-42',
    );
  });
});

describe('renderNodeContent — subgraph node', () => {
  it('returns a header wrapping SubgraphHeader keyed by its system ID', () => {
    const node = makeSubgraphNode({
      id: 'subgraph-sg-7',
      meta: {
        subgraphSystemId: 'subgraph-system-7',
        systemId: 'subgraph-system-7',
      },
      subgraphId: 7,
    });
    const override = renderNodeContent(node);

    expect(override?.header).toBeDefined();

    const {getByTestId} = render(<>{override?.header}</>);
    expect(getByTestId('mock-subgraph-header')).toHaveAttribute(
      'data-subgraphid',
      'subgraph-system-7',
    );
  });
});

describe('renderNodeContent — other node kinds', () => {
  it('returns null for a container node', () => {
    expect(renderNodeContent(makeContainerNode())).toBeNull();
  });

  it('returns null for a subsystem node', () => {
    expect(renderNodeContent(makeSubsystemNode())).toBeNull();
  });
});
