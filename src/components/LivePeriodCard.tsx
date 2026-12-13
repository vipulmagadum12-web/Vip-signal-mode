import { Clock, Zap } from 'lucide-react';
import { motion } from 'motion/react';
import type { CountdownState } from '../engine/predictionEngine';
import { RoyalLogo } from './RoyalLogo';

interface LivePeriodCardProps {
  currentPeriod: string | null;
  countdown: CountdownState;
  connected: boolean;
  isLoading: boolean;
  errorMessage: string | null;
  isResultDelayed?: boolean;
  delayedPeriod?: string | null;
}

export function LivePeriodCard({
  currentPeriod,
  countdown,
  connected,
  isLoading,
  errorMessage,
  isResultDelayed = false,
  delayedPeriod = null,
}: LivePeriodCardProps) {
  return (
    <section
      aria-label="Live Period and Countdown"
      className="rounded-[28px] bg-gradient-to-b from-[#FFBE55] via-[#FF8C1A] to-[#B85804] p-[2px] shadow-[0_22px_48px_-14px_rgba(2,10,32,0.75),0_0_28px_rgba(255,140,26,0.22)]"
    >
      <div className="rounded-[26px] bg-gradient-to-b from-[#0A1C46]/95 via-[#0F275E]/95 to-[#071536]/96 backdrop-blur-md p-3 sm:p-4 space-y-3">
        {/* Top Inner Branding & Live 1-Min Bar */}
        <div className="rounded-2xl bg-gradient-to-r from-[#071638]/95 via-[#122D6A]/92 to-[#2E1E0B]/85 border border-[#FF9933]/45 px-3.5 py-3 sm:px-5 sm:py-3.5 flex items-center justify-between gap-3 shadow-[inset_0_1px_0_rgba(255,205,120,0.2)]">
          <div className="flex items-center gap-3 min-w-0">
            <RoyalLogo size="mini" />
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-black tracking-[0.09em] text-[#FFFDF9] truncate">
                VIP SIGNAL MODE
              </h2>
              <p className="text-[10px] sm:text-[11px] font-bold tracking-[0.22em] text-[#FFBE5C] uppercase truncate">
                VIP SIGNAL SYSTEM
              </p>
            </div>
          </div>

          <div className="shrink-0 inline-flex items-center gap-2 rounded-full bg-[#06122E]/90 px-3 py-1.5 text-[10px] sm:text-[11px] font-extrabold tracking-[0.12em] text-[#FFFDF8] border border-[#FF9E2C]/70 shadow-sm">
            <span
              className={`h-2 w-2 rounded-full ${
                connected
                  ? 'bg-[#34D399] live-pulse-dot shadow-[0_0_8px_rgba(52,211,153,0.85)]'
                  : 'bg-[#FFB347]'
              }`}
              aria-hidden="true"
            />
            <span>LIVE • 1 MIN</span>
          </div>
        </div>

        {/* Middle Inner Period & Countdown Frame */}
        <div className="rounded-2xl bg-[radial-gradient(circle_at_50%_0%,rgba(255,140,26,0.16),transparent_58%),linear-gradient(180deg,rgba(10,28,68,0.96)_0%,rgba(7,19,49,0.96)_100%)] border border-[#FF9E2C]/45 p-4 sm:p-5 space-y-4 shadow-[inset_0_1px_0_rgba(255,210,130,0.22)]">
          {/* Centered NEXT PERIOD + UPCOMING */}
          <div className="flex flex-col items-center text-center gap-2">
            <div className="inline-flex flex-wrap items-center justify-center gap-2.5">
              <div className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-extrabold tracking-[0.16em] text-[#FFD27D] uppercase">
                <Zap className="h-4 w-4 fill-[#FF9E2C] text-[#FFBE55]" aria-hidden="true" />
                <span>NEXT PERIOD</span>
              </div>

              <span className="inline-flex items-center rounded-full bg-[#FF8C1A]/20 px-3 py-0.5 text-[10px] sm:text-[11px] font-extrabold tracking-[0.14em] text-[#FFC870] border border-[#FF9E2C]/70 uppercase shadow-xs">
                UPCOMING
              </span>
            </div>

            {isLoading ? (
              <div className="h-8 w-64 rounded-xl bg-[#163473]/70 animate-pulse mx-auto" />
            ) : currentPeriod ? (
              <p className="font-mono text-lg sm:text-2xl font-extrabold tracking-[0.06em] text-[#FFFDF9] tabular-nums break-all drop-shadow-[0_2px_8px_rgba(0,0,0,0.45)]">
                PERIOD: {currentPeriod}
              </p>
            ) : (
              <p className="text-sm font-bold text-[#FECACA]">
                PERIOD: UNAVAILABLE{errorMessage ? ` (${errorMessage})` : ''}
              </p>
            )}

            {isResultDelayed && delayedPeriod ? (
              <p className="rounded-lg bg-[#FF8C1A]/15 border border-[#FF9E2C]/45 px-3 py-1 text-[11px] font-semibold text-[#FFE0A3]">
                Result delayed for period {delayedPeriod} — awaiting verified update
              </p>
            ) : null}
          </div>

          {/* Nested Round Countdown Sub-Panel */}
          <div className="rounded-2xl bg-[#06122E]/90 border border-[#FF9933]/40 p-3.5 sm:p-4 space-y-3 shadow-inner">
            <div className="flex items-center justify-between gap-3">
              <div className="inline-flex items-center gap-2 text-[11px] sm:text-xs font-extrabold tracking-[0.14em] text-[#FFD27D] uppercase">
                <Clock className="h-4 w-4 text-[#FF9E2C]" aria-hidden="true" />
                <span>ROUND COUNTDOWN</span>
              </div>

              <span
                className={`font-mono text-2xl sm:text-3xl font-black tracking-[0.06em] tabular-nums transition-colors duration-200 ${
                  countdown.isUrgent
                    ? 'text-[#FCA5A5] drop-shadow-[0_0_10px_rgba(248,113,113,0.45)]'
                    : 'text-[#FFB84D] drop-shadow-[0_0_10px_rgba(255,158,44,0.35)]'
                }`}
              >
                {countdown.formatted}
              </span>
            </div>

            <div
              className="h-2.5 w-full overflow-hidden rounded-full bg-[#0D214F] border border-[#FF9E2C]/35"
              role="progressbar"
              aria-label="Round countdown progress"
              aria-valuemin={0}
              aria-valuemax={59}
              aria-valuenow={countdown.secondsLeft}
            >
              <motion.div
                className={`h-full rounded-full ${
                  countdown.isUrgent
                    ? 'bg-gradient-to-r from-[#EF4444] via-[#F97316] to-[#FBBF24]'
                    : 'bg-gradient-to-r from-[#EA6A0A] via-[#FF9E2C] to-[#FFE082]'
                }`}
                initial={false}
                animate={{ width: `${countdown.progressPercent}%` }}
                transition={{ duration: 0.22, ease: 'linear' }}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
