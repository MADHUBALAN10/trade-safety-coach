// Run with: npm test
// Expected answers were worked out by hand from SPEC.md, not copied from the code's output.
import test from "node:test";
import assert from "node:assert/strict";
import {
  parseRupees, formatRupees, localDate, daysBetween, emptyState, tradePnl, dayPnl, stats,
  limitLoss, openRisk, currentLimit, changeLimit, remainingLimit, applyStop, isStopped,
  fibLevels, checkElliott, positionSize, validateTrade, validateState, mergeBackup,
} from "./logic.js";

const YESTERDAY = "2026-12-18";
const TODAY = "2026-12-19";
const TOMORROW = "2026-12-20";

// A closed practice trade that loses ₹540. Each test changes only what it cares about.
let nextId = 1;
const makeTrade = (changes = {}) => ({
  id: `t${nextId++}`, openedOn: TODAY, closedOn: TODAY, stock: "TCS", side: "long",
  entryPaise: 10000, stopPaise: 9500, qty: 100, exitPaise: 9500, chargesPaise: 4000,
  reason: "Wave 3, bounced at 61.8%", feeling: "calm", isReal: false, deleted: false,
  ...changes,
});
const OPEN = { closedOn: null, exitPaise: null, chargesPaise: null };
const WIN = { exitPaise: 11000, chargesPaise: 0 }; // +₹1,000

// Capital ₹5,00,000 and limit ₹500
const makeState = (trades = [], changes = {}) => ({
  ...emptyState(),
  settings: { capitalPaise: 50000000, limitPaise: 50000, nextLimitPaise: null, nextLimitFrom: null },
  trades,
  ...changes,
});

// ---------- Money and dates ----------

test("parseRupees turns typed text into whole paise", () => {
  assert.equal(parseRupees("1,00,000.50"), 10000050);
  assert.equal(parseRupees("₹ 19.99"), 1999);
  assert.equal(parseRupees("0"), 0);
});

test("parseRupees rejects anything that is not a rupee amount", () => {
  for (const bad of ["", "abc", "-5", "1.005", "1.2.3", "1e5", "99999999999999999999"]) {
    assert.equal(parseRupees(bad), null, `"${bad}" should be rejected`);
  }
});

test("formatRupees uses Indian commas", () => {
  assert.equal(formatRupees(10000050), "₹1,00,000.50");
  assert.equal(formatRupees(-54000), "-₹540.00");
});

test("localDate uses the phone's own date, even just after midnight", () => {
  assert.equal(localDate(new Date(2026, 0, 5, 0, 1)), "2026-01-05");
});

test("daysBetween counts whole days, across months too", () => {
  assert.equal(daysBetween(TODAY, TODAY), 0);
  assert.equal(daysBetween("2026-11-30", "2026-12-12"), 12);
});

// ---------- Trades ----------

test("tradePnl subtracts charges, for long and short", () => {
  assert.equal(tradePnl(makeTrade()), -54000);
  assert.equal(tradePnl(makeTrade({ side: "short", stopPaise: 10500 })), 46000);
  assert.equal(tradePnl(makeTrade(OPEN)), null);
});

test("dayPnl counts only today's closed trades of the same kind", () => {
  const trades = [
    makeTrade(), makeTrade(WIN), makeTrade(OPEN),
    makeTrade({ isReal: true }), makeTrade({ deleted: true }),
    makeTrade({ openedOn: YESTERDAY, closedOn: YESTERDAY }),
  ];
  assert.equal(dayPnl(trades, TODAY, false), 46000);
  assert.equal(dayPnl(trades, TODAY, true), -54000);
});

test("stats hides the win rate until there are 30 trades", () => {
  const trades = [...Array(20)].map(() => makeTrade(WIN)).concat([...Array(9)].map(() => makeTrade()));
  assert.equal(stats(trades, false).winRatePct, null);
  assert.deepEqual(stats([...trades, makeTrade()], false), {
    count: 30, winRatePct: 67, averageWin: 100000, averageLoss: -54000, total: 1460000,
  });
});

test("stats works with no trades, and a zero result is neither win nor loss", () => {
  assert.deepEqual(stats([], false), {
    count: 0, winRatePct: null, averageWin: null, averageLoss: null, total: 0,
  });
  const zero = stats([makeTrade({ exitPaise: 10000, chargesPaise: 0 })], false);
  assert.deepEqual([zero.count, zero.averageWin, zero.averageLoss], [1, null, null]);
});

// ---------- Daily loss limit ----------

test("limitLoss still counts a deleted loss but not a deleted profit", () => {
  assert.equal(limitLoss([makeTrade({ deleted: true })], TODAY, false), 54000);
  assert.equal(limitLoss([makeTrade(), makeTrade({ ...WIN, deleted: true })], TODAY, false), 54000);
  assert.equal(limitLoss([makeTrade(), makeTrade(WIN)], TODAY, false), 0);
});

test("limitLoss: a trade opened earlier can use up today's limit but not add room", () => {
  const older = { openedOn: YESTERDAY };
  assert.equal(limitLoss([makeTrade(older)], TODAY, false), 54000);
  assert.equal(limitLoss([makeTrade(), makeTrade({ ...WIN, ...older })], TODAY, false), 54000);
});

test("openRisk adds up the planned loss of open trades only", () => {
  const trades = [makeTrade(OPEN), makeTrade(), makeTrade({ ...OPEN, deleted: true })];
  assert.equal(openRisk(trades, false), 50000);
});

test("changeLimit: lowering works now, raising waits until tomorrow", () => {
  const { settings } = makeState();
  assert.equal(currentLimit(changeLimit(settings, 30000, TODAY, TOMORROW), TODAY), 30000);

  const raised = changeLimit(settings, 90000, TODAY, TOMORROW);
  assert.equal(currentLimit(raised, TODAY), 50000);
  assert.equal(currentLimit(raised, TOMORROW), 90000);

  const lowered = changeLimit(raised, 30000, TODAY, TOMORROW);
  assert.equal(currentLimit(lowered, TOMORROW), 30000, "lowering cancels the waiting increase");

  const first = changeLimit(emptyState().settings, 50000, TODAY, TOMORROW);
  assert.equal(currentLimit(first, TODAY), 50000, "the first limit works at once");
});

test("remainingLimit subtracts losses and open risk, and never goes below 0", () => {
  const smallLoss = makeTrade({ exitPaise: 9900, chargesPaise: 0 }); // -₹100
  const smallOpen = makeTrade({ ...OPEN, stopPaise: 9800, isReal: true }); // ₹200 at risk
  assert.equal(remainingLimit(makeState([smallLoss]), TODAY), 40000);
  assert.equal(remainingLimit(makeState([smallLoss, smallOpen]), TODAY), 30000);
  assert.equal(remainingLimit(makeState([makeTrade()]), TODAY), 0);
});

test("the stop starts exactly at the limit, not one paisa before", () => {
  const lossOf = (chargesPaise) => makeTrade({ exitPaise: 10000, chargesPaise });
  assert.equal(isStopped(applyStop(makeState([lossOf(49999)]), TODAY), TODAY), false);
  assert.equal(isStopped(applyStop(makeState([lossOf(50000)]), TODAY), TODAY), true);
});

test("practice profit never hides a real loss", () => {
  const state = makeState([makeTrade(WIN), makeTrade({ isReal: true })]);
  assert.equal(isStopped(applyStop(state, TODAY), TODAY), true);
});

test("the stop survives a later win, a deletion and a higher limit, then ends tomorrow", () => {
  const loss = makeTrade();
  const stopped = applyStop(makeState([loss]), TODAY);
  const tricks = {
    ...stopped,
    settings: changeLimit(stopped.settings, 5000000, TODAY, TOMORROW),
    trades: [{ ...loss, deleted: true }, makeTrade(WIN)],
  };
  assert.equal(isStopped(applyStop(tricks, TODAY), TODAY), true);
  assert.equal(isStopped(applyStop(tricks, TOMORROW), TOMORROW), false);
});

test("applyStop does nothing before a limit is set", () => {
  assert.equal(applyStop(emptyState(), TODAY).stoppedOn, null);
});

// ---------- Calculators ----------

const levelAt = (list, percent) => list.find((level) => level.percent === percent)?.paise;

test("fibLevels: retracements go against the trend, extensions go with it", () => {
  const up = fibLevels(20000, 10000, "up");
  assert.deepEqual(up.retracements.map((l) => l.paise), [17640, 16180, 15000, 13820, 12140]);
  assert.deepEqual(up.extensions.map((l) => l.paise), [22720, 26180]);

  const down = fibLevels(20000, 10000, "down");
  assert.deepEqual(down.retracements.map((l) => l.paise), [12360, 13820, 15000, 16180, 17860]);
  assert.equal(levelAt(down.extensions, 127.2), 7280);
});

test("fibLevels rejects swapped prices and hides levels below ₹0", () => {
  assert.ok(fibLevels(10000, 20000, "up").error);
  assert.ok(fibLevels(10000, 10000, "up").error);
  assert.ok(fibLevels(null, 10000, "up").error);
  assert.deepEqual(fibLevels(20000, 1000, "down").extensions, []);
});

const brokenRules = (prices) => checkElliott(prices.map((p) => p * 100)).rules.map((r) => r.broken);

test("checkElliott passes a clean pattern, rising or falling", () => {
  assert.deepEqual(brokenRules([100, 120, 110, 150, 130, 160]), [false, false, false]);
  assert.deepEqual(brokenRules([200, 180, 190, 150, 170, 140]), [false, false, false]);
});

test("checkElliott catches each broken rule", () => {
  assert.deepEqual(brokenRules([100, 120, 99, 150, 130, 160]), [true, false, false]);
  assert.deepEqual(brokenRules([100, 130, 120, 145, 135, 165]), [false, true, false]);
  assert.deepEqual(brokenRules([100, 120, 110, 150, 115, 160]), [false, false, true]);
});

test("checkElliott exact ties: 100% back and equal lengths are allowed, touching is not", () => {
  assert.equal(brokenRules([100, 120, 100, 150, 130, 160])[0], false);
  assert.equal(brokenRules([100, 130, 120, 150, 140, 180])[1], false);
  assert.equal(brokenRules([100, 120, 110, 150, 120, 160])[2], true);
});

test("checkElliott rejects waves that do not alternate, and missing prices", () => {
  assert.ok(checkElliott([100, 120, 130, 150, 130, 160]).error);
  assert.ok(checkElliott([100, 100, 90, 150, 130, 160]).error);
  assert.ok(checkElliott([100, 120, 110]).error);
  assert.ok(checkElliott([100, 120, null, 150, 130, 160]).error);
});

test("positionSize uses the smallest of risk, remaining limit and capital", () => {
  assert.deepEqual(positionSize(50000000, 1, 20000, 19500, 50000), { qty: 100, cappedBy: "limit" });
  assert.deepEqual(positionSize(50000000, 1, 20000, 19500, 9000000), { qty: 1000, cappedBy: "risk" });
  assert.deepEqual(positionSize(50000000, 1, 20000, 19990, 9000000), { qty: 2500, cappedBy: "capital" });
});

test("positionSize rounds down and gives 0 when no limit is left", () => {
  assert.equal(positionSize(50000000, 1, 20000, 19300, 50000).qty, 71); // 71.4
  assert.equal(positionSize(50000000, 1, 20000, 19500, 0).qty, 0);
});

test("positionSize rejects bad input", () => {
  assert.ok(positionSize(50000000, 1, 20000, 20000, 50000).error);
  assert.ok(positionSize(50000000, 0, 20000, 19500, 50000).error);
  assert.ok(positionSize(50000000, 2.1, 20000, 19500, 50000).error);
  assert.ok(positionSize(50000000, NaN, 20000, 19500, 50000).error);
  assert.ok(positionSize(null, 1, 20000, 19500, 50000).error);
});

// ---------- Checking data ----------

test("validateTrade accepts good open and closed trades", () => {
  assert.equal(validateTrade(makeTrade()), null);
  assert.equal(validateTrade(makeTrade(OPEN)), null);
  assert.equal(validateTrade(makeTrade({ side: "short", stopPaise: 10500 })), null);
  assert.equal(validateTrade(makeTrade({ chargesPaise: 0 })), null);
});

test("validateTrade rejects each kind of bad trade", () => {
  const bad = [
    { stock: " " }, { side: "up" }, { entryPaise: 0 }, { entryPaise: 100.5 }, { qty: 1.5 }, { qty: "10" },
    { stopPaise: 10000 }, { side: "short" }, { reason: "" }, { feeling: "happy" }, { isReal: "no" },
    { openedOn: "2026-02-30" }, { closedOn: YESTERDAY }, { closedOn: null }, { exitPaise: null },
    { chargesPaise: null }, { chargesPaise: -1 }, { qty: Number.MAX_SAFE_INTEGER },
  ];
  for (const changes of bad) {
    assert.ok(validateTrade(makeTrade(changes)), `${JSON.stringify(changes)} should be rejected`);
  }
  assert.ok(validateTrade(null));
});

test("validateState accepts a new app and a full one", () => {
  assert.equal(validateState(emptyState()), null);
  assert.equal(validateState(makeState([makeTrade(), makeTrade(OPEN)])), null);
});

test("validateState rejects damaged backups and names the bad trade", () => {
  const trade = makeTrade();
  for (const bad of [null, "hello", [], {}, { ...makeState(), version: 2 }, { ...makeState(), trades: {} },
    { ...makeState(), settings: undefined }, { ...makeState(), stoppedOn: "today" }, makeState([trade, trade])]) {
    assert.ok(validateState(bad), `${JSON.stringify(bad)} should be rejected`);
  }
  assert.match(validateState(makeState([trade, makeTrade({ qty: 0 })])), /^Trade 2:/);
});

test("validateState rejects a loss limit bigger than capital, now or tomorrow", () => {
  const { settings } = makeState();
  assert.ok(validateState(makeState([], { settings: { ...settings, limitPaise: 50000001 } })));
  assert.ok(validateState(makeState([], {
    settings: { ...settings, nextLimitPaise: 50000001, nextLimitFrom: TOMORROW },
  })));
});

// ---------- Restore ----------

test("backup then restore on an empty phone gives exactly the same data", () => {
  const original = makeState([makeTrade(), makeTrade(OPEN), makeTrade({ deleted: true })], {
    stoppedOn: TODAY, lastBackupOn: TODAY,
  });
  const backup = JSON.parse(JSON.stringify(original));
  assert.deepEqual(mergeBackup(emptyState(), backup, TODAY), original);
  assert.deepEqual(mergeBackup(emptyState(), backup, TOMORROW), original);
});

test("restoring an old backup keeps newer trades and today's stop", () => {
  const oldTrade = makeTrade(OPEN);
  const closed = { ...oldTrade, closedOn: TODAY, exitPaise: 9500, chargesPaise: 4000 };
  const phone = applyStop(makeState([closed]), TODAY); // the loss is saved first and stops the day
  phone.trades.push(makeTrade(WIN));
  const backup = makeState([oldTrade], { lastBackupOn: YESTERDAY });
  backup.settings.limitPaise = 5000000;
  const merged = mergeBackup(phone, backup, TODAY);
  assert.deepEqual(merged.trades, phone.trades);
  assert.equal(merged.settings.limitPaise, 50000, "a restore cannot raise the limit");
  assert.equal(isStopped(merged, TODAY), true);
  assert.equal(merged.lastBackupOn, YESTERDAY);
});

test("restore keeps a loss from the backup even if the phone deleted the open trade", () => {
  const open = makeTrade(OPEN);
  const closedLoss = { ...open, closedOn: TODAY, exitPaise: 9500, chargesPaise: 4000 };
  const merged = mergeBackup(makeState([{ ...open, deleted: true }]), makeState([closedLoss]), TODAY);
  assert.deepEqual(merged.trades, [{ ...closedLoss, deleted: true }]);
  assert.equal(isStopped(merged, TODAY), true);
});

test("restore brings over a deletion and a stop that only the backup has", () => {
  const trade = makeTrade({ exitPaise: 10000, chargesPaise: 0 });
  const backup = makeState([{ ...trade, deleted: true }], { stoppedOn: TODAY });
  const merged = mergeBackup(makeState([trade], { stoppedOn: YESTERDAY }), backup, TODAY);
  assert.equal(merged.trades[0].deleted, true);
  assert.equal(isStopped(merged, TODAY), true);
});
