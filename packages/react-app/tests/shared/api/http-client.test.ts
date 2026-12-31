/*
 * Copyright (c) Qualcomm Technologies, Inc. and/or its subsidiaries.
 * SPDX-License-Identifier: BSD-3-Clause
 */

const mockStore = {
  failCount: 0,
  incrementFail: jest.fn(),
  isConnected: true,
  markAvailable: jest.fn(),
  markUnavailable: jest.fn(),
  resetFailures: jest.fn(),
};

jest.mock('~shared/lib/logger');
jest.mock('~shared/store/global-store', () => ({
  useGlobalStore: {getState: jest.fn(() => mockStore)},
}));

import {HttpClient} from '~shared/api/http-client';

global.fetch = jest.fn();

function makeClient(overrides?: ConstructorParameters<typeof HttpClient>[0]) {
  return new HttpClient({
    baseUrl: 'http://localhost:3000/arc-api/v1',
    maxRetries: 2,
    retryBaseDelayMs: 0,
    retryJitterMs: 0,
    timeoutMs: 10000,
    ...overrides,
  });
}

function mockJsonResponse(
  body: unknown,
  {status = 200, statusText}: {status?: number; statusText?: string} = {},
) {
  return {
    headers: {get: jest.fn().mockReturnValue('application/json')},
    json: jest.fn().mockResolvedValue(body),
    ok: status >= 200 && status < 300,
    status,
    statusText:
      statusText ??
      (status === 200
        ? 'OK'
        : status === 404
          ? 'Not Found'
          : 'Internal Server Error'),
  };
}

describe('HttpClient', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Object.assign(mockStore, {
      failCount: 0,
      isConnected: true,
    });
  });

  describe('put method', () => {
    it('issues a PUT request with JSON body and Content-Type header', async () => {
      const client = makeClient();
      const resp = mockJsonResponse({
        data: {id: 1},
      });
      (global.fetch as jest.Mock).mockResolvedValue(resp);

      const body = {name: 'test'};
      const result = await client.put('/endpoint', body);

      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringMatching(/\/arc-api\/v1\/endpoint$/),
        expect.objectContaining({
          body: JSON.stringify(body),
          headers: expect.objectContaining({
            'Content-Type': 'application/json',
          }),
          method: 'PUT',
        }),
      );
      expect(result.data).toEqual({id: 1});
    });

    it('returns mapped ApiResult<T> on success', async () => {
      const client = makeClient();
      const resp = mockJsonResponse({
        data: {id: 42, name: 'updated'},
      });
      (global.fetch as jest.Mock).mockResolvedValue(resp);

      const result = await client.put<{id: number; name: string}>('/resource', {
        name: 'updated',
      });

      expect(result.data).toEqual({id: 42, name: 'updated'});
    });

    it('supports request overrides', async () => {
      const client = makeClient();
      const resp = mockJsonResponse({data: null});
      (global.fetch as jest.Mock).mockResolvedValue(resp);

      const customHeaders = {'X-Custom-Header': 'custom-value'};
      await client.put('/endpoint', {data: 'test'}, {headers: customHeaders});

      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringMatching(/\/arc-api\/v1\/endpoint$/),
        expect.objectContaining({
          headers: expect.objectContaining({
            'Content-Type': 'application/json',
            'X-Custom-Header': 'custom-value',
          }),
          method: 'PUT',
        }),
      );
    });

    it('omits Content-Type when body is FormData', async () => {
      const client = makeClient();
      const resp = mockJsonResponse({data: null});
      (global.fetch as jest.Mock).mockResolvedValue(resp);

      const form = new FormData();
      form.append('file', 'content');
      await client.put('/upload', form);

      const [, opts] = (global.fetch as jest.Mock).mock.calls[0];
      expect(opts.headers).not.toHaveProperty('Content-Type');
      expect(opts.body).toBe(form);
    });
  });

  describe('patch method', () => {
    it('omits Content-Type when body is FormData', async () => {
      const client = makeClient();
      const resp = mockJsonResponse({data: null});
      (global.fetch as jest.Mock).mockResolvedValue(resp);

      const form = new FormData();
      form.append('field', 'value');
      await client.patch('/resource', form);

      const [, opts] = (global.fetch as jest.Mock).mock.calls[0];
      expect(opts.headers).not.toHaveProperty('Content-Type');
      expect(opts.body).toBe(form);
    });
  });

  describe('error handling', () => {
    it('returns a transport issue on 4xx without retrying', async () => {
      const client = makeClient();
      const resp = mockJsonResponse({}, {status: 404});
      (global.fetch as jest.Mock).mockResolvedValue(resp);

      const result = await client.get('/missing');

      expect(result.data).toBeUndefined();
      expect(result.issues).toEqual([
        expect.objectContaining({
          code: 'TRANSPORT_HTTP_404',
          severity: 'ERROR',
        }),
      ]);
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    it('preserves backend issues from a non-OK JSON response', async () => {
      const client = makeClient();
      const issue = {
        code: 'ARC-ROUTING-SAME-GKV-CHOICE-REQUIRED',
        fixOptions: [
          {
            commandPayload: {mode: 'KEEP_EXISTING'},
            commandType: 'ResolveSameGkvCollisionCommand',
            description: 'Keep existing usecase',
            id: 'collision-1-KEEP_EXISTING',
            requiredClientInputs: [],
          },
        ],
        message: 'Same-GKV collision requires a routing choice.',
        severity: 'ERROR',
      };
      const resp = mockJsonResponse(
        {
          errorCode: 'DOMAIN_RULE_VIOLATION',
          issues: [issue],
          statusCode: 422,
        },
        {status: 422, statusText: 'Unprocessable Entity'},
      );
      (global.fetch as jest.Mock).mockResolvedValue(resp);

      const result = await client.post('/projects/7/create-usecases', {});

      expect(result.data).toBeUndefined();
      expect(result.issues).toEqual([issue]);
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    it('retries on retryable 5xx up to maxRetries', async () => {
      const client = makeClient({
        maxRetries: 2,
        retryBaseDelayMs: 0,
        retryJitterMs: 0,
      });
      const resp = mockJsonResponse(
        {},
        {status: 503, statusText: 'Service Unavailable'},
      );
      (global.fetch as jest.Mock).mockResolvedValue(resp);

      const result = await client.get('/flaky');

      expect(result.issues).toEqual([
        expect.objectContaining({
          code: 'TRANSPORT_HTTP_503',
          severity: 'ERROR',
        }),
      ]);
      expect(global.fetch).toHaveBeenCalledTimes(3);
    });

    it('does not retry on 501 Not Implemented', async () => {
      const client = makeClient({
        maxRetries: 2,
        retryBaseDelayMs: 0,
        retryJitterMs: 0,
      });
      const resp = mockJsonResponse(
        {},
        {status: 501, statusText: 'Not Implemented'},
      );
      (global.fetch as jest.Mock).mockResolvedValue(resp);

      const result = await client.get('/not-implemented');

      expect(result.issues).toEqual([
        expect.objectContaining({
          code: 'TRANSPORT_HTTP_501',
          severity: 'ERROR',
        }),
      ]);
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    it('does not retry POST requests on retryable status codes', async () => {
      const client = makeClient({
        maxRetries: 2,
        retryBaseDelayMs: 0,
        retryJitterMs: 0,
      });
      const resp = mockJsonResponse(
        {},
        {status: 502, statusText: 'Bad Gateway'},
      );
      (global.fetch as jest.Mock).mockResolvedValue(resp);

      await client.post('/flaky', {name: 'test'});

      expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    it('does not retry PATCH requests on retryable status codes', async () => {
      const client = makeClient({
        maxRetries: 2,
        retryBaseDelayMs: 0,
        retryJitterMs: 0,
      });
      const resp = mockJsonResponse({}, {status: 503});
      (global.fetch as jest.Mock).mockResolvedValue(resp);

      await client.patch('/flaky', {name: 'test'});

      expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    it('returns a timeout issue on AbortError without retrying', async () => {
      const client = makeClient();
      const abortError = new DOMException(
        'The operation was aborted',
        'AbortError',
      );
      (global.fetch as jest.Mock).mockRejectedValue(abortError);

      const result = await client.get('/slow');

      expect(result.issues).toEqual([
        expect.objectContaining({
          code: 'TRANSPORT_TIMEOUT',
          message: 'Request timed out',
          severity: 'ERROR',
        }),
      ]);
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    // Cancelling from the caller must stop the running request.
    it('aborts the in-flight fetch when the caller signal aborts', async () => {
      const client = makeClient();
      const callerController = new AbortController();
      let fetchSignal: AbortSignal | undefined;
      (global.fetch as jest.Mock).mockImplementation(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            fetchSignal = init.signal as AbortSignal;
            fetchSignal.addEventListener('abort', () =>
              reject(new DOMException('aborted', 'AbortError')),
            );
          }),
      );

      const pending = client.post(
        '/heavy',
        {},
        {signal: callerController.signal},
      );
      callerController.abort();
      const result = await pending;

      expect(fetchSignal?.aborted).toBe(true);
      expect(result.issues).toEqual([
        expect.objectContaining({code: 'TRANSPORT_ABORTED'}),
      ]);
    });

    // A cancel is not a failure, so no retry and the backend is not marked down.
    it('does not retry or flag the backend unavailable on a caller abort', async () => {
      const client = makeClient();
      const callerController = new AbortController();
      (global.fetch as jest.Mock).mockImplementation(() => {
        callerController.abort();
        return Promise.reject(new TypeError('network down'));
      });

      const result = await client.get('/heavy', {
        signal: callerController.signal,
      });

      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(mockStore.markUnavailable).not.toHaveBeenCalled();
      expect(mockStore.incrementFail).not.toHaveBeenCalled();
      expect(result.issues).toEqual([
        expect.objectContaining({code: 'TRANSPORT_ABORTED'}),
      ]);
    });

    // Cancelling after the headers arrive must still stop the download.
    it('aborts while the response body is still downloading', async () => {
      const client = makeClient();
      const callerController = new AbortController();
      let bodyStarted!: () => void;
      const bodyReading = new Promise<void>((resolve) => {
        bodyStarted = resolve;
      });
      (global.fetch as jest.Mock).mockImplementation(
        (_url: string, init: RequestInit) =>
          Promise.resolve({
            headers: {get: jest.fn().mockReturnValue('application/json')},
            // Headers are in; the body stays pending until the abort.
            json: () =>
              new Promise((_resolve, reject) => {
                bodyStarted();
                (init.signal as AbortSignal).addEventListener('abort', () =>
                  reject(new DOMException('aborted', 'AbortError')),
                );
              }),
            ok: true,
            status: 200,
            statusText: 'OK',
          }),
      );

      const pending = client.get('/big', {signal: callerController.signal});
      await bodyReading;
      callerController.abort();
      const result = await pending;

      expect(result.issues).toEqual([
        expect.objectContaining({code: 'TRANSPORT_ABORTED'}),
      ]);
      expect(mockStore.markUnavailable).not.toHaveBeenCalled();
    });

    // If the caller already cancelled, no request should be sent at all.
    it('does not call fetch when the caller signal is already aborted', async () => {
      const client = makeClient();
      const callerController = new AbortController();
      callerController.abort();

      const result = await client.get('/heavy', {
        signal: callerController.signal,
      });

      expect(global.fetch).not.toHaveBeenCalled();
      expect(result.issues).toEqual([
        expect.objectContaining({code: 'TRANSPORT_ABORTED'}),
      ]);
    });

    it('returns a network issue after rejected fetch retries are exhausted', async () => {
      const client = makeClient({maxRetries: 0});
      (global.fetch as jest.Mock).mockRejectedValue(new Error('ECONNREFUSED'));

      const result = await client.get('/unreachable');

      expect(result.issues).toEqual([
        expect.objectContaining({
          code: 'TRANSPORT_NETWORK',
          severity: 'ERROR',
        }),
      ]);
      expect(mockStore.markUnavailable).toHaveBeenCalled();
      expect(mockStore.incrementFail).toHaveBeenCalled();
    });

    it('returns an invalid JSON issue when parsing fails', async () => {
      const client = makeClient();
      const resp = {
        headers: {get: jest.fn().mockReturnValue('application/json')},
        json: jest.fn().mockRejectedValue(new SyntaxError('Invalid JSON')),
        ok: true,
        status: 200,
        statusText: 'OK',
      };
      (global.fetch as jest.Mock).mockResolvedValue(resp);

      const result = await client.get('/bad-json');

      expect(result.issues).toEqual([
        expect.objectContaining({
          code: 'TRANSPORT_INVALID_JSON',
          severity: 'ERROR',
        }),
      ]);
    });

    it('returns an invalid multipart issue when parsing fails', async () => {
      const client = makeClient();
      const resp = {
        formData: jest.fn().mockRejectedValue(new Error('Bad multipart')),
        headers: {get: jest.fn().mockReturnValue('multipart/form-data')},
        ok: true,
        status: 200,
        statusText: 'OK',
      };
      (global.fetch as jest.Mock).mockResolvedValue(resp);

      const result = await client.get<FormData>('/bad-multipart');

      expect(result.issues).toEqual([
        expect.objectContaining({
          code: 'TRANSPORT_INVALID_MULTIPART',
          severity: 'ERROR',
        }),
      ]);
    });

    it('preserves data and issues from a 207 JSON envelope', async () => {
      const client = makeClient();
      const envelope = {
        data: {id: 7},
        issues: [
          {
            code: 'PARTIAL',
            message: 'Partial response',
            severity: 'WARNING',
          },
        ],
      };
      const resp = mockJsonResponse(envelope, {
        status: 207,
        statusText: 'Multi-Status',
      });
      (global.fetch as jest.Mock).mockResolvedValue(resp);

      const result = await client.get('/partial');

      expect(result).toEqual(envelope);
    });

    it('calls markUnavailable and incrementFail on repeated 5xx failure', async () => {
      const client = makeClient({
        maxRetries: 1,
        retryBaseDelayMs: 0,
        retryJitterMs: 0,
      });
      const resp = mockJsonResponse({}, {status: 500});
      (global.fetch as jest.Mock).mockResolvedValue(resp);

      await client.get('/server-error');

      expect(mockStore.markUnavailable).toHaveBeenCalledWith(
        'HTTP error: 500 Internal Server Error',
      );
      expect(mockStore.incrementFail).toHaveBeenCalledWith(
        'HTTP error: 500 Internal Server Error',
      );
    });

    it('calls markUnavailable and incrementFail on network error', async () => {
      const client = makeClient({maxRetries: 0});
      (global.fetch as jest.Mock).mockRejectedValue(new Error('ECONNREFUSED'));

      const result = await client.get('/unreachable');

      expect(result.issues?.[0]?.message).toContain('Network error');
      expect(mockStore.markUnavailable).toHaveBeenCalled();
      expect(mockStore.incrementFail).toHaveBeenCalled();
    });
  });

  describe('success state', () => {
    it('calls markAvailable when backend was previously disconnected', async () => {
      mockStore.isConnected = false;
      const client = makeClient();
      const resp = mockJsonResponse({data: null});
      (global.fetch as jest.Mock).mockResolvedValue(resp);

      await client.get('/health');

      expect(mockStore.markAvailable).toHaveBeenCalled();
    });

    it('resets failures when failCount > 0', async () => {
      mockStore.failCount = 3;
      const client = makeClient();
      const resp = mockJsonResponse({data: null});
      (global.fetch as jest.Mock).mockResolvedValue(resp);

      await client.get('/health');

      expect(mockStore.resetFailures).toHaveBeenCalled();
    });
  });

  describe('auth token', () => {
    it('adds the bearer token to requests when configured', async () => {
      const client = makeClient();
      client.setAuthToken('token-123');
      const resp = mockJsonResponse({data: null});
      (global.fetch as jest.Mock).mockResolvedValue(resp);

      await client.get('/secure');

      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringMatching(/\/arc-api\/v1\/secure$/),
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: 'Bearer token-123',
          }),
        }),
      );
    });

    it('merges the bearer token with request override headers', async () => {
      const client = makeClient();
      client.setAuthToken('token-123');
      const resp = mockJsonResponse({data: null});
      (global.fetch as jest.Mock).mockResolvedValue(resp);

      await client.put(
        '/secure',
        {name: 'test'},
        {headers: {'X-Custom-Header': 'custom-value'}},
      );

      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringMatching(/\/arc-api\/v1\/secure$/),
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: 'Bearer token-123',
            'Content-Type': 'application/json',
            'X-Custom-Header': 'custom-value',
          }),
        }),
      );
    });

    it('does not add the bearer token when auth is skipped', async () => {
      const client = makeClient();
      client.setAuthToken('token-123');
      const resp = mockJsonResponse({data: null});
      (global.fetch as jest.Mock).mockResolvedValue(resp);

      await client.post(
        '/auth/register',
        {clientName: 'audioreach-creator-ui'},
        {skipAuth: true},
      );

      const [, options] = (global.fetch as jest.Mock).mock.calls[0];
      expect(options.headers).toEqual({
        'Content-Type': 'application/json',
      });
    });

    it('preserves the bearer token after a backend connection failure', async () => {
      const client = makeClient({maxRetries: 0});
      client.setAuthToken('token-123');
      (global.fetch as jest.Mock).mockRejectedValueOnce(
        new Error('ECONNREFUSED'),
      );

      await client.get('/unreachable');

      const resp = mockJsonResponse({data: null});
      (global.fetch as jest.Mock).mockResolvedValue(resp);

      await client.get('/after-failure');

      const [, options] = (global.fetch as jest.Mock).mock.calls[1];
      expect(options.headers).toEqual({
        Authorization: 'Bearer token-123',
      });
    });

    it('clears the bearer token when explicitly requested', async () => {
      const client = makeClient();
      client.setAuthToken('token-123');
      client.clearAuthToken();
      const resp = mockJsonResponse({data: null});
      (global.fetch as jest.Mock).mockResolvedValue(resp);

      await client.get('/after-clear');

      const [, options] = (global.fetch as jest.Mock).mock.calls[0];
      expect(options.headers).toBeUndefined();
    });
  });
});
