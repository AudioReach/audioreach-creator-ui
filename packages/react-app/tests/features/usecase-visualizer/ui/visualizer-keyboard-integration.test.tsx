/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';

import type {LevelView} from '~entities/graph';
import {VISUALIZER_MODE} from '~features/usecase-visualizer/model/visualizer.types';
import {UsecaseVisualizer} from '~features/usecase-visualizer/ui/usecase-visualizer';

jest.mock('~shared/lib/logger', () => ({
  logger: {
    error: jest.fn(),
    info: jest.fn(),
    verbose: jest.fn(),
    warn: jest.fn(),
  },
}));

// jsdom lacks ResizeObserver; React Flow handles keyboard events.
beforeAll(() => {
  globalThis.ResizeObserver = jest.fn().mockImplementation(() => ({
    disconnect: jest.fn(),
    observe: jest.fn(),
    unobserve: jest.fn(),
  }));
});

const graph: LevelView = {
  levelId: 'root',
  subgraphs: [
    {
      height: 180,
      id: 'subgraph-1',
      label: 'Subgraph',
      meta: {systemId: 'sg-system-1'},
      nodeKind: 'subgraph',
      subgraphId: 1,
      width: 240,
      x: 0,
      y: 0,
    },
  ],
};

async function pressKey(key: string) {
  await act(async () => {
    fireEvent.keyDown(document.activeElement ?? document.body, {
      code: key,
      key,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    fireEvent.keyUp(document.activeElement ?? document.body, {code: key, key});
  });
}

async function selectSubgraph(nodeId = 'subgraph-1') {
  const node = await screen.findByTestId(`rf__node-${nodeId}`);
  fireEvent.pointerDown(node, {button: 0});
  fireEvent.click(node);
  await waitFor(() => expect(node).toHaveClass('selected'));
  return node;
}

it('restores an expanded subgraph selection onto its visible proxy', async () => {
  const onSelectionChange = jest.fn();
  const proxy = {
    ...graph.subgraphs![0],
    id: 'proxy-1',
    nodeKind: 'subgraph-proxy' as const,
    ports: [],
  };
  render(
    <UsecaseVisualizer
      eventHandlers={{onSelectionChange}}
      graph={{levelId: graph.levelId, subgraphProxies: [proxy]}}
      initialSelection={{
        selectedEdges: [],
        selectedNodes: [
          {id: 'subgraph-1', nodeKind: 'subgraph', systemId: 'sg-system-1'},
        ],
      }}
    />,
  );

  const node = await screen.findByTestId('rf__node-proxy-1');
  expect(node).toHaveClass('selected');
  expect(onSelectionChange).toHaveBeenLastCalledWith(
    expect.objectContaining({
      selectedNodes: [
        {id: proxy.id, nodeKind: proxy.nodeKind, systemId: 'sg-system-1'},
      ],
    }),
  );
  fireEvent.click(
    screen.getByTestId('rf__wrapper').querySelector('.react-flow__pane')!,
  );
  await waitFor(() => expect(node).not.toHaveClass('selected'));
  expect(onSelectionChange).toHaveBeenLastCalledWith(
    expect.objectContaining({selectedNodes: []}),
  );
});

describe('keyboard deletion with real React Flow', () => {
  it('waits for updated graph props after a confirmed deletion', async () => {
    const onSelectionDeleted = jest.fn().mockResolvedValue({
      deletedEdgeIds: [],
      deletedNodeIds: ['sg-system-1'],
    });
    const {rerender} = render(
      <UsecaseVisualizer
        eventHandlers={{onSelectionDeleted}}
        graph={graph}
        mode={VISUALIZER_MODE.EDIT}
      />,
    );
    const node = await selectSubgraph();

    await pressKey('Delete');

    expect(onSelectionDeleted).toHaveBeenCalledTimes(1);
    expect(node).toBeInTheDocument();

    rerender(
      <UsecaseVisualizer
        eventHandlers={{onSelectionDeleted}}
        graph={{...graph, subgraphs: []}}
        mode={VISUALIZER_MODE.EDIT}
      />,
    );

    await waitFor(() => expect(node).not.toBeInTheDocument());
  });

  it('does not delete on Delete in read-only mode', async () => {
    const onSelectionDeleted = jest.fn();
    render(
      <UsecaseVisualizer
        eventHandlers={{onSelectionDeleted}}
        graph={graph}
        mode={VISUALIZER_MODE.READONLY}
      />,
    );
    const node = await selectSubgraph();

    await pressKey('Delete');

    expect(onSelectionDeleted).not.toHaveBeenCalled();
    expect(node).toBeInTheDocument();
  });

  it('respects a child control that already handled Delete', async () => {
    const onSelectionDeleted = jest.fn();
    render(
      <UsecaseVisualizer
        eventHandlers={{onSelectionDeleted}}
        graph={graph}
        mode={VISUALIZER_MODE.EDIT}
      />,
    );
    const node = await selectSubgraph();
    const control = document.createElement('button');
    control.addEventListener('keydown', (event) => event.preventDefault());
    node.append(control);
    control.focus();

    await pressKey('Delete');

    expect(onSelectionDeleted).not.toHaveBeenCalled();
    expect(node).toBeInTheDocument();
  });

  it('keeps the selected graph item when deletion fails', async () => {
    const onSelectionDeleted = jest
      .fn()
      .mockRejectedValue(new Error('delete failed'));
    render(
      <UsecaseVisualizer
        eventHandlers={{onSelectionDeleted}}
        graph={graph}
        mode={VISUALIZER_MODE.EDIT}
      />,
    );
    const node = await selectSubgraph();

    await pressKey('Delete');

    expect(onSelectionDeleted).toHaveBeenCalledTimes(1);
    expect(node).toBeInTheDocument();
    expect(node).toHaveClass('selected');
  });

  it('ignores another Delete while the request is pending', async () => {
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const onSelectionDeleted = jest.fn(() => pending);
    render(
      <UsecaseVisualizer
        eventHandlers={{onSelectionDeleted}}
        graph={graph}
        mode={VISUALIZER_MODE.EDIT}
      />,
    );
    const node = await selectSubgraph();

    await pressKey('Delete');
    await pressKey('Delete');

    expect(onSelectionDeleted).toHaveBeenCalledTimes(1);
    expect(node).toBeInTheDocument();
    await act(async () => finish());
    await pressKey('Delete');
    expect(onSelectionDeleted).toHaveBeenCalledTimes(2);
  });

  it('deletes only from the focused canvas', async () => {
    const onFirstDeleted = jest.fn();
    const onSecondDeleted = jest.fn();
    const secondGraph: LevelView = {
      ...graph,
      subgraphs: graph.subgraphs?.map((subgraph) => ({
        ...subgraph,
        id: 'subgraph-2',
        meta: {systemId: 'sg-system-2'},
      })),
    };
    render(
      <>
        <UsecaseVisualizer
          eventHandlers={{onSelectionDeleted: onFirstDeleted}}
          graph={graph}
          mode={VISUALIZER_MODE.EDIT}
        />
        <UsecaseVisualizer
          eventHandlers={{onSelectionDeleted: onSecondDeleted}}
          graph={secondGraph}
          mode={VISUALIZER_MODE.EDIT}
        />
      </>,
    );
    await selectSubgraph();
    await selectSubgraph('subgraph-2');

    await pressKey('Delete');

    expect(onFirstDeleted).not.toHaveBeenCalled();
    expect(onSecondDeleted).toHaveBeenCalledWith({
      edgeIds: [],
      nodeIds: ['sg-system-2'],
    });
  });

  it('dispatches Delete after mouse selection', async () => {
    const onSelectionDeleted = jest
      .fn()
      .mockResolvedValue({deletedEdgeIds: [], deletedNodeIds: []});
    render(
      <UsecaseVisualizer
        eventHandlers={{onSelectionDeleted}}
        graph={graph}
        mode={VISUALIZER_MODE.EDIT}
      />,
    );
    await selectSubgraph();

    await pressKey('Delete');

    expect(onSelectionDeleted).toHaveBeenCalledWith({
      edgeIds: [],
      nodeIds: ['sg-system-1'],
    });
    expect(screen.getByTestId('rf__node-subgraph-1')).toBeInTheDocument();
  });

  it('does not delete on Backspace in edit mode', async () => {
    const onSelectionDeleted = jest.fn();
    render(
      <UsecaseVisualizer
        eventHandlers={{onSelectionDeleted}}
        graph={graph}
        mode={VISUALIZER_MODE.EDIT}
      />,
    );
    await selectSubgraph();

    await pressKey('Backspace');

    expect(onSelectionDeleted).not.toHaveBeenCalled();
    expect(screen.getByTestId('rf__node-subgraph-1')).toBeInTheDocument();
  });
});
