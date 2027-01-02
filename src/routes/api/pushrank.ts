import { createFileRoute } from "@tanstack/react-router";
import { pushRankWebhook } from "../../lib/blog-webhook.server";
export const Route = createFileRoute("/api/pushrank")({
	server: { handlers: { POST: ({ request }) => pushRankWebhook(request) } },
});
