import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import {
	createFileRoute,
	Link,
	stripSearchParams,
} from "@tanstack/react-router";
import { type ReactNode, useEffect, useState } from "react";
import { z } from "zod/mini";
import { EmptyState, ExploreEmpty } from "../components/feed/empty-state";
import {
	ExploreFollowRow,
	ExplorePostRow,
} from "../components/feed/explore-results";
import {
	FeedPending,
	FeedRouteError,
	FeedRoutePending,
} from "../components/feed/posts";
import { CityField } from "../components/geo/city-field";
import { Icon } from "../components/home/icon";
import { Button } from "../components/ui/button";
import { exploreSorts, mixExplore } from "../lib/explore-rank";
import { exploreOptions } from "../lib/feed";
import { SearchTextSchema } from "../lib/feed-input";
import { feedMessages } from "../lib/feed-messages";
import { PlaceIdSchema } from "../lib/geo-contract";
import { geoMessages } from "../lib/geo-messages";
import { badgeOptions } from "../lib/home";
import { homeMessages } from "../lib/home-messages";
import { savedOptions } from "../lib/interactions";
import { type SavedKind, savedKinds } from "../lib/interactions-input";
import { type Locale, messages, toLocale } from "../lib/messages";
import { USER_TYPES } from "../lib/profile-contract";
import { profileMessages } from "../lib/profile-messages";
import { getPublicPageContext } from "../lib/public-pages";
import { publicHead, siteSeo } from "../lib/seo";
export const ExploreSearchSchema = z.object({
	q: z._default(z.catch(SearchTextSchema, ""), ""),
	tab: z._default(
		z.catch(z.enum(["top", "users", "posts", ...savedKinds]), "top"),
		"top",
	),
	sort: z._default(z.catch(z.enum(exploreSorts), "for-you"), "for-you"),
	city: z.catch(z.optional(PlaceIdSchema), undefined),
	type: z.catch(z.optional(z.enum(USER_TYPES)), undefined),
	cityLabel: z.catch(
		z.optional(z.string().check(z.trim(), z.maxLength(255))),
		undefined,
	),
});
export const exploreSearchDefaults = {
	q: "",
	tab: "top",
	sort: "for-you",
} as const;
type ExploreSearch = z.infer<typeof ExploreSearchSchema>;
const isSaved = (tab: ExploreSearch["tab"]): tab is SavedKind =>
	(savedKinds as readonly string[]).includes(tab);
function exploreRequest(search: ExploreSearch) {
	const tab = isSaved(search.tab) ? "top" : search.tab;
	return {
		q: search.q,
		tab,
		...(tab === "users" && search.city ? { city: search.city } : {}),
		...(tab !== "top" && search.type ? { type: search.type } : {}),
	};
}
const viewerSignedIn = (badge: unknown) =>
	badge === undefined ? null : badge !== null;

const exploreFiltered = (search: ExploreSearch) =>
	Boolean(
		search.q ||
			(search.tab === "users" && search.city) ||
			(search.tab !== "top" && search.type),
	);
export const Route = createFileRoute("/$locale/explore")({
	validateSearch: ExploreSearchSchema,
	search: { middlewares: [stripSearchParams(exploreSearchDefaults)] },
	loaderDeps: ({ search }) => ({
		...exploreRequest(search),
		saved: isSaved(search.tab),
	}),
	loader: async ({ context, deps: { saved, ...deps } }) => {
		const [seo] = await Promise.all([
			getPublicPageContext(),
			saved
				? null
				: context.queryClient.ensureInfiniteQueryData(
						exploreOptions(context.locale, deps),
					),
		]);
		return { origin: seo.origin };
	},
	head: ({ loaderData, params }) => {
		if (!loaderData) return {};
		const locale = toLocale(params.locale);
		const t = siteSeo[locale].explore;
		return publicHead(
			loaderData.origin,
			`/${locale}/explore`,
			locale,
			t.title,
			t.description,
		);
	},
	headers: () => ({ "Cache-Control": "private, no-store" }),
	pendingComponent: FeedRoutePending,
	errorComponent: FeedRouteError,
	component: Page,
});
function Page() {
	const { locale } = Route.useRouteContext(),
		search = Route.useSearch(),
		navigate = Route.useNavigate();
	const t = feedMessages[locale],
		saved = isSaved(search.tab) ? search.tab : null,
		query = useInfiniteQuery({
			...exploreOptions(locale, exploreRequest(search)),
			enabled: !saved,
		}),
		badge = useQuery(badgeOptions).data,
		signedIn = viewerSignedIn(badge),
		scout = badge?.scout === true;
	const [text, setText] = useState(search.q);
	useEffect(() => {
		setText(search.q);
	}, [search.q]);
	useEffect(() => {
		const timer = setTimeout(() => {
			if (text.trim().normalize("NFC").toLocaleLowerCase("fr") !== search.q)
				void navigate({ search: { ...search, q: text }, replace: true });
		}, 400);
		return () => clearTimeout(timer);
	}, [text, search, navigate]);
	const tabs = [
		"top",
		"users",
		"posts",
		...(signedIn || saved ? savedKinds : []),
	] as const;
	const pages = saved ? undefined : query.data?.pages,
		data = pages && {
			users: pages.flatMap((page) => page.users),
			posts: pages.flatMap((page) => page.posts),
		},
		now = query.dataUpdatedAt,
		empty = data && !data.users.length && !data.posts.length,
		mixed =
			search.tab === "top" && data
				? mixExplore(data.users, data.posts, search.sort, now)
				: null;
	const typeSelect = (
		<select
			aria-label={search.tab === "posts" ? t.authorType : t.accountType}
			value={search.type ?? ""}
			onChange={(e) =>
				void navigate({
					search: {
						...search,
						type: USER_TYPES.find((v) => v === e.target.value),
					},
					replace: true,
				})
			}
			className="w-full h-10 rounded-md border border-hair outline-none px-3 bg-transparent text-[14px] focus:border-primary"
		>
			<option value="">{t.anyType}</option>
			{USER_TYPES.map((v) => (
				<option key={v} value={v}>
					{profileMessages[locale].types[v]}
				</option>
			))}
		</select>
	);
	return (
		<div className="rise -mx-4 sm:mx-0">
			<header className="px-4 sm:px-0">
				<h1 className="font-oswald text-2xl font-bold tracking-wide uppercase">
					{t.explore}
				</h1>
				<label className={saved ? "hidden" : "relative block mt-5"}>
					<span className="sr-only">{t.search}</span>
					<Icon
						name="search"
						className="absolute left-3 top-1/2 size-[18px] text-muted-foreground pointer-events-none -translate-y-1/2"
					/>
					<input
						type="search"
						maxLength={128}
						value={text}
						placeholder={t.placeholder}
						onChange={(e) => setText(e.target.value)}
						className="w-full h-11 rounded-md border border-hair outline-none pl-10 pr-3 bg-transparent text-[14px] transition-colors focus:border-primary placeholder:text-muted-foreground/70"
					/>
				</label>
			</header>
			<nav
				aria-label={t.explore}
				className="overflow-x-auto flex gap-6 border-b border-hair mt-4 px-4 whitespace-nowrap sm:px-0"
			>
				{tabs.map((tab) => (
					<Link
						key={tab}
						to="/$locale/explore"
						params={{ locale }}
						search={{ ...search, tab }}
						activeOptions={{ exact: true }}
						aria-current={search.tab === tab ? "page" : undefined}
						className="relative border-b-2 border-transparent py-2.5 font-label uppercase tracking-[0.16em] text-[12px] text-muted-foreground transition-colors -mb-px aria-[current=page]:border-primary hover:text-foreground aria-[current=page]:text-foreground"
					>
						{t[tab]}
					</Link>
				))}
			</nav>
			{search.tab === "users" && (
				<div className="relative z-10 px-4 pt-3 sm:px-0">
					<CityField
						key={search.city ?? "any"}
						locale={locale}
						label={geoMessages[locale].city}
						labelClassName="sr-only"
						inputClassName="w-full h-10 rounded-md border border-hair bg-transparent px-3 text-[14px] outline-none focus:border-primary"
						defaultPlace={
							search.city
								? {
										id: search.city,
										label: search.cityLabel || search.city,
										lon: 0,
										lat: 0,
										country: null,
									}
								: null
						}
						onChange={(place) =>
							void navigate({
								search: {
									...search,
									city: place?.id,
									cityLabel: place?.label,
								},
								replace: true,
							})
						}
					/>
					<div className="mt-2">{typeSelect}</div>
					{scout && (
						<Link
							to="/$locale/scouting"
							params={{ locale }}
							className="inline-flex items-center gap-1.5 mt-2 text-[13px] text-primary hover:underline"
						>
							<Icon name="location" className="size-4" />
							{homeMessages[locale].scouting}
						</Link>
					)}
				</div>
			)}
			{search.tab === "posts" && (
				<div className="px-4 pt-3 sm:px-0">{typeSelect}</div>
			)}
			{search.tab === "top" && (
				<nav
					aria-label={t.sortBy}
					className="flex gap-4 px-4 pt-3 pb-1 sm:px-0"
				>
					{exploreSorts.map((sort) => (
						<Link
							key={sort}
							to="/$locale/explore"
							params={{ locale }}
							search={{ ...search, sort }}
							replace
							activeOptions={{ exact: true }}
							aria-current={search.sort === sort ? "page" : undefined}
							className="text-[12.5px] text-muted-foreground transition-colors aria-[current=page]:font-semibold hover:text-foreground aria-[current=page]:text-foreground"
						>
							{t.sorts[sort]}
						</Link>
					))}
				</nav>
			)}
			{saved && <SavedPosts kind={saved} locale={locale} signedIn={signedIn} />}
			{!saved && query.isPending && <FeedPending locale={locale} />}
			{!saved && query.isError && (
				<div role="alert" className="space-y-3 px-4 py-10 sm:px-0">
					<p className="text-sm text-muted-foreground">{t.error}</p>
					<Button variant="outline" onClick={() => query.refetch()}>
						{messages[locale].retry}
					</Button>
				</div>
			)}
			{empty && !isSaved(search.tab) && (
				<ExploreEmpty
					locale={locale}
					tab={search.tab}
					signedIn={signedIn}
					filtered={exploreFiltered(search)}
				/>
			)}
			{mixed && mixed.length > 0 && (
				<div className="divide-y divide-hair border-b border-hair">
					{mixed.map((item) =>
						item.kind === "user" ? (
							<ExploreFollowRow
								key={item.id}
								user={item.user}
								locale={locale}
							/>
						) : (
							<ExplorePostRow
								key={item.id}
								post={item.post}
								locale={locale}
								now={now}
							/>
						),
					)}
				</div>
			)}
			{!mixed && data && (data.users.length > 0 || data.posts.length > 0) && (
				<div className="divide-y divide-hair border-b border-hair">
					{data.users.map((user) => (
						<ExploreFollowRow key={user.id} user={user} locale={locale} />
					))}
					{data.posts.map((post) => (
						<ExplorePostRow
							key={post.id}
							post={post}
							locale={locale}
							now={now}
						/>
					))}
				</div>
			)}
			{!saved && query.hasNextPage && (
				<div className="flex justify-center px-4 py-6 sm:px-0">
					<Button
						variant="outline"
						disabled={query.isFetchingNextPage}
						onClick={() => void query.fetchNextPage()}
					>
						{t.more}
					</Button>
				</div>
			)}
		</div>
	);
}
function SavedPosts({
	kind,
	locale,
	signedIn,
}: {
	kind: SavedKind;
	locale: Locale;
	signedIn: boolean | null;
}) {
	const t = feedMessages[locale],
		query = useInfiniteQuery({
			...savedOptions(kind),
			enabled: signedIn === true,
		}),
		posts = query.data?.pages.flatMap((page) => page.posts) ?? [];
	let body: ReactNode = null;
	if (signedIn === false)
		body = (
			<div className="flex flex-col items-center gap-3 px-4 py-14 text-center text-muted-foreground">
				<Icon name={kind === "likes" ? "heart" : "save"} className="size-10" />
				<p className="text-sm">{t.savedSignIn}</p>
				<Link
					to="/$locale/sign-in"
					params={{ locale }}
					search={{
						returnTo:
							kind === "likes"
								? `/${locale}/explore?tab=likes`
								: `/${locale}/explore?tab=favorites`,
					}}
					className="mt-2 font-semibold text-[13px] text-primary hover:underline"
				>
					{t.signIn}
				</Link>
			</div>
		);
	else if (signedIn === null || query.isPending)
		body = <FeedPending locale={locale} />;
	else if (query.isError)
		body = (
			<div role="alert" className="space-y-3 px-4 py-10 sm:px-0">
				<p className="text-sm text-muted-foreground">{t.error}</p>
				<Button variant="outline" onClick={() => query.refetch()}>
					{messages[locale].retry}
				</Button>
			</div>
		);
	else if (!posts.length)
		body = (
			<EmptyState
				locale={locale}
				icon={kind === "likes" ? "heart" : "save"}
				title={t.empty}
				hint={kind === "likes" ? t.emptyLikes : t.emptyFavorites}
				actions={["explore"]}
			/>
		);
	else
		body = (
			<div className="divide-y divide-hair border-b border-hair">
				{posts.map((post) => (
					<ExplorePostRow
						key={post.id}
						post={post}
						locale={locale}
						now={query.dataUpdatedAt}
					/>
				))}
			</div>
		);
	return (
		<>
			{body}
			{query.hasNextPage && (
				<div className="flex justify-center px-4 py-6 sm:px-0">
					<Button
						variant="outline"
						disabled={query.isFetchingNextPage}
						onClick={() => void query.fetchNextPage()}
					>
						{t.more}
					</Button>
				</div>
			)}
		</>
	);
}
