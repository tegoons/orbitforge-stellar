#!/usr/bin/env node
// OrbitForge live testnet verification (Stellar TESTNET only — no real funds).
//
// 1. Loads or generates two testnet keypairs (app account + demo user).
//    Secrets are stored OUTSIDE this repo (../.orbitforge-testnet-secrets.json,
//    chmod 600) and never committed. Testnet XLM has no monetary value.
// 2. Funds both via Friendbot if needed.
// 3. Submits a real check-in transaction (1 stroop payment + memo) unless
//    today's check-in already exists on Horizon (use --force to add another).
// 4. Reads the history back from Horizon, computes the streak, and writes
//    proof.json + VERIFICATION.md with public keys and tx hashes only.

import { Keypair, Horizon, TransactionBuilder, Operation, Asset, Memo, Networks, BASE_FEE }
  from "@stellar/stellar-sdk";
import { readFileSync, writeFileSync, existsSync, chmodSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  HORIZON_TESTNET, FRIENDBOT, CHECKIN_AMOUNT_XLM, isoDay, goalHash, buildMemo,
  fetchAccountTransactions, extractCheckins, currentStreak, longestStreak, hasCheckedInOn,
} from "../src/core.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const secretsPath = join(root, "..", ".orbitforge-testnet-secrets.json");
const force = process.argv.includes("--force");
const goal = process.env.ORBITFORGE_GOAL || "Ship OrbitForge to Stellar Hacks";
const server = new Horizon.Server(HORIZON_TESTNET);

function loadOrCreateSecrets() {
  if (existsSync(secretsPath)) return JSON.parse(readFileSync(secretsPath, "utf8"));
  const app = Keypair.random();
  const user = Keypair.random();
  const secrets = {
    warning: "Stellar TESTNET only. No real funds. Never reuse on mainnet.",
    appSecret: app.secret(), userSecret: user.secret(),
    createdAt: new Date().toISOString(),
  };
  writeFileSync(secretsPath, JSON.stringify(secrets, null, 2));
  chmodSync(secretsPath, 0o600);
  console.log(`generated testnet keypairs, secrets saved outside repo: ${secretsPath}`);
  return secrets;
}

async function ensureFunded(publicKey, label) {
  try {
    const acct = await server.loadAccount(publicKey);
    const xlm = acct.balances.find((b) => b.asset_type === "native")?.balance;
    console.log(`${label} ${publicKey} already funded: ${xlm} testnet XLM`);
    return acct;
  } catch (e) {
    if (e?.response?.status !== 404) throw e;
  }
  console.log(`${label} ${publicKey} not funded — calling Friendbot…`);
  const res = await fetch(`${FRIENDBOT}/?addr=${encodeURIComponent(publicKey)}`);
  if (!res.ok) throw new Error(`Friendbot ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const acct = await server.loadAccount(publicKey);
  const xlm = acct.balances.find((b) => b.asset_type === "native")?.balance;
  console.log(`${label} funded: ${xlm} testnet XLM`);
  return acct;
}

const secrets = loadOrCreateSecrets();
const appKp = Keypair.fromSecret(secrets.appSecret);
const userKp = Keypair.fromSecret(secrets.userSecret);
console.log(`app account : ${appKp.publicKey()}`);
console.log(`demo user   : ${userKp.publicKey()}`);

await ensureFunded(appKp.publicKey(), "app ");
await ensureFunded(userKp.publicKey(), "user");

// Tag the app account on-chain once (manageData) so judges can identify it.
const appAcct = await server.loadAccount(appKp.publicKey());
if (!appAcct.data_attr?.["orbitforge:app"]) {
  const tx = new TransactionBuilder(appAcct, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.manageData({ name: "orbitforge:app", value: "daily-goal-checkin" }))
    .setTimeout(60).build();
  tx.sign(appKp);
  const res = await server.submitTransaction(tx);
  console.log(`app account tagged on-chain, tx ${res.hash}`);
}

const today = isoDay();
let records = await fetchAccountTransactions(userKp.publicKey());
let checkins = extractCheckins(records, { source: userKp.publicKey() });

if (!hasCheckedInOn(checkins, today) || force) {
  const memo = buildMemo(today, await goalHash(goal));
  const userAcct = await server.loadAccount(userKp.publicKey());
  const tx = new TransactionBuilder(userAcct, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.payment({
      destination: appKp.publicKey(), asset: Asset.native(), amount: CHECKIN_AMOUNT_XLM,
    }))
    .addMemo(Memo.text(memo))
    .setTimeout(60).build();
  tx.sign(userKp);
  const res = await server.submitTransaction(tx);
  console.log(`check-in submitted: memo="${memo}" tx=${res.hash} ledger=${res.ledger}`);
  records = await fetchAccountTransactions(userKp.publicKey());
  checkins = extractCheckins(records, { source: userKp.publicKey() });
} else {
  console.log(`already checked in today (${today}) — skipping (use --force for another)`);
}

const proof = {
  network: "Stellar testnet",
  horizon: HORIZON_TESTNET,
  appAccount: appKp.publicKey(),
  demoUserAccount: userKp.publicKey(),
  goal,
  generatedAt: new Date().toISOString(),
  currentStreak: currentStreak(checkins, today),
  longestStreak: longestStreak(checkins),
  checkins: checkins.map((c) => ({
    day: c.day, goalHash: c.goalHash, txHash: c.hash, ledger: c.ledger,
    createdAt: c.createdAt, explorerUrl: c.explorerUrl,
    horizonUrl: `${HORIZON_TESTNET}/transactions/${c.hash}`,
  })),
};
writeFileSync(join(root, "proof.json"), JSON.stringify(proof, null, 2) + "\n");

const md = `# OrbitForge — live testnet verification

Generated ${proof.generatedAt} by \`npm run verify\` (Stellar **testnet** only, Friendbot-funded, no real funds).

- App account: \`${proof.appAccount}\`
- Demo user account: \`${proof.demoUserAccount}\`
- Goal (demo): "${goal}"
- Current streak: **${proof.currentStreak} day(s)** · Longest: **${proof.longestStreak} day(s)**
- Horizon: ${HORIZON_TESTNET}

## Check-in transactions (read back from Horizon)

| Day (UTC) | Goal hash | Ledger | Transaction |
|---|---|---|---|
${proof.checkins.map((c) => `| ${c.day} | \`${c.goalHash}\` | ${c.ledger} | [${c.txHash.slice(0, 16)}…](${c.explorerUrl}) · [Horizon](${c.horizonUrl}) |`).join("\n")}

Verify any row yourself: open the explorer link, or
\`curl ${HORIZON_TESTNET}/accounts/${proof.demoUserAccount}/transactions\`
and look for memos matching \`checkin:YYYY-MM-DD:<goal-hash>\`.
`;
writeFileSync(join(root, "VERIFICATION.md"), md);
console.log(`\nstreak: current=${proof.currentStreak} longest=${proof.longestStreak} checkins=${checkins.length}`);
console.log("wrote proof.json + VERIFICATION.md");
