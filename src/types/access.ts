export type EffectiveKeyStatus = 'UNUSED' | 'ACTIVE' | 'EXPIRED' | 'DISABLED' | 'REVOKED';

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

export interface AdminAuthStatus {
  authenticated: boolean;
  envConfigured: boolean;
  needsClaim: boolean;
}

export interface AccessKeyRecord {
  keyId: string;
  accessKey: string;
  label: string | null;
  storedStatus: 'UNUSED' | 'ACTIVE' | 'DISABLED' | 'REVOKED';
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

export interface AdminOverviewResponse {
  stats: AdminDashboardStats;
  keys: AccessKeyRecord[];
  auditLogs: KeyAuditLogRecord[];
}

export const VALIDITY_PRESETS = [
  { label: '1 Day', days: 1, ms: 1 * 24 * 60 * 60 * 1000 },
  { label: '3 Days', days: 3, ms: 3 * 24 * 60 * 60 * 1000 },
  { label: '7 Days', days: 7, ms: 7 * 24 * 60 * 60 * 1000 },
  { label: '15 Days', days: 15, ms: 15 * 24 * 60 * 60 * 1000 },
  { label: '30 Days', days: 30, ms: 30 * 24 * 60 * 60 * 1000 },
  { label: '90 Days', days: 90, ms: 90 * 24 * 60 * 60 * 1000 },
];

export function formatValidityDuration(ms: number): string {
  const totalMinutes = Math.round(ms / 60_000);
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const totalHours = Math.round(totalMinutes / 60);
  if (totalHours < 24) return `${totalHours} hr${totalHours > 1 ? 's' : ''}`;
  const days = Math.round(totalHours / 24);
  return `${days} Day${days > 1 ? 's' : ''}`;
}

export function formatShortDateTime(ms: number | null): string {
  if (!ms) return '—';
  return new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const formatDateTime = formatShortDateTime;

export function formatFullDateTime(ms: number | null): string {
  if (!ms) return '—';
  return new Date(ms).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatUtcDateTime(ms: number | null): string {
  if (!ms) return '—';
  const d = new Date(ms);
  return d.toUTCString().replace('GMT', 'UTC');
}

export function formatRemainingTime(
  expiresAt: number | null,
  validityMs: number,
  now = Date.now(),
): { text: string; urgent: boolean; expired: boolean; pending: boolean } {
  if (!expiresAt) {
    return {
      text: `${formatValidityDuration(validityMs)} (starts on 1st use)`,
      urgent: false,
      expired: false,
      pending: true,
    };
  }

  const diffMs = expiresAt - now;
  if (diffMs <= 0) {
    return {
      text: 'Expired',
      urgent: false,
      expired: true,
      pending: false,
    };
  }

  const totalMinutes = Math.floor(diffMs / 60_000);
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;

  let text = '';
  if (days > 0) {
    text = `${days}d ${hours}h left`;
  } else if (hours > 0) {
    text = `${hours}h ${minutes}m left`;
  } else {
    text = `${Math.max(1, minutes)}m left`;
  }

  return {
    text,
    urgent: diffMs <= 24 * 60 * 60 * 1000,
    expired: false,
    pending: false,
  };
}

export async function copyTextSafely(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
