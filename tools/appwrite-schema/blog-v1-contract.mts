import type { Table } from "./schema.mts";

const text = (size: number, required = true) => ({
	type: "string" as const,
	size,
	required,
});
const integer = (required = true) => ({ type: "integer" as const, required });
const date = () => ({ type: "datetime" as const, required: true });

// Additive. Editorial articles received from PushRank (row id derived from the
// delivery's idempotency key). A published row is readable by anyone; a hidden
// one has no permission. Translations share a groupKey.
export const blogVersion = "blog-v1";
export const blogTables: Record<string, Table> = {
	blog_articles: {
		columns: {
			locale: text(2),
			slug: text(120),
			groupKey: text(36),
			title: text(300),
			metaTitle: text(300),
			description: text(400),
			blocks: text(400_000),
			terms: text(4000, false),
			readingMinutes: integer(),
			coverUrl: text(200, false),
			coverAlt: text(500, false),
			coverWidth: integer(false),
			coverHeight: integer(false),
			published: { type: "boolean", required: true },
			publishedAt: date(),
			updatedAt: date(),
		},
		indexes: [
			{ key: "blog_slug", columns: ["locale", "slug"], type: "unique" },
			{
				key: "blog_listing",
				columns: ["locale", "published", "publishedAt"],
				type: "key",
			},
			{ key: "blog_group", columns: ["groupKey"], type: "key" },
		],
	},
};

export const blogDigest = new Bun.CryptoHasher("sha256")
	.update(JSON.stringify({ tables: blogTables }))
	.digest("hex");
