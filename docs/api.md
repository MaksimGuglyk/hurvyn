# Hurvyn API v1

All paths use the Worker HTTPS origin. [Shared response and request types](../shared/api.ts) are the contract used by the site and API. No account, session cookie or browser token is required. POST requests use application/json and a maximum body of 16 KiB. Responses include JSON content type, nosniff and an explicit Cache-Control value. Writes, health, stale releases and errors use no-store.

Browser requests accept the exact ALLOWED_ORIGIN, the optional exact MIRROR_ORIGIN or http://localhost:4321. POST requires Origin. GET without Origin supports command-line health checks. OPTIONS handles preflight. An unlisted origin receives 403. CORS does not authenticate a caller.

| Method and path | Success response | Fresh cache |
| --- | --- | --- |
| GET /api/v1/health | `{"status":"ok","version":"<build SHA>"}` | None |
| GET /api/v1/release | Release object below | 600 seconds |
| GET /api/v1/packs/counts | `{"counts":{"twilight":12,"dusk-ridge":0}}` | 300 seconds |
| POST /api/v1/download-events | `{"ok":true}` | None |
| POST /api/v1/contact | `{"ok":true}` | None |

## Release data

When anonymous GitHub API requests fail with no cached release, the Worker checks the project's Pages release.json for a matching repository with an explicitly empty, non-stale catalog of app files. It never accepts app binaries or download links from this fallback.

Before the first stable Windows release, a GitHub 404 with no previous release returns `{ "repo": "MaksimGuglyk/hurvyn", "assets": [], "stale": false }`. With no GITHUB_READ_TOKEN configured, the Worker uses anonymous public GitHub reads with lower rate limits. Configure a read-only token for higher limits.

The response contains repo, tag, version, date (GitHub published_at), notes, stale and assets. Each asset has file, size in bytes, sha256 as 64 lowercase hexadecimal characters and url. The installer and portable zip come first. The Worker reads the latest public release using a server-side token, reads the public SHA256SUMS without that token, and rejects conflicting GitHub asset digests. The Pages build verifies the actual bytes. Asset downloads go straight to GitHub.

The Cache API holds a separate last-good copy for up to seven days. If the upstream fetch fails after the ten-minute entry expires, this copy returns stale=true. Cache eviction or a cold location can leave no copy. The Worker then returns 503 and the static HTML keeps the build-time release and displays the fallback notice. Counts include zeroes for catalog IDs and can lag writes by five minutes. They measure accepted clicks. The static fallback reflects GitHub's asset counts, which have a different scope.

## Download events

Send one of these JSON bodies on an actual download click.

```json
{"packId":"twilight","kind":"pack"}
```
```json
{"packId":null,"kind":"app-installer"}
```
```json
{"packId":null,"kind":"app-zip"}
```

The catalog allowlist is generated from web/packs during the Worker build. Each accepted request performs one atomic upsert. Repeated requests count separately, so the client does not retry. The site checks consent before sending and sets credentials to omit and referrer policy to no-referrer. The Worker does not check or store consent. The site requires explicit opt-in to events even for users who previously chose to view static counts. Declining prevents events and count fetches. Release metadata is independent of analytics.

## Contact

```json
{"name":"Example","email":"user@example.org","message":"Hello","turnstileToken":"<one-time response>","locale":"en"}
```

Name and message must contain non-whitespace text up to 100 and 2,000 characters respectively. Email must have a valid format and at most 254 characters. Locale is en or uk. A Turnstile token is required. The server checks its success, expected hostname and contact action before sending plain text via Resend to CONTACT_TO. The submitted email is Reply-To. The sender is the verified CONTACT_FROM. Success means Resend accepted the request. The Worker increments only a UTC daily total in D1. Turnstile processes verification and Resend processes mail delivery. Their service-level handling is separate from D1.

## Limits and errors

Each Worker isolate enforces a sliding window of 60 download events per minute and five contact attempts per hour per salted IP hash. The salt is generated in memory for that isolate. Timestamps expire at the route cutoff and unused entries are swept during traffic. Isolate restarts and different locations have independent windows. No IP address, hash, user agent, referrer, contact fields or user identifier is written to D1. Application code does not log request bodies. Check provider logging settings independently.

All application errors use this shape.

```json
{"error":{"code":"invalid_event","message":"Invalid kind or packId."}}
```

| HTTP | Code |
| --- | --- |
| 400 | invalid_event, invalid_contact |
| 403 | origin_denied, verification_failed |
| 404 | not_found |
| 413 | too_large |
| 415 | invalid_type |
| 429 | rate_limited |
| 500 | internal_error |
| 502 | provider_error |
| 503 | unavailable |

The API never returns provider errors, credentials or stack traces. A failed form submission requires a new Turnstile response.
