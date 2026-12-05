# AniLoop

A free, non-commercial anime quiz. Guess the anime from scene screenshots, characters, openings and endings,
and find the target in **Anidle** by comparing year, studio, source, rating, genres and tags.

**Play:** https://ohemida.github.io/AniLoop

## Modes

- **Infinity:** endless rounds in six categories, including Zoom, worth up to 130,000 points. The hosted Infinity leaderboard restarted on 5 December 2026 with server-scored rounds. Correct answers extend your streak across rounds. A wrong answer or skip resets it. For Characters, naming all four earns one streak point. Account records use the default pool and are saved on the server. Guest records stay on the device.
- **Category loop:** endless rounds of a single category.
- **Daily quiz:** the same questions for signed-in players on each server, one attempt per account, on the leaderboard. From 5 December 2026 it includes Zoom as a sixth category (up to 130,000 points). The server only sends what has been unlocked, so answers and full images can't be read from the page. Resets at midnight UTC on both backends. The account streak counts consecutive Daily completions. The local server also offers device-only guest practice.
- **Archive:** replay earlier daily quizzes (from 1 December 2026) with the questions everyone got that day.
  Practice only: no leaderboard, shards or streak.
- **Ranked Duels:** challenge an accepted friend or join quick match. Both players get five identical questions with 30 seconds each. Scores and Elo ratings are calculated on the server.
- **Themed packs and Hardcore:** play five questions from a curated pack, or try five hard questions with 15 seconds each, no clues and audio-only music. Ranked challenges have their own leaderboards. Earn the Hardcore finisher badge with 30,000 points.
- **Party rooms / Co-op Infinity:** play together; in Co-op the team shares answers live.
- **My List:** import a public AniList watch list for Infinity or Category loop practice. At least 20 matching shows are required. Seasons, sequels and films are grouped with their show.
- **Achievements:** sign in to unlock milestones from verified results. Selected milestones pay a one-time Loop Shard bonus.
- **Installable app:** install AniLoop from your browser. The app shell and catalogue load offline. Opt into Daily reminders in Account settings.
- **Shop:** frames, titles, name colours, banners, effects and themes bought with Loop Shards from daily play.

## Categories and scoring

A round is worth up to 100,000 points. Dailies from 5 December 2026 and Infinity rounds add Zoom, for up to 130,000.

| Category    | Questions                     | Scoring                                          |
| ----------- | ----------------------------- | ------------------------------------------------ |
| Screenshots | Easy, Medium, Hard            | 10,000 each; each of three clues costs 2,500     |
| Characters  | Three sets of four characters | 2,000 per name plus 500 per anime                |
| Openings    | Easy, Medium, Hard            | 5,000 each; the video clue costs 2,500           |
| Endings     | Easy, Medium, Hard            | 5,000 each; the video and cover clue cost 2,500  |
| Anidle      | Up to 22 guesses              | 10,000 on guesses 1–3, then minus 500 per guess  |
| Zoom        | Easy, Medium, Hard            | 10,000 each; each of three zoom-outs costs 2,500 |

Seasons, sequels, films and recaps of a show count as one anime: any of their titles is accepted.

## Anime data

The default pool (`data/pool.json`, browser copy `data/pool-lite.json`) is built only from open APIs by
`scripts/build_open_pool.mjs`:

- [AniList](https://anilist.co/) — anime selection by popularity, titles, details, covers and characters
- [AnimeThemes](https://animethemes.moe/) — openings and endings (video and audio)
- [TMDB](https://www.themoviedb.org/) — scene stills (needs a `TMDB_API_KEY` environment variable when building)

```bash
node scripts/build_open_pool.mjs          # fetch (cached in .runtime/pool-build/) and assemble data/pool.open.json
cp data/pool.open.json data/pool.json && node scripts/split_pool.mjs
```

Media is loaded from the providers' servers while playing. All anime, characters, music and images belong to their
respective rights holders. AniLoop is not affiliated with AniList, AnimeThemes or TMDB. This product uses the TMDB
API but is not endorsed or certified by TMDB.

## Architecture

- **Client:** static files (`index.html`, `app.js`, `assets/`, `styles.css`) served by GitHub Pages.
- **Backend:** Supabase Auth, PostgreSQL and one Edge Function (`supabase/functions/aniloop`, shared logic in
  `cloud/`) for accounts, the daily quiz, leaderboards, friends, rewards, rooms and the archive.
  Setup: [supabase/README.md](supabase/README.md). Deploy it with the **Deploy AniLoop Supabase function**
  workflow after changing `cloud/`, `supabase/` or the pool.
- **Local server (optional):** `server.py` runs everything locally with SQLite instead of Supabase.

## Run locally

```bash
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
python -m pip install -r requirements.txt
python server.py                                    # http://localhost:8097
```

For Daily reminders, set `ANILOOP_VAPID_PUBLIC_KEY` and `ANILOOP_VAPID_PRIVATE_KEY` before starting the server.
Use the unpadded base64url P-256 keys produced by the Web Push library. The local server checks for pending
notifications every 15 minutes while it is running.

## Checks

```bash
node --test tests/*.test.js
python -m unittest discover -s tests -p 'test_*.py'
```

After changing any `.js` or `.css` file, run `node scripts/stamp_assets.mjs`: it gives every script and stylesheet a
content hash in `index.html` / `admin.html`, so browsers never mix old and new files.

## Privacy and security

No ads, analytics or tracking cookies; only strictly necessary browser storage. Details are on the site's privacy,
cookies, terms and legal pages. Report security issues privately as described in [SECURITY.md](SECURITY.md).
