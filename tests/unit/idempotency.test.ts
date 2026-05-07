import { describe, expect, it } from 'vitest';
import { IdempotencyStore } from '../../src/shared/idempotency.js';

describe('IdempotencyStore', () => {
  it('returns true on first key, false on duplicate', () => {
    const store = new IdempotencyStore();
    expect(store.recordIfNew('a')).toBe(true);
    expect(store.recordIfNew('a')).toBe(false);
  });

  it('treats different keys independently', () => {
    const store = new IdempotencyStore();
    expect(store.recordIfNew('a')).toBe(true);
    expect(store.recordIfNew('b')).toBe(true);
    expect(store.recordIfNew('a')).toBe(false);
  });

  it('expires entries after TTL', () => {
    const store = new IdempotencyStore(100);
    expect(store.recordIfNew('a', 1_000)).toBe(true);
    expect(store.recordIfNew('a', 1_050)).toBe(false);
    expect(store.recordIfNew('a', 1_200)).toBe(true);
  });
});
