import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Clock,
  Database,
  History,
  Sparkles,
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type {
  CountdownState,
  ResultFrequencyAnalysis,
  SignalSide,
} from '../engine/predictionEngine';
import type { SettledRoundItem } from './RecentHistoryCard';
import { RoyalLogo } from './RoyalLogo';

function formatShortPeriodId(period: string): string {
  if (!period) return '--';
  return period.length > 3 ? period.slice(-3) : period;
}

function getRowStatus(row: SettledRoundItem): {
  label: string;
  emoji: string;
  className: string;
} {
  const isMatch = row.status === 'WIN' || row.prediction === row.actualSize;
  if (!isMatch) {
    return {
      label: 'LOSS',
      emoji: '❌',
      className: 'text-[#EF4444] font-black',
    };
  }

  const isJackpot =
    Array.isArray(row.suggestedNumbers) &&
    row.suggestedNumbers.includes(row.actualNumber);

  if (isJackpot) {
    return {
      label: 'JACKPOT',
      emoji: '🎉',
      className: 'text-[#FACC15] drop-shadow-[0_0_10px_rgba(250,204,21,0.65)] font-black tracking-wide',
    };
  }

  return {
    label: 'WIN',
    emoji: '✅',
    className: 'text-[#22C55E] drop-shadow-[0_0_8px_rgba(34,197,94,0.4)] font-black tracking-wide',
  };
}

interface UnifiedSignalCardProps {
  // Period & Countdown props
  currentPeriod: string | null;
  countdown: CountdownState;
  isResultDelayed?: boolean;
  delayedPeriod?: string | null;

  // Signal props
  currentSignal: SignalSide | null;
  suggestedNumbers: number[];
  signalStatus: 'OK' | 'INSUFFICIENT_DATA' | 'UNAVAILABLE';
  signalMessage: string | null;
  verifiedCount: number;
  requiredCount: number;
  modelName: string;
  disclaimer: string;

  // Recent History props
  history: SettledRoundItem[];
  resultAnalysis?: ResultFrequencyAnalysis | null;

  // Global status
  connected: boolean;
  isLoading: boolean;
  errorMessage: string | null;
}

export function UnifiedSignalCard({
  currentPeriod,
  countdown,
  isResultDelayed = false,
  delayedPeriod = null,
  currentSignal,
  suggestedNumbers: _suggestedNumbers,
  signalStatus,
  signalMessage,
  verifiedCount,
  requiredCount,
  modelName: _modelName,
  disclaimer: _disclaimer,
  history,
  resultAnalysis = null,
  connected,
  isLoading,
  errorMessage,
}: UnifiedSignalCardProps) {
  const isOk = signalStatus === 'OK' && currentSignal !== null;
  const isBig = isOk && currentSignal === 'BIG';
  const isSmall = isOk && currentSignal === 'SMALL';
  const isInsufficient = !isLoading && signalStatus === 'INSUFFICIENT_DATA';

  return (
    <section
      aria-label="VIP Signal Console"
      className="rounded-[32px] sm:rounded-[40px] bg-gradient-to-b from-[#FFBE55] via-[#FF8C1A] to-[#B85804] p-[2px] shadow-[0_24px_56px_-16px_rgba(2,10,32,0.85),0_0_36px_rgba(255,140,26,0.25)]"
    >
      <div className="rounded-[30px] sm:rounded-[38px] bg-gradient-to-b from-[#0A1C46]/95 via-[#0F275E]/95 to-[#071536]/98 backdrop-blur-md p-3.5 sm:p-5 space-y-4">
        {/* ================= PART 1: PERIOD & COUNTDOWN ================= */}
        <div className="space-y-3">
          {/* Top Branding & Live 1-Min Pill */}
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

          {/* Period Info & Round Countdown Sub-Panel */}
          <div className="rounded-2xl bg-[radial-gradient(circle_at_50%_0%,rgba(255,140,26,0.16),transparent_58%),linear-gradient(180deg,rgba(10,28,68,0.96)_0%,rgba(7,19,49,0.96)_100%)] border border-[#FF9E2C]/45 p-4 sm:p-5 space-y-4 shadow-[inset_0_1px_0_rgba(255,210,130,0.22)]">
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

            {/* Nested Countdown Box */}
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

        {/* Shimmer Divider */}
        <div className="gold-shimmer-line h-[1.5px] w-full opacity-60" aria-hidden="true" />

        {/* ================= PART 2: CURRENT SIGNAL ================= */}
        <div className="w-full">
          <AnimatePresence mode="wait">
            <motion.div
              key={`${currentPeriod ?? 'none'}-${signalStatus}-${currentSignal ?? 'wait'}`}
              initial={{ opacity: 0.75, scale: 0.99 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0.75, scale: 0.99 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              className={`relative overflow-hidden rounded-[26px] sm:rounded-[32px] border px-5 py-6 sm:px-8 sm:py-7 text-center transition-colors duration-300 ${
                isBig
                  ? 'bg-gradient-to-br from-[#0F275E] via-[#1C3B7E] to-[#6B3706] border-[#FFA933]/75 text-[#FFFDF8]'
                  : isSmall
                    ? 'bg-gradient-to-br from-[#071638] via-[#0E265B] to-[#173E8C] border-[#FF9E2C]/65 text-[#FFFDF8]'
                    : 'bg-gradient-to-b from-[#0A1C46] via-[#102963] to-[#231B18] border-[#FF9E2C]/60 text-[#FFFDF8]'
              }`}
            >
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-0 ${
                  isBig
                    ? 'bg-[radial-gradient(circle_at_50%_26%,rgba(255,158,44,0.34),transparent_64%)]'
                    : isSmall
                      ? 'bg-[radial-gradient(circle_at_50%_24%,rgba(255,179,71,0.22),transparent_62%)]'
                      : 'bg-[radial-gradient(circle_at_50%_24%,rgba(255,140,26,0.22),transparent_65%)]'
                }`}
              />

              <div className="relative flex flex-col items-center gap-3">
                <div className="flex flex-col items-center gap-1">
                  <div className="inline-flex items-center gap-2 text-xs sm:text-sm font-extrabold tracking-[0.22em] uppercase text-[#FFD27D]">
                    <Sparkles className="h-3.5 w-3.5 text-[#FF9E2C]" aria-hidden="true" />
                    <span>CURRENT SIGNAL</span>
                  </div>
                  {currentPeriod ? (
                    <span className="inline-flex items-center rounded-full bg-[#06122E]/85 border border-[#FF9E2C]/50 px-3.5 py-0.5 font-mono text-[11px] font-bold tracking-[0.06em] text-[#FFE4AD] tabular-nums">
                      PERIOD: {currentPeriod}
                    </span>
                  ) : null}
                </div>

                {isLoading ? (
                  <div className="py-3">
                    <div className="h-14 w-44 rounded-2xl bg-[#163473]/70 animate-pulse mx-auto" />
                  </div>
                ) : isOk ? (
                  <>
                    <div className="flex items-center justify-center gap-3.5 py-1">
                      <span
                        className={`inline-flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-full border shadow-md ${
                          isBig
                            ? 'bg-[#FF8C1A]/25 border-[#FFB347]/80 text-[#FFD27D]'
                            : 'bg-[#081738]/85 border-[#FF9E2C]/70 text-[#FFD27D]'
                        }`}
                        aria-hidden="true"
                      >
                        {isBig ? (
                          <ArrowUpRight className="h-7 w-7 stroke-[2.8]" />
                        ) : (
                          <ArrowDownRight className="h-7 w-7 stroke-[2.8]" />
                        )}
                      </span>

                      <span
                        className={`font-display text-5xl sm:text-6xl font-black tracking-[0.14em] leading-none ${
                          isBig
                            ? 'text-[#FFBE4F] drop-shadow-[0_2px_18px_rgba(255,140,26,0.6)]'
                            : 'text-[#FFFDF8] drop-shadow-[0_2px_16px_rgba(255,158,44,0.45)]'
                        }`}
                      >
                        {currentSignal}
                      </span>
                    </div>

                    <p className="font-mono text-[11px] font-bold text-[#FFD27D]/90 tabular-nums">
                      VERIFIED HISTORY: {verifiedCount} / {requiredCount}
                    </p>
                  </>
                ) : isInsufficient ? (
                  <div className="py-1.5 space-y-2">
                    <div className="inline-flex items-center gap-2 rounded-full border border-[#FF9E2C]/70 bg-[#FF8C1A]/20 px-4 py-1.5 text-[#FFD27D] shadow-xs">
                      <Database className="h-4 w-4 text-[#FFBE55]" aria-hidden="true" />
                      <span className="font-display text-base sm:text-lg font-black tracking-[0.1em]">
                        INSUFFICIENT DATA
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-[#E2ECFF] max-w-xs mx-auto leading-relaxed">
                      {signalMessage ??
                        `At least ${requiredCount} verified results are required (${verifiedCount}/${requiredCount}).`}
                    </p>
                    <p className="font-mono text-[11px] font-bold text-[#FFBE55] tabular-nums">
                      VERIFIED HISTORY: {verifiedCount} / {requiredCount}
                    </p>
                  </div>
                ) : (
                  <div className="py-2 space-y-1">
                    <p className="font-display text-4xl font-black tracking-[0.15em] text-[#FFBE55]">
                      --
                    </p>
                    <p className="text-xs font-semibold text-[#FECACA]">
                      {connected
                        ? signalMessage ?? 'Awaiting verified signal'
                        : `Live signal unavailable${errorMessage ? ` · ${errorMessage}` : ''}`}
                    </p>
                  </div>
                )}
              </div>
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Shimmer Divider */}
        <div className="gold-shimmer-line h-[1.5px] w-full opacity-60" aria-hidden="true" />

        {/* ================= PART 2B: RESULT ANALYSIS (BIG vs SMALL) ================= */}
        <div className="space-y-3" aria-label="Result Analysis">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 text-xs sm:text-sm font-extrabold tracking-[0.14em] uppercase text-[#FFD27D]">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#071536] text-[#FFBE55] border border-[#FF9E2C]/60">
                <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <span>RESULT ANALYSIS</span>
            </div>

            <span className="font-mono text-[11px] font-bold text-[#FFBE55] tabular-nums">
              {resultAnalysis ? `${resultAnalysis.total} RESULTS` : `${verifiedCount} RESULTS`}
            </span>
          </div>

          {isLoading ? (
            <div className="h-24 rounded-2xl bg-[#0E2457]/70 animate-pulse border border-[#FF9E2C]/25" />
          ) : resultAnalysis && resultAnalysis.total > 0 ? (
            <div className="rounded-2xl bg-[#06122E]/90 border border-[#FF9E2C]/40 p-3.5 sm:p-4 space-y-3 shadow-inner">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-[#FF9E2C]/45 bg-gradient-to-br from-[#2B1907]/85 to-[#0D1E45]/90 px-3.5 py-2.5">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-extrabold tracking-[0.14em] text-[#FFD27D] uppercase">
                      BIG
                    </span>
                    <span className="font-mono text-xs font-extrabold text-[#FFBE4F] tabular-nums">
                      {resultAnalysis.bigPercent.toFixed(2)}%
                    </span>
                  </div>
                  <p className="mt-1 font-mono text-lg sm:text-xl font-black text-[#FFFDF9] tabular-nums">
                    {resultAnalysis.bigCount}
                  </p>
                </div>

                <div className="rounded-xl border border-[#60A5FA]/40 bg-gradient-to-br from-[#0D2761]/90 to-[#071536]/95 px-3.5 py-2.5">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-extrabold tracking-[0.14em] text-[#BFDBFE] uppercase">
                      SMALL
                    </span>
                    <span className="font-mono text-xs font-extrabold text-[#93C5FD] tabular-nums">
                      {resultAnalysis.smallPercent.toFixed(2)}%
                    </span>
                  </div>
                  <p className="mt-1 font-mono text-lg sm:text-xl font-black text-[#FFFDF9] tabular-nums">
                    {resultAnalysis.smallCount}
                  </p>
                </div>
              </div>

              {/* Split Frequency Bar */}
              <div
                className="flex h-2 w-full overflow-hidden rounded-full bg-[#0D214F] border border-[#FF9E2C]/30"
                role="img"
                aria-label={`BIG ${resultAnalysis.bigPercent.toFixed(2)}%, SMALL ${resultAnalysis.smallPercent.toFixed(2)}%`}
              >
                <motion.div
                  className="h-full bg-gradient-to-r from-[#EA6A0A] to-[#FFBE55]"
                  initial={false}
                  animate={{ width: `${resultAnalysis.bigPercent}%` }}
                  transition={{ duration: 0.3, ease: 'easeOut' }}
                />
                <motion.div
                  className="h-full bg-gradient-to-r from-[#2563EB] to-[#60A5FA]"
                  initial={false}
                  animate={{ width: `${resultAnalysis.smallPercent}%` }}
                  transition={{ duration: 0.3, ease: 'easeOut' }}
                />
              </div>

              <p
                className={`text-center text-xs font-bold tracking-wide ${
                  resultAnalysis.dominant === 'BIG'
                    ? 'text-[#FFBE55]'
                    : resultAnalysis.dominant === 'SMALL'
                      ? 'text-[#93C5FD]'
                      : 'text-[#E2ECFF]'
                }`}
              >
                {resultAnalysis.summary}
              </p>
            </div>
          ) : (
            <div className="rounded-2xl bg-[#06122E]/85 border border-[#FF9E2C]/30 px-4 py-3 text-center text-xs font-medium text-[#C8D9F8]">
              Waiting for verified previous results to compute BIG vs SMALL frequency analysis.
            </div>
          )}
        </div>

        {/* Shimmer Divider */}
        <div className="gold-shimmer-line h-[1.5px] w-full opacity-60" aria-hidden="true" />

        {/* ================= PART 3: RECENT HISTORY ================= */}
        <div className="space-y-3 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#FF9E2C]/30">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#071536] text-[#FFBE55] border border-[#FF9E2C]/60 shadow-xs">
                <History className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h3 className="font-display text-xs sm:text-sm font-extrabold tracking-[0.1em] text-[#FFFDF9]">
                  RECENT HISTORY
                </h3>
                <p className="text-[10px] sm:text-[11px] font-medium text-[#C4D6F6]">
                  Verified completed rounds matched by period ID
                </p>
              </div>
            </div>

            <span className="text-xs font-mono font-bold text-[#FFBE55] tabular-nums">
              {history.length} {history.length === 1 ? 'ROUND' : 'ROUNDS'}
            </span>
          </div>

          {!connected && !isLoading && errorMessage ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-2xl border border-[#F87171]/40 bg-[#450A0A]/75 px-3.5 py-3 text-xs font-medium text-[#FEE2E2]"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#FCA5A5]" aria-hidden="true" />
              <span>
                Live source unavailable ({errorMessage}). Waiting to record new completed rounds
                once connection is restored.
              </span>
            </div>
          ) : null}

          {isLoading ? (
            <div className="space-y-2" aria-busy="true">
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  className="h-10 rounded-xl bg-[#0E2457]/70 animate-pulse border border-[#FF9E2C]/25"
                />
              ))}
            </div>
          ) : history.length === 0 ? (
            <div className="royal-card-champagne rounded-2xl px-4 py-6 text-center space-y-1">
              <p className="text-sm font-bold text-[#FFD27D]">
                Waiting for recent completed rounds...
              </p>
              <p className="text-xs font-medium text-[#C8D9F8]">
                Verified rounds will appear here automatically once data is synchronized.
              </p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-[#FF9E2C]/35 bg-[#050D1E]/95 shadow-[0_8px_24px_-8px_rgba(2,10,32,0.8)]">
              {/* Table Column Headers */}
              <div className="grid grid-cols-12 items-center gap-2 px-4 py-3 border-b border-white/10 text-[11px] sm:text-xs font-black tracking-[0.16em] text-[#94A3B8] uppercase">
                <span className="col-span-3 text-left">ID</span>
                <span className="col-span-3 text-center">PRED</span>
                <span className="col-span-2 text-center">NUM</span>
                <span className="col-span-4 text-right">STATUS</span>
              </div>

              {/* Table Rows */}
              <div className="divide-y divide-white/5">
                {history.map((row) => {
                  const statusInfo = getRowStatus(row);
                  const shortId = formatShortPeriodId(row.period);

                  return (
                    <motion.div
                      key={row.period}
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18 }}
                      className="grid grid-cols-12 items-center gap-2 px-4 py-2.5 sm:py-3 text-xs sm:text-sm font-bold transition-colors hover:bg-white/[0.02]"
                    >
                      {/* ID */}
                      <span
                        title={`Period: ${row.period}`}
                        className="col-span-3 text-left font-mono font-bold text-[#E2E8F0] tabular-nums"
                      >
                        {shortId}
                      </span>

                      {/* PRED */}
                      <span className="col-span-3 text-center font-extrabold tracking-wider text-[#F8FAFC]">
                        {row.prediction}
                      </span>

                      {/* NUM */}
                      <span className="col-span-2 text-center font-mono font-extrabold text-[#F8FAFC] tabular-nums">
                        {row.actualNumber}
                      </span>

                      {/* STATUS */}
                      <div className="col-span-4 flex items-center justify-end">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs sm:text-sm ${statusInfo.className}`}
                        >
                          <span>{statusInfo.label}</span>
                          <span className="text-sm select-none" aria-hidden="true">
                            {statusInfo.emoji}
                          </span>
                        </span>
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
