/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import type {StoreApi} from 'zustand';

import {getContainersBySystemIds} from '~entities/containers';
import {fetchControlLinkProperties} from '~entities/control-links';
import type {CkvDto, TagInfoDto} from '~entities/spf-module-data';
import type {
  KvSelection,
  KvSelectionMetadata,
  SubgraphResponseDto,
} from '~entities/subgraph-definitions';
import type {SubgraphPairResponseDto} from '~entities/subgraph-definitions/model/subgraph-response.dto';
import {
  getModulesBySystemIds,
  getSubgraphsByIds,
  getUsecaseComponents,
  getUsecaseComponentsFilteredBySubsystem,
} from '~entities/usecases';
import type {
  ComponentCollectionDto,
  ControlLinkDto,
  DataLinkDto,
  KeyInfoDto,
  LinkType,
  SpfModuleDto,
  SubsystemDto,
} from '~entities/usecases/model/usecase-component.dto';
import {getIssueMessage, hasBlockingIssues} from '~shared/api';
import {logger} from '~shared/lib/logger';
import type {SliceStatus} from '~shared/store/global-store.types';
import type {SubsystemSlice} from '~shared/store/tab-store-slices/subsystem-slice';

import {buildSubsystemTree} from '../lib/subsystem-tree.utils';
import {mapSubgraphKvVectors} from '../lib/subgraph-kv-mapping';

import type {EditSessionSlice} from './edit-session-slice';
import type {ModuleListSlice} from './module-list-slice';

/**
 * Owns the authoritative read-only graph snapshot for the selected usecases.
 * SGKV arrives from subgraph-detail enrichment and remains here in View mode;
 * Edit mode copies it into Edit Session before user changes are allowed.
 */
export type DiffState = 'added' | 'removed' | 'modified' | 'common';

export interface Port {
  activeLinks: number;
  direction: 'input' | 'output';
  intents?: PortIntent[];
  isStatic: boolean;
  portId: string;
  portName: string;
  portSystemId: string;
  portType: 'control' | 'data';
  totalLinksAtPort: number;
}

export interface PortIntent {
  name: string;
  naturalId: number;
}

export interface ModuleInstance {
  alias?: string;
  ckvs?: CkvDto[];
  containerSystemId: string;
  diffChangedFields?: string[];
  diffState?: DiffState;
  displayName: string;
  inputPorts: Port[];
  maxControlPorts?: number;
  maxInputPorts?: number;
  maxOutputPorts?: number;
  moduleDefinitionSystemId: string;
  moduleName: string;
  moduleType: string;
  naturalId: number;
  outputPorts: Port[];
  position: {x: number; y: number};
  subgraphSystemId: string;
  systemId: string;
  tags?: TagInfoDto[];
}

const UNSPECIFIED_PORT_COUNT = 0xffffffff;

export interface Connection {
  allocatedIntents?: PortIntent[];
  destinationPortSystemId: string;
  destinationSystemId: string;
  diffState?: DiffState;
  isEcLink?: boolean;
  linkKind: 'control' | 'data';
  linkType: LinkType;
  sourcePortSystemId: string;
  sourceSystemId: string;
  supportedIntents?: PortIntent[];
  systemId: string;
}

function getControlLinkRouteIds(
  connections: Connection[],
  linkId: string,
): Set<string> {
  const controlLinksByPort = new Map<string, Connection[]>();
  const editedLinks: Connection[] = [];
  for (const connection of connections) {
    if (connection.linkKind !== 'control') {
      continue;
    }
    if (connection.systemId === linkId) {
      editedLinks.push(connection);
    }
    for (const portId of [
      connection.sourcePortSystemId,
      connection.destinationPortSystemId,
    ]) {
      const links = controlLinksByPort.get(portId);
      if (links) {
        links.push(connection);
      } else {
        controlLinksByPort.set(portId, [connection]);
      }
    }
  }

  const routeIds = new Set<string>();
  const pending = [...editedLinks];
  for (const connection of pending) {
    routeIds.add(connection.systemId);
    for (const portId of [
      connection.sourcePortSystemId,
      connection.destinationPortSystemId,
    ]) {
      pending.push(...(controlLinksByPort.get(portId) ?? []));
      controlLinksByPort.delete(portId);
    }
  }
  return routeIds;
}

async function hydrateControlLinkAllocatedIntents(
  projectId: string,
  connections: Connection[],
): Promise<Connection[]> {
  const controlLinks = connections.filter(
    (connection) => connection.linkKind === 'control',
  );
  if (controlLinks.length === 0) {
    return connections;
  }

  const intentsByLinkId = new Map<
    string,
    Pick<Connection, 'allocatedIntents' | 'supportedIntents'>
  >();
  await Promise.all(
    controlLinks.map(async (controlLink) => {
      try {
        const result = await fetchControlLinkProperties(
          projectId,
          controlLink.systemId,
        );
        const allocatedIntents = result.data?.AllocatedIntents?.intents;
        const supportedIntents = result.data?.SupportedIntents?.intents;
        if (!hasBlockingIssues(result) && Array.isArray(allocatedIntents)) {
          intentsByLinkId.set(controlLink.systemId, {
            allocatedIntents,
            ...(Array.isArray(supportedIntents) ? {supportedIntents} : {}),
          });
        }
      } catch (error) {
        logger.warn(
          'graphDataSlice: failed to load control link allocated intents',
          {
            action: 'load_graph_data',
            component: 'graphDataSlice',
            error: error instanceof Error ? error.message : 'Unknown error',
          },
        );
      }
    }),
  );

  return connections.map((connection) => {
    const intents = intentsByLinkId.get(connection.systemId);
    return intents === undefined ? connection : {...connection, ...intents};
  });
}

export interface Subgraph {
  containers: string[];
  diffState?: DiffState;
  /** Read-only SGKV snapshot populated by the subgraph-detail request. */
  kvVectors: KvSelection[];
  naturalId: number;
  subgraphName: string;
  subgraphType: string;
  systemId: string;
}

interface SubgraphMetadataSource {
  mergeSubgraphDetails?: (subgraphs: SubgraphResponseDto[]) => void;
  subgraphDetailsById?: Record<string, SubgraphResponseDto>;
  updateCachedSubgraphName?: (subgraphSystemId: string, name: string) => void;
}

export interface Container {
  moduleInstances: string[];
  naturalId?: number;
  subgraphSystemId: string;
  systemId: string;
}

/**
 * The "deleted" bucket's contract for `applyComponentCollection`/
 * `applyDeletedCollection`/`pruneDeletedLinkBookkeeping` — ids only, never
 * full DTOs, matching the backend's actual deleted-entities responses (e.g.
 * `RemoveSpfModuleResponseDto.deleted`). Omits `containers` — a container
 * has no session-local map of its own and disappears automatically once
 * `recomputeContainersAndSubgraphs` re-derives from surviving modules, so
 * its own id needs no separate prune.
 */
export interface DeletedIdsCollection {
  controlLinks: string[];
  dataLinks: string[];
  spfModules: string[];
  subgraphs?: string[];
  subsystems?: string[];
}

export interface LinkEndpoints {
  destinationPortSystemId: string;
  destinationSystemId: string;
  sourcePortSystemId: string;
  sourceSystemId: string;
}

export interface PortRefreshEndpoint {
  moduleSystemId: string;
  portSystemId: string;
}

export interface SubsystemPort {
  direction: 'input' | 'output';
  portId: string;
  portName: string;
  portType: 'control' | 'data';
}

export interface Subsystem {
  childSubsystemIds: string[];
  controlPorts: SubsystemPort[];
  dataPorts: SubsystemPort[];
  filteredKeys?: KeyInfoDto[];
  naturalId?: number;
  parentSubsystemId?: string;
  subgraphs: string[];
  /** Always a stringified integer from the backend (e.g. `'42'`). */
  subsystemId: string;
  subsystemName: string;
}

export interface UsecaseGraphData {
  connections: Connection[];
  /** Keyed by the container's systemId (`ContainerDto.systemId`). */
  containers: Record<string, Container>;
  /** Keyed by the module's systemId (`SpfModuleDto.systemId`). */
  moduleInstances: Record<string, ModuleInstance>;
  selectedUsecases: string[];
  /**
   * Keyed by the subgraph's systemId, i.e. subgraphSystemId
   * (`SpfModuleDto.subgraphId`).
   */
  subgraphs: Record<string, Subgraph>;
  /** Keyed by the subsystem's systemId (`SubsystemDto.systemId`). */
  subsystems: Record<string, Subsystem>;
}

export interface GraphDataSlice {
  adjustSurvivingPortCounts: (
    addedLinks: Array<ControlLinkDto | DataLinkDto>,
    deletedLinkEndpoints: LinkEndpoints[],
  ) => void;
  applyAddedCollection: (collection: ComponentCollectionDto) => void;
  applyComponentCollection: (collections: {
    added: ComponentCollectionDto;
    deleted: DeletedIdsCollection;
    updated: ComponentCollectionDto;
  }) => Promise<void>;
  applyDeletedCollection: (collection: DeletedIdsCollection) => void;
  clearGraphData: () => void;
  graphData: UsecaseGraphData | null;
  graphDataError: string | null;
  graphDataStatus: SliceStatus;
  initializeEmptyGraphData: () => void;
  isDirty: boolean;
  isRoutingDirty: boolean;
  isSgKvMetadataRefreshing: boolean;
  /** Loads the graph snapshot and its subgraph-detail SGKV enrichment. */
  loadGraphData: (
    usecases: string[],
    options?: {filterBySubsystem?: boolean; stagingSessionId?: string},
  ) => Promise<void>;
  markClean: () => void;
  /** Pass `{routing: false}` for edits that cannot affect use cases. */
  markDirty: (options?: {routing?: boolean}) => void;
  markManualDirty: () => void;
  pruneDeletedLinkBookkeeping: (deletedLinkIds: string[]) => void;
  recomputeContainersAndSubgraphs: () => Promise<void>;
  /** Controls the neutral UI while selected-subgraph metadata is refreshed. */
  setSgKvMetadataRefreshing: (isRefreshing: boolean) => void;
  updateContainerIdLocal: (
    subgraphSystemId: string,
    containerSystemId: string,
    newContainerSystemId: string,
    newContainerNaturalId: number,
  ) => void;
  updateControlLinkAllocatedIntents: (
    linkId: string,
    intents: PortIntent[],
    supportedIntents?: PortIntent[],
    scope?: 'link' | 'route',
  ) => void;
  updateModuleAliasLocal: (moduleSystemId: string, alias: string) => void;
  updateModuleCkvsLocal: (moduleSystemId: string, ckvs: CkvDto[]) => void;
  updateModuleContainerLocal: (
    moduleSystemId: string,
    newContainerSystemId: string,
  ) => void;
  updateModulePortCountLocal: (
    moduleSystemId: string,
    field: 'maxControlPorts' | 'maxInputPorts' | 'maxOutputPorts',
    value: number,
    module?: SpfModuleDto,
  ) => void;
  updateModuleTagsLocal: (moduleSystemId: string, tags: TagInfoDto[]) => void;
  /** Replaces derived View-mode selected/EC flags without changing vectors. */
  updateSgKvMetadata: (
    metadataBySubgraphId: Record<string, Record<string, KvSelectionMetadata>>,
  ) => void;
  updateSubgraphNameLocal: (subgraphSystemId: string, name: string) => void;
  updateSubsystemNameLocal: (subsystemId: string, name: string) => void;
}

/**
 * Groups surviving modules into their containers/subgraphs. Shared by
 * `loadGraphData` (full snapshot) and `recomputeContainersAndSubgraphs`
 * (incremental reconciliation, design.md §6.3) — both
 * drive it from the same already-mapped `ModuleInstance` records rather
 * than each keeping its own copy of the grouping loop.
 *
 * `existingSubgraphs`, when passed, carries forward `subgraphName`/
 * `subgraphType` for a subgraph that already existed — real names fetched
 * via `getSubgraphsByIds` must survive a later incremental recompute rather
 * than resetting to the `Subgraph ${id}` placeholder.
 */
function deriveContainersAndSubgraphs(
  moduleInstances: Record<string, ModuleInstance>,
  existingSubgraphs?: Record<string, Subgraph>,
  existingContainers?: Record<string, Container>,
): {
  containers: Record<string, Container>;
  newSubgraphs: Record<string, Subgraph>;
  subgraphs: Record<string, Subgraph>;
} {
  const containers: Record<string, Container> = {};
  const subgraphs: Record<string, Subgraph> = {};
  const newSubgraphs: Record<string, Subgraph> = {};

  for (const [moduleSystemId, m] of Object.entries(moduleInstances)) {
    if (!(m.containerSystemId in containers)) {
      const naturalId = existingContainers?.[m.containerSystemId]?.naturalId;
      containers[m.containerSystemId] = {
        moduleInstances: [],
        subgraphSystemId: m.subgraphSystemId,
        systemId: m.containerSystemId,
        ...(naturalId === undefined ? {} : {naturalId}),
      };
    }
    containers[m.containerSystemId].moduleInstances.push(moduleSystemId);

    if (!(m.subgraphSystemId in subgraphs)) {
      const existing = existingSubgraphs?.[m.subgraphSystemId];
      const sg = {
        containers: [],
        kvVectors: existing?.kvVectors ?? [],
        naturalId: existing?.naturalId,
        subgraphName:
          existing?.subgraphName ?? `Subgraph ${m.subgraphSystemId}`,
        subgraphType: existing?.subgraphType ?? '',
        systemId: m.subgraphSystemId,
      } as Subgraph;
      subgraphs[m.subgraphSystemId] = sg;
      if (!existing) {
        newSubgraphs[m.subgraphSystemId] = sg;
      }
    }
    const sg = subgraphs[m.subgraphSystemId];
    if (!sg.containers.includes(m.containerSystemId)) {
      sg.containers.push(m.containerSystemId);
    }
    if (m.diffState && !sg.diffState) {
      sg.diffState = m.diffState;
    }
  }

  return {containers, newSubgraphs, subgraphs};
}

async function hydrateContainerNaturalIds(
  projectId: string,
  containers: Record<string, Container>,
): Promise<void> {
  const missingSystemIds = Object.values(containers)
    .filter((container) => container.naturalId === undefined)
    .map((container) => container.systemId);

  if (!missingSystemIds.length) {
    return;
  }

  const result = await getContainersBySystemIds(projectId, missingSystemIds);
  if (hasBlockingIssues(result) || !result.data) {
    logger.error('graphDataSlice: hydrateContainerNaturalIds — API error', {
      action: 'hydrate_container_natural_ids',
      component: 'graphDataSlice',
      error: getIssueMessage(result, 'Failed to load container IDs'),
    });
    return;
  }

  for (const containerDto of result.data) {
    const container = containers[containerDto.systemId];
    if (container) {
      container.naturalId = containerDto.naturalId;
    }
  }
}

/**
 * `usecases/components/query*` return the trimmed `SpfModuleSummaryDto`
 * shape (no ckvs/tags) — backfill those fields with a follow-up batched
 * lookup against the full module DTO.
 */
async function hydrateModuleCkvsAndTags(
  projectId: string,
  moduleInstances: Record<string, ModuleInstance>,
): Promise<void> {
  const systemIds = Object.keys(moduleInstances);
  if (systemIds.length === 0) {
    return;
  }

  const result = await getModulesBySystemIds(projectId, systemIds, {
    include: ['ckvs', 'tags'],
  });
  if (hasBlockingIssues(result) || !result.data) {
    logger.error('graphDataSlice: hydrateModuleCkvsAndTags — API error', {
      action: 'hydrate_module_ckvs_and_tags',
      component: 'graphDataSlice',
      error: getIssueMessage(result, 'Failed to load module ckvs/tags'),
    });
    return;
  }

  for (const moduleDto of result.data) {
    const instance = moduleInstances[moduleDto.systemId];
    if (!instance) {
      continue;
    }
    if (moduleDto.ckvs) {
      instance.ckvs = moduleDto.ckvs;
    }
    if (moduleDto.tags) {
      instance.tags = moduleDto.tags;
    }
  }
}

function applySubgraphDetailDto(
  subgraph: Subgraph,
  dto: SubgraphResponseDto,
): void {
  subgraph.naturalId = dto.naturalId;
  subgraph.kvVectors = mapSubgraphKvVectors(dto.SGKV);
  subgraph.subgraphName = dto.name ?? '';
  subgraph.subgraphType = dto.subGraphSharedType;
}

/** Hydrates from the cache and fetches only subgraph details not yet cached. */
async function applySubgraphDetails(
  projectId: string,
  subgraphs: Record<string, Subgraph>,
  metadataSource?: SubgraphMetadataSource,
): Promise<void> {
  const missingSubgraphIds: string[] = [];
  for (const [subgraphId, subgraph] of Object.entries(subgraphs)) {
    const detail = metadataSource?.subgraphDetailsById?.[subgraphId];
    if (detail) {
      applySubgraphDetailDto(subgraph, detail);
    } else {
      missingSubgraphIds.push(subgraphId);
    }
  }

  if (missingSubgraphIds.length === 0) {
    return;
  }

  const result = await getSubgraphsByIds(projectId, missingSubgraphIds);
  if (hasBlockingIssues(result) || !result.data) {
    logger.error('graphDataSlice: applySubgraphDetails — API error', {
      action: 'loadGraphData',
      component: 'graphDataSlice',
      error: getIssueMessage(result, 'Failed to load subgraph names'),
    });
    return;
  }

  metadataSource?.mergeSubgraphDetails?.(result.data);

  for (const dto of result.data) {
    const sg = subgraphs[dto.systemId];
    if (sg) {
      applySubgraphDetailDto(sg, dto);
    }
  }
}

function requireSubgraphNaturalIds(
  subgraphs: Record<string, Subgraph>,
): Record<string, Subgraph> {
  for (const [systemId, subgraph] of Object.entries(subgraphs)) {
    if (subgraph.naturalId === undefined) {
      throw new Error(`Subgraph ${systemId} is missing its natural ID`);
    }
  }

  return subgraphs;
}

/** Projects the Graph Data snapshot into the Edit Session reconciliation input. */
function getSgKvVectorsBySubgraphId(
  subgraphs: Record<string, Subgraph>,
): Record<string, KvSelection[]> {
  return Object.fromEntries(
    Object.entries(subgraphs).map(([subgraphId, subgraph]) => [
      subgraphId,
      subgraph.kvVectors,
    ]),
  );
}

function flattenComponentCollection(
  collection: ComponentCollectionDto,
): ComponentCollectionDto {
  const controlLinks: ControlLinkDto[] = [...collection.controlLinks];
  const dataLinks: DataLinkDto[] = [...collection.dataLinks];
  const spfModules: SpfModuleDto[] = [...collection.spfModules];
  const subsystems: SubsystemDto[] = [...(collection.subsystems ?? [])];
  const pendingSubsystems = [...subsystems];

  while (pendingSubsystems.length > 0) {
    const subsystem = pendingSubsystems.pop();
    if (!subsystem?.children) {
      continue;
    }

    controlLinks.push(...subsystem.children.controlLinks);
    dataLinks.push(...subsystem.children.dataLinks);
    spfModules.push(
      ...subsystem.children.spfModules.map((module) => ({
        ...module,
        parentSystemId: module.parentSystemId ?? subsystem.systemId,
      })),
    );

    const childSubsystems = (subsystem.children.subsystems ?? []).map(
      (childSubsystem) => ({
        ...childSubsystem,
        parentSystemId: childSubsystem.parentSystemId ?? subsystem.systemId,
      }),
    );
    subsystems.push(...childSubsystems);
    pendingSubsystems.push(...childSubsystems);
  }

  return {
    controlLinks,
    dataLinks,
    spfModules,
    subsystems,
  };
}

/**
 * Maps one `SpfModuleDto` to a `ModuleInstance`, reused for incremental
 * reconciliation (design.md §6.3). Deliberately does not set
 * `diffState`/`diffChangedFields` from `m.changeInfo?.changeType` —
 * bucket membership (added/updated/deleted), not an entity's own
 * `changeInfo.changeType`, is the sole reconciliation signal for a
 * mutation response; `diffState` is a Diff/Merge snapshot-rendering
 * concept that does not apply here.
 *
 * `existing` (the module's own prior `ModuleInstance`, if any) is
 * consulted as a fallback for three fields: `position`, since
 * `SpfModuleDto` carries no position field and an update must carry the
 * canvas position forward rather than resetting it to `{x: 0, y: 0}`; and
 * `ckvs`/`tags`, since `getUsecaseComponents` does not yet populate those
 * on `SpfModuleDto` (backend read-path gap, not an edit-only limitation).
 */
function toModuleInstance(
  m: SpfModuleDto,
  moduleType: string,
  existing: ModuleInstance | undefined,
  activeLinksByPortId: Map<string, number>,
): ModuleInstance {
  const inputPorts: Port[] = (m.dataPorts ?? [])
    .filter((p) => p.portIoType === 'Input')
    .map((p) => ({
      activeLinks: activeLinksByPortId.get(p.systemId) ?? 0,
      direction: 'input' as const,
      isStatic: p.portType === 'Static',
      portId: String(p.naturalId),
      portName: p.name,
      portSystemId: p.systemId,
      portType: 'data' as const,
      totalLinksAtPort: p.totalLinksAtPort,
    }));
  const controlPorts: Port[] = (m.controlPorts ?? []).map((p) => ({
    activeLinks: activeLinksByPortId.get(p.systemId) ?? 0,
    direction: 'input' as const,
    intents: p.intents.map((intent) => ({
      name: intent.name,
      naturalId: intent.naturalId,
    })),
    isStatic: p.portType === 'Static',
    portId: String(p.naturalId),
    portName: p.controlPortName,
    portSystemId: p.systemId,
    portType: 'control' as const,
    totalLinksAtPort: p.totalLinksAtPort ?? 0,
  }));
  const outputPorts: Port[] = (m.dataPorts ?? [])
    .filter((p) => p.portIoType === 'Output')
    .map((p) => ({
      activeLinks: activeLinksByPortId.get(p.systemId) ?? 0,
      direction: 'output' as const,
      isStatic: p.portType === 'Static',
      portId: String(p.naturalId),
      portName: p.name,
      portSystemId: p.systemId,
      portType: 'data' as const,
      totalLinksAtPort: p.totalLinksAtPort,
    }));
  return {
    alias: m.alias,
    ckvs: m.ckvs ?? existing?.ckvs,
    containerSystemId: m.containerSystemId,
    displayName: m.alias || m.name,
    inputPorts: [...inputPorts, ...controlPorts],
    maxControlPorts: normalizePortCount(m.maxControlPortsSupported),
    maxInputPorts: normalizePortCount(m.maxInputPortsSupported),
    maxOutputPorts: normalizePortCount(m.maxOutputPortsSupported),
    moduleDefinitionSystemId: m.moduleDefinitionSystemId,
    moduleName: m.name,
    moduleType,
    naturalId: m.naturalId,
    outputPorts,
    position: existing?.position ?? {x: 0, y: 0},
    subgraphSystemId: m.subgraphSystemId,
    systemId: m.systemId,
    tags: m.tags ?? existing?.tags,
  };
}

function normalizePortCount(value: number | undefined): number | undefined {
  return value === UNSPECIFIED_PORT_COUNT ? undefined : value;
}

/**
 * `connections` must be the module's up-to-date connection list
 */
export function upsertModule(
  moduleInstances: Record<string, ModuleInstance>,
  m: SpfModuleDto,
  moduleType: string,
  connections: Connection[],
): Record<string, ModuleInstance> {
  return {
    ...moduleInstances,
    [m.systemId]: toModuleInstance(
      m,
      moduleType,
      moduleInstances[m.systemId],
      buildActiveLinksByPortId(connections),
    ),
  };
}

function removeById<T>(
  record: Record<string, T>,
  systemId: string,
): Record<string, T> {
  const next = {...record};
  delete next[systemId];
  return next;
}

export function toConnection(
  link: ControlLinkDto | DataLinkDto,
  linkKind: 'control' | 'data',
): Connection {
  const isEcLink =
    linkKind === 'data' && link.linkType === 'EC' ? true : undefined;

  return {
    destinationPortSystemId: link.destinationPortSystemId,
    destinationSystemId: link.destinationSystemId,
    ...(isEcLink === undefined ? {} : {isEcLink}),
    linkKind,
    linkType: link.linkType,
    sourcePortSystemId: link.sourcePortSystemId,
    sourceSystemId: link.sourceSystemId,
    systemId: link.systemId,
  };
}

export function upsertLink(
  connections: Connection[],
  link: ControlLinkDto | DataLinkDto,
  linkKind: 'control' | 'data',
): Connection[] {
  const conn = toConnection(link, linkKind);
  return [...connections.filter((c) => c.systemId !== conn.systemId), conn];
}

function removeLink(connections: Connection[], linkId: string): Connection[] {
  return connections.filter((c) => c.systemId !== linkId);
}

/**
 * Maps one `SubsystemDto` to a `Subsystem`. Membership lists this
 * incremental path has no equivalent input for are carried forward from
 * `existing` rather than recomputed, defaulting to `[]` only for a
 * subsystem that didn't previously exist.
 */
function toSubsystemDataPort(
  port: SubsystemDto['dataPorts'][number],
): SubsystemPort {
  return {
    direction: port.portIoType === 'InputOutput' ? 'input' : 'output',
    portId: port.systemId,
    portName: port.name,
    portType: 'data',
  };
}

function toSubsystem(
  ss: SubsystemDto,
  existing: Subsystem | undefined,
): Subsystem {
  return {
    childSubsystemIds: existing?.childSubsystemIds ?? [],
    controlPorts: (ss.controlPorts ?? []).map((p) => ({
      direction: 'input' as const,
      portId: p.systemId,
      portName: p.controlPortName,
      portType: 'control' as const,
    })),
    dataPorts: (ss.dataPorts ?? []).map(toSubsystemDataPort),
    filteredKeys: ss.filteredKeys ?? [],
    naturalId: ss.naturalId,
    parentSubsystemId: ss.parentSystemId,
    subgraphs: existing?.subgraphs ?? [],
    subsystemId: ss.systemId,
    subsystemName: ss.name ?? '',
  };
}

function upsertSubsystem(
  subsystems: Record<string, Subsystem>,
  ss: SubsystemDto,
): Record<string, Subsystem> {
  return {
    ...subsystems,
    [ss.systemId]: toSubsystem(ss, subsystems[ss.systemId]),
  };
}

/**
 * Returns `module` unchanged if it has no port matching `portSystemId`;
 * otherwise returns a new `ModuleInstance` with that one port's
 * `totalLinksAtPort` adjusted by `delta`. Never mutates in place — this
 * store has no Immer middleware.
 */
function withAdjustedPort(
  module: ModuleInstance,
  portSystemId: string,
  delta: number,
): ModuleInstance {
  const adjust = (p: Port): Port =>
    p.portSystemId === portSystemId
      ? {...p, totalLinksAtPort: p.totalLinksAtPort + delta}
      : p;
  return {
    ...module,
    inputPorts: module.inputPorts.map(adjust),
    outputPorts: module.outputPorts.map(adjust),
  };
}

/**
 * Adjusts port counts for one link's endpoints.
 * `sourceSystemId`/`destinationSystemId` on the link are already the endpoint's
 * `moduleInstanceId` (systemId), so
 * each endpoint is looked up directly in `next` by that key. Takes the
 * narrower `LinkEndpoints` shape rather than a full link DTO — the deleted
 * side only has endpoint fields resolved from `graphData.connections`
 * before removal (the backend's deleted bucket is id-only, see
 * `DeletedIdsCollection`), not a full DTO.
 */
function adjustModuleInstancesForLink(
  moduleInstances: Record<string, ModuleInstance>,
  link: LinkEndpoints,
  delta: number,
): Record<string, ModuleInstance> {
  let next = moduleInstances;
  for (const [instanceId, portSystemId] of [
    [link.sourceSystemId, link.sourcePortSystemId],
    [link.destinationSystemId, link.destinationPortSystemId],
  ] as const) {
    // undefined here means either this endpoint was itself deleted in the
    // same response's module bucket, or it's a subsystem rather than a
    // module — port coloring is a module-port concept only, so there is
    // nothing to adjust for either case; skip, don't throw.
    const module = next[instanceId];
    if (!module) {
      continue;
    }
    next = {
      ...next,
      [instanceId]: withAdjustedPort(module, portSystemId, delta),
    };
  }
  return next;
}

/**
 * Resolves a deleted link's endpoints (`sourceSystemId`/
 * `sourcePortSystemId`/`destinationSystemId`/`destinationPortSystemId`) by
 * looking it up in
 * `graphData.connections` — the backend's deleted bucket only carries the
 * link's id, not its endpoints, so this must run before the link's
 * `Connection` entry is removed.
 */
function resolveLinkEndpoints(
  connections: Connection[],
  linkIds: string[],
): LinkEndpoints[] {
  if (linkIds.length === 0) {
    return [];
  }
  const linkIdSet = new Set(linkIds);
  return connections
    .filter((c) => linkIdSet.has(c.systemId))
    .map((c) => ({
      destinationPortSystemId: c.destinationPortSystemId,
      destinationSystemId: c.destinationSystemId,
      sourcePortSystemId: c.sourcePortSystemId,
      sourceSystemId: c.sourceSystemId,
    }));
}

/**
 * Counts live connections touching `portSystemId`, in either direction.
 * Always a full rescan of `connections` — `activeLinks` is session-derived,
 * not delta-adjusted like `totalLinksAtPort` (see `withAdjustedPort`).
 */
function countActiveLinks(
  connections: Connection[],
  portSystemId: string,
): number {
  return connections.filter(
    (c) =>
      c.sourcePortSystemId === portSystemId ||
      c.destinationPortSystemId === portSystemId,
  ).length;
}

/**
 * Counts live connections per port across `connections`,
 * keyed by `portSystemId`
 */
function buildActiveLinksByPortId(
  connections: Connection[],
): Map<string, number> {
  const activeLinksByPortId = new Map<string, number>();
  for (const c of connections) {
    activeLinksByPortId.set(
      c.sourcePortSystemId,
      (activeLinksByPortId.get(c.sourcePortSystemId) ?? 0) + 1,
    );
    activeLinksByPortId.set(
      c.destinationPortSystemId,
      (activeLinksByPortId.get(c.destinationPortSystemId) ?? 0) + 1,
    );
  }
  return activeLinksByPortId;
}

/**
 * Returns `module` unchanged if it has no port matching `portSystemId`,
 * otherwise returns a new `ModuleInstance` with that port's `activeLinks`
 * set. Never mutates in place — this store has no Immer middleware.
 */
function withRefreshedPort(
  module: ModuleInstance,
  portSystemId: string,
  activeLinks: number,
): ModuleInstance {
  const updatePort = (p: Port): Port =>
    p.portSystemId === portSystemId ? {...p, activeLinks} : p;
  return {
    ...module,
    inputPorts: module.inputPorts.map(updatePort),
    outputPorts: module.outputPorts.map(updatePort),
  };
}

/**
 * Pure `totalLinksAtPort` adjustment for `adjustSurvivingPortCounts` —
 * factored out so `applyComponentCollection` can chain it with
 * {@link computeRefreshedModuleInstances} against the same
 * `moduleInstances` snapshot and commit both via a single `set()`.
 */
function computeAdjustedModuleInstances(
  moduleInstances: Record<string, ModuleInstance>,
  addedLinks: Array<ControlLinkDto | DataLinkDto>,
  deletedLinkEndpoints: LinkEndpoints[],
): Record<string, ModuleInstance> {
  let next = moduleInstances;
  for (const link of addedLinks) {
    next = adjustModuleInstancesForLink(next, link, +1);
  }
  for (const link of deletedLinkEndpoints) {
    next = adjustModuleInstancesForLink(next, link, -1);
  }
  return next;
}

/**
 * Pure `activeLinks` recompute for `applyComponentCollection` — factored
 * out so it can be chained with {@link computeAdjustedModuleInstances}
 * against the same `moduleInstances` snapshot and committed via a single
 * `set()`.
 */
function computeRefreshedModuleInstances(
  moduleInstances: Record<string, ModuleInstance>,
  connections: Connection[],
  endpoints: PortRefreshEndpoint[],
): Record<string, ModuleInstance> {
  const uniqueEndpoints = new Map(
    endpoints.map((e) => [`${e.moduleSystemId}:${e.portSystemId}`, e]),
  );
  let next = moduleInstances;
  for (const {moduleSystemId, portSystemId} of uniqueEndpoints.values()) {
    const module = next[moduleSystemId];
    if (!module) {
      continue;
    }
    next = {
      ...next,
      [moduleSystemId]: withRefreshedPort(
        module,
        portSystemId,
        countActiveLinks(connections, portSystemId),
      ),
    };
  }
  return next;
}

/** Reconciles total and active port-link counts against the final connections. */
export function reconcileModulePortCounts(
  moduleInstances: Record<string, ModuleInstance>,
  connections: Connection[],
  addedLinks: Array<ControlLinkDto | DataLinkDto>,
  deletedLinkEndpoints: LinkEndpoints[],
): Record<string, ModuleInstance> {
  const endpoints = [...addedLinks, ...deletedLinkEndpoints].flatMap((link) => [
    {
      moduleSystemId: link.sourceSystemId,
      portSystemId: link.sourcePortSystemId,
    },
    {
      moduleSystemId: link.destinationSystemId,
      portSystemId: link.destinationPortSystemId,
    },
  ]);
  return computeRefreshedModuleInstances(
    computeAdjustedModuleInstances(
      moduleInstances,
      addedLinks,
      deletedLinkEndpoints,
    ),
    connections,
    endpoints,
  );
}

/**
 * Creates the graph-data slice for composing into a tab store.
 *
 * @remarks The store type `S` must also compose `ModuleListSlice` — `loadGraphData`
 * reads `get().moduleList` to resolve module types from loaded definitions —
 * and `EditSessionSlice` — `pruneDeletedLinkBookkeeping` reads/writes
 * `get().pairLinksById`/`get().excludedLinks`.
 * @param set - Zustand set function bound to the parent store state.
 * @param get - Zustand get function used to read moduleList for type resolution.
 * @param projectId - Project identifier passed to the API.
 */
export function createGraphDataSlice<
  S extends GraphDataSlice &
    ModuleListSlice &
    EditSessionSlice &
    SubsystemSlice &
    SubgraphMetadataSource & {reconcileManualUsecase?: () => void},
>(
  set: StoreApi<S>['setState'],
  get: StoreApi<S>['getState'],
  projectId: string,
): GraphDataSlice {
  return {
    adjustSurvivingPortCounts: (
      addedLinks: Array<ControlLinkDto | DataLinkDto>,
      deletedLinkEndpoints: LinkEndpoints[],
    ): void => {
      const {graphData} = get();
      if (!graphData) {
        return;
      }
      const moduleInstances = computeAdjustedModuleInstances(
        graphData.moduleInstances,
        addedLinks,
        deletedLinkEndpoints,
      );
      logger.debug(
        `graphDataSlice: adjustSurvivingPortCounts — added=${addedLinks.length}, deleted=${deletedLinkEndpoints.length}`,
        {
          action: 'adjustSurvivingPortCounts',
          component: 'graphDataSlice',
        },
      );
      set({
        graphData: {...graphData, moduleInstances},
      } as unknown as Partial<S>);
    },

    applyAddedCollection: (collection: ComponentCollectionDto): void => {
      const {graphData, moduleList} = get();
      if (!graphData) {
        return;
      }
      const defModuleTypeById = new Map(
        moduleList.map((d) => [d.moduleDefinitionSystemId, d.moduleType]),
      );
      // Connections must be merged before modules are upserted below —
      // upsertModule recomputes activeLinks from this same list
      let connections = graphData.connections;
      for (const l of collection.dataLinks) {
        connections = upsertLink(connections, l, 'data');
      }
      for (const l of collection.controlLinks) {
        connections = upsertLink(connections, l, 'control');
      }
      let moduleInstances = graphData.moduleInstances;
      for (const m of collection.spfModules) {
        moduleInstances = upsertModule(
          moduleInstances,
          m,
          defModuleTypeById.get(m.moduleDefinitionSystemId) ?? '',
          connections,
        );
      }
      let subsystems = graphData.subsystems;
      for (const ss of collection.subsystems ?? []) {
        subsystems = upsertSubsystem(subsystems, ss);
      }
      logger.debug('graphDataSlice: applyAddedCollection', {
        action: 'applyAddedCollection',
        component: 'graphDataSlice',
      });
      set({
        graphData: {...graphData, connections, moduleInstances, subsystems},
      } as unknown as Partial<S>);
    },

    applyComponentCollection: async (collections: {
      added: ComponentCollectionDto;
      deleted: DeletedIdsCollection;
      updated: ComponentCollectionDto;
    }): Promise<void> => {
      logger.debug('graphDataSlice: applyComponentCollection', {
        action: 'applyComponentCollection',
        component: 'graphDataSlice',
      });

      const deletedLinkIds = [
        ...collections.deleted.dataLinks,
        ...collections.deleted.controlLinks,
      ];
      // The deleted bucket carries link ids only (design.md §6.3) — their
      // endpoints must be resolved from the still-intact `graphData.connections`
      // before applyDeletedCollection removes them below, since
      // adjustSurvivingPortCounts needs each endpoint's moduleId/portSystemId.
      const deletedLinkEndpoints = resolveLinkEndpoints(
        get().graphData?.connections ?? [],
        deletedLinkIds,
      );

      // 1. Merge every bucket into moduleInstances/subsystems/connections.
      //    "added" and "updated" are both pure upserts — only "deleted"
      //    differs (removal, not upsert).
      get().applyAddedCollection(collections.added);
      get().applyAddedCollection(collections.updated);
      get().applyDeletedCollection(collections.deleted);

      // 2. Containers/subgraphs are never first-class response entities —
      //    re-derive them from whichever modules survived step 1, fetching
      //    real names for any subgraph newly created by this mutation.
      await get().recomputeContainersAndSubgraphs();

      // 3. Prune session-local maps for every subgraph the backend reports
      //    as deleted (its last module was removed) — subgraphProvenanceById/
      //    kvSelectionsById/pairLinksById must not keep a stale entry for a
      //    subgraph that no longer derives from any surviving module.
      for (const subgraphId of collections.deleted.subgraphs ?? []) {
        get().pruneSessionLocalMapsForSubgraph(subgraphId);
      }

      // 4. pairLinksById/excludedLinks — direct lookup against the
      //    deleted bucket's own link ids, no diffing needed.
      get().pruneDeletedLinkBookkeeping(deletedLinkIds);

      // 5. totalLinksAtPort and activeLinks both derive from this same
      //    added/deleted link diff — computed and committed together via a
      //    single set() so this mutation causes exactly one graphData
      //    reference change (and one downstream layout/render pass), not
      //    two.
      const addedLinks = [
        ...collections.added.dataLinks,
        ...collections.added.controlLinks,
      ];
      const {graphData} = get();
      if (graphData) {
        const moduleInstances = reconcileModulePortCounts(
          graphData.moduleInstances,
          graphData.connections,
          addedLinks,
          deletedLinkEndpoints,
        );
        logger.debug(
          `graphDataSlice: applyComponentCollection — adjusting port counts (added=${addedLinks.length}, deleted=${deletedLinkEndpoints.length})`,
          {action: 'applyComponentCollection', component: 'graphDataSlice'},
        );
        set({
          graphData: {...graphData, moduleInstances},
        } as unknown as Partial<S>);
      }

      // 6. Any successful add/delete reconciled through here leaves the
      //    session dirty — gates the Apply button (apply-discard-changes
      //    design.md §7.1).
      get().reconcileManualUsecase?.();
      get().markDirty();
    },

    applyDeletedCollection: (collection: DeletedIdsCollection): void => {
      const {graphData} = get();
      if (!graphData) {
        return;
      }
      let moduleInstances = graphData.moduleInstances;
      for (const systemId of collection.spfModules) {
        moduleInstances = removeById(moduleInstances, systemId);
      }
      let subsystems = graphData.subsystems;
      for (const systemId of collection.subsystems ?? []) {
        subsystems = removeById(subsystems, systemId);
      }
      let connections = graphData.connections;
      for (const linkId of collection.dataLinks) {
        connections = removeLink(connections, linkId);
      }
      for (const linkId of collection.controlLinks) {
        connections = removeLink(connections, linkId);
      }
      logger.debug('graphDataSlice: applyDeletedCollection', {
        action: 'applyDeletedCollection',
        component: 'graphDataSlice',
      });
      set({
        graphData: {...graphData, connections, moduleInstances, subsystems},
      } as unknown as Partial<S>);
    },

    clearGraphData: () => {
      logger.debug('graphDataSlice: clearGraphData', {
        action: 'clearGraphData',
        component: 'graphDataSlice',
      });
      set({
        graphData: null,
        graphDataError: null,
        graphDataStatus: 'uninitialized',
        isDirty: false,
        isRoutingDirty: false,
        isSgKvMetadataRefreshing: false,
      } as Partial<S>);
    },

    graphData: null,

    graphDataError: null,

    graphDataStatus: 'uninitialized',

    initializeEmptyGraphData: () => {
      logger.debug('graphDataSlice: initializeEmptyGraphData', {
        action: 'initializeEmptyGraphData',
        component: 'graphDataSlice',
      });
      const graphData: UsecaseGraphData = {
        connections: [],
        containers: {},
        moduleInstances: {},
        selectedUsecases: [],
        subgraphs: {},
        subsystems: {},
      };
      set({
        graphData,
        graphDataError: null,
        graphDataStatus: 'ready',
        isDirty: false,
        isRoutingDirty: false,
      } as unknown as Partial<S>);
      if (get().mode === 'edit') {
        get().updateSgKvConfigInfo(
          getSgKvVectorsBySubgraphId(graphData.subgraphs),
        );
      }
      get().reconcileManualUsecase?.();
    },

    isDirty: false,

    isRoutingDirty: false,

    isSgKvMetadataRefreshing: false,

    loadGraphData: async (
      usecases: string[],
      options?: {filterBySubsystem?: boolean; stagingSessionId?: string},
    ) => {
      if (usecases.length === 0) {
        get().initializeEmptyGraphData();
        return;
      }
      logger.debug('graphDataSlice: loadGraphData — loading', {
        action: 'loadGraphData',
        component: 'graphDataSlice',
      });

      set({
        graphDataError: null,
        graphDataStatus: 'loading',
        isSgKvMetadataRefreshing: false,
      } as unknown as Partial<S>);

      try {
        const result = options?.filterBySubsystem
          ? await getUsecaseComponentsFilteredBySubsystem(projectId, usecases)
          : await getUsecaseComponents(projectId, usecases);

        if (hasBlockingIssues(result) || !result.data) {
          logger.error('graphDataSlice: loadGraphData — API error', {
            action: 'loadGraphData',
            component: 'graphDataSlice',
            error: getIssueMessage(result, 'API error'),
          });
          set({
            graphDataError: getIssueMessage(result, 'API error'),
            graphDataStatus: 'error',
          } as unknown as Partial<S>);
          return;
        }

        const dto = flattenComponentCollection(result.data);
        const spfModules = dto.spfModules ?? [];
        const subsystemDtos = dto.subsystems ?? [];

        // Build moduleId → moduleType lookup from already-loaded module definitions.
        const defModuleTypeById = new Map(
          get().moduleList.map((d) => [
            d.moduleDefinitionSystemId,
            d.moduleType,
          ]),
        );

        const subsystemIdToSubgraphs = new Map<string, string[]>();
        for (const m of spfModules) {
          const ssId = m.parentSystemId;
          if (ssId) {
            const sgId = m.subgraphSystemId;
            const list = subsystemIdToSubgraphs.get(ssId);
            if (list) {
              list.push(sgId);
            } else {
              subsystemIdToSubgraphs.set(ssId, [sgId]);
            }
          }
        }

        const connections: Connection[] = [];
        for (const link of dto.dataLinks) {
          connections.push(toConnection(link, 'data'));
        }
        for (const link of dto.controlLinks) {
          connections.push(toConnection(link, 'control'));
        }

        const hydratedConnections = await hydrateControlLinkAllocatedIntents(
          projectId,
          connections,
        );
        const activeLinksByPortId =
          buildActiveLinksByPortId(hydratedConnections);

        // getUsecaseComponents doesn't populate ckvs/tags on SpfModuleDto yet
        // (backend read-path gap), so without this carry-forward a reload
        // (e.g. remounting after a tab switch) would silently wipe saved
        // CKV/TKV data via toModuleInstance's ckvs/tags fallback.
        const existingModuleInstances = get().graphData?.moduleInstances;
        const moduleInstances: Record<string, ModuleInstance> = {};
        for (const m of spfModules) {
          const instance = toModuleInstance(
            m,
            defModuleTypeById.get(m.moduleDefinitionSystemId) ?? '',
            existingModuleInstances?.[m.systemId],
            activeLinksByPortId,
          );
          moduleInstances[m.systemId] = instance;
        }

        const {containers, newSubgraphs, subgraphs} =
          deriveContainersAndSubgraphs(moduleInstances);
        // The component response identifies subgraphs; detail data supplies SGKV.
        await applySubgraphDetails(projectId, newSubgraphs, get());
        await hydrateContainerNaturalIds(projectId, containers);
        await hydrateModuleCkvsAndTags(projectId, moduleInstances);
        const hydratedSubgraphs = requireSubgraphNaturalIds(subgraphs);

        const subsystemIdToChildSubsystemIds = new Map<string, string[]>();
        for (const ss of subsystemDtos) {
          if (ss.parentSystemId === undefined) {
            continue;
          }
          const list = subsystemIdToChildSubsystemIds.get(ss.parentSystemId);
          if (list) {
            list.push(ss.systemId);
          } else {
            subsystemIdToChildSubsystemIds.set(ss.parentSystemId, [
              ss.systemId,
            ]);
          }
        }

        const subsystems: Record<string, Subsystem> = {};
        for (const ss of subsystemDtos) {
          subsystems[ss.systemId] = {
            ...toSubsystem(ss, undefined),
            childSubsystemIds:
              subsystemIdToChildSubsystemIds.get(ss.systemId) ?? [],
            subgraphs: subsystemIdToSubgraphs.get(ss.systemId) ?? [],
          };
        }

        get().setSubsystemData(buildSubsystemTree(subsystemDtos, spfModules));

        const graphData: UsecaseGraphData = {
          connections: hydratedConnections,
          containers,
          moduleInstances,
          selectedUsecases: usecases,
          subgraphs: hydratedSubgraphs,
          subsystems,
        };

        set({
          graphData,
          graphDataError: null,
          graphDataStatus: 'ready',
        } as unknown as Partial<S>);
        if (get().mode === 'edit') {
          // Preserve local vectors while refreshing their derived metadata.
          get().updateSgKvConfigInfo(
            getSgKvVectorsBySubgraphId(graphData.subgraphs),
          );
        }
        get().reconcileManualUsecase?.();

        logger.debug('graphDataSlice: loadGraphData — ready', {
          action: 'loadGraphData',
          component: 'graphDataSlice',
        });
      } catch (error) {
        const errorMessage =
          error instanceof Error ? error.message : 'Unknown error';
        logger.error('graphDataSlice: loadGraphData — failed', {
          action: 'loadGraphData',
          component: 'graphDataSlice',
          error: errorMessage,
        });
        set({
          graphDataError: errorMessage,
          graphDataStatus: 'error',
        } as unknown as Partial<S>);
      }
    },

    markClean: () => {
      logger.debug('graphDataSlice: markClean', {
        action: 'markClean',
        component: 'graphDataSlice',
      });
      set({isDirty: false, isRoutingDirty: false} as Partial<S>);
    },

    markDirty: (options) => {
      const affectsRouting = options?.routing ?? true;
      logger.debug('graphDataSlice: markDirty', {
        action: 'markDirty',
        component: 'graphDataSlice',
      });
      set(
        (state) =>
          ({
            isDirty: true,
            isRoutingDirty: state.isRoutingDirty || affectsRouting,
          }) as Partial<S>,
      );
    },

    markManualDirty: () => {
      logger.debug('graphDataSlice: markManualDirty', {
        action: 'markManualDirty',
        component: 'graphDataSlice',
      });
      set({isDirty: true} as Partial<S>);
    },

    pruneDeletedLinkBookkeeping: (deletedLinkIds: string[]): void => {
      const idSet = new Set(deletedLinkIds);
      if (idSet.size === 0) {
        return;
      }
      logger.debug(
        `graphDataSlice: pruneDeletedLinkBookkeeping — count=${idSet.size}`,
        {
          action: 'pruneDeletedLinkBookkeeping',
          component: 'graphDataSlice',
        },
      );
      const {excludedLinks, pairLinksById} = get();
      const nextPairLinksById: Record<string, SubgraphPairResponseDto> = {};
      for (const [pairKey, pair] of Object.entries(pairLinksById)) {
        const dataLinks = pair.dataLinks.filter((l) => !idSet.has(l.systemId));
        const controlLinks = pair.controlLinks.filter(
          (l) => !idSet.has(l.systemId),
        );
        if (dataLinks.length === 0 && controlLinks.length === 0) {
          continue;
        }
        nextPairLinksById[pairKey] = {...pair, controlLinks, dataLinks};
      }
      set({
        excludedLinks: excludedLinks.filter((l) => !idSet.has(l.systemId)),
        pairLinksById: nextPairLinksById,
      } as unknown as Partial<S>);
    },

    recomputeContainersAndSubgraphs: async (): Promise<void> => {
      const {graphData} = get();
      if (!graphData) {
        return;
      }
      const {containers, newSubgraphs, subgraphs} =
        deriveContainersAndSubgraphs(
          graphData.moduleInstances,
          graphData.subgraphs,
          graphData.containers,
        );
      logger.debug('graphDataSlice: recomputeContainersAndSubgraphs', {
        action: 'recomputeContainersAndSubgraphs',
        component: 'graphDataSlice',
      });

      // A newly derived subgraph has only its placeholder fields and needs its
      // full details, the same way a full Graph Data load does.
      if (Object.keys(newSubgraphs).length > 0) {
        await applySubgraphDetails(projectId, newSubgraphs, get());
      }

      await hydrateContainerNaturalIds(projectId, containers);
      const hydratedSubgraphs = requireSubgraphNaturalIds(subgraphs);

      const nextGraphData = {
        ...graphData,
        containers,
        subgraphs: hydratedSubgraphs,
      };
      set({
        graphData: nextGraphData,
      } as unknown as Partial<S>);
      if (get().mode === 'edit') {
        get().updateSgKvConfigInfo(
          getSgKvVectorsBySubgraphId(nextGraphData.subgraphs),
        );
      }
      get().reconcileManualUsecase?.();
    },

    setSgKvMetadataRefreshing: (isRefreshing: boolean): void => {
      set((state) => {
        return state.isSgKvMetadataRefreshing === isRefreshing
          ? state
          : {...state, isSgKvMetadataRefreshing: isRefreshing};
      });
    },

    updateContainerIdLocal: (
      subgraphSystemId: string,
      containerSystemId: string,
      newContainerSystemId: string,
      newContainerNaturalId: number,
    ): void => {
      const {graphData} = get();
      const current = graphData?.containers[containerSystemId];
      if (!graphData || !current) {
        return;
      }

      const moduleInstances = Object.fromEntries(
        Object.entries(graphData.moduleInstances).map(([id, module]) => [
          id,
          module.containerSystemId === containerSystemId &&
          module.subgraphSystemId === subgraphSystemId
            ? {...module, containerSystemId: newContainerSystemId}
            : module,
        ]),
      );
      const oldContainerStillReferenced = Object.values(moduleInstances).some(
        (module) => module.containerSystemId === containerSystemId,
      );
      const existingContainers = {
        ...graphData.containers,
        [newContainerSystemId]: {
          ...current,
          naturalId: newContainerNaturalId,
          systemId: newContainerSystemId,
        },
      };
      if (!oldContainerStillReferenced) {
        delete existingContainers[containerSystemId];
      }
      const {containers, subgraphs} = deriveContainersAndSubgraphs(
        moduleInstances,
        graphData.subgraphs,
        existingContainers,
      );

      set({
        graphData: {...graphData, containers, moduleInstances, subgraphs},
      } as unknown as Partial<S>);
      get().markDirty({routing: false});
    },

    updateControlLinkAllocatedIntents: (
      linkId: string,
      intents: PortIntent[],
      supportedIntents?: PortIntent[],
      scope: 'link' | 'route' = 'link',
    ): void => {
      const {graphData} = get();
      if (!graphData) {
        return;
      }

      // PATCH writes the allocation to every port along the control route.
      const linkIds =
        scope === 'route'
          ? getControlLinkRouteIds(graphData.connections, linkId)
          : new Set([linkId]);
      let updated = false;
      const connections = graphData.connections.map((connection) => {
        if (
          connection.linkKind !== 'control' ||
          !linkIds.has(connection.systemId)
        ) {
          return connection;
        }
        updated = true;
        return {
          ...connection,
          allocatedIntents: intents,
          ...(connection.systemId === linkId && supportedIntents !== undefined
            ? {supportedIntents}
            : {}),
        };
      });
      if (!updated) {
        return;
      }
      logger.debug(
        `graphDataSlice: updateControlLinkAllocatedIntents — link=${linkId}, intents=${intents.length}`,
        {
          action: 'updateControlLinkAllocatedIntents',
          component: 'graphDataSlice',
        },
      );
      set({
        graphData: {...graphData, connections},
      } as unknown as Partial<S>);
    },

    updateModuleAliasLocal: (moduleSystemId: string, alias: string): void => {
      const {graphData} = get();
      const current = graphData?.moduleInstances[moduleSystemId];
      if (!graphData || !current) {
        return;
      }
      set({
        graphData: {
          ...graphData,
          moduleInstances: {
            ...graphData.moduleInstances,
            [moduleSystemId]: {
              ...current,
              alias,
              displayName: alias || current.moduleName,
            },
          },
        },
      } as unknown as Partial<S>);
      get().markDirty({routing: false});
    },

    updateModuleCkvsLocal: (moduleSystemId: string, ckvs: CkvDto[]): void => {
      const {graphData} = get();
      const current = graphData?.moduleInstances[moduleSystemId];
      if (!graphData || !current) {
        return;
      }
      set({
        graphData: {
          ...graphData,
          moduleInstances: {
            ...graphData.moduleInstances,
            [moduleSystemId]: {...current, ckvs},
          },
        },
      } as unknown as Partial<S>);
      get().markDirty({routing: false});
    },

    updateModuleContainerLocal: (
      moduleSystemId: string,
      newContainerSystemId: string,
    ): void => {
      const {graphData} = get();
      const current = graphData?.moduleInstances[moduleSystemId];
      if (!graphData || !current) {
        return;
      }
      const moduleInstances = {
        ...graphData.moduleInstances,
        [moduleSystemId]: {
          ...current,
          containerSystemId: newContainerSystemId,
        },
      };
      const {containers, subgraphs} = deriveContainersAndSubgraphs(
        moduleInstances,
        graphData.subgraphs,
        graphData.containers,
      );
      set({
        graphData: {
          ...graphData,
          containers,
          moduleInstances,
          subgraphs,
        },
      } as unknown as Partial<S>);
      get().markDirty();
    },

    updateModulePortCountLocal: (
      moduleSystemId: string,
      field: 'maxControlPorts' | 'maxInputPorts' | 'maxOutputPorts',
      value: number,
      module?: SpfModuleDto,
    ): void => {
      const {graphData} = get();
      const current = graphData?.moduleInstances[moduleSystemId];
      if (!graphData || !current) {
        return;
      }
      const moduleInstances = module
        ? upsertModule(
            graphData.moduleInstances,
            module,
            current.moduleType,
            graphData.connections,
          )
        : {
            ...graphData.moduleInstances,
            [moduleSystemId]: {...current, [field]: value},
          };
      set({
        graphData: {
          ...graphData,
          moduleInstances,
        },
      } as unknown as Partial<S>);
      get().markDirty();
    },

    updateModuleTagsLocal: (
      moduleSystemId: string,
      tags: TagInfoDto[],
    ): void => {
      const {graphData} = get();
      const current = graphData?.moduleInstances[moduleSystemId];
      if (!graphData || !current) {
        return;
      }
      set({
        graphData: {
          ...graphData,
          moduleInstances: {
            ...graphData.moduleInstances,
            [moduleSystemId]: {...current, tags},
          },
        },
      } as unknown as Partial<S>);
      get().markDirty({routing: false});
    },

    updateSgKvMetadata: (metadataBySubgraphId): void => {
      const {graphData} = get();
      if (!graphData) {
        return;
      }

      let changed = false;
      const subgraphs = Object.fromEntries(
        Object.entries(graphData.subgraphs).map(([subgraphId, subgraph]) => {
          const metadataByVectorId = metadataBySubgraphId[subgraphId];
          if (!metadataByVectorId) {
            return [subgraphId, subgraph];
          }

          let vectorsChanged = false;
          const kvVectors = subgraph.kvVectors.map((vector) => {
            const metadata = metadataByVectorId[vector.systemId];
            if (
              !metadata ||
              (metadata.isEc === vector.isEc &&
                metadata.selected === vector.selected)
            ) {
              return vector;
            }

            changed = true;
            vectorsChanged = true;
            return {...vector, ...metadata};
          });

          return [
            subgraphId,
            vectorsChanged ? {...subgraph, kvVectors} : subgraph,
          ];
        }),
      );

      if (!changed) {
        return;
      }

      set({
        graphData: {...graphData, subgraphs},
      } as unknown as Partial<S>);
    },

    updateSubgraphNameLocal: (subgraphSystemId: string, name: string): void => {
      const {graphData, updateCachedSubgraphName} = get();
      const current = graphData?.subgraphs[subgraphSystemId];
      updateCachedSubgraphName?.(subgraphSystemId, name);
      if (!graphData || !current) {
        return;
      }

      set({
        graphData: {
          ...graphData,
          subgraphs: {
            ...graphData.subgraphs,
            [subgraphSystemId]: {...current, subgraphName: name},
          },
        },
      } as unknown as Partial<S>);
      get().markDirty({routing: false});
    },

    updateSubsystemNameLocal: (subsystemId: string, name: string): void => {
      const {graphData} = get();
      const current = graphData?.subsystems[subsystemId];
      if (!graphData || !current) {
        return;
      }
      set({
        graphData: {
          ...graphData,
          subsystems: {
            ...graphData.subsystems,
            [subsystemId]: {...current, subsystemName: name},
          },
        },
      } as unknown as Partial<S>);
      get().markDirty({routing: false});
    },
  };
}
