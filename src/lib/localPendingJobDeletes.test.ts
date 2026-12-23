import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearLocalPendingJobDelete,
  isLocalPendingJobDelete,
  loadLocalPendingJobDeletes,
  markLocalPendingJobDelete,
} from './localPendingJobDeletes';
import { setUserDataScope } from './userDataScope';

describe('localPendingJobDeletes', () => {
  beforeEach(() => {
    setUserDataScope('user-1');
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
      clear: () => store.clear(),
    });
  });

  it('marks and clears pending delete ids', () => {
    expect(loadLocalPendingJobDeletes().size).toBe(0);
    markLocalPendingJobDelete('job-a');
    expect(isLocalPendingJobDelete('job-a')).toBe(true);
    expect(loadLocalPendingJobDeletes()).toEqual(new Set(['job-a']));
    clearLocalPendingJobDelete('job-a');
    expect(isLocalPendingJobDelete('job-a')).toBe(false);
    expect(loadLocalPendingJobDeletes().size).toBe(0);
  });
});