import { ArrowDownRight, ArrowUpRight, Database, Sparkles } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { SignalSide } from '../engine/predictionEngine';

interface CurrentSignalCardProps {
  currentPeriod: string | null;
  currentSignal: SignalSide | null;
  suggestedNumbers: number[];
  signalStatus: 'OK' | 'INSUFFICIENT_DATA' | 'UNAVAILABLE';
  signalMessage: string | null;
  verifiedCount: number;
  requiredCount: number;
  modelName: string;
  disclaimer: string;
  isLoading: boolean;
  connected: boolean;
  errorMessage: string | null;
}

export function CurrentSignalCard({
  currentPeriod,
  currentSignal,
  suggestedNumbers: _suggestedNumbers,
  signalStatus,
  signalMessage,
  verifiedCount,
  requiredCount,
  modelName: _modelName,
  disclaimer: _disclaimer,
  isLoading,
  connected,
  errorMessage,
}: CurrentSignalCardProps) {
  const isOk = signalStatus === 'OK' && currentSignal !== null;
  const isBig = isOk && currentSignal === 'BIG';
  const isSmall = isOk && currentSignal === 'SMALL';
  const isInsufficient = !isLoading && signalStatus === 'INSUFFICIENT_DATA';

  return (
    <section aria-label="Current Signal" className="flex justify-center">
      <div className="w-full max-w-xl rounded-[48px] sm:rounded-[64px] bg-gradient-to-b from-[#FFBE55] via-[#FF8C1A] to-[#B85804] p-[2px] shadow-[0_22px_52px_-16px_rgba(2,10,32,0.8),0_0_36px_rgba(255,140,26,0.28)]">
        <div className="rounded-[46px] sm:rounded-[62px] bg-[#071432] p-1.5">
          <AnimatePresence mode="wait">
            <motion.div
              key={`${currentPeriod ?? 'none'}-${signalStatus}-${currentSignal ?? 'wait'}`}
              initial={{ opacity: 0.65, scale: 0.985 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0.65, scale: 0.985 }}
              transition={{ duration: 0.25, ease: 'easeOut' }}
              className={`relative overflow-hidden rounded-[40px] sm:rounded-[56px] border px-6 py-7 sm:px-10 sm:py-8 text-center transition-colors duration-300 ${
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
                <div className="flex flex-col items-center gap-0.5">
                  <div
                    className={`inline-flex items-center gap-2 text-xs sm:text-sm font-extrabold tracking-[0.22em] uppercase ${
                      isBig
                        ? 'text-[#FFD27D]'
                        : isSmall
                          ? 'text-[#FFD27D]'
                          : 'text-[#FFC870]'
                    }`}
                  >
                    <Sparkles className="h-3.5 w-3.5 text-[#FF9E2C]" aria-hidden="true" />
                    <span>CURRENT SIGNAL</span>
                  </div>
                  {currentPeriod ? (
                    <span className="mt-1 inline-flex items-center rounded-full bg-[#06122E]/75 border border-[#FF9E2C]/45 px-3 py-0.5 font-mono text-[11px] font-bold tracking-[0.06em] text-[#FFE4AD] tabular-nums">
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
                            ? 'bg-[#FF8C1A]/20 border-[#FFB347]/70 text-[#FFD27D]'
                            : 'bg-[#081738]/80 border-[#FF9E2C]/65 text-[#FFD27D]'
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
                            ? 'text-[#FFBE4F] drop-shadow-[0_2px_16px_rgba(255,140,26,0.55)]'
                            : 'text-[#FFFDF8] drop-shadow-[0_2px_14px_rgba(255,158,44,0.4)]'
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
      </div>
    </section>
  );
}
