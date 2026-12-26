import http from 'node:http';
import crypto from 'node:crypto';
import type { ServerResponse } from 'node:http';
import { describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../src/config.ts';
import { seedDatabase } from '../src/db/seed.ts';
import { requireDemoPassword } from '../src/db/demo-password.ts';
import { buildApp } from '../src/server.ts';
import { SseBroadcaster } from '../src/services/sse.ts';

function makeFakeResponse(overrides: {
  writableEnded?: boolean;
  destroyed?: boolean;
  throwOnEnd?: boolean;
} = {}) {
  const end = vi.fn(() => {
    if (overrides.throwOnEnd) {
      throw new Error('socket already closed');
    }
  });
  const write = vi.fn();
  return {
    res: {
      writableEnded: overrides.writableEnded ?? false,
      destroyed: overrides.destroyed ?? false,
      end,
      write
    } as unknown as ServerResponse,
    end,
    write
  };
}

describe('SseBroadcaster graceful cleanup (Slice 1)', () => {
  it('closeAll ends open SSE responses, invokes onClose cleanup once, clears registry, and is idempotent', () => {
    const sse = new SseBroadcaster();
    const r1 = makeFakeResponse();
    const r2 = makeFakeResponse();
    const onClose1 = vi.fn();
    const onClose2 = vi.fn();

    sse.add({ id: 'c1', userId: 'u1', role: 'operations_room_operator', hotelId: null, groupIds: [], res: r1.res, onClose: onClose1 });
    sse.add({ id: 'c2', userId: 'u2', role: 'group_supervisor', hotelId: null, groupIds: ['G-1'], res: r2.res, onClose: onClose2 });
    expect(sse.size()).toBe(2);

    sse.closeAll();

    expect(sse.size()).toBe(0);
    expect(onClose1).toHaveBeenCalledTimes(1);
    expect(onClose2).toHaveBeenCalledTimes(1);
    expect(r1.end).toHaveBeenCalledTimes(1);
    expect(r2.end).toHaveBeenCalledTimes(1);

    // Idempotent repeat call
    sse.closeAll();
    expect(sse.size()).toBe(0);
    expect(onClose1).toHaveBeenCalledTimes(1);
    expect(onClose2).toHaveBeenCalledTimes(1);
    expect(r1.end).toHaveBeenCalledTimes(1);
    expect(r2.end).toHaveBeenCalledTimes(1);
  });

  it('safely skips already-ended/destroyed responses and isolates errors thrown during end()', () => {
    const sse = new SseBroadcaster();
    const ended = makeFakeResponse({ writableEnded: true });
    const destroyed = makeFakeResponse({ destroyed: true });
    const throwing = makeFakeResponse({ throwOnEnd: true });
    const healthy = makeFakeResponse();
    const onCloseHealthy = vi.fn();

    sse.add({ id: 'e', userId: 'u1', role: 'operations_room_operator', hotelId: null, groupIds: [], res: ended.res });
    sse.add({ id: 'd', userId: 'u2', role: 'operations_room_operator', hotelId: null, groupIds: [], res: destroyed.res });
    sse.add({ id: 't', userId: 'u3', role: 'operations_room_operator', hotelId: null, groupIds: [], res: throwing.res });
    sse.add({ id: 'h', userId: 'u4', role: 'operations_room_operator', hotelId: null, groupIds: [], res: healthy.res, onClose: onCloseHealthy });

    expect(() => sse.closeAll()).not.toThrow();
    expect(sse.size()).toBe(0);
    expect(ended.end).not.toHaveBeenCalled();
    expect(destroyed.end).not.toHaveBeenCalled();
    expect(throwing.end).toHaveBeenCalledTimes(1);
    expect(healthy.end).toHaveBeenCalledTimes(1);
    expect(onCloseHealthy).toHaveBeenCalledTimes(1);
  });

  it('remove invokes onClose once and is idempotent', () => {
    const sse = new SseBroadcaster();
    const r = makeFakeResponse();
    const onClose = vi.fn();
    sse.add({ id: 'c1', userId: 'u1', role: 'operations_room_operator', hotelId: null, groupIds: [], res: r.res, onClose });

    sse.remove('c1');
    sse.remove('c1');

    expect(sse.size()).toBe(0);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

function httpLogin(port: number, username: string, password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify({ username, password });
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: '/api/v1/auth/login',
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(payload)
        }
      },
      (res) => {
        res.resume();
        res.on('end', () => {
          const setCookie = res.headers['set-cookie'];
          if (!setCookie || setCookie.length === 0) {
            return reject(new Error(`Login failed with status ${res.statusCode}`));
          }
          resolve(setCookie[0].split(';')[0]);
        });
      }
    );
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

describe('Server graceful shutdown with live SSE /api/v1/stream (Slice 2)', () => {
  it('closes active SSE streams promptly during instance.close(), preserves clock_tick contract, and is idempotent', { timeout: 4000 }, async () => {
    const config: AppConfig = {
      port: 0,
      host: '127.0.0.1',
      dbPath: ':memory:',
      jwtSecret: crypto.randomBytes(32).toString('hex'),
      fieldEncKey: crypto.randomBytes(32),
      cookieSecure: false,
      mapDir: 'D:\\nonexistent-map-dir-for-test'
    };
    const instance = await buildApp(config, { startClockInterval: true });
    seedDatabase(instance.db, config.fieldEncKey);

    await instance.app.listen({ port: 0, host: '127.0.0.1' });
    const addr = instance.app.server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Expected TCP address');
    }
    const cookie = await httpLogin(addr.port, 'ops', requireDemoPassword());

    let streamEnded = false;
    let firstChunk = '';

    await new Promise<void>((resolve, reject) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port: addr.port,
          path: '/api/v1/stream',
          method: 'GET',
          headers: { cookie }
        },
        (res) => {
          if (res.statusCode !== 200 || !String(res.headers['content-type'] ?? '').includes('text/event-stream')) {
            return reject(new Error(`Unexpected SSE response: ${res.statusCode} ${res.headers['content-type']}`));
          }
          res.once('data', (chunk: Buffer) => {
            firstChunk = chunk.toString('utf8');
            resolve();
          });
          res.on('end', () => {
            streamEnded = true;
          });
          res.on('close', () => {
            streamEnded = true;
          });
        }
      );
      req.on('error', () => {
        streamEnded = true;
      });
      req.end();
    });

    expect(firstChunk).toContain('event: clock_tick');
    expect(instance.ctx.sse.size()).toBe(1);

    // Must close promptly while SSE client is still connected (no hanging)
    await instance.close();
    expect(instance.ctx.sse.size()).toBe(0);

    // Give stream socket a tick to observe EOF/close
    await new Promise((r) => setTimeout(r, 50));
    expect(streamEnded).toBe(true);

    // Idempotent repeat close
    await expect(instance.close()).resolves.toBeUndefined();
  });
});
