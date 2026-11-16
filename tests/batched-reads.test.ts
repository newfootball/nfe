import { afterEach, expect, test } from "bun:test";
import type { Models, TablesDB } from "node-appwrite";
import { presentNotifications } from "../src/lib/notification.server";
import { requestMemo } from "../src/lib/request-memo";

const saved = { ...process.env };
afterEach(() => {
	process.env = { ...saved };
});

type Row = Record<string, unknown> & { $id: string };
function fakeDb(tables: Record<string, Row[]>) {
	const calls: { tableId: string; queries: string[] }[] = [];
	const db = {
		listRows: async ({
			tableId,
			queries,
		}: {
			tableId: string;
			queries: string[];
		}) => {
			calls.push({ tableId, queries });
			const filter = queries
				.map((q) => JSON.parse(q))
				.find((q) => q.method === "equal" && q.attribute === "$id");
			const wanted = new Set<string>(filter?.values ?? []);
			return {
				total: 0,
				rows: (tables[tableId] ?? []).filter((row) => wanted.has(row.$id)),
			};
		},
	};
	return { db: db as unknown as TablesDB, calls };
}
const notification = (row: Row) =>
	({
		recipientId: "viewer",
		occurredAt: "2026-11-01T00:00:00.000Z",
		readAt: null,
		source: "native",
		...row,
	}) as unknown as Models.DefaultRow;

test("notification presentation batches related rows instead of one read per row", async () => {
	process.env.START_APPWRITE_DATABASE = "batched-proof";
	const rows = Array.from({ length: 20 }, (_, i) => {
		const kind = ["FOLLOW", "LIKE", "COMMENT", "MESSAGE"][i % 4] as string;
		return notification({
			$id: `n${i}`,
			type: kind,
			actorId: `actor${i % 3}`,
			targetId:
				kind === "FOLLOW"
					? "viewer"
					: kind === "MESSAGE"
						? `actor${i % 3}`
						: `post${i % 2}`,
			entityId: kind === "MESSAGE" ? `message${i}` : `entity${i}`,
		});
	});
	const pub = fakeDb({
		profiles: [
			{ $id: "viewer", isOnboarded: true, name: "Viewer" },
			{ $id: "actor0", isOnboarded: true, name: "Ada" },
			{ $id: "actor1", isOnboarded: false, name: "Hidden" },
			{ $id: "actor2", isOnboarded: true, name: "Bo" },
			{ $id: "author", isOnboarded: true, name: "Author" },
		],
		posts: [
			{ $id: "post0", status: "PUBLISHED", userId: "author" },
			{ $id: "post1", status: "DRAFT", userId: "author" },
		],
	});
	const session = fakeDb({
		messages: [
			{ $id: "message3", toUserId: "viewer", fromUserId: "actor0" },
			{ $id: "message7", toUserId: "viewer", fromUserId: "actor1" },
			{ $id: "message11", toUserId: "other", fromUserId: "actor2" },
			{ $id: "message15", toUserId: "viewer", fromUserId: "actor0" },
		],
	});
	const result = await presentNotifications(rows, session.db, "viewer", pub.db);

	expect(pub.calls.length + session.calls.length).toBeLessThanOrEqual(4);
	expect(session.calls.map((c) => c.tableId)).toEqual(["messages"]);
	expect(result.map((n) => n.id)).toEqual(rows.map((r) => r.$id));
	const byId = new Map(result.map((n) => [n.id, n]));
	expect(byId.get("n0")?.actor).toEqual({
		id: "actor0",
		name: "Ada",
		image: null,
	});
	expect(byId.get("n1")?.actor).toEqual({ id: null, name: null, image: null });
	expect(byId.get("n0")?.target.available).toBe(true);
	expect(byId.get("n2")?.target.available).toBe(true);
	expect(byId.get("n1")?.target.available).toBe(false);
	expect(byId.get("n3")?.target.available).toBe(true);
	expect(byId.get("n7")?.target.available).toBe(false);
	expect(byId.get("n11")?.target.available).toBe(false);
	expect(byId.get("n15")?.target.available).toBe(true);
	expect(byId.get("n19")?.target.available).toBe(false);
});

test("rejected, restored and reviewed post notifications keep their availability rules", async () => {
	process.env.START_APPWRITE_DATABASE = "batched-proof";
	const pub = fakeDb({
		profiles: [{ $id: "author", isOnboarded: true, image: "a.png" }],
		posts: [{ $id: "live", status: "PUBLISHED", userId: "author" }],
	});
	const session = fakeDb({
		posts: [
			{ $id: "mine", status: "REJECTED", userId: "viewer" },
			{ $id: "theirs", status: "REJECTED", userId: "other" },
		],
	});
	const result = await presentNotifications(
		[
			notification({ $id: "r1", type: "POST_REJECTED", targetId: "mine" }),
			notification({ $id: "r2", type: "POST_REJECTED", targetId: "theirs" }),
			notification({ $id: "r3", type: "POST_RESTORED", targetId: "live" }),
			notification({ $id: "r4", type: "REPORT_REVIEWED", targetId: "gone" }),
			notification({
				$id: "r5",
				type: "LIKE",
				actorId: "author",
				targetId: "live",
			}),
		],
		session.db,
		"viewer",
		pub.db,
	);
	expect(result.map((n) => n.target.available)).toEqual([
		true,
		false,
		true,
		false,
		true,
	]);
	expect(result[4]?.actor).toEqual({
		id: "author",
		name: null,
		image: "a.png",
	});
	expect(pub.calls.length + session.calls.length).toBeLessThanOrEqual(5);
});

test("notification presentation reads nothing for an empty page", async () => {
	process.env.START_APPWRITE_DATABASE = "batched-proof";
	const pub = fakeDb({}),
		session = fakeDb({});
	expect(await presentNotifications([], session.db, "viewer", pub.db)).toEqual(
		[],
	);
	expect(pub.calls.length + session.calls.length).toBe(0);
});

test("request memo shares one load per request and key, never across requests", async () => {
	const memo = requestMemo<string>();
	let loads = 0;
	const load = async () => `value-${++loads}`;
	const first = {},
		second = {};
	const [a, b] = await Promise.all([
		memo(first, "secret", load),
		memo(first, "secret", load),
	]);
	expect(a).toBe("value-1");
	expect(b).toBe("value-1");
	expect(await memo(first, "other-secret", load)).toBe("value-2");
	expect(await memo(second, "secret", load)).toBe("value-3");
	expect(await memo(null, "secret", load)).toBe("value-4");
	expect(await memo(null, "secret", load)).toBe("value-5");
});
