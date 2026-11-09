# Kindred — personal relationship platform

Kindred helps people stay close to the people who matter: it remembers birthdays and the things people told you, suggests good moments to reach out (based on the rhythm *you* choose for each person), offers conversation starters, and has games for spending real time together — including group games friends join with a QR code, no account needed.

It never reads messages, never contacts anyone on your behalf, and never scores or ranks relationships.

**Look:** black-and-white app interface (like Instagram / WhatsApp) with full-screen colour photography: a full-width layout, a top bar that floats over photos, and a bottom tab bar on every screen size. Uses the device's own system font. Light and dark modes (moon/sun button in the top bar, or *Settings → Appearance*). Smooth page-to-page transitions (View Transitions API), crossfading photo slideshows with a slow zoom, and photos that fade in as they load. All motion is switched off for people who turn on *reduce motion* on their device.

**Main sections:** Home · People · Reach out · Talk & Play · Memories (bottom tabs) · Settings (top bar).

**Stack:** HTML5 · CSS3 · vanilla JavaScript (ES modules, no build step) · Node.js + Express 5 · MySQL 8 / MariaDB 10.6+ via `mysql2` (pooled, parameterised).

---

## 1. Quick start

```bash
npm install
cp .env.example .env          # then edit DB_USER / DB_PASSWORD / SESSION_SECRET
npm run db:migrate            # creates the database, tables and built-in game content
npm run db:seed               # optional: demo account with sample data (development only)
npm run dev                   # http://localhost:3000
```

Demo login (after `db:seed`): **demo@kindred.local / demo-password-123** — clearly labelled sample data, refused in production.

Requires Node.js 18.18+ (tested on Node 22) and a running MySQL or MariaDB server.

## 2. Setting up MySQL

### Option A — XAMPP (Windows / macOS / Linux)
1. Open the XAMPP Control Panel and **Start** the *MySQL* module (Apache is not needed — Express serves the app).
2. Open phpMyAdmin (`http://localhost/phpmyadmin`) → *User accounts* → *Add user account*, or run in the SQL tab:
   ```sql
   CREATE USER 'kindred'@'localhost' IDENTIFIED BY 'choose-a-password';
   GRANT ALL PRIVILEGES ON relationship_platform.* TO 'kindred'@'localhost';
   GRANT ALL PRIVILEGES ON relationship_platform_test.* TO 'kindred'@'localhost';  -- for npm test
   FLUSH PRIVILEGES;
   ```
3. Put those credentials in `.env` (`DB_HOST=localhost`, `DB_PORT=3306`). XAMPP's default `root` user with an empty password also works for local development, but a dedicated user is better.
4. `npm run db:migrate` — the script creates the `relationship_platform` database itself.

### Option B — standalone MySQL 8 / MariaDB
Same SQL as above in the `mysql` client, then `npm run db:migrate`.

### Production / remote MySQL
Point `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD` at the remote server (managed MySQL, a VPS, etc.). XAMPP is not needed or recommended in production. Use a user with privileges only on this database.

## Photos and illustrations

- **Photos:** stored in `client/assets/photos` as `<name>-480.jpg` and `<name>-960.jpg` (8 photos: gathering, friends-circle, cards, sofa, picnic, chess, phone-call, video-call). No external image service is used.
- **Which photo appears where** is set by the `SLOTS` map in `server/services/photos.js` (and the matching focus points in `client/js/photos.js`, which keep faces in frame on wide banners). To change a photo, replace its two files with the same names. To add one, save both sizes and point a slot at it.
- **Make sure you have the rights** to every photo you publish. Photos from Pinterest or brand shoots usually belong to the photographer or brand.
- **People are never shown with stock photos.** Contacts get an illustrated avatar (DiceBear Notionists, CC0) or the photo you upload. Memories show your own photo, or a text tile.
- **Small drawings** in empty states: Open Doodles by Pablo Stanley (CC0), in `client/assets/illustrations`.

## 3. Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start with auto-restart (nodemon) |
| `npm start` | Start for production |
| `npm run worker` | Run background reminders as a separate process (set `SCHEDULER_ENABLED=false` on web servers). The scheduler checks once a minute and quietly catches up after the computer sleeps. |
| `npm run db:migrate` | Create the DB if missing, apply pending migrations, sync built-in games/questions/starters (safe to re-run) |
| `npm run db:seed` | (Re)create the demo account (development only) |
| `npm run db:reset` | **Drops the database**, rebuilds it and re-seeds the demo (refuses in production) |
| `npm run db:backup` | `mysqldump` to `backups/<db>-<timestamp>.sql` (on Windows/XAMPP set `MYSQLDUMP_PATH=C:\xampp\mysql\bin\mysqldump.exe`) |
| `npm test` | End-to-end API tests against a real `<DB_NAME>_test` database |

**Restoring a backup:** `mysql -u USER -p relationship_platform < backups/file.sql` (or phpMyAdmin → Import).
Users can also download all their own data as JSON from *Settings → Download my data*.

## 4. Project structure

```
client/                     Static frontend (served by Express)
  index.html login.html register.html onboarding.html join.html 404.html
  pages/                    dashboard, circle, contact-profile, reconnect, games (Let's Connect),
                            game-play (same-device), game-session (group host), memories, settings
  css/main.css              Design tokens (black & white, light + dark, system font), base styles
  js/theme.js               Applies the saved light/dark choice before the page draws
  css/components.css        Reusable components    css/responsive.css  Breakpoints
  js/                       One module per page + api.js, ui.js, shell.js, forms.js (shared dialogs),
                            suggestions.js, session-view.js, icons.js
server/
  app.js / server.js        Express app (helmet CSP, sessions, rate limits) / entry point
  worker.js                 Standalone scheduler process
  config/                   env, MySQL pool, MySQL-backed session store
  middleware/               auth, CSRF header check, zod validation, rate limits, errors, safe uploads
  models/                   Data-access layer (all SQL lives here; every query is scoped by user_id)
  services/                 suggestionEngine, insightsService, starterService, gameEngine,
                            gameSessionService, notificationService, scheduler, availabilityService,
                            integrations/ (calendar + AI boundaries, not yet connected)
  controllers/ routes/      Thin HTTP layer
  utils/                    dates (timezone-aware), validators (zod schemas), errors
  database/migrations/      Versioned SQL migrations (tracked in schema_migrations)
  database/seeds/           content-data.js (original game & starter content), dev.js (demo data)
  database/schema.sql       Reference copy of the full schema
tests/run-tests.js          End-to-end tests
```

## 5. What's built (and tested)

**Phase 1 — MVP (complete)**
- Registration, sign-in, sign-out, password change (signs out other devices), account deletion, JSON data export.
- Four-screen skippable onboarding (groups + a few names, usual free time, preferences).
- Home: time-of-day greeting, contextual suggestions, quick actions, upcoming dates, friendly overview, reminders, recent moments.
- My Circle: quick add (name + relationship + optional phone), multi-group membership, custom groups with their own default rhythm, search, archive, photos, vCard import and the browser Contact Picker (Android Chrome) — the user picks exactly who is added.
- Profiles: details, interests, “things to ask about”, private notes, preferred method, per-person rhythm, timeline of recorded conversations, memories, dates, reminders, private patterns.
- Recording conversations: type, date, who reached out (optional), “meaningful” flag, notes, voice input where supported.
- Rules-based reconnect engine: per-person rhythm (or group default), last recorded interaction, birthdays/dates, follow-ups from memories, due reminders, groups that have gone quiet, usual availability, and dismiss/postpone history. Every suggestion shows *why* it appears, and generated suggestions are visually labelled differently from the user’s own reminders.
- Reminders (call/message/meet/check in/follow up): create, edit, postpone, complete.
- Important dates (birthdays sync from profiles; anniversaries and events; yearly recurrence incl. 29 Feb).
- Conversation starters: personal ones derived from the user’s own notes plus an original library by relationship and tone; copy, save, mark useful, open WhatsApp/SMS/email with the message prepared.
- In-app notifications with dedupe, quiet hours, per-category switches, pause, and a cap of one reconnect digest per day; generated by a background scheduler (not a browser tab).
- Responsive layout (sidebar on desktop, bottom navigation on mobile), keyboard navigation, visible focus, semantic HTML, labelled controls, larger-text mode, dark mode, reduced-motion support.

**Phase 2 — Games (complete for local + shared sessions)**
- Reusable data-driven game engine: 30 games, 346 original questions across Family, Friends, Couples, Colleagues and Faith & Fellowship.
- Types: trivia (scored, timer, difficulty), conversation, would-you-rather, guessing (spotlight player), story, two truths and a lie, team challenges (5-minute timer), gratitude, prayer partners (never scored, sharing is opt-in per answer).
- Mood decks across games: Quick, Funny, Light, Personal, Deep, Memory Lane, Would You Rather, Guess About Me, Story Time.
- Same-device pass-and-play with player turns and scores; private custom questions per game; game history.
- Group mode: host creates a session → QR code, 6-character code and link; guests join with only a name; host starts, reveals and advances; scores for knowledge games; host can play too; players can be removed. Sessions expire after 12 hours.
- Bible content: verses quoted from the **King James Version** (public domain in most countries; in the UK it is under Crown letters patent — for UK distribution consider swapping to the World English Bible). Worship-song game uses original clues and public-domain hymn titles only — no lyrics.

**Phase 3 — partly in place**
- Schedule-aware suggestions from manual availability (free and usually-busy blocks, “my schedule changes”). Private relationship insights and 6-month pattern summaries.

## 6. Prepared but not implemented (needs external services)

| Feature | Status | What’s needed |
|---|---|---|
| Google / Apple Calendar | Interface in `services/integrations/calendar.js`, `calendar_integrations` table, shown as “Coming soon” in Reconnect. Calendar data can only *remove* availability, never add it. | Google OAuth client + FreeBusy API; CalDAV for Apple |
| Email notifications | Channel stub in `notificationService.js` | SMTP credentials + a mail transport (e.g. nodemailer) |
| Browser push | Channel stub | VAPID keys, service worker, subscription storage |
| AI conversation suggestions | Boundary in `integrations/aiAssistant.js`; consent switch stored per user (disabled in UI) | Provider + key; only relationship type and tone would be sent, never notes |
| Real-time sockets | Group games poll a versioned state endpoint every 2 s; the session service is transport-agnostic | Add Socket.IO and broadcast `state_version` changes |
| Mutual (two-sided) insights | Not built — requires both people to consent | Opt-in sharing model |

## 7. Security notes
- bcrypt password hashing (bcryptjs, cost 12); generic login errors with constant-time comparison against a dummy hash.
- Sessions stored in MySQL (`http_sessions`), `httpOnly`, `SameSite=Lax`, `Secure` in production; session ID regenerated at login.
- CSRF: every state-changing API call must send `X-Requested-With: kindred` (browsers can’t add custom headers cross-site without a CORS preflight, which isn’t granted).
- Strict Content-Security-Policy (no inline scripts), Helmet headers, rate limits on auth, joins and the API.
- All input validated with zod on the server (and in forms on the client); all SQL parameterised.
- Every query for private data is scoped by the signed-in user; foreign records return 404.
- Uploads: 3 MB limit, image type checked by file contents (magic bytes), random names, stored per user and served **only** to their owner.
- Group games: 128-bit join tokens, hashed per-participant tokens, no host account details exposed.
- In production set `NODE_ENV=production`, a strong `SESSION_SECRET`, serve over HTTPS and set `TRUST_PROXY=true` behind a proxy.

## 8. Known limitations
- Page-to-page transitions need Chrome/Edge 126+ or Safari 18.2+; other browsers switch pages instantly.
- Calendar sync, email/push notifications and AI suggestions are not implemented (see §6).
- Group games use polling (~2 s latency) rather than WebSockets.
- Contact import uses vCard files or the Contact Picker API (Android Chrome only); there is no direct Google Contacts sync.
- Light/dark choice is saved per device (browser storage), not per account.
- Run the scheduler in one process only (the default in-process scheduler is fine for a single server).
- The UI is English only.
- Tested with MariaDB 10.11 (the engine bundled with XAMPP); the SQL avoids engine-specific features so it also runs on MySQL 8.

## 9. Testing
`npm test` rebuilds `<DB_NAME>_test` and runs 20 end-to-end scenarios against the real database: registration/login, onboarding, adding family and friends, editing, recording conversations, reconnect suggestions and dismissing, reminders, upcoming birthdays, starters, local and group games (guest join by code, scoring, reveal), memories with photo upload and follow-ups, cross-user isolation (contacts, memories, reminders, photos, game control), notification dedupe, validation/CSRF/SQL-injection handling, data export, persistence across a server restart, graceful 503s when MySQL is down, and account deletion.
