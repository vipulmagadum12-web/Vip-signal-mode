/**
 * VIP SIGNAL MODE - Statistical Prediction Engine (VIP-STAT-AI-v1)
 * Analytical estimates only. Not a guaranteed prediction.
 */

export const WINGO_HISTORY_API_URL =
  'https://user-state-api.shakir-ansarii075.workers.dev/games/wingo/history?type=1m&size=100';
export const WINGO_ISSUE_API_URL =
  'https://user-state-api.shakir-ansarii075.workers.dev/games/wingo/issue?type=1m';
export const WINGO_API_URL = WINGO_HISTORY_API_URL;

export const MIN_VERIFIED_HISTORY = 100;
export const VIP_MODEL_NAME = 'VIP-STAT-AI-v1';

export type SignalSide = 'BIG' | 'SMALL';
export type RoundOutcome = 'WIN' | 'LOSS';

export interface WinGoDrawItem {
  issueNumber: string;
  number: number;
}

export interface NumberScoreItem {
  number: number;
  score: number;
}

export type VIPSignalResult =
  | {
      status: 'INSUFFICIENT_DATA';
      message: string;
    }
  | {
      status: 'INVALID_DATA';
      message: string;
    }
  | {
      status: 'OK';
      model: string;
      signal: SignalSide;
      suggestedNumbers: number[];
      rankedNumbers: number[];
      scores: NumberScoreItem[];
      analyzedResults: number;
      lastObservedNumber: number;
      disclaimer: string;
    };

export interface CountdownState {
  secondsLeft: number;
  formatted: string;
  progressPercent: number;
  isUrgent: boolean;
}

/**
 * Maps a single draw digit (0-9) to BIG (5-9) or SMALL (0-4).
 */
export function getResultSize(value: number | string): SignalSide {
  return Number(value) >= 5 ? 'BIG' : 'SMALL';
}

export interface ResultFrequencyAnalysis {
  total: number;
  bigCount: number;
  smallCount: number;
  bigPercent: number;
  smallPercent: number;
  dominant: 'BIG' | 'SMALL' | 'EQUAL' | null;
  summary: string;
}

/**
 * Counts BIG vs SMALL occurrences across verified historical results,
 * computes percentages, and identifies which side appeared more frequently.
 */
export function analyzeResultFrequency(
  results: ReadonlyArray<SignalSide | number | string>,
): ResultFrequencyAnalysis {
  if (!Array.isArray(results) || results.length === 0) {
    return {
      total: 0,
      bigCount: 0,
      smallCount: 0,
      bigPercent: 0,
      smallPercent: 0,
      dominant: null,
      summary: 'No verified results available yet.',
    };
  }

  let bigCount = 0;
  let smallCount = 0;

  for (const item of results) {
    if (item === 'BIG' || item === 'SMALL') {
      if (item === 'BIG') bigCount++;
      else smallCount++;
      continue;
    }
    const n = Number(item);
    if (Number.isInteger(n) && n >= 0 && n <= 9) {
      if (n >= 5) bigCount++;
      else smallCount++;
    }
  }

  const total = bigCount + smallCount;
  if (total === 0) {
    return {
      total: 0,
      bigCount: 0,
      smallCount: 0,
      bigPercent: 0,
      smallPercent: 0,
      dominant: null,
      summary: 'No verified results available yet.',
    };
  }

  const bigPercent = Number(((bigCount / total) * 100).toFixed(2));
  const smallPercent = Number(((smallCount / total) * 100).toFixed(2));

  let dominant: 'BIG' | 'SMALL' | 'EQUAL';
  let summary: string;
  if (bigPercent > smallPercent) {
    dominant = 'BIG';
    summary = 'BIG appeared more frequently.';
  } else if (smallPercent > bigPercent) {
    dominant = 'SMALL';
    summary = 'SMALL appeared more frequently.';
  } else {
    dominant = 'EQUAL';
    summary = 'Both appeared equally.';
  }

  return {
    total,
    bigCount,
    smallCount,
    bigPercent,
    smallPercent,
    dominant,
    summary,
  };
}

/**
 * VIP-STAT-AI-v1 statistical prediction engine.
 * Expects history ordered oldest-to-newest with integers 0-9.
 */
export function generateVIPSignal(history: ReadonlyArray<number | string>): VIPSignalResult {
  const MIN_HISTORY = MIN_VERIFIED_HISTORY;

  if (!Array.isArray(history) || history.length < MIN_HISTORY) {
    return {
      status: 'INSUFFICIENT_DATA',
      message: `At least ${MIN_HISTORY} verified results are required.`,
    };
  }

  // Reject null, undefined, booleans, and empty strings before numeric coercion.
  for (const raw of history) {
    if (
      raw === null ||
      raw === undefined ||
      typeof raw === 'boolean' ||
      (typeof raw === 'string' && raw.trim() === '')
    ) {
      return {
        status: 'INVALID_DATA',
        message: 'History contains invalid results.',
      };
    }
  }

  // History must be oldest-to-newest and contain numbers 0-9.
  const data = history.map(Number);

  if (data.some((n) => !Number.isInteger(n) || n < 0 || n > 9)) {
    return {
      status: 'INVALID_DATA',
      message: 'History contains invalid results.',
    };
  }

  const recent = data.slice(-100);
  const last20 = data.slice(-20);
  const lastNumber = data[data.length - 1];

  const frequency = Array<number>(10).fill(0);
  const recency = Array<number>(10).fill(0);
  const trend = Array<number>(10).fill(0);
  const transitions = Array<number>(10).fill(0);

  // 1. Frequency: count occurrences in last 100 results.
  recent.forEach((n) => frequency[n]++);

  // 2. Recency: newer results receive higher weights.
  recent.forEach((n, index) => {
    const age = recent.length - 1 - index;
    recency[n] += Math.pow(0.97, age);
  });

  // 3. Short-term trend: last 20 results.
  last20.forEach((n) => trend[n]++);

  // 4. Transition: what followed the most recent number historically?
  for (let i = 0; i < data.length - 1; i++) {
    if (data[i] === lastNumber) {
      transitions[data[i + 1]]++;
    }
  }

  // Normalize each score independently so the components are comparable.
  const normalize = (values: number[]): number[] => {
    const max = Math.max(...values, 1);
    return values.map((v) => v / max);
  };

  const f = normalize(frequency);
  const r = normalize(recency);
  const t = normalize(trend);
  const tr = normalize(transitions);

  // Weighted statistical score for every number.
  const scores = Array.from({ length: 10 }, (_, n) => ({
    number: n,
    score: 0.3 * f[n] + 0.3 * r[n] + 0.15 * t[n] + 0.25 * tr[n],
  }));

  // Stable sorting: ties are resolved by lower number.
  scores.sort((a, b) => b.score - a.score || a.number - b.number);

  const rankedNumbers = scores.map((item) => item.number);
  const suggestedNumbers = rankedNumbers.slice(0, 2);

  const smallScore = scores
    .filter((item) => item.number <= 4)
    .reduce((sum, item) => sum + item.score, 0);

  const bigScore = scores
    .filter((item) => item.number >= 5)
    .reduce((sum, item) => sum + item.score, 0);

  const signal: SignalSide = bigScore >= smallScore ? 'BIG' : 'SMALL';

  return {
    status: 'OK',
    model: VIP_MODEL_NAME,
    signal,
    suggestedNumbers,
    rankedNumbers,
    scores: scores.map((item) => ({
      number: item.number,
      score: Number(item.score.toFixed(4)),
    })),
    analyzedResults: recent.length,
    lastObservedNumber: lastNumber,
    disclaimer: 'Statistical estimate only; not guaranteed.',
  };
}

/**
 * Computes the next upcoming period number from the latest issueNumber.
 */
export function getNextPeriod(issueNumber: string): string {
  return (BigInt(String(issueNumber)) + 1n).toString();
}

export interface WinGoCurrentIssue {
  issueNumber: string;
  countdownSeconds: number;
  intervalSeconds: number;
}

/**
 * Synchronized 1-minute round countdown calculation.
 * When `roundEndTimeMs` is supplied from the live Issue API (`countdown_seconds`),
 * computes the remaining time directly against that authoritative deadline.
 */
export function computeCountdownState(
  now: Date = new Date(),
  roundEndTimeMs?: number | null,
): CountdownState {
  let secondsLeft: number;
  if (typeof roundEndTimeMs === 'number' && Number.isFinite(roundEndTimeMs)) {
    const diffMs = roundEndTimeMs - now.getTime();
    secondsLeft = Math.max(0, Math.min(59, Math.ceil(diffMs / 1000)));
  } else {
    const left = 60 - now.getSeconds() - 1;
    secondsLeft = Math.max(0, left);
  }
  const formatted = '00:' + String(secondsLeft).padStart(2, '0');
  const progressPercent = (secondsLeft / 59) * 100;
  return {
    secondsLeft,
    formatted,
    progressPercent,
    isUrgent: secondsLeft <= 10,
  };
}

/**
 * Parses and validates the live WinGo current issue payload.
 */
export function parseWinGoIssuePayload(payload: unknown): WinGoCurrentIssue {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Invalid issue API payload');
  }

  const obj = payload as {
    success?: unknown;
    error?: unknown;
    message?: unknown;
    issue_number?: unknown;
    issueNumber?: unknown;
    countdown_seconds?: unknown;
    interval_minutes?: unknown;
  };

  if (obj.success === false) {
    const errMsg =
      typeof obj.message === 'string'
        ? obj.message
        : typeof obj.error === 'string'
          ? obj.error
          : 'Issue API returned failure';
    throw new Error(errMsg);
  }

  const issueNumber = String(obj.issue_number ?? obj.issueNumber ?? '').trim();
  if (!/^\d{8,30}$/.test(issueNumber)) {
    throw new Error('Invalid issue_number in issue API response');
  }

  const rawCountdown = Number(obj.countdown_seconds);
  if (!Number.isFinite(rawCountdown) || rawCountdown < 0 || rawCountdown > 3600) {
    throw new Error('Invalid countdown_seconds in issue API response');
  }

  const rawIntervalMin = Number(obj.interval_minutes ?? 1);
  const intervalSeconds =
    Number.isFinite(rawIntervalMin) && rawIntervalMin > 0 ? Math.round(rawIntervalMin * 60) : 60;

  return {
    issueNumber,
    countdownSeconds: Math.trunc(rawCountdown),
    intervalSeconds,
  };
}

function extractRawDrawListAndMeta(payload: unknown): {
  rawList: unknown;
  pageNo: unknown;
  totalPage: unknown;
  totalCount: unknown;
} {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Invalid API payload');
  }

  const root = payload as {
    success?: unknown;
    error?: unknown;
    message?: unknown;
    results?: unknown;
    page_no?: unknown;
    total_page?: unknown;
    total_count?: unknown;
    data?: unknown;
  };

  if (root.success === false) {
    const errMsg =
      typeof root.message === 'string'
        ? root.message
        : typeof root.error === 'string'
          ? root.error
          : 'History API returned failure';
    throw new Error(errMsg);
  }

  if (Array.isArray(root.results)) {
    return {
      rawList: root.results,
      pageNo: root.page_no,
      totalPage: root.total_page,
      totalCount: root.total_count,
    };
  }

  const maybeData = root.data;
  if (maybeData && typeof maybeData === 'object') {
    const dataObj = maybeData as {
      list?: unknown;
      issueList?: unknown;
      results?: unknown;
      pageNo?: unknown;
      page_no?: unknown;
      totalPage?: unknown;
      total_page?: unknown;
      totalCount?: unknown;
      total_count?: unknown;
    };
    return {
      rawList: dataObj.results ?? dataObj.list ?? dataObj.issueList,
      pageNo: dataObj.pageNo ?? dataObj.page_no,
      totalPage: dataObj.totalPage ?? dataObj.total_page,
      totalCount: dataObj.totalCount ?? dataObj.total_count,
    };
  }

  throw new Error('Invalid API payload');
}

/**
 * Validates and normalizes the upstream WinGo API payload (`results` or `data.list`).
 */
export function parseWinGoApiPayload(payload: unknown): WinGoDrawItem[] {
  const { rawList } = extractRawDrawListAndMeta(payload);
  return validateDrawList(rawList);
}

/**
 * Validates raw draw objects, converts numbers to integers (0-9),
 * removes duplicate period IDs, and sorts chronologically oldest-to-newest.
 */
export function validateDrawList(rawList: unknown): WinGoDrawItem[] {
  if (!Array.isArray(rawList) || rawList.length === 0) {
    throw new Error('No live draw data');
  }

  if (rawList.length > 500) {
    throw new Error('Draw list exceeds maximum expected length');
  }

  const byPeriod = new Map<string, WinGoDrawItem>();

  for (const entry of rawList) {
    if (!entry || typeof entry !== 'object') {
      throw new Error('Invalid draw record');
    }
    const rec = entry as { issue_number?: unknown; issueNumber?: unknown; number?: unknown };
    const issueRaw = String(rec.issue_number ?? rec.issueNumber ?? '').trim();
    const numberRaw = rec.number;
    const numberStr =
      typeof numberRaw === 'number' ? String(numberRaw) : String(numberRaw ?? '').trim();

    if (!/^\d{8,30}$/.test(issueRaw)) {
      throw new Error('Invalid issueNumber format');
    }
    if (!/^\d+$/.test(numberStr)) {
      throw new Error('Invalid draw number');
    }

    const num = Number.parseInt(numberStr, 10);
    if (!Number.isInteger(num) || num < 0 || num > 9) {
      throw new Error('Invalid draw number');
    }

    // Deduplicate by period ID (keep first seen verified record for the period).
    if (!byPeriod.has(issueRaw)) {
      byPeriod.set(issueRaw, {
        issueNumber: issueRaw,
        number: num,
      });
    }
  }

  // Sort chronologically oldest to newest.
  return Array.from(byPeriod.values()).sort((a, b) => {
    const aId = BigInt(a.issueNumber);
    const bId = BigInt(b.issueNumber);
    return aId < bId ? -1 : aId > bId ? 1 : 0;
  });
}

export interface WinGoApiPageResult {
  items: WinGoDrawItem[];
  pageNo: number | null;
  totalPage: number | null;
  totalCount: number | null;
}

export interface HistoryFetchDiagnostics {
  pagesFetched: number;
  pageSizeReturned: number;
  uniqueCollected: number;
  paginationSupported: boolean;
  blockedOnPage: number | null;
  limitationReason: string | null;
  reportedTotalPage: number | null;
  reportedTotalCount: number | null;
}

export interface PaginatedWinGoResult {
  items: WinGoDrawItem[];
  diagnostics: HistoryFetchDiagnostics;
}

function toFinitePositiveInt(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return Math.trunc(value);
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    return Number.parseInt(value.trim(), 10);
  }
  return null;
}

/**
 * Parses and validates a single WinGo API response page, preserving pagination metadata.
 */
export function parseWinGoApiPage(
  payload: unknown,
  options: { allowEmpty?: boolean } = {},
): WinGoApiPageResult {
  const { rawList, pageNo, totalPage, totalCount } = extractRawDrawListAndMeta(payload);
  const items =
    options.allowEmpty && Array.isArray(rawList) && rawList.length === 0
      ? []
      : validateDrawList(rawList);

  return {
    items,
    pageNo: toFinitePositiveInt(pageNo),
    totalPage: toFinitePositiveInt(totalPage),
    totalCount: toFinitePositiveInt(totalCount),
  };
}

export type WinGoJsonFetcher = (url: string) => Promise<unknown>;

function withQueryParams(baseUrl: string, params: Record<string, string | number>): string {
  const url = new URL(baseUrl);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, String(v));
  }
  return url.toString();
}

/**
 * Inspects WinGo API pagination support and fetches multiple pages until at least
 * `targetCount` (default 100) unique verified results are collected, or records an
 * honest API limitation reason if the API only serves a single page or blocks older pages.
 */
export async function fetchPaginatedWinGoHistory(
  fetchJson: WinGoJsonFetcher,
  options: {
    baseUrl?: string;
    targetCount?: number;
    maxPages?: number;
  } = {},
): Promise<PaginatedWinGoResult> {
  const baseUrl = options.baseUrl ?? WINGO_HISTORY_API_URL;
  const targetCount = options.targetCount ?? MIN_VERIFIED_HISTORY;
  const maxPagesCap = options.maxPages ?? 25;

  const merged = new Map<string, WinGoDrawItem>();
  const addItems = (items: WinGoDrawItem[]): number => {
    let added = 0;
    for (const item of items) {
      if (!merged.has(item.issueNumber)) {
        merged.set(item.issueNumber, item);
        added++;
      }
    }
    return added;
  };

  let firstPage: WinGoApiPageResult;
  try {
    const payloadBase = await fetchJson(baseUrl);
    firstPage = parseWinGoApiPage(payloadBase);
  } catch (baseErr) {
    const payload1 = await fetchJson(withQueryParams(baseUrl, { page: 1 })).catch(() => {
      throw baseErr;
    });
    firstPage = parseWinGoApiPage(payload1);
  }

  addItems(firstPage.items);

  const page1Count = firstPage.items.length;
  let pagesFetched = 1;
  let paginationSupported = firstPage.items.length >= targetCount;
  let blockedOnPage: number | null = null;
  let blockError: string | null = null;
  let sawDuplicatePage = false;

  if (merged.size < targetCount) {
    const probeSize = Math.max(page1Count, 10);
    const totalPageLimit =
      firstPage.totalPage && firstPage.totalPage > 1
        ? Math.min(firstPage.totalPage, maxPagesCap)
        : maxPagesCap;

    // Discover which pagination parameter format yields older pages on page 2.
    const page2UrlBuilders: Array<(page: number) => string> = [
      (p) => withQueryParams(baseUrl, { page: p }),
      (p) => withQueryParams(baseUrl, { pageNo: p, pageSize: probeSize }),
      ...(probeSize !== 10
        ? [(p: number) => withQueryParams(baseUrl, { pageNo: p, pageSize: 10 })]
        : []),
      (p) => withQueryParams(baseUrl, { pageNo: p }),
      (p) => withQueryParams(baseUrl, { page: p, size: probeSize }),
      (p) => withQueryParams(baseUrl, { page: p, limit: probeSize }),
    ];

    let activeUrlBuilder: ((page: number) => string) | null = null;

    for (const builder of page2UrlBuilders) {
      try {
        const page2Payload = await fetchJson(builder(2));
        const page2 = parseWinGoApiPage(page2Payload, { allowEmpty: true });
        pagesFetched++;
        if (page2.items.length === 0) {
          continue;
        }
        const added = addItems(page2.items);
        if (added > 0) {
          activeUrlBuilder = builder;
          paginationSupported = true;
          break;
        }
        sawDuplicatePage = true;
      } catch (err) {
        blockedOnPage = 2;
        blockError = err instanceof Error ? err.message : 'Request failed';
      }
    }

    if (activeUrlBuilder) {
      for (let pageNo = 3; pageNo <= totalPageLimit && merged.size < targetCount; pageNo++) {
        try {
          const payload = await fetchJson(activeUrlBuilder(pageNo));
          const page = parseWinGoApiPage(payload, { allowEmpty: true });
          pagesFetched++;
          if (page.items.length === 0) {
            break;
          }
          const added = addItems(page.items);
          if (added === 0) {
            sawDuplicatePage = true;
            break;
          }
        } catch (err) {
          blockedOnPage = pageNo;
          blockError = err instanceof Error ? err.message : 'Request failed';
          break;
        }
      }
    }
  }

  // Re-validate and sort the complete merged dataset oldest-to-newest.
  const sortedItems = validateDrawList(Array.from(merged.values()));

  let limitationReason: string | null = null;
  if (sortedItems.length < targetCount) {
    if (!paginationSupported && sawDuplicatePage) {
      limitationReason = `WinGo API returned ${page1Count} results and returned duplicate periods on page 2 (pagination not supported by endpoint).`;
    } else if (!paginationSupported && blockedOnPage !== null) {
      limitationReason = `WinGo API returned ${page1Count} results and blocked page ${blockedOnPage}${blockError ? ` (${blockError})` : ''}.`;
    } else if (blockedOnPage !== null) {
      limitationReason = `WinGo API returned ${sortedItems.length} unique results across ${pagesFetched} pages before blocking page ${blockedOnPage}${blockError ? ` (${blockError})` : ''}.`;
    } else {
      limitationReason = `WinGo API provided ${sortedItems.length} unique results across ${pagesFetched} pages (${targetCount} required).`;
    }
  }

  return {
    items: sortedItems,
    diagnostics: {
      pagesFetched,
      pageSizeReturned: page1Count,
      uniqueCollected: sortedItems.length,
      paginationSupported,
      blockedOnPage,
      limitationReason,
      reportedTotalPage: firstPage.totalPage,
      reportedTotalCount: firstPage.totalCount,
    },
  };
}

