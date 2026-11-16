import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/$locale/private")({
	beforeLoad: ({ params }) => {
		throw redirect({
			to: "/$locale/profile",
			params: { locale: params.locale },
			replace: true,
		});
	},
});
