# Trade Safety Coach

A phone app for practising intraday trading safely. It keeps a trade journal, does the arithmetic from Elliott Wave and Fibonacci books, and tells you to stop when you reach your daily loss limit.

It never says what to trade or where a price will go.

**Try it:** https://madhubalan10.github.io/trade-safety-coach/

> For learning and practice only. Not financial advice.

| Limit left today | Stopped for the day | Position size | Elliott rule checker |
|---|---|---|---|
| ![Home screen showing ₹860 left of a ₹2,000 daily loss limit](screenshots/home.png) | ![Red banner saying stop trading for today](screenshots/stopped.png) | ![Position size result: at most 172 shares](screenshots/position-size.png) | ![Elliott check with one rule broken](screenshots/elliott.png) |

## Why I built it

A family member wanted to start intraday trading after reading a book about it. A SEBI study found that [71% of individual intraday traders lost money in 2022-23](https://taxguru.in/sebi/sebi-study-finds-7-10-individual-intraday-traders-equity-cash-segment-losses.html). I wanted them to practise first, and to stop in time.

## What it does

- **Daily loss limit.** When today's loss reaches it, a red banner appears and new practice trades are blocked until tomorrow. Deleting a closed loss, raising the limit or restoring a backup does not clear it.
- **Trade journal.** You write the entry, stop-loss and reason first, and add the result later, so you can't log only the trades that worked.
- **Calculators.** Fibonacci levels, an Elliott Wave rule checker, and position size.
- **Private.** No login, no server, no tracking. Data stays on the phone.
- **Works offline**, with backup and restore.
- **Easy to read.** Text is 18px or larger, buttons are 48px or taller, and it still works at double-size text.

## Run it on a computer

You need Python for the small web server, and Node.js for the tests. There is nothing to install.

```
python -m http.server 8123
npm test
```

Then open http://localhost:8123.

## Install it on an Android phone

1. Open https://madhubalan10.github.io/trade-safety-coach/ in Chrome.
2. Tap the ⋮ menu, then **Add to Home screen**, then **Install**.
3. Open it once while online. After that it works offline.

**Releasing a new version:** raise the number in `service-worker.js` (`tsc-v3` to `tsc-v4`), or phones keep the old one. The new version appears after the app is fully closed and reopened.

## How the code is organised

```
index.html  →  app.js  →  logic.js  ←  logic.test.js
(screens)      (glue)     (rules)      (tests)
```

| File | Job |
|---|---|
| `logic.js` | All maths and safety rules, as pure functions |
| `app.js` | Connects the screens, the rules and the phone's storage |
| `index.html`, `style.css` | The screens and how they look |
| `service-worker.js`, `manifest.json` | Offline use and installing |
| `logic.test.js`, `pwa.test.js` | Tests |
| `SPEC.md` | Every rule, and why each decision was made |

It uses plain HTML, CSS and JavaScript with no libraries.

## What I learned

- **Store money as whole paise.** Ten losses of ₹0.10 add up to 0.9999999999999999 in JavaScript, so a ₹1 limit would never trigger.
- **Never overwrite data you can't read.** If saved data is damaged, the app shows it and lets you copy it. It doesn't start empty and save over it.
- **Use local dates, not UTC.** In India, UTC is still on yesterday's date until 5:30 am.
- **Passing tests are not enough.** All tests passed while "Real money" was silently changing to "Practice" after visiting another screen. Using the app found it.
- **A fix can cause a new bug.** Unpinning the stop banner fixed large text, but then the browser scrolled past the banner when the app opened. A screenshot for this README showed it.

## Known limits

- Changing the phone's clock can get past the daily stop.
- Clearing the browser's data erases everything that isn't backed up.
- Not yet tested on a real Android phone or with a screen reader.
