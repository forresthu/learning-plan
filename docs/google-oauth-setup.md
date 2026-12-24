# Google sign-in setup

The app signs you in with Google and, later, saves attachments to your Google Drive.
For that it needs a Google **OAuth client**. Setting one up takes about 10 minutes, once.

Production URL: `https://learning-plan.learning-plan.workers.dev`

## 1. Create a Google Cloud project
1. Open <https://console.cloud.google.com/> and sign in with your Google account.
2. Use the project picker at the top → **New project** → name it `Learning Plan` → **Create**, then select it.

## 2. Enable the APIs
**APIs & Services → Library**. Search for and **Enable** each of these:
- **Google Drive API**
- **Google Picker API** (used in M4 to attach existing Drive files)

## 3. Configure the consent screen
**APIs & Services → OAuth consent screen** (in newer consoles: **Google Auth Platform**).
1. **Get started**. App name `Learning Plan`, support email = your email.
2. Audience: **External**.
3. Contact email: your email. Agree to the policy, then **Create**.
4. **Branding**: fill in the app links, then **Save**.
   - Application home page: `https://learning-plan.learning-plan.workers.dev`
   - Application privacy policy link: `https://learning-plan.learning-plan.workers.dev/privacy`
   - Application terms of service link: `https://learning-plan.learning-plan.workers.dev/terms`
   - Authorized domain: `learning-plan.workers.dev` (Google may say `workers.dev` itself can't be verified; you can leave the domain empty, since it's only needed for Google's verification review, which this app doesn't require)
5. **Data Access → Add or remove scopes**. Add:
   - `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`
   - `https://www.googleapis.com/auth/drive.file` ("See, edit, create and delete only the specific Google Drive files you use with this app")

   Then **Save**.
6. **Audience → Publish app** → **Confirm** (status becomes *In production*).
   - This matters: in *Testing* mode Google expires sign-ins after 7 days.
   - No Google review is needed, because `drive.file` is a non-sensitive scope. You may see an "unverified app" notice on first sign-in; choose **Continue**.

## 4. Create the OAuth client
**Clients** (or **Credentials → Create credentials → OAuth client ID**):
1. Application type: **Web application**. Name: `Learning Plan web`.
2. **Authorized JavaScript origins**:
   - `https://learning-plan.learning-plan.workers.dev`
   - `http://localhost:5173`
3. **Authorized redirect URIs**:
   - `https://learning-plan.learning-plan.workers.dev/auth/callback`
   - `http://localhost:5173/auth/callback`
4. **Create**. Copy the **Client ID** and **Client secret**.

## 5. Give the app the credentials

**Production** (run in the project folder; each command prompts you to paste the value):
```bash
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
```

**Local development:** put the same two values in `.dev.vars` (git-ignored; see `.dev.vars.example`).

Other secrets the app uses (already set on the deployed Worker):

| Secret | Purpose |
|---|---|
| `APP_SECRET` | 32 random bytes (base64). Encrypts the Drive refresh token and the sign-in state. **Changing it invalidates stored Drive access**, so you'd need to sign in again. |

### Who can sign up

Anyone with a Google account can sign up until the app has 50 accounts. After that the sign-in page says new sign-ups are closed; people who already have an account can still sign in. Two optional settings, set with `npx wrangler secret put <NAME>`:

| Setting | Purpose |
|---|---|
| `MAX_USERS` | Maximum number of accounts. Default 50. `0` closes sign-up. |
| `BLOCKED_EMAILS` | Comma-separated accounts to shut out. Give the **whole list** each time. It takes effect right away, even for people who are signed in; their data is kept and they still count towards the maximum. |

## 6. Optional: attach existing Drive files

Uploading new files works without this step. To also pick files already in your Drive (the **From Drive** button), the Google Picker needs a browser API key:

1. **APIs & Services → Credentials → Create credentials → API key**.
2. Open the new key and restrict it:
   - **Application restrictions → Websites**: add `https://learning-plan.learning-plan.workers.dev/*` (and `http://localhost:5173/*` for local development).
   - **API restrictions → Restrict key**: tick **Google Picker API** only.
3. Give it to the Worker:
   ```bash
   npx wrangler secret put GOOGLE_API_KEY
   ```
   For local development, add `GOOGLE_API_KEY=...` to `.dev.vars`.

The key is meant to be public (it's sent to the browser), which is why the restrictions matter. The **From Drive** button appears once it's set.

## Where files go

Uploads are saved in your Drive under **Learning Plan / <subject name>**. The app uses the `drive.file` permission, so it can only see files it created or that you picked; the rest of your Drive stays private to you. Removing a material from the app leaves the file in Drive, unless you choose **Also move file to Drive trash** (recoverable from the Drive trash for 30 days).

## Troubleshooting

| Symptom | Fix |
|---|---|
| Google says `redirect_uri_mismatch` | The redirect URI in step 4 must match exactly, with `https`, no trailing slash. |
| "Google sign-in isn't configured" | A secret is missing. Check with `npx wrangler secret list`. |
| "That Google account can't use this app" | Remove the email from `BLOCKED_EMAILS`. |
| "New sign-ups are closed" | The app has reached `MAX_USERS` accounts. Raise it, or wait for someone to delete their account. |
| Signed out after about a week | The consent screen is still in *Testing*. Publish it (step 3.6). |
| "Google Drive access needs to be granted again" | Drive permission was revoked or expired, or Drive wasn't ticked on the consent screen. Click **Reconnect Google Drive** and allow Drive access. |
| Uploads fail with "Google Drive request failed" | Check the **Google Drive API** is enabled (step 2). `npx wrangler tail` shows Drive's exact error. |
