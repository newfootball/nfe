import assert from "node:assert/strict";
import { chmod } from "node:fs/promises";
import { localStacks } from "./local-stacks";
import { assertNotProduction } from "./seed-guard";

const { endpoint, state } = localStacks.safety;
export const project = "nfe-safety";

const rowKeys = {
	readerKey: ["rows.read"],
	writerKey: ["rows.read", "rows.write"],
	mediaKey: ["rows.read", "rows.write"],
	followKey: ["rows.read", "rows.write"],
	messagingKey: ["rows.read", "rows.write"],
	notificationKey: ["rows.read", "rows.write"],
	lifecycleKey: ["rows.read", "rows.write"],
	accountKey: ["rows.read", "rows.write", "users.read", "users.write"],
} as const;
export type Credentials = {
	project: string;
	proofKey: string;
	sessionKey: string;
} & Record<keyof typeof rowKeys, string>;

export function assertSynthetic() {
	if (process.env.NFE_SAFETY_SYNTHETIC !== "1")
		throw new Error("Dedicated synthetic opt-in required");
}

export async function bootstrap(): Promise<Credentials> {
	assertNotProduction(endpoint);
	assertSynthetic();
	if (!(await Bun.file(`${state}/compose.json`).exists()))
		throw new Error("Run safety:prepare and safety:up first");
	const health = await fetch(`${endpoint}/health/version`);
	assert.equal(((await health.json()) as { version: string }).version, "2.6.2");
	const saved = Bun.file(`${state}/credentials.json`);
	if (await saved.exists()) return (await saved.json()) as Credentials;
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
		userId: "safety-console",
		email: "safety-console@example.test",
		password,
		name: "Synthetic console",
	});
	await consoleRequest("/account/sessions/email", {
		email: "safety-console@example.test",
		password,
	});
	const team = await consoleRequest("/teams", {
		teamId: "safety-team",
		name: "Safety synthetic",
	});
	await consoleRequest("/projects", {
		projectId: project,
		name: "Safety synthetic",
		teamId: team.$id,
	});
	await consoleRequest(
		`/projects/${project}/auth/duration`,
		{ duration: 3600 },
		"PATCH",
	);
	const createKey = async (keyId: string, scopes: readonly string[]) =>
		(
			await consoleRequest(`/projects/${project}/keys`, {
				keyId,
				name: `Synthetic ${keyId}`,
				scopes,
			})
		).secret;
	const config: Record<string, string> = {
		project,
		proofKey: await createKey("proof-key", [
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
		]),
		sessionKey: await createKey("session-key", ["sessions.write"]),
	};
	// Every server role gets its own key: role keys must stay distinct.
	for (const [name, scopes] of Object.entries(rowKeys))
		config[name] = await createKey(name.replace(/Key$/, "-key"), scopes);
	await Bun.write(`${state}/credentials.json`, JSON.stringify(config));
	await chmod(`${state}/credentials.json`, 0o600);
	return config as Credentials;
}
