/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

jest.mock('~shared/lib/logger');

jest.mock('~entities/control-links', () => ({
  fetchControlLinkProperties: jest.fn(),
  patchControlLinkProperties: jest.fn(),
}));

import {render, screen, waitFor, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  fetchControlLinkProperties,
  patchControlLinkProperties,
} from '~entities/control-links';
import {
  EDGE_KIND,
  type ProxyControlLink,
  type ProxyDataLink,
} from '~entities/graph';
import {
  ControlLinkPropertiesCard,
  type ControlLinkPropertiesCardProps,
} from '~widgets/properties-panel/ui/entity-cards/control-link-properties-card';
import {DataLinkPropertiesCard} from '~widgets/properties-panel/ui/entity-cards/data-link-properties-card';
import {VirtualControlLinkPropertiesCard} from '~widgets/properties-panel/ui/entity-cards/virtual-control-link-properties-card';
import {VirtualDataLinkPropertiesCard} from '~widgets/properties-panel/ui/entity-cards/virtual-data-link-properties-card';
import {PropertiesPanel} from '~widgets/properties-panel/ui/properties-panel';

import {makeGraphData} from './test-graph-data';

const mockFetchControlLinkProperties = jest.mocked(fetchControlLinkProperties);
const mockPatchControlLinkProperties = jest.mocked(patchControlLinkProperties);

const allocatedIntent = {name: 'Intent_134222018', naturalId: 134222018};
const properties = {
  AllocatedIntents: {
    intents: [allocatedIntent],
    propName: 'Intents Property',
    propNaturalId: 134221922,
  },
  HeapId: {heapId: 1, propName: 'Heap Property', propNaturalId: 134222703},
  SupportedIntents: {
    intents: [
      {name: 'Qtimer HW-EP drift info', naturalId: 134222018},
      {name: 'HW EP Module Instance info', naturalId: 134221961},
    ],
    propName: 'Intents Property',
    propNaturalId: 134221922,
  },
};

function renderControlLink(
  isEditing: boolean,
  options?: Pick<
    ControlLinkPropertiesCardProps,
    'onIntentsSaved' | 'onPropertiesSaved' | 'runMutation'
  >,
) {
  return render(
    <ControlLinkPropertiesCard
      graphData={makeGraphData()}
      isEditing={isEditing}
      linkId="cl-1"
      projectId="proj-1"
      {...options}
    />,
  );
}

async function findHeapInput() {
  return within(await screen.findByLabelText('Heap ID')).getByRole('textbox');
}

describe('link property cards', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPatchControlLinkProperties.mockReset();
    mockFetchControlLinkProperties.mockResolvedValue({data: properties});
  });

  it('renders a direct data link without actions', () => {
    render(
      <DataLinkPropertiesCard graphData={makeGraphData()} linkId="dl-1" />,
    );

    expect(screen.getByText('Source Component Info')).toBeInTheDocument();
    expect(screen.getByText('Destination Component Info')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', {name: /delete/i}),
    ).not.toBeInTheDocument();
  });

  it('renders peer rows and all supported intents in read-only mode', async () => {
    renderControlLink(false);

    expect(screen.getByText('Peer1 Component Info')).toBeInTheDocument();
    expect(screen.getByText('Peer2 Component Info')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', {name: /delete/i}),
    ).not.toBeInTheDocument();

    expect(await screen.findByRole('table')).toBeVisible();
    const used = screen.getByRole('checkbox', {name: /Qtimer HW-EP/});
    const unused = screen.getByRole('checkbox', {name: /HW EP Module/});
    expect(used).toBeChecked();
    expect(unused).not.toBeChecked();
    expect(used).toBeDisabled();
    expect(unused).toBeDisabled();
    expect(screen.getByText('134221961')).toBeVisible();
    expect(await findHeapInput()).toHaveAttribute('readonly');
  });

  it('retries a failed control-link property load', async () => {
    const user = userEvent.setup();
    mockFetchControlLinkProperties.mockResolvedValueOnce({});
    renderControlLink(false);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Failed to load control link properties',
    );
    await user.click(screen.getByRole('button', {name: 'Retry'}));
    expect(await screen.findByRole('table')).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps the full saved allocation in the card without another GET', async () => {
    const user = userEvent.setup();
    const onPropertiesSaved = jest.fn();
    const mutationStarted = jest.fn();
    const newIntent = properties.SupportedIntents.intents[1];
    mockPatchControlLinkProperties
      .mockResolvedValueOnce({
        data: {
          ...properties,
          AllocatedIntents: {
            ...properties.AllocatedIntents,
            intents: [allocatedIntent, newIntent],
          },
        },
      })
      .mockResolvedValueOnce({
        data: {
          ...properties,
          AllocatedIntents: {
            ...properties.AllocatedIntents,
            intents: [allocatedIntent],
          },
        },
      });
    renderControlLink(true, {
      onPropertiesSaved,
      runMutation: (action) => {
        mutationStarted();
        return action();
      },
    });

    const checkbox = await screen.findByRole('checkbox', {
      name: /HW EP Module/,
    });
    await user.click(checkbox);
    expect(mockPatchControlLinkProperties).toHaveBeenLastCalledWith(
      'proj-1',
      'cl-1',
      {AllocatedIntents: {intents: [allocatedIntent, newIntent]}},
    );
    expect(checkbox).toBeChecked();
    expect(screen.getByRole('checkbox', {name: /Qtimer HW-EP/})).toBeChecked();

    await user.click(checkbox);
    expect(mockPatchControlLinkProperties).toHaveBeenLastCalledWith(
      'proj-1',
      'cl-1',
      {AllocatedIntents: {intents: [allocatedIntent]}},
    );
    expect(checkbox).not.toBeChecked();
    expect(mockFetchControlLinkProperties).toHaveBeenCalledTimes(1);
    expect(onPropertiesSaved).toHaveBeenCalledTimes(2);
    expect(mutationStarted).toHaveBeenCalledTimes(2);
  });

  it('forwards the submitted allocation after checking an intent', async () => {
    const user = userEvent.setup();
    const onIntentsSaved = jest.fn();
    const newIntent = properties.SupportedIntents.intents[1];
    const savedIntents = [allocatedIntent, newIntent];
    mockPatchControlLinkProperties.mockResolvedValueOnce({
      data: {
        ...properties,
        AllocatedIntents: {
          ...properties.AllocatedIntents,
          intents: [allocatedIntent],
        },
      },
    });
    renderControlLink(true, {onIntentsSaved});

    await user.click(
      await screen.findByRole('checkbox', {name: /HW EP Module/}),
    );

    await waitFor(() => {
      expect(onIntentsSaved).toHaveBeenCalledWith(
        'cl-1',
        savedIntents,
        properties.SupportedIntents.intents,
      );
    });
  });

  it('retains loaded supported intents when the PATCH omits them', async () => {
    const user = userEvent.setup();
    const onIntentsSaved = jest.fn();
    const submittedIntents: typeof properties.AllocatedIntents.intents = [];
    mockPatchControlLinkProperties.mockResolvedValueOnce({
      data: {
        AllocatedIntents: {
          intents: properties.AllocatedIntents.intents,
          propName: 'AllocatedIntents',
          propNaturalId: 1,
        },
        HeapId: properties.HeapId,
      },
    });
    renderControlLink(true, {onIntentsSaved});

    await user.click(
      await screen.findByRole('checkbox', {name: /Qtimer HW-EP/}),
    );

    await waitFor(() => {
      expect(onIntentsSaved).toHaveBeenCalledWith(
        'cl-1',
        submittedIntents,
        properties.SupportedIntents.intents,
      );
    });
  });

  it('keeps a released intent available when the PATCH returns stale allocations and narrowed support', async () => {
    const user = userEvent.setup();
    const onIntentsSaved = jest.fn();
    const remainingIntent = properties.SupportedIntents.intents[1];
    const initialData = {
      ...properties,
      AllocatedIntents: {
        ...properties.AllocatedIntents,
        intents: [allocatedIntent, remainingIntent],
      },
    };
    mockFetchControlLinkProperties.mockResolvedValueOnce({data: initialData});
    mockPatchControlLinkProperties.mockResolvedValueOnce({
      data: {
        ...initialData,
        SupportedIntents: {
          ...properties.SupportedIntents,
          intents: [remainingIntent],
        },
      },
    });
    renderControlLink(true, {onIntentsSaved});

    const releasedCheckbox = await screen.findByRole('checkbox', {
      name: /Qtimer HW-EP/,
    });
    expect(releasedCheckbox).toBeChecked();
    await user.click(releasedCheckbox);

    expect(releasedCheckbox).not.toBeChecked();
    expect(screen.getByRole('checkbox', {name: /HW EP Module/})).toBeChecked();
    expect(onIntentsSaved).toHaveBeenCalledWith(
      'cl-1',
      [remainingIntent],
      properties.SupportedIntents.intents,
    );
  });

  it('saves Heap ID on blur even when supported intents are absent', async () => {
    const user = userEvent.setup();
    const data = {
      AllocatedIntents: properties.AllocatedIntents,
      HeapId: properties.HeapId,
    };
    mockFetchControlLinkProperties.mockResolvedValueOnce({data});
    mockPatchControlLinkProperties.mockResolvedValueOnce({
      data: {...data, HeapId: {...data.HeapId, heapId: 3}},
    });
    renderControlLink(true);

    const heap = await findHeapInput();
    expect(screen.getByText('No supported intents')).toBeVisible();
    await user.clear(heap);
    await user.type(heap, '2');
    expect(mockPatchControlLinkProperties).not.toHaveBeenCalled();
    await user.tab();

    expect(mockPatchControlLinkProperties).toHaveBeenCalledWith(
      'proj-1',
      'cl-1',
      {
        HeapId: {value: 2},
      },
    );
    expect(heap).toHaveValue('3');
    expect(mockFetchControlLinkProperties).toHaveBeenCalledTimes(1);
  });

  it('refreshes another selected link before it can overwrite the chain allocation', async () => {
    const user = userEvent.setup();
    const graphData = makeGraphData();
    graphData.connections.push(
      ...graphData.connections
        .filter((link) => link.systemId === 'cl-1')
        .map((link) => ({...link, systemId: 'cl-2'})),
    );
    let savedProperties = properties;
    mockFetchControlLinkProperties.mockImplementation(async () => ({
      data: savedProperties,
    }));
    mockPatchControlLinkProperties.mockImplementation(
      async (_project, _link, request) => {
        if ('AllocatedIntents' in request) {
          savedProperties = {
            ...savedProperties,
            AllocatedIntents: {
              ...savedProperties.AllocatedIntents,
              intents: request.AllocatedIntents.intents,
            },
          };
        }
        return {data: savedProperties};
      },
    );

    render(
      <PropertiesPanel
        graphData={graphData}
        isEditing
        onContainerIdChange={jest.fn()}
        onModuleAliasChange={jest.fn()}
        onModuleContainerChange={jest.fn()}
        onModulePortCountChange={jest.fn()}
        onNavigateToNode={jest.fn()}
        onSubgraphNameChange={jest.fn()}
        onSubsystemNameChange={jest.fn()}
        onVirtualControlLinkRowDelete={jest.fn()}
        onVirtualDataLinkRowDelete={jest.fn()}
        projectId="proj-1"
        selectedEdges={['cl-1', 'cl-2'].map((id) => ({
          edgeKind: EDGE_KIND.CONTROL,
          id,
          systemId: id,
        }))}
        selectedNodes={[]}
      />,
    );

    const addedIntent = properties.SupportedIntents.intents[1];
    const findAddedCheckboxes = () =>
      screen.getAllByRole('checkbox', {name: /HW EP Module/});
    await waitFor(() => expect(findAddedCheckboxes()).toHaveLength(2));
    await user.click(findAddedCheckboxes()[0]);

    await waitFor(() => expect(findAddedCheckboxes()[1]).toBeChecked());
    expect(
      mockFetchControlLinkProperties.mock.calls.map(([, id]) => id),
    ).toEqual(['cl-1', 'cl-2', 'cl-2']);

    await user.click(
      screen.getAllByRole('checkbox', {name: /Qtimer HW-EP/})[1],
    );
    expect(mockPatchControlLinkProperties).toHaveBeenLastCalledWith(
      'proj-1',
      'cl-2',
      {
        AllocatedIntents: {intents: [addedIntent]},
      },
    );
  });

  it('rejects an invalid heap draft and restores the saved value after a failed PATCH', async () => {
    const user = userEvent.setup();
    const onPropertiesSaved = jest.fn();
    mockPatchControlLinkProperties.mockResolvedValueOnce({});
    renderControlLink(true, {onPropertiesSaved});

    const heap = await findHeapInput();
    await user.clear(heap);
    await user.type(heap, 'abc');
    await user.tab();
    expect(screen.getByText('Enter a valid integer Heap ID')).toBeVisible();
    expect(mockPatchControlLinkProperties).not.toHaveBeenCalled();

    await user.clear(heap);
    await user.type(heap, '2');
    await user.tab();
    expect(await screen.findByText('Failed to save Heap ID')).toBeVisible();
    expect(heap).toHaveValue('1');
    expect(onPropertiesSaved).not.toHaveBeenCalled();
  });

  it('renders standard virtual data link row actions', () => {
    const proxyLink: ProxyDataLink = {
      edgeKind: 'proxy-data',
      id: 'proxy-dl-1',
      kind: 'standard',
      realConnectionIds: ['dl-1'],
      sourceNodeId: 'mod-1',
      sourcePortId: 'out-1',
      targetNodeId: 'mod-2',
      targetPortId: 'in-2',
    };

    render(
      <VirtualDataLinkPropertiesCard
        graphData={makeGraphData()}
        onNavigateToNode={jest.fn()}
        onVirtualDataLinkRowDelete={jest.fn()}
        proxyLink={proxyLink}
      />,
    );

    expect(
      screen.getByRole('button', {name: 'Navigate to Source'}),
    ).toBeEnabled();
    expect(
      screen.getByRole('button', {name: 'Navigate to Destination'}),
    ).toBeEnabled();
    expect(
      screen.getByRole('button', {name: 'Delete Data Link'}),
    ).toBeEnabled();
  });

  it('renders MDF virtual data links without row actions', () => {
    const proxyLink: ProxyDataLink = {
      edgeKind: 'proxy-data',
      id: 'proxy-dl-2',
      kind: 'mdf',
      mdfModuleIds: ['mdf-1'],
      realConnectionIds: ['dl-1'],
      sourceNodeId: 'mod-1',
      sourcePortId: 'out-1',
      targetNodeId: 'mod-2',
      targetPortId: 'in-2',
    };

    render(
      <VirtualDataLinkPropertiesCard
        graphData={makeGraphData()}
        onNavigateToNode={jest.fn()}
        onVirtualDataLinkRowDelete={jest.fn()}
        proxyLink={proxyLink}
      />,
    );

    expect(
      screen.queryByRole('button', {name: /Navigate/}),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', {name: /Delete/}),
    ).not.toBeInTheDocument();
    expect(screen.getByText('MDF Module')).toBeInTheDocument();
    expect(screen.getByDisplayValue('0x3E7')).toBeInTheDocument();
    expect(screen.queryByDisplayValue('999')).not.toBeInTheDocument();
  });

  it('renders virtual control link row actions without wrapper delete', async () => {
    const proxyLink: ProxyControlLink = {
      edgeKind: 'proxy-control',
      id: 'proxy-cl-1',
      realConnectionIds: ['cl-1'],
      sourceNodeId: 'mod-1',
      sourcePortId: 'ctl-1',
      targetNodeId: 'mod-2',
      targetPortId: 'ctl-2',
    };

    render(
      <VirtualControlLinkPropertiesCard
        graphData={makeGraphData()}
        onNavigateToNode={jest.fn()}
        onVirtualControlLinkRowDelete={jest.fn()}
        projectId="proj-1"
        proxyLink={proxyLink}
      />,
    );

    expect(
      screen.getByRole('button', {name: 'Navigate to Peer1'}),
    ).toBeEnabled();
    expect(
      screen.getByRole('button', {name: 'Navigate to Peer2'}),
    ).toBeEnabled();
    expect(
      screen.getByRole('button', {name: 'Delete Control Link'}),
    ).toBeEnabled();
    expect(
      screen.queryByRole('button', {name: 'Delete Virtual Control Link'}),
    ).not.toBeInTheDocument();
    expect(await screen.findByDisplayValue('1')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Qtimer HW-EP drift info')).toBeVisible();
  });
});
