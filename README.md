# Learning Plan

Personal learning planner: subjects, tasks, a calendar and progress tracking. Google sign-in, attachments in Google Drive.
It runs on the Cloudflare free tier (Workers + D1). See [PLAN.md](PLAN.md) for the architecture and milestones.

[![Watch the 46-second Learning Plan video (with sound)](promo/promo-preview.jpg)](promo/learning-plan-promo-voiced.mp4)

*▶ [Watch the video](promo/learning-plan-promo-voiced.mp4) (46 seconds, with sound): planning with AI, taking notes, and keeping plans, materials and notes in one place. It uses sample data.*

## Stack
- **Web:** React + TypeScript + Vite + Tailwind CSS (`web/`)
- **API:** Cloudflare Worker with Hono (`worker/`)
- **Data:** Cloudflare D1 (SQLite + FTS5), migrations in `migrations/`
- **Shared types:** `shared/`

## Local development

Requires Node.js 20+.

```bash
npm install
cp .dev.vars.example .dev.vars   # then fill in Google OAuth values (docs/google-oauth-setup.md)
npm run db:migrate:local   # create the local D1 database
npm run dev                # http://localhost:5173 (React app + Worker + local D1)
```

Open **Settings** in the app to check the API and database status, or visit `/api/health`.

## Sign-in
Google OAuth runs in the Worker (`worker/auth.ts`). Anyone with a Google account can sign up, up to 50 accounts (`MAX_USERS`); `BLOCKED_EMAILS` shuts accounts out. Sessions are
30-day `HttpOnly` cookies, and the database stores only a hash of each session token.
Setup steps: [docs/google-oauth-setup.md](docs/google-oauth-setup.md). Optional extra gate: [docs/cloudflare-access.md](docs/cloudflare-access.md).

## AI plan builder

Describe a subject, level, exam, YouTube playlist or textbook plus your study time and due date; Gemini drafts dated tasks for you to review before saving. Setup: [docs/ai-planner.md](docs/ai-planner.md) (needs a `GEMINI_API_KEY` secret).

## Deploying to Cloudflare

One-time setup:

```bash
npx wrangler login
npx wrangler d1 create learning-plan     # copy the database_id into wrangler.jsonc
```

Then:

```bash
npm run deploy    # build, apply remote migrations, deploy
```

The app is served at `https://learning-plan.<your-subdomain>.workers.dev`.
If yours has another address, change `SITE_URL` in `scripts/prerender.mjs`: search engines and link previews use it.

### Continuous deployment (GitHub Actions)
`.github/workflows/deploy.yml` builds every push and PR, and deploys pushes to `main`.
Add these repository secrets:
- `CLOUDFLARE_ACCOUNT_ID`: shown on the Cloudflare dashboard (Workers & Pages overview).
- `CLOUDFLARE_API_TOKEN`: create one from the "Edit Cloudflare Workers" template and add the permission **Account → D1 → Edit**.

## Scripts
| Script | What it does |
|---|---|
| `npm run dev` | Local dev server with hot reload |
| `npm run build` | Type-check and build |
| `npm run cf-typegen` | Regenerate `worker/worker-configuration.d.ts` after changing bindings |
| `npm run db:migrate:local` / `:remote` | Apply D1 migrations |
| `npm run deploy` | Build + migrate + deploy |
