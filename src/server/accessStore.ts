import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type StoredKeyStatus = 'UNUSED' | 'ACTIVE' | 'DISABLED' | 'REVOKED';
export type EffectiveKeyStatus = 'UNUSED' | 'ACTIVE' | 'EXPIRED' | 'DISABLED' | 'REVOKED';

export interface AccessKeyRecord {
  keyId: string;
  accessKey: string;
  label: string | null;
  storedStatus: StoredKeyStatus;
  effectiveStatus: EffectiveKeyStatus;
  validityMs: number;
  createdAt: number;
  activatedAt: number | null;
  expiresAt: number | null;
  revokedAt: number | null;
  lastUsedAt: number | null;
  boundDeviceMasked: string | null;
  boundDeviceLabel: string | null;
}

export interface PublicKeySummary {
  keyId: string;
  accessKeyMasked: string;
  label: string | null;
  status: EffectiveKeyStatus;
  validityMs: number;
  activatedAt: number;
  expiresAt: number;
  boundDeviceLabel: string | null;
}

export interface AdminDashboardStats {
  totalRegisteredUsers: number;
  totalGeneratedKeys: number;
  activeKeys: number;
  unusedKeys: number;
  expiredKeys: number;
  revokedKeys: number;
  disabledKeys: number;
  currentlyActivatedKeys: number;
}

export interface KeyAuditLogRecord {
  id: number;
  eventType: string;
  keyId: string | null;
  accessKey: string | null;
  deviceMasked: string | null;
  details: string | null;
  createdAt: number;
}

export interface AdminAuthStatus {
  authenticated: boolean;
  envConfigured: boolean;
  needsClaim: boolean;
}

export class AccessStoreError extends Error {
  public readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const MAX_USER_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days (clamped to key expiry)
const MIN_VALIDITY_MS = 60 * 1000; // 1 minute
const MAX_VALIDITY_MS = 3650 * 24 * 60 * 60 * 1000; // 10 years
const KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CUSTOM_KEY_PATTERN = /^[A-Z0-9][A-Z0-9_-]{3,63}$/;

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function sha256Buffer(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function maskDeviceId(deviceId: string | null): string | null {
  if (!deviceId) return null;
  if (deviceId.length <= 10) return `${deviceId.slice(0, 3)}***`;
  return `${deviceId.slice(0, 6)}…${deviceId.slice(-4)}`;
}

function maskAccessKey(accessKey: string): string {
  if (accessKey.length <= 8) return `${accessKey.slice(0, 2)}****${accessKey.slice(-2)}`;
  return `${accessKey.slice(0, 4)}••••${accessKey.slice(-4)}`;
}

function generateRandomToken(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString('base64url');
}

function generateFormattedAccessKey(prefix = 'VIP'): string {
  const cleanPrefix = prefix
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 10) || 'VIP';

  const randomSegment = (len: number): string => {
    const bytes = crypto.randomBytes(len);
    let out = '';
    for (let i = 0; i < len; i++) {
      out += KEY_ALPHABET[bytes[i] % KEY_ALPHABET.length];
    }
    return out;
  };

  // Exactly 12 characters after VIP: 3 groups of 4 characters (VIP-XXXX-XXXX-XXXX)
  return `${cleanPrefix}-${randomSegment(4)}-${randomSegment(4)}-${randomSegment(4)}`;
}

export function normalizeAccessKey(raw: string): string {
  return raw.trim().toUpperCase();
}

export function computeEffectiveStatus(
  row: {
    status: StoredKeyStatus;
    activated_at: number | null;
    expires_at: number | null;
  },
  now = Date.now(),
): EffectiveKeyStatus {
  if (row.status === 'REVOKED') return 'REVOKED';
  if (row.status === 'DISABLED') return 'DISABLED';
  // Rule 1 & 2: Creating a key never starts expiry. Unused keys strictly remain UNUSED.
  if (row.activated_at === null || row.expires_at === null) return 'UNUSED';
  // Rule 5 & 14: Mark EXPIRED only when server UTC time >= expires_at.
  if (now >= row.expires_at) return 'EXPIRED';
  return 'ACTIVE';
}

interface RawKeyRow {
  key_id: string;
  access_key: string;
  label: string | null;
  status: StoredKeyStatus;
  validity_ms: number;
  created_at: number;
  activated_at: number | null;
  expires_at: number | null;
  revoked_at: number | null;
  last_used_at: number | null;
  bound_device_id: string | null;
  bound_device_label: string | null;
}

export class AccessStore {
  private readonly db: DatabaseSync;

  constructor(dbPath: string = path.resolve(process.cwd(), 'data', 'vip-signal.db')) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS admin_credentials (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        password_hash TEXT NOT NULL,
        salt TEXT NOT NULL,
        claimed_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS admin_sessions (
        token_hash TEXT PRIMARY KEY,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS access_keys (
        key_id TEXT PRIMARY KEY,
        access_key TEXT NOT NULL UNIQUE,
        label TEXT,
        status TEXT NOT NULL CHECK (status IN ('UNUSED', 'ACTIVE', 'DISABLED', 'REVOKED')),
        validity_ms INTEGER NOT NULL CHECK (validity_ms >= 60000),
        created_at INTEGER NOT NULL,
        activated_at INTEGER,
        expires_at INTEGER,
        revoked_at INTEGER,
        last_used_at INTEGER,
        bound_device_id TEXT,
        bound_device_label TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_access_keys_status ON access_keys(status);
      CREATE INDEX IF NOT EXISTS idx_access_keys_device ON access_keys(bound_device_id);

      CREATE TABLE IF NOT EXISTS user_sessions (
        token_hash TEXT PRIMARY KEY,
        key_id TEXT NOT NULL REFERENCES access_keys(key_id) ON DELETE CASCADE,
        device_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_user_sessions_key ON user_sessions(key_id);

      CREATE TABLE IF NOT EXISTS key_audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_type TEXT NOT NULL,
        key_id TEXT,
        access_key TEXT,
        device_id TEXT,
        details TEXT,
        created_at INTEGER NOT NULL
      );
    `);
  }

  private logEvent(
    eventType: string,
    params: {
      keyId?: string | null;
      accessKey?: string | null;
      deviceId?: string | null;
      details?: string | null;
      createdAt?: number;
    } = {},
  ): void {
    this.db
      .prepare(
        `INSERT INTO key_audit_logs (event_type, key_id, access_key, device_id, details, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        eventType,
        params.keyId ?? null,
        params.accessKey ?? null,
        params.deviceId ?? null,
        params.details ? params.details.slice(0, 240) : null,
        params.createdAt ?? Date.now(),
      );

    // Keep audit logs bounded to the newest 500 records
    this.db
      .prepare(
        `DELETE FROM key_audit_logs
         WHERE id NOT IN (
           SELECT id FROM key_audit_logs ORDER BY id DESC LIMIT 500
         )`,
      )
      .run();
  }

  private toAccessKeyRecord(row: RawKeyRow, now: number): AccessKeyRecord {
    return {
      keyId: row.key_id,
      accessKey: row.access_key,
      label: row.label,
      storedStatus: row.status,
      effectiveStatus: computeEffectiveStatus(row, now),
      validityMs: Number(row.validity_ms),
      createdAt: Number(row.created_at),
      activatedAt: row.activated_at !== null ? Number(row.activated_at) : null,
      expiresAt: row.expires_at !== null ? Number(row.expires_at) : null,
      revokedAt: row.revoked_at !== null ? Number(row.revoked_at) : null,
      lastUsedAt: row.last_used_at !== null ? Number(row.last_used_at) : null,
      boundDeviceMasked: maskDeviceId(row.bound_device_id),
      boundDeviceLabel: row.bound_device_label,
    };
  }

  // ==================== ADMIN AUTH ====================

  public isEnvAdminConfigured(): boolean {
    const raw = process.env.ADMIN_PANEL_PASSWORD;
    return typeof raw === 'string' && raw.trim().length > 0;
  }

  public hasClaimedAdminCredential(): boolean {
    const row = this.db
      .prepare('SELECT id FROM admin_credentials WHERE id = 1')
      .get() as { id?: number } | undefined;
    return row?.id === 1;
  }

  public getAdminAuthStatus(adminSessionToken: string | null): AdminAuthStatus {
    const envConfigured = this.isEnvAdminConfigured();
    const needsClaim = !envConfigured && !this.hasClaimedAdminCredential();
    const authenticated = Boolean(
      adminSessionToken && this.validateAdminSession(adminSessionToken),
    );
    return { authenticated, envConfigured, needsClaim };
  }

  public claimAdminPassword(password: string): void {
    if (this.isEnvAdminConfigured()) {
      throw new AccessStoreError(
        409,
        'Admin password is already configured via server environment secrets.',
      );
    }
    const trimmed = password.trim();
    if (trimmed.length < 8 || trimmed.length > 128) {
      throw new AccessStoreError(400, 'Admin password must be between 8 and 128 characters.');
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(trimmed, salt, 64).toString('hex');
    const now = Date.now();

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const existing = this.db
        .prepare('SELECT id FROM admin_credentials WHERE id = 1')
        .get() as { id?: number } | undefined;
      if (existing?.id === 1) {
        throw new AccessStoreError(409, 'Admin password has already been claimed.');
      }
      this.db
        .prepare(
          `INSERT INTO admin_credentials (id, password_hash, salt, claimed_at)
           VALUES (1, ?, ?, ?)`,
        )
        .run(derived, salt, now);
      this.logEvent('ADMIN_CLAIMED', {
        details: 'Initial admin password claimed securely.',
        createdAt: now,
      });
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  public verifyAdminPassword(password: string): boolean {
    const provided = typeof password === 'string' ? password.trim() : '';
    if (!provided) return false;

    const envSecret = process.env.ADMIN_PANEL_PASSWORD?.trim();
    if (envSecret && envSecret.length > 0) {
      return crypto.timingSafeEqual(sha256Buffer(provided), sha256Buffer(envSecret));
    }

    const row = this.db
      .prepare('SELECT password_hash, salt FROM admin_credentials WHERE id = 1')
      .get() as { password_hash?: string; salt?: string } | undefined;

    if (!row?.password_hash || !row.salt) {
      return false;
    }

    const storedBuf = Buffer.from(row.password_hash, 'hex');
    const candidateBuf = crypto.scryptSync(provided, row.salt, 64);
    if (storedBuf.length !== candidateBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(storedBuf, candidateBuf);
  }

  public createAdminSession(): { token: string; expiresAt: number } {
    const now = Date.now();
    const token = generateRandomToken(32);
    const tokenHash = sha256Hex(token);
    const expiresAt = now + ADMIN_SESSION_TTL_MS;

    this.db
      .prepare('DELETE FROM admin_sessions WHERE expires_at <= ?')
      .run(now);

    this.db
      .prepare(
        `INSERT INTO admin_sessions (token_hash, created_at, expires_at, last_seen_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(tokenHash, now, expiresAt, now);

    return { token, expiresAt };
  }

  public validateAdminSession(token: string | null | undefined): boolean {
    if (!token || typeof token !== 'string') return false;
    const now = Date.now();
    const tokenHash = sha256Hex(token);
    const row = this.db
      .prepare('SELECT expires_at, last_seen_at FROM admin_sessions WHERE token_hash = ?')
      .get(tokenHash) as { expires_at?: number; last_seen_at?: number } | undefined;

    if (!row || typeof row.expires_at !== 'number') {
      return false;
    }
    if (now >= row.expires_at) {
      this.db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(tokenHash);
      return false;
    }
    if (typeof row.last_seen_at === 'number' && now - row.last_seen_at > 30_000) {
      this.db
        .prepare('UPDATE admin_sessions SET last_seen_at = ? WHERE token_hash = ?')
        .run(now, tokenHash);
    }
    return true;
  }

  public revokeAdminSession(token: string | null | undefined): void {
    if (!token) return;
    this.db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(sha256Hex(token));
  }

  // ==================== ADMIN KEY MANAGEMENT ====================

  public createKeys(params: {
    customKeys?: string[];
    generateCount?: number;
    prefix?: string;
    validityMs: number;
    label?: string | null;
  }): AccessKeyRecord[] {
    const validityMs = Math.floor(Number(params.validityMs));
    if (!Number.isFinite(validityMs) || validityMs < MIN_VALIDITY_MS || validityMs > MAX_VALIDITY_MS) {
      throw new AccessStoreError(
        400,
        'Validity duration must be between 1 minute and 3650 days.',
      );
    }

    const rawCustom = Array.isArray(params.customKeys) ? params.customKeys : [];
    const normalizedCustom = rawCustom
      .map((k) => normalizeAccessKey(String(k)))
      .filter((k) => k.length > 0);

    for (const key of normalizedCustom) {
      if (!CUSTOM_KEY_PATTERN.test(key)) {
        throw new AccessStoreError(
          400,
          `Invalid custom key "${key}". Use 4–64 characters: A–Z, 0–9, "-" or "_".`,
        );
      }
    }

    const uniqueCustom = Array.from(new Set(normalizedCustom));
    if (uniqueCustom.length !== normalizedCustom.length) {
      throw new AccessStoreError(400, 'Duplicate custom keys found in batch input.');
    }

    const generateCount = Math.max(0, Math.min(50, Math.floor(Number(params.generateCount ?? 0))));
    if (uniqueCustom.length === 0 && generateCount === 0) {
      throw new AccessStoreError(
        400,
        'Enter at least one custom key or select a number of keys to generate.',
      );
    }
    if (uniqueCustom.length > 50) {
      throw new AccessStoreError(400, 'Maximum 50 custom keys can be created per batch.');
    }

    const cleanLabel =
      typeof params.label === 'string' && params.label.trim().length > 0
        ? params.label.trim().slice(0, 64)
        : null;

    const now = Date.now();
    const keysToInsert: string[] = [...uniqueCustom];

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const checkStmt = this.db.prepare(
        'SELECT 1 FROM access_keys WHERE access_key = ?',
      );

      for (const key of uniqueCustom) {
        if (checkStmt.get(key)) {
          throw new AccessStoreError(409, `Access key "${key}" already exists.`);
        }
      }

      const generatedSet = new Set(keysToInsert);
      let attempts = 0;
      while (keysToInsert.length < uniqueCustom.length + generateCount) {
        if (++attempts > generateCount * 20 + 50) {
          throw new AccessStoreError(500, 'Failed to allocate unique generated keys.');
        }
        const candidate = generateFormattedAccessKey(params.prefix);
        if (!generatedSet.has(candidate) && !checkStmt.get(candidate)) {
          generatedSet.add(candidate);
          keysToInsert.push(candidate);
        }
      }

      const insertStmt = this.db.prepare(
        `INSERT INTO access_keys (
           key_id, access_key, label, status, validity_ms, created_at,
           activated_at, expires_at, revoked_at, last_used_at, bound_device_id, bound_device_label
         ) VALUES (?, ?, ?, 'UNUSED', ?, ?, NULL, NULL, NULL, NULL, NULL, NULL)`,
      );

      const createdRecords: AccessKeyRecord[] = [];
      for (const accessKey of keysToInsert) {
        const keyId = crypto.randomUUID();
        insertStmt.run(keyId, accessKey, cleanLabel, validityMs, now);
        this.logEvent('KEY_CREATED', {
          keyId,
          accessKey,
          details: `Created with ${Math.round(validityMs / 60_000)}m validity`,
          createdAt: now,
        });
        createdRecords.push({
          keyId,
          accessKey,
          label: cleanLabel,
          storedStatus: 'UNUSED',
          effectiveStatus: 'UNUSED',
          validityMs,
          createdAt: now,
          activatedAt: null,
          expiresAt: null,
          revokedAt: null,
          lastUsedAt: null,
          boundDeviceMasked: null,
          boundDeviceLabel: null,
        });
      }

      this.db.exec('COMMIT');
      return createdRecords;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  public getOverview(filters: {
    search?: string;
    status?: string;
  } = {}): {
    stats: AdminDashboardStats;
    keys: AccessKeyRecord[];
    auditLogs: KeyAuditLogRecord[];
  } {
    const now = Date.now();
    const allRows = this.db
      .prepare('SELECT * FROM access_keys ORDER BY created_at DESC, rowid DESC')
      .all() as unknown as RawKeyRow[];

    const distinctDevices = new Set<string>();
    let activeKeys = 0;
    let unusedKeys = 0;
    let expiredKeys = 0;
    let revokedKeys = 0;
    let disabledKeys = 0;
    let currentlyActivatedKeys = 0;

    const mapped = allRows.map((row) => {
      if (row.bound_device_id) {
        distinctDevices.add(row.bound_device_id);
      }
      const record = this.toAccessKeyRecord(row, now);
      switch (record.effectiveStatus) {
        case 'ACTIVE':
          activeKeys++;
          break;
        case 'UNUSED':
          unusedKeys++;
          break;
        case 'EXPIRED':
          expiredKeys++;
          break;
        case 'REVOKED':
          revokedKeys++;
          break;
        case 'DISABLED':
          disabledKeys++;
          break;
      }
      if (
        row.activated_at !== null &&
        row.status !== 'REVOKED' &&
        (row.expires_at === null || now < row.expires_at)
      ) {
        currentlyActivatedKeys++;
      }
      return record;
    });

    const stats: AdminDashboardStats = {
      totalRegisteredUsers: distinctDevices.size,
      totalGeneratedKeys: mapped.length,
      activeKeys,
      unusedKeys,
      expiredKeys,
      revokedKeys,
      disabledKeys,
      currentlyActivatedKeys,
    };

    const search = filters.search?.trim().toUpperCase() ?? '';
    const statusFilter = filters.status?.trim().toUpperCase() ?? 'ALL';

    const filteredKeys = mapped.filter((k) => {
      if (statusFilter !== 'ALL' && k.effectiveStatus !== statusFilter) {
        return false;
      }
      if (!search) return true;
      return (
        k.accessKey.toUpperCase().includes(search) ||
        (k.label?.toUpperCase().includes(search) ?? false) ||
        (k.boundDeviceLabel?.toUpperCase().includes(search) ?? false) ||
        (k.boundDeviceMasked?.toUpperCase().includes(search) ?? false)
      );
    });

    const rawLogs = this.db
      .prepare(
        `SELECT id, event_type, key_id, access_key, device_id, details, created_at
         FROM key_audit_logs
         ORDER BY id DESC
         LIMIT 40`,
      )
      .all() as Array<{
      id: number;
      event_type: string;
      key_id: string | null;
      access_key: string | null;
      device_id: string | null;
      details: string | null;
      created_at: number;
    }>;

    const auditLogs: KeyAuditLogRecord[] = rawLogs.map((l) => ({
      id: Number(l.id),
      eventType: l.event_type,
      keyId: l.key_id,
      accessKey: l.access_key,
      deviceMasked: maskDeviceId(l.device_id),
      details: l.details,
      createdAt: Number(l.created_at),
    }));

    return { stats, keys: filteredKeys, auditLogs };
  }

  public revokeKey(keyId: string): AccessKeyRecord {
    const now = Date.now();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db
        .prepare('SELECT * FROM access_keys WHERE key_id = ?')
        .get(keyId) as RawKeyRow | undefined;
      if (!row) {
        throw new AccessStoreError(404, 'Access key not found.');
      }

      this.db
        .prepare(`UPDATE access_keys SET status = 'REVOKED', revoked_at = ? WHERE key_id = ?`)
        .run(now, keyId);
      this.db.prepare('DELETE FROM user_sessions WHERE key_id = ?').run(keyId);
      this.logEvent('KEY_REVOKED', {
        keyId,
        accessKey: row.access_key,
        deviceId: row.bound_device_id,
        details: 'Key revoked and active user sessions invalidated.',
        createdAt: now,
      });

      const updated = this.db
        .prepare('SELECT * FROM access_keys WHERE key_id = ?')
        .get(keyId) as unknown as RawKeyRow;
      this.db.exec('COMMIT');
      return this.toAccessKeyRecord(updated, now);
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  public toggleKeyActive(keyId: string): AccessKeyRecord {
    const now = Date.now();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db
        .prepare('SELECT * FROM access_keys WHERE key_id = ?')
        .get(keyId) as RawKeyRow | undefined;
      if (!row) {
        throw new AccessStoreError(404, 'Access key not found.');
      }
      if (row.status === 'REVOKED') {
        throw new AccessStoreError(400, 'Revoked keys cannot be reactivated.');
      }
      if (row.expires_at !== null && now >= row.expires_at) {
        throw new AccessStoreError(400, 'Expired keys cannot be reactivated.');
      }

      const nextStatus: StoredKeyStatus =
        row.status === 'DISABLED'
          ? row.activated_at !== null
            ? 'ACTIVE'
            : 'UNUSED'
          : 'DISABLED';

      this.db
        .prepare('UPDATE access_keys SET status = ? WHERE key_id = ?')
        .run(nextStatus, keyId);

      if (nextStatus === 'DISABLED') {
        this.db.prepare('DELETE FROM user_sessions WHERE key_id = ?').run(keyId);
        this.logEvent('KEY_DEACTIVATED', {
          keyId,
          accessKey: row.access_key,
          deviceId: row.bound_device_id,
          details: 'Key temporarily deactivated.',
          createdAt: now,
        });
      } else {
        this.logEvent('KEY_REACTIVATED', {
          keyId,
          accessKey: row.access_key,
          deviceId: row.bound_device_id,
          details: 'Key reactivated by admin.',
          createdAt: now,
        });
      }

      const updated = this.db
        .prepare('SELECT * FROM access_keys WHERE key_id = ?')
        .get(keyId) as unknown as RawKeyRow;
      this.db.exec('COMMIT');
      return this.toAccessKeyRecord(updated, now);
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  public deleteKey(keyId: string): void {
    const now = Date.now();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db
        .prepare('SELECT key_id, access_key, bound_device_id FROM access_keys WHERE key_id = ?')
        .get(keyId) as { key_id?: string; access_key?: string; bound_device_id?: string | null } | undefined;
      if (!row?.key_id) {
        throw new AccessStoreError(404, 'Access key not found.');
      }
      this.db.prepare('DELETE FROM access_keys WHERE key_id = ?').run(keyId);
      this.logEvent('KEY_DELETED', {
        keyId,
        accessKey: row.access_key ?? null,
        deviceId: row.bound_device_id ?? null,
        details: 'Key permanently deleted.',
        createdAt: now,
      });
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  // ==================== USER ACTIVATION & DEVICE BINDING ====================

  public activateKey(params: {
    rawKey: string;
    deviceId: string;
    deviceLabel?: string | null;
  }): { sessionToken: string; keySummary: PublicKeySummary } {
    const normalizedKey = normalizeAccessKey(params.rawKey);
    if (!normalizedKey) {
      throw new AccessStoreError(400, 'Please enter your VIP access key.');
    }
    if (!params.deviceId || params.deviceId.length < 16) {
      throw new AccessStoreError(400, 'Device binding identifier could not be established.');
    }

    const cleanDeviceLabel =
      typeof params.deviceLabel === 'string' && params.deviceLabel.trim().length > 0
        ? params.deviceLabel.trim().slice(0, 80)
        : 'Browser Device';
    const now = Date.now();

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const normalizedWithoutHyphens = normalizedKey.replace(/[^A-Z0-9]/g, '');
      const row = this.db
        .prepare(
          `SELECT * FROM access_keys
           WHERE access_key = ?
              OR REPLACE(access_key, '-', '') = ?`,
        )
        .get(normalizedKey, normalizedWithoutHyphens) as RawKeyRow | undefined;

      if (!row) {
        this.logEvent('KEY_ACTIVATION_REJECTED', {
          accessKey: normalizedKey,
          deviceId: params.deviceId,
          details: 'Invalid access key entered.',
          createdAt: now,
        });
        this.db.exec('COMMIT');
        throw new AccessStoreError(401, 'Invalid access key. Please check and try again.');
      }

      if (row.status === 'REVOKED') {
        this.logEvent('KEY_ACTIVATION_REJECTED', {
          keyId: row.key_id,
          accessKey: row.access_key,
          deviceId: params.deviceId,
          details: 'Attempted login with revoked key.',
          createdAt: now,
        });
        this.db.exec('COMMIT');
        throw new AccessStoreError(403, 'This access key has been revoked.');
      }

      if (row.status === 'DISABLED') {
        this.logEvent('KEY_ACTIVATION_REJECTED', {
          keyId: row.key_id,
          accessKey: row.access_key,
          deviceId: params.deviceId,
          details: 'Attempted login with deactivated key.',
          createdAt: now,
        });
        this.db.exec('COMMIT');
        throw new AccessStoreError(403, 'This access key has been deactivated by the admin.');
      }

      if (row.expires_at !== null && now >= row.expires_at) {
        this.logEvent('KEY_ACTIVATION_REJECTED', {
          keyId: row.key_id,
          accessKey: row.access_key,
          deviceId: params.deviceId,
          details: 'Attempted login with expired key.',
          createdAt: now,
        });
        this.db.exec('COMMIT');
        throw new AccessStoreError(403, 'This access key has expired.');
      }

      let activatedAt: number;
      let expiresAt: number;

      if (row.activated_at === null) {
        // First activation — atomically bind key to this device and start validity countdown.
        activatedAt = now;
        expiresAt = now + Number(row.validity_ms);

        const updateRes = this.db
          .prepare(
            `UPDATE access_keys
             SET status = 'ACTIVE',
                 activated_at = ?,
                 expires_at = ?,
                 last_used_at = ?,
                 bound_device_id = ?,
                 bound_device_label = ?
             WHERE key_id = ? AND activated_at IS NULL AND status = 'UNUSED'`,
          )
          .run(
            activatedAt,
            expiresAt,
            now,
            params.deviceId,
            cleanDeviceLabel,
            row.key_id,
          );

        if (updateRes.changes !== 1) {
          throw new AccessStoreError(409, 'Key activation conflict. Please try again.');
        }

        this.logEvent('KEY_ACTIVATED', {
          keyId: row.key_id,
          accessKey: row.access_key,
          deviceId: params.deviceId,
          details: `Bound to ${cleanDeviceLabel}`,
          createdAt: now,
        });
      } else {
        // Already activated — strictly enforce 1 Key = 1 User / 1 Device.
        if (row.bound_device_id !== params.deviceId) {
          this.logEvent('KEY_ACTIVATION_REJECTED', {
            keyId: row.key_id,
            accessKey: row.access_key,
            deviceId: params.deviceId,
            details: `Rejected second device (${cleanDeviceLabel}).`,
            createdAt: now,
          });
          this.db.exec('COMMIT');
          throw new AccessStoreError(
            403,
            'Access denied: This key is already bound to another user device.',
          );
        }

        activatedAt = Number(row.activated_at);
        expiresAt = Number(row.expires_at);

        this.db
          .prepare(
            `UPDATE access_keys
             SET last_used_at = ?, bound_device_label = COALESCE(?, bound_device_label)
             WHERE key_id = ?`,
          )
          .run(now, cleanDeviceLabel, row.key_id);

        this.logEvent('USER_LOGIN', {
          keyId: row.key_id,
          accessKey: row.access_key,
          deviceId: params.deviceId,
          details: `Authorized device re-login (${cleanDeviceLabel}).`,
          createdAt: now,
        });
      }

      const sessionToken = generateRandomToken(32);
      const tokenHash = sha256Hex(sessionToken);
      // Root cause fix: Key validity must never be cut short by artificial session token caps.
      // The session token is valid for the complete remaining key duration up to expiresAt.
      const sessionExpiresAt = expiresAt;

      this.db.prepare('DELETE FROM user_sessions WHERE expires_at <= ?').run(now);
      this.db
        .prepare(
          `INSERT INTO user_sessions (token_hash, key_id, device_id, created_at, expires_at, last_seen_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(tokenHash, row.key_id, params.deviceId, now, sessionExpiresAt, now);

      this.db.exec('COMMIT');

      return {
        sessionToken,
        keySummary: {
          keyId: row.key_id,
          accessKeyMasked: maskAccessKey(row.access_key),
          label: row.label,
          status: 'ACTIVE',
          validityMs: Number(row.validity_ms),
          activatedAt,
          expiresAt,
          boundDeviceLabel: cleanDeviceLabel,
        },
      };
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // Already committed before throwing AccessStoreError for rejected logins
      }
      throw err;
    }
  }

  public validateUserSession(
    token: string | null | undefined,
    deviceId: string | null | undefined,
  ): PublicKeySummary | null {
    if (!token || !deviceId) return null;
    const now = Date.now();
    const tokenHash = sha256Hex(token);

    const joined = this.db
      .prepare(
        `SELECT s.token_hash, s.device_id AS session_device_id, s.expires_at AS session_expires_at,
                s.last_seen_at,
                k.key_id, k.access_key, k.label, k.status, k.validity_ms,
                k.activated_at, k.expires_at, k.bound_device_id, k.bound_device_label
         FROM user_sessions s
         JOIN access_keys k ON k.key_id = s.key_id
         WHERE s.token_hash = ?`,
      )
      .get(tokenHash) as
      | {
          token_hash: string;
          session_device_id: string;
          session_expires_at: number;
          last_seen_at: number;
          key_id: string;
          access_key: string;
          label: string | null;
          status: StoredKeyStatus;
          validity_ms: number;
          activated_at: number | null;
          expires_at: number | null;
          bound_device_id: string | null;
          bound_device_label: string | null;
        }
      | undefined;

    if (!joined) return null;

    const isValid =
      joined.status === 'ACTIVE' &&
      joined.activated_at !== null &&
      joined.expires_at !== null &&
      now < joined.expires_at &&
      now < joined.session_expires_at &&
      joined.session_device_id === deviceId &&
      joined.bound_device_id === deviceId;

    if (!isValid) {
      this.db.prepare('DELETE FROM user_sessions WHERE token_hash = ?').run(tokenHash);
      return null;
    }

    if (now - joined.last_seen_at > 30_000) {
      this.db
        .prepare('UPDATE user_sessions SET last_seen_at = ? WHERE token_hash = ?')
        .run(now, tokenHash);
      this.db
        .prepare('UPDATE access_keys SET last_used_at = ? WHERE key_id = ?')
        .run(now, joined.key_id);
    }

    return {
      keyId: joined.key_id,
      accessKeyMasked: maskAccessKey(joined.access_key),
      label: joined.label,
      status: 'ACTIVE',
      validityMs: Number(joined.validity_ms),
      activatedAt: Number(joined.activated_at),
      expiresAt: Number(joined.expires_at),
      boundDeviceLabel: joined.bound_device_label,
    };
  }

  public resumeDeviceSession(
    deviceId: string | null | undefined,
  ): { sessionToken: string; keySummary: PublicKeySummary } | null {
    if (!deviceId || deviceId.length < 16) return null;
    const now = Date.now();

    const row = this.db
      .prepare(
        `SELECT * FROM access_keys
         WHERE bound_device_id = ?
           AND status = 'ACTIVE'
           AND activated_at IS NOT NULL
           AND expires_at IS NOT NULL
           AND expires_at > ?
         ORDER BY expires_at DESC
         LIMIT 1`,
      )
      .get(deviceId, now) as unknown as RawKeyRow | undefined;

    if (!row) return null;

    const sessionToken = generateRandomToken(32);
    const tokenHash = sha256Hex(sessionToken);
    const sessionExpiresAt = Number(row.expires_at);

    this.db.prepare('DELETE FROM user_sessions WHERE device_id = ? OR expires_at <= ?').run(deviceId, now);
    this.db
      .prepare(
        `INSERT INTO user_sessions (token_hash, key_id, device_id, created_at, expires_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(tokenHash, row.key_id, deviceId, now, sessionExpiresAt, now);

    this.db
      .prepare('UPDATE access_keys SET last_used_at = ? WHERE key_id = ?')
      .run(now, row.key_id);

    return {
      sessionToken,
      keySummary: {
        keyId: row.key_id,
        accessKeyMasked: maskAccessKey(row.access_key),
        label: row.label,
        status: 'ACTIVE',
        validityMs: Number(row.validity_ms),
        activatedAt: Number(row.activated_at),
        expiresAt: Number(row.expires_at),
        boundDeviceLabel: row.bound_device_label,
      },
    };
  }

  public getKeyDetailsAndAudit(keyId: string): {
    key: AccessKeyRecord;
    auditLogs: KeyAuditLogRecord[];
  } | null {
    const now = Date.now();
    const row = this.db
      .prepare('SELECT * FROM access_keys WHERE key_id = ?')
      .get(keyId) as unknown as RawKeyRow | undefined;

    if (!row) return null;

    const rawLogs = this.db
      .prepare(
        `SELECT id, event_type, key_id, access_key, device_id, details, created_at
         FROM key_audit_logs
         WHERE key_id = ? OR access_key = ?
         ORDER BY id DESC
         LIMIT 50`,
      )
      .all(row.key_id, row.access_key) as Array<{
        id: number;
        event_type: string;
        key_id: string | null;
        access_key: string | null;
        device_id: string | null;
        details: string | null;
        created_at: number;
      }>;

    return {
      key: this.toAccessKeyRecord(row, now),
      auditLogs: rawLogs.map((l) => ({
        id: Number(l.id),
        eventType: l.event_type,
        keyId: l.key_id,
        accessKey: l.access_key,
        deviceMasked: maskDeviceId(l.device_id),
        details: l.details,
        createdAt: Number(l.created_at),
      })),
    };
  }

  public logoutUserSession(token: string | null | undefined): void {
    if (!token) return;
    const tokenHash = sha256Hex(token);
    const row = this.db
      .prepare(
        `SELECT s.key_id, s.device_id, k.access_key
         FROM user_sessions s
         LEFT JOIN access_keys k ON k.key_id = s.key_id
         WHERE s.token_hash = ?`,
      )
      .get(tokenHash) as
      | { key_id?: string; device_id?: string; access_key?: string }
      | undefined;

    this.db.prepare('DELETE FROM user_sessions WHERE token_hash = ?').run(tokenHash);

    if (row?.key_id) {
      this.logEvent('USER_LOGOUT', {
        keyId: row.key_id,
        accessKey: row.access_key ?? null,
        deviceId: row.device_id ?? null,
        details: 'User logged out while keeping device binding.',
      });
    }
  }

  public close(): void {
    this.db.close();
  }
}
