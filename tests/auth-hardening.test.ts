import { expect, test } from "bun:test";
import { AppwriteException } from "node-appwrite";
import {
	DELETION_REAUTH_WINDOW_MS,
	type DeletionOwner,
	reauthenticateDeletion,
} from "../src/lib/account-deletion-reauth.server";
import { AuthFailure } from "../src/lib/auth-context.server";
import {
	REPORT_QUOTA,
	reportQuotaReached,
	reportQuotaSince,
} from "../src/lib/moderation-contract";
import {
	FLOW_CEILINGS,
	type Flow,
	flowLimit,
	type limit,
	requestLimit,
} from "../src/lib/oauth-state.server";
import { completeReset } from "../src/lib/recovery.server";

const reason = async (run: () => Promise<unknown>) => {
	try {
		await run();
	} catch (error) {
		if (error instanceof AuthFailure) return error.reason;
		return "error";
	}
	return "accepted";
};

// Same fixed-window semantics as the Redis script, in memory.
function counter() {
	const counts = new Map<string, number>();
	const check: typeof limit = async (action, target, cap = 5) => {
		const key = `${action}|${target}`;
		const n = (counts.get(key) ?? 0) + 1;
		counts.set(key, n);
		if (n > cap) throw new Error("Request unavailable");
	};
	return { counts, check };
}

test("every flow has its own ceiling: flooding one never closes another", async () => {
	const flows = Object.keys(FLOW_CEILINGS) as Flow[];
	for (const flooded of flows) {
		const { check } = counter();
		for (let i = 0; i < FLOW_CEILINGS[flooded]; i++)
			await flowLimit(flooded, check);
		// The flooded flow itself fails closed for everyone.
		await expect(flowLimit(flooded, check)).rejects.toThrow(
			"Request unavailable",
		);
		for (const other of flows.filter((flow) => flow !== flooded))
			await flowLimit(other, check);
	}
});

test("a per-target window follows its flow ceiling, keyed apart from it", async () => {
	const { counts, check } = counter();
	await requestLimit("recovery", "a@example.test", check);
	await requestLimit("password-change", "user-a", check);
	expect([...counts.keys()]).toEqual([
		"flow:recovery|all",
		"recovery|a@example.test",
		"flow:password-change|all",
		"password-change|user-a",
	]);
	expect([...counts.keys()].some((key) => key.startsWith("global"))).toBe(
		false,
	);
	// Recovery for many addresses fills its own ceiling only.
	const flood = counter();
	await expect(
		(async () => {
			for (let i = 0; i <= FLOW_CEILINGS.recovery; i++)
				await requestLimit("recovery", `${i}@example.test`, flood.check);
		})(),
	).rejects.toThrow("Request unavailable");
	await requestLimit("verify", "user-a", flood.check);
	await requestLimit("password-change", "user-a", flood.check);
});

const owner = (over: Partial<DeletionOwner> = {}): DeletionOwner => ({
	id: "user-a",
	email: "a@example.test",
	hasPassword: true,
	sessionCreatedAt: new Date().toISOString(),
	...over,
});
function passwordChecks(accepted = "right", userId = "user-a") {
	const log: string[] = [];
	return {
		log,
		checks: {
			verify: async (email: string, password: string) => {
				log.push(`verify:${email}`);
				if (password !== accepted) throw new Error("Invalid credentials");
				return { $id: "s-verify", userId };
			},
			revoke: async (owner: string, sessionId: string) => {
				log.push(`revoke:${owner}:${sessionId}`);
			},
		},
	};
}

test("deleting an account with a password needs that password, checked then revoked", async () => {
	const ok = passwordChecks();
	expect(
		await reason(() => reauthenticateDeletion(owner(), "right", ok.checks)),
	).toBe("accepted");
	expect(ok.log).toEqual(["verify:a@example.test", "revoke:user-a:s-verify"]);
	for (const typed of [undefined, "", "wrong", "x".repeat(257)]) {
		const refused = passwordChecks();
		expect(
			await reason(() =>
				reauthenticateDeletion(owner(), typed, refused.checks),
			),
		).toBe("credentials");
		expect(refused.log.some((line) => line.startsWith("revoke"))).toBe(false);
	}
	// A session of another account opened with that password is revoked, then refused.
	const other = passwordChecks("right", "user-b");
	expect(
		await reason(() => reauthenticateDeletion(owner(), "right", other.checks)),
	).toBe("credentials");
	expect(other.log).toContain("revoke:user-b:s-verify");
	// A verification session that cannot be deleted stops the deletion.
	const stuck = passwordChecks();
	expect(
		await reason(() =>
			reauthenticateDeletion(owner(), "right", {
				...stuck.checks,
				revoke: async () => {
					throw new Error("Backend down");
				},
			}),
		),
	).toBe("unavailable");
	// A fresh session never replaces the password.
	expect(
		await reason(() =>
			reauthenticateDeletion(
				owner({ sessionCreatedAt: new Date().toISOString() }),
				undefined,
				passwordChecks().checks,
			),
		),
	).toBe("credentials");
});

test("a Google-only account deletes only from a fresh Google sign-in", async () => {
	const now = Date.parse("2026-11-16T12:00:00.000Z");
	const at = (ms: number) => new Date(now - ms).toISOString();
	const unused = passwordChecks();
	const google = (sessionCreatedAt: string, password?: string) =>
		reason(() =>
			reauthenticateDeletion(
				owner({ hasPassword: false, sessionCreatedAt }),
				password,
				{ ...unused.checks, now: () => now },
			),
		);
	expect(await google(at(60_000))).toBe("accepted");
	expect(await google(at(DELETION_REAUTH_WINDOW_MS - 1))).toBe("accepted");
	expect(await google(at(DELETION_REAUTH_WINDOW_MS + 1))).toBe("credentials");
	expect(await google(at(-5 * 60_000))).toBe("credentials");
	expect(await google("not a date")).toBe("credentials");
	expect(await google(at(60_000), "anything")).toBe("invalid");
	expect(unused.log).toEqual([]);
});

test("a completed password reset revokes every session of the account", async () => {
	const log: string[] = [];
	await completeReset("user-a", {
		update: async () => {
			log.push("update");
		},
		revokeAll: async (userId) => {
			log.push(`revoke:${userId}`);
		},
	});
	expect(log).toEqual(["update", "revoke:user-a"]);

	const refused: string[] = [];
	expect(
		await reason(() =>
			completeReset("user-a", {
				update: async () => {
					throw new Error("Invalid token");
				},
				revokeAll: async () => {
					refused.push("revoke");
				},
			}),
		),
	).toBe("invalid");
	expect(refused).toEqual([]);

	expect(
		await reason(() =>
			completeReset("user-a", {
				update: async () => {},
				revokeAll: async () => {
					throw new Error("Backend down");
				},
			}),
		),
	).toBe("unavailable");
	expect(
		await reason(() =>
			completeReset("user-a", {
				update: async () => {},
				revokeAll: async () => {
					throw new AppwriteException("missing", 404, "user_not_found");
				},
			}),
		),
	).toBe("accepted");
});

test("reports are capped per account over a sliding hour", () => {
	expect(REPORT_QUOTA).toEqual({ count: 10, windowMs: 3_600_000 });
	expect(reportQuotaReached(0)).toBe(false);
	expect(reportQuotaReached(REPORT_QUOTA.count - 1)).toBe(false);
	expect(reportQuotaReached(REPORT_QUOTA.count)).toBe(true);
	expect(reportQuotaSince(Date.parse("2026-11-16T12:00:00.000Z"))).toBe(
		"2026-11-16T11:00:00.000Z",
	);
});
