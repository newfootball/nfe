# CI

## Gates

`.github/workflows/ci.yml` runs on pull requests (opened, synchronize, reopened) and
pushes to `main`. A newer push to the same pull request cancels the running one.

| Job | Checks |
| --- | --- |
| `app` | `bun audit`, lint, `tw:check`, unit tests, build, typecheck, `local:repro`, `smoke` (shell, public pages), `smoke:platform` (PWA, manifest, offline) |
| `platform-auth` | Synthetic Appwrite auth stack in Docker (`auth:prepare`, `auth:up`), plus an isolated Redis for sign-in rate limits, then `smoke:platform-auth` (provisions the schema, seeds an onboarded profile, real logout and offline checks); `NFE_AUTH_MIN_MEMORY_GIB=6` fits the hosted runner |
| `image` | Production image build and `scripts/image-smoke.sh` |
| `appwrite-schema` | `bun audit`, typecheck, schema contract, build |

`.github/workflows/backup-restore.yml` runs on changes to `tools/backup-restore`
and every Monday at 04:17 UTC: `bun audit`, restore guards, typecheck, lint, build.
The restore runtime proof (Docker restore from a real archive) stays manual: it
needs scoped B2 credentials that CI does not hold.

Every third-party action is pinned by commit SHA, with its tag in a comment.
`.github/dependabot.yml` opens grouped weekly updates for the Bun manifests (root,
`tools/appwrite-schema`, `tools/backup-restore`) and for GitHub Actions.

The Bun install cache and the Playwright Chromium download are cached
(`.github/actions/setup-app`); Playwright system packages are always installed.

## Appwrite-backed suites: not scheduled

Decision (2026-11, issue #54): the Appwrite-backed Playwright suites (`auth`,
`profile`, `recovery`, `feed`, `follow`, `interactions`, `messaging`,
`notifications`, `moderation`, `media`, `media-ui`, `post-text`,
`post-lifecycle`, `account-deletion`) do not run in a nightly job.

- `media`, `post-lifecycle` and `account-deletion` need real B2 credentials;
  CI must not hold them.
- Each proof boots its own synthetic Appwrite stack (fixed compose project and
  loopback port, at least 8 GiB of Docker memory, up to 3 minutes to become
  healthy), so the full set is hours of runner time per night.

They stay manual, through each suite's `scripts/<suite>-local.ts` stack and
`scripts/<suite>-proof.ts` runner (package scripts exist for `auth`, `profile`,
`recovery`, `feed` and `media`). Revisit when a credential-free subset is worth a scheduled job;
`platform-auth` already runs on every pull request as the first one.
