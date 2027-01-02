# NFE

New Football Experience: https://nfe-foot.com

TanStack Start (SSR, Bun) on self-hosted Appwrite 2.6.2 with media on Backblaze B2, deployed by Coolify.

## Develop

```sh
bun install --frozen-lockfile
bun run dev        # http://localhost:3501
bun run lint && bun run knip && bun run test && bun run build && bun run typecheck
```

`bun run local` starts the synthetic local runtime (Docker required).
End-to-end suites and their commands: [docs/e2e.md](docs/e2e.md).

`bun run knip` reports dead files, exports and dependencies in `src/` and
`server/` (`knip.jsonc`, reasons inline); CI fails on any finding or
configuration hint. Server functions kept only as RPC probes for end-to-end
suites carry `@public`.

### Google sign-in in the local runtime

Off by default. To enable it, put a Google OAuth client in the gitignored
`.env.local` at the repository root (redirect URI
`http://127.0.0.1:3564/oauth/callback`):

```sh
START_GOOGLE_CLIENT_ID=...apps.googleusercontent.com
START_GOOGLE_CLIENT_SECRET=...
```

1. `bun run local prepare`, `up`, `provision`: existing `.local-runtime` states are
   upgraded in place (Redis published on `127.0.0.1:18465`, a `local-broker`
   Appwrite key with `users.read` + `sessions.write`, a `local-provisioner` key
   with `users.write` + `rows.read` + `rows.write`, and the `oauth-identity-v1`
   tables). Nothing is reset.
2. Either sign up with Google from `/sign-up`, or link your Google account to the
   fixture user `local-player`: `bun run local:google-link <google-sub>`. It writes
   the `oauth_identities` table through the local provisioner key, is idempotent
   and refuses a subject or user already linked elsewhere. A link made in an older
   `.local-runtime/oauth-registry.json` is no longer read: run the command again.
   To find your `sub`: in the
   [OAuth 2.0 Playground](https://developers.google.com/oauthplayground), authorize
   the `openid` scope, exchange the code, then call
   `https://openidconnect.googleapis.com/v1/userinfo`; the `sub` field is the value.
3. `bun run build`, `bun run local release`, then `bun run local start <digest>`.

At launch only, the runtime injects the client plus `START_GOOGLE_ENABLED`,
`START_OAUTH_BROKER_KEY` and `START_OAUTH_PROVISIONER_KEY` into the app process.
`START_OAUTH_REDIS_URL` is always injected: password sign-in is rate-limited in
Redis and fails closed without it. The persisted `.local-runtime/runtime.json` never holds them
and is still rejected if it does. Without both keys in `.env.local`, Google stays
hidden.

### Google accounts

- Sign-in (`/sign-in`) opens a session for a Google identity already stored in
  `oauth_identities`. An unknown identity without a session creates the account, under the
  same rules as sign-up. A browser already signed in to another account is refused.
- Sign-up (`/sign-up`) and that first sign-in create an account from Google. They need a
  Google-verified email, create the Appwrite user without a password and continue to
  the profile onboarding. If the email already belongs to an account, nothing is created
  or linked: the user signs in, then links Google from the security settings.
- Link and unlink live in `/{locale}/profile/account-security`. Linking asks for the
  account password again, just before Google opens: it is checked against the signed-in
  account only (5 attempts per account per 15 minutes), the session opened to check it
  is deleted at once, and every refusal shows the same message. Unlink is refused while
  the account has no password, so an account always keeps one way to sign in; a
  Google-only account sets a password through the reset email first.
- The public Google start has its own site-wide ceiling (40 per minute), counted before
  the ceiling shared with the other flows (100 per minute). Both fail closed. Per-client
  throttling belongs to the edge proxy: the app does not trust a cookie for it.
- Every sign-up, link, unlink and import is recorded in `oauth_identity_events` (actor,
  account, time, subject digest; no raw subject, email or token).

Three Appwrite keys take part and must all differ: the session key, the broker key
(`START_OAUTH_BROKER_KEY`: `users.read`, `sessions.write`) and the provisioner key
(`START_OAUTH_PROVISIONER_KEY`: `users.write`, `rows.read`, `rows.write`). Appwrite
scopes are project-wide: the provisioner key is only ever used on the two identity
tables and on account creation. Production steps: [docs/production.md](docs/production.md).

## Production

- Image: `Dockerfile` at the repository root; `bun run image:build && bun run image:smoke`.
- Runtime variables and deploy settings: [docs/production.md](docs/production.md).
- Blog fed by PushRank, and its glossary links: [docs/blog-pushrank.md](docs/blog-pushrank.md).
- Smoke checks against prod: `bun run prod:smoke`.

## Layout

- `src/`, `server/`, `public/`: the app.
- `tools/appwrite-schema`: Appwrite schema provisioning and contract.
- `tools/backup-restore`, `infra/`: backups and isolated restore verification.
- `.github/`: CI gates, Dependabot and scheduled checks: [docs/ci.md](docs/ci.md).
