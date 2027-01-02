import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod/mini";
import { ExploreUserRow } from "../components/feed/explore-results";
import { FeedPending } from "../components/feed/posts";
import { CityField } from "../components/geo/city-field";
import { Icon } from "../components/home/icon";
import {
	filterControl as control,
	PhysicalFilterFields,
} from "../components/scouting/physical-filters";
import {
	ScoutLists,
	ShortlistToggle,
} from "../components/scouting/scout-lists";
import { ScoutStatus } from "../components/scouting/scout-status";
import { Button } from "../components/ui/button";
import { type Place, PlaceIdSchema, SCOUTING_RADII } from "../lib/geo-contract";
import { geoMessages } from "../lib/geo-messages";
import { homeMessages } from "../lib/home-messages";
import { messages } from "../lib/messages";
import { titleHead } from "../lib/page-title";
import { getOwnProfile } from "../lib/profile";
import { LEVELS, POSITIONS } from "../lib/profile-contract";
import { positionMessages, profileMessages } from "../lib/profile-messages";
import { scoutingOptions } from "../lib/scouting";
import {
	physicalFilters,
	type SavedSearchQuery,
	SCOUTING_MAX_AGE,
	SCOUTING_MIN_AGE,
	ScoutingRadiusSchema,
	type ScoutingRequest,
	scoutAccess,
} from "../lib/scouting-input";
import { scoutingMessages } from "../lib/scouting-messages";

const optional = <T extends z.core.SomeType>(schema: T) =>
	z.catch(z.optional(schema), undefined);
const ageSchema = z
	.int()
	.check(z.gte(SCOUTING_MIN_AGE), z.lte(SCOUTING_MAX_AGE));
const AGES = Array.from(
	{ length: SCOUTING_MAX_AGE - SCOUTING_MIN_AGE + 1 },
	(_v, i) => SCOUTING_MIN_AGE + i,
);
const ScoutingSearchSchema = z.object({
	city: optional(PlaceIdSchema),
	label: optional(z.string().check(z.trim(), z.maxLength(255))),
	lon: optional(z.coerce.number().check(z.gte(-180), z.lte(180))),
	lat: optional(z.coerce.number().check(z.gte(-90), z.lte(90))),
	radius: optional(z.pipe(z.coerce.number(), ScoutingRadiusSchema)),
	position: optional(z.enum(POSITIONS)),
	level: optional(z.enum(LEVELS)),
	open: optional(z.boolean()),
	foot: optional(z.enum(["LEFT", "RIGHT"])),
	minAge: optional(z.pipe(z.coerce.number(), ageSchema)),
	maxAge: optional(z.pipe(z.coerce.number(), ageSchema)),
	minSize: z.catch(physicalFilters.minSize, undefined),
	maxSize: z.catch(physicalFilters.maxSize, undefined),
	minWeight: z.catch(physicalFilters.minWeight, undefined),
	maxWeight: z.catch(physicalFilters.maxWeight, undefined),
	gender: z.catch(physicalFilters.gender, undefined),
	contract: z.catch(physicalFilters.contract, undefined),
	licensed: z.catch(physicalFilters.licensed, undefined),
	page: optional(z.pipe(z.coerce.number(), z.int().check(z.gte(1), z.lte(50)))),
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
// Without a place the server lists the most recent open players.
function request(search: ScoutingSearch, place: Place | null): ScoutingRequest {
	return {
		...(place && { city: place.id, lon: place.lon, lat: place.lat }),
		radius: search.radius ?? 50,
		position: search.position,
		level: search.level,
		open: search.open ? true : undefined,
		minAge: search.minAge,
		maxAge: upper(search.minAge, search.maxAge),
		minSize: search.minSize,
		maxSize: upper(search.minSize, search.maxSize),
		minWeight: search.minWeight,
		maxWeight: upper(search.minWeight, search.maxWeight),
		gender: search.gender,
		contract: search.contract,
		licensed: search.licensed,
		foot: search.foot,
		page: search.page ?? 1,
	};
}
// An inverted range keeps only the lower bound.
function upper(min: number | undefined, max: number | undefined) {
	return min !== undefined && max !== undefined && min > max ? undefined : max;
}
const unlocated = {
	city: undefined,
	label: undefined,
	lon: undefined,
	lat: undefined,
};
function saved(input: ScoutingRequest, place: Place): SavedSearchQuery {
	const { page: _page, ...filters } = input;
	return {
		...filters,
		city: place.id,
		lon: place.lon,
		lat: place.lat,
		label: place.label,
	};
}
// A cleared city field lists recent open players until a city is picked again.
function useLocated(search: ScoutingSearch, own: Place | null) {
	const [cleared, setCleared] = useState(false);
	const [lastCity, setLastCity] = useState(search.city);
	if (lastCity !== search.city) {
		setLastCity(search.city);
		if (search.city) setCleared(false);
	}
	return { located: cleared ? null : center(search, own), setCleared };
}
function AroundMe({
	locale,
	own,
	located,
	onPick,
}: {
	locale: "fr" | "en";
	own: Place | null;
	located: Place | null;
	onPick: (place: Place) => void;
}) {
	const t = scoutingMessages[locale];
	if (!own)
		return (
			<p className="text-[12px] text-muted-foreground">
				{t.aroundMeHint}{" "}
				<Link
					to="/$locale/profile/edit-user"
					params={{ locale }}
					className="text-primary hover:underline"
				>
					{geoMessages[locale].prompt.action}
				</Link>
			</p>
		);
	if (located?.id === own.id) return null;
	return (
		<Button
			type="button"
			variant="outline"
			size="sm"
			onClick={() => onPick(own)}
		>
			<Icon name="location" />
			{t.aroundMe}
		</Button>
	);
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
		if (access === "allowed")
			await context.queryClient.ensureQueryData(
				scoutingOptions(context.locale, request(deps, place)),
			);
		return { access, own: r.value.place };
	},
	headers: () => ({ "Cache-Control": "private, no-store" }),
	staleTime: 0,
	head: ({ match, params }) => titleHead(match, params.locale, "scouting"),
	component: Page,
});
function Page() {
	const { access, own } = Route.useLoaderData();
	const { locale } = Route.useRouteContext();
	const search = Route.useSearch(),
		navigate = Route.useNavigate();
	const t = scoutingMessages[locale],
		g = geoMessages[locale],
		pm = profileMessages[locale];
	const { located, setCleared } = useLocated(search, own);
	const [fieldReset, setFieldReset] = useState(0);
	const input = request(search, located);
	if (access !== "allowed")
		return (
			<div className="py-20 text-center text-sm text-muted-foreground rise">
				<h1 className="font-oswald text-2xl font-bold tracking-wide uppercase text-foreground">
					{t.title}
				</h1>
				{access === "forbidden" ? (
					<p className="mt-4">{t.forbidden}</p>
				) : (
					<div className="max-w-md mx-auto mt-4 text-left">
						<ScoutStatus state={access} locale={locale} />
					</div>
				)}
			</div>
		);
	const go = (patch: Partial<ScoutingSearch>) =>
		// The pending location, so two quick changes keep both filters.
		void navigate({
			search: (latest) => ({ ...latest, page: undefined, ...patch }),
		});
	const pick = (next: Place) =>
		go({ city: next.id, label: next.label, lon: next.lon, lat: next.lat });
	return (
		<div className="rise -mx-4 sm:max-w-xl sm:mx-auto">
			<header className="relative z-10 space-y-3 px-4 sm:px-0">
				<div className="flex items-baseline justify-between gap-3">
					<h1 className="font-oswald text-2xl font-bold tracking-wide uppercase">
						{t.title}
					</h1>
					<Link
						to="/$locale/explore"
						params={{ locale }}
						className="text-[12px] text-muted-foreground transition-colors hover:text-foreground"
					>
						{homeMessages[locale].explore}
					</Link>
				</div>
				<CityField
					key={`${search.city ?? "own"}-${fieldReset}`}
					locale={locale}
					label={g.city}
					labelClassName="sr-only"
					inputClassName={control}
					defaultPlace={located}
					onChange={(next) => {
						setCleared(!next);
						if (next) pick(next);
					}}
				/>
				<AroundMe
					locale={locale}
					own={own}
					located={located}
					onPick={(place) => {
						setCleared(false);
						setFieldReset((n) => n + 1);
						pick(place);
					}}
				/>
				<div className="grid grid-cols-2 gap-3">
					<label className="block text-[12px] text-muted-foreground">
						{g.radius}
						<select
							className={`${control} mt-1 text-foreground`}
							value={search.radius ?? 50}
							disabled={!located}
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
					<label className="block text-[12px] text-muted-foreground">
						{t.foot}
						<select
							className={`${control} mt-1 text-foreground`}
							value={search.foot ?? ""}
							onChange={(e) =>
								go({
									foot: (e.target.value || undefined) as
										| ScoutingSearch["foot"]
										| undefined,
								})
							}
						>
							<option value="">{t.anyFoot}</option>
							{(["LEFT", "RIGHT"] as const).map((f) => (
								<option key={f} value={f}>
									{pm.feet[f]}
								</option>
							))}
						</select>
					</label>
					<label className="flex items-end gap-2 pb-2.5 text-[13px]">
						<input
							type="checkbox"
							className="size-4 accent-primary"
							checked={!located || search.open === true}
							disabled={!located}
							onChange={(e) => go({ open: e.target.checked || undefined })}
						/>
						{t.openOnly}
					</label>
					{(["minAge", "maxAge"] as const).map((key) => (
						<label
							key={key}
							className="block text-[12px] text-muted-foreground"
						>
							{t[key]}
							<select
								className={`${control} mt-1 text-foreground`}
								value={search[key] ?? ""}
								onChange={(e) =>
									go({
										[key]: e.target.value ? Number(e.target.value) : undefined,
									})
								}
							>
								<option value="">{t.anyAge}</option>
								{AGES.map((a) => (
									<option key={a} value={a}>
										{a}
									</option>
								))}
							</select>
						</label>
					))}
				</div>
				{(search.minAge !== undefined || search.maxAge !== undefined) && (
					<p className="text-[12px] text-muted-foreground">{t.ageHint}</p>
				)}
				<PhysicalFilterFields locale={locale} value={search} onChange={go} />
			</header>
			{!located && (
				<p className="px-4 pt-4 text-[13px] text-muted-foreground sm:px-0">
					{t.recentHint}
				</p>
			)}
			<Results
				locale={locale}
				input={input}
				search={located ? search : { ...search, ...unlocated }}
			/>
			<ScoutLists
				locale={locale}
				current={located ? saved(input, located) : null}
			/>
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
	const t = scoutingMessages[locale],
		query = useQuery(scoutingOptions(locale, input)),
		data = query.data,
		page = input.page;
	return (
		<>
			{query.isPending && <FeedPending locale={locale} />}
			{query.isError && (
				<div role="alert" className="space-y-3 px-4 py-10 sm:px-0">
					<p className="text-sm text-muted-foreground">{t.error}</p>
					<Button variant="outline" onClick={() => query.refetch()}>
						{messages[locale].retry}
					</Button>
				</div>
			)}
			{data && !data.users.length && (
				<div className="flex flex-col items-center justify-center gap-3 py-20 text-muted-foreground">
					<Icon name="search" className="size-10" />
					<p className="text-sm">
						{input.city === undefined ? t.emptyRecent : t.empty}
					</p>
				</div>
			)}
			{data && data.users.length > 0 && (
				<div className="divide-y divide-hair border-y border-hair mt-4">
					{data.users.map((user) => (
						<ExploreUserRow
							key={user.id}
							user={user}
							locale={locale}
							action={<ShortlistToggle playerId={user.id} locale={locale} />}
						/>
					))}
				</div>
			)}
			{data && (page > 1 || data.hasNext) && (
				<nav className="flex justify-between p-4 text-sm sm:px-0">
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
