// Connects the screens (index.html) to the rules (logic.js). No maths rules live here.
// User text always goes in with textContent, never innerHTML, so typed text can't run as code.
import {
  parseRupees, formatRupees, localDate, daysBetween, emptyState, tradePnl, dayPnl, stats,
  limitLoss, openRisk, currentLimit, changeLimit, remainingLimit, applyStop, isStopped,
  fibLevels, checkElliott, positionSize, validateTrade, validateState, mergeBackup,
} from "./logic.js";

const STORAGE_KEY = "tsc";
let state = emptyState();
let damagedText = null; // saved data we could not read, kept so it is never lost
let closingId = null; // the trade the "Close trade" screen is about

// ---------- Small helpers ----------

const $ = (selector) => document.querySelector(selector);
const isFirstRun = () => state.settings.limitPaise === null;
const today = () => localDate(new Date());

function tomorrow() {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  return localDate(date);
}

function niceDate(text) {
  return new Date(`${text}T00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
}

// Profit and loss are said in words, so the meaning never depends on colour or a small minus sign.
function resultText(paise) {
  if (paise === 0) return formatRupees(0);
  return `${formatRupees(Math.abs(paise))} ${paise > 0 ? "profit" : "loss"}`;
}

function make(tag, text = "", className = "") {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = className;
  return element;
}

// Fills a <dl> with rows of [label, value].
function fillRows(selector, rows) {
  $(selector).replaceChildren(...rows.map(([label, value]) => {
    const row = make("div");
    row.append(make("dt", label), make("dd", value));
    return row;
  }));
}

let statusTimer;
function say(message) {
  $("#status").textContent = message;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => ($("#status").textContent = ""), 6000);
}

// Our own yes/no box: bigger text and clearer buttons than the browser's confirm().
function ask(title, text, yesLabel) {
  const box = $("#ask");
  $("#ask-title").textContent = title;
  $("#ask-text").textContent = text;
  $("#ask-yes").textContent = yesLabel;
  box.returnValue = ""; // closing with the Back key must not repeat the last answer
  box.showModal();
  return new Promise((resolve) => {
    box.addEventListener("close", () => resolve(box.returnValue === "yes"), { once: true });
  });
}

// ---------- Loading and changing data ----------

function load() {
  damagedText = null;
  let text;
  try {
    text = localStorage.getItem(STORAGE_KEY);
  } catch {
    return; // storage is blocked; update() will tell him when he tries to save
  }
  if (text === null) return;
  try {
    const saved = JSON.parse(text); // throws if the text is damaged
    if (validateState(saved) === null) {
      state = saved;
      return;
    }
  } catch {
    // fall through: damaged text is handled the same way as wrong data
  }
  damagedText = text;
}

// The only place that changes the data. Returns an error message, or null if it was saved.
function update(change) {
  load(); // the app may also be open in another tab that saved something newer
  if (damagedText !== null) {
    showScreen();
    return "Your saved data could not be read. Nothing was changed.";
  }
  const next = applyStop(change(state), today());
  const error = validateState(next);
  if (error) return error;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    return "Could not save: the phone's storage is full or blocked. Nothing was changed.";
  }
  const justStopped = isStopped(next, today()) && !isStopped(state, today());
  state = next;
  render();
  if (justStopped) scrollTo(0, 0); // the banner is at the top, so make sure he sees it
  return null;
}

const changeTrade = (id, changes) => (s) => ({
  ...s,
  trades: s.trades.map((t) => (t.id === id ? { ...t, ...changes } : t)),
});

// ---------- Moving between screens ----------

// Screens follow the address (#home, #journal ...), so the phone's Back button just works.
function showScreen() {
  const wanted = location.hash.slice(1);
  const known = [...document.querySelectorAll("main > section")].some((s) => s.id === wanted);
  let name = known ? wanted : "home";
  // Only an open trade can be closed. Without this, Back would let him rewrite a saved result.
  const canClose = state.trades.some((t) => t.id === closingId && t.closedOn === null && !t.deleted);
  if (name === "close" && !canClose) name = "journal";
  if (name === "damaged") name = "home"; // only for data that really is damaged (two lines down)
  if (isFirstRun() && name !== "backup") name = "settings"; // nothing works until a limit is set
  if (damagedText !== null) name = "damaged";

  for (const section of document.querySelectorAll("main > section")) section.hidden = section.id !== name;
  const screen = document.getElementById(name);
  for (const tab of document.querySelectorAll("nav a")) {
    if (tab.dataset.tab === screen.dataset.tab) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  }
  if (name === "settings") fillSettingsForm();
  if (name === "size") {
    $("#size-form").capital.value ||= state.settings.capitalPaise / 100;
    $("#size-result").hidden = true; // an old quantity may no longer fit today's limit
  }
  render();
  scrollTo(0, 0);
  screen.querySelector("h1").focus({ preventScroll: true });
}

// ---------- Drawing ----------

function render() {
  const stopped = isStopped(state, today());
  $("#stop-banner").hidden = !stopped;
  $("nav").hidden = isFirstRun() || damagedText !== null;
  renderBackup();
  renderHome(stopped);
  renderJournal();

  // While stopped, only a real trade already made can be logged. A new day starts with a blank form.
  // At any other time his own choice is left alone, so "real" can't quietly turn into "practice".
  const practice = $("#log-form [value=practice]");
  if (stopped) $("#log-form [value=real]").checked = true;
  else if (practice.disabled) $("#log-form").reset();
  practice.disabled = stopped;

  $("#size-stopped").hidden = !stopped;
  $("#size-form").hidden = stopped;
  if (stopped) $("#size-result").hidden = true;

  const closing = state.trades.find((t) => t.id === closingId);
  $("#close-summary").textContent = closing ? `${closing.stock}. ${describe(closing)}` : "";
}

function renderHome(stopped) {
  const { trades, settings } = state;
  const limit = currentLimit(settings, today()) ?? 0;
  const left = stopped ? 0 : remainingLimit(state, today());

  // Practice and real are counted separately. The bar shows whichever has less room left.
  const used = (isReal) => limitLoss(trades, today(), isReal) + openRisk(trades, isReal);
  const isReal = used(true) > used(false);
  const lost = limitLoss(trades, today(), isReal);
  const held = openRisk(trades, isReal);

  $("#home-date").textContent = new Date().toLocaleDateString("en-IN", { day: "numeric", month: "long" });
  $("#room-label").textContent = stopped ? "Limit reached" : "Left before you must stop";
  $("#room-amount").textContent = formatRupees(left);
  $("#limit-book").textContent = `These amounts are for your ${isReal ? "real" : "practice"} trades.`;
  $("#limit-lost").textContent = formatRupees(lost);
  $("#limit-held").textContent = formatRupees(held);
  $("#limit-total").textContent = formatRupees(limit);
  $("#limit-note").hidden = lost === Math.max(0, -dayPnl(trades, today(), isReal));

  $("#limit-bar .lost").style.flexGrow = stopped ? 1 : lost;
  $("#limit-bar .held").style.flexGrow = stopped ? 0 : Math.min(held, limit - lost);
  $("#limit-bar .left").style.flexGrow = left;
  $("#limit-bar").setAttribute("aria-label", `${formatRupees(left)} left of ${formatRupees(limit)}`);

  $("#log-practice").hidden = stopped;
  $("#log-real").hidden = !stopped;
  $("#pnl-practice").textContent = resultText(dayPnl(trades, today(), false));
  $("#pnl-real").textContent = resultText(dayPnl(trades, today(), true));

  const open = trades.filter((t) => t.closedOn === null && !t.deleted).length;
  $("#open-note").hidden = open === 0;
  $("#open-note").textContent = `${open} open ${open === 1 ? "trade" : "trades"}, result not counted yet.`;
}

function renderBackup() {
  const { lastBackupOn } = state;
  const days = lastBackupOn && daysBetween(lastBackupOn, today());
  const age = days < 1 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
  $("#backup-age").textContent = lastBackupOn
    ? `Last backup: ${age}. Trades added later are not in it.`
    : "No backup yet. If this phone is lost or its browser data is cleared, your trades are gone.";
  $("#make-backup").hidden = isFirstRun();
  $("#skip-restore").hidden = !isFirstRun();
  $("#have-backup").hidden = !isFirstRun();
  $("#damaged-text").value = damagedText ?? "";
}

function renderJournal() {
  const newestFirst = state.trades.toReversed();
  const fillList = (selector, trades, emptyText) => {
    $(selector).replaceChildren(...(trades.length ? trades.map(tradeItem) : [make("li", emptyText)]));
  };
  fillList("#open-trades", newestFirst.filter((t) => !t.deleted && t.closedOn === null), "No open trades.");
  fillList("#closed-trades", newestFirst.filter((t) => !t.deleted && t.closedOn !== null),
    "No closed trades yet. Log a practice trade, then close it here.");
  const deleted = newestFirst.filter((t) => t.deleted);
  fillList("#deleted-trades", deleted, "");
  $("#deleted").hidden = deleted.length === 0;

  fillStats("#stats-practice", false);
  fillStats("#stats-real", true);
  $("#real-stats").hidden = !state.trades.some((t) => t.isReal);
}

function fillStats(selector, isReal) {
  const s = stats(state.trades, isReal);
  const orNone = (paise) => (paise === null ? "None yet" : formatRupees(Math.abs(paise)));
  fillRows(selector, [
    ["Closed trades", s.count],
    ["Win rate", s.winRatePct === null ? "Too few trades to mean anything" : `${s.winRatePct}%`],
    ["Average win", orNone(s.averageWin)],
    ["Average loss", orNone(s.averageLoss)],
    ["Total after charges", resultText(s.total)],
    ["Deleted trades, not included", state.trades.filter((t) => t.isReal === isReal && t.deleted).length],
  ]);
}

function describe(t) {
  return `${t.side === "long" ? "Long" : "Short"}, quantity ${t.qty.toLocaleString("en-IN")}, ` +
    `entry ${formatRupees(t.entryPaise)}, stop-loss ${formatRupees(t.stopPaise)}`;
}

function tradeItem(t) {
  const item = make("li");
  item.append(make("h3", `${t.stock} (${t.isReal ? "real money" : "practice"})`), make("p", describe(t)));
  if (t.closedOn !== null) {
    item.append(
      make("p", `Exit ${formatRupees(t.exitPaise)}, charges ${formatRupees(t.chargesPaise)}`),
      make("p", resultText(tradePnl(t)), "result"),
    );
  }
  item.append(
    make("p", `Why: ${t.reason}`),
    make("p", `Felt ${t.feeling}`),
    make("p", `Opened ${niceDate(t.openedOn)}${t.closedOn ? `, closed ${niceDate(t.closedOn)}` : ""}`),
  );
  if (t.deleted) return item;

  const actions = make("div", "", "actions");
  if (t.closedOn === null) {
    const closeButton = make("button", "Close trade", "primary");
    closeButton.addEventListener("click", () => {
      closingId = t.id;
      $("#close-form").reset();
      location.hash = "close";
    });
    actions.append(closeButton);
  }
  const deleteButton = make("button", "Delete");
  deleteButton.addEventListener("click", () => deleteTrade(t));
  actions.append(deleteButton);
  item.append(actions);
  return item;
}

async function deleteTrade(t) {
  const text = t.closedOn === null
    ? "Delete it only if you typed it wrong. If you took this trade, go back and tap Close trade, even at a loss."
    : "It leaves your results but stays in the deleted list. A loss closed today still counts toward your daily limit.";
  const yes = await ask(`Delete ${t.stock}?`, text, "Delete trade");
  if (yes) say(update(changeTrade(t.id, { deleted: true })) ?? "Trade deleted");
}

// ---------- Forms ----------

// Each handler gets the typed values. It returns an error message to show, or nothing when fine.
function onSubmit(selector, handler) {
  const form = $(selector);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    form.querySelector(".error").textContent = "";
    const error = await handler(Object.fromEntries(new FormData(form)), form);
    form.querySelector(".error").textContent = error ?? "";
  });
}

// Shows a calculator's answer and scrolls to it, or hides an old answer if there is an error.
function showResult(selector, error) {
  $(selector).hidden = Boolean(error);
  if (!error) $(selector).scrollIntoView();
  return error;
}

function fillSettingsForm() {
  const { capitalPaise, nextLimitPaise } = state.settings;
  const limit = currentLimit(state.settings, today());
  const waiting = nextLimitPaise !== null && nextLimitPaise !== limit;
  const form = $("#settings-form");
  if (limit === null) {
    $("#settings-title").textContent = "Set your safety limit first";
    $("#settings-intro").textContent =
      "Trade Safety Coach helps you practise trading and stop in time. For learning and practice only. Not financial advice.";
  } else {
    $("#settings-title").textContent = "Capital and loss limit";
    $("#settings-intro").textContent = "Lowering the limit works now. Raising it starts tomorrow.";
    form.capital.value = capitalPaise / 100;
    form.limit.value = (waiting ? nextLimitPaise : limit) / 100;
  }
  $("#pending-limit").hidden = !waiting;
  $("#pending-limit").textContent = `Today's limit is ${formatRupees(limit)}. The new limit starts tomorrow.`;
}

onSubmit("#settings-form", async (typed) => {
  const capitalPaise = parseRupees(typed.capital);
  const limit = parseRupees(typed.limit);
  if (!capitalPaise) return "Enter your capital, for example 1,00,000.";
  if (!limit) return "Enter the most you will lose in one day, for example 2,000.";
  if (limit > capitalPaise) return "Daily loss limit cannot be more than your capital.";
  if (limit > capitalPaise * 0.02) {
    const percent = Math.round((limit / capitalPaise) * 100);
    const yes = await ask("This is a high limit", `You could lose about ${percent}% of your capital in one day. 2% or less is safer.`, "Use this limit");
    if (!yes) return null;
  }
  const error = update((s) => ({
    ...s,
    settings: { ...changeLimit(s.settings, limit, today(), tomorrow()), capitalPaise },
  }));
  if (error) return error;
  say(state.settings.nextLimitFrom === tomorrow() ? "Saved. The new limit starts tomorrow." : "Limit saved");
  location.hash = "home";
  showScreen(); // needed when the address already says #home
});

// What to ask before saving a trade: [title, text, yes button], or null if nothing needs asking.
function logWarning(trade) {
  if (isStopped(state, today())) {
    return ["Did you already make this trade with real money?", "You have reached today's loss limit. Record only a trade you have already made. Do not open a new one.", "Yes, already made"];
  }
  const planned = openRisk([trade], trade.isReal);
  const left = remainingLimit(state, today());
  const tooMuch = planned > left
    ? `This trade could lose ${formatRupees(planned)}. You have ${formatRupees(left)} left today. `
    : "";
  if (trade.isReal) {
    return ["This is real money", `${tooMuch}Most individual intraday traders lose money. You can log this as practice and lose nothing.`, "Save as real money"];
  }
  return tooMuch ? ["This could go past your daily limit", tooMuch, "Save anyway"] : null;
}

onSubmit("#log-form", async (typed, form) => {
  const trade = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    openedOn: today(), closedOn: null,
    stock: typed.stock.trim().toUpperCase(), side: typed.side,
    entryPaise: parseRupees(typed.entry), stopPaise: parseRupees(typed.stop),
    qty: Number(typed.qty.replaceAll(",", "")),
    exitPaise: null, chargesPaise: null,
    reason: typed.reason.trim(), feeling: typed.feeling,
    isReal: typed.kind === "real", deleted: false,
  };
  if (isStopped(state, today()) && !trade.isReal) return "You have stopped for today. New practice trades open again tomorrow.";
  const invalid = validateTrade(trade);
  if (invalid) return invalid;

  const warning = logWarning(trade);
  if (warning && !(await ask(...warning))) return null;
  const error = update((s) => ({ ...s, trades: [...s.trades, trade] }));
  if (error) return error;
  form.reset();
  say(trade.isReal ? "Real trade saved" : "Practice trade saved");
  location.hash = "journal";
});

onSubmit("#close-form", (typed) => {
  const trade = state.trades.find((t) => t.id === closingId);
  const changes = {
    exitPaise: parseRupees(typed.exit), chargesPaise: parseRupees(typed.charges), closedOn: today(),
  };
  const closed = { ...trade, ...changes };
  const error = validateTrade(closed) ?? update(changeTrade(closingId, changes));
  if (error) return error;
  say(`Trade closed: ${resultText(tradePnl(closed))}`);
  location.hash = "journal";
});

onSubmit("#fib-form", (typed) => {
  const levels = fibLevels(parseRupees(typed.high), parseRupees(typed.low), typed.trend);
  if (levels.error) return showResult("#fib-result", levels.error);
  const rows = (list) => list.map((level) => [`${level.percent}%`, formatRupees(level.paise)]);
  fillRows("#fib-retracements", rows(levels.retracements));
  fillRows("#fib-extensions", levels.extensions.length ? rows(levels.extensions) : [["None above ₹0", ""]]);
  return showResult("#fib-result");
});

onSubmit("#elliott-form", (typed) => {
  const result = checkElliott(["p0", "p1", "p2", "p3", "p4", "p5"].map((name) => parseRupees(typed[name])));
  if (result.error) return showResult("#elliott-result", result.error);
  fillRows("#elliott-rules", result.rules.map((r) => [r.text, r.broken ? "Rule broken" : "Rule not broken"]));
  return showResult("#elliott-result");
});

onSubmit("#size-form", (typed) => {
  const result = positionSize(
    parseRupees(typed.capital), Number(typed.risk),
    parseRupees(typed.entry), parseRupees(typed.stop), remainingLimit(state, today()),
  );
  if (result.error) return showResult("#size-result", result.error);
  $("#size-qty").textContent = `At most ${result.qty.toLocaleString("en-IN")} shares`;
  $("#size-reason").textContent = {
    risk: "Set by the risk % you chose.",
    limit: "Set by what is left of today's loss limit.",
    capital: "Set by your capital, without borrowing.",
  }[result.cappedBy];
  return showResult("#size-result");
});

// ---------- Backup and restore ----------

// Returns true if the text reached the clipboard.
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

// Today's date goes inside the backup too, so restoring it gives back exactly the same data.
const backupText = () => JSON.stringify({ ...state, lastBackupOn: today() });
const backupFile = () =>
  new File([backupText()], `trade-safety-backup-${today()}.txt`, { type: "text/plain" });

// Sharing or copying does not prove the backup went anywhere, so ask before recording it.
async function confirmSent(text) {
  const sent = await ask("Have you sent the backup?", text, "Yes, I sent it");
  say(sent ? update((s) => ({ ...s, lastBackupOn: today() })) ?? "Backup recorded" : "Not recorded as a backup yet.");
}

$("#share-backup").hidden = !navigator.canShare?.({ files: [backupFile()] });
$("#share-backup").addEventListener("click", async () => {
  try {
    await navigator.share({ files: [backupFile()] });
  } catch {
    return say("Backup not shared.");
  }
  confirmSent("Check that the file appears in your message to yourself.");
});

$("#copy-backup").addEventListener("click", async () => {
  const text = backupText();
  if (!(await copyText(text))) return say("This browser could not copy the backup.");
  // One WhatsApp message holds about 65,000 characters. A cut-off backup cannot be restored.
  confirmSent(text.length > 60000
    ? "It is copied, but may be too long for one WhatsApp message. Paste it into an email to yourself and send it. Then come back here."
    : "It is copied. Paste it into a WhatsApp message to yourself and send it. Then come back here.");
});

function summary(s) {
  const dates = s.trades.flatMap((t) => [t.openedOn, t.closedOn]).filter(Boolean).sort();
  const count = `${s.trades.length} ${s.trades.length === 1 ? "trade" : "trades"}`;
  return dates.length ? `${count}, newest ${niceDate(dates.at(-1))}` : count;
}

onSubmit("#restore-form", async (typed, form) => {
  const text = typed.file.size > 0 ? await typed.file.text() : typed.text;
  if (text.trim() === "") return "Choose a backup file or paste the backup text.";
  let backup;
  try {
    backup = JSON.parse(text);
  } catch {
    return "This backup is incomplete. Copy all of it, from the first { to the last }. Nothing was changed.";
  }
  const invalid = validateState(backup);
  if (invalid) return `${invalid} Nothing was changed.`;

  const yes = await ask(
    "Restore this backup?",
    `On this phone: ${summary(state)}. In the backup: ${summary(backup)}. Missing trades are added. Nothing on this phone is removed.`,
    "Restore backup",
  );
  if (!yes) return null;
  const error = update((s) => mergeBackup(s, backup, today()));
  if (error) return error;
  form.reset();
  say(`Backup restored. You now have ${summary(state)}.`);
  location.hash = isFirstRun() ? "settings" : "home";
});

$("#copy-damaged").addEventListener("click", async () => {
  say((await copyText(damagedText)) ? "Copied. Keep it somewhere safe." : "This browser could not copy. Press and hold the text instead.");
});

$("#start-fresh").addEventListener("click", async () => {
  const yes = await ask("Start fresh?", "The app will be empty. The unreadable data is set aside on this phone, not deleted.", "Start fresh");
  if (!yes) return;
  try {
    localStorage.setItem(`${STORAGE_KEY}-corrupt-${Date.now()}`, damagedText); // set aside first
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    return say("Could not set the old data aside, so nothing was changed.");
  }
  state = emptyState();
  load();
  showScreen();
});

// ---------- Start ----------

history.scrollRestoration = "manual"; // after a refresh, start at the top where the stop banner is
addEventListener("hashchange", showScreen);
// If the app was left open overnight, redraw it for the new day.
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  load();
  render();
});
// Another tab saved something: show it here too.
addEventListener("storage", () => {
  load();
  showScreen();
});
navigator.storage?.persist?.(); // asks the browser not to clear our data when space runs low
navigator.serviceWorker?.register("service-worker.js"); // offline use; needs https or localhost
load();
showScreen();
