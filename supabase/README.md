# GitHub Pages + Supabase setup

The Pages client uses the existing Supabase project URL and publishable key from `project.json`. That key is public by design. Never put a Supabase secret or service-role key in the Pages bundle.

## Database migration

The user has already applied the base `setup.sql` and `account_actions.sql` to this project. Run `cloud_runtime.sql` once in Supabase **SQL Editor**. It is additive: it creates private cloud state, an Edge-only profile initializer and rate-limited bug intake; it does not drop tables, touch local browser saves or migrate Python/SQLite accounts. Do not reset the project or rerun migrations by dropping existing data.

The Edge Function calculates Daily streaks from the existing score table. The admin panel stores Daily and Infinity streak corrections in `aniloop_runtime`. With the base runtime already installed, deploying the Edge Function and frontend enables the Streaks editor without running `daily_streak.sql` or another migration for streaks. Corrections change the displayed streaks and their progression. Scores and achievement eligibility still come from verified play.

Run `duels.sql` to install the public Duel leaderboard query and account-deletion cleanup before deploying ranked Duels.
Run `challenges.sql` for the Hardcore and ranked themed-pack leaderboards.

For closed-app Daily reminders, run `reminders.sql`. Set Edge secrets `ANILOOP_VAPID_PUBLIC_KEY`,
`ANILOOP_VAPID_PRIVATE_KEY` and a long random `ANILOOP_REMINDER_JOB_KEY`. Store the full AniLoop Edge
Function URL in Vault as `aniloop_edge_url` and the same job key as `aniloop_reminder_job_key`, then run
`reminder_schedule.sql` from this directory. The job runs every 15 minutes and delivers at most one
notification per opted-in device per UTC day. Completed Dailies are skipped.

The Edge Function relies on these tables and backend RPCs. Anonymous access to private state is denied. The browser never receives a service key. Admin access is not granted by username: after an account is created and verified, an operator must deliberately insert that user's UUID into `aniloop_admins` in the SQL Editor.

## Deploy the Edge Function

The function source is `functions/aniloop/index.ts`; `config.toml` disables platform JWT verification because the function itself validates each bearer token against Supabase Auth. It uses Supabase's automatically injected `SUPABASE_URL`, `SUPABASE_ANON_KEY` (or publishable key) and `SUPABASE_SERVICE_ROLE_KEY` secrets.

The GitHub workflow `.github/workflows/deploy-supabase.yml` deploys only this function. To enable it:

1. In GitHub repository **Settings → Actions → General**, enable Actions.
2. In **Settings → Secrets and variables → Actions**, add `SUPABASE_ACCESS_TOKEN` with a Supabase personal access token. Keep it secret; never paste it into source or chat.
3. Run **Actions → Deploy AniLoop Supabase function → Run workflow**.

Alternatively, install the Supabase CLI and run `supabase login` followed by `supabase functions deploy aniloop --project-ref adxwsbaztwgjzvynobad` from the repository root. No deploy can happen until one of these authenticated paths is available.

For a different frontend host, configure the exact origin in Supabase Edge Function secret `ANILOOP_ALLOWED_ORIGINS`, comma-separated. The default allows `https://ohemida.github.io` and `http://localhost:8098`.

## Daily quiz and profile picture safety filter

The daily quiz is account-only. Its questions come from an HMAC of the date with a server secret, every answer is graded by the Edge Function, and each account has exactly one attempt per day (stored as `daily:<user id>` in `aniloop_runtime`). Guests and private tabs cannot compute or replay it. Category loops and guest Infinity stay client-side and free for everyone. Signed-in Infinity with the default pool uses the same server-side answer checks as Daily, with its own saved run and streak.

Optional Edge Function secrets (Dashboard → Edge Functions → Secrets, or `supabase secrets set`):

- `OPENAI_API_KEY`: enables the automatic profile picture check with OpenAI's free `omni-moderation-latest` model (nudity/sexual content, graphic violence, self-harm). Without it, or when the check fails, uploaded pictures stay visible only to their owner until an admin approves them on `admin.html`.
- `ANILOOP_DAILY_SECRET`: a long random string for the daily seed. Defaults to the service-role key; set it to rotate the daily independently.

Approved pictures are shown to friends, to players who receive your friend request and on the leaderboard. No SQL change is needed for these features; redeploy the function after pulling them.

## Authentication URLs

In Supabase **Authentication → URL Configuration**, set Site URL to `https://ohemida.github.io/AniLoop/` and add that exact URL to Redirect URLs. For local preview, also allow `http://localhost:8098/`. Keep email confirmation enabled. Supabase confirmation must return to the same URL so the browser can exchange its PKCE code. Built-in email delivery may be rate-limited; configure a trusted SMTP provider before inviting users.

## Static Pages build

With Node.js 20+, run `npm run build:pages -- /tmp/aniloop-pages`. Upload that folder's **contents** to the Pages branch root, including `.nojekyll`. The resulting app is static and does not need Python at runtime. A local static server can be used for preview; its implementation is not part of the hosted app.

Pages provides the quiz UI and catalog. Supabase provides account authentication, private game-save sync, leaderboards, friendships, rewards, profile customization, reports and rooms. Existing browser saves and custom media are left in place and are not silently migrated. Opening/ending protected video hints are disabled in this static build: hint video files must be separately licensed, blurred/trimmed and uploaded to Supabase Storage before those clues can be enabled. Audio and screenshot sources remain external registered URLs.

## Verification status

The SQL migration and cloud service tests pass against a disposable local PostgreSQL fixture. This does not verify the user's live Supabase settings, Auth email delivery, SMTP, project backup settings or production function deployment. After deploying, test signup and confirmation, login/logout, private save sync, export/deletion, friends, leaderboard, rewards and Party/Co-op with two accounts. Do not announce the service as fully operational until those remote checks pass.

## Daily Zoom (from 5 December 2026)

Dailies gain Zoom as a sixth category and are worth up to 130,000 points. Run `daily_zoom.sql` once in the
SQL Editor **before** deploying the Edge Function with Zoom; it raises the score limits of `aniloop_scores` and
`aniloop_daily_claims` from 100,000 to 130,000. Without it, a Daily above 100,000 points cannot be saved.

## Infinity season

The hosted Infinity leaderboard restarted on 5 December 2026. New signed-in rounds include Zoom and
are worth up to 130,000 points. The Edge Function grades each answer and saves the score when the round
finishes. Older scores are kept for statistics and Wrapped.

After `daily_zoom.sql`, run `infinity_season.sql` once in the Supabase SQL Editor before deploying the
Edge Function. It applies the new season cutoff to the public and friends rankings.

## Masked ranked questions

The hosted Daily, signed-in Infinity, ranked packs, Hardcore and Duels never send unanswered anime ids to the browser
(`cloud/mask.js`). Their images are served by the same function at `/functions/v1/aniloop/media/<token>`,
where the token is an encrypted request (`cloud/media.js`, key derived from `ANILOOP_DAILY_SECRET`). Images
are resized, cropped (Zoom) or blurred by wsrv.nl; AniList images are fetched by the function itself.
Openings and endings still stream from AnimeThemes, so their file names remain visible in the Network tab.

Run `app_only_delete.sql` once: AniLoop, GameLoop and ToonLoop share one login, and this makes "Delete account" remove only AniLoop data. The shared login is deleted only when no other Loop still has a profile for it.

Run `admin_loop_stats.sql` for the "All Loops" table on admin.html (player and Daily counts for every Loop in this project).
