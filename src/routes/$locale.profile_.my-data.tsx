import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { AccountExportForm } from "../components/account-export-form";
import { SettingsHeader } from "../components/settings";
import { getSession } from "../lib/auth";
import { titleHead } from "../lib/page-title";
import { profileMessages } from "../lib/profile-messages";

export const Route = createFileRoute("/$locale/profile_/my-data")({
	beforeLoad: async ({ params }) => {
		const r = await getSession();
		if (!r.ok || !r.value)
			throw redirect({
				to: "/$locale/sign-in",
				params: { locale: params.locale },
				search: { returnTo: `/${params.locale}/profile/my-data` },
			});
	},
	head: ({ match, params }) => titleHead(match, params.locale, "myData"),
	component: Page,
});
function Page() {
	const { locale } = Route.useRouteContext();
	const t = profileMessages[locale];
	return (
		<section>
			<SettingsHeader eyebrow={t.space} title={t.myData}>
				<Link
					to="/$locale/profile/account-security"
					params={{ locale }}
					className="inline-block mt-3 text-[13px] text-muted-foreground transition-colors hover:text-primary"
				>
					{t.security}
				</Link>
			</SettingsHeader>
			<AccountExportForm locale={locale} />
		</section>
	);
}
