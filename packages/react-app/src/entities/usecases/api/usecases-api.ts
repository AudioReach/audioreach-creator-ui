/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import type {
  SetSubgraphNameRequestDto,
  SubgraphResponseDto,
} from '~entities/subgraph-definitions/model/subgraph-response.dto';
import {
  type ApiResult,
  createCommaSeparatedQueryParam,
  httpClient,
} from '~shared/api';

import type {
  ComponentCollectionDto,
  ControlLinkDto,
  CreateControlLinkRequest,
  CreateControlLinkWithSubsystemsRequest,
  CreateDataLinkRequest,
  CreateDataLinkWithSubsystemsRequest,
  DataLinkDto,
  LinkOperationResult,
  ControlLinkWithUsecasesDto,
  DataLinkWithUsecasesDto,
  SpfModuleDto,
  SpfModuleSummaryDto,
} from '../model/usecase-component.dto';
import type {
  SubsystemFilteredUsecasesDto,
  UsecaseDto,
} from '../model/usecase.dto';

function appendFilterQuery(path: string, filter?: string): string {
  const trimmedFilter = filter?.trim();

  if (!trimmedFilter) {
    return path;
  }

  const params = new URLSearchParams({filter: trimmedFilter});
  return `${path}?${params.toString()}`;
}

/**
 * Fetch all usecases for a specific project.
 * Returns ApiResult<UsecaseDto[]> and does not throw; callers should inspect result.success.
 * @param projectId - The unique identifier of the project
 * @param filter - Optional structured filter expression
 * @returns Array of usecases directly (not wrapped in a response object)
 */
export async function getAllUsecases(
  projectId: string,
  filter?: string,
): Promise<ApiResult<UsecaseDto[]>> {
  return httpClient.get<UsecaseDto[]>(
    appendFilterQuery(`/projects/${projectId}/usecases`, filter),
  );
}

/**
 * Delete usecases for the provided system IDs.
 * @param projectId - The unique identifier of the project
 * @param systemIds - Array of usecase system identifiers to delete
 */
export async function deleteUsecases(
  projectId: string,
  systemIds: string[],
): Promise<ApiResult<void>> {
  return httpClient.post<void>(`/projects/${projectId}/usecases/delete`, {
    systemIds,
  });
}

/**
 * Query usecase components for specified system IDs.
 * Returns flat component collection without subsystem hierarchy.
 * `spfModules` entries are the trimmed `SpfModuleSummaryDto` shape — use
 * `getModulesBySystemIds` to backfill ckvs/tags when needed.
 * @param projectId - The unique identifier of the project
 * @param systemIds - Array of usecase system identifiers
 * @returns ComponentCollectionDto with spfModules, dataLinks, and controlLinks
 */
export async function getUsecaseComponents(
  projectId: string,
  systemIds: string[],
  signal?: AbortSignal,
): Promise<ApiResult<ComponentCollectionDto<SpfModuleSummaryDto>>> {
  const endpoint = `/projects/${projectId}/usecases/components/query`;
  return signal
    ? httpClient.post<ComponentCollectionDto<SpfModuleSummaryDto>>(
        endpoint,
        {systemIds},
        {signal},
      )
    : httpClient.post<ComponentCollectionDto<SpfModuleSummaryDto>>(endpoint, {
        systemIds,
      });
}

/**
 * Query usecase components for specified system IDs.
 * Returns flat component collection without subsystem hierarchy.
 * `spfModules` entries are the trimmed `SpfModuleSummaryDto` shape — use
 * `getModulesBySystemIds` to backfill ckvs/tags when needed.
 * @param projectId - The unique identifier of the project
 * @param systemIds - Array of usecase system identifiers
 * @returns ComponentCollectionDto with spfModules, dataLinks, and controlLinks
 */
export async function getUsecaseComponentsFilteredBySubsystem(
  projectId: string,
  systemIds: string[],
  signal?: AbortSignal,
): Promise<ApiResult<ComponentCollectionDto<SpfModuleSummaryDto>>> {
  const endpoint = `/projects/${projectId}/usecases/components/query-with-subsystems`;
  return signal
    ? httpClient.post<ComponentCollectionDto<SpfModuleSummaryDto>>(
        endpoint,
        {systemIds},
        {signal},
      )
    : httpClient.post<ComponentCollectionDto<SpfModuleSummaryDto>>(endpoint, {
        systemIds,
      });
}

/**
 * Fetch usecases grouped by subsystem.
 * Used for Usecase Workflow → Subsystem Level and System Workflow.
 * Each entry in the response represents one subsystem group with its
 * identifying key-value info and the usecases that belong to it.
 * @param projectId - The unique identifier of the project
 * @param filter - Optional structured filter expression
 * @returns Array of subsystem filtered results
 */
export async function getUsecasesFilteredBySubsystem(
  projectId: string,
  filter?: string,
): Promise<ApiResult<SubsystemFilteredUsecasesDto[]>> {
  return httpClient.get<SubsystemFilteredUsecasesDto[]>(
    appendFilterQuery(
      `/projects/${projectId}/usecases/filtered-by-subsystem`,
      filter,
    ),
  );
}

/**
 * Query subgraph details for specified system IDs.
 * @param projectId - The unique identifier of the project
 * @param systemIds - Array of subgraph system identifiers
 * @returns Array of SubgraphResponseDto matching the given system IDs
 */
export async function getSubgraphsByIds(
  projectId: string,
  systemIds: string[],
): Promise<ApiResult<SubgraphResponseDto[]>> {
  const params = createCommaSeparatedQueryParam('systemId', systemIds);
  const query = params ? `?${params}` : '';
  return httpClient.get<SubgraphResponseDto[]>(
    `/projects/${projectId}/subgraphs${query}`,
  );
}

/**
 * Fetch a subgraph's full component snapshot (modules + links) — used to
 * render a palette-placed subgraph for the first time. Every entry's
 * changeInfo.changeType is 'NONE': this is a snapshot, not a delta.
 * @param projectId - The unique identifier of the project
 * @param subgraphSystemId - The subgraph's systemId
 */
export async function getSubgraphContents(
  projectId: string,
  subgraphSystemId: string,
): Promise<ApiResult<ComponentCollectionDto>> {
  return httpClient.get<ComponentCollectionDto>(
    `/projects/${projectId}/subgraphs/${subgraphSystemId}/components`,
  );
}

/**
 * Fetch data-link connections for a module, each paired with the usecases
 * it belongs to, optionally filtered by port.
 * @param projectId - The unique identifier of the project
 * @param moduleSystemId - The systemId of the module being queried
 * @param portSystemId - Optional port systemId filter
 * @returns Array of DataLinkWithUsecasesDto for the module
 */
export async function getSpfModuleDataLinksWithUsecases(
  projectId: string,
  moduleSystemId: string,
  portSystemId?: string,
): Promise<ApiResult<DataLinkWithUsecasesDto[]>> {
  const query = portSystemId
    ? `?${new URLSearchParams({portSystemIds: portSystemId}).toString()}`
    : '';
  return httpClient.get<DataLinkWithUsecasesDto[]>(
    `/projects/${projectId}/spf-modules/${moduleSystemId}/data-links${query}`,
  );
}

/**
 * Fetch control-link connections for a module, each paired with the usecases
 * it belongs to, optionally filtered by port.
 * @param projectId - The unique identifier of the project
 * @param moduleSystemId - The systemId of the module being queried
 * @param portSystemId - Optional port systemId filter
 * @returns Array of ControlLinkWithUsecasesDto for the module
 */
export async function getSpfModuleControlLinksWithUsecases(
  projectId: string,
  moduleSystemId: string,
  portSystemId?: string,
): Promise<ApiResult<ControlLinkWithUsecasesDto[]>> {
  const query = portSystemId
    ? `?${new URLSearchParams({portSystemIds: portSystemId}).toString()}`
    : '';
  return httpClient.get<ControlLinkWithUsecasesDto[]>(
    `/projects/${projectId}/spf-modules/${moduleSystemId}/control-links${query}`,
  );
}

/**
 * Rename a subgraph. Also the target of subgraph-proxy rename — both
 * represent the same underlying subgraphId, so there is no separate
 * proxy-rename endpoint.
 * @param projectId - The unique identifier of the project
 * @param subgraphSystemId - The subgraph's systemId
 * @param request - The new name
 */
export async function renameSubgraph(
  projectId: string,
  subgraphSystemId: string,
  request: SetSubgraphNameRequestDto,
): Promise<ApiResult<SubgraphResponseDto>> {
  return httpClient.patch<SubgraphResponseDto>(
    `/projects/${projectId}/subgraphs/${subgraphSystemId}`,
    request,
  );
}

/**
 * Create a data link between two module ports.
 * @param projectId - The unique identifier of the project
 * @param request - The source/destination module and port ids to connect
 * @returns The created link, wrapped in a component collection
 */
export async function createDataLink(
  projectId: string,
  request: CreateDataLinkRequest,
): Promise<LinkOperationResult> {
  return httpClient.post<ComponentCollectionDto>(
    `/projects/${projectId}/data-links`,
    request,
  );
}

/**
 * Create a data link where either endpoint is a subsystem, letting the
 * backend resolve and return every intermediate module/subsystem hop.
 * @param projectId - The unique identifier of the project
 * @param request - The source/destination module and port ids to connect
 * @returns The created link and every intermediate hop, wrapped in a
 * component collection
 */
export async function createDataLinkWithSubsystems(
  projectId: string,
  request: CreateDataLinkWithSubsystemsRequest,
): Promise<LinkOperationResult> {
  return httpClient.post<ComponentCollectionDto>(
    `/projects/${projectId}/data-links/with-subsystems`,
    request,
  );
}

/**
 * Delete a data link.
 * @param projectId - The unique identifier of the project
 * @param connectionId - The data link's systemId
 * @returns The deleted link's own DTO
 */
export async function deleteDataLink(
  projectId: string,
  connectionId: string,
): Promise<ApiResult<DataLinkDto>> {
  return httpClient.delete<DataLinkDto>(
    `/projects/${projectId}/data-links/${connectionId}`,
  );
}

/**
 * Create a control link between two module ports.
 * @param projectId - The unique identifier of the project
 * @param request - The start/end module and port ids to connect
 * @returns The created link, wrapped in a component collection
 */
export async function createControlLink(
  projectId: string,
  request: CreateControlLinkRequest,
): Promise<LinkOperationResult> {
  return httpClient.post<ComponentCollectionDto>(
    `/projects/${projectId}/control-links`,
    request,
  );
}

/**
 * Create a control link where either endpoint is a subsystem, letting the
 * backend resolve and return every intermediate module/subsystem hop.
 * @param projectId - The unique identifier of the project
 * @param request - The start/end module and port ids to connect
 * @returns The created link and every intermediate hop, wrapped in a
 * component collection
 */
export async function createControlLinkWithSubsystems(
  projectId: string,
  request: CreateControlLinkWithSubsystemsRequest,
): Promise<LinkOperationResult> {
  return httpClient.post<ComponentCollectionDto>(
    `/projects/${projectId}/control-links/with-subsystems`,
    request,
  );
}

/**
 * Delete a control link.
 * @param projectId - The unique identifier of the project
 * @param connectionId - The control link's systemId
 * @returns The deleted link's own DTO
 */
export async function deleteControlLink(
  projectId: string,
  connectionId: string,
): Promise<ApiResult<ControlLinkDto>> {
  return httpClient.delete<ControlLinkDto>(
    `/projects/${projectId}/control-links/${connectionId}`,
  );
}

/**
 * Batched lookup of modules by systemId.
 * @param projectId - The unique identifier of the project
 * @param systemIds - Array of module system identifiers to resolve
 * @param options.include - Optional extra fields to request (e.g. ckvs/tags,
 *   otherwise omitted from the response)
 * @returns Array of SpfModuleDto matching the given system IDs
 */
export async function getModulesBySystemIds(
  projectId: string,
  systemIds: string[],
  options?: {include?: ReadonlyArray<'ckvs' | 'tags'>},
): Promise<ApiResult<SpfModuleDto[]>> {
  const systemIdParam = createCommaSeparatedQueryParam('systemId', systemIds);
  const includeParam = options?.include?.length
    ? `include=${options.include.join(',')}`
    : '';
  const params = [systemIdParam, includeParam].filter(Boolean).join('&');
  const query = params ? `?${params}` : '';
  return httpClient.get<SpfModuleDto[]>(
    `/projects/${projectId}/spf-modules${query}`,
  );
}
