# Dashboard

Noah's personal dashboard, live at https://nbroers05.github.io/Dashboard/ (repo `nbroers05/Dashboard`, capital D).
Static site: vanilla HTML/CSS/JS, no build step, no server. Runs all day on a portrait monitor and also works on a phone.

History (everything before 1.0.0, the long per-file notes, test logs, old decisions): `docs/archive/CLAUDE-pre-1.0.md`, in Dutch. Read it only when you need background on a specific file or decision; it is not kept up to date.

## Working with Noah (preferences, reviewed 13-11-2026)

**Language**
- Everything is in English: replies, the dashboard's screen text, code, comments, internal names, docs and commit messages. Noah may write Dutch; answer in English anyway unless he says otherwise.
- When giving click-by-click steps, assume his devices, browsers and apps are set to English.
- Noah is not a programmer: short, direct, concrete step-by-step explanations.
- Dutch proper names stay (Sinterklaas, Koningsdag, Albert Heijn, place names). The Japanese words of the Huisstijl stay.

**How to work**
- Do the whole request in one go; don't stop between phases for approval. Commit and push each step, then end with one report: what was done, what works, what doesn't, what Noah must do or test.
- If Noah says "run without stops", same thing; use placeholders in config.js for anything missing.
- Design changes: show one version first and wait for feedback.
- Commit and push to `main` yourself. Always `git pull --rebase` first (the data Action also commits). Always `git add <file>` by name, never `git add -A`, so nothing from `helper/` (tokens, logs) or the private archive goes in.
- Update the phase pane (`update_phase`) when a piece of work starts and when it's ready for Noah to test.
- Claude never types or pastes passwords, API keys or tokens into websites for Noah; he creates accounts and tokens himself. Scripts that pass values on safely (like `dashboard-data/scripts/setup/set_secrets.py`) are fine.
- The dashboard reloads itself within ~15 minutes of a new version. Don't tell Noah to press Ctrl+F5.

**Versions**: `1.MINOR.PATCH`. Big request = MINOR (PATCH back to 0), small fix = PATCH. Bump on every change: the number is in `index.html` as `?v=` after style.css, config, dash and topbar (dash.js passes it to every other script) and at the bottom as "Dashboard version …". Every version gets a row in `CHANGELOG.md` (newest first, one table per day). Current: see `DASH.VERSION` in dash.js.

**Testing**: only the portrait screen, **1350 × 2348** CSS px (Firefox at 80% zoom on the 1080 × 1920 monitor, measured 30-11-2026 from Noah's screenshot; was written as 2294), in Painted, demo mode (`?demo`), with the script that looks for elements sticking out of their tile. Other sizes (landscape 2400 × 1149, phone 408 × 770, desktop-site 980 × 1912), the old looks and themes only when Noah reports a problem there.

**Privacy**
- Nothing personal in this public repo: no wage, age, address, IBAN or employee number.
- Data from the private archive (`dashboard-data`) never goes into this public repo, not even as a test file.
- The check-in tile only shows how many check-ins were done today, never the values. Noah only looks at check-in data after the hypotheses are written and there are 120 check-ins (`dashboard-data/HYPOTHESES.md`).
- Maps data in the archive only as time per day and ~250 m blocks, never routes. Bank data only date, amount, description and type (no account numbers).

**Look and behaviour**
- Albert Heijn always uses the bright AH blue `#00ADE6` (CSS `--ah-c` in Huisstijl), in every style, wherever AH appears.
- Painted is the standard style since 1.28.0 (Noah's yes, 16-12-2026). Digital Future and Title card (together Huisstijl) and Legacy stay as options in Settings › Theme. The phone has its own Painted app (`dashboard-app/android`).
- Only the portrait screen ("tall") really counts. It shows everything without a click and keeps itself running: a "Refresh" button, a login screen or "helper not reachable" is a bug; after sleep or lost internet it recovers by itself. Nothing needed at night (PC and screen are off).
- Player and lyrics stay. The weather/F1/AH row stays as it is. One website since 1.11.0: the same tabs on every screen (Today, Planner, Data, Settings; Shop since 1.17.0 on PC screens). Feeds and Games (with the daily puzzles) were removed in 1.29.0 because Noah didn't use them; don't bring them back unasked. The More bar is gone on the portrait screen (the dock replaces it) but back on desk/laptop since 1.13.0 (Mail, To-do, Steps, Spotify month). Focus is a button in the top bar. The version text lives only in Settings (bottom).
- Canvas assignments are checked off by hand ("handed in"), shared between devices.
- The "Reload now" button in a failed tile stays.
- Sleep and heart rate aren't shown (they aren't measured).
- Reddit, KINO and Pathé are left out on purpose (Reddit blocks new API apps; KINO's robots.txt forbids it; Pathé refuses GitHub Actions).
- The ideas under "After 1.0 (parked)" in WISHES.md are not built unless Noah brings one up.

## Wish list

Noah writes wishes in `Documents/Claude eigen mapje/WISHES.md` (his Obsidian vault, outside the repos). Pictures are in `wishes/` next to it, written as `![[name.png]]` (no path, Obsidian style). Older material: `ARCHIVE.md` next to it.
Sections: "To do" (small wishes), "Big ideas" (each a `### Name` with What, Why, Mockup, Done when), "After 1.0 (parked)", "Questions", "Done".

**"Do the wishes"**: read WISHES.md. If there are open questions under "Questions" that wait on Noah, ask about those first. Otherwise do everything under "To do" top to bottom plus every big idea that has What and a Mockup, without stopping to ask.
- Per wish: do it, bump the version, commit and push, and move the line with its picture to "Done" with date and version, e.g. `- the clock can be bigger (29-10-2026, 1.7.2)`.
- Unclear: move the line with its picture to "Questions" with your question below (`  - Question: …`) and go on.
- Pictures of finished wishes move to `wishes/done/` and the reference becomes `![[done/name.png]]`. Never delete them. Pictures under "Questions" stay in `wishes/`.
- **Never** put a picture from `wishes/` or anything from `.obsidian/` in a repo.
- At the end: a short list of what was done (with versions) and what is under "Questions".
- A big idea without What or Mockup: write your questions below it and skip it.

## Running locally

```
python -m http.server 8000 --bind 127.0.0.1 --directory dashboard
```
Open `http://127.0.0.1:8000/` (not `localhost`: Spotify doesn't accept it as a redirect). The preview config is `.claude/launch.json` ("dashboard"). `?demo` shows fake data for the player, agenda and Episodes Left without logging in; weather, F1, sun, AniList covers, TMDB posters and LRCLIB lyrics are real. The preview sometimes serves an old cached version: add `&r=N` or reload files with `fetch(…, {cache: 'reload'})`. In a hidden preview pane `requestAnimationFrame` doesn't run.

Other test parameters: `?date=YYYY-MM-DD`, `?theme=<id>` or `?<id>`, `?weather=snow|rain|sun|cold`, `?style=painted|housestyle|legacy`, `?mood=digital|titlecard` (only together with `?style=housestyle`), `?part=morning|afternoon|evening` (Painted), `?mybirthday`, `?size` (shows the real window size), `?mini=1` (new-tab page: starts minimal, loads tiles only when expanded), `?room` (3D room, with `?roomtime=HH:MM`, `?roomweather=`).

On Noah's PC: Python 3.14 via the Python manager (real path `C:\Users\broer\AppData\Local\Python\pythoncore-3.14-64\`; `python` in PATH is the WindowsApps shortcut), Node in `C:\Program Files\nodejs` (not in PATH everywhere; tests: `node --test tests/*.test.js`; `tests/clip.js` in the page lists text that is cut off), GitHub CLI logged in as nbroers05 (`C:\Program Files\GitHub CLI\gh.exe`), ActivityWatch. The helper starts with Windows (`helper/start-silent.vbs`). Phone: Samsung Galaxy S24 Ultra with Firefox. New-tab page in Firefox: `?mini=1`.

## Layout of the code

`index.html` holds the top bar and all tiles. Loaded directly: config, vault, dash, sync, topbar, settings, housestyle, themes, focus, mydata, shop. Everything else is in `DASH.boot([...])` at the bottom and inserted by dash.js in that order with the same `?v=` (with `?mini=1` only when expanded). **New script = add it to that list.**

| File | What |
|---|---|
| `dash.js` | Shared helpers: `DASH.widget()` (each tile fails on its own and then shows `DASH.problem()` with "Reload now"), `DASH.radar()` (rain for the next 2 h: Buienradar, fallback Open-Meteo), `DASH.alert(key, list)`, `DASH.keepOnError()` (since 1.30.1 a network error doesn't wipe a tile that already shows something), `DASH.every()`, `img()`, `panel()`, date helpers. Self-recovery: detects sleep (gap > 3 min) and `online` → event `dash:wake`. Self-reload on a new version: every 15 min fetches `index.html` and compares `dash.js?v=` with `DASH.VERSION`; reloads after 2 min without mouse/keyboard, no open dialog or focused input. Registers `sw.js` |
| `desk.js` | Picks the layout: **tall** (wider than 700 px, not desk), **desk** (≥ 1280 px wide and landscape, with `rail.js` sidebar) or **phone** (≤ 700 px, `phone.js` tab bar). Moves existing tiles and puts them back; sends `dash:layout`. Tall: player, row weather/F1/AH, row Canvas/notifications/to-do/health, rotating tile (Last watched, Memory Lane, friends, film, Spotify month, Episodes; 12 s), agenda, dock at the bottom (rail.js). Desk: the More bar at the bottom folds up Mail, To-do, Steps and Spotify month (since 1.13.0). Thin player button `#player-size` |
| `topbar.js` | Clock, date + ISO week, day line (`DASH_DAYLINE`: AH today, rain, next Canvas deadline, birthdays), shortcuts (`config.shortcuts` + own list `dash.links`), search (a URL goes straight there), minimal mode (`body.minimal`), Research menu (`config.research`) |
| `vault.js` | One login: keys encrypted with the passphrase (PBKDF2-SHA256 600,000 → AES-GCM 256) in public `vault.json`; created in Settings › Log in and pushed by the helper (`POST /vault`). "Don't remember" redirects `localStorage` to `sessionStorage`. Also derives the Supabase password (`DASH_SB.prepare`) |
| `sync.js` | `DASH_SB`: Supabase via plain `fetch` (GoTrue + PostgREST). Shared keys (`SHARED`): `dash.links`, `health.goal`, `todo.items`, `gym.*`, and since 1.16.0 `habits.*`, `exams.*`, `plan.top`, `plan.closed`, `focus.log`; newest wins (hook on `Storage.prototype`). Live since 1.10.0: after a push it sends a Realtime broadcast ping (`dash-sync-<user id>`, event `changed`, no data) and listens on that channel via a WebSocket; a ping triggers `syncSettings()`. The phone app sends the same ping after writing the to-do. Internal flags `_…` in `dashboard_settings`. Never shows a login screen; logs in again with the derived password |
| `widgets/plan-core.js`, `widgets/wrap.js` | Planner v3 (1.16.0). `plan-core.js` (no tile, loaded before todo.js) = `DASH_PLAN`: `parse(text)` (dates, times, durations, repeats, energy and "exam …" in words), repeat rules (`rep = {f: 'day'|'wd'|'week'|'month', d: [Monday = 0 …]}`, `nextOn`, `occursOn`), `ENERGY` per hour, and the shared lists habits (`habits.list`, `habits.log`), exams (`exams.list`, `exams.log`, `exams.skips`), your 3 (`plan.top`, `plan.closed`) and focus minutes (`focus.log`). `wrap.js` (`#w-wrap`, only on the Planner tab above the week): plan.exe ("Your 3 for today" + a day line) until 20:00, wrap-up.exe after (Sunday from 19:00, week stats): leftovers with Tomorrow/Later/Drop, "Your 3 for tomorrow", Done. Tasks got `rep`, `en` (low/med/high), `hist` (days a repeating task was done) and `doneAt`; a repeating task that is ticked off (also by the phone app) moves to its next date. Focus on one task: `DASH_FOCUS` in focus.js (4 × 25/5, Pause, minutes per task) |
| `widgets/day.js`, `widgets/rhythm.js` | Planner v2 (1.12.0, polish 1.13.0). day.exe (`#w-day`): the day/week timeline from `DASH_CALENDAR`: names (AH = "Appie", school = full course name without code, F1 = "F1 race" etc.), F1 as a normal block, all-day events as chips with a softly tinted day, tasks as chips (no time) or blocks (time, optional duration), one Up and one Bed line, a thin squeezed "night" band for night F1 sessions, now-line that sticks to the edge, compact details window on click, click an empty slot or a task = the task window (Task / Time block, dd-mm-yyyy, 24 h), drag via `DASH_DRAG` (mouse, long press on touch; tasks.exe rows drag onto a day/time too). Window title WEEK/DAY (`data-nh-dyn` keeps housestyle.js from overwriting it). Lines Up 08:00 (early AH wins) and Bed 23:00, gym suggestions for every week shown (draggable: `gym.pins`) (goal 4/week, calendar events with "gym" count; Go/Skip in `gym.log`/`gym.skips`, shared via sync.js; `DASH_GYM`). It replaces the agenda on Today (the agenda keeps loading, parked) and is on the Planner tab with tasks.exe (`#w-todo`: one input + chips Today/Tomorrow/Pick day/No date with its own picker, This week/Later, Canvas lines, Ctrl+K quick add; items `{id,text,done,due,time,dur}`; `DASH_TASKS`) and rhythm.exe (`#w-rhythm`: habits with streaks since 1.16.0, gym and "Phone away by 23:00" as habit rows, screen and focus time; last phone use + phone screen time come from the row `_phone.rhythm` that the phone app will write; pc time from the archive's `computer.pc_active_min`) |
| `phone-app.js` | Writes `_phone.status` (Canvas, Episodes, mail, check-ins, film, Spotify) to Supabase for the phone app; `widgets/ah.js` writes `_phone.wage`. The app calculates pay with the same formula (`logic/Pay.kt`): change both together. Since app 1.0.0 it only uses Canvas and check-ins from `_phone.status` |
| `settings.js` | Gear → settings dialog with tabs registered via `DASH_SETTINGS.add({id, label, order, render})` |
| `themes.js`, `themes/*.js` | Theme system: season + highest-priority holiday/event, real weather on top, particles behind the tiles, decorations, one-off effects. One file per theme (fields explained in `themes/default.js`); new theme = new file + name in `FILES`. Own birthday comes from the private archive (`config.json` → `personal.birthday`; old `persoonlijk.verjaardag` still read as fallback) |
| `painted/` | The style Painted (since 1.19.0, the standard since 1.28.0; which saved choice counts: `readStyle` in `core.js` with tests, and the same rule in the head of `index.html`: `styleV: 3` = chosen since it is the standard). `html.painted`; every CSS rule starts with it and every change in a shared file sits behind `DASH_LOOK.on`, so the other looks never change. `core.js` = pure logic with tests (`DASH_LOOK_CORE`: day part, painting, letters, sentences, facts); `look.js` = `DASH_LOOK` (state, event `dash:look`, chart colours); `header.js` title, sentence, strip, walker; `room.js` the 3D room with the crow (three.js, still picture without it, not on the phone); `pages.js` Data; `modes.js` full-screen Focus and Minimal; `painted.css` colours (Unit 00 blue by day, `data-unit="red"` Unit 02 in the evening) and tiles; `pages.css` per page, wide screen and phone; `art/` paintings. Design rules: `../design-language/DESIGN.md` |
| `housestyle.css`, `housestyle.js`, `housestyle/` | Huisstijl (design system https://claude.ai/artifact/1uHEFBcpmD23vuaQRoQED9). `html.nh` on screens wider than 700 px; mood `html[data-mood]` = `digital` (sunrise–12:00), `poster` (12:00–sunset), `titlecard` (evening) on tall, elsewhere `poster`. Window titles from `WINDOWS` (file name + Japanese word). `HOLIDAY` = holiday decorations |
| `style.css`, `y2k.css` | Base styles (12-column grid, `--c` per tile, phone below 700 px) and the Y2K style (`html.y2k`) |
| `calendar.js` | Google Calendar (list/week; in Huisstijl on tall a day timeline, `renderDay()`/`fitDay()`). Publishes `dash:calendar` / `DASH_CALENDAR`. Tokens: helper `/token` first, then the bundle's refresh token directly at Google, retry every 5 min; "Refresh" only after an hour without success. Also `DASH_GOOGLE` for Gmail and a separate health token |
| `spotify.js` | Player (PKCE). `DASH_SPOTIFY`, `dash:track`. Never logs out on its own; retries every 5 min |
| `rail.js`, `phone.js` | The one navigation (1.11.0): `DASH_RAIL.enter(dash, 'desk'|'tall')` = icon rail on the left (desk) or the dock (tall: full width, fixed to the bottom edge, equal items with icon above label, accent bar on the active one; back to Today after 5 min idle), tabs Today, Planner, Data, Settings (and Shop on PC screens). Planner = agenda + to-do in a layer (`#agenda`). Check-in moves to the top of Data, Wishes is a Settings tab. Phone: tab bar with Today, Planner, Data, Settings (Media sits under Today; Settings opens its dialog) |
| `mydata.js`, `focus.js` | My data (private aggregates), focus mode |
| `shop.js` | Shop (1.17.0): Noah's Vinted shop that Claude runs (replaces the old Vinted Shop app). Page of its own (`#shop`, `.tb-shop`, `body.shop-open`, reuses `.feeds-page`), tab Shop in the dock/rail between Data and Settings (not in the phone bar: the phone has the Vinted phone app). Cards shop.exe, your_todo.txt, activity.log, money.xls, inventory.db (landscape: to-do/activity/money in one row; portrait: money full width; Painted since 1.27.2: shop.exe is a slim bar on top without To-do/Profit, to-do and activity side by side); control.exe content is the Settings › Shop tab (since 1.17.1). Data: helper `/shop/state` + `POST /shop/<action>` on the PC, else Supabase row `_vinted.state`, actions as rows `_vinted.cmd.<id>` `{type, via: 'dashboard', ...}` (helper picks them up, remote = no buying). Since 1.32.2 the page asks Supabase at most every 30 s, and when the row's `version` is `server` (the home server keeps the shop) it says so instead of "PC offline". `DASH_SHOP.dayline()` / `.count()`, event `dash:shop`. `?demo` = made-up shop. Shop data never goes into this repo |
| `datarepo.js`, `datastatus.js`, `datarun.js` | Private archive via the GitHub contents API with the archive token (`data.token`); status panel; starts the hourly collect Action if GitHub delayed it |
| `room.js` | 3D room start screen (parked, only with `?room`) |
| `motion.js` | One-off load animations |
| `sw.js`, `manifest.webmanifest`, `icons/` | PWA: network first, cache only offline; never `data/`, `helper/` or login returns |
| `privacy.html`, `google8b5e1b4439cc1a23.html` | Needed for the Google app verification. **Don't remove or rename** |
| `sterrenvoorspeller/` | Copy of the Sterrenvoorspeller extension popup with a shim |

**Tiles (`widgets/`)**: `weather.js` (Open-Meteo, moving Meteocons icons, popup), `rain.js` (rain alarm), `f1.js` (Jolpica: countdown or results), `ah.js` (AH shifts = events with "AH" in the title; hours, pay period, expected pay from `ahWage` in the private archive; the old Dutch `ahLoon` is still converted by `normalize()`; the last version read is cached in the browser as `ah.wage`, old key `ah.loon` still read as fallback until the cleanup version), `canvas.js` (deadlines from the Canvas iCal in Google Calendar; handed-in marks in Supabase `dashboard_canvas_done`, else the archive), `episodes.js` + `episodes-log.js` (Episodes Left extension via `postMessage`, AniList covers; since 1.32.0 Today/Tomorrow from the own anime app via the Supabase row `_server.anime`, written by the server bridge from `seizoensanime:8585` for shows with status watching or planned, next 7 days; without that row, or when it is over 2 days old, the tile is as before. The site is https, so the browser never talks to the server directly), `stars.js` (film tonight + cinema, `DASH_FILM`; since 1.33.0 the Supabase row `_server.films` `{at, items: [{tmdb, title, year, minutes}]}` from the server bridge, outside this repo: "On your server" mark, tie goes to it, "On the server" choice; matched on tmdb id if the watchlist has one, else title and year ±1; ignored when older than 2 days), `letterboxd.js`, `friends.js`, `spotify-top.js`, `lyrics.js` (LRCLIB), `media.js` (media stack with helper media cards), `alerts.js` (notifications tile + phone notifications from the helper), `mail.js` (Gmail), `server.js` (home server from the Supabase row `_server.status`, written by the server bridge outside this repo; a part of the rotating tile on tall only, absent until the row exists; problems via `DASH.alert`; since 1.31.0 downloads, tips, and a bar when the row is over an hour old; demo: `?server=quiet`), `health.js` (Google Health API, steps only; highest source per day counts), `memory.js` (Memory Lane from the archive), `checkin.js`, `todo.js`, `wishes.js` (WISHES.md via the helper).

**Animations**: allowed on load, on opening and on a change; everything off with `prefers-reduced-motion`.

## Data sources

| Where | What |
|---|---|
| `config.js` (public) | Client IDs and keys that may be public: `spotifyClientId`, `googleClientId`, `tmdbApiKey`, Supabase `{url, anonKey, email}`, shortcuts, friends, focus playlist, markets |
| `.github/workflows/letterboxd.yml` ("Dashboard data") | Every hour at :17: Letterboxd + friends (`letterboxd.py`), LantarenVenster (`cinema.py`, once a day) → `data/*.json`. Everything it writes is public. Secret `TMDB_API_KEY` |
| `helper/` (Noah's PC, `127.0.0.1:8765`) | `server.py`: phone notifications (Phone Link; `/notifications`, `/dismiss/<id>`, log `notifications-log.csv` without content), media sessions (`/media`), Google tokens (`/token`), linking page `/link` (Google + Spotify; redirect URIs `/oauth`, `/spotify-oauth`), wishes (`/wishes`, `wishes.py`), vault (`/vault`), Vinted shop (`/shop/state`, `/shop/photo/<path>`, `POST /shop/<action>`; `shop.py` also syncs `_vinted.*` rows with Supabase every 20 s, downloads phone photos and starts runs via `vinted-assistant/app/run.ps1`; shop data stays in `vinted-assistant/shop/`, runs use Noah's Claude plan since 1.28.1; the DPAPI sync login is in `%LOCALAPPDATA%\VintedShopApp`). CORS only for `https://nbroers05.github.io` and `http://127.0.0.1:8000`. Secrets in `tokens.json`, `google-client.json`, `spotify-client.json` (gitignored). At startup Windows runs `helper/start-silent.vbs` (start.bat without a window; since 1.32.1). The helper runs under pythonw: give every subprocess `CREATE_NO_WINDOW` unless the window is the point (a shop run). After changing it: run `helper/start.bat` again |
| Private archive `nbroers05/dashboard-data` | Own CLAUDE.md. The dashboard reads `data/status.json`, `data/aggregates/`, `config.json` (`ahWage`, `personal`) and writes `data/self-report/` (check-ins) and `data/episodes-left/` |
| Supabase project "dashboard" | `supabase.sql`: `dashboard_settings`, `dashboard_canvas_done`, RLS own rows only, sign-ups off. Separate from the planner's project |
| No key needed | Buienradar, Open-Meteo, Jolpica, AniList, LRCLIB, flagcdn, jsDelivr, CoinGecko, NOS/NU.nl/YouTube RSS, Letterboxd Journal |

## Other repos

- `dashboard-app` (public): the Android phone app; the Windows app was retired on 19-11-2026 (old Windows releases stay on GitHub) (`android/`, Jetpack Compose in Painted, released via GitHub Actions, tested on the PC with `tools/test.sh`; downloads as release `telefoon-v<version>`). The phone app reads Supabase (`_phone.status`, `_phone.wage`, `todo.items`, `exams.list`, `dashboard_canvas_done`) and the private archive. Screens since 1.0.0 (18-12-2026): Today, Planner, Data, AH pay, widget. Since app 0.8.0 it updates itself from the newest `telefoon-v…` release (`Update.kt`).
- `dashboard-data` (private): the data archive; see its CLAUDE.md.
- Firefox extensions, each with a `dashboard-bridge.js`: `Documents/Claude eigen mapje/Episodes Left/episodes-left`, and the Sterrenvoorspeller inside `Documents/Claude eigen mapje/letterboxd-wide` (`src/sterren/`; the separate extension was removed on 16-12-2026).
