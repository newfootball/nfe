import assert from "node:assert/strict";
import { chmod } from "node:fs/promises";
import { localStacks } from "./local-stacks";
import { assertNotProduction } from "./seed-guard";

const { endpoint, state } = localStacks.interactions;

export async function bootstrap() {
	assertNotProduction(endpoint);
	if (
		process.env.NFE_INTERACTIONS_SYNTHETIC !== "1" ||
		!(await Bun.file(`${state}/compose.json`).exists())
	)
		throw new Error("Dedicated synthetic opt-in required");
	const health = await fetch(`${endpoint}/health/version`);
	assert.equal(((await health.json()) as { version: string }).version, "2.6.2");
	const saved = Bun.file(`${state}/credentials.json`);
	if (await saved.exists()) {
		const cached = (await saved.json()) as {
			project: string;
			proofKey: string;
			sessionKey: string;
			writerKey: string;
			readerKey: string;
			accountKey: string;
			notificationKey: string;
			messagingWriterKey: string;
		};
		if (
			!cached.accountKey ||
			!cached.notificationKey ||
			!cached.messagingWriterKey
		)
			throw new Error(
				"Stale synthetic credentials: run interactions down, prepare and up",
			);
		return cached;
	}
	let cookie = "";
	async function consoleRequest(
		path: string,
		body?: object,
		method = body ? "POST" : "GET",
	) {
		const response = await fetch(`${endpoint}${path}`, {
			method,
			headers: {
				"Content-Type": "application/json",
				"X-Appwrite-Project": "console",
				Origin: "http://localhost",
				...(cookie ? { Cookie: cookie } : {}),
			},
			body: body ? JSON.stringify(body) : undefined,
		});
		const data = (await response.json()) as { $id: string; secret: string };
		if (!response.ok)
			throw new Error(`Synthetic bootstrap HTTP ${response.status} at ${path}`);
		const cookies = response.headers.getSetCookie();
		if (cookies.length) cookie = cookies.map((c) => c.split(";")[0]).join("; ");
		return data;
	}
	const password = `Synthetic-${crypto.randomUUID()}-Aa1!`;
	await consoleRequest("/account", {
		userId: "interactions-console",
		email: "interactions-console@example.test",
		password,
		name: "Synthetic console",
	});
	await consoleRequest("/account/sessions/email", {
		email: "interactions-console@example.test",
		password,
	});
	const team = await consoleRequest("/teams", {
		teamId: "interactions-team",
		name: "Auth synthetic",
	});
	await consoleRequest("/projects", {
		projectId: "nfe-interactions",
		name: "Auth synthetic",
		teamId: team.$id,
	});
	await consoleRequest(
		"/projects/nfe-interactions/auth/duration",
		{ duration: 3600 },
		"PATCH",
	);
	const proofKey = await consoleRequest("/projects/nfe-interactions/keys", {
		keyId: "proof-key",
		name: "Synthetic fixture management",
		scopes: [
			"users.read",
			"users.write",
			"databases.read",
			"databases.write",
			"tables.read",
			"tables.write",
			"columns.read",
			"columns.write",
			"indexes.read",
			"indexes.write",
			"rows.read",
			"rows.write",
		],
	});
	const sessionKey = await consoleRequest("/projects/nfe-interactions/keys", {
		keyId: "session-key",
		name: "SSR session creation only",
		scopes: ["sessions.write"],
	});
	const readerKey = await consoleRequest("/projects/nfe-interactions/keys", {
		keyId: "interactions-reader",
		name: "Bounded verified public child reads",
		scopes: ["rows.read"],
	});
	const writerKey = await consoleRequest("/projects/nfe-interactions/keys", {
		keyId: "interactions-writer",
		name: "Profile row mutations only",
		scopes: ["rows.write"],
	});
	const accountKey = await consoleRequest("/projects/nfe-interactions/keys", {
		keyId: "account-writer",
		name: "Account lifecycle fencing only",
		scopes: ["rows.read", "rows.write", "users.read", "users.write"],
	});
	const notificationKey = await consoleRequest(
		"/projects/nfe-interactions/keys",
		{
			keyId: "notification-writer",
			name: "Durable notification delivery",
			scopes: ["rows.read", "rows.write"],
		},
	);
	const messagingWriterKey = await consoleRequest(
		"/projects/nfe-interactions/keys",
		{
			keyId: "messaging-writer",
			name: "Validated private messaging mutations",
			scopes: ["rows.read", "rows.write"],
		},
	);
	const config = {
		project: "nfe-interactions",
		proofKey: proofKey.secret,
		sessionKey: sessionKey.secret,
		writerKey: writerKey.secret,
		readerKey: readerKey.secret,
		accountKey: accountKey.secret,
		notificationKey: notificationKey.secret,
		messagingWriterKey: messagingWriterKey.secret,
	};
	await Bun.write(`${state}/credentials.json`, JSON.stringify(config));
	await chmod(`${state}/credentials.json`, 0o600);
	return config;
}
