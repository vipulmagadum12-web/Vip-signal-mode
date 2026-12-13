import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  analyzeResultFrequency,
  fetchPaginatedWinGoHistory,
  generateVIPSignal,
  getResultSize,
  parseWinGoIssuePayload,
  validateDrawList,
  type SignalSide,
} from '../src/engine/predictionEngine.ts';
import { SignalStore } from '../src/server/signalStore.ts';

function legacyLast5Baseline(history: ReadonlyArray<number>): SignalSide {
  const latest5 = history.slice(-5);
  const bigCount = latest5.filter((n) => n >= 5).length;
  return bigCount > 2 ? 'BIG' : 'SMALL';
}

function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function runAlgorithmUnitTests(): void {
  // 1. Insufficient data
  const under100 = Array.from({ length: 99 }, (_, i) => i % 10);
  const resInsufficient = generateVIPSignal(under100);
  assert.equal(resInsufficient.status, 'INSUFFICIENT_DATA');

  // 2. Invalid data cases
  const withNegative = [...Array.from({ length: 99 }, (_, i) => i % 10), -1];
  assert.equal(generateVIPSignal(withNegative).status, 'INVALID_DATA');

  const withOver9 = [...Array.from({ length: 99 }, (_, i) => i % 10), 10];
  assert.equal(generateVIPSignal(withOver9).status, 'INVALID_DATA');

  const withBlank = [...Array.from({ length: 99 }, (_, i) => i % 10), ''];
  assert.equal(generateVIPSignal(withBlank).status, 'INVALID_DATA');

  // 3. Deterministic tie-breaking: balanced uniform 0..9 repeated 10x ending with 9
  //    Let's verify valid output structure and exact properties
  const uniform100 = Array.from({ length: 100 }, (_, i) => i % 10);
  const uniformRes = generateVIPSignal(uniform100);
  assert.equal(uniformRes.status, 'OK');
  if (uniformRes.status === 'OK') {
    assert.equal(uniformRes.model, 'VIP-STAT-AI-v1');
    assert.equal(uniformRes.analyzedResults, 100);
    assert.equal(uniformRes.lastObservedNumber, 9);
    assert.equal(uniformRes.suggestedNumbers.length, 2);
    assert.equal(uniformRes.rankedNumbers.length, 10);
    assert.equal(new Set(uniformRes.rankedNumbers).size, 10);
  }

  // 4. Strong BIG bias + transition into 8
  const bigBiased = Array.from({ length: 100 }, (_, i) => (i % 2 === 0 ? 7 : 8));
  const bigRes = generateVIPSignal(bigBiased);
  assert.equal(bigRes.status, 'OK');
  if (bigRes.status === 'OK') {
    assert.equal(bigRes.signal, 'BIG');
    assert.deepEqual(bigRes.suggestedNumbers, [7, 8]);
  }

  // 5. Validation, deduplication, and chronological oldest-to-newest sorting
  const unsortedWithDupes = [
    { issueNumber: '20261211100011003', number: '7' },
    { issueNumber: '20261211100011001', number: '2' },
    { issueNumber: '20261211100011002', number: 5 },
    { issueNumber: '20261211100011002', number: 9 }, // duplicate period ID ignored
  ];
  const normalized = validateDrawList(unsortedWithDupes);
  assert.equal(normalized.length, 3);
  assert.deepEqual(
    normalized.map((d) => d.issueNumber),
    ['20261211100011001', '20261211100011002', '20261211100011003'],
  );
  assert.deepEqual(
    normalized.map((d) => d.number),
    [2, 5, 7],
  );

  // 6. BIG vs SMALL frequency & percentage analysis
  const equalSample: SignalSide[] = [
    'BIG', 'SMALL', 'BIG', 'BIG',
    'SMALL', 'SMALL', 'BIG', 'SMALL',
  ];
  const eqRes = analyzeResultFrequency(equalSample);
  assert.equal(eqRes.total, 8);
  assert.equal(eqRes.bigCount, 4);
  assert.equal(eqRes.smallCount, 4);
  assert.equal(eqRes.bigPercent, 50);
  assert.equal(eqRes.smallPercent, 50);
  assert.equal(eqRes.dominant, 'EQUAL');
  assert.equal(eqRes.summary, 'Both appeared equally.');

  const bigMore = analyzeResultFrequency(['BIG', 'BIG', 'SMALL']);
  assert.equal(bigMore.bigCount, 2);
  assert.equal(bigMore.smallCount, 1);
  assert.equal(bigMore.bigPercent, 66.67);
  assert.equal(bigMore.smallPercent, 33.33);
  assert.equal(bigMore.dominant, 'BIG');
  assert.equal(bigMore.summary, 'BIG appeared more frequently.');

  const smallMore = analyzeResultFrequency([0, 1, 2, 7]);
  assert.equal(smallMore.bigCount, 1);
  assert.equal(smallMore.smallCount, 3);
  assert.equal(smallMore.bigPercent, 25);
  assert.equal(smallMore.smallPercent, 75);
  assert.equal(smallMore.dominant, 'SMALL');
  assert.equal(smallMore.summary, 'SMALL appeared more frequently.');
}

function runWalkForwardBacktest(): {
  randomSteps: number;
  randomVipHits: number;
  randomAlwaysBigHits: number;
  randomLegacyLast5Hits: number;
  markovSteps: number;
  markovVipHits: number;
  markovAlwaysBigHits: number;
  markovLegacyLast5Hits: number;
} {
  // Dataset A: 500 independent uniform pseudo-random draws (0..9)
  const rngA = createMulberry32(20261211);
  const randomSeries = Array.from({ length: 500 }, () => Math.floor(rngA() * 10));

  let randomVipHits = 0;
  let randomAlwaysBigHits = 0;
  let randomLegacyLast5Hits = 0;
  const randomSteps = randomSeries.length - 100;

  for (let t = 100; t < randomSeries.length; t++) {
    // Strictly past-only slice (zero future data leakage)
    const past = randomSeries.slice(0, t);
    const actualSize = getResultSize(randomSeries[t]);
    const vip = generateVIPSignal(past);
    assert.equal(vip.status, 'OK');
    if (vip.status === 'OK' && vip.signal === actualSize) randomVipHits++;
    if (actualSize === 'BIG') randomAlwaysBigHits++;
    if (legacyLast5Baseline(past) === actualSize) randomLegacyLast5Hits++;
  }

  // Dataset B: 500 draws with noisy state transition tendency
  const rngB = createMulberry32(778899);
  const markovSeries: number[] = [7];
  for (let i = 1; i < 500; i++) {
    const prev = markovSeries[i - 1];
    const u = rngB();
    if (u < 0.65) {
      // Transition bias: BIG tends toward SMALL (2), SMALL tends toward BIG (8)
      markovSeries.push(prev >= 5 ? 2 : 8);
    } else {
      markovSeries.push(Math.floor(rngB() * 10));
    }
  }

  let markovVipHits = 0;
  let markovAlwaysBigHits = 0;
  let markovLegacyLast5Hits = 0;
  const markovSteps = markovSeries.length - 100;

  for (let t = 100; t < markovSeries.length; t++) {
    const past = markovSeries.slice(0, t);
    const actualSize = getResultSize(markovSeries[t]);
    const vip = generateVIPSignal(past);
    assert.equal(vip.status, 'OK');
    if (vip.status === 'OK' && vip.signal === actualSize) markovVipHits++;
    if (actualSize === 'BIG') markovAlwaysBigHits++;
    if (legacyLast5Baseline(past) === actualSize) markovLegacyLast5Hits++;
  }

  return {
    randomSteps,
    randomVipHits,
    randomAlwaysBigHits,
    randomLegacyLast5Hits,
    markovSteps,
    markovVipHits,
    markovAlwaysBigHits,
    markovLegacyLast5Hits,
  };
}

function runDatabaseConsistencyTests(): void {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vip-signal-test-'));
  const dbPath = path.join(tempDir, 'test-signal.db');

  try {
    const store = new SignalStore(dbPath);

    // 1. Ingest 50 draws (< 100) -> INSUFFICIENT_DATA, no prediction locked
    const partial50 = Array.from({ length: 50 }, (_, i) => ({
      issueNumber: String(20261211100010000n + BigInt(i)),
      number: i % 10,
    }));
    const rPartial = store.ingestVerifiedDraws(partial50);
    assert.equal(rPartial.verifiedCount, 50);
    assert.equal(rPartial.lockedPrediction, null);
    const snapInsufficient = store.buildPublicSnapshot({
      connected: true,
      sourceMode: 'server',
      needsClientRelay: false,
      errorMessage: null,
    });
    assert.equal(snapInsufficient.signalStatus, 'INSUFFICIENT_DATA');
    assert.equal(snapInsufficient.resultAnalysis.total, 50);
    assert.equal(snapInsufficient.resultAnalysis.bigCount, 25);
    assert.equal(snapInsufficient.resultAnalysis.smallCount, 25);
    assert.equal(snapInsufficient.resultAnalysis.bigPercent, 50);
    assert.equal(snapInsufficient.resultAnalysis.smallPercent, 50);
    assert.equal(snapInsufficient.resultAnalysis.summary, 'Both appeared equally.');

    // 2. Complete 100 draws (oldest 10000 .. newest 10099) -> locks prediction for 10100
    const batch100 = Array.from({ length: 100 }, (_, i) => ({
      issueNumber: String(20261211100010000n + BigInt(i)),
      number: (i * 7 + 3) % 10,
    }));
    // Include duplicates deliberately
    const batchWithDupes = [...batch100, batch100[99], batch100[50]];
    const rFull = store.ingestVerifiedDraws(batchWithDupes);
    assert.equal(rFull.verifiedCount, 100);
    assert.equal(rFull.currentPeriod, '20261211100010100');
    assert.ok(rFull.lockedPrediction);

    const lockedSignal = rFull.lockedPrediction.signal;
    const lockedSuggested = [...rFull.lockedPrediction.suggestedNumbers];

    // 3. Re-ingesting same period or refreshing Snapshot must return IDENTICAL locked prediction
    const rRepeat = store.ingestVerifiedDraws([batch100[99]]);
    assert.equal(rRepeat.lockedPrediction?.signal, lockedSignal);
    assert.deepEqual(rRepeat.lockedPrediction?.suggestedNumbers, lockedSuggested);

    // 4. Even after reopening SignalStore (simulating refresh / second user / restart),
    //    period 10100 prediction remains permanently locked.
    store.close();
    const storeReopened = new SignalStore(dbPath);
    const lockedAfterReopen = storeReopened.getLockedPrediction('20261211100010100');
    assert.ok(lockedAfterReopen);
    assert.equal(lockedAfterReopen.signal, lockedSignal);
    assert.deepEqual(lockedAfterReopen.suggestedNumbers, lockedSuggested);

    // 5. No preloaded old history before opening
    assert.equal(storeReopened.getSettledHistory().length, 0);

    // 6. Settle 10100 with verified actual result = 1 (SMALL) -> generates new lock for 10101
    const nextActual = { issueNumber: '20261211100010100', number: 1 };
    storeReopened.ingestVerifiedDraws([nextActual]);
    const settled = storeReopened.getSettledHistory();
    assert.equal(settled.length, 1);
    assert.equal(settled[0].period, '20261211100010100');
    assert.equal(settled[0].prediction, lockedSignal);
    assert.deepEqual(settled[0].suggestedNumbers, lockedSuggested);
    assert.equal(settled[0].actualNumber, 1);
    assert.equal(settled[0].actualSize, 'SMALL');
    assert.equal(settled[0].status, lockedSignal === 'SMALL' ? 'WIN' : 'LOSS');

    // 7. Repeating settlement for 10100 must NOT create duplicate history records
    storeReopened.ingestVerifiedDraws([nextActual]);
    assert.equal(storeReopened.getSettledHistory().length, 1);

    // 8. When 115 draws are ingested on startup, recent history is immediately populated
    //    so users see past completed rounds without waiting for the next draw.
    const fresh115 = Array.from({ length: 115 }, (_, i) => ({
      issueNumber: String(20261211100020000n + BigInt(i)),
      number: (i * 3 + 2) % 10,
    }));
    const dbPath2 = path.join(tempDir, 'startup-history.db');
    const storeStartup = new SignalStore(dbPath2);
    storeStartup.ingestVerifiedDraws(fresh115);
    assert.ok(storeStartup.getSettledHistory().length >= 10);

    // Settle one live round after opening (20115)
    storeStartup.ingestVerifiedDraws([{ issueNumber: '20261211100020115', number: 7 }]);
    assert.ok(storeStartup.getSettledHistory().length >= 11);

    storeStartup.close();
    storeReopened.close();
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function runPaginationTests(): Promise<void> {
  const baseUrl = 'https://example.invalid/WinGo_1M/GetHistoryIssuePage.json';

  // 1. Multi-page API returning 15 items per page with overlapping period IDs
  const all110 = Array.from({ length: 110 }, (_, i) => ({
    issueNumber: String(20261211100010110n - BigInt(i)), // newest-first like upstream
    number: String((i * 3 + 1) % 10),
  }));

  const multiPageRes = await fetchPaginatedWinGoHistory(
    async (url) => {
      const parsed = new URL(url);
      const pageNo = Number(parsed.searchParams.get('pageNo') ?? parsed.searchParams.get('page') ?? 1);
      const pageSize = 15;
      const start = Math.max(0, (pageNo - 1) * pageSize);
      // Deliberately overlap 2 items between pages to verify deduplication
      const sliceStart = Math.max(0, start - (pageNo > 1 ? 2 : 0));
      const list = all110.slice(sliceStart, sliceStart + pageSize);
      return {
        data: {
          list,
          pageNo,
          totalPage: 10,
          totalCount: 110,
        },
      };
    },
    { baseUrl, targetCount: 100 },
  );

  assert.ok(multiPageRes.items.length >= 100, 'Expected >=100 deduplicated items across pages');
  assert.equal(multiPageRes.diagnostics.paginationSupported, true);
  assert.equal(multiPageRes.diagnostics.limitationReason, null);
  // Sorted oldest to newest
  for (let i = 1; i < multiPageRes.items.length; i++) {
    assert.ok(
      BigInt(multiPageRes.items[i].issueNumber) > BigInt(multiPageRes.items[i - 1].issueNumber),
    );
  }
  const signalFromPaginated = generateVIPSignal(multiPageRes.items.map((d) => d.number));
  assert.equal(signalFromPaginated.status, 'OK');

  // 2. Static API returning only 15 results regardless of pageNo/pageSize
  const static15 = all110.slice(0, 15);
  const staticRes = await fetchPaginatedWinGoHistory(
    async () => ({ data: { list: static15, pageNo: 1, totalPage: 1, totalCount: 15 } }),
    { baseUrl, targetCount: 100 },
  );
  assert.equal(staticRes.items.length, 15);
  assert.equal(staticRes.diagnostics.paginationSupported, false);
  assert.ok(staticRes.diagnostics.limitationReason?.includes('15 results'));

  // 3. API returning 15 results on page 1 and blocking page 2 (HTTP 403)
  const blockedRes = await fetchPaginatedWinGoHistory(
    async (url) => {
      const parsed = new URL(url);
      const pageNo = Number(parsed.searchParams.get('pageNo') ?? parsed.searchParams.get('page') ?? 1);
      if (pageNo >= 2) {
        throw new Error('HTTP 403');
      }
      return { data: { list: static15 } };
    },
    { baseUrl, targetCount: 100 },
  );
  assert.equal(blockedRes.items.length, 15);
  assert.equal(blockedRes.diagnostics.paginationSupported, false);
  assert.equal(blockedRes.diagnostics.blockedOnPage, 2);
  assert.ok(blockedRes.diagnostics.limitationReason?.includes('blocked page 2'));

  // 4. Workers API format (`results`, `issue_number`, `page=1/2`) + Issue API format
  const workersIssue = parseWinGoIssuePayload({
    success: true,
    type_id: 1,
    issue_number: '20261211100011093',
    interval_minutes: 1,
    countdown_seconds: 26,
  });
  assert.equal(workersIssue.issueNumber, '20261211100011093');
  assert.equal(workersIssue.countdownSeconds, 26);

  const workersUrl = 'https://example.invalid/games/wingo/history?type=1m&size=100';
  const workersAll = Array.from({ length: 100 }, (_, i) => ({
    issue_number: String(20261211100011092n - BigInt(i)),
    number: (i * 7 + 2) % 10,
  }));
  const workersRes = await fetchPaginatedWinGoHistory(
    async (url) => {
      const parsed = new URL(url);
      const page = Number(parsed.searchParams.get('page') ?? 1);
      const slice = workersAll.slice((page - 1) * 50, page * 50);
      return {
        success: true,
        page_no: page,
        total_page: 922,
        total_count: 46062,
        results: slice,
      };
    },
    { baseUrl: workersUrl, targetCount: 100 },
  );
  assert.equal(workersRes.items.length, 100);
  assert.equal(workersRes.diagnostics.paginationSupported, true);
  assert.equal(workersRes.diagnostics.limitationReason, null);
  assert.equal(workersRes.items[0].issueNumber, '20261211100010993');
  assert.equal(workersRes.items[99].issueNumber, '20261211100011092');
}

async function main(): Promise<void> {
  runAlgorithmUnitTests();
  const backtest = runWalkForwardBacktest();
  runDatabaseConsistencyTests();
  await runPaginationTests();

  console.log('UNIT TESTS: PASSED');
  console.log('DB & CONSISTENCY TESTS: PASSED');
  console.log('PAGINATION & LIMITATION TESTS: PASSED');
  console.log('WALK-FORWARD BACKTEST RESULTS (strict past-only slices):');
  console.log(
    `  Uniform Random (${backtest.randomSteps} rounds): VIP-STAT-AI-v1=${backtest.randomVipHits}/${backtest.randomSteps} (${((backtest.randomVipHits / backtest.randomSteps) * 100).toFixed(1)}%), Always-BIG=${backtest.randomAlwaysBigHits}/${backtest.randomSteps} (${((backtest.randomAlwaysBigHits / backtest.randomSteps) * 100).toFixed(1)}%), Legacy-Last5=${backtest.randomLegacyLast5Hits}/${backtest.randomSteps} (${((backtest.randomLegacyLast5Hits / backtest.randomSteps) * 100).toFixed(1)}%)`,
  );
  console.log(
    `  Transition-Biased (${backtest.markovSteps} rounds): VIP-STAT-AI-v1=${backtest.markovVipHits}/${backtest.markovSteps} (${((backtest.markovVipHits / backtest.markovSteps) * 100).toFixed(1)}%), Always-BIG=${backtest.markovAlwaysBigHits}/${backtest.markovSteps} (${((backtest.markovAlwaysBigHits / backtest.markovSteps) * 100).toFixed(1)}%), Legacy-Last5=${backtest.markovLegacyLast5Hits}/${backtest.markovSteps} (${((backtest.markovLegacyLast5Hits / backtest.markovSteps) * 100).toFixed(1)}%)`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
