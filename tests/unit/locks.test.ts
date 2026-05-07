import { describe, expect, it } from 'vitest';
import { KeyedMutex } from '../../src/shared/locks.js';

describe('KeyedMutex', () => {
  it('serializes operations under the same key', async () => {
    const mutex = new KeyedMutex();
    const order: string[] = [];
    const slow = mutex.run('k', async () => {
      await new Promise((r) => setTimeout(r, 30));
      order.push('slow');
    });
    const fast = mutex.run('k', async () => {
      order.push('fast');
    });
    await Promise.all([slow, fast]);
    expect(order).toEqual(['slow', 'fast']);
  });

  it('runs different keys concurrently', async () => {
    const mutex = new KeyedMutex();
    const start = Date.now();
    const a = mutex.run('a', async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    const b = mutex.run('b', async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    await Promise.all([a, b]);
    expect(Date.now() - start).toBeLessThan(120);
  });

  it('releases the lock when fn throws', async () => {
    const mutex = new KeyedMutex();
    await expect(
      mutex.run('k', async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    const result = await mutex.run('k', async () => 'ok');
    expect(result).toBe('ok');
  });
});
