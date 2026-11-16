import { activeAccounts } from "./account-lifecycle-anchor.server";
import "@tanstack/react-start/server-only";
import { getRequest } from "@tanstack/react-start/server";
import { Client, type Models, Query, TablesDB } from "node-appwrite";
import { z } from "zod";
import { roleKey } from "./auth-context.server";
import { authorDTO, type PublicPost, postDTO } from "./feed-contract";
import { blockedAmong, optionalViewerId } from "./safety.server";

export function connection() {
	const endpoint = process.env.START_APPWRITE_ENDPOINT,
		project = process.env.START_APPWRITE_PROJECT,
		databaseId = process.env.START_APPWRITE_DATABASE;
	if (!endpoint || !project || !databaseId) throw new Error("Feed unavailable");
	const url = new URL(endpoint);
	if (
		url.protocol !== "https:" &&
		!(
			process.env.START_AUTH_ALLOW_HTTP_LOOPBACK === "true" &&
			url.protocol === "http:" &&
			["localhost", "127.0.0.1"].includes(url.hostname)
		)
	)
		throw new Error("Feed unavailable");
	const make = () => {
		const client = new Client().setEndpoint(endpoint).setProject(project);
		if (process.env.START_FEED_TRACE === "1")
			client.addHeader(
				"x-nfe-proof-trace",
				getRequest().headers.get("x-nfe-proof-trace") ?? "unlabelled",
			);
		return client;
	};
	const publicDB = new TablesDB(make());
	return {
		databaseId,
		publicDB,
		reader: () =>
			new TablesDB(
				make().setKey(
					roleKey("START_APPWRITE_FEED_READER_KEY", {
						distinctFrom: ["START_APPWRITE_PROFILE_WRITER_KEY"],
					}),
				),
			),
	};
}
export type Connection = ReturnType<typeof connection>;
// Opt-in synthetic telemetry. Values are projected sizes/counts, never row contents,
// credentials, SDK exceptions, or canonical private media identifiers.
export function trace(
	tableId: string,
	queries: string[],
	started: number,
	rows: number,
	bytes: number,
	failed = false,
) {
	if (process.env.START_FEED_TRACE !== "1") return;
	process.stdout.write(
		`${JSON.stringify({ trace: getRequest().headers.get("x-nfe-proof-trace"), feedCall: tableId, queries, rows, bytes, failed, ms: performance.now() - started })}\n`,
	);
}
export async function list(
	c: Connection,
	db: TablesDB,
	tableId: string,
	queries: string[],
) {
	const started = performance.now();
	try {
		const r = await db.listRows({
			databaseId: c.databaseId,
			tableId,
			queries,
			total: false,
		});
		trace(
			tableId,
			queries,
			started,
			r.rows.length,
			Buffer.byteLength(JSON.stringify(r)),
		);
		return r.rows;
	} catch (e) {
		trace(tableId, queries, started, 0, 0, true);
		throw e;
	}
}
export async function visiblePost(c: Connection, id: string) {
	const started = performance.now(),
		queries = [Query.select(fields)];
	try {
		const row = await c.publicDB.getRow({
			databaseId: c.databaseId,
			tableId: "posts",
			rowId: id,
			queries,
		});
		trace(
			"posts.getRow",
			[id, ...queries],
			started,
			1,
			Buffer.byteLength(JSON.stringify(row)),
		);
		return row;
	} catch (e) {
		trace("posts.getRow", [id, ...queries], started, 0, 0, true);
		throw e;
	}
}
export const fields = [
	"$id",
	"userId",
	"slug",
	"title",
	"description",
	"type",
	"status",
	"createdAt",
	"updatedAt",
	"publishedAt",
	"expiresAt",
	"matchOpponent",
	"matchScoreFor",
	"matchScoreAgainst",
	"matchMinute",
];
export const authorFields = [
	"$id",
	"name",
	"image",
	"localisation",
	"userType",
	"position",
	"isOnboarded",
	"createdAt",
	"jerseyNumber",
	"clubId",
	"clubName",
];
export function seek(field: string, time: string | null, id: string) {
	// Appwrite2.6.2/PostgreSQL DESC puts NULL first. Continue within that
	// partition, then non-null dates; no pivot lookup or cursorAfter dependency.
	if (time === null)
		return Query.or([
			Query.and([Query.isNull(field), Query.lessThan("$id", id)]),
			Query.isNotNull(field),
		]);
	return Query.and([
		Query.isNotNull(field),
		Query.or([
			Query.lessThan(field, time),
			Query.and([Query.equal(field, time), Query.lessThan("$id", id)]),
		]),
	]);
}
export const countRow = z.object({ count: z.number().int().nonnegative() });
export async function counts(
	c: Connection,
	db: TablesDB,
	table: string,
	field: string,
	ids: string[],
	extra: string[] = [],
) {
	if (!ids.length) return new Map<string, number>();
	const rows = await list(c, db, table, [
		Query.equal(field, ids),
		...extra,
		Query.groupBy([field]),
		Query.count("$id", "count"),
		Query.limit(ids.length),
	]);
	const map = new Map(ids.map((id) => [id, 0]));
	for (const row of rows) {
		const key = String(row[field]);
		if (!map.has(key)) throw new Error("Foreign aggregate");
		map.set(key, countRow.parse(row).count);
	}
	return map;
}
export async function assemble(
	c: Connection,
	rows: Models.DefaultRow[],
): Promise<PublicPost[]> {
	if (!rows.length) return [];
	const active = await activeAccounts(rows.map((row) => String(row.userId)));
	rows = rows.filter((row) => active.has(String(row.userId)));
	if (!rows.length) return [];
	// Posts of accounts in a block relationship with the viewer are hidden.
	const hidden = await blockedAmong(
		await optionalViewerId(),
		rows.map((row) => String(row.userId)),
	);
	rows = rows.filter((row) => !hidden.has(String(row.userId)));
	if (!rows.length) return [];
	if (rows.some((r) => r.status !== "PUBLISHED"))
		throw new Error("Hidden parent");
	const ids = rows.map((r) => r.$id),
		authors = [...new Set(rows.map((r) => String(r.userId)))];
	// The privileged client receives only IDs of keyless-visible PUBLISHED parents.
	const [profiles, likes, comments] = await Promise.all([
		list(c, c.publicDB, "profiles", [
			Query.equal("$id", authors),
			Query.equal("isOnboarded", true),
			Query.select(authorFields),
			Query.limit(authors.length),
		]),
		counts(c, c.reader(), "likes", "postId", ids),
		counts(c, c.reader(), "comments", "postId", ids),
	]);
	const byAuthor = new Map(profiles.map((r) => [r.$id, authorDTO(r)]));
	// A post whose author has no public onboarded profile is skipped, not fatal.
	rows = rows.filter((r) => byAuthor.has(String(r.userId)));
	if (!rows.length) return [];
	// Recheck visibility after child aggregation; revocation causes a failed read,
	// never a partial misleading page or counts from a hidden parent.
	const visible = await list(c, c.publicDB, "posts", [
		Query.equal("$id", ids),
		Query.equal("status", "PUBLISHED"),
		Query.select(["$id", "userId", "updatedAt"]),
		Query.limit(ids.length),
	]);
	const byId = new Map(visible.map((r) => [r.$id, r]));
	const stillActive = await activeAccounts(authors);
	if (rows.some((r) => !stillActive.has(String(r.userId))))
		throw new Error("Author withdrawn");
	return rows.map((r) => {
		const current = byId.get(r.$id),
			author = byAuthor.get(String(r.userId));
		if (
			!current ||
			!author ||
			current.userId !== r.userId ||
			current.updatedAt !== r.updatedAt
		)
			throw new Error("Parent changed");
		return postDTO(r, author, {
			likes: likes.get(r.$id),
			comments: comments.get(r.$id),
		});
	});
}
