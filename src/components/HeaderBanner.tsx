import { Crown, Star } from 'lucide-react';
import { RoyalLogo } from './RoyalLogo';

interface HeaderBannerProps {
  connected: boolean;
  isLoading: boolean;
  errorMessage: string | null;
}

export function HeaderBanner({ connected, isLoading, errorMessage }: HeaderBannerProps) {
  const statusLabel = isLoading
    ? 'CONNECTING TO LIVE RESULT SOURCE...'
    : connected
      ? 'LIVE RESULT SOURCE CONNECTED'
      : 'LIVE DATA UNAVAILABLE · RETRYING';

  return (
    <header className="relative pt-1 pb-2 text-center">
      <div className="relative flex flex-col items-center gap-3">
        <RoyalLogo size="hero" />

        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.22em] text-[#F6DC8C] uppercase drop-shadow-[0_1px_6px_rgba(0,0,0,0.65)]">
            <Crown className="h-3.5 w-3.5 text-[#F5CE62]" aria-hidden="true" />
            <span>ROYAL VIP • SIGNAL PANEL</span>
          </div>

          <h1 className="font-display text-3xl sm:text-4xl font-black tracking-[0.12em] leading-none drop-shadow-[0_3px_14px_rgba(3,10,28,0.85)]">
            <span className="royal-gold-text-light">VIP </span>
            <span className="text-[#FFFDF9]">SIGNAL MODE</span>
          </h1>
        </div>

        {/* Gold Star Divider matching uploaded template */}
        <div className="flex items-center justify-center gap-3 w-full max-w-sm" aria-hidden="true">
          <div className="h-[1.5px] flex-1 bg-gradient-to-r from-transparent via-[#E5BE53] to-[#FFF1B8]" />
          <Star className="h-4 w-4 fill-[#F5CE62] text-[#FFF1B8] drop-shadow-[0_0_10px_rgba(245,206,98,0.85)]" />
          <div className="h-[1.5px] flex-1 bg-gradient-to-l from-transparent via-[#E5BE53] to-[#FFF1B8]" />
        </div>

        <div
          className="inline-flex items-center gap-2 rounded-full bg-[#06183E]/70 backdrop-blur-sm border border-[#D4AF37]/40 px-3.5 py-1 text-[11px] sm:text-xs font-extrabold tracking-[0.12em] uppercase shadow-sm"
          role="status"
          aria-live="polite"
        >
          <span
            className={`inline-block h-2.5 w-2.5 rounded-full ${
              isLoading
                ? 'bg-[#F5CE62] live-pulse-dot'
                : connected
                  ? 'bg-[#34D399] live-pulse-dot shadow-[0_0_10px_rgba(52,211,153,0.85)]'
                  : 'bg-[#F87171]'
            }`}
            aria-hidden="true"
          />
          <span
            className={
              isLoading
                ? 'text-[#FDE68A]'
                : connected
                  ? 'text-[#A7F3D0]'
                  : 'text-[#FECACA]'
            }
          >
            {statusLabel}
          </span>
        </div>

        {!connected && !isLoading && errorMessage ? (
          <p className="rounded-lg bg-[#450A0A]/80 border border-[#F87171]/40 px-3 py-1 text-xs font-medium text-[#FEE2E2] max-w-md">
            Live source check returned {errorMessage}. Automatic retry is active.
          </p>
        ) : null}
      </div>
    </header>
  );
}
