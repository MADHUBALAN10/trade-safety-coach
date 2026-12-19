# Trade Safety Coach: Spec

Agreed 19 Dec 2026 after a three-round Builder vs Risk & UX Critic debate.

**What it is:** an offline phone app for practising trades safely and learning the book's ideas.
**What it is not:** it never says what to trade, when to trade, or where the price will go.

## 1. Decided: strict stop

Chosen on 19 Dec 2026, because stopping is the habit he needs to build.

- After the limit is hit, new **practice** trades are blocked until tomorrow.
- Practice and real share one stop: hitting the limit in either one stops both.

## 2. Screens (4 bottom tabs)

- **First run:** restore a backup, or set capital and daily loss limit. Both are required.
- **Home:** practice P&L and real P&L (separate), limit bar, open trades, "Last backup: 12 days ago", disclaimer, big "Log practice trade" button, Settings link.
- **Journal:** stats, open trades (with a Close button), closed trades, deleted trades (greyed out).
- **Tools:** Fibonacci, Elliott rule checker, Position size.
- **Learn:** 5 cards.

**Logging is two steps.** Save entry, stop-loss and reason *first*; add exit and charges *later*. Entry fields then lock. This stops him writing "perfect" trades after seeing the result.

**Real trades** show a warning before the entry is saved. So does any trade whose planned loss is more than what is left of today's limit; he can still save it.

**UI rules:** 18px+ font, 48px+ buttons, high contrast, `en-IN` rupee format. User text is shown with `textContent`, never `innerHTML`.

## 3. Data (one localStorage key: `tsc`)

```
{ version: 1,
  settings: { capitalPaise: int|null, limitPaise: int|null,
              nextLimitPaise: int|null, nextLimitFrom: date|null },
  stoppedOn: date|null,
  lastBackupOn: date|null,
  trades: [{ id, openedOn: date, closedOn: date|null, stock,
             side: "long"|"short", entryPaise, stopPaise, qty: int,
             exitPaise: int|null, chargesPaise: int|null,
             reason, feeling: "calm"|"greedy"|"fearful",
             isReal: bool, deleted: bool }] }
```

- **Money is whole paise.** In JavaScript `0.1 + 0.2` is not exactly `0.3`; whole numbers avoid that.
- **P&L is calculated, never stored,** so it can never disagree with the trade.
- **Dates** are `YYYY-MM-DD` in phone-local time, stamped automatically. He cannot backdate.

## 4. Files

| File | Job |
|---|---|
| `index.html` | The screens |
| `style.css` | Big, high-contrast look |
| `logic.js` | All maths and rules, as pure functions |
| `logic.test.js` | Tests for `logic.js` (`node --test`) |
| `app.js` | Connects screens, logic and localStorage |
| `manifest.json` + 2 icons | Makes it installable |
| `service-worker.js` | Makes it work offline. Raise its version number on every release |
| `pwa.test.js` | Checks that every app file is saved for offline use |
| `package.json` | `"type": "module"` and the test command; no dependencies |
| `README.md` | What it does and how to install it |

## 5. Rules in `logic.js`

"Book" means practice or real.

| Function | Rule |
|---|---|
| `parseRupees(text)` | To paise, or null. Strips ₹, commas, spaces. Zero or more, max 2 decimals. `1,00,000.50` gives `10000050` |
| `formatRupees(paise)` | Text in Indian format |
| `localDate(date)` | `YYYY-MM-DD` from local parts, not UTC |
| `daysBetween(from, to)` | Whole days, for "Last backup: 12 days ago" |
| `emptyState()` | The data for a brand-new app |
| `tradePnl(trade)` | (exit − entry) × qty × (long 1, short −1) − charges. Open trade gives null |
| `dayPnl(trades, today, isReal)` | Sum for non-deleted trades closed today |
| `limitLoss(trades, today, isReal)` | Trades closed today. Losses always count, even deleted ones. Profits count only if opened today and not deleted. Result = max(0, −sum) |
| `openRisk(trades, isReal)` | Sum of \|entry − stop\| × qty for non-deleted open trades |
| `currentLimit(settings, today)` | The pending limit once its date arrives, otherwise the current one |
| `changeLimit(settings, newLimit, today, tomorrow)` | First value or decrease: now, cancelling any pending increase. Increase: from tomorrow |
| `remainingLimit(state, today)` | Limit − limitLoss − openRisk for each book; returns the smaller, never below 0 |
| `applyStop(state, today)` | If either book's limitLoss ≥ limit, sets `stoppedOn = today`. Never clears it |
| `isStopped(state, today)` | `stoppedOn === today` |
| `fibLevels(high, low, trend)` | See below |
| `checkElliott(prices)` | See below |
| `positionSize(capital, riskPct, entry, stop, remaining)` | See below |
| `stats(trades, isReal)` | Closed, non-deleted only. Win > 0, loss < 0, zero is neither. Win rate = wins ÷ closed; hidden below 30 trades |
| `validateTrade(t)`, `validateState(s)` | Returns an error or null. Prices > 0, whole qty ≥ 1, charges ≥ 0. Stop below entry for long, above for short. Exit, charges and `closedOn` all set or all null. `closedOn` ≥ `openedOn`. Reason is required. Unique IDs, known version. Limit (also a pending one) not above capital |
| `mergeBackup(phone, backup, today)` | See section 7 |

### Fibonacci

| | Uptrend | Downtrend |
|---|---|---|
| Retracement (23.6, 38.2, 50, 61.8, 78.6%) | `high − (high − low) × r` | `low + (high − low) × r` |
| Extension (127.2, 161.8%) | `low + (high − low) × r` | `high − (high − low) × r` |

- Error if high ≤ low. Levels at or below ₹0 are not shown.
- **Example** (low ₹100, high ₹200): uptrend 61.8% = ₹138.20, 127.2% = ₹227.20. Downtrend 61.8% = ₹161.80, 127.2% = ₹72.80.

### Elliott rule checker

Prices `p0` to `p5`. If wave 1 falls, multiply every price by −1 first, so one set of rules covers both directions. Waves must alternate up and down; otherwise it is an input error, not a broken rule.

- **Wave 2** broken if `p2 < p0` (exactly 100% is allowed).
- **Wave 3** broken if shorter than *both* wave 1 and wave 5.
- **Wave 4** broken if `p4 ≤ p1` (touching counts as overlap).
- **Example:** 100, 120, 110, 150, 130, 160. Lengths 20, 40, 30, and 130 > 120. No rule broken.
- **Wording:** "Rule not broken" / "Rule broken" in neutral colours, no green ticks. Equally large: "Valid count ≠ the price will follow it."

### Position size

- Budget = smaller of (capital × risk %) and the remaining daily limit.
- Quantity = smaller of (budget ÷ \|entry − stop\|) and (capital ÷ entry), rounded down.
- Risk % above 0 and at most 2 (default 1). Entry = stop is an error. No quantity is shown while stopped.
- **Example:** capital ₹5,00,000, risk 1%, entry ₹200, stop ₹195, remaining limit ₹500. Budget ₹500, so quantity is 100.
- **Label:** "Upper limit, not a suggestion. Losses can exceed this."

### P&L

- **Example:** long 100 shares, ₹100 to ₹95, charges ₹40 = **−₹540**. With a ₹500 limit, this stops the day.

## 6. Daily limit and stop

- **Setting the limit:** warn above 2% of capital, reject above 100%.
- **Practice and real are totalled separately.** Practice profit never hides a real loss.
- **When stopped:** full-width red "Stop trading for today" banner at the top of every screen. New practice trades are blocked. Open trades can always be closed. A real trade can be recorded after confirming "already made", because hiding a loss is worse.
- **It stays stopped** until the date changes. Deleting a loss, raising the limit, or restoring a backup does not clear it.
- **Open trades** reserve their planned loss, and Home says "1 open trade, result not counted yet".
- **Closed on a later day:** counts on the day the exit is recorded. A late loss uses that day's limit; a late profit shows in P&L but gives no extra room. The bar explains any difference.
- **Wrong entry:** delete and log again. Deleted trades leave P&L and stats but stay visible, and the stats show how many there are. Deleting an open trade warns him to close it instead if he really took it. A typo may stop the day early; that is the safe direction.
- **Charges are required** at closing, with a note explaining when ₹0 is right.

## 7. Saving, backup, restore

- **Every save** re-reads storage, makes the change, runs `applyStop`, then writes. "Saved" appears only if the write worked.
- **Backup:** share as a `.txt` file, or copy the text. `lastBackupOn` in the backup is set to today, and saved on the phone only after he confirms he sent it.
- **Restore** by file or paste. Check everything; if anything is wrong, change nothing and name the bad trade. Show dates and trade counts of both copies, then confirm.
- **Merge by trade ID**, so an old backup never erases newer trades. Same ID in both: keep the closed copy, and keep it marked deleted if either copy was. That way a recorded loss never disappears. Otherwise keep the phone's copy.
- **Settings:** the phone's values win if its limit is set. A restore cannot raise the limit.
- **Stop:** kept if either copy was stopped today, then `applyStop` runs. `lastBackupOn` keeps the later date.
- **Test:** backup, then restore onto an empty phone, gives identical data.
- **Damaged storage:** never overwritten. Show the raw text to copy; "Start fresh" first moves it to `tsc-corrupt-<time>`, so a second accident can't overwrite the first.

## 8. Learn card: SEBI figures

Keep F&O and intraday apart, with source and year on the card.

- **F&O:** 87.7% of individual traders lost money in FY26 (90.9% in FY25). Source: SEBI, *Profitability of Individual Traders in the Equity Derivatives Segment (FY25-FY26)*, Aug 2026. **Read in [SEBI's own PDF](https://www.sebi.gov.in/sebi_data/attachdocs/aug-2026/1787233506209.pdf).**
- **Intraday shares:** 71% of individual traders lost money in FY23; 80% among very frequent traders. Source: SEBI study, July 2024, **via [press reproductions](https://taxguru.in/sebi/sebi-study-finds-7-10-individual-intraday-traders-equity-cash-segment-losses.html); SEBI's original not opened.**

## 9. Not building

Trade editing, separate Stats screen, charts, live prices, Undo, cloud sync. Android APK waits for Phase 2.

## 10. Known limits

- Changing the phone's clock can bypass the stop.
- He can still open and close a trade immediately, so hindsight entries are harder, not impossible.
- The capital cap ignores money tied up in other open trades.
- Clearing browser data erases everything not backed up.
- Installing needs the files hosted on an HTTPS address. His trade data still never leaves the phone.
- Sharing a `.txt` file is not yet tested on his phone.

## 11. Debate log

| # | Critic's attack | Builder's answer | Result |
|---|---|---|---|
| 1 | 🔴 Deleting a loss or raising the limit clears the stop | Accept | Store `stoppedOn`; increases start tomorrow |
| 2 | 🔴 Logging only closed trades invites hindsight wins | Modify | Open first, close later; open trades also reserve their risk |
| 3 | 🔴 Position size ignores the daily limit | Accept | Uses remaining limit, minus open risk |
| 4 | 🔴 No extension formula; reusing retracement gives 72.8 instead of 227.2 | Accept | Separate extension formulas |
| 5 | 🔴 Elliott checker fails on falling waves | Accept | Mirror prices; require alternating waves |
| 6 | 🔴 Restoring an old backup erases newer trades | **Reject Undo**, modify | Merge by ID, so nothing is erased |
| 7 | 🟡 Three green ticks look like "go" | Accept | "Rule not broken", neutral colour. **Changes your original ✅/❌** |
| 8 | 🟡 Copying long JSON from WhatsApp fails easily | Modify | Share `.txt` file, copy as fallback |
| 9 | 🟡 Saves can fail or collide | Accept | One safe save function |
| 10 | 🟡 Three wins show "100%" | Accept | Win rate hidden below 30 trades |
| 11 | 🟡 Blank charges inflate profit | Accept | Charges required at closing |
| 12 | 🟡 He may set a ₹1,00,000 limit | Modify | Warn above 2%, reject above 100% of capital |
| 13 | 🟢 SEBI figures need source and year | Accept | Section 8 |

## 12. Final review

The Critic reviewed the finished app on 19 Dec 2026: **signed off, no 🔴 issues left.**

| Found | Fixed by |
|---|---|
| 🔴 "Real money" quietly became "Practice" after visiting another screen | His choice is left alone |
| 🔴 At double-size text, the pinned red banner covered the Close trade button | Banner is no longer pinned |
| 🔴 Deleting a losing open trade hid the loss | Clearer question; stats count deleted trades |
| 🔴 No warning when a trade could lose more than what is left today | Asks first, showing both amounts |
| 🟡 Copying a backup counted as backed up before it was sent | Records it only after he confirms |

**Found after the sign-off, while taking README screenshots:** opening or refreshing the app scrolled past the unpinned stop banner. Now every screen opens at the top.

**Not done, on purpose:** tab names still split on a page only 180px wide. Shrinking them would break the 18px rule on small phones.

**Not tested yet:** a real Android phone, real file sharing, a screen reader.
