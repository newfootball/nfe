# End-to-end suites

One Playwright config (`playwright.config.ts`) holds every suite as a project.
Suites, frontend ports and timeouts live in `scripts/e2e-suites.ts`; synthetic
Appwrite stacks (compose project, loopback ports, subnet, state directory) live
in `scripts/local-stacks.ts`. `tests/e2e-suites.test.ts` fails when two suites or
stacks claim the same port, subnet or project, or when `package.json` drifts.

`playwright test` without `--project` is refused: each suite needs its own
server and stack.

## Without Docker

| Suite | Command |
|---|---|
| smoke (shell, public pages) | `bun run build && bun run smoke` |
| platform (PWA, manifest, offline) | `bun run build && bun run smoke:platform` |
| production login | `SMOKE_ORIGIN=… bun run prod:smoke:login` |
| production PWA / media | `bun run prod:smoke:pwa`, `bun run prod:smoke:media` |

## With a synthetic Appwrite stack

Each proof bootstraps its stack, starts the app on the suite port, runs the
Playwright project and cleans up:

```sh
bun run build
bun run <stack>:prepare && bun run <stack>:up
bun run <suite>:proof
bun run <stack>:down
```

| Suite | Stack | Frontend port | Proof |
|---|---|---|---|
| platform-auth | auth | 3573 | `smoke:platform-auth` |
| auth | auth | 3511 | `auth:proof` |
| profile | profile | 3513 | `profile:proof` |
| recovery | recovery | 3522 | `recovery:proof` |
| feed | feed | 3554 | `feed:proof` |
| media, media-ui | media | 3555 | `media:proof` (needs B2) |
| post-lifecycle | post-lifecycle | 3556 | `post-lifecycle:proof` (needs B2) |
| follow | follow | 3570 | `follow:proof` |
| interactions | interactions | 3571 | `interactions:proof` |
| moderation | moderation | 3574 | `moderation:proof` |
| account-deletion | moderation | 3575 | `account-deletion:proof` (needs B2) |
| post-text | post-text | 3577 | `post-text:proof` |
| notifications | notification | 3588 | `notifications:proof` |
| messaging | messaging | 3590 | `messaging:proof` |
| safety | safety | 3592 | `safety:proof` |
| (HTTP only) | public | 3561 | `public:proof` |

Stacks use distinct loopback ports and subnets, so several can run at once
when Docker has the memory.

## Adding a suite or stack

1. Add the stack to `scripts/local-stacks.ts` and the suite to
   `scripts/e2e-suites.ts`; add its proof to `scripts/package-scripts.ts`.
2. Run `bun scripts/package-scripts.ts` to regenerate the `package.json`
   scripts.
3. Run `bun test tests/e2e-suites.test.ts`.
