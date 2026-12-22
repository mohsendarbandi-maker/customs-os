const STORAGE_PREFIX = 'customs-os:owner-runtime-flag:bill-of-lading-autolabel:';

export function ownerBillOfLadingFlagKey(userId: string): string {
  return STORAGE_PREFIX + userId;
}

export function readOwnerBillOfLadingFlag(storage: Pick<Storage, 'getItem'>, userId: string): boolean {
  if (!userId) return false;
  try {
    return storage.getItem(ownerBillOfLadingFlagKey(userId)) === 'true';
  } catch {
    return false;
  }
}

export function writeOwnerBillOfLadingFlag(
  storage: Pick<Storage, 'setItem' | 'removeItem'>,
  userId: string,
  enabled: boolean,
): void {
  if (!userId) return;
  try {
    if (enabled) storage.setItem(ownerBillOfLadingFlagKey(userId), 'true');
    else storage.removeItem(ownerBillOfLadingFlagKey(userId));
  } catch {
    // Storage can be unavailable in private/restricted browsing contexts.
  }
}
