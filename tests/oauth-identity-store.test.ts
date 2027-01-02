import { afterEach, expect, spyOn, test } from "bun:test";
import { AppwriteException, TablesDB } from "node-appwrite";
import { resumeAccountDeletionOperation } from "../src/lib/account-deletion.server";
import {
	attachIdentity,
	detachIdentity,
	subjectDigest,
} from "../src/lib/oauth-identity.server";

type Call = Record<string, unknown>;
/** Records every TablesDB call; `fail` names the call that throws. */
function fakeDb(fail: (name: string, args: Call) => unknown = () => null) {
	const calls: [string, Call][] = [];
	const call =
		(name: string, result: unknown = {}) =>
		async (args: Call) => {
			calls.push([name, args]);
			const error = fail(name, args);
			if (error) throw error;
			return result;
		};
	const db = {
		createTransaction: call("createTransaction", { $id: "tx-1" }),
		createRow: call("createRow"),
		deleteRow: call("deleteRow"),
		updateTransaction: call("updateTransaction"),
	} as unknown as TablesDB;
	const names = () =>
		calls.map(([name, args]) =>
			name === "updateTransaction"
				? args.commit
					? "commit"
					: "rollback"
				: name === "createTransaction"
					? "begin"
					: `${name}:${args.tableId}`,
		);
	return { db, calls, names };
}
const link = {
	userId: "user-a",
	subject: "sub-a",
	event: "link",
	actor: "user-a",
} as const;

test("an identity and its audit event are written in one transaction", async () => {
	const { db, calls, names } = fakeDb();
	const fenced: string[] = [];
	await attachIdentity(db, "db", link, async (transactionId) => {
		fenced.push(`${transactionId}:${calls.length}`);
	});
	expect(names()).toEqual([
		"begin",
		"createRow:oauth_identities",
		"createRow:oauth_identity_events",
		"commit",
	]);
	// The deletion fence joins the transaction before the first write.
	expect(fenced).toEqual(["tx-1:1"]);
	expect(calls[0]?.[1]).toEqual({ ttl: 60 });
	expect(calls[1]?.[1]).toMatchObject({
		databaseId: "db",
		rowId: "user-a",
		transactionId: "tx-1",
		permissions: [],
		data: { provider: "google", subject: "sub-a", userId: "user-a" },
	});
	const event = calls[2]?.[1];
	expect(event).toMatchObject({
		transactionId: "tx-1",
		permissions: [],
		data: {
			event: "link",
			actor: "user-a",
			userId: "user-a",
			subjectDigest: subjectDigest("sub-a"),
		},
	});
	// The audit trail never holds the raw subject.
	expect(JSON.stringify(event)).not.toContain('"sub-a"');
	expect(calls[3]?.[1]).toEqual({ transactionId: "tx-1", commit: true });
});

test("any failed step rolls the transaction back and reports the first error", async () => {
	const conflict = new AppwriteException(
		"conflict",
		409,
		"transaction_conflict",
	);
	for (const [failing, written] of [
		[
			(name: string, args: Call) =>
				name === "createRow" && args.tableId === "oauth_identities",
			["begin", "createRow:oauth_identities", "rollback"],
		],
		[
			(name: string, args: Call) =>
				name === "createRow" && args.tableId === "oauth_identity_events",
			[
				"begin",
				"createRow:oauth_identities",
				"createRow:oauth_identity_events",
				"rollback",
			],
		],
		[
			(name: string, args: Call) =>
				name === "updateTransaction" && args.commit === true,
			[
				"begin",
				"createRow:oauth_identities",
				"createRow:oauth_identity_events",
				"commit",
				"rollback",
			],
		],
	] as [(name: string, args: Call) => boolean, string[]][]) {
		const { db, names } = fakeDb((name, args) =>
			failing(name, args) ? conflict : null,
		);
		await expect(attachIdentity(db, "db", link)).rejects.toBe(conflict);
		expect(names()).toEqual(written);
	}
	// A rollback that fails too never hides the original error.
	const both = fakeDb((name) =>
		name === "updateTransaction" ? new Error("unreachable") : null,
	);
	await expect(attachIdentity(both.db, "db", link)).rejects.toThrow(
		"unreachable",
	);
	expect(both.names()).toEqual([
		"begin",
		"createRow:oauth_identities",
		"createRow:oauth_identity_events",
		"commit",
		"rollback",
	]);
	const fence = new Error("account in deletion");
	const fenced = fakeDb();
	await expect(
		attachIdentity(fenced.db, "db", link, async () => {
			throw fence;
		}),
	).rejects.toBe(fence);
	expect(fenced.names()).toEqual(["begin", "rollback"]);
	// Without a transaction nothing is written and nothing is rolled back.
	const closed = fakeDb((name) =>
		name === "createTransaction" ? new Error("down") : null,
	);
	await expect(attachIdentity(closed.db, "db", link)).rejects.toThrow("down");
	expect(closed.names()).toEqual(["begin"]);
});

test("unlink removes the identity and records it in the same transaction", async () => {
	const done = fakeDb();
	await detachIdentity(done.db, "db", { ...link, actor: "user-a" });
	expect(done.names()).toEqual([
		"begin",
		"deleteRow:oauth_identities",
		"createRow:oauth_identity_events",
		"commit",
	]);
	expect(done.calls[1]?.[1]).toEqual({
		databaseId: "db",
		tableId: "oauth_identities",
		rowId: "user-a",
		transactionId: "tx-1",
	});
	expect(done.calls[2]?.[1]).toMatchObject({ data: { event: "unlink" } });
	const failed = fakeDb((name) =>
		name === "deleteRow" ? new Error("delete failed") : null,
	);
	await expect(
		detachIdentity(failed.db, "db", { ...link, actor: "user-a" }),
	).rejects.toThrow("delete failed");
	expect(failed.names()).toEqual([
		"begin",
		"deleteRow:oauth_identities",
		"rollback",
	]);
});

const saved = { ...process.env };
afterEach(() => {
	process.env = { ...saved };
});
const operationId = "f8a22f7d-564e-4be3-bf77-6354c8579fb4";
/** Drives one deletion step against an in-memory operation row. */
async function eraseStep(
	step: number,
	list: (tableId: string) => Promise<{ $id: string }[]>,
) {
	Object.assign(process.env, {
		START_APP_ORIGIN: "http://127.0.0.1:3588",
		START_AUTH_ALLOW_HTTP_LOOPBACK: "true",
		START_APPWRITE_ENDPOINT: "http://127.0.0.1:18158/v1",
		START_APPWRITE_PROJECT: "synthetic",
		START_APPWRITE_SESSION_KEY: "session",
		START_APPWRITE_DATABASE: "db",
		START_APPWRITE_ACCOUNT_LIFECYCLE_WRITER_KEY: "account-key",
	});
	let op: Record<string, unknown> = {
		$id: operationId,
		ownerId: "alice",
		phase: "DELETING",
		step,
		token: null,
		leaseUntil: null,
	};
	let seq = 0;
	const pending = new Map<string, Record<string, unknown>>();
	const deleted: string[] = [];
	const staged = new Map<string, string[]>();
	const spies = [
		spyOn(TablesDB.prototype, "createTransaction").mockImplementation(
			async () => {
				const tx = `tx${++seq}`;
				pending.set(tx, {});
				staged.set(tx, []);
				return { $id: tx } as never;
			},
		),
		spyOn(TablesDB.prototype, "getRow").mockImplementation(
			async () => ({ ...op }) as never,
		),
		spyOn(TablesDB.prototype, "updateRow").mockImplementation(async (args) => {
			if (typeof args === "string") throw new Error("unexpected");
			const data = args.data as Record<string, unknown>;
			Object.assign(pending.get(String(args.transactionId)) ?? {}, data);
			return { ...op, ...data } as never;
		}),
		spyOn(TablesDB.prototype, "updateTransaction").mockImplementation(
			async (args) => {
				if (typeof args === "string") throw new Error("unexpected");
				if (args.commit) {
					op = { ...op, ...pending.get(args.transactionId) };
					deleted.push(...(staged.get(args.transactionId) ?? []));
				}
				return {} as never;
			},
		),
		spyOn(TablesDB.prototype, "listRows").mockImplementation(async (args) => {
			if (typeof args === "string") throw new Error("unexpected");
			return { rows: await list(args.tableId), total: 0 } as never;
		}),
		spyOn(TablesDB.prototype, "deleteRow").mockImplementation(async (args) => {
			if (typeof args === "string") throw new Error("unexpected");
			staged
				.get(String(args.transactionId))
				?.push(`${args.tableId}:${args.rowId}`);
			return {} as never;
		}),
	];
	try {
		const progress = await resumeAccountDeletionOperation(operationId).catch(
			(error: unknown) => error,
		);
		return { progress, deleted, op: () => op };
	} finally {
		for (const spy of spies) spy.mockRestore();
	}
}
const tableMissing = async () => {
	throw new AppwriteException("missing", 404, "table_not_found");
};

test("account deletion erases the Google identity, then its audit events", async () => {
	const identity = await eraseStep(16, async (tableId) => {
		expect(tableId).toBe("oauth_identities");
		return [{ $id: "alice" }];
	});
	expect(identity.deleted).toEqual(["oauth_identities:alice"]);
	expect(identity.op()).toMatchObject({ phase: "DELETING", step: 17 });
	const events = await eraseStep(17, async (tableId) => {
		expect(tableId).toBe("oauth_identity_events");
		return [{ $id: "event-1" }, { $id: "event-2" }];
	});
	expect(events.deleted).toEqual([
		"oauth_identity_events:event-1",
		"oauth_identity_events:event-2",
	]);
	expect(events.op()).toMatchObject({ phase: "DELETING", step: 18 });
	const preferences = await eraseStep(18, async (tableId) => {
		expect(tableId).toBe("notification_preferences_v1");
		return [{ $id: "alice" }];
	});
	expect(preferences.deleted).toEqual(["notification_preferences_v1:alice"]);
	expect(preferences.op()).toMatchObject({ phase: "DELETING", step: 19 });
	const exports = await eraseStep(19, async (tableId) => {
		expect(tableId).toBe("account_data_exports");
		return [];
	});
	expect(exports.op()).toMatchObject({ phase: "DELETING", step: 20 });
	// Push preferences and subscriptions (notification-v3) close the cleanup.
	const pushPrefs = await eraseStep(20, async (tableId) => {
		expect(tableId).toBe("notification_push_preferences_v1");
		return [{ $id: "alice" }];
	});
	expect(pushPrefs.deleted).toEqual(["notification_push_preferences_v1:alice"]);
	expect(pushPrefs.op()).toMatchObject({ phase: "DELETING", step: 21 });
	const devices = await eraseStep(21, async (tableId) => {
		expect(tableId).toBe("push_subscriptions_v1");
		return [{ $id: "device-1" }];
	});
	expect(devices.deleted).toEqual(["push_subscriptions_v1:device-1"]);
	expect(devices.op()).toMatchObject({ phase: "DELETING", step: 22 });
	// Scout lists come last: as scout, as shortlisted player, then saved searches.
	const scoutSteps = [
		["scout_shortlists", "shortlist-own"],
		["scout_shortlists", "shortlist-by-bob"],
		["scout_searches", "search-1"],
	] as const;
	for (const [offset, [table, rowId]] of scoutSteps.entries()) {
		const step = await eraseStep(22 + offset, async (tableId) => {
			expect(tableId).toBe(table);
			return [{ $id: rowId }];
		});
		expect(step.deleted).toEqual([`${table}:${rowId}`]);
		expect(step.op()).toMatchObject({ phase: "DELETING", step: 23 + offset });
	}
	// Safety-v1 blocks and content reports follow; see tests/safety.test.ts.
	// Conversation clears close the cleanup, as owner then as peer.
	for (const [step, rowId] of [
		[29, "clear-own"],
		[30, "clear-by-bob"],
	] as const) {
		const clears = await eraseStep(step, async (tableId) => {
			expect(tableId).toBe("message_clears");
			return [{ $id: rowId }];
		});
		expect(clears.deleted).toEqual([`message_clears:${rowId}`]);
	}
	const after = await eraseStep(33, async () => []);
	expect(after.op()).toMatchObject({ phase: "POSTS", step: 0 });
});

test("deletion completes where the identity, preference, export, push, scout, clear or image tables were never provisioned", async () => {
	for (const step of [16, 17, 18, 19, 20, 21, 22, 23, 24, 29, 31]) {
		const skipped = await eraseStep(step, tableMissing);
		expect(skipped.deleted).toEqual([]);
		expect(skipped.op()).toMatchObject({ phase: "DELETING", step: step + 1 });
	}
});

test("a missing table is tolerated for the identity tables only", async () => {
	// Any other table, or any other failure, stops the step where it is.
	const messages = await eraseStep(0, tableMissing);
	expect(messages.progress).toBeInstanceOf(AppwriteException);
	expect(messages.op()).toMatchObject({ phase: "DELETING", step: 0 });
	const outage = await eraseStep(16, async () => {
		throw new AppwriteException("down", 503, "general_server_error");
	});
	expect(outage.progress).toBeInstanceOf(AppwriteException);
	expect(outage.deleted).toEqual([]);
	expect(outage.op()).toMatchObject({ phase: "DELETING", step: 16 });
});
