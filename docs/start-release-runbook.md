# Start release runbook

Operating procedure for the production app on the Coolify server `nfe-production`.
The image, the runtime contract and the Coolify settings are in [production.md](production.md).

## Before a release

1. `main` is green in CI (`app`, `image`, `appwrite-schema` jobs). The `image` job builds and
   smoke-tests the Dockerfile; it does not push an image (Coolify rebuilds the same commit).
2. Tag the commit: `git tag vYYYY.MM.DD-N && git push origin vYYYY.MM.DD-N`.
3. Apply any additive Appwrite schema step the release notes name, **before** the deploy
   (each one is listed in [production.md](production.md) with its temporary key).
4. Note the current deployment in Coolify (**Application → Deployments**): it is the rollback target.
5. Coolify **Advanced → Stop grace period** is **30 s** (the app exits within 8 s of SIGTERM).

## Promote

1. Coolify → application → set the branch/tag to the release tag → **Deploy**.
2. Watch the deployment log: a missing variable fails boot with its **name** only.
3. Coolify switches traffic once `/healthz` answers `200` (health check: 30 s interval,
   5 s timeout, 3 retries, 20 s start period).
4. Run the smoke (below). The release is validated when every check passes and no threshold
   fires during the following 15 minutes.

## Smoke

From a checkout of the same tag, outside the server:

```sh
bun run prod:smoke                     # read-only checks behind Traefik, default https://nfe-foot.com
SMOKE_EMAIL=... SMOKE_PASSWORD=... bun run prod:smoke:login   # dedicated smoke account only
bun run prod:smoke:pwa                 # manifest, service worker, offline shell
```

`prod:smoke` exits `1` on a failed check and `2` when a check could not run (for example no
public media on the home page; set `SMOKE_MEDIA_PATH`). It never prints cookies, signed URLs or
bodies. `prod:smoke:login` skips without its two variables; never use a real user's account. Once
the smoke account is in `START_HIDDEN_ACCOUNT_IDS` its media no longer shows on the home page:
pass `SMOKE_MEDIA_PATH` to `prod:smoke` and `SMOKE_VIDEO_POST_ID` to `prod:smoke:media`.

Manual checks: `https://nfe-foot.com/healthz` (200), `https://nfe-foot.com/readyz` (200),
`https://www.nfe-foot.com/fr` (308 → apex).

## Rollback

Roll back when a smoke check fails, a threshold fires repeatedly after the deploy, or users
report a regression the release introduced.

1. Coolify → **Application → Rollback** → pick the deployment noted before the release.
   The previous image restarts without a rebuild.
2. Environment variables are not rolled back. Revert any variable changed for the release by
   hand and record it.
3. Additive schema changes stay in place; the previous image ignores the new columns and tables.
4. Run `bun run prod:smoke` against the rolled-back release.
5. Open an issue with the failing check, the tag and the time window of the logs.

Never delete the previous deployment or its image while a release is being validated.

## Logs and metrics

Logs are JSON lines on stdout (Coolify → **Logs**). Values are redacted: no tokens, cookies,
signed URLs or request bodies.

| Event | Meaning |
| --- | --- |
| `request` | one line per non-asset request: id, method, path, status, ms |
| `request_failed` | handler error, error name only |
| `client_error` | browser error beacon, rate-limited and redacted |
| `consumer` / `consumer_failed` | background consumer tick with work, or its failure (error name or status) |
| `metrics` | every 60 s: requests, status classes, p50/p95/p99, inflight, RSS, heap, `/tmp` free, `notificationsPending`, `notificationsFailed` |
| `threshold_breached` | one line per breached threshold in the last window, field `alert` |
| `drain …` / `stopped` | shutdown sequence after SIGTERM; `drain deadline` means the 8 s budget was cut |

## Thresholds

Checked every 60 s window (`server/telemetry.ts`):

| Alert | Fires when | First response |
| --- | --- | --- |
| `error_rate` | more than 2 % `5xx` over at least 20 requests | read `request_failed` lines; roll back if the release introduced it |
| `latency_p95` | p95 above 1 500 ms over at least 20 requests | check `/readyz` and Appwrite latency, then server load |
| `saturation_inflight` | more than 64 requests in flight | check Appwrite and B2 latency; scale or roll back |
| `memory_rss` | RSS above 768 MiB | watch the trend; restart if it keeps growing and open an issue |
| `storage_tmp_free` | less than 1 GiB free in `/tmp` | media processing left files; restart the container |
| `notification_backlog` | more than 200 `PENDING` outbox events | delivery is stalled: check `consumer_failed` and Appwrite |
| `notification_failed` | at least one `FAILED` outbox event | recover it (below) once the cause is fixed |

Outbox gauges are refreshed at most every 30 s. Appwrite may cap very large totals; the alert
still fires.

## Notifications that failed

The outbox retries a delivery 12 times with capped exponential backoff and jitter (2 s doubling
to 5 min, ±20 %): an Appwrite outage shorter than about 18 minutes recovers on its own. After
that, the event is `FAILED` and `notification_failed` fires every minute until it is recovered.

1. Fix the cause first (Appwrite reachable, `consumer_failed` gone).
2. Recover each failed event with `recoverNotification(outboxId, reason)`
   (`src/lib/notification-outbox.server.ts`): it journals the reason in
   `notification_recovery_v1` and puts the event back to `PENDING` with a fresh retry budget.
   There is no production command for it yet; run it from a checkout with the production
   `START_APPWRITE_*` notification variables, never from a shared shell history.
3. Check that `notificationsFailed` returns to `0` in the next `metrics` line.

## Shutdown budget

SIGTERM → `/healthz` returns `503` and new requests get `503` → in-flight requests and the
current consumer tick drain (consumer budget 6 s) → at 8 s open connections are closed → exit
`0`. An interrupted notification delivery keeps its 60 s lease and is retried by the next
process. Coolify's 30 s stop grace leaves margin; the budget also fits Docker's 10 s default.
