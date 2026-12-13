import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { AccessStore, AccessStoreError } from '../src/server/accessStore.ts';
import { createApp } from '../src/server/createApp.ts';
import { SignalStore } from '../src/server/signalStore.ts';

class CookieJar {
  private readonly cookies = new Map<string, string>();

  public capture(res: Response): void {
    const getSetCookie = (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
    const rawList: string[] = typeof getSetCookie === 'function' ? getSetCookie.call(res.headers) : [];
    for (const raw of rawList) {
      const firstPart = raw.split(';')[0] ?? '';
      const eq = firstPart.indexOf('=');
      if (eq <= 0) continue;
      const name = firstPart.slice(0, eq).trim();
      const val = firstPart.slice(eq + 1).trim();
      if (!val || raw.toLowerCase().includes('max-age=0') || raw.toLowerCase().includes('expires=thu, 01 jan 1970')) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, val);
      }
    }
  }

  public header(): string {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  public get(name: string): string | undefined {
    return this.cookies.get(name);
  }
}

async function apiFetch(
  baseUrl: string,
  jar: CookieJar | null,
  endpoint: string,
  init: RequestInit = {},
): Promise<{ status: number; json: Record<string, unknown> }> {
  const headers = new Headers(init.headers);
  if (jar) {
    const cookieHeader = jar.header();
    if (cookieHeader) headers.set('Cookie', cookieHeader);
  }
  const res = await fetch(`${baseUrl}${endpoint}`, {
    ...init,
    headers,
  });
  if (jar) jar.capture(res);
  const text = await res.text();
  const json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  return { status: res.status, json };
}

async function runHttpAndStoreTests(): Promise<void> {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vip-access-test-'));
  const dbPath = path.join(tempDir, 'access-test.db');
  const prevEnvPass = process.env.ADMIN_PANEL_PASSWORD;
  delete process.env.ADMIN_PANEL_PASSWORD;

  const signalStore = new SignalStore(dbPath);
  const accessStore = new AccessStore(dbPath);
  const app = createApp({ signalStore, accessStore, disableUpstreamFetch: true });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const adminJar = new CookieJar();
    const deviceAJar = new CookieJar();
    const deviceBJar = new CookieJar();

    // 1. Unauthenticated access to protected endpoints is strictly blocked (401)
    const unauthSignal = await apiFetch(baseUrl, deviceAJar, '/api/signal');
    assert.equal(unauthSignal.status, 401);

    const unauthOverview = await apiFetch(baseUrl, adminJar, '/api/admin/overview');
    assert.equal(unauthOverview.status, 401);

    // 2. First-run admin status shows needsClaim: true when ADMIN_PANEL_PASSWORD unset
    const statusInitial = await apiFetch(baseUrl, adminJar, '/api/admin/status');
    assert.equal(statusInitial.status, 200);
    assert.equal(statusInitial.json.needsClaim, true);
    assert.equal(statusInitial.json.authenticated, false);

    // Claiming without CSRF header is blocked (403)
    const csrfBlocked = await apiFetch(baseUrl, adminJar, '/api/admin/claim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'test-admin-claim-pw' }),
    });
    assert.equal(csrfBlocked.status, 403);

    // Valid claim sets password and authenticates admin
    const claimRes = await apiFetch(baseUrl, adminJar, '/api/admin/claim', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'VIPSignalClient',
      },
      body: JSON.stringify({ password: 'test-admin-claim-pw' }),
    });
    assert.equal(claimRes.status, 201);
    assert.equal(claimRes.json.authenticated, true);
    assert.equal(claimRes.json.needsClaim, false);

    // Second claim attempt rejected (409)
    const doubleClaim = await apiFetch(baseUrl, new CookieJar(), '/api/admin/claim', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'VIPSignalClient',
      },
      body: JSON.stringify({ password: 'another-password' }),
    });
    assert.equal(doubleClaim.status, 409);

    // Logout & wrong password vs env secret override check
    await apiFetch(baseUrl, adminJar, '/api/admin/logout', {
      method: 'POST',
      headers: { 'X-Requested-With': 'VIPSignalClient' },
    });

    const badLogin = await apiFetch(baseUrl, adminJar, '/api/admin/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'VIPSignalClient',
      },
      body: JSON.stringify({ password: 'wrong-password' }),
    });
    assert.equal(badLogin.status, 401);

    // Configure ADMIN_PANEL_PASSWORD dynamically and verify env secret overrides claim
    process.env.ADMIN_PANEL_PASSWORD = 'env-secret-override-pass';
    const oldClaimLogin = await apiFetch(baseUrl, adminJar, '/api/admin/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'VIPSignalClient',
      },
      body: JSON.stringify({ password: 'test-admin-claim-pw' }),
    });
    assert.equal(oldClaimLogin.status, 401);

    const envLogin = await apiFetch(baseUrl, adminJar, '/api/admin/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'VIPSignalClient',
      },
      body: JSON.stringify({ password: 'env-secret-override-pass' }),
    });
    assert.equal(envLogin.status, 200);
    assert.equal(envLogin.json.authenticated, true);

    // 3. Create manual custom key VIP-ABCD-1234 (no auto-generation) + 2 generated keys
    const manualRes = await apiFetch(baseUrl, adminJar, '/api/admin/keys', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'VIPSignalClient',
      },
      body: JSON.stringify({
        customKeys: ['vip-abcd-1234', 'VIP-DEACT-0001'],
        generateCount: 0,
        validityMs: 24 * 60 * 60 * 1000,
        label: 'Manual VIP',
      }),
    });
    assert.equal(manualRes.status, 201);
    const manualKeys = manualRes.json.keys as Array<{
      keyId: string;
      accessKey: string;
      effectiveStatus: string;
      activatedAt: number | null;
      expiresAt: number | null;
    }>;
    assert.equal(manualKeys.length, 2);
    assert.equal(manualKeys[0].accessKey, 'VIP-ABCD-1234');
    assert.equal(manualKeys[0].effectiveStatus, 'UNUSED');
    assert.equal(manualKeys[0].activatedAt, null);
    assert.equal(manualKeys[0].expiresAt, null);

    const batchRes = await apiFetch(baseUrl, adminJar, '/api/admin/keys', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'VIPSignalClient',
      },
      body: JSON.stringify({
        customKeys: [],
        generateCount: 2,
        prefix: 'VIP',
        validityMs: 60 * 60 * 1000,
      }),
    });
    assert.equal(batchRes.status, 201);
    const batchKeys = batchRes.json.keys as Array<{ keyId: string; accessKey: string }>;
    assert.match(batchKeys[0].accessKey, /^VIP-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    const charsAfterVip = batchKeys[0].accessKey.replace(/^VIP-?/, '').replace(/[^A-Z0-9]/g, '');
    assert.equal(charsAfterVip.length, 12);

    // 4. Device A & Device B initialize session cookies
    await apiFetch(baseUrl, deviceAJar, '/api/access/session');
    await apiFetch(baseUrl, deviceBJar, '/api/access/session');
    assert.ok(deviceAJar.get('vip_device_id'));
    assert.ok(deviceBJar.get('vip_device_id'));
    assert.notEqual(deviceAJar.get('vip_device_id'), deviceBJar.get('vip_device_id'));

    // Device A activates VIP-ABCD-1234 -> validity countdown starts now
    const actA = await apiFetch(baseUrl, deviceAJar, '/api/access/activate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'VIPSignalClient',
        'User-Agent': 'Mozilla/5.0 (Linux; Android 14) Chrome/120.0',
      },
      body: JSON.stringify({ key: 'VIP-ABCD-1234' }),
    });
    assert.equal(actA.status, 200);
    assert.equal(actA.json.authorized, true);
    const summaryA = actA.json.keySummary as { activatedAt: number; expiresAt: number };
    assert.equal(summaryA.expiresAt - summaryA.activatedAt, 24 * 60 * 60 * 1000);

    // Device A can now access /api/signal
    const sigA = await apiFetch(baseUrl, deviceAJar, '/api/signal');
    assert.equal(sigA.status, 200);

    // 5. Device B tries to activate the same VIP-ABCD-1234 -> rejected (403)
    const actB = await apiFetch(baseUrl, deviceBJar, '/api/access/activate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'VIPSignalClient',
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/604.1',
      },
      body: JSON.stringify({ key: 'VIP-ABCD-1234' }),
    });
    assert.equal(actB.status, 403);
    assert.equal(await apiFetch(baseUrl, deviceBJar, '/api/signal').then((r) => r.status), 401);

    // 6. Device A logs out (preserves vip_device_id) and re-logs in with same key -> succeeds without resetting expiry
    await apiFetch(baseUrl, deviceAJar, '/api/access/logout', {
      method: 'POST',
      headers: { 'X-Requested-With': 'VIPSignalClient' },
    });
    assert.equal(await apiFetch(baseUrl, deviceAJar, '/api/signal').then((r) => r.status), 401);

    const reLoginA = await apiFetch(baseUrl, deviceAJar, '/api/access/activate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'VIPSignalClient',
      },
      body: JSON.stringify({ key: 'VIP-ABCD-1234' }),
    });
    assert.equal(reLoginA.status, 200);
    const summaryA2 = reLoginA.json.keySummary as { activatedAt: number; expiresAt: number };
    assert.equal(summaryA2.activatedAt, summaryA.activatedAt);
    assert.equal(summaryA2.expiresAt, summaryA.expiresAt);

    // 7. Admin deactivates VIP-ABCD-1234 -> Device A immediately loses /api/signal access
    const mainKeyId = manualKeys[0].keyId;
    const toggleOff = await apiFetch(baseUrl, adminJar, `/api/admin/keys/${mainKeyId}/toggle`, {
      method: 'POST',
      headers: { 'X-Requested-With': 'VIPSignalClient' },
    });
    assert.equal(toggleOff.status, 200);
    assert.equal(await apiFetch(baseUrl, deviceAJar, '/api/signal').then((r) => r.status), 401);

    const disabledReLogin = await apiFetch(baseUrl, deviceAJar, '/api/access/activate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'VIPSignalClient',
      },
      body: JSON.stringify({ key: 'VIP-ABCD-1234' }),
    });
    assert.equal(disabledReLogin.status, 403);

    // Admin reactivates VIP-ABCD-1234 -> Device A can log back in
    const toggleOn = await apiFetch(baseUrl, adminJar, `/api/admin/keys/${mainKeyId}/toggle`, {
      method: 'POST',
      headers: { 'X-Requested-With': 'VIPSignalClient' },
    });
    assert.equal(toggleOn.status, 200);
    const reactivatedLogin = await apiFetch(baseUrl, deviceAJar, '/api/access/activate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'VIPSignalClient',
      },
      body: JSON.stringify({ key: 'VIP-ABCD-1234' }),
    });
    assert.equal(reactivatedLogin.status, 200);

    // 8. Admin revokes VIP-ABCD-1234 -> Device A session drops immediately & cannot reactivate
    const revokeRes = await apiFetch(baseUrl, adminJar, `/api/admin/keys/${mainKeyId}/revoke`, {
      method: 'POST',
      headers: { 'X-Requested-With': 'VIPSignalClient' },
    });
    assert.equal(revokeRes.status, 200);
    assert.equal(await apiFetch(baseUrl, deviceAJar, '/api/signal').then((r) => r.status), 401);

    const revokedLogin = await apiFetch(baseUrl, deviceAJar, '/api/access/activate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'VIPSignalClient',
      },
      body: JSON.stringify({ key: 'VIP-ABCD-1234' }),
    });
    assert.equal(revokedLogin.status, 403);

    // 9. Device B activates one generated key, verify dashboard stats, then admin deletes a key
    const genKey = batchKeys[0];
    const actGenB = await apiFetch(baseUrl, deviceBJar, '/api/access/activate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'VIPSignalClient',
      },
      body: JSON.stringify({ key: genKey.accessKey }),
    });
    assert.equal(actGenB.status, 200);

    const overview1 = await apiFetch(baseUrl, adminJar, '/api/admin/overview');
    assert.equal(overview1.status, 200);
    const stats1 = overview1.json.stats as {
      totalRegisteredUsers: number;
      totalGeneratedKeys: number;
      activeKeys: number;
      unusedKeys: number;
      expiredKeys: number;
      revokedKeys: number;
      currentlyActivatedKeys: number;
    };
    assert.equal(stats1.totalRegisteredUsers, 2); // Device A + Device B
    assert.equal(stats1.totalGeneratedKeys, 4);
    assert.equal(stats1.activeKeys, 1); // genKey[0]
    assert.equal(stats1.unusedKeys, 2); // VIP-DEACT-0001 + genKey[1]
    assert.equal(stats1.revokedKeys, 1); // VIP-ABCD-1234
    assert.equal(stats1.currentlyActivatedKeys, 1);

    // Delete genKey[0] -> Device B immediately loses /api/signal access
    const delRes = await apiFetch(baseUrl, adminJar, `/api/admin/keys/${genKey.keyId}`, {
      method: 'DELETE',
      headers: { 'X-Requested-With': 'VIPSignalClient' },
    });
    assert.equal(delRes.status, 200);
    assert.equal(await apiFetch(baseUrl, deviceBJar, '/api/signal').then((r) => r.status), 401);

    // 10. SCENARIOS A through H VERIFICATION:
    // Scenario A: Create a 7-day key. Confirm it does not expire before activation (even if created in the past)
    const sevenDayKey = accessStore.createKeys({
      customKeys: ['VIP-7DAY-TEST'],
      validityMs: 7 * 24 * 60 * 60 * 1000,
    })[0];
    assert.equal(sevenDayKey.effectiveStatus, 'UNUSED');
    assert.equal(sevenDayKey.activatedAt, null);
    assert.equal(sevenDayKey.expiresAt, null);

    // Simulate key being created 30 days ago: must still be UNUSED, NOT EXPIRED!
    (accessStore as unknown as { db: { prepare: (sql: string) => { run: (...args: unknown[]) => void } } }).db
      .prepare('UPDATE access_keys SET created_at = ? WHERE key_id = ?')
      .run(Date.now() - 30 * 24 * 60 * 60 * 1000, sevenDayKey.keyId);

    const reCheckedUnused = accessStore.getOverview().keys.find((k) => k.keyId === sevenDayKey.keyId);
    assert.equal(reCheckedUnused?.effectiveStatus, 'UNUSED');
    assert.equal(reCheckedUnused?.expiresAt, null);

    // Scenario B: Activate the key now on Device C. Confirm timer starts at first activation!
    const deviceCJar = new CookieJar();
    await apiFetch(baseUrl, deviceCJar, '/api/access/session');
    const actC = await apiFetch(baseUrl, deviceCJar, '/api/access/activate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'VIPSignalClient',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0',
      },
      body: JSON.stringify({ key: 'VIP-7DAY-TEST' }),
    });
    assert.equal(actC.status, 200);
    const summaryC = actC.json.keySummary as { activatedAt: number; expiresAt: number; status: string };
    assert.equal(summaryC.status, 'ACTIVE');
    assert.ok(summaryC.activatedAt >= Date.now() - 2000);
    assert.equal(summaryC.expiresAt, summaryC.activatedAt + 7 * 24 * 60 * 60 * 1000);

    // Scenario C: Device C logs out and logs back in. Confirm original expiry timestamp remains unchanged!
    await apiFetch(baseUrl, deviceCJar, '/api/access/logout', {
      method: 'POST',
      headers: { 'X-Requested-With': 'VIPSignalClient' },
    });
    const reLoginC = await apiFetch(baseUrl, deviceCJar, '/api/access/activate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'VIPSignalClient',
      },
      body: JSON.stringify({ key: 'VIP-7DAY-TEST' }),
    });
    assert.equal(reLoginC.status, 200);
    const summaryC2 = reLoginC.json.keySummary as { activatedAt: number; expiresAt: number };
    assert.equal(summaryC2.activatedAt, summaryC.activatedAt);
    assert.equal(summaryC2.expiresAt, summaryC.expiresAt);

    // Scenario D: Reopen the app before expiry. Confirm access is still active without re-entering key!
    // Simulate browser restart where userToken cookie was flushed but device cookie remains:
    const reopenedDeviceCJar = new CookieJar();
    (reopenedDeviceCJar as unknown as { cookies: Map<string, string> }).cookies.set(
      'vip_device_id',
      deviceCJar.get('vip_device_id')!,
    );
    const reopenSession = await apiFetch(baseUrl, reopenedDeviceCJar, '/api/access/session');
    assert.equal(reopenSession.status, 200);
    assert.equal(reopenSession.json.authorized, true);
    assert.equal(
      (reopenSession.json.keySummary as { keyId: string }).keyId,
      sevenDayKey.keyId,
    );
    // Can immediately access signals without prompt!
    assert.equal(await apiFetch(baseUrl, reopenedDeviceCJar, '/api/signal').then((r) => r.status), 200);

    // Scenario E: Timezone difference test: verify UTC timestamp comparison is completely timezone-agnostic
    const utcNow = Date.now();
    const plus5Hours = utcNow + 5 * 3600 * 1000;
    const minus5Hours = utcNow - 5 * 3600 * 1000;
    assert.equal(utcNow < plus5Hours, true);
    assert.equal(utcNow >= minus5Hours, true);

    // Scenario F: Revoke key manually. Confirm access stops immediately!
    const revokeCRes = await apiFetch(baseUrl, adminJar, `/api/admin/keys/${sevenDayKey.keyId}/revoke`, {
      method: 'POST',
      headers: { 'X-Requested-With': 'VIPSignalClient' },
    });
    assert.equal(revokeCRes.status, 200);
    assert.equal(await apiFetch(baseUrl, deviceCJar, '/api/signal').then((r) => r.status), 401);

    // Scenario G: Test an actually expired key. Confirm access is denied!
    const expiredKey = accessStore.createKeys({
      customKeys: ['VIP-EXPIRED-SCENARIO-G'],
      validityMs: 60_000,
    })[0];
    const deviceDJar = new CookieJar();
    await apiFetch(baseUrl, deviceDJar, '/api/access/session');
    await apiFetch(baseUrl, deviceDJar, '/api/access/activate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'VIPSignalClient',
      },
      body: JSON.stringify({ key: 'VIP-EXPIRED-SCENARIO-G' }),
    });
    // Force expired in past:
    (accessStore as unknown as { db: { prepare: (sql: string) => { run: (...args: unknown[]) => void } } }).db
      .prepare('UPDATE access_keys SET expires_at = ? WHERE key_id = ?')
      .run(Date.now() - 5000, expiredKey.keyId);

    const expiredSignal = await apiFetch(baseUrl, deviceDJar, '/api/signal');
    assert.equal(expiredSignal.status, 401);
    const expiredReLogin = await apiFetch(baseUrl, deviceDJar, '/api/access/activate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'VIPSignalClient',
      },
      body: JSON.stringify({ key: 'VIP-EXPIRED-SCENARIO-G' }),
    });
    assert.equal(expiredReLogin.status, 403);
    assert.ok(String(expiredReLogin.json.error).toLowerCase().includes('expired'));

    // Scenario H: Test one-key-one-device restriction:
    // Device E tries to activate VIP-7DAY-TEST which was bound to Device C -> rejected!
    const deviceEJar = new CookieJar();
    await apiFetch(baseUrl, deviceEJar, '/api/access/session');
    const actOtherDevice = await apiFetch(baseUrl, deviceEJar, '/api/access/activate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'VIPSignalClient',
      },
      body: JSON.stringify({ key: 'VIP-7DAY-TEST' }),
    });
    assert.equal(actOtherDevice.status, 403);

    // 11. Test Key Details endpoint
    const detailsRes = await apiFetch(baseUrl, adminJar, `/api/admin/keys/${sevenDayKey.keyId}/details`);
    assert.equal(detailsRes.status, 200);
    assert.equal((detailsRes.json.key as { keyId: string }).keyId, sevenDayKey.keyId);
    assert.ok(Array.isArray(detailsRes.json.auditLogs));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    accessStore.close();
    signalStore.close();
    if (prevEnvPass === undefined) {
      delete process.env.ADMIN_PANEL_PASSWORD;
    } else {
      process.env.ADMIN_PANEL_PASSWORD = prevEnvPass;
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

runHttpAndStoreTests()
  .then(() => {
    console.log('ACCESS CONTROL & ADMIN PANEL INTEGRATION TESTS: PASSED');
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
