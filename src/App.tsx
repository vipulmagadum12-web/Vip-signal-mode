import { KeyRound, Lock, LogOut, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessKeyLogin } from './components/AccessKeyLogin';
import { AdminDashboard } from './components/AdminDashboard';
import { AdminLogin } from './components/AdminLogin';
import { HeaderBanner } from './components/HeaderBanner';
import type { SettledRoundItem } from './components/RecentHistoryCard';
import { UnifiedSignalCard } from './components/UnifiedSignalCard';
import {
  MIN_VERIFIED_HISTORY,
  VIP_MODEL_NAME,
  WINGO_HISTORY_API_URL,
  WINGO_ISSUE_API_URL,
  computeCountdownState,
  fetchPaginatedWinGoHistory,
  parseWinGoApiPayload,
  type CountdownState,
  type HistoryFetchDiagnostics,
  type ResultFrequencyAnalysis,
  type SignalSide,
  type WinGoDrawItem,
} from './engine/predictionEngine';
import {
  formatShortDateTime,
  type AccessKeyRecord,
  type AdminAuthStatus,
  type AdminOverviewResponse,
  type KeyAuditLogRecord,
  type PublicKeySummary,
} from './types/access';

interface SignalApiSnapshot {
  connected: boolean;
  sourceMode: 'server' | 'client-relay' | 'unavailable';
  needsClientRelay: boolean;
  errorMessage: string | null;
  serverTimeMs: number;
  roundEndTimeMs: number | null;
  isResultDelayed: boolean;
  delayedPeriod: string | null;
  sessionStartedAt: number;
  model: string;
  signalStatus: 'OK' | 'INSUFFICIENT_DATA' | 'UNAVAILABLE';
  signalMessage: string | null;
  verifiedCount: number;
  requiredCount: number;
  currentPeriod: string | null;
  currentSignal: SignalSide | null;
  suggestedNumbers: number[];
  disclaimer: string;
  lockedAt: number | null;
  history: SettledRoundItem[];
  resultAnalysis?: ResultFrequencyAnalysis;
}

type ViewMode = 'signal' | 'admin';

const PAGINATION_PROBE_INTERVAL_MS = 60_000;

export default function App() {
  // Access & Admin Session State (HttpOnly cookies + in-memory token headers only, never localStorage)
  const [authChecking, setAuthChecking] = useState(true);
  const [userAuthorized, setUserAuthorized] = useState(false);
  const [keySummary, setKeySummary] = useState<PublicKeySummary | null>(null);
  const [accessExternalError, setAccessExternalError] = useState<string | null>(null);
  const [adminStatus, setAdminStatus] = useState<AdminAuthStatus>({
    authenticated: false,
    envConfigured: false,
    needsClaim: false,
  });
  const [viewMode, setViewMode] = useState<ViewMode>(() =>
    window.location.hash === '#admin' ? 'admin' : 'signal',
  );

  const userTokenRef = useRef<string | null>(null);
  const adminTokenRef = useRef<string | null>(null);

  // Signal Engine State
  const [snapshot, setSnapshot] = useState<SignalApiSnapshot | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [countdown, setCountdown] = useState<CountdownState>(() => computeCountdownState());
  const [openedPeriod, setOpenedPeriod] = useState<string | null>(() => {
    try {
      const saved = window.sessionStorage.getItem('vip_ui_opened_period');
      return saved && /^\d+$/.test(saved) ? saved : null;
    } catch {
      return null;
    }
  });
  const busyRef = useRef(false);
  const lastPaginationProbeAtRef = useRef(0);
  const rolloverTriggeredForRef = useRef<string | null>(null);

  const buildApiHeaders = useCallback(
    (kind: 'user' | 'admin', extra: Record<string, string> = {}) => {
      const headers: Record<string, string> = {
        'X-Requested-With': 'VIPSignalClient',
        ...extra,
      };
      if (kind === 'user' && userTokenRef.current) {
        headers['X-User-Token'] = userTokenRef.current;
      }
      if (kind === 'admin' && adminTokenRef.current) {
        headers['X-Admin-Token'] = adminTokenRef.current;
      }
      // Admin session also grants live signal inspection access
      if (kind === 'user' && !userTokenRef.current && adminTokenRef.current) {
        headers['X-Admin-Token'] = adminTokenRef.current;
      }
      return headers;
    },
    [],
  );

  const refreshAccessSession = useCallback(async () => {
    try {
      const res = await fetch('/api/access/session', {
        cache: 'no-store',
        credentials: 'include',
        headers: buildApiHeaders('user'),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        authorized: boolean;
        keySummary: PublicKeySummary | null;
        admin: AdminAuthStatus;
      };
      setUserAuthorized(Boolean(data.authorized));
      setKeySummary(data.keySummary ?? null);
      if (data.admin) {
        setAdminStatus(data.admin);
      }
    } finally {
      setAuthChecking(false);
    }
  }, [buildApiHeaders]);

  useEffect(() => {
    void refreshAccessSession();
  }, [refreshAccessSession]);

  const handleActivateKey = useCallback(
    async (rawKey: string) => {
      setAccessExternalError(null);
      const res = await fetch('/api/access/activate', {
        method: 'POST',
        credentials: 'include',
        headers: buildApiHeaders('user', { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ key: rawKey }),
      });
      const data = (await res.json()) as {
        authorized?: boolean;
        sessionToken?: string;
        keySummary?: PublicKeySummary;
        error?: string;
      };
      if (!res.ok || !data.authorized) {
        throw new Error(data.error ?? 'Unable to activate access key.');
      }
      userTokenRef.current = data.sessionToken ?? null;
      try {
        window.sessionStorage.removeItem('vip_ui_opened_period');
      } catch {
        // Ignore storage errors
      }
      setOpenedPeriod(null);
      setKeySummary(data.keySummary ?? null);
      setUserAuthorized(true);
      setViewMode('signal');
      setIsLoading(true);
    },
    [buildApiHeaders],
  );

  const handleUserLogout = useCallback(async () => {
    try {
      await fetch('/api/access/logout', {
        method: 'POST',
        credentials: 'include',
        headers: buildApiHeaders('user'),
      });
    } finally {
      userTokenRef.current = null;
      try {
        window.sessionStorage.removeItem('vip_ui_opened_period');
      } catch {
        // Ignore storage errors
      }
      setOpenedPeriod(null);
      setUserAuthorized(false);
      setKeySummary(null);
      setSnapshot(null);
    }
  }, [buildApiHeaders]);

  const handleAdminLogin = useCallback(
    async (password: string) => {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        credentials: 'include',
        headers: buildApiHeaders('admin', { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ password }),
      });
      const data = (await res.json()) as AdminAuthStatus & {
        adminToken?: string;
        error?: string;
      };
      if (!res.ok || !data.authenticated) {
        throw new Error(data.error ?? 'Invalid admin password.');
      }
      adminTokenRef.current = data.adminToken ?? null;
      setAdminStatus({
        authenticated: true,
        envConfigured: Boolean(data.envConfigured),
        needsClaim: Boolean(data.needsClaim),
      });
    },
    [buildApiHeaders],
  );

  const handleAdminClaim = useCallback(
    async (password: string) => {
      const res = await fetch('/api/admin/claim', {
        method: 'POST',
        credentials: 'include',
        headers: buildApiHeaders('admin', { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ password }),
      });
      const data = (await res.json()) as AdminAuthStatus & {
        adminToken?: string;
        error?: string;
      };
      if (!res.ok || !data.authenticated) {
        throw new Error(data.error ?? 'Failed to claim admin password.');
      }
      adminTokenRef.current = data.adminToken ?? null;
      setAdminStatus({
        authenticated: true,
        envConfigured: Boolean(data.envConfigured),
        needsClaim: false,
      });
    },
    [buildApiHeaders],
  );

  const handleAdminLogout = useCallback(async () => {
    try {
      await fetch('/api/admin/logout', {
        method: 'POST',
        credentials: 'include',
        headers: buildApiHeaders('admin'),
      });
    } finally {
      adminTokenRef.current = null;
      setAdminStatus((prev) => ({ ...prev, authenticated: false }));
      setViewMode('signal');
      if (window.location.hash === '#admin') {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    }
  }, [buildApiHeaders]);

  const fetchAdminOverview = useCallback(
    async (search: string, status: string): Promise<AdminOverviewResponse> => {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (status && status !== 'ALL') params.set('status', status);
      const res = await fetch(`/api/admin/overview?${params.toString()}`, {
        cache: 'no-store',
        credentials: 'include',
        headers: buildApiHeaders('admin'),
      });
      const data = (await res.json()) as AdminOverviewResponse & { error?: string };
      if (res.status === 401) {
        adminTokenRef.current = null;
        setAdminStatus((prev) => ({ ...prev, authenticated: false }));
        throw new Error('Admin session expired. Please log in again.');
      }
      if (!res.ok) {
        throw new Error(data.error ?? 'Failed to load admin overview.');
      }
      return data;
    },
    [buildApiHeaders],
  );

  const createAdminKeys = useCallback(
    async (payload: {
      customKeys?: string[];
      generateCount?: number;
      prefix?: string;
      validityMs: number;
      label?: string | null;
    }): Promise<AccessKeyRecord[]> => {
      const res = await fetch('/api/admin/keys', {
        method: 'POST',
        credentials: 'include',
        headers: buildApiHeaders('admin', { 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { keys?: AccessKeyRecord[]; error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? 'Failed to create access key(s).');
      }
      return data.keys ?? [];
    },
    [buildApiHeaders],
  );

  const revokeAdminKey = useCallback(
    async (keyId: string): Promise<void> => {
      const res = await fetch(`/api/admin/keys/${encodeURIComponent(keyId)}/revoke`, {
        method: 'POST',
        credentials: 'include',
        headers: buildApiHeaders('admin'),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? 'Failed to revoke key.');
      }
    },
    [buildApiHeaders],
  );

  const toggleAdminKey = useCallback(
    async (keyId: string): Promise<void> => {
      const res = await fetch(`/api/admin/keys/${encodeURIComponent(keyId)}/toggle`, {
        method: 'POST',
        credentials: 'include',
        headers: buildApiHeaders('admin'),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? 'Failed to toggle key status.');
      }
    },
    [buildApiHeaders],
  );

  const deleteAdminKey = useCallback(
    async (keyId: string): Promise<void> => {
      const res = await fetch(`/api/admin/keys/${encodeURIComponent(keyId)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: buildApiHeaders('admin'),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? 'Failed to delete key.');
      }
    },
    [buildApiHeaders],
  );

  const fetchKeyDetails = useCallback(
    async (keyId: string): Promise<{ key: AccessKeyRecord; auditLogs: KeyAuditLogRecord[] }> => {
      const res = await fetch(`/api/admin/keys/${encodeURIComponent(keyId)}/details`, {
        cache: 'no-store',
        credentials: 'include',
        headers: buildApiHeaders('admin'),
      });
      const data = (await res.json()) as {
        key?: AccessKeyRecord;
        auditLogs?: KeyAuditLogRecord[];
        error?: string;
      };
      if (!res.ok || !data.key) {
        throw new Error(data.error ?? 'Failed to load key details.');
      }
      return { key: data.key, auditLogs: data.auditLogs ?? [] };
    },
    [buildApiHeaders],
  );

  const handleUnauthorizedSignal = useCallback(() => {
    userTokenRef.current = null;
    setUserAuthorized(false);
    setKeySummary(null);
    setSnapshot(null);
    setAccessExternalError('Access session expired, revoked, or deactivated.');
  }, []);

  const attemptClientRelay = useCallback(
    async (needBackfill: boolean): Promise<SignalApiSnapshot | null> => {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 8000);
      try {
        let list: WinGoDrawItem[] = [];
        let diagnostics: HistoryFetchDiagnostics | undefined;

        const shouldRunPaginationProbe =
          needBackfill &&
          Date.now() - lastPaginationProbeAtRef.current >= PAGINATION_PROBE_INTERVAL_MS;

        const fetchJson = async (url: string): Promise<unknown> => {
          const res = await fetch(url, { cache: 'no-store', signal: controller.signal });
          if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
          }
          return (await res.json()) as unknown;
        };

        const issuePromise = fetchJson(WINGO_ISSUE_API_URL).catch(() => null);

        if (shouldRunPaginationProbe) {
          lastPaginationProbeAtRef.current = Date.now();
          const paginated = await fetchPaginatedWinGoHistory(fetchJson, {
            baseUrl: WINGO_HISTORY_API_URL,
            targetCount: MIN_VERIFIED_HISTORY,
          });
          list = paginated.items;
          diagnostics = paginated.diagnostics;
        } else {
          const payload = await fetchJson(WINGO_HISTORY_API_URL);
          list = parseWinGoApiPayload(payload);
        }

        const issuePayload = await issuePromise;

        const ingestRes = await fetch('/api/signal/ingest', {
          method: 'POST',
          credentials: 'include',
          headers: buildApiHeaders('user', { 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            list,
            ...(issuePayload ? { issue: issuePayload } : {}),
            ...(diagnostics ? { diagnostics } : {}),
          }),
        });
        if (ingestRes.status === 401) {
          handleUnauthorizedSignal();
          return null;
        }
        if (!ingestRes.ok) {
          return null;
        }
        return (await ingestRes.json()) as SignalApiSnapshot;
      } catch (err) {
        const reason =
          err instanceof Error
            ? err.name === 'AbortError'
              ? 'API request timed out'
              : err.message
            : 'Live WinGo API unreachable';
        try {
          const unavailableRes = await fetch('/api/signal/unavailable', {
            method: 'POST',
            credentials: 'include',
            headers: buildApiHeaders('user', { 'Content-Type': 'application/json' }),
            body: JSON.stringify({ reason }),
          });
          if (unavailableRes.ok) {
            return (await unavailableRes.json()) as SignalApiSnapshot;
          }
        } catch {
          // Ignore secondary reporting failure
        }
        return null;
      } finally {
        window.clearTimeout(timeoutId);
      }
    },
    [buildApiHeaders, handleUnauthorizedSignal],
  );

  const syncSignalState = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      const res = await fetch('/api/signal', {
        cache: 'no-store',
        credentials: 'include',
        headers: buildApiHeaders('user'),
      });
      if (res.status === 401) {
        handleUnauthorizedSignal();
        return;
      }
      if (!res.ok) {
        throw new Error(`Server HTTP ${res.status}`);
      }
      let data = (await res.json()) as SignalApiSnapshot;

      if (data.needsClientRelay) {
        const needBackfill = data.verifiedCount < data.requiredCount;
        const relayed = await attemptClientRelay(needBackfill);
        if (relayed) {
          data = relayed;
        }
      }

      const anchorPeriod = data.delayedPeriod ?? data.currentPeriod;
      if (anchorPeriod && /^\d+$/.test(anchorPeriod)) {
        setOpenedPeriod((prev) => {
          if (prev) return prev;
          try {
            window.sessionStorage.setItem('vip_ui_opened_period', anchorPeriod);
          } catch {
            // Ignore storage errors
          }
          return anchorPeriod;
        });
      }

      if (typeof data.serverTimeMs === 'number') {
        setClockOffsetMs(data.serverTimeMs - Date.now());
      }
      setSnapshot(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Connection failed';
      setSnapshot((prev) => ({
        connected: false,
        sourceMode: 'unavailable',
        needsClientRelay: true,
        errorMessage: msg,
        serverTimeMs: Date.now(),
        roundEndTimeMs: prev?.roundEndTimeMs ?? null,
        isResultDelayed: prev?.isResultDelayed ?? false,
        delayedPeriod: prev?.delayedPeriod ?? null,
        sessionStartedAt: prev?.sessionStartedAt ?? Date.now(),
        model: prev?.model ?? VIP_MODEL_NAME,
        signalStatus: prev?.signalStatus ?? 'UNAVAILABLE',
        signalMessage: msg,
        verifiedCount: prev?.verifiedCount ?? 0,
        requiredCount: prev?.requiredCount ?? MIN_VERIFIED_HISTORY,
        currentPeriod: prev?.currentPeriod ?? null,
        currentSignal: prev?.currentSignal ?? null,
        suggestedNumbers: prev?.suggestedNumbers ?? [],
        disclaimer: prev?.disclaimer ?? 'Statistical estimate only; not guaranteed.',
        lockedAt: prev?.lockedAt ?? null,
        history: prev?.history ?? [],
        resultAnalysis: prev?.resultAnalysis,
      }));
    } finally {
      setIsLoading(false);
      busyRef.current = false;
    }
  }, [attemptClientRelay, buildApiHeaders, handleUnauthorizedSignal]);

  const canAccessSignals = userAuthorized || adminStatus.authenticated;
  const shouldPollSignal = canAccessSignals && viewMode === 'signal';
  const pollIntervalMs = snapshot?.isResultDelayed ? 2000 : 4000;

  useEffect(() => {
    if (!shouldPollSignal) return;
    void syncSignalState();
    const pollId = window.setInterval(() => {
      void syncSignalState();
    }, pollIntervalMs);
    return () => window.clearInterval(pollId);
  }, [shouldPollSignal, syncSignalState, pollIntervalMs]);

  useEffect(() => {
    if (!shouldPollSignal) return;
    const roundEnd = snapshot?.roundEndTimeMs ?? null;
    const periodKey = snapshot?.currentPeriod ?? null;
    const updateTimer = () => {
      const nextCountdown = computeCountdownState(
        new Date(Date.now() + clockOffsetMs),
        roundEnd,
      );
      setCountdown(nextCountdown);

      if (
        nextCountdown.secondsLeft === 0 &&
        periodKey &&
        rolloverTriggeredForRef.current !== periodKey
      ) {
        rolloverTriggeredForRef.current = periodKey;
        window.setTimeout(() => {
          void syncSignalState();
        }, 900);
      }
    };
    updateTimer();
    const timerId = window.setInterval(updateTimer, 250);
    return () => window.clearInterval(timerId);
  }, [
    shouldPollSignal,
    clockOffsetMs,
    snapshot?.roundEndTimeMs,
    snapshot?.currentPeriod,
    syncSignalState,
  ]);

  const connected = snapshot?.connected ?? false;
  const errorMessage = snapshot?.errorMessage ?? null;
  const currentPeriod = snapshot?.currentPeriod ?? null;
  const currentSignal = snapshot?.currentSignal ?? null;
  const suggestedNumbers = snapshot?.suggestedNumbers ?? [];
  const signalStatus = snapshot?.signalStatus ?? 'UNAVAILABLE';
  const signalMessage = snapshot?.signalMessage ?? null;
  const verifiedCount = snapshot?.verifiedCount ?? 0;
  const requiredCount = snapshot?.requiredCount ?? MIN_VERIFIED_HISTORY;
  const isResultDelayed = snapshot?.isResultDelayed ?? false;
  const delayedPeriod = snapshot?.delayedPeriod ?? null;
  const modelName = snapshot?.model ?? VIP_MODEL_NAME;
  const disclaimer = snapshot?.disclaimer ?? 'Statistical estimate only; not guaranteed.';
  const history = snapshot?.history ?? [];
  const resultAnalysis = snapshot?.resultAnalysis ?? null;

  return (
    <div className="relative min-h-dvh w-full px-3.5 py-5 sm:px-6 sm:py-8">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 bg-[#04112E] bg-[url('/assets/aistudio/WhatsApp_Image_2026-12-11_at_23.28.34_c227170e.jpeg')] bg-cover bg-top sm:bg-center bg-no-repeat"
      >
        <div className="absolute inset-0 bg-gradient-to-b from-[#04112E]/35 via-[#04112E]/20 to-[#04112E]/50" />
      </div>

      <main className="relative mx-auto w-full max-w-2xl space-y-5 sm:space-y-6">
        {authChecking ? (
          <div className="flex min-h-[75dvh] items-center justify-center">
            <div className="royal-card rounded-3xl px-6 py-5 text-center space-y-2">
              <p className="font-display text-sm font-black tracking-[0.14em] text-[#FFD27D]">
                VIP SIGNAL MODE
              </p>
              <p className="text-xs text-[#C4D6F6]">Verifying secure session...</p>
            </div>
          </div>
        ) : viewMode === 'admin' ? (
          adminStatus.authenticated ? (
            <AdminDashboard
              onFetchOverview={fetchAdminOverview}
              onCreateKeys={createAdminKeys}
              onRevokeKey={revokeAdminKey}
              onToggleKey={toggleAdminKey}
              onDeleteKey={deleteAdminKey}
              onFetchKeyDetails={fetchKeyDetails}
              onOpenLiveSignal={() => setViewMode('signal')}
              onLogout={handleAdminLogout}
            />
          ) : (
            <AdminLogin
              adminStatus={adminStatus}
              onLogin={handleAdminLogin}
              onClaim={handleAdminClaim}
              onBack={() => setViewMode('signal')}
            />
          )
        ) : !canAccessSignals ? (
          <AccessKeyLogin
            onActivate={handleActivateKey}
            onOpenAdmin={() => {
              setAccessExternalError(null);
              setViewMode('admin');
            }}
            externalError={accessExternalError}
          />
        ) : (
          <>
            {/* Compact Authorized VIP Session Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#FF9E2C]/40 bg-[#06183E]/85 px-3.5 py-2 backdrop-blur-md shadow-sm">
              <div className="flex items-center gap-2 text-[11px] font-bold text-[#FFE4AD]">
                {keySummary ? (
                  <>
                    <KeyRound className="h-3.5 w-3.5 text-[#FFBE55]" aria-hidden="true" />
                    <span className="font-mono">{keySummary.accessKeyMasked}</span>
                    <span className="hidden sm:inline text-[#93B4E8]">·</span>
                    <span className="hidden sm:inline text-[#C4D6F6]">
                      Exp {formatShortDateTime(keySummary.expiresAt)}
                    </span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-3.5 w-3.5 text-[#6EE7B7]" aria-hidden="true" />
                    <span className="text-[#A7F3D0]">ADMIN SESSION ACTIVE</span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setViewMode('admin')}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#FF9E2C]/45 bg-[#0B2252] px-2.5 py-1 text-[11px] font-bold text-[#F6DC8C] transition hover:border-[#FFBE55]"
                >
                  <Lock className="h-3 w-3" aria-hidden="true" />
                  <span>Admin Panel</span>
                </button>

                {userAuthorized ? (
                  <button
                    type="button"
                    onClick={() => void handleUserLogout()}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-[#F87171]/40 bg-[#7F1D1D]/55 px-2.5 py-1 text-[11px] font-bold text-[#FECACA] transition hover:bg-[#991B1B]/75"
                  >
                    <LogOut className="h-3 w-3" aria-hidden="true" />
                    <span>Logout</span>
                  </button>
                ) : null}
              </div>
            </div>

            <HeaderBanner connected={connected} isLoading={isLoading} errorMessage={errorMessage} />

            <UnifiedSignalCard
              currentPeriod={currentPeriod}
              countdown={countdown}
              isResultDelayed={isResultDelayed}
              delayedPeriod={delayedPeriod}
              currentSignal={currentSignal}
              suggestedNumbers={suggestedNumbers}
              signalStatus={signalStatus}
              signalMessage={signalMessage}
              verifiedCount={verifiedCount}
              requiredCount={requiredCount}
              modelName={modelName}
              disclaimer={disclaimer}
              history={history}
              resultAnalysis={resultAnalysis}
              connected={connected}
              isLoading={isLoading}
              errorMessage={errorMessage}
            />
          </>
        )}
      </main>
    </div>
  );
}
