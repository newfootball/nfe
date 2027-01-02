import { activeAccounts } from "./account-lifecycle-anchor.server";
import "@tanstack/react-start/server-only";
import {
	getCookie,
	setResponseHeader,
	setResponseStatus,
} from "@tanstack/react-start/server";
import { type Models, Query, TablesDB } from "node-appwrite";
import {
	AuthFailure,
	configuration,
	boundary as guard,
	identity,
	isAppwrite,
	privateResponse,
} from "./auth-context.server";
import { collectSuggestions } from "./explore-suggestions";
import {
	authorDTO,
	type ExploreResult,
	type ExploreUser,
	type FeedPage,
	type FeedResult,
	type PublicPost,
} from "./feed-contract";
import {
	assemble,
	authorFields,
	type Connection,
	connection,
	counts,
	fields,
	list,
	seek,
	trace,
	visiblePost,
} from "./feed-db.server";
import {
	decodeCursor,
	decodePeopleCursor,
	type ExploreRequest,
	encodeCursor,
	encodePeopleCursor,
	type FeedRequest,
	foldPlain,
} from "./feed-input";
import { excludeHidden, hiddenFromViewer } from "./listing-visibility.server";

const boundary = <T>(run: () => Promise<T>): Promise<FeedResult<T>> =>
	guard<T, "unavailable">(run, { module: "feed", mapError: () => undefined });
async function feed(c: Connection, input: FeedRequest): Promise<FeedPage> {
	if (input.authorId && (await hiddenFromViewer(input.authorId)))
		return { posts: [], nextCursor: null };
	const cursor = decodeCursor(input),
		field = input.q ? "publishedAt" : "createdAt";
	const queries = [
		Query.equal("status", "PUBLISHED"),
		Query.orderDesc(field),
		Query.orderDesc("$id"),
		Query.limit(input.limit + 1),
		Query.select(fields),
	];
	// An author's own page still lists their posts; every other listing hides them.
	if (input.authorId) queries.push(Query.equal("userId", input.authorId));
	else queries.push(...excludeHidden("userId"));
	if (input.authorType)
		queries.push(Query.equal("authorType", input.authorType));
	if (input.q)
		queries.push(
			Query.or([
				Query.contains("titleFolded", [input.q]),
				Query.contains("descriptionFolded", [input.q]),
			]),
		);
	if (cursor) queries.push(seek(field, cursor.time, cursor.id));
	const rows = await list(c, c.publicDB, "posts", queries),
		page = rows.slice(0, input.limit),
		last = page.at(-1);
	const posts = await assemble(c, page);
	return {
		posts,
		nextCursor:
			rows.length > input.limit && last
				? encodeCursor(
						input,
						last[field] === null
							? null
							: new Date(String(last[field])).toISOString(),
						last.$id,
					)
				: null,
	};
}
export function readFeed(input: FeedRequest): Promise<FeedResult<FeedPage>> {
	try {
		decodeCursor(input);
	} catch {
		privateResponse();
		return Promise.resolve({ ok: false, error: "invalid" });
	}
	return boundary(() => feed(connection(), input));
}
export function readPost(id: string): Promise<FeedResult<PublicPost | null>> {
	return boundary(async () => {
		const c = connection();
		let row: Models.DefaultRow;
		try {
			row = await visiblePost(c, id);
		} catch (e) {
			if (isAppwrite(e, 404) && e.type === "row_not_found") {
				setResponseStatus(404);
				return null;
			}
			throw e;
		}
		if (
			row.status !== "PUBLISHED" ||
			(await hiddenFromViewer(String(row.userId)))
		) {
			setResponseStatus(404);
			return null;
		}
		return (await assemble(c, [row]))[0] ?? null;
	});
}
async function optionalViewer() {
	// No cookie => no account RPC. Session is used only for personalized suggestions.
	if (!getCookie(configuration().cookie.name)) return null;
	try {
		const start = performance.now();
		const context = await identity();
		trace("account.get", [], start, 1, 0);
		trace("account.getSession", [], start, 1, 0);
		return context;
	} catch (e) {
		if (e instanceof AuthFailure && e.reason === "unauthorized") return null;
		throw e;
	}
}
async function users(
	c: Connection,
	input: ExploreRequest,
	paged: boolean,
): Promise<{ users: ExploreUser[]; nextCursor: string | null }> {
	const { q, city, type } = input;
	const start = paged ? decodePeopleCursor(input) : null;
	const viewer = q || city || type ? null : await optionalViewer();
	// Bounded candidate batches avoid downloading all follow edges. A capacity
	// failure is unavailable, not a false empty result. No browser join/filter.
	const results = await collectSuggestions<Models.DefaultRow>({
		batchSize: 20,
		want: 10,
		maxBatches: 8,
		fetchBatch: (pivot) => {
			const query = [
				Query.equal("isOnboarded", true),
				Query.orderDesc("createdAt"),
				Query.orderDesc("$id"),
				Query.limit(20),
				Query.select(authorFields),
			];
			if (q)
				query.push(
					Query.or([
						Query.contains("nameFolded", [q]),
						Query.contains("clubFolded", [foldPlain(q)]),
					]),
				);
			if (city) query.push(Query.equal("cityId", city));
			if (type) query.push(Query.equal("userType", type));
			const after = pivot
				? {
						time: new Date(String(pivot.createdAt)).toISOString(),
						id: pivot.$id,
					}
				: start;
			if (after) query.push(seek("createdAt", after.time, after.id));
			if (viewer) query.push(Query.notEqual("$id", viewer.viewer.id));
			query.push(...excludeHidden("$id"));
			return list(c, c.publicDB, "profiles", query);
		},
		keep: async (rows) => {
			const active = await activeAccounts(rows.map((r) => r.$id));
			const candidates = rows.filter((r) => active.has(r.$id));
			if (!viewer || !candidates.length) return candidates;
			const edges = await list(
				c,
				new TablesDB(viewer.sessionClient),
				"follows",
				[
					Query.equal("followerId", viewer.viewer.id),
					Query.equal(
						"followingId",
						candidates.map((r) => r.$id),
					),
					Query.limit(candidates.length),
					Query.select(["followingId"]),
				],
			);
			const followed = new Set(edges.map((r) => String(r.followingId)));
			return candidates.filter((r) => !followed.has(r.$id));
		},
	});
	if (!results.length) return { users: [], nextCursor: null };
	const last = results.at(-1)!;
	// A full page may have more behind it; the next request resumes after its last row.
	const nextCursor =
		paged && results.length === 10
			? encodePeopleCursor(
					input,
					new Date(String(last.createdAt)).toISOString(),
					last.$id,
				)
			: null;
	const ids = results.map((r) => r.$id);
	const [posts, followers] = await Promise.all([
		counts(c, c.publicDB, "posts", "userId", ids, [
			Query.equal("status", "PUBLISHED"),
		]),
		counts(c, c.publicDB, "follows", "followingId", ids),
	]);
	return {
		users: results.map((row) => ({
			...authorDTO(row),
			_count: {
				posts: posts.get(row.$id)!,
				followeds: followers.get(row.$id)!,
			},
		})),
		nextCursor,
	};
}
export function readExplore(
	input: ExploreRequest,
): Promise<FeedResult<ExploreResult>> {
	return boundary(async () => {
		const c = connection();
		setResponseHeader("Vary", "Cookie");
		// Only the single-kind tabs page; "top" mixes one page of each.
		const [people, posts] = await Promise.all([
			input.tab === "posts"
				? { users: [], nextCursor: null }
				: users(
						c,
						input.tab === "users"
							? input
							: { ...input, city: undefined, type: undefined },
						input.tab === "users",
					),
			input.tab === "users"
				? { posts: [], nextCursor: null }
				: feed(c, {
						q: input.q,
						authorType: input.tab === "posts" ? input.type : undefined,
						limit: input.q ? 10 : 20,
						cursor: input.tab === "posts" ? input.cursor : null,
					}),
		]);
		return {
			users: people.users,
			posts: posts.posts,
			nextCursor:
				input.tab === "users"
					? people.nextCursor
					: input.tab === "posts"
						? posts.nextCursor
						: null,
		};
	});
}

// Keyless connection shared with public SEO directories. Never carries a session.
export {
	authorFields,
	connection as publicReadConnection,
	counts as feedCounts,
	list as feedList,
};
// Server-only joins for the home page; parents are read keyless and re-verified by assemble.
export async function publishedByAuthors(
	authorIds: string[],
	since: string,
	limit: number,
) {
	if (!authorIds.length) return [];
	const c = connection();
	const rows = await list(c, c.publicDB, "posts", [
		Query.equal("status", "PUBLISHED"),
		Query.equal("userId", authorIds),
		...excludeHidden("userId"),
		Query.greaterThanEqual("createdAt", since),
		Query.orderDesc("createdAt"),
		Query.orderDesc("$id"),
		Query.limit(limit),
		Query.select(fields),
	]);
	return assemble(c, rows);
}
export async function publishedById(ids: string[]) {
	if (!ids.length) return [];
	const c = connection();
	const rows = await list(c, c.publicDB, "posts", [
		Query.equal("$id", ids),
		Query.equal("status", "PUBLISHED"),
		Query.limit(ids.length),
		Query.select(fields),
	]);
	const order = new Map(ids.map((id, i) => [id, i]));
	rows.sort((a, b) => (order.get(a.$id) ?? 0) - (order.get(b.$id) ?? 0));
	return assemble(c, rows);
}
export async function latestPublished(limit: number, excludeAuthor?: string) {
	const c = connection();
	const rows = await list(c, c.publicDB, "posts", [
		Query.equal("status", "PUBLISHED"),
		...(excludeAuthor ? [Query.notEqual("userId", excludeAuthor)] : []),
		...excludeHidden("userId"),
		Query.orderDesc("createdAt"),
		Query.orderDesc("$id"),
		Query.limit(limit),
		Query.select(fields),
	]);
	return assemble(c, rows);
}
