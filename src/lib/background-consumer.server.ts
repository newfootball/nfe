import { consumeAccountDeletions } from "./account-deletion.server";
import { consumeAccountExports } from "./account-export.server";
import {
	internalConsumerAuthorized,
	runBackgroundConsumers,
} from "./background-consumer";
import { consumeMediaPurges } from "./media-upload.server";
import { consumeNotifications } from "./notification-outbox.server";

export const internalConsumerHeader = "x-nfe-internal";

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
	});
	return Response.json(result, { headers });
}
