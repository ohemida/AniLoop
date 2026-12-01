# Public launch checklist

AniLoop is a non-commercial hobby project: a static client on GitHub Pages with a Supabase backend
(Auth, PostgreSQL and one Edge Function). This list tracks what to verify before promoting it widely.

## In place

- Privacy, cookies & storage, terms of use and legal/contact pages, linked from registration.
- No advertising, analytics, tracking cookies, remote fonts or newsletters. Only strictly necessary browser
  storage; an informational storage notice instead of a consent wall.
- Hashed passwords (Supabase Auth), origin checks, throttling, CSP and restrictive security headers.
- Account data export and account deletion; deletion removes the account's server records.
- Adults-only registration (18+ self-declaration). Profile pictures are checked by a safety filter or held for
  manual review before other players can see them.
- The default anime pool is built from open APIs only (`scripts/build_open_pool.mjs`): AniList, AnimeThemes and
  TMDB, with attribution on the legal page.

## Before wider promotion

1. **Media rights:** screenshots, character art, covers and opening/ending clips belong to their rights holders.
   They are loaded from the providers' servers and credited, but credit is not a licence. A removal contact is
   published on the legal page; act on requests promptly.
2. **Provider terms:** keep within the AniList, AnimeThemes and TMDB API terms (non-commercial use, attribution,
   rate limits). Commercial use or monetisation needs separate permission.
3. **Data protection:** keep the privacy page in sync with the deployed features (processors, storage, retention).
4. **Operations:** secrets stay outside Git (Supabase secrets, local `TMDB_API_KEY`); keep the mailbox secured with
   two-factor authentication; review retention via `PRIVACY_OPERATIONS.md`.
5. **Final check:** test the live site with test accounts after each larger change.

Local code changes cannot establish legal compliance. Seek advice before monetising or a large public launch.
