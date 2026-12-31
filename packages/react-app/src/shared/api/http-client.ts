/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

import {logger} from '~shared/lib/logger';
import {useGlobalStore} from '~shared/store/global-store';

import type {ApiResult} from './api-response.types';
import {createTransportIssue, getIssueMessage} from './api-result-utils';
import {processApiResponse} from './utils';

/**
 * Resolve backend base URL from environment with a sensible default.
 * For Vite builds, define VITE_API_BASE_URL. Falls back to localhost for dev.
 */
export function getBackendBaseUrl(): string {
  // import.meta.env is provided by Vite at build time
  // const envUrl = import.meta.env?.VITE_API_BASE_URL as string | undefined
  // return envUrl?.trim() ? envUrl : "http://localhost:3000/arc-api/v1"
  return 'http://localhost:3000/arc-api/v1';
}

export interface HttpClientConfig {
  apiVersion?: string;
  baseUrl?: string;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  retryJitterMs?: number;
  timeoutMs?: number;
}

export interface RequestOverrides {
  apiVersion?: string;
  headers?: Record<string, string>;
  retries?: number;
  retryBaseDelayMs?: number;
  retryJitterMs?: number;
  /** Lets the caller cancel the request. */
  signal?: AbortSignal;
  skipAuth?: boolean;
  timeoutMs?: number;
}

type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

const RETRYABLE_HTTP_STATUSES = new Set([408, 429, 502, 503, 504]);

interface RequestOptions extends RequestOverrides {
  body?: unknown;
  method: HttpMethod;
}

/** Sleep helper */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Exponential backoff with jitter */
function backoffDelay(
  attempt: number,
  baseMs: number,
  jitterMs: number,
): number {
  const exp = Math.min(attempt + 1, 8); // cap exponent
  const raw = baseMs * Math.pow(2, exp);
  const jitter = Math.floor(Math.random() * jitterMs);
  return raw + jitter;
}

function isRetryableMethod(method: HttpMethod): boolean {
  return method !== 'POST' && method !== 'PATCH';
}

function shouldRetryResponse(response: Response, method: HttpMethod): boolean {
  return (
    isRetryableMethod(method) && RETRYABLE_HTTP_STATUSES.has(response.status)
  );
}

/** Compose headers — omits Content-Type for FormData (browser sets boundary). */
function composeHeaders(
  body: unknown,
  overrideHeaders?: Record<string, string>,
): Record<string, string> {
  if (body instanceof FormData) {
    return {...(overrideHeaders ?? {})};
  }
  return {'Content-Type': 'application/json', ...(overrideHeaders ?? {})};
}

/**
 * Robust HTTP client with:
 * - Base URL resolution
 * - Timeout via AbortController
 * - Retries with exponential backoff + jitter on network/5xx errors
 * - Unified ApiResult mapping via processApiResponse
 */
export class HttpClient {
  private apiVersion: string;
  private baseUrl: string;
  private authToken: string | null;
  private maxRetries: number;
  private retryBaseDelayMs: number;
  private retryJitterMs: number;
  private timeoutMs: number;

  constructor(config: HttpClientConfig = {}) {
    this.authToken = null;
    this.baseUrl = config.baseUrl ?? getBackendBaseUrl();
    this.timeoutMs = config.timeoutMs ?? 30000; // 30s default
    this.maxRetries = config.maxRetries ?? 3;
    this.retryBaseDelayMs = config.retryBaseDelayMs ?? 500;
    this.retryJitterMs = config.retryJitterMs ?? 250;
    this.apiVersion = config.apiVersion ?? 'v1';
  }

  async delete<T>(
    endpoint: string,
    body?: unknown,
    overrides?: RequestOverrides,
  ): Promise<ApiResult<T>> {
    return this.request<T>(endpoint, {
      apiVersion: overrides?.apiVersion,
      body,
      headers: composeHeaders(body, overrides?.headers),
      method: 'DELETE',
      retries: overrides?.retries,
      retryBaseDelayMs: overrides?.retryBaseDelayMs,
      retryJitterMs: overrides?.retryJitterMs,
      signal: overrides?.signal,
      skipAuth: overrides?.skipAuth,
      timeoutMs: overrides?.timeoutMs,
    });
  }

  async get<T>(
    endpoint: string,
    overrides?: RequestOverrides,
  ): Promise<ApiResult<T>> {
    return this.request<T>(endpoint, {
      apiVersion: overrides?.apiVersion,
      headers: overrides?.headers,
      method: 'GET',
      retries: overrides?.retries,
      retryBaseDelayMs: overrides?.retryBaseDelayMs,
      retryJitterMs: overrides?.retryJitterMs,
      signal: overrides?.signal,
      skipAuth: overrides?.skipAuth,
      timeoutMs: overrides?.timeoutMs,
    });
  }

  async patch<T>(
    endpoint: string,
    body?: unknown,
    overrides?: RequestOverrides,
  ): Promise<ApiResult<T>> {
    return this.request<T>(endpoint, {
      apiVersion: overrides?.apiVersion,
      body,
      headers: composeHeaders(body, overrides?.headers),
      method: 'PATCH',
      retries: overrides?.retries,
      retryBaseDelayMs: overrides?.retryBaseDelayMs,
      retryJitterMs: overrides?.retryJitterMs,
      signal: overrides?.signal,
      skipAuth: overrides?.skipAuth,
      timeoutMs: overrides?.timeoutMs,
    });
  }

  async put<T>(
    endpoint: string,
    body?: unknown,
    overrides?: RequestOverrides,
  ): Promise<ApiResult<T>> {
    return this.request<T>(endpoint, {
      apiVersion: overrides?.apiVersion,
      body,
      headers: composeHeaders(body, overrides?.headers),
      method: 'PUT',
      retries: overrides?.retries,
      retryBaseDelayMs: overrides?.retryBaseDelayMs,
      retryJitterMs: overrides?.retryJitterMs,
      signal: overrides?.signal,
      skipAuth: overrides?.skipAuth,
      timeoutMs: overrides?.timeoutMs,
    });
  }

  async post<T>(
    endpoint: string,
    body?: unknown,
    overrides?: RequestOverrides,
  ): Promise<ApiResult<T>> {
    return this.request<T>(endpoint, {
      apiVersion: overrides?.apiVersion,
      body,
      headers: composeHeaders(body, overrides?.headers),
      method: 'POST',
      retries: overrides?.retries,
      retryBaseDelayMs: overrides?.retryBaseDelayMs,
      retryJitterMs: overrides?.retryJitterMs,
      signal: overrides?.signal,
      skipAuth: overrides?.skipAuth,
      timeoutMs: overrides?.timeoutMs,
    });
  }

  setAuthToken(token: string): void {
    this.authToken = token;
  }

  clearAuthToken(): void {
    this.authToken = null;
  }

  private async request<T>(
    endpoint: string,
    options: RequestOptions,
  ): Promise<ApiResult<T>> {
    const baseRoot = this.baseUrl.replace(/\/v\d+\/?$/, '').replace(/\/+$/, '');
    const chosenVersion = options.apiVersion ?? this.apiVersion;
    const ep = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
    const normalizedEndpoint = /^\/v\d+(?:\/|$)/.test(ep)
      ? ep
      : `/${chosenVersion}${ep}`;
    const url = `${baseRoot}${normalizedEndpoint}`;
    const retries = options.retries ?? this.maxRetries;
    const timeoutMs = options.timeoutMs ?? this.timeoutMs;
    logger.verbose(`[request] url:${url}`);
    logger.verbose(`[request] method ${options.method}`);
    if (options.body !== undefined) {
      logger.verbose(`[request] body ${JSON.stringify(options.body)}`);
    }
    const headers = this.composeRequestHeaders(options);

    const callerSignal = options.signal;

    for (let attempt = 0; attempt <= retries; attempt++) {
      if (callerSignal?.aborted) {
        return {issues: [createTransportIssue('ABORTED', 'Request aborted')]};
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const onCallerAbort = () => controller.abort();
      callerSignal?.addEventListener('abort', onCallerAbort, {once: true});
      const cleanup = () => {
        clearTimeout(timer);
        callerSignal?.removeEventListener('abort', onCallerAbort);
      };

      try {
        // Don't stringify FormData - pass it directly
        const isFormData = options.body instanceof FormData;
        let requestBody: BodyInit | undefined;
        if (options.body !== undefined) {
          requestBody = isFormData
            ? (options.body as FormData)
            : JSON.stringify(options.body);
        }
        const response = await fetch(url, {
          body: requestBody,
          headers,
          method: options.method,
          signal: controller.signal,
        });
        clearTimeout(timer);

        const isServerError = !response.ok && response.status >= 500;

        const result = await processApiResponse<T>(response);
        cleanup();
        // processApiResponse hides abort errors, so check for the cancel here.
        if (callerSignal?.aborted) {
          return {
            issues: [createTransportIssue('ABORTED', 'Request aborted')],
          };
        }

        logger.verbose(`[request] response ok ${response.ok}`);
        logger.verbose(`[request] Server error ${isServerError}`);

        if (response.ok) {
          const store = useGlobalStore.getState();
          if (!store.isConnected) {
            store.markAvailable();
          }
          if (store.failCount > 0) {
            store.resetFailures();
          }
        } else if (isServerError) {
          const store = useGlobalStore.getState();
          const message = getIssueMessage(result, 'Server error');
          store.markUnavailable(message);
          store.incrementFail(message);
        }

        if (
          shouldRetryResponse(response, options.method) &&
          attempt < retries
        ) {
          const delay = backoffDelay(
            attempt,
            options.retryBaseDelayMs ?? this.retryBaseDelayMs,
            options.retryJitterMs ?? this.retryJitterMs,
          );
          await sleep(delay);
          continue;
        }
        return result;
      } catch (error) {
        cleanup();
        // Caller cancelled: not a backend failure, so no retry or error flag.
        if (callerSignal?.aborted) {
          return {
            issues: [createTransportIssue('ABORTED', 'Request aborted')],
          };
        }
        const isAbort =
          error instanceof DOMException
            ? error.name === 'AbortError'
            : error instanceof Error && error.name === 'AbortError';
        const shouldRetry =
          isRetryableMethod(options.method) && !isAbort && attempt < retries;

        if (shouldRetry) {
          const delay = backoffDelay(
            attempt,
            options.retryBaseDelayMs ?? this.retryBaseDelayMs,
            options.retryJitterMs ?? this.retryJitterMs,
          );
          await sleep(delay);
          continue;
        }

        const message = isAbort
          ? 'Request timed out'
          : `Network error: ${String(error)}`;
        const store = useGlobalStore.getState();
        store.markUnavailable(message);
        store.incrementFail(message);

        return {
          issues: [
            createTransportIssue(isAbort ? 'TIMEOUT' : 'NETWORK', message),
          ],
        };
      }
    }

    const message = 'Request failed after maximum retries';
    const store = useGlobalStore.getState();
    store.markUnavailable(message);
    store.incrementFail(message);

    return {
      issues: [createTransportIssue('NETWORK', message)],
    };
  }

  private composeRequestHeaders(
    options: RequestOptions,
  ): Record<string, string> | undefined {
    if (!this.authToken || options.skipAuth) {
      return options.headers;
    }

    return {
      ...(options.headers ?? {}),
      Authorization: `Bearer ${this.authToken}`,
    };
  }
}

/** Default shared instance */
export const httpClient = new HttpClient();
