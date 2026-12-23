import { requireUserDataScope } from './userDataScope';

function storageKey(): string {
  return `cuboards_pending_job_deletes_${requireUserDataScope()}`;
}

/** Job ids removed locally; hidden from cloud merge until server delete succeeds. */
export function loadLocalPendingJobDeletes(): Set<string> {
  try {
    const raw = localStorage.getItem(storageKey());
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((id): id is string => typeof id === 'string' && id.length > 0));
  } catch {
    return new Set();
  }
}

export function markLocalPendingJobDelete(jobId: string): void {
  const set = loadLocalPendingJobDeletes();
  set.add(jobId);
  localStorage.setItem(storageKey(), JSON.stringify([...set]));
}

export function clearLocalPendingJobDelete(jobId: string): void {
  const set = loadLocalPendingJobDeletes();
  if (!set.delete(jobId)) return;
  if (set.size === 0) localStorage.removeItem(storageKey());
  else localStorage.setItem(storageKey(), JSON.stringify([...set]));
}

export function isLocalPendingJobDelete(jobId: string): boolean {
  return loadLocalPendingJobDeletes().has(jobId);
}