import { readdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { type APIRequestContext, expect, test } from "@playwright/test";
import { Client, type Models, Query, TablesDB } from "node-appwrite";
import { fromCrossJSON, toJSON } from "seroval";
import { suiteOrigin } from "../scripts/e2e-suites";
import { localStacks } from "../scripts/local-stacks";
import { databaseId, type Fixture } from "../scripts/messaging-fixtures";
import type {
	ConversationPage,
	MessagePage,
	MessagingResult,
	PrivateMessage,
} from "../src/lib/messaging-contract";

const { endpoint, state } = localStacks.messaging;

const testRoot = dirname(fileURLToPath(import.meta.url));
const origin = suiteOrigin("messaging");
const c = JSON.parse(await readFile(`${state}/credentials.json`, "utf8"));
const fixture = JSON.parse(
	await readFile(`${state}/fixture.json`, "utf8"),
) as Fixture;
const admin = new TablesDB(
	new Client().setEndpoint(endpoint).setProject(c.project).setKey(c.proofKey),
);
const secrets = [
	c.proofKey,
	c.messagingWriterKey,
	c.sessionKey,
	c.writerKey,
	c.readerKey,
	...fixture.actors.flatMap((a) => [a.password, a.secret, a.secondarySecret]),
];
const ids = new Map<string, string>();
async function rpcURL(name: string) {
	if (!ids.has(name))
		for (const file of await readdir(`${testRoot}/../dist/server/assets`)) {
			const text = await readFile(
					`${testRoot}/../dist/server/assets/${file}`,
					"utf8",
				),
				start = text.indexOf(`var ${name} = createServerFn(`);
			const m =
				start < 0
					? null
					: text.slice(start).match(/createSsrRpc\("([a-f0-9]+)"/);
			if (m) {
				ids.set(name, m[1]!);
				break;
			}
		}
	if (!ids.has(name)) throw new Error(`Missing RPC ${name}`);
	return `${origin}/_serverFn/${ids.get(name)}`;
}
function noLeaks(text: string) {
	for (const secret of secrets) expect(text.includes(secret)).toBe(false);
}
async function call<T>(
	request: APIRequestContext,
	name: string,
	data: unknown,
	actor = -1,
	method = "GET",
	badOrigin = false,
	secret?: string,
): Promise<MessagingResult<T>> {
	const url = new URL(await rpcURL(name)),
		payload = JSON.stringify(toJSON({ data }));
	if (method === "GET") url.searchParams.set("payload", payload);
	const r = await request.fetch(url.toString(), {
		method,
		headers: {
			"x-tsr-serverfn": "true",
			Origin: badOrigin ? "https://evil.test" : origin,
			"sec-fetch-site": "same-origin",
			Accept: "application/json",
			Cookie:
				actor < 0
					? ""
					: `nfe-session-dev=${secret ?? fixture.actors[actor]!.secret}`,
			...(method === "POST" ? { "Content-Type": "application/json" } : {}),
		},
		...(method === "POST" ? { data: payload } : {}),
	});
	const text = await r.text();
	noLeaks(text);
	expect(r.headers()["cache-control"]).toBe("private, no-store");
	return (fromCrossJSON(JSON.parse(text), {}) as { result: MessagingResult<T> })
		.result;
}
function value<T>(r: MessagingResult<T>): T {
	expect(r.ok).toBe(true);
	if (!r.ok) throw new Error(r.error);
	return r.value;
}
const history = (
	request: APIRequestContext,
	actor = 0,
	peerId = "actor-B",
	cursor: string | null = null,
) => call<MessagePage>(request, "getMessageHistory", { peerId, cursor }, actor);
const send = (
	request: APIRequestContext,
	actor: number,
	toUserId: string,
	content: string,
	requestId = crypto.randomUUID(),
	secret?: string,
) =>
	call<{
		ownerId: string;
		message: PrivateMessage;
		event: { eventId: string; type: string };
	}>(
		request,
		"sendMessage",
		{ toUserId, content, requestId },
		actor,
		"POST",
		false,
		secret,
	);
async function retrySend(
	request: APIRequestContext,
	actor: number,
	toUserId: string,
	content: string,
	requestId = crypto.randomUUID(),
	secret?: string,
) {
	for (let attempt = 0; attempt < 8; attempt++) {
		const r = await send(request, actor, toUserId, content, requestId, secret);
		if (r.ok || r.error !== "conflict") return r;
	}
	throw new Error("Send race did not settle");
}
async function deniedWrite(action: Promise<unknown>) {
	let code: number | undefined;
	try {
		await action;
	} catch (e) {
		code = (e as { code: number }).code;
	}
	expect([401, 403]).toContain(code);
}
function sessionDB(actor: number) {
	return new TablesDB(
		new Client()
			.setEndpoint(endpoint)
			.setProject(c.project)
			.setSession(fixture.actors[actor]!.secret),
	);
}

test("participant confidentiality, imported history/list pagination, durable policy and read state", async ({
	request,
}) => {
	for (const actor of [-1, 2, 3]) {
		const r = await history(request, actor);
		if (actor === -1) expect(r).toEqual({ ok: false, error: "unauthorized" });
		else expect(value(r).messages).toEqual([]);
		const db =
			actor < 0
				? new TablesDB(new Client().setEndpoint(endpoint).setProject(c.project))
				: sessionDB(actor);
		await expect(
			db.getRow({ databaseId, tableId: "messages", rowId: fixture.ids[0]! }),
		).rejects.toMatchObject({ code: expect.any(Number) });
		const direct = await db.listRows({ databaseId, tableId: "messages" });
		expect(direct.rows).toHaveLength(0);
		await expect(
			db.getRow({ databaseId, tableId: "message_limits", rowId: "anything" }),
		).rejects.toBeDefined();
	}
	await expect(
		sessionDB(0).updateRow({
			databaseId,
			tableId: "messages",
			rowId: fixture.ids[0]!,
			data: { content: "SDK attack" },
		}),
	).rejects.toBeDefined();
	await deniedWrite(
		sessionDB(0).createRow<Models.DefaultRow>({
			databaseId,
			tableId: "messages",
			rowId: "sdk-attack",
			data: {
				fromUserId: "actor-A",
				toUserId: "actor-B",
				content: "valid but SDK forbidden",
				readAt: null,
				createdAt: new Date().toISOString(),
				updatedAt: new Date().toISOString(),
			},
		}),
	);
	await expect(
		admin.getRow({ databaseId, tableId: "messages", rowId: "sdk-attack" }),
	).rejects.toMatchObject({ code: 404 });
	let cursor: string | null = null;
	const all: PrivateMessage[] = [];
	do {
		const page: MessagePage = value(
			await history(request, 0, "actor-B", cursor),
		);
		all.push(...page.messages);
		cursor = page.nextCursor;
	} while (cursor);
	expect(all).toHaveLength(45);
	expect(new Set(all.map((m) => m.id)).size).toBe(45);
	expect(all.every((m) => m.createdAt === "1998-07-12T12:34:56.123Z")).toBe(
		true,
	);
	const first = value(await history(request));
	expect(await history(request, 1, "actor-A", first.nextCursor)).toEqual({
		ok: false,
		error: "invalid",
	});
	const conversations = [];
	cursor = null;
	do {
		const page: ConversationPage = value(
			await call<ConversationPage>(request, "getConversations", { cursor }, 0),
		);
		conversations.push(...page.conversations);
		cursor = page.nextCursor;
	} while (cursor);
	expect(conversations).toHaveLength(24);
	expect(new Set(conversations.map((c) => c.id)).size).toBe(24);
	expect(conversations.find((c) => c.peer.id === "actor-B")?.unread).toBe(23);
	const search = value(
		await call<{ peers: { id: string }[] }>(
			request,
			"findMessagePeers",
			{ q: "actor-" },
			0,
		),
	);
	expect(search.peers.some((p) => p.id === "actor-B")).toBe(true);
	for (const target of ["missing", "actor-A", "actor-C", "actor-incomplete"])
		expect(await send(request, 0, target, "blocked")).toEqual({
			ok: false,
			error: "forbidden",
		});
	expect(
		await call(
			request,
			"sendMessage",
			{
				toUserId: "actor-B",
				content: "x".repeat(2001),
				requestId: crypto.randomUUID(),
			},
			0,
			"POST",
		),
	).toEqual({ ok: false, error: "invalid" });
	expect(
		await call(
			request,
			"sendMessage",
			{
				toUserId: "actor-B",
				content: "ok",
				requestId: crypto.randomUUID(),
				fromUserId: "actor-C",
			},
			0,
			"POST",
		),
	).toEqual({ ok: false, error: "invalid" });
	expect(
		await call(
			request,
			"sendMessage",
			{ toUserId: "actor-B", content: "ok", requestId: crypto.randomUUID() },
			0,
			"POST",
			true,
		),
	).toEqual({ ok: false, error: "origin" });
	const opening = value(
		await send(request, 1, "actor-C", "One-way follow opens conversation"),
	);
	expect(opening.event.type).toBe("MESSAGE");
	const received = all.filter((m) => m.toUserId === "actor-A").map((m) => m.id);
	for (const actor of [1, 2, 3, -1]) {
		const r = await call(
			request,
			"markRead",
			{ ids: [received[0]] },
			actor,
			"POST",
		);
		expect(r.ok).toBe(false);
	}
	// Mark-read only touches explicit received IDs; simultaneous later incoming message remains unread.
	const [marked, arriving] = await Promise.all([
		call(request, "markRead", { ids: received }, 0, "POST"),
		retrySend(request, 1, "actor-A", "Incoming during mark read"),
	]);
	expect(marked.ok ? "ok" : marked.error).toBe("ok");
	const incoming = value(arriving).message;
	expect(
		(
			await admin.getRow({
				databaseId,
				tableId: "messages",
				rowId: incoming.id,
			})
		).readAt,
	).toBeNull();
	const reread = value(await history(request));
	expect(reread.messages.find((m) => m.id === incoming.id)?.readAt).toBeNull();
	expect(
		(
			await admin.getRow({
				databaseId,
				tableId: "messages",
				rowId: received[0]!,
			})
		).readAt,
	).not.toBeNull();
});

test("idempotent races/retries and persistent sender quota", async ({
	request,
}) => {
	const requestId = crypto.randomUUID();
	const results = await Promise.all(
		Array.from({ length: 5 }, () =>
			retrySend(request, 0, "actor-B", "Exactly once", requestId),
		),
	);
	const messages = results.map((r) => value(r).message);
	expect(new Set(messages.map((m) => m.id)).size).toBe(1);
	const replay = value(
		await send(request, 0, "actor-B", "Exactly once", requestId),
	);
	expect(replay.message.id).toBe(messages[0]!.id);
	expect(
		await send(request, 0, "actor-B", "Different payload", requestId),
	).toEqual({ ok: false, error: "conflict" });
	const unique = await Promise.all(
		Array.from({ length: 4 }, (_, i) =>
			retrySend(request, 0, "actor-B", `Concurrent unique ${i}`),
		),
	);
	expect(new Set(unique.map((r) => value(r).message.id)).size).toBe(4);
	// C has not sent before; counts survive independent RPCs and consume only committed sends.
	if (Date.now() % 60_000 > 45_000)
		await new Promise((resolve) =>
			setTimeout(resolve, 60_000 - (Date.now() % 60_000) + 50),
		);
	const tokens = Array.from({ length: 19 }, () => crypto.randomUUID());
	for (let i = 0; i < 19; i++)
		value(await retrySend(request, 2, "actor-B", `Quota ${i}`, tokens[i]));
	const race = await Promise.all([
		retrySend(
			request,
			2,
			"actor-B",
			"Quota boundary B",
			crypto.randomUUID(),
			fixture.actors[2]!.secret,
		),
		retrySend(
			request,
			2,
			"actor-admin",
			"Quota boundary admin",
			crypto.randomUUID(),
			fixture.actors[2]!.secondarySecret,
		),
	]);
	expect(race.filter((r) => r.ok)).toHaveLength(1);
	expect(race.filter((r) => !r.ok)).toEqual([
		{ ok: false, error: "rateLimited" },
	]);
	expect(
		await send(
			request,
			2,
			"actor-B",
			"Over quota",
			crypto.randomUUID(),
			fixture.actors[2]!.secondarySecret,
		),
	).toEqual({ ok: false, error: "rateLimited" });
	expect((await send(request, 2, "actor-B", "Quota 0", tokens[0])).ok).toBe(
		true,
	);
	const quotas = await admin.listRows({
		databaseId,
		tableId: "message_limits",
	});
	const quota = quotas.rows.find((r) => r.senderId === "actor-C");
	expect(quota?.count).toBe(20);
	if (!quota) throw new Error("Quota absent");
	for (const actor of [-1, 0, 1, 2, 3]) {
		const db =
			actor < 0
				? new TablesDB(new Client().setEndpoint(endpoint).setProject(c.project))
				: sessionDB(actor);
		await expect(
			db.getRow({ databaseId, tableId: "message_limits", rowId: quota.$id }),
		).rejects.toMatchObject({ code: expect.any(Number) });
		const rows = await db.listRows({ databaseId, tableId: "message_limits" });
		expect(rows.rows).toEqual([]);
	}
	const committed = await admin.listRows({
		databaseId,
		tableId: "messages",
		queries: [Query.equal("fromUserId", "actor-C"), Query.limit(100)],
	});
	expect(committed.rows).toHaveLength(20);
	const loser = race[0]!.ok ? "Quota boundary admin" : "Quota boundary B";
	expect(committed.rows.some((r) => r.content === loser)).toBe(false);
	const conversations = await admin.listRows({
		databaseId,
		tableId: "message_conversations",
		queries: [Query.limit(100)],
	});
	for (const peer of ["actor-B", "actor-admin"]) {
		const rows = await admin.listRows({
			databaseId,
			tableId: "messages",
			queries: [
				Query.or([
					Query.and([
						Query.equal("fromUserId", "actor-C"),
						Query.equal("toUserId", peer),
					]),
					Query.and([
						Query.equal("fromUserId", peer),
						Query.equal("toUserId", "actor-C"),
					]),
				]),
				Query.orderDesc("createdAt"),
				Query.orderDesc("$id"),
				Query.limit(1),
			],
		});
		const pointer = conversations.rows.find(
			(r) =>
				[r.participantA, r.participantB].sort().join("|") ===
				["actor-C", peer].sort().join("|"),
		);
		expect(pointer?.latestId).toBe(rows.rows[0]?.$id);
	}
	// Replaying the same token after the recipient read must preserve the live read timestamp.
	value(
		await call(request, "markRead", { ids: [replay.message.id] }, 1, "POST"),
	);
	const readBefore = await admin.getRow({
		databaseId,
		tableId: "messages",
		rowId: replay.message.id,
	});
	const readReplay = value(
		await send(request, 0, "actor-B", "Exactly once", requestId),
	);
	expect(readReplay.message.readAt).toBe(
		new Date(readBefore.readAt).toISOString(),
	);
	expect(
		(
			await admin.getRow({
				databaseId,
				tableId: "messages",
				rowId: replay.message.id,
			})
		).readAt,
	).toBe(readBefore.readAt);
});

test.describe("delayed history network interception", () => {
	test.use({ serviceWorkers: "block" });

	test("marking as read does not abort older messages being loaded", async ({
		page,
		context,
		request,
	}) => {
		value(await retrySend(request, 1, "actor-A", "Unread before load more"));
		await context.addCookies([
			{
				name: "nfe-session-dev",
				value: fixture.actors[0]!.secret,
				url: origin,
			},
		]);
		const held = async (name: string) => {
			let release: () => void = () => {};
			let started: () => void = () => {};
			const hold = new Promise<void>((resolve) => {
				release = resolve;
			});
			const ready = new Promise<void>((resolve) => {
				started = resolve;
			});
			await page.route(`${await rpcURL(name)}*`, async (route) => {
				const response = await route.fetch();
				started();
				await hold;
				await route.fulfill({ response }).catch(() => {});
			});
			return { ready, release };
		};
		const read = await held("markRead");
		await page.goto("/fr/messages/actor-B");
		await read.ready;
		const history = await held("getMessageHistory");
		const before = await page.locator("[data-message-id]").count();
		await page.getByRole("button", { name: "Charger la suite" }).click();
		await history.ready;
		const marked = page.waitForResponse(`${await rpcURL("markRead")}*`);
		read.release();
		await marked;
		await page.waitForTimeout(500);
		history.release();
		await expect
			.poll(() => page.locator("[data-message-id]").count())
			.toBeGreaterThan(before);
	});

	test("FR/EN history reload, optimistic rollback and delayed SPA account switch", async ({
		page,
		context,
	}) => {
		await context.addCookies([
			{
				name: "nfe-session-dev",
				value: fixture.actors[0]!.secret,
				url: origin,
			},
		]);
		await page.goto("/fr/messages/actor-B");
		await expect(
			page.getByRole("heading", { name: "Messages", exact: true }),
		).toBeVisible();
		await expect(
			page.getByRole("button", { name: "Charger la suite" }),
		).toBeVisible();
		for (let pageNumber = 0; pageNumber < 3; pageNumber++) {
			const more = page.getByRole("button", { name: "Charger la suite" });
			if (!(await more.isVisible())) break;
			const before = await page.locator("[data-message-id]").count();
			await more.click();
			await expect
				.poll(() => page.locator("[data-message-id]").count())
				.toBeGreaterThan(before);
		}
		await expect(
			page.getByText("Imported history 0", { exact: true }),
		).toBeVisible();
		await page.reload();
		await expect(page.getByText("Exactly once", { exact: true })).toBeVisible();
		await page.goto("/en/messages/actor-C");
		await page.getByLabel("Your message").fill("Rollback denied opening");
		await page.getByRole("button", { name: "Send", exact: true }).click();
		await expect(page.getByRole("alert")).toContainText("not allowed");
		await expect(page.locator('[data-message-id^="pending-"]')).toHaveCount(0);
		await expect(page.getByLabel("Your message")).toHaveValue(
			"Rollback denied opening",
		);
		await page.goto("/en/messages/actor-B");
		await expect(page.getByText("Exactly once", { exact: true })).toBeVisible();
		// page.route cannot intercept GET requests owned by a service worker.
		// This context alone blocks registration; the production worker is unchanged.
		expect(
			await page.evaluate(() => navigator.serviceWorker.controller),
		).toBeNull();
		expect(context.serviceWorkers()).toHaveLength(0);
		let release: () => void = () => {};
		let intercepted: () => void = () => {};
		const ready = new Promise<void>((resolve) => {
				intercepted = resolve;
			}),
			hold = new Promise<void>((resolve) => {
				release = resolve;
			});
		await page.route(`${await rpcURL("getMessageHistory")}*`, async (route) => {
			const response = await route.fetch();
			intercepted();
			await hold;
			await route.fulfill({ response });
		});
		await page.evaluate(() => {
			(window as unknown as { messagingSpaMarker: string }).messagingSpaMarker =
				"preserved";
		});
		await page.getByRole("button", { name: "Refresh", exact: true }).click();
		await ready;
		// SPA sign-out and sign-in must clear queries while A's old RPC remains delayed.
		await page.getByRole("link", { name: "My space", exact: true }).click();
		await page.getByRole("button", { name: "Sign out", exact: true }).click();
		await page
			.getByLabel("Email address", { exact: true })
			.fill(fixture.actors[2]!.email);
		await page
			.getByLabel("Password", { exact: true })
			.fill(fixture.actors[2]!.password);
		await page.getByRole("button", { name: "Sign in", exact: true }).click();
		await page.waitForURL("**/en/profile");
		release();
		expect(
			await page.evaluate(
				() =>
					(window as unknown as { messagingSpaMarker: string })
						.messagingSpaMarker,
			),
		).toBe("preserved");
		await page.unrouteAll({ behavior: "wait" });
		await page
			.getByRole("navigation", { name: "Main navigation" })
			.getByRole("link", { name: "Messages", exact: true })
			.click();
		await expect(page.getByText("Exactly once", { exact: true })).toHaveCount(
			0,
		);
		await expect(
			page.getByText("Imported history 44", { exact: true }),
		).toHaveCount(0);
		await page.getByRole("link", { name: "actor-B", exact: true }).click();
		await expect(
			page.getByRole("heading", { name: "Messages", exact: true }),
		).toBeVisible();
		await expect(page.getByText("Exactly once", { exact: true })).toHaveCount(
			0,
		);
		await expect(
			page.getByText("Imported history 44", { exact: true }),
		).toHaveCount(0);
		noLeaks(await page.content());
	});
});

for (const outcome of ["success", "error"] as const)
	test(`delayed send ${outcome} cannot restore A data after SPA logout`, async ({
		page,
	}) => {
		await page.goto("/en/sign-in");
		await page
			.getByLabel("Email address", { exact: true })
			.fill(fixture.actors[0]!.email);
		await page
			.getByLabel("Password", { exact: true })
			.fill(fixture.actors[0]!.password);
		await page.getByRole("button", { name: "Sign in", exact: true }).click();
		await page.waitForURL("**/en/profile");
		await page.goto(
			`/en/messages/${outcome === "success" ? "actor-B" : "actor-C"}`,
		);
		await expect(
			page.getByRole("heading", { name: "Messages", exact: true }),
		).toBeVisible();
		let release: () => void = () => {};
		let intercepted: () => void = () => {};
		const ready = new Promise<void>((r) => {
				intercepted = r;
			}),
			hold = new Promise<void>((r) => {
				release = r;
			});
		const unique = `Delayed A send ${outcome} ${crypto.randomUUID()}`;
		await page.route(`${await rpcURL("sendMessage")}*`, async (route) => {
			const response = await route.fetch();
			const result = (
				fromCrossJSON(JSON.parse(await response.text()), {}) as {
					result: MessagingResult<unknown>;
				}
			).result;
			expect(result.ok).toBe(outcome === "success");
			if (!result.ok) expect(result.error).toBe("forbidden");
			intercepted();
			await hold;
			await route.fulfill({ response });
		});
		await page.evaluate(() => {
			(window as unknown as { messagingSpaMarker: string }).messagingSpaMarker =
				"preserved";
		});
		await page.getByLabel("Your message").fill(unique);
		await page.getByRole("button", { name: "Send", exact: true }).click();
		await ready;
		await page.getByRole("link", { name: "My space", exact: true }).click();
		await page.getByRole("button", { name: "Sign out", exact: true }).click();
		await page
			.getByLabel("Email address", { exact: true })
			.fill(fixture.actors[2]!.email);
		await page
			.getByLabel("Password", { exact: true })
			.fill(fixture.actors[2]!.password);
		await page.getByRole("button", { name: "Sign in", exact: true }).click();
		await page.waitForURL("**/en/profile");
		release();
		await page.unrouteAll({ behavior: "wait" });
		expect(
			await page.evaluate(
				() =>
					(window as unknown as { messagingSpaMarker: string })
						.messagingSpaMarker,
			),
		).toBe("preserved");
		await page
			.getByRole("navigation", { name: "Main navigation" })
			.getByRole("link", { name: "Messages", exact: true })
			.click();
		await page.getByRole("link", { name: "actor-B", exact: true }).click();
		await expect(
			page.getByRole("heading", { name: "Messages", exact: true }),
		).toBeVisible();
		await expect(page.getByText(unique, { exact: true })).toHaveCount(0);
		await expect(page.getByText("Exactly once", { exact: true })).toHaveCount(
			0,
		);
		await expect(page.locator('[data-message-id^="pending-"]')).toHaveCount(0);
		await expect(page.getByRole("alert")).toHaveCount(0);
		noLeaks(await page.content());
	});

test("legacy conversation links preserve recipient, preferred FR/EN and guest returnTo", async ({
	page,
	context,
}) => {
	for (const locale of ["fr", "en"] as const) {
		await context.clearCookies();
		await context.addCookies([
			{ name: "NEXT_LOCALE", value: locale, url: origin },
		]);
		await page.goto("/messages/imported.peer");
		await expect(page).toHaveURL(new RegExp(`/${locale}/sign-in\\?returnTo=`));
		expect(new URL(page.url()).searchParams.get("returnTo")).toBe(
			`/${locale}/messages/imported.peer`,
		);
		await context.addCookies([
			{
				name: "nfe-session-dev",
				value: fixture.actors[1]!.secondarySecret,
				url: origin,
			},
		]);
		await page.goto("/messages/actor-A");
		await expect(page).toHaveURL(`${origin}/${locale}/messages/actor-A`);
		await expect(
			page.getByRole("heading", { name: "Messages", exact: true }),
		).toBeVisible();
		await page.goto("/messages");
		await expect(page).toHaveURL(`${origin}/${locale}/messages`);
	}
});

test("conversation peer header opens the peer profile", async ({
	page,
	context,
}) => {
	await context.addCookies([
		{
			name: "nfe-session-dev",
			value: fixture.actors[1]!.secondarySecret,
			url: origin,
		},
	]);
	await page.goto("/fr/messages/actor-A");
	const peer = page.getByRole("link", { name: "actor-A", exact: true });
	await expect(peer).toHaveAttribute("href", "/fr/user/actor-A");
	await peer.click();
	await expect(page).toHaveURL(`${origin}/fr/user/actor-A`);
});

test.describe("live conversation updates", () => {
	test.use({ serviceWorkers: "block" });

	test("new messages and unread counts arrive without reload; hidden tabs stop polling", async ({
		page,
		request,
	}) => {
		// An earlier test signs out of the shared fixture session, so sign in afresh.
		await page.goto("/en/sign-in");
		await page
			.getByLabel("Email address", { exact: true })
			.fill(fixture.actors[0]!.email);
		await page
			.getByLabel("Password", { exact: true })
			.fill(fixture.actors[0]!.password);
		await page.getByRole("button", { name: "Sign in", exact: true }).click();
		await page.waitForURL("**/en/profile");
		await page.goto("/en/messages/actor-B");
		await expect(
			page.getByRole("heading", { name: "Messages", exact: true }),
		).toBeVisible();
		const arriving = `Live arrival ${crypto.randomUUID()}`;
		value(await retrySend(request, 1, "actor-A", arriving));
		await expect(page.getByText(arriving, { exact: true })).toBeVisible({
			timeout: 25_000,
		});

		await page
			.getByRole("link", { name: "Conversations", exact: true })
			.click();
		const row = page.locator("li").filter({
			has: page.getByRole("link", { name: "actor-B", exact: true }),
		});
		await expect(row).toContainText(arriving);
		const unread = row.getByText(/^\d+ unread$/);
		await expect(unread).toHaveCount(0);
		const next = `Live unread ${crypto.randomUUID()}`;
		value(await retrySend(request, 1, "actor-A", next));
		await expect(row).toContainText(next, { timeout: 25_000 });
		await expect(unread).toHaveText("1 unread");

		const conversations = await rpcURL("getConversations");
		let polls = 0;
		page.on("request", (r) => {
			if (r.url().startsWith(conversations)) polls++;
		});
		await page.evaluate(() => {
			Object.defineProperty(document, "visibilityState", {
				configurable: true,
				get: () => "hidden",
			});
			document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
		});
		await page.waitForLoadState("networkidle");
		polls = 0;
		await page.waitForTimeout(22_000);
		expect(polls).toBe(0);
		await page.evaluate(() => {
			Object.defineProperty(document, "visibilityState", {
				configurable: true,
				get: () => "visible",
			});
			document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
		});
		await expect.poll(() => polls, { timeout: 15_000 }).toBeGreaterThan(0);
		noLeaks(await page.content());
	});
});

test.describe("deleting messages and conversations", () => {
	test.use({ serviceWorkers: "block" });
	// Both shared primary sessions may be signed out by earlier tests.
	const secret = (actor: number) => fixture.actors[actor]!.secondarySecret;
	const read = async (
		request: APIRequestContext,
		actor: number,
		peerId: string,
	) =>
		value(
			await call<MessagePage>(
				request,
				"getMessageHistory",
				{ peerId, cursor: null },
				actor,
				"GET",
				false,
				secret(actor),
			),
		).messages;
	const conversation = async (
		request: APIRequestContext,
		actor: number,
		peerId: string,
	) => {
		let cursor: string | null = null;
		do {
			const page: ConversationPage = value(
				await call<ConversationPage>(
					request,
					"getConversations",
					{ cursor },
					actor,
					"GET",
					false,
					secret(actor),
				),
			);
			const found = page.conversations.find((c) => c.peer.id === peerId);
			if (found) return found;
			cursor = page.nextCursor;
		} while (cursor);
		return undefined;
	};
	const post = (
		request: APIRequestContext,
		name: string,
		data: unknown,
		actor: number,
		badOrigin = false,
	) =>
		call<{ ownerId: string }>(
			request,
			name,
			data,
			actor,
			"POST",
			badOrigin,
			actor < 0 ? undefined : secret(actor),
		);
	const say = async (
		request: APIRequestContext,
		actor: number,
		to: string,
		content: string,
	) =>
		value(
			await retrySend(
				request,
				actor,
				to,
				content,
				crypto.randomUUID(),
				secret(actor),
			),
		).message;

	test("only the sender deletes a message, for both participants", async ({
		request,
	}) => {
		const kept = await say(request, 1, "actor-A", "Kept message"),
			removed = await say(request, 1, "actor-A", "Removed message");
		for (const actor of [0, 2, 3, -1])
			expect(
				await post(request, "deleteMessage", { id: removed.id }, actor),
			).toEqual({
				ok: false,
				error: actor < 0 ? "unauthorized" : "forbidden",
			});
		expect(
			await post(request, "deleteMessage", { id: removed.id }, 1, true),
		).toEqual({ ok: false, error: "origin" });
		expect((await read(request, 0, "actor-B"))[0]?.id).toBe(removed.id);
		value(await post(request, "deleteMessage", { id: removed.id }, 1));
		for (const [actor, peer] of [
			[0, "actor-B"],
			[1, "actor-A"],
		] as const) {
			const messages = await read(request, actor, peer);
			expect(messages.some((m) => m.id === removed.id)).toBe(false);
			expect(messages[0]?.id).toBe(kept.id);
			expect((await conversation(request, actor, peer))?.latest.id).toBe(
				kept.id,
			);
		}
		await expect(
			admin.getRow({ databaseId, tableId: "messages", rowId: removed.id }),
		).rejects.toMatchObject({ code: 404 });
	});

	test("deleting the only message removes the conversation", async ({
		request,
	}) => {
		const before = await conversation(request, 0, "peer-3");
		expect(before).toBeDefined();
		await admin.updateRow({
			databaseId,
			tableId: "messages",
			rowId: before!.latest.id,
			data: { fromUserId: "actor-A", toUserId: "peer-3" },
		});
		value(await post(request, "deleteMessage", { id: before!.latest.id }, 0));
		expect(await conversation(request, 0, "peer-3")).toBeUndefined();
		await expect(
			admin.getRow({
				databaseId,
				tableId: "message_conversations",
				rowId: before!.id,
			}),
		).rejects.toMatchObject({ code: 404 });
	});

	test("clearing hides seen messages for the owner only", async ({
		request,
	}) => {
		const seen = await say(request, 1, "actor-A", "Seen before clearing"),
			unseen = await say(request, 1, "actor-A", "Arrived while confirming");
		const peerBefore = await read(request, 1, "actor-A");
		const clear = (through: string, actor = 0, badOrigin = false) =>
			post(
				request,
				"clearConversation",
				{ peerId: "actor-B", through },
				actor,
				badOrigin,
			);
		expect(await clear(seen.createdAt, -1)).toEqual({
			ok: false,
			error: "unauthorized",
		});
		expect(await clear(seen.createdAt, 0, true)).toEqual({
			ok: false,
			error: "origin",
		});
		expect(await clear(seen.createdAt, 3)).toEqual({
			ok: false,
			error: "forbidden",
		});
		value(await clear(seen.createdAt));
		expect((await read(request, 0, "actor-B")).map((m) => m.id)).toEqual([
			unseen.id,
		]);
		expect((await conversation(request, 0, "actor-B"))?.unread).toBe(1);

		// A date in the future never hides a message that does not exist yet.
		value(await clear("2999-01-01T00:00:00.000Z"));
		expect(await read(request, 0, "actor-B")).toEqual([]);
		expect(await conversation(request, 0, "actor-B")).toBeUndefined();
		// An older date never brings history back.
		value(await clear(seen.createdAt));
		expect(await read(request, 0, "actor-B")).toEqual([]);
		expect(await read(request, 1, "actor-A")).toEqual(peerBefore);
		expect((await conversation(request, 1, "actor-A"))?.latest.id).toBe(
			unseen.id,
		);

		const marker = await admin.listRows({
			databaseId,
			tableId: "message_clears",
			queries: [Query.equal("ownerId", "actor-A")],
		});
		expect(marker.rows).toHaveLength(1);
		const peerDB = new TablesDB(
			new Client()
				.setEndpoint(endpoint)
				.setProject(c.project)
				.setSession(secret(1)),
		);
		expect(
			(await peerDB.listRows({ databaseId, tableId: "message_clears" })).rows,
		).toHaveLength(0);

		const back = await say(request, 1, "actor-A", "Back after clearing");
		expect((await read(request, 0, "actor-B")).map((m) => m.id)).toEqual([
			back.id,
		]);
		const row = await conversation(request, 0, "actor-B");
		expect(row?.latest.id).toBe(back.id);
		expect(row?.unread).toBe(1);
	});

	test("both deletions ask for confirmation and update the page", async ({
		page,
		context,
		request,
	}) => {
		await context.addCookies([
			{ name: "nfe-session-dev", value: secret(1), url: origin },
		]);
		const content = `Delete me ${crypto.randomUUID()}`,
			message = await say(request, 1, "actor-A", content);
		await page.goto("/fr/messages/actor-A");
		const bubble = page.locator(`[data-message-id="${message.id}"]`);
		await expect(bubble).toBeVisible();
		await bubble.getByRole("button", { name: "Supprimer ce message" }).click();
		await bubble.getByRole("button", { name: "Annuler" }).click();
		await expect(bubble).toBeVisible();
		await bubble.getByRole("button", { name: "Supprimer ce message" }).click();
		if (process.env.NFE_SHOTS)
			await page.screenshot({ path: `${process.env.NFE_SHOTS}/message.png` });
		await bubble
			.getByRole("button", { name: "Supprimer", exact: true })
			.click();
		await expect(bubble).toHaveCount(0);

		await page.goto("/fr/messages");
		const remove = page.getByRole("button", {
			name: "Supprimer la conversation avec actor-A",
			exact: true,
		});
		await remove.click();
		await expect(page).toHaveURL(`${origin}/fr/messages`);
		if (process.env.NFE_SHOTS)
			await page.screenshot({
				path: `${process.env.NFE_SHOTS}/conversation.png`,
			});
		await page.getByRole("button", { name: "Supprimer", exact: true }).click();
		await expect(remove).toHaveCount(0);
		await page.reload();
		await expect(
			page.getByRole("heading", { name: "Conversations", exact: true }),
		).toBeVisible();
		await expect(remove).toHaveCount(0);
		expect(await conversation(request, 0, "actor-B")).toBeDefined();
	});

	// Last: drops the table, as on a server where the schema is not applied yet.
	test("without the clears table only clearing fails", async ({ request }) => {
		const message = await say(request, 1, "actor-A", "Before the schema");
		await admin.deleteTable({ databaseId, tableId: "message_clears" });
		expect((await conversation(request, 0, "actor-B"))?.latest.id).toBe(
			message.id,
		);
		expect((await read(request, 0, "actor-B"))[0]?.id).toBe(message.id);
		expect(
			(
				await post(
					request,
					"clearConversation",
					{ peerId: "actor-B", through: message.createdAt },
					0,
				)
			).ok,
		).toBe(false);
		value(await post(request, "deleteMessage", { id: message.id }, 1));
		expect(
			(await read(request, 0, "actor-B")).some((m) => m.id === message.id),
		).toBe(false);
	});
});
