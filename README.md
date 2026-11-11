# NFE

New Football Experience: https://nfe-foot.com

TanStack Start (SSR, Bun) on self-hosted Appwrite 2.6.2 with media on Backblaze B2, deployed by Coolify.

## Develop

```sh
bun install --frozen-lockfile
bun run dev        # http://localhost:3501
bun run lint && bun run test && bun run build && bun run typecheck
```

`bun run local` starts the synthetic local runtime (Docker required).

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
   Appwrite key with `users.read` + `sessions.write`). Nothing is reset.
2. Link your Google account to the fixture user `local-player`:
   `bun run local:google-link <google-sub>`. It writes
   `.local-runtime/oauth-registry.json` (mode 0600), is idempotent and refuses a
   subject or user already linked elsewhere. To find your `sub`: in the
   [OAuth 2.0 Playground](https://developers.google.com/oauthplayground), authorize
   the `openid` scope, exchange the code, then call
   `https://openidconnect.googleapis.com/v1/userinfo`; the `sub` field is the value.
3. `bun run build`, `bun run local release`, then `bun run local start <digest>`.

At launch only, the runtime injects the client plus `START_GOOGLE_ENABLED`,
`START_OAUTH_BROKER_KEY`, `START_OAUTH_REDIS_URL` and `START_OAUTH_REGISTRY_PATH`
into the app process. The persisted `.local-runtime/runtime.json` never holds them
and is still rejected if it does. Without both keys in `.env.local`, Google stays
hidden.

## Production

- Image: `Dockerfile` at the repository root; `bun run image:build && bun run image:smoke`.
- Runtime variables and deploy settings: [docs/production.md](docs/production.md).
- Smoke checks against prod: `bun run prod:smoke`.

## Layout

- `src/`, `server/`, `public/`: the app.
- `tools/appwrite-schema`: Appwrite schema provisioning and contract.
- `tools/backup-restore`, `infra/`: backups and isolated restore verification.
