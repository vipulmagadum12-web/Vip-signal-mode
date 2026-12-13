import { AlertCircle, ArrowLeft, Eye, EyeOff, KeyRound, ShieldCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { AdminAuthStatus } from '../types/access';
import { RoyalLogo } from './RoyalLogo';

interface AdminLoginProps {
  adminStatus: AdminAuthStatus;
  onLogin: (password: string) => Promise<void>;
  onClaim: (password: string) => Promise<void>;
  onBack: () => void;
}

export function AdminLogin({ adminStatus, onLogin, onClaim, onBack }: AdminLoginProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isClaimMode = adminStatus.needsClaim;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMessage(null);

    if (isClaimMode) {
      if (password.trim().length < 8) {
        setErrorMessage('Admin password must be at least 8 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMessage('Passwords do not match.');
        return;
      }
      setSubmitting(true);
      try {
        await onClaim(password.trim());
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Failed to set admin password.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!password.trim()) {
      setErrorMessage('Please enter the admin password.');
      return;
    }

    setSubmitting(true);
    try {
      await onLogin(password.trim());
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Invalid admin password.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="relative mx-auto flex min-h-[82dvh] w-full max-w-md flex-col items-center justify-center py-6">
      <div className="w-full space-y-5">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#FF9E2C]/40 bg-[#06183E]/80 px-3 py-2 text-xs font-bold text-[#F6DC8C] transition hover:border-[#FFBE55]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back</span>
          </button>
          <span className="text-[11px] font-bold tracking-[0.16em] uppercase text-[#FFBE55]">
            ADMIN ACCESS
          </span>
        </div>

        <section
          aria-label={isClaimMode ? 'Claim Admin Password' : 'Admin Panel Login'}
          className="royal-card rounded-3xl p-5 sm:p-7 space-y-5"
        >
          <div className="flex items-center gap-3.5 border-b border-[#FF9E2C]/30 pb-4">
            <RoyalLogo size="mini" />
            <div>
              <h1 className="font-display text-lg font-black tracking-[0.08em] text-[#FFFDF9]">
                {isClaimMode ? 'CLAIM ADMIN PASSWORD' : 'ADMIN PANEL LOGIN'}
              </h1>
              <p className="text-xs text-[#C4D6F6]">
                {isClaimMode
                  ? 'First-run setup · Set your administrator password'
                  : 'Authorized administrator authentication'}
              </p>
            </div>
          </div>

          {isClaimMode ? (
            <div className="royal-card-champagne rounded-2xl px-3.5 py-3 text-xs leading-relaxed text-[#D8E5FC] space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-[#FFD27D]">
                <KeyRound className="h-3.5 w-3.5 text-[#FFBE55]" aria-hidden="true" />
                <span>Initial Admin Setup</span>
              </div>
              <p>
                No <code className="font-mono text-[#FFE4AD]">ADMIN_PANEL_PASSWORD</code> secret is
                currently set on the server. Claim an admin password below to lock this console
                (configuring <code className="font-mono text-[#FFE4AD]">ADMIN_PANEL_PASSWORD</code>{' '}
                in Secrets will override it).
              </p>
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="admin-password-input"
                className="block text-[11px] font-extrabold tracking-[0.14em] uppercase text-[#FFD27D]"
              >
                {isClaimMode ? 'New Admin Password' : 'Admin Password'}
              </label>
              <div className="relative">
                <input
                  id="admin-password-input"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={isClaimMode ? 'new-password' : 'current-password'}
                  placeholder="Enter administrator password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  disabled={submitting}
                  className="w-full rounded-2xl border border-[#FF9E2C]/55 bg-[#06122E]/90 px-4 py-3.5 pr-11 text-sm font-semibold text-[#FFFDF9] placeholder-[#6B82B0] focus:border-[#FFBE55] focus:outline-none focus:ring-2 focus:ring-[#FF9E2C]/35"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer rounded-lg p-1.5 text-[#BBD0F6] hover:text-[#FFFDF9]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {isClaimMode ? (
              <div className="space-y-1.5">
                <label
                  htmlFor="admin-password-confirm"
                  className="block text-[11px] font-extrabold tracking-[0.14em] uppercase text-[#FFD27D]"
                >
                  Confirm Admin Password
                </label>
                <input
                  id="admin-password-confirm"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="Re-enter administrator password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  disabled={submitting}
                  className="w-full rounded-2xl border border-[#FF9E2C]/55 bg-[#06122E]/90 px-4 py-3.5 text-sm font-semibold text-[#FFFDF9] placeholder-[#6B82B0] focus:border-[#FFBE55] focus:outline-none focus:ring-2 focus:ring-[#FF9E2C]/35"
                />
              </div>
            ) : null}

            {errorMessage ? (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-2xl border border-[#F87171]/45 bg-[#450A0A]/80 px-3.5 py-3 text-xs font-semibold text-[#FEE2E2]"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#FCA5A5]" aria-hidden="true" />
                <span>{errorMessage}</span>
              </div>
            ) : null}

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#FFBE55] via-[#FF9424] to-[#E0720A] px-5 py-3.5 font-display text-sm font-black tracking-[0.12em] text-[#05112E] shadow-[0_12px_28px_-10px_rgba(255,148,36,0.7)] transition hover:brightness-105 disabled:opacity-60"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>
                {submitting
                  ? 'AUTHENTICATING...'
                  : isClaimMode
                    ? 'SET PASSWORD & ENTER PANEL'
                    : 'UNLOCK ADMIN PANEL'}
              </span>
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
