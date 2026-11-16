import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/$locale/feed")({
	beforeLoad: ({ params }) => {
		throw redirect({
			to: "/$locale",
			params: { locale: params.locale },
			statusCode: 301,
		});
	},
});
