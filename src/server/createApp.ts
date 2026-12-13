import crypto from 'node:crypto';
import express, { type CookieOptions, type NextFunction, type Request, type Response } from 'express';
import {
  MIN_VERIFIED_HISTORY,
  WINGO_HISTORY_API_URL,
  WINGO_ISSUE_API_URL,
  fetchPaginatedWinGoHistory,
  parseWinGoApiPayload,
  parseWinGoIssuePayload,
  type WinGoDrawItem,
} from '../engine/predictionEngine.ts';
import { AccessStore, AccessStoreError } from './accessStore.ts';
import { SignalStore } from './signalStore.ts';

const COOKIE_DEVICE_ID = 'vip_device_id';
const COOKIE_USER_SESSION = 'vip_user_session';
const COOKIE_ADMIN_SESSION = 'vip_admin_session';

const DEVICE_COOKIE_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;
const ADMIN_COOKIE_MAX_AGE_MS = 12 * 60 * 60 * 1000;

export interface AppDependencies {
  signalStore: SignalStore;
  accessStore: AccessStore;
  disableUpstreamFetch?: boolean;
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!header) return out;
  const parts = header.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function buildCookieOptions(req: Request, maxAgeMs?: number): CookieOptions {
  const forwardedProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  const isHttps = req.secure || forwardedProto === 'https';

  const opts: CookieOptions & { partitioned?: boolean } = {
    httpOnly: true,
    path: '/',
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    ...(isHttps ? { partitioned: true } : {}),
    ...(typeof maxAgeMs === 'number' ? { maxAge: maxAgeMs } : {}),
  };
  return opts as CookieOptions;
}

function setAuthCookie(
  res: Response,
  req: Request,
  name: string,
  value: string,
  maxAgeMs?: number,
): void {
  res.cookie(name, value, buildCookieOptions(req, maxAgeMs));
}

function clearAuthCookie(res: Response, req: Request, name: string): void {
  const opts = buildCookieOptions(req);
  delete opts.maxAge;
  res.clearCookie(name, opts);
}

function extractAdminToken(req: Request, cookies: Record<string, string>): string | null {
  const headerToken = req.header('x-admin-token');
  if (headerToken && headerToken.trim().length > 0) {
    return headerToken.trim();
  }
  const authHeader = req.header('authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ') && req.path.startsWith('/api/admin')) {
    return authHeader.slice(7).trim();
  }
  return cookies[COOKIE_ADMIN_SESSION] ?? null;
}

function extractUserToken(req: Request, cookies: Record<string, string>): string | null {
  const headerToken = req.header('x-user-token');
  if (headerToken && headerToken.trim().length > 0) {
    return headerToken.trim();
  }
  const authHeader = req.header('authorization');
  if (
    authHeader &&
    authHeader.toLowerCase().startsWith('bearer ') &&
    !req.path.startsWith('/api/admin')
  ) {
    return authHeader.slice(7).trim();
  }
  return cookies[COOKIE_USER_SESSION] ?? null;
}

function extractDeviceLabel(req: Request): string {
  const ua = (req.get('user-agent') ?? '').replace(/[\u0000-\u001F\u007F]/g, ' ');
  if (!ua) return 'Unknown Device';

  let os = 'Web';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';
  else if (/curl/i.test(ua)) browser = 'CLI';

  return `${browser} · ${os}`;
}

function verifyMutationCsrf(req: Request): boolean {
  // Explicit bearer/token header calls from JS cannot be forged by cross-site forms
  if (
    req.header('x-admin-token') ||
    req.header('x-user-token') ||
    req.header('authorization')?.toLowerCase().startsWith('bearer ')
  ) {
    return true;
  }

  const expectedHost = (req.get('x-forwarded-host') ?? req.get('host') ?? '')
    .split(',')[0]
    ?.trim()
    .toLowerCase();
  const origin = req.get('origin');
  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (expectedHost && originHost !== expectedHost) {
        return false;
      }
    } catch {
      return false;
    }
  }

  return req.header('x-requested-with') === 'VIPSignalClient';
}

function sanitizeLimitationReason(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, ' ').trim();
  if (!cleaned) return null;
  return cleaned.slice(0, 240);
}

async function fetchWinGoJson(url: string, signal: AbortSignal, label: string): Promise<unknown> {
  let response: globalThis.Response;
  try {
    response = await fetch(url, {
      cache: 'no-store',
      signal,
      headers: {
        Accept: 'application/json, text/plain, */*',
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network error';
    throw new Error(`${label}: ${msg}`);
  }
  if (!response.ok) {
    throw new Error(`${label}: HTTP ${response.status}`);
  }
  return (await response.json()) as unknown;
}

export function createApp({
  signalStore,
  accessStore,
  disableUpstreamFetch = false,
}: AppDependencies): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '512kb' }));

  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Live WinGo upstream state scoped per app instance
  let lastSourceConnected = false;
  let lastSourceMode: 'server' | 'client-relay' | 'unavailable' = 'unavailable';
  let lastErrorMessage: string | null = null;
  let lastUpstreamAttemptAt = 0;
  let lastClientRelayAt = 0;
  let serverCanReachUpstream = !disableUpstreamFetch;
  let activeIssueNumber: string | null = null;
  let roundEndTimeMs: number | null = null;
  let mutex: Promise<void> = Promise.resolve();

  function withStateLock<T>(task: () => Promise<T>): Promise<T> {
    const run = mutex.then(task, task);
    mutex = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  function snapshotParams() {
    return {
      connected: lastSourceConnected,
      sourceMode: lastSourceMode,
      needsClientRelay: !serverCanReachUpstream,
      errorMessage: lastErrorMessage,
      apiLimitationReason: signalStore.getApiLimitationReason(),
      activeIssueNumber,
      roundEndTimeMs,
    };
  }

  async function fetchUpstreamDirect(): Promise<void> {
    if (disableUpstreamFetch) return;
    const now = Date.now();
    const isRolloverDue = roundEndTimeMs !== null && now >= roundEndTimeMs;
    const minIntervalMs = isRolloverDue ? 1200 : 2500;
    if (now - lastUpstreamAttemptAt < minIntervalMs) {
      return;
    }
    lastUpstreamAttemptAt = now;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    try {
      const needBackfill = signalStore.getVerifiedCount() < MIN_VERIFIED_HISTORY;

      const issuePromise = fetchWinGoJson(WINGO_ISSUE_API_URL, controller.signal, 'Issue API').then(
        (payload) => ({
          issue: parseWinGoIssuePayload(payload),
          fetchedAt: Date.now(),
        }),
      );

      const historyPromise = needBackfill
        ? fetchPaginatedWinGoHistory(
            (url) => fetchWinGoJson(url, controller.signal, 'History API'),
            { baseUrl: WINGO_HISTORY_API_URL, targetCount: MIN_VERIFIED_HISTORY },
          ).then((res) => ({
            items: res.items,
            limitationReason: res.diagnostics.limitationReason,
          }))
        : fetchWinGoJson(WINGO_HISTORY_API_URL, controller.signal, 'History API').then((payload) => ({
            items: parseWinGoApiPayload(payload),
            limitationReason: null as string | null,
          }));

      const [issueRes, historyRes] = await Promise.all([issuePromise, historyPromise]);
      const collected: WinGoDrawItem[] = historyRes.items;
      const limitationReason = historyRes.limitationReason;

      await withStateLock(async () => {
        const result = signalStore.ingestVerifiedDraws(collected);
        activeIssueNumber = issueRes.issue.issueNumber;
        roundEndTimeMs = issueRes.fetchedAt + issueRes.issue.countdownSeconds * 1000;
        lastSourceConnected = true;
        lastSourceMode = 'server';
        lastErrorMessage = null;
        signalStore.setApiLimitationReason(
          result.verifiedCount >= MIN_VERIFIED_HISTORY ? null : limitationReason,
        );
        serverCanReachUpstream = true;
      });
    } catch (err) {
      serverCanReachUpstream = false;
      const msg =
        err instanceof Error
          ? err.name === 'AbortError'
            ? 'API request timed out'
            : err.message
          : 'Upstream fetch failed';
      if (Date.now() - lastClientRelayAt > 15000) {
        lastSourceConnected = false;
        lastSourceMode = 'unavailable';
        lastErrorMessage = msg;
      }
    } finally {
      clearTimeout(timeoutId);
    }
  }

  function requireCsrf(req: Request, res: Response, next: NextFunction): void {
    if (!verifyMutationCsrf(req)) {
      res.status(403).json({ error: 'Cross-site request rejected.' });
      return;
    }
    next();
  }

  function requireAdmin(req: Request, res: Response, next: NextFunction): void {
    const cookies = parseCookies(req);
    const adminToken = extractAdminToken(req, cookies);
    if (!accessStore.validateAdminSession(adminToken)) {
      res.status(401).json({ error: 'Admin authentication required.' });
      return;
    }
    next();
  }

  function requireAuthorizedAccess(req: Request, res: Response, next: NextFunction): void {
    const cookies = parseCookies(req);
    const adminToken = extractAdminToken(req, cookies);
    if (accessStore.validateAdminSession(adminToken)) {
      next();
      return;
    }

    const userToken = extractUserToken(req, cookies);
    const deviceId = cookies[COOKIE_DEVICE_ID] ?? null;
    const summary = accessStore.validateUserSession(userToken, deviceId);
    if (!summary) {
      clearAuthCookie(res, req, COOKIE_USER_SESSION);
      res.status(401).json({ error: 'Valid VIP access key required.' });
      return;
    }
    next();
  }

  function handleError(res: Response, err: unknown, fallback = 'Operation failed'): void {
    if (err instanceof AccessStoreError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    const msg = err instanceof Error ? err.message : fallback;
    res.status(500).json({ error: msg });
  }

  // ==================== USER ACCESS & DEVICE SESSION ====================

  app.get('/api/access/session', (req, res) => {
    const cookies = parseCookies(req);
    let deviceId = cookies[COOKIE_DEVICE_ID];
    const hadDeviceCookie = Boolean(deviceId && deviceId.length >= 16);

    if (!hadDeviceCookie) {
      deviceId = crypto.randomBytes(32).toString('base64url');
      setAuthCookie(res, req, COOKIE_DEVICE_ID, deviceId, DEVICE_COOKIE_MAX_AGE_MS);
    }

    const userToken = extractUserToken(req, cookies);
    let keySummary = hadDeviceCookie
      ? accessStore.validateUserSession(userToken, deviceId)
      : null;

    // Root cause fix: If session token was missing or cleared upon browser reopen,
    // check if this device is bound to an active unexpired key and auto-resume it.
    // This ensures the user is never asked to re-enter their key on every app opening.
    if (!keySummary && hadDeviceCookie && deviceId) {
      const resumed = accessStore.resumeDeviceSession(deviceId);
      if (resumed) {
        keySummary = resumed.keySummary;
        const remainingMs = Math.max(60_000, keySummary.expiresAt - Date.now());
        setAuthCookie(res, req, COOKIE_USER_SESSION, resumed.sessionToken, remainingMs);
      }
    }

    if (userToken && !keySummary) {
      clearAuthCookie(res, req, COOKIE_USER_SESSION);
    }

    const adminToken = extractAdminToken(req, cookies);
    const adminStatus = accessStore.getAdminAuthStatus(adminToken);

    res.json({
      authorized: Boolean(keySummary),
      keySummary,
      admin: adminStatus,
    });
  });

  app.post('/api/access/activate', requireCsrf, (req, res) => {
    try {
      const cookies = parseCookies(req);
      let deviceId = cookies[COOKIE_DEVICE_ID];
      if (!deviceId || deviceId.length < 16) {
        deviceId = crypto.randomBytes(32).toString('base64url');
        setAuthCookie(res, req, COOKIE_DEVICE_ID, deviceId, DEVICE_COOKIE_MAX_AGE_MS);
      }

      const body = (req.body ?? {}) as { key?: unknown };
      const rawKey = typeof body.key === 'string' ? body.key : '';
      const deviceLabel = extractDeviceLabel(req);

      const { sessionToken, keySummary } = accessStore.activateKey({
        rawKey,
        deviceId,
        deviceLabel,
      });

      // Root cause fix: Cookie maxAge must match the FULL key remaining validity,
      // not be prematurely capped at 30 days.
      const remainingMs = Math.max(60_000, keySummary.expiresAt - Date.now());
      setAuthCookie(res, req, COOKIE_USER_SESSION, sessionToken, remainingMs);

      res.json({
        authorized: true,
        sessionToken,
        keySummary,
      });
    } catch (err) {
      handleError(res, err, 'Failed to activate access key');
    }
  });

  app.post('/api/access/logout', requireCsrf, (req, res) => {
    const cookies = parseCookies(req);
    const userToken = extractUserToken(req, cookies);
    accessStore.logoutUserSession(userToken);
    clearAuthCookie(res, req, COOKIE_USER_SESSION);
    res.json({ ok: true });
  });

  // ==================== ADMIN AUTH & KEY MANAGEMENT ====================

  app.get('/api/admin/status', (req, res) => {
    const cookies = parseCookies(req);
    const adminToken = extractAdminToken(req, cookies);
    res.json(accessStore.getAdminAuthStatus(adminToken));
  });

  app.post('/api/admin/claim', requireCsrf, (req, res) => {
    try {
      const body = (req.body ?? {}) as { password?: unknown };
      const password = typeof body.password === 'string' ? body.password : '';
      accessStore.claimAdminPassword(password);

      const { token } = accessStore.createAdminSession();
      setAuthCookie(res, req, COOKIE_ADMIN_SESSION, token, ADMIN_COOKIE_MAX_AGE_MS);

      res.status(201).json({
        ...accessStore.getAdminAuthStatus(token),
        authenticated: true,
        adminToken: token,
      });
    } catch (err) {
      handleError(res, err, 'Failed to set admin password');
    }
  });

  app.post('/api/admin/login', requireCsrf, (req, res) => {
    try {
      const status = accessStore.getAdminAuthStatus(null);
      if (status.needsClaim) {
        res.status(409).json({
          error: 'Admin password has not been claimed yet. Complete first-run setup first.',
          needsClaim: true,
        });
        return;
      }

      const body = (req.body ?? {}) as { password?: unknown };
      const password = typeof body.password === 'string' ? body.password : '';

      if (!accessStore.verifyAdminPassword(password)) {
        res.status(401).json({ error: 'Invalid admin password.' });
        return;
      }

      const { token } = accessStore.createAdminSession();
      setAuthCookie(res, req, COOKIE_ADMIN_SESSION, token, ADMIN_COOKIE_MAX_AGE_MS);

      res.json({
        ...accessStore.getAdminAuthStatus(token),
        authenticated: true,
        adminToken: token,
      });
    } catch (err) {
      handleError(res, err, 'Admin login failed');
    }
  });

  app.post('/api/admin/logout', requireCsrf, (req, res) => {
    const cookies = parseCookies(req);
    const adminToken = extractAdminToken(req, cookies);
    accessStore.revokeAdminSession(adminToken);
    clearAuthCookie(res, req, COOKIE_ADMIN_SESSION);
    res.json({ ok: true });
  });

  app.get('/api/admin/overview', requireAdmin, (req, res) => {
    try {
      const search = typeof req.query.search === 'string' ? req.query.search : '';
      const status = typeof req.query.status === 'string' ? req.query.status : 'ALL';
      res.json(accessStore.getOverview({ search, status }));
    } catch (err) {
      handleError(res, err, 'Failed to load admin overview');
    }
  });

  app.post('/api/admin/keys', requireAdmin, requireCsrf, (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        customKeys?: unknown;
        generateCount?: unknown;
        prefix?: unknown;
        validityMs?: unknown;
        label?: unknown;
      };

      const customKeys = Array.isArray(body.customKeys)
        ? body.customKeys.filter((item): item is string => typeof item === 'string')
        : [];
      const generateCount = typeof body.generateCount === 'number' ? body.generateCount : 0;
      const prefix = typeof body.prefix === 'string' ? body.prefix : 'VIP';
      const validityMs = Number(body.validityMs);
      const label = typeof body.label === 'string' ? body.label : null;

      const keys = accessStore.createKeys({
        customKeys,
        generateCount,
        prefix,
        validityMs,
        label,
      });

      res.status(201).json({ keys });
    } catch (err) {
      handleError(res, err, 'Failed to create access keys');
    }
  });

  app.post('/api/admin/keys/:keyId/revoke', requireAdmin, requireCsrf, (req, res) => {
    try {
      const key = accessStore.revokeKey(String(req.params.keyId));
      res.json({ key });
    } catch (err) {
      handleError(res, err, 'Failed to revoke access key');
    }
  });

  app.post('/api/admin/keys/:keyId/toggle', requireAdmin, requireCsrf, (req, res) => {
    try {
      const key = accessStore.toggleKeyActive(String(req.params.keyId));
      res.json({ key });
    } catch (err) {
      handleError(res, err, 'Failed to toggle key status');
    }
  });

  app.delete('/api/admin/keys/:keyId', requireAdmin, requireCsrf, (req, res) => {
    try {
      accessStore.deleteKey(String(req.params.keyId));
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err, 'Failed to delete access key');
    }
  });

  app.get('/api/admin/keys/:keyId/details', requireAdmin, (req, res) => {
    try {
      const details = accessStore.getKeyDetailsAndAudit(String(req.params.keyId));
      if (!details) {
        res.status(404).json({ error: 'Access key not found.' });
        return;
      }
      res.json(details);
    } catch (err) {
      handleError(res, err, 'Failed to fetch key details');
    }
  });

  // ==================== PROTECTED SIGNAL ENGINE ROUTES ====================

  app.get('/api/signal', requireAuthorizedAccess, async (_req, res) => {
    await fetchUpstreamDirect();
    res.json(signalStore.buildPublicSnapshot(snapshotParams()));
  });

  app.post('/api/signal/ingest', requireAuthorizedAccess, requireCsrf, async (req, res) => {
    try {
      const body = req.body as {
        list?: unknown;
        issue?: unknown;
        diagnostics?: { limitationReason?: unknown } | null;
      } | null;

      await withStateLock(async () => {
        const result = signalStore.ingestVerifiedDraws(body?.list);
        if (body?.issue) {
          try {
            const parsedIssue = parseWinGoIssuePayload(body.issue);
            activeIssueNumber = parsedIssue.issueNumber;
            roundEndTimeMs = Date.now() + parsedIssue.countdownSeconds * 1000;
          } catch {
            // Keep existing issue info if optional payload is absent/invalid
          }
        }
        lastSourceConnected = true;
        lastSourceMode = 'client-relay';
        lastErrorMessage = null;
        lastClientRelayAt = Date.now();
        if (result.verifiedCount >= MIN_VERIFIED_HISTORY) {
          signalStore.setApiLimitationReason(null);
        } else if (body?.diagnostics && 'limitationReason' in body.diagnostics) {
          signalStore.setApiLimitationReason(
            sanitizeLimitationReason(body.diagnostics.limitationReason),
          );
        }
      });

      res.json(signalStore.buildPublicSnapshot(snapshotParams()));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid draw list payload';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/signal/unavailable', requireAuthorizedAccess, requireCsrf, (req, res) => {
    const body = req.body as { reason?: unknown } | null;
    const reason =
      typeof body?.reason === 'string' && body.reason.trim().length > 0
        ? body.reason.trim().slice(0, 160)
        : 'Live source unreachable';
    lastSourceConnected = false;
    lastSourceMode = 'unavailable';
    lastErrorMessage = reason;
    res.json(signalStore.buildPublicSnapshot(snapshotParams()));
  });

  return app;
}
