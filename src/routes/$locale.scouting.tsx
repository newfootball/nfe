import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { ExploreUserRow } from "../components/feed/explore-results";
import { FeedPending } from "../components/feed/posts";
import { CityField } from "../components/geo/city-field";
import { Icon } from "../components/home/icon";
import { ScoutStatus } from "../components/scouting/scout-status";
import { Button } from "../components/ui/button";
import { type Place, PlaceIdSchema, SCOUTING_RADII } from "../lib/geo-contract";
import { geoMessages } from "../lib/geo-messages";
import { getOwnProfile } from "../lib/profile";
import { LEVELS, POSITIONS } from "../lib/profile-contract";
import { positionMessages, profileMessages } from "../lib/profile-messages";
import { scoutingOptions } from "../lib/scouting";
import {
	ScoutingRadiusSchema,
	type ScoutingRequest,
	scoutAccess,
} from "../lib/scouting-input";

const ScoutingSearchSchema = z.object({
	city: PlaceIdSchema.optional().catch(undefined),
	label: z.string().trim().max(255).optional().catch(undefined),
	lon: z.coerce.number().min(-180).max(180).optional().catch(undefined),
	lat: z.coerce.number().min(-90).max(90).optional().catch(undefined),
	radius: z.coerce
		.number()
		.pipe(ScoutingRadiusSchema)
		.optional()
		.catch(undefined),
	position: z.enum(POSITIONS).optional().catch(undefined),
	level: z.enum(LEVELS).optional().catch(undefined),
	open: z.boolean().optional().catch(undefined),
	page: z.coerce.number().int().min(1).max(50).optional().catch(undefined),
});
type ScoutingSearch = z.infer<typeof ScoutingSearchSchema>;
function center(search: ScoutingSearch, own: Place | null): Place | null {
	if (search.city && search.lon !== undefined && search.lat !== undefined)
		return {
			id: search.city,
			label: search.label || search.city,
			lon: search.lon,
			lat: search.lat,
			country: null,
		};
	return search.city ? null : own;
}
function request(search: ScoutingSearch, place: Place): ScoutingRequest {
	return {
		city: place.id,
		lon: place.lon,
		lat: place.lat,
		radius: search.radius ?? 50,
		position: search.position,
		level: search.level,
		open: search.open ? true : undefined,
		page: search.page ?? 1,
	};
}
export const Route = createFileRoute("/$locale/scouting")({
	validateSearch: ScoutingSearchSchema,
	loaderDeps: ({ search }) => search,
	loader: async ({ params, context, deps }) => {
		const r = await getOwnProfile();
		if (!r.ok) {
			if (r.error === "unauthorized")
				throw redirect({
					to: "/$locale/sign-in",
					params: { locale: params.locale },
					search: { returnTo: `/${params.locale}/scouting` },
				});
			throw new Error("Scouting unavailable");
		}
		if (!r.value.initialized || !r.value.profile?.isOnboarded)
			throw redirect({
				to: "/$locale/onboarding",
				params: { locale: params.locale },
			});
		const access = scoutAccess(
			r.value.profile.userType,
			r.value.verification,
			r.value.isAdmin,
		);
		const place = center(deps, r.value.place);
		if (access === "allowed" && place)
			await context.queryClient.ensureQueryData(
				scoutingOptions(context.locale, request(deps, place)),
			);
		return { access, own: r.value.place };
	},
	headers: () => ({ "Cache-Control": "private, no-store" }),
	staleTime: 0,
	component: Page,
});
const text = {
	fr: {
		title: "Recherche de joueurs",
		forbidden: "Réservé aux recruteurs et aux clubs.",
		position: "Poste",
		anyPosition: "Tous les postes",
		anyLevel: "Tous les niveaux",
		openOnly: "Ouverts aux opportunités uniquement",
		pickCity: "Choisissez une ville pour lancer la recherche.",
		empty: "Aucun joueur dans cette zone.",
		error: "Recherche indisponible.",
		retry: "Réessayer",
		previous: "Précédent",
		next: "Suivant",
	},
	en: {
		title: "Player search",
		forbidden: "Reserved to recruiters and clubs.",
		position: "Position",
		anyPosition: "All positions",
		anyLevel: "All levels",
		openOnly: "Open to opportunities only",
		pickCity: "Pick a city to start searching.",
		empty: "No player in this area.",
		error: "Search unavailable.",
		retry: "Retry",
		previous: "Previous",
		next: "Next",
	},
} as const;
const control =
	"w-full h-10 rounded-md border border-hair bg-transparent px-3 text-[14px] outline-none focus:border-primary";
function Page() {
	const { access, own } = Route.useLoaderData();
	const { locale } = Route.useRouteContext();
	const search = Route.useSearch(),
		navigate = Route.useNavigate();
	const t = text[locale],
		g = geoMessages[locale],
		pm = profileMessages[locale];
	const [cleared, setCleared] = useState(false);
	const place = center(search, own);
	const input = place && !cleared ? request(search, place) : null;
	if (access !== "allowed")
		return (
			<div className="rise py-20 text-center text-sm text-muted-foreground">
				<h1 className="font-oswald text-2xl font-bold tracking-wide uppercase text-foreground">
					{t.title}
				</h1>
				{access === "forbidden" ? (
					<p className="mt-4">{t.forbidden}</p>
				) : (
					<div className="mx-auto mt-4 max-w-md text-left">
						<ScoutStatus state={access} locale={locale} />
					</div>
				)}
			</div>
		);
	const go = (patch: Partial<ScoutingSearch>) =>
		void navigate({ search: { ...search, page: undefined, ...patch } });
	return (
		<div className="rise -mx-4 sm:mx-auto sm:max-w-xl">
			<header className="relative z-10 px-4 space-y-3 sm:px-0">
				<h1 className="font-oswald text-2xl font-bold tracking-wide uppercase">
					{t.title}
				</h1>
				<CityField
					key={place?.id ?? "none"}
					locale={locale}
					label={g.city}
					labelClassName="sr-only"
					inputClassName={control}
					defaultPlace={place}
					onChange={(next) => {
						setCleared(!next);
						if (next)
							go({
								city: next.id,
								label: next.label,
								lon: next.lon,
								lat: next.lat,
							});
					}}
				/>
				<div className="grid grid-cols-2 gap-3">
					<label className="block text-[12px] text-muted-foreground">
						{g.radius}
						<select
							className={`${control} mt-1 text-foreground`}
							value={search.radius ?? 50}
							onChange={(e) =>
								go({
									radius: Number(e.target.value) as ScoutingRequest["radius"],
								})
							}
						>
							{SCOUTING_RADII.map((r) => (
								<option key={r} value={r}>
									{g.km(r)}
								</option>
							))}
						</select>
					</label>
					<label className="block text-[12px] text-muted-foreground">
						{t.position}
						<select
							className={`${control} mt-1 text-foreground`}
							value={search.position ?? ""}
							onChange={(e) =>
								go({
									position: (e.target.value || undefined) as
										| ScoutingSearch["position"]
										| undefined,
								})
							}
						>
							<option value="">{t.anyPosition}</option>
							{POSITIONS.map((p) => (
								<option key={p} value={p}>
									{positionMessages[locale][p]}
								</option>
							))}
						</select>
					</label>
					<label className="block text-[12px] text-muted-foreground">
						{pm.level}
						<select
							className={`${control} mt-1 text-foreground`}
							value={search.level ?? ""}
							onChange={(e) =>
								go({
									level: (e.target.value || undefined) as
										| ScoutingSearch["level"]
										| undefined,
								})
							}
						>
							<option value="">{t.anyLevel}</option>
							{LEVELS.map((l) => (
								<option key={l} value={l}>
									{pm.levels[l]}
								</option>
							))}
						</select>
					</label>
					<label className="flex items-end gap-2 pb-2.5 text-[13px]">
						<input
							type="checkbox"
							className="size-4 accent-primary"
							checked={search.open === true}
							onChange={(e) => go({ open: e.target.checked || undefined })}
						/>
						{t.openOnly}
					</label>
				</div>
			</header>
			{!input && (
				<p className="px-4 py-16 text-center text-sm text-muted-foreground sm:px-0">
					{t.pickCity}
				</p>
			)}
			{input && <Results locale={locale} input={input} search={search} />}
		</div>
	);
}
function Results({
	locale,
	input,
	search,
}: {
	locale: "fr" | "en";
	input: ScoutingRequest;
	search: ScoutingSearch;
}) {
	const t = text[locale],
		query = useQuery(scoutingOptions(locale, input)),
		data = query.data,
		page = input.page;
	return (
		<>
			{query.isPending && <FeedPending locale={locale} />}
			{query.isError && (
				<div role="alert" className="px-4 py-10 space-y-3 sm:px-0">
					<p className="text-sm text-muted-foreground">{t.error}</p>
					<Button variant="outline" onClick={() => query.refetch()}>
						{t.retry}
					</Button>
				</div>
			)}
			{data && !data.users.length && (
				<div className="flex flex-col items-center justify-center gap-3 py-20 text-muted-foreground">
					<Icon name="search" className="size-10" />
					<p className="text-sm">{t.empty}</p>
				</div>
			)}
			{data && data.users.length > 0 && (
				<div className="mt-4 divide-y divide-hair border-y border-hair">
					{data.users.map((user) => (
						<ExploreUserRow key={user.id} user={user} locale={locale} />
					))}
				</div>
			)}
			{data && (page > 1 || data.hasNext) && (
				<nav className="flex justify-between px-4 py-4 text-sm sm:px-0">
					{page > 1 ? (
						<Link
							to="/$locale/scouting"
							params={{ locale }}
							search={{ ...search, page: page - 1 }}
						>
							{t.previous}
						</Link>
					) : (
						<span />
					)}
					{data.hasNext && (
						<Link
							to="/$locale/scouting"
							params={{ locale }}
							search={{ ...search, page: page + 1 }}
						>
							{t.next}
						</Link>
					)}
				</nav>
			)}
		</>
	);
}
