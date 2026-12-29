# Security and privacy audit

Scope: the original application (`server.js`, `public/`, `data/`, configuration, git history of 49 commits). Method: manual code review and `npm audit`. No tests against the live deployment. Line numbers refer to the original `server.js`, which is not part of this repository. Severity is a qualitative judgement for this application.

References: OWASP ASVS 5.0 chapters V5 (File Handling), V6 (Authentication), V7 (Session Management), OWASP Node.js Security Cheat Sheet, Cloudflare R2 presigned URL documentation.

## Controls already present

The original code was not unprotected. It already used `helmet`, a global rate limit (100 requests per minute), `timingSafeEqual` for credentials and token, HTML escaping in the frontend and presigned URLs for uploads. The findings below are about gaps in how these were applied.

No real secrets were found in the git history, only placeholders. Historical versions of `data.json` contained no messages, photos or quiz submissions. The admin username was committed in `.env.example`.

## Findings

| ID | Severity | Finding | Location | Fix |
|----|----------|---------|----------|-----|
| 01 | High | Personal data in repository and site: names, photos, event addresses, the couple's home address with a note about needing keys, developer email and photo | `public/`, `data/` | Replaced with fictional content; home address, developer page and images removed |
| 02 | High | Admin token was `SHA-256(user:password:R2 secret)`: identical at every login, never expiring, not revocable. Without R2 the secret part was the constant `local-secret`, allowing offline password guessing from a leaked token (ASVS 7.2.2, 7.3.2, 7.4.1) | 234-241 | Random server-side sessions with expiry and logout |
| 03 | High | Upload URL did not bind the size: the client declared it, then could send any amount of data. URL valid for one hour, no authentication (ASVS 5.2.1) | 482-533 | `Content-Length` and `Content-Type` signed, 5 minute TTL, size checked again before reading |
| 04 | High | Quiz anti-cheat was ineffective. The client sent `performance.now()` as start time, the server compared it with epoch time and always kept the client value. Any time could be submitted | 807-821 | Server-signed start token |
| 05 | Medium | Confirmation checked only the stored `Content-Type`, which the uploader chooses. No content inspection, rejected objects left in the bucket, any `photos/` key accepted (ASVS 5.2.2) | 536-600 | Signed ticket, magic bytes, re-encoding, delete on failure |
| 06 | Medium | A still-valid upload URL could overwrite an object after it had been validated | 515-527 | Separate upload and published prefixes |
| 07 | Medium | `/api/quiz/abandon` accepted an unauthenticated `text/plain` body: any site or script could record a zero for any guest name | 763-791 | Attempt token required |
| 08 | Medium | Login had no dedicated limit, only 100 requests per minute, with an 8 character password minimum (ASVS 6.3.1) | 126-134, 874-890 | Login limiter, 12 character minimum |
| 09 | Medium | With `CORS_ORIGIN` unset, any origin was reflected with `Access-Control-Allow-Credentials: true`. A second hand-written middleware duplicated the policy | 70-122 | Single allowlist, no credentials |
| 10 | Medium | In the documented Vercel + Render setup, pages were served by Vercel with no configuration for security headers: `helmet` only covered the API | `DEPLOYMENT.md` | Single-origin deployment as default, headers documented for split hosting |
| 11 | Medium | `npm audit` reported 3 advisories (2 high, 1 moderate), including `sharp` and `semver` | `package-lock.json` | Dependencies updated, 0 advisories |
| 12 | Low | No server-side rejection of markup in names and messages; non-string input silently coerced. No exploitable XSS was found, since the frontend escaped output | 205-223, 691-717 | Type, length and character validation |
| 13 | Low | Unlimited growth of messages and quiz submissions in a single JSON document | 701, 823 | Record caps and per-route limits |
| 14 | Low | Metadata in photos uploaded outside the browser UI (including GPS) was published as is | 536-600 | Re-encoding strips metadata |
| 15 | Low | `/api/health` disclosed storage and admin configuration and was registered before `helmet` and the rate limiter | 25-31 | Returns status only, after middleware |
| 16 | Low | Exception messages returned to clients unless `NODE_ENV=production` | 1161-1166 | Generic message |
| 17 | Low | `uncaughtException` was logged and the process kept running in an undefined state | 1173-1179 | Handler removed, the process exits |
| 18 | Low | Admin token kept in `localStorage` | `public/script.js` | `sessionStorage`, short lifetime, strict CSP |
| 19 | Low | `trust proxy` hardcoded to 1, so client IP could be spoofed when not behind a proxy | 124 | Configurable, default 0 |
| 20 | Low | Request `Host` header reflected into download URLs | 409 | Relative URLs |

## Functional defects found during the review

- The JPEG fallback for browsers without WebP encoding always failed: the URL was signed for `image/webp`.
- The default `helmet` CSP blocked the map iframe and the inline retry buttons when pages were served by Express.
- `GET /api/photos` returned an empty list with status 200 on storage errors, hiding outages.
- A comment stated HEIC would be converted on the server; no such conversion existed.

## Behaviour changes

- `R2_PUBLIC_BASE_URL` was removed: all reads use signed URLs.
- Duplicate quiz names are reported on start, not while typing.
- The quiz opening date is configurable through `QUIZ_OPENS_AT`.
- Accepted upload types are WebP and JPEG (the UI still converts other formats before upload).

## Residual risks

See also "Known Limitations" in [README.md](README.md). Other accepted trade-offs: the admin has no second factor; image confirmation passes through the server; unconfirmed objects stay under `incoming/` until a lifecycle rule removes them; Google Fonts and Maps expose visitor IPs; there is no privacy notice or retention policy. Also open: MFA for the admin (ASVS 6.3.3), antivirus scanning (ASVS 5.4.3), breached password check (ASVS 6.2.12). The Cloudflare documentation consulted does not mention enforcing a signed `Content-Length`; verify it on a real bucket. The server-side size check does not depend on it.
