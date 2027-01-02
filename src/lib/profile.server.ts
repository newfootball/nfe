import {
	fenceAccounts,
	isAccountActive,
} from "./account-lifecycle-anchor.server";
import "@tanstack/react-start/server-only";
import { Query, TablesDB } from "node-appwrite";
import {
	AuthFailure,
	client,
	configuration,
	isAppwrite,
	mutation,
	withTransaction,
} from "./auth-context.server";
import { foldPlain } from "./feed-input";
import { hiddenFromViewer } from "./listing-visibility.server";
import { type Gender, hasLevel, publicProfile } from "./profile-contract";
import {
	acl,
	boundary,
	clubLabel,
	database,
	geoPatch,
	maybe,
	type Point,
	placePoint,
	recordVerification,
	self,
	storedPlace,
	syncLocation,
	writer,
} from "./profile-db.server";
import type {
	Availability,
	Onboarding,
	ProfileEdit,
	UserTypeChange,
	Validated,
} from "./profile-input";
import {
	birthdayAllowed,
	birthYearOf,
	DEFAULT_PUBLIC_FIELDS,
	type PublicField,
	publicFieldsOf,
} from "./profile-visibility";
import { hasBlocked, optionalViewerId } from "./safety.server";
import { isScoutingRole } from "./scouting-input";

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
			accountName: user.name,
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
						jerseyNumber: (privateRow?.jerseyNumber ??
							profile.jerseyNumber ??
							null) as number | null,
						club:
							typeof privateRow?.clubName === "string"
								? privateRow.clubName
								: await clubLabel(profile),
						publicFields: publicFieldsOf(privateRow?.publicFields),
					}
				: null,
			details: privateRow
				? {
						fullName: privateRow.fullName as string | null,
						birthday: privateRow.birthday as string | null,
						license: privateRow.license as string | null,
						size: privateRow.size as number | null,
						weight: privateRow.weight as number | null,
						gender: privateRow.gender as Gender | null,
						contract: privateRow.contract as string | null,
						clubSize: privateRow.clubSize as number | null,
						clubPosition: privateRow.clubPosition as string | null,
						scoutVisible: !!privateRow.scoutVisibleAt,
					}
				: null,
		};
	});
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
			await withTransaction(write, async (transactionId) => {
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
			if (!isAppwrite(e, 409)) throw e;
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
		details.publicFields = [...DEFAULT_PUBLIC_FIELDS];
		if (data.userType === "COACH" || data.userType === "RECRUITER")
			details.clubName = data.clubName;
		if (data.userType === "CLUB") details.fullName = data.clubName;
		if ("gender" in data) details.gender = data.gender;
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
			currentDetails: d,
			profile,
			details,
			point: placePoint(data.place),
			after: async (write, tx) => {
				await syncAuthorType(write, tx, viewer.id, data.userType);
				if (requested)
					await recordVerification(
						write,
						tx,
						viewer.id,
						viewer.id,
						"REQUESTED",
					);
			},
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
		await withTransaction(db, async (transactionId) => {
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
			// A new account type never inherits the player's search consent.
			await db.updateRow({
				...ref,
				tableId: "private_profiles",
				data: {
					scoutVisibleAt: null,
					...(!scout || request
						? { scoutVerification: scout ? "PENDING" : null }
						: {}),
				},
			});
			await syncAuthorType(db, transactionId, id, userType);
			if (request)
				await recordVerification(db, transactionId, id, viewer.id, "REQUESTED");
			await syncLocation(
				db,
				read,
				transactionId,
				id,
				{ ...p, userType },
				{ ...d, scoutVisibleAt: null },
				undefined,
			);
		});
		return { userType };
	});
}
// Posts carry their author's type so the public post search can filter on it.
async function syncAuthorType(
	db: TablesDB,
	transactionId: string,
	userId: string,
	authorType: string,
) {
	await db.updateRows({
		databaseId: database(),
		tableId: "posts",
		data: { authorType },
		queries: [Query.equal("userId", userId)],
		transactionId,
	});
}
async function writePair({
	id,
	read,
	current,
	currentDetails,
	profile,
	details,
	point,
	after,
}: {
	id: string;
	read: TablesDB;
	current: Record<string, unknown>;
	currentDetails: Record<string, unknown>;
	profile: Record<string, unknown>;
	details: Record<string, unknown>;
	point: Point | null | undefined;
	after?: (db: TablesDB, transactionId: string) => Promise<void>;
}) {
	const db = writer();
	await withTransaction(db, async (transactionId) => {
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
			{ ...currentDetails, ...details },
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
		if (!birthdayAllowed(v.birthday, d.birthday))
			throw new AuthFailure("invalid");
		if (
			(p.userType !== "CLUB"
				? v.clubSize !== null || v.clubPosition !== null
				: !!v.club) ||
			(!hasLevel(p.userType) && (!!v.level || v.isOpen === true))
		)
			throw new AuthFailure("invalid");
		const physical = Object.fromEntries(
			(["size", "weight", "gender", "contract"] as const)
				.filter((key) => v[key] !== undefined)
				.map((key) => [key, v[key]]),
		);
		if (
			p.userType !== "PLAYER" &&
			(v.scoutVisible === true ||
				Object.values(physical).some((value) => value !== null))
		)
			throw new AuthFailure("invalid");
		const identity = await identityPatch(v, p, d);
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
			currentDetails: d,
			point,
			profile: {
				name: v.name,
				nameFolded: v.name.normalize("NFC").toLocaleLowerCase("fr"),
				biography: v.biography,
				localisation: v.localisation,
				...(point === undefined ? {} : geoPatch(v.place ?? null)),
				position: v.position,
				foot: v.foot,
				...identity.profile,
				updatedAt: new Date().toISOString(),
			},
			details: {
				fullName: v.fullName,
				birthday: v.birthday ? `${v.birthday}T00:00:00.000Z` : null,
				license: v.license,
				...physical,
				...(v.scoutVisible === undefined
					? {}
					: {
							scoutVisibleAt: v.scoutVisible
								? (d.scoutVisibleAt ?? new Date().toISOString())
								: null,
						}),
				clubSize: v.clubSize,
				clubPosition: v.clubPosition,
				...identity.details,
			},
		});
		return { updated: true as const };
	});
}
export function editAvailability(input: Validated<Availability>) {
	return boundary(async () => {
		mutation();
		const { viewer, db } = await self();
		if (!input.valid) throw new AuthFailure("invalid");
		const [p, d] = await Promise.all([
			maybe(db, "profiles", viewer.id),
			maybe(db, "private_profiles", viewer.id),
		]);
		if (!p?.isOnboarded || !d || !hasLevel(p.userType))
			throw new AuthFailure("forbidden");
		await writePair({
			id: viewer.id,
			read: db,
			current: p,
			currentDetails: d,
			point: undefined,
			profile: {
				isOpen: input.data.isOpen,
				updatedAt: new Date().toISOString(),
			},
			details: {},
		});
		return { updated: true as const };
	});
}
// Hidden fields are cleared from the world-readable row; private copies keep them.
async function identityPatch(
	v: ProfileEdit,
	p: Record<string, unknown>,
	d: Record<string, unknown>,
) {
	const fields = v.publicFields ?? publicFieldsOf(d.publicFields);
	const show = (field: PublicField) => fields.includes(field);
	const number =
		v.jerseyNumber !== undefined
			? v.jerseyNumber
			: ((d.jerseyNumber ?? p.jerseyNumber ?? null) as number | null);
	const club =
		v.club !== undefined
			? v.club
			: typeof d.clubName === "string"
				? d.clubName
				: await clubLabel(p);
	const keepClub =
		v.club === undefined && show("CLUB") && (!!p.clubId || !!p.clubName);
	return {
		profile: {
			jerseyNumber: show("NUMBER") ? number : null,
			...(keepClub
				? { clubFolded: clubFold(await clubLabel(p)) }
				: show("CLUB")
					? await clubLink(club)
					: NO_CLUB),
			birthYear: show("AGE") ? birthYearOf(v.birthday) : null,
			...(v.level === undefined ? {} : { level: v.level }),
			...(v.isOpen === undefined ? {} : { isOpen: v.isOpen }),
		},
		details: { publicFields: fields, jerseyNumber: number, clubName: club },
	};
}
const clubFold = (name: string | null) => (name ? foldPlain(name) : null);
const NO_CLUB = { clubId: null, clubName: null, clubFolded: null };
// A typed club name links to the matching onboarded CLUB profile when exactly one exists.
async function clubLink(name: string | null) {
	if (!name) return NO_CLUB;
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
	return {
		clubId: only && !other ? only.$id : null,
		clubName: name,
		clubFolded: clubFold(name),
	};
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
			if (isAppwrite(error, 401, 403, 404)) return null;
			throw error;
		}
		if (!p?.isOnboarded || !(await isAccountActive(input.data.id))) return null;
		if (await hiddenFromViewer(input.data.id)) return null;
		// An account that blocked the viewer is hidden from them.
		const viewerId = await optionalViewerId();
		if (
			viewerId &&
			viewerId !== input.data.id &&
			(await hasBlocked(input.data.id, viewerId))
		)
			return null;
		return publicProfile(p);
	});
}
