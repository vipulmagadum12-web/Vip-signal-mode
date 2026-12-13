import { AlertCircle, History } from 'lucide-react';
import { motion } from 'motion/react';
import type { RoundOutcome, SignalSide } from '../engine/predictionEngine';

export interface SettledRoundItem {
  period: string;
  prediction: SignalSide;
  suggestedNumbers: number[];
  actualNumber: number;
  actualSize: SignalSide;
  status: RoundOutcome;
  settledAt: number;
}

interface RecentHistoryCardProps {
  history: SettledRoundItem[];
  isLoading: boolean;
  connected: boolean;
  errorMessage: string | null;
}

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

export function RecentHistoryCard({
  history,
  isLoading,
  connected,
  errorMessage,
}: RecentHistoryCardProps) {
  return (
    <section aria-label="Recent History" className="royal-card rounded-3xl p-4 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#FF9E2C]/35">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#071536] text-[#FFBE55] border border-[#FF9E2C]/60 shadow-xs">
            <History className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-display text-sm sm:text-base font-extrabold tracking-[0.1em] text-[#FFFDF9]">
              RECENT HISTORY
            </h2>
            <p className="text-[11px] font-medium text-[#C4D6F6]">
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
            Live source unavailable ({errorMessage}). Waiting to record new completed rounds once
            connection is restored.
          </span>
        </div>
      ) : null}

      {isLoading ? (
        <div className="space-y-2.5" aria-busy="true">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="h-10 rounded-xl bg-[#0E2457]/70 animate-pulse border border-[#FF9E2C]/25"
            />
          ))}
        </div>
      ) : history.length === 0 ? (
        <div className="royal-card-champagne rounded-2xl px-4 py-8 text-center space-y-1.5">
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
    </section>
  );
}
