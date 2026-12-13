import { createFileRoute, redirect } from "@tanstack/react-router";
import { getPreferredLocale } from "../lib/locale";
export const Route = createFileRoute("/profile_/my-data")({
	beforeLoad: async () => {
		throw redirect({
			to: "/$locale/profile/my-data",
			params: { locale: await getPreferredLocale() },
		});
	},
});
