import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { Thumb } from "../components/home/thumb";
import { ArchivePost } from "../components/posts/archive-post";
import {
	Chevron,
	PostStatusLabel,
	SettingsHeader,
} from "../components/settings";
import { postMediaPath } from "../lib/media-contract";
import { titleHead } from "../lib/page-title";
import { getOwnPosts } from "../lib/post-text";
import { ownPostsSearch } from "../lib/post-text-input";
import { postTextMessages } from "../lib/post-text-messages";
import { privatePostTextResponse } from "../lib/post-text-response";
import { profileMessages } from "../lib/profile-messages";

export const Route = createFileRoute("/$locale/post_/my")({
	validateSearch: ownPostsSearch,
	loaderDeps: ({ search }) => search,
	server: { middleware: [privatePostTextResponse] },
	loader: async ({ params, deps }) => {
		const result = await getOwnPosts({
			data: { limit: 10, cursor: deps.cursor ?? null },
		});
		if (!result.ok && result.error === "unauthorized")
			throw redirect({
				headers: { "Cache-Control": "private, no-store", Vary: "Cookie" },
				to: "/$locale/sign-in",
				params: { locale: params.locale },
				search: { returnTo: `/${params.locale}/post/my` },
			});
		return result;
	},
	headers: () => ({ "Cache-Control": "private, no-store", Vary: "Cookie" }),
	staleTime: 0,
	gcTime: 0,
	preload: false,
	head: ({ match, params }) => titleHead(match, params.locale, "myPosts"),
	component: Page,
});
const preview =
	"overflow-hidden shrink-0 w-[45%] max-w-64 aspect-video rounded-sm pitch";
function Page() {
	const result = Route.useLoaderData(),
		{ cursor } = Route.useSearch(),
		{ locale } = Route.useRouteContext(),
		t = postTextMessages[locale];
	return (
		<section>
			<SettingsHeader eyebrow={profileMessages[locale].space} title={t.mine}>
				<Link
					to="/$locale/profile"
					params={{ locale }}
					className="inline-block mt-3 text-[13px] text-muted-foreground transition-colors hover:text-primary"
				>
					{profileMessages[locale].profile}
				</Link>
			</SettingsHeader>
			{!result.ok ? (
				<p role="alert" className="py-6 text-[14.5px] text-red-500">
					{t.errors[result.error]}
				</p>
			) : (
				<>
					{result.value.posts.length === 0 && (
						<p className="py-10 text-[14.5px] text-muted-foreground">
							{t.empty}
						</p>
					)}
					<ul className="divide-y divide-hair [&:not(:empty)]:border-b [&:not(:empty)]:border-hair">
						{result.value.posts.map((post) => {
							const status = post.status ?? "legacy";
							return (
								<li
									key={post.id}
									className="flex gap-3 py-3"
									data-testid="own-post"
								>
									{status === "PUBLISHED" ? (
										<Link
											to="/$locale/post/$id"
											params={{ locale, id: post.id }}
											aria-label={post.title}
											className={preview}
										>
											<Thumb
												src={postMediaPath(post.id, "thumbnail")}
												width={640}
												lazy
												className="object-cover size-full"
											/>
										</Link>
									) : (
										<span className={preview}>
											<Thumb
												src={postMediaPath(post.id, "thumbnail")}
												width={640}
												lazy
												className="object-cover size-full"
											/>
										</span>
									)}
									<div className="flex-1 min-w-0">
										<PostStatusLabel published={status === "PUBLISHED"}>
											{t.statuses[status]}
										</PostStatusLabel>
										<h2 className="mt-1 line-clamp-3 font-oswald font-semibold leading-tight tracking-wide uppercase text-[15px] break-words">
											{post.title}
										</h2>
										<div className="flex flex-wrap items-center gap-x-5 gap-y-2 mt-1.5">
											<Link
												className="inline-flex items-center gap-1 text-[13px] transition-colors hover:text-primary"
												to="/$locale/post/$id/edit"
												params={{ locale, id: post.id }}
											>
												{t.edit}
												<Chevron />
											</Link>
											{status === "PUBLISHED" && (
												<ArchivePost post={post} locale={locale} />
											)}
										</div>
									</div>
								</li>
							);
						})}
					</ul>
					{(cursor || result.value.nextCursor) && (
						<nav className="flex justify-between gap-6 py-5 text-[13px]">
							{cursor ? (
								<Link
									to="/$locale/post/my"
									params={{ locale }}
									search={{}}
									className="transition-colors hover:text-primary"
								>
									{t.first}
								</Link>
							) : (
								<span />
							)}
							{result.value.nextCursor && (
								<Link
									to="/$locale/post/my"
									params={{ locale }}
									search={{ cursor: result.value.nextCursor }}
									className="inline-flex items-center gap-1 transition-colors hover:text-primary"
								>
									{t.next}
									<Chevron />
								</Link>
							)}
						</nav>
					)}
				</>
			)}
		</section>
	);
}
