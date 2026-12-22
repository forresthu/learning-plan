# Optional: put Cloudflare Access in front of the app

The app already requires Google sign-in and only lets in the accounts in `ALLOWED_EMAILS`. Cloudflare Access adds a second gate at Cloudflare's edge: nobody else can even load the page, the login screen or the API. It's free for up to 50 users.

You only need this if you want that extra layer. Everything works without it.

## 1. Turn on Zero Trust

1. In the Cloudflare dashboard, open **Zero Trust**. The first time, pick a **team name** (for example `my-learning-plan`) and choose the **Free** plan. You may be asked for a payment method; the Free plan isn't charged.
2. Your team domain is `<team name>.cloudflareaccess.com`. You'll need it in step 4.

## 2. Add a login method

**Zero Trust → Settings → Authentication → Login methods**:
- **One-time PIN** works with no setup: Access emails you a code.
- Or add **Google** to sign in with your Google account (it needs its own OAuth client; Cloudflare's page walks you through it).

## 3. Protect the app

The quickest way: **Workers & Pages → learning-plan → Settings → Domains & Routes**, then next to the `workers.dev` address choose **Enable Cloudflare Access**. Then go to **Zero Trust → Access → Applications**, open the new application and set its policy:

- **Action:** Allow
- **Include → Emails:** your Gmail address (the same one as in `ALLOWED_EMAILS`)

If you use a custom domain instead, create a **Self-hosted** application in **Zero Trust → Access → Applications** for that domain, with the same policy.

Open the app in a private window to check: you should see the Access login first, then the app's own Google sign-in.

## 4. Let the Worker check Access too (recommended)

Access sends a signed token with every request. The Worker can verify it, so a request that somehow gets past Access (for example through a second address you forgot to protect) is still refused.

1. In **Zero Trust → Access → Applications**, open the application and copy the **Application Audience (AUD) Tag**.
2. Set both values (each command asks for the value):
   ```bash
   npx wrangler secret put ACCESS_TEAM_DOMAIN
   ```
   ```bash
   npx wrangler secret put ACCESS_AUD
   ```
   The team domain looks like `my-learning-plan.cloudflareaccess.com`.

From then on, requests without a valid Access token for an allowed email get **403 "Cloudflare Access check failed"**.

**Order matters:** set these only after Access is protecting the app (step 3). Otherwise the Worker refuses every request, because no Access tokens arrive yet. To undo, delete them:
```bash
npx wrangler secret delete ACCESS_AUD
```

## Notes

- **Weekly backups keep working.** They run from a scheduled job inside Cloudflare, not through the website.
- **Installed app on your phone:** Access asks you to sign in again when its session ends (24 hours by default; change it under the application's **Session Duration**).
