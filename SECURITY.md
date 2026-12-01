# Security

## Reporting a vulnerability

Please report security issues privately to **dailyaniloop@gmail.com**, not in a public issue. Do not include
passwords, cookies, database contents or other players' data in your report.

## Notes for contributors

- Never commit secrets, `.env` files, databases, `.runtime/` or `.tools/`. `.gitignore` excludes them; the Supabase
  service key and API tokens live only in Supabase / GitHub secrets or local environment variables.
- Accounts use Supabase Auth (the optional local server uses scrypt password hashes and hashed session tokens).
- The Edge Function only accepts requests from the configured site origins (`ANILOOP_ALLOWED_ORIGINS`).
- The daily quiz and rooms are scored on the server. Solo modes run in the browser, so their local data is
  inspectable; do not attach prizes to them.
