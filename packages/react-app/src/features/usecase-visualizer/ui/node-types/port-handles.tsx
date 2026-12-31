/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {cloneElement, type CSSProperties} from 'react';

import {Handle, type Position} from '@xyflow/react';

import {Tooltip} from '@qualcomm-ui/react/tooltip';

import type {ModuleShape, Port, PortIntent} from '~entities/graph';
import {ConvertNumberToMinimalHexString} from '~shared/utils/converter-utils';

import {getPortAnchors, getPortHitRadii} from '../../lib/port-anchors';
import {anchorStyle, portStatusClass} from '../../lib/port-geometry';
import {useVisualizerStore} from '../../model/visualizer-store-context';
import {VISUALIZER_MODE} from '../../model/visualizer.types';

import './port-handles.css';

interface PortHandlesNode {
  height: number;
  id: string;
  locked?: boolean;
  ports: Port[];
  shape?: ModuleShape;
  width: number;
}

interface PortHandlesProps {
  /** Overrides node.height for anchor math (e.g. when a footer sits outside). */
  anchorHeight?: number;
  node: PortHandlesNode;
  reverseDataRoles?: boolean;
  /** When true, fill reflects portFillClass(port); otherwise uses the fixed fill. */
  showLinkCountColor?: boolean;
}

interface PortHandleProps {
  fillClass?: string;
  id: string;
  isConnectable: boolean;
  nodeId: string;
  port: Port;
  position: Position;
  style?: CSSProperties & {'--port-hit-radius'?: string};
  type: 'source' | 'target';
}

const HANDLE_BORDER_CLASS = 'port-handle !z-[1000] !border-neutral-10';
const FIXED_FILL_CLASS = '!bg-[var(--node-shade-strong)]';

const PORT_FILL_TOKENS = {
  FULLY_COVERED: '!bg-black',
  NONE: '!bg-white',
  PARTIALLY_COVERED: '!bg-[var(--color-background-support-neutral-medium)]',
} as const;

function formatIntentId(intentId: number): string {
  return ConvertNumberToMinimalHexString(intentId) ?? String(intentId);
}

function formatPortId(port: Port): string {
  const portId = Number(port.naturalId);
  return Number.isSafeInteger(portId)
    ? formatIntentId(portId)
    : (port.naturalId ?? port.id);
}

function PortIntentList({
  emptyMessage,
  intents,
  title,
}: {
  emptyMessage?: string;
  intents?: PortIntent[];
  title: string;
}) {
  return (
    <>
      <div>{title}</div>
      {!intents?.length && emptyMessage && <div>{emptyMessage}</div>}
      {intents?.map((intent) => (
        <div key={intent.naturalId}>
          {formatIntentId(intent.naturalId)}
          {intent.name ? ` - ${intent.name}` : null}
        </div>
      ))}
    </>
  );
}

export function portFillClass(port: Port): string {
  const total = port.totalLinks ?? 0;
  const active = port.activeLinks ?? 0;

  if (total === 0) {
    return PORT_FILL_TOKENS.NONE;
  }
  if (active >= total) {
    return PORT_FILL_TOKENS.FULLY_COVERED;
  }
  return PORT_FILL_TOKENS.PARTIALLY_COVERED;
}

function PortHandle({
  fillClass,
  id,
  isConnectable,
  nodeId,
  port,
  position,
  style,
  type,
}: PortHandleProps) {
  const isEditing = useVisualizerStore(
    (state) => state.mode === VISUALIZER_MODE.EDIT,
  );
  const connectionInProgress = useVisualizerStore(
    (state) => state.connectionInProgress,
  );
  const isConnectionSource =
    connectionInProgress?.nodeId === nodeId &&
    connectionInProgress.port.id === port.id;
  const sourceClass = isConnectionSource
    ? 'port-handle-connection-source border-support-info bg-support-info-subtle shadow-[0_0_0_3px_var(--color-border-support-info)]'
    : '';
  const isUnlocked = isConnectable && !port.locked;
  const canConnect = isEditing && isUnlocked;
  const isControlPort = port.portIoType === 'control';
  const isTooltipTrigger =
    isControlPort && type === (canConnect ? 'source' : 'target');
  const hasReadOnlyHitTarget = isControlPort
    ? !canConnect && isTooltipTrigger
    : !isEditing && isUnlocked;
  const contextOnlyClass = hasReadOnlyHitTarget
    ? 'port-handle-context-only'
    : '';
  const readOnlyControlClass =
    isControlPort && !isEditing ? '!cursor-default' : '';

  const handle = (
    <Handle
      className={`${HANDLE_BORDER_CLASS} ${fillClass ?? FIXED_FILL_CLASS} ${portStatusClass(port)} ${sourceClass} ${contextOnlyClass} ${readOnlyControlClass}`.trim()}
      data-connection-source={isConnectionSource || undefined}
      data-port-id={port.id}
      data-port-natural-id={port.naturalId}
      data-testid={
        isTooltipTrigger ? 'control-port-tooltip-trigger' : undefined
      }
      id={id}
      isConnectable={canConnect}
      isConnectableStart={canConnect && !(isControlPort && type === 'target')}
      position={position}
      style={style}
      type={type}
    />
  );
  if (!isTooltipTrigger) {
    return handle;
  }

  return (
    <Tooltip
      positioning={{placement: 'top', strategy: 'fixed'}}
      trigger={({id: triggerId, ...triggerProps}) =>
        cloneElement(handle, {
          ...triggerProps,
          // React Flow consumes the handle ID, while QUI looks up the DOM ID.
          ref: (element: HTMLDivElement | null) => {
            if (element) {
              element.id = triggerId;
            }
          },
        })
      }
    >
      <div>
        <div>{`Port ID: ${formatPortId(port)}`}</div>
        <PortIntentList
          emptyMessage="No intents available"
          intents={port.intents}
          title="Available Intents"
        />
        {!!port.allocatedIntents?.length && (
          <PortIntentList
            intents={port.allocatedIntents}
            title="Allocated Intents"
          />
        )}
      </div>
    </Tooltip>
  );
}

export function PortHandles({
  anchorHeight,
  node,
  reverseDataRoles,
  showLinkCountColor,
}: PortHandlesProps) {
  const connectable = node.locked !== true;
  const height = anchorHeight ?? node.height;
  const anchors = getPortAnchors(node.shape, node.ports, node.width, height);
  const hitRadii = getPortHitRadii(anchors, node.width, height);

  return (
    <>
      {anchors.map((anchor) => {
        const hitRadius = hitRadii.get(anchor.port.id);
        const type =
          reverseDataRoles && anchor.port.portIoType !== 'control'
            ? anchor.handleKind === 'source'
              ? 'target'
              : 'source'
            : anchor.handleKind;
        return (
          <PortHandle
            key={anchor.handleId}
            fillClass={
              showLinkCountColor ? portFillClass(anchor.port) : undefined
            }
            id={anchor.handleId}
            isConnectable={connectable}
            nodeId={node.id}
            port={anchor.port}
            position={anchor.position}
            style={{
              '--port-hit-radius':
                hitRadius === undefined ? undefined : `${hitRadius}px`,
              ...anchorStyle(anchor),
            }}
            type={type}
          />
        );
      })}
    </>
  );
}
