// All the maths and safety rules. Pure functions only: no screen, no storage, no clock.
// Money is always whole paise (₹100.50 = 10050), because JavaScript decimals are not exact.
// Dates are "YYYY-MM-DD" text, so they can be compared with < and >.

// ---------- Money and dates ----------

export function parseRupees(text) {
  const clean = String(text).replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const paise = Math.round(Number(clean) * 100); // 19.99 * 100 is 1998.9999999999998
  return Number.isSafeInteger(paise) ? paise : null;
}

export function formatRupees(paise) {
  return (paise / 100).toLocaleString("en-IN", { style: "currency", currency: "INR" });
}

export function localDate(date) {
  // Not toISOString(): that is UTC, which is still yesterday in India until 5:30 am.
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function daysBetween(from, to) {
  return (Date.parse(to) - Date.parse(from)) / 86400000; // milliseconds in a day
}

// ---------- Trades ----------

export function emptyState() {
  return {
    version: 1,
    settings: { capitalPaise: null, limitPaise: null, nextLimitPaise: null, nextLimitFrom: null },
    stoppedOn: null,
    lastBackupOn: null,
    trades: [],
  };
}

// Profit or loss after charges. An open trade has no result yet, so null.
export function tradePnl(trade) {
  if (trade.exitPaise === null) return null;
  const direction = trade.side === "long" ? 1 : -1;
  return (trade.exitPaise - trade.entryPaise) * trade.qty * direction - trade.chargesPaise;
}

export function dayPnl(trades, today, isReal) {
  return trades
    .filter((t) => t.isReal === isReal && t.closedOn === today && !t.deleted)
    .reduce((sum, t) => sum + tradePnl(t), 0);
}

export function stats(trades, isReal) {
  const results = trades
    .filter((t) => t.isReal === isReal && t.closedOn !== null && !t.deleted)
    .map(tradePnl);
  const wins = results.filter((pnl) => pnl > 0);
  const losses = results.filter((pnl) => pnl < 0);
  const sum = (list) => list.reduce((a, b) => a + b, 0);
  const average = (list) => (list.length ? Math.round(sum(list) / list.length) : null);
  return {
    count: results.length,
    // A win rate from a few trades is mostly luck, so it stays hidden below 30.
    winRatePct: results.length < 30 ? null : Math.round((wins.length / results.length) * 100),
    averageWin: average(wins),
    averageLoss: average(losses),
    total: sum(results),
  };
}

// ---------- Daily loss limit ----------

// Today's loss for the limit. Stricter than dayPnl on purpose:
// deleting a loss does not remove it, and an older trade's profit gives no extra room.
export function limitLoss(trades, today, isReal) {
  let sum = 0;
  for (const t of trades) {
    if (t.isReal !== isReal || t.closedOn !== today) continue;
    const pnl = tradePnl(t);
    if (pnl < 0 || (t.openedOn === today && !t.deleted)) sum += pnl;
  }
  return Math.max(0, -sum);
}

// What open trades would lose if every stop-loss was hit.
export function openRisk(trades, isReal) {
  return trades
    .filter((t) => t.isReal === isReal && t.closedOn === null && !t.deleted)
    .reduce((sum, t) => sum + Math.abs(t.entryPaise - t.stopPaise) * t.qty, 0);
}

export function currentLimit(settings, today) {
  const increaseStarted = settings.nextLimitFrom !== null && settings.nextLimitFrom <= today;
  return increaseStarted ? settings.nextLimitPaise : settings.limitPaise;
}

// Lowering the limit works now. Raising it waits until tomorrow, so he can't raise it mid-loss.
export function changeLimit(settings, newLimit, today, tomorrow) {
  const now = currentLimit(settings, today);
  if (now === null || newLimit <= now) {
    return { ...settings, limitPaise: newLimit, nextLimitPaise: null, nextLimitFrom: null };
  }
  return { ...settings, limitPaise: now, nextLimitPaise: newLimit, nextLimitFrom: tomorrow };
}

export function remainingLimit(state, today) {
  const limit = currentLimit(state.settings, today) ?? 0;
  const left = (isReal) =>
    limit - limitLoss(state.trades, today, isReal) - openRisk(state.trades, isReal);
  return Math.max(0, Math.min(left(false), left(true)));
}

// Practice or real: either one reaching the limit stops the day. This never clears a stop.
export function applyStop(state, today) {
  const limit = currentLimit(state.settings, today);
  if (limit === null) return state;
  const reached = [false, true].some((isReal) => limitLoss(state.trades, today, isReal) >= limit);
  return reached ? { ...state, stoppedOn: today } : state;
}

export function isStopped(state, today) {
  return state.stoppedOn === today;
}

// ---------- Calculators (input mistakes return { error }) ----------

export function fibLevels(high, low, trend) {
  if (!isPositiveInt(high) || !isPositiveInt(low)) return { error: "Enter both prices, with at most 2 decimals." };
  if (high <= low) return { error: "Swing high must be above swing low." };
  const range = high - low;
  const up = trend === "up";
  const levels = (percents, start, direction) =>
    percents
      .map((percent) => ({
        percent,
        paise: start + direction * Math.round((range * percent) / 100),
      }))
      .filter((level) => level.paise > 0);
  return {
    // A retracement moves back against the trend; an extension continues with it.
    retracements: levels([23.6, 38.2, 50, 61.8, 78.6], up ? high : low, up ? -1 : 1),
    extensions: levels([127.2, 161.8], up ? low : high, up ? 1 : -1),
  };
}

// prices = [start, end of wave 1, ... end of wave 5]
export function checkElliott(prices) {
  if (prices.length !== 6 || !prices.every(isPositiveInt)) return { error: "Enter all 6 prices, with at most 2 decimals." };
  // Flip a falling pattern upside down, so the same three rules work for both directions.
  const flip = prices[1] < prices[0] ? -1 : 1;
  const p = prices.map((price) => price * flip);
  for (let wave = 1; wave <= 5; wave++) {
    const shouldRise = wave % 2 === 1;
    const alternates = shouldRise ? p[wave] > p[wave - 1] : p[wave] < p[wave - 1];
    if (!alternates) {
      if (wave === 1) return { error: "Wave 1 must end at a different price from the start." };
      return { error: `Wave ${wave} must move the opposite way to the wave before it.` };
    }
  }
  const wave1 = p[1] - p[0];
  const wave3 = p[3] - p[2];
  const wave5 = p[5] - p[4];
  return {
    rules: [
      { text: "Wave 2 does not go back past the start of wave 1", broken: p[2] < p[0] },
      { text: "Wave 3 is not the shortest of waves 1, 3 and 5", broken: wave3 < wave1 && wave3 < wave5 },
      { text: "Wave 4 does not enter wave 1's price area", broken: p[4] <= p[1] },
    ],
  };
}

export function positionSize(capital, riskPct, entry, stop, remaining) {
  if (![capital, entry, stop].every(isPositiveInt)) {
    return { error: "Enter capital, entry and stop-loss, with at most 2 decimals." };
  }
  if (!(riskPct > 0 && riskPct <= 2)) return { error: "Risk must be above 0% and at most 2%." };
  if (entry === stop) return { error: "Stop-loss cannot be the same as entry." };
  const riskBudget = Math.floor((capital * riskPct) / 100);
  const byRisk = Math.floor(Math.min(riskBudget, remaining) / Math.abs(entry - stop));
  const byCapital = Math.floor(capital / entry); // no borrowed money
  let cappedBy = remaining < riskBudget ? "limit" : "risk";
  if (byCapital < byRisk) cappedBy = "capital";
  return { qty: Math.min(byRisk, byCapital), cappedBy };
}

// ---------- Checking data (returns an error message, or null when fine) ----------

function isPositiveInt(n) {
  return Number.isSafeInteger(n) && n > 0;
}

function isDate(text) {
  if (typeof text !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !isNaN(date) && date.toISOString().startsWith(text); // rejects 2026-02-30
}

const isDateOrNull = (value) => value === null || isDate(value);
const isText = (value) => typeof value === "string" && value.trim() !== "";

export function validateTrade(t) {
  if (t === null || typeof t !== "object") return "Trade is not readable.";
  if (!isText(t.id)) return "Trade has no ID.";
  if (!isText(t.stock)) return "Enter the stock name.";
  if (t.side !== "long" && t.side !== "short") return "Choose long or short.";
  if (!isPositiveInt(t.entryPaise)) return "Enter an entry price above 0, with at most 2 decimals.";
  if (!isPositiveInt(t.stopPaise)) return "Enter a stop-loss above 0, with at most 2 decimals.";
  if (!isPositiveInt(t.qty)) return "Quantity must be a whole number, 1 or more.";
  if (t.side === "long" && t.stopPaise >= t.entryPaise) return "For long, stop-loss must be below entry.";
  if (t.side === "short" && t.stopPaise <= t.entryPaise) return "For short, stop-loss must be above entry.";
  if (!isText(t.reason)) return "Write your reason for this trade.";
  if (!["calm", "greedy", "fearful"].includes(t.feeling)) return "Choose how you feel.";
  if (typeof t.isReal !== "boolean" || typeof t.deleted !== "boolean") return "Trade is not readable.";
  if (!isDate(t.openedOn)) return "Opening date is wrong.";

  const isOpen = t.exitPaise === null && t.chargesPaise === null && t.closedOn === null;
  if (!isOpen) {
    if (!isPositiveInt(t.exitPaise)) return "Enter an exit price above 0, with at most 2 decimals.";
    if (!Number.isSafeInteger(t.chargesPaise) || t.chargesPaise < 0) return "Enter charges, 0 or more, with at most 2 decimals.";
    if (!isDate(t.closedOn) || t.closedOn < t.openedOn) return "Closing date is wrong.";
  }
  const highest = Math.max(t.entryPaise, t.stopPaise, t.exitPaise ?? 0);
  if (!Number.isSafeInteger(highest * t.qty)) return "Price or quantity is too large.";
  return null;
}

function validateSettings(s) {
  if (s === null || typeof s !== "object") return "Settings are not readable.";
  const notSetUp = [s.capitalPaise, s.limitPaise, s.nextLimitPaise, s.nextLimitFrom].every((v) => v === null);
  if (notSetUp) return null;
  if (!isPositiveInt(s.capitalPaise)) return "Enter your capital.";
  if (!isPositiveInt(s.limitPaise)) return "Enter your daily loss limit.";
  const noIncrease = s.nextLimitPaise === null && s.nextLimitFrom === null;
  if (!noIncrease && !(isPositiveInt(s.nextLimitPaise) && isDate(s.nextLimitFrom))) {
    return "Tomorrow's loss limit is wrong.";
  }
  if (Math.max(s.limitPaise, s.nextLimitPaise ?? 0) > s.capitalPaise) {
    return "Daily loss limit cannot be more than your capital.";
  }
  return null;
}

export function validateState(state) {
  if (state === null || typeof state !== "object") return "This is not a Trade Safety Coach backup.";
  if (state.version !== 1) return "This backup is from a different version of the app.";
  const settingsError = validateSettings(state.settings ?? null);
  if (settingsError) return settingsError;
  if (!isDateOrNull(state.stoppedOn) || !isDateOrNull(state.lastBackupOn)) return "A saved date is wrong.";
  if (!Array.isArray(state.trades)) return "The trade list is missing.";
  const ids = new Set();
  for (const [index, trade] of state.trades.entries()) {
    const error = validateTrade(trade);
    if (error) return `Trade ${index + 1}: ${error}`;
    if (ids.has(trade.id)) return `Trade ${index + 1}: same ID as another trade.`;
    ids.add(trade.id);
  }
  return null;
}

// ---------- Restore ----------

const laterDate = (a, b) => ((a ?? "") > (b ?? "") ? a : b);

// Joins the backup into the phone's data. Run validateState(backup) first.
export function mergeBackup(phone, backup, today) {
  const byId = new Map(phone.trades.map((t) => [t.id, t]));
  for (const theirs of backup.trades) {
    const mine = byId.get(theirs.id);
    if (!mine) {
      byId.set(theirs.id, theirs);
      continue;
    }
    // Keep the closed copy and any deletion, so a recorded loss never disappears.
    const base = mine.closedOn === null && theirs.closedOn !== null ? theirs : mine;
    byId.set(mine.id, { ...base, deleted: mine.deleted || theirs.deleted });
  }
  const merged = {
    version: 1,
    settings: phone.settings.limitPaise === null ? backup.settings : phone.settings,
    stoppedOn: laterDate(phone.stoppedOn, backup.stoppedOn),
    lastBackupOn: laterDate(phone.lastBackupOn, backup.lastBackupOn),
    trades: [...byId.values()],
  };
  return applyStop(merged, today);
}
