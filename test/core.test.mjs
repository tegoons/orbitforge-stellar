import test from "node:test";
import assert from "node:assert/strict";
import {
  buildMemo, parseMemo, goalHash, extractCheckins,
  currentStreak, longestStreak, hasCheckedInOn, isoDay,
} from "../src/core.js";

test("memo fits Stellar 28-byte cap and round-trips", async () => {
  const hash = await goalHash("Ship OrbitForge");
  assert.match(hash, /^[0-9a-f]{8}$/);
  const memo = buildMemo("2026-12-14", hash);
  assert.equal(new TextEncoder().encode(memo).length, 27);
  assert.deepEqual(parseMemo(memo), { day: "2026-12-14", goalHash: hash });
});

test("goalHash is stable and case/space-insensitive", async () => {
  assert.equal(await goalHash("  Run 5K "), await goalHash("run 5k"));
  assert.notEqual(await goalHash("run 5k"), await goalHash("run 6k"));
});

test("parseMemo rejects junk and impossible dates", () => {
  for (const bad of ["", "hello", "checkin:2026-13-01:abcdef12",
    "checkin:2026-02-30:abcdef12", "checkin:2026-12-14:XYZ",
    "checkin:2026-12-14:abcdef123", null, undefined, 42]) {
    assert.equal(parseMemo(bad), null, String(bad));
  }
});

const tx = (day, hash, extra = {}) => ({
  hash, memo: `checkin:${day}:abcdef12`, successful: true,
  source_account: "GUSER", ledger: 1, created_at: `${day}T01:00:00Z`, ...extra,
});

test("extractCheckins filters source, failures, non-checkins, dupes", () => {
  const records = [
    tx("2026-12-14", "aaa"),
    tx("2026-12-14", "aaa"), // dupe hash
    tx("2026-12-13", "bbb", { successful: false }),
    tx("2026-12-13", "ccc", { source_account: "GOTHER" }),
    { hash: "ddd", memo: "gm", successful: true, source_account: "GUSER" },
    tx("2026-12-12", "eee"),
  ];
  const got = extractCheckins(records, { source: "GUSER" });
  assert.deepEqual(got.map((c) => c.hash), ["eee", "aaa"]); // sorted by day
  assert.match(got[0].explorerUrl, /stellar\.expert\/explorer\/testnet\/tx\/eee/);
});

test("streaks: current (today/yesterday grace), longest, gaps, same-day dupes", () => {
  const mk = (days) => extractCheckins(days.map((d, i) => tx(d, `h${i}`)), { source: "GUSER" });
  const c = mk(["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-12", "2026-12-14"]);
  assert.equal(currentStreak(c, "2026-12-14"), 1); // gap on 13th
  assert.equal(currentStreak(c, "2026-12-15"), 1); // yesterday grace
  assert.equal(currentStreak(c, "2026-12-16"), 0); // dead
  assert.equal(longestStreak(c), 3);
  assert.equal(hasCheckedInOn(c, "2026-12-12"), true);
  assert.equal(hasCheckedInOn(c, "2026-12-13"), false);
  // month boundary
  const m = mk(["2026-11-29", "2026-11-30", "2026-12-01"]);
  assert.equal(currentStreak(m, "2026-12-01"), 3);
  assert.equal(isoDay(new Date("2026-12-14T23:59:59Z")), "2026-12-14");
});
