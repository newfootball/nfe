import { afterEach, describe, expect, test } from "bun:test";
import { AppwriteException } from "node-appwrite";
import { z } from "zod/mini";
import {
	AuthFailure,
	isAppwrite,
	roleKey,
	withTransaction,
} from "../src/lib/auth-context.server";
import { makeCursor, validate } from "../src/lib/input";

function fakeTransactions(
	options: { commitError?: Error; rollbackError?: Error } = {},
) {
	const calls: string[] = [];
	return {
		calls,
		db: {
			createTransaction: async () => {
				calls.push("begin");
				return { $id: "tx" };
			},
			updateTransaction: async (input: {
				transactionId: string;
				commit?: boolean;
				rollback?: boolean;
			}) => {
				const step = input.commit ? "commit" : "rollback";
				calls.push(`${step}:${input.transactionId}`);
				if (input.commit && options.commitError) throw options.commitError;
				if (input.rollback && options.rollbackError)
					throw options.rollbackError;
				return { $id: input.transactionId };
			},
		} as unknown as Parameters<typeof withTransaction>[0],
	};
}

describe("withTransaction", () => {
	test("commits once and returns the result", async () => {
		const { db, calls } = fakeTransactions();
		expect(
			await withTransaction(db, async (id) => {
				expect(id).toBe("tx");
				return 42;
			}),
		).toBe(42);
		expect(calls).toEqual(["begin", "commit:tx"]);
	});
	test("rolls back and rethrows when a staged write fails", async () => {
		const { db, calls } = fakeTransactions();
		await expect(
			withTransaction(db, async () => {
				throw new Error("write");
			}),
		).rejects.toThrow("write");
		expect(calls).toEqual(["begin", "rollback:tx"]);
	});
	test("a commit conflict rolls back and never reports success", async () => {
		const { db, calls } = fakeTransactions({
			commitError: new AppwriteException("conflict", 409),
		});
		await expect(withTransaction(db, async () => "success")).rejects.toThrow(
			"conflict",
		);
		expect(calls).toEqual(["begin", "commit:tx", "rollback:tx"]);
	});
	test("a failed rollback preserves the original error", async () => {
		const { db } = fakeTransactions({ rollbackError: new Error("rollback") });
		await expect(
			withTransaction(db, async () => {
				throw new Error("write");
			}),
		).rejects.toThrow("write");
	});
});

describe("isAppwrite", () => {
	test("matches Appwrite errors by code", () => {
		const notFound = new AppwriteException("missing", 404);
		expect(isAppwrite(notFound)).toBe(true);
		expect(isAppwrite(notFound, 404)).toBe(true);
		expect(isAppwrite(notFound, 401, 403, 404)).toBe(true);
		expect(isAppwrite(notFound, 409)).toBe(false);
		expect(isAppwrite(new Error("missing"), 404)).toBe(false);
		expect(isAppwrite(undefined)).toBe(false);
	});
});

describe("roleKey", () => {
	const saved = { ...process.env };
	afterEach(() => {
		for (const name of Object.keys(process.env))
			if (!(name in saved)) delete process.env[name];
		Object.assign(process.env, saved);
	});
	const unavailable = (run: () => unknown) => {
		try {
			run();
		} catch (error) {
			return error instanceof AuthFailure && error.reason === "unavailable";
		}
		return false;
	};
	test("returns a configured key distinct from the session key", () => {
		process.env.START_APPWRITE_SESSION_KEY = "session";
		process.env.START_APPWRITE_TEST_WRITER_KEY = "writer";
		expect(roleKey("START_APPWRITE_TEST_WRITER_KEY")).toBe("writer");
	});
	test("refuses a missing key or one reusing the session key", () => {
		process.env.START_APPWRITE_SESSION_KEY = "session";
		delete process.env.START_APPWRITE_TEST_WRITER_KEY;
		expect(unavailable(() => roleKey("START_APPWRITE_TEST_WRITER_KEY"))).toBe(
			true,
		);
		process.env.START_APPWRITE_TEST_WRITER_KEY = "session";
		expect(unavailable(() => roleKey("START_APPWRITE_TEST_WRITER_KEY"))).toBe(
			true,
		);
	});
	test("refuses a key shared with a listed role", () => {
		process.env.START_APPWRITE_SESSION_KEY = "session";
		process.env.START_APPWRITE_TEST_WRITER_KEY = "shared";
		process.env.START_APPWRITE_TEST_READER_KEY = "shared";
		expect(
			unavailable(() =>
				roleKey("START_APPWRITE_TEST_WRITER_KEY", {
					distinctFrom: ["START_APPWRITE_TEST_READER_KEY"],
				}),
			),
		).toBe(true);
		expect(roleKey("START_APPWRITE_TEST_WRITER_KEY")).toBe("shared");
	});
	test("distinctFrom all compares every other Appwrite key", () => {
		process.env.START_APPWRITE_SESSION_KEY = "session";
		process.env.START_APPWRITE_TEST_WRITER_KEY = "shared";
		process.env.START_APPWRITE_UNRELATED_KEY = "shared";
		expect(
			unavailable(() =>
				roleKey("START_APPWRITE_TEST_WRITER_KEY", { distinctFrom: "all" }),
			),
		).toBe(true);
		process.env.START_APPWRITE_UNRELATED_KEY = "other";
		expect(
			roleKey("START_APPWRITE_TEST_WRITER_KEY", { distinctFrom: "all" }),
		).toBe("shared");
	});
});

describe("input helpers", () => {
	test("validate never returns schema issues", () => {
		const schema = z.object({ id: z.string() });
		expect(validate(schema, { id: "a" })).toEqual({
			valid: true,
			data: { id: "a" },
		});
		expect(validate(schema, { id: 1, secret: "pw" })).toEqual({
			valid: false,
		});
	});
	test("makeCursor round-trips and rejects foreign or malformed cursors", () => {
		const cursor = makeCursor(
			z.object({ scope: z.string(), id: z.string() }),
			(value, scope: string) => value.scope === scope,
		);
		const raw = cursor.encode({ scope: "a", id: "1" });
		expect(cursor.decode(raw, "a")).toEqual({ scope: "a", id: "1" });
		expect(cursor.decode(null, "a")).toBeNull();
		expect(() => cursor.decode(raw, "b")).toThrow("Invalid cursor");
		expect(() =>
			cursor.decode(encodeURIComponent('{"scope":1}'), "a"),
		).toThrow();
		expect(() => cursor.decode("%7Bnot-json", "a")).toThrow();
	});
});
