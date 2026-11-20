import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { PostLifecyclePanel } from "../components/posts/post-lifecycle-panel";
import { PostTextForm } from "../components/posts/post-text-form";
import { SettingsHeader } from "../components/settings";
import { otherLocale } from "../lib/messages";
import { titleHead } from "../lib/page-title";
import { getOwnPost } from "../lib/post-text";
import { postTextMessages } from "../lib/post-text-messages";
import { privatePostTextResponse } from "../lib/post-text-response";
export const Route = createFileRoute("/$locale/post_/$id/edit")({
	server: { middleware: [privatePostTextResponse] },
	loader: async ({ params }) => {
		const result = await getOwnPost({ data: { id: params.id } });
		if (!result.ok && result.error === "unauthorized")
			throw redirect({
				headers: { "Cache-Control": "private, no-store", Vary: "Cookie" },
				to: "/$locale/sign-in",
				params: { locale: params.locale },
				search: { returnTo: `/${params.locale}/post/${params.id}/edit` },
			});
		return result;
	},
	headers: () => ({ "Cache-Control": "private, no-store", Vary: "Cookie" }),
	staleTime: 0,
	gcTime: 0,
	preload: false,
	head: ({ match, params }) => titleHead(match, params.locale, "editPost"),
	component: Page,
});
function Page() {
	const result = Route.useLoaderData(),
		{ locale } = Route.useRouteContext(),
		t = postTextMessages[locale];
	return (
		<section>
			<SettingsHeader eyebrow={t.mine} title={t.edit}>
				<nav className="flex gap-5 mt-3 text-[13px] text-muted-foreground [&_a:hover]:text-primary [&_a]:transition-colors">
					<Link
						to="/$locale/post/my"
						params={{ locale }}
						search={{ cursor: null }}
					>
						{t.mine}
					</Link>
					<Link
						to="/$locale/post/$id/edit"
						params={{
							locale: otherLocale(locale),
							id: Route.useParams().id,
						}}
					>
						{t.language}
					</Link>
				</nav>
			</SettingsHeader>
			{result.ok ? (
				<>
					<PostTextForm
						key={`${result.value.userId}:${result.value.id}`}
						post={result.value}
						locale={locale}
					/>
					<PostLifecyclePanel
						key={`lifecycle:${result.value.userId}:${result.value.id}`}
						post={result.value}
						locale={locale}
					/>
				</>
			) : (
				<p role="alert" className="py-6 text-red-500">
					{t.errors[result.error]}
				</p>
			)}
		</section>
	);
}
