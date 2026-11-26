import { expect, mock, test } from "bun:test";
import { AppwriteException } from "node-appwrite";

mock.module("@tanstack/react-start/server-only", () => ({}));
const { Failure, retryConflicts } = await import(
	"../src/lib/messaging-db.server"
);

const transactionConflict = () =>
	new AppwriteException("conflict", 409, "transaction_conflict");

test("retries an Appwrite transaction conflict until the write commits", async () => {
	let calls = 0;
	const result = await retryConflicts(
		async () => {
			calls++;
			if (calls < 3) throw transactionConflict();
			return "committed";
		},
		3,
		0,
	);
	expect(result).toBe("committed");
	expect(calls).toBe(3);
});

test("retries a fence conflict failure", async () => {
	let calls = 0;
	const result = await retryConflicts(
		async () => {
			if (++calls === 1) throw new Failure("conflict");
			return calls;
		},
		3,
		0,
	);
	expect(result).toBe(2);
});

test("stops after the bounded number of attempts", async () => {
	let calls = 0;
	await expect(
		retryConflicts(
			async () => {
				calls++;
				throw transactionConflict();
			},
			3,
			0,
		),
	).rejects.toBeInstanceOf(AppwriteException);
	expect(calls).toBe(3);
});

test("never retries other failures", async () => {
	let calls = 0;
	await expect(
		retryConflicts(
			async () => {
				calls++;
				throw new Failure("forbidden");
			},
			3,
			0,
		),
	).rejects.toBeInstanceOf(Failure);
	expect(calls).toBe(1);
});
