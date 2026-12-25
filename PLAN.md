# Learning Plan App: Architecture & Delivery Plan

A personal, mobile-friendly web app to plan, schedule and track learning tasks by subject.
It runs entirely on the Cloudflare free tier, signs in with Google, and stores attachments in Google Drive.

---

## 1. Requirements → design decisions

| Requirement | Decision |
|---|---|
| Hosted on Cloudflare free tier | **Cloudflare Workers** (static assets + API in one Worker), **D1** (SQLite) for data. No paid services. |
| Mobile friendly, anywhere/anytime | Responsive, mobile-first UI; installable **PWA** (home-screen icon, offline read-only cache of the plan). |
| Protected, Google login | **Google OAuth 2.0 (OIDC)** handled in the Worker, with an **email allowlist**. Optionally **Cloudflare Access** (free ≤ 50 users) in front as a second gate. |
| Calendar view + subject view | Month / week / agenda calendar (FullCalendar, MIT core) and a subject view (task list per subject, with progress bar). |
| Track done / behind schedule | Task `status` + `due_date`; "overdue" and "at risk" are **computed**, not stored. Dashboard shows today, overdue and this week. |
| Easy task management | Quick-add, inline edit, drag a task to a new date on the calendar, bulk reschedule ("shift all overdue by N days"). Tasks link to materials. |
| Easy search | **SQLite FTS5** index in D1 over subjects, tasks, notes, material titles/URLs and attachment names. Optional Drive full-text search over attachment contents. |
| Attachments in Google Drive | Browser uploads **directly to Drive** (resumable upload) into an app folder, using the `drive.file` scope. D1 stores only metadata + Drive file ID. Google Picker to attach files already in Drive. |

### Assumptions (change if wrong)
- **Single user** (you), possibly a few invited users later. The schema includes `user_id` everywhere so adding users is easy.
- Tasks are one-off with an optional date range; **recurring tasks** are a phase-2 feature.
- English-only UI, your local timezone stored per user.

---

## 2. Architecture

```
 Phone / Laptop browser (PWA)
        │  HTTPS
        ▼
 ┌──────────────────────────────── Cloudflare (free) ───────────────────────────┐
 │  [optional] Cloudflare Access ── Google IdP, allow only your email           │
 │        │                                                                     │
 │  Worker  (Hono)                                                              │
 │   ├─ static assets: React SPA (Vite build)                                   │
 │   ├─ /auth/*   Google OAuth login / callback / logout, session cookie        │
 │   ├─ /api/*    subjects, tasks, materials, search, dashboard                 │
 │   └─ /api/drive/token   short-lived Google access token for direct uploads   │
 │        │                                                                     │
 │  D1 (SQLite + FTS5)   users, sessions, subjects, tasks, materials, search    │
 └────────┬─────────────────────────────────────────────────────────────────────┘
          │ OAuth refresh token (encrypted)          ▲ direct resumable upload
          ▼                                          │ from browser
     Google OAuth / Drive API  ◄─────────────────────┘
       Drive folder: "Learning Plan/<Subject>/..."
```

### Tech stack
- **Frontend:** React + TypeScript + Vite, Tailwind CSS, TanStack Query (caching, optimistic updates), React Router, FullCalendar (`@fullcalendar/daygrid`, `timegrid`, `list`, `interaction`), `vite-plugin-pwa`.
- **Backend:** Cloudflare Worker with **Hono**, Zod for validation, Drizzle ORM (or plain SQL) on D1.
- **Tooling:** Wrangler for local dev, D1 migrations and deploys; GitHub Actions for CI/deploy (free).

### Why not Pages + separate API, KV, or R2?
- One Worker that serves the static assets and the API keeps it to one deploy, one domain, and no CORS.
- D1 gives relational queries + FTS5 search; KV can't do either well.
- R2 needs a card on file and isn't required, because files go to Drive.

---

## 3. Authentication & Google Drive access

**Flow (Authorization Code + PKCE, server side):**
1. `/auth/login` redirects to Google with scopes `openid email profile https://www.googleapis.com/auth/drive.file`, `access_type=offline`, `prompt=consent` (first time).
2. `/auth/callback` exchanges the code, verifies the ID token, checks the email against `ALLOWED_EMAILS` (Worker secret).
3. Stores the **refresh token encrypted** (AES-GCM, key in a Worker secret) in D1, creates a session row, sets an `HttpOnly; Secure; SameSite=Lax` cookie.
4. Each API call checks the session. `/api/drive/token` uses the refresh token to mint a short-lived Drive access token for the browser to upload with.

**Why `drive.file`:** it lets the app see only files it created or that you picked with Google Picker. It is a *non-sensitive* scope, so no Google app verification is required, and the app cannot read the rest of your Drive.

**Google Cloud setup (one-time):** create a project, enable the Drive API + Picker API, configure the OAuth consent screen (External, "Testing" or published with yourself as user), create a Web OAuth client with the redirect URIs `https://<your-domain>/auth/callback` and `http://localhost:8787/auth/callback`, and create an API key for Picker.

> Note: while the consent screen is in "Testing" mode, refresh tokens expire after 7 days. Publish the app ("In production"; no verification needed for `drive.file` only) to get long-lived tokens.

**Defense in depth (optional, recommended):** put Cloudflare Access in front of the domain with the Google login method and a policy allowing only your email. The app still does its own check.

---

## 4. Data model (D1)

```sql
users        (id, email UNIQUE, name, timezone, drive_root_folder_id,
              refresh_token_enc, created_at)
sessions     (id, user_id, expires_at, created_at)

subjects     (id, user_id, name, description, color, icon,
              target_date, archived, sort_order, drive_folder_id,
              created_at, updated_at)

tasks        (id, user_id, subject_id, title, notes,
              start_date, due_date,            -- dates in the user's timezone (YYYY-MM-DD)
              estimate_minutes, priority,      -- 1..3
              status,                          -- todo | in_progress | done | skipped
              completed_at, sort_order,
              original_due_date,               -- set on first reschedule, for "slipped" tracking
              reschedule_count,
              created_at, updated_at)

materials    (id, user_id, subject_id NULL, kind,   -- link | drive_file | note
              title, url, drive_file_id, mime_type, size_bytes,
              description, created_at)
task_materials (task_id, material_id, PRIMARY KEY(task_id, material_id))

tags         (id, user_id, name)               -- phase 2
task_tags    (task_id, tag_id)

-- Full-text search
search_index  USING fts5(entity_type, entity_id UNINDEXED, subject_id UNINDEXED,
                         title, body, tokenize='porter unicode61')
```
The `search_index` is kept in sync by triggers on `subjects`, `tasks` and `materials`.

### Schedule status (computed)
| State | Rule |
|---|---|
| **Done** | `status = done` (on time if `completed_at <= due_date`, otherwise late) |
| **Overdue** | not done and `due_date < today` |
| **Due today** | not done and `due_date = today` |
| **At risk** | not done, due within 2 days, and still `todo` |
| **Upcoming** | everything else |

**Subject-level progress:** % of tasks done, number overdue, and a **schedule variance**: tasks that should be done by today (`due_date <= today`) vs tasks actually done. A subject is "behind" when actual is below planned.

---

## 5. API (REST, JSON)

```
GET    /api/me
GET    /api/dashboard                       today, overdue, this week, per-subject progress

GET    /api/subjects                        with progress stats
POST   /api/subjects
PATCH  /api/subjects/:id
DELETE /api/subjects/:id                    soft delete (archive)

GET    /api/tasks?from=&to=&subject=&status=     calendar range / filters
POST   /api/tasks
PATCH  /api/tasks/:id                       edit, mark done, reschedule
POST   /api/tasks/bulk                      reschedule / shift / complete many
DELETE /api/tasks/:id

GET    /api/materials?subject=&task=
POST   /api/materials                       link, or drive file metadata after upload
POST   /api/tasks/:id/materials/:mid        link a material
DELETE /api/tasks/:id/materials/:mid

GET    /api/search?q=&type=&subject=        FTS5 results with snippets
GET    /api/drive/token                     short-lived access token for upload / Picker
GET    /api/export                          JSON backup of everything
```

---

## 6. UI / screens (mobile-first)

Bottom tab bar on mobile, sidebar on desktop:

1. **Today (home):** overdue (red), due today, at risk, quick "✓ done" checkboxes, and a "Reschedule overdue →" button.
2. **Calendar:** month / week / agenda. Agenda is the default on phones. Tasks are coloured by subject; overdue ones get a red outline. Drag-and-drop (or long-press then pick a date on mobile) to reassign the date. Tap an empty day to quick-add.
3. **Subjects:** cards with a progress ring, overdue count and target date. Inside a subject: task list grouped by week or status, materials library, notes.
4. **Task detail sheet:** bottom sheet on mobile. Title, subject, dates, estimate, notes (Markdown, can fill the screen), status, linked materials (open, upload, paste an image, pick from Drive, add link).
5. **Search:** one search box (also in the header) with results grouped by Subjects / Tasks / Materials and filter chips.
6. **Settings:** timezone, Drive folder, export, sign out.

**Quick-add syntax (nice to have):** `Read ch. 3 #python due:fri` creates a task in the Python subject due Friday.

---

## 7. Google Drive attachments

- On first upload the app creates `Learning Plan/` in your Drive, then a sub-folder per subject (IDs cached in D1).
- **Upload:** the browser asks `/api/drive/token`, then starts a **resumable upload** to Drive (handles large files and spotty mobile networks), then POSTs the returned file ID and metadata to `/api/materials`. File bytes never pass through the Worker, which avoids Worker request size and CPU limits.
- **Attach existing file:** Google Picker (this also grants `drive.file` access to that file).
- **Open:** use Drive's `webViewLink`; thumbnails via `thumbnailLink`.
- **Search inside attachments:** FTS5 covers names and descriptions. An optional "search inside files" toggle calls Drive `files.list` with `fullText contains '<q>'` restricted to the app's files.

---

## 8. Cloudflare free-tier fit

| Resource | Free limit | Expected use (1 user) |
|---|---|---|
| Worker requests | 100k / day | < 1k / day |
| Worker CPU | 10 ms / request | fine for CRUD; no file bytes through the Worker |
| D1 storage | 5 GB | a few MB |
| D1 reads / writes | 5M / 100k rows per day | far below |
| Static assets | free, unlimited requests | ✓ |
| Cloudflare Access | 50 users | 1 |

Domain: a free `*.workers.dev` subdomain works; a custom domain needs to be on Cloudflare DNS.

---

## 9. Security checklist
- Email allowlist checked on every login; session cookie `HttpOnly`, `Secure`, `SameSite=Lax`; sessions expire after 30 days and are revocable.
- CSRF: SameSite cookie plus a check of the `Origin` header on mutating requests.
- Refresh token encrypted at rest; secrets only in `wrangler secret`, never in the repo.
- Every query scoped by `user_id`; inputs validated with Zod.
- Security headers: CSP (allowing Google APIs/Picker), HSTS, `X-Frame-Options`.
- Backups: scheduled Cron Trigger (free) writes a weekly JSON export to Drive. D1 Time Travel also allows point-in-time restore.

---

## 10. Project structure

```
learning_plan/
├─ wrangler.jsonc            Worker + D1 binding + assets + cron
├─ migrations/               D1 SQL migrations (incl. FTS5 + triggers)
├─ worker/
│  ├─ index.ts               Hono app, routing, asset fallback
│  ├─ auth.ts                Google OAuth, sessions, allowlist
│  ├─ drive.ts               token refresh, folder creation, backup
│  ├─ routes/                subjects.ts, tasks.ts, materials.ts, search.ts, dashboard.ts
│  └─ lib/                   db.ts, crypto.ts, schedule.ts (status rules), validation.ts
├─ web/
│  ├─ src/
│  │  ├─ pages/              Today, Calendar, Subjects, SubjectDetail, Search, Settings
│  │  ├─ components/         TaskSheet, TaskRow, QuickAdd, MaterialPicker, ProgressRing...
│  │  ├─ api/                typed client + TanStack Query hooks
│  │  └─ lib/                dates, drive upload, picker
│  └─ index.html, vite.config.ts (PWA)
├─ shared/                   types + Zod schemas used by both sides
└─ .github/workflows/deploy.yml
```

---

## 11. Delivery milestones

| # | Milestone | Done when |
|---|---|---|
| **M0** | Scaffold & deploy | Vite + Hono Worker + D1 deployed to `*.workers.dev`; CI deploy on push. |
| **M1** | Auth | Google login works, non-allowlisted emails are rejected, sessions persist. |
| **M2** | Subjects & tasks CRUD | Create/edit/delete subjects and tasks; mark done; mobile layout. |
| **M3** | Views & tracking | Today dashboard, calendar (month/week/agenda) with drag-to-reschedule, subject view with progress and behind-schedule indicators, bulk reschedule. |
| **M4** | Materials & Drive | Links, Drive upload (resumable), Picker, attach to tasks, open from app. |
| **M5** | Search | FTS5 search across subjects, tasks and materials with snippets; optional Drive full-text. |
| **M6** | Polish | PWA install + offline read cache, quick-add syntax, weekly Drive backup, Cloudflare Access, export. |
| **M7** | AI plan builder | Gemini drafts a subject and dated tasks from subject, level, exam, playlist, textbook and study time; review and edit before saving. See docs/ai-planner.md. |
| **Phase 2** | Ideas | Recurring tasks, tags, reminders (email or Web Push via Cron Trigger), Google Calendar sync, streaks/stats, templates for course plans. |

---

## 12. Open questions
1. Only you, or will others (family, a study group) use it? That affects whether subjects can be shared.
2. Custom domain, or is `<name>.workers.dev` fine?
3. Do you need reminders/notifications in v1 (Web Push to your phone, or email)?
4. Should tasks sync to Google Calendar, or is the in-app calendar enough?
5. Any existing plan (spreadsheet, Notion, etc.) to import?
