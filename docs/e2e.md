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

### Synthetic opt-in

Every bootstrap refuses to run unless its opt-in is set to `1`, so a proof can
never reach a stack by accident:

| Suites | Opt-in |
|---|---|
| auth, platform-auth, recovery | `NFE_AUTH_SYNTHETIC=1` |
| profile | `NFE_PROFILE_SYNTHETIC=1` |
| feed | `NFE_FEED_SYNTHETIC=1` |
| media, media-ui | `NFE_MEDIA_SYNTHETIC=1` |
| post-lifecycle | `NFE_LIFECYCLE_SYNTHETIC=1` |
| post-text | `NFE_POST_TEXT_SYNTHETIC=1` |
| follow | `NFE_FOLLOW_SYNTHETIC=1` |
| interactions | `NFE_INTERACTIONS_SYNTHETIC=1` |
| messaging | `NFE_MESSAGING_SYNTHETIC=1` |
| moderation | `NFE_MODERATION_SYNTHETIC=1` |
| account-deletion | `NFE_MODERATION_SYNTHETIC=1 NFE_ACCOUNT_DELETION_SYNTHETIC=1` |
| safety | `NFE_SAFETY_SYNTHETIC=1` |
| notifications | `NFE_NOTIFICATIONS_SYNTHETIC=1` |
| public | `NFE_PUBLIC_SYNTHETIC=1` |

```sh
NFE_FEED_SYNTHETIC=1 bun run feed:proof
```

### Failure diagnostics

Local suites never reach the analytics host: the browser refuses to resolve it.
A failed `safety:proof` writes `evidence/safety-failure/`, with the server
request log and the Playwright traces stripped of the synthetic secrets. CI
uploads it as the `safety-failure` artifact.

```sh
bunx playwright show-trace evidence/safety-failure/trace-1.zip
```

### Sign-in runtime

Password sign-in is rate-limited in Redis and every session checks the account
lifecycle anchor. Each signed-in stack therefore starts an `auth-state` Redis on
its own loopback port, and its proof provisions the lifecycle schemas and keys
through `scripts/synthetic-runtime.ts`. Credentials saved before this helper
existed are refused: run `<stack>:down`, `<stack>:prepare` and `<stack>:up`.

### Looping over stacks in zsh

zsh reads `:u` after an unbraced parameter as the uppercase modifier, so
`$stack:up` does not expand to `feed:up`:

```sh
zsh -c 'stack=feed; echo $stack:up ${stack}:up'
# FEEDp feed:up
```

Always brace the name: `bun run "${stack}:up"` and `bun run "${stack}:down"`.

## Adding a suite or stack

1. Add the stack to `scripts/local-stacks.ts` and the suite to
   `scripts/e2e-suites.ts`; add its proof to `scripts/package-scripts.ts`.
2. Run `bun scripts/package-scripts.ts` to regenerate the `package.json`
   scripts.
3. Run `bun test tests/e2e-suites.test.ts`.
