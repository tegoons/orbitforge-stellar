// OrbitForge core logic — pure, dependency-free, testable in Node and browser.
//
// A check-in is a Stellar testnet payment of 0.0000001 XLM (1 stroop... actually
// 1 stroop = 0.0000001 XLM, the smallest unit) from the user's account to the
// OrbitForge app account, carrying a text memo:
//
//     checkin:YYYY-MM-DD:<goal-hash>
//
// Stellar text memos are capped at 28 bytes; this format is exactly 27.
// <goal-hash> is the first 8 hex chars of SHA-256(goal text), so the goal
// itself stays private while the commitment is publicly verifiable on Horizon.

export const MEMO_PREFIX = "checkin:";
export const CHECKIN_AMOUNT_XLM = "0.0000001"; // 1 stroop
export const HORIZON_TESTNET = "https://horizon-testnet.stellar.org";
export const FRIENDBOT = "https://friendbot.stellar.org";
export const EXPLORER_TX = (hash) =>
  `https://stellar.expert/explorer/testnet/tx/${hash}`;

/** ISO date (YYYY-MM-DD) in UTC for a Date. Check-in days are UTC days. */
export function isoDay(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

/** First 8 hex chars of SHA-256(text). Works in browser + Node >= 19. */
export async function goalHash(goalText) {
  const data = new TextEncoder().encode(String(goalText).trim().toLowerCase());
  const digest = await globalThis.crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 8);
}

export function buildMemo(day, hash) {
  const memo = `${MEMO_PREFIX}${day}:${hash}`;
  if (new TextEncoder().encode(memo).length > 28) {
    throw new Error(`memo too long for Stellar (28 byte cap): ${memo}`);
  }
  return memo;
}

/** Parse a memo string; returns {day, goalHash} or null if not a check-in. */
export function parseMemo(memo) {
  if (typeof memo !== "string") return null;
  const m = memo.match(/^checkin:(\d{4}-\d{2}-\d{2}):([0-9a-f]{8})$/);
  if (!m) return null;
  // Reject impossible dates like 2026-13-40.
  const d = new Date(`${m[1]}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || isoDay(d) !== m[1]) return null;
  return { day: m[1], goalHash: m[2] };
}

/**
 * Extract check-ins from Horizon transaction records.
 * A record counts when: successful, memo parses, and (if appAccount given)
 * it has a payment operation to the app account. Horizon tx records don't
 * embed operations, so callers may pass `operationsByTx` (Map hash -> ops);
 * without it we trust memo + source account match.
 */
export function extractCheckins(txRecords, { source = null } = {}) {
  const seen = new Set();
  const out = [];
  for (const tx of txRecords ?? []) {
    if (tx.successful === false) continue;
    if (source && tx.source_account !== source) continue;
    const parsed = parseMemo(tx.memo);
    if (!parsed) continue;
    if (seen.has(tx.hash)) continue;
    seen.add(tx.hash);
    out.push({
      ...parsed,
      hash: tx.hash,
      ledger: tx.ledger,
      createdAt: tx.created_at,
      sourceAccount: tx.source_account,
      explorerUrl: EXPLORER_TX(tx.hash),
    });
  }
  return out.sort((a, b) => a.day.localeCompare(b.day) || a.hash.localeCompare(b.hash));
}

/** Unique sorted check-in days. Multiple check-ins on one day count once. */
export function uniqueDays(checkins) {
  return [...new Set(checkins.map((c) => c.day))].sort();
}

function shiftDay(day, delta) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return isoDay(d);
}

/**
 * Current streak: consecutive UTC days ending today, or ending yesterday
 * (streak still alive if today hasn't been checked in yet).
 */
export function currentStreak(checkins, today = isoDay()) {
  const days = new Set(uniqueDays(checkins));
  let cursor = days.has(today) ? today : shiftDay(today, -1);
  if (!days.has(cursor)) return 0;
  let streak = 0;
  while (days.has(cursor)) {
    streak += 1;
    cursor = shiftDay(cursor, -1);
  }
  return streak;
}

/** Longest run of consecutive days ever. */
export function longestStreak(checkins) {
  const days = uniqueDays(checkins);
  let best = 0;
  let run = 0;
  let prev = null;
  for (const day of days) {
    run = prev !== null && shiftDay(prev, 1) === day ? run + 1 : 1;
    best = Math.max(best, run);
    prev = day;
  }
  return best;
}

export function hasCheckedInOn(checkins, day) {
  return checkins.some((c) => c.day === day);
}

/** Fetch all transactions for an account from Horizon testnet (paged). */
export async function fetchAccountTransactions(publicKey, { limit = 200, fetchFn = fetch } = {}) {
  const records = [];
  let url = `${HORIZON_TESTNET}/accounts/${publicKey}/transactions?order=desc&limit=${Math.min(limit, 200)}`;
  while (url && records.length < limit) {
    const res = await fetchFn(url);
    if (res.status === 404) return []; // account not funded / doesn't exist yet
    if (!res.ok) throw new Error(`Horizon ${res.status} fetching transactions`);
    const page = await res.json();
    const batch = page?._embedded?.records ?? [];
    records.push(...batch);
    url = batch.length ? page?._links?.next?.href : null;
  }
  return records.slice(0, limit);
}
