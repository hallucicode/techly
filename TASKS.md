# Techly tasks

38 tasks in five phases. This file is the record of progress.

**Status:** `[ ]` not started · `[~]` in progress · `[!]` blocked, with the reason on the line · `[x]` done
**Review:** `auto` merges once every check passes · `you` waits for the owner

| Phase | Tasks | Done |
|---|---|---|
| 0 · Checks first | T01–T08 | 2 of 8 |
| 1 · Your core brief | T09–T24 | 0 of 16 |
| 2 · Sharper judgment | T25–T31 | 0 of 7 |
| 3 · Fun and depth | T32–T34 | 0 of 3 |
| 4 · Your phone | T35–T38 | 0 of 4 |

## Rules for every task

1. One task, one branch, one pull request. The pull request title starts with the task number.
2. Start with a short spec in `specs/`, then a failing test, then the code.
3. A task is done when its "Done when" is proven by a named test and `pnpm verify` passes. The same pull request ticks the box and updates the count above.
4. Anything found along the way that isn't part of the task becomes a new line here, not extra work in the same change.
5. A script decides whether a change is `auto` or `you`, from the files touched and the measured scores. A task marked `auto` still waits for the owner if its change:
   - drops a quality score or changes a Claude model
   - touches the checks, pass marks, labels, automation or agent rules
   - raises spending: the cap, a new paid service, or daily cost up more than 10%
   - deletes or rewrites data, or sends it somewhere new
   - touches keys or sign-in, or opens the app beyond this laptop
   - is a major change: a different architecture, or a library the design or the task doesn't name
6. This repo is public. Recorded articles, labels, personal topics and keys never go in it. The leak check blocks what it can recognise; `SECURITY.md` lists the other threats and the task that covers each.
7. A task named in `SECURITY.md` isn't done until a test proves its protection works.

## Limits

- Runs on one Mac laptop. TypeScript only.
- Claude costs about $4–8 a month, with a hard cap of $10 that includes test runs.
- Not in the plan: audio, quiz, email digest.

## Phase 0 · Checks first

- [x] **T01 · Set up the laptop** · you
  Install Node 24, pnpm, Postgres 18 and pgvector with Homebrew.
  Done when: each reports its version, a test database can store and search a vector, and the database refuses connections from other devices and without a password.
- [x] **T02 · Repo skeleton** · you · after T01
  pnpm workspace, strict TypeScript, lint, unit tests, `CLAUDE.md`, spec template, on-edit hooks.
  Done when: `pnpm verify-fast` passes on a fresh clone and fails on a planted type error; the leak check runs in it; packages can't run install scripts unless listed.
- [ ] **T03 · Database schema** · auto · after T02
  Drizzle schema and migrations for all core tables, each personal table with a user id.
  Done when: migrations run on an empty database and again with no changes.
- [ ] **T04 · Claude gateway with a spending cap** · you · after T03
  The only code that calls Claude. Versioned prompts, checked answers, cost log, record and replay.
  Done when: tests replay offline; a call that would pass $10 is refused; at 80% only Haiku is used; the key is read from the macOS Keychain and never appears in a log or recording.
- [ ] **T05 · Record five news days** · you · after T04
  Quiet day, big launch, breaking world event, many duplicates, many paywalls. Kept in a separate private repo.
  Done when: each day replays offline twice with the same result, and no article text is in this repo.
- [ ] **T06 · Labelling page, and the labels** · you · after T05
  A small local page. The owner labels must-know stories, groups, verdicts, topic matches and followed-source posts (3–4 hours).
  Done when: labels are saved for all five days, two of them held back as hidden days.
- [ ] **T07 · `pnpm verify` and pass marks** · you · after T06
  Replays the recorded days, scores them against the labels and prints one short report.
  Done when: a planted bad summary, a wrong verdict and a wrong grouping each make it fail.
- [ ] **T08 · What merges by itself** · you · after T07
  GitHub checks, the risk script, a fresh-eyes review step, approval for risky changes. Claude can't finish a task while `verify-fast` fails.
  Done when: a safe test change merges alone, one that edits a pass mark or the leak check waits for approval, and a pull request from anyone else never merges by itself.

## Phase 1 · Your core brief

- [ ] **T09 · Job runner and records** · auto · after T08
  pg-boss jobs that are safe to run twice. Every run logs start, end, items, cost and error. Problems have named codes.
  Done when: a job stopped halfway finishes correctly on retry, and one ID shows a brief's whole history.
- [ ] **T10 · Watchdog and `pnpm doctor`** · auto · after T09
  Separate program started by macOS every 10 minutes. Restarts a stopped part once, then sends a Mac notification. `docs/runbook.md` explains each problem code.
  Done when: tests stop the worker, web app and database in turn, and the right message appears each time.
- [ ] **T11 · Collect sources** · auto · after T09
  About 60 RSS feeds, Hacker News, arXiv, every 20 minutes. Catches up after sleep. Notices a dead or unusually quiet feed.
  Done when: recorded feeds load with no duplicates, an 8-hour gap is filled from what the sources still offer, and addresses on this laptop or the home network are refused, including after a redirect.
- [ ] **T12 · Full text and duplicates** · auto · after T11
  Extract article text, detect paywalls, remove near-copies.
  Done when: extraction and duplicate pass marks hold on the recorded days.
- [ ] **T13 · Group articles into stories** · auto · after T12
  Free open embedding model on the laptop, 48-hour window.
  Done when: grouping score is at least 0.85.
- [ ] **T14 · Topics, free text and blogs** · auto · after T13
  Subscribe, unsubscribe, mute. Paste a URL to add a blog. Levels: Everything, Highlights, Breaking.
  Done when: free-text matches are at least 90% right and find at least 80%.
- [ ] **T15 · Labels and importance** · auto · after T14
  Free sorting picks about 400 articles a day; Haiku labels them; code scores importance.
  Done when: at least 90% of must-know stories reach the top 10.
- [ ] **T16 · Summaries with checked sources** · auto · after T15
  Haiku reads about 40 stories in full. Every bullet carries the exact source sentence.
  Done when: no unsupported numbers or names, at least 99% of sentences are supported, and articles that contain instructions for Claude don't change the result.
- [ ] **T17 · Verdicts judged on content** · auto · after T16
  Scores what's new, depth, evidence, original thinking and fit with your topics. Length counts for at most 5 of 100. Sonnet re-reads about 5 a day.
  Done when: at least 80% match the labels; padding an article with filler doesn't flip its verdict; every "Read in full" quotes what you'd miss.
- [ ] **T18 · Ranking and time fit** · auto · after T17
  Plain functions in `packages/core`.
  Done when: every brief fits 5, 15 and 30 minutes, with must-know stories first.
- [ ] **T19 · Brief screen** · auto · after T18
  Laptop layout, time dial, verdict cards, story view, Done card, link to every original.
  Done when: end-to-end tests pass by mouse and by keyboard, every card's link works, code inside a feed is shown as plain text, and requests from other sites or devices are refused.
- [ ] **T20 · Feedback** · auto · after T19
  Like, Enough, Save, Less like this with a reason, "Why this?".
  Done when: each action changes the next ranking as described, and can be undone.
- [ ] **T21 · Settings and schedule** · auto · after T19
  Brief time (10:00 by default), days, time budget, alerts, spending cap. One notification when it's ready.
  Done when: changing the time moves the build, and a laptop that wakes late builds the brief straight away.
- [ ] **T22 · Health page and banner** · auto · after T10, T19
  What broke, since when, what was tried, what to do. "Copy details for Claude", with no keys and no article text.
  Done when: every problem code has a plain explanation, copied details pass the leak check, and an incomplete brief always says so.
- [ ] **T23 · Daily summary and weekly digest** · auto · after T16, T19
  Three takeaways a day, "why it matters to you", and a plain weekly digest. In the app only.
  Done when: every sentence passes the same source checks as summaries.
- [ ] **T24 · Self-update, backups, and one week of real use** · you · after T09–T23
  Updates itself after a merge and goes back if unhealthy. Daily backup, kept 14 days.
  Done when: a bad update is undone in a test, a backup is restored in a test, and the owner has used the brief for five weekdays and written down what's wrong.

## Phase 2 · Sharper judgment

- [ ] **T25 · Outside reaction** · auto · after T24
  Bluesky and GDELT signals, and what's normal for each source.
  Done when: at least 80% of followed-source posts go to brief, tray or alert as labelled.
- [ ] **T26 · Since you last looked** · auto · after T24
  Shows only what changed in a story you've already seen.
  Done when: a repeated story shows new facts only, or doesn't appear.
- [ ] **T27 · Plain-word rules** · auto · after T24
  "Less funding news unless it's over $1B" becomes a rule you can see and undo.
  Done when: a set of 30 example sentences turns into the right rules.
- [ ] **T28 · Verdicts tuned to you** · auto · after T24
  "Needed more", "Not worth it" and "I missed this" adjust the cut-offs and become test cases.
  Done when: a week of recorded feedback moves verdicts closer to the owner's own.
- [ ] **T29 · At most two alerts a day** · auto · after T25
  Done when: replaying the recorded days alerts on the breaking event and stays silent on the quiet day.
- [ ] **T30 · Side-by-side runs** · auto · after T24
  Runs a changed prompt or model on the last 7 days and shows old and new together.
  Done when: a report shows score, cost and verdict differences.
- [ ] **T31 · Try a free local model** · you · after T30
  Test an open model on this laptop against Haiku.
  Done when: a report compares quality, speed and battery use. It replaces Haiku only if every pass mark holds.

## Phase 3 · Fun and depth

- [ ] **T32 · Streak and voice** · auto · after T24
  Weekday streak with a free pass each week, and a witty Done card.
  Done when: a missed day uses the pass, and weekends never break the streak.
- [ ] **T33 · Sunday Rewind** · auto · after T26
  The five developments that mattered, as a 3-minute read.
  Done when: it passes the source checks and matches the owner's top five on a recorded week at least 4 times out of 5.
- [ ] **T34 · Ask this story, Go deeper, source scout** · you · after T24
  Agents that run only on request, each with its own cost limit.
  Done when: answers pass the source checks, and a run stops at its limit.

## Phase 4 · Your phone (only if Techly proves useful)

- [ ] **T35 · Choose how the phone connects** · you · after T24
  A private link to the laptop (free, works while it's awake) or a small server (about $5 a month, always on).
  Done when: the owner has chosen.
- [ ] **T36 · Sign-in and secure access** · you · after T35
  Done when: a device that isn't signed in sees nothing, and a security review finds no serious problem.
- [ ] **T37 · Phone layout and install** · auto · after T36
  Home Screen install, swipes, notifications.
  Done when: end-to-end tests pass at phone size, and a test notification arrives on the owner's phone.
- [ ] **T38 · Outside monitoring** · you · after T36
  Only with a server: an outside service watches it, and backups leave the machine.
  Done when: switching the server off sends an alert to the phone.
