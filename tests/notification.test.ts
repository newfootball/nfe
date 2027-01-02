import { afterEach, expect, spyOn, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { AppwriteException, type Models, TablesDB } from "node-appwrite";
import { clearIdentityCache } from "../src/lib/auth-cache";
import { messageDTO, messageEvent } from "../src/lib/messaging-contract";
import {
	isModerationType,
	legacyNotification,
	messageNotification,
	NOTIFICATION_TYPES,
} from "../src/lib/notification-contract";
import {
	validateNotificationDelete,
	validateNotificationMark,
	validateNotificationPage,
	validateNotificationPreferences,
} from "../src/lib/notification-input";
import {
	formatNotificationDate,
	notificationText,
} from "../src/lib/notification-messages";
import { deliverClaim } from "../src/lib/notification-outbox.server";
import {
	notificationId,
	stageLegacyNotification,
	stageModerationNotification,
	stageNotification,
} from "../src/lib/notification-staging.server";

const saved = { ...process.env };
afterEach(() => {
	process.env = { ...saved };
});
function environment() {
	Object.assign(process.env, {
		START_APP_ORIGIN: "http://127.0.0.1:3588",
		START_AUTH_ALLOW_HTTP_LOOPBACK: "true",
		START_APPWRITE_ENDPOINT: "http://127.0.0.1:18158/v1",
		START_APPWRITE_PROJECT: "synthetic-notifications",
		START_APPWRITE_SESSION_KEY: "synthetic-session-only",
		START_APPWRITE_DATABASE: "notification-proof",
		START_APPWRITE_NOTIFICATION_WRITER_KEY: "synthetic-writer-only",
		START_APPWRITE_ACCOUNT_LIFECYCLE_WRITER_KEY: "synthetic-account-only",
	});
}
function preferences(rows: Record<string, unknown> = {}, marker = false) {
	return spyOn(TablesDB.prototype, "getRow").mockImplementation(
		async (args) => {
			const ref = args as { tableId: string; rowId: string };
			if (ref.tableId === "schema_versions" && marker)
				return { $id: ref.rowId } as never;
			const row = rows[ref.rowId];
			if (ref.tableId === "notification_preferences_v1" && row)
				return row as never;
			throw new AppwriteException("missing", 404, "row_not_found");
		},
	);
}
test("strict recipient boundary rejects forged roles and actor metadata", () => {
	for (const extra of [
		{ recipientId: "b" },
		{ actorId: "b" },
		{ role: "admin" },
		{ readAt: null },
	]) {
		expect(validateNotificationPage({ viewerId: "a", ...extra }).valid).toBe(
			false,
		);
		expect(
			validateNotificationMark({ viewerId: "a", mode: "all", ...extra }).valid,
		).toBe(false);
	}
	expect(
		validateNotificationMark({ viewerId: "a", mode: "one", id: "notif" }).valid,
	).toBe(true);
	expect(
		validateNotificationMark({ viewerId: "a", mode: "all", id: "notif" }).valid,
	).toBe(false);
});
test("reader locale and enum drive display, arbitrary actor names are never parsed", () => {
	for (const type of NOTIFICATION_TYPES) {
		const item = {
			type,
			actor: { id: "a", name: "a aimé te t’a <script>", image: null },
		};
		const mentions = !isModerationType(type);
		expect(notificationText("fr", item).includes(item.actor.name)).toBe(
			mentions,
		);
		expect(notificationText("en", item).includes(item.actor.name)).toBe(
			mentions,
		);
		expect(notificationText("fr", item)).not.toBe(notificationText("en", item));
	}
	expect(
		notificationText("fr", {
			type: "LIKE",
			actor: { id: null, name: null, image: null },
		}),
	).toBe("Quelqu’un a aimé ta publication");
	expect(
		notificationText("en", {
			type: "MESSAGE",
			actor: { id: null, name: null, image: null },
		}),
	).toBe("Someone sent you a message");
	const migrated = legacyNotification({
		id: "legacy",
		userId: "b",
		type: "FOLLOW",
		createdAt: "2026-10-30T00:00:00.000Z",
	});
	expect(migrated.actorId).toBeNull();
	expect(migrated.targetId).toBeNull();
	expect(migrated.type).toBe("FOLLOW");
});
test("stage uses the business transaction, stable event ID and no client ACL", async () => {
	environment();
	const writes: unknown[] = [];
	const create = spyOn(TablesDB.prototype, "createRow").mockImplementation(
		async (args) => {
			writes.push(args);
			return {} as never;
		},
	);
	const get = preferences();
	try {
		const event = {
			version: 1 as const,
			eventId: "follow:arbitrary-imported-edge",
			type: "FOLLOW" as const,
			actorId: "a",
			recipientId: "b",
			targetId: "a",
			entityId: "arbitrary-imported-edge",
			occurredAt: "2026-10-30T00:00:00.000Z",
		};
		await stageNotification("business-tx", event);
		expect(writes).toHaveLength(1);
		expect(writes[0]).toMatchObject({
			transactionId: "business-tx",
			rowId: notificationId(event.eventId),
			permissions: [],
			data: { status: "PENDING", recipientId: "b", type: "FOLLOW" },
		});
		expect(notificationId(event.eventId)).not.toBe(
			notificationId("follow:other"),
		);
		await stageNotification("business-tx", { ...event, recipientId: "a" });
		expect(writes).toHaveLength(1);
		await stageLegacyNotification(
			"business-tx",
			legacyNotification({
				id: "old-follow",
				userId: "b",
				type: "FOLLOW",
				createdAt: event.occurredAt,
			}),
		);
		expect(writes[1]).toMatchObject({
			data: {
				actorId: null,
				targetId: null,
				source: "legacy",
				recipientId: "b",
			},
		});
		await expect(
			stageNotification("business-tx", { ...event, targetId: null }),
		).rejects.toThrow("Business actor and target required");
	} finally {
		create.mockRestore();
		get.mockRestore();
	}
});
test("MESSAGE event maps accepted business identity without text and stages in the caller transaction", async () => {
	environment();
	const message = messageDTO(
		{
			$id: "imported.message-7",
			fromUserId: "sender",
			toUserId: "recipient",
			content: "PRIVATE message text must never enter an event",
			createdAt: "2026-10-30T00:00:00.000Z",
			updatedAt: "2026-10-30T00:00:00.000Z",
			readAt: null,
		},
		"sender",
	);
	const event = messageNotification(messageEvent(message));
	expect(event).toEqual({
		version: 1,
		type: "MESSAGE",
		eventId: "message:imported.message-7",
		actorId: "sender",
		recipientId: "recipient",
		targetId: "sender",
		entityId: "imported.message-7",
		occurredAt: "2026-10-30T00:00:00.000Z",
	});
	const create = spyOn(TablesDB.prototype, "createRow").mockResolvedValue(
		{} as never,
	);
	const get = preferences();
	try {
		await stageNotification("message-business-tx", event);
		expect(create).toHaveBeenCalledWith(
			expect.objectContaining({
				transactionId: "message-business-tx",
				rowId: notificationId("message:imported.message-7"),
				data: expect.objectContaining({
					recipientId: "recipient",
					entityId: "imported.message-7",
					type: "MESSAGE",
				}),
			}),
		);
		expect(JSON.stringify(create.mock.calls)).not.toContain(message.content);
	} finally {
		create.mockRestore();
		get.mockRestore();
	}
});
test("delivery replay preserves already-read notification and atomically acknowledges outbox", async () => {
	environment();
	const now = new Date().toISOString(),
		row = {
			$id: "notification-id",
			$updatedAt: now,
			eventId: "follow:edge",
			claim: "claim-1",
			leaseUntil: new Date(Date.now() + 60000).toISOString(),
			status: "PENDING",
			recipientId: "b",
		} as unknown as Models.DefaultRow;
	const writes: unknown[] = [];
	const get = spyOn(TablesDB.prototype, "getRow").mockImplementation(
		async (args) =>
			(typeof args !== "string" && args.tableId === "notification_outbox_v1"
				? row
				: typeof args !== "string" &&
						args.tableId === "account_lifecycle_anchors"
					? { $updatedAt: now, state: "ACTIVE" }
					: { ...row, readAt: "2026-10-29T00:00:00.000Z" }) as never,
	);
	const create = spyOn(TablesDB.prototype, "createRow").mockImplementation(
		async () => {
			throw new Error("Replay must not create/reset notification");
		},
	);
	const begin = spyOn(
		TablesDB.prototype,
		"createTransaction",
	).mockResolvedValue({ $id: "delivery-tx" } as never);
	const end = spyOn(TablesDB.prototype, "updateTransaction").mockResolvedValue(
		{} as never,
	);
	const update = spyOn(TablesDB.prototype, "updateRow").mockImplementation(
		async (args) => {
			writes.push(args);
			return row as never;
		},
	);
	try {
		await deliverClaim(row);
		expect(writes).toHaveLength(3);
		expect(writes[2]).toMatchObject({
			tableId: "notification_outbox_v1",
			transactionId: "delivery-tx",
			data: { status: "DELIVERED" },
		});
		expect(end).toHaveBeenCalledWith({
			transactionId: "delivery-tx",
			commit: true,
		});
	} finally {
		for (const s of [get, create, begin, end, update]) s.mockRestore();
	}
});
test("stale outbox claim cannot acknowledge or deliver", async () => {
	environment();
	const row = {
		$id: "n",
		$updatedAt: "old",
		claim: "old",
		leaseUntil: new Date(Date.now() + 60000).toISOString(),
		status: "PENDING",
	} as unknown as Models.DefaultRow;
	const get = spyOn(TablesDB.prototype, "getRow").mockResolvedValue({
		...row,
		claim: "new",
	} as never);
	const begin = spyOn(
		TablesDB.prototype,
		"createTransaction",
	).mockResolvedValue({ $id: "tx" } as never);
	const end = spyOn(TablesDB.prototype, "updateTransaction").mockResolvedValue(
		{} as never,
	);
	const update = spyOn(TablesDB.prototype, "updateRow").mockResolvedValue(
		row as never,
	);
	try {
		await expect(deliverClaim(row)).rejects.toMatchObject({ code: 409 });
		expect(end).toHaveBeenCalledWith({ transactionId: "tx", rollback: true });
	} finally {
		for (const s of [get, begin, end, update]) s.mockRestore();
	}
});
test("A→B→A cache switch cancels late A data and replaces mutation ownership", async () => {
	const client = new QueryClient({
			defaultOptions: { queries: { retry: false } },
		}),
		key = ["notifications", "a"];
	client.setQueryData(key, "old-a");
	const owner = client.getQueryCache().find({ queryKey: key });
	let resolve!: (x: string) => void;
	const pending = client
		.fetchQuery({
			queryKey: key,
			queryFn: () =>
				new Promise<string>((done) => {
					resolve = done;
				}),
		})
		.catch(() => null);
	await clearIdentityCache(client);
	client.setQueryData(["notifications", "b"], "b");
	resolve("late-a");
	await pending;
	expect(client.getQueryData(key)).toBeUndefined();
	await clearIdentityCache(client);
	client.setQueryData(key, "new-a");
	expect(client.getQueryCache().find({ queryKey: key })).not.toBe(owner);
});

test("notification dates: stable first render, then the viewer's local time", () => {
	const module = JSON.stringify(
		new URL("../src/lib/notification-messages.ts", import.meta.url).href,
	);
	const winter = "2026-12-12T23:25:00.000Z",
		summer = "2026-07-10T10:00:00.000Z";
	const script = `import {formatNotificationDate as f} from ${module}; process.stdout.write(JSON.stringify([f("fr","${winter}",false),f("en","${winter}",false),f("fr","${winter}",true),f("en","${winter}",true),f("fr","${summer}",true)]));`;
	for (const runtime of ["bun", "node"])
		for (const [TZ, ...local] of [
			["UTC", "12/12/2026 23:25", "2026-12-12 23:25", "10/07/2026 10:00"],
			[
				"Europe/Paris",
				"13/12/2026 00:25",
				"2026-12-13 00:25",
				"10/07/2026 12:00",
			],
			[
				"America/New_York",
				"12/12/2026 18:25",
				"2026-12-12 18:25",
				"10/07/2026 06:00",
			],
		]) {
			const result = Bun.spawnSync(
				[runtime, "--input-type=module", "-e", script],
				{ env: { ...process.env, TZ } },
			);
			expect(result.exitCode).toBe(0);
			expect(JSON.parse(result.stdout.toString())).toEqual([
				"12/12/2026",
				"2026-12-12",
				...local,
			]);
		}
	for (const local of [true, false])
		expect(() => formatNotificationDate("fr", "invalid", local)).toThrow(
			RangeError,
		);
});

test("delivery cannot recreate a notification for a deleting participant", async () => {
	environment();
	const row = {
		$id: "notification-id",
		$updatedAt: "1",
		eventId: "message:m",
		claim: "claim",
		leaseUntil: new Date(Date.now() + 60000).toISOString(),
		status: "PENDING",
		actorId: "alice",
		recipientId: "bob",
	} as unknown as Models.DefaultRow;
	const get = spyOn(TablesDB.prototype, "getRow").mockImplementation(
		async (args) => {
			if (
				typeof args !== "string" &&
				args.tableId === "account_lifecycle_anchors"
			)
				return {
					state: args.rowId === "bob" ? "PREPARING" : "ACTIVE",
					$updatedAt: "1",
				} as never;
			return row as never;
		},
	);
	const create = spyOn(TablesDB.prototype, "createRow").mockResolvedValue(
		{} as never,
	);
	const update = spyOn(TablesDB.prototype, "updateRow").mockResolvedValue(
		row as never,
	);
	const begin = spyOn(
		TablesDB.prototype,
		"createTransaction",
	).mockResolvedValue({ $id: "tx" } as never);
	const end = spyOn(TablesDB.prototype, "updateTransaction").mockResolvedValue(
		{} as never,
	);
	try {
		await expect(deliverClaim(row)).rejects.toThrow();
		expect(create).not.toHaveBeenCalled();
		expect(end).toHaveBeenCalledWith({ transactionId: "tx", rollback: true });
	} finally {
		for (const s of [get, create, update, begin, end]) s.mockRestore();
	}
});

test("transient account contention retries the whole notification transaction", async () => {
	const { notificationTransaction } = await import(
		"../src/lib/notification-staging.server"
	);
	let attempts = 0;
	const db = {
		createTransaction: async () => ({ $id: `tx${++attempts}` }),
		updateTransaction: async () => ({}),
	} as unknown as TablesDB;
	const result = await notificationTransaction(db, async (tx) => {
		if (tx === "tx1")
			throw new AppwriteException("contention", 409, "account_anchor_conflict");
		return tx;
	});
	expect(result).toBe("tx2");
	expect(attempts).toBe(2);
});

test("contention release preserves attempts, while failed release and worker crashes are bounded", async () => {
	environment();
	const { consumeNotifications, OUTBOX_ATTEMPTS } = await import(
		"../src/lib/notification-outbox.server"
	);
	let outbox: Record<string, unknown> = {
		$id: "n",
		$updatedAt: "1",
		eventId: "message:m",
		type: "MESSAGE",
		actorId: "a",
		recipientId: "b",
		targetId: "a",
		entityId: "m",
		source: "business",
		occurredAt: new Date().toISOString(),
		status: "PENDING",
		attempts: 0,
		nextAttemptAt: new Date(0).toISOString(),
		claim: null,
		leaseUntil: null,
	};
	let notification: Record<string, unknown> | null = null;
	let seq = 0,
		failRelease = true,
		collisions = 0;
	const staged = new Map<
		string,
		Array<{ table: string; data: Record<string, unknown> }>
	>();
	const list = spyOn(TablesDB.prototype, "listRows").mockImplementation(
		async () => ({ rows: [outbox], total: 1 }) as never,
	);
	const get = spyOn(TablesDB.prototype, "getRow").mockImplementation(
		async (args) => {
			if (typeof args === "string") throw new Error("unexpected");
			if (args.tableId === "account_lifecycle_anchors")
				return { state: "ACTIVE", $updatedAt: "1" } as never;
			if (args.tableId === "notification_outbox_v1")
				return { ...outbox } as never;
			if (notification) return notification as never;
			throw new AppwriteException("missing", 404, "row_not_found");
		},
	);
	const begin = spyOn(
		TablesDB.prototype,
		"createTransaction",
	).mockImplementation(async () => {
		const id = `t${++seq}`;
		staged.set(id, []);
		return { $id: id } as never;
	});
	const update = spyOn(TablesDB.prototype, "updateRow").mockImplementation(
		async (args) => {
			if (typeof args === "string") throw new Error("unexpected");
			staged.get(String(args.transactionId))?.push({
				table: args.tableId,
				data: args.data as Record<string, unknown>,
			});
			return {} as never;
		},
	);
	const create = spyOn(TablesDB.prototype, "createRow").mockImplementation(
		async (args) => {
			if (typeof args === "string") throw new Error("unexpected");
			staged.get(String(args.transactionId))?.push({
				table: args.tableId,
				data: args.data as Record<string, unknown>,
			});
			return {} as never;
		},
	);
	const end = spyOn(TablesDB.prototype, "updateTransaction").mockImplementation(
		async (args) => {
			if (typeof args === "string") throw new Error("unexpected");
			const writes = staged.get(args.transactionId) ?? [];
			if (
				args.commit &&
				failRelease &&
				writes.some(
					(w) =>
						w.table === "notification_outbox_v1" &&
						w.data.claim === null &&
						w.data.status !== "FAILED",
				)
			)
				throw new AppwriteException("release collision", 409, "conflict");
			if (args.commit)
				for (const w of writes) {
					if (w.table === "notification_outbox_v1")
						outbox = { ...outbox, ...w.data, $updatedAt: String(++seq) };
					if (w.table === "notifications_v1") notification = w.data;
				}
			staged.delete(args.transactionId);
			return {} as never;
		},
	);
	try {
		for (let round = 0; round < 7; round++) {
			collisions = 0;
			await consumeNotifications(1, {
				afterFence: async () => {
					collisions++;
					throw new AppwriteException(
						"contention",
						409,
						"account_anchor_conflict",
					);
				},
			});
			expect(collisions).toBe(4);
			expect(outbox).toMatchObject({
				status: "PENDING",
				attempts: round === 0 ? 0 : 1,
			});
			// First release collides; simulate expiry before another worker takes over.
			outbox.leaseUntil = new Date(0).toISOString();
			failRelease = false;
		}
		await consumeNotifications(1);
		expect(outbox).toMatchObject({ status: "DELIVERED", attempts: 1 });
		expect(notification).toMatchObject({
			eventId: "message:m",
			recipientId: "b",
		});
		outbox = {
			...outbox,
			status: "PENDING",
			attempts: 0,
			claim: null,
			leaseUntil: null,
			nextAttemptAt: new Date(0).toISOString(),
		};
		failRelease = true;
		for (let round = 0; round <= OUTBOX_ATTEMPTS; round++) {
			await consumeNotifications(1, {
				afterClaim: async () => {
					throw new Error("worker interruption");
				},
			});
			outbox.leaseUntil = new Date(0).toISOString();
		}
		expect(outbox).toMatchObject({
			status: "FAILED",
			attempts: OUTBOX_ATTEMPTS,
		});
	} finally {
		for (const spy of [list, get, begin, update, create, end])
			spy.mockRestore();
	}
});

test("permanent 409 is not classified as transient anchor contention", async () => {
	const { notificationTransaction } = await import(
		"../src/lib/notification-staging.server"
	);
	let calls = 0;
	const db = {
		createTransaction: async () => ({ $id: "tx" }),
		updateTransaction: async () => ({}),
	} as unknown as TablesDB;
	const error = new AppwriteException(
		"unique conflict",
		409,
		"row_already_exists",
	);
	await expect(
		notificationTransaction(db, async () => {
			calls++;
			throw error;
		}),
	).rejects.toBe(error);
	expect(calls).toBe(1);
});

test("recovery cannot recreate a journal row for a withdrawing recipient", async () => {
	environment();
	const { recoverNotification } = await import(
		"../src/lib/notification-outbox.server"
	);
	const row = {
		$id: "n",
		$updatedAt: "1",
		status: "FAILED",
		claim: null,
		actorId: null,
		recipientId: "bob",
		attempts: 5,
	};
	const get = spyOn(TablesDB.prototype, "getRow").mockImplementation(
		async (args) => {
			if (
				typeof args !== "string" &&
				args.tableId === "account_lifecycle_anchors"
			)
				return { state: "PREPARING", $updatedAt: "1" } as never;
			return row as never;
		},
	);
	const begin = spyOn(
		TablesDB.prototype,
		"createTransaction",
	).mockResolvedValue({ $id: "tx" } as never);
	const update = spyOn(TablesDB.prototype, "updateRow").mockResolvedValue(
		row as never,
	);
	const end = spyOn(TablesDB.prototype, "updateTransaction").mockResolvedValue(
		{} as never,
	);
	const create = spyOn(TablesDB.prototype, "createRow").mockResolvedValue(
		{} as never,
	);
	try {
		await expect(recoverNotification("n", "retry")).rejects.toThrow();
		expect(create).not.toHaveBeenCalled();
		expect(end).toHaveBeenCalledWith({ transactionId: "tx", rollback: true });
	} finally {
		for (const spy of [get, begin, update, end, create]) spy.mockRestore();
	}
});
test("delete and preference inputs stay owner-scoped and enum-bound", () => {
	expect(
		validateNotificationDelete({ viewerId: "a", mode: "one", id: "n" }).valid,
	).toBe(true);
	expect(
		validateNotificationDelete({ viewerId: "a", mode: "read" }).valid,
	).toBe(true);
	for (const bad of [
		{ viewerId: "a", mode: "read", id: "n" },
		{ viewerId: "a", mode: "all" },
		{ viewerId: "a", mode: "one" },
		{ viewerId: "a", mode: "read", recipientId: "b" },
	])
		expect(validateNotificationDelete(bad).valid).toBe(false);
	expect(
		validateNotificationPreferences({
			viewerId: "a",
			muted: ["LIKE", "FOLLOW"],
		}).valid,
	).toBe(true);
	for (const muted of [
		["POST_REJECTED"],
		["LIKE", "LIKE"],
		["UNKNOWN"],
		"LIKE",
	])
		expect(
			validateNotificationPreferences({ viewerId: "a", muted }).valid,
		).toBe(false);
});
test("muted business types are never staged", async () => {
	environment();
	const create = spyOn(TablesDB.prototype, "createRow").mockResolvedValue(
		{} as never,
	);
	const get = preferences({
		b: { $id: "b", userId: "b", muted: ["LIKE", "POST_REJECTED"] },
	});
	const event = {
		version: 1 as const,
		eventId: "like:edge",
		type: "LIKE" as const,
		actorId: "a",
		recipientId: "b",
		targetId: "post",
		entityId: "edge",
		occurredAt: "2026-10-30T00:00:00.000Z",
	};
	try {
		await stageNotification("tx", event);
		expect(create).not.toHaveBeenCalled();
		await stageNotification("tx", {
			...event,
			eventId: "comment:edge",
			type: "COMMENT",
		});
		expect(create).toHaveBeenCalledTimes(1);
		await expect(
			stageNotification("tx", { ...event, type: "POST_REJECTED" }),
		).rejects.toThrow("stageModerationNotification");
	} finally {
		create.mockRestore();
		get.mockRestore();
	}
});
test("moderation outcomes hide the moderator and wait for notification-v2", async () => {
	environment();
	const create = spyOn(TablesDB.prototype, "createRow").mockResolvedValue(
		{} as never,
	);
	const event = {
		version: 1 as const,
		eventId: "POST_REJECTED:post:v1",
		type: "POST_REJECTED" as const,
		recipientId: "author",
		targetId: "post",
		entityId: "post",
		occurredAt: "2026-10-30T00:00:00.000Z",
	};
	let get = preferences();
	try {
		await stageModerationNotification("tx", "admin", event);
		expect(create).not.toHaveBeenCalled();
		get.mockRestore();
		get = preferences({}, true);
		await stageModerationNotification("tx", "author", event);
		expect(create).not.toHaveBeenCalled();
		await stageModerationNotification("tx", "admin", event);
		expect(create).toHaveBeenCalledWith(
			expect.objectContaining({
				transactionId: "tx",
				permissions: [],
				data: expect.objectContaining({
					type: "POST_REJECTED",
					actorId: null,
					recipientId: "author",
				}),
			}),
		);
		await expect(
			stageModerationNotification("tx", "admin", {
				...event,
				type: "LIKE" as never,
			}),
		).rejects.toThrow("Moderation type");
	} finally {
		create.mockRestore();
		get.mockRestore();
	}
});

test("outbox retries back off exponentially with jitter, capped, over at least 15 minutes", async () => {
	const { OUTBOX_ATTEMPTS, OUTBOX_MAX_DELAY_MS, outboxRetryDelayMs } =
		await import("../src/lib/notification-outbox.server");
	const span = (random: () => number) => {
		let total = 0;
		for (let attempts = 1; attempts < OUTBOX_ATTEMPTS; attempts++)
			total += outboxRetryDelayMs(attempts, random);
		return total;
	};
	expect(span(() => 0)).toBeGreaterThanOrEqual(15 * 60_000);
	expect(span(() => 1)).toBeLessThanOrEqual(40 * 60_000);
	expect(outboxRetryDelayMs(1, () => 0.5)).toBe(2_000);
	expect(outboxRetryDelayMs(2, () => 0.5)).toBe(4_000);
	expect(outboxRetryDelayMs(30, () => 0.5)).toBe(OUTBOX_MAX_DELAY_MS);
	expect(outboxRetryDelayMs(30, () => 1)).toBe(OUTBOX_MAX_DELAY_MS * 1.2);
	expect(outboxRetryDelayMs(30, () => 0)).toBe(OUTBOX_MAX_DELAY_MS * 0.8);
	expect(outboxRetryDelayMs(3, () => 0)).not.toBe(
		outboxRetryDelayMs(3, () => 1),
	);
});

test("outbox gauges count pending and failed rows without reading their content", async () => {
	environment();
	const { notificationOutboxCounts } = await import(
		"../src/lib/notification-outbox.server"
	);
	const seen: unknown[][] = [];
	const list = spyOn(TablesDB.prototype, "listRows").mockImplementation(
		async (args) => {
			if (typeof args === "string") throw new Error("unexpected");
			seen.push(args.queries ?? []);
			const pending = JSON.stringify(args.queries).includes("PENDING");
			return { rows: [], total: pending ? 7 : 2 } as never;
		},
	);
	try {
		expect(await notificationOutboxCounts()).toEqual({ pending: 7, failed: 2 });
		expect(seen).toHaveLength(2);
		for (const queries of seen)
			expect(JSON.stringify(queries)).toContain("$id");
	} finally {
		list.mockRestore();
	}
});
