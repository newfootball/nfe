# NFE

This is the NFE application (TanStack Start). Read [README.md](README.md) before
changing it.

## Commands

From the repository root (Bun 1.3.14 and Node 24):

```sh
bun install --frozen-lockfile
bun run dev                       # port 3501, strict
bun run build                     # builds and scans client output
bun run typecheck                 # build first to generate route types
bun run smoke                     # built Bun server; stop dev on 3501 first
```

Smoke tests need Playwright Chromium installed with
`bunx playwright install chromium`, or use
`PLAYWRIGHT_CHANNEL=chrome bun run smoke` for local Chrome.
`bun run start` serves the built shell on loopback only.

## Boundaries

- Installed: Start 1.169.5, Router 1.170.46, Query 5.107.1, Vite 8.3.8,
  React 19.3.1, Tailwind 4.3.5, TypeScript 7.0.2. Before editing the app, read
  [.agents/rules/tanstack-start.md](.agents/rules/tanstack-start.md), then follow
  the installed source/types and the README when examples differ.
- Preserve per-request QueryClient creation in `src/router.tsx` and SSR hydration.
  The synthetic `nfe-shell-reader` cookie tests cache isolation and is not auth;
  responses carrying it must remain `private, no-store`.
- Loaders and `beforeLoad` are isomorphic. Runtime-validate inputs and authorize
  every protected server function/route independently of UI guards; keep
  credentials and private data behind the server boundary.
- Server functions bridge loaders to `.server.ts` modules. Import protection
  must remain enabled.
- Only intentionally public values belong in `VITE_*`. Use `src/lib/env-public.ts`
  and `src/lib/env.server.ts`; this app loads only its own environment directory.
- Locale routes use `/fr` and `/en`, with `/` redirecting to `/fr`; unknown locales
  return 404.
- UI strings live in one message system: `src/lib/messages.ts` is the common
  namespace (loading, retry, navigation, language switch, `intlLocales`,
  `otherLocale`) and each feature keeps a `{ fr, en }` dictionary in
  `src/lib/<feature>-messages.ts`. Reuse a common key before adding a feature
  one. Components and routes never hold inline dictionaries or
  `locale === "fr" ? "…" : "…"` literals; `tests/messages.test.ts` enforces this
  and fr/en key parity.
- Reuse the shadcn Button (`src/components/ui`), `cn` (`src/lib/utils.ts`), CSS
  tokens (`src/globals.css`) and `public/` assets. Preserve React deduplication.
- Do not hand-edit `src/routeTree.gen.ts`. Keep browser tests named `*.pw.ts` so
  `bun test` does not collect Playwright tests.
- Before changing query/SSR state, read
  [.agents/rules/tanstack-query.md](.agents/rules/tanstack-query.md).
  For styles, read [.agents/rules/tailwind-v4.md](.agents/rules/tailwind-v4.md).
  For environment validation, read [.agents/rules/zod.md](.agents/rules/zod.md).
