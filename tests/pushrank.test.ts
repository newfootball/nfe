import { beforeEach, describe, expect, mock, test } from "bun:test";
import { createHmac } from "node:crypto";
import type {
	BlogContent,
	BlogStore,
	RehostedImage,
} from "../src/lib/pushrank.server";

mock.module("@tanstack/react-start/server-only", () => ({}));
const { articleId, articleLocale, handlePushRank } = await import(
	"../src/lib/pushrank.server"
);

const secret = "webhook-test-secret";
const now = 1_786_300_000_000;
type Row = {
	id: string;
	locale: "fr" | "en";
	slug: string;
	groupKey: string;
	published: boolean;
	content: BlogContent;
};
let rows: Map<string, Row>;
let changes: number;
let reported: unknown[];
let images: Map<string, RehostedImage>;
let conflicts: number;

const store = (): BlogStore => ({
	find: async (id) => rows.get(id) ?? null,
	groupOf: async (ids) =>
		ids.map((id) => rows.get(id)?.groupKey).find(Boolean) ?? null,
	slugsStartingWith: async (locale, base) =>
		new Set(
			[...rows.values()]
				.filter((row) => row.locale === locale && row.slug.startsWith(base))
				.map((row) => row.slug),
		),
	create: async (row) => {
		if (conflicts-- > 0) return "conflict";
		rows.set(row.id, row);
		return "created";
	},
	update: async (id, content, published, groupKey) => {
		const row = rows.get(id);
		if (!row) throw new Error("missing");
		rows.set(id, {
			...row,
			content,
			published,
			groupKey: groupKey ?? row.groupKey,
		});
	},
	unpublish: async (id) => {
		const row = rows.get(id);
		if (row) rows.set(id, { ...row, published: false });
	},
});

beforeEach(() => {
	rows = new Map();
	changes = 0;
	reported = [];
	images = new Map();
	conflicts = 0;
});

const article = {
	title: "Réussir une détection",
	content:
		'<h1>Réussir une détection</h1><p>Un ailier en U15.</p><script type="application/ld+json">{}</script>',
	slug: "",
	language: "fr-FR",
	excerpt: "Résumé",
	status: "publish",
	meta_title: "Détection : le guide",
	meta_description: "Résumé",
	focus_keyword: "détection",
	robots_config: {},
	category_ids: [],
	tag_ids: [],
};

type Options = {
	key?: string | null;
	timestamp?: string;
	signature?: string;
	secret?: string | undefined;
	deps?: Partial<Parameters<typeof handlePushRank>[1]>;
};
async function send(payload: unknown, options: Options = {}) {
	const body = typeof payload === "string" ? payload : JSON.stringify(payload);
	const timestamp = options.timestamp ?? String(now / 1000);
	const signature =
		options.signature ??
		`sha256=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;
	const key = options.key === undefined ? "publish:1" : options.key;
	const response = await handlePushRank(
		new Request("https://nfe-foot.com/api/pushrank", {
			method: "POST",
			body,
			headers: {
				"X-PushRank-Timestamp": timestamp,
				"X-PushRank-Signature": signature,
				...(key ? { "X-PushRank-Idempotency-Key": key } : {}),
			},
		}),
		{
			secret: "secret" in options ? options.secret : secret,
			origin: () => "https://nfe-foot.com",
			store,
			rehost: async () => images,
			changed: () => changes++,
			report: (error) => reported.push(error),
			now: () => now,
			...options.deps,
		},
	);
	return {
		status: response.status,
		body: (await response.json()) as Record<string, string>,
	};
}
const event = (action: string, extra: object = {}) => ({
	version: "2026-07",
	action,
	event_id: "e",
	timestamp: String(now / 1000),
	...extra,
});
const create = (extra: object = {}, options?: Options) =>
	send(event("create", { ...article, ...extra }), options);

describe("delivery checks", () => {
	test("answers the connection test and writes nothing", async () => {
		const result = await send(
			{ version: "2026-07", test: true, source: "pushrank" },
			{ key: null },
		);
		expect<unknown>(result).toEqual({ status: 200, body: { ok: true } });
		expect(changes).toBe(0);
	});

	test("refuses anything that is not a fresh signed contract call", async () => {
		const ping = { version: "2026-07", test: true };
		const old = String(now / 1000 - 301);
		const status = async (payload: unknown, options?: Options) =>
			(await send(payload, options)).status;
		expect(await status(ping, { secret: undefined })).toBe(503);
		expect(await status(ping, { signature: "sha256=00" })).toBe(401);
		expect(await status(ping, { signature: `sha256=${"0".repeat(64)}` })).toBe(
			401,
		);
		expect(await status(ping, { timestamp: old })).toBe(401);
		expect(await status("{")).toBe(400);
		expect(await status("[]")).toBe(400);
		expect(await status({ ...ping, version: "2027-01" })).toBe(400);
		expect(await status(event("publish", article))).toBe(422);
		expect(await status("x".repeat(2_000_001))).toBe(413);
		expect((await create({}, { key: null })).status).toBe(400);
		expect(rows.size).toBe(0);
	});
});

describe("create", () => {
	test("stores a clean article and returns its stable id and URL", async () => {
		const id = articleId("publish:1");
		expect(await create()).toEqual({
			status: 201,
			body: {
				id,
				url: "https://nfe-foot.com/fr/blog/reussir-une-detection",
			},
		});
		expect(rows.get(id)).toMatchObject({
			locale: "fr",
			groupKey: id,
			published: true,
			content: {
				metaTitle: "Détection : le guide",
				description: "Résumé",
				terms: ["ailier", "categories-u", "detection"],
				cover: null,
				blocks: [
					{
						type: "paragraph",
						children: [{ type: "text", text: "Un ailier en U15." }],
					},
				],
			},
		});
		expect(changes).toBe(1);
	});

	test("a redelivery returns the same article", async () => {
		const first = await create();
		const second = await create({ title: "Autre" });
		expect(second).toEqual({ status: 200, body: first.body });
		expect(rows.size).toBe(1);
	});

	test("a hidden article sent again is republished at the same URL", async () => {
		const { body } = await create();
		await send(event("unpublish", { remote_post_id: body.id }));
		expect(rows.get(body.id as string)?.published).toBe(false);
		expect(await create()).toEqual({ status: 200, body });
		expect(rows.get(body.id as string)?.published).toBe(true);
	});

	test("resolves slug collisions, including a concurrent one", async () => {
		await create();
		conflicts = 1;
		const { body } = await create({}, { key: "publish:2" });
		expect(body.url).toEndWith("/fr/blog/reussir-une-detection-2");
	});

	test("groups translations by what the store knows", async () => {
		const { body } = await create();
		const link = { remote_post_id: body.id, language: "fr", url: body.url };
		await create(
			{ language: "en", translation_of: link, translations: [link] },
			{ key: "publish:2" },
		);
		const twin = rows.get(articleId("publish:2"));
		expect(twin).toMatchObject({ locale: "en", groupKey: body.id });
	});

	test("rehosts images and drops the ones it could not copy", async () => {
		const cover = "https://cdn.test/cover.png";
		images.set(cover, { url: "/blog-image/c.webp", width: 8, height: 4 });
		images.set("https://cdn.test/a.png", {
			url: "/blog-image/a.webp",
			width: 2,
			height: 1,
		});
		await create({
			content: `<img src="${cover}"><p>Texte</p><img src="https://cdn.test/a.png" alt="A"><img src="https://cdn.test/lost.png">`,
			featured_image_url: cover,
			featured_image_alt: "Couverture",
		});
		const content = rows.get(articleId("publish:1"))?.content;
		expect(content?.cover).toEqual({
			url: "/blog-image/c.webp",
			width: 8,
			height: 4,
			alt: "Couverture",
		});
		expect(content?.blocks.slice(1)).toEqual([
			{
				type: "image",
				src: "/blog-image/a.webp",
				alt: "A",
				width: 2,
				height: 1,
			},
		]);
	});

	test("refuses unsupported languages and empty articles", async () => {
		expect((await create({ language: "de" })).status).toBe(422);
		expect((await create({ content: "<script>x</script>" })).status).toBe(422);
		expect((await create({ title: " " })).status).toBe(422);
		expect(
			["", "fr", "fr-FR", "en_GB", "frr", "es"].map(articleLocale),
		).toEqual(["fr", "fr", "fr", "en", null, null]);
	});

	test("reports a storage failure as 500", async () => {
		const failing = { ...store(), find: () => Promise.reject(new Error("x")) };
		const result = await create({}, { deps: { store: () => failing } });
		expect(result.status).toBe(500);
		expect(reported).toHaveLength(1);
	});
});

describe("update and unpublish", () => {
	test("update keeps the URL and publishes again", async () => {
		const { body } = await create();
		await send(event("unpublish", { remote_post_id: body.id }));
		const result = await send(
			event("update", {
				...article,
				remote_post_id: body.id,
				title: "Nouveau titre",
				slug: "nouveau",
			}),
		);
		expect(result).toEqual({ status: 200, body });
		expect(rows.get(body.id as string)).toMatchObject({
			published: true,
			slug: "reussir-une-detection",
			content: { title: "Nouveau titre" },
		});
	});

	test("an unknown id is 404 and creates nothing", async () => {
		for (const action of ["update", "unpublish", "delete"])
			expect(
				(await send(event(action, { ...article, remote_post_id: 42 }))).status,
			).toBe(404);
		expect(rows.size).toBe(0);
	});
});
