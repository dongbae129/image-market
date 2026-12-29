/** @jest-environment node */

import { randomUUID } from 'node:crypto';
import { createMapSessionStore, type SessionStore } from './sessionStore';

function sessionStoreContract(create: (now: () => number) => SessionStore) {
  let store: SessionStore;
  let time: number;
  const first = {
    familyId: randomUUID(),
    userId: '42',
    sessionVersion: 2,
    jti: 'first',
    exp: 120
  };
  const next = { jti: 'second', exp: 180 };
  const second = { ...first, ...next };
  const third = { ...first, jti: 'third', exp: 200 };

  beforeEach(async () => {
    time = 60_000;
    store = create(() => time);
    await store.create(first);
  });

  test('creation cannot overwrite a login or transfer it to another account or version', async () => {
    await expect(store.create(second)).rejects.toThrow();
    for (const changes of [{ userId: '1' }, { sessionVersion: 3 }]) {
      const other = { ...first, ...changes };
      expect(await store.check(other)).toBe('invalid');
      expect(await store.rotate(other, next)).toBe('invalid');
    }
    expect(await store.check(first)).toBe('active');
  });

  test('only the winning replacement becomes active, even after a late request', async () => {
    const candidates = Array.from({ length: 12 }, (_, i) => ({
      ...next,
      jti: String(i)
    }));
    const results = await Promise.all(
      candidates.map((candidate) => store.rotate(first, candidate))
    );
    expect(results.filter((r) => r === 'rotated')).toHaveLength(1);
    expect(results.filter((r) => r === 'duplicate')).toHaveLength(11);
    const winner = { ...first, ...candidates[results.indexOf('rotated')] };
    expect(await store.check(winner)).toBe('active');
    expect(await store.rotate(winner, third)).toBe('rotated');
    time += 14_999;
    expect(await store.rotate(first, next)).toBe('duplicate');
    expect(await store.check(third)).toBe('active');
  });

  test('checking reuse is read-only, replay revokes just that login', async () => {
    const device = { ...first, familyId: randomUUID(), jti: 'device' };
    await store.create(device);
    await store.rotate(first, next);
    time += 15_000;
    expect(await store.check(first)).toBe('reused');
    expect(await store.check(second)).toBe('active');
    expect(await store.rotate(first, third)).toBe('reused');
    expect(await store.rotate(second, third)).toBe('revoked');
    expect(await store.rotate(device, next)).toBe('rotated');
  });

  test('logout wins in either order and cannot be undone by rotation', async () => {
    await store.rotate(first, next);
    await store.revoke(first.familyId);
    await store.revoke(first.familyId);
    expect(await store.check(second)).toBe('revoked');
    expect(await store.rotate(second, third)).toBe('revoked');
    expect(await store.rotate(first, next)).toBe('revoked');
  });

  test('rotation extends expiration without letting an expired ancestor revoke it', async () => {
    await store.rotate(first, next);
    time = 120_000;
    expect(await store.rotate(first, third)).toBe('expired');
    expect(await store.check(second)).toBe('active');
    time = 180_000;
    expect(await store.check(second)).toBe('expired');
    expect(await store.rotate(second, third)).toBe('expired');
  });

  test('a missing session cannot be recreated by a refresh', async () => {
    const unknown = { ...first, familyId: randomUUID() };
    expect(await store.rotate(unknown, next)).toBe('missing');
    expect(await store.check(unknown)).toBe('missing');
  });
}

describe('Map refresh sessions', () =>
  sessionStoreContract(createMapSessionStore));
