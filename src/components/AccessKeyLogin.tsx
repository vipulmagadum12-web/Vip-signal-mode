import { AlertCircle, Crown, KeyRound, Lock, Star } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { RoyalLogo } from './RoyalLogo';

interface AccessKeyLoginProps {
  onActivate: (key: string) => Promise<void>;
  onOpenAdmin: () => void;
  externalError?: string | null;
}

export function AccessKeyLogin({
  onActivate,
  onOpenAdmin,
  externalError,
}: AccessKeyLoginProps) {
  const [keyInput, setKeyInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const displayedError = errorMessage ?? externalError ?? null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = keyInput.trim().toUpperCase();
    if (!trimmed) {
      setErrorMessage('Please enter your VIP access key.');
      return;
    }
    setErrorMessage(null);
    setSubmitting(true);
    try {
      await onActivate(trimmed);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to verify access key.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="relative mx-auto flex min-h-[82dvh] w-full max-w-md flex-col items-center justify-center py-6">
      <div className="w-full space-y-6">
        <div className="flex flex-col items-center text-center gap-3">
          <RoyalLogo size="hero" />

          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.22em] text-[#F6DC8C] uppercase drop-shadow-[0_1px_6px_rgba(0,0,0,0.65)]">
              <Crown className="h-3.5 w-3.5 text-[#F5CE62]" aria-hidden="true" />
              <span>ROYAL VIP • ACCESS GATE</span>
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-black tracking-[0.12em] leading-none drop-shadow-[0_3px_14px_rgba(3,10,28,0.85)]">
              <span className="royal-gold-text-light">VIP </span>
              <span className="text-[#FFFDF9]">SIGNAL MODE</span>
            </h1>
          </div>

          <div className="flex items-center justify-center gap-3 w-full max-w-xs" aria-hidden="true">
            <div className="h-[1.5px] flex-1 bg-gradient-to-r from-transparent via-[#E5BE53] to-[#FFF1B8]" />
            <Star className="h-4 w-4 fill-[#F5CE62] text-[#FFF1B8] drop-shadow-[0_0_10px_rgba(245,206,98,0.85)]" />
            <div className="h-[1.5px] flex-1 bg-gradient-to-l from-transparent via-[#E5BE53] to-[#FFF1B8]" />
          </div>
        </div>

        <section
          aria-label="VIP Access Key Activation"
          className="royal-card rounded-3xl p-5 sm:p-7 space-y-5"
        >
          <div className="flex items-center gap-3 border-b border-[#FF9E2C]/30 pb-4">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#071536] border border-[#FF9E2C]/60 text-[#FFBE55]">
              <KeyRound className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-display text-base font-extrabold tracking-[0.08em] text-[#FFFDF9]">
                ENTER ACCESS KEY
              </h2>
              <p className="text-xs text-[#C4D6F6]">
                Unlock Live 1-Min Signals · 1 Key = 1 Device
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="vip-access-key-input"
                className="block text-[11px] font-extrabold tracking-[0.14em] uppercase text-[#FFD27D]"
              >
                Access Key
              </label>
              <input
                id="vip-access-key-input"
                type="text"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="VIP-ABCD-EFGH-1234"
                value={keyInput}
                onChange={(e) => {
                  setKeyInput(e.target.value.toUpperCase());
                  if (errorMessage) setErrorMessage(null);
                }}
                disabled={submitting}
                className="w-full rounded-2xl border border-[#FF9E2C]/55 bg-[#06122E]/90 px-4 py-3.5 font-mono text-base font-bold tracking-[0.12em] text-[#FFFDF9] placeholder-[#6B82B0] focus:border-[#FFBE55] focus:outline-none focus:ring-2 focus:ring-[#FF9E2C]/35"
              />
            </div>

            {displayedError ? (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-2xl border border-[#F87171]/45 bg-[#450A0A]/80 px-3.5 py-3 text-xs font-semibold text-[#FEE2E2]"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#FCA5A5]" aria-hidden="true" />
                <span>{displayedError}</span>
              </div>
            ) : null}

            <button
              type="submit"
              disabled={submitting}
              className="w-full cursor-pointer rounded-2xl bg-gradient-to-r from-[#FFBE55] via-[#FF9424] to-[#E0720A] px-5 py-3.5 font-display text-sm font-black tracking-[0.12em] text-[#05112E] shadow-[0_12px_28px_-10px_rgba(255,148,36,0.7)] transition hover:brightness-105 active:scale-[0.99] disabled:opacity-60"
            >
              {submitting ? 'VERIFYING ACCESS KEY...' : 'ACTIVATE & ENTER'}
            </button>
          </form>
        </section>

        <div className="flex justify-center">
          <button
            type="button"
            onClick={onOpenAdmin}
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#FF9E2C]/35 bg-[#06183E]/75 px-4 py-2 text-xs font-bold tracking-[0.1em] uppercase text-[#F6DC8C] transition hover:border-[#FFBE55]/70 hover:bg-[#0B2252]"
          >
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Admin Panel</span>
          </button>
        </div>
      </div>
    </div>
  );
}
