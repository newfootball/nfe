import { expect, test } from "bun:test";
import { AppwriteException } from "node-appwrite";
import {
	type CallbackDeps,
	completeCallback,
	confirmPassword,
	linkIdentity,
	type PasswordChecks,
	revokeSession,
	type SignupDeps,
	signupIdentity,
	startViewer,
	unlinkIdentity,
} from "../src/lib/oauth-flow.server";
import {
	type GoogleIntent,
	IdentityRefusal,
	type LinkedIdentity,
} from "../src/lib/oauth-identity-policy";
import { startLimit } from "../src/lib/oauth-state.server";

const reason = async (run: () => Promise<unknown>) => {
	try {
		await run();
	} catch (error) {
		if (error instanceof IdentityRefusal) return error.reason;
		return "error";
	}
	return "accepted";
};
const viewer = { id: "user-a", email: "a@example.test", hasPassword: true };
const password = "synthetic-password";

function passwordChecks(overrides: Partial<PasswordChecks> = {}) {
	const log: string[] = [];
	const checks: PasswordChecks = {
		limit: async (userId) => {
			log.push(`limit:${userId}`);
		},
		verify: async (email) => {
			log.push(`verify:${email}`);
			return {
				$id: "session-1",
				userId: viewer.id,
				secret: "verification-secret",
			};
		},
		revoke: async (session) => {
			log.push(`revoke:${session.$id}:${session.secret}`);
		},
		...overrides,
	};
	return { log, checks };
}

test("a link is confirmed with the viewer's own password and leaves no session", async () => {
	const { log, checks } = passwordChecks();
	await confirmPassword(viewer, password, checks);
	// Counted per account, checked against the viewer's email, then revoked.
	expect(log).toEqual([
		"limit:user-a",
		"verify:a@example.test",
		"revoke:session-1:verification-secret",
	]);
});

test("a malformed password is refused before it is counted or checked", async () => {
	for (const value of [undefined, null, "", 1, ["x"], "x".repeat(257)]) {
		const { log, checks } = passwordChecks();
		expect(await reason(() => confirmPassword(viewer, value, checks))).toBe(
			"password",
		);
		expect(log).toEqual([]);
	}
});

test("an account without a password cannot link", async () => {
	const { log, checks } = passwordChecks();
	expect(
		await reason(() =>
			confirmPassword({ ...viewer, hasPassword: false }, password, checks),
		),
	).toBe("password");
	expect(log).toEqual([]);
});

test("a wrong password, a spent allowance or another account all refuse the same way", async () => {
	const wrong = passwordChecks({
		verify: async () => {
			throw new AppwriteException("Invalid credentials", 401);
		},
	});
	expect(
		await reason(() => confirmPassword(viewer, password, wrong.checks)),
	).toBe("password");
	expect(wrong.log).toEqual(["limit:user-a"]);

	let verified = false;
	const limited = passwordChecks({
		limit: async () => {
			throw new Error("Request unavailable");
		},
		verify: async () => {
			verified = true;
			return { $id: "s", userId: viewer.id, secret: "s" };
		},
	});
	expect(
		await reason(() => confirmPassword(viewer, password, limited.checks)),
	).toBe("error");
	expect(verified).toBe(false);

	// The session opened for the check is revoked even when it is not the viewer's.
	const other = passwordChecks({
		verify: async () => ({
			$id: "other",
			userId: "someone-else",
			secret: "other-secret",
		}),
	});
	expect(
		await reason(() => confirmPassword(viewer, password, other.checks)),
	).toBe("password");
	expect(other.log).toEqual(["limit:user-a", "revoke:other:other-secret"]);

	// A session returned without its secret is still deleted, by its id.
	const empty = passwordChecks({
		verify: async () => ({ $id: "bare", userId: viewer.id, secret: "" }),
	});
	expect(
		await reason(() => confirmPassword(viewer, password, empty.checks)),
	).toBe("password");
	expect(empty.log).toEqual(["limit:user-a", "revoke:bare:"]);
});

test("a verification session that cannot be revoked stops the link", async () => {
	const { checks } = passwordChecks({
		revoke: async () => {
			throw new Error("Appwrite unavailable");
		},
	});
	expect(await reason(() => confirmPassword(viewer, password, checks))).toBe(
		"error",
	);
});

test("only a link takes a password, and only from a signed-in account", async () => {
	const signedIn = async () => viewer;
	const anonymous = async () => null;
	for (const intent of ["signin", "signup"] as const) {
		const { log, checks } = passwordChecks();
		expect(
			await startViewer({ intent }, { viewer: signedIn, password: checks }),
		).toBe("user-a");
		expect(
			await startViewer({ intent }, { viewer: anonymous, password: checks }),
		).toBeNull();
		// A password sent with another intent is never checked.
		expect(
			await reason(() =>
				startViewer(
					{ intent, password },
					{ viewer: signedIn, password: checks },
				),
			),
		).toBe("error");
		expect(log).toEqual([]);
	}
	const link = passwordChecks();
	expect(
		await startViewer(
			{ intent: "link", password },
			{ viewer: signedIn, password: link.checks },
		),
	).toBe("user-a");
	expect(link.log).toHaveLength(3);
	const missing = passwordChecks();
	expect(
		await reason(() =>
			startViewer(
				{ intent: "link" },
				{ viewer: signedIn, password: missing.checks },
			),
		),
	).toBe("password");
	expect(
		await reason(() =>
			startViewer(
				{ intent: "link", password },
				{ viewer: anonymous, password: missing.checks },
			),
		),
	).toBe("session");
	expect(missing.log).toEqual([]);
});

test("the public start has its own ceiling and never charges another flow", async () => {
	const seen: unknown[][] = [];
	await startLimit(async (...call) => {
		seen.push(call);
	});
	expect(seen).toEqual([["flow:oauth-start", "all", 40, 60]]);
});

const item = { userId: "user-a", subject: "sub-a" };
function linkStore(initial: LinkedIdentity | null = null) {
	const log: string[] = [];
	let stored = initial;
	return {
		log,
		deps: {
			active: async (userId: string) => {
				log.push(`active:${userId}`);
			},
			byUser: async (userId: string) => {
				log.push(`read:${userId}`);
				return stored;
			},
			attach: async (identity: LinkedIdentity) => {
				log.push(`attach:${identity.userId}:${identity.subject}`);
				stored = identity;
			},
		},
	};
}

test("link checks the account, attaches once and reads the result back", async () => {
	const fresh = linkStore();
	await linkIdentity(item, fresh.deps);
	expect(fresh.log).toEqual([
		"active:user-a",
		"read:user-a",
		"attach:user-a:sub-a",
		"read:user-a",
	]);
	const same = linkStore(item);
	await linkIdentity(item, same.deps);
	expect(same.log).toEqual(["active:user-a", "read:user-a"]);
	const occupied = linkStore({ userId: "user-a", subject: "another" });
	expect(await reason(() => linkIdentity(item, occupied.deps))).toBe(
		"occupied",
	);
	expect(occupied.log).not.toContain("attach:user-a:sub-a");
});

test("link stops for an account in deletion or an unconfirmed write", async () => {
	const deleting = linkStore();
	await expect(
		linkIdentity(item, {
			...deleting.deps,
			active: async () => {
				throw new Error("forbidden");
			},
		}),
	).rejects.toThrow("forbidden");
	expect(deleting.log).toEqual([]);
	const lost = linkStore();
	await expect(
		linkIdentity(item, { ...lost.deps, attach: async () => {} }),
	).rejects.toThrow("Identity unavailable");
});

const claims = {
	subject: "sub-new",
	email: "new@example.test",
	emailVerified: true,
};
function signupDeps(overrides: Partial<SignupDeps> = {}) {
	const log: string[] = [];
	const deps: SignupDeps = {
		create: async (email) => {
			log.push(`create:${email}`);
			return "user-new";
		},
		attach: async (identity) => {
			log.push(`attach:${identity.userId}:${identity.subject}`);
		},
		byUser: async () => null,
		remove: async (userId) => {
			log.push(`remove:${userId}`);
		},
		wait: async (attempt) => {
			log.push(`wait:${attempt}`);
		},
		trace: (event) => {
			log.push(`trace:${event}`);
		},
		...overrides,
	};
	return { log, deps };
}
const attachFails = async () => {
	throw new Error("commit failed");
};

test("sign-up creates the account, then its identity", async () => {
	const { log, deps } = signupDeps();
	await signupIdentity(claims, deps);
	expect(log).toEqual(["create:new@example.test", "attach:user-new:sub-new"]);
});

test("sign-up refuses an unverified email and an existing account without writing", async () => {
	const unverified = signupDeps();
	expect(
		await reason(() =>
			signupIdentity({ ...claims, emailVerified: false }, unverified.deps),
		),
	).toBe("unverified");
	expect(unverified.log).toEqual([]);
	// 409: the email belongs to someone. Never linked, never removed.
	const collision = signupDeps({
		create: async () => {
			throw new AppwriteException("exists", 409, "user_already_exists");
		},
	});
	expect(await reason(() => signupIdentity(claims, collision.deps))).toBe(
		"collision",
	);
	expect(collision.log).toEqual([]);
	const outage = signupDeps({
		create: async () => {
			throw new AppwriteException("down", 503);
		},
	});
	expect(await reason(() => signupIdentity(claims, outage.deps))).toBe("error");
	expect(outage.log).toEqual([]);
});

test("a failed identity write removes the account this request created", async () => {
	const { log, deps } = signupDeps({ attach: attachFails });
	await expect(signupIdentity(claims, deps)).rejects.toThrow("commit failed");
	expect(log).toEqual(["create:new@example.test", "remove:user-new"]);
});

test("a lost commit answer keeps the account whose identity is stored", async () => {
	const { log, deps } = signupDeps({
		attach: attachFails,
		byUser: async () => ({ userId: "user-new", subject: "sub-new" }),
	});
	await signupIdentity(claims, deps);
	expect(log).toEqual(["create:new@example.test"]);
});

test("sign-up cleanup retries a bounded number of times", async () => {
	let reads = 0;
	const recovered = signupDeps({
		attach: attachFails,
		byUser: async () => {
			if (++reads < 3) throw new Error("read failed");
			return null;
		},
	});
	await expect(signupIdentity(claims, recovered.deps)).rejects.toThrow(
		"commit failed",
	);
	expect(recovered.log).toEqual([
		"create:new@example.test",
		"wait:1",
		"wait:2",
		"remove:user-new",
	]);

	let removals = 0;
	const stuck = signupDeps({
		attach: attachFails,
		remove: async () => {
			removals++;
			throw new Error("delete failed");
		},
	});
	// The original failure is reported; the orphan is traced once, without ids.
	await expect(signupIdentity(claims, stuck.deps)).rejects.toThrow(
		"commit failed",
	);
	expect(removals).toBe(3);
	expect(stuck.log).toEqual([
		"create:new@example.test",
		"wait:1",
		"wait:2",
		"trace:signup-orphan",
	]);
});

test("unlink is counted first and needs another way to sign in", async () => {
	const run = async (
		linked: LinkedIdentity | null,
		hasPassword: boolean,
		limit: () => Promise<unknown> = async () => {},
	) => {
		const log: string[] = [];
		const outcome = await reason(() =>
			unlinkIdentity(
				{ id: "user-a", hasPassword },
				{
					limit: async (userId) => {
						log.push(`limit:${userId}`);
						await limit();
					},
					byUser: async (userId) => {
						log.push(`read:${userId}`);
						return linked;
					},
					detach: async (identity) => {
						log.push(`detach:${identity.userId}:${identity.subject}`);
					},
				},
			),
		);
		return { outcome, log };
	};
	expect(await run(item, true)).toEqual({
		outcome: "accepted",
		log: ["limit:user-a", "read:user-a", "detach:user-a:sub-a"],
	});
	expect(await run(item, false)).toEqual({
		outcome: "password",
		log: ["limit:user-a", "read:user-a"],
	});
	expect(await run(null, true)).toEqual({
		outcome: "accepted",
		log: ["limit:user-a", "read:user-a"],
	});
	expect(
		await run(item, true, async () => {
			throw new Error("Request unavailable");
		}),
	).toEqual({ outcome: "error", log: ["limit:user-a"] });
});

const row = (identity: LinkedIdentity) => ({
	...identity,
	$id: identity.userId,
	issuer: "https://accounts.google.com",
	provider: "google",
});
const expire = () => new Date(Date.now() + 60_000).toISOString();
type Issued = { $id: string; userId: string; secret: string; expire: string };
function callback(
	input: {
		intent: GoogleIntent;
		currentId?: string | null;
		signedIn?: boolean;
		stored?: LinkedIdentity[];
	},
	overrides: Partial<CallbackDeps<Issued>> = {},
) {
	const log: string[] = [];
	const stored = [...(input.stored ?? [])];
	const account = (userId: string) => ({
		$id: userId,
		status: true,
		mfa: false,
	});
	let issuedFor = "";
	const deps: CallbackDeps<Issued> = {
		presented: {
			binding: "binding-digest",
			session: "session-digest",
			signedIn: input.signedIn ?? false,
		},
		viewerId: async () => input.currentId ?? "nobody",
		claims: async () => {
			log.push("claims");
			return { ...claims, subject: "sub-a" };
		},
		rows: async (subject) =>
			stored.filter((identity) => identity.subject === subject).map(row),
		link: async (identity) => {
			log.push(`link:${identity.userId}:${identity.subject}`);
		},
		signup: async (accepted) => {
			log.push(`signup:${accepted.subject}`);
			stored.push({ userId: "user-new", subject: accepted.subject });
		},
		forget: async (identity) => {
			log.push(`forget:${identity.userId}`);
			stored.splice(stored.indexOf(identity), 1);
		},
		target: async (userId) => account(userId),
		issue: async (userId) => {
			log.push(`issue:${userId}`);
			issuedFor = userId;
			return { $id: "session-1", userId, secret: "secret", expire: expire() };
		},
		issuedAccount: async () => account(issuedFor),
		issuedSession: async () => ({
			$id: "session-1",
			userId: issuedFor,
			expire: expire(),
		}),
		revoke: async (userId, sessionId) => {
			log.push(`revoke:${userId}:${sessionId}`);
		},
		active: async (userId) => {
			log.push(`active:${userId}`);
		},
		endPrevious: async () => {
			log.push("end-previous");
		},
		publish: (issued) => {
			log.push(`publish:${issued.userId}`);
		},
		...overrides,
	};
	const tx = {
		binding: "binding-digest",
		session: "session-digest",
		currentId: input.currentId ?? null,
		locale: "en" as const,
		intent: input.intent,
	};
	return { log, tx, deps, run: () => completeCallback(tx, deps) };
}
const mapped = [{ userId: "user-a", subject: "sub-a" }];
const failed = "/en/sign-in?oauth=failed";
const security = (outcome: string) =>
	`/en/profile/account-security?google=${outcome}`;

test("sign-in issues a session only for the mapped account", async () => {
	const known = callback({ intent: "signin", stored: mapped });
	expect(await known.run()).toBe("/en/profile");
	expect(known.log).toEqual([
		"claims",
		"issue:user-a",
		"active:user-a",
		"publish:user-a",
	]);
	const unknown = callback({ intent: "signin" });
	expect(await unknown.run()).toBe("/en/onboarding");
	expect(unknown.log).toEqual([
		"claims",
		"signup:sub-a",
		"issue:user-new",
		"active:user-new",
		"publish:user-new",
	]);
});

test("a callback from another browser or session never reaches Google's answer", async () => {
	for (const presented of [
		{ binding: "other", session: "session-digest", signedIn: false },
		{ binding: "binding-digest", session: "other", signedIn: true },
	]) {
		const flow = callback({ intent: "signin", stored: mapped }, { presented });
		expect(await flow.run()).toBe(failed);
		expect(flow.log).toEqual([]);
	}
	// Same cookie digest, but the session now belongs to someone else.
	const swapped = callback(
		{ intent: "signin", stored: mapped, currentId: "user-a", signedIn: true },
		{ viewerId: async () => "user-b" },
	);
	expect(await swapped.run()).toBe(failed);
	expect(swapped.log).toEqual([]);
});

test("signing in again replaces the previous session before publishing", async () => {
	const flow = callback({
		intent: "signin",
		stored: mapped,
		currentId: "user-a",
		signedIn: true,
	});
	expect(await flow.run()).toBe("/en/profile");
	expect(flow.log.slice(-2)).toEqual(["end-previous", "publish:user-a"]);
	const other = callback({
		intent: "signin",
		stored: mapped,
		currentId: "user-b",
		signedIn: true,
	});
	expect(await other.run()).toBe(failed);
	expect(other.log).toEqual(["claims"]);
});

test("an issued session is revoked when a later check fails", async () => {
	const deleting = callback(
		{ intent: "signin", stored: mapped },
		{
			active: async () => {
				throw new Error("forbidden");
			},
		},
	);
	expect(await deleting.run()).toBe(failed);
	expect(deleting.log).toEqual([
		"claims",
		"issue:user-a",
		"revoke:user-a:session-1",
	]);
	const stale = callback(
		{ intent: "signin", stored: mapped, currentId: "user-a", signedIn: true },
		{
			endPrevious: async () => {
				throw new Error("Appwrite unavailable");
			},
		},
	);
	expect(await stale.run()).toBe(failed);
	expect(stale.log.at(-1)).toBe("revoke:user-a:session-1");
	expect(stale.log).not.toContain("publish:user-a");
	const disabled = callback(
		{ intent: "signin", stored: mapped },
		{ target: async (userId) => ({ $id: userId, status: false, mfa: false }) },
	);
	expect(await disabled.run()).toBe(failed);
	expect(disabled.log).toEqual(["claims"]);
});

test("an identity left by an account removed outside the app is forgotten", async () => {
	const gone = async (userId: string) => {
		if (userId === "user-a")
			throw new AppwriteException("User not found", 404, "user_not_found");
		return { $id: userId, status: true, mfa: false };
	};
	const signin = callback(
		{ intent: "signin", stored: [{ userId: "user-a", subject: "sub-a" }] },
		{ target: gone },
	);
	expect(await signin.run()).toBe("/en/onboarding");
	expect(signin.log).toEqual([
		"claims",
		"forget:user-a",
		"signup:sub-a",
		"issue:user-new",
		"active:user-new",
		"publish:user-new",
	]);
	const link = callback(
		{
			intent: "link",
			currentId: "user-b",
			signedIn: true,
			stored: [{ userId: "user-a", subject: "sub-a" }],
		},
		{ target: gone },
	);
	expect(await link.run()).toBe(security("linked"));
	expect(link.log).toEqual(["claims", "forget:user-a", "link:user-b:sub-a"]);
	// Any other failure keeps the identity and refuses.
	const unavailable = callback(
		{ intent: "signin", stored: mapped },
		{
			target: async () => {
				throw new AppwriteException("Server error", 500, "general_unknown");
			},
		},
	);
	expect(await unavailable.run()).toBe(failed);
	expect(unavailable.log).toEqual(["claims"]);
});

test("sign-up issues a session only once the identity is stored", async () => {
	const created = callback({ intent: "signup" });
	expect(await created.run()).toBe("/en/onboarding");
	expect(created.log).toEqual([
		"claims",
		"signup:sub-a",
		"issue:user-new",
		"active:user-new",
		"publish:user-new",
	]);
	// 409 on the email: no session, no link, a fixed notice.
	const collision = callback(
		{ intent: "signup" },
		{
			signup: async () => {
				throw new IdentityRefusal("collision");
			},
		},
	);
	expect(await collision.run()).toBe(
		"/en/sign-in?notice=google-account-exists",
	);
	expect(collision.log).toEqual(["claims"]);
	const unstored = callback({ intent: "signup" }, { signup: async () => {} });
	expect(await unstored.run()).toBe(failed);
	expect(unstored.log).toEqual(["claims"]);
	// A known subject signs in; it never creates a second account.
	const known = callback({ intent: "signup", stored: mapped });
	expect(await known.run()).toBe("/en/profile");
	expect(known.log).not.toContain("signup:sub-a");
});

test("link attaches to the bound account and never issues a session", async () => {
	const signedIn = { currentId: "user-a", signedIn: true };
	const fresh = callback({ intent: "link", ...signedIn });
	expect(await fresh.run()).toBe(security("linked"));
	expect(fresh.log).toEqual(["claims", "link:user-a:sub-a"]);
	const already = callback({ intent: "link", ...signedIn, stored: mapped });
	expect(await already.run()).toBe(security("linked"));
	expect(already.log).toEqual(["claims"]);
	const taken = callback({
		intent: "link",
		...signedIn,
		stored: [{ userId: "user-b", subject: "sub-a" }],
	});
	expect(await taken.run()).toBe(security("taken"));
	expect(taken.log).toEqual(["claims"]);
	const occupied = callback(
		{ intent: "link", ...signedIn },
		{
			link: async () => {
				throw new IdentityRefusal("occupied");
			},
		},
	);
	expect(await occupied.run()).toBe(security("occupied"));
	const anonymous = callback({ intent: "link" });
	expect(await anonymous.run()).toBe(security("failed"));
	expect(anonymous.log).toEqual(["claims"]);
});

test("a verification session is deleted by id when its secret is missing or refused", async () => {
	const run = async (
		secret: string,
		bySecretFails: boolean,
		byIdFails = false,
	) => {
		const log: string[] = [];
		const outcome = await reason(() =>
			revokeSession(
				{ $id: "session-1", userId: "user-a", secret },
				{
					bySecret: async (value) => {
						log.push(`secret:${value}`);
						if (bySecretFails) throw new Error("Appwrite unavailable");
					},
					byId: async (userId, sessionId) => {
						log.push(`id:${userId}:${sessionId}`);
						if (byIdFails) throw new Error("Appwrite unavailable");
					},
				},
			),
		);
		return { outcome, log };
	};
	expect(await run("s", false)).toEqual({
		outcome: "accepted",
		log: ["secret:s"],
	});
	expect(await run("s", true)).toEqual({
		outcome: "accepted",
		log: ["secret:s", "id:user-a:session-1"],
	});
	expect(await run("", false)).toEqual({
		outcome: "accepted",
		log: ["id:user-a:session-1"],
	});
	expect(await run("s", true, true)).toEqual({
		outcome: "error",
		log: ["secret:s", "id:user-a:session-1"],
	});
});

test("a verification session already gone counts as deleted", async () => {
	const gone = (code: number) =>
		reason(() =>
			revokeSession(
				{ $id: "session-1", userId: "user-a", secret: "s" },
				{
					bySecret: async () => {
						throw new Error("lost answer");
					},
					byId: async () => {
						throw new AppwriteException("Session not found", code);
					},
				},
			),
		);
	expect(await gone(404)).toBe("accepted");
	expect(await gone(500)).toBe("error");
});
