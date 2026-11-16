import { createFileRoute } from "@tanstack/react-router";
import { accountExportResponse } from "../lib/account-export-routes.server";
export const Route = createFileRoute("/account-export/$id")({
	server: {
		handlers: { GET: ({ params }) => accountExportResponse(params.id) },
	},
});
