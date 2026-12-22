import { describe, expect, it } from 'vitest';
import {
  ownerBillOfLadingFlagKey,
  readOwnerBillOfLadingFlag,
  writeOwnerBillOfLadingFlag,
} from './ownerBillOfLadingRuntimeFlag';

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

describe('owner-scoped bill-of-lading runtime flag', () => {
  it('is off by default and isolated per user', () => {
    const local = storage();
    expect(readOwnerBillOfLadingFlag(local, 'owner-a')).toBe(false);
    writeOwnerBillOfLadingFlag(local, 'owner-a', true);
    expect(readOwnerBillOfLadingFlag(local, 'owner-a')).toBe(true);
    expect(readOwnerBillOfLadingFlag(local, 'owner-b')).toBe(false);
  });

  it('removes the saved override when disabled', () => {
    const local = storage();
    writeOwnerBillOfLadingFlag(local, 'owner-a', true);
    writeOwnerBillOfLadingFlag(local, 'owner-a', false);
    expect(local.getItem(ownerBillOfLadingFlagKey('owner-a'))).toBeNull();
    expect(readOwnerBillOfLadingFlag(local, 'owner-a')).toBe(false);
  });

  it('does not read or write a missing user identity', () => {
    const local = storage();
    writeOwnerBillOfLadingFlag(local, '', true);
    expect(readOwnerBillOfLadingFlag(local, '')).toBe(false);
    expect(local.getItem(ownerBillOfLadingFlagKey(''))).toBeNull();
  });

  it('fails closed when browser storage is unavailable', () => {
    const blocked = {
      getItem: () => { throw new Error('Storage unavailable'); },
      setItem: () => { throw new Error('Storage unavailable'); },
      removeItem: () => { throw new Error('Storage unavailable'); },
    };
    expect(readOwnerBillOfLadingFlag(blocked, 'owner-a')).toBe(false);
    expect(() => writeOwnerBillOfLadingFlag(blocked, 'owner-a', true)).not.toThrow();
  });
});
