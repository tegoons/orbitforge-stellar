// OrbitForge browser app — pure JS, Stellar testnet via Horizon.
// SDK is loaded as an ES module from CDN (no build step). All streak logic
// lives in ./core.js and is shared with the Node verification script + tests.
import * as StellarSdk from "https://cdn.jsdelivr.net/npm/@stellar/stellar-sdk@13/+esm";
import {
  HORIZON_TESTNET, FRIENDBOT, CHECKIN_AMOUNT_XLM, isoDay, goalHash, buildMemo,
  fetchAccountTransactions, extractCheckins, currentStreak, longestStreak, hasCheckedInOn,
} from "./core.js";
import { APP_ACCOUNT, DEMO_USER_ACCOUNT, NETWORK_PASSPHRASE } from "./config.js";

const $ = (id) => document.getElementById(id);
const server = new StellarSdk.Horizon.Server(HORIZON_TESTNET);
const LS_KEY = "orbitforge:testnet-secret";
let keypair = null;
let myCheckins = [];

$("app-account").textContent = APP_ACCOUNT;

function setStatus(id, msg, kind = "") {
  const el = $(id);
  el.textContent = msg;
  el.className = `status ${kind}`;
}
const errMsg = (e) =>
  e?.response?.data?.extras?.result_codes
    ? JSON.stringify(e.response.data.extras.result_codes)
    : (e?.message ?? String(e));

async function updateMemoPreview() {
  const goal = $("goal").value.trim();
  $("memo-preview").textContent = goal
    ? buildMemo(isoDay(), await goalHash(goal))
    : `checkin:${isoDay()}:<goal-hash>`;
}
$("goal").addEventListener("input", updateMemoPreview);
updateMemoPreview();

function renderCheckins(listEl, checkins) {
  listEl.innerHTML = checkins.length
    ? [...checkins].reverse().map((c) => `<li>
        <span class="day">${c.day}</span>
        <span class="mono small">goal ${c.goalHash}</span>
        <span class="muted small">ledger ${c.ledger ?? "—"}</span>
        <a href="${c.explorerUrl}" target="_blank" rel="noopener">tx ${c.hash.slice(0, 12)}… ↗</a>
      </li>`).join("")
    : `<li class="muted">No check-ins found on Horizon yet.</li>`;
}

async function refresh() {
  if (!keypair) return;
  const pub = keypair.publicKey();
  $("pubkey").textContent = pub;
  try {
    const acct = await server.loadAccount(pub);
    const xlm = acct.balances.find((b) => b.asset_type === "native")?.balance ?? "0";
    $("balance").textContent = `${xlm} testnet XLM`;
    $("btn-checkin").disabled = false;
  } catch (e) {
    if (e?.response?.status === 404) {
      $("balance").textContent = "not funded yet — tap “Fund with Friendbot”";
      $("btn-checkin").disabled = true;
    } else throw e;
  }
  const records = await fetchAccountTransactions(pub);
  myCheckins = extractCheckins(records, { source: pub });
  $("streak-current").textContent = currentStreak(myCheckins);
  $("streak-longest").textContent = longestStreak(myCheckins);
  $("streak-total").textContent = myCheckins.length;
  renderCheckins($("my-checkins"), myCheckins);
  if (hasCheckedInOn(myCheckins, isoDay())) {
    setStatus("checkin-status", `✅ Already checked in today (${isoDay()} UTC). Come back tomorrow to extend the streak.`, "ok");
  }
}

function adoptKeypair(kp, note) {
  keypair = kp;
  localStorage.setItem(LS_KEY, kp.secret());
  $("btn-fund").disabled = false;
  $("btn-refresh").disabled = false;
  setStatus("account-status", note, "ok");
  refresh().catch((e) => setStatus("account-status", `⚠️ ${errMsg(e)}`, "err"));
}

$("btn-generate").addEventListener("click", () =>
  adoptKeypair(StellarSdk.Keypair.random(),
    "✅ New testnet account generated in your browser. Now fund it with Friendbot."));

$("btn-import").addEventListener("click", () => {
  try {
    adoptKeypair(StellarSdk.Keypair.fromSecret($("import-secret").value.trim()),
      "✅ Testnet account imported.");
    $("import-secret").value = "";
  } catch {
    setStatus("account-status", "⚠️ That doesn't look like a valid Stellar secret (S…).", "err");
  }
});

$("btn-fund").addEventListener("click", async () => {
  if (!keypair) return;
  $("btn-fund").disabled = true;
  setStatus("account-status", "⏳ Asking Friendbot for free testnet XLM…");
  try {
    const res = await fetch(`${FRIENDBOT}/?addr=${encodeURIComponent(keypair.publicKey())}`);
    if (!res.ok) throw new Error(`Friendbot ${res.status} (already funded?)`);
    setStatus("account-status", "✅ Funded by Friendbot.", "ok");
    await refresh();
  } catch (e) {
    setStatus("account-status", `⚠️ ${errMsg(e)}`, "err");
  } finally {
    $("btn-fund").disabled = false;
  }
});

$("btn-refresh").addEventListener("click", () =>
  refresh().then(() => setStatus("account-status", "✅ Refreshed from Horizon.", "ok"))
    .catch((e) => setStatus("account-status", `⚠️ ${errMsg(e)}`, "err")));

$("btn-checkin").addEventListener("click", async () => {
  if (!keypair) return;
  const goal = $("goal").value.trim();
  if (!goal) return setStatus("checkin-status", "⚠️ Write your goal first.", "err");
  if (hasCheckedInOn(myCheckins, isoDay()) &&
      !confirm("You already checked in today. Submit another check-in anyway?")) return;
  $("btn-checkin").disabled = true;
  setStatus("checkin-status", "⏳ Signing + submitting check-in to Horizon testnet…");
  try {
    const memo = buildMemo(isoDay(), await goalHash(goal));
    const acct = await server.loadAccount(keypair.publicKey());
    const tx = new StellarSdk.TransactionBuilder(acct, {
      fee: StellarSdk.BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE,
    })
      .addOperation(StellarSdk.Operation.payment({
        destination: APP_ACCOUNT, asset: StellarSdk.Asset.native(), amount: CHECKIN_AMOUNT_XLM,
      }))
      .addMemo(StellarSdk.Memo.text(memo))
      .setTimeout(60)
      .build();
    tx.sign(keypair);
    const res = await server.submitTransaction(tx);
    setStatus("checkin-status",
      `✅ Checked in! memo "${memo}" · tx ${res.hash.slice(0, 16)}… (ledger ${res.ledger})`, "ok");
    await refresh();
  } catch (e) {
    setStatus("checkin-status", `⚠️ Check-in failed: ${errMsg(e)}`, "err");
  } finally {
    $("btn-checkin").disabled = false;
  }
});

async function verify(address) {
  address = address.trim();
  if (!/^G[A-Z2-7]{55}$/.test(address)) {
    return setStatus("verify-status", "⚠️ Enter a valid Stellar public key (G…, 56 chars).", "err");
  }
  setStatus("verify-status", "⏳ Reading Horizon testnet history…");
  try {
    const records = await fetchAccountTransactions(address);
    const checkins = extractCheckins(records, { source: address });
    $("verify-streaks").hidden = false;
    $("v-current").textContent = currentStreak(checkins);
    $("v-longest").textContent = longestStreak(checkins);
    $("v-total").textContent = checkins.length;
    renderCheckins($("verify-checkins"), checkins);
    setStatus("verify-status",
      checkins.length
        ? `✅ ${checkins.length} check-in(s) verified from Horizon for ${address.slice(0, 8)}…${address.slice(-4)}`
        : "No OrbitForge check-ins for this address yet (account may be unfunded).",
      checkins.length ? "ok" : "");
  } catch (e) {
    setStatus("verify-status", `⚠️ ${errMsg(e)}`, "err");
  }
}
$("btn-verify").addEventListener("click", () => verify($("verify-address").value));
$("btn-verify-demo").addEventListener("click", () => {
  $("verify-address").value = DEMO_USER_ACCOUNT;
  verify(DEMO_USER_ACCOUNT);
});

// Restore a previously generated/imported testnet account.
const saved = localStorage.getItem(LS_KEY);
if (saved) {
  try { adoptKeypair(StellarSdk.Keypair.fromSecret(saved), "✅ Restored your saved testnet account."); }
  catch { localStorage.removeItem(LS_KEY); }
}
