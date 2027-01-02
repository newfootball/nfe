// Operator tool for scouting verification (issue #43). Prints counts only, never a
// profile id or a coordinate. Dry run unless `--apply` is given; every phase is idempotent.
//   provision        apply the additive scouting-v1 to v4 schemas (requires geo-v1)
//   copy [--apply]   copy profile coordinates to owner/admin-only profile_locations rows,
//                    drop stale location rows, set RECRUITER/CLUB without a status to PENDING.
//                    Also backfills the scouting-v2 foot and published birth-year filters,
//                    and the scouting-v3 searchable club names and post author types.
//                    Run before deploying the app, and again right before `scrub`.
//   scrub [--apply]  copy again, then null the world-readable profiles.cityLocation.
//                    Run after the new app is deployed.
import { resolve } from "node:path";
import { Client, Permission, Query, Role, TablesDB } from "node-appwrite";
import { foldPlain } from "../src/lib/feed-input";

type Row = Record<string, unknown> & { $id: string };
const SCOUTING_ROLES = ["RECRUITER", "CLUB"];
const PAGE = 100;

export function locationPermissions(id: string) {
	return [Permission.read(Role.user(id)), Permission.read(Role.label("admin"))];
}
function point(value: unknown): [number, number] | null {
	return Array.isArray(value) &&
		typeof value[0] === "number" &&
		typeof value[1] === "number"
		? [value[0], value[1]]
		: null;
}
/** Location row data for a profile, or null when the profile has no coordinates. */
export function locationData(profile: Row) {
	const at = point(profile.cityLocation);
	if (!at) return null;
	return {
		cityLocation: at,
		userType: profile.userType,
		position: Array.isArray(profile.position) ? profile.position : [],
		level: typeof profile.level === "string" ? profile.level : null,
		isOpen: typeof profile.isOpen === "boolean" ? profile.isOpen : null,
		foot: Array.isArray(profile.foot) ? profile.foot : [],
		birthYear: typeof profile.birthYear === "number" ? profile.birthYear : null,
		createdAt: profile.createdAt,
	};
}
export function sameLocation(
	row: Row,
	data: NonNullable<ReturnType<typeof locationData>>,
) {
	return (
		JSON.stringify(point(row.cityLocation)) ===
			JSON.stringify(data.cityLocation) &&
		row.userType === data.userType &&
		JSON.stringify(row.position) === JSON.stringify(data.position) &&
		(row.level ?? null) === data.level &&
		(row.isOpen ?? null) === data.isOpen &&
		JSON.stringify(row.foot ?? []) === JSON.stringify(data.foot) &&
		(row.birthYear ?? null) === data.birthYear &&
		row.createdAt === data.createdAt
	);
}
/** Existing recruiter and club accounts start pending until an admin approves them. */
export function needsPending(profile: Row, details: Row | undefined) {
	return (
		!!details &&
		SCOUTING_ROLES.includes(String(profile.userType)) &&
		details.scoutVerification == null
	);
}
/** Searchable form of the club a profile shows; null while the owner hides it. */
export function publicClubFold(profile: Row, clubs: Map<string, Row>) {
	const name =
		typeof profile.clubName === "string"
			? profile.clubName
			: clubs.get(String(profile.clubId ?? ""))?.name;
	return typeof name === "string" && name ? foldPlain(name) : null;
}
function env(name: string) {
	const value = process.env[name];
	if (!value) throw new Error(`Missing ${name}`);
	return value;
}
function connect(keyName: string) {
	return {
		db: new TablesDB(
			new Client()
				.setEndpoint(env("START_APPWRITE_ENDPOINT"))
				.setProject(env("START_APPWRITE_PROJECT"))
				.setKey(env(keyName)),
		),
		databaseId: env("START_APPWRITE_DATABASE"),
	};
}
async function all(
	db: TablesDB,
	databaseId: string,
	tableId: string,
	queries: string[],
) {
	const rows: Row[] = [];
	let cursor: string | undefined;
	for (;;) {
		const page = await db.listRows({
			databaseId,
			tableId,
			queries: [
				...queries,
				Query.orderAsc("$id"),
				Query.limit(PAGE),
				...(cursor ? [Query.cursorAfter(cursor)] : []),
			],
			total: false,
		});
		rows.push(...(page.rows as unknown as Row[]));
		if (page.rows.length < PAGE) return rows;
		cursor = page.rows.at(-1)?.$id;
	}
}
async function provision() {
	const { db, databaseId } = connect("NFE_SCOUTING_SCHEMA_KEY");
	const directory = resolve(import.meta.dir, "../tools/appwrite-schema");
	await (await import(`${directory}/scouting-v1.mts`)).provisionScoutingV1(
		db,
		databaseId,
	);
	await (await import(`${directory}/scouting-v2.mts`)).provisionScoutingV2(
		db,
		databaseId,
	);
	await (await import(`${directory}/scouting-v3.mts`)).provisionScoutingV3(
		db,
		databaseId,
	);
	await (await import(`${directory}/scouting-v4.mts`)).provisionScoutingV4(
		db,
		databaseId,
	);
	process.stdout.write("scouting-v1 to scouting-v4 schemas ready.\n");
}
export async function copy(db: TablesDB, databaseId: string, apply: boolean) {
	const counts = {
		created: 0,
		updated: 0,
		unchanged: 0,
		removed: 0,
		pending: 0,
		clubs: 0,
		posts: 0,
	};
	const profiles = await all(db, databaseId, "profiles", []);
	const byId = new Map(profiles.map((p) => [p.$id, p]));
	const locations = new Map(
		(await all(db, databaseId, "profile_locations", [])).map((r) => [r.$id, r]),
	);
	const details = new Map(
		(
			await all(db, databaseId, "private_profiles", [
				Query.select(["$id", "scoutVerification"]),
			])
		).map((r) => [r.$id, r]),
	);
	for (const profile of profiles) {
		const clubFolded = publicClubFold(profile, byId);
		if ((profile.clubFolded ?? null) !== clubFolded) {
			counts.clubs++;
			if (apply)
				await db.updateRow({
					databaseId,
					tableId: "profiles",
					rowId: profile.$id,
					data: { clubFolded },
				});
		}
		const data = locationData(profile);
		const existing = locations.get(profile.$id);
		const ref = {
			databaseId,
			tableId: "profile_locations",
			rowId: profile.$id,
		};
		if (data && !existing) {
			counts.created++;
			if (apply)
				await db.createRow({
					...ref,
					data,
					permissions: locationPermissions(profile.$id),
				});
		} else if (data && existing && !sameLocation(existing, data)) {
			counts.updated++;
			if (apply) await db.updateRow({ ...ref, data });
		} else if (data) counts.unchanged++;
		// Players who opted in to physical filters keep a row without a city.
		else if (existing && !profile.cityId && existing.licensed == null) {
			counts.removed++;
			if (apply) await db.deleteRow(ref);
		}
		if (needsPending(profile, details.get(profile.$id))) {
			counts.pending++;
			if (apply)
				await db.updateRow({
					databaseId,
					tableId: "private_profiles",
					rowId: profile.$id,
					data: { scoutVerification: "PENDING" },
				});
		}
	}
	const posts = await all(db, databaseId, "posts", [
		Query.select(["$id", "userId", "authorType"]),
	]);
	for (const post of posts) {
		const authorType = byId.get(String(post.userId))?.userType ?? null;
		if ((post.authorType ?? null) === authorType) continue;
		counts.posts++;
		if (apply)
			await db.updateRow({
				databaseId,
				tableId: "posts",
				rowId: post.$id,
				data: { authorType },
			});
	}
	for (const id of locations.keys())
		if (!byId.has(id)) {
			counts.removed++;
			if (apply)
				await db.deleteRow({
					databaseId,
					tableId: "profile_locations",
					rowId: id,
				});
		}
	return counts;
}
async function run(phase: "copy" | "scrub", apply: boolean) {
	const { db, databaseId } = connect("NFE_SCOUTING_MIGRATION_KEY");
	const counts: Record<string, unknown> = {
		phase,
		apply,
		...(await copy(db, databaseId, apply)),
	};
	if (phase === "scrub") {
		const exposed = await all(db, databaseId, "profiles", [
			Query.isNotNull("cityLocation"),
			Query.select(["$id"]),
		]);
		counts.scrubbed = exposed.length;
		if (apply)
			for (const row of exposed)
				await db.updateRow({
					databaseId,
					tableId: "profiles",
					rowId: row.$id,
					data: { cityLocation: null },
				});
	}
	process.stdout.write(`${JSON.stringify(counts)}\n`);
}
if (import.meta.main) {
	const [action, flag] = process.argv.slice(2);
	if (action === "provision") await provision();
	else if (action === "copy" || action === "scrub")
		await run(action, flag === "--apply");
	else {
		process.stderr.write(
			"Usage: bun run scouting:migrate provision | copy [--apply] | scrub [--apply]\n",
		);
		process.exit(2);
	}
}
