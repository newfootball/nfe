import { createFileRoute } from "@tanstack/react-router";
import { internalConsumeResponse } from "../lib/background-consumer.server";
export const Route = createFileRoute("/internal/consume")({
	server: {
		handlers: {
			POST: ({ request }) => internalConsumeResponse(request),
		},
	},
});
