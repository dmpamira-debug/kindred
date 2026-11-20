# Kindred — personal relationship platform

Kindred helps people stay close to the people who matter: it remembers birthdays and the things people told you, suggests good moments to reach out (based on the rhythm *you* choose for each person), offers conversation starters, and has games for spending real time together — including group games friends join with a QR code, no account needed.

It never reads messages, never contacts anyone on your behalf, and never scores or ranks relationships.

**Look:** warm editorial design — cream paper, white cards, soft sand sections, sage green for actions and terracotta for highlights, with DM Serif Display headings and Inter for everything functional. Light and a warm dark mode, crossfading photography, smooth page transitions and gentle micro-interactions. Motion switches off when the device asks for *reduce motion*.

**Navigation:** desktop — a top bar with Home · My Circle · Reach out · Memories · Games and your profile; phones — a bottom bar with Home · My Circle · Memories · Games · Profile, with Reach out in the top bar.

**Stack:** HTML5 · CSS3 · vanilla JavaScript (ES modules, no build step) · **PHP 8.1+** (no Composer, no framework) · MySQL 8 / MariaDB 10.6+ via PDO (real prepared statements).

---

## 1. Quick start — XAMPP (Windows)

1. Copy the `relationship-platform` folder into `C:\xampp\htdocs\`.
2. Start **Apache** and **MySQL** in the XAMPP Control Panel.
3. Copy `.env.example` to `.env`. The defaults already match XAMPP (`DB_USER=root`, empty password).
4. Open **http://localhost/relationship-platform/** — the database `relationship_platform`, its tables and the built-in games are created automatically on the first visit.

Optional, from a terminal in the project folder (`C:\xampp\php\php.exe` if `php` isn't on your PATH):

```bash
php bin/seed.php        # demo account: demo@kindred.local / demo-password-123
php tests/run.php       # run the test suite
```

**Without Apache** (any computer with PHP 8.1+ and MySQL):

```bash
php bin/migrate.php
php -S localhost:8000 -t public public/index.php
```

Then open http://localhost:8000. To let phones on the same Wi-Fi join group games, use `php -S 0.0.0.0:8000 …` and open the app with your computer's LAN IP (e.g. http://192.168.1.20:8000) — the QR code uses whatever address the host has open.

## 2. Deploying on cPanel

1. Create a MySQL database and user in **MySQL Databases** and give the user all privileges on it.
2. Upload the project (e.g. to `/home/USER/kindred`) and create `.env` from `.env.example` with `APP_ENV=production`, `APP_DEBUG=false` and your database details.
3. Best: point the domain's **Document Root** at `kindred/public`. (If you can't, put the whole folder in `public_html` — the root `.htaccess` sends every request into `public/` and blocks the rest.)
4. Select **PHP 8.1 or newer** in *MultiPHP Manager* / *Select PHP Version* (extensions: `pdo_mysql`, `mbstring`, `fileinfo`).
5. **Cron Jobs**, every 15 minutes: `php /home/USER/kindred/bin/cron.php >/dev/null 2>&1`, then set `SCHEDULER=cron` in `.env`.
6. Serve the site over HTTPS (cPanel → SSL/TLS Status → AutoSSL). Session cookies are marked `Secure` automatically on HTTPS.

The app also works in a subfolder (`https://example.com/kindred/`) — every link and API call is relative.

**Coming from the Node.js version?** Point `.env` at the same database. The first request applies migration `003_php_port.sql` (adds two tables, normalises stored file paths). Everyone has to sign in again once; passwords keep working. Copy the old `uploads/` folder's contents into `storage/uploads/`.

## 3. Commands

| Command | What it does |
|---|---|
| `php bin/migrate.php` | Create/update tables and load the built-in games and starters (safe to re-run) |
| `php bin/migrate.php --reset` | Drop and rebuild the database (refused in production) |
| `php bin/seed.php` | Create the clearly labelled demo account (refused in production) |
| `php bin/cron.php` | Run due background jobs (`--force` runs them all now) |
| `php bin/backup.php` | Dump the database to `backups/` with `mysqldump` (set `MYSQLDUMP_PATH` if it isn't on PATH) |
| `php tests/run.php` | End-to-end tests against `<DB_NAME>_test` |

## 4. Project structure

```
public/                 web root — the only folder browsers can reach
  index.php             front controller: API, private photos, clean page URLs, 404
  .htaccess             real files served directly, everything else → index.php
  *.html                pages (dashboard, circle, contact-profile, reconnect, games, game-play,
                        game-session, join, memories, settings, onboarding, login, register, 404)
  css/                  main.css (tokens, fonts, base), components.css, pages.css
  js/                   ES modules: api, shell (navigation), ui, forms, photos, game-meta, one file per page
  assets/fonts/         DM Serif Display + Inter (OFL)
  assets/               photos, illustrated avatars, drawings, favicon
  vendor/qrcode.js      QR code generator (MIT), used on the host's screen
app/
  bootstrap.php         autoloader + .env
  routes.php            every API endpoint, its auth, rate limit and validation schema
  Schemas.php           input validation rules
  Core/                 Config, Db (PDO), Router, Request/Response, Session (MySQL-backed),
                        Validator, RateLimiter, Upload, Dates, Migrator
  Controllers/          Auth, Account, Circle, Connect, Game
  Models/               Users, Categories, Contacts, Records (interactions, dates, memories, reminders), Misc
  Services/             Suggestions, Notifications, Scheduler, Starters, Insights, Availability,
                        Games, GameSessions, Calendar & Ai (prepared stubs)
  Support/DemoData.php  sample account
database/
  migrations/           001_initial_schema.sql … 004_game_formats.sql, 005_phone_sync.sql (mobile contact sync)
  seeds/content.json    the 39 games, 518 questions and conversation starters
bin/                    migrate, seed, cron, backup
storage/                uploads (private photos), cache — not web-accessible
tests/run.php           end-to-end tests
```

## 5. Photos and illustrations

- **Photos** live in `public/assets/photos` as `<name>-480.jpg` and `<name>-960.jpg`. Which photo appears where is the `SLOT_FILE` map in `public/js/photos.js` (with focus points that keep faces in frame). To change a photo, replace its two files with the same names.
- **Make sure you have the rights** to every photo you publish.
- **People are never shown with stock photos.** Contacts get an illustrated avatar (160 DiceBear Notionists drawings, CC0, in `assets/avatars`) or the photo you upload.
- **Small drawings** in empty states: Open Doodles by Pablo Stanley (CC0).

## 6. Design system

| Role | Light | Dark |
|---|---|---|
| Background | Warm cream `#F8F5EF` | `#161613` |
| Cards / surfaces | White `#FFFFFF` | `#20201C` |
| Secondary sections | Soft sand `#E9E0D2` | `#2F2D27` |
| Primary actions | Sage `#52634F` | `#9CB596` |
| Highlights | Terracotta `#B96E53` (text: `#9A5640`) | `#D98F72` |
| Text | Charcoal `#292A26` | `#F2EDE4` |

All tokens live at the top of `public/css/main.css`. Components (buttons, cards, avatars, chips, forms, modals, menus, toasts, notes, timelines) are in `components.css`; page layouts in `pages.css`. Fonts are self-hosted in `public/assets/fonts` (DM Serif Display and Inter, SIL Open Font License), because the security policy only allows same-origin fonts.

## 7. What's built

- Accounts: register, sign in/out, password change (signs out other devices), account deletion, JSON data export.
- Four-screen skippable onboarding; Home with greeting, suggestions, quick actions, upcoming dates, overview, reminders and recent moments.
- People: quick add, several groups per person, custom groups with their own rhythm, search, archive, photos, vCard import / Contact Picker.
- Profiles: details, interests, things to ask about, private notes, preferred method, rhythm, conversation timeline, memories, dates, reminders, private patterns.
- Rules-based reconnect suggestions (rhythm, last conversation, birthdays and dates, follow-ups from memories, due reminders, quiet groups, availability, snooze/dismiss) — each shows *why* it appears.
- Reminders, important dates (yearly, incl. 29 Feb), conversation starters (personal + library; copy, save, open WhatsApp/SMS/email prepared).
- In-app notifications with dedupe, quiet hours, per-type switches and pause, produced by background jobs.
- Home: editorial welcome, quick actions, a contextual "little reminder", people to reach out to, Your Circle by relationship, upcoming dates with countdowns, a recent-moments timeline, a connection overview and "Play together".
- My Circle: profile cards, search, filters by group, sorting (name, recently talked, longest since you talked, upcoming birthdays, close to you), import and group management.
- Memories: a visual collection and a month-by-month timeline, filters by person and kind of moment, search, and a Patterns view.
- Games: 39 data-driven games / 518 original questions in six categories (Friends, Couples & Partners, Family, Colleagues, Faith & Fellowship, Everyone) and 14 formats — Never Have I Ever, Would You Rather, This or That, Two Truths and a Lie, Who Knows Me Best?, Most Likely To, Guess the Memory, Hot Seat, Trivia, Bible Trivia, Guess the Bible Character, Complete the Sentence, Conversation Starters, Deep Questions. Pass-and-play with player setup, progress, scores/tallies/votes, timers, restart and finish; mood decks; private custom cards; history.
- Group games: QR code, 6-character code or link; guests join with only a name; host starts, reveals, advances, removes players; sessions expire after 12 hours.
- Accessibility: keyboard navigation, visible focus, labelled controls, larger-text mode, dark mode, reduced motion.

## 8. Bugs fixed in the PHP version

- Dates and times are stored and compared in UTC on every MySQL server (the Node version depended on the server's time zone), and returned as ISO strings so every browser reads them the same way.
- Partial updates (`PATCH`) no longer reset fields you didn't send (e.g. editing a memory reset its type; editing a reminder reset its type).
- Editing a memory with a photo works (uploads are sent as `POST` + method override, which PHP requires).
- A custom game question without text is rejected instead of being saved empty.
- Marking an unknown saved starter as useful now returns "not found" instead of succeeding silently.
- Expired group sessions show as finished in the game history.
- Contact import skips names that already exist in the archive too.
- Groups of players sharing one Wi-Fi are no longer rate-limited together: each player has their own allowance.
- Invite links and QR codes are built from the address the host actually has open, so they work on a LAN IP, in a subfolder or behind a proxy.
- Sign-in "come back to" links only accept the app's own pages (no open redirects).
- Native `prompt()`/`confirm()` replaced with accessible in-app dialogs; player initials in group games were invisible (black on black); a 2-pixel sideways scroll on phone profiles; browser errors from skipped page transitions.
- Query arrays (e.g. "don't repeat these starters") are sent in a format PHP understands.

## 9. Prepared but not implemented (needs external services)

| Feature | Status | What's needed |
|---|---|---|
| Google / Apple Calendar | Interface in `app/Services/Calendar.php`, `calendar_integrations` table, "Coming soon" in Reach out | Google OAuth + FreeBusy; CalDAV for Apple |
| Email / push notifications | Only in-app notifications | SMTP credentials; VAPID keys + service worker |
| AI conversation suggestions | Boundary in `app/Services/Ai.php`; consent switch stored per user | Provider + key; only relationship type and tone would be sent, never notes |
| Real-time sockets | Group games poll a versioned state every 2 s | A WebSocket server broadcasting `state_version` |

## 10. Security notes

- bcrypt passwords (cost 12; hashes from the Node version are accepted and upgraded on sign-in); generic login errors with a dummy-hash comparison.
- Sessions stored in MySQL (`http_sessions`), `HttpOnly`, `SameSite=Lax`, `Secure` on HTTPS, new ID at sign-in, 30 days rolling.
- CSRF: every state-changing API call must send `X-Requested-With: kindred`.
- Strict Content-Security-Policy (no inline scripts), `X-Frame-Options: DENY`, rate limits on sign-in, joins, games and the API (stored in MySQL, so they work on shared hosting).
- All input validated on the server; all SQL uses real prepared statements; every private query is scoped to the signed-in user (other people's records return 404).
- Uploads: 3 MB limit, type checked by file contents, random names, stored outside `public/` and served only to their owner.
- `app/`, `storage/`, `database/`, `.env` are never reachable from the web.
- In production set `APP_ENV=production` and `APP_DEBUG=false`, and use HTTPS.

## 11. Known limitations

- Page transitions need Chrome/Edge 126+ or Safari 18.2+; other browsers switch pages instantly.
- Group games use polling (~2 s) rather than WebSockets.
- With `SCHEDULER=auto`, reminders are checked while someone is using the app; use the cron job for reminders on time while nobody is online.
- Light/dark choice is saved per device, not per account. English only.
- Tested with PHP 8.3, MariaDB 10.11 (as in XAMPP) under Apache in a subfolder and with PHP's built-in server.

## 12. Testing

`php tests/run.php` rebuilds `<DB_NAME>_test` and runs 21 end-to-end scenarios through a real web server: automatic phone contact sync, registration/sign-in, onboarding, adding and editing people, recording conversations, reconnect suggestions, reminders, birthdays, starters, local and group games (guest join by code, scoring, reveal, expiry), memories with photo upload and editing, cross-user isolation, notification dedupe, validation/CSRF/SQL-injection handling, data export, persistence across a server restart, friendly 503s when MySQL is down, and account deletion.

## 13. Mobile app and automatic contact sync

The Flutter app (`kindred-app/`, see its README) uses this same server and API — sign-in is the normal session cookie, and every state-changing request sends `X-Requested-With: kindred` like the web app.

Migration `005_phone_sync.sql` (applied automatically) adds `contacts.source` (`manual` / `phone`), `user_devices` and `contact_device_links`. Existing data is untouched.

| Endpoint | What it does |
|---|---|
| `POST /api/contacts/sync` | `{device_id, device_name?, platform?, upserts: [{ref, name, phones[], emails[], birthday}], removed: [ref]}` — up to 250 entries and 2,000 removals per call. Returns counts and `links` (phone entry → person id). |
| `GET /api/contacts/sync?device_id=` | What a phone is linked to (used after a reinstall so nobody is duplicated) |
| `GET /api/contacts/sync/devices` | Phones syncing to this account |
| `POST /api/contacts/sync/disconnect` | Stop syncing a phone; `remove_people: true` also removes people only ever synced from it and never added to |

Rules (`app/Services/PhoneSync.php`): entries are linked to an existing person with the same phone number (last 9 digits) or exact name instead of duplicating them; phone changes are copied field by field unless that field was edited in Kindred; a deleted phone entry removes the person only if nothing was ever added to them; people synced from a phone who aren't in a group, have no rhythm of their own and aren't marked close get no reconnect suggestions.
