import { createFileRoute, redirect } from "@tanstack/react-router";
import { ConversationList } from "../components/messaging/conversation-list";
import { getSession } from "../lib/auth";
import { titleHead } from "../lib/page-title";
export const Route = createFileRoute("/$locale/messages")({
	beforeLoad: async ({ params }) => {
		const r = await getSession();
		if (!r.ok || !r.value)
			throw redirect({
				to: "/$locale/sign-in",
				params: { locale: params.locale },
				search: { returnTo: `/${params.locale}/messages` },
			});
		return { messagingOwner: r.value.id };
	},
	staleTime: 0,
	gcTime: 0,
	head: ({ match, params }) => titleHead(match, params.locale, "messages"),
	component: Page,
});
function Page() {
	const { locale, messagingOwner } = Route.useRouteContext();
	return (
		<ConversationList
			key={messagingOwner}
			ownerId={messagingOwner}
			locale={locale}
		/>
	);
}
