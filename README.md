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

## Production

- Image: `Dockerfile` at the repository root; `bun run image:build && bun run image:smoke`.
- Runtime variables and deploy settings: [docs/production.md](docs/production.md).
- Smoke checks against prod: `bun run prod:smoke`.

## Layout

- `src/`, `server/`, `public/`: the app.
- `tools/appwrite-schema`: Appwrite schema provisioning and contract.
- `tools/backup-restore`, `infra/`: backups and isolated restore verification.
