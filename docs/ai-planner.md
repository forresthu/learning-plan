# AI plan builder (Gemini)

**Subjects → ✨ Plan with AI** (or **✨ Add with AI** on a subject) turns a short description into a subject with dated tasks:

1. Tell it what you want to learn and, optionally, your level, an exam or goal, a YouTube playlist, a textbook, and anything else it should know.
2. Set the schedule: start date, finish date, study time (hours per week or per study day) and study days. Give a finish date, a study time, or both.
3. Gemini drafts the tasks. **Nothing is saved yet.** On the review screen you can rename, re-date, re-order, delete or add tasks, edit notes, remove video links, and press **Recalculate** to re-fit the dates after changes.
4. **Save** creates the subject (or adds to the existing one), the tasks and the video links in one step.

## How dates are chosen

Gemini writes the tasks and time estimates; the app works out the dates itself (`shared/planner.ts`):

- **With study time:** each study day is filled with that many minutes, in order. A task is due on the day it finishes.
- **With only a finish date:** tasks are spread across the study days up to that date, in proportion to their length.
- **If the plan doesn't fit** before the finish date, dates are spread to finish on time and the review screen warns you how many hours are needed versus available.

## Setup

### 1. Get a Gemini API key

1. Open [Google AI Studio → API keys](https://aistudio.google.com/apikey) and sign in.
2. **Create API key** (in a new or existing Google Cloud project).
3. The free tier is enough for personal use. On the free tier Google may use prompts to improve its products; your prompts contain only what you type in the form (no tasks or files).
4. **If other people use the app, turn on billing for the key's project** and set a budget alert. Google's terms require the paid tier for users in the EEA, UK and Switzerland, and prompts on the paid tier aren't used to improve Google's products.

### 2. Give it to the app

```bash
npx wrangler secret put GEMINI_API_KEY
```

Paste the key when asked. It takes effect within seconds; no redeploy needed. For local development add `GEMINI_API_KEY=...` to `.dev.vars`.

Until the key is set, the Plan with AI page says the assistant isn't set up.

### Optional settings

| Secret / var | What it does |
| --- | --- |
| `GEMINI_MODEL` | Model id. Default `gemini-flash-latest` (Google's alias for its current Flash model). Set e.g. a specific version to pin it. |
| `YOUTUBE_API_KEY` | [YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com) key. Reads playlists more reliably and up to 200 videos. Without it the app reads the public playlist page (first 100 videos). |
| `AI_DAILY_LIMIT` | AI plans per person per day. Default 5. |
| `AI_DAILY_LIMIT_TOTAL` | AI plans per day for everyone together, which caps the Gemini bill. Default 60. |

Set them the same way (`npx wrangler secret put GEMINI_MODEL`).

## Limits

- 5 AI plans per person and 60 in total per day, counted in UTC days. Change them with the settings above. Requests that fail at Gemini still count.
- Up to 150 tasks per plan, 200 playlist videos, 2-year spans.
- Private or unlisted-but-unreadable playlists can't be read; the plan is then built by topic and the playlist is still linked.

## Troubleshooting

| Message | Fix |
| --- | --- |
| "The AI assistant isn't set up yet" | Set `GEMINI_API_KEY` (above). |
| "The Gemini API key was rejected" | The key is wrong or deleted; create a new one and set it again. |
| "Gemini model … wasn't found" | `GEMINI_MODEL` names a model your key can't use; remove it to use the default. |
| "The Gemini account has no credit left" | The key's Google project uses prepaid billing and its credit ran out. Add funds in AI Studio → Billing, or create a key in a project without billing (free tier). |
| "busy or its free quota is used up" | Wait a minute (per-minute limit) or until tomorrow (daily limit). |
| "Couldn't read the playlist's videos" | The playlist is private, or YouTube blocked the page read; set `YOUTUBE_API_KEY`. |
