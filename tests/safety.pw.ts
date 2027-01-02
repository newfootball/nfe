import { readdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
	type APIRequestContext,
	type BrowserContext,
	expect,
	type Page,
	test,
} from "@playwright/test";
import { Client, Query, TablesDB } from "node-appwrite";
import { fromCrossJSON, fromJSON, toJSON } from "seroval";
import { suiteOrigin } from "../scripts/e2e-suites";
import { localStacks } from "../scripts/local-stacks";
import type { Credentials } from "../scripts/safety-bootstrap";
import type { Fixture } from "../scripts/safety-fixtures";

// Run only by scripts/safety-proof.ts, against its own synthetic stack.
if (process.env.NFE_SAFETY_SYNTHETIC !== "1")
	throw new Error("Dedicated safety proof required");
const consumerToken = process.env.NFE_SAFETY_CONSUMER_TOKEN;
const store = process.env.NFE_SAFETY_S3_STORE;
if (!consumerToken || !store) throw new Error("Safety proof runner required");

test.describe.configure({ mode: "serial" });

const { endpoint, state } = localStacks.safety;
const origin = suiteOrigin("safety");
const databaseId = "safety-proof";
const credentials = JSON.parse(
	await readFile(`${state}/credentials.json`, "utf8"),
) as Credentials;
const fixture = JSON.parse(
	await readFile(`${state}/fixture.json`, "utf8"),
) as Fixture;
const actor = (id: string) => {
	const found = fixture.actors.find((a) => a.id === `safety-${id}`);
	if (!found) throw new Error(`Missing ${id} fixture`);
	return found;
};
const [alice, bob, carol, dave, admin] = [
	"alice",
	"bob",
	"carol",
	"dave",
	"admin",
].map(actor) as [
	Fixture["actors"][number],
	Fixture["actors"][number],
	Fixture["actors"][number],
	Fixture["actors"][number],
	Fixture["actors"][number],
];
const db = new TablesDB(
	new Client()
		.setEndpoint(endpoint)
		.setProject(credentials.project)
		.setKey(credentials.proofKey),
);

const rpcNames = [
	"setBlocked",
	"reportContent",
	"setFollowing",
	"getFollowState",
	"sendMessage",
	"getMessageHistory",
	"addComment",
	"getComments",
	"getPublicProfile",
	"requestAccountExport",
	"accountExportStatus",
	"deleteOwnAccount",
	"deleteMessage",
	"clearConversation",
	"allocateAsset",
] as const;
const rpcIds = new Map<string, string>();
const assets = `${dirname(fileURLToPath(import.meta.url))}/../dist/server/assets`;
for (const file of await readdir(assets)) {
	if (!file.endsWith(".js")) continue;
	const code = await readFile(`${assets}/${file}`, "utf8");
	for (const name of rpcNames) {
		const start = code.indexOf(`var ${name} = createServerFn(`);
		if (start < 0) continue;
		const match = code.slice(start).match(/createSsrRpc\("([a-f0-9]+)"/);
		if (match?.[1]) rpcIds.set(name, match[1]);
	}
}

type Result<T = unknown> = { ok: boolean; value?: T; error?: string };
async function call<T = unknown>(
	request: APIRequestContext,
	name: (typeof rpcNames)[number],
	data: unknown,
	secret: string,
	get = false,
): Promise<Result<T>> {
	const id = rpcIds.get(name);
	if (!id) throw new Error(`Missing RPC ${name}`);
	const url = new URL(`${origin}/_serverFn/${id}`);
	if (get) url.searchParams.set("payload", JSON.stringify(toJSON({ data })));
	const response = await request.fetch(url.toString(), {
		method: get ? "GET" : "POST",
		headers: {
			"x-tsr-serverfn": "true",
			"content-type": "application/json",
			accept: "application/json",
			origin,
			"sec-fetch-site": "same-origin",
			cookie: `nfe-session-dev=${encodeURIComponent(secret)}`,
		},
		...(get ? {} : { data: JSON.stringify(toJSON({ data })) }),
	});
	expect(response.headers()["cache-control"]).toBe("private, no-store");
	const envelope = fromCrossJSON(JSON.parse(await response.text()), {}) as {
		result: Result<T>;
		error?: unknown;
	};
	expect(envelope.error).toBeUndefined();
	return envelope.result;
}
const block = async (
	request: APIRequestContext,
	by: { secret: string },
	id: string,
	blocked: boolean,
) =>
	expect(
		(await call(request, "setBlocked", { id, blocked }, by.secret)).ok,
	).toBe(true);
const report = (
	request: APIRequestContext,
	by: { secret: string },
	targetType: "USER" | "COMMENT" | "MESSAGE",
	targetId: string,
) =>
	call<{ created: boolean; limited: boolean }>(
		request,
		"reportContent",
		{ targetType, targetId, reason: "SPAM", details: "Synthetic report" },
		by.secret,
	);
async function signIn(context: BrowserContext, who: { secret: string }) {
	await context.clearCookies();
	await context.addCookies([
		{
			name: "nfe-session-dev",
			value: who.secret,
			url: origin,
			httpOnly: true,
			sameSite: "Lax",
		},
	]);
}
async function consume(request: APIRequestContext) {
	const response = await request.post(`${origin}/internal/consume`, {
		headers: { "x-nfe-internal": consumerToken as string },
	});
	expect(response.status()).toBe(200);
}
async function openComments(page: Page, postId: string) {
	await page.goto(`/en/post/${postId}`);
	await expect(
		page.getByRole("button", { name: "Comments", exact: true }),
	).toHaveAttribute("aria-expanded", "true");
}
async function rows(tableId: string, ...queries: string[]) {
	return (
		await db.listRows({
			databaseId,
			tableId,
			queries: [...queries, Query.limit(100)],
			total: false,
		})
	).rows;
}

type Stored = { key: string; versionId: string; body: string }[];
const stored = async (assetId: string) =>
	(
		JSON.parse(await readFile(store, "utf8").catch(() => "[]")) as Stored
	).filter((v) => v.key.endsWith(`/${assetId}`));
// A validated upload, as finalization leaves it. The upload itself and its
// ffmpeg validation belong to the media suite.
async function readyImage(
	owner: { id: string },
	{
		id = crypto.randomUUID() as string,
		sha256 = "a".repeat(64),
		byteSize = 64,
		kind = "message",
	} = {},
) {
	const at = new Date().toISOString(),
		versionId = crypto.randomUUID(),
		objectKey = `safety-proof/${owner.id}/${id}`;
	await db.createRow({
		databaseId,
		tableId: "media_assets",
		rowId: id,
		data: {
			ownerId: owner.id,
			kind,
			state: "READY",
			provider: "B2",
			bucket: "synthetic",
			objectKey,
			versionId,
			byteSize,
			sha256,
			mimetype: "image/webp",
			metadataJson: JSON.stringify({ width: 320, height: 240, codec: "webp" }),
			createdAt: at,
			updatedAt: at,
		},
	});
	const objects = JSON.parse(
		await readFile(store as string, "utf8").catch(() => "[]"),
	) as Stored;
	objects.push({ key: objectKey, versionId, body: "synthetic" });
	await writeFile(store as string, JSON.stringify(objects), { mode: 0o600 });
	return id;
}
const born = (who: { id: string }, birthday: string | null) =>
	db.updateRow({
		databaseId,
		tableId: "private_profiles",
		rowId: who.id,
		data: { birthday },
	});
// Writing first takes a follow between the two accounts.
const follow = async (
	request: APIRequestContext,
	by: { secret: string },
	target: { id: string },
) =>
	expect(
		(
			await call(
				request,
				"setFollowing",
				{ id: target.id, following: true },
				by.secret,
			)
		).ok,
	).toBe(true);
const sendImage = (
	request: APIRequestContext,
	from: { secret: string },
	to: { id: string },
	imageId: string,
	content = "",
) =>
	call<{ message: { id: string; image: unknown } }>(
		request,
		"sendMessage",
		{ toUserId: to.id, content, requestId: crypto.randomUUID(), imageId },
		from.secret,
	);
async function imageStatus(
	request: APIRequestContext,
	assetId: string,
	who?: { secret: string },
) {
	const response = await request.get(`${origin}/media/${assetId}`, {
		maxRedirects: 0,
		headers: who
			? { cookie: `nfe-session-dev=${encodeURIComponent(who.secret)}` }
			: {},
	});
	expect(response.headers()["cache-control"]).toBe("private, no-store");
	return response.status();
}

// The signed address leads nowhere here: keep the access check, draw a picture.
// Callers unroute before they end: a picture may still be loading.
async function servePictures(page: Page) {
	const body = await readFile("public/logo-mark.png");
	await page.route("**/media/*", async (route) => {
		const response = await route.fetch({ maxRedirects: 0 });
		if (response.status() !== 307) return route.fulfill({ response });
		await route.fulfill({ status: 200, contentType: "image/png", body });
	});
}
const bobComment = "Bob comment on Carol's post";

test.beforeAll(async ({ request }) => {
	for (const [author, post, content] of [
		[bob, "safety-carol-post", bobComment],
		[carol, "safety-carol-post", "Carol comment on her own post"],
	] as const)
		expect(
			(
				await call(
					request,
					"addComment",
					{ id: post, requestId: crypto.randomUUID(), content },
					author.secret,
				)
			).ok,
		).toBe(true);
});

test("block from a profile hides posts, comments and messages until unblocked", async ({
	page,
	context,
	request,
}) => {
	await signIn(context, alice);
	const expectVisible = async (visible: boolean) => {
		await page.goto(`/en/user/${bob.id}`);
		await expect(page.getByText("Post by bob")).toHaveCount(visible ? 1 : 0);
		await openComments(page, "safety-carol-post");
		await expect(
			page.locator("article[data-comment-id]", { hasText: bobComment }),
		).toHaveCount(visible ? 1 : 0);
		await expect(
			page.locator("article[data-comment-id]", {
				hasText: "Carol comment on her own post",
			}),
		).toHaveCount(1);
		await page.goto("/en/messages");
		await expect(
			page.getByRole("link", { name: "Safety bob", exact: true }),
		).toHaveCount(visible ? 1 : 0);
		const history = await call(
			request,
			"getMessageHistory",
			{ peerId: bob.id, q: "", cursor: null, limit: 20 },
			alice.secret,
			true,
		);
		expect(history.ok).toBe(visible);
		if (!visible) expect(history.error).toBe("forbidden");
	};
	await expectVisible(true);
	await page.goto(`/en/messages/${bob.id}`);
	await expect(page.getByText("Hello Alice from Bob")).toBeVisible();

	await page.goto(`/en/user/${bob.id}`);
	await page.getByRole("button", { name: "Block", exact: true }).click();
	await expect(
		page.getByText(/^This account will no longer be able to follow you/),
	).toBeVisible();
	await page.getByRole("button", { name: "Block", exact: true }).click();
	await expect(page.getByText("You blocked this account.")).toBeVisible();
	await expect(
		rows("blocks", Query.equal("blockerId", alice.id)),
	).resolves.toHaveLength(1);
	await expectVisible(false);

	await page.goto(`/en/user/${bob.id}`);
	await page.getByRole("button", { name: "Unblock", exact: true }).click();
	await expect(
		page.getByRole("button", { name: "Block", exact: true }),
	).toBeVisible();
	await expect(
		rows("blocks", Query.equal("blockerId", alice.id)),
	).resolves.toHaveLength(0);
	await expectVisible(true);
});

test("a blocked account cannot follow, message or comment on the blocker", async ({
	request,
}) => {
	expect(
		(
			await call(
				request,
				"setFollowing",
				{ id: alice.id, following: true },
				bob.secret,
			)
		).ok,
	).toBe(true);
	await block(request, alice, bob.id, true);
	// The block removed the existing follow edge and hides the blocker.
	expect(
		await call(request, "getFollowState", { id: alice.id }, bob.secret, true),
	).toMatchObject({ ok: false, error: "forbidden" });
	await expect(
		rows(
			"follows",
			Query.equal("followerId", bob.id),
			Query.equal("followingId", alice.id),
		),
	).resolves.toHaveLength(0);
	for (const [name, data] of [
		["setFollowing", { id: alice.id, following: true }],
		[
			"sendMessage",
			{
				toUserId: alice.id,
				content: "Blocked message",
				requestId: crypto.randomUUID(),
			},
		],
		[
			"addComment",
			{
				id: "safety-alice-post",
				requestId: crypto.randomUUID(),
				content: "Blocked comment",
			},
		],
	] as const) {
		const result = await call(request, name, data, bob.secret);
		expect(result, name).toMatchObject({ ok: false, error: "forbidden" });
	}
	const profile = await call(
		request,
		"getPublicProfile",
		{ id: alice.id },
		bob.secret,
		true,
	);
	expect(profile).toMatchObject({ ok: true, value: null });
	await expect(
		rows("messages", Query.equal("content", "Blocked message")),
	).resolves.toHaveLength(0);
	await expect(
		rows("comments", Query.equal("content", "Blocked comment")),
	).resolves.toHaveLength(0);

	await block(request, alice, bob.id, false);
	expect(
		(
			await call(
				request,
				"setFollowing",
				{ id: alice.id, following: true },
				bob.secret,
			)
		).ok,
	).toBe(true);
	expect(
		(
			await call(
				request,
				"setFollowing",
				{ id: alice.id, following: false },
				bob.secret,
			)
		).ok,
	).toBe(true);
});

test("reports on a user, a comment and a message reach the admin queue once", async ({
	page,
	context,
	request,
}) => {
	const comments = await call<{ comments: { id: string; content: string }[] }>(
		request,
		"getComments",
		{ id: "safety-carol-post", cursor: null },
		carol.secret,
		true,
	);
	const commentId = comments.value?.comments.find(
		(c) => c.content === bobComment,
	)?.id;
	if (!commentId) throw new Error("Bob comment missing");
	const messageId = "bob.carol";
	await signIn(context, carol);
	const submit = async (testId: string, expected: string) => {
		const form = page.getByTestId(testId);
		await form.getByRole("button", { name: /^Report this/ }).click();
		await form.getByLabel("Details (optional)").fill("Synthetic UI report");
		await form.getByRole("button", { name: "Spam", exact: true }).click();
		await expect(form.getByRole("status")).toHaveText(expected);
	};

	await page.goto(`/en/user/${bob.id}`);
	await submit("report-user", "Report recorded");
	await openComments(page, "safety-carol-post");
	await page
		.locator(`article[data-comment-id="${commentId}"]`)
		.getByTestId("report-comment")
		.getByRole("button", { name: "Report this comment" })
		.click();
	const commentForm = page
		.locator(`article[data-comment-id="${commentId}"]`)
		.getByTestId("report-comment");
	await commentForm.getByRole("button", { name: "Spam", exact: true }).click();
	await expect(commentForm.getByRole("status")).toHaveText("Report recorded");
	await page.goto(`/en/messages/${bob.id}`);
	const messageForm = page
		.locator(`li[data-message-id="${messageId}"]`)
		.getByTestId("report-message");
	await messageForm
		.getByRole("button", { name: "Report this message" })
		.click();
	await messageForm.getByRole("button", { name: "Spam", exact: true }).click();
	await expect(messageForm.getByRole("status")).toHaveText("Report recorded");

	// Duplicates are refused, through the API and through the UI.
	for (const [type, id] of [
		["USER", bob.id],
		["COMMENT", commentId],
		["MESSAGE", messageId],
	] as const)
		expect(await report(request, carol, type, id)).toMatchObject({
			ok: true,
			value: { created: false, limited: false },
		});
	await page.goto(`/en/user/${bob.id}`);
	await submit("report-user", "You have already reported this content");
	const stored = await rows(
		"content_reports",
		Query.equal("userId", carol.id),
		Query.equal("targetUserId", bob.id),
	);
	expect(stored.map((r) => `${r.targetType} ${r.targetId}`).sort()).toEqual(
		[`COMMENT ${commentId}`, `MESSAGE ${messageId}`, `USER ${bob.id}`].sort(),
	);
	expect(stored.every((r) => r.status === "PENDING")).toBe(true);
	// A user cannot report their own content.
	expect(await report(request, bob, "MESSAGE", messageId)).toMatchObject({
		ok: false,
		error: "forbidden",
	});

	await signIn(context, admin);
	await page.goto(`/en/admin?kind=content&q=${bob.id}`);
	for (const line of [
		`USER ${bob.id} · ${bob.id} · ${carol.id}`,
		`COMMENT ${commentId} · ${bob.id} · ${carol.id}`,
		`MESSAGE ${messageId} · ${bob.id} · ${carol.id}`,
	])
		await expect(page.getByText(line, { exact: true })).toBeVisible();
});

test("message images stay between two adults", async ({ request }) => {
	await follow(request, carol, alice);
	const first = await readyImage(alice);
	// No birth date, then a minor recipient: refused, nothing is stored.
	expect(await sendImage(request, alice, carol, first)).toMatchObject({
		ok: false,
		error: "forbidden",
	});
	await born(alice, "1990-05-01T00:00:00.000+00:00");
	await born(carol, "2015-05-01T00:00:00.000+00:00");
	expect((await sendImage(request, alice, carol, first)).ok).toBe(false);
	await born(carol, "1991-05-01T00:00:00.000+00:00");

	// Another member's upload and an upload of another kind are refused too.
	for (const foreign of [
		await readyImage(carol),
		await readyImage(alice, { kind: "avatar" }),
	])
		expect((await sendImage(request, alice, carol, foreign)).ok).toBe(false);
	await expect(rows("message_images")).resolves.toHaveLength(0);

	const sent = await sendImage(request, alice, carol, first);
	expect(sent.value?.message.image).toEqual({
		id: first,
		width: 320,
		height: 240,
	});
	// One upload serves one message.
	expect((await sendImage(request, alice, carol, first)).ok).toBe(false);
	expect(await imageStatus(request, first, alice)).toBe(307);
	expect(await imageStatus(request, first, carol)).toBe(307);
	expect(await imageStatus(request, first, bob)).toBe(404);
	expect(await imageStatus(request, first, admin)).toBe(404);
	expect(await imageStatus(request, first)).toBe(404);

	await block(request, carol, alice.id, true);
	expect(await imageStatus(request, first, alice)).toBe(404);
	expect(await imageStatus(request, first, carol)).toBe(404);
	await block(request, carol, alice.id, false);
	await born(carol, "2015-05-01T00:00:00.000+00:00");
	expect(await imageStatus(request, first, carol)).toBe(404);
	await born(carol, "1991-05-01T00:00:00.000+00:00");
	expect(await imageStatus(request, first, carol)).toBe(307);

	const messageId = String(sent.value?.message.id);
	expect(
		(await call(request, "deleteMessage", { id: messageId }, alice.secret)).ok,
	).toBe(true);
	expect(await imageStatus(request, first, carol)).toBe(404);
	await expect(
		rows("message_images", Query.equal("assetId", first)),
	).resolves.toHaveLength(0);
	await expect.poll(async () => (await stored(first)).length).toBe(0);
});

test("a reported image is reviewed, kept for the review, then removed", async ({
	page,
	context,
	request,
}) => {
	await follow(request, carol, alice);
	const [shown, deleted, kept] = [
		await readyImage(alice),
		await readyImage(alice),
		await readyImage(alice),
	];
	const ids: string[] = [];
	for (const assetId of [shown, deleted, kept]) {
		const sent = await sendImage(request, alice, carol, assetId);
		const id = String(sent.value?.message.id);
		ids.push(id);
		expect((await report(request, carol, "MESSAGE", id)).value).toMatchObject({
			created: true,
		});
		expect(await imageStatus(request, assetId, admin)).toBe(307);
		expect(await imageStatus(request, assetId, bob)).toBe(404);
	}
	// Deleting the message does not destroy what a moderator has to judge.
	expect(
		(await call(request, "deleteMessage", { id: ids[1] }, alice.secret)).ok,
	).toBe(true);
	expect(await imageStatus(request, deleted, carol)).toBe(404);
	expect(await imageStatus(request, deleted, admin)).toBe(307);
	expect(await stored(deleted)).toHaveLength(1);

	await signIn(context, admin);
	await servePictures(page);
	await page.goto(`/en/admin?kind=content&q=${alice.id}`);
	const pictures = page.getByAltText("Reported image");
	await expect(pictures).toHaveCount(3);
	const open = (id: string) =>
		page.getByRole("article").filter({ hasText: `MESSAGE ${id}` });
	await open(ids[0] as string)
		.getByRole("button", { name: "Delete the image", exact: true })
		.click();
	await expect.poll(async () => (await stored(shown)).length).toBe(0);
	expect(await imageStatus(request, shown, carol)).toBe(404);
	await expect(
		rows("messages", Query.equal("$id", ids[0] as string)),
	).resolves.toHaveLength(1);
	await open(ids[1] as string)
		.getByRole("button", { name: "Dismiss report", exact: true })
		.click();
	await expect.poll(async () => (await stored(deleted)).length).toBe(0);
	// A dismissed report leaves the picture to its two participants only.
	await open(ids[2] as string)
		.getByRole("button", { name: "Dismiss report", exact: true })
		.click();
	await expect.poll(() => imageStatus(request, kept, admin)).toBe(404);
	expect(await imageStatus(request, kept, carol)).toBe(307);
	await expect(rows("message_images")).resolves.toHaveLength(1);

	await signIn(context, carol);
	await page.goto(`/en/messages/${alice.id}`);
	await expect(page.locator(`li[data-message-id="${ids[0]}"]`)).toContainText(
		"Image unavailable",
	);
	await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("an image is attached and sent from the conversation", async ({
	page,
	context,
	request,
}) => {
	await signIn(context, bob);
	await page.goto(`/en/messages/${carol.id}`);
	const send = page.getByRole("button", { name: "Send", exact: true });
	await expect(send).toBeVisible();
	await expect(page.getByRole("button", { name: "Add an image" })).toHaveCount(
		0,
	);
	await born(bob, "1992-05-01T00:00:00.000+00:00");
	await servePictures(page);
	let uploaded = "";
	await page.route(
		`**/_serverFn/${rpcIds.get("allocateAsset")}*`,
		async (r) => {
			const { data } = fromJSON(JSON.parse(r.request().postData() ?? "")) as {
				data: { requestId: string; sha256: string; byteSize: number };
			};
			uploaded = await readyImage(bob, { ...data, id: data.requestId });
			await r.continue();
		},
	);
	await page.goto(`/en/messages/${carol.id}`);
	const pick = async () => {
		const chooser = page.waitForEvent("filechooser");
		await page.getByRole("button", { name: "Add an image" }).click();
		await (await chooser).setFiles("public/logo-mark.png");
	};
	await expect(
		page.getByRole("button", { name: "Add an image" }),
	).toBeEnabled();
	await pick();
	await expect(page.getByAltText("Preview of the image to send")).toBeVisible();
	await expect(send).toBeEnabled();
	await page.getByRole("button", { name: "Remove the image" }).click();
	await expect(page.getByAltText("Preview of the image to send")).toHaveCount(
		0,
	);
	await expect(send).toBeDisabled();
	await pick();
	await expect(send).toBeEnabled();
	await send.click();
	await expect(page.getByAltText("Image you sent")).toBeVisible();
	await expect(page.getByAltText("Preview of the image to send")).toHaveCount(
		0,
	);
	await expect(
		rows("message_images", Query.equal("assetId", uploaded)),
	).resolves.toHaveLength(1);
	await page.goto("/en/messages");
	await expect(page.getByText("You : Image", { exact: true })).toBeVisible();

	// Clearing the conversation hides the image from that side only.
	expect(
		(
			await call(
				request,
				"clearConversation",
				{ peerId: bob.id, through: new Date().toISOString() },
				carol.secret,
			)
		).ok,
	).toBe(true);
	expect(await imageStatus(request, uploaded, carol)).toBe(404);
	expect(await imageStatus(request, uploaded, bob)).toBe(307);
	await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("account export and deletion cover the account's blocks and reports", async ({
	request,
}) => {
	await born(dave, "1993-05-01T00:00:00.000+00:00");
	await follow(request, dave, carol);
	const daveImage = await readyImage(dave);
	expect(
		(await sendImage(request, dave, carol, daveImage, "With image")).ok,
	).toBe(true);
	await block(request, dave, carol.id, true);
	await block(request, alice, dave.id, true);
	expect((await report(request, dave, "USER", carol.id)).value).toMatchObject({
		created: true,
	});
	expect((await report(request, carol, "USER", dave.id)).value).toMatchObject({
		created: true,
	});

	expect(
		(await call(request, "requestAccountExport", {}, dave.secret)).ok,
	).toBe(true);
	let exportId: string | null = null;
	for (let i = 0; i < 20 && !exportId; i++) {
		await consume(request);
		const status = await call<{ state: string; id: string | null }>(
			request,
			"accountExportStatus",
			undefined,
			dave.secret,
			true,
		);
		expect(status.ok).toBe(true);
		expect(status.value?.state).not.toBe("FAILED");
		if (status.value?.state === "READY") exportId = status.value.id;
	}
	if (!exportId) throw new Error("Export never became ready");
	const key = `safety-proof/exports/${exportId}.json`;
	const versions = (JSON.parse(await readFile(store, "utf8")) as Stored).filter(
		(v) => v.key === key,
	);
	expect(versions).toHaveLength(1);
	const document = JSON.parse(versions[0]?.body ?? "{}") as {
		blocks: { blockedId: string }[];
		reports: Record<string, unknown>[];
	};
	expect(versions[0]?.body).toContain(`/media/${daveImage}`);
	expect(document.blocks.map((b) => b.blockedId)).toEqual([carol.id]);
	expect(document.reports).toHaveLength(1);
	expect(document.reports[0]).toMatchObject({
		targetType: "USER",
		targetId: carol.id,
		reason: "SPAM",
		status: "PENDING",
	});
	expect(document.reports[0]).not.toHaveProperty("excerpt");
	expect(JSON.stringify(document)).not.toContain(alice.id);

	const [daveReport] = await rows(
		"content_reports",
		Query.equal("userId", dave.id),
	);
	if (!daveReport) throw new Error("Dave report missing");
	expect(
		(
			await call(
				request,
				"deleteOwnAccount",
				{
					requestId: crypto.randomUUID(),
					confirmation: "DELETE_ALL_SENT_RECEIVED",
					password: dave.password,
				},
				dave.secret,
			)
		).ok,
	).toBe(true);
	const anchor = await db.getRow({
		databaseId,
		tableId: "account_lifecycle_anchors",
		rowId: dave.id,
	});
	const operationId = String(anchor.operationId);
	let phase = "";
	for (let i = 0; i < 90 && phase !== "DONE"; i++) {
		await consume(request);
		phase = String(
			(
				await db.getRow({
					databaseId,
					tableId: "account_lifecycle_operations",
					rowId: operationId,
				})
			).phase,
		);
		expect(phase).not.toBe("BLOCKED");
		if (phase !== "DONE") await new Promise((r) => setTimeout(r, 500));
	}
	expect(phase).toBe("DONE");

	for (const field of ["blockerId", "blockedId"])
		await expect(
			rows("blocks", Query.equal(field, dave.id)),
		).resolves.toHaveLength(0);
	await expect(
		rows("content_reports", Query.equal("targetUserId", dave.id)),
	).resolves.toHaveLength(0);
	await expect(
		rows("content_reports", Query.equal("userId", dave.id)),
	).resolves.toHaveLength(0);
	await expect(
		rows("message_images", Query.equal("assetId", daveImage)),
	).resolves.toHaveLength(0);
	expect(await stored(daveImage)).toHaveLength(0);
	// The deleted account's own report stays for moderation, anonymized.
	const kept = await db.getRow({
		databaseId,
		tableId: "content_reports",
		rowId: daveReport.$id,
	});
	expect(kept).toMatchObject({ targetUserId: carol.id, userId: null });
	await expect(
		rows("account_data_exports", Query.equal("ownerId", dave.id)),
	).resolves.toHaveLength(0);
	expect(
		(JSON.parse(await readFile(store, "utf8")) as Stored).filter(
			(v) => v.key === key,
		),
	).toHaveLength(0);
});
test("an owner edits from the post page and archives from their own list", async ({
	page,
	context,
}) => {
	const id = "safety-carol-post";
	const status = async () =>
		(await db.getRow({ databaseId, tableId: "posts", rowId: id })).status;
	const edit = page.getByRole("link", { name: "Edit post", exact: true });
	await signIn(context, bob);
	await page.goto(`/en/post/${id}`);
	await expect(page.getByTestId("report-post")).toBeVisible();
	await expect(edit).toHaveCount(0);
	await signIn(context, carol);
	await page.goto(`/en/post/${id}`);
	await expect(edit).toHaveAttribute("href", `/en/post/${id}/edit`);
	await expect(page.getByTestId("report-post")).toHaveCount(0);

	await page.goto("/en/post/my");
	const row = page
		.getByTestId("own-post")
		.filter({ has: page.locator(`a[href="/en/post/${id}/edit"]`) });
	const archive = row.getByRole("button", { name: "Archive", exact: true });
	await archive.click();
	await row.getByRole("button", { name: "Cancel", exact: true }).click();
	expect(await status()).toBe("PUBLISHED");
	await archive.click();
	await row
		.getByRole("button", { name: "Confirm archiving", exact: true })
		.click();
	await expect(row.getByText("Archived", { exact: true })).toBeVisible();
	await expect(archive).toHaveCount(0);
	expect(await status()).toBe("ARCHIVED");
});
