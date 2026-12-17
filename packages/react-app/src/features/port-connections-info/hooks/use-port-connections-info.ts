/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {useCallback, useRef, useState} from 'react';

import type {Port} from '~entities/graph';
import {
  getSpfModuleControlLinksWithUsecases,
  getSpfModuleDataLinksWithUsecases,
  getModulesBySystemIds,
  getUsecaseComponents,
  type LinkType,
  type UsecaseDto,
} from '~entities/usecases';
import {useGraphDesignerStoreShallow} from '~features/graph-designer/model/graph-designer-store-context';
import {getIssueMessage, hasBlockingIssues} from '~shared/api';
import {showToast} from '~shared/controls/global-toaster';

import {buildConnectionRows} from '../lib/build-connection-rows';
import type {
  ConnectionRow,
  PortConnectionsInfoState,
} from '../model/port-connections-info.types';

interface VisibleConnection {
  destinationPortSystemId: string;
  destinationSystemId: string;
  linkKind: 'control' | 'data';
  linkType: LinkType;
  sourcePortSystemId: string;
  sourceSystemId: string;
}

const NO_VISIBLE_CONNECTIONS: readonly VisibleConnection[] = [];

function isVisibleConnection(
  link: Omit<VisibleConnection, 'linkKind'>,
  linkKind: VisibleConnection['linkKind'],
  visibleConnections: readonly VisibleConnection[],
): boolean {
  return visibleConnections.some(
    (connection) =>
      connection.linkKind === linkKind &&
      connection.linkType === link.linkType &&
      String(connection.sourceSystemId) === String(link.sourceSystemId) &&
      String(connection.sourcePortSystemId) ===
        String(link.sourcePortSystemId) &&
      String(connection.destinationSystemId) ===
        String(link.destinationSystemId) &&
      String(connection.destinationPortSystemId) ===
        String(link.destinationPortSystemId),
  );
}

export function usePortConnectionsInfo(projectId: string): {
  close: () => void;
  open: (componentSystemId: string, port: Port) => void;
  resolveConnectionUsecases: (
    row: ConnectionRow,
  ) => Promise<UsecaseDto[] | null>;
  state: PortConnectionsInfoState;
} {
  const visibleConnections = useGraphDesignerStoreShallow(
    (store) => store.graphData?.connections ?? NO_VISIBLE_CONNECTIONS,
  );
  const [state, setState] = useState<PortConnectionsInfoState>({
    status: 'closed',
  });
  const requestIdRef = useRef(0);

  const open = useCallback(
    (componentSystemId: string, port: Port) => {
      const portSystemId = port.id;
      const requestId = ++requestIdRef.current;
      setState({componentSystemId, portSystemId, status: 'loading-links'});
      const fetchFn =
        port.portIoType === 'control'
          ? getSpfModuleControlLinksWithUsecases
          : getSpfModuleDataLinksWithUsecases;
      const linkKind = port.portIoType === 'control' ? 'control' : 'data';

      void fetchFn(projectId, componentSystemId, portSystemId).then(
        async (result) => {
          if (requestIdRef.current !== requestId) {
            return;
          }
          if (hasBlockingIssues(result) || !result.data) {
            showToast(
              getIssueMessage(result, 'Failed to load connections'),
              'danger',
            );
            setState({status: 'closed'});
            return;
          }
          const links = result.data.filter(
            ({link}) =>
              !isVisibleConnection(link, linkKind, visibleConnections),
          );
          const moduleSystemIds = [
            ...new Set([
              componentSystemId,
              ...links.map(({link}) => {
                const sourceId = link.sourceSystemId;
                return sourceId === componentSystemId
                  ? link.destinationSystemId
                  : sourceId;
              }),
            ]),
          ];
          setState({
            componentSystemId,
            portSystemId,
            status: 'loading-modules',
          });
          const moduleResult = await getModulesBySystemIds(
            projectId,
            moduleSystemIds,
          );
          if (requestIdRef.current !== requestId) {
            return;
          }
          if (hasBlockingIssues(moduleResult) || !moduleResult.data) {
            setState({
              componentSystemId,
              message: getIssueMessage(
                moduleResult,
                'Failed to load module info',
              ),
              portSystemId,
              status: 'error',
            });
            return;
          }
          const rows = buildConnectionRows(
            links,
            moduleResult.data,
            componentSystemId,
          );
          setState({componentSystemId, portSystemId, rows, status: 'ready'});
          return undefined;
        },
      );
    },
    [projectId, visibleConnections],
  );

  const componentSystemId =
    state.status === 'ready' ? state.componentSystemId : undefined;
  const resolveConnectionUsecases = useCallback(
    async (row: ConnectionRow): Promise<UsecaseDto[] | null> => {
      if (!row.isInterUsecase) {
        return row.usecases;
      }
      if (!componentSystemId) {
        return null;
      }
      const requestId = requestIdRef.current;
      const membershipResults = await Promise.all(
        row.usecases.map(async (usecase) => ({
          result: await getUsecaseComponents(projectId, [usecase.systemId]),
          usecase,
        })),
      );
      if (requestIdRef.current !== requestId) {
        return null;
      }
      const failedResult = membershipResults.find(
        ({result}) => hasBlockingIssues(result) || !result.data,
      )?.result;
      if (failedResult) {
        showToast(
          getIssueMessage(failedResult, 'Failed to load usecase components'),
          'danger',
        );
        return null;
      }
      return membershipResults
        .filter(({result}) =>
          result.data?.spfModules.every(
            (module) => String(module.systemId) !== componentSystemId,
          ),
        )
        .map(({usecase}) => usecase);
    },
    [componentSystemId, projectId],
  );

  const close = useCallback(() => {
    requestIdRef.current += 1;
    setState({status: 'closed'});
  }, []);

  return {close, open, resolveConnectionUsecases, state};
}
