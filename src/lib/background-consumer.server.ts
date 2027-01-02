import { consumeAccountDeletions } from "./account-deletion.server";
import { consumeAccountExports } from "./account-export.server";
import {
	internalConsumerAuthorized,
	runBackgroundConsumers,
	throttledCounts,
} from "./background-consumer";
import { consumeMediaPurges } from "./media-purge.server";
import { mediaReclaimer } from "./media-reclaim.server";
import {
	consumeNotifications,
	notificationOutboxCounts,
} from "./notification-outbox.server";
import { consumeSavedSearchAlerts } from "./saved-search-alerts.server";

const outboxCounts = throttledCounts(notificationOutboxCounts);
// Abandoned media is reclaimed hourly, from the first tick after boot, and every minute
// while a run leaves a backlog or avatars still to walk. Ticks never overlap, so neither do runs.
const reclaimMedia = throttledCounts(
	mediaReclaimer(),
	3_600_000,
	Date.now,
	(batch) => (batch.more ? 60_000 : undefined),
);

// Each search is checked once a day; looking for due ones needs no more.
const savedSearchAlerts = throttledCounts(
	() => consumeSavedSearchAlerts(),
	300_000,
);

const internalConsumerHeader = "x-nfe-internal";

export async function internalConsumeResponse(request: Request) {
	const headers = { "Cache-Control": "no-store" };
	if (
		!internalConsumerAuthorized(
			request.headers.get(internalConsumerHeader),
			process.env.START_INTERNAL_CONSUMER_TOKEN,
		)
	)
		return new Response("Not Found", { status: 404, headers });
	const result = await runBackgroundConsumers({
		deletions: () => consumeAccountDeletions(5),
		notifications: () => consumeNotifications(20),
		media: () => consumeMediaPurges(10),
		exports: () => consumeAccountExports(),
		outbox: outboxCounts,
		alerts: savedSearchAlerts,
		reclaim: reclaimMedia,
	});
	return Response.json(result, { headers });
}
