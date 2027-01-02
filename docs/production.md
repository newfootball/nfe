# Start production image and runtime (Refs #64)

Production artefact of the app for the Coolify server `nfe-production`
(Traefik terminates TLS for `https://nfe-foot.com` and `https://www.nfe-foot.com`).
This document covers the image, the runtime contract and the Coolify settings.
Operations live in [start-release-runbook.md](start-release-runbook.md).

## Artefact

| Item | Value |
| --- | --- |
| Dockerfile | `Dockerfile` (multi-stage, `oven/bun:1.3.14-slim` build, `oven/bun:1.3.14-alpine` runtime) |
| Build context | repository root (`docker build .`); `.dockerignore` is an allowlist |
| Why the root | Start imports `components/ui/button.tsx`, `src/lib/utils.ts`, `messages/*.json`, `app/globals.css`, `public/` |
| Installs | `bun install --frozen-lockfile --ignore-scripts` at the repository root; production dependencies only in the runtime image |
| Runtime contents | `/app/dist` (client + SSR bundles), `/app/node_modules` (production), `/app/server` (entry), `/app/package.json` |
| Not in the image | sources, tests, Playwright, lockfile of the root app, any `.env` file |
| User / port | `bun` (uid 1000) / `3000` (`PORT`), bound to `0.0.0.0` (`HOST`) |
| Extra packages | `ffmpeg`/`ffprobe` (media processing spawns them), `curl` (container health check), CA certificates |
| Entry | `bun server/production.ts`  |
| Bundle guard | `bun run check:client` runs inside the build with `NFE_PRIVATE_BUNDLE_CANARY` set: any server-only variable name or the canary value in `dist/client` fails the build |

`server.ts` stays the loopback runner of the local synthetic runtime
(port 3501, `/_local/*` health). Production uses `server/production.ts` only.

Local commands (from the repository root, Docker required):

```sh
bun run image:build     # docker build --file Dockerfile --tag nfe-start:local ../..
bun run image:smoke     # scripts/image-smoke.sh nfe-start:local
```

## Runtime behaviour

| Path / event | Behaviour |
| --- | --- |
| `GET /healthz` | liveness, `200 {"status":"ok"}`; `503 {"status":"draining"}` after SIGTERM. Never touches a dependency. |
| `GET /readyz` | readiness, `200` when the keyless Appwrite route `GET {START_APPWRITE_ENDPOINT}/health/version` answers; `503 {"status":"unavailable","checks":{"appwrite":"unavailable"}}` otherwise. 3 s timeout, 5 s cache, one in-flight probe. |
| Hashed assets `/assets/*` | `Cache-Control: public, max-age=31536000, immutable` |
| Other static files | `Cache-Control: public, max-age=3600, must-revalidate`; dotfiles and traversal never resolve |
| Forwarded headers | `X-Forwarded-Proto` and `X-Forwarded-Host` (first value, validated) rebuild the public URL when `START_TRUST_PROXY` is not `false`. The app only ever runs behind Traefik, so the default is `true`. |
| Alias hosts | any host different from `START_APP_ORIGIN` gets `308` to the canonical origin (`www.nfe-foot.com` → `nfe-foot.com`); non-idempotent methods get `421`. Health paths are exempt. The `__Host-nfe-session` cookie requires one canonical https origin. |
| SIGTERM / SIGINT | `/healthz` turns `503`, new requests get `503`; in-flight requests and the running consumer tick drain for up to 8 s (consumer budget 6 s), pending GlitchTip events are flushed in the remaining budget, then open connections are closed and the process exits `0`. This stays under Docker's default 10 s stop timeout; Coolify is set to a 30 s stop grace. |
| Background consumer | every 5 s the process runs account deletions and the notification outbox in-process (`server/consumer.ts`); it logs `consumer` only when there was work and `consumer_failed` with an error name only |
| Media reclaim | the same consumer reclaims abandoned media hourly, first on the tick after boot: assets with no live lease and untouched for 24 h, never media a post names (attached, or an imported original kept beside it), an attached avatar only once it is no longer the profile image. The row becomes `CANCELLED` in a transaction fenced on its owner's account, like the requests that publish it, then its B2 uploads and versions are deleted; a failed cleanup is retried by the purge step of every tick, which never queues or empties a row that carries a post. Assets of a suspended or deleting account are skipped until it is active again. A run takes at most 10 unattached assets and 50 attached avatars, each set walked by id; it comes back after 60 s until both walks have reached their end. Each run logs one `consumer` line with `reclaim: {scanned, reclaimed, skipped, failed}` (or `{error}`), even when all are zero. `scripts/media-recover.ts` applies the same rules to one asset by hand |
| Notification outbox | a failed delivery is retried with capped exponential backoff and ±20 % jitter (2 s doubling up to 5 min); after 12 attempts (about 23 min, at least 18 min) the event becomes `FAILED` and needs operator recovery |
| Errors | handler failures log `request_failed method=… path=…` only and return `500`; no error object, body or header is serialized in logs; with `START_GLITCHTIP_DSN` the scrubbed error also goes to GlitchTip |
| Logs | one `listening host= port= origin= appwrite=<host> trustProxy=` line at boot; configuration values are never printed |
| Metrics | every 60 s one `metrics` JSON line (requests, status classes, p50/p95/p99, inflight, RSS, heap, `/tmp` free, `notificationsPending`, `notificationsFailed`); each breached threshold logs `threshold_breached alert=<name>` (see the runbook) |

## Environment variables

Validation runs before the server listens (`server/env.ts`). On failure
the process exits `1` and prints variable **names** only, grouped as `missing`,
`invalid` and `forbidden in production`. Values never appear in logs or responses.

Scope: `server` = read by the Bun process only; `client` = inlined by Vite at build time.
Example values are placeholders.

| Name | Scope | Required | Example | Used by |
| --- | --- | --- | --- | --- |
| `START_APP_ORIGIN` | server | yes | `https://nfe-foot.com` | `auth-context.server.ts` (canonical origin, secure cookies); `server/production.ts` (alias redirect) |
| `START_APPWRITE_ENDPOINT` | server | yes | `https://appwrite.nfe-foot.com/v1` | every Appwrite client, readiness probe |
| `START_APPWRITE_PROJECT` | server | yes | `nfe` | every Appwrite client |
| `START_APPWRITE_DATABASE` | server | yes | `nfe` | every `*.server.ts` module reading collections |
| `START_APPWRITE_SESSION_KEY` | server | yes | `<api key: sessions>` | `auth-context.server.ts`, `feed.server.ts`, `media-db.server.ts` |
| `START_APPWRITE_FEED_READER_KEY` | server | yes | `<api key>` | `feed.server.ts`, `messaging.server.ts`, `post-text.server.ts`, `interactions.server.ts` |
| `START_APPWRITE_PROFILE_WRITER_KEY` | server | yes | `<api key>` | `profile.server.ts`, `feed.server.ts`, `messaging.server.ts`, `media-db.server.ts`, `post-text.server.ts` |
| `START_APPWRITE_FOLLOW_WRITER_KEY` | server | yes | `<api key>` | `follow.server.ts`, `messaging.server.ts` |
| `START_APPWRITE_INTERACTION_WRITER_KEY` | server | yes | `<api key>` | `interactions.server.ts` |
| `START_APPWRITE_POST_TEXT_WRITER_KEY` | server | yes | `<api key>` | `post-text.server.ts`, `messaging.server.ts` |
| `START_APPWRITE_MESSAGING_WRITER_KEY` | server | yes | `<api key>` | `messaging.server.ts` |
| `START_APPWRITE_MODERATION_READER_KEY` | server | yes | `<api key>` | `moderation.server.ts` |
| `START_APPWRITE_MODERATION_WRITER_KEY` | server | yes | `<api key>` | `moderation.server.ts` |
| `START_APPWRITE_NOTIFICATION_WRITER_KEY` | server | yes | `<api key>` | `notification-outbox.server.ts` |
| `START_APPWRITE_LIFECYCLE_WRITER_KEY` | server | yes | `<api key>` | `post-lifecycle-db.server.ts` |
| `START_APPWRITE_ACCOUNT_LIFECYCLE_WRITER_KEY` | server | yes | `<api key>` | `account-deletion.server.ts`, `account-lifecycle-anchor.server.ts`, `recovery.server.ts` (session revocation after a reset) |
| `START_APPWRITE_MEDIA_READER_KEY` | server | yes | `<api key>` | `media-db.server.ts` |
| `START_APPWRITE_MEDIA_WRITER_KEY` | server | yes | `<api key>` | `media-db.server.ts` |
| `START_APPWRITE_BLOG_WRITER_KEY` | server | no (blog webhook off) | `<api key: rows.read, rows.write>` | `blog-webhook.server.ts` |
| `START_PUSHRANK_WEBHOOK_SECRET` | server | no (blog webhook off) | `<secret set in PushRank>` | `blog-webhook.server.ts` (signature of PushRank deliveries) |
| `B2_APPLICATION_KEY_ID` | server | yes | `0031234567890000000000001` | `media-storage.server.ts` (S3 client, presigned URLs) |
| `B2_APPLICATION_KEY` | server | yes | `<application key>` | `media-storage.server.ts` |
| `B2_BUCKET_NAME` | server | yes | `nfe-media` | `media-storage.server.ts` |
| `B2_REGION` | server | yes | `eu-central-003` | `media-storage.server.ts` |
| `B2_ENDPOINT` | server | yes | `https://s3.eu-central-003.backblazeb2.com` | `media-storage.server.ts`; must match `B2_REGION` |
| `START_MEDIA_PREFIX` | server | yes | `media/` | `media-storage.server.ts` (object key prefix, must end with `/`) |
| `START_HIDDEN_ACCOUNT_IDS` | server | no (empty) | `<smoke user id>` | `listing-visibility.server.ts` (comma-separated Appwrite user ids kept out of the feed, explore, home, directories, scouting and sitemap; their profile and posts still open by URL; a malformed value refuses to boot) |
| `START_OAUTH_REDIS_URL` | server | yes | `rediss://redis:6379` | `oauth-state.server.ts` (shared rate limits for password sign-in, sign-up per client IP, recovery and Google; `rediss:` only, sign-in and sign-up fail closed without it) |
| `START_GOOGLE_ENABLED` | server | no (`false`) | `true` | `oauth.server.ts` |
| `START_GOOGLE_CLIENT_ID` | server | if Google enabled | `<client id>.apps.googleusercontent.com` | `oauth.server.ts` |
| `START_GOOGLE_CLIENT_SECRET` | server | if Google enabled | `<client secret>` | `oauth.server.ts` |
| `START_OAUTH_BROKER_KEY` | server | if Google enabled | `<api key: users.read, sessions.write>` | `oauth.server.ts` |
| `START_OAUTH_PROVISIONER_KEY` | server | if Google enabled | `<api key: users.write, rows.read, rows.write>` | `oauth-identity.server.ts` |
| `START_RECOVERY_INVALIDATION_CONFIRMED` | server | no | `2.6.2` | `recovery.server.ts` (must equal the deployed Appwrite version to enable recovery invalidation) |
| `START_TRUST_PROXY` | server | no (`true`) | `true` | `server/production.ts` |
| `PORT` | server | no (`3000`) | `3000` | `server/production.ts` |
| `HOST` | server | no (`0.0.0.0`) | `0.0.0.0` | `server/production.ts` |
| `NODE_ENV` | server | no (`production`, set by the image) | `production` | `env.server.ts` |
| `START_MEDIA_MAX_VIDEO_BYTES`, `START_MEDIA_MAX_IMAGE_BYTES`, `START_MEDIA_READ_TTL_SECONDS`, `START_MEDIA_MAX_DURATION`, `START_MEDIA_PROCESS_TIMEOUT_MS` | server | no | see `media-storage.server.ts` defaults | media limits |
| `START_CONTACT_SMTP_USER`, `START_CONTACT_SMTP_PASSWORD` | server | no | unset: the contact form is hidden, only the email address shows | SMTP account of the contact form (Gmail address + [app password](https://myaccount.google.com/apppasswords)) |
| `START_CONTACT_SMTP_HOST`, `START_CONTACT_SMTP_PORT`, `START_CONTACT_TO` | server | no | `smtp.gmail.com`, `465`, the SMTP user | contact form relay and recipient inbox |
| `START_TURNSTILE_SITE_KEY`, `START_TURNSTILE_SECRET_KEY` | server | no | unset: no Turnstile challenge, the other bot checks still apply | Cloudflare Turnstile widget on the contact form (create it for `nfe-foot.com` in the Cloudflare dashboard) |
| `VITE_APP_NAME` | client (build time) | no | `NFE` | `env-public.ts`, `routes/$locale.tsx`; inlined by Vite, never a secret |
| `START_GLITCHTIP_DSN` | server | no (reporting off) | `https://<key>@glitchtip.example.com/<project id>` | `server/production.ts` → `server/glitchtip.ts` (server errors and alerts); malformed value fails boot |
| `START_GLITCHTIP_ENVIRONMENT` | server | no (`production`) | `staging` | GlitchTip environment of server events |
| `START_RELEASE` | server | no | `3f2a9c1` (commit sha, Coolify `SOURCE_COMMIT`) | GlitchTip release of server events |
| `VITE_GLITCHTIP_DSN` | client (build time, Docker `ARG`) and runtime | no (reporting off) | `https://<key>@glitchtip.example.com/<project id>` | `lib/error-tracking.ts`; public by design (it only allows sending events), use a separate browser project. Also set at runtime so its host is allowed in the CSP `connect-src` |
| `VITE_GLITCHTIP_ENVIRONMENT` | client (build time, Docker `ARG`) | no (`production`) | `staging` | GlitchTip environment of browser events |
| `VITE_RELEASE` | client (build time, Docker `ARG`) | no | `3f2a9c1` | GlitchTip release of browser events; set it to the same value as `START_RELEASE` |

Refused in production (boot fails if set): `START_LOCAL_RUNTIME`, `START_FEED_TRACE`,
`START_LIFECYCLE_SYNTHETIC_PROJECT`, `START_LIFECYCLE_SYNTHETIC_PREFIX`,
`START_LIFECYCLE_FAILURE_POINT`, `START_ACCOUNT_DELETION_SYNTHETIC_PROJECT`,
`START_ACCOUNT_DELETION_FAILURE_POINT`, and `START_AUTH_ALLOW_HTTP_LOOPBACK=true`.
Every `START_APPWRITE_*_KEY` must carry a distinct value (the modules refuse shared keys).
`START_OAUTH_BROKER_KEY` and `START_OAUTH_PROVISIONER_KEY` must differ from each other and
from every `START_APPWRITE_*_KEY`; boot fails otherwise and Google stays unavailable.
`START_OAUTH_REGISTRY_PATH` is no longer read: remove it once the import below is done.
Start does not read Resend/SMTP variables. In-app notifications are delivered by the consumer
running inside the same process; no extra container or variable is needed.

## Sign-up rate limits

Appwrite caps account creation at 10 per hour per IP (abuse limit). Requests made from the
app server all carry the server's address, so a sign-up sent without an API key would share
one budget between every visitor: after 10 accounts in an hour, sign-up fails for everyone.

| Path | Appwrite call | IP Appwrite sees | Appwrite abuse limit |
| --- | --- | --- | --- |
| Password sign-up | `account.create` with `START_APPWRITE_SESSION_KEY` | app server | skipped (API key) |
| Password sign-in | `account.createEmailPasswordSession` with the same key | app server | skipped (API key) |
| Google sign-up | `users.create` with `START_OAUTH_PROVISIONER_KEY` | app server | skipped (API key) |

Chosen approach: the app creates accounts through the account endpoint with the
`sessions.write` key (Appwrite account policies still apply: password length, dictionary,
personal data, user limit) and applies its own limits in Redis (`START_OAUTH_REDIS_URL`):

- 30 password sign-ups per hour per client IP (`signup-source`). The client IP is the last
  `X-Forwarded-For` value, the one Traefik appends; earlier values are client-supplied and
  ignored. With `START_TRUST_PROXY=false` every request counts as one source (`direct`).
- The password sign-in ceilings also apply to the sign-up request (100 per minute site-wide,
  5 per 15 minutes per email).
- Google sign-up is bounded by the Google start ceiling (40 per minute site-wide).
- When the per-IP window is full, the form shows "Trop d'inscriptions depuis ce réseau.
  Réessayez dans une heure." / "Too many sign-ups from this network. Try again in an hour."
  A missing or unreachable Redis refuses sign-up ("Service indisponible").

A club or school registering more than 30 players in an hour from one network waits for the
next window. Check after deploy: create more than 10 accounts within an hour (for example
test accounts, deleted afterwards); none fails, and Appwrite console → Auth → a new user's
session shows the IP Appwrite recorded (the app server's).

## Error tracking and alerts (GlitchTip)

Reporting uses the Sentry SDKs (`@sentry/bun`, `@sentry/browser`) against GlitchTip. Each side
is off until its DSN is set: without `START_GLITCHTIP_DSN` the server never loads the SDK, and
without `VITE_GLITCHTIP_DSN` at build time the browser never downloads the SDK chunk.

| Source | What is sent |
| --- | --- |
| Boundary failures (`boundary_failure` log line) | the error with tags `module`, `request_id` |
| Handler failures (`request_failed`, `500`) and Bun server errors | the error with tags `module=server`, `request_id`, `path` |
| Uncaught exceptions / unhandled rejections (server) | the error |
| Browser `error` / `unhandledrejection` | the error with its stack and the document `request_id` (`<meta name="nfe-request-id">`) |
| `RouteError` (root `errorComponent`) | the error it renders, tag `boundary=route` |
| `threshold_breached` | a `warning` message `threshold_breached: <alert>`, tag `alert`, one issue per alert name |
| `consumer_failed` | an `error` message `consumer_failed`, tag `alert` |

Every event carries `release` and `environment`. PII never leaves the app: the SDKs run with
user, cookie, header, body, query-string and frame-variable collection off, no breadcrumbs and
no request integration, and `server/scrub.ts` (`beforeSend`) drops `user`, keeps only the method
and the query-free URL of `request`, removes sensitive keys (cookie, authorization, token,
session, email, password…) and redacts emails, bearer tokens and long secrets from messages.
The JSON log lines on stdout stay unchanged.

How an alert reaches a human:

1. Create two GlitchTip projects (`nfe-start-server`, `nfe-start-browser`); set the server DSN
   as `START_GLITCHTIP_DSN` (runtime) and the browser DSN as the `VITE_GLITCHTIP_DSN` build
   argument, then redeploy.
2. In the server project, add an alert rule "new issue" (and "issue seen again" for
   regressions) sending to the on-call email or webhook. `threshold_breached` and
   `consumer_failed` arrive as issues, so they page through the same rule.
3. Uptime Kuma keeps watching `GET /readyz` and `GET /healthz`: it covers the case where the
   process is down and cannot report anything itself.

Until a DSN is configured, alerts remain stdout lines in the Coolify logs only.

## Coolify setup (manual, not done by this PR)

1. Project `nfe` → environment `production` → **New resource → Application → Public/GitHub repository**.
2. Repository `newfootball/nfe-webapp`, branch `main` (or a release tag), **Build pack: Dockerfile**.
3. **Base directory** `/`, **Dockerfile location** `/Dockerfile`. Leave the build context at the base directory: the Dockerfile needs the repository root.
4. **Ports exposes** `3000`. No ports mapping (Traefik routes to the container network).
5. **Domains** `https://nfe-foot.com,https://www.nfe-foot.com`. Keep Coolify's automatic Traefik labels; the app redirects `www` to the apex itself.
6. **Stop grace period**: set **Advanced → Stop grace period** (Docker `stop_grace_period`) to **30 s**. The app exits within 8 s of SIGTERM, so it also fits Docker's 10 s default, but the margin keeps a slow drain from ending in SIGKILL.
7. **Health check**: path `/healthz`, port `3000`, scheme `http`, interval 30 s, timeout 5 s, retries 3, start period 20 s (the image already declares the same `HEALTHCHECK`). Do not use `/readyz` for liveness: an Appwrite outage must not restart the app.
8. **Environment variables**: every row above marked required, with `START_APP_ORIGIN=https://nfe-foot.com` and `START_APPWRITE_ENDPOINT=https://appwrite.nfe-foot.com/v1`. Mark keys as *Is build variable?* = **no**; nothing from this table is needed at build time.
9. Build variables: none required. `NFE_PRIVATE_BUNDLE_CANARY` may be overridden as a build argument; it must never hold a real secret.
10. Deploy. Boot fails fast with the list of missing names if a variable is forgotten; read the deployment log and complete the configuration.
11. After the first deploy, check `https://nfe-foot.com/healthz` (200), `https://nfe-foot.com/readyz` (200 once Appwrite is reachable) and `https://www.nfe-foot.com/fr` (308 → apex).

## Google identities (sign-up, link, unlink)

Google identities live in the Appwrite tables `oauth_identities` (one row per account,
row id = user id, unique on `subject` and on `userId`) and `oauth_identity_events`
(audit: `signup`, `link`, `unlink`, `import`; actor, account, time, subject digest).
The file registry is retired. The app fails closed: without the provisioner key, the
tables or a readable mapping, Google sign-in, sign-up and linking are refused.

Operator steps, in this order, **before** deploying an image that contains this change
(otherwise set `START_GOOGLE_ENABLED=false` until they are done):

1. Appwrite console → API keys → create the provisioner key with the scopes
   `users.write`, `rows.read`, `rows.write` and nothing else. Keep the broker key at
   `users.read`, `sessions.write`. Appwrite has no per-table scope: this key can
   technically write any row, so it is given to the Start server only.
2. Apply the schema with a temporary key (`tables.read`, `tables.write`, `columns.read`,
   `columns.write`, `indexes.read`, `indexes.write`, `rows.read`, `rows.write`), from a
   checkout with `bun install` done at the root and in `tools/appwrite-schema`:

   ```sh
   START_APPWRITE_ENDPOINT=https://appwrite.nfe-foot.com/v1 START_APPWRITE_PROJECT=<project> \
   START_APPWRITE_DATABASE=<database> NFE_OAUTH_SCHEMA_KEY=<temporary key> \
     bun run oauth:identity provision
   ```

   It is additive and idempotent, and requires the `account-lifecycle-v1` schema marker.
   Delete the temporary key afterwards.
3. Import the existing registry. Copy the production registry file to the workstation
   (mode `0600`), then run a dry run, the import and the check. Only counts are printed:

   ```sh
   export START_APPWRITE_ENDPOINT=... START_APPWRITE_PROJECT=... START_APPWRITE_DATABASE=...
   export START_OAUTH_PROVISIONER_KEY=<provisioner key>
   export START_OAUTH_BROKER_KEY=<broker key>                    # read-only account check
   bun run oauth:identity import ./oauth-registry.json           # dry run
   bun run oauth:identity import ./oauth-registry.json --apply
   bun run oauth:identity verify ./oauth-registry.json           # exit 0 = all present
   ```

   A conflict (a subject or an account already stored with another mapping) stops the
   import before the first write; resolve it by hand, never by overwriting. Re-running
   is safe. Delete the local copy of the registry once `verify` passes.

   The dry run also counts `unknownUsers`: registry entries whose account no longer
   exists. The provisioner key cannot read accounts, so this check reads them with the
   broker key (`users.read`); no key gains a scope. Any unknown account stops the import
   before the first write (exit 1). Manual cleanup: `bun run oauth:identity unknown
   ./oauth-registry.json` prints those account ids (ids only, never a subject); remove
   the matching entries from the local copy of the registry, then run the dry run again.
   A subject that is not 1 to 255 visible ASCII characters makes the whole file invalid.
4. Coolify → environment variables: add `START_OAUTH_PROVISIONER_KEY`, remove
   `START_OAUTH_REGISTRY_PATH` (and the mounted registry file), then deploy.
5. Check: an imported account signs in with Google; `/sign-up` → Google creates an
   account and lands on the onboarding; link and unlink work from the security settings.

Behaviour to know:

- Sign-in never creates or links anything. Sign-up refuses an email that already has an
  account (no session, notice on the sign-in page); linking is always done by the
  signed-in owner from the security settings.
- Linking asks for the account password again before Google opens (5 attempts per
  account per 15 minutes, one generic error, nothing logged). The check opens a password
  session and deletes it at once; if the project sends session alert emails, the user
  receives one. An account without a password cannot link: it already signs in with
  Google.
- Unlink is refused while the account has no password. A Google-only account first sets
  one through the reset email.
- A sign-up whose identity write fails removes the account it created (three attempts).
  If that is impossible too, the server logs `{"oauth":"signup-orphan"}` with no
  identifier: the account exists with neither password nor Google identity. Its owner
  recovers it through the reset email (set a password, sign in, link Google). To list
  such accounts: `bun run oauth:identity orphans` (counts) or `orphans --ids` (account
  ids), with the same two keys as the import. Check each one before deleting it by hand.
- Google start is capped at 40 per minute site-wide, inside the shared 100 per minute
  ceiling. Per-client throttling, if needed, is configured on the proxy.
- Deleting an account erases its identity row and its audit rows.
- OAuth flows started on the previous image fail once at deploy; the user starts again.
- Rollback to an image that reads the file registry needs `START_OAUTH_REGISTRY_PATH`
  and the file back; accounts created or linked meanwhile are not in that file.

## Notifications v2 (moderation outcomes, preferences)

The `notification-v2` schema extends the `type` enum of `notifications_v1` and
`notification_outbox_v1` with `POST_REJECTED`, `POST_RESTORED` and `REPORT_REVIEWED`, and
adds `notification_preferences_v1` (one row per account, row id = user id, readable by its
owner only, written by the Start server with the notification writer key).

The order with the deploy does not matter. Until the `notification-v2` marker exists,
moderation decisions stage no notification and every type stays enabled; the
preferences section of `/notifications` shows "coming soon".

1. Apply the schema with a temporary key (`tables.read`, `tables.write`, `columns.read`,
   `columns.write`, `indexes.read`, `indexes.write`, `rows.read`, `rows.write`), from a
   checkout with `bun install` done at the root and in `tools/appwrite-schema`:

   ```sh
   START_APPWRITE_ENDPOINT=https://appwrite.nfe-foot.com/v1 START_APPWRITE_PROJECT=<project> \
   START_APPWRITE_DATABASE=<database> NFE_NOTIFICATION_SCHEMA_KEY=<temporary key> \
     bun run notification:schema
   ```

   It is additive and idempotent, and requires the `notification-v1` schema marker.
   Delete the temporary key afterwards. No new environment variable is needed.
2. Check: an admin rejects a post → its author sees "Your post was removed by
   moderation"; a handled report notifies the reporter; muting "Likes" in
   `/notifications` → Preferences stops new like notifications.

## Notifications v3 (Web Push, push preferences)

`notification-v3` adds two tables, both written by the Start server with the notification
writer key: `notification_push_preferences_v1` (per-type push mutes, readable by its owner)
and `push_subscriptions_v1` (browser push endpoints and keys, no client permission at all).
It requires the `notification-v2` marker. The outbox consumer pushes after the in-app
notification is acknowledged; a push failure never retries the outbox event. Push services
answering 404/410 make the subscription row disappear. At most 10 devices per account;
the oldest are pruned. Payloads carry the notification type and actor name, never message
content. Moderation decisions are always pushed; a type muted in-app is never pushed.

Push stays off (settings show "coming soon") until both the marker and the three variables
exist, so the order with the deploy does not matter.

1. Generate a VAPID key pair once, store it as runtime secrets, and never rotate it casually
   (rotation silently invalidates every existing subscription until members re-enable push):

   ```sh
   bun run push:keys
   ```

   Set `START_WEB_PUSH_PUBLIC_KEY`, `START_WEB_PUSH_PRIVATE_KEY` and
   `START_WEB_PUSH_SUBJECT` (`mailto:` address or `https:` URL of the operator). The server
   refuses to boot when only some are set or the pair does not match. The private key and
   subject are forbidden in the client bundle.
2. Apply the schema exactly as for v2 (`bun run notification:schema`, same temporary key
   scopes); it applies v2 then v3, both idempotent.
3. Check: Profile → Account security → Notifications → "Turn on for this device",
   accept the browser prompt, have another account like a post → a system notification
   opens `/<locale>/notifications`; unchecking "Likes" in the Push column stops it.

## Geolocated cities (autocomplete, scouting)

Profiles store a geolocated city (`cityId` = OSM id, `cityCountry`, `cityLocation` point
`[lon, lat]`) next to the free-text `localisation`. City suggestions come from Photon
(OpenStreetMap) through a server proxy only: the browser never calls it. The proxy caches
answers 24 h and caps itself at 20 upstream calls per 10 s. Optional `START_PHOTON_URL`
points to a self-hosted Photon (https only); default `https://photon.komoot.io`.

Operator steps, **before** deploying an image that contains this change:

1. Apply the additive `geo-v1` schema with a temporary key (`tables.read`, `tables.write`,
   `columns.read`, `columns.write`, `indexes.read`, `indexes.write`, `rows.read`,
   `rows.write`); it requires the `home-v1` marker and is idempotent:

   ```sh
   export START_APPWRITE_ENDPOINT=... START_APPWRITE_PROJECT=... START_APPWRITE_DATABASE=...
   NFE_GEO_SCHEMA_KEY=<temporary key> bun run geo:backfill provision
   ```

2. Geocode existing cities once (key with `rows.read`, `rows.write`). Only counts are
   printed; Photon is called about once per second per distinct city text:

   ```sh
   NFE_GEO_BACKFILL_KEY=<temporary key> bun run geo:backfill run          # dry run
   NFE_GEO_BACKFILL_KEY=<temporary key> bun run geo:backfill run --apply
   ```

   `localisation` is never changed. Unresolved profiles keep their text and the profile
   form asks them to pick the city from the list. Re-running is safe. Delete the keys.

The `/scouting` page (city + radius + position) is reserved to **verified** RECRUITER and
CLUB profiles and admins; the server checks it on every request. It lists only players open to
opportunities (`isOpen`); a shortlisted player who closes drops out of the list until they reopen.

## Scouting verification and private coordinates

Recruiter and club accounts start `PENDING` (`private_profiles.scoutVerification`); only an
admin approves or rejects them (admin panel → Vérifications). Each request and decision is
written to `verification_events` (admin-readable only) in the same transaction. Approval sets
the public `profiles.verifiedAt` badge. City coordinates move from the world-readable
`profiles.cityLocation` to `profile_locations` (row readable by its owner and admins only);
public profiles keep the city name. Scouting reads coordinates with `START_APPWRITE_FEED_READER_KEY`.

Operator steps, in this exact order (every step is idempotent; only counts are printed):

1. **Before deploying** the image, apply the additive `scouting-v1` schema (requires the
   `geo-v1` marker; same temporary key scopes as `geo-v1`):

   ```sh
   export START_APPWRITE_ENDPOINT=... START_APPWRITE_PROJECT=... START_APPWRITE_DATABASE=...
   NFE_SCOUTING_SCHEMA_KEY=<temporary key> bun run scouting:migrate provision
   ```

2. **Before deploying**, copy coordinates and set existing RECRUITER/CLUB accounts to
   `PENDING` (key with `rows.read`, `rows.write`). Run any pending `geo:backfill run --apply`
   first so its coordinates are copied too:

   ```sh
   NFE_SCOUTING_MIGRATION_KEY=<temporary key> bun run scouting:migrate copy          # dry run
   NFE_SCOUTING_MIGRATION_KEY=<temporary key> bun run scouting:migrate copy --apply
   ```

3. Deploy the image. From then on the app writes `profile_locations` and never
   `profiles.cityLocation`; existing recruiters and clubs see "verification in progress".

4. **After the deploy**, scrub the public coordinates. `scrub` re-runs `copy` first, so
   profiles edited by the previous image between steps 2 and 3 are not lost:

   ```sh
   NFE_SCOUTING_MIGRATION_KEY=<temporary key> bun run scouting:migrate scrub          # dry run
   NFE_SCOUTING_MIGRATION_KEY=<temporary key> bun run scouting:migrate scrub --apply
   ```

   Re-running `scrub` must report `"scrubbed":0`. Delete the keys. Approve legitimate
   accounts in the admin panel. Do not re-run `geo:backfill run --apply` after this step: it
   writes `profiles.cityLocation`; follow it with `scouting:migrate scrub --apply` if needed.

Rollback to an image older than this change after step 4: scouting finds no player until the
coordinates are copied back to `profiles.cityLocation`, and existing coordinates stay private.
The `profiles.cityLocation` column is kept (empty) for now; dropping it is a later, separate change.

## Profile visibility, scout lists and directory cities (scouting-v2)

Owners choose whether age (birth year), club and jersey number appear on their public
profile (`private_profiles.publicFields`; rows without a choice keep club and number public
and age hidden). `profile_locations` gains `foot` and `birthYear` for the scouting filters.
Verified scouts keep a private shortlist (`scout_shortlists`, max 100) and saved searches
(`scout_searches`, max 20), readable by their owner only, exported with the account data
and erased with the account.

**Before** deploying an image that contains this change, with the same keys as above:

```sh
NFE_SCOUTING_SCHEMA_KEY=<temporary key> bun run scouting:migrate provision
NFE_SCOUTING_MIGRATION_KEY=<temporary key> bun run scouting:migrate copy          # dry run
NFE_SCOUTING_MIGRATION_KEY=<temporary key> bun run scouting:migrate copy --apply
```

`copy` backfills `foot` and `birthYear` on existing location rows (`"updated"` count).

Directory city pages (`/players/city/<slug>`) match `profiles.cityId` against the OSM id of
the city. Profiles without a `cityId` (free-text `localisation` that `geo:backfill` could not
resolve) still match on the city slug in `localisation`, so they do not disappear; they
switch to the id as soon as their owner picks a city. Run `geo:backfill run` (dry run) to see
how many profiles are still unresolved.

Their owner sees a "Complète ta ville" banner on the profile hub (`/profile`) until the city is
geolocated; it links to the profile form. To geocode the remaining legacy cities after scouting-v1,
the backfill must be followed by a scrub, because `--apply` writes the world-readable
`profiles.cityLocation` while scouting reads `profile_locations`:

```sh
export START_APPWRITE_ENDPOINT=... START_APPWRITE_PROJECT=... START_APPWRITE_DATABASE=...
NFE_GEO_BACKFILL_KEY=<temporary key> bun run geo:backfill run                      # dry run
NFE_GEO_BACKFILL_KEY=<temporary key> bun run geo:backfill run --apply
NFE_SCOUTING_MIGRATION_KEY=<temporary key> bun run scouting:migrate scrub --apply  # copy + scrub
NFE_SCOUTING_MIGRATION_KEY=<temporary key> bun run scouting:migrate scrub          # "scrubbed":0
NFE_GEO_BACKFILL_KEY=<temporary key> bun run geo:backfill run                      # remaining "unresolved"
```

Profiles still `unresolved` keep the banner until their owner picks a city. Delete the keys.

## Club search, author types and physical filters (scouting-v3)

Additive, optional columns only:

- `profiles.clubFolded`: accent-free club name for member search, set only while the owner
  shows their club.
- `posts.authorType`: account type of the author, for the post filter. An account type change
  updates it on every post of that account.
- `private_profiles.scoutVisibleAt` and `profile_locations.size`, `weight`, `gender`, `contract`,
  `licensed`: reserved for the opt-in physical filters. They stay empty until that change ships.

**Before** deploying an image that contains this change, with the same keys as scouting-v1
(the migration key also reads and writes `posts`):

```sh
NFE_SCOUTING_SCHEMA_KEY=<temporary key> bun run scouting:migrate provision
NFE_SCOUTING_MIGRATION_KEY=<temporary key> bun run scouting:migrate copy          # dry run
NFE_SCOUTING_MIGRATION_KEY=<temporary key> bun run scouting:migrate copy --apply
```

Deploying first breaks member search, publishing and profile edits, because the columns do not
exist yet. **After** the deploy, run `copy --apply` once more: it repairs profiles edited and
posts published by the previous image in between. A last dry run reports `"clubs":0,"posts":0`.
Delete the keys.

## Playing level and openness (scout-v1)

Profiles gain `level` (`PRO`, `NATIONAL`, `REGIONAL`, `DISTRICT`, `LEISURE`, nullable,
indexed) and `isOpen` (boolean: open to opportunities, or recruiting for a CLUB). Both are
public, set from the edit form for PLAYER, COACH and CLUB, and filter `/scouting`.

**Before** deploying an image that contains this change, apply the additive `scout-v1`
schema with a temporary key (same scopes as `geo-v1`); it requires the `geo-v1` marker and
is idempotent. Existing rows stay empty until their owner edits the profile. Delete the key.

```sh
export START_APPWRITE_ENDPOINT=... START_APPWRITE_PROJECT=... START_APPWRITE_DATABASE=...
NFE_SCOUT_SCHEMA_KEY=<temporary key> bun run scout:provision
```

## Personal data export

Signed-in users request a JSON copy of their data from **Profile › Account security**
(at most once per 24 h). The background consumer (`/internal/consume`) builds the file,
stores it in B2 under `${START_MEDIA_PREFIX}exports/<id>.json`, keeps it 7 days, then
deletes every version of it with its `account_data_exports` row. Downloads go through
`/account-export/<id>`, which checks the session owner and redirects to a 60 s signed URL.
Account deletion erases export files and rows. No new environment variable: rows are
read and written with `START_APPWRITE_ACCOUNT_LIFECYCLE_WRITER_KEY`, files with the B2
media credentials. Each collection is capped at 10 000 rows; a capped list is named in the
file's `truncated` field.

Operator step, **before** deploying an image that contains this change: apply the
additive `account-export-v1` schema with a temporary key (`tables.read`, `tables.write`,
`columns.read`, `columns.write`, `indexes.read`, `indexes.write`, `rows.read`,
`rows.write`); it requires the `account-lifecycle-v1` marker and is idempotent:

```sh
export START_APPWRITE_ENDPOINT=... START_APPWRITE_PROJECT=... START_APPWRITE_DATABASE=...
NFE_EXPORT_SCHEMA_KEY=<temporary key> bun run export:schema
```

Until it is applied, requests fail with a generic error and the consumer skips exports.
Delete the key afterwards.

## Account suspension

Admins suspend an account from **Admin › Users** with a reason and an optional end date
(at most 5 years ahead), and reinstate it from the same row. Suspension sets the account
lifecycle anchor to `SUSPENDED`, so the account can no longer sign in or use a session and
its content leaves feeds, explore, the sitemap and its public profile; its sessions are
also revoked. A fixed-term suspension lapses on its own at the end date. Every decision is
recorded in `account_suspension_events` (actor, action, reason, end date). Admin accounts
(label `admin`) cannot be suspended. No new environment variable:
`START_APPWRITE_ACCOUNT_LIFECYCLE_WRITER_KEY` reads and writes these tables and revokes
sessions; it **must also carry `users.read`** to read the target's labels. Without that
scope every suspension is refused (fails closed).

Operator step, **before** deploying an image that contains this change: apply the
additive `account-suspension-v1` schema with a temporary key carrying the same scopes as
`export:schema`; it requires the `account-lifecycle-v1` marker and is idempotent:

```sh
export START_APPWRITE_ENDPOINT=... START_APPWRITE_PROJECT=... START_APPWRITE_DATABASE=...
NFE_SUSPENSION_SCHEMA_KEY=<temporary key> bun run suspension:schema
```

Until it is applied, suspend and reinstate fail with a generic error; nothing else
changes. Delete the key afterwards.

## Blocking and reports

Signed-in users block another account from its profile and unblock it from
**Profile › Account security**. A block works in both directions: neither account can
message or follow the other, comment on the other's posts, or see the other's posts,
comments and conversations; the blocker's public profile is hidden from the blocked
account. Blocking also removes follow edges in both directions. Users report accounts,
comments and messages (one report per target, same hourly quota as post reports); admins
review or dismiss them in **Admin › Content reports**. Account deletion removes the
account's blocks in both directions and the reports about it; reports it filed stay in
the queue with the reporter identity removed. The personal data export lists the
account's blocks and the reports it filed (without the reported excerpt). No new environment variable:
`START_APPWRITE_FEED_READER_KEY` reads `blocks` for visibility checks (feed, profiles,
comments, messages), `START_APPWRITE_FOLLOW_WRITER_KEY` writes them and needs `rows.read`
as well for the block and unblock actions, and the moderation reader and writer keys read
and write `content_reports`.

Operator step, **before** deploying an image that contains this change: apply the
additive `safety-v1` schema with a temporary key carrying the same scopes as
`export:schema`; it requires the `account-lifecycle-v1` marker and is idempotent:

```sh
export START_APPWRITE_ENDPOINT=... START_APPWRITE_PROJECT=... START_APPWRITE_DATABASE=...
NFE_SAFETY_SCHEMA_KEY=<temporary key> bun run safety:schema
```

Until it is applied, block and report actions fail with a generic error, reads treat a
missing `blocks` table as "no block" and the admin queue shows no content report. Delete
the key afterwards.

## Deleting messages

A participant deletes a conversation from the message list for themselves only: a
`message_clears` row hides everything up to the latest message they saw. The other
participant keeps the full history, and a new message brings the conversation back without
the old ones. A sender also deletes one of their own messages from the conversation; that
one is erased for both participants. Account deletion removes the account's
`message_clears` rows in both directions. The personal data export still lists messages
of a conversation the account cleared, since they are still stored. No new environment
variable: `START_APPWRITE_MESSAGING_WRITER_KEY` writes both.

Operator step, **before** deploying an image that contains this change: apply the
additive `message-clears-v1` schema with a temporary key carrying the same scopes as
`export:schema`; it requires the `account-lifecycle-v1` marker and is idempotent:

```sh
export START_APPWRITE_ENDPOINT=... START_APPWRITE_PROJECT=... START_APPWRITE_DATABASE=...
NFE_MESSAGE_CLEARS_SCHEMA_KEY=<temporary key> bun run message-clears:schema
```

Until it is applied, deleting a conversation fails with a generic error, and everything
else, deleting a message included, works as usual. Delete the key afterwards.

## Images in messages

A message carries at most one image. It goes through the same pipeline as the other
uploads (`media_assets`, kind `message`): the browser re-encodes it to WebP, the
server checks it and refuses a file that still holds metadata. A `message_images` row
links it to its message. It is served only through `/media/<id>` to the two participants,
with a short-lived signed URL, and is never public, resized or cached.

Both accounts must be adults according to the birth date of their profile, when the image
is sent and each time it is read. An account without a birth date can neither send nor
receive one. A block closes access to the images already sent, in both directions.

Deleting the message removes the link and purges the stored object, unless an open report
covers it: the object is then kept, readable by admins only, until the report is decided.
Admins can remove a reported image from **Admin › Content reports**. Account deletion
removes the images the account sent and received, and the personal data export lists both. If the
reporter deletes their account while the report is open, the image no longer stays
available to admins.

Images count in the existing upload quotas of the sender (uploads per day, storage,
unattached files). No new environment variable: `START_APPWRITE_MESSAGING_WRITER_KEY`
links and releases the file, `START_APPWRITE_MEDIA_WRITER_KEY` purges the object. Both, and
the moderation writer and account lifecycle writer keys, need `rows.read` and
`rows.write`; the media reader key needs `rows.read` (it checks `messages`,
`private_profiles` and `content_reports`). Verify these scopes before deploying.

Operator step, **before** deploying an image that contains this change: apply the
additive `message-images-v1` schema with a temporary key carrying the same scopes as
`export:schema`; it requires the `account-lifecycle-v1` marker and is idempotent:

```sh
export START_APPWRITE_ENDPOINT=... START_APPWRITE_PROJECT=... START_APPWRITE_DATABASE=...
NFE_MESSAGE_IMAGES_SCHEMA_KEY=<temporary key> bun run message-images:schema
```

Until it is applied, the image button stays hidden and text messages work as usual. Delete
the key afterwards.

## Blog (PushRank)

Articles reach the site through a signed webhook: [blog-pushrank.md](blog-pushrank.md).
The blog stays empty and the webhook answers `503` until every step below is done.

1. Apply the additive `blog-v1` schema with a temporary key carrying the same scopes as
   `export:schema`; it requires the `account-lifecycle-v1` marker and is idempotent:

   ```sh
   export START_APPWRITE_ENDPOINT=... START_APPWRITE_PROJECT=... START_APPWRITE_DATABASE=...
   NFE_BLOG_SCHEMA_KEY=<temporary key> bun run blog:schema
   ```

   Delete the key afterwards.
2. Create an Appwrite key with `rows.read` and `rows.write` only, and a random webhook
   secret (`openssl rand -hex 32`). Set `START_APPWRITE_BLOG_WRITER_KEY` and
   `START_PUSHRANK_WEBHOOK_SECRET`, then deploy.
3. In the PushRank project, choose the custom webhook CMS with the URL
   `https://nfe-foot.com/api/pushrank` and the same secret, then run its connection test.

## Smoke account and legacy seed data (#111)

Set `START_HIDDEN_ACCOUNT_IDS` to the production smoke account id so it and its test media
never show in public listings. The smoke run keeps working: give `prod:smoke:media` the video
post id with `SMOKE_VIDEO_POST_ID` once the account is hidden from the home page.

Local seed and fixture scripts refuse to run unless the Appwrite endpoint is a loopback stack
and no production marker is set (`NODE_ENV=production`, a production
`START_APPWRITE_ENDPOINT`, `COOLIFY_*`). The demo seed (`demo:seed`, below) is the one
exception: it may target a named remote host behind an explicit flag.

`seed:purge` removes the Faker accounts the legacy Prisma seed created, with their content.
A seed account must carry two marks: it owns a post dated before the account itself (Faker
`date.past()`), and its account was created in the same burst as the other seed accounts.
Admin-labelled Auth users, Auth users with a password and the profile named
`Rayan Delmas` (#147) are never candidates; any account carrying a single mark, or a count other
than `--expect` (default 20), blocks `--apply`. Key scopes: `users.read`, `users.write`,
`rows.read`, `rows.write`.

```sh
export START_APPWRITE_ENDPOINT=... START_APPWRITE_PROJECT=... START_APPWRITE_DATABASE=...
NFE_SEED_PURGE_KEY=<temporary key> bun run seed:purge --plan seed-plan.json           # dry run
NFE_SEED_PURGE_KEY=<temporary key> bun run seed:purge --apply --plan seed-plan.json   # after review
```

The dry run prints the target, the accounts, counts and sample ids per table, and writes the
plan only when no check blocks. `--apply` re-checks the plan against the live rows and is safe
to re-run after an interruption. B2 objects are not deleted: the run lists the asset ids left
for a manual purge. Delete the key afterwards.

## Demo content (#148)

`demo:seed` writes a fictional content set for client demos (`scripts/demo-dataset.ts`):
five players (Yanis Belkacem, Lucas Ferrand, Moussa Diakhaby, Théo Garnier, Inès Morel), a
coach (Karim Saïdi), a club (AS Calanques FC) and a verified recruiter (Claire Dubreuil), in
Marseille, Lyon, Lille, Nantes, Bordeaux and Paris, with 11 follows and one conversation
between Claire and Yanis. No real player is named. It seeds no post, like or comment: a post
without media shows an empty player in the feed.

- Ids are fixed (`demo-<name>`, `demo-f-…`, `demo-m-…`), so a re-run updates the same rows
  and never duplicates them. Dates are relative to the run.
- Accounts carry the Auth label `demo` and an `@demo.example.com` email. Set
  `NFE_DEMO_PASSWORD` (8+ characters) to give them a password so the presenter can sign in;
  without it the accounts cannot sign in. Their email is marked verified. A user with a demo id
  and the demo email but no label (a run cut short) is treated as a demo account.
- The run is blocked, before any write, when a required schema marker is missing (`home-v1`,
  `geo-v1`, `scout-v1`, `scouting-v1`, `scouting-v2`, `scouting-v3`, `messaging-v1`), when a demo id belongs
  to an account without the `demo` label, or when a demo profile name is taken.
- A loopback endpoint needs no flag. Any other endpoint needs `--target=<host>` equal to the
  `START_APPWRITE_ENDPOINT` host and `NFE_DEMO_SEED_CONFIRM=1`; a `COOLIFY_*` variable in the
  shell always refuses. Never point it at production without the client's agreement.
- Videos come from the app: before a demo, sign in as each demo account and publish its
  videos (the B2 upload goes through the normal flow). The #148 production clips were
  published that way. The demo step where Yanis signs up live needs `remove` first: his name is unique.
- Key scopes: `users.read`, `users.write`, `rows.read`, `rows.write`.

```sh
export START_APPWRITE_ENDPOINT=... START_APPWRITE_PROJECT=... START_APPWRITE_DATABASE=...
NFE_DEMO_SEED_KEY=<temporary key> bun run demo:seed                    # dry run: counts and blockers
NFE_DEMO_SEED_KEY=<temporary key> bun run demo:seed --apply            # loopback stack
NFE_DEMO_SEED_CONFIRM=1 NFE_DEMO_SEED_KEY=<temporary key> \
  bun run demo:seed --apply --target=appwrite.staging.example.com      # named remote host
NFE_DEMO_SEED_KEY=<temporary key> bun run demo:seed remove --apply     # remove every demo account
```

`remove` deletes only accounts from the demo set whose Auth user carries the `demo` label,
with the same cascade as `seed:purge` (posts, interactions, messages, profile rows, Auth
user). It lists B2 asset ids of videos published through the app for a manual purge. Delete
the key afterwards.

## Promotion and rollback

- Promotion: Coolify builds its own image from the chosen commit. CI (`image` job in
  `.github/workflows/ci.yml`) builds and smoke-tests the same Dockerfile and context, but that
  image is not pushed: the image Coolify runs is a rebuild of the same commit, not the CI
  artefact. Deploy from a release tag to keep the mapping commit ↔ image explicit, and run the
  production smoke after every deploy.
- Rollback: **Application → Rollback** lists the previous images built by Coolify; selecting one restarts the container with that image without rebuilding. Environment variables are not versioned by this procedure: change them deliberately and record the change.
- Never delete the previous deployment or its image while a release is being validated.

## Operations

Promotion, rollback, the real-proxy smoke (`prod:smoke`, `prod:smoke:login`), redacted logs,
metrics, thresholds and notification recovery:
[start-release-runbook.md](start-release-runbook.md).

## Still missing from #64

- A rehearsed rollback on the production server and a recorded `prod:smoke:login` run with a
  dedicated smoke account.
- The Appwrite upgrade procedure is written but not yet rehearsed; it depends on #47 (backups/DR).
- #47 (backups/DR) and #62 (localization/PWA) remain blockers for the full acceptance.
