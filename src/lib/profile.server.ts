import {
	fenceAccounts,
	isAccountActive,
} from "./account-lifecycle-anchor.server";
import "@tanstack/react-start/server-only";
import {
	AppwriteException,
	Permission,
	Query,
	Role,
	TablesDB,
} from "node-appwrite";
import {
	AuthFailure,
	client,
	configuration,
	identity,
	mutation,
	privateResponse,
} from "./auth-context.server";
import type { Place } from "./geo-contract";
import { hasLevel, publicProfile } from "./profile-contract";
import type {
	Onboarding,
	ProfileEdit,
	UserTypeChange,
	Validated,
	VerificationDecision,
} from "./profile-input";
import { isScoutingRole } from "./scouting-input";
import { reportUnexpected } from "./server-failure.server";
export type ProfileError =
	| "unauthorized"
	| "forbidden"
	| "origin"
	| "invalid"
	| "unavailable"
	| "conflict"
	| "notFound";
type Result<T> = { ok: true; value: T } | { ok: false; error: ProfileError };
async function boundary<T>(run: () => Promise<T>): Promise<Result<T>> {
	privateResponse();
	try {
		return { ok: true, value: await run() };
	} catch (e) {
		if (e instanceof AuthFailure)
			return {
				ok: false,
				error: e.reason === "credentials" ? "unauthorized" : e.reason,
			};
		if (e instanceof AppwriteException && e.code === 409)
			return { ok: false, error: "conflict" };
		reportUnexpected("profile", e);
		return { ok: false, error: "unavailable" };
	}
}
function database() {
	const id = process.env.START_APPWRITE_DATABASE;
	if (!id) throw new AuthFailure("unavailable");
	return id;
}
function writer() {
	const key = process.env.START_APPWRITE_PROFILE_WRITER_KEY;
	if (!key || key === configuration().key) throw new AuthFailure("unavailable");
	return new TablesDB(client(configuration()).setKey(key));
}
function acl(id: string, published = false) {
	return published
		? [Permission.read(Role.any())]
		: [Permission.read(Role.user(id)), Permission.read(Role.label("admin"))];
}
// Coordinates never get Role.any: only the owner and admins may read them.
export function locationPermissions(id: string) {
	return [Permission.read(Role.user(id)), Permission.read(Role.label("admin"))];
}
type Point = [number, number];
function pointOf(value: unknown): Point | null {
	return Array.isArray(value) &&
		typeof value[0] === "number" &&
		typeof value[1] === "number"
		? [value[0], value[1]]
		: null;
}
async function syncLocation(
	db: TablesDB,
	read: TablesDB,
	transactionId: string,
	id: string,
	profile: Record<string, unknown>,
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
	if (!next) {
		if (existing) await db.deleteRow(ref);
		return;
	}
	const data = {
		cityLocation: next,
		userType: profile.userType,
		position: profile.position,
		level: profile.level ?? null,
		isOpen: profile.isOpen ?? null,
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
async function maybe(db: TablesDB, tableId: string, id: string) {
	try {
		return await db.getRow({ databaseId: database(), tableId, rowId: id });
	} catch (e) {
		if (e instanceof AppwriteException && e.code === 404) return null;
		throw e;
	}
}
async function clubLabel(profile: Record<string, unknown>) {
	if (typeof profile.clubName === "string") return profile.clubName;
	if (typeof profile.clubId !== "string") return null;
	const club = await maybe(
		new TablesDB(client(configuration())),
		"profiles",
		profile.clubId,
	).catch(() => null);
	return (club?.name as string | null | undefined) ?? null;
}
async function self() {
	const context = await identity();
	return { ...context, db: new TablesDB(context.sessionClient) };
}
async function transaction<T>(db: TablesDB, run: (id: string) => Promise<T>) {
	const tx = await db.createTransaction({ ttl: 60 });
	try {
		const result = await run(tx.$id);
		await db.updateTransaction({ transactionId: tx.$id, commit: true });
		return result;
	} catch (e) {
		try {
			await db.updateTransaction({ transactionId: tx.$id, rollback: true });
		} catch {}
		throw e;
	}
}
export function readOwnProfile() {
	return boundary(async () => {
		const { viewer, user, db } = await self();
		const [profile, privateRow, location] = await Promise.all([
			maybe(db, "profiles", viewer.id),
			maybe(db, "private_profiles", viewer.id),
			maybe(db, "profile_locations", viewer.id),
		]);
		return {
			id: viewer.id,
			email: user.email,
			isAdmin: viewer.role === "admin",
			initialized: !!profile && !!privateRow,
			profile: profile ? publicProfile(profile) : null,
			place: profile ? storedPlace(profile, location) : null,
			verification: (privateRow?.scoutVerification ?? null) as
				| "PENDING"
				| "VERIFIED"
				| "REJECTED"
				| null,
			identity: profile
				? {
						jerseyNumber: (profile.jerseyNumber ?? null) as number | null,
						club: await clubLabel(profile),
					}
				: null,
			details: privateRow
				? {
						fullName: privateRow.fullName as string | null,
						birthday: privateRow.birthday as string | null,
						license: privateRow.license as string | null,
						clubSize: privateRow.clubSize as number | null,
						clubPosition: privateRow.clubPosition as string | null,
					}
				: null,
		};
	});
}
// Public profile rows keep the city name and id only; coordinates go to profile_locations.
export function geoPatch(place: Place | null) {
	return {
		cityId: place?.id ?? null,
		cityCountry: place?.country ?? null,
		cityLocation: null,
	};
}
const placePoint = (place: Place | null): Point | null =>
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
export type OwnProfile = Extract<
	Awaited<ReturnType<typeof readOwnProfile>>,
	{ ok: true }
>["value"];
export function initializeProfile(input: Validated<Record<string, never>>) {
	return boundary(async () => {
		mutation();
		const { viewer, db } = await self();
		if (!input.valid) throw new AuthFailure("invalid");
		const [p, d] = await Promise.all([
			maybe(db, "profiles", viewer.id),
			maybe(db, "private_profiles", viewer.id),
		]);
		if (p && d) return { initialized: true as const };
		const write = writer();
		try {
			await transaction(write, async (transactionId) => {
				await fenceAccounts(transactionId, [viewer.id]);
				const ref = { databaseId: database(), rowId: viewer.id, transactionId };
				if (!p)
					await write.createRow({
						...ref,
						tableId: "profiles",
						data: {
							name: null,
							nameFolded: null,
							image: null,
							biography: null,
							localisation: null,
							position: [],
							foot: [],
							userType: "USER",
							isOnboarded: false,
							createdAt: new Date().toISOString(),
							updatedAt: null,
						},
						permissions: acl(viewer.id),
					});
				if (!d)
					await write.createRow({
						...ref,
						tableId: "private_profiles",
						data: { role: "USER" },
						permissions: acl(viewer.id),
					});
			});
		} catch (e) {
			if (!(e instanceof AppwriteException && e.code === 409)) throw e;
			// A concurrent initialization may win. Never upsert or overwrite imported rows.
			const [afterP, afterD] = await Promise.all([
				maybe(db, "profiles", viewer.id),
				maybe(db, "private_profiles", viewer.id),
			]);
			if (!afterP || !afterD) throw e;
		}
		return { initialized: true as const };
	});
}
export function completeOnboarding(input: Validated<Onboarding>) {
	return boundary(async () => {
		mutation();
		const { viewer, db } = await self();
		if (!input.valid) throw new AuthFailure("invalid");
		const [p, d] = await Promise.all([
			maybe(db, "profiles", viewer.id),
			maybe(db, "private_profiles", viewer.id),
		]);
		if (!p || !d || p.isOnboarded) throw new AuthFailure("forbidden");
		const data = input.data;
		const profile = {
			name: data.name,
			nameFolded: data.name.normalize("NFC").toLocaleLowerCase("fr"),
			biography: data.biography,
			localisation: data.place?.label ?? data.city,
			...geoPatch(data.place),
			userType: data.userType,
			isOnboarded: true,
			updatedAt: new Date().toISOString(),
			...(data.userType === "COACH" || data.userType === "RECRUITER"
				? await clubLink(data.clubName)
				: {}),
			position: data.userType === "PLAYER" ? data.position : [],
			foot:
				data.userType === "PLAYER"
					? data.foot === "BOTH"
						? ["LEFT", "RIGHT"]
						: [data.foot]
					: [],
		};
		const details: Record<string, unknown> = {};
		if ("birthDate" in data)
			details.birthday = `${data.birthDate}T00:00:00.000Z`;
		if (data.userType === "CLUB") details.fullName = data.clubName;
		if ("license" in data) details.license = data.license || null;
		if (data.userType === "CLUB") {
			details.clubSize = data.clubSize;
			details.clubPosition = data.clubPosition;
		}
		const requested = isScoutingRole(data.userType);
		if (requested) details.scoutVerification = "PENDING";
		await writePair({
			id: viewer.id,
			read: db,
			current: p,
			profile,
			details,
			point: placePoint(data.place),
			after: requested
				? (write, tx) =>
						recordVerification(write, tx, viewer.id, viewer.id, "REQUESTED")
				: undefined,
		});
		return { updated: true as const };
	});
}
// The account type is chosen once during onboarding; afterwards only an admin may change it.
export function changeUserType(input: Validated<UserTypeChange>) {
	return boundary(async () => {
		mutation();
		const { viewer, db: read } = await self();
		if (viewer.role !== "admin") throw new AuthFailure("forbidden");
		if (!input.valid) throw new AuthFailure("invalid");
		const { id, userType } = input.data;
		const [p, d] = await Promise.all([
			maybe(read, "profiles", id),
			maybe(read, "private_profiles", id),
		]);
		if (!p?.isOnboarded || !d) throw new AuthFailure("forbidden");
		const db = writer();
		if (p.userType === userType) return { userType };
		const scout = isScoutingRole(userType);
		const verified = d.scoutVerification === "VERIFIED";
		const request = scout && !verified && d.scoutVerification !== "PENDING";
		await transaction(db, async (transactionId) => {
			await fenceAccounts(transactionId, [viewer.id, id]);
			const ref = { databaseId: database(), rowId: id, transactionId };
			await db.updateRow({
				...ref,
				tableId: "profiles",
				data: {
					userType,
					updatedAt: new Date().toISOString(),
					...(scout ? {} : { verifiedAt: null }),
				},
			});
			if (!scout || request)
				await db.updateRow({
					...ref,
					tableId: "private_profiles",
					data: { scoutVerification: scout ? "PENDING" : null },
				});
			if (request)
				await recordVerification(db, transactionId, id, viewer.id, "REQUESTED");
			await syncLocation(
				db,
				read,
				transactionId,
				id,
				{ ...p, userType },
				undefined,
			);
		});
		return { userType };
	});
}
async function writePair({
	id,
	read,
	current,
	profile,
	details,
	point,
	after,
}: {
	id: string;
	read: TablesDB;
	current: Record<string, unknown>;
	profile: Record<string, unknown>;
	details: Record<string, unknown>;
	point: Point | null | undefined;
	after?: (db: TablesDB, transactionId: string) => Promise<void>;
}) {
	const db = writer();
	await transaction(db, async (transactionId) => {
		await fenceAccounts(transactionId, [id]);
		const ref = { databaseId: database(), rowId: id, transactionId };
		await db.updateRow({
			...ref,
			tableId: "profiles",
			data: profile,
			permissions: acl(id, true),
		});
		// An empty patch is supported; no role, imported dimensions or timestamps are replaced.
		await db.updateRow({
			...ref,
			tableId: "private_profiles",
			data: details,
			permissions: acl(id),
		});
		await syncLocation(
			db,
			read,
			transactionId,
			id,
			{ ...current, ...profile },
			point,
		);
		await after?.(db, transactionId);
	});
}
export function editProfile(input: Validated<ProfileEdit>) {
	return boundary(async () => {
		mutation();
		const { viewer, db } = await self();
		if (!input.valid) throw new AuthFailure("invalid");
		const [p, d] = await Promise.all([
			maybe(db, "profiles", viewer.id),
			maybe(db, "private_profiles", viewer.id),
		]);
		if (!p?.isOnboarded || !d) throw new AuthFailure("forbidden");
		const v = input.data;
		if (
			(p.userType !== "CLUB"
				? v.clubSize !== null || v.clubPosition !== null
				: !!v.club) ||
			(!hasLevel(p.userType) && (!!v.level || v.isOpen === true))
		)
			throw new AuthFailure("invalid");
		const point =
			v.place !== undefined
				? placePoint(v.place)
				: v.localisation !== p.localisation
					? null
					: undefined;
		await writePair({
			id: viewer.id,
			read: db,
			current: p,
			point,
			profile: {
				name: v.name,
				nameFolded: v.name.normalize("NFC").toLocaleLowerCase("fr"),
				biography: v.biography,
				localisation: v.localisation,
				...(point === undefined ? {} : geoPatch(v.place ?? null)),
				position: v.position,
				foot: v.foot,
				...(await identityPatch(v)),
				updatedAt: new Date().toISOString(),
			},
			details: {
				fullName: v.fullName,
				birthday: v.birthday ? `${v.birthday}T00:00:00.000Z` : null,
				license: v.license,
				clubSize: v.clubSize,
				clubPosition: v.clubPosition,
			},
		});
		return { updated: true as const };
	});
}
async function identityPatch(v: ProfileEdit) {
	return {
		...(v.jerseyNumber === undefined ? {} : { jerseyNumber: v.jerseyNumber }),
		...(v.club === undefined ? {} : await clubLink(v.club)),
		...(v.level === undefined ? {} : { level: v.level }),
		...(v.isOpen === undefined ? {} : { isOpen: v.isOpen }),
	};
}
// A typed club name links to the matching onboarded CLUB profile when exactly one exists.
async function clubLink(name: string | null) {
	if (!name) return { clubId: null, clubName: null };
	const db = new TablesDB(client(configuration()));
	const match = await db.listRows({
		databaseId: database(),
		tableId: "profiles",
		queries: [
			Query.equal("isOnboarded", true),
			Query.equal("userType", "CLUB"),
			Query.equal("nameFolded", name.normalize("NFC").toLocaleLowerCase("fr")),
			Query.select(["$id"]),
			Query.limit(2),
		],
		total: false,
	});
	const [only, other] = match.rows;
	// The typed name stays as a display snapshot so readers need no join.
	return { clubId: only && !other ? only.$id : null, clubName: name };
}
export function readPublicProfile(input: Validated<{ id: string }>) {
	return boundary(async () => {
		if (!input.valid) throw new AuthFailure("invalid");
		// An anonymous, keyless client enforces published-only access, even for admins.
		const db = new TablesDB(client(configuration()));
		let p: Awaited<ReturnType<typeof maybe>>;
		try {
			p = await maybe(db, "profiles", input.data.id);
		} catch (error) {
			if (
				error instanceof AppwriteException &&
				[401, 403, 404].includes(error.code)
			)
				return null;
			throw error;
		}
		if (!p?.isOnboarded || !(await isAccountActive(input.data.id))) return null;
		return publicProfile(p);
	});
}
export type PendingVerification = {
	id: string;
	name: string | null;
	userType: string;
	createdAt: string;
};
// Admin queue of recruiter and club accounts waiting for a decision.
export function listVerifications() {
	return boundary(async (): Promise<PendingVerification[]> => {
		const { viewer, db } = await self();
		if (viewer.role !== "admin") throw new AuthFailure("forbidden");
		const pending = await db.listRows({
			databaseId: database(),
			tableId: "private_profiles",
			queries: [
				Query.equal("scoutVerification", "PENDING"),
				Query.select(["$id"]),
				Query.orderAsc("$createdAt"),
				Query.limit(50),
			],
			total: false,
		});
		const ids = pending.rows.map((r) => r.$id);
		if (!ids.length) return [];
		const profiles = await db.listRows({
			databaseId: database(),
			tableId: "profiles",
			queries: [
				Query.equal("$id", ids),
				Query.select(["$id", "name", "userType", "createdAt"]),
				Query.limit(ids.length),
			],
			total: false,
		});
		const byId = new Map(profiles.rows.map((r) => [r.$id, r]));
		return ids.flatMap((id) => {
			const p = byId.get(id);
			return p && isScoutingRole(p.userType)
				? [
						{
							id,
							name: (p.name as string | null) ?? null,
							userType: String(p.userType),
							createdAt: String(p.createdAt),
						},
					]
				: [];
		});
	});
}
// Approval opens scouting and shows the public badge; both decisions are audited.
export function decideVerification(input: Validated<VerificationDecision>) {
	return boundary(async () => {
		mutation();
		const { viewer, db: read } = await self();
		if (viewer.role !== "admin") throw new AuthFailure("forbidden");
		if (!input.valid) throw new AuthFailure("invalid");
		const { id, decision } = input.data;
		const [p, d] = await Promise.all([
			maybe(read, "profiles", id),
			maybe(read, "private_profiles", id),
		]);
		if (!p?.isOnboarded || !d || !isScoutingRole(p.userType))
			throw new AuthFailure("forbidden");
		const status = decision === "APPROVED" ? "VERIFIED" : "REJECTED";
		if (d.scoutVerification === status) return { status };
		const db = writer();
		await transaction(db, async (transactionId) => {
			await fenceAccounts(transactionId, [viewer.id, id]);
			const ref = { databaseId: database(), rowId: id, transactionId };
			await db.updateRow({
				...ref,
				tableId: "private_profiles",
				data: { scoutVerification: status },
			});
			await db.updateRow({
				...ref,
				tableId: "profiles",
				data: {
					verifiedAt: status === "VERIFIED" ? new Date().toISOString() : null,
				},
			});
			await recordVerification(db, transactionId, id, viewer.id, decision);
		});
		return { status };
	});
}
