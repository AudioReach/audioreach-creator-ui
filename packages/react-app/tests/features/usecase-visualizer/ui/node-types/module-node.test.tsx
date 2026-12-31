/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {render, screen} from '@testing-library/react';
import {ReactFlowProvider} from '@xyflow/react';

import {createVisualizerStore} from '~features/usecase-visualizer/model/usecase-visualizer-store';
import {VisualizerStoreProvider} from '~features/usecase-visualizer/model/visualizer-store-context';
import {
  VISUALIZER_MODE,
  type AnyNode,
  type ModuleNode as ModuleNodeData,
  type NodeContentOverride,
  type NodeDisplayConfig,
  type VisualizerMode,
} from '~features/usecase-visualizer/model/visualizer.types';
import {ModuleNode} from '~features/usecase-visualizer/ui/node-types/module-node';

import {makeModuleNodeProps} from './node-props';

function makeModule(overrides: Partial<ModuleNodeData> = {}): ModuleNodeData {
  return {
    height: 100,
    id: 'm-1',
    label: 'Gain',
    moduleId: 42,
    moduleType: 'GAIN',
    nodeKind: 'module',
    ports: [],
    width: 160,
    x: 0,
    y: 0,
    ...overrides,
  };
}

interface RenderOptions {
  mode?: VisualizerMode;
  nodeDisplayConfig?: NodeDisplayConfig;
  renderNodeContent?: (node: AnyNode) => NodeContentOverride | null;
}

function renderModuleNode(node: ModuleNodeData, options: RenderOptions = {}) {
  const store = createVisualizerStore();
  if (options.mode) {
    store.getState().setMode(options.mode);
  }
  if (options.nodeDisplayConfig || options.renderNodeContent) {
    store.getState().setRenderingConfig({
      ...(options.nodeDisplayConfig
        ? {nodeDisplayConfig: options.nodeDisplayConfig}
        : {}),
      ...(options.renderNodeContent
        ? {renderNodeContent: options.renderNodeContent}
        : {}),
    });
  }
  return render(
    <ReactFlowProvider>
      <VisualizerStoreProvider store={store}>
        <ModuleNode {...makeModuleNodeProps(node)} />
      </VisualizerStoreProvider>
    </ReactFlowProvider>,
  );
}

// Renders with an active search highlight already applied to the node, to
// test PP-highlight vs. search-highlight precedence.
function renderModuleNodeWithActiveHighlight(node: ModuleNodeData) {
  const store = createVisualizerStore();
  store.getState().syncSearchHighlights({
    activeId: node.id,
    containsMatchNodeIds: [],
    highlightedIds: [node.id],
  });
  return render(
    <ReactFlowProvider>
      <VisualizerStoreProvider store={store}>
        <ModuleNode {...makeModuleNodeProps(node)} />
      </VisualizerStoreProvider>
    </ReactFlowProvider>,
  );
}

describe('ModuleNode — default footer', () => {
  it('renders label and #moduleId as hex by default', () => {
    renderModuleNode(makeModule({label: 'Gain', moduleId: 42}));
    const footer = screen.getByTestId('module-default-footer');
    expect(footer).toHaveTextContent('Gain');
    expect(footer).toHaveTextContent('IID: 0x002A');
  });

  it('uses alias instead of label when alias is set', () => {
    renderModuleNode(makeModule({alias: 'OutGain', label: 'Gain'}));
    const footer = screen.getByTestId('module-default-footer');
    expect(footer).toHaveTextContent('OutGain');
  });

  it('hides #moduleId when nodeDisplayConfig.showModuleInstanceId is false', () => {
    renderModuleNode(makeModule({moduleId: 99}), {
      nodeDisplayConfig: {showModuleInstanceId: false},
    });
    expect(screen.queryByTestId('module-instance-id')).not.toBeInTheDocument();
    expect(screen.getByTestId('module-default-footer')).toHaveTextContent(
      'Gain',
    );
  });
});

describe('ModuleNode — hierarchy metadata', () => {
  it('exposes the parent container id as a stable data attribute', () => {
    renderModuleNode(makeModule({parentId: 'container-5:1'}));

    const node = screen.getByTestId('module-node');
    expect(node).toHaveAttribute('data-container-id', 'container-5:1');
  });

  it('exposes the original container id for split containers', () => {
    renderModuleNode(makeModule({parentId: 'container-5:1:part-0'}));

    const node = screen.getByTestId('module-node');
    expect(node).toHaveAttribute('data-container-id', 'container-5:1');
  });
});

describe('ModuleNode — custom footer', () => {
  it('renders renderNodeContent footer instead of default', () => {
    renderModuleNode(makeModule(), {
      renderNodeContent: () => ({
        footer: <div data-testid="custom-footer">CUSTOM</div>,
      }),
    });
    expect(screen.getByTestId('custom-footer')).toBeInTheDocument();
    expect(
      screen.queryByTestId('module-default-footer'),
    ).not.toBeInTheDocument();
  });
});

describe('ModuleNode — coreOverrides', () => {
  it('renders content at all four corners', () => {
    renderModuleNode(makeModule(), {
      renderNodeContent: () => ({
        coreOverrides: [
          {
            content: <span data-testid="ov-tl">TL</span>,
            position: 'top-left',
          },
          {
            content: <span data-testid="ov-tr">TR</span>,
            position: 'top-right',
          },
          {
            content: <span data-testid="ov-bl">BL</span>,
            position: 'bottom-left',
          },
          {
            content: <span data-testid="ov-br">BR</span>,
            position: 'bottom-right',
          },
        ],
      }),
    });
    expect(screen.getByTestId('core-override-top-left')).toContainElement(
      screen.getByTestId('ov-tl'),
    );
    expect(screen.getByTestId('core-override-top-right')).toContainElement(
      screen.getByTestId('ov-tr'),
    );
    expect(screen.getByTestId('core-override-bottom-left')).toContainElement(
      screen.getByTestId('ov-bl'),
    );
    expect(screen.getByTestId('core-override-bottom-right')).toContainElement(
      screen.getByTestId('ov-br'),
    );
  });
});

describe('ModuleNode — port handles', () => {
  it('renders one target Handle per data input on the left', () => {
    const node = makeModule({
      ports: [
        {id: 'i1', portIoType: 'input'},
        {id: 'i2', portIoType: 'input'},
      ],
    });
    const {container} = renderModuleNode(node);
    const inputs = container.querySelectorAll(
      '.react-flow__handle-left[data-handleid^="Data:"]',
    );
    expect(inputs).toHaveLength(2);
    const ids = Array.from(inputs)
      .map((h) => h.getAttribute('data-handleid'))
      .sort();
    expect(ids).toEqual(['Data:i1', 'Data:i2']);
    inputs.forEach((h) => {
      expect(h.getAttribute('data-handlepos')).toBe('left');
    });
  });

  it('renders one source Handle per data output on the right', () => {
    const node = makeModule({
      ports: [{id: 'o1', portIoType: 'output'}],
    });
    const {container} = renderModuleNode(node);
    const out = container.querySelector('[data-handleid="Data:o1"]');
    expect(out).not.toBeNull();
    expect(out?.getAttribute('data-handlepos')).toBe('right');
  });

  it("exposes the port's stable naturalId as a data attribute, alongside its systemId-based id", () => {
    const node = makeModule({
      ports: [{id: 'port-sys-3', naturalId: '3', portIoType: 'output'}],
    });
    const {container} = renderModuleNode(node);
    const out = container.querySelector('[data-handleid="Data:port-sys-3"]');
    expect(out).not.toBeNull();
    expect(out?.getAttribute('data-port-id')).toBe('port-sys-3');
    expect(out?.getAttribute('data-port-natural-id')).toBe('3');
  });

  it('renders TWO Handles per control port on top', () => {
    const node = makeModule({
      ports: [{id: 'c1', portIoType: 'control'}],
    });
    const {container} = renderModuleNode(node);
    const source = container.querySelector(
      '[data-handleid="Control:c1-source"]',
    );
    const target = container.querySelector(
      '[data-handleid="Control:c1-target"]',
    );
    expect(source).not.toBeNull();
    expect(target).not.toBeNull();
    expect(source?.getAttribute('data-handlepos')).toBe('top');
    expect(target?.getAttribute('data-handlepos')).toBe('top');
  });

  it('renders available intents in the control-port tooltip', () => {
    const {container} = renderModuleNode(
      makeModule({
        ports: [
          {
            allocatedIntents: [{naturalId: 4}],
            id: 'c1',
            intents: [
              {name: 'Intent A', naturalId: 1},
              {name: 'Intent B', naturalId: 2},
            ],
            naturalId: '3',
            portIoType: 'control',
          },
        ],
      }),
    );

    expect(screen.getAllByText('Port ID: 0x3')).toHaveLength(1);
    expect(screen.getAllByText('Available Intents')).toHaveLength(1);
    expect(screen.getAllByText('0x1 - Intent A')).toHaveLength(1);
    expect(screen.getAllByText('0x2 - Intent B')).toHaveLength(1);
    expect(screen.getByText('Allocated Intents')).toBeInTheDocument();
    expect(screen.getByText('0x4')).toBeInTheDocument();
    expect(screen.getAllByTestId('q-tooltip')).toHaveLength(1);
    expect(screen.getByTestId('control-port-tooltip-trigger')).toHaveAttribute(
      'data-handleid',
      'Control:c1-target',
    );
    expect(document.getElementById('mock-tooltip-trigger')).toBe(
      screen.getByTestId('control-port-tooltip-trigger'),
    );
    expect(
      container.querySelector('[data-handleid="Control:c1-source"]'),
    ).not.toHaveAttribute('title');
    expect(
      container.querySelector('[data-handleid="Control:c1-target"]'),
    ).not.toHaveAttribute('title');
    expect(
      container.querySelector('[data-handleid="Control:c1-target"]'),
    ).toHaveClass('!z-[1000]');
  });

  it('attaches the edit-mode tooltip to the connectable source handle', () => {
    const {container} = renderModuleNode(
      makeModule({ports: [{id: 'c1', portIoType: 'control'}]}),
      {mode: VISUALIZER_MODE.EDIT},
    );
    const trigger = screen.getByTestId('control-port-tooltip-trigger');
    const target = container.querySelector(
      '[data-handleid="Control:c1-target"]',
    );

    expect(trigger).toHaveAttribute('data-handleid', 'Control:c1-source');
    expect(trigger).toHaveClass('connectablestart');
    expect(target).toHaveClass('connectableend');
    expect(target).not.toHaveClass('connectablestart');
  });

  it('uses the default cursor for control ports in read-only mode', () => {
    const {container} = renderModuleNode(
      makeModule({
        ports: [
          {
            id: 'c1',
            intents: [{name: 'Intent A', naturalId: 1}],
            portIoType: 'control',
          },
        ],
      }),
      {mode: VISUALIZER_MODE.READONLY},
    );

    expect(
      container.querySelector('[data-handleid="Control:c1-source"]'),
    ).not.toHaveClass('port-handle-context-only');
    expect(screen.getByTestId('control-port-tooltip-trigger')).toHaveClass(
      '!cursor-default',
      'port-handle-context-only',
    );
  });

  it('shows the empty state for controls with no available intents', () => {
    renderModuleNode(
      makeModule({
        ports: [
          {id: 'data-1', portIoType: 'input'},
          {id: 'control-1', intents: [], portIoType: 'control'},
        ],
      }),
    );

    expect(screen.queryByTestId('q-tooltip')).toBeInTheDocument();
    expect(screen.getByText('Available Intents')).toBeInTheDocument();
    expect(screen.getByText('No intents available')).toBeInTheDocument();
  });
});

describe('ModuleNode — port status class', () => {
  it('applies port-status-${status} class when portStatus set', () => {
    const node = makeModule({
      ports: [{id: 'i1', portIoType: 'input', portStatus: 'used'}],
    });
    const {container} = renderModuleNode(node);
    const handle = container.querySelector('[data-handleid="Data:i1"]');
    expect(handle?.className).toContain('port-status-used');
  });

  it('does not apply any port-status class when portStatus is undefined', () => {
    const node = makeModule({
      ports: [{id: 'i1', portIoType: 'input'}],
    });
    const {container} = renderModuleNode(node);
    const handle = container.querySelector('[data-handleid="Data:i1"]');
    expect(handle?.className).not.toMatch(/port-status-/);
  });
});

describe('ModuleNode — shape class', () => {
  it('defaults to data-shape="rect" when shape is unset', () => {
    renderModuleNode(makeModule());
    const root = screen.getByTestId('module-node');
    expect(root.getAttribute('data-shape')).toBe('rect');
  });

  it('sets data-shape for every shape', () => {
    const shapes = [
      'rect',
      'circle',
      'trapezoid-source',
      'trapezoid-sink',
      'triangle',
    ] as const;
    for (const shape of shapes) {
      const {unmount} = renderModuleNode(makeModule({shape}));
      const root = screen.getByTestId('module-node');
      expect(root.getAttribute('data-shape')).toBe(shape);
      unmount();
    }
  });
});

describe('ModuleNode — locked', () => {
  it('disables connection on handles when node is locked', () => {
    const node = makeModule({
      locked: true,
      ports: [
        {id: 'i1', portIoType: 'input'},
        {id: 'c1', portIoType: 'control'},
      ],
    });
    const {container} = renderModuleNode(node);
    container.querySelectorAll('[data-handleid]').forEach((h) => {
      expect(h.classList.contains('connectable')).toBe(false);
    });
    const root = screen.getByTestId('module-node');
    expect(root.getAttribute('data-locked')).toBe('true');
  });

  it('does not lock handles when node is not locked', () => {
    const node = makeModule({
      ports: [{id: 'i1', portIoType: 'input'}],
    });
    const {container} = renderModuleNode(node);
    const handle = container.querySelector('[data-handleid="Data:i1"]');
    expect(handle).not.toBeNull();
    expect(screen.getByTestId('module-node').getAttribute('data-locked')).toBe(
      null,
    );
  });
});

describe('ModuleNode — even spacing', () => {
  it('places three input ports evenly across the shape box (height minus footer)', () => {
    const node = makeModule({
      height: 100,
      ports: [
        {id: 'i1', portIoType: 'input'},
        {id: 'i2', portIoType: 'input'},
        {id: 'i3', portIoType: 'input'},
      ],
    });
    const {container} = renderModuleNode(node);
    const handles = Array.from(
      container.querySelectorAll<HTMLElement>(
        '[data-handleid^="Data:i"][data-handlepos="left"]',
      ),
    ).sort((a, b) => {
      const ai = a.getAttribute('data-handleid') ?? '';
      const bi = b.getAttribute('data-handleid') ?? '';
      return ai.localeCompare(bi);
    });
    expect(handles).toHaveLength(3);
    const tops = handles.map((h) => h.style.top);
    // boxHeight = 100 - 56 footer = 44; step = (44 - 24) / 4 = 5
    expect(tops).toEqual(['17px', '22px', '27px']);
  });
});

describe('ModuleNode — PP highlight', () => {
  it('applies the PP background/border and data-pp-module when isPpModule is true', () => {
    const node = makeModule({isPpModule: true});
    const {container} = renderModuleNode(node);
    const root = screen.getByTestId('module-node');
    const shapeLayer = container.querySelector(
      '[data-testid="module-shape-layer"]',
    ) as HTMLElement;

    expect(root.getAttribute('data-pp-module')).toBe('true');
    expect(shapeLayer).toHaveClass('bg-support-success');
    expect(shapeLayer).toHaveClass('border-support-success');
  });

  it('omits data-pp-module and uses default styling when isPpModule is absent', () => {
    renderModuleNode(makeModule());
    const root = screen.getByTestId('module-node');
    expect(root.getAttribute('data-pp-module')).toBe(null);
  });

  it('omits data-pp-module when isPpModule is false', () => {
    renderModuleNode(makeModule({isPpModule: false}));
    const root = screen.getByTestId('module-node');
    expect(root.getAttribute('data-pp-module')).toBe(null);
  });

  it('lets an active search highlight win over the PP highlight', () => {
    const node = makeModule({isPpModule: true});
    const {container} = renderModuleNodeWithActiveHighlight(node);
    const shapeLayer = container.querySelector(
      '[data-testid="module-shape-layer"]',
    ) as HTMLElement;

    expect(shapeLayer).toHaveClass('bg-support-warning');
  });
});

describe('ModuleNode — link-count fill color', () => {
  it('applies the "no connections" fill token for a port with totalLinks: 0', () => {
    const node = makeModule({
      ports: [{id: 'i1', portIoType: 'input', totalLinks: 0}],
    });
    const {container} = renderModuleNode(node);
    const handle = container.querySelector('[data-handleid="Data:i1"]');
    expect(handle?.className).toContain('bg-white');
  });

  it('applies the "fully covered" fill token when activeLinks === totalLinks', () => {
    const node = makeModule({
      ports: [{activeLinks: 2, id: 'i1', portIoType: 'input', totalLinks: 2}],
    });
    const {container} = renderModuleNode(node);
    const handle = container.querySelector('[data-handleid="Data:i1"]');
    expect(handle?.className).toContain('bg-black');
  });

  it('applies the "partially covered" fill token when activeLinks < totalLinks', () => {
    const node = makeModule({
      ports: [{activeLinks: 1, id: 'i1', portIoType: 'input', totalLinks: 2}],
    });
    const {container} = renderModuleNode(node);
    const handle = container.querySelector('[data-handleid="Data:i1"]');
    expect(handle?.className).toContain(
      'bg-[var(--color-background-support-neutral-medium)]',
    );
  });
});

it.each([0x4002, 0x404b, 0x10000])(
  'exposes natural instance %s independently of footer visibility',
  (moduleId) => {
    renderModuleNode(makeModule({moduleId}), {
      nodeDisplayConfig: {showModuleInstanceId: false},
    });
    expect(screen.getByTestId('module-node')).toHaveAttribute(
      'data-module-instance-id',
      String(moduleId),
    );
  },
);

it('preserves significant digits in larger instance IDs', () => {
  renderModuleNode(makeModule({moduleId: 0x10000}));
  expect(screen.getByTestId('module-instance-id')).toHaveTextContent(
    'IID: 0x10000',
  );
});
