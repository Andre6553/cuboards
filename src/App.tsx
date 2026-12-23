import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppBrandBar } from './components/AppBrandBar';
import { AccessBlockedScreen } from './components/AccessBlockedScreen';
import { AuthScreen } from './components/AuthScreen';
import { Dashboard } from './components/Dashboard';
import { JobEditor } from './components/JobEditor';
import type { Job } from './types';
import { AuthProvider, useAuth } from './context/AuthContext';
import { formatAccessExpiryLabels } from './lib/accessTypes';
import {
  applyCatalogToAllJobs,
  catalogFingerprint,
  catalogJobSyncFingerprint,
  loadMaterialCatalog,
  mergeEdgingAddOnly,
  mergeIntoMaterialCatalog,
  mergeMaterialsAddOnly,
  pushBoardCatalogToAllJobs,
  pushEdgingToAllJobs,
} from './lib/materialCatalog';
import {
  fetchPendingCommunityMaterials,
  markCommunityMaterialsSeen,
  type CommunityMaterialOffer,
} from './lib/communityMaterials';
import { CommunityMaterialPrompt } from './components/CommunityMaterialPrompt';
import { DEFAULT_SETTINGS } from './lib/constants';
import { isSupabaseConfigured } from './lib/supabaseClient';
import {
  flushCloudJobQueue,
  getCloudJobQueueSnapshot,
  setCloudQueueDrainedListener,
  setCloudRemoteNewerListener,
  setCloudSaveStatusListener,
  startCloudJobQueue,
  stopCloudJobQueue,
  type CloudSaveStatus,
} from './lib/cloudJobQueue';
import {
  mergeJobLists,
  scheduleDeleteCloudJob,
  schedulePushJobs,
  schedulePushUserPrefs,
  notifyCloudSaved,
  setCloudSaveListener,
  setCloudSyncUserId,
  syncAccountWithCloud,
} from './lib/jobCloudSync';
import { isLocalPendingJobDelete, markLocalPendingJobDelete } from './lib/localPendingJobDeletes';
import { setUserDataScope } from './lib/userDataScope';
import { getLastCloudSyncIso, recordCloudSync } from './lib/backupReminder';
import { saveDefaultsAcrossJobs } from './lib/priceList';
import { isJobOrderLocked, migrateJob, saveJobs, setJobOrderLocked, upsertJob } from './lib/storage';
import './App.css';

function MissingSupabaseConfig() {
  return (
    <div className="auth-screen">
      <div className="auth-card">
        <h1 className="auth-title">Supabase not configured</h1>
        <p className="auth-sub">
          Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> to{' '}
          <code>.env</code> (and Vercel env vars for production), then restart the dev server.
        </p>
      </div>
    </div>
  );
}

function CuboardsApp() {
  const { access, signOut, session } = useAuth();
  const userId = session?.user?.id ?? null;
  const [jobs, setJobs] = useState<Job[]>([]);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [cloudSyncState, setCloudSyncState] = useState<CloudSaveStatus>('idle');
  const [cloudPendingCount, setCloudPendingCount] = useState(0);
  const [manualCloudSync, setManualCloudSync] = useState(false);
  const [lastCloudSyncIso, setLastCloudSyncIso] = useState<string | null>(() => getLastCloudSyncIso());
  const [communityQueue, setCommunityQueue] = useState<CommunityMaterialOffer[]>([]);
  const jobsRef = useRef(jobs);
  const manualCloudSyncRef = useRef(false);

  useEffect(() => {
    jobsRef.current = jobs;
  }, [jobs]);

  useEffect(() => {
    manualCloudSyncRef.current = manualCloudSync;
  }, [manualCloudSync]);

  const resetLocalSessionState = useCallback(() => {
    setJobs([]);
    setActiveJobId(null);
    setCommunityQueue([]);
  }, []);

  useEffect(() => {
    setCloudSaveListener(() => setLastCloudSyncIso(getLastCloudSyncIso()));
    setCloudQueueDrainedListener(() => {
      notifyCloudSaved();
      setLastCloudSyncIso(getLastCloudSyncIso());
      setCloudPendingCount(0);
    });
    setCloudSaveStatusListener((status) => {
      if (!manualCloudSyncRef.current) setCloudSyncState(status);
    });
    setCloudRemoteNewerListener((remoteJob) => {
      if (isLocalPendingJobDelete(remoteJob.id)) return;
      const merged = mergeJobLists(jobsRef.current, [migrateJob(remoteJob)]);
      saveJobs(merged);
      setJobs(merged);
    });
    return () => {
      setCloudSaveListener(null);
      setCloudQueueDrainedListener(null);
      setCloudSaveStatusListener(null);
      setCloudRemoteNewerListener(null);
    };
  }, []);

  useEffect(() => {
    if (!userId) {
      queueMicrotask(() => setCloudPendingCount(0));
      return;
    }
    let cancelled = false;
    const refreshPending = () => {
      void getCloudJobQueueSnapshot(userId).then((ops) => {
        if (!cancelled) setCloudPendingCount(ops.length);
      });
    };
    refreshPending();
    const id = window.setInterval(refreshPending, 1500);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [userId, cloudSyncState]);

  const refreshCommunityQueue = useCallback(async () => {
    const pending = await fetchPendingCommunityMaterials();
    setCommunityQueue(pending);
    return pending;
  }, []);

  useEffect(() => {
    const onRefreshCommunity = () => void refreshCommunityQueue();
    window.addEventListener('cuboards-refresh-community-queue', onRefreshCommunity);
    return () => window.removeEventListener('cuboards-refresh-community-queue', onRefreshCommunity);
  }, [refreshCommunityQueue]);

  const runCloudSync = useCallback(async () => {
    if (!userId) return;
    setManualCloudSync(true);
    setCloudSyncState('syncing');
    try {
      saveJobs(jobsRef.current);
      await flushCloudJobQueue();
      const merged = await syncAccountWithCloud(userId);
      saveJobs(merged);
      setJobs(merged);
      await flushCloudJobQueue();
      recordCloudSync();
      setLastCloudSyncIso(getLastCloudSyncIso());
      await refreshCommunityQueue();
      setCloudSyncState('idle');
    } catch (e) {
      console.error('cloud sync', e);
      setCloudSyncState('error');
    } finally {
      setManualCloudSync(false);
    }
  }, [userId, refreshCommunityQueue]);

  const handleCommunityResolved = useCallback(
    async (added: boolean) => {
      if (added) {
        const catalog = loadMaterialCatalog();
        if (catalog) {
          const updated = applyCatalogToAllJobs(jobsRef.current, catalog);
          saveJobs(updated);
          setJobs(updated);
        }
        schedulePushUserPrefs();
      }
      const pending = await fetchPendingCommunityMaterials();
      setCommunityQueue(pending);
      if (pending.length === 0) {
        await markCommunityMaterialsSeen();
      }
    },
    [],
  );

  useEffect(() => {
    if (!userId) {
      setUserDataScope(null);
      setCloudSyncUserId(null);
      queueMicrotask(resetLocalSessionState);
      return;
    }

    setUserDataScope(userId);
    setCloudSyncUserId(userId);
    startCloudJobQueue(userId);
    queueMicrotask(resetLocalSessionState);
    queueMicrotask(() => void runCloudSync());
    return () => stopCloudJobQueue();
  }, [userId, runCloudSync, resetLocalSessionState]);

  const persist = useCallback(
    (next: Job[]) => {
      const prev = jobsRef.current;
      if (userId) {
        for (const p of prev) {
          if (!next.some((n) => n.id === p.id)) {
            markLocalPendingJobDelete(p.id);
            const deletedAt = new Date().toISOString();
            void scheduleDeleteCloudJob(userId, { ...p, updatedAt: deletedAt });
          }
        }
        const changed = next.filter((n) => {
          const p = prev.find((j) => j.id === n.id);
          return !p || p.updatedAt !== n.updatedAt;
        });
        if (changed.length > 0) {
          schedulePushJobs(userId, changed);
        }
      }
      setJobs(next);
      saveJobs(next);
    },
    [userId],
  );

  const handleToggleOrderLock = useCallback(
    (jobId: string, locked: boolean) => {
      persist(setJobOrderLocked(jobsRef.current, jobId, locked));
    },
    [persist],
  );

  const handleSyncBoardMaterialsToAllJobs = useCallback((): { updatedCount: number; totalJobs: number } => {
    const source = activeJobId ? jobsRef.current.find((j) => j.id === activeJobId) : undefined;
    const totalJobs = jobsRef.current.length;
    if (!source || isJobOrderLocked(source)) return { updatedCount: 0, totalJobs };
    const { jobs: synced, updatedCount } = pushBoardCatalogToAllJobs(
      jobsRef.current,
      source.materials,
      source.edgingMaterials,
    );
    schedulePushUserPrefs();
    persist(synced.map((j) => migrateJob(j)));
    return { updatedCount, totalJobs };
  }, [activeJobId, persist]);

  const handleSyncEdgingToAllJobs = useCallback((): { updatedCount: number; totalJobs: number } => {
    const source = activeJobId ? jobsRef.current.find((j) => j.id === activeJobId) : undefined;
    const totalJobs = jobsRef.current.length;
    if (!source || isJobOrderLocked(source)) return { updatedCount: 0, totalJobs };
    const { jobs: synced, updatedCount } = pushEdgingToAllJobs(jobsRef.current, source.edgingMaterials);
    schedulePushUserPrefs();
    persist(synced.map((j) => migrateJob(j)));
    return { updatedCount, totalJobs };
  }, [activeJobId, persist]);

  const handleSaveDefaultsAcrossJobs = useCallback(
    (sourceJob: Job): Job[] => {
      if (isJobOrderLocked(sourceJob)) return jobsRef.current;
      const { jobs: next } = saveDefaultsAcrossJobs(jobsRef.current, sourceJob);
      const migrated = next.map((j) => migrateJob(j));
      persist(migrated);
      return migrated;
    },
    [persist],
  );

  const handleJobChange = (job: Job) => {
    const prev = jobs.find((j) => j.id === job.id);
    if (prev && isJobOrderLocked(prev)) return;
    const catalogFullChanged =
      !prev ||
      catalogFingerprint(prev.materials, prev.edgingMaterials) !==
        catalogFingerprint(job.materials, job.edgingMaterials);
    const catalogStructureChanged =
      !prev ||
      catalogJobSyncFingerprint(prev.materials, prev.edgingMaterials) !==
        catalogJobSyncFingerprint(job.materials, job.edgingMaterials);

    if (catalogStructureChanged) {
      mergeIntoMaterialCatalog(job.materials, job.edgingMaterials);
      schedulePushUserPrefs();
      const additionMaterials = job.materials.map((m) => ({ ...m }));
      const additionEdging = job.edgingMaterials.map((e) => ({ ...e }));
      const withUpdated = upsertJob(jobs, job);
      persist(
        withUpdated.map((j) =>
          migrateJob({
            ...j,
            materials:
              j.id === job.id
                ? j.materials
                : mergeMaterialsAddOnly(j.materials ?? [], additionMaterials),
            edgingMaterials:
              j.id === job.id
                ? j.edgingMaterials
                : mergeEdgingAddOnly(j.edgingMaterials ?? [], additionEdging),
          }),
        ),
      );
      return;
    }

    if (catalogFullChanged) {
      mergeIntoMaterialCatalog(job.materials, job.edgingMaterials);
      schedulePushUserPrefs();
    }

    persist(upsertJob(jobs, job));
  };

  const activeJob = jobs.find((j) => j.id === activeJobId);

  const expiryLabels = formatAccessExpiryLabels(access);

  return (
    <div className="app-shell">
      <AppBrandBar
        homeEnabled={Boolean(activeJob)}
        onHome={() => setActiveJobId(null)}
        contextLabel={activeJob ? activeJob.client.name || 'Untitled job' : undefined}
        accountEmail={access.email}
        trialLabel={expiryLabels?.full}
        trialLabelCompact={expiryLabels?.compact}
        onSignOut={() => void signOut()}
      />
      <div className="app">
        {activeJob ? (
          <JobEditor
            job={activeJob}
            onChange={handleJobChange}
            onBack={() => setActiveJobId(null)}
            onToggleOrderLock={(locked) => handleToggleOrderLock(activeJob.id, locked)}
            onPrefsSaved={() => schedulePushUserPrefs()}
            onSaveDefaultsAcrossJobs={handleSaveDefaultsAcrossJobs}
            totalJobCount={jobs.length}
            onSyncBoardMaterialsToAllJobs={handleSyncBoardMaterialsToAllJobs}
            onSyncEdgingToAllJobs={handleSyncEdgingToAllJobs}
          />
        ) : (
          <Dashboard
            jobs={jobs}
            cloudSyncState={cloudSyncState}
            cloudPendingCount={cloudPendingCount}
            lastCloudSyncIso={lastCloudSyncIso}
            onOpen={setActiveJobId}
            onJobsChange={persist}
            onSyncNow={() => void runCloudSync()}
            userId={userId}
          />
        )}
      </div>
      {communityQueue.length > 0 ? (
        <CommunityMaterialPrompt
          queue={communityQueue}
          settings={activeJob?.settings ?? DEFAULT_SETTINGS}
          onResolved={(added) => void handleCommunityResolved(added)}
        />
      ) : null}
    </div>
  );
}

function AppGate() {
  const { loading, session, access, refreshAccess, passwordRecoveryPending } = useAuth();

  useEffect(() => {
    if (!session) return;
    const params = new URLSearchParams(window.location.search);
    let fromPayfast = params.get('subscription') === 'success';
    try {
      if (sessionStorage.getItem('cuboards_payfast_return') === 'success') {
        sessionStorage.removeItem('cuboards_payfast_return');
        fromPayfast = true;
      }
    } catch {
      /* ignore */
    }
    if (fromPayfast) void refreshAccess();
  }, [session, refreshAccess]);

  if (loading) {
    return (
      <div className="auth-screen">
        <p className="auth-sub">Loading…</p>
      </div>
    );
  }

  if (!session || passwordRecoveryPending) {
    return <AuthScreen />;
  }

  if (access.access_status === 'pending' && !access.has_access) {
    return (
      <div className="auth-screen">
        <div className="auth-card">
          <h1 className="auth-title">Setting up your trial…</h1>
          <p className="auth-sub">
            We are activating your 30-day use trial. This usually takes a moment after you confirm
            your email.
          </p>
          <button type="button" className="auth-submit" onClick={() => void refreshAccess()}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (!access.has_access) {
    return <AccessBlockedScreen />;
  }

  return <CuboardsApp />;
}

function App() {
  if (!isSupabaseConfigured()) {
    return (
      <>
        <MissingSupabaseConfig />
        <Analytics />
        <SpeedInsights />
      </>
    );
  }

  return (
    <>
      <AuthProvider>
        <AppGate />
      </AuthProvider>
      <Analytics />
      <SpeedInsights />
    </>
  );
}

export default App;
