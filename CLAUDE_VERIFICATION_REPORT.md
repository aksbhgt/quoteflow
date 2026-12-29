# QuoteFlow verification report (2026-12-29)

Environment: Linux cloud container, Node 22.24.0, Python 3.13.18. No production credentials.

| Command | Result |
|---|---|
| `npm ci` | pass |
| `npm audit --omit=dev` | 0 vulnerabilities |
| `npx tsc --noEmit` | pass |
| `npm run lint` | pass |
| `npx jest` | 32 suites, 472 tests pass |
| `cd backend && python -m pytest -q` | 105 pass, 13 skipped (opt-in real MongoDB), 1 Starlette deprecation warning |
| `CI=1 npx expo export -p web` (fake `EXPO_PUBLIC_*` values) | pass |

Before source changes (after lockfile repair): 3 TypeScript errors, 2 Jest failures, pytest 101 pass. The original `npm ci` failed.

Browser checks used a copy with stubbed auth and data at 390, 1280 and 320 px: no page errors or horizontal overflow. The sliding tab underline was restored afterwards; see `QUOTEFLOW_FINAL_RELEASE_REPORT.md`. The sign-in screen was not screenshotted. A 30-item sample invoice PDF was rendered and paginated correctly.

Secret scan (private keys, Google API keys, credentialed MongoDB URIs): no real secrets found. `.env.example` files hold placeholders.

## Not verified
- Live Firebase, MongoDB Atlas, Render, Cloudflare or the production site.
- Real MongoDB transaction tests.
- Android and iOS builds.
- `npx expo install --check` (Expo API unreachable from this environment).
- Firebase 13.5.1 subpackages declare Node 24.12+. Node 22 gives `EBADENGINE` warnings; use Node 24 where possible.

## Owner decisions before release
1. **Invoice finalisation.** Older docs and in-app text say "drafts only", but the server finalises, numbers and cancels invoices. Confirm this is intended and have a CA review it.
2. **Deleting cancelled invoices** is allowed (now audited). Confirm this is acceptable for your records.
3. **Render rate limiting.** The limiter may see the proxy IP, putting all users in one 60/min unauthenticated bucket. Verify. Do not simply trust the first `X-Forwarded-For` value, which clients can spoof.
4. **CORS.** The `ALLOWED_ORIGINS` example omits `https://www.quotefloww.tech`. Check the production value.

## Known limitations, not changed
- PDFs replace non-Latin text (for example Hindi) with spaces.
- Quotation PDFs use the current business profile, not a saved copy.
- `/explore` is a leftover Expo starter page.
- List endpoints are unpaginated; indexes are created per request; the ID token is force-refreshed on every API call.
- An edit form left open while the record changes elsewhere can still overwrite it.
- Stale Supabase comments remain in a few source headers.
