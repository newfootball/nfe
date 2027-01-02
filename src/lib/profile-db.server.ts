import "@tanstack/react-start/server-only";
import { Permission, Role, TablesDB } from "node-appwrite";
import {
	appwriteDatabaseId,
	client,
	configuration,
	boundary as guard,
	identity,
	isAppwrite,
	roleDB,
	viewerReason,
} from "./auth-context.server";
import type { Place } from "./geo-contract";
import { CONTRACTS, GENDERS } from "./profile-contract";

type ProfileError =
	| "unauthorized"
	| "forbidden"
	| "origin"
	| "invalid"
	| "unavailable"
	| "conflict"
	| "notFound";
export type Result<T> =
	{ ok: true; value: T } | { ok: false; error: ProfileError };
export const boundary = <T>(run: () => Promise<T>): Promise<Result<T>> =>
	guard(run, {
		module: "profile",
		mapError: (e) =>
			viewerReason(e) ?? (isAppwrite(e, 409) ? "conflict" : undefined),
	});
export const database = appwriteDatabaseId;
export const writer = () => roleDB("START_APPWRITE_PROFILE_WRITER_KEY");
export function acl(id: string, published = false) {
	return published
		? [Permission.read(Role.any())]
		: [Permission.read(Role.user(id)), Permission.read(Role.label("admin"))];
}
// Coordinates never get Role.any: only the owner and admins may read them.
export function locationPermissions(id: string) {
	return [Permission.read(Role.user(id)), Permission.read(Role.label("admin"))];
}
export type Point = [number, number];
function pointOf(value: unknown): Point | null {
	return Array.isArray(value) &&
		typeof value[0] === "number" &&
		typeof value[1] === "number"
		? [value[0], value[1]]
		: null;
}
// Searchable copies of private player details, kept only while the player opts in.
export function scoutingDetails(
	userType: unknown,
	details: Record<string, unknown>,
) {
	const visible = userType === "PLAYER" && !!details.scoutVisibleAt;
	const number = (v: unknown) => (visible && typeof v === "number" ? v : null);
	const choice = (v: unknown, options: readonly unknown[]) =>
		visible && options.includes(v) ? v : null;
	return {
		size: number(details.size),
		weight: number(details.weight),
		gender: choice(details.gender, GENDERS),
		contract: choice(details.contract, CONTRACTS),
		// Never the licence number, only whether there is one.
		licensed: visible ? !!details.license : null,
	};
}
export async function syncLocation(
	db: TablesDB,
	read: TablesDB,
	transactionId: string,
	id: string,
	profile: Record<string, unknown>,
	details: Record<string, unknown>,
	point: Point | null | undefined,
) {
	const existing = await maybe(read, "profile_locations", id);
	const next =
		point === undefined
			? (pointOf(existing?.cityLocation) ?? pointOf(profile.cityLocation))
			: point;
	const ref = {
		databaseId: database(),
		tableId: "profile_locations",
		rowId: id,
		transactionId,
	};
	const searchable = scoutingDetails(profile.userType, details);
	// Players who opted in stay searchable without a city.
	if (!next && searchable.licensed === null) {
		if (existing) await db.deleteRow(ref);
		return;
	}
	const data = {
		cityLocation: next,
		userType: profile.userType,
		position: profile.position,
		level: profile.level ?? null,
		isOpen: profile.isOpen ?? null,
		// Scouting filters; birthYear is only set while the owner shows their age.
		foot: Array.isArray(profile.foot) ? profile.foot : [],
		birthYear: typeof profile.birthYear === "number" ? profile.birthYear : null,
		...searchable,
		createdAt: profile.createdAt,
	};
	if (existing) await db.updateRow({ ...ref, data });
	else
		await db.createRow({ ...ref, data, permissions: locationPermissions(id) });
}
export type VerificationAction = "REQUESTED" | "APPROVED" | "REJECTED";
export async function recordVerification(
	db: TablesDB,
	transactionId: string,
	userId: string,
	actorId: string,
	action: VerificationAction,
) {
	await db.createRow({
		databaseId: database(),
		tableId: "verification_events",
		rowId: crypto.randomUUID(),
		transactionId,
		data: { userId, actorId, action, createdAt: new Date().toISOString() },
		permissions: [Permission.read(Role.label("admin"))],
	});
}
export async function maybe(db: TablesDB, tableId: string, id: string) {
	try {
		return await db.getRow({ databaseId: database(), tableId, rowId: id });
	} catch (e) {
		if (isAppwrite(e, 404)) return null;
		throw e;
	}
}
export async function clubLabel(profile: Record<string, unknown>) {
	if (typeof profile.clubName === "string") return profile.clubName;
	if (typeof profile.clubId !== "string") return null;
	const club = await maybe(
		new TablesDB(client(configuration())),
		"profiles",
		profile.clubId,
	).catch(() => null);
	return (club?.name as string | null | undefined) ?? null;
}
export async function self() {
	const context = await identity();
	return { ...context, db: new TablesDB(context.sessionClient) };
}
// Public profile rows keep the city name and id only; coordinates go to profile_locations.
export function geoPatch(place: Place | null) {
	return {
		cityId: place?.id ?? null,
		cityCountry: place?.country ?? null,
		cityLocation: null,
	};
}
export const placePoint = (place: Place | null): Point | null =>
	place ? [place.lon, place.lat] : null;
export function storedPlace(
	row: Record<string, unknown>,
	location?: Record<string, unknown> | null,
): Place | null {
	const point = pointOf(location?.cityLocation) ?? pointOf(row.cityLocation);
	if (
		typeof row.cityId !== "string" ||
		typeof row.localisation !== "string" ||
		!point
	)
		return null;
	return {
		id: row.cityId,
		label: row.localisation,
		lon: point[0],
		lat: point[1],
		country: typeof row.cityCountry === "string" ? row.cityCountry : null,
	};
}
