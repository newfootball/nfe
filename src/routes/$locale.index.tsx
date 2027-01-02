import {
	useQuery,
	useQueryClient,
	useSuspenseQuery,
} from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { FeaturedHero } from "../components/home/featured-hero";
import { FeedStream } from "../components/home/feed-stream";
import { LockerRow } from "../components/home/locker-row";
import { JoinPanel, WeekPanel } from "../components/home/week-panel";
import { OpenPrompt } from "../components/profile/open-prompt";
import { feedOptions } from "../lib/feed";
import { homeOptions } from "../lib/home";
import type { HomeData } from "../lib/home-contract";
import { toLocale } from "../lib/messages";
import { getPublicPageContext } from "../lib/public-pages";
import { readerOptions } from "../lib/reader";
import { publicHead, siteJsonLd, siteSeo } from "../lib/seo";
export const Route = createFileRoute("/$locale/")({
	loader: async ({ context }) => {
		const [seo] = await Promise.all([
			getPublicPageContext(),
			context.queryClient.ensureQueryData(readerOptions),
			// Home sections are optional: a failure falls back to the signed-out page plus the feed.
			context.queryClient.prefetchQuery(homeOptions(context.locale)),
			// A backend failure remains a Query error with retry; the foundation is still fixture-free.
			context.queryClient.prefetchInfiniteQuery(feedOptions(context.locale)),
		]);
		return { origin: seo.origin };
	},
	head: ({ loaderData, params }) => {
		if (!loaderData) return {};
		const locale = toLocale(params.locale);
		const t = siteSeo[locale].home;
		return publicHead(
			loaderData.origin,
			`/${locale}`,
			locale,
			t.title,
			t.description,
			{ jsonLd: siteJsonLd(loaderData.origin, locale) },
		);
	},
	headers: () => ({ "Cache-Control": "private, no-store" }),
	component: Home,
});
const EMPTY: HomeData = {
	signedIn: false,
	week: null,
	featured: null,
	locker: [],
	lockerSuggested: false,
	canPin: false,
	askOpen: false,
};
function Home() {
	const { locale } = Route.useRouteContext();
	const reader = useSuspenseQuery(readerOptions).data;
	const home = useQuery(homeOptions(locale));
	const feedAt = useQueryClient().getQueryState(
		feedOptions(locale).queryKey,
	)?.dataUpdatedAt;
	// Server and client share the fetch time, so relative ages hydrate identically.
	const now = home.dataUpdatedAt || feedAt || 0;
	const { signedIn, week, featured, locker, lockerSuggested, canPin, askOpen } =
		home.data ?? EMPTY;
	return (
		<div className="flex flex-col gap-2 rise -mx-4 sm:mx-0">
			{!signedIn && <JoinPanel locale={locale} reader={reader} />}
			{week && <WeekPanel week={week} locale={locale} />}
			{askOpen && <OpenPrompt locale={locale} className="mx-4 mt-3 sm:mx-0" />}
			{featured && (
				<div className="mt-5">
					<FeaturedHero featured={featured} locale={locale} canPin={canPin} />
				</div>
			)}
			{(signedIn || locker.length > 0) && (
				<LockerRow
					posts={locker}
					suggested={lockerSuggested}
					locale={locale}
					now={now}
				/>
			)}
			<FeedStream
				locale={locale}
				now={now}
				canPin={canPin}
				signedIn={home.data ? signedIn : null}
			/>
		</div>
	);
}
