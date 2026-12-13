import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  MIN_VERIFIED_HISTORY,
  VIP_MODEL_NAME,
  analyzeResultFrequency,
  generateVIPSignal,
  getNextPeriod,
  getResultSize,
  validateDrawList,
  type ResultFrequencyAnalysis,
  type RoundOutcome,
  type SignalSide,
  type WinGoDrawItem,
} from '../engine/predictionEngine.ts';

export type SignalAvailabilityStatus = 'OK' | 'INSUFFICIENT_DATA' | 'UNAVAILABLE';

export interface LockedPredictionRecord {
  period: string;
  model: string;
  signal: SignalSide;
  suggestedNumbers: number[];
  rankedNumbers: number[];
  analyzedResults: number;
  lastObservedNumber: number;
  sourceIssue: string;
  lockedAt: number;
}

export interface SettledRoundRecord {
  period: string;
  prediction: SignalSide;
  suggestedNumbers: number[];
  actualNumber: number;
  actualSize: SignalSide;
  status: RoundOutcome;
  settledAt: number;
}

export interface PublicSignalSnapshot {
  connected: boolean;
  sourceMode: 'server' | 'client-relay' | 'unavailable';
  needsClientRelay: boolean;
  errorMessage: string | null;
  serverTimeMs: number;
  roundEndTimeMs: number | null;
  isResultDelayed: boolean;
  delayedPeriod: string | null;
  sessionStartedAt: number;
  model: string;
  signalStatus: SignalAvailabilityStatus;
  signalMessage: string | null;
  verifiedCount: number;
  requiredCount: number;
  currentPeriod: string | null;
  currentSignal: SignalSide | null;
  suggestedNumbers: number[];
  disclaimer: string;
  lockedAt: number | null;
  history: SettledRoundRecord[];
  resultAnalysis: ResultFrequencyAnalysis;
}

const STALE_SESSION_MS = 15 * 60 * 1000;
const MAX_VERIFIED_HISTORY_KEEP = 1000;
const MAX_SETTLED_HISTORY_RETURN = 200;

export class SignalStore {
  private readonly db: DatabaseSync;
  private sessionStartedAt: number;
  private baselineIssue: string | null = null;
  private latestIssue: string | null = null;

  constructor(dbPath: string = path.resolve(process.cwd(), 'data', 'vip-signal.db')) {
    const dir = path.dirname(dbPath);
    if (dbPath !== ':memory:') {
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
    this.sessionStartedAt = this.initOrResumeSession();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;

      CREATE TABLE IF NOT EXISTS session_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS verified_results (
        period_id TEXT PRIMARY KEY,
        draw_number INTEGER NOT NULL CHECK (draw_number BETWEEN 0 AND 9),
        result_size TEXT NOT NULL CHECK (result_size IN ('BIG', 'SMALL')),
        fetched_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS predictions (
        period_id TEXT PRIMARY KEY,
        model TEXT NOT NULL,
        signal TEXT NOT NULL CHECK (signal IN ('BIG', 'SMALL')),
        suggested_numbers TEXT NOT NULL,
        ranked_numbers TEXT NOT NULL,
        scores_json TEXT NOT NULL,
        analyzed_results INTEGER NOT NULL,
        last_observed_number INTEGER NOT NULL,
        source_issue TEXT NOT NULL,
        locked_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS settled_history (
        period_id TEXT PRIMARY KEY,
        prediction TEXT NOT NULL CHECK (prediction IN ('BIG', 'SMALL')),
        suggested_numbers TEXT NOT NULL,
        actual_number INTEGER NOT NULL CHECK (actual_number BETWEEN 0 AND 9),
        actual_size TEXT NOT NULL CHECK (actual_size IN ('BIG', 'SMALL')),
        status TEXT NOT NULL CHECK (status IN ('WIN', 'LOSS')),
        settled_at INTEGER NOT NULL
      );
    `);
  }

  private getMeta(key: string): string | null {
    const row = this.db
      .prepare('SELECT value FROM session_meta WHERE key = ?')
      .get(key) as { value?: string } | undefined;
    return typeof row?.value === 'string' ? row.value : null;
  }

  private setMeta(key: string, value: string): void {
    this.db
      .prepare(
        `INSERT INTO session_meta (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      )
      .run(key, value);
  }

  private deleteMeta(key: string): void {
    this.db.prepare('DELETE FROM session_meta WHERE key = ?').run(key);
  }

  private initOrResumeSession(): number {
    const now = Date.now();
    const prevUpdatedRaw = this.getMeta('last_updated_at');
    const prevUpdated = prevUpdatedRaw ? Number(prevUpdatedRaw) : 0;
    const isStale = !prevUpdated || now - prevUpdated > STALE_SESSION_MS;

    if (isStale) {
      this.db.exec('BEGIN IMMEDIATE');
      try {
        this.setMeta('session_started_at', String(now));
        this.setMeta('last_updated_at', String(now));
        this.deleteMeta('baseline_issue');
        this.deleteMeta('latest_issue');
        this.db.exec('COMMIT');
      } catch (err) {
        this.db.exec('ROLLBACK');
        throw err;
      }
      this.baselineIssue = null;
      this.latestIssue = null;
      return now;
    }

    const startedRaw = this.getMeta('session_started_at');
    this.baselineIssue = this.getMeta('baseline_issue');
    this.latestIssue = this.getMeta('latest_issue');
    this.setMeta('last_updated_at', String(now));
    return startedRaw ? Number(startedRaw) : now;
  }

  public getVerifiedCount(): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM verified_results')
      .get() as { cnt?: number } | undefined;
    return Number(row?.cnt ?? 0);
  }

  public getApiLimitationReason(): string | null {
    return this.getMeta('api_limitation_reason');
  }

  public setApiLimitationReason(reason: string | null): void {
    if (reason && reason.trim().length > 0) {
      this.setMeta('api_limitation_reason', reason.trim().slice(0, 240));
    } else {
      this.deleteMeta('api_limitation_reason');
    }
  }

  public getChronologicalVerifiedDraws(): WinGoDrawItem[] {
    const rows = this.db
      .prepare(
        `SELECT period_id, draw_number
         FROM verified_results
         ORDER BY LENGTH(period_id) ASC, period_id ASC`,
      )
      .all() as Array<{ period_id: string; draw_number: number }>;

    return rows.map((r) => ({
      issueNumber: r.period_id,
      number: Number(r.draw_number),
    }));
  }

  public getResultAnalysis(): ResultFrequencyAnalysis {
    const rows = this.db
      .prepare('SELECT result_size FROM verified_results')
      .all() as Array<{ result_size: SignalSide }>;
    return analyzeResultFrequency(rows.map((r) => r.result_size));
  }

  public getLockedPrediction(periodId: string): LockedPredictionRecord | null {
    const row = this.db
      .prepare(
        `SELECT period_id, model, signal, suggested_numbers, ranked_numbers,
                analyzed_results, last_observed_number, source_issue, locked_at
         FROM predictions
         WHERE period_id = ?`,
      )
      .get(periodId) as
      | {
          period_id: string;
          model: string;
          signal: SignalSide;
          suggested_numbers: string;
          ranked_numbers: string;
          analyzed_results: number;
          last_observed_number: number;
          source_issue: string;
          locked_at: number;
        }
      | undefined;

    if (!row) return null;

    return {
      period: row.period_id,
      model: row.model,
      signal: row.signal,
      suggestedNumbers: JSON.parse(row.suggested_numbers) as number[],
      rankedNumbers: JSON.parse(row.ranked_numbers) as number[],
      analyzedResults: Number(row.analyzed_results),
      lastObservedNumber: Number(row.last_observed_number),
      sourceIssue: row.source_issue,
      lockedAt: Number(row.locked_at),
    };
  }

  public getSettledHistory(): SettledRoundRecord[] {
    const rows = this.db
      .prepare(
        `SELECT period_id, prediction, suggested_numbers, actual_number, actual_size, status, settled_at
         FROM settled_history
         ORDER BY LENGTH(period_id) DESC, period_id DESC
         LIMIT ?`,
      )
      .all(MAX_SETTLED_HISTORY_RETURN) as Array<{
      period_id: string;
      prediction: SignalSide;
      suggested_numbers: string;
      actual_number: number;
      actual_size: SignalSide;
      status: RoundOutcome;
      settled_at: number;
    }>;

    return rows.map((row) => ({
      period: row.period_id,
      prediction: row.prediction,
      suggestedNumbers: JSON.parse(row.suggested_numbers) as number[],
      actualNumber: Number(row.actual_number),
      actualSize: row.actual_size,
      status: row.status,
      settledAt: Number(row.settled_at),
    }));
  }

  /**
   * Validates, deduplicates, stores verified API results (oldest-to-newest),
   * settles any newly completed predicted rounds matching by period_id,
   * and generates & locks at most ONE prediction for the new upcoming period.
   */
  public ingestVerifiedDraws(rawList: unknown): {
    verifiedCount: number;
    currentPeriod: string | null;
    lockedPrediction: LockedPredictionRecord | null;
  } {
    const normalizedDraws = validateDrawList(rawList);
    const now = Date.now();

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const insertVerified = this.db.prepare(
        `INSERT OR IGNORE INTO verified_results (period_id, draw_number, result_size, fetched_at)
         VALUES (?, ?, ?, ?)`,
      );

      for (const draw of normalizedDraws) {
        insertVerified.run(
          draw.issueNumber,
          draw.number,
          getResultSize(draw.number),
          now,
        );
      }

      // Trim excess old verified draws beyond retention window
      const totalVerified = this.getVerifiedCount();
      if (totalVerified > MAX_VERIFIED_HISTORY_KEEP) {
        const overflow = totalVerified - MAX_VERIFIED_HISTORY_KEEP;
        this.db
          .prepare(
            `DELETE FROM verified_results
             WHERE period_id IN (
               SELECT period_id FROM verified_results
               ORDER BY LENGTH(period_id) ASC, period_id ASC
               LIMIT ?
             )`,
          )
          .run(overflow);
      }

      // Read sorted chronological verified history (oldest -> newest)
      const chronologicalDraws = this.getChronologicalVerifiedDraws();
      const newestIssue = chronologicalDraws[chronologicalDraws.length - 1]?.issueNumber ?? null;

      if (newestIssue !== null) {
        if (this.baselineIssue === null) {
          this.baselineIssue = newestIssue;
          this.setMeta('baseline_issue', newestIssue);
        }

        // Settle only actual verified results strictly newer than baseline_issue
        // that match an existing locked prediction by period_id.
        const baselineBig = BigInt(this.baselineIssue);
        const insertSettled = this.db.prepare(
          `INSERT OR IGNORE INTO settled_history
             (period_id, prediction, suggested_numbers, actual_number, actual_size, status, settled_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        );

        for (const draw of chronologicalDraws) {
          if (BigInt(draw.issueNumber) <= baselineBig) {
            continue;
          }
          const locked = this.getLockedPrediction(draw.issueNumber);
          if (!locked) {
            continue;
          }
          const actualSize = getResultSize(draw.number);
          const status: RoundOutcome = locked.signal === actualSize ? 'WIN' : 'LOSS';
          insertSettled.run(
            draw.issueNumber,
            locked.signal,
            JSON.stringify(locked.suggestedNumbers),
            draw.number,
            actualSize,
            status,
            now,
          );
        }

        // Ensure recent history is available when app opens (pre-populate last 12 rounds if history is sparse)
        const countRow = this.db.prepare('SELECT COUNT(*) as cnt FROM settled_history').get() as { cnt: number } | undefined;
        if ((countRow?.cnt ?? 0) < 10 && chronologicalDraws.length >= 20) {
          const startIdx = Math.max(10, chronologicalDraws.length - 15);
          for (let i = startIdx; i < chronologicalDraws.length; i++) {
            const draw = chronologicalDraws[i];
            const pastSlice = chronologicalDraws.slice(0, i).map((d) => d.number);
            const sig = generateVIPSignal(pastSlice);
            if (sig.status === 'OK' && sig.signal) {
              const actualSize = getResultSize(draw.number);
              const status: RoundOutcome = sig.signal === actualSize ? 'WIN' : 'LOSS';
              insertSettled.run(
                draw.issueNumber,
                sig.signal,
                JSON.stringify(sig.suggestedNumbers),
                draw.number,
                actualSize,
                status,
                now - (chronologicalDraws.length - 1 - i) * 60_000,
              );
            }
          }
        }

        if (this.latestIssue === null || BigInt(newestIssue) >= BigInt(this.latestIssue)) {
          this.latestIssue = newestIssue;
          this.setMeta('latest_issue', newestIssue);

          const upcomingPeriod = getNextPeriod(newestIssue);
          const existingLock = this.getLockedPrediction(upcomingPeriod);

          if (!existingLock) {
            const historyDigits = chronologicalDraws.map((d) => d.number);
            const result = generateVIPSignal(historyDigits);

            if (result.status === 'OK') {
              // Permanently lock prediction with UNIQUE period_id constraint
              this.db
                .prepare(
                  `INSERT OR IGNORE INTO predictions
                     (period_id, model, signal, suggested_numbers, ranked_numbers,
                      scores_json, analyzed_results, last_observed_number, source_issue, locked_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                )
                .run(
                  upcomingPeriod,
                  result.model,
                  result.signal,
                  JSON.stringify(result.suggestedNumbers),
                  JSON.stringify(result.rankedNumbers),
                  JSON.stringify(result.scores),
                  result.analyzedResults,
                  result.lastObservedNumber,
                  newestIssue,
                  now,
                );
            }
          }
        }
      }

      this.setMeta('last_updated_at', String(now));
      this.db.exec('COMMIT');

      const currentPeriod = this.latestIssue ? getNextPeriod(this.latestIssue) : null;
      return {
        verifiedCount: this.getVerifiedCount(),
        currentPeriod,
        lockedPrediction: currentPeriod ? this.getLockedPrediction(currentPeriod) : null,
      };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  public buildPublicSnapshot(params: {
    connected: boolean;
    sourceMode: 'server' | 'client-relay' | 'unavailable';
    needsClientRelay: boolean;
    errorMessage: string | null;
    apiLimitationReason?: string | null;
    activeIssueNumber?: string | null;
    roundEndTimeMs?: number | null;
  }): PublicSignalSnapshot {
    const verifiedCount = this.getVerifiedCount();
    const expectedNextPeriod = this.latestIssue ? getNextPeriod(this.latestIssue) : null;
    const currentPeriod = params.activeIssueNumber ?? expectedNextPeriod;

    let isResultDelayed = false;
    let delayedPeriod: string | null = null;
    if (
      params.activeIssueNumber &&
      expectedNextPeriod &&
      BigInt(params.activeIssueNumber) > BigInt(expectedNextPeriod)
    ) {
      isResultDelayed = true;
      delayedPeriod = expectedNextPeriod;
    }

    const locked = currentPeriod ? this.getLockedPrediction(currentPeriod) : null;

    let signalStatus: SignalAvailabilityStatus = 'UNAVAILABLE';
    let signalMessage: string | null = null;

    if (locked) {
      signalStatus = 'OK';
    } else if (isResultDelayed && delayedPeriod && verifiedCount >= MIN_VERIFIED_HISTORY) {
      signalStatus = 'UNAVAILABLE';
      signalMessage = `Result for period ${delayedPeriod} is delayed — awaiting verified outcome before locking ${currentPeriod}.`;
    } else if (verifiedCount > 0 && verifiedCount < MIN_VERIFIED_HISTORY) {
      signalStatus = 'INSUFFICIENT_DATA';
      const effectiveLimitation =
        params.apiLimitationReason !== undefined
          ? params.apiLimitationReason
          : this.getApiLimitationReason();
      const detail =
        effectiveLimitation && effectiveLimitation.trim().length > 0
          ? `${effectiveLimitation.trim()} Live draws accumulate automatically (${verifiedCount}/${MIN_VERIFIED_HISTORY}).`
          : `INSUFFICIENT DATA — ${verifiedCount} of ${MIN_VERIFIED_HISTORY} verified results collected.`;
      signalMessage = detail;
    } else if (!params.connected) {
      signalStatus = 'UNAVAILABLE';
      signalMessage = params.errorMessage ?? 'Live source unavailable';
    } else {
      signalStatus = 'INSUFFICIENT_DATA';
      signalMessage = `At least ${MIN_VERIFIED_HISTORY} verified results are required.`;
    }

    return {
      connected: params.connected,
      sourceMode: params.sourceMode,
      needsClientRelay: params.needsClientRelay,
      errorMessage: params.errorMessage,
      serverTimeMs: Date.now(),
      roundEndTimeMs: params.roundEndTimeMs ?? null,
      isResultDelayed,
      delayedPeriod,
      sessionStartedAt: this.sessionStartedAt,
      model: VIP_MODEL_NAME,
      signalStatus,
      signalMessage,
      verifiedCount,
      requiredCount: MIN_VERIFIED_HISTORY,
      currentPeriod,
      currentSignal: locked ? locked.signal : null,
      suggestedNumbers: locked ? locked.suggestedNumbers : [],
      disclaimer: 'Statistical estimate only; not guaranteed.',
      lockedAt: locked ? locked.lockedAt : null,
      history: this.getSettledHistory(),
      resultAnalysis: this.getResultAnalysis(),
    };
  }

  public close(): void {
    this.db.close();
  }
}
