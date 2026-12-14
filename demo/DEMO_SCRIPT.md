# OrbitForge — demo script (60–90 seconds)

Target: unlisted YouTube / DoraHacks BUIDL demo video. Record the live app
(GitHub Pages or `npm run serve`) at 1280×720+, narration below (EN) or
captions only — `assets/orbitforge-demo.mp4` is a captioned cut ready to upload.

| Time | On screen | Narration / caption |
|---|---|---|
| 0:00 | Hero: "OrbitForge — one tiny transaction a day" | "Streaks in normal apps are just rows in someone's database. OrbitForge puts your streak on Stellar." |
| 0:10 | Click **Generate testnet account** | "Generate a Stellar testnet account right in the browser. No sign-up." |
| 0:20 | Click **Fund with Friendbot**, balance appears | "Friendbot funds it with free testnet XLM." |
| 0:30 | Type goal "Ship OrbitForge to Stellar Hacks", show memo preview | "Type your goal. Only its SHA-256 hash goes on-chain — the goal stays private. The memo is checkin, the UTC day, and the hash: 27 of Stellar's 28 memo bytes." |
| 0:45 | Click **Check in today**, success + tx hash | "One click signs a one-stroop payment to the OrbitForge app account and submits it to Horizon testnet." |
| 0:58 | Streak counters + check-in list, click tx link → stellar.expert | "Your streak is rebuilt from public Horizon history. Here's the transaction on stellar.expert — ledger, memo, timestamp. It can't be backdated or faked." |
| 1:12 | Verification panel: paste demo account, **Verify** | "And anyone can verify anyone: paste any testnet address, no login, and the streak is rebuilt from Horizon." |
| 1:25 | Hero / repo | "OrbitForge: daily goals, forged into orbit on Stellar. Testnet today, Freighter + Soroban badges next." |

## Pre-recording checklist
- [ ] `npm run verify` has run today (demo account shows a live streak)
- [ ] Fresh browser profile (so "Generate account" is a clean first run)
- [ ] Goal text typed live, memo preview visible before clicking check-in
- [ ] stellar.expert testnet tab pre-opened as fallback if Horizon is slow
