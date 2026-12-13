import {
  Activity,
  AlertCircle,
  Ban,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Flame,
  Info,
  KeyRound,
  Laptop,
  LogOut,
  Plus,
  Power,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  VALIDITY_PRESETS,
  copyTextSafely,
  formatDateTime,
  formatFullDateTime,
  formatRemainingTime,
  formatShortDateTime,
  formatUtcDateTime,
  formatValidityDuration,
  type AccessKeyRecord,
  type AdminOverviewResponse,
  type EffectiveKeyStatus,
  type KeyAuditLogRecord,
} from '../types/access';
import { RoyalLogo } from './RoyalLogo';

interface AdminDashboardProps {
  onFetchOverview: (search: string, status: string) => Promise<AdminOverviewResponse>;
  onCreateKeys: (payload: {
    customKeys?: string[];
    generateCount?: number;
    prefix?: string;
    validityMs: number;
    label?: string | null;
  }) => Promise<AccessKeyRecord[]>;
  onRevokeKey: (keyId: string) => Promise<void>;
  onToggleKey: (keyId: string) => Promise<void>;
  onDeleteKey: (keyId: string) => Promise<void>;
  onFetchKeyDetails?: (keyId: string) => Promise<{ key: AccessKeyRecord; auditLogs: KeyAuditLogRecord[] }>;
  onOpenLiveSignal: () => void;
  onLogout: () => Promise<void>;
}

const STATUS_FILTERS = [
  { value: 'ALL', label: 'All Keys' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'UNUSED', label: 'Unused' },
  { value: 'EXPIRED', label: 'Expired' },
  { value: 'REVOKED', label: 'Revoked' },
];

function generateClientCodeCandidate(prefix = 'VIP'): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const segment = (len: number) => {
    let s = '';
    for (let i = 0; i < len; i++) {
      s += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return s;
  };
  // Exactly 12 characters after VIP (3 groups of 4 characters: VIP-XXXX-XXXX-XXXX)
  return `${prefix.trim().toUpperCase() || 'VIP'}-${segment(4)}-${segment(4)}-${segment(4)}`;
}

export function AdminDashboard({
  onFetchOverview,
  onCreateKeys,
  onRevokeKey,
  onToggleKey,
  onDeleteKey,
  onFetchKeyDetails,
  onOpenLiveSignal,
  onLogout,
}: AdminDashboardProps) {
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Key creation state
  const [customKeyName, setCustomKeyName] = useState('');
  const [keyLabel, setKeyLabel] = useState('');
  const [batchCount, setBatchCount] = useState(1);
  const [selectedPresetDays, setSelectedPresetDays] = useState<number>(7);
  const [isCustomValidity, setIsCustomValidity] = useState(false);
  const [customVal, setCustomVal] = useState(7);
  const [customUnit, setCustomUnit] = useState<'days' | 'hours'>('days');
  const [creating, setCreating] = useState(false);
  const [lastCreated, setLastCreated] = useState<AccessKeyRecord[]>([]);

  // Selection & copy
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);
  const [copiedBatch, setCopiedBatch] = useState(false);

  // Actions & Details Modal
  const [confirmModal, setConfirmModal] = useState<{
    key: AccessKeyRecord;
    action: 'revoke' | 'delete';
  } | null>(null);
  const [detailsKey, setDetailsKey] = useState<AccessKeyRecord | null>(null);
  const [detailsAuditLogs, setDetailsAuditLogs] = useState<KeyAuditLogRecord[]>([]);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [busyKeyId, setBusyKeyId] = useState<string | null>(null);

  const effectiveValidityMs = useMemo(() => {
    if (!isCustomValidity) {
      return selectedPresetDays * 24 * 60 * 60 * 1000;
    }
    const mult = customUnit === 'days' ? 86_400_000 : 3_600_000;
    return Math.max(3_600_000, Math.floor(customVal * mult));
  }, [isCustomValidity, selectedPresetDays, customVal, customUnit]);

  const loadOverview = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const data = await onFetchOverview(searchQuery, statusFilter);
        setOverview(data);
        setSelectedIds((prev) => {
          const valid = new Set(data.keys.map((k) => k.keyId));
          const next = new Set<string>();
          for (const id of prev) {
            if (valid.has(id)) next.add(id);
          }
          return next;
        });
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to load key data.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [onFetchOverview, searchQuery, statusFilter],
  );

  useEffect(() => {
    void loadOverview(false);
  }, [loadOverview]);

  async function handleCreateKey() {
    setActionError(null);
    setActionSuccess(null);
    const trimmedInput = customKeyName.trim().toUpperCase();

    // Check if admin provided custom key(s) or wants generated key(s)
    const customList = trimmedInput
      ? trimmedInput.split(/[\n,]+/).map((s) => s.trim().toUpperCase()).filter(Boolean)
      : [];

    const generateCount = customList.length === 0 ? Math.max(1, Math.min(50, batchCount)) : 0;

    setCreating(true);
    try {
      const created = await onCreateKeys({
        customKeys: customList,
        generateCount,
        prefix: 'VIP',
        validityMs: effectiveValidityMs,
        label: keyLabel.trim() || null,
      });

      setLastCreated(created);
      setCustomKeyName('');
      setKeyLabel('');
      setBatchCount(1);
      setActionSuccess(
        `Successfully created ${created.length} VIP Access Key${created.length > 1 ? 's' : ''}!`,
      );
      await loadOverview(true);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to create access key.');
    } finally {
      setCreating(false);
    }
  }

  async function handleCopySingle(keyId: string, accessKey: string) {
    const ok = await copyTextSafely(accessKey);
    if (ok) {
      setCopiedKeyId(keyId);
      window.setTimeout(() => setCopiedKeyId((cur) => (cur === keyId ? null : cur)), 1800);
    }
  }

  async function handleCopySelected() {
    if (!overview) return;
    const text = overview.keys
      .filter((k) => selectedIds.has(k.keyId))
      .map((k) => k.accessKey)
      .join('\n');
    if (!text) return;
    const ok = await copyTextSafely(text);
    if (ok) {
      setCopiedBatch(true);
      window.setTimeout(() => setCopiedBatch(false), 1800);
    }
  }

  async function handleOpenDetails(key: AccessKeyRecord) {
    setDetailsKey(key);
    setDetailsAuditLogs([]);
    if (onFetchKeyDetails) {
      setLoadingDetails(true);
      try {
        const res = await onFetchKeyDetails(key.keyId);
        setDetailsKey(res.key);
        setDetailsAuditLogs(res.auditLogs);
      } catch {
        // Use current key record if fetch fails
      } finally {
        setLoadingDetails(false);
      }
    }
  }

  async function handleExecuteAction(keyId: string, type: 'revoke' | 'delete') {
    setActionError(null);
    setActionSuccess(null);
    setBusyKeyId(keyId);
    try {
      if (type === 'revoke') {
        await onRevokeKey(keyId);
        setActionSuccess('Access key revoked successfully. Active device access stopped immediately.');
      } else {
        await onDeleteKey(keyId);
        setActionSuccess('Access key deleted permanently.');
      }
      setConfirmModal(null);
      if (detailsKey?.keyId === keyId) {
        setDetailsKey(null);
      }
      await loadOverview(true);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : `Failed to ${type} key.`);
    } finally {
      setBusyKeyId(null);
    }
  }

  const stats = overview?.stats;
  const keys = overview?.keys ?? [];

  return (
    <div className="space-y-5 pb-12">
      {/* 1. TOP HEADER CONSOLE */}
      <header className="rounded-3xl border border-[#FF9E2C]/50 bg-gradient-to-r from-[#071638]/95 via-[#0F275E]/95 to-[#1E1408]/90 p-4 sm:p-5 shadow-[0_16px_40px_-14px_rgba(2,10,32,0.8)] backdrop-blur-md">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <RoyalLogo size="mini" />
            <div>
              <div className="inline-flex items-center gap-1.5 text-[10px] sm:text-[11px] font-extrabold tracking-[0.2em] text-[#F6DC8C] uppercase">
                <Sparkles className="h-3 w-3 text-[#FFBE55]" aria-hidden="true" />
                <span>PREMIUM VIP SYSTEM</span>
              </div>
              <h1 className="font-display text-lg sm:text-2xl font-black tracking-[0.08em] text-[#FFFDF9]">
                KEY CONTROL PANEL
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenLiveSignal}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#FF9E2C]/70 bg-[#FF8C1A]/20 px-3.5 py-2 text-xs font-black tracking-[0.08em] text-[#FFE4AD] shadow-xs transition hover:bg-[#FF8C1A]/35"
            >
              <Activity className="h-3.5 w-3.5 text-[#FFBE55]" aria-hidden="true" />
              <span>Live Signal</span>
            </button>

            <button
              type="button"
              onClick={() => void loadOverview(true)}
              disabled={refreshing}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#FF9E2C]/40 bg-[#071535] px-3 py-2 text-xs font-bold text-[#E2ECFF] transition hover:border-[#FFBE55] disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <button
              type="button"
              onClick={() => void onLogout()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#F87171]/40 bg-[#7F1D1D]/60 px-3 py-2 text-xs font-bold text-[#FEE2E2] transition hover:bg-[#991B1B]/80"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </header>

      {/* ALERT BANNERS */}
      {actionError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-[#F87171]/55 bg-[#450A0A]/90 px-4 py-3 text-xs font-semibold text-[#FEE2E2]"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#FCA5A5]" aria-hidden="true" />
          <span>{actionError}</span>
        </div>
      ) : null}

      {actionSuccess ? (
        <div
          role="status"
          className="flex items-center justify-between gap-2.5 rounded-2xl border border-[#10B981]/55 bg-[#064E3B]/85 px-4 py-3 text-xs font-semibold text-[#D1FAE5]"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#6EE7B7]" aria-hidden="true" />
            <span>{actionSuccess}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionSuccess(null)}
            className="cursor-pointer text-[11px] font-bold text-[#A7F3D0] hover:underline"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {/* 2. THE 4 PRIMARY METRIC CARDS REQUIRED BY SPEC */}
      <section aria-label="Key Status Counters" className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {/* Active Keys */}
        <div className="rounded-2xl border border-[#10B981]/55 bg-gradient-to-b from-[#063327]/90 to-[#031B15]/95 p-3.5 sm:p-4 shadow-[0_8px_24px_-8px_rgba(16,185,129,0.3)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold tracking-[0.14em] uppercase text-[#6EE7B7]">
              Active Keys
            </span>
            <Flame className="h-4 w-4 text-[#10B981]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-3xl font-black text-[#A7F3D0] tabular-nums">
            {loading && !stats ? '—' : stats?.activeKeys ?? 0}
          </p>
          <p className="text-[10px] text-[#A7F3D0]/70 mt-0.5">Device bound & within validity</p>
        </div>

        {/* Unused Keys */}
        <div className="rounded-2xl border border-[#60A5FA]/55 bg-gradient-to-b from-[#0C2758]/90 to-[#061738]/95 p-3.5 sm:p-4 shadow-[0_8px_24px_-8px_rgba(96,165,250,0.3)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold tracking-[0.14em] uppercase text-[#93C5FD]">
              Unused Keys
            </span>
            <Sparkles className="h-4 w-4 text-[#60A5FA]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-3xl font-black text-[#BFDBFE] tabular-nums">
            {loading && !stats ? '—' : stats?.unusedKeys ?? 0}
          </p>
          <p className="text-[10px] text-[#93C5FD]/70 mt-0.5">Ready for first user activation</p>
        </div>

        {/* Expired Keys */}
        <div className="rounded-2xl border border-[#F59E0B]/55 bg-gradient-to-b from-[#3D2305]/90 to-[#221302]/95 p-3.5 sm:p-4 shadow-[0_8px_24px_-8px_rgba(245,158,11,0.3)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold tracking-[0.14em] uppercase text-[#FCD34D]">
              Expired Keys
            </span>
            <Clock className="h-4 w-4 text-[#F59E0B]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-3xl font-black text-[#FDE68A] tabular-nums">
            {loading && !stats ? '—' : stats?.expiredKeys ?? 0}
          </p>
          <p className="text-[10px] text-[#FDE68A]/70 mt-0.5">Validity ended by server UTC</p>
        </div>

        {/* Revoked Keys */}
        <div className="rounded-2xl border border-[#EF4444]/55 bg-gradient-to-b from-[#3D0A0A]/90 to-[#200404]/95 p-3.5 sm:p-4 shadow-[0_8px_24px_-8px_rgba(239,68,68,0.3)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold tracking-[0.14em] uppercase text-[#FCA5A5]">
              Revoked Keys
            </span>
            <Ban className="h-4 w-4 text-[#EF4444]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-3xl font-black text-[#FECACA] tabular-nums">
            {loading && !stats ? '—' : stats?.revokedKeys ?? 0}
          </p>
          <p className="text-[10px] text-[#FECACA]/70 mt-0.5">Immediately terminated</p>
        </div>
      </section>

      {/* 3. CREATE NEW KEY CONTROL CARD */}
      <section
        aria-label="Create VIP Access Key"
        className="rounded-3xl border border-[#FF9E2C]/55 bg-gradient-to-b from-[#0A1D4A]/96 via-[#0F2860]/95 to-[#071536]/98 p-4 sm:p-6 shadow-[0_20px_48px_-16px_rgba(2,10,32,0.85)] space-y-4"
      >
        <div className="flex items-center justify-between gap-2 border-b border-[#FF9E2C]/30 pb-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#06122E] border border-[#FF9E2C]/60 text-[#FFBE55]">
              <KeyRound className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-display text-sm sm:text-base font-black tracking-[0.08em] text-[#FFFDF9]">
                CREATE NEW VIP ACCESS KEY
              </h2>
              <p className="text-[11px] text-[#C4D6F6]">
                Configure key code, select duration, and issue single-device access
              </p>
            </div>
          </div>
          <span className="rounded-full bg-[#FF8C1A]/20 border border-[#FF9E2C]/50 px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-[#FFD27D]">
            ADMIN EXCLUSIVE
          </span>
        </div>

        {/* Custom Key Code & Note */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-7 space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="custom-key-input"
                className="block text-[11px] font-extrabold tracking-[0.1em] uppercase text-[#FFD27D]"
              >
                Custom Key Name / Code
              </label>
              <button
                type="button"
                onClick={() => setCustomKeyName(generateClientCodeCandidate('VIP'))}
                className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-bold text-[#93C5FD] hover:text-[#BFDBFE]"
              >
                <Wand2 className="h-3 w-3" aria-hidden="true" />
                <span>🎲 Generate 12-Char Code</span>
              </button>
            </div>
            <input
              id="custom-key-input"
              type="text"
              autoCapitalize="characters"
              placeholder="e.g. VIP-7A8B-9C0D-1E2F or leave blank for auto"
              value={customKeyName}
              onChange={(e) => setCustomKeyName(e.target.value.toUpperCase())}
              className="w-full rounded-2xl border border-[#FF9E2C]/50 bg-[#06122E] px-4 py-3 font-mono text-sm font-bold tracking-[0.08em] text-[#FFFDF9] placeholder-[#6B82B0] focus:border-[#FFBE55] focus:outline-none focus:ring-2 focus:ring-[#FF9E2C]/35"
            />
            <div className="flex items-center justify-between text-[10px] pt-0.5">
              <span className="text-[#94A3B8]">
                Format: <strong className="text-[#FFD27D]">VIP-XXXX-XXXX-XXXX</strong> (VIP के बाद कुल 12 अक्षर)
              </span>
              {customKeyName.trim() ? (
                <span className="font-mono text-[#A7F3D0] font-bold">
                  {(() => {
                    const clean = customKeyName.trim().toUpperCase();
                    const afterVip = clean.startsWith('VIP') ? clean.slice(3).replace(/[^A-Z0-9]/g, '') : clean.replace(/[^A-Z0-9]/g, '');
                    return `${afterVip.length}/12 chars after VIP`;
                  })()}
                </span>
              ) : null}
            </div>
          </div>

          <div className="sm:col-span-5 space-y-1.5">
            <label
              htmlFor="custom-label-input"
              className="block text-[11px] font-extrabold tracking-[0.1em] uppercase text-[#C4D6F6]"
            >
              Optional Client / User Note
            </label>
            <input
              id="custom-label-input"
              type="text"
              maxLength={64}
              placeholder="e.g. Rahul Patil · VIP Member"
              value={keyLabel}
              onChange={(e) => setKeyLabel(e.target.value)}
              className="w-full rounded-2xl border border-[#FF9E2C]/40 bg-[#06122E] px-4 py-3 text-sm font-medium text-[#FFFDF9] placeholder-[#6B82B0] focus:border-[#FFBE55] focus:outline-none"
            />
          </div>
        </div>

        {/* Validity Duration Selection (1d, 3d, 7d, 15d, 30d, 90d, custom) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold tracking-[0.1em] uppercase text-[#FFD27D]">
              Select Validity Duration ({formatValidityDuration(effectiveValidityMs)})
            </span>
            <span className="text-[10px] text-[#A7F3D0] font-bold">
              ✓ Timer starts ONLY after user activates
            </span>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-7 gap-2">
            {VALIDITY_PRESETS.map((p) => {
              const isSelected = !isCustomValidity && selectedPresetDays === p.days;
              return (
                <button
                  key={p.days}
                  type="button"
                  onClick={() => {
                    setIsCustomValidity(false);
                    setSelectedPresetDays(p.days);
                  }}
                  className={`cursor-pointer rounded-xl border py-2.5 px-2 text-center text-xs font-black tracking-wide transition ${
                    isSelected
                      ? 'border-[#FFBE55] bg-gradient-to-r from-[#FF9424] to-[#E0720A] text-[#05112E] shadow-[0_4px_16px_rgba(255,148,36,0.5)] scale-[1.02]'
                      : 'border-[#FF9E2C]/35 bg-[#06122E]/80 text-[#C4D6F6] hover:border-[#FF9E2C]/70 hover:text-[#FFFDF9]'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setIsCustomValidity(true)}
              className={`cursor-pointer rounded-xl border py-2.5 px-2 text-center text-xs font-black tracking-wide transition ${
                isCustomValidity
                  ? 'border-[#FFBE55] bg-gradient-to-r from-[#FF9424] to-[#E0720A] text-[#05112E] shadow-[0_4px_16px_rgba(255,148,36,0.5)] scale-[1.02]'
                  : 'border-[#FF9E2C]/35 bg-[#06122E]/80 text-[#C4D6F6] hover:border-[#FF9E2C]/70 hover:text-[#FFFDF9]'
              }`}
            >
              Custom
            </button>
          </div>

          {isCustomValidity ? (
            <div className="flex items-center gap-2 pt-1 max-w-sm">
              <input
                type="number"
                min={1}
                max={3650}
                value={customVal}
                onChange={(e) => setCustomVal(Math.max(1, Number(e.target.value) || 1))}
                aria-label="Custom duration amount"
                className="w-24 rounded-xl border border-[#FF9E2C]/50 bg-[#06122E] px-3 py-2 font-mono text-sm font-bold text-[#FFFDF9] focus:border-[#FFBE55] focus:outline-none"
              />
              <select
                value={customUnit}
                onChange={(e) => setCustomUnit(e.target.value as 'days' | 'hours')}
                aria-label="Custom duration unit"
                className="rounded-xl border border-[#FF9E2C]/50 bg-[#06122E] px-3 py-2 text-sm font-bold text-[#FFFDF9] focus:border-[#FFBE55] focus:outline-none"
              >
                <option value="days">Days</option>
                <option value="hours">Hours</option>
              </select>
            </div>
          ) : null}
        </div>

        {/* Batch Quantity + Submit Button */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-2 border-t border-[#FF9E2C]/25">
          <div className="flex items-center gap-2.5">
            <label htmlFor="batch-qty" className="text-xs font-bold text-[#C4D6F6]">
              Quantity to generate:
            </label>
            <input
              id="batch-qty"
              type="number"
              min={1}
              max={50}
              value={batchCount}
              onChange={(e) => setBatchCount(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
              disabled={Boolean(customKeyName.trim())}
              className="w-16 rounded-xl border border-[#FF9E2C]/40 bg-[#06122E] px-2.5 py-1.5 font-mono text-xs font-bold text-[#FFFDF9] text-center disabled:opacity-50"
            />
            {customKeyName.trim() ? (
              <span className="text-[10px] text-[#A7F3D0] font-semibold">
                (Custom name set — 1 key)
              </span>
            ) : null}
          </div>

          <button
            type="button"
            disabled={creating}
            onClick={() => void handleCreateKey()}
            className="cursor-pointer inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#FFBE55] via-[#FF9424] to-[#E0720A] px-6 py-3 font-display text-sm font-black tracking-[0.1em] text-[#05112E] shadow-[0_12px_28px_-10px_rgba(255,148,36,0.8)] transition hover:brightness-105 active:scale-[0.99] disabled:opacity-60"
          >
            <Plus className="h-4 w-4 stroke-[3]" aria-hidden="true" />
            <span>
              {creating
                ? 'CREATING KEY...'
                : customKeyName.trim()
                  ? 'CREATE CUSTOM KEY'
                  : `CREATE ${batchCount > 1 ? `${batchCount} VIP KEYS` : 'VIP ACCESS KEY'}`}
            </span>
          </button>
        </div>

        {/* Recently Created Quick-Copy Strip */}
        {lastCreated.length > 0 ? (
          <div className="rounded-2xl border border-[#10B981]/50 bg-[#064E3B]/45 p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-[#A7F3D0]">
                Newly Created ({lastCreated.length})
              </span>
              <button
                type="button"
                onClick={async () => {
                  const text = lastCreated.map((k) => k.accessKey).join('\n');
                  await copyTextSafely(text);
                  setActionSuccess('Copied all newly created keys to clipboard.');
                }}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[#10B981]/30 border border-[#10B981]/60 px-2.5 py-1 text-[11px] font-bold text-[#D1FAE5]"
              >
                <Copy className="h-3 w-3" aria-hidden="true" />
                <span>Copy All</span>
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {lastCreated.map((k) => (
                <button
                  key={k.keyId}
                  type="button"
                  onClick={() => void handleCopySingle(k.keyId, k.accessKey)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#FF9E2C]/60 bg-[#06122E] px-3 py-1.5 font-mono text-xs font-extrabold text-[#FFE4AD] hover:border-[#FFBE55]"
                >
                  <span>{k.accessKey}</span>
                  {copiedKeyId === k.keyId ? (
                    <Check className="h-3 w-3 text-[#6EE7B7]" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3 w-3 text-[#FFBE55]" aria-hidden="true" />
                  )}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </section>

      {/* 4. INDIVIDUAL KEY CARDS SECTION */}
      <section aria-label="Key Management" className="space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-black tracking-[0.08em] text-[#FFFDF9]">
              ACTIVE & GENERATED KEYS
            </h2>
            <p className="text-xs text-[#C4D6F6]">
              {keys.length} total keys matching criteria · 1 Key = 1 Device
            </p>
          </div>

          {selectedIds.size > 0 ? (
            <button
              type="button"
              onClick={() => void handleCopySelected()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#FFBE55] to-[#FF8C1A] px-3.5 py-2 text-xs font-black text-[#05112E]"
            >
              {copiedBatch ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedBatch ? 'Copied!' : `Copy Selected (${selectedIds.size})`}</span>
            </button>
          ) : null}
        </div>

        {/* Search + Filter Tabs */}
        <div className="space-y-2.5">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#93B4E8]"
              aria-hidden="true"
            />
            <input
              type="search"
              placeholder="Search key code, client name, or device label..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-2xl border border-[#FF9E2C]/40 bg-[#06122E] pl-10 pr-4 py-2.5 text-sm text-[#FFFDF9] placeholder-[#6B82B0] focus:border-[#FFBE55] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {STATUS_FILTERS.map((tab) => (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => setStatusFilter(tab.value)}
                  className={`cursor-pointer rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                    statusFilter === tab.value
                      ? 'border-[#FFBE55] bg-[#FF9424]/30 text-[#FFE4AD]'
                      : 'border-[#FF9E2C]/30 bg-[#071535] text-[#C4D6F6] hover:border-[#FF9E2C]/60'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {keys.length > 0 ? (
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-[#FFD27D]">
                <input
                  type="checkbox"
                  checked={selectedIds.size === keys.length && keys.length > 0}
                  onChange={() => {
                    if (selectedIds.size === keys.length) setSelectedIds(new Set());
                    else setSelectedIds(new Set(keys.map((k) => k.keyId)));
                  }}
                  className="h-4 w-4 accent-[#FF9E2C] cursor-pointer"
                />
                <span>Select All ({keys.length})</span>
              </label>
            ) : null}
          </div>
        </div>

        {/* 5. THE CLEAN INDIVIDUAL KEY CARDS (NOT BASIC TABLE) */}
        {loading ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-44 rounded-3xl border border-[#FF9E2C]/25 bg-[#0E2457]/70 animate-pulse"
              />
            ))}
          </div>
        ) : keys.length === 0 ? (
          <div className="rounded-3xl border border-[#FF9E2C]/35 bg-[#0A1A44]/80 px-4 py-10 text-center space-y-1.5">
            <p className="text-base font-bold text-[#FFD27D]">No VIP Keys Found</p>
            <p className="text-xs text-[#C4D6F6]">
              Create a custom key or change your search filter above.
            </p>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {keys.map((item) => {
              const isSelected = selectedIds.has(item.keyId);
              const remaining = formatRemainingTime(item.expiresAt, item.validityMs);
              const isRevoked = item.effectiveStatus === 'REVOKED';
              const isExpired = item.effectiveStatus === 'EXPIRED';
              const isUnused = item.effectiveStatus === 'UNUSED';
              const isActive = item.effectiveStatus === 'ACTIVE';

              const statusBadgeStyles = {
                ACTIVE: 'bg-[#064E3B]/80 text-[#6EE7B7] border-[#10B981]/60 shadow-[0_0_12px_rgba(16,185,129,0.3)]',
                UNUSED: 'bg-[#1E3A8A]/80 text-[#93C5FD] border-[#60A5FA]/60 shadow-[0_0_12px_rgba(96,165,250,0.3)]',
                EXPIRED: 'bg-[#78350F]/80 text-[#FCD34D] border-[#F59E0B]/60',
                DISABLED: 'bg-[#334155]/80 text-[#CBD5E1] border-[#94A3B8]/50',
                REVOKED: 'bg-[#7F1D1D]/80 text-[#FCA5A5] border-[#EF4444]/60 shadow-[0_0_12px_rgba(239,68,68,0.3)]',
              };

              return (
                <article
                  key={item.keyId}
                  className={`relative rounded-3xl border p-4 sm:p-5 flex flex-col justify-between gap-3.5 transition-all duration-200 shadow-[0_8px_24px_-10px_rgba(2,10,32,0.7)] ${
                    isActive
                      ? 'border-[#10B981]/50 bg-gradient-to-br from-[#081F4B]/95 via-[#0C2966]/95 to-[#05261F]/90'
                      : isUnused
                        ? 'border-[#FF9E2C]/50 bg-gradient-to-br from-[#0A1E4A]/95 via-[#0E2862]/95 to-[#1E1408]/90'
                        : isRevoked
                          ? 'border-[#EF4444]/40 bg-gradient-to-br from-[#260909]/95 via-[#180808]/95 to-[#090E20]/95'
                          : 'border-[#F59E0B]/40 bg-gradient-to-br from-[#201506]/95 via-[#15130A]/95 to-[#090E20]/95'
                  }`}
                >
                  {/* Top: Select + Key Code + Status Badge */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => {
                          setSelectedIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(item.keyId)) next.delete(item.keyId);
                            else next.add(item.keyId);
                            return next;
                          });
                        }}
                        aria-label={`Select ${item.accessKey}`}
                        className="h-4 w-4 shrink-0 accent-[#FF9E2C] cursor-pointer"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-base sm:text-lg font-black tracking-[0.06em] text-[#FFFDF9] break-all">
                            {item.accessKey}
                          </span>
                        </div>
                        {item.label ? (
                          <p className="text-[11px] font-bold text-[#FFD27D] truncate mt-0.5">
                            {item.label}
                          </p>
                        ) : null}
                      </div>
                    </div>

                    <span
                      className={`inline-flex items-center rounded-xl border px-2.5 py-1 font-mono text-[11px] font-black tracking-[0.08em] uppercase ${statusBadgeStyles[item.effectiveStatus]}`}
                    >
                      {item.effectiveStatus}
                    </span>
                  </div>

                  {/* Middle: Key Metadata Display */}
                  <div className="grid grid-cols-2 gap-2.5 rounded-2xl bg-[#06122E]/80 border border-[#FF9E2C]/20 p-3 text-xs">
                    <div>
                      <span className="block text-[10px] font-bold uppercase text-[#93B4E8]">
                        Duration
                      </span>
                      <span className="font-mono font-extrabold text-[#FFE4AD]">
                        {formatValidityDuration(item.validityMs)}
                      </span>
                    </div>

                    <div>
                      <span className="block text-[10px] font-bold uppercase text-[#93B4E8]">
                        Remaining
                      </span>
                      <span
                        className={`font-mono text-[11px] font-extrabold ${
                          isUnused
                            ? 'text-[#93C5FD]'
                            : isActive
                              ? remaining.urgent
                                ? 'text-[#FCD34D]'
                                : 'text-[#6EE7B7]'
                              : isExpired
                                ? 'text-[#FCA5A5]'
                                : 'text-[#FECACA]'
                        }`}
                      >
                        {remaining.text}
                      </span>
                    </div>

                    <div>
                      <span className="block text-[10px] font-bold uppercase text-[#93B4E8]">
                        Activated At
                      </span>
                      <span className="font-mono text-[11px] text-[#E2ECFF]">
                        {item.activatedAt ? formatShortDateTime(item.activatedAt) : 'Not activated'}
                      </span>
                    </div>

                    <div>
                      <span className="block text-[10px] font-bold uppercase text-[#93B4E8]">
                        Expiry Date
                      </span>
                      <span className="font-mono text-[11px] text-[#FFE4AD]">
                        {item.expiresAt ? formatShortDateTime(item.expiresAt) : 'Starts on 1st use'}
                      </span>
                    </div>

                    <div className="col-span-2 pt-1 border-t border-[#FF9E2C]/15">
                      <span className="block text-[10px] font-bold uppercase text-[#93B4E8]">
                        Bound User / Device
                      </span>
                      <span className="font-mono text-[11px] text-[#FFFDF9] truncate block">
                        {item.boundDeviceLabel
                          ? `${item.boundDeviceLabel} (${item.boundDeviceMasked ?? ''})`
                          : 'Unbound — awaiting 1st device'}
                      </span>
                    </div>
                  </div>

                  {/* Bottom: Action Buttons */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleCopySingle(item.keyId, item.accessKey)}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#FF9E2C]/40 bg-[#06122E] px-3 py-1.5 text-xs font-bold text-[#FFE4AD] hover:border-[#FFBE55]"
                    >
                      {copiedKeyId === item.keyId ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[#6EE7B7]" aria-hidden="true" />
                          <span className="text-[#6EE7B7]">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5 text-[#FFBE55]" aria-hidden="true" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleOpenDetails(item)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-[#60A5FA]/40 bg-[#142B5C] px-2.5 py-1.5 text-xs font-bold text-[#BFDBFE] hover:bg-[#1A3775]"
                      >
                        <Info className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Details</span>
                      </button>

                      {!isRevoked ? (
                        <button
                          type="button"
                          onClick={() => setConfirmModal({ key: item, action: 'revoke' })}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-[#F87171]/40 bg-[#7F1D1D]/60 px-2.5 py-1.5 text-xs font-bold text-[#FECACA] hover:bg-[#991B1B]/80"
                        >
                          <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Revoke</span>
                        </button>
                      ) : null}

                      <button
                        type="button"
                        onClick={() => setConfirmModal({ key: item, action: 'delete' })}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-[#94A3B8]/30 bg-[#1E293B]/60 px-2.5 py-1.5 text-xs font-bold text-[#CBD5E1] hover:border-[#EF4444]/60 hover:text-[#FCA5A5]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 6. KEY DETAILS MODAL */}
      {detailsKey ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-3.5 sm:p-5 bg-[#020817]/80 backdrop-blur-sm"
        >
          <div className="relative w-full max-w-lg rounded-3xl border border-[#FF9E2C]/50 bg-gradient-to-b from-[#0A1D4A] to-[#06122E] p-5 sm:p-6 shadow-[0_24px_64px_rgba(0,0,0,0.85)] max-h-[90dvh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between border-b border-[#FF9E2C]/30 pb-3">
              <div className="flex items-center gap-2">
                <KeyRound className="h-5 w-5 text-[#FFBE55]" aria-hidden="true" />
                <h3 className="font-display text-base font-black text-[#FFFDF9]">
                  VIP KEY SPECIFICATION
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailsKey(null)}
                className="cursor-pointer rounded-xl p-1.5 text-[#93B4E8] hover:text-[#FFFDF9]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {/* Key header banner */}
            <div className="rounded-2xl border border-[#FF9E2C]/40 bg-[#071638] p-4 flex items-center justify-between gap-3">
              <div>
                <span className="block text-[10px] font-bold uppercase text-[#93B4E8]">
                  Access Key Code
                </span>
                <span className="font-mono text-lg font-black text-[#FFE4AD] break-all">
                  {detailsKey.accessKey}
                </span>
                {detailsKey.label ? (
                  <p className="text-xs font-bold text-[#FFBE55] mt-0.5">{detailsKey.label}</p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => void handleCopySingle(detailsKey.keyId, detailsKey.accessKey)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-xl bg-gradient-to-r from-[#FFBE55] to-[#FF8C1A] px-3 py-1.5 text-xs font-black text-[#05112E]"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Copy</span>
              </button>
            </div>

            {/* Complete Timestamps Table */}
            <div className="space-y-2 rounded-2xl bg-[#061026] border border-[#FF9E2C]/25 p-3.5 text-xs">
              <div className="flex items-center justify-between border-b border-[#FF9E2C]/15 pb-2">
                <span className="font-bold text-[#93B4E8]">Effective Status</span>
                <span className="font-mono font-extrabold text-[#FFFDF9]">
                  {detailsKey.effectiveStatus}
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-[#FF9E2C]/15 pb-2">
                <span className="font-bold text-[#93B4E8]">Validity Duration</span>
                <span className="font-mono font-extrabold text-[#FFE4AD]">
                  {formatValidityDuration(detailsKey.validityMs)}
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-[#FF9E2C]/15 pb-2">
                <span className="font-bold text-[#93B4E8]">Created (Server UTC)</span>
                <span className="font-mono text-[#E2ECFF]">
                  {formatUtcDateTime(detailsKey.createdAt)}
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-[#FF9E2C]/15 pb-2">
                <span className="font-bold text-[#93B4E8]">Activated (Server UTC)</span>
                <span className="font-mono text-[#E2ECFF]">
                  {detailsKey.activatedAt
                    ? formatUtcDateTime(detailsKey.activatedAt)
                    : 'Not yet activated (starts on 1st use)'}
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-[#FF9E2C]/15 pb-2">
                <span className="font-bold text-[#93B4E8]">Exact Expiry (Server UTC)</span>
                <span className="font-mono text-[#FFE4AD]">
                  {detailsKey.expiresAt ? formatUtcDateTime(detailsKey.expiresAt) : 'Pending activation'}
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-[#FF9E2C]/15 pb-2">
                <span className="font-bold text-[#93B4E8]">Remaining Time</span>
                <span className="font-mono font-bold text-[#6EE7B7]">
                  {formatRemainingTime(detailsKey.expiresAt, detailsKey.validityMs).text}
                </span>
              </div>
              <div className="flex items-center justify-between pt-1">
                <span className="font-bold text-[#93B4E8]">Bound Device</span>
                <span className="font-mono text-[#FFFDF9]">
                  {detailsKey.boundDeviceLabel ?? 'None (Unbound)'}
                </span>
              </div>
            </div>

            {/* Audit Log for this key */}
            <div className="space-y-2">
              <span className="text-[11px] font-extrabold tracking-[0.1em] uppercase text-[#FFD27D]">
                Key Audit History
              </span>
              {loadingDetails ? (
                <div className="h-16 rounded-xl bg-[#071638] animate-pulse" />
              ) : detailsAuditLogs.length === 0 ? (
                <p className="text-xs text-[#93B4E8]">No recorded audit events for this key.</p>
              ) : (
                <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                  {detailsAuditLogs.map((log) => (
                    <div
                      key={log.id}
                      className="rounded-xl border border-[#FF9E2C]/20 bg-[#06122E] p-2 text-[11px] flex items-center justify-between gap-2"
                    >
                      <div>
                        <span className="font-mono font-bold text-[#FFBE55]">{log.eventType}</span>
                        {log.details ? (
                          <span className="text-[#C4D6F6] ml-2">{log.details}</span>
                        ) : null}
                      </div>
                      <span className="font-mono text-[10px] text-[#93B4E8] shrink-0">
                        {formatShortDateTime(log.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#FF9E2C]/25">
              {detailsKey.effectiveStatus !== 'REVOKED' ? (
                <button
                  type="button"
                  onClick={() => setConfirmModal({ key: detailsKey, action: 'revoke' })}
                  className="cursor-pointer rounded-xl border border-[#EF4444]/60 bg-[#7F1D1D]/70 px-3.5 py-2 text-xs font-bold text-[#FECACA] hover:bg-[#991B1B]"
                >
                  Revoke Key
                </button>
              ) : null}

              <button
                type="button"
                onClick={() => setConfirmModal({ key: detailsKey, action: 'delete' })}
                className="cursor-pointer rounded-xl border border-[#94A3B8]/30 bg-[#1E293B] px-3.5 py-2 text-xs font-bold text-[#CBD5E1] hover:text-[#FCA5A5]"
              >
                Delete Key
              </button>

              <button
                type="button"
                onClick={() => setDetailsKey(null)}
                className="cursor-pointer rounded-xl border border-[#FF9E2C]/50 bg-[#0B2252] px-4 py-2 text-xs font-bold text-[#F6DC8C]"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* 7. CONFIRM ACTION MODAL */}
      {confirmModal ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#020817]/85 backdrop-blur-sm"
        >
          <div className="w-full max-w-sm rounded-3xl border border-[#EF4444]/60 bg-[#110505] p-5 space-y-4 shadow-[0_20px_50px_rgba(239,68,68,0.3)]">
            <div className="flex items-center gap-2.5 text-[#F87171]">
              <ShieldAlert className="h-6 w-6 shrink-0" aria-hidden="true" />
              <h3 className="font-display text-base font-black uppercase text-[#FFFDF9]">
                Confirm {confirmModal.action === 'revoke' ? 'Revocation' : 'Deletion'}
              </h3>
            </div>

            <p className="text-xs text-[#FECACA] leading-relaxed">
              {confirmModal.action === 'revoke'
                ? `Revoking ${confirmModal.key.accessKey} will immediately cut off user access even before its scheduled expiry.`
                : `Deleting ${confirmModal.key.accessKey} will remove the key authorization and delete any active sessions permanently.`}
            </p>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="cursor-pointer rounded-xl border border-[#94A3B8]/30 bg-[#1E293B] px-3.5 py-2 text-xs font-bold text-[#CBD5E1]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyKeyId === confirmModal.key.keyId}
                onClick={() => void handleExecuteAction(confirmModal.key.keyId, confirmModal.action)}
                className="cursor-pointer rounded-xl border border-[#EF4444] bg-[#DC2626] px-4 py-2 text-xs font-black uppercase text-[#FFFDF9] hover:bg-[#B91C1C] disabled:opacity-50"
              >
                {busyKeyId === confirmModal.key.keyId
                  ? 'Processing...'
                  : `Yes, ${confirmModal.action === 'revoke' ? 'Revoke Key' : 'Delete Key'}`}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
