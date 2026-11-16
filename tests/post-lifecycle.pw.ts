import { readdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
	GetObjectCommand,
	HeadObjectCommand,
	PutObjectCommand,
} from "@aws-sdk/client-s3";
import {
	type APIRequestContext,
	expect,
	type Page,
	test,
} from "@playwright/test";
import { Client, Permission, Query, Role, TablesDB } from "node-appwrite";
import { fromCrossJSON, toJSON } from "seroval";
import { suiteOrigin } from "../scripts/e2e-suites";
import { localStacks } from "../scripts/local-stacks";
import { databaseId } from "../scripts/post-lifecycle-fixtures";
import type { UploadAsset } from "../src/lib/media-contract";
import { storage } from "../src/lib/media-storage.server";
import type { LifecycleProgress } from "../src/lib/post-lifecycle-contract";
import {
	claimLifecycleOperation,
	fencedLifecycleCheckpoint,
} from "../src/lib/post-lifecycle-db.server";
import type { OwnPost, PostTextResult } from "../src/lib/post-text-contract";

const { endpoint, state } = localStacks["post-lifecycle"];

const root = dirname(fileURLToPath(import.meta.url)),
	origin = suiteOrigin("post-lifecycle");
const c = JSON.parse(await readFile(`${state}/credentials.json`, "utf8"));
const fixture = JSON.parse(await readFile(`${state}/fixture.json`, "utf8"));
const db = new TablesDB(
	new Client().setEndpoint(endpoint).setProject(c.project).setKey(c.proofKey),
);
const parentRef = (id: string) => ({ databaseId, tableId: "posts", rowId: id });
const rowRef = (tableId: string, rowId: string) => ({
	databaseId,
	tableId,
	rowId,
});
const ids = new Map<string, string>();
async function rpcURL(name: string) {
	if (!ids.has(name))
		for (const file of await readdir(`${root}/../dist/server/assets`)) {
			const code = await readFile(
					`${root}/../dist/server/assets/${file}`,
					"utf8",
				),
				start = code.indexOf(`var ${name} = createServerFn(`);
			const match =
				start < 0
					? null
					: code.slice(start).match(/createSsrRpc\("([a-f0-9]+)"/);
			if (match?.[1]) {
				ids.set(name, match[1]);
				break;
			}
		}
	if (!ids.has(name)) throw new Error(`Missing RPC ${name}`);
	return `${origin}/_serverFn/${ids.get(name)}`;
}
async function call<T>(
	request: APIRequestContext,
	name: string,
	data: unknown,
	actor = 0,
	get = false,
	extra: Record<string, string> = {},
): Promise<PostTextResult<T>> {
	const url = new URL(await rpcURL(name)),
		payload = JSON.stringify(toJSON({ data }));
	if (get) url.searchParams.set("payload", payload);
	const response = await request.fetch(url.toString(), {
		method: get ? "GET" : "POST",
		headers: {
			"x-tsr-serverfn": "true",
			"content-type": "application/json",
			Accept: "application/json",
			Origin: origin,
			"sec-fetch-site": "same-origin",
			...(actor >= 0
				? {
						Cookie: `nfe-session-dev=${encodeURIComponent(fixture.actors[actor].secret)}`,
					}
				: {}),
			...extra,
		},
		...(get ? {} : { data: payload }),
	});
	expect(response.headers()["cache-control"]).toBe("private, no-store");
	const envelope = fromCrossJSON(JSON.parse(await response.text()), {}) as {
		result: PostTextResult<T>;
		error?: unknown;
	};
	expect(Boolean(envelope.error)).toBe(false);
	return envelope.result;
}
function value<T>(result: PostTextResult<T>) {
	expect(result.ok).toBe(true);
	if (!result.ok) throw new Error(`Controlled lifecycle ${result.error}`);
	return result.value;
}
const own = async (request: APIRequestContext, id: string) =>
	value(await call<OwnPost>(request, "getOwnPost", { id }, 0, true));
const base = (post: OwnPost) => ({
	id: post.id,
	expectedRevision: post.revision,
});
const snapshot = (p: Record<string, unknown>) => [
	p.$id,
	p.userId,
	p.slug,
	p.title,
	p.description,
	p.type,
	p.createdAt,
	p.publishedAt,
	p.expiresAt,
	p.validatedAt,
];
const privateACL = [
	Permission.read(Role.user(fixture.actors[0].id)),
	Permission.read(Role.label("admin")),
];
async function seed(
	status: string | null = "PUBLISHED",
	id = `social-lifecycle-${crypto.randomUUID().slice(0, 18)}`,
) {
	await db.createRow({
		...parentRef(id),
		permissions:
			status === "PUBLISHED" ? [Permission.read(Role.any())] : privateACL,
		data: {
			userId: fixture.actors[0].id,
			slug: `stable-${id}`,
			title: `Lifecycle ${id}`,
			description: "Synthetic lifecycle",
			titleFolded: "lifecycle",
			descriptionFolded: "synthetic lifecycle",
			type: "video",
			status,
			createdAt: "2026-01-01T00:00:00.000Z",
			updatedAt: "2026-01-02T00:00:00.000Z",
			publishedAt: null,
			expiresAt: null,
			validatedAt: null,
		},
	});
	return id;
}
async function upload(request: APIRequestContext, kind: "video" | "thumbnail") {
	const bytes = new Uint8Array(
			await readFile(
				`${state}/${kind === "video" ? "video.mp4" : "thumbnail.webp"}`,
			),
		),
		requestId = crypto.randomUUID();
	const asset = value(
		await call<UploadAsset>(request, "allocateAsset", {
			requestId,
			kind,
			byteSize: bytes.length,
			sha256: new Bun.CryptoHasher("sha256").update(bytes).digest("hex"),
			mimetype: kind === "video" ? "video/mp4" : "image/webp",
		}),
	);
	for (let n = 0; n < Math.ceil(bytes.length / asset.partBytes); n++) {
		const signed = value(
			await call<{ url: string }>(request, "signAssetPart", {
				assetId: asset.id,
				partNumber: n + 1,
			}),
		);
		const result = await request.put(signed.url, {
			data: Buffer.from(
				bytes.slice(n * asset.partBytes, (n + 1) * asset.partBytes),
			),
		});
		if (!result.ok()) {
			// Raw provider errors stay in the private proof namespace: never log a
			// signed URL, object key, credentials, or unfiltered response body.
			const body = await result.text();
			const providerCode = body.match(/<Code>([A-Za-z0-9]+)<\/Code>/)?.[1];
			await writeFile(
				`${state}/upload-failure-${asset.id}-${n + 1}.json`,
				JSON.stringify({ status: result.status(), providerCode, body }),
				{ mode: 0o600 },
			);
			throw new Error(
				`Fixture UploadPart failed: HTTP ${result.status()}, provider ${providerCode ?? "unknown"}; private diagnostic saved`,
			);
		}
	}
	const ready = value(
		await call<UploadAsset>(request, "finalizeAsset", { assetId: asset.id }),
	);
	expect(ready.state).toBe("READY");
	return ready.id;
}
async function published(request: APIRequestContext) {
	const videoId = await upload(request, "video"),
		thumbnailId = await upload(request, "thumbnail"),
		requestId = crypto.randomUUID();
	const post = value(
		await call<{ id: string }>(request, "publishPost", {
			requestId,
			videoId,
			thumbnailId,
			title: "Synthetic lifecycle video",
			description: "Lifecycle fixture",
		}),
	);
	return { ...post, videoId, thumbnailId };
}
async function finish(request: APIRequestContext, operationId: string) {
	let progress: LifecycleProgress = {
		operationId,
		done: false,
		phase: "START",
	};
	for (let n = 0; n < 100 && !progress.done; n++)
		progress = value(
			await call<LifecycleProgress>(request, "continuePostLifecycle", {
				operationId,
			}),
		);
	expect(progress.done).toBe(true);
	return progress;
}
async function remove(request: APIRequestContext, id: string) {
	const p = await own(request, id);
	return value(
		await call<LifecycleProgress>(request, "removePost", {
			...base(p),
			requestId: crypto.randomUUID(),
		}),
	);
}
async function noSignature(request: APIRequestContext, id: string) {
	expect((await call(request, "readAsset", { assetId: id }, 0, true)).ok).toBe(
		false,
	);
}
async function count(tableId: string, id: string) {
	return (
		await db.listRows({
			databaseId,
			tableId,
			queries: [Query.equal("postId", id), Query.limit(1)],
			total: true,
		})
	).total;
}
async function control(
	request: APIRequestContext,
	method: string,
	data?: unknown,
) {
	return request.fetch(process.env.NFE_LIFECYCLE_PROXY_CONTROL!, {
		method,
		headers: { "x-proof-token": process.env.NFE_LIFECYCLE_PROXY_TOKEN! },
		...(data ? { data } : {}),
	});
}

test("normal: owner transitions, exact ACL, business dates, invalid and third-party direct RPC", async ({
	request,
}) => {
	for (const status of [
		"DRAFT",
		"PUBLISHED",
		"PENDING",
		"REJECTED",
		"ARCHIVED",
		null,
	]) {
		const id = await seed(status),
			before = await db.getRow(parentRef(id)),
			p = await own(request, id),
			target = status === "PUBLISHED" ? "ARCHIVED" : "PUBLISHED";
		for (const actor of [-1, 1, 3])
			expect(
				(await call(request, "changePostStatus", { ...base(p), target }, actor))
					.ok,
			).toBe(false);
		for (const fields of [
			{ ownerId: fixture.actors[0].id },
			{ role: "admin" },
			{ status: "PUBLISHED" },
			{ publishedAt: "2026-01-03" },
		])
			expect(
				(
					await call(request, "changePostStatus", {
						...base(p),
						target,
						...fields,
					})
				).ok,
			).toBe(false);
		expect(
			(
				await call(
					request,
					"changePostStatus",
					{ ...base(p), target },
					0,
					false,
					{ Origin: "https://hostile.example" },
				)
			).ok,
		).toBe(false);
		const result = await call(request, "changePostStatus", {
			...base(p),
			target,
		});
		expect(result.ok).toBe(status === "DRAFT" || status === "PUBLISHED");
		const after = await db.getRow(parentRef(id));
		expect(snapshot(after)).toEqual(snapshot(before));
		if (result.ok) {
			expect(after.status).toBe(target);
			expect(after.$permissions.toSorted()).toEqual(
				(target === "PUBLISHED"
					? [Permission.read(Role.any())]
					: privateACL
				).toSorted(),
			);
			expect(
				(await call(request, "changePostStatus", { ...base(p), target })).ok,
			).toBe(false);
		} else expect(after.$permissions).toEqual(before.$permissions);
	}
});

test("normal: archive old links, private preview and actual residual signed TTL", async ({
	request,
}) => {
	const post = await published(request),
		p = await own(request, post.id),
		signed = value(
			await call<{ url: string; expiresAt: number }>(
				request,
				"readPostMedia",
				{ postId: post.id, kind: "video" },
				-1,
				true,
			),
		);
	expect(
		(
			await request.get(signed.url, { headers: { Range: "bytes=0-15" } })
		).status(),
	).toBe(206);
	value(
		await call(request, "changePostStatus", { ...base(p), target: "ARCHIVED" }),
	);
	for (const path of [
		`/post/${post.id}`,
		`/en/post/${post.id}`,
		`/fr/post/${post.id}`,
	]) {
		const r = await request.get(`${origin}${path}`);
		expect(r.status()).toBe(404);
	}
	expect(
		(
			await call(
				request,
				"readPostMedia",
				{ postId: post.id, kind: "video" },
				-1,
				true,
			)
		).ok,
	).toBe(false);
	expect(
		(await call(request, "readAsset", { assetId: post.videoId }, -1, true)).ok,
	).toBe(false);
	expect(
		(await call(request, "readAsset", { assetId: post.videoId }, 0, true)).ok,
	).toBe(true);
	const first = (
		await request.get(signed.url, { headers: { Range: "bytes=0-15" } })
	).status();
	expect([206, 403]).toContain(first);
	await new Promise((resolve) =>
		setTimeout(resolve, Math.max(0, signed.expiresAt - Date.now()) + 1500),
	);
	const expired = await request.get(signed.url, {
		headers: { Range: "bytes=0-15" },
	});
	const expiryBody = await expired.text();
	const expiryCode = expiryBody.match(/<Code>([^<]+)<\/Code>/)?.[1];
	const expiryMessage =
		expiryBody.match(/<Message>([^<]+)<\/Message>/)?.[1] ?? "";
	expect([401, 403]).toContain(expired.status());
	expect(["UnauthorizedAccess", "AccessDenied", "ExpiredToken"]).toContain(
		expiryCode,
	);
	expect(expiryMessage).toMatch(
		/(?:request has expired|request.*expired|expired.*token)/i,
	);
	await Bun.write(
		`${state}/ttl-proof.json`,
		JSON.stringify({
			configuredSeconds: 3,
			firstStatus: first,
			expiredStatus: expired.status(),
			expiryCode,
			explicitExpiryMessage: true,
			measuredAfterExpiresMs: Date.now() - signed.expiresAt,
			cachePolicy: "private,no-store; no CDN claim",
		}),
	);
	const op = await remove(request, post.id);
	await noSignature(request, post.videoId);
	await finish(request, op.operationId);
});

test("normal: atomic replacement, exact versions/hash, reference protection and multiple child pages", async ({
	request,
}) => {
	const p = await published(request),
		before = await db.getRow(parentRef(p.id)),
		old = await db.getRow(rowRef("media_assets", p.videoId)),
		{ s3 } = storage();
	try {
		// A second real synthetic version is deliberately inventoried and purged with its exact ID.
		const bytes = await readFile(`${state}/video.mp4`);
		await s3.send(
			new PutObjectCommand({
				Bucket: old.bucket,
				Key: old.objectKey,
				Body: bytes,
				ContentType: "video/mp4",
			}),
		);
		const videoId = await upload(request, "video"),
			thumbnailId = await upload(request, "thumbnail"),
			post = await own(request, p.id),
			payload = {
				...base(post),
				requestId: crypto.randomUUID(),
				videoId,
				thumbnailId,
			};
		for (const actor of [1, 3])
			expect((await call(request, "changePostMedia", payload, actor)).ok).toBe(
				false,
			);
		const op = value(
			await call<LifecycleProgress>(request, "changePostMedia", payload),
		);
		expect(
			value(await call<LifecycleProgress>(request, "changePostMedia", payload))
				.operationId,
		).toBe(op.operationId);
		expect(snapshot(await db.getRow(parentRef(p.id)))).toEqual(
			snapshot(before),
		);
		await noSignature(request, p.videoId);
		for (const id of [videoId, thumbnailId]) {
			const a = await db.getRow(rowRef("media_assets", id)),
				m = await db.getRow(rowRef("media", id));
			expect(a.state).toBe("ATTACHED");
			expect(a.postId).toBe(p.id);
			expect(m.versionId).toBe(a.versionId);
			const object = await s3.send(
				new GetObjectCommand({
					Bucket: a.bucket,
					Key: a.objectKey,
					VersionId: a.versionId,
				}),
			);
			expect(
				new Bun.CryptoHasher("sha256")
					.update(await object.Body!.transformToByteArray())
					.digest("hex"),
			).toBe(a.sha256);
		}
		const sharedId = crypto.randomUUID(),
			sharedPost = await seed();
		await db.createRow({
			...rowRef("media", sharedId),
			permissions: [],
			data: {
				postId: sharedPost,
				type: "mainVideo",
				mimetype: old.mimetype,
				metadataJson: old.metadataJson,
				createdAt: old.createdAt,
				updatedAt: old.updatedAt,
				provider: "B2",
				bucket: old.bucket,
				objectKey: old.objectKey,
				versionId: old.versionId,
				byteSize: old.byteSize,
				checksum: old.sha256,
				ownerId: old.ownerId,
				state: "READY",
			},
		});
		expect(
			(
				await call(request, "continuePostLifecycle", {
					operationId: op.operationId,
				})
			).ok,
		).toBe(false);
		expect(
			(
				await s3.send(
					new HeadObjectCommand({
						Bucket: old.bucket,
						Key: old.objectKey,
						VersionId: old.versionId,
					}),
				)
			).VersionId,
		).toBe(old.versionId);
		await db.deleteRow(rowRef("media", sharedId));
		await finish(request, op.operationId);
		for (const tableId of ["likes", "comments", "favorites", "signals"])
			for (let n = 0; n < 43; n++)
				await db.createRow({
					...rowRef(tableId, crypto.randomUUID()),
					permissions: [],
					data: {
						postId: p.id,
						userId: `synthetic-${n}`,
						createdAt: new Date().toISOString(),
						updatedAt: new Date().toISOString(),
						...(tableId === "comments" ? { content: "Synthetic child" } : {}),
						...(tableId === "signals"
							? { reason: "OTHER", details: "Synthetic", status: "PENDING" }
							: {}),
					},
				});
		const deletion = await remove(request, p.id);
		await noSignature(request, videoId);
		for (const tableId of ["likes", "comments", "favorites", "signals"])
			expect(await count(tableId, p.id)).toBe(43);
		await finish(request, deletion.operationId);
		for (const tableId of [
			"likes",
			"comments",
			"favorites",
			"signals",
			"media",
			"media_assets",
		])
			expect(await count(tableId, p.id)).toBe(0);
		await expect(db.getRow(parentRef(p.id))).rejects.toMatchObject({
			code: 404,
		});
		expect(
			value(
				await call<LifecycleProgress>(request, "continuePostLifecycle", {
					operationId: deletion.operationId,
				}),
			).done,
		).toBe(true);
	} finally {
		s3.destroy();
	}
});

test("normal: social staged anchor cannot commit an orphan after owner deletion", async ({
	request,
}) => {
	const id = await seed(),
		post = await own(request, id);
	await control(request, "POST", {
		postId: id,
		phase: "commit",
		when: "before",
	});
	const social = call(
		request,
		"addComment",
		{ id, requestId: crypto.randomUUID(), content: "Must not survive delete" },
		1,
	);
	try {
		await expect
			.poll(async () =>
				Boolean((await (await control(request, "GET")).json()).hit),
			)
			.toBe(true);
		const op = value(
			await call<LifecycleProgress>(request, "removePost", {
				...base(post),
				requestId: crypto.randomUUID(),
			}),
		);
		await control(request, "DELETE");
		expect((await social).ok).toBe(false);
		await finish(request, op.operationId);
		expect(await count("comments", id)).toBe(0);
	} finally {
		await control(request, "DELETE");
	}
});

test("normal: owner FR EN status controls, reload/back and identity change", async ({
	page,
	context,
	request,
}) => {
	const id = await seed("DRAFT");
	await context.addCookies([
		{
			name: "nfe-session-dev",
			value: fixture.actors[0].secret,
			url: origin,
			httpOnly: true,
			sameSite: "Lax",
		},
	]);
	await page.goto(`/fr/post/${id}/edit`);
	await page
		.getByRole("button", { name: "Publier le brouillon", exact: true })
		.click();
	await expect(
		page.getByRole("button", { name: "Archiver", exact: true }),
	).toBeVisible();
	await page
		.locator("main")
		.getByRole("link", { name: "English", exact: true })
		.click();
	await page.getByRole("button", { name: "Archive", exact: true }).click();
	await expect(
		page.getByRole("button", { name: "Archive", exact: true }),
	).toHaveCount(0);
	await page.reload();
	await expect(page.getByText("Archived", { exact: true })).toBeVisible();
	await page.goBack();
	await page.reload();
	expect((await own(request, id)).status).toBe("ARCHIVED");
	await context.clearCookies();
	await context.addCookies([
		{
			name: "nfe-session-dev",
			value: fixture.actors[1].secret,
			url: origin,
			httpOnly: true,
			sameSite: "Lax",
		},
	]);
	await page.reload();
	await expect(
		page.getByRole("button", {
			name: /^(Archive|Archiver|Delete post|Supprimer la publication)$/,
		}),
	).toHaveCount(0);
});

test("withdrawal-failure: durable denial before any purge and recovery after server restart", async ({
	request,
}) => {
	const post = await published(request),
		op = await remove(request, post.id);
	await noSignature(request, post.videoId);
	await noSignature(request, post.thumbnailId);
	expect(
		(
			await call(request, "continuePostLifecycle", {
				operationId: op.operationId,
			})
		).ok,
	).toBe(false);
	const journal = await db.getRow(
		rowRef("post_lifecycle_operations", op.operationId),
	);
	expect(journal.phase).toBe("CHILDREN");
	expect(journal.token).toBeNull();
	await Bun.write(
		`${state}/recovery-operation.json`,
		JSON.stringify({ post, operationId: op.operationId }),
	);
});

test("version-failure: interruption after exact version delete retains checkpoint", async ({
	request,
}) => {
	const saved = JSON.parse(
		await readFile(`${state}/recovery-operation.json`, "utf8"),
	);
	let failed = false;
	for (let n = 0; n < 20; n++) {
		const r = await call<LifecycleProgress>(request, "continuePostLifecycle", {
			operationId: saved.operationId,
		});
		if (!r.ok) {
			failed = true;
			break;
		}
	}
	expect(failed).toBe(true);
	const journal = await db.getRow(
		rowRef("post_lifecycle_operations", saved.operationId),
	);
	expect(journal.phase).toBe("OBJECTS");
	expect(journal.versionStep).toBe(0);
	await noSignature(request, saved.post.videoId);
});

test("crash: process dies after DeleteObject with a durable unadvanced checkpoint", async ({
	request,
}) => {
	const post = await published(request),
		operation = await remove(request, post.id);
	const saved = { post, operationId: operation.operationId };
	await Bun.write(`${state}/crash-operation.json`, JSON.stringify(saved));
	let before = await db.getRow(
		rowRef("post_lifecycle_operations", saved.operationId),
	);
	for (let n = 0; n < 10 && before.phase === "CHILDREN"; n++) {
		value(
			await call(request, "continuePostLifecycle", {
				operationId: saved.operationId,
			}),
		);
		before = await db.getRow(
			rowRef("post_lifecycle_operations", saved.operationId),
		);
	}
	const inventory = JSON.parse(before.inventoryJson),
		asset = inventory[before.assetStep];
	const { s3 } = storage();
	const exact = {
		Bucket: asset.bucket,
		Key: asset.objectKey,
		VersionId: asset.versions[before.versionStep].id,
	};
	expect((await s3.send(new HeadObjectCommand(exact))).VersionId).toBe(
		exact.VersionId,
	);
	expect(before.phase).toBe("OBJECTS");
	await expect(
		call(request, "continuePostLifecycle", { operationId: saved.operationId }),
	).rejects.toThrow();
	const after = await db.getRow(
		rowRef("post_lifecycle_operations", saved.operationId),
	);
	expect(after.versionStep).toBe(before.versionStep);
	expect(after.token).toBeTruthy();
	expect(Date.parse(after.leaseUntil)).toBeGreaterThan(Date.now());

	try {
		await expect(s3.send(new HeadObjectCommand(exact))).rejects.toMatchObject({
			$metadata: { httpStatusCode: 404 },
		});
	} finally {
		s3.destroy();
	}
	await Bun.write(
		`${state}/crash-journal.json`,
		JSON.stringify({
			leaseUntil: after.leaseUntil,
			token: after.token,
			versionStep: after.versionStep,
		}),
	);
});

test("recovery: restart resumes idempotently with expired lease fencing and no dangling refs", async ({
	request,
}) => {
	const interrupted = JSON.parse(
		await readFile(`${state}/recovery-operation.json`, "utf8"),
	);
	await finish(request, interrupted.operationId);
	await noSignature(request, interrupted.post.videoId);
	const saved = JSON.parse(
		await readFile(`${state}/crash-operation.json`, "utf8"),
	);
	const crash = JSON.parse(
		await readFile(`${state}/crash-journal.json`, "utf8"),
	);
	const held = await db.getRow(
		rowRef("post_lifecycle_operations", saved.operationId),
	);
	expect(held.token).toBe(crash.token);
	// A real worker death does not release its lease; do not force expiry in this proof.
	if (Date.parse(crash.leaseUntil) > Date.now()) {
		expect(
			(
				await call(request, "continuePostLifecycle", {
					operationId: saved.operationId,
				})
			).ok,
		).toBe(false);
		await new Promise((resolve) =>
			setTimeout(resolve, Date.parse(crash.leaseUntil) - Date.now() + 100),
		);
	}
	await finish(request, saved.operationId);
	await noSignature(request, saved.post.videoId);
	for (const tableId of [
		"likes",
		"comments",
		"favorites",
		"signals",
		"media",
		"media_assets",
	])
		expect(await count(tableId, saved.post.id)).toBe(0);
	await expect(db.getRow(parentRef(saved.post.id))).rejects.toMatchObject({
		code: 404,
	});
});

// Only SDK transport boundaries are paused: all rows and commits remain real Appwrite.
// These cases are intentionally NOT executed before the exclusive backend lease.
test("normal: controlled claim checkpoint and catch-release interleavings preserve the winner", async ({
	request,
}) => {
	for (const scenario of [
		"claim-read",
		"checkpoint-read",
		"checkpoint-stage",
		"release-read",
	] as const) {
		const id = await seed("DRAFT"),
			operation = await remove(request, id);
		const operationId = operation.operationId,
			owner = fixture.actors[0].id;
		const oldToken = crypto.randomUUID(),
			newToken = crypto.randomUUID();
		await db.updateRow({
			...rowRef("post_lifecycle_operations", operationId),
			data: {
				token: oldToken,
				leaseUntil: new Date(Date.now() + 60000).toISOString(),
			},
		});
		if (scenario === "claim-read")
			await db.updateRow({
				...rowRef("post_lifecycle_operations", operationId),
				data: { leaseUntil: new Date(Date.now() - 1000).toISOString() },
			});
		let reached!: () => void, release!: () => void;
		const hit = new Promise<void>((resolve) => {
			reached = resolve;
		});
		const resume = new Promise<void>((resolve) => {
			release = resolve;
		});
		let held = false;
		const delayed = new Proxy(db, {
			get(target, property) {
				if (property === "getRow" || property === "updateRow")
					return async (...args: unknown[]) => {
						const input = args[0] as {
							tableId?: string;
							rowId?: string;
							transactionId?: string;
						};
						const shouldHold =
							!held &&
							input.tableId === "post_lifecycle_operations" &&
							input.rowId === operationId &&
							(scenario === "checkpoint-stage"
								? property === "updateRow"
								: property === "getRow" && !input.transactionId);
						const method = target[property].bind(target) as (
							...a: unknown[]
						) => Promise<unknown>;
						if (shouldHold && scenario === "checkpoint-stage") {
							held = true;
							reached();
							await resume;
						}
						const result = await method(...args);
						if (shouldHold && scenario !== "checkpoint-stage") {
							held = true;
							reached();
							await resume;
						}
						return result;
					};
				const value = Reflect.get(target, property);
				return typeof value === "function" ? value.bind(target) : value;
			},
		});
		let childRan = false;
		const old = (
			scenario === "claim-read"
				? claimLifecycleOperation(delayed, operationId, owner, oldToken)
				: fencedLifecycleCheckpoint(
						delayed,
						operationId,
						oldToken,
						scenario === "release-read" ? {} : { phase: "DONE", childStep: 99 },
						scenario === "release-read"
							? undefined
							: async (tx) => {
									childRan = true;
									await db.deleteRow({ ...parentRef(id), transactionId: tx });
								},
					)
		).then(
			() => ({ rejected: false }),
			() => ({ rejected: true }),
		);
		try {
			await Promise.race([
				hit,
				new Promise<never>((_, reject) =>
					setTimeout(
						() => reject(new Error("Race barrier not reached")),
						10000,
					),
				),
			]);
			// Expiration occurs after A's observed valid read, not as a preset stale token.
			await db.updateRow({
				...rowRef("post_lifecycle_operations", operationId),
				data: {
					leaseUntil: new Date(Date.now() - 1000).toISOString(),
				},
			});
			await claimLifecycleOperation(db, operationId, owner, newToken);
			const winner = await db.getRow(
				rowRef("post_lifecycle_operations", operationId),
			);
			release();
			expect((await old).rejected).toBe(true);
			const after = await db.getRow(
				rowRef("post_lifecycle_operations", operationId),
			);
			for (const field of [
				"token",
				"leaseUntil",
				"phase",
				"childStep",
				"assetStep",
				"versionStep",
			])
				expect(after[field]).toEqual(winner[field]);
			expect((await db.getRow(parentRef(id))).$id).toBe(id);
			if (scenario === "checkpoint-stage") expect(childRan).toBe(false);
		} finally {
			release();
			await old;
		}
		await db.updateRow({
			...rowRef("post_lifecycle_operations", operationId),
			data: {
				leaseUntil: new Date(Date.now() - 1000).toISOString(),
			},
		});
		await finish(request, operationId);
	}
});

test("replacement-failure: forced transaction rollback preserves ACL media and allocation links", async ({
	request,
}) => {
	const p = await published(request),
		post = await own(request, p.id);
	const videoId = await upload(request, "video"),
		thumbnailId = await upload(request, "thumbnail");
	const parent = await db.getRow(parentRef(p.id));
	const ids = [p.videoId, p.thumbnailId, videoId, thumbnailId];
	const assets = await Promise.all(
		ids.map((id) => db.getRow(rowRef("media_assets", id))),
	);
	const media = await Promise.all(
		[p.videoId, p.thumbnailId].map((id) => db.getRow(rowRef("media", id))),
	);
	const requestId = crypto.randomUUID();
	expect(
		(
			await call(request, "changePostMedia", {
				...base(post),
				requestId,
				videoId,
				thumbnailId,
			})
		).ok,
	).toBe(false);
	expect(await db.getRow(parentRef(p.id))).toEqual(parent);
	for (const [i, id] of ids.entries())
		expect(await db.getRow(rowRef("media_assets", id))).toEqual(assets[i]);
	for (const [i, id] of [p.videoId, p.thumbnailId].entries())
		expect(await db.getRow(rowRef("media", id))).toEqual(media[i]);
	for (const id of [videoId, thumbnailId])
		await expect(db.getRow(rowRef("media", id))).rejects.toMatchObject({
			code: 404,
		});
	await expect(
		db.getRow(rowRef("post_lifecycle_operations", requestId)),
	).rejects.toMatchObject({ code: 404 });
	await expect(
		db.getRow(rowRef("post_lifecycle_locks", p.id)),
	).rejects.toMatchObject({ code: 404 });
	await finish(request, (await remove(request, p.id)).operationId);
});

// Navigate the mounted production Router, preserving its real QueryClient and document.
// No server data, cache contents or responses are injected by this helper.
async function navigateMounted(page: Page, href: string) {
	await page.evaluate(async (href) => {
		const router = (
			window as unknown as {
				__TSR_ROUTER__: {
					navigate(options: { href: string }): Promise<void>;
				};
			}
		).__TSR_ROUTER__;
		await router.navigate({ href });
	}, href);
	const expected = new URL(href, origin);
	// The own-list route validateSearch explicitly serializes its null cursor.
	// Preserve exact path and all other search assertions for every route.
	if (
		/^\/(fr|en)\/post\/my$/.test(expected.pathname) &&
		!expected.searchParams.has("cursor")
	)
		expected.searchParams.set("cursor", "null");
	await expect(page).toHaveURL(expected.href);
}
async function cachedVariants(page: Page) {
	return page.evaluate(() => {
		const router = (
			window as unknown as {
				__TSR_ROUTER__: {
					options: {
						context: {
							queryClient: {
								getQueryCache(): {
									getAll(): { queryKey: readonly unknown[] }[];
								};
							};
						};
					};
				};
			}
		).__TSR_ROUTER__;
		return router.options.context.queryClient
			.getQueryCache()
			.getAll()
			.map((q) => [...q.queryKey]);
	});
}
for (const locale of ["fr", "en"] as const)
	test(`normal: mounted ${locale} replacement seek and both-locale cache withdrawal`, async ({
		page,
		context,
		request,
	}) => {
		const publishedPost = await published(request),
			id = publishedPost.id;
		const parent = await db.getRow(parentRef(id));
		await context.addCookies([
			{
				name: "nfe-session-dev",
				value: fixture.actors[0].secret,
				url: origin,
				httpOnly: true,
				sameSite: "Lax",
			},
		]);
		const card = page.locator(`[data-post-id="${id}"]`);
		await page.goto(`/${locale}/feed`);
		// Prime all mounted public families in both languages in one document.
		for (const language of ["fr", "en"] as const) {
			for (const path of [
				`/${language}/feed`,
				`/${language}/user/${fixture.actors[0].id}`,
				`/${language}/post/${id}`,
				`/${language}/explore?q=lifecycle&tab=posts`,
				`/${language}/explore?q=lifecycle&tab=top`,
			]) {
				await navigateMounted(page, path);
				await expect(card).toBeVisible();
			}
			await navigateMounted(page, `/${language}/post/my`);
			await expect(
				page.getByTestId("own-post").filter({ hasText: parent.title }).first(),
			).toBeVisible();
		}
		const warm = await cachedVariants(page);
		for (const language of ["fr", "en"]) {
			expect(
				warm.some(
					(key) => key[0] === "post" && key[1] === language && key[2] === id,
				),
			).toBe(true);
			expect(
				warm.some(
					(key) => key[0] === "feed" && key[1] === language && key[2] === null,
				),
			).toBe(true);
			expect(
				warm.some(
					(key) =>
						key[0] === "feed" &&
						key[1] === language &&
						key[2] === fixture.actors[0].id,
				),
			).toBe(true);
			expect(
				warm.filter((key) => key[0] === "explore" && key[1] === language)
					.length,
			).toBeGreaterThanOrEqual(2);
		}
		await navigateMounted(page, `/${locale}/post/${id}/edit`);
		for (const [label, file] of [
			[locale === "fr" ? "Nouvelle vidéo MP4" : "New MP4 video", "video.mp4"],
			[
				locale === "fr" ? "Nouvelle couverture WebP" : "New WebP cover",
				"thumbnail.webp",
			],
		] as const) {
			const input = page.getByLabel(label),
				group = input.locator("../..");
			await input.setInputFiles(`${state}/${file}`);
			await group
				.getByRole("button", {
					name: locale === "fr" ? "Envoyer" : "Upload",
					exact: true,
				})
				.click();
			await expect(group.getByRole("status")).toHaveText(
				locale === "fr" ? "Fichier prêt" : "File ready",
				{ timeout: 60000 },
			);
		}
		await page
			.getByRole("button", {
				name:
					locale === "fr"
						? "Remplacer la vidéo et la couverture"
						: "Replace video and cover",
				exact: true,
			})
			.click();
		const cleanup = page.getByRole("button", {
			name: locale === "fr" ? "Reprendre le nettoyage" : "Resume cleanup",
			exact: true,
		});
		await expect(cleanup).toBeVisible({ timeout: 15000 });
		const afterReplace = await cachedVariants(page);
		expect(
			afterReplace.some((key) =>
				["feed", "post", "explore"].includes(String(key[0])),
			),
		).toBe(false);
		await noSignature(request, publishedPost.videoId);
		await noSignature(request, publishedPost.thumbnailId);
		expect(snapshot(await db.getRow(parentRef(id)))).toEqual(snapshot(parent));
		const linked = await db.listRows({
			databaseId,
			tableId: "media",
			queries: [Query.equal("postId", id), Query.limit(10)],
			total: false,
		});
		expect(linked.rows).toHaveLength(2);
		expect(
			linked.rows.every(
				(m) =>
					![publishedPost.videoId, publishedPost.thumbnailId].includes(m.$id),
			),
		).toBe(true);
		await cleanup.click();
		await expect(cleanup).toHaveCount(0, { timeout: 60000 });
		await navigateMounted(page, `/${locale}/post/${id}`);
		await expect(card).toBeVisible();
		const responses: number[] = [];
		page.on("response", (response) => {
			if (response.request().resourceType() === "media")
				responses.push(response.status());
		});
		await card
			.getByRole("button", {
				name: locale === "fr" ? "Lire la vidéo" : "Play video",
				exact: true,
			})
			.click();
		const video = card.locator("video");
		await expect
			.poll(
				() => video.evaluate((element: HTMLVideoElement) => element.readyState),
				{
					timeout: 20000,
				},
			)
			.toBeGreaterThanOrEqual(1);
		await video.evaluate(async (element: HTMLVideoElement) => {
			element.pause();
			await new Promise<void>((resolve, reject) => {
				const timer = setTimeout(
					() => reject(new Error("Seek did not complete")),
					15000,
				);
				element.addEventListener(
					"seeked",
					() => {
						clearTimeout(timer);
						resolve();
					},
					{ once: true },
				);
				element.currentTime = 5;
			});
		});
		expect(
			await video.evaluate((element: HTMLVideoElement) => element.currentTime),
		).toBeGreaterThanOrEqual(4.5);
		expect(responses).toContain(206);
		// Re-prime cache after replacement, then archive through mounted owner controls.
		for (const language of ["fr", "en"] as const)
			for (const path of [
				`/${language}/feed`,
				`/${language}/user/${fixture.actors[0].id}`,
				`/${language}/post/${id}`,
				`/${language}/explore?q=lifecycle&tab=posts`,
				`/${language}/explore?q=lifecycle&tab=top`,
			]) {
				await navigateMounted(page, path);
				await expect(card).toBeVisible();
			}
		await navigateMounted(page, `/${locale}/post/${id}/edit`);
		await page
			.getByRole("button", {
				name: locale === "fr" ? "Archiver" : "Archive",
				exact: true,
			})
			.click();
		await expect(
			page.getByRole("button", {
				name: locale === "fr" ? "Archiver" : "Archive",
				exact: true,
			}),
		).toHaveCount(0);
		const afterArchive = await cachedVariants(page);
		expect(
			afterArchive.some((key) =>
				["feed", "post", "explore"].includes(String(key[0])),
			),
		).toBe(false);
		for (const language of ["fr", "en"] as const) {
			for (const path of [
				`/${language}/feed`,
				`/${language}/user/${fixture.actors[0].id}`,
				`/${language}/post/${id}`,
				`/${language}/explore?q=lifecycle&tab=posts`,
				`/${language}/explore?q=lifecycle&tab=top`,
			]) {
				await navigateMounted(page, path);
				await expect(card).toHaveCount(0);
			}
			await navigateMounted(page, `/${language}/post/my`);
			const mine = page
				.getByTestId("own-post")
				.filter({ hasText: parent.title });
			await expect(
				mine
					.filter({ hasText: language === "fr" ? "Archivée" : "Archived" })
					.first(),
			).toBeVisible();
		}
		await page.goBack();
		await expect(card).toHaveCount(0);
		await page.reload();
		await expect(card).toHaveCount(0);
		for (const language of ["fr", "en"])
			expect(
				(await request.get(`${origin}/${language}/post/${id}`)).status(),
			).toBe(404);
		await finish(request, (await remove(request, id)).operationId);
	});
